const assert = require("node:assert/strict");
const { recommendHospitalsForDisease } = require("./services/diseaseRecommendationService");

console.log("=== RUNNING AI-EMERGENY DISEASE-BASED RECOMMENDATION TESTS (PHASE 12) ===\n");

// 1. All 12 core diseases in Telangana (Hyderabad)
const diseaseCases = [
  { query: "Cancer", expectedDisease: "Cancer", expectedSpec: "Oncology" },
  { query: "Heart Disease", expectedDisease: "Heart Disease", expectedSpec: "Cardiology" },
  { query: "Kidney Disease", expectedDisease: "Kidney Disease", expectedSpec: "Nephrology" },
  { query: "Stroke", expectedDisease: "Stroke", expectedSpec: "Neurology" },
  { query: "Brain Tumor", expectedDisease: "Brain Tumor", expectedSpec: "Neurosurgery" },
  { query: "Diabetes", expectedDisease: "Diabetes", expectedSpec: "Endocrinology" },
  { query: "Lung Disease", expectedDisease: "Lung Disease", expectedSpec: "Pulmonology" },
  { query: "Bone Fracture", expectedDisease: "Bone Fracture", expectedSpec: "Orthopaedics" },
  { query: "Eye Disease", expectedDisease: "Eye Disorders", expectedSpec: "Ophthalmology" },
  { query: "Skin Disease", expectedDisease: "Skin Diseases", expectedSpec: "Dermatology" },
  { query: "Liver Disease", expectedDisease: "Liver Disease", expectedSpec: "Hepatology" },
  { query: "Blood Cancer", expectedDisease: "Blood Cancer", expectedSpec: "Hematology" },
];

const topHospitalSets = {};

for (const tc of diseaseCases) {
  const res = recommendHospitalsForDisease({
    query: tc.query,
    state: "Telangana",
    district: "Hyderabad",
    radiusKm: 25,
    limit: 5,
  });
  assert.equal(res.status, "ok", `Expected ok for ${tc.query}, got ${res.status}: ${res.message}`);
  assert.equal(res.disease.name, tc.expectedDisease);
  assert(res.hospitals.length > 0, `Expected hospitals for ${tc.query}`);

  const top = res.hospitals[0];
  assert(top.recommendationReason && top.recommendationReason.includes("Recommended because"), "Must include data-backed explanation");
  assert(
    top.matchedPrimarySpecialties.length > 0 || top.matchedSecondarySpecialties.length > 0 || top.matchedTreatments.length > 0,
    `${tc.query}: top hospital ${top.name} must have matched specialty/treatment`
  );

  topHospitalSets[tc.query] = res.hospitals.map((h) => h.id).join(",");
  console.log(`[PASS] ${tc.query.padEnd(15)} -> Top: ${top.name} (${top.distanceKm} km) | ${top.recommendationReason}`);
}

// 2. Verify different diseases produce DIFFERENT hospital lists (not identical generic list)
assert.notEqual(topHospitalSets["Cancer"], topHospitalSets["Kidney Disease"], "Cancer and Kidney Disease must not return identical lists");
assert.notEqual(topHospitalSets["Cancer"], topHospitalSets["Eye Disease"], "Cancer and Eye Disease must not return identical lists");
assert.notEqual(topHospitalSets["Heart Disease"], topHospitalSets["Skin Disease"], "Heart Disease and Skin Disease must not return identical lists");
console.log("[PASS] Different diseases produce distinct, medically relevant hospital recommendations");

// 3. Test across 9 Telangana districts
const tsDistricts = [
  "Hyderabad", "Warangal", "Karimnagar", "Khammam",
  "Nizamabad", "Nalgonda", "Mahabubnagar", "Siddipet", "Adilabad",
];
for (const dist of tsDistricts) {
  const res = recommendHospitalsForDisease({
    query: "Kidney Disease",
    state: "Telangana",
    district: dist,
    radiusKm: 50,
    limit: 5,
  });
  assert.equal(res.status, "ok", `Expected ok in ${dist} for Kidney Disease`);
  assert(res.hospitals.length > 0, `Expected hospitals for ${dist}`);
  console.log(`[PASS] District ${dist.padEnd(14)} -> Nearest Nephrology/Dialysis: ${res.hospitals[0].name} (${res.hospitals[0].distanceKm} km)`);
}

// 4. Ambiguous query asks for clarification instead of guessing
const amb = recommendHospitalsForDisease({ query: "pain", state: "Telangana", district: "Hyderabad" });
assert.equal(amb.status, "ambiguous");
console.log(`[PASS] Ambiguous query guardrail: "${amb.message}"`);

// 5. Missing location does NOT silently default to Hyderabad
const noLoc = recommendHospitalsForDisease({ query: "Cancer", state: "Telangana" });
assert.equal(noLoc.status, "location_required");
console.log(`[PASS] No silent Hyderabad fallback: "${noLoc.message}"`);

// 6. Progressive radius fallback in remote area (Mulugu, Cancer, 5 km -> expands across Telangana)
const fallback = recommendHospitalsForDisease({
  query: "Cancer",
  state: "Telangana",
  district: "Mulugu",
  radiusKm: 5,
});
assert.equal(fallback.status, "ok");
assert.equal(fallback.expandedRadius, true);
assert(fallback.fallbackNotice && fallback.fallbackNotice.includes("Expanded search"));
console.log(`[PASS] Progressive radius fallback: ${fallback.fallbackNotice}`);

// 7. Andhra Pradesh future-ready check
const apRes = recommendHospitalsForDisease({
  query: "Heart Disease",
  state: "Andhra Pradesh",
  district: "Visakhapatnam",
  radiusKm: 25,
});
assert.equal(apRes.status, "ok");
assert.equal(apRes.hospitals[0].state, "Andhra Pradesh");
console.log(`[PASS] Andhra Pradesh readiness: ${apRes.hospitals[0].name} (${apRes.hospitals[0].distanceKm} km)`);

console.log("\nALL 12-DISEASE & 9-DISTRICT RECOMMENDATION TESTS PASSED!");
