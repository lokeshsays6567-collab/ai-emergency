const express = require("express");
const { getAllTriageCandidates } = require("../db/database");
const { getDoctorForDept } = require("../data/doctorMapping");
const symptoms = require("../data/symptoms.json");
const { requireAuth } = require("../middleware/auth");
const aiTriageService = require("../services/aiTriageService");

const router = express.Router();

// All triage endpoints require the user to be signed in.
router.use(requireAuth);

function getHospitalsPool() {
  return getAllTriageCandidates();
}


/* =========================================================
   DISTANCE CALCULATION
========================================================= */

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371; // Earth's radius in KM

  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}


/* =========================================================
   CHECK VALID HOSPITAL COORDINATES
========================================================= */

function hasValidCoordinates(hospital) {
  return (
    Number.isFinite(hospital.lat) &&
    Number.isFinite(hospital.lng) &&
    hospital.lat >= -90 &&
    hospital.lat <= 90 &&
    hospital.lng >= -180 &&
    hospital.lng <= 180
  );
}

/* =========================================================
   CHECK IF PROPER HOSPITAL (NOT TINY VILLAGE SUB-CENTRE)
========================================================= */

function isProperHospital(h) {
  if (!h || !hasValidCoordinates(h)) return false;
  const name = (h.name || "").toLowerCase();
  const fType = (h.facilityType || h.category || "").toLowerCase();
  const type = (h.type || "").toLowerCase();

  // Exclude village sub-centres
  if (fType.includes("sub centre") || name.startsWith("sub centre")) {
    return false;
  }

  return (
    fType.includes("teaching hospital") ||
    fType.includes("hospital") ||
    fType.includes("private hospital") ||
    fType.includes("medical college") ||
    fType.includes("super-speciality") ||
    fType.includes("corporate") ||
    fType.includes("trust") ||
    fType.includes("area hospital") ||
    fType.includes("district hospital") ||
    fType.includes("general hospital") ||
    fType.includes("community health") ||
    fType.includes("primary health") ||
    h.category_tier === "Tertiary" ||
    h.category_tier === "Secondary" ||
    type.includes("hospital") ||
    type.includes("teaching") ||
    name.includes("hospital") ||
    name.includes("institute") ||
    name.includes("medical sciences") ||
    name.includes("nims") ||
    name.includes("rims") ||
    name.includes("svims") ||
    name.includes("aiims") ||
    name.includes("kgh") ||
    name.includes("ggh") ||
    name.includes("general hospital") ||
    name.includes("area hospital") ||
    name.includes("district hospital") ||
    name.includes("maternity hospital") ||
    name.includes("chc") ||
    name.includes("community health") ||
    (Array.isArray(h.specialties) && h.specialties.length > 0) ||
    h.emergency === true ||
    h.trauma === true
  );
}


/* =========================================================
   PRESET LOCATIONS FOR QUICK SELECTION (TS + AP)
========================================================= */

const { AP_DISTRICTS, TS_DISTRICTS } = require("../data/geography");

