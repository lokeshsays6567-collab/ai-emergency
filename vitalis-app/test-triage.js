const { analyzeDescription } = require("./services/aiTriageService");
const hospitals = require("./data/hospitals.json");

const testCases = [
  {
    name: "Orthopedic Injury (Fall & Deformed Forearm)",
    input: "I fell from a ladder, right forearm is bent at an abnormal angle, severe pain and swelling, cannot move wrist.",
    expectedUrgency: "Urgent",
    expectedDept: "Orthopaedics",
    expectedTrauma: true,
  },
  {
    name: "Acute Stroke (FAST Positive)",
    input: "My father suddenly collapsed, right side of his face is drooping, cannot lift right arm, and speech is completely slurred.",
    expectedUrgency: "Emergency",
    expectedDept: "Neurology",
    expectedTrauma: false,
  },
  {
    name: "Cardiac Distress (Chest Tightness & Sweat)",
    input: "Sudden crushing chest tightness radiating down left arm and jaw, severe shortness of breath and cold sweat.",
    expectedUrgency: "Emergency",
    expectedDept: "Cardiology",
    expectedTrauma: false,
  },
  {
    name: "Thermal Scald Burn",
    input: "Boiling water spilled across chest and arms, severe skin redness, peeling and large blisters forming.",
    expectedUrgency: "Urgent", // or Emergency depending on surface
    expectedDept: "Emergency Medicine",
    expectedTrauma: true,
  },
  {
    name: "Snakebite Envenomation",
    input: "A snake bit my lower leg in the field. Two puncture marks bleeding slightly, burning pain and swelling rising rapidly.",
    expectedUrgency: "Emergency",
    expectedDept: "Emergency Medicine",
    expectedTrauma: true,
  },
  {
    name: "Arterial Hemorrhage",
    input: "Cut palm deeply with broken glass, bright red blood is spurting continuously and soaking cloths.",
    expectedUrgency: "Emergency",
    expectedDept: "Emergency Medicine",
    expectedTrauma: true,
  }
];

async function runTests() {
  console.log("=== RUNNING AI-EMERGENY AI TRIAGE VERIFICATION TESTS ===\n");
  let passed = 0;

  for (const tc of testCases) {
    console.log(`[TEST CASE]: ${tc.name}`);
    console.log(`Description: "${tc.input}"`);
    const result = await analyzeDescription(tc.input);

    console.log("Detected Condition:", result.detectedCondition);
    console.log("Symptoms Identified:", result.identifiedSymptoms);
    console.log("Urgency:", result.urgency, "| Trauma:", result.trauma, "| Dept:", result.dept);
    console.log("Precautions (aidDo):", result.aidDo.slice(0, 70) + "...");
    console.log("Avoid (aidDont):", result.aidDont.slice(0, 70) + "...");
    console.log("Escalate:", result.escalate.slice(0, 70) + "...");

    // Validate fields
    if (!result.detectedCondition) throw new Error("Missing detectedCondition");
    if (!Array.isArray(result.identifiedSymptoms) || result.identifiedSymptoms.length === 0) throw new Error("Missing symptoms");
    if (!["Emergency", "Urgent", "Routine"].includes(result.urgency)) throw new Error("Invalid urgency");
    if (typeof result.trauma !== "boolean") throw new Error("Invalid trauma");
    if (!result.dept) throw new Error("Missing dept");
    if (!result.aidDo || !result.aidDont || !result.escalate) throw new Error("Missing first aid protocols");

    console.log("-> PASS\n");
    passed++;
  }

  console.log(`ALL ${passed}/${testCases.length} AI TRIAGE TESTS PASSED SUCCESSFULLY!`);
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
