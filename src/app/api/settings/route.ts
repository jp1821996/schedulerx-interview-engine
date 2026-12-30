import { NextResponse } from "next/server";
import { getGlobalConfig } from "@/lib/config-resolver";
import { prisma } from "@/lib/prisma";
import { getErrorMessage } from "@/lib/types";

export async function GET() {
  try {
    const config = await getGlobalConfig();
    return NextResponse.json({ success: true, config });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to fetch settings") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const updated = await prisma.systemConfig.update({
      where: { id: "global_default" },
      data: {
        defaultInterviewDurationMins: Number(body.defaultInterviewDurationMins),
        defaultBufferMinutes: Number(body.defaultBufferMinutes),
        defaultMaxInterviewsPerDay: Number(body.defaultMaxInterviewsPerDay),
        defaultMaxInterviewsPerWeek: Number(body.defaultMaxInterviewsPerWeek),
        minBookingLeadTimeHours: Number(body.minBookingLeadTimeHours),
        candidateRescheduleCutoffHours: Number(body.candidateRescheduleCutoffHours),
        maxCandidateSelfReschedules: Number(body.maxCandidateSelfReschedules),
        panelistSlotResponseSlaHours: Number(body.panelistSlotResponseSlaHours),
        urgentRescheduleSlaHours: Number(body.urgentRescheduleSlaHours),
        treatTentativeAsBusy: Boolean(body.treatTentativeAsBusy),
        ignoreAllDayBusyBanners: Boolean(body.ignoreAllDayBusyBanners),
        autoFallbackToOutlookOnSlaExpiry: Boolean(body.autoFallbackToOutlookOnSlaExpiry),
        maxSequentialGapMinutes: Number(body.maxSequentialGapMinutes),
        enforceStrictStageOrder: Boolean(body.enforceStrictStageOrder),
      },
    });

    return NextResponse.json({ success: true, config: updated });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to update settings") },
      { status: 500 }
    );
  }
}
