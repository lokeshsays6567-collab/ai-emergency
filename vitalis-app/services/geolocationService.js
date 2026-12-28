/**
 * AI-Emergeny Hospital Geolocation Verification, Geocoding, and Audit Service.
 *
 * - Validates coordinates against Telangana & Andhra Pradesh state boundaries.
 * - Classifies all hospitals into Verified, Partially Verified, Unverified, or Incorrect.
 * - Supports server-side geocoding via Google Places API (if GOOGLE_MAPS_API_KEY is set)
 *   or OpenStreetMap Nominatim API with strict rate limiting, caching, and premise matching.
 * - Maintains full audit history in location_audit_logs.
 */
const { getDb } = require("../db/database");

const STATE_BOUNDS = {
  "Telangana": { minLat: 15.80, maxLat: 19.95, minLng: 77.15, maxLng: 81.40 },
  "Andhra Pradesh": { minLat: 12.60, maxLat: 19.20, minLng: 76.70, maxLng: 84.85 },
};

let lastNominatimCallTs = 0;

function validateCoordinatesForState(lat, lng, state) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) {
    return { valid: false, reason: "Coordinates are missing or non-numeric." };
  }
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) {
    return { valid: false, reason: "Coordinates outside global [-90..90, -180..180] range." };
  }
  const bounds = STATE_BOUNDS[state];
  if (bounds) {
    if (nLat < bounds.minLat || nLat > bounds.maxLat || nLng < bounds.minLng || nLng > bounds.maxLng) {
      return {
        valid: false,
        reason: `Coordinates (${nLat}, ${nLng}) fall outside ${state} geographical boundaries.`,
      };
    }
  }
  return { valid: true };
}

function auditAndClassifyAllLocations() {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT h.id, h.name, s.name AS state, d.name AS district,
             h.lat, h.lng, h.coord_verified, h.data_source,
             h.verification_status, h.geolocation_status, h.location_source
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      JOIN districts d ON d.id = h.district_id
    `)
    .all();

  const summary = {
    totalInspected: rows.length,
    verified: 0,
    partiallyVerified: 0,
    unverified: 0,
    incorrect: 0,
    missing: 0,
    incorrectRecords: [],
  };

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const updateStmt = db.prepare(`
    UPDATE hospitals SET
      geolocation_status = ?,
      location_source = COALESCE(location_source, ?),
      location_accuracy = ?,
      last_location_verified = ?
    WHERE id = ?
  `);

  db.exec("BEGIN");
  try {
    for (const r of rows) {
      let geoStatus = "Unverified";
      let accuracy = "Unknown";
      const locSource = r.location_source || r.data_source || "Unknown";

      if (r.lat == null || r.lng == null) {
        geoStatus = "Unverified";
        accuracy = "Missing";
        summary.missing++;
        summary.unverified++;
      } else {
        const check = validateCoordinatesForState(r.lat, r.lng, r.state);
        if (!check.valid) {
          geoStatus = "Incorrect";
          accuracy = "Out of State Bounds";
          summary.incorrect++;
          summary.incorrectRecords.push({
            id: r.id,
            name: r.name,
            state: r.state,
            district: r.district,
            lat: r.lat,
            lng: r.lng,
            reason: check.reason,
          });
        } else if (!r.coord_verified) {
          geoStatus = "Unverified";
          accuracy = "Approximate (Town/Mandal)";
          summary.unverified++;
        } else if (
          r.verification_status === "Verified" ||
          (r.data_source && r.data_source.includes("OpenStreetMap"))
        ) {
          geoStatus = "Verified";
          accuracy = "Premises / Building";
          summary.verified++;
        } else {
          geoStatus = "Partially Verified";
          accuracy = "Facility Registry";
          summary.partiallyVerified++;
        }
      }

      updateStmt.run(geoStatus, locSource, accuracy, today, r.id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return summary;
}

async function fetchWithNominatimRateLimit(url) {
  const now = Date.now();
  const waitMs = Math.max(0, 1100 - (now - lastNominatimCallTs));
  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }
  lastNominatimCallTs = Date.now();

  const res = await fetch(url, {
    headers: { "User-Agent": "AI-Emergeny-Healthcare-GIS/2.0 (contact@ai-emergeny.local)" },
  });
  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status}`);
  }
  return res.json();
}

