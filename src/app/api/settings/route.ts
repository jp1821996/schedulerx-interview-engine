import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getGlobalConfig } from "@/lib/config-resolver";
import { prisma } from "@/lib/prisma";
import { getErrorMessage } from "@/lib/types";

export async function GET() {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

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

function parseBoundedInt(
  value: unknown,
  label: string,
  min: number,
  max: number
): { ok: true; value: number } | { ok: false; error: string } {
  const num = Number(value);
  if (value === undefined || value === null || value === "" || !Number.isFinite(num)) {
    return { ok: false, error: `${label} must be a valid number.` };
  }
  const rounded = Math.round(num);
  if (rounded < min || rounded > max) {
    return { ok: false, error: `${label} must be between ${min} and ${max}.` };
  }
  return { ok: true, value: rounded };
}

export async function POST(req: Request) {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();

    const duration = parseBoundedInt(body.defaultInterviewDurationMins, "defaultInterviewDurationMins", 15, 240);
    const buffer = parseBoundedInt(body.defaultBufferMinutes, "defaultBufferMinutes", 0, 120);
    const maxDay = parseBoundedInt(body.defaultMaxInterviewsPerDay, "defaultMaxInterviewsPerDay", 1, 10);
    const maxWeek = parseBoundedInt(body.defaultMaxInterviewsPerWeek, "defaultMaxInterviewsPerWeek", 1, 40);
    const leadTime = parseBoundedInt(body.minBookingLeadTimeHours, "minBookingLeadTimeHours", 0, 72);
    const rescheduleCutoff = parseBoundedInt(body.candidateRescheduleCutoffHours, "candidateRescheduleCutoffHours", 1, 72);
    const maxReschedules = parseBoundedInt(body.maxCandidateSelfReschedules, "maxCandidateSelfReschedules", 0, 5);
    const slotSla = parseBoundedInt(body.panelistSlotResponseSlaHours, "panelistSlotResponseSlaHours", 1, 168);
    const urgentSla = parseBoundedInt(body.urgentRescheduleSlaHours, "urgentRescheduleSlaHours", 1, 72);
    const maxGap = parseBoundedInt(body.maxSequentialGapMinutes, "maxSequentialGapMinutes", 0, 60);

    const checks = [duration, buffer, maxDay, maxWeek, leadTime, rescheduleCutoff, maxReschedules, slotSla, urgentSla, maxGap];
    const failed = checks.find((c): c is { ok: false; error: string } => !c.ok);
    if (failed) {
      return NextResponse.json({ success: false, error: failed.error }, { status: 400 });
    }

    if ((maxWeek as { ok: true; value: number }).value < (maxDay as { ok: true; value: number }).value) {
      return NextResponse.json(
        { success: false, error: "defaultMaxInterviewsPerWeek cannot be less than defaultMaxInterviewsPerDay." },
        { status: 400 }
      );
    }

    const updated = await prisma.systemConfig.update({
      where: { id: "global_default" },
      data: {
        defaultInterviewDurationMins: (duration as { ok: true; value: number }).value,
        defaultBufferMinutes: (buffer as { ok: true; value: number }).value,
        defaultMaxInterviewsPerDay: (maxDay as { ok: true; value: number }).value,
        defaultMaxInterviewsPerWeek: (maxWeek as { ok: true; value: number }).value,
        minBookingLeadTimeHours: (leadTime as { ok: true; value: number }).value,
        candidateRescheduleCutoffHours: (rescheduleCutoff as { ok: true; value: number }).value,
        maxCandidateSelfReschedules: (maxReschedules as { ok: true; value: number }).value,
        panelistSlotResponseSlaHours: (slotSla as { ok: true; value: number }).value,
        urgentRescheduleSlaHours: (urgentSla as { ok: true; value: number }).value,
        treatTentativeAsBusy: Boolean(body.treatTentativeAsBusy),
        ignoreAllDayBusyBanners: Boolean(body.ignoreAllDayBusyBanners),
        autoFallbackToOutlookOnSlaExpiry: Boolean(body.autoFallbackToOutlookOnSlaExpiry),
        maxSequentialGapMinutes: (maxGap as { ok: true; value: number }).value,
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
