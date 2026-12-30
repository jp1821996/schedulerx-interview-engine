import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";

export type UserRole = "RECRUITER" | "PANELIST" | "ADMIN";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export const SESSION_COOKIE_NAME = "schedulerx_session";
export const OIDC_TX_COOKIE_NAME = "schedulerx_oidc_tx";

const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const OIDC_TX_TTL_SECONDS = 10 * 60; // 10 minutes

export function isGraphMockMode(): boolean {
  return process.env.GRAPH_MOCK_MODE === "true" || !process.env.AZURE_CLIENT_ID;
}

/**
 * Dual-mode authentication flag:
 * - Local mock mode defaults to bypassed (AUTH_ENABLED !== "true") for zero-config exploration.
 * - Live production mode ALWAYS fails closed (auth required whenever GRAPH_MOCK_MODE !== "true" in production).
 */
export function isAuthEnabled(): boolean {
  if (process.env.AUTH_ENABLED === "true") return true;
  if (process.env.NODE_ENV === "production" && !isGraphMockMode()) return true;
  return false;
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getAuthSecretBytes(): Uint8Array {
  const secret = process.env.AUTH_SECRET || "";
  if (secret.length < 32) {
    throw new Error(
      "AUTH_SECRET must be set to at least 32 characters when authentication is enabled."
    );
  }
  return new TextEncoder().encode(secret);
}

export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return "/recruiter";
  }
  return raw;
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function generateRandomToken(byteLength = 24): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function getEntraEndpoints() {
  const tenantId = (process.env.AZURE_TENANT_ID || "").trim();
  const clientId = (process.env.AZURE_CLIENT_ID || "").trim();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");

  if (!tenantId || !clientId) {
    throw new Error("AZURE_TENANT_ID and AZURE_CLIENT_ID must be configured for Entra ID SSO.");
  }

  return {
    tenantId,
    clientId,
    redirectUri: `${appUrl}/api/auth/callback`,
    issuer: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/v2.0`,
    authorizeUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    jwksUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/discovery/v2.0/keys`,
    logoutUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/logout?post_logout_redirect_uri=${encodeURIComponent(appUrl)}`,
  };
}

export interface OidcTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
}

export async function signOidcTransaction(tx: OidcTransaction): Promise<string> {
  return new SignJWT({ ...tx })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${OIDC_TX_TTL_SECONDS}s`)
    .sign(getAuthSecretBytes());
}

export async function verifyOidcTransaction(token: string): Promise<OidcTransaction | null> {
  try {
    const { payload } = await jwtVerify(token, getAuthSecretBytes(), { algorithms: ["HS256"] });
    if (
      typeof payload.state !== "string" ||
      typeof payload.nonce !== "string" ||
      typeof payload.codeVerifier !== "string" ||
      typeof payload.returnTo !== "string"
    ) {
      return null;
    }
    return {
      state: payload.state,
      nonce: payload.nonce,
      codeVerifier: payload.codeVerifier,
      returnTo: sanitizeReturnTo(payload.returnTo),
    };
  } catch {
    return null;
  }
}

export async function verifyEntraIdToken(
  idToken: string,
  expectedNonce: string
): Promise<{ email: string; name: string } | null> {
  const { clientId, issuer, jwksUrl } = getEntraEndpoints();
  const jwks = createRemoteJWKSet(new URL(jwksUrl));

  const { payload } = await jwtVerify(idToken, jwks, {
    issuer,
    audience: clientId,
    algorithms: ["RS256"],
  });

  if (typeof payload.nonce !== "string" || !timingSafeStringEqual(payload.nonce, expectedNonce)) {
    return null;
  }

  const rawEmail =
    (typeof payload.email === "string" && payload.email) ||
    (typeof payload.preferred_username === "string" && payload.preferred_username) ||
    (typeof payload.upn === "string" && payload.upn) ||
    "";

  const email = rawEmail.trim().toLowerCase();
  if (!email) return null;

  const name = (typeof payload.name === "string" && payload.name.trim()) || email;
  return { email, name };
}

export async function signSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    sub: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getAuthSecretBytes());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getAuthSecretBytes(), { algorithms: ["HS256"] });
    const role = payload.role;
    if (
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.name !== "string" ||
      (role !== "RECRUITER" && role !== "PANELIST" && role !== "ADMIN")
    ) {
      return null;
    }
    return {
      id: payload.sub,
      name: payload.name,
      email: payload.email,
      role,
    };
  } catch {
    return null;
  }
}

export function getSessionCookieOptions(maxAgeSeconds = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return verifySessionToken(raw);
}

export type AuthCheckResult =
  | { authorized: true; bypassed: true; user: null }
  | { authorized: true; bypassed: false; user: SessionUser }
  | { authorized: false; response: NextResponse };

/**
 * Unified RBAC guard for API route handlers.
 * - When auth is disabled (local mock mode), returns `{ authorized: true, bypassed: true }`.
 * - When auth is enabled (or live production), enforces verified Entra ID session + role membership.
 */
export async function requireRole(allowedRoles: UserRole[]): Promise<AuthCheckResult> {
  if (!isAuthEnabled()) {
    return { authorized: true, bypassed: true, user: null };
  }

  let user: SessionUser | null = null;
  try {
    user = await getSessionUser();
  } catch (err) {
    return {
      authorized: false,
      response: NextResponse.json(
        {
          success: false,
          error: err instanceof Error ? err.message : "Authentication configuration error.",
        },
        { status: 503 }
      ),
    };
  }

  if (!user) {
    return {
      authorized: false,
      response: NextResponse.json(
        { success: false, error: "Authentication required. Please sign in with Microsoft Entra ID." },
        { status: 401 }
      ),
    };
  }

  if (!allowedRoles.includes(user.role)) {
    return {
      authorized: false,
      response: NextResponse.json(
        { success: false, error: "Forbidden: insufficient role permissions for this action." },
        { status: 403 }
      ),
    };
  }

  return { authorized: true, bypassed: false, user };
}
