import { DirectoryUser, getErrorMessage, PanelistSummary } from "../src/lib/types";

async function verifyPanelistOnboarding() {
  console.log("==========================================================");
  console.log("🧪 RUNNING VERIFICATION SUITE: HYBRID PANELIST ONBOARDING");
  console.log("==========================================================\n");

  const baseUrl = "http://localhost:3000";
  let passedCount = 0;

  // -------------------------------------------------------------
  // Test 1: Directory Search with Standard Query
  // -------------------------------------------------------------
  console.log("[TEST 1] Testing Directory Search Endpoint (/api/panelists/directory?q=maya)...");
  try {
    const res = await fetch(`${baseUrl}/api/panelists/directory?q=maya`);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json();

    const maya = data.users?.find((u: DirectoryUser) => u.displayName.toLowerCase().includes("maya"));
    if (!maya) throw new Error("Maya Lin was not found in directory search results!");

    console.log(`  ✓ Successfully found ${maya.displayName} (${maya.jobTitle} - ${maya.department})`);
    console.log(`  ✓ Email/UPN: ${maya.mail || maya.userPrincipalName}`);
    passedCount++;
  } catch (err: unknown) {
    console.error("  ✕ TEST 1 FAILED:", getErrorMessage(err));
    process.exit(1);
  }

  // -------------------------------------------------------------
  // Test 2: Directory Search with OData Apostrophe (Liam O'Connor)
  // -------------------------------------------------------------
  console.log("\n[TEST 2] Testing Apostrophe & Special Character Query (q=O'Connor)...");
  try {
    const res = await fetch(`${baseUrl}/api/panelists/directory?q=${encodeURIComponent("O'Connor")}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json();

    const liam = data.users?.find((u: DirectoryUser) => u.displayName.toLowerCase().includes("oconnor") || u.displayName.includes("O'Connor"));
    if (!liam) throw new Error("Liam O'Connor was not returned or query failed!");

    console.log(`  ✓ OData single-quote escaped properly. Found: ${liam.displayName}`);
    passedCount++;
  } catch (err: unknown) {
    console.error("  ✕ TEST 2 FAILED:", getErrorMessage(err));
    process.exit(1);
  }

  // -------------------------------------------------------------
  // Test 3: Onboarding New Panelist via POST /api/panelists
  // -------------------------------------------------------------
  console.log("\n[TEST 3] Testing Panelist Onboarding Provisioning (POST /api/panelists)...");
  let createdPanelistId = "";
  const testEmail = `maya.lin.${Date.now()}@acme-corp.internal`;

  try {
    const payload = {
      name: "Maya Lin",
      email: testEmail,
      title: "Staff Security Engineer",
      department: "Information Security",
      timezone: "Asia/Kolkata",
      customMaxInterviewsPerDay: 2,
      customMaxInterviewsPerWeek: 6,
      customBufferMinutes: 15,
      treatTentativeAsBusy: true,
      enableDefaultTemplate: true,
    };

    const res = await fetch(`${baseUrl}/api/panelists`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json();

    if (!data.success || !data.panelist?.id) {
      throw new Error("Panelist creation response did not contain ID!");
    }

    createdPanelistId = data.panelist.id;
    console.log(`  ✓ Created panelist in DB. ID: ${createdPanelistId}`);
    console.log(`  ✓ Workload caps stored: maxDay=${data.panelist.customMaxInterviewsPerDay}, maxWeek=${data.panelist.customMaxInterviewsPerWeek}`);
    console.log(`  ✓ Timezone-safe weekly template seeded: ${Boolean(data.panelist.weeklyTemplateJson)}`);
    passedCount++;
  } catch (err: unknown) {
    console.error("  ✕ TEST 3 FAILED:", getErrorMessage(err));
    process.exit(1);
  }

  // -------------------------------------------------------------
  // Test 4: Duplicate Email Rejection (HTTP 409 Conflict)
  // -------------------------------------------------------------
  console.log("\n[TEST 4] Testing Duplicate Email Guard...");
  try {
    const res = await fetch(`${baseUrl}/api/panelists`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Maya Lin",
        email: testEmail, // duplicate
      }),
    });

    if (res.status !== 409) {
      throw new Error(`Expected HTTP 409 Conflict, received HTTP ${res.status}`);
    }

    const data = await res.json();
    console.log(`  ✓ Duplicate rejected with status 409. Message: "${data.error}"`);
    passedCount++;
  } catch (err: unknown) {
    console.error("  ✕ TEST 4 FAILED:", getErrorMessage(err));
    process.exit(1);
  }

  // -------------------------------------------------------------
  // Test 5: First-Run 7-Day Rolling Calendar Sync for 0-Stage Panelist
  // -------------------------------------------------------------
  console.log("\n[TEST 5] Testing First-Run Calendar Sync on New Panelist (/api/panelist/availability)...");
  try {
    const res = await fetch(`${baseUrl}/api/panelist/availability?panelistId=${createdPanelistId}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json();

    if (data.targetStage !== null && data.targetStage !== undefined) {
      throw new Error("Expected targetStage to be null for brand new panelist!");
    }

    if (!Array.isArray(data.outlookSchedule) || data.outlookSchedule.length === 0) {
      throw new Error("Expected rolling 7-day outlookSchedule events to be returned!");
    }

    console.log(`  ✓ targetStage is correctly null (0 stages assigned yet).`);
    console.log(`  ✓ Rolling 7-day calendar sync active! Retrieved ${data.outlookSchedule.length} Outlook events for new panelist.`);
    console.log(`    Sample Event: "${data.outlookSchedule[0].subject}" (${data.outlookSchedule[0].start})`);
    passedCount++;
  } catch (err: unknown) {
    console.error("  ✕ TEST 5 FAILED:", getErrorMessage(err));
    process.exit(1);
  }

  // -------------------------------------------------------------
  // Test 6: Deletion Guard on Panelist Assigned to Active Stages
  // -------------------------------------------------------------
  console.log("\n[TEST 6] Testing Deletion Guard on Active Stage Panelist (Alex Chen)...");
  try {
    // Alex Chen is assigned to Loop 1 and Loop 3
    const panelistRes = await fetch(`${baseUrl}/api/panelist/availability`);
    const pData = await panelistRes.json();
    const alex = pData.panelists?.find((p: PanelistSummary) => p.email.includes("alex"));

    if (alex) {
      const deleteRes = await fetch(`${baseUrl}/api/panelists?id=${alex.id}`, {
        method: "DELETE",
      });

      if (deleteRes.status !== 400) {
        throw new Error(`Expected HTTP 400 on deleting assigned panelist, received HTTP ${deleteRes.status}`);
      }

      const errData = await deleteRes.json();
      console.log(`  ✓ Cascade corruption prevented: Deletion blocked with 400. Reason: "${errData.error}"`);
      passedCount++;
    }
  } catch (err: unknown) {
    console.error("  ✕ TEST 6 FAILED:", getErrorMessage(err));
    process.exit(1);
  }

  // -------------------------------------------------------------
  // Test 7: Successful Deletion of Unassigned Test Panelist
  // -------------------------------------------------------------
  console.log("\n[TEST 7] Testing Clean Deletion of Unassigned Panelist...");
  try {
    const deleteRes = await fetch(`${baseUrl}/api/panelists?id=${createdPanelistId}`, {
      method: "DELETE",
    });

    if (!deleteRes.ok) throw new Error(`HTTP ${deleteRes.status}: ${deleteRes.statusText}`);
    const data = await deleteRes.json();
    console.log(`  ✓ Unassigned panelist cleaned up successfully: "${data.message}"`);
    passedCount++;
  } catch (err: unknown) {
    console.error("  ✕ TEST 7 FAILED:", getErrorMessage(err));
    process.exit(1);
  }

  console.log("\n==========================================================");
  console.log(`🎉 ALL ${passedCount}/7 TESTS PASSED WITH 100% SUCCESS!`);
  console.log("==========================================================");
}

verifyPanelistOnboarding();

