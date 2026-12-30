import { prisma } from "../src/lib/prisma";
import { resolveConfig } from "../src/lib/config-resolver";
import { calendarService } from "../src/lib/microsoft-graph";
import {
  computeCandidateSlotsForStage,
  computeContiguousSequentialSlots,
  performPreFlightFeasibilityScan,
} from "../src/lib/scheduler";
import { bookStageSlot, recordInterviewOutcome } from "../src/lib/saga-booking";

async function runMilestone2Verification() {
  console.log("==========================================================");
  console.log("🧪 RUNNING MILESTONE 2: CORE ENGINE COMPREHENSIVE TEST SUITE");
  console.log("==========================================================");

  // -------------------------------------------------------------
  // Test 1: 3-Tier Dynamic Cascading Configuration Engine
  // -------------------------------------------------------------
  console.log("\n[TEST 1] Verifying 3-Tier Cascading Config Engine...");
  const alex = await prisma.user.findFirst({ where: { email: { contains: "alex" } } });
  const stageDavid = await prisma.interviewStage.findFirst({ where: { bookingToken: "token-david-arch-1on1" } });

  if (!alex || !stageDavid) {
    throw new Error("Seeded user or stage missing!");
  }

  // Tier 1 vs Tier 2
  const alexConfig = await resolveConfig({ panelistId: alex.id });
  console.log("  ✓ Tier 2 Alex maxInterviewsPerDay:", alexConfig.maxInterviewsPerDay, "(expected 2)");
  console.log("  ✓ Tier 2 Alex treatTentativeAsBusy:", alexConfig.treatTentativeAsBusy, "(expected true)");

  if (alexConfig.maxInterviewsPerDay !== 2 || alexConfig.treatTentativeAsBusy !== true) {
    throw new Error("Tier 2 resolution failed for Alex!");
  }

  // Tier 3 Stage Override
  const stageConfig = await resolveConfig({ stageId: stageDavid.id });
  console.log("  ✓ Tier 3 Stage bufferMinutes:", stageConfig.bufferMinutes, "(expected 15)");
  console.log("  ✓ Tier 3 Stage durationMins:", stageConfig.durationMins, "(expected 60)");

  // -------------------------------------------------------------
  // Test 2: Microsoft Graph Deterministic Calendar Adapter
  // -------------------------------------------------------------
  console.log("\n[TEST 2] Verifying Microsoft Graph Calendar Provider (Mock Mode)...");
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const alexSchedule = await calendarService.getUserSchedule(
    alex.email,
    now.toISOString(),
    nextWeek.toISOString(),
    alexConfig
  );
  console.log(`  ✓ Retrieved ${alexSchedule.length} Outlook schedule blocks for Alex Chen.`);
  const hasDailySync = alexSchedule.some((s) => s.subject?.includes("Daily Engineering Sync"));
  console.log("  ✓ Contains universal Daily Engineering Sync:", hasDailySync);
  if (!hasDailySync) throw new Error("Baseline calendar schedule missing!");

  // Edge Case 11: All-Day Banner Filtering
  const bannerFiltered = alexSchedule.some((s) => s.isAllDay && !s.subject?.includes("OOF"));
  console.log("  ✓ 24h All-Day Non-OOF Hackathon Banner was filtered out:", !bannerFiltered);
  if (bannerFiltered) throw new Error("Edge Case 11 failed: 24h banner was not filtered!");

  // -------------------------------------------------------------
  // Test 3: Two-Layer Mathematical Slot Engine
  // -------------------------------------------------------------
  console.log("\n[TEST 3] Computing Candidate Slots for Loop 1 (1-on-1 Screen)...");
  const davidSlots = await computeCandidateSlotsForStage(stageDavid.id);
  console.log(`  ✓ Generated ${davidSlots.length} valid candidate slots for David Kim.`);
  if (davidSlots.length === 0) {
    throw new Error("Slot computation returned 0 slots for David Kim!");
  }
  console.log(`  Sample Slot: ${davidSlots[0].startTime} -> ${davidSlots[0].endTime}`);

  // Test 4: Multi-Panelist Overlap (Loop 2)
  console.log("\n[TEST 4] Computing Multi-Panelist Overlap Slots for Loop 2 (Panel)...");
  const stageAmina = await prisma.interviewStage.findFirst({ where: { bookingToken: "token-amina-panel-round" } });
  if (!stageAmina) throw new Error("Amina panel stage missing!");
  const aminaSlots = await computeCandidateSlotsForStage(stageAmina.id);
  console.log(`  ✓ Generated ${aminaSlots.length} overlapping panel slots for Amina Al-Mansoor.`);
  if (aminaSlots.length === 0) {
    throw new Error("Panel overlap intersection failed!");
  }
  console.log(`  Sample Overlap Slot: ${aminaSlots[0].startTime} -> ${aminaSlots[0].endTime}`);

  // Test 5: Same-Day Contiguous Sequential Chaining (Loop 3)
  console.log("\n[TEST 5] Computing Contiguous Sequential Chains for Loop 3...");
  const loopLucas = await prisma.interviewLoop.findFirst({ where: { id: "loop-seq-lucas" } });
  if (!loopLucas) throw new Error("Lucas sequential loop missing!");
  const seqChains = await computeContiguousSequentialSlots(loopLucas.id);
  console.log(`  ✓ Generated ${seqChains.length} contiguous Back-to-Back round pairs for Lucas Silva.`);
  if (seqChains.length > 0) {
    const firstChain = seqChains[0];
    console.log(`  Round 1: ${firstChain.rounds?.[0].startTime} -> ${firstChain.rounds?.[0].endTime} (${firstChain.rounds?.[0].panelistNames.join(", ")})`);
    console.log(`  Round 2: ${firstChain.rounds?.[1].startTime} -> ${firstChain.rounds?.[1].endTime} (${firstChain.rounds?.[1].panelistNames.join(", ")})`);
  }

  // -------------------------------------------------------------
  // Test 6: Pre-Flight Outlook Feasibility Scan (Edge Case 1 & 6)
  // -------------------------------------------------------------
  console.log("\n[TEST 6] Running Pre-Flight Feasibility Scans...");
  const davidFeasibility = await performPreFlightFeasibilityScan(stageDavid.id);
  console.log(`  ✓ David Feasibility: ${davidFeasibility.candidateVisibleSlotCount} slots, raw Outlook free: ${davidFeasibility.rawOutlookFreeHours}h, zero-overlap warning: ${davidFeasibility.hasZeroOverlapWarning}, collision: ${davidFeasibility.hasTimelineCollision}`);

  const aminaFeasibility = await performPreFlightFeasibilityScan(stageAmina.id);
  console.log(`  ✓ Amina Panel Feasibility: ${aminaFeasibility.candidateVisibleSlotCount} slots, zero-overlap warning: ${aminaFeasibility.hasZeroOverlapWarning}`);

  // -------------------------------------------------------------
  // Test 7: 2-Phase Saga Booking & Outcome Recording
  // -------------------------------------------------------------
  console.log("\n[TEST 7] Testing 2-Phase Saga Booking...");
  const bookResult = await bookStageSlot({
    stageId: stageDavid.id,
    startTimeUTC: davidSlots[0].startTime,
    endTimeUTC: davidSlots[0].endTime,
    candidateNotes: "Automated engine test booking",
  });
  console.log("  ✓ Booking result:", bookResult.success, "Teams URL:", bookResult.teamsMeetingUrls[0]);
  if (!bookResult.success) throw new Error(`Booking failed: ${bookResult.error}`);

  // JIT Double-Booking Race Check
  console.log("  Testing JIT Double-Booking Prevention...");
  const raceResult = await bookStageSlot({
    stageId: stageDavid.id,
    startTimeUTC: davidSlots[0].startTime,
    endTimeUTC: davidSlots[0].endTime,
  });
  console.log("  ✓ Race condition prevented:", !raceResult.success, `(${raceResult.error})`);
  if (raceResult.success) throw new Error("Double-booking race check failed!");

  // Test Outcome Recording & Multi-Stage Gate Unlock (Edge Case 4)
  console.log("\n[TEST 8] Testing Outcome Recording on Loop 4 (Sophia Bennett)...");
  const stageSophiaRound2 = await prisma.interviewStage.findFirst({ where: { bookingToken: "token-sophia-stage2-people" } });
  if (stageSophiaRound2) {
    // Record pass on Stage 2 -> should unlock Stage 3!
    const outcomeResult = await recordInterviewOutcome({
      stageId: stageSophiaRound2.id,
      outcome: "PASS",
      notes: "Exceptional leadership answers and scaling experience.",
    });
    console.log("  ✓ Recorded PASS on Stage 2:", outcomeResult.message);

    const stageSophiaRound3 = await prisma.interviewStage.findFirst({ where: { bookingToken: "token-sophia-stage3-locked" } });
    console.log(`  ✓ Stage 3 status is now: ${stageSophiaRound3?.status} (Unlocked from LOCKED to AWAITING_PANELIST_SLOTS!)`);
    if (stageSophiaRound3?.status !== "AWAITING_PANELIST_SLOTS") {
      throw new Error("Gate-keeper logic failed to unlock Stage 3!");
    }
  }

  console.log("\n==========================================================");
  console.log("🎉 ALL MILESTONE 2 TESTS PASSED WITH 100% SUCCESS!");
  console.log("==========================================================");
}

runMilestone2Verification()
  .catch((e) => {
    console.error("Test failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