const PRESET_LOCATIONS = [
  ...TS_DISTRICTS.map((d) => ({
    id: `ts_${d.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    name: `${d.name} (TS)`,
    lat: d.lat,
    lng: d.lng,
    state: "Telangana",
    district: d.name,
  })),
  ...AP_DISTRICTS.map((d) => ({
    id: `ap_${d.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    name: `${d.name} (AP)`,
    lat: d.lat,
    lng: d.lng,
    state: "Andhra Pradesh",
    district: d.name,
  })),
];


/* =========================================================
   SYMPTOM MATCHING
========================================================= */

function matchSymptom(query) {
  const q = (query || "").trim().toLowerCase();

  if (!q) return null;

  let best = null;
  let bestScore = 0;

  symptoms.forEach((s) => {
    let score = 0;

    const keyword = (s.keyword || "").toLowerCase();

    if (keyword === q) {
      score = 100;
    } else if (keyword.includes(q) || q.includes(keyword)) {
      score = 60;
    } else {
      const qWords = q.split(/\s+/);
      const kWords = keyword.split(/\s+/);

      const overlap = qWords.filter((word) =>
        kWords.includes(word)
      ).length;

      score = overlap * 20;
    }

    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  });

  return bestScore > 0 ? best : null;
}


/* =========================================================
   FIND HOSPITALS FOR SYMPTOM (PROPER & NEAREST WITH SCORING)
========================================================= */

function nearestHospitals({
  dept,
  secondary,
  urgency,
  trauma,
  lat,
  lng,
  limit = 8,
}) {
  console.log("\nSearching nearest proper hospitals...");
  console.log("Coordinates:", { lat, lng });
  console.log("Department:", dept, "| Secondary:", secondary, "| Urgency:", urgency, "| Trauma:", trauma);

  // 1. Get proper hospitals with valid coordinates
  const allHospitals = getHospitalsPool();
  let pool = allHospitals.filter(isProperHospital);

  // If in remote area where proper hospitals are sparse, include all valid facilities
  if (pool.length === 0) {
    pool = allHospitals.filter(hasValidCoordinates);
  }

  const requiredDoctor = getDoctorForDept(dept);
  const secondaryDoctor = secondary ? getDoctorForDept(secondary) : null;

  // 2. Score every candidate by distance and clinical/doctor match
  const evaluated = pool.map((hospital) => {
    const distanceKm = Number(
      haversine(lat, lng, hospital.lat, hospital.lng).toFixed(1)
    );

    const specialties = Array.isArray(hospital.specialties)
      ? hospital.specialties
      : [];

    const isPrimaryMatch = dept ? specialties.includes(dept) : false;
    const isSecondaryMatch = secondary ? specialties.includes(secondary) : false;
    const isSpecialtyMatch = isPrimaryMatch || isSecondaryMatch;
    const isEmergency = Boolean(hospital.emergency);
    const isTrauma = Boolean(hospital.trauma);

    const doctorAvailable =
      isPrimaryMatch ||
      isSecondaryMatch ||
      ((dept === "Emergency Medicine" || dept === "Trauma Care") && isEmergency);

    let availableDoctorLabel = null;
    if (isPrimaryMatch) {
      availableDoctorLabel = `${requiredDoctor} Available`;
    } else if (isSecondaryMatch && secondaryDoctor) {
      availableDoctorLabel = `${secondaryDoctor} Available`;
    } else if ((dept === "Emergency Medicine" || dept === "Trauma Care") && isEmergency) {
      availableDoctorLabel = "Emergency Medicine Physician Available (24×7)";
    }

    // Capability score (modest bonus so nearby proper hospitals aren't beaten by far-away ones)
    let capabilityBonus = 0;
    if (isPrimaryMatch) capabilityBonus += 25;
    else if (isSecondaryMatch) capabilityBonus += 15;

    if (urgency === "Emergency" && isEmergency) capabilityBonus += 15;
    if (trauma === true && isTrauma) capabilityBonus += 15;

    const rankScore = distanceKm - (capabilityBonus * 0.08);

    // Match badge to explain why it was recommended
    let matchBadge = "Nearby Hospital";
    if (isPrimaryMatch && isTrauma && trauma) {
      matchBadge = `Best Match · ${requiredDoctor} & Trauma`;
    } else if (isPrimaryMatch && isEmergency) {
      matchBadge = `Best Match · ${requiredDoctor} (24×7)`;
    } else if (isPrimaryMatch) {
      matchBadge = `${requiredDoctor} Available`;
    } else if (isSecondaryMatch && secondaryDoctor) {
      matchBadge = `${secondaryDoctor} Available`;
    } else if (isTrauma && trauma) {
      matchBadge = "Trauma Center Ready";
    } else if (isEmergency) {
      matchBadge = "24×7 Emergency Ready";
    }

    return {
      ...hospital,
      distanceKm,
      isSpecialtyMatch,
      isPrimaryMatch,
      isEmergency,
      isTrauma,
      requiredDoctor,
      doctorAvailable,
      availableDoctorLabel,
      matchBadge,
      rankScore,
    };
  });

  // 3. Prioritize local specialist hospitals (within 35 km).
  // If none exist nearby (e.g. rural/district towns), show the genuinely nearest proper
  // hospitals within 25 km alongside the nearest specialist-equipped hospitals.
  const localSpecialist = evaluated.filter((h) => h.doctorAvailable && h.distanceKm <= 35);
  let finalPool;
  if (localSpecialist.length > 0) {
    finalPool = [...localSpecialist].sort((a, b) => a.rankScore - b.rankScore || a.distanceKm - b.distanceKm);
  } else {
    const localProper = evaluated.filter((h) => h.distanceKm <= 25).sort((a, b) => a.distanceKm - b.distanceKm);
    const regionalSpecialist = evaluated
      .filter((h) => h.doctorAvailable && h.distanceKm <= 200)
      .sort((a, b) => a.distanceKm - b.distanceKm);
    if (localProper.length > 0) {
      const seen = new Set();
      finalPool = [];
      for (const h of [...localProper.slice(0, Math.max(4, limit - 2)), ...regionalSpecialist.slice(0, 2)]) {
        if (!seen.has(h.id)) {
          seen.add(h.id);
          finalPool.push(h);
        }
      }
      finalPool.sort((a, b) => a.distanceKm - b.distanceKm);
    } else if (regionalSpecialist.length > 0) {
      finalPool = regionalSpecialist;
    } else {
      finalPool = [...evaluated].sort((a, b) => a.distanceKm - b.distanceKm);
    }
  }

  console.log("Top ranked nearest proper hospitals:");
  finalPool.slice(0, limit).forEach((h, idx) => {
    console.log(`${idx + 1}. ${h.name} (${h.area || h.district}) - ${h.distanceKm} km [${h.matchBadge}]`);
  });

  return finalPool.slice(0, limit);
}


/* =========================================================
   FIND NEAREST EMERGENCY HOSPITALS
========================================================= */

function nearestEmergencyHospitals({
  lat,
  lng,
  limit = 8,
}) {
  console.log("\n===== EMERGENCY HOSPITAL SEARCH =====");
  console.log("Received location:", { lat, lng });

  // Prefer proper hospitals that have 24x7 emergency or trauma care nearby (within 25 km).
  // In districts/towns where fewer than 3 hospitals are tagged emergency=true within 25 km,
  // include all proper hospitals so the user always sees the genuinely closest hospitals.
  const allHospitals = getHospitalsPool();
  const proper = allHospitals.filter(isProperHospital);
  const emergencyNearby = proper.filter(
    (h) => (h.emergency === true || h.trauma === true) && haversine(lat, lng, h.lat, h.lng) <= 25
  );
  const pool = emergencyNearby.length >= 3 ? emergencyNearby : proper;

  const evaluated = pool.map((hospital) => {
    const distanceKm = Number(
      haversine(lat, lng, hospital.lat, hospital.lng).toFixed(1)
    );
    const isEmergency = Boolean(hospital.emergency);
    const isTrauma = Boolean(hospital.trauma);

    let matchBadge = isEmergency ? "24×7 Emergency Ready" : "Nearby Hospital";
    if (isTrauma) matchBadge = "Emergency & Trauma Center";

    return {
      ...hospital,
      distanceKm,
      isEmergency,
      isTrauma,
      matchBadge,
    };
  });

  // Genuinely closest emergency hospitals first
  evaluated.sort((a, b) => a.distanceKm - b.distanceKm);

  console.log("Top nearest emergency hospitals:");
  evaluated.slice(0, limit).forEach((h, idx) => {
    console.log(`${idx + 1}. ${h.name} (${h.area || h.district}) - ${h.distanceKm} km [${h.matchBadge}]`);
  });

  return evaluated.slice(0, limit);
}


/* =========================================================
   GET PRESET LOCATIONS & RESOLVE LOCATIONS
========================================================= */

router.get("/locations", (req, res) => {
  res.json({ locations: PRESET_LOCATIONS });
});

router.get("/reverse-location", (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: "Valid lat and lng are required." });
  }
  const pool = getHospitalsPool();
  let best = null;
  let bestDist = Infinity;
  for (const h of pool) {
    if (!hasValidCoordinates(h)) continue;
    const d = haversine(lat, lng, h.lat, h.lng);
    if (d < bestDist) {
      bestDist = d;
      best = h;
    }
  }
  if (!best) {
    return res.json({ district: null, state: null, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, distanceToCenterKm: null });
  }
  const locality = best.city_town || best.mandal || "";
  const label = locality && locality.toLowerCase() !== best.district.toLowerCase()
    ? `${locality}, ${best.district} (${best.state === "Andhra Pradesh" ? "AP" : "TS"})`
    : `${best.district} (${best.state === "Andhra Pradesh" ? "AP" : "TS"})`;
  res.json({
    locality: locality || null,
    district: best.district,
    state: best.state,
    label,
    distanceKm: Number(bestDist.toFixed(1)),
  });
});

