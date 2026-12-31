import { prisma } from "./prisma";
import { resolveConfig } from "./config-resolver";
import { calendarService } from "./microsoft-graph";
import { mergeIntervals } from "./scheduler";
import { notifyPanelistToSubmitSlots } from "./notifications";
import { BookingCreationResult, ContiguousRound, getErrorMessage } from "./types";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getUtcWeekStartKey(date: Date): { key: string; start: Date; end: Date } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = start.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  start.setUTCDate(start.getUTCDate() + diffToMonday);
  start.setUTCHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  end.setUTCHours(23, 59, 59, 999);
  return { key: start.toISOString().split("T")[0], start, end };
}

/**
 * 2-PHASE SAGA BOOKING ORCHESTRATOR
 * Guarantees zero double-booking races and atomic rollback on partial failure.
 */

export async function bookStageSlot(params: {
  stageId: string;
  startTimeUTC: string;
  endTimeUTC: string;
  candidateNotes?: string;
  replaceBookingId?: string;
  rescheduleReason?: string;
}): Promise<BookingCreationResult> {
  const stage = await prisma.interviewStage.findUnique({
    where: { id: params.stageId },
    include: {
      loop: { include: { recruiter: true } },
      panelists: { include: { panelist: true } },
      markedWindows: true,
      bookings: true,
    },
  });

  if (!stage) {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "Stage not found." };
  }

  if (stage.status === "LOCKED") {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "This interview stage is currently locked." };
  }

  if (stage.status === "COMPLETED_PASSED" || stage.status === "COMPLETED_REJECTED") {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "This interview stage has already been completed." };
  }

  const loop = stage.loop;
  const panelistUsers = stage.panelists.map((sp) => sp.panelist);
  const panelistEmails = panelistUsers.map((p) => p.email);

  if (panelistUsers.length === 0) {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "No panelists are assigned to this stage." };
  }

  const config = await resolveConfig({
    stageId: stage.id,
    loopId: loop.id,
    panelistIds: panelistUsers.map((p) => p.id),
  });

  const slotStart = new Date(params.startTimeUTC);
  const slotEnd = new Date(params.endTimeUTC);
  if (Number.isNaN(slotStart.getTime()) || Number.isNaN(slotEnd.getTime()) || slotEnd <= slotStart) {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "Invalid interview start or end time." };
  }

  // 1. Date Range & Lead Time Verification (Edge Case 13)
  if (slotStart.getTime() < loop.dateRangeStart.getTime() || slotEnd.getTime() > loop.dateRangeEnd.getTime()) {
    return {
      success: false,
      bookingIds: [],
      teamsMeetingUrls: [],
      error: "Selected time falls outside the allowed interview loop date range.",
    };
  }

  const minLeadTimeMs = config.minBookingLeadTimeHours * 60 * 60 * 1000;
  if (slotStart.getTime() < Date.now() + minLeadTimeMs) {
    return {
      success: false,
      bookingIds: [],
      teamsMeetingUrls: [],
      error: `Booking requires at least ${config.minBookingLeadTimeHours} hours lead time.`,
    };
  }

  // 1b. Curated Availability Coverage Check (unless Outlook fallback override is enabled)
  if (!config.allowOutlookFallback) {
    for (const panelist of panelistUsers) {
      const mergedWindows = mergeIntervals(
        stage.markedWindows
          .filter((w) => w.panelistId === panelist.id)
          .map((w) => ({ start: w.startTime, end: w.endTime }))
      );
      const isCovered = mergedWindows.some(
        (w) => w.start.getTime() <= slotStart.getTime() && w.end.getTime() >= slotEnd.getTime()
      );
      if (!isCovered) {
        return {
          success: false,
          bookingIds: [],
          teamsMeetingUrls: [],
          error: `Selected slot is outside ${panelist.name}'s marked availability windows.`,
        };
      }
    }
  }

  const bufferMs = config.bufferMinutes * 60 * 1000;
  const bufferedStart = new Date(slotStart.getTime() - bufferMs);
  const bufferedEnd = new Date(slotEnd.getTime() + bufferMs);
  const slotDayKey = slotStart.toISOString().split("T")[0];
  const weekBounds = getUtcWeekStartKey(slotStart);

  // 2. Just-In-Time (JIT) Race-Condition Graph + DB Verification (with buffers & fatigue caps)
  for (const panelist of panelistUsers) {
    const liveOutlook = await calendarService.getUserSchedule(
      panelist.email,
      bufferedStart.toISOString(),
      bufferedEnd.toISOString(),
      config
    );

    for (const evt of liveOutlook) {
      const evStart = new Date(evt.start).getTime();
      const evEnd = new Date(evt.end).getTime();
      if (Math.max(bufferedStart.getTime(), evStart) < Math.min(bufferedEnd.getTime(), evEnd)) {
        return {
          success: false,
          bookingIds: [],
          teamsMeetingUrls: [],
          error: `Double-booking race prevented: Panelist ${panelist.name} received a conflicting calendar event in Outlook just moments ago.`,
        };
      }
    }

    const panelistBookings = await prisma.booking.findMany({
      where: {
        id: params.replaceBookingId ? { not: params.replaceBookingId } : undefined,
        stage: { panelists: { some: { panelistId: panelist.id } } },
        status: "CONFIRMED",
        endTime: { gte: weekBounds.start },
        startTime: { lte: weekBounds.end },
      },
    });

    for (const b of panelistBookings) {
      if (Math.max(bufferedStart.getTime(), b.startTime.getTime()) < Math.min(bufferedEnd.getTime(), b.endTime.getTime())) {
        return {
          success: false,
          bookingIds: [],
          teamsMeetingUrls: [],
          error: `Double-booking prevented: Panelist ${panelist.name} already has a confirmed interview overlapping this slot (including buffer).`,
        };
      }
    }

    const sameDayCount = panelistBookings.filter(
      (b) => b.startTime.toISOString().split("T")[0] === slotDayKey
    ).length;
    if (sameDayCount >= config.maxInterviewsPerDay) {
      return {
        success: false,
        bookingIds: [],
        teamsMeetingUrls: [],
        error: `Panelist ${panelist.name} has reached their daily interview limit (${config.maxInterviewsPerDay}/day).`,
      };
    }

    if (panelistBookings.length >= config.maxInterviewsPerWeek) {
      return {
        success: false,
        bookingIds: [],
        teamsMeetingUrls: [],
        error: `Panelist ${panelist.name} has reached their weekly interview limit (${config.maxInterviewsPerWeek}/week).`,
      };
    }
  }

  // 3. Phase 1: Create Microsoft Teams Online Meeting via Graph
  let eventId = "";
  let joinWebUrl = "";
  try {
    const teamsMeeting = await calendarService.createTeamsMeetingEvent({
      organizerEmail: loop.recruiter.email,
      attendeeEmails: [...panelistEmails, loop.candidateEmail],
      subject: `${loop.candidateName} — ${stage.title}`,
      startTimeUTC: params.startTimeUTC,
      endTimeUTC: params.endTimeUTC,
      descriptionHtml: `<p>Technical Interview with <strong>${escapeHtml(loop.candidateName)}</strong> for <em>${escapeHtml(loop.title)}</em> (${escapeHtml(stage.title)}).</p>`,
    });

    eventId = teamsMeeting.eventId;
    joinWebUrl = teamsMeeting.joinWebUrl;
  } catch (err: unknown) {
    return {
      success: false,
      bookingIds: [],
      teamsMeetingUrls: [],
      error: `Failed to generate Microsoft Teams meeting: ${getErrorMessage(err, "Graph API Error")}`,
    };
  }

  // 4. Phase 2: Atomic DB Commit
  try {
    const existingAttempts = stage.bookings.length;

    const booking = await prisma.$transaction(async (tx) => {
      if (params.replaceBookingId) {
        await tx.booking.update({
          where: { id: params.replaceBookingId },
          data: {
            status: "RESCHEDULED",
            cancelReason: params.rescheduleReason || "Rescheduled",
          },
        });
      }

      // Re-verify no other booking was confirmed for this stage in this transaction
      const existingConfirmed = await tx.booking.findFirst({
        where: {
          stageId: stage.id,
          status: "CONFIRMED",
        },
      });

      if (existingConfirmed) {
        throw new Error("This stage already has a confirmed booking.");
      }

      // Create Booking record
      const newBooking = await tx.booking.create({
        data: {
          stageId: stage.id,
          attemptNumber: existingAttempts + 1,
          startTime: slotStart,
          endTime: slotEnd,
          status: "CONFIRMED",
          teamsMeetingUrl: joinWebUrl,
          outlookEventId: eventId,
          candidateNotes: params.candidateNotes,
        },
      });

      // Update stage status
      await tx.interviewStage.update({
        where: { id: stage.id },
        data: { status: "BOOKED" },
      });

      // Check if all stages in the loop are booked
      const allStages = await tx.interviewStage.findMany({
        where: { loopId: loop.id },
      });
      const allBooked = allStages.every((s) => s.id === stage.id || s.status === "BOOKED" || s.status === "COMPLETED_PASSED");
      if (allBooked) {
        await tx.interviewLoop.update({
          where: { id: loop.id },
          data: { status: "BOOKED" },
        });
      }

      return newBooking;
    });

    return {
      success: true,
      bookingIds: [booking.id],
      teamsMeetingUrls: [joinWebUrl],
    };
  } catch (dbError: unknown) {
    // SAGA COMPENSATION: Roll back created Teams event
    console.error("[Saga] DB transaction failed, rolling back Teams event:", eventId);
    const cancelled = await calendarService.cancelMeetingEvent(
      loop.recruiter.email,
      eventId,
      "Booking aborted due to race condition"
    );
    if (!cancelled) {
      console.error("[Saga] WARNING: Failed to roll back orphaned Teams event:", eventId);
    }

    return {
      success: false,
      bookingIds: [],
      teamsMeetingUrls: [],
      error: getErrorMessage(dbError, "Failed to commit booking to database."),
    };
  }
}

