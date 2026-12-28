/**
 * Idempotent database seeder for AI-Emergeny.
 * Preserves all existing Telangana records from data/hospitals.json,
 * normalizes districts, loads AP OpenStreetMap records, and enriches with
 * verified NMC / APVVP / NABH hospital records.
 */
const fs = require("fs");
const path = require("path");
const { getDb, upsertHospital } = require("./database");
const { AP_DISTRICTS, TS_DISTRICTS } = require("../data/geography");
const { CURATED_HOSPITALS } = require("../data/curated_hospitals");
const { DISEASES } = require("../data/diseases");
const { TELANGANA_VERIFIED_CAPABILITIES } = require("../data/telangana_hospitals_verified");

function seedStatesAndDistricts(db) {
  db.prepare("INSERT OR IGNORE INTO states (code, name) VALUES ('AP', 'Andhra Pradesh')").run();
  db.prepare("INSERT OR IGNORE INTO states (code, name) VALUES ('TS', 'Telangana')").run();

  const apId = db.prepare("SELECT id FROM states WHERE code = 'AP'").get().id;
  const tsId = db.prepare("SELECT id FROM states WHERE code = 'TS'").get().id;

  const insertDist = db.prepare(
    "INSERT OR IGNORE INTO districts (state_id, name, headquarters) VALUES (?, ?, ?)"
  );
  for (const d of AP_DISTRICTS) insertDist.run(apId, d.name, d.headquarters);
  for (const d of TS_DISTRICTS) insertDist.run(tsId, d.name, d.headquarters);
}

function seedDataSources(db) {
  const sources = [
    ["AI-Emergeny Telangana Legacy Registry", null, "State Health Registry", "Original 5,208 Telangana facility records preserved from hospitals.json"],
    ["OpenStreetMap (Overpass API)", "https://overpass-api.de", "Open Geospatial Directory", "Geo-located hospital records queried per administrative district boundary"],
    ["NMC & Dept. of Health, Medical & Family Welfare, Govt. of AP", "https://health.ap.gov.in", "Government / Regulatory", "National Medical Commission & AP Government Medical Colleges / Teaching Hospitals"],
    ["APVVP (Dept. of Health, Govt. of AP)", "https://cfw.ap.nic.in", "State Government", "Andhra Pradesh Vaidya Vidhana Parishad District & Area Hospitals"],
    ["Ministry of Health and Family Welfare / NMC", "https://www.nmc.org.in", "Central Government", "AIIMS & Central / NMC-recognized institutions"],
    ["NABH & Official Hospital Directory", "https://www.nabh.co", "Accreditation Body", "NABH-accredited private, corporate, and trust hospitals"],
  ];
  const stmt = db.prepare(
    "INSERT OR IGNORE INTO data_sources (name, url, authority_type, notes) VALUES (?, ?, ?, ?)"
  );
  for (const s of sources) stmt.run(...s);
}