router.get("/resolve-location", (req, res) => {
  const query = (req.query.q || "").trim().toLowerCase();
  if (!query) {
    return res.status(400).json({ error: "Location search query is required." });
  }

  // 1. Check presets (exact match first, then prefix/substring)
  const presetMatch =
    PRESET_LOCATIONS.find(
      (p) => p.district.toLowerCase() === query || p.name.toLowerCase() === query
    ) ||
    PRESET_LOCATIONS.find(
      (p) => p.district.toLowerCase().startsWith(query) || p.name.toLowerCase().startsWith(query)
    ) ||
    (query.length >= 3
      ? PRESET_LOCATIONS.find((p) => p.name.toLowerCase().includes(query))
      : null);
  if (presetMatch) {
    return res.json({ location: presetMatch });
  }

  // 2. Search in hospital dataset by pincode, city_town, mandal, district, area, name
  const pool = getHospitalsPool().filter(hasValidCoordinates);
  let matches = pool.filter((x) => x.pincode && x.pincode.toLowerCase() === query);
  if (matches.length === 0) {
    matches = pool.filter(
      (x) =>
        (x.city_town && x.city_town.toLowerCase() === query) ||
        (x.mandal && x.mandal.toLowerCase() === query)
    );
  }
  if (matches.length === 0) {
    matches = pool.filter(
      (x) =>
        (x.district && x.district.toLowerCase().includes(query)) ||
        (x.mandal && x.mandal.toLowerCase().includes(query)) ||
        (x.city_town && x.city_town.toLowerCase().includes(query)) ||
        (x.area && x.area.toLowerCase().includes(query)) ||
        (x.name && x.name.toLowerCase().includes(query))
    );
  }

  if (matches.length === 0) {
    return res.status(404).json({ error: `Could not locate "${query}". Please select a district or enter a valid town/PIN.` });
  }

  // Use median coordinates to avoid outlier hospitals skewing the resolved location
  const lats = matches.map((x) => x.lat).sort((a, b) => a - b);
  const lngs = matches.map((x) => x.lng).sort((a, b) => a - b);
  const mid = Math.floor(lats.length / 2);
  const medLat = lats.length % 2 === 1 ? lats[mid] : (lats[mid - 1] + lats[mid]) / 2;
  const medLng = lngs.length % 2 === 1 ? lngs[mid] : (lngs[mid - 1] + lngs[mid]) / 2;

  const displayName =
    [matches[0].city_town || matches[0].mandal, matches[0].district].filter(Boolean).join(", ") ||
    query.charAt(0).toUpperCase() + query.slice(1);

  res.json({
    location: {
      id: "custom_" + Date.now(),
      name: displayName,
      lat: Number(medLat.toFixed(6)),
      lng: Number(medLng.toFixed(6)),
      matchedCount: matches.length,
    },
  });
});