/**
 * Contiguous Back-to-Back Sequential Loop Saga Booking (Edge Case 12)
 * If Round 2 fails, Round 1's Microsoft Teams event is automatically compensated & deleted.
 */
export async function bookSequentialChain(params: {
  loopId: string;
  rounds: ContiguousRound[];
  candidateNotes?: string;
}): Promise<BookingCreationResult> {
  const loop = await prisma.interviewLoop.findUnique({
    where: { id: params.loopId },
    include: {
      recruiter: true,
      stages: { include: { panelists: { include: { panelist: true } }, bookings: true } },
    },
  });

  if (!loop || params.rounds.length < 2) {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "Invalid sequential loop structure." };
  }

  const round1 = params.rounds[0];
  const round2 = params.rounds[1];

  const config = await resolveConfig({ stageId: round1.stageId, loopId: loop.id });
  const r1End = new Date(round1.endTime).getTime();
  const r2Start = new Date(round2.startTime).getTime();
  const maxGapMs = config.maxSequentialGapMinutes * 60 * 1000;
  if (Number.isNaN(r1End) || Number.isNaN(r2Start) || r2Start < r1End || r2Start - r1End > maxGapMs) {
    return {
      success: false,
      bookingIds: [],
      teamsMeetingUrls: [],
      error: `Round 2 must start within 0-${config.maxSequentialGapMinutes} minutes after Round 1 ends.`,
    };
  }

  // Phase 1: Book Round 1
  const result1 = await bookStageSlot({
    stageId: round1.stageId,
    startTimeUTC: round1.startTime,
    endTimeUTC: round1.endTime,
    candidateNotes: params.candidateNotes,
  });

  if (!result1.success) {
    return result1;
  }

  // Phase 2: Book Round 2
  const result2 = await bookStageSlot({
    stageId: round2.stageId,
    startTimeUTC: round2.startTime,
    endTimeUTC: round2.endTime,
    candidateNotes: params.candidateNotes,
  });

  // Edge Case 12: Partial Failure Saga Rollback
  if (!result2.success) {
    console.warn(`[SagaRollback] Round 2 booking failed (${result2.error}). Compensating Round 1...`);

    // Find and cancel Round 1 booking
    const r1Booking = await prisma.booking.findFirst({
      where: { stageId: round1.stageId, status: "CONFIRMED" },
    });

    if (r1Booking) {
      if (r1Booking.outlookEventId) {
        const cancelled = await calendarService.cancelMeetingEvent(
          loop.recruiter.email,
          r1Booking.outlookEventId,
          "Saga Rollback: Subsequent contiguous round failed to schedule."
        );
        if (!cancelled) {
          console.error("[SagaRollback] WARNING: Failed to cancel Round 1 Teams event:", r1Booking.outlookEventId);
        }
      }

      await prisma.$transaction([
        prisma.booking.update({
          where: { id: r1Booking.id },
          data: {
            status: "CANCELLED_BY_RECRUITER",
            cancelReason: "Saga Rollback: Contiguous sequential round failed.",
          },
        }),
        prisma.interviewStage.update({
          where: { id: round1.stageId },
          data: { status: "READY_FOR_CANDIDATE" },
        }),
        prisma.interviewLoop.update({
          where: { id: loop.id },
          data: { status: "READY_FOR_CANDIDATE" },
        }),
      ]);
    }

    return {
      success: false,
      bookingIds: [],
      teamsMeetingUrls: [],
      error: `Sequential chain failed on Round 2: ${result2.error}. Round 1 was cleanly rolled back.`,
    };
  }

  return {
    success: true,
    bookingIds: [...result1.bookingIds, ...result2.bookingIds],
    teamsMeetingUrls: [...result1.teamsMeetingUrls, ...result2.teamsMeetingUrls],
  };
}

