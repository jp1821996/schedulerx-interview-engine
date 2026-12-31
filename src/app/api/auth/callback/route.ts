import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import {
  getEntraEndpoints,
  getSessionCookieOptions,
  isAuthEnabled,
  OIDC_TX_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
  timingSafeStringEqual,
  UserRole,
  verifyEntraIdToken,
  verifyOidcTransaction,
} from "@/lib/auth";
import { getErrorMessage } from "@/lib/types";

export async function GET(req: Request) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ success: false, error: "Authentication is disabled." }, { status: 400 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const errorParam = searchParams.get("error");
    if (errorParam) {
      return NextResponse.json(
        { success: false, error: searchParams.get("error_description") || errorParam },
        { status: 401 }
      );
    }

    const code = searchParams.get("code");
    const state = searchParams.get("state");
    if (!code || !state) {
      return NextResponse.json({ success: false, error: "Missing OAuth authorization code or state." }, { status: 400 });
    }

    const cookieStore = await cookies();
    const rawTx = cookieStore.get(OIDC_TX_COOKIE_NAME)?.value;
    if (!rawTx) {
      return NextResponse.json({ success: false, error: "Sign-in session expired. Please try again." }, { status: 400 });
    }

    const tx = await verifyOidcTransaction(rawTx);
    if (!tx || !timingSafeStringEqual(tx.state, state)) {
      return NextResponse.json({ success: false, error: "Invalid OAuth state parameter." }, { status: 403 });
    }

    const { tokenUrl, clientId, redirectUri } = getEntraEndpoints();
    const clientSecret = process.env.AZURE_CLIENT_SECRET || "";
    if (!clientSecret) {
      return NextResponse.json({ success: false, error: "AZURE_CLIENT_SECRET is not configured." }, { status: 503 });
    }

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: tx.codeVerifier,
      scope: "openid profile email",
    });

    const tokenRes = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const tokenData = (await tokenRes.json()) as { id_token?: string; error_description?: string; error?: string };
    if (!tokenRes.ok || !tokenData.id_token) {
      return NextResponse.json(
        { success: false, error: tokenData.error_description || tokenData.error || "Token exchange failed." },
        { status: 401 }
      );
    }

    const identity = await verifyEntraIdToken(tokenData.id_token, tx.nonce);
    if (!identity) {
      return NextResponse.json({ success: false, error: "ID token verification failed." }, { status: 401 });
    }

    // Look up registered user & role from Prisma (default-deny unknown accounts)
    const dbUser = await prisma.user.findUnique({
      where: { email: identity.email },
      select: { id: true, name: true, email: true, role: true },
    });

    if (!dbUser || (dbUser.role !== "RECRUITER" && dbUser.role !== "PANELIST" && dbUser.role !== "ADMIN")) {
      return NextResponse.json(
        {
          success: false,
          error: `Account "${identity.email}" is not registered in SchedulerX. Ask an administrator to provision your role.`,
        },
        { status: 403 }
      );
    }

    const sessionToken = await signSessionToken({
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role as UserRole,
    });

    const isRestrictedForPanelist =
      dbUser.role === "PANELIST" &&
      (tx.returnTo === "/" ||
        tx.returnTo.startsWith("/recruiter") ||
        tx.returnTo.startsWith("/settings"));
    const finalReturnTo = isRestrictedForPanelist ? "/panelist" : tx.returnTo;

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    const response = NextResponse.redirect(`${appUrl}${finalReturnTo}`);
    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, getSessionCookieOptions());
    response.cookies.delete(OIDC_TX_COOKIE_NAME);
    return response;
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Authentication callback failed.") },
      { status: 500 }
    );
  }
}
