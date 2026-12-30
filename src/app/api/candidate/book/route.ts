import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { bookStageSlot, bookSequentialChain } from "@/lib/saga-booking";
import { getErrorMessage } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { bookingToken, startTimeUTC, endTimeUTC, candidateNotes, isSequential, rounds } = body;

    if (!bookingToken) {
      return NextResponse.json(
        { success: false, error: "Booking token is required." },
        { status: 400 }
      );
    }

    const stage = await prisma.interviewStage.findUnique({
      where: { bookingToken },
      include: { loop: true },
    });

    if (!stage) {
      return NextResponse.json(
        { success: false, error: "Invalid booking token." },
        { status: 404 }
      );
    }

    if (stage.bookingTokenExpiry && stage.bookingTokenExpiry.getTime() < Date.now()) {
      return NextResponse.json(
        { success: false, error: "This booking link has expired." },
        { status: 410 }
      );
    }

    if (stage.status === "LOCKED") {
      return NextResponse.json(
        { success: false, error: "This interview stage is currently locked." },
        { status: 403 }
      );
    }

    if (stage.status === "COMPLETED_PASSED" || stage.status === "COMPLETED_REJECTED") {
      return NextResponse.json(
        { success: false, error: "This interview stage has already been completed." },
        { status: 409 }
      );
    }

    if (isSequential && rounds && rounds.length >= 2) {
      const result = await bookSequentialChain({
        loopId: stage.loopId,
        rounds,
        candidateNotes,
      });
      return NextResponse.json(result);
    }

    if (!startTimeUTC || !endTimeUTC) {
      return NextResponse.json(
        { success: false, error: "startTimeUTC and endTimeUTC are required." },
        { status: 400 }
      );
    }

    const result = await bookStageSlot({
      stageId: stage.id,
      startTimeUTC,
      endTimeUTC,
      candidateNotes,
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Booking failed.") },
      { status: 500 }
    );
  }
}
