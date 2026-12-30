import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { performPreFlightFeasibilityScan } from "@/lib/scheduler";
import { getErrorMessage } from "@/lib/types";

export async function GET() {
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

    if (!title || !candidateName || !candidateEmail || !dateRangeStart || !dateRangeEnd || !recruiterId) {
      return NextResponse.json(
        { success: false, error: "Missing required fields for interview loop." },
        { status: 400 }
      );
    }

    const newLoop = await prisma.$transaction(async (tx) => {
      const loop = await tx.interviewLoop.create({
        data: {
          title,
          candidateName,
          candidateEmail,
          candidatePhone,
          targetTimezone,
          dateRangeStart: new Date(dateRangeStart),
          dateRangeEnd: new Date(dateRangeEnd),
          format,
          status: "AWAITING_PANELIST_SLOTS",
          recruiterId,
        },
      });

      for (let i = 0; i < stages.length; i++) {
        const st = stages[i];
        const isFirstStage = i === 0;

        const stage = await tx.interviewStage.create({
          data: {
            loopId: loop.id,
            title: st.title || `Stage ${i + 1}`,
            stageOrder: i + 1,
            durationMins: st.durationMins || 60,
            bufferMinutes: st.bufferMinutes || null,
            maxSequentialGapMins: st.maxSequentialGapMins || null,
            isStrictOrder: st.isStrictOrder ?? true,
            status: isFirstStage || format !== "GATE_KEPT_MULTI_STAGE" ? "AWAITING_PANELIST_SLOTS" : "LOCKED",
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
              slaDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
        }
      }

      return loop;
    });

    return NextResponse.json({ success: true, loop: newLoop });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to create loop") },
      { status: 500 }
    );
  }
}
