import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { performPreFlightFeasibilityScan } from "@/lib/scheduler";
import { notifyPanelistToSubmitSlots } from "@/lib/notifications";
import { getErrorMessage } from "@/lib/types";

export async function GET() {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const loops = await prisma.interviewLoop.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        recruiter: true,
        stages: {
          orderBy: { stageOrder: "asc" },
          include: {
            panelists: { include: { panelist: true } },
            markedWindows: true,
            bookings: { orderBy: { attemptNumber: "desc" } },
          },
        },
      },
    });

    // Augment each stage with pre-flight feasibility scan data
    const enrichedLoops = await Promise.all(
      loops.map(async (loop) => {
        const enrichedStages = await Promise.all(
          loop.stages.map(async (stage) => {
            let feasibility = null;
            try {
              feasibility = await performPreFlightFeasibilityScan(stage.id);
            } catch (err) {
              console.warn(`Feasibility scan failed for stage ${stage.id}:`, err);
            }
            return {
              ...stage,
              feasibility,
            };
          })
        );
        return {
          ...loop,
          stages: enrichedStages,
        };
      })
    );

    return NextResponse.json({ success: true, loops: enrichedLoops });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to fetch interview loops") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();

    const {
      title,
      candidateName,
      candidateEmail,
      candidatePhone,
      targetTimezone = "Asia/Kolkata",
      dateRangeStart,
      dateRangeEnd,
      format,
      recruiterId,
      stages = [],
    } = body;

    const VALID_FORMATS = ["ONE_ON_ONE", "PANEL", "SAME_DAY_SEQUENTIAL", "GATE_KEPT_MULTI_STAGE"];

    if (!title || !candidateName || !candidateEmail || !dateRangeStart || !dateRangeEnd) {
      return NextResponse.json(
        { success: false, error: "Missing required fields for interview loop." },
        { status: 400 }
      );
    }

    let resolvedRecruiterId = recruiterId;
    if (!resolvedRecruiterId) {
      const defaultRecruiter = await prisma.user.findFirst({
        where: { role: { in: ["RECRUITER", "ADMIN"] } },
        select: { id: true },
      });
      resolvedRecruiterId = defaultRecruiter?.id;
    }

    if (!resolvedRecruiterId) {
      return NextResponse.json(
        { success: false, error: "No recruiter account found to own this interview loop." },
        { status: 400 }
      );
    }

    if (!VALID_FORMATS.includes(format)) {
      return NextResponse.json(
        { success: false, error: `Invalid loop format "${format}".` },
        { status: 400 }
      );
    }

    const startDate = new Date(dateRangeStart);
    const endDate = new Date(dateRangeEnd);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
      return NextResponse.json(
        { success: false, error: "Invalid date range: end date must be after start date." },
        { status: 400 }
      );
    }

    if (!Array.isArray(stages) || stages.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one interview stage is required." },
        { status: 400 }
      );
    }

    const globalConfig = await prisma.systemConfig.findUnique({
      where: { id: "global_default" },
      select: { panelistSlotResponseSlaHours: true },
    });
    const slaHours = globalConfig?.panelistSlotResponseSlaHours ?? 24;
    const slaDeadline = new Date(Date.now() + slaHours * 60 * 60 * 1000);

    const pendingNotifications: { panelistId: string; stageId: string; stageTitle: string }[] = [];

    const newLoop = await prisma.$transaction(async (tx) => {
      const loop = await tx.interviewLoop.create({
        data: {
          title,
          candidateName,
          candidateEmail,
          candidatePhone,
          targetTimezone,
          dateRangeStart: startDate,
          dateRangeEnd: endDate,
          format,
          status: "AWAITING_PANELIST_SLOTS",
          recruiterId: resolvedRecruiterId,
        },
      });

      for (let i = 0; i < stages.length; i++) {
        const st = stages[i];
        const isFirstStage = i === 0;

        const stageStatus =
          isFirstStage || format !== "GATE_KEPT_MULTI_STAGE" ? "AWAITING_PANELIST_SLOTS" : "LOCKED";

        const stage = await tx.interviewStage.create({
          data: {
            loopId: loop.id,
            title: st.title || `Stage ${i + 1}`,
            stageOrder: i + 1,
            durationMins:
              st.durationMins !== undefined && st.durationMins !== null && Number.isFinite(Number(st.durationMins))
                ? Math.max(15, Math.min(240, Math.round(Number(st.durationMins))))
                : 60,
            bufferMinutes:
              st.bufferMinutes !== undefined && st.bufferMinutes !== null && st.bufferMinutes !== "" && Number.isFinite(Number(st.bufferMinutes))
                ? Math.max(0, Math.min(120, Math.round(Number(st.bufferMinutes))))
                : null,
            maxSequentialGapMins:
              st.maxSequentialGapMins !== undefined && st.maxSequentialGapMins !== null && st.maxSequentialGapMins !== "" && Number.isFinite(Number(st.maxSequentialGapMins))
                ? Math.max(0, Math.min(120, Math.round(Number(st.maxSequentialGapMins))))
                : null,
            isStrictOrder: st.isStrictOrder ?? true,
            status: stageStatus,
          },
        });

        const panelistIds: string[] = st.panelistIds || [];
        for (let pIdx = 0; pIdx < panelistIds.length; pIdx++) {
          await tx.stagePanelist.create({
            data: {
              stageId: stage.id,
              panelistId: panelistIds[pIdx],
              isLead: pIdx === 0,
              hasSubmittedSlots: false,
              slaDeadline: stageStatus === "LOCKED" ? null : slaDeadline,
            },
          });
          if (stageStatus !== "LOCKED") {
            pendingNotifications.push({
              panelistId: panelistIds[pIdx],
              stageId: stage.id,
              stageTitle: stage.title,
            });
          }
        }
      }

      return loop;
    });

    // Dispatch in-app / email notifications outside the DB transaction
    for (const target of pendingNotifications) {
      await notifyPanelistToSubmitSlots({
        panelistId: target.panelistId,
        stageId: target.stageId,
        stageTitle: target.stageTitle,
        candidateName,
        slaHours,
        type: "STAGE_ASSIGNED",
      }).catch((err) => console.warn("[CreateLoop] Notification failed:", err));
    }

    return NextResponse.json({
      success: true,
      loop: newLoop,
      notifiedCount: pendingNotifications.length,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to create loop") },
      { status: 500 }
    );
  }
}
