import { NextResponse } from "next/server";
import { isGraphMockMode, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getErrorMessage } from "@/lib/types";

export async function POST(req: Request) {
  if (!isGraphMockMode() && process.env.ALLOW_DEMO_RESET !== "true") {
    return NextResponse.json(
      { success: false, error: "Demo stage reset is disabled in live mode." },
      { status: 403 }
    );
  }

  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const { bookingToken } = body;

    if (!bookingToken) {
      return NextResponse.json(
        { success: false, error: "Booking token is required." },
        { status: 400 }
      );
    }

    const stage = await prisma.interviewStage.findUnique({
      where: { bookingToken },
      include: { bookings: true, loop: true },
    });

    if (!stage) {
      return NextResponse.json(
        { success: false, error: "Interview stage not found." },
        { status: 404 }
      );
    }

    // Delete existing bookings for this stage to restore open candidate slot selection
    await prisma.booking.deleteMany({
      where: { stageId: stage.id },
    });

    // Reset stage status back to READY_FOR_CANDIDATE
    await prisma.interviewStage.update({
      where: { id: stage.id },
      data: { status: "READY_FOR_CANDIDATE" },
    });

    return NextResponse.json({
      success: true,
      message: `Stage reset to READY_FOR_CANDIDATE. Open slots restored for candidate testing.`,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to reset stage.") },
      { status: 500 }
    );
  }
}
