import { NextResponse } from "next/server";
import { isAuthEnabled, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyPanelistToSubmitSlots } from "@/lib/notifications";
import { getErrorMessage } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const { stageId, panelistId } = body as { stageId?: string; panelistId?: string };

    if (!stageId || !panelistId) {
      return NextResponse.json(
        { success: false, error: "stageId and panelistId are required." },
        { status: 400 }
      );
    }

    const assignment = await prisma.stagePanelist.findUnique({
      where: { stageId_panelistId: { stageId, panelistId } },
      include: {
        panelist: { select: { id: true, name: true } },
        stage: {
          include: {
            loop: { select: { candidateName: true, title: true } },
          },
        },
      },
    });

    if (!assignment) {
      return NextResponse.json(
        { success: false, error: "Interviewer is not assigned to this stage." },
        { status: 404 }
      );
    }

    if (assignment.stage.status === "LOCKED") {
      return NextResponse.json(
        { success: false, error: "This round is locked until earlier rounds pass." },
        { status: 400 }
      );
    }

    if (assignment.hasSubmittedSlots) {
      return NextResponse.json(
        { success: false, error: `${assignment.panelist.name} has already submitted availability.` },
        { status: 400 }
      );
    }

    // Cooldown guard: 1 hour in live mode, 30s in public demo mode
    const cooldownMs = isAuthEnabled() ? 60 * 60 * 1000 : 30 * 1000;
    if (assignment.lastRemindedAt && Date.now() - assignment.lastRemindedAt.getTime() < cooldownMs) {
      return NextResponse.json(
        {
          success: false,
          error: isAuthEnabled()
            ? `A reminder was already sent to ${assignment.panelist.name} recently. Please wait before reminding again.`
            : `Reminder just sent to ${assignment.panelist.name}. Try again in a moment.`,
        },
        { status: 429 }
      );
    }

    await notifyPanelistToSubmitSlots({
      panelistId,
      stageId,
      stageTitle: assignment.stage.title,
      candidateName: assignment.stage.loop.candidateName,
      type: "REMINDER",
    });

    await prisma.stagePanelist.update({
      where: { id: assignment.id },
      data: { lastRemindedAt: new Date() },
    });

    return NextResponse.json({
      success: true,
      message: `Reminder sent to ${assignment.panelist.name}.`,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to send reminder.") },
      { status: 500 }
    );
  }
}
