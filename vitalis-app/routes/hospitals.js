const express = require("express");
const { requireAuth } = require("../middleware/auth");
const {
  getDb,
  getGeography,
  searchDirectory,
  getHospitalById,
  getAnalytics,
  upsertHospital,
} = require("../db/database");
const { normalizeDistrictName, inferStateFromDistrict } = require("../data/geography");
const {
  auditAndClassifyAllLocations,
  geocodeHospitalById,
  updateHospitalLocation,
} = require("../services/geolocationService");

const router = express.Router();

// All hospital directory, analytics, and import/export endpoints require authentication.
router.use(requireAuth);

/* =========================================================
   GEOGRAPHY & FILTER METADATA
========================================================= */
router.get("/geography", (req, res) => {
  try {
    const geo = getGeography();
    res.json(geo);
  } catch (err) {
    console.error("[Hospitals Geography Error]:", err);
    res.status(500).json({ error: "Failed to load geographical metadata." });
  }
});

/* =========================================================
   ANALYTICS DASHBOARD (100% DATABASE-DRIVEN)
========================================================= */
router.get("/analytics", (req, res) => {
  try {
    const analytics = getAnalytics();
    res.json(analytics);
  } catch (err) {
    console.error("[Hospitals Analytics Error]:", err);
    res.status(500).json({ error: "Failed to compute analytics." });
  }
});

/* =========================================================
/* =========================================================
   MAP MARKERS (VERIFIED & IN-BOUNDS LOCATIONS ONLY BY DEFAULT)
========================================================= */
router.get("/map", (req, res) => {
  try {
    const db = getDb();
    const where = ["h.lat IS NOT NULL", "h.lng IS NOT NULL"];
    const params = [];

    if (req.query.hospitalId) {
      where.push("h.id = ?");
      params.push(req.query.hospitalId);
    } else if (req.query.includeUnverified !== "true") {
      where.push("h.geolocation_status IN ('Verified', 'Partially Verified')");
      where.push("h.coord_verified = 1");
    }

    if (req.query.state) {
      where.push("s.name = ?");
      params.push(req.query.state);
    }
    if (req.query.district) {
      where.push("d.name = ?");
      params.push(normalizeDistrictName(req.query.district));
    }
    if (req.query.ownership) {
      where.push("h.ownership_type = ?");
      params.push(req.query.ownership);
    }
    if (req.query.category) {
      where.push("c.name = ?");
      params.push(req.query.category);
    }
    if (req.query.emergency === "true") {
      where.push("h.emergency = 1");
    }
    if (!req.query.hospitalId && req.query.excludeSubCentres !== "false") {
      where.push("COALESCE(c.name, '') != 'Sub Centre'");
    }

    const limit = Math.min(3000, Math.max(1, parseInt(req.query.limit || "1500", 10)));
    const rows = db
      .prepare(`
        SELECT h.id, h.name, s.name AS state, d.name AS district, h.city_town, h.address,
               COALESCE(c.name, h.facility_type) AS category,
               h.ownership_type, h.emergency, h.trauma,
               h.lat, h.lng, h.coord_verified, h.verification_status,
               h.geolocation_status, h.location_accuracy, h.location_source,
               h.last_location_verified, h.phone
        FROM hospitals h
        JOIN states s ON s.id = h.state_id
        JOIN districts d ON d.id = h.district_id
        LEFT JOIN hospital_categories c ON c.id = h.category_id
        WHERE ${where.join(" AND ")}
        ORDER BY
          CASE h.geolocation_status WHEN 'Verified' THEN 1 WHEN 'Partially Verified' THEN 2 ELSE 3 END,
          h.emergency DESC
        LIMIT ?
      `)
      .all(...params, limit);

    res.json({ count: rows.length, markers: rows });
  } catch (err) {
    console.error("[Hospitals Map Error]:", err);
    res.status(500).json({ error: "Failed to load map markers." });
  }
});

