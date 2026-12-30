import { NextResponse } from "next/server";
import { rescheduleStageBooking } from "@/lib/saga-booking";
import { getErrorMessage } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { bookingId, newStartTimeUTC, newEndTimeUTC, rescheduleReason, isRecruiterOverride } = body;

    if (!bookingId || !newStartTimeUTC || !newEndTimeUTC) {
      return NextResponse.json(
        { success: false, error: "bookingId, newStartTimeUTC, and newEndTimeUTC are required." },
        { status: 400 }
      );
    }

    const result = await rescheduleStageBooking({
      bookingId,
      newStartTimeUTC,
      newEndTimeUTC,
      rescheduleReason,
      isRecruiterOverride,
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Rescheduling failed.") },
      { status: 500 }
    );
  }
}
