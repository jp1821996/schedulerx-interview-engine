import { NextResponse } from "next/server";
import { connection } from "next/server";
import { isGraphMockMode, timingSafeStringEqual } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendNotification } from "@/lib/notifications";
import { getErrorMessage } from "@/lib/types";

function verifyCronAuthorization(req: Request): NextResponse | null {
  const expectedSecret = process.env.CRON_SECRET || "";
  if (!expectedSecret) {
    if (isGraphMockMode() && process.env.NODE_ENV !== "production") {
      return null; // Allow local dry-run testing in mock dev mode
    }
    return NextResponse.json(
      { success: false, error: "CRON_SECRET must be configured." },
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

async function runDeadlineCheck() {
  const now = new Date();
  const config = await prisma.systemConfig.findUnique({
    where: { id: "global_default" },
    select: { autoFallbackToOutlookOnSlaExpiry: true },
  });
  const autoFallbackEnabled = Boolean(config?.autoFallbackToOutlookOnSlaExpiry);

  const overdueAssignments = await prisma.stagePanelist.findMany({
    where: {
      hasSubmittedSlots: false,
      overdueHandledAt: null,
      slaDeadline: { lt: now },
      stage: {
        status: { in: ["AWAITING_PANELIST_SLOTS", "RESCHEDULE_REQUIRED"] },
      },
    },
    include: {
      panelist: { select: { id: true, name: true } },
      stage: {
        include: {
          loop: {
            select: { id: true, title: true, candidateName: true, recruiterId: true },
          },
        },
      },
    },
  });

  let reminded = 0;
  let escalated = 0;
  let autoFallbacks = 0;

  for (const sp of overdueAssignments) {
    // Mark handled first so concurrent cron invocations never double-send
    const claimed = await prisma.stagePanelist.updateMany({
      where: { id: sp.id, overdueHandledAt: null },
      data: { overdueHandledAt: now, lastRemindedAt: now },
    });
    if (claimed.count === 0) continue;

    // 1. Remind the overdue interviewer
    await sendNotification({
      recipientId: sp.panelist.id,
      type: "SLA_OVERDUE",
      title: `Overdue availability: ${sp.stage.loop.candidateName}`,
      body: `The response deadline for "${sp.stage.title}" has passed. Please submit your available times as soon as possible.`,
      href: `/panelist?panelistId=${encodeURIComponent(sp.panelist.id)}&stageId=${encodeURIComponent(sp.stage.id)}`,
    });
    reminded++;

    // 2. Alert the recruiter
    await sendNotification({
      recipientId: sp.stage.loop.recruiterId,
      type: "SLA_OVERDUE",
      title: `Interviewer overdue: ${sp.panelist.name}`,
      body: `${sp.panelist.name} missed the deadline to submit availability for ${sp.stage.loop.candidateName} ("${sp.stage.title}").`,
      href: "/recruiter",
    });
    escalated++;

    // 3. Optional auto-fallback to full Outlook free time if enabled in Settings
    if (autoFallbackEnabled && !sp.stage.allowOutlookFallback) {
      await prisma.interviewStage.update({
        where: { id: sp.stage.id },
        data: {
          allowOutlookFallback: true,
          status:
            sp.stage.status === "AWAITING_PANELIST_SLOTS"
              ? "READY_FOR_CANDIDATE"
              : sp.stage.status,
        },
      });

      await sendNotification({
        recipientId: sp.stage.loop.recruiterId,
        type: "AUTO_FALLBACK_APPLIED",
        title: `Auto-opened Outlook calendar: ${sp.stage.loop.candidateName}`,
        body: `Because the response deadline passed, full Outlook free time was enabled automatically for "${sp.stage.title}".`,
        href: "/recruiter",
      });
      autoFallbacks++;
    }
  }

  return {
    success: true,
    checked: overdueAssignments.length,
    reminded,
    escalated,
    autoFallbacks,
    autoFallbackEnabled,
  };
}

export async function GET(req: Request) {
  await connection();
  const authError = verifyCronAuthorization(req);
  if (authError) return authError;

  try {
    const result = await runDeadlineCheck();
    return NextResponse.json(result);
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to run deadline check.") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const authError = verifyCronAuthorization(req);
  if (authError) return authError;

  try {
    const result = await runDeadlineCheck();
    return NextResponse.json(result);
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to run deadline check.") },
      { status: 500 }
    );
  }
}
