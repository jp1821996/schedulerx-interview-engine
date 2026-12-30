import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordInterviewOutcome } from "@/lib/saga-booking";
import { getErrorMessage } from "@/lib/types";

export async function PATCH(req: Request) {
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

      await prisma.$transaction(async (tx) => {
        // Delete old stage assignment and old marked windows
        await tx.stagePanelist.deleteMany({
          where: { stageId, panelistId: oldPanelistId },
        });
        await tx.panelistMarkedWindow.deleteMany({
          where: { stageId, panelistId: oldPanelistId },
        });

        // Add new panelist assignment
        await tx.stagePanelist.create({
          data: {
            stageId,
            panelistId: newPanelistId,
            isLead: true,
            hasSubmittedSlots: false,
            slaDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });

        // If stage was booked, mark as RESCHEDULE_REQUIRED
        const stage = await tx.interviewStage.findUnique({ where: { id: stageId } });
        if (stage?.status === "BOOKED") {
          await tx.interviewStage.update({
            where: { id: stageId },
            data: { status: "RESCHEDULE_REQUIRED" },
          });
        }
      });

      return NextResponse.json({
        success: true,
        message: "Panelist swapped successfully. Stage updated.",
      });
    }

    // 3. Recruiter Override: Use Raw Outlook Free/Busy (Edge Case 1 & 5)
    if (action === "override_outlook") {
      const stage = await prisma.interviewStage.findUnique({ where: { id: stageId } });
      const currentVal = stage?.allowOutlookFallback || false;

      const updated = await prisma.interviewStage.update({
        where: { id: stageId },
        data: {
          allowOutlookFallback: !currentVal,
          status: stage?.status === "AWAITING_PANELIST_SLOTS" ? "READY_FOR_CANDIDATE" : stage?.status,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Outlook fallback set to ${!currentVal}`,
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
      const stage = await prisma.interviewStage.findUnique({ where: { id: stageId } });
      const currentVal = stage?.isStrictOrder ?? true;

      const updated = await prisma.interviewStage.update({
        where: { id: stageId },
        data: {
          isStrictOrder: !currentVal,
          status: stage?.status === "LOCKED" ? "AWAITING_PANELIST_SLOTS" : stage?.status,
        },
      });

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
