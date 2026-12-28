# AI-Emergeny — Andhra Pradesh & Telangana Healthcare & Emergency Triage Platform

A full-stack healthcare intelligence and emergency triage platform covering **all 26 districts of Andhra Pradesh** and **all 33 districts of Telangana** (59 districts total), backed by a normalized SQLite database (`node:sqlite`), AI-powered symptom/injury triage, interactive geospatial mapping, live analytics, and CSV/Excel/JSON data import & export.

## Geographical & Dataset Coverage

- **Total Registered Facilities:** 9,541 (5,818 operational hospitals/health centres excluding 3,723 village sub-centres)
- **Andhra Pradesh:** 4,329 facilities across **26 / 26 districts**
- **Telangana:** 5,212 facilities across **33 / 33 districts** (preserving all 5,208 original records from `data/hospitals.json`)
- **Verification Breakdown:**
  - **Verified:** 129 (NMC medical colleges, APVVP District/Area hospitals, NABH-accredited & curated tertiary centres)
  - **Partially Verified:** 8,886 (Government registry & OpenStreetMap records with verified coordinates/address/phone)
  - **Unverified:** 526 (OpenStreetMap hospital nodes with coordinates & names awaiting address/phone verification)

### Data Sources & Verification Methodology

1. **AI-Emergeny Telangana Legacy Registry (`data/hospitals.json`):** 5,208 Telangana facilities preserved and normalized (`Jangoan` → `Jangaon`, `Kumurambheem Asifabad` → `Kumuram Bheem Asifabad`).
2. **OpenStreetMap Overpass API (`data/ap_osm_hospitals.json`):** 4,365 geo-located hospitals across all 26 Andhra Pradesh districts (4,296 inserted after 69 duplicates prevented).
3. **Curated Official Directories (`data/curated_hospitals.js`):** 37 verified records cross-checked against NMC, APVVP / Dept. of Health AP, MoHFW (AIIMS), and NABH.
4. **No Fabricated Data:** Unavailable fields (such as unverified phone numbers or bed counts) are stored as `NULL` rather than fabricated.

## Database Architecture (`db/migrations.js`, `db/database.js`, `db/seed.js`)

Powered by Node.js built-in `node:sqlite` (`data/vitalis.db`) with reversible migrations (`schema_migrations`) and indexed foreign-key relationships:

- `states` (`AP`, `TS`)
- `districts` (all 26 AP + 33 TS districts)
- `cities_towns`, `mandals`
- `hospital_categories` (tier classification: Primary, Secondary, Tertiary, Sub-Centre, Other)
- `hospitals` (provenance, coordinates, `coord_verified`, `verification_status`, `accreditation`, `registration_id`)
- `specialties` & `hospital_specialties`
- `departments` & `hospital_departments`
- `facilities` & `hospital_facilities`
- `data_sources`, `verification_records`, `import_logs`

## API Endpoints

### Authentication (`/api/auth`)
- `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`

### Emergency Triage (`/api/triage`, auth required)
- `GET /api/triage/locations` — Preset cities across Telangana & Andhra Pradesh
- `GET /api/triage/resolve-location?q=...` — Resolve city/district/mandal coordinates
- `GET /api/triage/suggestions` — Symptom autocomplete suggestions
- `POST /api/triage/ai-detect` — AI / Clinical NLP injury & symptom detection + nearest hospitals
- `POST /api/triage/search` — Keyword + AI fallback symptom search + nearest hospitals
- `POST /api/triage/nearest-emergency` — Closest 24×7 emergency/trauma hospitals

### Hospital Directory, Map, Analytics & Data I/O (`/api/hospitals`, auth required)
- `GET /api/hospitals/geography` — States, 59 districts with counts, categories, specialties, departments, facilities
- `GET /api/hospitals` — Paginated, multi-filter search (`state`, `district`, `city`, `q`, `category`, `ownership`, `specialty`, `department`, `facility`, `emergency`, `verification_status`, `excludeSubCentres`)
- `GET /api/hospitals/:id` — Full hospital profile & verification history
- `PATCH /api/hospitals/:id/verify` — Update verification status & append audit trail
- `GET /api/hospitals/map` — Filtered geospatial markers for Leaflet map
- `GET /api/hospitals/analytics` — Live database-driven KPIs, district/ownership/category/specialty distributions & missing-data stats
- `GET /api/hospitals/export?format=csv|excel|json` — Export filtered or full dataset
- `POST /api/hospitals/import` — Validate & import CSV/JSON hospital records with duplicate prevention
- `GET /api/hospitals/imports` — Import audit log history

## Running Locally

Requires **Node.js >= 22.5** (verified on Node `v24.12.0` with built-in `node:sqlite`).

```bash
cd vitalis-app
npm install
node db/seed.js        # Initialize and seed data/vitalis.db (also runs automatically on server start)
npm start              # -> http://localhost:3000
```

## Running Tests

```bash
npm test
```

Executes:
- `test-triage.js` (6/6 AI Clinical NLP triage scenarios)
- `test-api.js` (Auth + Triage API integration)
- `test-platform.js` (Migrations up/down, 26 AP + 33 TS district coverage, directory filtering, map markers, analytics, AP triage routing, CSV/Excel/JSON export, and import validation/deduplication)


https://ai-emergency-1.onrender.com