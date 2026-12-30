import { prisma } from "./prisma";
import { resolveConfig } from "./config-resolver";
import { calendarService } from "./microsoft-graph";
import {
  TimeInterval,
  TimeSlot,
  PreFlightFeasibilityResult,
  PanelistFeasibilityStatus,
  ContiguousRound,
} from "./types";

// =========================================================================
// INTERVAL MATHEMATICS HELPERS
// =========================================================================

/**
 * Normalizes and merges overlapping or adjacent intervals.
 */
export function mergeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: TimeInterval[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];

    if (curr.start.getTime() <= prev.end.getTime()) {
      prev.end = new Date(Math.max(prev.end.getTime(), curr.end.getTime()));
    } else {
      merged.push({ start: curr.start, end: curr.end });
    }
  }

  return merged;
}

/**
 * Returns the intersection between two lists of intervals (A ∩ B).
 */
export function intersectIntervalLists(listA: TimeInterval[], listB: TimeInterval[]): TimeInterval[] {
  const result: TimeInterval[] = [];
  const mergedA = mergeIntervals(listA);
  const mergedB = mergeIntervals(listB);

  for (const a of mergedA) {
    for (const b of mergedB) {
      const start = Math.max(a.start.getTime(), b.start.getTime());
      const end = Math.min(a.end.getTime(), b.end.getTime());

      if (start < end) {
        result.push({
          start: new Date(start),
          end: new Date(end),
        });
      }
    }
  }

  return mergeIntervals(result);
}

/**
 * Subtracts blocked intervals from base intervals: (Source \ Blocked).
 */
export function subtractIntervals(sources: TimeInterval[], blocked: TimeInterval[]): TimeInterval[] {
  let remaining = mergeIntervals(sources);
  const sortedBlocked = mergeIntervals(blocked);

  for (const block of sortedBlocked) {
    const nextRemaining: TimeInterval[] = [];

    for (const seg of remaining) {
      const segStart = seg.start.getTime();
      const segEnd = seg.end.getTime();
      const blkStart = block.start.getTime();
      const blkEnd = block.end.getTime();

      // No overlap
      if (blkEnd <= segStart || blkStart >= segEnd) {
        nextRemaining.push(seg);
        continue;
      }

      // Left remainder
      if (segStart < blkStart) {
        nextRemaining.push({
          start: new Date(segStart),
          end: new Date(Math.min(segEnd, blkStart)),
        });
      }

      // Right remainder
      if (segEnd > blkEnd) {
        nextRemaining.push({
          start: new Date(Math.max(segStart, blkEnd)),
          end: new Date(segEnd),
        });
      }
    }

    remaining = nextRemaining;
  }

  return remaining;
}

function getUtcWeekBounds(date: Date): { key: string; start: Date; end: Date } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = start.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  start.setUTCDate(start.getUTCDate() + diffToMonday);
  start.setUTCHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  end.setUTCHours(23, 59, 59, 999);

  const key = start.toISOString().split("T")[0];
  return { key, start, end };
}

/**
 * Slices continuous free intervals into discrete interview slots of `durationMins`.
 */
export function sliceIntoSlots(
  freeIntervals: TimeInterval[],
  durationMins: number,
  stepMins: number = 30
): TimeInterval[] {
  const slots: TimeInterval[] = [];
  const durationMs = durationMins * 60 * 1000;
  const stepMs = stepMins * 60 * 1000;

  for (const interval of freeIntervals) {
    let currentStart = interval.start.getTime();
    const intervalEnd = interval.end.getTime();

    while (currentStart + durationMs <= intervalEnd) {
      slots.push({
        start: new Date(currentStart),
        end: new Date(currentStart + durationMs),
      });
      currentStart += stepMs;
    }
  }

  return slots;
}

// =========================================================================
// TWO-LAYER CANDIDATE SLOT ENGINE (Intersection - Live Outlook - Buffers)
// =========================================================================

