import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Helper to construct UTC Date relative to today at specific hour/minute
function getFutureDate(daysFromNow: number, hourUTC: number, minuteUTC: number = 0): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  date.setUTCHours(hourUTC, minuteUTC, 0, 0);
  return date;
}

async function main() {
  console.log("🌱 Starting enterprise interview scheduling engine database seed...");

  // 1. Clean existing records in correct referential order
  await prisma.booking.deleteMany();
  await prisma.panelistMarkedWindow.deleteMany();
  await prisma.stagePanelist.deleteMany();
  await prisma.interviewStage.deleteMany();
  await prisma.interviewLoop.deleteMany();
  await prisma.user.deleteMany();
  await prisma.systemConfig.deleteMany();

  // 2. Seed Global SystemConfig (Tier 1)
  console.log("⚙️  Seeding SystemConfig (Tier 1 Global Defaults)...");
  const systemConfig = await prisma.systemConfig.create({
    data: {
      id: "global_default",
      defaultInterviewDurationMins: 60,
      defaultBufferMinutes: 15,
      defaultMaxInterviewsPerDay: 2,
      defaultMaxInterviewsPerWeek: 8,
      minBookingLeadTimeHours: 4,
      candidateRescheduleCutoffHours: 12,
      maxCandidateSelfReschedules: 1,
      panelistSlotResponseSlaHours: 24,
      urgentRescheduleSlaHours: 4,
      treatTentativeAsBusy: false,
      ignoreAllDayBusyBanners: true,
      autoFallbackToOutlookOnSlaExpiry: false,
      maxSequentialGapMinutes: 15,
      enforceStrictStageOrder: true,
    },
  });

  // 3. Seed Users (1 Recruiter + 4 Panelists with Tier 2 Preferences & Templates)
  console.log("👥 Seeding Users & Panelists with Tier 2 personal preference profiles...");

  const recruiterSarah = await prisma.user.create({
    data: {
      id: "user-recruiter-sarah",
      name: "Sarah Jenkins",
      email: "sarah.jenkins@acme-corp.internal",
      role: "RECRUITER",
      title: "Principal Talent Partner",
      department: "Talent Acquisition",
      timezone: "Asia/Kolkata",
      avatarUrl: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150",
    },
  });

  const panelistAlex = await prisma.user.create({
    data: {
      id: "user-panelist-alex",
      name: "Alex Chen",
      email: "alex.chen@acme-corp.internal",
      role: "PANELIST",
      isPanelist: true,
      title: "Staff Backend Architect",
      department: "Core Platform",
      timezone: "Asia/Kolkata",
      avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
      customMaxInterviewsPerDay: 2,
      customMaxInterviewsPerWeek: 6,
      customBufferMinutes: 15,
      treatTentativeAsBusy: true,
      weeklyTemplateJson: JSON.stringify([
        { dayOfWeek: 1, startHour: 9, startMinute: 0, endHour: 12, endMinute: 0 }, // Mon 2:30-5:30 PM IST (09:00-12:00 UTC)
        { dayOfWeek: 2, startHour: 9, startMinute: 0, endHour: 12, endMinute: 0 }, // Tue
        { dayOfWeek: 3, startHour: 9, startMinute: 0, endHour: 12, endMinute: 0 }, // Wed
        { dayOfWeek: 4, startHour: 9, startMinute: 0, endHour: 12, endMinute: 0 }, // Thu
        { dayOfWeek: 5, startHour: 9, startMinute: 0, endHour: 12, endMinute: 0 }, // Fri
      ]),
    },
  });

  const panelistElena = await prisma.user.create({
    data: {
      id: "user-panelist-elena",
      name: "Elena Rostova",
      email: "elena.rostova@acme-corp.internal",
      role: "PANELIST",
      isPanelist: true,
      title: "Principal Distributed Systems Engineer",
      department: "Cloud Infrastructure",
      timezone: "Asia/Kolkata",
      avatarUrl: "https://images.unsplash.com/photo-1580489944761-15a19d654956?w=150",
      customMaxInterviewsPerDay: 3,
      customMaxInterviewsPerWeek: 8,
      customBufferMinutes: 20,
      treatTentativeAsBusy: false,
      weeklyTemplateJson: JSON.stringify([
        { dayOfWeek: 1, startHour: 8, startMinute: 30, endHour: 12, endMinute: 30 },
        { dayOfWeek: 2, startHour: 8, startMinute: 30, endHour: 12, endMinute: 30 },
        { dayOfWeek: 3, startHour: 8, startMinute: 30, endHour: 12, endMinute: 30 },
        { dayOfWeek: 4, startHour: 8, startMinute: 30, endHour: 12, endMinute: 30 },
      ]),
    },
  });

  const panelistMarcus = await prisma.user.create({
    data: {
      id: "user-panelist-marcus",
      name: "Marcus Vance",
      email: "marcus.vance@acme-corp.internal",
      role: "PANELIST",
      isPanelist: true,
      title: "Engineering Manager - Data & AI",
      department: "Enterprise Data",
      timezone: "Asia/Kolkata",
      avatarUrl: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150",
      customMaxInterviewsPerDay: 2,
      customMaxInterviewsPerWeek: 5,
      customBufferMinutes: 15,
      treatTentativeAsBusy: true,
      weeklyTemplateJson: JSON.stringify([
        { dayOfWeek: 2, startHour: 10, startMinute: 0, endHour: 13, endMinute: 0 },
        { dayOfWeek: 4, startHour: 10, startMinute: 0, endHour: 13, endMinute: 0 },
      ]),
    },
  });

  const panelistPriya = await prisma.user.create({
    data: {
      id: "user-panelist-priya",
      name: "Priya Sharma",
      email: "priya.sharma@acme-corp.internal",
      role: "PANELIST",
      isPanelist: true,
      title: "Staff Frontend Architect",
      department: "Product Experience",
      timezone: "Asia/Kolkata",
      avatarUrl: "https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?w=150",
      customMaxInterviewsPerDay: 2,
      customMaxInterviewsPerWeek: 7,
      customBufferMinutes: 15,
      treatTentativeAsBusy: false,
      weeklyTemplateJson: JSON.stringify([
        { dayOfWeek: 1, startHour: 9, startMinute: 0, endHour: 13, endMinute: 0 },
        { dayOfWeek: 2, startHour: 9, startMinute: 0, endHour: 13, endMinute: 0 },
        { dayOfWeek: 3, startHour: 9, startMinute: 0, endHour: 13, endMinute: 0 },
        { dayOfWeek: 5, startHour: 9, startMinute: 0, endHour: 13, endMinute: 0 },
      ]),
    },
  });

  // 4. Seed Interview Loops covering all 4 formats

  // =========================================================================
  // LOOP 1: 1-on-1 Interview (Ready for candidate self-serve booking)
  // =========================================================================
  console.log("🎯 Seeding Loop 1 (1-on-1 Architecture Screen)...");
  const loop1 = await prisma.interviewLoop.create({
    data: {
      id: "loop-1on1-david",
      title: "Staff Backend Engineer — Architecture Screen",
      candidateName: "David Kim",
      candidateEmail: "david.kim@example.com",
      candidatePhone: "+1-415-555-0192",
      targetTimezone: "Asia/Kolkata",
      dateRangeStart: getFutureDate(1, 0, 0),
      dateRangeEnd: getFutureDate(5, 23, 59),
      format: "ONE_ON_ONE",
      status: "READY_FOR_CANDIDATE",
      recruiterId: recruiterSarah.id,
      stages: {
        create: [
          {
            id: "stage-david-arch",
            title: "System Architecture & Scalability",
            stageOrder: 1,
            durationMins: 60,
            bufferMinutes: 15,
            status: "READY_FOR_CANDIDATE",
            bookingToken: "token-david-arch-1on1",
            bookingTokenExpiry: getFutureDate(7, 23, 59),
            panelists: {
              create: [
                {
                  panelistId: panelistAlex.id,
                  isLead: true,
                  hasSubmittedSlots: true,
                  slaDeadline: getFutureDate(1, 12, 0),
                },
              ],
            },
            markedWindows: {
              create: [
                // Day 2 (e.g. 09:00 - 12:00 UTC)
                {
                  panelistId: panelistAlex.id,
                  startTime: getFutureDate(2, 9, 0),
                  endTime: getFutureDate(2, 12, 0),
                  isTemplateApplied: true,
                },
                // Day 3 (e.g. 09:00 - 12:00 UTC)
                {
                  panelistId: panelistAlex.id,
                  startTime: getFutureDate(3, 9, 0),
                  endTime: getFutureDate(3, 12, 0),
                  isTemplateApplied: true,
                },
              ],
            },
          },
        ],
      },
    },
  });

  // =========================================================================
  // LOOP 2: Multi-Panelist Overlap (Panel Interview)
  // Demonstrates co-panelist overlap intersection math & green highlight guides
  // =========================================================================
  console.log("👥 Seeding Loop 2 (Multi-Panelist Overlap)...");
  const loop2 = await prisma.interviewLoop.create({
    data: {
      id: "loop-panel-amina",
      title: "Principal Distributed Systems Engineer — Panel Round",
      candidateName: "Amina Al-Mansoor",
      candidateEmail: "amina.mansoor@example.com",
      candidatePhone: "+971-50-555-0184",
      targetTimezone: "Asia/Kolkata",
      dateRangeStart: getFutureDate(2, 0, 0),
      dateRangeEnd: getFutureDate(6, 23, 59),
      format: "PANEL",
      status: "READY_FOR_CANDIDATE",
      recruiterId: recruiterSarah.id,
      stages: {
        create: [
          {
            id: "stage-amina-panel",
            title: "Distributed Resiliency & Consensus Systems",
            stageOrder: 1,
            durationMins: 60,
            bufferMinutes: 20,
            status: "READY_FOR_CANDIDATE",
            bookingToken: "token-amina-panel-round",
            bookingTokenExpiry: getFutureDate(7, 23, 59),
            panelists: {
              create: [
                {
                  panelistId: panelistElena.id,
                  isLead: true,
                  hasSubmittedSlots: true,
                },
                {
                  panelistId: panelistAlex.id,
                  isLead: false,
                  hasSubmittedSlots: true,
                },
              ],
            },
            markedWindows: {
              create: [
                // Elena marks Day 2: 08:30 - 12:30 UTC
                {
                  panelistId: panelistElena.id,
                  startTime: getFutureDate(2, 8, 30),
                  endTime: getFutureDate(2, 12, 30),
                  isTemplateApplied: false,
                },
                // Elena marks Day 3: 08:30 - 11:30 UTC
                {
                  panelistId: panelistElena.id,
                  startTime: getFutureDate(3, 8, 30),
                  endTime: getFutureDate(3, 11, 30),
                  isTemplateApplied: false,
                },
                // Alex marks Day 2: 09:00 - 12:00 UTC (OVERLAP with Elena: 09:00 - 12:00 UTC)
                {
                  panelistId: panelistAlex.id,
                  startTime: getFutureDate(2, 9, 0),
                  endTime: getFutureDate(2, 12, 0),
                  isTemplateApplied: false,
                },
                // Alex marks Day 3: 10:00 - 12:00 UTC (OVERLAP with Elena: 10:00 - 11:30 UTC)
                {
                  panelistId: panelistAlex.id,
                  startTime: getFutureDate(3, 10, 0),
                  endTime: getFutureDate(3, 12, 0),
                  isTemplateApplied: false,
                },
              ],
            },
          },
        ],
      },
    },
  });

  // =========================================================================
  // LOOP 3: Same-Day Back-to-Back Sequential Loop
  // Round 1 (Alex) immediately followed by Round 2 (Priya) on the same day
  // =========================================================================
  console.log("⚡ Seeding Loop 3 (Same-Day Back-to-Back Contiguous Rounds)...");
  const loop3 = await prisma.interviewLoop.create({
    data: {
      id: "loop-seq-lucas",
      title: "Senior Fullstack Engineer — Fast-Track Onsite Loop",
      candidateName: "Lucas Silva",
      candidateEmail: "lucas.silva@example.com",
      candidatePhone: "+55-11-98765-4321",
      targetTimezone: "Asia/Kolkata",
      dateRangeStart: getFutureDate(3, 0, 0),
      dateRangeEnd: getFutureDate(7, 23, 59),
      format: "SAME_DAY_SEQUENTIAL",
      status: "READY_FOR_CANDIDATE",
      recruiterId: recruiterSarah.id,
      overrideMaxSequentialGapMins: 15,
      stages: {
        create: [
          {
            id: "stage-lucas-round1",
            title: "Round 1: Algorithms & Backend APIs",
            stageOrder: 1,
            durationMins: 60,
            bufferMinutes: 10,
            maxSequentialGapMins: 15,
            isStrictOrder: true,
            status: "READY_FOR_CANDIDATE",
            bookingToken: "token-lucas-round1-seq",
            panelists: {
              create: [
                {
                  panelistId: panelistAlex.id,
                  isLead: true,
                  hasSubmittedSlots: true,
                },
              ],
            },
            markedWindows: {
              create: [
                {
                  panelistId: panelistAlex.id,
                  startTime: getFutureDate(3, 9, 0),
                  endTime: getFutureDate(3, 11, 0),
                },
              ],
            },
          },
          {
            id: "stage-lucas-round2",
            title: "Round 2: Frontend Architecture & UI Performance",
            stageOrder: 2,
            durationMins: 60,
            bufferMinutes: 10,
            maxSequentialGapMins: 15,
            isStrictOrder: true,
            status: "READY_FOR_CANDIDATE",
            bookingToken: "token-lucas-round2-seq",
            panelists: {
              create: [
                {
                  panelistId: panelistPriya.id,
                  isLead: true,
                  hasSubmittedSlots: true,
                },
              ],
            },
            markedWindows: {
              create: [
                // Priya offers contiguous block: 10:00 - 12:30 UTC
                {
                  panelistId: panelistPriya.id,
                  startTime: getFutureDate(3, 10, 0),
                  endTime: getFutureDate(3, 12, 30),
                },
              ],
            },
          },
        ],
      },
    },
  });

  // =========================================================================
  // LOOP 4: Gate-Kept Multi-Stage Loop
  // Stage 1 is COMPLETED_PASSED; Stage 2 is UNLOCKED & READY; Stage 3 is LOCKED
  // =========================================================================
  console.log("🔒 Seeding Loop 4 (Gate-Kept Multi-Stage Loop)...");
  const loop4 = await prisma.interviewLoop.create({
    data: {
      id: "loop-gate-sophia",
      title: "Director of Engineering — Gate-Kept Leadership Loop",
      candidateName: "Sophia Bennett",
      candidateEmail: "sophia.bennett@example.com",
      candidatePhone: "+44-20-7946-0958",
      targetTimezone: "Asia/Kolkata",
      dateRangeStart: getFutureDate(1, 0, 0),
      dateRangeEnd: getFutureDate(14, 23, 59),
      format: "GATE_KEPT_MULTI_STAGE",
      status: "IN_PROGRESS",
      recruiterId: recruiterSarah.id,
      stages: {
        create: [
          {
            id: "stage-sophia-techstrat",
            title: "Stage 1: Technical Strategy & Vision",
            stageOrder: 1,
            durationMins: 60,
            status: "COMPLETED_PASSED",
            bookingToken: "token-sophia-stage1-completed",
            panelists: {
              create: [
                {
                  panelistId: panelistElena.id,
                  isLead: true,
                  hasSubmittedSlots: true,
                },
              ],
            },
            bookings: {
              create: [
                {
                  id: "booking-sophia-stage1",
                  attemptNumber: 1,
                  startTime: getFutureDate(-2, 10, 0),
                  endTime: getFutureDate(-2, 11, 0),
                  status: "CONFIRMED",
                  teamsMeetingUrl: "https://teams.microsoft.com/l/meetup-join/mock-sophia-stage1",
                  outlookEventId: "mock-outlook-event-sophia-1",
                },
              ],
            },
          },
          {
            id: "stage-sophia-leadership",
            title: "Stage 2: People Leadership & Culture Scaling",
            stageOrder: 2,
            durationMins: 60,
            status: "READY_FOR_CANDIDATE", // Unlocked because Stage 1 passed!
            bookingToken: "token-sophia-stage2-people",
            bookingTokenExpiry: getFutureDate(7, 23, 59),
            panelists: {
              create: [
                {
                  panelistId: panelistMarcus.id,
                  isLead: true,
                  hasSubmittedSlots: true,
                },
              ],
            },
            markedWindows: {
              create: [
                {
                  panelistId: panelistMarcus.id,
                  startTime: getFutureDate(2, 10, 0),
                  endTime: getFutureDate(2, 13, 0),
                },
                {
                  panelistId: panelistMarcus.id,
                  startTime: getFutureDate(4, 10, 0),
                  endTime: getFutureDate(4, 13, 0),
                },
              ],
            },
          },
          {
            id: "stage-sophia-exec",
            title: "Stage 3: Executive Deep Dive with VP & Founder",
            stageOrder: 3,
            durationMins: 45,
            status: "LOCKED", // Stays locked until Stage 2 is COMPLETED_PASSED
            bookingToken: "token-sophia-stage3-locked",
            panelists: {
              create: [
                {
                  panelistId: panelistElena.id,
                  isLead: true,
                  hasSubmittedSlots: false,
                },
              ],
            },
          },
        ],
      },
    },
  });

  console.log("✅ Seed completed successfully!");
  console.log(`- 1 SystemConfig created (${systemConfig.id})`);
  console.log(`- 5 Users seeded (1 Recruiter + 4 Panelists)`);
  console.log(`- 4 Realistic Loops seeded across all 4 formats:`);
  console.log(`  * Loop 1 (1-on-1): ${loop1.title} -> Token: token-david-arch-1on1`);
  console.log(`  * Loop 2 (Panel): ${loop2.title} -> Token: token-amina-panel-round`);
  console.log(`  * Loop 3 (Sequential): ${loop3.title} -> Token: token-lucas-round1-seq`);
  console.log(`  * Loop 4 (Gate-Kept): ${loop4.title} -> Token: token-sophia-stage2-people (Stage 2 Unlocked)`);
}

main()
  .catch((e) => {
    console.error("❌ Seeding failed with error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