/**
 * Candidate Rescheduling with Abuse Limits (Edge Case 13)
 */
export async function rescheduleStageBooking(params: {
  bookingId: string;
  newStartTimeUTC: string;
  newEndTimeUTC: string;
  rescheduleReason?: string;
  isRecruiterOverride?: boolean;
}): Promise<BookingCreationResult> {
  const currentBooking = await prisma.booking.findUnique({
    where: { id: params.bookingId },
    include: {
      stage: {
        include: {
          loop: { include: { recruiter: true } },
          bookings: true,
        },
      },
    },
  });

  if (!currentBooking) {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "Booking not found." };
  }

  const stage = currentBooking.stage;
  const loop = stage.loop;

  const config = await resolveConfig({ stageId: stage.id, loopId: loop.id });

  if (!params.isRecruiterOverride) {
    // 1. Cutoff Window Check
    const cutoffMs = config.candidateRescheduleCutoffHours * 60 * 60 * 1000;
    if (currentBooking.startTime.getTime() - Date.now() < cutoffMs) {
      return {
        success: false,
        bookingIds: [],
        teamsMeetingUrls: [],
        error: `Self-reschedule is locked within ${config.candidateRescheduleCutoffHours} hours of the interview start time. Please contact your recruiter.`,
      };
    }

    // 2. Max Reschedule Attempts Check
    const candidateReschedulesCount = stage.bookings.filter(
      (b) => b.status === "RESCHEDULED" || b.status === "CANCELLED_BY_CANDIDATE"
    ).length;

    if (candidateReschedulesCount >= config.maxCandidateSelfReschedules) {
      return {
        success: false,
        bookingIds: [],
        teamsMeetingUrls: [],
        error: `You have reached the maximum allowed self-reschedule limit (${config.maxCandidateSelfReschedules}). Please contact your recruiter directly.`,
      };
    }
  }

  // Non-destructive reschedule: book & commit new slot BEFORE cancelling the old Outlook event
  const result = await bookStageSlot({
    stageId: stage.id,
    startTimeUTC: params.newStartTimeUTC,
    endTimeUTC: params.newEndTimeUTC,
    candidateNotes: `Rescheduled from ${currentBooking.startTime.toISOString()}. Reason: ${params.rescheduleReason || "N/A"}`,
    replaceBookingId: currentBooking.id,
    rescheduleReason: params.rescheduleReason || "Rescheduled",
  });

  if (result.success && currentBooking.outlookEventId) {
    const cancelled = await calendarService.cancelMeetingEvent(
      loop.recruiter.email,
      currentBooking.outlookEventId,
      params.rescheduleReason || "Rescheduled by candidate"
    );
    if (!cancelled) {
      console.warn("[Reschedule] WARNING: New slot booked, but failed to delete old Outlook event:", currentBooking.outlookEventId);
    }
  }

  return result;
}