export async function computeCandidateSlotsForStage(
  stageId: string
): Promise<TimeSlot[]> {
  const stage = await prisma.interviewStage.findUnique({
    where: { id: stageId },
    include: {
      loop: { include: { stages: { include: { bookings: true } } } },
      panelists: { include: { panelist: true } },
      markedWindows: true,
      bookings: true,
    },
  });

  if (!stage) {
    throw new Error(`Stage with ID "${stageId}" not found.`);
  }

  const loop = stage.loop;
  const panelistUsers = stage.panelists.map((sp) => sp.panelist);
  const panelistIds = panelistUsers.map((p) => p.id);

  if (panelistIds.length === 0) {
    return [];
  }

  // 1. Resolve 3-Tier Cascading Config
  const config = await resolveConfig({
    stageId: stage.id,
    loopId: loop.id,
    panelistIds,
  });

  const durationMins = config.durationMins;
  const bufferMs = config.bufferMinutes * 60 * 1000;

  const windowStart = new Date(Math.max(Date.now(), loop.dateRangeStart.getTime()));
  const windowEnd = loop.dateRangeEnd;

  // -------------------------------------------------------------
  // LAYER 1: CURATED MARKED WINDOWS OR OUTLOOK FALLBACK
  // -------------------------------------------------------------
  let candidateBaseIntervals: TimeInterval[] = [];

  // Check if Recruiter Override or Stage Override allows Outlook Fallback
  const useOutlookFallback = config.allowOutlookFallback;

  if (useOutlookFallback) {
    // Treat the entire stage date range as marked for all panelists
    candidateBaseIntervals = [{ start: windowStart, end: windowEnd }];
  } else {
    // Intersect marked windows across all assigned panelists
    let intersectedMarked: TimeInterval[] | null = null;

    for (const panelist of panelistUsers) {
      const panelistMarked = stage.markedWindows
        .filter((w) => w.panelistId === panelist.id)
        .map((w) => ({ start: w.startTime, end: w.endTime }));

      if (intersectedMarked === null) {
        intersectedMarked = mergeIntervals(panelistMarked);
      } else {
        intersectedMarked = intersectIntervalLists(intersectedMarked, panelistMarked);
      }
    }

    candidateBaseIntervals = intersectIntervalLists(
      intersectedMarked || [],
      [{ start: windowStart, end: windowEnd }]
    );
  }

  if (candidateBaseIntervals.length === 0) {
    return [];
  }

  // Expand DB booking lookup to full Mon-Sun UTC weeks covering the window
  // so earlier same-day / same-week interviews always count toward fatigue caps.
  const fatigueLookupStart = getUtcWeekBounds(windowStart).start;
  const fatigueLookupEnd = getUtcWeekBounds(windowEnd).end;

  // -------------------------------------------------------------
  // LAYER 2: DEDUCTION OF LIVE OUTLOOK CONFLICTS, BUFFERS & FATIGUE
  // -------------------------------------------------------------
  const allBlockedIntervals: TimeInterval[] = [];

  for (const panelist of panelistUsers) {
    // A. Query Live / Mock Microsoft Graph Schedule
    const outlookEvents = await calendarService.getUserSchedule(
      panelist.email,
      windowStart.toISOString(),
      windowEnd.toISOString(),
      config
    );

    for (const evt of outlookEvents) {
      const evStart = new Date(evt.start);
      const evEnd = new Date(evt.end);

      // Expand with buffer
      allBlockedIntervals.push({
        start: new Date(evStart.getTime() - bufferMs),
        end: new Date(evEnd.getTime() + bufferMs),
      });
    }

    // B. Query Existing Confirmed Bookings in DB for this panelist
    const confirmedBookings = await prisma.booking.findMany({
      where: {
        stage: {
          panelists: { some: { panelistId: panelist.id } },
        },
        status: "CONFIRMED",
        endTime: { gte: fatigueLookupStart },
        startTime: { lte: fatigueLookupEnd },
      },
    });

    for (const b of confirmedBookings) {
      allBlockedIntervals.push({
        start: new Date(b.startTime.getTime() - bufferMs),
        end: new Date(b.endTime.getTime() + bufferMs),
      });
    }

    // C. Back-to-Back Fatigue Guard (Edge Case 9)
    // Enforce both maxInterviewsPerDay and maxInterviewsPerWeek
    const dailyCounts: { [dateStr: string]: number } = {};
    const weeklyCounts: { [weekKey: string]: { count: number; start: Date; end: Date } } = {};
    for (const b of confirmedBookings) {
      const dayKey = b.startTime.toISOString().split("T")[0];
      dailyCounts[dayKey] = (dailyCounts[dayKey] || 0) + 1;

      const wb = getUtcWeekBounds(b.startTime);
      if (!weeklyCounts[wb.key]) {
        weeklyCounts[wb.key] = { count: 0, start: wb.start, end: wb.end };
      }
      weeklyCounts[wb.key].count += 1;
    }

    for (const [dayKey, count] of Object.entries(dailyCounts)) {
      if (count >= config.maxInterviewsPerDay) {
        const fatigueDayStart = new Date(`${dayKey}T00:00:00.000Z`);
        const fatigueDayEnd = new Date(`${dayKey}T23:59:59.999Z`);
        allBlockedIntervals.push({ start: fatigueDayStart, end: fatigueDayEnd });
      }
    }

    for (const wk of Object.values(weeklyCounts)) {
      if (wk.count >= config.maxInterviewsPerWeek) {
        allBlockedIntervals.push({ start: wk.start, end: wk.end });
      }
    }
  }

  // -------------------------------------------------------------
  // LAYER 3: STAGE INVERSION COLLISION & ORDERING (Edge Case 5)
  // -------------------------------------------------------------
  if (config.enforceStrictStageOrder) {
    // If Stage N+1 is already booked, Stage N must finish before Stage N+1 start - buffer
    const subsequentStages = loop.stages.filter((s) => s.stageOrder > stage.stageOrder);
    for (const subStage of subsequentStages) {
      const confirmedSubBooking = subStage.bookings.find((b) => b.status === "CONFIRMED");
      if (confirmedSubBooking) {
        const capEndTime = new Date(confirmedSubBooking.startTime.getTime() - bufferMs);
        allBlockedIntervals.push({
          start: capEndTime,
          end: new Date(capEndTime.getTime() + 365 * 24 * 60 * 60 * 1000), // Block everything after
        });
      }
    }

    // If Stage N-1 was booked, Stage N cannot start before Stage N-1 end + buffer
    const priorStages = loop.stages.filter((s) => s.stageOrder < stage.stageOrder);
    for (const prevStage of priorStages) {
      const confirmedPrevBooking = prevStage.bookings.find((b) => b.status === "CONFIRMED");
      if (confirmedPrevBooking) {
        const floorStartTime = new Date(confirmedPrevBooking.endTime.getTime() + bufferMs);
        allBlockedIntervals.push({
          start: new Date(floorStartTime.getTime() - 365 * 24 * 60 * 60 * 1000), // Block everything before
          end: floorStartTime,
        });
      }
    }
  }

  // -------------------------------------------------------------
  // LAYER 4: LEAD TIME CUTOFF (Edge Case 13)
  // -------------------------------------------------------------
  const minLeadTimeCutoff = new Date(Date.now() + config.minBookingLeadTimeHours * 60 * 60 * 1000);
  allBlockedIntervals.push({
    start: new Date(0),
    end: minLeadTimeCutoff,
  });

  // Calculate free segments: Base Marked Intervals \ All Blocked
  const freeIntervals = subtractIntervals(candidateBaseIntervals, allBlockedIntervals);

  // Slice into discrete candidate-selectable slots
  const discreteSlots = sliceIntoSlots(freeIntervals, durationMins, 30);

  const panelistNames = panelistUsers.map((p) => p.name);

  return discreteSlots.map((slot) => ({
    startTime: slot.start.toISOString(),
    endTime: slot.end.toISOString(),
    stageId: stage.id,
    panelistIds,
    panelistNames,
  }));
}

