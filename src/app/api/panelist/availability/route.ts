import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { calendarService } from "@/lib/microsoft-graph";
import { resolveConfig } from "@/lib/config-resolver";
import { getErrorMessage, OutlookScheduleItem } from "@/lib/types";
import type { PanelistMarkedWindow } from "@prisma/client";

export async function GET(req: Request) {
  const auth = await requireRole(["PANELIST", "RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const panelistId = searchParams.get("panelistId");

    // If no panelistId, list active panelists (scoped to self for signed-in panelists)
    if (!panelistId) {
      const panelists = await prisma.user.findMany({
        where:
          !auth.bypassed && auth.user.role === "PANELIST"
            ? { id: auth.user.id }
            : {
                OR: [
                  { role: "PANELIST" },
                  { isPanelist: true },
                  { weeklyTemplateJson: { not: null } },
                  { assignedStages: { some: {} } },
                ],
              },
        select: {
          id: true,
          name: true,
          email: true,
          title: true,
          department: true,
          timezone: true,
          avatarUrl: true,
          customMaxInterviewsPerDay: true,
          customMaxInterviewsPerWeek: true,
          customBufferMinutes: true,
          treatTentativeAsBusy: true,
          weeklyTemplateJson: true,
        },
      });
      return NextResponse.json({ success: true, panelists });
    }

    if (!auth.bypassed && auth.user.role === "PANELIST" && auth.user.id !== panelistId) {
      return NextResponse.json(
        { success: false, error: "Forbidden: panelists can only view their own availability." },
        { status: 403 }
      );
    }

    const panelist = await prisma.user.findUnique({
      where: { id: panelistId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        title: true,
        department: true,
        timezone: true,
        avatarUrl: true,
        customMaxInterviewsPerDay: true,
        customMaxInterviewsPerWeek: true,
        customBufferMinutes: true,
        treatTentativeAsBusy: true,
        weeklyTemplateJson: true,
        assignedStages: {
          include: {
            stage: {
              include: {
                loop: true,
                panelists: {
                  include: {
                    panelist: {
                      select: {
                        id: true,
                        name: true,
                        email: true,
                        title: true,
                        department: true,
                        timezone: true,
                        avatarUrl: true,
                        customMaxInterviewsPerDay: true,
                        customMaxInterviewsPerWeek: true,
                        customBufferMinutes: true,
                        treatTentativeAsBusy: true,
                        weeklyTemplateJson: true,
                      },
                    },
                  },
                },
                markedWindows: true,
                bookings: {
                  select: {
                    id: true,
                    attemptNumber: true,
                    startTime: true,
                    endTime: true,
                    status: true,
                  },
                },
              },
            },
          },
        },
        markedWindows: true,
      },
    });

    if (!panelist) {
      return NextResponse.json({ success: false, error: "Panelist not found" }, { status: 404 });
    }

    // For the active/first assigned stage (or target stage), fetch live Outlook schedule
    const stageId = searchParams.get("stageId");
    let targetStage = panelist.assignedStages.find((as) => as.stageId === stageId)?.stage;
    if (!targetStage && panelist.assignedStages.length > 0) {
      targetStage = panelist.assignedStages[0].stage;
    }

    let outlookSchedule: OutlookScheduleItem[] = [];
    let coPanelistWindows: PanelistMarkedWindow[] = [];

    if (targetStage) {
      const config = await resolveConfig({
        stageId: targetStage.id,
        loopId: targetStage.loopId,
        panelistId: panelist.id,
      });

      const start = targetStage.loop.dateRangeStart.toISOString();
      const end = targetStage.loop.dateRangeEnd.toISOString();

      outlookSchedule = await calendarService.getUserSchedule(panelist.email, start, end, config);

      // Edge Case 1: Fetch Co-Panelist Marked Windows for Green Highlight Guide
      coPanelistWindows = targetStage.markedWindows.filter((w) => w.panelistId !== panelist.id);
    } else {
      // First-run preview: when panelist has no assigned stages yet, query rolling 7 days
      const config = await resolveConfig({ panelistId: panelist.id });
      const now = new Date();
      const rollingEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      outlookSchedule = await calendarService.getUserSchedule(
        panelist.email,
        now.toISOString(),
        rollingEnd.toISOString(),
        config
      );
    }

    return NextResponse.json({
      success: true,
      panelist,
      targetStage,
      outlookSchedule,
      coPanelistWindows,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to fetch panelist availability") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireRole(["PANELIST", "RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const { action, stageId, panelistId, windows = [] } = body;

    if (!stageId || !panelistId) {
      return NextResponse.json(
        { success: false, error: "stageId and panelistId are required." },
        { status: 400 }
      );
    }

    if (!auth.bypassed && auth.user.role === "PANELIST" && auth.user.id !== panelistId) {
      return NextResponse.json(
        { success: false, error: "Forbidden: panelists can only update their own availability." },
        { status: 403 }
      );
    }

    const stage = await prisma.interviewStage.findUnique({
      where: { id: stageId },
      include: { loop: true, panelists: true },
    });

    if (!stage) {
      return NextResponse.json({ success: false, error: "Stage not found." }, { status: 404 });
    }

    const assignment = stage.panelists.find((sp) => sp.panelistId === panelistId);
    if (!assignment) {
      return NextResponse.json(
        { success: false, error: "Panelist is not assigned to this interview stage." },
        { status: 403 }
      );
    }

    // 1. One-click Apply Weekly Template (Edge Case 2)
    if (action === "apply_template") {
      const panelist = await prisma.user.findUnique({ where: { id: panelistId } });
      if (!panelist?.weeklyTemplateJson) {
        return NextResponse.json(
          { success: false, error: "No weekly template configured for this panelist." },
          { status: 400 }
        );
      }

      let templateBlocks: { dayOfWeek: number; startHour: number; startMinute: number; endHour: number; endMinute: number }[];
      try {
        const parsed = JSON.parse(panelist.weeklyTemplateJson);
        if (!Array.isArray(parsed)) {
          throw new Error("Template must be an array.");
        }
        templateBlocks = parsed;
      } catch {
        return NextResponse.json(
          { success: false, error: "Stored weekly template JSON is invalid." },
          { status: 400 }
        );
      }

      const generatedWindows: { startTime: Date; endTime: Date }[] = [];
      const current = new Date(stage.loop.dateRangeStart);
      current.setUTCHours(0, 0, 0, 0);
      const endBoundary = new Date(stage.loop.dateRangeEnd);

      while (current <= endBoundary) {
        const currentDayOfWeek = current.getUTCDay();
        const matchingTemplates = templateBlocks.filter((t) => t.dayOfWeek === currentDayOfWeek);

        for (const tmpl of matchingTemplates) {
          const wStart = new Date(current);
          wStart.setUTCHours(tmpl.startHour, tmpl.startMinute, 0, 0);

          const wEnd = new Date(current);
          wEnd.setUTCHours(tmpl.endHour, tmpl.endMinute, 0, 0);

          // Handle midnight crossover if end hour is less than or equal to start hour
          if (wEnd <= wStart) {
            wEnd.setUTCDate(wEnd.getUTCDate() + 1);
          }

          if (wEnd > stage.loop.dateRangeStart && wStart < stage.loop.dateRangeEnd) {
            generatedWindows.push({ startTime: wStart, endTime: wEnd });
          }
        }
        current.setUTCDate(current.getUTCDate() + 1);
      }

      await prisma.$transaction(async (tx) => {
        // Clear previous marked windows for this stage & panelist
        await tx.panelistMarkedWindow.deleteMany({
          where: { stageId, panelistId },
        });

        // Insert generated template windows
        for (const gw of generatedWindows) {
          await tx.panelistMarkedWindow.create({
            data: {
              stageId,
              panelistId,
              startTime: gw.startTime,
              endTime: gw.endTime,
              isTemplateApplied: true,
            },
          });
        }

        // Mark panelist hasSubmittedSlots
        await tx.stagePanelist.updateMany({
          where: { stageId, panelistId },
          data: { hasSubmittedSlots: true },
        });

        // Check if all panelists on this stage have now submitted
        const allSPs = await tx.stagePanelist.findMany({ where: { stageId } });
        const allSubmitted = allSPs.every((sp) => sp.panelistId === panelistId || sp.hasSubmittedSlots);
        if (allSubmitted && stage.status === "AWAITING_PANELIST_SLOTS") {
          await tx.interviewStage.update({
            where: { id: stageId },
            data: { status: "READY_FOR_CANDIDATE" },
          });
          await tx.interviewLoop.update({
            where: { id: stage.loopId },
            data: { status: "READY_FOR_CANDIDATE" },
          });
        }
      });

      return NextResponse.json({
        success: true,
        message: `Applied weekly template (${generatedWindows.length} blocks created).`,
      });
    }

    // 2. Manual Curated Slot Submission
    if (!Array.isArray(windows)) {
      return NextResponse.json(
        { success: false, error: "windows must be an array." },
        { status: 400 }
      );
    }

    const parsedWindows: { startTime: Date; endTime: Date }[] = [];
    for (const w of windows) {
      const startTime = new Date(w.startTime);
      const endTime = new Date(w.endTime);
      if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime()) || endTime <= startTime) {
        return NextResponse.json(
          { success: false, error: "Each availability window must have valid startTime and endTime (end > start)." },
          { status: 400 }
        );
      }
      parsedWindows.push({ startTime, endTime });
    }

    const hasWindows = parsedWindows.length > 0;

    await prisma.$transaction(async (tx) => {
      // Clear previous marked windows
      await tx.panelistMarkedWindow.deleteMany({
        where: { stageId, panelistId },
      });

      // Insert manually curated windows
      for (const w of parsedWindows) {
        await tx.panelistMarkedWindow.create({
          data: {
            stageId,
            panelistId,
            startTime: w.startTime,
            endTime: w.endTime,
            isTemplateApplied: false,
          },
        });
      }

      // Mark submission status accurately (0 windows clears submission)
      await tx.stagePanelist.updateMany({
        where: { stageId, panelistId },
        data: { hasSubmittedSlots: hasWindows },
      });

      if (hasWindows) {
        // Check if all panelists on this stage have submitted
        const allSPs = await tx.stagePanelist.findMany({ where: { stageId } });
        const allSubmitted = allSPs.every((sp) => sp.panelistId === panelistId || sp.hasSubmittedSlots);
        if (allSubmitted && stage.status === "AWAITING_PANELIST_SLOTS") {
          await tx.interviewStage.update({
            where: { id: stageId },
            data: { status: "READY_FOR_CANDIDATE" },
          });
          await tx.interviewLoop.update({
            where: { id: stage.loopId },
            data: { status: "READY_FOR_CANDIDATE" },
          });
        }
      } else if (stage.status === "READY_FOR_CANDIDATE") {
        // Clearing all offered slots reverts stage back to awaiting slots
        await tx.interviewStage.update({
          where: { id: stageId },
          data: { status: "AWAITING_PANELIST_SLOTS" },
        });
        await tx.interviewLoop.update({
          where: { id: stage.loopId },
          data: { status: "AWAITING_PANELIST_SLOTS" },
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: hasWindows
        ? `Successfully saved ${parsedWindows.length} available time slots.`
        : "Availability cleared. Stage reverted to awaiting panelist slots.",
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to update availability") },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const auth = await requireRole(["PANELIST", "RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const { panelistId, customMaxInterviewsPerDay, customMaxInterviewsPerWeek, customBufferMinutes, treatTentativeAsBusy } = body;

    if (!panelistId) {
      return NextResponse.json({ success: false, error: "panelistId is required." }, { status: 400 });
    }

    if (!auth.bypassed && auth.user.role === "PANELIST" && auth.user.id !== panelistId) {
      return NextResponse.json(
        { success: false, error: "Forbidden: panelists can only update their own preferences." },
        { status: 403 }
      );
    }

    const dataToUpdate: {
      customMaxInterviewsPerDay?: number;
      customMaxInterviewsPerWeek?: number;
      customBufferMinutes?: number;
      treatTentativeAsBusy?: boolean;
    } = {};

    if (customMaxInterviewsPerDay !== undefined) {
      const val = Number(customMaxInterviewsPerDay);
      if (!Number.isFinite(val) || val < 1 || val > 10) {
        return NextResponse.json({ success: false, error: "customMaxInterviewsPerDay must be between 1 and 10." }, { status: 400 });
      }
      dataToUpdate.customMaxInterviewsPerDay = Math.round(val);
    }

    if (customMaxInterviewsPerWeek !== undefined) {
      const val = Number(customMaxInterviewsPerWeek);
      if (!Number.isFinite(val) || val < 1 || val > 40) {
        return NextResponse.json({ success: false, error: "customMaxInterviewsPerWeek must be between 1 and 40." }, { status: 400 });
      }
      dataToUpdate.customMaxInterviewsPerWeek = Math.round(val);
    }

    if (
      dataToUpdate.customMaxInterviewsPerDay !== undefined &&
      dataToUpdate.customMaxInterviewsPerWeek !== undefined &&
      dataToUpdate.customMaxInterviewsPerWeek < dataToUpdate.customMaxInterviewsPerDay
    ) {
      return NextResponse.json(
        { success: false, error: "customMaxInterviewsPerWeek cannot be less than customMaxInterviewsPerDay." },
        { status: 400 }
      );
    }

    if (customBufferMinutes !== undefined) {
      const val = Number(customBufferMinutes);
      if (!Number.isFinite(val) || val < 0 || val > 60) {
        return NextResponse.json({ success: false, error: "customBufferMinutes must be between 0 and 60." }, { status: 400 });
      }
      dataToUpdate.customBufferMinutes = Math.round(val);
    }

    if (treatTentativeAsBusy !== undefined) {
      dataToUpdate.treatTentativeAsBusy = Boolean(treatTentativeAsBusy);
    }

    const updated = await prisma.user.update({
      where: { id: panelistId },
      data: dataToUpdate,
    });

    return NextResponse.json({ success: true, user: updated });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to update panelist preferences") },
      { status: 500 }
    );
  }
}