/* =========================================================
   GET SYMPTOM SUGGESTIONS
========================================================= */

router.get("/suggestions", (req, res) => {
  const list = symptoms
    .filter(
      (symptom) =>
        symptom.keyword &&
        typeof symptom.keyword === "string"
    )
    .map(
      (symptom) =>
        symptom.keyword.charAt(0).toUpperCase() +
        symptom.keyword.slice(1)
    );

  res.json({
    suggestions: list,
  });
});


/* =========================================================
   AI INJURY & SYMPTOM DETECTION AND TRIAGE

   POST /api/triage/ai-detect

   Body:
   {
     description: "I fell off bike, left wrist is deformed and intense swelling",
     lat: 17.385,
     lng: 78.4867
   }
========================================================= */

router.post("/ai-detect", async (req, res) => {
  try {
    const { description, lat, lng } = req.body || {};

    if (!description || typeof description !== "string" || !description.trim()) {
      return res.status(400).json({ error: "Please provide an injury or symptom description." });
    }

    console.log("\n===== AI INJURY & SYMPTOM DETECTION =====");
    console.log("Description:", description);
    console.log("Received latitude:", lat);
    console.log("Received longitude:", lng);

    const aiAnalysis = await aiTriageService.analyzeDescription(description);
    aiAnalysis.requiredDoctor = getDoctorForDept(aiAnalysis.dept);
    aiAnalysis.secondaryDoctor = aiAnalysis.secondary ? getDoctorForDept(aiAnalysis.secondary) : null;

    const hasUserLocation =
      Number.isFinite(lat) &&
      Number.isFinite(lng);

    const userLat = hasUserLocation ? lat : 17.385;
    const userLng = hasUserLocation ? lng : 78.4867;

    const nearby = nearestHospitals({
      dept: aiAnalysis.dept,
      secondary: aiAnalysis.secondary,
      urgency: aiAnalysis.urgency,
      trauma: aiAnalysis.trauma,
      lat: userLat,
      lng: userLng,
    });

    res.json({
      aiAnalysis,
      hospitals: nearby,
      usedFallbackLocation: !hasUserLocation,
    });
  } catch (err) {
    console.error("[AI Detection Route Error]:", err);
    res.status(500).json({ error: "Failed to process AI triage analysis." });
  }
});


