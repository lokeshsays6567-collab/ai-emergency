/**
 * AI-Emergeny Intelligent Disease-Based, Location-Aware Hospital Recommendation Engine.
 *
 * Pipeline:
 *   DISEASE -> SPECIALTY -> TREATMENT -> VERIFIED HOSPITAL CAPABILITY -> DISTANCE RANKING
 *
 * Medical relevance ALWAYS outranks raw geographical proximity.
 * Never returns unrelated generic hospitals when a specialty/treatment match is required.
 */
const { getDb } = require("../db/database");
const { AMBIGUOUS_QUERIES, normalizeSpecialty } = require("../data/diseases");
const { AP_DISTRICTS, TS_DISTRICTS, normalizeDistrictName } = require("../data/geography");

const recommendationCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

function getAllDiseasesList() {
  const db = getDb();
  const rows = db.prepare("SELECT id, name, slug, category, description, care_level, requires_emergency FROM diseases ORDER BY name").all();
  const specRows = db.prepare("SELECT disease_id, specialty_name, role_type, priority FROM disease_specialties ORDER BY priority").all();
  const treatRows = db
    .prepare("SELECT dt.disease_id, t.name, dt.is_essential FROM disease_treatments dt JOIN treatments t ON t.id = dt.treatment_id")
    .all();

  const specMap = new Map();
  for (const s of specRows) {
    if (!specMap.has(s.disease_id)) specMap.set(s.disease_id, []);
    specMap.get(s.disease_id).push(s);
  }
  const treatMap = new Map();
  for (const t of treatRows) {
    if (!treatMap.has(t.disease_id)) treatMap.set(t.disease_id, []);
    treatMap.get(t.disease_id).push(t);
  }

  return rows.map((d) => ({
    ...d,
    requires_emergency: Boolean(d.requires_emergency),
    specialties: specMap.get(d.id) || [],
    treatments: treatMap.get(d.id) || [],
  }));
}

function resolveDiseaseQuery(rawQuery) {
  const q = (rawQuery || "").trim().toLowerCase();
  if (!q) return { status: "empty", message: "Please enter a disease, condition, or medical specialty." };

  if (AMBIGUOUS_QUERIES[q]) {
    return { status: "ambiguous", query: rawQuery, message: AMBIGUOUS_QUERIES[q] };
  }

  const db = getDb();
  const diseases = getAllDiseasesList();
  const synRows = db.prepare("SELECT disease_id, synonym FROM disease_synonyms").all();
  const synMap = new Map();
  for (const r of synRows) {
    if (!synMap.has(r.disease_id)) synMap.set(r.disease_id, []);
    synMap.get(r.disease_id).push(r.synonym.toLowerCase());
  }

  let best = null;
  let bestScore = 0;

  for (const d of diseases) {
    let score = 0;
    const dName = d.name.toLowerCase();
    const dSlug = d.slug.toLowerCase();
    const syns = synMap.get(d.id) || [];
    const specs = d.specialties.map((s) => s.specialty_name.toLowerCase());
    const treats = d.treatments.map((t) => t.name.toLowerCase());

    if (dName === q || dSlug === q || syns.includes(q)) {
      score = 100;
    } else if (specs.includes(q) || treats.includes(q)) {
      score = 90;
    } else if (syns.some((s) => q.includes(s) || s.includes(q))) {
      score = 70;
    } else if (dName.includes(q) || q.includes(dName)) {
      score = 65;
    } else {
      const qWords = q.split(/\s+/).filter((w) => w.length > 2);
      const allTerms = [dName, ...syns, ...specs, ...treats].join(" ");
      const hits = qWords.filter((w) => allTerms.includes(w)).length;
      if (hits > 0) score = hits * 25;
    }

    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }

  if (!best || bestScore < 25) {
    return {
      status: "not_found",
      query: rawQuery,
      message: `Could not match "${rawQuery}" to a specific disease in our clinical ontology. Please try a recognized disease (e.g., Cancer, Heart Disease, Kidney Disease, Stroke, Diabetes, Bone Fracture, Eye Disorders).`,
    };
  }

  return { status: "matched", disease: best, confidence: bestScore };
}