/* =========================================================
   ADMIN LOCATION MANAGEMENT & AUDIT TRAIL
========================================================= */
router.get("/locations/audit", (req, res) => {
  try {
    const db = getDb();
    const counts = db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN geolocation_status = 'Verified' THEN 1 ELSE 0 END) AS verified,
          SUM(CASE WHEN geolocation_status = 'Partially Verified' THEN 1 ELSE 0 END) AS partially_verified,
          SUM(CASE WHEN geolocation_status = 'Unverified' THEN 1 ELSE 0 END) AS unverified,
          SUM(CASE WHEN geolocation_status = 'Incorrect' THEN 1 ELSE 0 END) AS incorrect,
          SUM(CASE WHEN lat IS NULL OR lng IS NULL THEN 1 ELSE 0 END) AS missing
        FROM hospitals
      `)
      .get();

    const statusFilter = req.query.status || "";
    const where = statusFilter
      ? "h.geolocation_status = ?"
      : "h.geolocation_status IN ('Incorrect', 'Unverified') OR h.lat IS NULL OR h.lng IS NULL";
    const params = statusFilter ? [statusFilter] : [];

    const flagged = db
      .prepare(`
        SELECT h.id, h.name, s.name AS state, d.name AS district, h.city_town, h.address,
               h.lat, h.lng, h.geolocation_status, h.location_accuracy, h.location_source,
               h.last_location_verified
        FROM hospitals h
        JOIN states s ON s.id = h.state_id
        JOIN districts d ON d.id = h.district_id
        WHERE ${where}
        ORDER BY
          CASE h.geolocation_status WHEN 'Incorrect' THEN 1 WHEN 'Unverified' THEN 2 ELSE 3 END,
          h.name ASC
        LIMIT 100
      `)
      .all(...params);

    const auditLogs = db
      .prepare(`
        SELECT l.*, h.name AS hospital_name
        FROM location_audit_logs l
        JOIN hospitals h ON h.id = l.hospital_id
        ORDER BY l.updated_at DESC
        LIMIT 30
      `)
      .all();

    res.json({ counts, flagged, auditLogs });
  } catch (err) {
    console.error("[Location Audit Error]:", err);
    res.status(500).json({ error: "Failed to load location audit." });
  }
});

router.post("/locations/re-audit", (req, res) => {
  try {
    const summary = auditAndClassifyAllLocations();
    res.json(summary);
  } catch (err) {
    console.error("[Location Re-Audit Error]:", err);
    res.status(500).json({ error: "Failed to run location audit." });
  }
});

router.patch("/:id/location", (req, res) => {
  try {
    const { lat, lng, address, geolocation_status, location_source, location_accuracy, notes } = req.body || {};
    const result = updateHospitalLocation(req.params.id, {
      lat: lat === null || lat === undefined || lat === "" ? null : Number(lat),
      lng: lng === null || lng === undefined || lng === "" ? null : Number(lng),
      address,
      geolocation_status,
      location_source: location_source || "Admin Manual Verification",
      location_accuracy,
      notes,
      updatedBy: req.user?.email || "admin",
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/geocode", async (req, res) => {
  try {
    const result = await geocodeHospitalById(req.params.id, req.user?.email || "admin");
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/* =========================================================
   CSV / EXCEL / JSON EXPORT
========================================================= */
function csvEscape(val) {
  if (val === null || val === undefined) return "";
  const str = Array.isArray(val) ? val.join("; ") : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function xmlEscape(val) {
  if (val === null || val === undefined) return "";
  const str = Array.isArray(val) ? val.join("; ") : String(val);
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

router.get("/export", (req, res) => {
  try {
    const format = (req.query.format || "csv").toLowerCase();
    const result = searchDirectory({
      ...req.query,
      page: 1,
      limit: 10000,
    });
    const rows = result.hospitals;

    if (format === "json") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="ai_emergeny_hospitals.json"');
      return res.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: rows.length, hospitals: rows }, null, 2));
    }

    const headers = [
      "id", "name", "state", "district", "city_town", "mandal", "address", "pincode",
      "category", "ownership_type", "specialties", "departments", "facilities",
      "emergency", "trauma", "bed_capacity", "icu_available", "ambulance_available",
      "phone", "website", "lat", "lng", "accreditation", "registration_id",
      "data_source", "last_verified_date", "verification_status",
    ];

    if (format === "excel" || format === "xls") {
      const headerXml = headers.map((h) => `<Cell><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join("");
      const bodyXml = rows
        .map((r) => {
          const cells = headers
            .map((h) => {
              const v = r[h];
              const isNum = typeof v === "number" && Number.isFinite(v);
              return `<Cell><Data ss:Type="${isNum ? "Number" : "String"}">${xmlEscape(v)}</Data></Cell>`;
            })
            .join("");
          return `<Row>${cells}</Row>`;
        })
        .join("\n");

      const workbook = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="AI-Emergeny Hospitals">
  <Table>
   <Row>${headerXml}</Row>
   ${bodyXml}
  </Table>
 </Worksheet>
</Workbook>`;
      res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="ai_emergeny_hospitals.xls"');
      return res.send(workbook);
    }

    // Default: CSV (UTF-8 with BOM for Excel compatibility)
    const lines = [
      headers.join(","),
      ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(",")),
    ];
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="ai_emergeny_hospitals.csv"');
    return res.send("\uFEFF" + lines.join("\r\n"));
  } catch (err) {
    console.error("[Hospitals Export Error]:", err);
    res.status(500).json({ error: "Failed to export hospital dataset." });
  }
});

/* =========================================================
   CSV / JSON / EXCEL-TSV IMPORT WITH VALIDATION & LOGGING
========================================================= */
function parseCsvText(text) {
  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cur);
        cur = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(cur);
        rows.push(row);
        row = [];
        cur = "";
        i++;
      } else if (ch === "\n") {
        row.push(cur);
        rows.push(row);
        row = [];
        cur = "";
      } else {
        cur += ch;
      }
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).filter((r) => r.some((c) => c.trim() !== "")).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] ?? "").trim();
    });
    return obj;
  });
}

router.get("/imports", (req, res) => {
  try {
    const db = getDb();
    const logs = db.prepare("SELECT * FROM import_logs ORDER BY imported_at DESC LIMIT 25").all();
    res.json({ logs });
  } catch (err) {
    console.error("[Import Logs Error]:", err);
    res.status(500).json({ error: "Failed to fetch import logs." });
  }
});

router.post("/import", (req, res) => {
  try {
    const { filename = "upload.csv", format = "csv", content, records } = req.body || {};
    let parsedRows = [];

    if (Array.isArray(records)) {
      parsedRows = records;
    } else if (typeof content === "string" && content.trim()) {
      if (format.toLowerCase() === "json") {
        const j = JSON.parse(content);
        parsedRows = Array.isArray(j) ? j : j.hospitals || [];
      } else {
        parsedRows = parseCsvText(content);
      }
    } else {
      return res.status(400).json({ error: "Provide CSV/JSON content or a records array." });
    }

    if (parsedRows.length === 0) {
      return res.status(400).json({ error: "No valid rows found in import payload." });
    }

    const db = getDb();
    let inserted = 0;
    let duplicates = 0;
    const errors = [];

    db.exec("BEGIN");
    try {
      parsedRows.forEach((raw, idx) => {
        const rowNum = idx + 1;
        const name = (raw.name || raw.hospital_name || "").trim();
        const districtRaw = (raw.district || "").trim();
        const district = normalizeDistrictName(districtRaw);
        const state = (raw.state || "").trim() || inferStateFromDistrict(district);

        if (!name) {
          errors.push({ row: rowNum, error: "Missing hospital name" });
          return;
        }
        if (!district || !state) {
          errors.push({ row: rowNum, name, error: `Invalid or missing district/state (${districtRaw})` });
          return;
        }

        const lat = raw.lat !== undefined && raw.lat !== "" ? Number(raw.lat) : null;
        const lng = raw.lng !== undefined && raw.lng !== "" ? Number(raw.lng) : null;
        if ((lat !== null && !Number.isFinite(lat)) || (lng !== null && !Number.isFinite(lng))) {
          errors.push({ row: rowNum, name, error: "Invalid latitude/longitude coordinates" });
          return;
        }

        const splitList = (val) =>
          Array.isArray(val)
            ? val
            : typeof val === "string" && val.trim()
            ? val.split(/[;|]/).map((s) => s.trim()).filter(Boolean)
            : [];

        const result = upsertHospital(
          db,
          {
            name,
            state,
            district,
            city_town: raw.city_town || raw.city || null,
            mandal: raw.mandal || null,
            address: raw.address || null,
            pincode: raw.pincode || null,
            category: raw.category || null,
            ownership_type: raw.ownership_type || raw.type || "Unknown",
            specialties: splitList(raw.specialties),
            departments: splitList(raw.departments),
            facilities: splitList(raw.facilities),
            emergency: raw.emergency === true || String(raw.emergency).toLowerCase() === "true" || raw.emergency === "1",
            trauma: raw.trauma === true || String(raw.trauma).toLowerCase() === "true" || raw.trauma === "1",
            bed_capacity: raw.bed_capacity ? parseInt(raw.bed_capacity, 10) || null : null,
            phone: raw.phone || null,
            website: raw.website || null,
            lat,
            lng,
            coord_verified: lat !== null && lng !== null ? 1 : 0,
            accreditation: raw.accreditation || null,
            registration_id: raw.registration_id || null,
            data_source: raw.data_source || `Imported (${filename})`,
            last_verified_date: new Date().toISOString().slice(0, 10),
            verification_status: raw.verification_status || "Unverified",
          },
          { skipIfDuplicate: true }
        );

        if (result.status === "inserted") inserted++;
        else if (result.status === "duplicate") duplicates++;
        else errors.push({ row: rowNum, name, error: result.reason });
      });

      db.prepare(`
        INSERT INTO import_logs (filename, format, total_rows, inserted_count, duplicate_count, error_count, errors_json, imported_by, imported_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        filename,
        format,
        parsedRows.length,
        inserted,
        duplicates,
        errors.length,
        JSON.stringify(errors.slice(0, 50)),
        req.user?.email || "unknown",
        new Date().toISOString()
      );

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    res.json({
      total_rows: parsedRows.length,
      inserted_count: inserted,
      duplicate_count: duplicates,
      error_count: errors.length,
      errors: errors.slice(0, 25),
    });
  } catch (err) {
    console.error("[Hospitals Import Error]:", err);
    res.status(400).json({ error: "Failed to process import: " + err.message });
  }
});

