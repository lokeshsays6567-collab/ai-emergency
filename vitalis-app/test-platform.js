const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const { DatabaseSync } = require("node:sqlite");
const { runMigrations, rollbackLastMigration } = require("./db/migrations");
const { getAnalytics } = require("./db/database");
const authRoutes = require("./routes/auth");
const triageRoutes = require("./routes/triage");
const hospitalsRoutes = require("./routes/hospitals");

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use("/api/auth", authRoutes);
app.use("/api/triage", triageRoutes);
app.use("/api/hospitals", hospitalsRoutes);

async function run() {
  console.log("=== RUNNING AI-EMERGENY AP & TELANGANA PLATFORM TESTS ===\n");

  // 1. Test reversible migrations on isolated in-memory DB
  const memDb = new DatabaseSync(":memory:");
  runMigrations(memDb);
  const tablesAfterUp = memDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  assert(tablesAfterUp.includes("hospitals"), "Migration up should create hospitals table");
  assert(tablesAfterUp.includes("districts"), "Migration up should create districts table");
  const rolledV3 = rollbackLastMigration(memDb);
  assert(rolledV3 && rolledV3.version === 3, "Rollback should revert migration v3 first");
  const rolledV2 = rollbackLastMigration(memDb);
  assert(rolledV2 && rolledV2.version === 2, "Rollback should revert migration v2 second");
  const rolledV1 = rollbackLastMigration(memDb);
  assert(rolledV1 && rolledV1.version === 1, "Third rollback should revert migration v1");
  const tablesAfterDown = memDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  assert(!tablesAfterDown.includes("hospitals"), "Migration down should drop hospitals table");
  console.log("[PASS] Reversible database migrations (up & down v1 + v2 + v3)");

  const server = app.listen(3098);
  const baseUrl = "http://localhost:3098";

  try {
    // 2. Auth signup + cookie
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "QA Engineer",
        email: `qa_${Date.now()}@ai-emergeny.test`,
        password: "password123",
      }),
    });
    assert.equal(signupRes.status, 201);
    const cookie = signupRes.headers.get("set-cookie");
    assert(cookie, "Auth cookie must be set");
    const headers = { "Content-Type": "application/json", Cookie: cookie };
    console.log("[PASS] Authentication signup & JWT cookie");

    // 3. Unauthorized access blocked
    const unauthRes = await fetch(`${baseUrl}/api/hospitals/analytics`);
    assert.equal(unauthRes.status, 401);
    console.log("[PASS] Unauthenticated access to /api/hospitals blocked (401)");

    // 4. Geography: 2 states, 26 AP districts, 33 TS districts
    const geoRes = await fetch(`${baseUrl}/api/hospitals/geography`, { headers });
    assert.equal(geoRes.status, 200);
    const geo = await geoRes.json();
    assert.equal(geo.states.length, 2, "Must have 2 states");
    const apDists = geo.districts.filter((d) => d.state_name === "Andhra Pradesh");
    const tsDists = geo.districts.filter((d) => d.state_name === "Telangana");
    assert.equal(apDists.length, 26, `Expected 26 AP districts, got ${apDists.length}`);
    assert.equal(tsDists.length, 33, `Expected 33 TS districts, got ${tsDists.length}`);
    assert(apDists.every((d) => d.hospital_count > 0), "Every AP district must have >= 1 hospital");
    assert(tsDists.every((d) => d.hospital_count > 0), "Every TS district must have >= 1 hospital");
    console.log("[PASS] Geography covers 2 states, 26/26 AP districts, 33/33 TS districts");

    // 5. Analytics accuracy
    const analyticsRes = await fetch(`${baseUrl}/api/hospitals/analytics`, { headers });
    assert.equal(analyticsRes.status, 200);
    const analytics = await analyticsRes.json();
    assert.equal(analytics.summary.ap_districts_covered, 26);
    assert.equal(analytics.summary.ts_districts_covered, 33);
    assert(analytics.summary.total_facilities > 9000, "Total facilities should exceed 9000");
    assert.equal(
      analytics.summary.verified_count + analytics.summary.partially_verified_count + analytics.summary.unverified_count,
      analytics.summary.total_facilities,
      "Verification breakdown must sum to total_facilities"
    );
    console.log("[PASS] Analytics totals & verification counts are consistent");

    // 6. Directory filtering & pagination
    const dirRes = await fetch(`${baseUrl}/api/hospitals?state=Andhra+Pradesh&district=Visakhapatnam&limit=10`, { headers });
    assert.equal(dirRes.status, 200);
    const dir = await dirRes.json();
    assert(dir.total > 0 && dir.hospitals.length > 0);
    assert(dir.hospitals.every((h) => h.state === "Andhra Pradesh" && h.district === "Visakhapatnam"));
    console.log(`[PASS] Directory filtering (Visakhapatnam, AP: ${dir.total} hospitals)`);

    // 6b. Directory proximity search (nearby hospitals from user location)
    const nearDirRes = await fetch(`${baseUrl}/api/hospitals?lat=17.6868&lng=83.2185&sortBy=nearest&radiusKm=15&excludeSubCentres=true&limit=10`, { headers });
    assert.equal(nearDirRes.status, 200);
    const nearDir = await nearDirRes.json();
    assert(nearDir.total > 0 && nearDir.hospitals.length > 0);
    assert(Number.isFinite(nearDir.hospitals[0].distanceKm), "Proximity search must include distanceKm");
    assert(nearDir.hospitals[0].distanceKm <= 15, "Radius filter must enforce <= 15 km");
    for (let i = 1; i < nearDir.hospitals.length; i++) {
      assert(nearDir.hospitals[i].distanceKm >= nearDir.hospitals[i - 1].distanceKm, "Must be sorted nearest first");
    }
    console.log(`[PASS] Directory proximity search (${nearDir.total} within 15 km; nearest: ${nearDir.hospitals[0].name} at ${nearDir.hospitals[0].distanceKm} km)`);

    // 7. Hospital detail endpoint
    const detailId = dir.hospitals[0].id;
    const detailRes = await fetch(`${baseUrl}/api/hospitals/${detailId}`, { headers });
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal(detail.hospital.id, detailId);
    console.log(`[PASS] Hospital detail view (${detail.hospital.name})`);

    // 8. Map markers endpoint (excludes Unverified/Incorrect by default + supports hospitalId)
    const mapRes = await fetch(`${baseUrl}/api/hospitals/map?state=Telangana&limit=200`, { headers });
    assert.equal(mapRes.status, 200);
    const mapData = await mapRes.json();
    assert(mapData.count > 0);
    assert(mapData.markers.every((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng)));
    assert(mapData.markers.every((m) => m.geolocation_status === "Verified" || m.geolocation_status === "Partially Verified"), "Map must exclude Unverified/Incorrect locations");
    console.log(`[PASS] Map markers endpoint (${mapData.count} verified Telangana markers)`);

    // 8b. Location audit & boundary validation
    const auditRes = await fetch(`${baseUrl}/api/hospitals/locations/audit`, { headers });
    assert.equal(auditRes.status, 200);
    const audit = await auditRes.json();
    assert(audit.counts.total > 9000);
    assert(audit.counts.incorrect >= 2, "Should flag out-of-state Telangana coordinates as Incorrect");

    const badLocRes = await fetch(`${baseUrl}/api/hospitals/H00308/location`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ lat: 12.9716, lng: 77.5946, notes: "Should reject Bangalore coords for Telangana" }),
    });
    assert.equal(badLocRes.status, 400, "Must reject coordinates outside Telangana boundaries");
    console.log(`[PASS] Geolocation audit & state-boundary validation (flagged ${audit.counts.incorrect} incorrect, ${audit.counts.unverified} unverified)`);

    // 9. Triage in Andhra Pradesh (Visakhapatnam coordinates)
    const apTriageRes = await fetch(`${baseUrl}/api/triage/ai-detect`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        description: "Severe chest pain radiating to left arm with sweating",
        lat: 17.6868,
        lng: 83.2185,
      }),
    });
    assert.equal(apTriageRes.status, 200);
    const apTriage = await apTriageRes.json();
    assert(apTriage.hospitals.length > 0);
    assert.equal(apTriage.aiAnalysis.requiredDoctor, "Cardiologist", "Chest pain should require a Cardiologist");
    assert.equal(apTriage.hospitals[0].doctorAvailable, true, "Returned hospital must have required doctor available");
    assert(apTriage.hospitals[0].availableDoctorLabel, "Returned hospital must include availableDoctorLabel");
    assert.equal(apTriage.hospitals[0].state, "Andhra Pradesh", "Nearest hospital in Vizag should be in Andhra Pradesh");
    console.log(`[PASS] AP Triage routing + doctor matching (${apTriage.aiAnalysis.requiredDoctor} at ${apTriage.hospitals[0].name}, ${apTriage.hospitals[0].distanceKm} km)`);

    // 10. Export CSV, Excel, JSON
    for (const fmt of ["csv", "excel", "json"]) {
      const expRes = await fetch(`${baseUrl}/api/hospitals/export?state=Andhra+Pradesh&district=Guntur&format=${fmt}`, { headers });
      assert.equal(expRes.status, 200);
      const bodyText = await expRes.text();
      assert(bodyText.length > 100, `Export ${fmt} must return non-empty data`);
    }
    console.log("[PASS] Data export (CSV, Excel .xls, JSON)");

    // 11. Import validation & duplicate prevention
    const uniqueName = `QA Test Clinic ${Date.now()}`;
    const csvPayload = [
      "name,state,district,ownership_type,lat,lng",
      `${uniqueName},Andhra Pradesh,Guntur,Private,16.3067,80.4365`,
      `${uniqueName},Andhra Pradesh,Guntur,Private,16.3067,80.4365`,
      `,Andhra Pradesh,UnknownDistrict,Private,16.3,80.4`,
    ].join("\n");

    const impRes = await fetch(`${baseUrl}/api/hospitals/import`, {
      method: "POST",
      headers,
      body: JSON.stringify({ filename: "qa_test.csv", format: "csv", content: csvPayload }),
    });
    assert.equal(impRes.status, 200);
    const imp = await impRes.json();
    assert.equal(imp.total_rows, 3);
    assert.equal(imp.inserted_count, 1);
    assert.equal(imp.duplicate_count, 1);
    assert.equal(imp.error_count, 1);
    const { getDb } = require("./db/database");
    getDb().prepare("DELETE FROM hospitals WHERE name = ?").run(uniqueName);
    getDb().prepare("DELETE FROM import_logs WHERE filename = 'qa_test.csv'").run();
    console.log("[PASS] Data import validation, duplicate prevention, and error reporting");

    // Print final analytics snapshot for report
    const finalStats = getAnalytics();
    console.log("\n=== DATABASE ANALYTICS SNAPSHOT ===");
    console.log(JSON.stringify(finalStats.summary, null, 2));

    console.log("\nALL PLATFORM TESTS PASSED SUCCESSFULLY!");
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error("Platform test failed:", err);
  process.exit(1);
});