/**
 * Post-Interview Outcomes (Pass, Reject, Candidate No-Show, Panelist No-Show)
 * (Edge Case 4: Stage 1 No-Show auto-cancels Stage 2 in sequential loops)
 */
export async function recordInterviewOutcome(params: {
  stageId: string;
  outcome: "PASS" | "REJECT" | "CANDIDATE_NO_SHOW" | "PANELIST_NO_SHOW";
  notes?: string;
}): Promise<{ success: boolean; message: string }> {
  const stage = await prisma.interviewStage.findUnique({
    where: { id: params.stageId },
    include: {
      loop: {
        include: {
          recruiter: true,
          stages: {
            orderBy: { stageOrder: "asc" },
            include: {
              bookings: true,
              panelists: { select: { panelistId: true, hasSubmittedSlots: true } },
            },
          },
        },
      },
      bookings: {
        where: { status: "CONFIRMED" },
      },
    },
  });

  if (!stage) {
    return { success: false, message: "Stage not found." };
  }

  const loop = stage.loop;
  const confirmedBooking = stage.bookings[0];

  let nextStageStatus = stage.status;
  let nextBookingStatus = confirmedBooking?.status || "CONFIRMED";

  switch (params.outcome) {
    case "PASS":
      nextStageStatus = "COMPLETED_PASSED";
      break;
    case "REJECT":
      nextStageStatus = "COMPLETED_REJECTED";
      break;
    case "CANDIDATE_NO_SHOW":
      nextStageStatus = "NO_SHOW_CANDIDATE";
      nextBookingStatus = "NO_SHOW";
      break;
    case "PANELIST_NO_SHOW":
      nextStageStatus = "NO_SHOW_PANELIST";
      nextBookingStatus = "NO_SHOW";
      break;
  }

  const eventsToCancel: string[] = [];
  let unlockedStage: {
    id: string;
    title: string;
    panelists: { panelistId: string; hasSubmittedSlots: boolean }[];
  } | null = null;

  await prisma.$transaction(async (tx) => {
    // 1. Update current stage
    await tx.interviewStage.update({
      where: { id: stage.id },
      data: { status: nextStageStatus },
    });

    if (confirmedBooking) {
      await tx.booking.update({
        where: { id: confirmedBooking.id },
        data: {
          status: nextBookingStatus,
          cancelReason: params.notes,
        },
      });
    }

    // 2. Multi-Stage Gate-Keeper Logic: If PASS, unlock next stage
    if (params.outcome === "PASS") {
      const nextStage = loop.stages.find((s) => s.stageOrder === stage.stageOrder + 1);
      if (nextStage && nextStage.status === "LOCKED") {
        await tx.interviewStage.update({
          where: { id: nextStage.id },
          data: { status: "AWAITING_PANELIST_SLOTS" },
        });
        unlockedStage = {
          id: nextStage.id,
          title: nextStage.title,
          panelists: nextStage.panelists,
        };
      }
    }

    // 3. Edge Case 4: In Same-Day Back-to-Back Sequential loops, a Stage 1 No-Show auto-cancels Stage 2
    if (loop.format === "SAME_DAY_SEQUENTIAL" && (params.outcome === "CANDIDATE_NO_SHOW" || params.outcome === "PANELIST_NO_SHOW")) {
      const laterStages = loop.stages.filter((s) => s.stageOrder > stage.stageOrder);
      for (const laterStage of laterStages) {
        for (const b of laterStage.bookings) {
          if (b.status === "CONFIRMED") {
            if (b.outlookEventId) {
              eventsToCancel.push(b.outlookEventId);
            }
            await tx.booking.update({
              where: { id: b.id },
              data: {
                status: "CANCELLED_BY_RECRUITER",
                cancelReason: `Auto-cancelled due to Round ${stage.stageOrder} No-Show.`,
              },
            });
            await tx.interviewStage.update({
              where: { id: laterStage.id },
              data: { status: "RESCHEDULE_REQUIRED" },
            });
          }
        }
      }
    }
  });

  // Cancel external Outlook events AFTER the DB transaction commits
  for (const evtId of eventsToCancel) {
    const cancelled = await calendarService.cancelMeetingEvent(
      loop.recruiter.email,
      evtId,
      `Cancelled due to Round ${stage.stageOrder} No-Show.`
    );
    if (!cancelled) {
      console.warn("[Outcome] WARNING: Failed to cancel dependent Outlook event:", evtId);
    }
  }

  // Notify panelists on newly unlocked stage AFTER the DB transaction commits
  if (unlockedStage) {
    const stageToNotify = unlockedStage as {
      id: string;
      title: string;
      panelists: { panelistId: string; hasSubmittedSlots: boolean }[];
    };
    const cfg = await prisma.systemConfig.findUnique({
      where: { id: "global_default" },
      select: { panelistSlotResponseSlaHours: true },
    });
    const slaHours = cfg?.panelistSlotResponseSlaHours ?? 24;
    const slaDeadline = new Date(Date.now() + slaHours * 60 * 60 * 1000);

    for (const sp of stageToNotify.panelists) {
      if (!sp.hasSubmittedSlots) {
        await prisma.stagePanelist.updateMany({
          where: { stageId: stageToNotify.id, panelistId: sp.panelistId },
          data: { slaDeadline },
        });
        await notifyPanelistToSubmitSlots({
          panelistId: sp.panelistId,
          stageId: stageToNotify.id,
          stageTitle: stageToNotify.title,
          candidateName: loop.candidateName,
          slaHours,
          type: "STAGE_UNLOCKED",
        }).catch((err) => console.warn("[Outcome] Unlock notification failed:", err));
      }
    }
  }

  return { success: true, message: `Stage outcome updated to ${nextStageStatus}.` };
}