/* =========================================================
   DIRECTORY SEARCH (PAGINATED & MULTI-FILTER)
========================================================= */
router.get("/", (req, res) => {
  try {
    const result = searchDirectory(req.query);
    res.json(result);
  } catch (err) {
    console.error("[Hospitals Search Error]:", err);
    res.status(500).json({ error: "Failed to search hospitals." });
  }
});

/* =========================================================
   HOSPITAL DETAIL & VERIFICATION AUDIT
========================================================= */
router.get("/:id", (req, res) => {
  try {
    const hospital = getHospitalById(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: "Hospital not found." });
    }
    res.json({ hospital });
  } catch (err) {
    console.error("[Hospital Detail Error]:", err);
    res.status(500).json({ error: "Failed to load hospital details." });
  }
});

router.patch("/:id/verify", (req, res) => {
  try {
    const { verification_status, source_name, notes } = req.body || {};
    const valid = ["Verified", "Partially Verified", "Unverified"];
    if (!valid.includes(verification_status)) {
      return res.status(400).json({ error: "Invalid verification_status." });
    }
    const db = getDb();
    const existing = db.prepare("SELECT id FROM hospitals WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Hospital not found." });

    const now = new Date().toISOString();
    db.prepare(
      "UPDATE hospitals SET verification_status = ?, last_verified_date = ?, updated_at = ? WHERE id = ?"
    ).run(verification_status, now.slice(0, 10), now, req.params.id);

    db.prepare(
      "INSERT INTO verification_records (hospital_id, status, source_name, verified_by, notes, verified_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(
      req.params.id,
      verification_status,
      source_name || "Manual Review",
      req.user?.email || "system",
      notes || null,
      now
    );

    res.json({ hospital: getHospitalById(req.params.id) });
  } catch (err) {
    console.error("[Hospital Verify Error]:", err);
    res.status(500).json({ error: "Failed to update verification status." });
  }
});

module.exports = router;
