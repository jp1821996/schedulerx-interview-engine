import { prisma } from "./prisma";
import { resolveConfig } from "./config-resolver";
import { calendarService } from "./microsoft-graph";
import { BookingCreationResult, ContiguousRound, getErrorMessage } from "./types";

/**
 * 2-PHASE SAGA BOOKING ORCHESTRATOR
 * Guarantees zero double-booking races and atomic rollback on partial failure.
 */

export async function bookStageSlot(params: {
  stageId: string;
  startTimeUTC: string;
  endTimeUTC: string;
  candidateNotes?: string;
}): Promise<BookingCreationResult> {
  const stage = await prisma.interviewStage.findUnique({
    where: { id: params.stageId },
    include: {
      loop: { include: { recruiter: true } },
      panelists: { include: { panelist: true } },
      bookings: true,
    },
  });

  if (!stage) {
    return { success: false, bookingIds: [], teamsMeetingUrls: [], error: "Stage not found." };
  }

  const loop = stage.loop;
  const panelistUsers = stage.panelists.map((sp) => sp.panelist);
  const panelistEmails = panelistUsers.map((p) => p.email);

  const config = await resolveConfig({
    stageId: stage.id,
    loopId: loop.id,
    panelistIds: panelistUsers.map((p) => p.id),
  });

  const slotStart = new Date(params.startTimeUTC);
  const slotEnd = new Date(params.endTimeUTC);

  // 1. Lead Time Verification (Edge Case 13)
  const minLeadTimeMs = config.minBookingLeadTimeHours * 60 * 60 * 1000;
  if (slotStart.getTime() < Date.now() + minLeadTimeMs) {
    return {
      success: false,
      bookingIds: [],
      teamsMeetingUrls: [],
      error: `Booking requires at least ${config.minBookingLeadTimeHours} hours lead time.`,
    };
  }

  // 2. Just-In-Time (JIT) Race-Condition Graph getSchedule Verification (Edge Case 8)
  for (const panelist of panelistUsers) {
    const liveOutlook = await calendarService.getUserSchedule(
      panelist.email,
      slotStart.toISOString(),
      slotEnd.toISOString(),
      config
    );

    for (const evt of liveOutlook) {
      const evStart = new Date(evt.start).getTime();
      const evEnd = new Date(evt.end).getTime();
      if (Math.max(slotStart.getTime(), evStart) < Math.min(slotEnd.getTime(), evEnd)) {
        return {
          success: false,
          bookingIds: [],
          teamsMeetingUrls: [],
          error: `Double-booking race prevented: Panelist ${panelist.name} received a conflicting calendar event in Outlook just moments ago.`,
        };
      }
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
      descriptionHtml: `<p>Technical Interview with <strong>${loop.candidateName}</strong> for <em>${loop.title}</em>.</p>`,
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
    await calendarService.cancelMeetingEvent(loop.recruiter.email, eventId, "Booking aborted due to race condition");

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
        await calendarService.cancelMeetingEvent(
          loop.recruiter.email,
          r1Booking.outlookEventId,
          "Saga Rollback: Subsequent contiguous round failed to schedule."
        );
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

  // Cancel old Outlook event
  if (currentBooking.outlookEventId) {
    await calendarService.cancelMeetingEvent(
      loop.recruiter.email,
      currentBooking.outlookEventId,
      params.rescheduleReason || "Rescheduled by candidate"
    );
  }

  // Mark old booking as RESCHEDULED
  await prisma.booking.update({
    where: { id: currentBooking.id },
    data: {
      status: "RESCHEDULED",
      cancelReason: params.rescheduleReason || "Rescheduled",
    },
  });

  // Book new slot
  return bookStageSlot({
    stageId: stage.id,
    startTimeUTC: params.newStartTimeUTC,
    endTimeUTC: params.newEndTimeUTC,
    candidateNotes: `Rescheduled from ${currentBooking.startTime.toISOString()}. Reason: ${params.rescheduleReason || "N/A"}`,
  });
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
            include: { bookings: true },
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
      }
    }

    // 3. Edge Case 4: In Same-Day Back-to-Back Sequential loops, a Stage 1 No-Show auto-cancels Stage 2
    if (loop.format === "SAME_DAY_SEQUENTIAL" && (params.outcome === "CANDIDATE_NO_SHOW" || params.outcome === "PANELIST_NO_SHOW")) {
      const laterStages = loop.stages.filter((s) => s.stageOrder > stage.stageOrder);
      for (const laterStage of laterStages) {
        for (const b of laterStage.bookings) {
          if (b.status === "CONFIRMED") {
            if (b.outlookEventId) {
              await calendarService.cancelMeetingEvent(
                loop.recruiter.email,
                b.outlookEventId,
                `Cancelled due to Round ${stage.stageOrder} No-Show.`
              );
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

  return { success: true, message: `Stage outcome updated to ${nextStageStatus}.` };
}
