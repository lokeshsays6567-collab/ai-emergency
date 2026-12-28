/**
 * Database schema & reversible migrations for AI-Emergeny (SQLite via node:sqlite).
 */

const MIGRATIONS = [
  {
    version: 1,
    name: "initial_normalized_healthcare_schema",
    up(db) {
      db.exec(`
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS states (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS districts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          state_id INTEGER NOT NULL REFERENCES states(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          headquarters TEXT,
          UNIQUE(state_id, name)
        );

        CREATE TABLE IF NOT EXISTS cities_towns (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          district_id INTEGER NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          UNIQUE(district_id, name)
        );

        CREATE TABLE IF NOT EXISTS mandals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          district_id INTEGER NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          UNIQUE(district_id, name)
        );

        CREATE TABLE IF NOT EXISTS hospital_categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          tier TEXT NOT NULL DEFAULT 'Other'
        );

        CREATE TABLE IF NOT EXISTS hospitals (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          normalized_name TEXT NOT NULL,
          state_id INTEGER NOT NULL REFERENCES states(id),
          district_id INTEGER NOT NULL REFERENCES districts(id),
          city_town TEXT,
          mandal TEXT,
          address TEXT,
          pincode TEXT,
          category_id INTEGER REFERENCES hospital_categories(id),
          facility_type TEXT,
          ownership_type TEXT NOT NULL DEFAULT 'Unknown',
          emergency INTEGER NOT NULL DEFAULT 0,
          trauma INTEGER NOT NULL DEFAULT 0,
          bed_capacity INTEGER,
          icu_available INTEGER,
          ambulance_available INTEGER,
          phone TEXT,
          website TEXT,
          lat REAL,
          lng REAL,
          coord_verified INTEGER NOT NULL DEFAULT 0,
          accreditation TEXT,
          registration_id TEXT,
          data_source TEXT NOT NULL,
          last_verified_date TEXT,
          verification_status TEXT NOT NULL DEFAULT 'Unverified',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS specialties (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS hospital_specialties (
          hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
          specialty_id INTEGER NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
          PRIMARY KEY (hospital_id, specialty_id)
        );

        CREATE TABLE IF NOT EXISTS departments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS hospital_departments (
          hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
          department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
          PRIMARY KEY (hospital_id, department_id)
        );

        CREATE TABLE IF NOT EXISTS facilities (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS hospital_facilities (
          hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
          facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
          PRIMARY KEY (hospital_id, facility_id)
        );

        CREATE TABLE IF NOT EXISTS data_sources (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          url TEXT,
          authority_type TEXT NOT NULL,
          notes TEXT
        );

        CREATE TABLE IF NOT EXISTS verification_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
          status TEXT NOT NULL,
          source_name TEXT NOT NULL,
          verified_by TEXT,
          notes TEXT,
          verified_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS import_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          filename TEXT NOT NULL,
          format TEXT NOT NULL,
          total_rows INTEGER NOT NULL,
          inserted_count INTEGER NOT NULL,
          duplicate_count INTEGER NOT NULL,
          error_count INTEGER NOT NULL,
          errors_json TEXT,
          imported_by TEXT,
          imported_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_hospitals_state ON hospitals(state_id);
        CREATE INDEX IF NOT EXISTS idx_hospitals_district ON hospitals(district_id);
        CREATE INDEX IF NOT EXISTS idx_hospitals_category ON hospitals(category_id);
        CREATE INDEX IF NOT EXISTS idx_hospitals_ownership ON hospitals(ownership_type);
        CREATE INDEX IF NOT EXISTS idx_hospitals_verification ON hospitals(verification_status);
        CREATE INDEX IF NOT EXISTS idx_hospitals_emergency ON hospitals(emergency);
        CREATE INDEX IF NOT EXISTS idx_hospitals_norm_name ON hospitals(normalized_name);
        CREATE INDEX IF NOT EXISTS idx_hospitals_coords ON hospitals(lat, lng);
      `);
    },
    down(db) {
      db.exec(`
        DROP TABLE IF EXISTS import_logs;
        DROP TABLE IF EXISTS verification_records;
        DROP TABLE IF EXISTS data_sources;
        DROP TABLE IF EXISTS hospital_facilities;
        DROP TABLE IF EXISTS facilities;
        DROP TABLE IF EXISTS hospital_departments;
        DROP TABLE IF EXISTS departments;
        DROP TABLE IF EXISTS hospital_specialties;
        DROP TABLE IF EXISTS specialties;
        DROP TABLE IF EXISTS hospitals;
        DROP TABLE IF EXISTS hospital_categories;
        DROP TABLE IF EXISTS mandals;
        DROP TABLE IF EXISTS cities_towns;
        DROP TABLE IF EXISTS districts;
        DROP TABLE IF EXISTS states;
        DROP TABLE IF EXISTS schema_migrations;
      `);
    },
  },
  {
    version: 2,
    name: "disease_capability_ontology",
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS diseases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          slug TEXT NOT NULL UNIQUE,
          category TEXT NOT NULL,
          description TEXT,
          care_level TEXT NOT NULL DEFAULT 'Specialist Consultation & Treatment',
          requires_emergency INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS disease_synonyms (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          disease_id INTEGER NOT NULL REFERENCES diseases(id) ON DELETE CASCADE,
          synonym TEXT NOT NULL,
          UNIQUE(disease_id, synonym)
        );

        CREATE TABLE IF NOT EXISTS disease_specialties (
          disease_id INTEGER NOT NULL REFERENCES diseases(id) ON DELETE CASCADE,
          specialty_name TEXT NOT NULL,
          role_type TEXT NOT NULL DEFAULT 'Primary',
          priority INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (disease_id, specialty_name)
        );

        CREATE TABLE IF NOT EXISTS treatments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          category TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS disease_treatments (
          disease_id INTEGER NOT NULL REFERENCES diseases(id) ON DELETE CASCADE,
          treatment_id INTEGER NOT NULL REFERENCES treatments(id) ON DELETE CASCADE,
          is_essential INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (disease_id, treatment_id)
        );

        CREATE TABLE IF NOT EXISTS hospital_treatments (
          hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
          treatment_id INTEGER NOT NULL REFERENCES treatments(id) ON DELETE CASCADE,
          verified INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (hospital_id, treatment_id)
        );

        CREATE TABLE IF NOT EXISTS hospital_capabilities (
          hospital_id TEXT PRIMARY KEY REFERENCES hospitals(id) ON DELETE CASCADE,
          diseases_treated_json TEXT,
          surgical_facilities INTEGER NOT NULL DEFAULT 0,
          diagnostic_facilities TEXT,
          dialysis_available INTEGER NOT NULL DEFAULT 0,
          cancer_care INTEGER NOT NULL DEFAULT 0,
          cardiac_care INTEGER NOT NULL DEFAULT 0,
          neurology_care INTEGER NOT NULL DEFAULT 0,
          trauma_care INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_disease_synonyms_syn ON disease_synonyms(synonym);
        CREATE INDEX IF NOT EXISTS idx_disease_specialties_spec ON disease_specialties(specialty_name);
        CREATE INDEX IF NOT EXISTS idx_hospital_treatments_tid ON hospital_treatments(treatment_id);
      `);
    },
    down(db) {
      db.exec(`
        DROP TABLE IF EXISTS hospital_capabilities;
        DROP TABLE IF EXISTS hospital_treatments;
        DROP TABLE IF EXISTS disease_treatments;
        DROP TABLE IF EXISTS treatments;
        DROP TABLE IF EXISTS disease_specialties;
        DROP TABLE IF EXISTS disease_synonyms;
        DROP TABLE IF EXISTS diseases;
      `);
    },
  },
  {
    version: 3,
    name: "geolocation_provenance_and_audit",
    up(db) {
      const cols = db.prepare("PRAGMA table_info(hospitals)").all().map((c) => c.name);
      const addCol = (name, def) => {
        if (!cols.includes(name)) db.exec(`ALTER TABLE hospitals ADD COLUMN ${name} ${def};`);
      };
      addCol("location_source", "TEXT");
      addCol("place_id", "TEXT");
      addCol("geolocation_status", "TEXT NOT NULL DEFAULT 'Unverified'");
      addCol("location_accuracy", "TEXT");
      addCol("last_location_verified", "TEXT");

      db.exec(`
        CREATE TABLE IF NOT EXISTS location_audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
          previous_lat REAL,
          previous_lng REAL,
          new_lat REAL,
          new_lng REAL,
          previous_status TEXT,
          new_status TEXT,
          location_source TEXT,
          notes TEXT,
          updated_by TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_hospitals_geostatus ON hospitals(geolocation_status);
        CREATE INDEX IF NOT EXISTS idx_loc_audit_hid ON location_audit_logs(hospital_id);
      `);
    },
    down(db) {
      db.exec(`
        DROP INDEX IF EXISTS idx_hospitals_geostatus;
        DROP TABLE IF EXISTS location_audit_logs;
      `);
      const cols = db.prepare("PRAGMA table_info(hospitals)").all().map((c) => c.name);
      for (const name of ["location_source", "place_id", "geolocation_status", "location_accuracy", "last_location_verified"]) {
        if (cols.includes(name)) db.exec(`ALTER TABLE hospitals DROP COLUMN ${name};`);
      }
    },
  },
];

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    db.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version)
  );

  for (const m of MIGRATIONS) {
    if (!applied.has(m.version)) {
      db.exec("BEGIN");
      try {
        m.up(db);
        db.prepare(
          "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)"
        ).run(m.version, m.name, new Date().toISOString());
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    }
  }
}

function rollbackLastMigration(db) {
  const row = db
    .prepare("SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT 1")
    .get();
  if (!row) return null;
  const migration = MIGRATIONS.find((m) => m.version === row.version);
  if (!migration) throw new Error(`Migration v${row.version} not found`);

  db.exec("BEGIN");
  try {
    migration.down(db);
    const hasTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'")
      .get();
    if (hasTable) {
      db.prepare("DELETE FROM schema_migrations WHERE version = ?").run(row.version);
    }
    db.exec("COMMIT");
    return row;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

module.exports = { MIGRATIONS, runMigrations, rollbackLastMigration };
