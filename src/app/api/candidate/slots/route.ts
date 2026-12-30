import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isGraphMockMode } from "@/lib/auth";
import { computeCandidateSlotsForStage, computeContiguousSequentialSlots } from "@/lib/scheduler";
import { resolveConfig } from "@/lib/config-resolver";
import { getErrorMessage, TimeSlot } from "@/lib/types";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const bookingToken = searchParams.get("token");

    if (!bookingToken) {
      return NextResponse.json(
        { success: false, error: "Booking token is required." },
        { status: 400 }
      );
    }

    const stage = await prisma.interviewStage.findUnique({
      where: { bookingToken },
      include: {
        loop: {
          include: {
            recruiter: true,
            stages: { orderBy: { stageOrder: "asc" } },
          },
        },
        panelists: { include: { panelist: true } },
        bookings: { orderBy: { attemptNumber: "desc" } },
      },
    });

    if (!stage) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired booking link." },
        { status: 404 }
      );
    }

    const loop = stage.loop;
    const config = await resolveConfig({
      stageId: stage.id,
      loopId: loop.id,
      panelistIds: stage.panelists.map((sp) => sp.panelistId),
    });

    // Check if stage is locked
    if (stage.status === "LOCKED") {
      return NextResponse.json({
        success: false,
        error: "This interview stage is currently locked pending completion of earlier evaluation rounds.",
        isLocked: true,
      });
    }

    // Check if stage has an active confirmed booking
    const activeBooking = stage.bookings.find((b) => b.status === "CONFIRMED");

    let slots: TimeSlot[] = [];
    const isSequentialLoop = loop.format === "SAME_DAY_SEQUENTIAL";

    if (isSequentialLoop) {
      slots = await computeContiguousSequentialSlots(loop.id);
    } else {
      slots = await computeCandidateSlotsForStage(stage.id);
    }

    return NextResponse.json({
      success: true,
      stage: {
        id: stage.id,
        title: stage.title,
        stageOrder: stage.stageOrder,
        durationMins: stage.durationMins,
        status: stage.status,
        bookingToken: stage.bookingToken,
      },
      loop: {
        id: loop.id,
        title: loop.title,
        candidateName: loop.candidateName,
        candidateEmail: loop.candidateEmail,
        format: loop.format,
        targetTimezone: loop.targetTimezone,
        recruiterName: loop.recruiter.name,
        recruiterEmail: loop.recruiter.email,
        dateRangeStart: loop.dateRangeStart.toISOString(),
        dateRangeEnd: loop.dateRangeEnd.toISOString(),
      },
      config: {
        minBookingLeadTimeHours: config.minBookingLeadTimeHours,
        candidateRescheduleCutoffHours: config.candidateRescheduleCutoffHours,
        maxCandidateSelfReschedules: config.maxCandidateSelfReschedules,
      },
      activeBooking: activeBooking
        ? {
            id: activeBooking.id,
            attemptNumber: activeBooking.attemptNumber,
            startTime: activeBooking.startTime.toISOString(),
            endTime: activeBooking.endTime.toISOString(),
            teamsMeetingUrl: activeBooking.teamsMeetingUrl,
            status: activeBooking.status,
          }
        : null,
      isSequentialLoop,
      allowDemoReset: isGraphMockMode() || process.env.ALLOW_DEMO_RESET === "true",
      slots,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to load candidate booking slots.") },
      { status: 500 }
    );
  }
}
