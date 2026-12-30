import { NextResponse } from "next/server";
import { isGraphMockMode, timingSafeStringEqual } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getErrorMessage } from "@/lib/types";

/**
 * Microsoft Graph Webhook Handler (Edge Case 7: Post-Booking Outlook Hijack)
 * Handles subscription handshake verification (GET) and lifecycle event notifications (POST).
 */

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const validationToken = searchParams.get("validationToken");

  if (validationToken) {
    // Handshake: Graph expects the validationToken in the response body with text/plain
    return new Response(validationToken, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return NextResponse.json({ status: "Microsoft Graph Webhook Listener Active" });
}

export async function POST(req: Request) {
  // Handle Graph validation handshake over POST as well
  const { searchParams } = new URL(req.url);
  const validationToken = searchParams.get("validationToken");
  if (validationToken) {
    return new Response(validationToken, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  try {
    const body = await req.json();
    const notifications = Array.isArray(body.value) ? body.value : [];
    const expectedSecret = process.env.GRAPH_WEBHOOK_SECRET || "";
    const enforceClientState = !isGraphMockMode() || Boolean(process.env.ENFORCE_WEBHOOK_SECRET === "true");

    if (enforceClientState && !expectedSecret) {
      return NextResponse.json(
        { success: false, error: "GRAPH_WEBHOOK_SECRET is not configured." },
        { status: 503 }
      );
    }

    let processed = 0;
    let rejected = 0;

    for (const notification of notifications) {
      if (enforceClientState) {
        const providedState = typeof notification?.clientState === "string" ? notification.clientState : "";
        if (!providedState || !timingSafeStringEqual(providedState, expectedSecret)) {
          rejected += 1;
          continue;
        }
      }

      const resourceData = notification.resourceData || {};
      const eventId = resourceData.id || notification.resource?.split("/").pop();
      const changeType = notification.changeType; // "deleted", "updated", "declined"

      if (eventId && (changeType === "deleted" || changeType === "updated" || changeType === "missed")) {
        // Search if any confirmed booking in our database matches this Outlook Event ID
        const matchingBooking = await prisma.booking.findFirst({
          where: {
            outlookEventId: eventId,
            status: "CONFIRMED",
          },
          include: { stage: true },
        });

        if (matchingBooking) {
          console.warn(
            `[GraphWebhook] Detected external Outlook modification/cancellation for event ${eventId}. Stage ${matchingBooking.stageId} flipped to RESCHEDULE_REQUIRED.`
          );

          await prisma.$transaction([
            prisma.booking.update({
              where: { id: matchingBooking.id },
              data: {
                status: "CANCELLED_BY_PANELIST",
                cancelReason: "Interviewer declined or deleted event in Microsoft Outlook/Teams.",
              },
            }),
            prisma.interviewStage.update({
              where: { id: matchingBooking.stageId },
              data: { status: "RESCHEDULE_REQUIRED" },
            }),
          ]);
        }
      }
      processed += 1;
    }

    if (enforceClientState && notifications.length > 0 && processed === 0 && rejected > 0) {
      return NextResponse.json(
        { success: false, error: "Invalid webhook clientState." },
        { status: 403 }
      );
    }

    return NextResponse.json({ success: true, processed, rejected });
  } catch (error: unknown) {
    console.error("[GraphWebhook] Error processing notification:", error);
    return NextResponse.json({ success: false, error: getErrorMessage(error) }, { status: 500 });
  }
}