// =========================================================================
// SAME-DAY BACK-TO-BACK SEQUENTIAL LOOP CHAINING (Edge Case 4 & 12)
// =========================================================================

export async function computeContiguousSequentialSlots(loopId: string): Promise<TimeSlot[]> {
  const loop = await prisma.interviewLoop.findUnique({
    where: { id: loopId },
    include: {
      stages: {
        orderBy: { stageOrder: "asc" },
        include: {
          panelists: { include: { panelist: true } },
          markedWindows: true,
          bookings: true,
        },
      },
    },
  });

  if (!loop || loop.stages.length < 2) {
    return [];
  }

  const stage1 = loop.stages[0];
  const stage2 = loop.stages[1];

  const stage1Slots = await computeCandidateSlotsForStage(stage1.id);
  const stage2Slots = await computeCandidateSlotsForStage(stage2.id);

  const maxGapMs = (stage1.maxSequentialGapMins ?? loop.overrideMaxSequentialGapMins ?? 15) * 60 * 1000;

  const contiguousChains: TimeSlot[] = [];

  for (const s1 of stage1Slots) {
    const s1End = new Date(s1.endTime).getTime();

    // Find stage2 slots on the same day that start within [s1End, s1End + maxGapMs]
    for (const s2 of stage2Slots) {
      const s2Start = new Date(s2.startTime).getTime();
      const gapMs = s2Start - s1End;

      if (gapMs >= 0 && gapMs <= maxGapMs) {
        const rounds: ContiguousRound[] = [
          {
            stageId: stage1.id,
            stageTitle: stage1.title,
            stageOrder: stage1.stageOrder,
            startTime: s1.startTime,
            endTime: s1.endTime,
            durationMins: stage1.durationMins,
            panelistIds: s1.panelistIds,
            panelistNames: s1.panelistNames || [],
          },
          {
            stageId: stage2.id,
            stageTitle: stage2.title,
            stageOrder: stage2.stageOrder,
            startTime: s2.startTime,
            endTime: s2.endTime,
            durationMins: stage2.durationMins,
            panelistIds: s2.panelistIds,
            panelistNames: s2.panelistNames || [],
          },
        ];

        contiguousChains.push({
          startTime: s1.startTime,
          endTime: s2.endTime,
          isBackToBackChain: true,
          panelistIds: Array.from(new Set([...s1.panelistIds, ...s2.panelistIds])),
          panelistNames: Array.from(new Set([...(s1.panelistNames || []), ...(s2.panelistNames || [])])),
          rounds,
        });
      }
    }
  }

  return contiguousChains;
}

