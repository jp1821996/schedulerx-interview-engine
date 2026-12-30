import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { calendarService } from "@/lib/microsoft-graph";
import { resolveConfig } from "@/lib/config-resolver";
import { getErrorMessage, OutlookScheduleItem } from "@/lib/types";
import type { PanelistMarkedWindow } from "@prisma/client";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const panelistId = searchParams.get("panelistId");

    // If no panelistId, list all panelists
    if (!panelistId) {
      const panelists = await prisma.user.findMany({
        where: { role: "PANELIST" },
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

    const panelist = await prisma.user.findUnique({
      where: { id: panelistId },
      include: {
        assignedStages: {
          include: {
            stage: {
              include: {
                loop: true,
                panelists: { include: { panelist: true } },
                markedWindows: true,
                bookings: true,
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
  try {
    const body = await req.json();
    const { action, stageId, panelistId, windows = [] } = body;

    if (!stageId || !panelistId) {
      return NextResponse.json(
        { success: false, error: "stageId and panelistId are required." },
        { status: 400 }
      );
    }

    const stage = await prisma.interviewStage.findUnique({
      where: { id: stageId },
      include: { loop: true, panelists: true },
    });

    if (!stage) {
      return NextResponse.json({ success: false, error: "Stage not found." }, { status: 404 });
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

      const templateBlocks: { dayOfWeek: number; startHour: number; startMinute: number; endHour: number; endMinute: number }[] =
        JSON.parse(panelist.weeklyTemplateJson);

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
    await prisma.$transaction(async (tx) => {
      // Clear previous marked windows
      await tx.panelistMarkedWindow.deleteMany({
        where: { stageId, panelistId },
      });

      // Insert manually curated windows
      for (const w of windows) {
        await tx.panelistMarkedWindow.create({
          data: {
            stageId,
            panelistId,
            startTime: new Date(w.startTime),
            endTime: new Date(w.endTime),
            isTemplateApplied: false,
          },
        });
      }

      // Mark panelist as submitted
      await tx.stagePanelist.updateMany({
        where: { stageId, panelistId },
        data: { hasSubmittedSlots: true },
      });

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
    });

    return NextResponse.json({
      success: true,
      message: `Successfully saved ${windows.length} curated availability windows.`,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to update availability") },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const { panelistId, customMaxInterviewsPerDay, customMaxInterviewsPerWeek, customBufferMinutes, treatTentativeAsBusy } = body;

    if (!panelistId) {
      return NextResponse.json({ success: false, error: "panelistId is required." }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id: panelistId },
      data: {
        customMaxInterviewsPerDay: customMaxInterviewsPerDay !== undefined ? Number(customMaxInterviewsPerDay) : undefined,
        customMaxInterviewsPerWeek: customMaxInterviewsPerWeek !== undefined ? Number(customMaxInterviewsPerWeek) : undefined,
        customBufferMinutes: customBufferMinutes !== undefined ? Number(customBufferMinutes) : undefined,
        treatTentativeAsBusy: treatTentativeAsBusy !== undefined ? Boolean(treatTentativeAsBusy) : undefined,
      },
    });

    return NextResponse.json({ success: true, user: updated });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to update panelist preferences") },
      { status: 500 }
    );
  }
}
