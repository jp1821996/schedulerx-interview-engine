import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordInterviewOutcome } from "@/lib/saga-booking";
import { calendarService } from "@/lib/microsoft-graph";
import { notifyPanelistToSubmitSlots } from "@/lib/notifications";
import { getErrorMessage } from "@/lib/types";

export async function PATCH(req: Request) {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const { action, stageId, outcome, notes, oldPanelistId, newPanelistId, shiftDays } = body;

    if (!stageId) {
      return NextResponse.json({ success: false, error: "stageId is required." }, { status: 400 });
    }

    // 1. Post-Interview Outcome Recording (Edge Case 4)
    if (action === "record_outcome") {
      const result = await recordInterviewOutcome({
        stageId,
        outcome,
        notes,
      });
      return NextResponse.json(result);
    }

    // 2. Panelist Hot-Swap / Collision Swap (Edge Case 5 & 7)
    if (action === "swap_panelist") {
      if (!oldPanelistId || !newPanelistId) {
        return NextResponse.json(
          { success: false, error: "oldPanelistId and newPanelistId are required for panelist swap." },
          { status: 400 }
        );
      }

      if (oldPanelistId === newPanelistId) {
        return NextResponse.json(
          { success: false, error: "Replacement panelist must be different from the current panelist." },
          { status: 400 }
        );
      }

      const stage = await prisma.interviewStage.findUnique({
        where: { id: stageId },
        include: {
          loop: { include: { recruiter: true } },
          panelists: true,
          bookings: { where: { status: "CONFIRMED" } },
        },
      });

      if (!stage) {
        return NextResponse.json({ success: false, error: "Stage not found." }, { status: 404 });
      }

      const oldAssignment = stage.panelists.find((sp) => sp.panelistId === oldPanelistId);
      if (!oldAssignment) {
        return NextResponse.json(
          { success: false, error: "Original panelist is not assigned to this stage." },
          { status: 404 }
        );
      }

      if (stage.panelists.some((sp) => sp.panelistId === newPanelistId)) {
        return NextResponse.json(
          { success: false, error: "Replacement panelist is already assigned to this stage." },
          { status: 409 }
        );
      }

      const eventsToCancel: string[] = [];

      await prisma.$transaction(async (tx) => {
        // Delete old stage assignment and old marked windows
        await tx.stagePanelist.deleteMany({
          where: { stageId, panelistId: oldPanelistId },
        });
        await tx.panelistMarkedWindow.deleteMany({
          where: { stageId, panelistId: oldPanelistId },
        });

        // Add new panelist assignment, preserving lead status
        await tx.stagePanelist.create({
          data: {
            stageId,
            panelistId: newPanelistId,
            isLead: oldAssignment.isLead,
            hasSubmittedSlots: false,
            slaDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });

        // If stage was booked, cancel confirmed booking(s) and mark RESCHEDULE_REQUIRED
        if (stage.status === "BOOKED") {
          for (const b of stage.bookings) {
            if (b.outlookEventId) {
              eventsToCancel.push(b.outlookEventId);
            }
            await tx.booking.update({
              where: { id: b.id },
              data: {
                status: "CANCELLED_BY_RECRUITER",
                cancelReason: "Panelist hot-swapped; rescheduling required.",
              },
            });
          }
          await tx.interviewStage.update({
            where: { id: stageId },
            data: { status: "RESCHEDULE_REQUIRED" },
          });
        }
      });

      // Cancel stale Outlook event(s) outside the DB transaction
      for (const evtId of eventsToCancel) {
        await calendarService.cancelMeetingEvent(
          stage.loop.recruiter.email,
          evtId,
          "Panelist hot-swapped; rescheduling required."
        );
      }

      // Notify replacement interviewer outside the DB transaction
      if (stage.status !== "LOCKED") {
        const cfg = await prisma.systemConfig.findUnique({
          where: { id: "global_default" },
          select: { panelistSlotResponseSlaHours: true },
        });
        await notifyPanelistToSubmitSlots({
          panelistId: newPanelistId,
          stageId,
          stageTitle: stage.title,
          candidateName: stage.loop.candidateName,
          slaHours: cfg?.panelistSlotResponseSlaHours ?? 24,
          type: "PANELIST_SWAPPED",
        }).catch((err) => console.warn("[Swap] Notification failed:", err));
      }

      return NextResponse.json({
        success: true,
        message: "Panelist swapped successfully. Stage updated.",
      });
    }

    // 3. Recruiter Override: Use Raw Outlook Free/Busy (Edge Case 1 & 5)
    if (action === "override_outlook") {
      const stage = await prisma.interviewStage.findUnique({ where: { id: stageId } });
      if (!stage) {
        return NextResponse.json({ success: false, error: "Stage not found." }, { status: 404 });
      }
      const currentVal = stage.allowOutlookFallback;

      const updated = await prisma.interviewStage.update({
        where: { id: stageId },
        data: {
          allowOutlookFallback: !currentVal,
          status: stage.status === "AWAITING_PANELIST_SLOTS" ? "READY_FOR_CANDIDATE" : stage.status,
        },
      });

      return NextResponse.json({
        success: true,
        message: !currentVal
          ? "Full Outlook calendar enabled."
          : "Full Outlook calendar disabled.",
        stage: updated,
      });
    }

    // 4. Cascade Shift Subsequent Stages (Edge Case 5)
    if (action === "cascade_shift") {
      const days = Number(shiftDays) || 2;
      const msToShift = days * 24 * 60 * 60 * 1000;

      const stage = await prisma.interviewStage.findUnique({
        where: { id: stageId },
        include: { loop: { include: { stages: true } } },
      });

      if (!stage) {
        return NextResponse.json({ success: false, error: "Stage not found" }, { status: 404 });
      }

      await prisma.$transaction(async (tx) => {
        // Extend loop date range end
        const newLoopEnd = new Date(stage.loop.dateRangeEnd.getTime() + msToShift);
        await tx.interviewLoop.update({
          where: { id: stage.loopId },
          data: { dateRangeEnd: newLoopEnd },
        });

        // Shift marked windows for this stage and subsequent stages
        const laterStages = stage.loop.stages.filter((s) => s.stageOrder >= stage.stageOrder);
        for (const ls of laterStages) {
          const windows = await tx.panelistMarkedWindow.findMany({ where: { stageId: ls.id } });
          for (const w of windows) {
            await tx.panelistMarkedWindow.update({
              where: { id: w.id },
              data: {
                startTime: new Date(w.startTime.getTime() + msToShift),
                endTime: new Date(w.endTime.getTime() + msToShift),
              },
            });
          }
        }
      });

      return NextResponse.json({
        success: true,
        message: `Shifted timeline forward by ${days} days.`,
      });
    }

    // 5. Allow Out-of-Order Stage Execution (Edge Case 5)
    if (action === "toggle_strict_order") {
      const stage = await prisma.interviewStage.findUnique({
        where: { id: stageId },
        include: {
          loop: { select: { candidateName: true } },
          panelists: { select: { panelistId: true, hasSubmittedSlots: true } },
        },
      });
      if (!stage) {
        return NextResponse.json({ success: false, error: "Stage not found." }, { status: 404 });
      }
      const currentVal = stage.isStrictOrder;
      const wasLocked = stage.status === "LOCKED";

      const updated = await prisma.interviewStage.update({
        where: { id: stageId },
        data: {
          isStrictOrder: !currentVal,
          status: wasLocked ? "AWAITING_PANELIST_SLOTS" : stage.status,
        },
      });

      if (wasLocked) {
        const cfg = await prisma.systemConfig.findUnique({
          where: { id: "global_default" },
          select: { panelistSlotResponseSlaHours: true },
        });
        for (const sp of stage.panelists) {
          if (!sp.hasSubmittedSlots) {
            await notifyPanelistToSubmitSlots({
              panelistId: sp.panelistId,
              stageId: stage.id,
              stageTitle: stage.title,
              candidateName: stage.loop.candidateName,
              slaHours: cfg?.panelistSlotResponseSlaHours ?? 24,
              type: "STAGE_UNLOCKED",
            }).catch((err) => console.warn("[Unlock] Notification failed:", err));
          }
        }
      }

      return NextResponse.json({
        success: true,
        message: `Strict stage order enforcement set to ${!currentVal}`,
        stage: updated,
      });
    }

    return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to process stage action") },
      { status: 500 }
    );
  }
}
