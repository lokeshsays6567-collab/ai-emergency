/**
 * AI-Emergeny SQLite Database & Repository Layer (built-in node:sqlite)
 */
const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const fs = require("fs");
const { runMigrations } = require("./migrations");
const {
  AP_DISTRICTS,
  TS_DISTRICTS,
  normalizeDistrictName,
  inferStateFromDistrict,
} = require("../data/geography");

const DB_PATH = process.env.AI_EMERGENY_DB_PATH || process.env.VITALIS_DB_PATH || path.join(__dirname, "..", "data", "vitalis.db");

let _db = null;

function getDb() {
  if (_db) return _db;
  _db = new DatabaseSync(DB_PATH);
  _db.exec("PRAGMA journal_mode = WAL;");
  _db.exec("PRAGMA foreign_keys = ON;");
  runMigrations(_db);
  return _db;
}

function normalizeHospitalName(name) {
  return (name || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(hospital|hospitals|pvt|ltd|private|limited|the|and|of)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapLegacyCategory(facilityType, ownership, name) {
  const ft = (facilityType || "").toLowerCase();
  const n = (name || "").toLowerCase();
  if (ft.includes("sub centre")) return { name: "Sub Centre", tier: "Sub-Centre" };
  if (ft === "uphc" || ft.includes("urban primary")) return { name: "Urban Primary Health Centre", tier: "Primary" };
  if (ft.includes("primary health") || ft === "phc") return { name: "Primary Health Centre", tier: "Primary" };
  if (ft.includes("community health") || ft === "chc" || n.includes("community health")) return { name: "Community Health Centre", tier: "Secondary" };
  if (ft.includes("area hospital") || n.includes("area hospital")) return { name: "Area Hospital", tier: "Secondary" };
  if (ft.includes("district hospital") || n.includes("district hospital")) return { name: "District Hospital", tier: "Secondary" };
  if (ft.includes("general hospital") || n.includes("general hospital") || n.includes("ggh")) return { name: "Government General Hospital", tier: "Tertiary" };
  if (ft.includes("teaching hospital") || n.includes("medical college") || n.includes("institute of medical") || n.includes("nims") || n.includes("rims")) {
    return { name: "Medical College Hospital", tier: "Tertiary" };
  }
  if (ft.includes("super-speciality") || ft.includes("super speciality") || n.includes("super speciality")) {
    return { name: "Super-Speciality Hospital", tier: "Tertiary" };
  }
  if (ft.includes("corporate")) return { name: "Corporate Hospital", tier: "Tertiary" };
  if (ft.includes("trust") || ft.includes("charitable")) return { name: "Trust / Charitable Hospital", tier: "Secondary" };
  if (ft.includes("private hospital") || ownership === "Private") return { name: "Private Multi-Speciality Hospital", tier: "Secondary" };
  if (ft === "bdk") return { name: "BDK", tier: "Primary" };
  if (ft === "hospital") return { name: "Specialty Hospital", tier: "Secondary" };
  return { name: "Other Registered Facility", tier: "Other" };
}

function getOrCreateLookup(db, table, name) {
  if (!name || !String(name).trim()) return null;
  const clean = String(name).trim();
  const existing = db.prepare(`SELECT id FROM ${table} WHERE name = ?`).get(clean);
  if (existing) return existing.id;
  const res = db.prepare(`INSERT INTO ${table} (name) VALUES (?)`).run(clean);
  return Number(res.lastInsertRowid);
}

function getOrCreateCategory(db, catName, tier = "Other") {
  const clean = (catName || "Other Registered Facility").trim();
  const existing = db.prepare("SELECT id FROM hospital_categories WHERE name = ?").get(clean);
  if (existing) return existing.id;
  const res = db.prepare("INSERT INTO hospital_categories (name, tier) VALUES (?, ?)").run(clean, tier);
  return Number(res.lastInsertRowid);
}

function findDuplicateHospital(db, { id, name, districtId, lat, lng, registrationId }) {
  if (id) {
    const byId = db.prepare("SELECT id FROM hospitals WHERE id = ?").get(id);
    if (byId) return byId.id;
  }
  if (registrationId) {
    const byReg = db.prepare("SELECT id FROM hospitals WHERE registration_id = ?").get(registrationId);
    if (byReg) return byReg.id;
  }
  const norm = normalizeHospitalName(name);
  if (!norm) return null;

  const candidates = db
    .prepare("SELECT id, name, normalized_name, lat, lng FROM hospitals WHERE district_id = ? AND normalized_name = ?")
    .all(districtId, norm);

  for (const c of candidates) {
    if (lat != null && lng != null && c.lat != null && c.lng != null) {
      const dLat = Math.abs(c.lat - lat);
      const dLng = Math.abs(c.lng - lng);
      if (dLat < 0.015 && dLng < 0.015) return c.id;
    } else {
      return c.id;
    }
  }
  return null;
}

function upsertHospital(db, record, options = { skipIfDuplicate: true }) {
  const now = new Date().toISOString();
  const normDist = normalizeDistrictName(record.district);
  const stateName = record.state || inferStateFromDistrict(normDist);
  if (!stateName || !normDist) {
    return { status: "error", reason: `Unknown state/district: ${record.state} / ${record.district}` };
  }

  const stateRow = db.prepare("SELECT id FROM states WHERE name = ?").get(stateName);
  if (!stateRow) return { status: "error", reason: `State not found: ${stateName}` };

  const distRow = db
    .prepare("SELECT id FROM districts WHERE state_id = ? AND name = ?")
    .get(stateRow.id, normDist);
  if (!distRow) return { status: "error", reason: `District not found in ${stateName}: ${normDist}` };

  const dupId = findDuplicateHospital(db, {
    id: record.id ?? null,
    name: record.name,
    districtId: distRow.id,
    lat: record.lat ?? null,
    lng: record.lng ?? null,
    registrationId: record.registration_id ?? null,
  });

  if (dupId && options.skipIfDuplicate) {
    return { status: "duplicate", existingId: dupId };
  }

  const ownership = record.ownership_type || record.type || "Unknown";
  const catInfo = record.category
    ? { name: record.category, tier: record.tier || "Secondary" }
    : mapLegacyCategory(record.facilityType || record.facility_type, ownership, record.name);
  const categoryId = getOrCreateCategory(db, catInfo.name, catInfo.tier);

  const id = record.id || `${stateName === "Andhra Pradesh" ? "AP" : "TS"}${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 1000)}`;
  const normName = normalizeHospitalName(record.name);

  if (dupId && !options.skipIfDuplicate) {
    // Enrich existing record without overwriting verified fields with nulls
    db.prepare(`
      UPDATE hospitals SET
        city_town = COALESCE(city_town, ?),
        mandal = COALESCE(mandal, ?),
        address = COALESCE(address, ?),
        pincode = COALESCE(pincode, ?),
        phone = COALESCE(phone, ?),
        website = COALESCE(website, ?),
        accreditation = COALESCE(accreditation, ?),
        registration_id = COALESCE(registration_id, ?),
        bed_capacity = COALESCE(bed_capacity, ?),
        icu_available = COALESCE(icu_available, ?),
        ambulance_available = COALESCE(ambulance_available, ?),
        verification_status = CASE WHEN ? = 'Verified' THEN 'Verified' ELSE verification_status END,
        updated_at = ?
      WHERE id = ?
    `).run(
      record.city_town || null,
      record.mandal || null,
      record.address || null,
      record.pincode || null,
      record.phone || null,
      record.website || null,
      record.accreditation || null,
      record.registration_id || null,
      record.bed_capacity ?? null,
      record.icu_available == null ? null : (record.icu_available ? 1 : 0),
      record.ambulance_available == null ? null : (record.ambulance_available ? 1 : 0),
      record.verification_status || "Unverified",
      now,
      dupId
    );
    attachCapabilities(db, dupId, record);
    return { status: "updated", id: dupId };
  }

  db.prepare(`
    INSERT INTO hospitals (
      id, name, normalized_name, state_id, district_id, city_town, mandal, address, pincode,
      category_id, facility_type, ownership_type, emergency, trauma,
      bed_capacity, icu_available, ambulance_available, phone, website,
      lat, lng, coord_verified, accreditation, registration_id,
      data_source, last_verified_date, verification_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    record.name.trim(),
    normName,
    stateRow.id,
    distRow.id,
    record.city_town || null,
    record.mandal || null,
    record.address || record.area || null,
    record.pincode || null,
    categoryId,
    record.facilityType || record.facility_type || catInfo.name,
    ownership,
    record.emergency ? 1 : 0,
    record.trauma ? 1 : 0,
    record.bed_capacity ?? null,
    record.icu_available == null ? null : (record.icu_available ? 1 : 0),
    record.ambulance_available == null ? null : (record.ambulance_available ? 1 : 0),
    record.phone || null,
    record.website || null,
    record.lat ?? null,
    record.lng ?? null,
    record.coord_verified ? 1 : 0,
    record.accreditation || null,
    record.registration_id || null,
    record.data_source || "Unknown",
    record.last_verified_date || "2026-12-09",
    record.verification_status || "Unverified",
    now,
    now
  );

  if (record.city_town) {
    db.prepare("INSERT OR IGNORE INTO cities_towns (district_id, name) VALUES (?, ?)").run(distRow.id, record.city_town.trim());
  }
  if (record.mandal) {
    db.prepare("INSERT OR IGNORE INTO mandals (district_id, name) VALUES (?, ?)").run(distRow.id, record.mandal.trim());
  }

  attachCapabilities(db, id, record);

  return { status: "inserted", id };
}

function attachCapabilities(db, hospitalId, record) {
  const insertSpec = db.prepare("INSERT OR IGNORE INTO hospital_specialties (hospital_id, specialty_id) VALUES (?, ?)");
  for (const s of record.specialties || []) {
    const sid = getOrCreateLookup(db, "specialties", s);
    if (sid) insertSpec.run(hospitalId, sid);
  }

  const insertDept = db.prepare("INSERT OR IGNORE INTO hospital_departments (hospital_id, department_id) VALUES (?, ?)");
  for (const d of record.departments || []) {
    const did = getOrCreateLookup(db, "departments", d);
    if (did) insertDept.run(hospitalId, did);
  }

  const insertFac = db.prepare("INSERT OR IGNORE INTO hospital_facilities (hospital_id, facility_id) VALUES (?, ?)");
  for (const f of record.facilities || []) {
    const fid = getOrCreateLookup(db, "facilities", f);
    if (fid) insertFac.run(hospitalId, fid);
  }

  const insertTreat = db.prepare("INSERT OR IGNORE INTO hospital_treatments (hospital_id, treatment_id, verified) VALUES (?, ?, 1)");
  for (const t of record.treatments || []) {
    const existing = db.prepare("SELECT id FROM treatments WHERE name = ?").get(t);
    const tid = existing
      ? existing.id
      : Number(db.prepare("INSERT INTO treatments (name, category) VALUES (?, ?)").run(t, "Clinical Service").lastInsertRowid);
    insertTreat.run(hospitalId, tid);
  }

  if (record.capabilities) {
    const c = record.capabilities;
    db.prepare(`
      INSERT INTO hospital_capabilities (
        hospital_id, surgical_facilities, diagnostic_facilities,
        dialysis_available, cancer_care, cardiac_care, neurology_care, trauma_care
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(hospital_id) DO UPDATE SET
        surgical_facilities = MAX(surgical_facilities, excluded.surgical_facilities),
        diagnostic_facilities = COALESCE(excluded.diagnostic_facilities, diagnostic_facilities),
        dialysis_available = MAX(dialysis_available, excluded.dialysis_available),
        cancer_care = MAX(cancer_care, excluded.cancer_care),
        cardiac_care = MAX(cardiac_care, excluded.cardiac_care),
        neurology_care = MAX(neurology_care, excluded.neurology_care),
        trauma_care = MAX(trauma_care, excluded.trauma_care)
    `).run(
      hospitalId,
      c.surgical_facilities ? 1 : 0,
      c.diagnostic_facilities || null,
      c.dialysis_available ? 1 : 0,
      c.cancer_care ? 1 : 0,
      c.cardiac_care ? 1 : 0,
      c.neurology_care ? 1 : 0,
      c.trauma_care ? 1 : 0
    );
  }
}

function hydrateHospitals(db, rows) {
  if (!rows || rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(",");

  const specRows = db
    .prepare(`SELECT hs.hospital_id, s.name FROM hospital_specialties hs JOIN specialties s ON s.id = hs.specialty_id WHERE hs.hospital_id IN (${placeholders})`)
    .all(...ids);
  const deptRows = db
    .prepare(`SELECT hd.hospital_id, d.name FROM hospital_departments hd JOIN departments d ON d.id = hd.department_id WHERE hd.hospital_id IN (${placeholders})`)
    .all(...ids);
  const facRows = db
    .prepare(`SELECT hf.hospital_id, f.name FROM hospital_facilities hf JOIN facilities f ON f.id = hf.facility_id WHERE hf.hospital_id IN (${placeholders})`)
    .all(...ids);

  const specMap = new Map();
  for (const r of specRows) {
    if (!specMap.has(r.hospital_id)) specMap.set(r.hospital_id, []);
    specMap.get(r.hospital_id).push(r.name);
  }
  const deptMap = new Map();
  for (const r of deptRows) {
    if (!deptMap.has(r.hospital_id)) deptMap.set(r.hospital_id, []);
    deptMap.get(r.hospital_id).push(r.name);
  }
  const facMap = new Map();
  for (const r of facRows) {
    if (!facMap.has(r.hospital_id)) facMap.set(r.hospital_id, []);
    facMap.get(r.hospital_id).push(r.name);
  }

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    state: r.state_name,
    district: r.district_name,
    city_town: r.city_town,
    mandal: r.mandal,
    area: r.address || r.city_town || r.mandal || r.district_name,
    address: r.address,
    pincode: r.pincode,
    category: r.category_name,
    category_tier: r.category_tier,
    facilityType: r.facility_type || r.category_name,
    type: r.ownership_type,
    ownership_type: r.ownership_type,
    emergency: Boolean(r.emergency),
    trauma: Boolean(r.trauma),
    bed_capacity: r.bed_capacity,
    icu_available: r.icu_available === null ? null : Boolean(r.icu_available),
    ambulance_available: r.ambulance_available === null ? null : Boolean(r.ambulance_available),
    phone: r.phone || "",
    website: r.website,
    lat: r.lat,
    lng: r.lng,
    coord_verified: Boolean(r.coord_verified),
    accreditation: r.accreditation,
    registration_id: r.registration_id,
    data_source: r.data_source,
    last_verified_date: r.last_verified_date,
    verification_status: r.verification_status,
    specialties: specMap.get(r.id) || [],
    departments: deptMap.get(r.id) || [],
    facilities: facMap.get(r.id) || [],
  }));
}

function getAllTriageCandidates() {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT h.*, s.name AS state_name, d.name AS district_name,
             c.name AS category_name, c.tier AS category_tier
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      JOIN districts d ON d.id = h.district_id
      LEFT JOIN hospital_categories c ON c.id = h.category_id
      WHERE h.lat IS NOT NULL AND h.lng IS NOT NULL
        AND COALESCE(h.geolocation_status, '') != 'Incorrect'
    `)
    .all();
  return hydrateHospitals(db, rows);
}

function getGeography() {
  const db = getDb();
  const states = db.prepare("SELECT id, code, name FROM states ORDER BY name").all();
  const districts = db
    .prepare(`
      SELECT d.id, d.name, d.headquarters, s.name AS state_name, s.code AS state_code,
             COUNT(h.id) AS hospital_count
      FROM districts d
      JOIN states s ON s.id = d.state_id
      LEFT JOIN hospitals h ON h.district_id = d.id
      GROUP BY d.id
      ORDER BY s.name, d.name
    `)
    .all();
  const categories = db.prepare("SELECT id, name, tier FROM hospital_categories ORDER BY name").all();
  const specialties = db.prepare("SELECT id, name FROM specialties ORDER BY name").all();
  const departments = db.prepare("SELECT id, name FROM departments ORDER BY name").all();
  const facilities = db.prepare("SELECT id, name FROM facilities ORDER BY name").all();

  return { states, districts, categories, specialties, departments, facilities };
}

function searchDirectory(filters = {}) {
  const db = getDb();
  const where = [];
  const params = [];

  if (filters.state) {
    where.push("s.name = ?");
    params.push(filters.state);
  }
  if (filters.district) {
    where.push("d.name = ?");
    params.push(normalizeDistrictName(filters.district));
  }
  if (filters.city) {
    where.push("(LOWER(h.city_town) LIKE ? OR LOWER(h.mandal) LIKE ? OR LOWER(h.address) LIKE ?)");
    const q = `%${filters.city.trim().toLowerCase()}%`;
    params.push(q, q, q);
  }
  if (filters.q) {
    where.push("(LOWER(h.name) LIKE ? OR LOWER(h.address) LIKE ? OR LOWER(d.name) LIKE ? OR LOWER(COALESCE(h.city_town,'')) LIKE ?)");
    const q = `%${filters.q.trim().toLowerCase()}%`;
    params.push(q, q, q, q);
  }
  if (filters.category) {
    where.push("c.name = ?");
    params.push(filters.category);
  }
  if (filters.ownership) {
    where.push("h.ownership_type = ?");
    params.push(filters.ownership);
  }
  if (filters.verification_status) {
    where.push("h.verification_status = ?");
    params.push(filters.verification_status);
  }
  if (filters.emergency === "true" || filters.emergency === true) {
    where.push("h.emergency = 1");
  }
  if (filters.excludeSubCentres === "true" || filters.excludeSubCentres === true) {
    where.push("COALESCE(c.name, '') != 'Sub Centre'");
  }
  if (filters.specialty) {
    where.push("EXISTS (SELECT 1 FROM hospital_specialties hs JOIN specialties sp ON sp.id = hs.specialty_id WHERE hs.hospital_id = h.id AND sp.name = ?)");
    params.push(filters.specialty);
  }
  if (filters.department) {
    where.push("EXISTS (SELECT 1 FROM hospital_departments hd JOIN departments dp ON dp.id = hd.department_id WHERE hd.hospital_id = h.id AND dp.name = ?)");
    params.push(filters.department);
  }
  if (filters.facility) {
    where.push("EXISTS (SELECT 1 FROM hospital_facilities hf JOIN facilities fc ON fc.id = hf.facility_id WHERE hf.hospital_id = h.id AND fc.name = ?)");
    params.push(filters.facility);
  }
  const userLat = filters.lat !== undefined && filters.lat !== "" ? Number(filters.lat) : null;
  const userLng = filters.lng !== undefined && filters.lng !== "" ? Number(filters.lng) : null;
  const hasUserLoc = Number.isFinite(userLat) && Number.isFinite(userLng);
  const sortNearest = hasUserLoc && (filters.sortBy === "nearest" || filters.sortBy === "distance");
  const radiusKm = filters.radiusKm !== undefined && filters.radiusKm !== "" ? Number(filters.radiusKm) : null;

  if (filters.hasCoords === "true" || filters.hasCoords === true || sortNearest || Number.isFinite(radiusKm)) {
    where.push("h.lat IS NOT NULL AND h.lng IS NOT NULL");
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const page = Math.max(1, parseInt(filters.page || "1", 10));
  const limit = Math.min(500, Math.max(1, parseInt(filters.limit || "24", 10)));
  const offset = (page - 1) * limit;

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
  }

  if (hasUserLoc && Number.isFinite(radiusKm) && radiusKm > 0) {
    const allRows = db
      .prepare(`
        SELECT h.*, s.name AS state_name, d.name AS district_name,
               c.name AS category_name, c.tier AS category_tier
        FROM hospitals h
        JOIN states s ON s.id = h.state_id
        JOIN districts d ON d.id = h.district_id
        LEFT JOIN hospital_categories c ON c.id = h.category_id
        ${whereSql}
      `)
      .all(...params);

    const within = allRows
      .map((r) => ({ ...r, _dist: haversineKm(userLat, userLng, r.lat, r.lng) }))
      .filter((r) => r._dist <= radiusKm)
      .sort((a, b) => a._dist - b._dist);

    const paged = within.slice(offset, offset + limit);
    const hydrated = hydrateHospitals(db, paged).map((h, i) => ({
      ...h,
      distanceKm: paged[i]._dist,
    }));

    return {
      total: within.length,
      page,
      limit,
      totalPages: Math.ceil(within.length / limit),
      hospitals: hydrated,
    };
  }

  const totalRow = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      JOIN districts d ON d.id = h.district_id
      LEFT JOIN hospital_categories c ON c.id = h.category_id
      ${whereSql}
    `)
    .get(...params);

  const orderSql = sortNearest
    ? `ORDER BY ((h.lat - ?) * (h.lat - ?) + (h.lng - ?) * (h.lng - ?) * 0.91) ASC`
    : `ORDER BY
        CASE h.verification_status WHEN 'Verified' THEN 1 WHEN 'Partially Verified' THEN 2 ELSE 3 END,
        h.emergency DESC,
        h.name ASC`;

  const queryParams = sortNearest
    ? [...params, userLat, userLat, userLng, userLng, limit, offset]
    : [...params, limit, offset];

  const rows = db
    .prepare(`
      SELECT h.*, s.name AS state_name, d.name AS district_name,
             c.name AS category_name, c.tier AS category_tier
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      JOIN districts d ON d.id = h.district_id
      LEFT JOIN hospital_categories c ON c.id = h.category_id
      ${whereSql}
      ${orderSql}
      LIMIT ? OFFSET ?
    `)
    .all(...queryParams);

  const hydrated = hydrateHospitals(db, rows).map((h) => ({
    ...h,
    distanceKm: hasUserLoc && h.lat != null && h.lng != null ? haversineKm(userLat, userLng, h.lat, h.lng) : null,
  }));

  return {
    total: totalRow.cnt,
    page,
    limit,
    totalPages: Math.ceil(totalRow.cnt / limit),
    hospitals: hydrated,
  };
}

function getHospitalById(id) {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT h.*, s.name AS state_name, d.name AS district_name,
             c.name AS category_name, c.tier AS category_tier
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      JOIN districts d ON d.id = h.district_id
      LEFT JOIN hospital_categories c ON c.id = h.category_id
      WHERE h.id = ?
    `)
    .get(id);
  if (!row) return null;
  const [hydrated] = hydrateHospitals(db, [row]);
  const verifications = db
    .prepare("SELECT * FROM verification_records WHERE hospital_id = ? ORDER BY verified_at DESC")
    .all(id);
  return { ...hydrated, verification_history: verifications };
}

function getAnalytics() {
  const db = getDb();

  const summary = db
    .prepare(`
      SELECT
        COUNT(*) AS total_facilities,
        SUM(CASE WHEN s.name = 'Andhra Pradesh' THEN 1 ELSE 0 END) AS ap_count,
        SUM(CASE WHEN s.name = 'Telangana' THEN 1 ELSE 0 END) AS ts_count,
        SUM(CASE WHEN h.verification_status = 'Verified' THEN 1 ELSE 0 END) AS verified_count,
        SUM(CASE WHEN h.verification_status = 'Partially Verified' THEN 1 ELSE 0 END) AS partially_verified_count,
        SUM(CASE WHEN h.verification_status = 'Unverified' THEN 1 ELSE 0 END) AS unverified_count,
        SUM(CASE WHEN h.emergency = 1 THEN 1 ELSE 0 END) AS emergency_count,
        SUM(CASE WHEN COALESCE(c.name,'') != 'Sub Centre' THEN 1 ELSE 0 END) AS operational_hospitals_excluding_subcentres,
        SUM(CASE WHEN h.phone IS NULL OR h.phone = '' THEN 1 ELSE 0 END) AS missing_phone,
        SUM(CASE WHEN h.address IS NULL OR h.address = '' THEN 1 ELSE 0 END) AS missing_address,
        SUM(CASE WHEN h.bed_capacity IS NULL THEN 1 ELSE 0 END) AS missing_beds,
        SUM(CASE WHEN h.lat IS NULL OR h.lng IS NULL THEN 1 ELSE 0 END) AS missing_coords
      FROM hospitals h
      JOIN states s ON s.id = h.state_id
      LEFT JOIN hospital_categories c ON c.id = h.category_id
    `)
    .get();

  const byDistrict = db
    .prepare(`
      SELECT s.name AS state, d.name AS district, COUNT(h.id) AS count,
             SUM(CASE WHEN h.verification_status = 'Verified' THEN 1 ELSE 0 END) AS verified_count
      FROM districts d
      JOIN states s ON s.id = d.state_id
      LEFT JOIN hospitals h ON h.district_id = d.id
      GROUP BY d.id
      ORDER BY count DESC, d.name ASC
    `)
    .all();

  const byOwnership = db
    .prepare(`
      SELECT ownership_type AS label, COUNT(*) AS count
      FROM hospitals
      GROUP BY ownership_type
      ORDER BY count DESC
    `)
    .all();

  const byCategory = db
    .prepare(`
      SELECT COALESCE(c.name, 'Other') AS label, COUNT(*) AS count
      FROM hospitals h
      LEFT JOIN hospital_categories c ON c.id = h.category_id
      GROUP BY c.name
      ORDER BY count DESC
    `)
    .all();

  const bySpecialty = db
    .prepare(`
      SELECT sp.name AS label, COUNT(*) AS count
      FROM hospital_specialties hs
      JOIN specialties sp ON sp.id = hs.specialty_id
      GROUP BY sp.name
      ORDER BY count DESC
      LIMIT 15
    `)
    .all();

  const apDistrictsCovered = byDistrict.filter((d) => d.state === "Andhra Pradesh" && d.count > 0).length;
  const tsDistrictsCovered = byDistrict.filter((d) => d.state === "Telangana" && d.count > 0).length;

  return {
    summary: {
      ...summary,
      ap_districts_covered: apDistrictsCovered,
      ap_districts_total: AP_DISTRICTS.length,
      ts_districts_covered: tsDistrictsCovered,
      ts_districts_total: TS_DISTRICTS.length,
    },
    byDistrict,
    topDistricts: byDistrict.slice(0, 12),
    byOwnership,
    byCategory,
    bySpecialty,
    missingData: {
      missing_phone: summary.missing_phone,
      missing_address: summary.missing_address,
      missing_beds: summary.missing_beds,
      missing_coords: summary.missing_coords,
      total: summary.total_facilities,
    },
  };
}

module.exports = {
  DB_PATH,
  getDb,
  normalizeHospitalName,
  upsertHospital,
  getAllTriageCandidates,
  getGeography,
  searchDirectory,
  getHospitalById,
  getAnalytics,
};
