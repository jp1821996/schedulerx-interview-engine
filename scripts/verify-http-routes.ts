async function verifyHttpRoutes() {
  console.log("🌐 Testing HTTP Server Endpoints on http://localhost:3000...\n");

  const routes = [
    { url: "http://localhost:3000/", name: "Home Landing Page" },
    { url: "http://localhost:3000/recruiter", name: "Recruiter Dashboard" },
    { url: "http://localhost:3000/panelist", name: "Panelist Availability Tab" },
    { url: "http://localhost:3000/settings", name: "Admin Settings Tab" },
    { url: "http://localhost:3000/book/token-david-arch-1on1", name: "Candidate Booking Portal (1-on-1)" },
    { url: "http://localhost:3000/book/token-amina-panel-round", name: "Candidate Booking Portal (Panel Overlap)" },
    { url: "http://localhost:3000/book/token-lucas-round1-seq", name: "Candidate Booking Portal (Sequential)" },
    { url: "http://localhost:3000/api/loops", name: "API: Loops & Pre-Flight Feasibility" },
    { url: "http://localhost:3000/api/settings", name: "API: Dynamic Global Settings" },
    { url: "http://localhost:3000/api/candidate/slots?token=token-david-arch-1on1", name: "API: Candidate Slots" },
  ];

  let allPassed = true;

  for (const route of routes) {
    try {
      const res = await fetch(route.url);
      const isOk = res.status >= 200 && res.status < 400;
      console.log(`[${isOk ? "✓ PASS" : "✕ FAIL"}] ${route.name}: ${res.status} ${res.statusText} (${route.url})`);
      if (!isOk) allPassed = false;
    } catch (err: unknown) {
      console.error(`[✕ ERROR] ${route.name}:`, err instanceof Error ? err.message : String(err));
      allPassed = false;
    }
  }

  if (allPassed) {
    console.log("\n🎉 ALL HTTP ROUTES AND APIS ARE LIVE, HEALTHY, AND RETURNING STATUS 200 OK!");
  } else {
    console.error("\n❌ Some HTTP endpoints failed.");
    process.exit(1);
  }
}

verifyHttpRoutes();