/* =========================================================
   SEARCH HOSPITAL BY SYMPTOM

   POST /api/triage/search

   Body:
   {
     query: "chest pain",
     lat: 17.385,
     lng: 78.4867
   }
========================================================= */

router.post("/search", async (req, res) => {
  const { query, lat, lng } = req.body || {};

  console.log("\n===== SYMPTOM SEARCH =====");
  console.log("Query:", query);
  console.log("Received latitude:", lat);
  console.log("Received longitude:", lng);

  let match = matchSymptom(query);

  // If simple keyword matching fails or query is a descriptive sentence, run AI analysis
  let aiAnalysis = null;
  const isDescriptive = typeof query === "string" && (query.trim().length > 25 || query.trim().split(/\s+/).length >= 4);

  if ((!match || isDescriptive) && query && query.trim()) {
    try {
      console.log("Running AI detection fallback for query...");
      aiAnalysis = await aiTriageService.analyzeDescription(query);
      if (aiAnalysis) {
        match = {
          id: "AI_MATCH",
          keyword: aiAnalysis.detectedCondition,
          dept: aiAnalysis.dept,
          secondary: aiAnalysis.secondary,
          urgency: aiAnalysis.urgency,
          trauma: aiAnalysis.trauma,
          aidDo: aiAnalysis.aidDo,
          aidDont: aiAnalysis.aidDont,
          escalate: aiAnalysis.escalate,
          identifiedSymptoms: aiAnalysis.identifiedSymptoms,
          summary: aiAnalysis.summary,
          source: aiAnalysis.source,
        };
      }
    } catch (e) {
      console.warn("AI detection fallback error:", e.message);
    }
  }

  if (!match) {
    console.log("No symptom match found.");

    return res.json({
      match: null,
      hospitals: [],
    });
  }

  // Check whether browser sent valid location
  const hasUserLocation =
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  // Default location: Central Hyderabad
  const userLat = hasUserLocation
    ? lat
    : 17.385;

  const userLng = hasUserLocation
    ? lng
    : 78.4867;

  console.log(
    hasUserLocation
      ? "Using user's actual location."
      : "Using fallback location: Central Hyderabad."
  );

  console.log("Matched symptom/condition:", match.keyword);
  console.log("Matched department:", match.dept);

  match.requiredDoctor = getDoctorForDept(match.dept);
  match.secondaryDoctor = match.secondary ? getDoctorForDept(match.secondary) : null;
  if (aiAnalysis) {
    aiAnalysis.requiredDoctor = match.requiredDoctor;
    aiAnalysis.secondaryDoctor = match.secondaryDoctor;
  }

  const nearby = nearestHospitals({
    dept: match.dept,
    secondary: match.secondary,
    urgency: match.urgency,
    trauma: match.trauma,
    lat: userLat,
    lng: userLng,
  });

  res.json({
    match,
    aiAnalysis,
    hospitals: nearby,
    usedFallbackLocation: !hasUserLocation,
  });
});


/* =========================================================
   FIND NEAREST EMERGENCY HOSPITAL

   POST /api/triage/nearest-emergency

   Body:
   {
     lat: 17.385,
     lng: 78.4867
   }
========================================================= */

router.post("/nearest-emergency", (req, res) => {
  const { lat, lng } = req.body || {};

  console.log("\n===== EMERGENCY REQUEST =====");
  console.log("Received latitude:", lat);
  console.log("Received longitude:", lng);

  const hasUserLocation =
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  // Fallback location: Central Hyderabad
  const userLat = hasUserLocation
    ? lat
    : 17.385;

  const userLng = hasUserLocation
    ? lng
    : 78.4867;

  console.log(
    hasUserLocation
      ? "Using user's actual GPS location."
      : "WARNING: GPS location unavailable. Using central Hyderabad."
  );

  const nearby = nearestEmergencyHospitals({
    lat: userLat,
    lng: userLng,
  });

  res.json({
    hospitals: nearby,
    usedFallbackLocation: !hasUserLocation,
  });
});


module.exports = router;
