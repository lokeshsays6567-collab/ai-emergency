const express = require("express");
const cookieParser = require("cookie-parser");
const authRoutes = require("./routes/auth");
const triageRoutes = require("./routes/triage");

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/api/auth", authRoutes);
app.use("/api/triage", triageRoutes);

const server = app.listen(3099, async () => {
  console.log("Test server started on port 3099");
  try {
    const baseUrl = "http://localhost:3099";

    // 1. Signup a user
    const userEmail = `aitest_${Date.now()}@example.com`;
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Test Doctor",
        email: userEmail,
        password: "password123",
      }),
    });

    const cookie = signupRes.headers.get("set-cookie");
    console.log("Signup status:", signupRes.status, "Has cookie:", !!cookie);
    if (!cookie) throw new Error("Failed to get auth cookie from signup");

    // 2. Call /api/triage/ai-detect
    console.log("\nTesting POST /api/triage/ai-detect...");
    const aiRes = await fetch(`${baseUrl}/api/triage/ai-detect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        description: "I fell from roof, acute shoulder deformity, cannot move arm and sharp intense pain.",
        lat: 17.385,
        lng: 78.4867,
      }),
    });

    console.log("AI Detect HTTP status:", aiRes.status);
    const aiData = await aiRes.json();
    console.log("AI Condition:", aiData.aiAnalysis?.detectedCondition);
    console.log("AI Department:", aiData.aiAnalysis?.dept);
    console.log("AI Symptoms:", aiData.aiAnalysis?.identifiedSymptoms);
    console.log("Hospitals Found:", aiData.hospitals?.length);
    if (aiData.hospitals && aiData.hospitals.length > 0) {
      console.log("Nearest Hospital:", aiData.hospitals[0].name, `${aiData.hospitals[0].distanceKm} km`);
    }

    if (!aiData.aiAnalysis || !aiData.hospitals || aiData.hospitals.length === 0) {
      throw new Error("AI Detect failed to return analysis or hospitals");
    }

    // 3. Call /api/triage/search with natural language description (backward compat AI fallback)
    console.log("\nTesting POST /api/triage/search with natural language description...");
    const searchRes = await fetch(`${baseUrl}/api/triage/search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        query: "My mother is having sudden slurred speech and her face is drooping on the left side",
        lat: 17.385,
        lng: 78.4867,
      }),
    });

    console.log("Search HTTP status:", searchRes.status);
    const searchData = await searchRes.json();
    console.log("Search Matched Keyword:", searchData.match?.keyword);
    console.log("Search AI Analysis Present:", !!searchData.aiAnalysis);
    console.log("Hospitals Found:", searchData.hospitals?.length);

    if (!searchData.match || !searchData.aiAnalysis) {
      throw new Error("Search route failed to trigger AI fallback for natural language");
    }

    console.log("\nALL ENDPOINT INTEGRATION TESTS PASSED!");
  } catch (err) {
    console.error("Integration test error:", err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