async function geocodeHospitalById(hospitalId, updatedBy = "system") {
  const db = getDb();
  const h = db
    .prepare(`
      SELECT h.*, s.name AS state_name, d.name AS district_name
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      JOIN districts d ON d.id = h.district_id
      WHERE h.id = ?
    `)
    .get(hospitalId);

  if (!h) throw new Error("Hospital not found.");

  // Cache check: do not repeatedly geocode already-verified premises
  if (h.geolocation_status === "Verified" && h.coord_verified === 1) {
    return {
      cached: true,
      hospitalId: h.id,
      lat: h.lat,
      lng: h.lng,
      geolocation_status: h.geolocation_status,
      location_source: h.location_source,
    };
  }

  let candidate = null;
  const googleKey = process.env.GOOGLE_MAPS_API_KEY;

  if (googleKey && googleKey.trim().length > 10) {
    const queryText = [h.name, h.address, h.city_town, h.district_name, h.state_name, h.pincode, "India"]
      .filter(Boolean)
      .join(", ");
    const gUrl = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(queryText)}&key=${encodeURIComponent(googleKey)}`;
    const gRes = await fetch(gUrl);
    if (gRes.ok) {
      const gJson = await gRes.json();
      const top = (gJson.results || [])[0];
      if (top && top.geometry?.location) {
        candidate = {
          lat: top.geometry.location.lat,
          lng: top.geometry.location.lng,
          address: top.formatted_address,
          place_id: top.place_id,
          source: "Google Maps Places API",
          isHealthcare: (top.types || []).some((t) => ["hospital", "health", "doctor"].includes(t)),
        };
      }
    }
  }

  if (!candidate) {
    const queryText = [h.name, h.city_town || h.mandal, h.district_name, h.state_name, "India"]
      .filter(Boolean)
      .join(", ");
    const nUrl = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&limit=5&q=${encodeURIComponent(queryText)}`;
    const results = await fetchWithNominatimRateLimit(nUrl);

    for (const r of results || []) {
      const lat = Number(r.lat);
      const lng = Number(r.lon);
      const check = validateCoordinatesForState(lat, lng, h.state_name);
      if (!check.valid) continue;

      const isHealthcare =
        r.class === "amenity" && ["hospital", "clinic", "doctors"].includes(r.type) ||
        r.class === "healthcare" ||
        (r.display_name || "").toLowerCase().includes("hospital");

      if (isHealthcare) {
        candidate = {
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          address: r.display_name,
          place_id: `osm:${r.osm_type}/${r.osm_id}`,
          source: "OpenStreetMap Nominatim API",
          isHealthcare: true,
        };
        break;
      }
    }
  }

  if (!candidate) {
    return {
      updated: false,
      hospitalId: h.id,
      status: "Unverified",
      reason: "No verified hospital-premise match found via geocoding; kept as Unverified to prevent inaccurate pin.",
    };
  }

  const check = validateCoordinatesForState(candidate.lat, candidate.lng, h.state_name);
  if (!check.valid) {
    return {
      updated: false,
      hospitalId: h.id,
      status: "Rejected",
      reason: check.reason,
    };
  }

  return updateHospitalLocation(h.id, {
    lat: candidate.lat,
    lng: candidate.lng,
    address: candidate.address || h.address,
    place_id: candidate.place_id,
    geolocation_status: "Verified",
    location_source: candidate.source,
    location_accuracy: "Premises / Building",
    notes: "Geocoded & verified via hospital premise match",
    updatedBy,
  });
}

function updateHospitalLocation(
  hospitalId,
  { lat, lng, address, place_id, geolocation_status, location_source, location_accuracy, notes, updatedBy }
) {
  const db = getDb();
  const h = db
    .prepare("SELECT h.*, s.name AS state_name FROM hospitals h JOIN states s ON s.id = h.state_id WHERE h.id = ?")
    .get(hospitalId);
  if (!h) throw new Error("Hospital not found.");

  if (lat != null && lng != null) {
    const check = validateCoordinatesForState(lat, lng, h.state_name);
    if (!check.valid) {
      throw new Error(check.reason);
    }
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const newStatus = geolocation_status || (lat != null && lng != null ? "Verified" : "Unverified");
  const coordVerified = newStatus === "Verified" || newStatus === "Partially Verified" ? 1 : 0;

  db.exec("BEGIN");
  try {
    db.prepare(`
      UPDATE hospitals SET
        lat = ?,
        lng = ?,
        address = COALESCE(?, address),
        coord_verified = ?,
        place_id = COALESCE(?, place_id),
        geolocation_status = ?,
        location_source = COALESCE(?, location_source),
        location_accuracy = COALESCE(?, location_accuracy),
        last_location_verified = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      lat ?? null,
      lng ?? null,
      address || null,
      coordVerified,
      place_id || null,
      newStatus,
      location_source || null,
      location_accuracy || (newStatus === "Verified" ? "Premises / Building" : "Approximate"),
      today,
      now,
      hospitalId
    );

    db.prepare(`
      INSERT INTO location_audit_logs (
        hospital_id, previous_lat, previous_lng, new_lat, new_lng,
        previous_status, new_status, location_source, notes, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      hospitalId,
      h.lat,
      h.lng,
      lat ?? null,
      lng ?? null,
      h.geolocation_status,
      newStatus,
      location_source || h.location_source,
      notes || null,
      updatedBy || "admin",
      now
    );

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return {
    updated: true,
    hospitalId,
    previous_lat: h.lat,
    previous_lng: h.lng,
    lat: lat ?? null,
    lng: lng ?? null,
    geolocation_status: newStatus,
    location_source: location_source || h.location_source,
  };
}

module.exports = {
  STATE_BOUNDS,
  validateCoordinatesForState,
  auditAndClassifyAllLocations,
  geocodeHospitalById,
  updateHospitalLocation,
};
