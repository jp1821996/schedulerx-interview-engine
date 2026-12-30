import { NextResponse } from "next/server";
import { getEntraEndpoints, isAuthEnabled, OIDC_TX_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/auth";

function clearAuthCookies(response: NextResponse) {
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(OIDC_TX_COOKIE_NAME);
  return response;
}

export async function POST() {
  return clearAuthCookies(NextResponse.json({ success: true }));
}

export async function GET() {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  let target = appUrl;

  if (isAuthEnabled()) {
    try {
      target = getEntraEndpoints().logoutUrl;
    } catch {
      target = appUrl;
    }
  }

  return clearAuthCookies(NextResponse.redirect(target));
}