function resolveUserLocation({ lat, lng, state = "Telangana", district, locationQuery }) {
  const numLat = lat !== undefined && lat !== null && lat !== "" ? Number(lat) : null;
  const numLng = lng !== undefined && lng !== null && lng !== "" ? Number(lng) : null;

  if (Number.isFinite(numLat) && Number.isFinite(numLng)) {
    return {
      status: "resolved",
      lat: numLat,
      lng: numLng,
      label: "Your current GPS location",
      source: "gps",
    };
  }

  const allDists = [...TS_DISTRICTS, ...AP_DISTRICTS];
  if (district) {
    const norm = normalizeDistrictName(district);
    const match = allDists.find((d) => d.name.toLowerCase() === (norm || "").toLowerCase());
    if (match) {
      return {
        status: "resolved",
        lat: match.lat,
        lng: match.lng,
        label: `${match.name} (${match.headquarters})`,
        source: "district",
      };
    }
  }

  if (locationQuery && locationQuery.trim()) {
    const q = locationQuery.trim().toLowerCase();
    // Check district names / headquarters first
    const distMatch = allDists.find(
      (d) => d.name.toLowerCase().includes(q) || d.headquarters.toLowerCase().includes(q)
    );
    if (distMatch) {
      return {
        status: "resolved",
        lat: distMatch.lat,
        lng: distMatch.lng,
        label: `${distMatch.name} (${distMatch.headquarters})`,
        source: "location_query",
      };
    }

    // Search hospitals table by pincode, city_town, mandal, or address
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT h.lat, h.lng, h.city_town, d.name AS district_name
        FROM hospitals h
        JOIN districts d ON d.id = h.district_id
        JOIN states s ON s.id = h.state_id
        WHERE h.lat IS NOT NULL AND h.lng IS NOT NULL
          AND (h.pincode = ? OR LOWER(COALESCE(h.city_town,'')) LIKE ? OR LOWER(COALESCE(h.mandal,'')) LIKE ? OR LOWER(COALESCE(h.address,'')) LIKE ?)
        LIMIT 50
      `)
      .all(q, `%${q}%`, `%${q}%`, `%${q}%`);

    if (rows.length > 0) {
      const avgLat = rows.reduce((s, r) => s + r.lat, 0) / rows.length;
      const avgLng = rows.reduce((s, r) => s + r.lng, 0) / rows.length;
      return {
        status: "resolved",
        lat: Number(avgLat.toFixed(6)),
        lng: Number(avgLng.toFixed(6)),
        label: rows[0].city_town || rows[0].district_name || locationQuery.trim(),
        source: "geocoded_registry",
      };
    }

    return {
      status: "location_not_found",
      message: `Could not locate "${locationQuery}". Please select a district or share your GPS location.`,
    };
  }

  return {
    status: "location_required",
    message: "Please share your location, enter your city/PIN code, or select your district.",
  };
}

function recommendHospitalsForDisease({
  query,
  lat,
  lng,
  state = "Telangana",
  district = "",
  locationQuery = "",
  radiusKm = null,
  ownership = "",
  category = "",
  treatment = "",
  limit = 20,
}) {
  // 1. Resolve Disease
  const disRes = resolveDiseaseQuery(query);
  if (disRes.status !== "matched") {
    return disRes;
  }
  const disease = disRes.disease;

  // 2. Resolve Location (never silently default to Hyderabad)
  const locRes = resolveUserLocation({ lat, lng, state, district, locationQuery });
  if (locRes.status !== "resolved") {
    return {
      status: locRes.status,
      disease,
      message: locRes.message,
    };
  }

  const parsedRadius = radiusKm !== undefined && radiusKm !== null && radiusKm !== "" ? Number(radiusKm) : null;
  const cacheKey = [
    disease.slug,
    state,
    district,
    locRes.lat.toFixed(3),
    locRes.lng.toFixed(3),
    parsedRadius ?? "all",
    ownership,
    category,
    treatment,
    limit,
  ].join("|");

  const cached = recommendationCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const db = getDb();
  const where = ["h.lat IS NOT NULL", "h.lng IS NOT NULL", "COALESCE(h.geolocation_status, '') != 'Incorrect'"];
  const params = [];

  if (state && state !== "All") {
    where.push("s.name = ?");
    params.push(state);
  }
  if (ownership) {
    where.push("h.ownership_type = ?");
    params.push(ownership);
  }
  if (category) {
    where.push("c.name = ?");
    params.push(category);
  }

  const rows = db
    .prepare(`
      SELECT h.*, s.name AS state_name, d.name AS district_name,
             c.name AS category_name, c.tier AS category_tier
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      JOIN districts d ON d.id = h.district_id
      LEFT JOIN hospital_categories c ON c.id = h.category_id
      WHERE ${where.join(" AND ")}
    `)
    .all(...params);

  const hospitalIds = rows.map((r) => r.id);
  const specMap = new Map();
  const treatMap = new Map();

  if (hospitalIds.length > 0) {
    // Batch load specialties and treatments for qualified candidates
    const chunkSize = 900;
    for (let i = 0; i < hospitalIds.length; i += chunkSize) {
      const chunk = hospitalIds.slice(i, i + chunkSize);
      const ph = chunk.map(() => "?").join(",");

      const sRows = db
        .prepare(`SELECT hs.hospital_id, sp.name FROM hospital_specialties hs JOIN specialties sp ON sp.id = hs.specialty_id WHERE hs.hospital_id IN (${ph})`)
        .all(...chunk);
      for (const r of sRows) {
        if (!specMap.has(r.hospital_id)) specMap.set(r.hospital_id, []);
        specMap.get(r.hospital_id).push(r.name);
      }

      const tRows = db
        .prepare(`SELECT ht.hospital_id, t.name FROM hospital_treatments ht JOIN treatments t ON t.id = ht.treatment_id WHERE ht.hospital_id IN (${ph})`)
        .all(...chunk);
      for (const r of tRows) {
        if (!treatMap.has(r.hospital_id)) treatMap.set(r.hospital_id, []);
        treatMap.get(r.hospital_id).push(r.name);
      }
    }
  }

  const primarySpecs = new Set(disease.specialties.filter((s) => s.role_type === "Primary").map((s) => normalizeSpecialty(s.specialty_name).toLowerCase()));
  const secondarySpecs = new Set(disease.specialties.filter((s) => s.role_type !== "Primary").map((s) => normalizeSpecialty(s.specialty_name).toLowerCase()));
  const requiredTreatments = new Set(disease.treatments.map((t) => t.name.toLowerCase()));

  // 3. Strict Disease-Specific Filtering & Medical-First Scoring
  const qualified = [];

  for (const r of rows) {
    const rawSpecs = specMap.get(r.id) || [];
    const normSpecs = rawSpecs.map((s) => ({ raw: s, norm: normalizeSpecialty(s).toLowerCase() }));
    const hTreats = treatMap.get(r.id) || [];

    const matchedPrimary = [];
    const matchedSecondary = [];
    for (const s of normSpecs) {
      if (primarySpecs.has(s.norm) && !matchedPrimary.includes(s.raw)) matchedPrimary.push(s.raw);
      else if (secondarySpecs.has(s.norm) && !matchedSecondary.includes(s.raw)) matchedSecondary.push(s.raw);
    }

    const matchedTreatments = hTreats.filter((t) => requiredTreatments.has(t.toLowerCase()));

    if (treatment && !hTreats.some((t) => t.toLowerCase() === treatment.toLowerCase())) {
      continue;
    }

    // STRICT EXCLUSION: Hospital must have at least one verified matching specialty OR treatment
    if (matchedPrimary.length === 0 && matchedSecondary.length === 0 && matchedTreatments.length === 0) {
      continue;
    }

    const distanceKm = haversineKm(locRes.lat, locRes.lng, r.lat, r.lng);

    // Medical relevance first, proximity second
    const verifiedBonus = r.verification_status === "Verified" ? 20 : r.verification_status === "Partially Verified" ? 5 : 0;
    const emergencyBonus = disease.requires_emergency && r.emergency ? 15 : 0;
    const medicalScore =
      matchedTreatments.length * 120 +
      matchedPrimary.length * 70 +
      matchedSecondary.length * 30 +
      verifiedBonus +
      emergencyBonus;

    // Distance penalty is small (0.4 per km) so a verified treatment center 12km away
    // outranks a secondary-only clinic 2km away.
    const rankScore = medicalScore - distanceKm * 0.4;

    const reasonParts = [];
    if (matchedPrimary.length > 0) {
      reasonParts.push(`verified ${matchedPrimary.join(", ")} specialty`);
    } else if (matchedSecondary.length > 0) {
      reasonParts.push(`supporting ${matchedSecondary.join(", ")} specialty`);
    }
    if (matchedTreatments.length > 0) {
      reasonParts.push(`provides ${matchedTreatments.join(", ")}`);
    }
    const recommendationReason = `Recommended because this hospital has ${reasonParts.join(" and ")}.`;

    qualified.push({
      id: r.id,
      name: r.name,
      state: r.state_name,
      district: r.district_name,
      city_town: r.city_town,
      address: r.address || r.city_town || r.district_name,
      category: r.category_name || r.facility_type,
      ownership_type: r.ownership_type,
      emergency: Boolean(r.emergency),
      trauma: Boolean(r.trauma),
      phone: r.phone || "",
      website: r.website,
      lat: r.lat,
      lng: r.lng,
      coord_verified: Boolean(r.coord_verified),
      geolocation_status: r.geolocation_status || "Unverified",
      location_accuracy: r.location_accuracy || "Unknown",
      accreditation: r.accreditation,
      data_source: r.data_source,
      verification_status: r.verification_status,
      specialties: rawSpecs,
      treatments: hTreats,
      matchedPrimarySpecialties: matchedPrimary,
      matchedSecondarySpecialties: matchedSecondary,
      matchedTreatments,
      distanceKm,
      medicalScore,
      rankScore,
      recommendationReason,
    });
  }

  // Sort by medical suitability & distance
  qualified.sort((a, b) => b.rankScore - a.rankScore || a.distanceKm - b.distanceKm);

  // 4. Radius Filtering & Intelligent Progressive Fallback
  let finalResults = qualified;
  let effectiveRadiusKm = parsedRadius;
  let expandedRadius = false;
  let fallbackNotice = null;

  if (Number.isFinite(parsedRadius) && parsedRadius > 0) {
    const withinInitial = qualified.filter((h) => h.distanceKm <= parsedRadius);
    if (withinInitial.length > 0) {
      finalResults = withinInitial;
    } else if (qualified.length > 0) {
      const steps = [25, 50, 100, Infinity].filter((s) => s > parsedRadius);
      for (const step of steps) {
        const withinStep = qualified.filter((h) => h.distanceKm <= step);
        if (withinStep.length > 0) {
          finalResults = withinStep;
          effectiveRadiusKm = step === Infinity ? null : step;
          expandedRadius = true;
          fallbackNotice =
            step === Infinity
              ? `No verified ${disease.name}-capable hospital was found within ${parsedRadius} km. Expanded search across ${state} — nearest suitable facility is ${withinStep[0].distanceKm} km away.`
              : `No verified ${disease.name}-capable hospital was found within ${parsedRadius} km. Expanded search radius to ${step} km.`;
          break;
        }
      }
    } else {
      finalResults = [];
    }
  }

  // If user selected a specific district, prioritize hospitals in that district or mention if none found
  if (district && finalResults.length > 0) {
    const normDist = normalizeDistrictName(district);
    const inDist = finalResults.filter((h) => h.district === normDist);
    if (inDist.length === 0) {
      fallbackNotice =
        fallbackNotice ||
        `No verified ${disease.name}-capable hospital is registered in ${normDist} district. Showing the nearest verified hospitals in ${state} (${finalResults[0].distanceKm} km away).`;
    }
  }

  const response = {
    status: finalResults.length > 0 ? "ok" : "no_matching_hospitals",
    disease,
    location: locRes,
    requestedRadiusKm: parsedRadius,
    effectiveRadiusKm,
    expandedRadius,
    fallbackNotice,
    totalMatches: finalResults.length,
    hospitals: finalResults.slice(0, limit),
  };

  if (finalResults.length === 0) {
    response.message = `No verified hospital with ${disease.specialties.map((s) => s.specialty_name).join(" / ")} capabilities was found in ${state} matching your filters.`;
  }

  recommendationCache.set(cacheKey, { ts: Date.now(), data: response });
  return response;
}

module.exports = {
  getAllDiseasesList,
  resolveDiseaseQuery,
  resolveUserLocation,
  recommendHospitalsForDisease,
};