function runSeed(force = false) {
  const db = getDb();
  seedStatesAndDistricts(db);
  seedDataSources(db);

  const existingCount = db.prepare("SELECT COUNT(*) AS cnt FROM hospitals").get().cnt;
  if (existingCount > 0 && !force) {
    return { skipped: true, existingCount };
  }

  const stats = {
    legacyTotal: 0,
    legacyInserted: 0,
    legacyDuplicates: 0,
    apOsmTotal: 0,
    apOsmInserted: 0,
    apOsmDuplicates: 0,
    curatedTotal: CURATED_HOSPITALS.length,
    curatedInserted: 0,
    curatedUpdated: 0,
    errors: [],
  };

  db.exec("BEGIN");
  try {
    // 1. Legacy Telangana dataset (preserve all records, deduplicate exact duplicates)
    const legacyPath = path.join(__dirname, "..", "data", "hospitals.json");
    if (fs.existsSync(legacyPath)) {
      const legacy = JSON.parse(fs.readFileSync(legacyPath, "utf8"));
      stats.legacyTotal = legacy.length;
      for (const h of legacy) {
        const hasSpecs = Array.isArray(h.specialties) && h.specialties.length > 0;
        const isMajor = ["Private Hospital", "Teaching Hospital", "Hospital"].includes(h.facilityType);
        const res = upsertHospital(
          db,
          {
            id: h.id,
            name: h.name,
            state: "Telangana",
            district: h.district,
            mandal: h.mandal || null,
            city_town: h.mandal || null,
            address: h.area || null,
            pincode: h.pincode || null,
            facilityType: h.facilityType,
            ownership_type: h.type || "Government",
            emergency: Boolean(h.emergency),
            trauma: Boolean(h.trauma),
            phone: h.phone || null,
            lat: h.lat,
            lng: h.lng,
            coord_verified: 1,
            specialties: h.specialties || [],
            data_source: "AI-Emergeny Telangana Legacy Registry",
            last_verified_date: "2026-12-09",
            verification_status: isMajor && hasSpecs ? "Verified" : "Partially Verified",
          },
          { skipIfDuplicate: true }
        );
        if (res.status === "inserted") stats.legacyInserted++;
        else if (res.status === "duplicate") stats.legacyDuplicates++;
        else if (res.status === "error") stats.errors.push(res.reason);
      }
    }

    // 2. AP OpenStreetMap dataset (if present)
    const apOsmPath = path.join(__dirname, "..", "data", "ap_osm_hospitals.json");
    if (fs.existsSync(apOsmPath)) {
      const apOsm = JSON.parse(fs.readFileSync(apOsmPath, "utf8"));
      stats.apOsmTotal = apOsm.length;
      let idx = 1;
      for (const h of apOsm) {
        const res = upsertHospital(
          db,
          {
            ...h,
            id: `AP${String(idx++).padStart(5, "0")}`,
          },
          { skipIfDuplicate: true }
        );
        if (res.status === "inserted") stats.apOsmInserted++;
        else if (res.status === "duplicate") stats.apOsmDuplicates++;
        else if (res.status === "error") stats.errors.push(res.reason);
      }
    }

    // 3. Curated Verified NMC / APVVP / NABH Hospitals (enriches or inserts)
    let cIdx = 1;
    for (const h of CURATED_HOSPITALS) {
      const prefix = h.state === "Andhra Pradesh" ? "APC" : "TSC";
      const res = upsertHospital(
        db,
        {
          ...h,
          id: `${prefix}${String(cIdx++).padStart(4, "0")}`,
          last_verified_date: "2026-12-09",
        },
        { skipIfDuplicate: false }
      );
      if (res.status === "inserted") stats.curatedInserted++;
      else if (res.status === "updated") stats.curatedUpdated++;
      else if (res.status === "error") stats.errors.push(res.reason);
    }

    // 4. Verified Telangana Specialty & District Capability Profiles
    let tvIdx = 1;
    for (const h of TELANGANA_VERIFIED_CAPABILITIES) {
      const res = upsertHospital(
        db,
        {
          ...h,
          id: `TSV${String(tvIdx++).padStart(4, "0")}`,
          last_verified_date: "2026-12-09",
        },
        { skipIfDuplicate: false }
      );
      if (res.status === "inserted") stats.curatedInserted++;
      else if (res.status === "updated") stats.curatedUpdated++;
      else if (res.status === "error") stats.errors.push(res.reason);
    }

    seedDiseasesAndTreatments(db);

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return stats;
}

function seedDiseasesAndTreatments(db) {
  const insDisease = db.prepare(`
    INSERT INTO diseases (name, slug, category, description, care_level, requires_emergency)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name,
      category = excluded.category,
      description = excluded.description,
      care_level = excluded.care_level,
      requires_emergency = excluded.requires_emergency
  `);
  const getDiseaseId = db.prepare("SELECT id FROM diseases WHERE slug = ?");
  const insSyn = db.prepare("INSERT OR IGNORE INTO disease_synonyms (disease_id, synonym) VALUES (?, ?)");
  const insSpec = db.prepare("INSERT OR IGNORE INTO disease_specialties (disease_id, specialty_name, role_type, priority) VALUES (?, ?, ?, ?)");
  const insTreat = db.prepare("INSERT OR IGNORE INTO treatments (name, category) VALUES (?, ?)");
  const getTreatId = db.prepare("SELECT id FROM treatments WHERE name = ?");
  const insDisTreat = db.prepare("INSERT OR IGNORE INTO disease_treatments (disease_id, treatment_id, is_essential) VALUES (?, ?, ?)");

  for (const d of DISEASES) {
    insDisease.run(d.name, d.slug, d.category, d.description, d.care_level, d.requires_emergency ? 1 : 0);
    const did = getDiseaseId.get(d.slug).id;
    for (const syn of d.synonyms || []) {
      insSyn.run(did, syn.toLowerCase());
    }
    for (const sp of d.specialties || []) {
      insSpec.run(did, sp.name, sp.role || "Primary", sp.priority || 1);
    }
    for (const tr of d.treatments || []) {
      insTreat.run(tr.name, tr.category || "Clinical Service");
      const tid = getTreatId.get(tr.name).id;
      insDisTreat.run(did, tid, tr.essential ? 1 : 0);
    }
  }
}

if (require.main === module) {
  const force = process.argv.includes("--force");
  const result = runSeed(force);
  console.log("Seed result:", JSON.stringify(result, null, 2));
}

module.exports = { runSeed, seedStatesAndDistricts, seedDiseasesAndTreatments };
