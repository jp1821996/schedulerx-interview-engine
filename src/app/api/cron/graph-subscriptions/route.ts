import { NextResponse } from "next/server";
import { isGraphMockMode, timingSafeStringEqual } from "@/lib/auth";
import { ensureEventSubscription, renewExpiringSubscriptions } from "@/lib/graph-subscriptions";
import { getErrorMessage } from "@/lib/types";

function verifyCronAuthorization(req: Request): NextResponse | null {
  const expectedSecret = process.env.CRON_SECRET || "";
  if (!expectedSecret) {
    if (isGraphMockMode()) {
      return null; // Allow dry-run testing in local mock mode without requiring CRON_SECRET
    }
    return NextResponse.json(
      { success: false, error: "CRON_SECRET must be configured in live mode." },
      { status: 503 }
    );
  }

  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const providedSecret = match?.[1] || "";

  if (!providedSecret || !timingSafeStringEqual(providedSecret, expectedSecret)) {
    return NextResponse.json({ success: false, error: "Unauthorized cron request." }, { status: 401 });
  }

  return null;
}

export async function GET(req: Request) {
  const authError = verifyCronAuthorization(req);
  if (authError) return authError;

  try {
    const result = await renewExpiringSubscriptions();
    return NextResponse.json({ success: result.errors.length === 0, ...result });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to renew Graph subscriptions.") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const authError = verifyCronAuthorization(req);
  if (authError) return authError;

  try {
    let ensureUserEmails: string[] = [];
    try {
      const body = await req.json();
      if (Array.isArray(body?.ensureUserEmails)) {
        ensureUserEmails = body.ensureUserEmails.filter((e: unknown): e is string => typeof e === "string" && e.includes("@"));
      }
    } catch {
      // Optional JSON body
    }

    const renewal = await renewExpiringSubscriptions();
    const aggregatedErrors = [...renewal.errors];
    let created = renewal.created;
    let renewed = renewal.renewed;
    let checked = renewal.checked;

    for (const email of ensureUserEmails) {
      const ensured = await ensureEventSubscription(email);
      checked += ensured.checked;
      created += ensured.created;
      renewed += ensured.renewed;
      aggregatedErrors.push(...ensured.errors);
    }

    return NextResponse.json({
      success: aggregatedErrors.length === 0,
      mode: renewal.mode,
      checked,
      created,
      renewed,
      errors: aggregatedErrors,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to sync Graph subscriptions.") },
      { status: 500 }
    );
  }
}