// =========================================================================
// PRE-FLIGHT OUTLOOK FEASIBILITY SCAN (Edge Case 1 & 6)
// =========================================================================

export async function performPreFlightFeasibilityScan(stageId: string): Promise<PreFlightFeasibilityResult> {
  const stage = await prisma.interviewStage.findUnique({
    where: { id: stageId },
    include: {
      loop: { include: { stages: { include: { bookings: true } } } },
      panelists: { include: { panelist: true } },
      markedWindows: true,
      bookings: true,
    },
  });

  if (!stage) {
    throw new Error(`Stage ${stageId} not found`);
  }

  const loop = stage.loop;
  const panelistUsers = stage.panelists.map((sp) => sp.panelist);
  const panelistIds = panelistUsers.map((p) => p.id);

  const config = await resolveConfig({
    stageId: stage.id,
    loopId: loop.id,
    panelistIds,
  });

  const windowStart = new Date(Math.max(Date.now(), loop.dateRangeStart.getTime()));
  const windowEnd = loop.dateRangeEnd;

  let totalRawOutlookFreeMs = 0;
  const panelistStatuses: PanelistFeasibilityStatus[] = [];

  for (const sp of stage.panelists) {
    const p = sp.panelist;
    const marked = stage.markedWindows.filter((w) => w.panelistId === p.id);
    const markedMs = marked.reduce((sum, w) => sum + (w.endTime.getTime() - w.startTime.getTime()), 0);

    const outlookSchedule = await calendarService.getUserSchedule(
      p.email,
      windowStart.toISOString(),
      windowEnd.toISOString(),
      config
    );

    const totalWindowMs = Math.max(0, windowEnd.getTime() - windowStart.getTime());
    const clampedBusyIntervals: TimeInterval[] = outlookSchedule
      .map((item) => ({
        start: new Date(Math.max(windowStart.getTime(), new Date(item.start).getTime())),
        end: new Date(Math.min(windowEnd.getTime(), new Date(item.end).getTime())),
      }))
      .filter((interval) => interval.end.getTime() > interval.start.getTime());

    const mergedBusy = mergeIntervals(clampedBusyIntervals);
    const busyMs = mergedBusy.reduce((sum, interval) => sum + (interval.end.getTime() - interval.start.getTime()), 0);

    const outlookFreeHours = Math.max(0, (totalWindowMs - busyMs) / (1000 * 60 * 60));
    totalRawOutlookFreeMs += Math.max(0, totalWindowMs - busyMs);

    const nowTime = Date.now();
    const slaExpired = sp.slaDeadline ? sp.slaDeadline.getTime() < nowTime && !sp.hasSubmittedSlots : false;

    panelistStatuses.push({
      panelistId: p.id,
      name: p.name,
      email: p.email,
      markedHours: Math.round((markedMs / (1000 * 60 * 60)) * 10) / 10,
      outlookFreeHours: Math.round(outlookFreeHours * 10) / 10,
      hasSubmitted: sp.hasSubmittedSlots,
      slaDeadline: sp.slaDeadline ? sp.slaDeadline.toISOString() : null,
      slaExpired,
    });
  }

  // Compute actual visible candidate slots
  const candidateSlots = await computeCandidateSlotsForStage(stage.id);

  // Edge Case 1: Zero-Overlap Panel Trap Detection
  const hasZeroOverlapWarning =
    panelistUsers.length > 1 &&
    stage.markedWindows.length > 0 &&
    candidateSlots.length === 0 &&
    !config.allowOutlookFallback;

  // Edge Case 6: Timeline Collision Detection
  let hasTimelineCollision = false;
  let collisionReason: string | undefined;

  // Check if Stage N+1 is booked and actually blocks this stage's marked/fallback availability
  const hasCuratedOrFallback = stage.markedWindows.length > 0 || config.allowOutlookFallback;
  const subsequentStages = loop.stages.filter((s) => s.stageOrder > stage.stageOrder);
  for (const subStage of subsequentStages) {
    const confirmedSubBooking = subStage.bookings.find((b) => b.status === "CONFIRMED");
    if (confirmedSubBooking && config.enforceStrictStageOrder && hasCuratedOrFallback) {
      if (candidateSlots.length === 0) {
        hasTimelineCollision = true;
        collisionReason = `Stage ${stage.stageOrder} cannot fit before Stage ${subStage.stageOrder}'s confirmed booking at ${confirmedSubBooking.startTime.toISOString()}.`;
        break;
      }
    }
  }

  const rawOutlookFreeHours =
    panelistUsers.length > 0
      ? Math.round((totalRawOutlookFreeMs / panelistUsers.length / (1000 * 60 * 60)) * 10) / 10
      : 0;

  return {
    stageId: stage.id,
    stageTitle: stage.title,
    stageOrder: stage.stageOrder,
    panelistsMarkedSlotCount: stage.markedWindows.length,
    rawOutlookFreeHours,
    candidateVisibleSlotCount: candidateSlots.length,
    hasZeroOverlapWarning,
    hasTimelineCollision,
    collisionReason,
    panelistStatuses,
  };
}
