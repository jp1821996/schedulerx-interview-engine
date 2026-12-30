import { NextResponse } from "next/server";
import {
  generatePkcePair,
  generateRandomToken,
  getEntraEndpoints,
  getSessionCookieOptions,
  isAuthEnabled,
  OIDC_TX_COOKIE_NAME,
  sanitizeReturnTo,
  signOidcTransaction,
} from "@/lib/auth";
import { getErrorMessage } from "@/lib/types";

export async function GET(req: Request) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      {
        success: false,
        error: "Authentication is disabled in local mock mode. Set AUTH_ENABLED=true and configure Azure Entra ID credentials to enable SSO.",
      },
      { status: 400 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const returnTo = sanitizeReturnTo(searchParams.get("returnTo"));
    const { authorizeUrl, clientId, redirectUri } = getEntraEndpoints();
    const state = generateRandomToken();
    const nonce = generateRandomToken();
    const { codeVerifier, codeChallenge } = generatePkcePair();

    const txCookie = await signOidcTransaction({
      state,
      nonce,
      codeVerifier,
      returnTo,
    });

    const url = new URL(authorizeUrl);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", "openid profile email");
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");

    const response = NextResponse.redirect(url.toString());
    response.cookies.set(OIDC_TX_COOKIE_NAME, txCookie, getSessionCookieOptions(10 * 60));
    return response;
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to initiate Entra ID sign-in.") },
      { status: 500 }
    );
  }
}
