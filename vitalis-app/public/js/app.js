let userLat = null;
let userLng = null;

const gate = document.getElementById("gate");
const appRoot = document.getElementById("appRoot");

async function init() {
  // 1. Require a signed-in session; bounce to login otherwise.
  let me;
  try {
    const res = await fetch("/api/auth/me", { credentials: "include" });
    if (!res.ok) {
      window.location.href = "/login.html";
      return;
    }
    me = (await res.json()).user;
  } catch {
    window.location.href = "/login.html";
    return;
  }

  gate.style.display = "none";
  appRoot.style.display = "block";

  document.getElementById("userName").textContent = me.name.split(" ")[0];
  document.getElementById("userInitial").textContent = me.name.trim().charAt(0).toUpperCase();

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    window.location.href = "/login.html";
  });

  // 2. Mode Selector Tabs
  const tabAiMode = document.getElementById("tabAiMode");
  const tabQuickMode = document.getElementById("tabQuickMode");
  const aiBox = document.getElementById("aiBox");
  const quickBox = document.getElementById("quickBox");

  if (tabAiMode && tabQuickMode) {
    tabAiMode.addEventListener("click", () => {
      tabAiMode.classList.add("active");
      tabQuickMode.classList.remove("active");
      aiBox.style.display = "block";
      quickBox.style.display = "none";
    });

    tabQuickMode.addEventListener("click", () => {
      tabQuickMode.classList.add("active");
      tabAiMode.classList.remove("active");
      quickBox.style.display = "block";
      aiBox.style.display = "none";
    });
  }

  // 3. Scenario Chips
  document.querySelectorAll(".scenario-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const desc = chip.getAttribute("data-desc");
      if (desc) {
        document.getElementById("aiDescriptionInput").value = desc;
        runAiDetection(desc);
      }
    });
  });

  // 4. AI Analyze Button & Input
  const aiAnalyzeBtn = document.getElementById("aiAnalyzeBtn");
  const aiDescriptionInput = document.getElementById("aiDescriptionInput");

  if (aiAnalyzeBtn) {
    aiAnalyzeBtn.addEventListener("click", () => runAiDetection());
  }
  if (aiDescriptionInput) {
    aiDescriptionInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        runAiDetection();
      }
    });
  }

  // 5. Quick-tap symptom chips
  const chipWords = ["Chest pain", "Road traffic accident", "Fracture", "Burns", "Snake bite", "Child high fever", "Seizure", "Severe bleeding"];
  const chipRow = document.getElementById("chipRow");
  if (chipRow) {
    chipWords.forEach((w) => {
      const c = document.createElement("button");
      c.className = "chip";
      c.textContent = w;
      c.onclick = () => {
        document.getElementById("symptomInput").value = w;
        runSearch();
      };
      chipRow.appendChild(c);
    });
  }

  // 6. Symptom suggestions for the search box
  try {
    const res = await fetch("/api/triage/suggestions", { credentials: "include" });
    const data = await res.json();
    const datalist = document.getElementById("symptomSuggestions");
    if (datalist) {
      (data.suggestions || []).forEach((s) => {
        const opt = document.createElement("option");
        opt.value = s;
        datalist.appendChild(opt);
      });
    }
  } catch {
    /* non-fatal */
  }

  // 7. Restore manual user location (if set) or detect fresh GPS
  let savedLoc = null;
  try {
    savedLoc = JSON.parse(localStorage.getItem("ai_emergeny_user_loc") || "null");
  } catch { savedLoc = null; }

  if (savedLoc && savedLoc.source === "manual" && Number.isFinite(savedLoc.lat) && Number.isFinite(savedLoc.lng)) {
    setActiveLocation(savedLoc.lat, savedLoc.lng, savedLoc.label, "manual");
  } else {
    await ensureUserLocation(false);
  }

  const detectLocBtn = document.getElementById("detectLocBtn");
  if (detectLocBtn) {
    detectLocBtn.addEventListener("click", () => {
      try { localStorage.removeItem("ai_emergeny_user_loc"); } catch { /* ignore */ }
      ensureUserLocation(true);
    });
  }

  const manualLocBtn = document.getElementById("manualLocBtn");
  const manualLocInput = document.getElementById("manualLocInput");
  async function applyManualLocation() {
    const q = (manualLocInput?.value || "").trim();
    if (!q) return;
    const locStatus = document.getElementById("locStatus");
    if (locStatus) locStatus.textContent = `Resolving "${q}"…`;
    try {
      const res = await fetch(`/api/triage/resolve-location?q=${encodeURIComponent(q)}`, { credentials: "include" });
      const data = await res.json();
      if (!res.ok || !data.location) {
        if (locStatus) locStatus.textContent = data.error || `Could not find "${q}".`;
        return;
      }
      setActiveLocation(data.location.lat, data.location.lng, data.location.name, "manual");
    } catch {
      if (locStatus) locStatus.textContent = "Failed to resolve location.";
    }
  }
  if (manualLocBtn) manualLocBtn.addEventListener("click", applyManualLocation);
  if (manualLocInput) {
    manualLocInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") applyManualLocation();
    });
  }

  // Load all 59 districts for quick selection
  try {
    const locRes = await fetch("/api/triage/locations", { credentials: "include" });
    if (locRes.ok) {
      const locData = await locRes.json();
      const sel = document.getElementById("presetLocSelect");
      if (sel) {
        (locData.locations || []).forEach((p) => {
          const opt = document.createElement("option");
          opt.value = `${p.lat},${p.lng}`;
          opt.textContent = p.name;
          sel.appendChild(opt);
        });
        sel.addEventListener("change", () => {
          if (!sel.value) return;
          const [lat, lng] = sel.value.split(",").map(Number);
          const label = sel.options[sel.selectedIndex].textContent;
          setActiveLocation(lat, lng, label, "manual");
        });
      }
    }
  } catch { /* non-fatal */ }

  const findBtn = document.getElementById("findBtn");
  const symptomInput = document.getElementById("symptomInput");
  if (findBtn) findBtn.addEventListener("click", runSearch);
  if (symptomInput) {
    symptomInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") runSearch();
    });
  }

  const emergencyBtn = document.getElementById("emergencyBtn");
  if (emergencyBtn) emergencyBtn.addEventListener("click", runEmergencySearch);

  initPlatformModules();
}

function setActiveLocation(lat, lng, label, source = "manual", accuracyMeters = null) {
  userLat = lat;
  userLng = lng;
  if (source === "manual") {
    try {
      localStorage.setItem("ai_emergeny_user_loc", JSON.stringify({ lat, lng, label, source: "manual" }));
    } catch { /* ignore */ }
  }

  const accText = Number.isFinite(accuracyMeters)
    ? accuracyMeters >= 1000
      ? `±${(accuracyMeters / 1000).toFixed(1)} km`
      : `±${Math.round(accuracyMeters)} m`
    : "";

  const isCoarseIp = source === "gps" && Number.isFinite(accuracyMeters) && accuracyMeters > 5000;

  const locStatus = document.getElementById("locStatus");
  if (locStatus) {
    if (isCoarseIp) {
      locStatus.style.color = "var(--urgent)";
      locStatus.textContent = `⚠️ Browser returned coarse network location (${accText}) near ${label}. Select your District or enter Town/PIN below for accurate results.`;
    } else if (source === "gps") {
      locStatus.style.color = "";
      locStatus.textContent = `📍 GPS detected near ${label} (${accText || `${lat.toFixed(4)}, ${lng.toFixed(4)}`}) — hospitals sorted from you.`;
    } else {
      locStatus.style.color = "var(--brand-dark)";
      locStatus.textContent = `📍 Active location: ${label} (${lat.toFixed(4)}, ${lng.toFixed(4)}) — hospitals sorted from here.`;
    }
  }
  const disLocStatus = document.getElementById("disLocStatus");
  if (disLocStatus) {
    disLocStatus.textContent = isCoarseIp
      ? `⚠️ Coarse network location (${accText}, near ${label}) — select district/city instead`
      : `${source === "gps" ? "Detected" : "Active"}: ${label}`;
  }
}

function ensureUserLocation(forceRetry = false) {
  const locStatus = document.getElementById("locStatus");
  if (!forceRetry && userLat !== null && userLng !== null) {
    return Promise.resolve({ lat: userLat, lng: userLng });
  }
  if (!navigator.geolocation) {
    if (locStatus) locStatus.textContent = "GPS not supported — select your district or enter town/PIN below.";
    return Promise.resolve(null);
  }
  if (locStatus && forceRetry) {
    locStatus.style.color = "";
    locStatus.textContent = "Detecting your GPS location…";
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = pos.coords.accuracy;
        let label = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        try {
          const rev = await fetch(`/api/triage/reverse-location?lat=${lat}&lng=${lng}`, { credentials: "include" });
          if (rev.ok) {
            const revData = await rev.json();
            if (revData.label) label = revData.label;
          }
        } catch { /* fallback to coords */ }
        setActiveLocation(lat, lng, label, "gps", accuracy);
        resolve({ lat, lng });
      },
      () => {
        if (locStatus && userLat === null) {
          locStatus.textContent = "Location permission denied/unavailable — select your district or enter town/PIN below.";
        }
        resolve(userLat !== null ? { lat: userLat, lng: userLng } : null);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: forceRetry ? 0 : 15000 }
    );
  });
}

async function runAiDetection(customDesc) {
  const description = customDesc || document.getElementById("aiDescriptionInput").value;
  const btn = document.getElementById("aiAnalyzeBtn");

  if (!description || !description.trim()) {
    document.getElementById("aiDescriptionInput").focus();
    return;
  }

  btn.disabled = true;
  btn.innerHTML = "<span>⏳ Locating &amp; Analyzing…</span>";

  await ensureUserLocation(false);

  let data;
  try {
    const res = await fetch("/api/triage/ai-detect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        description: description.trim(),
        lat: userLat === null ? undefined : userLat,
        lng: userLng === null ? undefined : userLng,
      }),
    });

    if (res.status === 401) {
      window.location.href = "/login.html";
      return;
    }
    data = await res.json();
  } catch {
    btn.disabled = false;
    btn.innerHTML = "<span>✨ Analyze with AI</span>";
    alert("Network error while communicating with triage server.");
    return;
  }

  btn.disabled = false;
  btn.innerHTML = "<span>✨ Analyze with AI</span>";

  const ai = data.aiAnalysis;
  if (!ai) {
    alert("Unable to analyze this description. Please try again.");
    return;
  }

  renderAiTriageResults(ai, data.hospitals || [], data.usedFallbackLocation);
}

function renderAiTriageResults(ai, candidates, usedFallbackLocation) {
  const results = document.getElementById("results");

  // AI Card details
  const aiCard = document.getElementById("aiCard");
  if (aiCard) {
    aiCard.style.display = "block";
    aiCard.className = "ai-card level-" + (ai.urgency || "urgent").toLowerCase();

    const sourceBadge = document.getElementById("aiSourceBadge");
    if (sourceBadge) {
      sourceBadge.textContent = ai.source === "gemini" ? "✨ Gemini AI Triage" : "⚡ Clinical AI Engine";
    }

    const traumaBadge = document.getElementById("aiTraumaBadge");
    if (traumaBadge) {
      if (ai.trauma) {
        traumaBadge.style.display = "inline-flex";
        traumaBadge.textContent = "Trauma Case";
        traumaBadge.style.background = "var(--emergency-tint)";
        traumaBadge.style.color = "var(--emergency)";
      } else {
        traumaBadge.style.display = "inline-flex";
        traumaBadge.textContent = "Medical Condition";
        traumaBadge.style.background = "var(--brand-tint)";
        traumaBadge.style.color = "var(--brand-dark)";
      }
    }

    const condTitle = document.getElementById("aiConditionTitle");
    if (condTitle) condTitle.textContent = ai.detectedCondition || "Detected Condition";

    const summaryText = document.getElementById("aiSummaryText");
    if (summaryText) summaryText.textContent = ai.summary || "";

    const tagList = document.getElementById("aiSymptomTags");
    if (tagList) {
      tagList.innerHTML = "";
      const symptoms = Array.isArray(ai.identifiedSymptoms) && ai.identifiedSymptoms.length > 0
        ? ai.identifiedSymptoms
        : ["Clinical evaluation requested"];
      symptoms.forEach((sym) => {
        const tag = document.createElement("span");
        tag.className = "symptom-tag";
        tag.textContent = sym;
        tag.setAttribute("title", sym);
        tagList.appendChild(tag);
      });
    }
  }

  const reqDoc = ai.requiredDoctor || ai.dept || "Emergency Medicine Physician";
  document.getElementById("matchTitle").textContent = ai.detectedCondition;
  document.getElementById("deptChip").textContent = `🩺 ${reqDoc} (${ai.dept || "Emergency Medicine"})`;

  // Urgency gauge
  const urgencyPos = { Routine: 16.6, Urgent: 50, Emergency: 83.3 };
  const marker = document.getElementById("gaugeMarker");
  marker.style.left = (urgencyPos[ai.urgency] || 50) + "%";
  const priorityColor =
    ai.urgency === "Emergency" ? "var(--emergency)" : ai.urgency === "Urgent" ? "var(--urgent)" : "var(--routine)";
  marker.style.borderColor = priorityColor;

  const gc = document.getElementById("gaugeCaption");
  gc.textContent =
    ai.urgency + " priority — Required Doctor: " + reqDoc + (ai.secondaryDoctor ? " (or " + ai.secondaryDoctor + ")" : "");
  gc.style.color = priorityColor;

  // First Aid Card
  const aidCard = document.getElementById("aidCard");
  aidCard.style.display = "block";
  aidCard.className = "aid-card level-" + (ai.urgency || "urgent").toLowerCase();
  document.getElementById("aidDo").textContent = ai.aidDo;
  document.getElementById("aidDont").textContent = ai.aidDont;
  document.getElementById("aidEscalate").textContent = ai.escalate;

  // Nearby Hospitals
  document.getElementById("hospitalSub").textContent =
    candidates.length + " hospital(s) with " + reqDoc + " / " + ai.dept +
    " available to treat this condition, sorted nearest to you" +
    (usedFallbackLocation ? " (using central Hyderabad)." : ".");

  renderHospitalCards(candidates, ai.dept, ai.secondary);

  results.classList.add("show");
  results.scrollIntoView({ behavior: "smooth" });
}

async function runEmergencySearch() {
  const results = document.getElementById("results");
  const btn = document.getElementById("emergencyBtn");

  btn.disabled = true;
  btn.textContent = "Locating nearest hospital…";

  await ensureUserLocation(false);

  let data;
  try {
    const res = await fetch("/api/triage/nearest-emergency", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        lat: userLat === null ? undefined : userLat,
        lng: userLng === null ? undefined : userLng,
      }),
    });
    if (res.status === 401) {
      window.location.href = "/login.html";
      return;
    }
    data = await res.json();
  } catch {
    btn.disabled = false;
    btn.textContent = "🚨 It's an emergency — find the nearest hospital now";
    return;
  }

  btn.disabled = false;
  btn.textContent = "🚨 It's an emergency — find the nearest hospital now";

  const aiCard = document.getElementById("aiCard");
  if (aiCard) aiCard.style.display = "none";

  document.getElementById("matchTitle").textContent = "Nearest emergency-ready hospitals";
  document.getElementById("deptChip").textContent = "24×7 Emergency";
  document.getElementById("aidCard").style.display = "none";

  const marker = document.getElementById("gaugeMarker");
  marker.style.left = "83.3%";
  marker.style.borderColor = "var(--emergency)";
  const gc = document.getElementById("gaugeCaption");
  gc.textContent = "Emergency priority — showing every nearby hospital with 24×7 emergency care, closest first.";
  gc.style.color = "var(--emergency)";

  const candidates = data.hospitals || [];
  document.getElementById("hospitalSub").textContent =
    candidates.length + " emergency hospital(s) sorted by distance from you" +
    (data.usedFallbackLocation ? " (using central Hyderabad — location wasn't available)." : ".");

  renderHospitalCards(candidates, null, null);

  results.classList.add("show");
  results.scrollIntoView({ behavior: "smooth" });
}

async function runSearch() {
  const query = document.getElementById("symptomInput").value;
  const results = document.getElementById("results");
  const findBtn = document.getElementById("findBtn");

  if (!query.trim()) return;

  findBtn.disabled = true;
  findBtn.textContent = "Locating & searching…";

  await ensureUserLocation(false);

  let data;
  try {
    const res = await fetch("/api/triage/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        query,
        lat: userLat === null ? undefined : userLat,
        lng: userLng === null ? undefined : userLng,
      }),
    });
    if (res.status === 401) {
      window.location.href = "/login.html";
      return;
    }
    data = await res.json();
  } catch {
    findBtn.disabled = false;
    findBtn.textContent = "Find help";
    return;
  }

  findBtn.disabled = false;
  findBtn.textContent = "Find help";

  const match = data.match;

  if (!match) {
    results.classList.add("show");
    const aiCard = document.getElementById("aiCard");
    if (aiCard) aiCard.style.display = "none";

    document.getElementById("matchTitle").textContent = "No confident match found";
    document.getElementById("deptChip").textContent = "";
    document.getElementById("aidCard").style.display = "none";
    document.getElementById("hcards").innerHTML =
      '<div class="empty-state">Try describing the injury in the "AI Injury & Symptom Detector" tab above, or choose one of the quick examples. If this is a real emergency, call 108 now.</div>';
    document.getElementById("hospitalSub").textContent = "";
    results.scrollIntoView({ behavior: "smooth" });
    return;
  }

  // If AI was used during search
  if (data.aiAnalysis) {
    renderAiTriageResults(data.aiAnalysis, data.hospitals || [], data.usedFallbackLocation);
    return;
  }

  // Standard keyword match
  const aiCard = document.getElementById("aiCard");
  if (aiCard) aiCard.style.display = "none";

  const reqDoc = match.requiredDoctor || match.dept || "Emergency Physician";
  document.getElementById("aidCard").style.display = "block";
  document.getElementById("matchTitle").textContent =
    'Matched: "' + match.keyword.charAt(0).toUpperCase() + match.keyword.slice(1) + '"';
  document.getElementById("deptChip").textContent = `🩺 ${reqDoc} (${match.dept})`;

  const urgencyPos = { Routine: 16.6, Urgent: 50, Emergency: 83.3 };
  const marker = document.getElementById("gaugeMarker");
  marker.style.left = (urgencyPos[match.urgency] || 50) + "%";
  const pColor =
    match.urgency === "Emergency" ? "var(--emergency)" : match.urgency === "Urgent" ? "var(--urgent)" : "var(--routine)";
  marker.style.borderColor = pColor;

  const gc = document.getElementById("gaugeCaption");
  gc.textContent =
    match.urgency + " priority — Required Doctor: " + reqDoc + (match.secondaryDoctor ? " (or " + match.secondaryDoctor + ")" : "");
  gc.style.color = pColor;

  const aidCard = document.getElementById("aidCard");
  aidCard.className = "aid-card level-" + match.urgency.toLowerCase();
  document.getElementById("aidDo").textContent = match.aidDo;
  document.getElementById("aidDont").textContent = match.aidDont;
  document.getElementById("aidEscalate").textContent = match.escalate;

  const candidates = data.hospitals || [];
  document.getElementById("hospitalSub").textContent =
    candidates.length + " hospital(s) with " + reqDoc + " / " + match.dept + " available to treat this condition, sorted nearest to you.";

  renderHospitalCards(candidates, match.dept, match.secondary);

  results.classList.add("show");
  results.scrollIntoView({ behavior: "smooth" });
}

function renderHospitalCards(candidates, matchDept, matchSecondary) {
  const hcards = document.getElementById("hcards");
  hcards.innerHTML = "";
  if (candidates.length === 0) {
    hcards.innerHTML = '<div class="empty-state">No hospital with matching facilities found within range. Call 108 immediately.</div>';
    return;
  }

  candidates.forEach((h) => {
    const el = document.createElement("div");
    el.className = "hcard";
    const matchedTags = (h.specialties || [])
      .map((sp) => {
        const isMatch = sp === matchDept || sp === matchSecondary;
        return '<span class="stag' + (isMatch ? " match" : "") + '">' + sp + "</span>";
      })
      .join("");
    const docBadge = h.doctorAvailable && h.availableDoctorLabel
      ? `<span class="badge on" style="background:var(--brand-tint);color:var(--brand-dark);border-color:#B7D8CA;">🩺 ✓ ${escapeHtml(h.availableDoctorLabel)}</span>`
      : "";
    el.innerHTML = `
      <div class="hcard-top">
        <div>
          <div class="hcard-name">${h.name}</div>
          <div class="hcard-meta">${h.area || h.district} · ${h.type}</div>
        </div>
        <div class="hcard-dist">${h.distanceKm} km away</div>
      </div>
      <div class="badges">
        ${docBadge}
        <span class="badge ${h.emergency ? "on" : ""}">${h.emergency ? "24×7 Emergency" : "No 24×7 ER"}</span>
        <span class="badge ${h.trauma ? "on" : ""}">${h.trauma ? "Trauma Center" : "No Trauma Center"}</span>
      </div>
      <div class="specialty-tags">${matchedTags}</div>
      <div class="hcard-actions">
        <button class="btn-secondary" style="padding:5px 11px;font-size:12px;" onclick="openHospitalModal('${h.id}')">Details</button>
        <a class="primary" target="_blank" rel="noopener" href="${googleMapsSearchUrl(h)}">Get directions</a>
      </div>
    `;
    hcards.appendChild(el);
  });
}

function googleMapsSearchUrl(h) {
  const parts = [h.name, h.city_town || h.mandal, h.district, h.state, "India"]
    .map((p) => (p || "").trim())
    .filter(Boolean);
  // Deduplicate adjacent identical parts (e.g. Wanaparthy, Wanaparthy)
  const unique = parts.filter((p, i) => i === 0 || p.toLowerCase() !== parts[i - 1].toLowerCase());
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(unique.join(", "))}`;
}

/* =========================================================
   AI-EMERGENY EXPANDED PLATFORM: DIRECTORY, MAP, ANALYTICS, DATA I/O
========================================================= */

let geoMeta = { states: [], districts: [], categories: [], specialties: [], departments: [], facilities: [] };
let dirCurrentPage = 1;
let leafletMapInstance = null;
let leafletMarkersLayer = null;
const chartInstances = {};

function verificationBadgeHtml(status) {
  if (status === "Verified") return '<span class="ver-badge ver-verified">✓ Verified</span>';
  if (status === "Partially Verified") return '<span class="ver-badge ver-partial">◐ Partially Verified</span>';
  return '<span class="ver-badge ver-unverified">○ Unverified</span>';
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function initPlatformModules() {
  // Navigation tab switching
  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetId = tab.getAttribute("data-view");
      document.querySelectorAll(".nav-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".app-view").forEach((v) => (v.style.display = "none"));
      tab.classList.add("active");
      const targetEl = document.getElementById(targetId);
      if (targetEl) targetEl.style.display = "block";

      if (targetId === "directoryView") loadDirectory(dirCurrentPage);
      if (targetId === "mapView") {
        initLeafletMap();
        loadMapMarkers();
      }
      if (targetId === "dashboardView") loadDashboard();
      if (targetId === "importExportView") {
        loadImportLogs();
        loadLocationAudit();
      }
    });
  });

  const locAuditFilter = document.getElementById("locAuditFilter");
  if (locAuditFilter) locAuditFilter.addEventListener("change", loadLocationAudit);
  const reAuditLocBtn = document.getElementById("reAuditLocBtn");
  if (reAuditLocBtn) reAuditLocBtn.addEventListener("click", reAuditLocations);

  // Load Geography & Metadata
  try {
    const res = await fetch("/api/hospitals/geography", { credentials: "include" });
    if (res.ok) {
      geoMeta = await res.json();
      populateFilterDropdowns();
    }
  } catch (e) {
    console.warn("Failed to load geography metadata:", e);
  }

  // Directory events
  const dirState = document.getElementById("dirState");
  if (dirState) {
    dirState.addEventListener("change", () => {
      updateDistrictSelect("dirDistrict", dirState.value);
      dirCurrentPage = 1;
      loadDirectory(1);
    });
  }
  const dirSearchBtn = document.getElementById("dirSearchBtn");
  if (dirSearchBtn) dirSearchBtn.addEventListener("click", () => loadDirectory(1));

  const dirResetBtn = document.getElementById("dirResetBtn");
  if (dirResetBtn) {
    dirResetBtn.addEventListener("click", () => {
      ["dirState", "dirDistrict", "dirCity", "dirQuery", "dirCategory", "dirOwnership", "dirSpecialty", "dirDepartment", "dirFacility", "dirVerification"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      document.getElementById("dirEmergencyOnly").checked = false;
      document.getElementById("dirExcludeSub").checked = true;
      updateDistrictSelect("dirDistrict", "");
      loadDirectory(1);
    });
  }

  const dirDetectLocBtn = document.getElementById("dirDetectLocBtn");
  if (dirDetectLocBtn) {
    dirDetectLocBtn.addEventListener("click", async () => {
      await ensureUserLocation(true);
      loadDirectory(1);
    });
  }
  ["dirSortNearest", "dirRadius", "dirEmergencyOnly", "dirExcludeSub"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => loadDirectory(1));
  });

  // Map events
  const mapState = document.getElementById("mapState");
  if (mapState) {
    mapState.addEventListener("change", () => {
      updateDistrictSelect("mapDistrict", mapState.value);
      loadMapMarkers();
    });
  }
  ["mapDistrict", "mapOwnership", "mapEmergencyOnly"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", loadMapMarkers);
  });

  // Dashboard refresh
  const refreshAnalyticsBtn = document.getElementById("refreshAnalyticsBtn");
  if (refreshAnalyticsBtn) refreshAnalyticsBtn.addEventListener("click", loadDashboard);

  // Export & Import buttons
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const exportExcelBtn = document.getElementById("exportExcelBtn");
  const exportJsonBtn = document.getElementById("exportJsonBtn");
  if (exportCsvBtn) exportCsvBtn.addEventListener("click", () => exportDataset("csv"));
  if (exportExcelBtn) exportExcelBtn.addEventListener("click", () => exportDataset("excel"));
  if (exportJsonBtn) exportJsonBtn.addEventListener("click", () => exportDataset("json"));

  const runImportBtn = document.getElementById("runImportBtn");
  if (runImportBtn) runImportBtn.addEventListener("click", runImport);

  // Modal close
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  const modalBackdrop = document.getElementById("hospitalModal");
  if (modalCloseBtn) modalCloseBtn.addEventListener("click", () => (modalBackdrop.style.display = "none"));
  if (modalBackdrop) {
    modalBackdrop.addEventListener("click", (e) => {
      if (e.target === modalBackdrop) modalBackdrop.style.display = "none";
    });
  }
}

function updateDistrictSelect(selectId, stateName) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML = '<option value="">All Districts</option>';
  const filtered = stateName
    ? geoMeta.districts.filter((d) => d.state_name === stateName)
    : geoMeta.districts;
  filtered.forEach((d) => {
    const opt = document.createElement("option");
    opt.value = d.name;
    opt.textContent = stateName ? `${d.name} (${d.hospital_count})` : `${d.name} · ${d.state_code} (${d.hospital_count})`;
    sel.appendChild(opt);
  });
  if (filtered.some((d) => d.name === current)) sel.value = current;
}

function populateFilterDropdowns() {
  updateDistrictSelect("dirDistrict", "");
  updateDistrictSelect("mapDistrict", "");
  updateDistrictSelect("disDistrict", document.getElementById("disState")?.value || "Telangana");

  const fill = (id, items, defaultLabel) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = `<option value="">${defaultLabel}</option>`;
    items.forEach((it) => {
      const opt = document.createElement("option");
      opt.value = it.name;
      opt.textContent = it.name;
      sel.appendChild(opt);
    });
  };
  fill("dirCategory", geoMeta.categories || [], "All Categories");
  fill("disCategory", geoMeta.categories || [], "All Categories");
  fill("dirSpecialty", geoMeta.specialties || [], "All Specialties");
  fill("dirDepartment", geoMeta.departments || [], "All Departments");
  fill("dirFacility", geoMeta.facilities || [], "All Facilities");
  initDiseaseFinder();
}

async function loadDirectory(page = 1) {
  dirCurrentPage = page;
  const sortNearest = document.getElementById("dirSortNearest")?.checked;
  const radiusKm = document.getElementById("dirRadius")?.value || "";
  if ((sortNearest || radiusKm) && (userLat === null || userLng === null)) {
    await ensureUserLocation(false);
  }

  const params = new URLSearchParams({
    page: String(page),
    limit: "24",
    state: document.getElementById("dirState")?.value || "",
    district: document.getElementById("dirDistrict")?.value || "",
    city: document.getElementById("dirCity")?.value || "",
    q: document.getElementById("dirQuery")?.value || "",
    category: document.getElementById("dirCategory")?.value || "",
    ownership: document.getElementById("dirOwnership")?.value || "",
    specialty: document.getElementById("dirSpecialty")?.value || "",
    department: document.getElementById("dirDepartment")?.value || "",
    facility: document.getElementById("dirFacility")?.value || "",
    verification_status: document.getElementById("dirVerification")?.value || "",
    emergency: document.getElementById("dirEmergencyOnly")?.checked ? "true" : "",
    excludeSubCentres: document.getElementById("dirExcludeSub")?.checked ? "true" : "",
    radiusKm,
  });

  if (userLat !== null && userLng !== null) {
    params.set("lat", String(userLat));
    params.set("lng", String(userLng));
    if (sortNearest) params.set("sortBy", "nearest");
  }

  const container = document.getElementById("dirCards");
  const badge = document.getElementById("dirTotalBadge");
  container.innerHTML = '<div class="empty-state">Loading hospitals…</div>';

  try {
    const res = await fetch(`/api/hospitals?${params.toString()}`, { credentials: "include" });
    if (!res.ok) throw new Error("Failed to load directory");
    const data = await res.json();
    badge.textContent = `${data.total.toLocaleString()} matching facilities` + (userLat !== null && sortNearest ? " · sorted nearest first" : "");

    if (!data.hospitals || data.hospitals.length === 0) {
      container.innerHTML = '<div class="empty-state">No hospitals matched your filters. Try broadening your selection.</div>';
      document.getElementById("dirPagination").innerHTML = "";
      return;
    }

    container.innerHTML = "";
    data.hospitals.forEach((h) => {
      const card = document.createElement("div");
      card.className = "hcard";
      const specs = (h.specialties || []).slice(0, 5).map((s) => `<span class="stag">${escapeHtml(s)}</span>`).join("");
      const facs = (h.facilities || []).slice(0, 3).map((f) => `<span class="badge">${escapeHtml(f)}</span>`).join("");
      const distBadge = h.distanceKm !== null && h.distanceKm !== undefined ? `<div class="hcard-dist">${h.distanceKm} km away</div>` : "";
      card.innerHTML = `
        <div class="hcard-top">
          <div>
            <div class="hcard-name">${escapeHtml(h.name)}</div>
            <div class="hcard-meta">${escapeHtml(h.district)}, ${escapeHtml(h.state)} · ${escapeHtml(h.ownership_type)}</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
            ${distBadge}
            ${verificationBadgeHtml(h.verification_status)}
          </div>
        </div>
        <div class="badges" style="margin-top:8px;">
          <span class="badge">${escapeHtml(h.category || h.facilityType || "Facility")}</span>
          <span class="badge ${h.emergency ? "on" : ""}">${h.emergency ? "24×7 Emergency" : "Emergency N/A"}</span>
          ${facs}
        </div>
        ${specs ? `<div class="specialty-tags">${specs}</div>` : ""}
        <div class="hcard-actions" style="margin-top:12px;">
          <button class="btn-secondary" style="padding:6px 12px;font-size:12.5px;" onclick="openHospitalModal('${h.id}')">View Details</button>
          <a class="primary" target="_blank" rel="noopener" href="${googleMapsSearchUrl(h)}">Get directions</a>
        </div>
      `;
      container.appendChild(card);
    });

    const pag = document.getElementById("dirPagination");
    pag.innerHTML = `
      <button class="btn-secondary" ${data.page <= 1 ? "disabled" : ""} onclick="loadDirectory(${data.page - 1})">← Previous</button>
      <span class="page-info">Page ${data.page} of ${Math.max(1, data.totalPages)}</span>
      <button class="btn-secondary" ${data.page >= data.totalPages ? "disabled" : ""} onclick="loadDirectory(${data.page + 1})">Next →</button>
    `;
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Error loading directory: ${escapeHtml(err.message)}</div>`;
  }
}

async function openHospitalModal(id) {
  const modal = document.getElementById("hospitalModal");
  const body = document.getElementById("modalBody");
  modal.style.display = "flex";
  body.innerHTML = "<p>Loading hospital profile…</p>";

  try {
    const res = await fetch(`/api/hospitals/${encodeURIComponent(id)}`, { credentials: "include" });
    if (!res.ok) throw new Error("Hospital not found");
    const { hospital: h } = await res.json();

    const verBadge = document.getElementById("modalVerBadge");
    verBadge.className = "ver-badge " + (h.verification_status === "Verified" ? "ver-verified" : h.verification_status === "Partially Verified" ? "ver-partial" : "ver-unverified");
    verBadge.textContent = h.verification_status;
    document.getElementById("modalTitle").textContent = h.name;
    document.getElementById("modalSub").textContent = `${h.category || h.facilityType || "Healthcare Facility"} · ${h.ownership_type} · ${h.district}, ${h.state}`;

    const valOrNull = (v) => (v !== null && v !== undefined && v !== "" ? escapeHtml(v) : '<span style="color:var(--ink-soft)">Not available</span>');

    body.innerHTML = `
      <div class="detail-grid">
        <div class="detail-item"><span class="lbl">State &amp; District</span><span class="val">${escapeHtml(h.state)} — ${escapeHtml(h.district)}</span></div>
        <div class="detail-item"><span class="lbl">City / Mandal</span><span class="val">${valOrNull([h.city_town, h.mandal].filter(Boolean).join(" / "))}</span></div>
        <div class="detail-item"><span class="lbl">Full Address</span><span class="val">${valOrNull(h.address)} ${h.pincode ? `(${escapeHtml(h.pincode)})` : ""}</span></div>
        <div class="detail-item"><span class="lbl">Phone &amp; Website</span><span class="val">${h.phone ? `<a href="tel:${escapeHtml(h.phone)}">${escapeHtml(h.phone)}</a>` : "Not available"}${h.website ? ` · <a href="${escapeHtml(h.website)}" target="_blank" rel="noopener">Official Website ↗</a>` : ""}</span></div>
        <div class="detail-item"><span class="lbl">Emergency / Trauma</span><span class="val">${h.emergency ? "24×7 Emergency" : "Unconfirmed"} · ${h.trauma ? "Trauma Ready" : "Standard"}</span></div>
        <div class="detail-item"><span class="lbl">Beds / ICU / Ambulance</span><span class="val">Beds: ${h.bed_capacity ?? "N/A"} · ICU: ${h.icu_available === null ? "N/A" : h.icu_available ? "Yes" : "No"} · Ambulance: ${h.ambulance_available === null ? "N/A" : h.ambulance_available ? "Yes" : "No"}</span></div>
        <div class="detail-item"><span class="lbl">Accreditation &amp; Reg ID</span><span class="val">${valOrNull(h.accreditation)} ${h.registration_id ? `(${escapeHtml(h.registration_id)})` : ""}</span></div>
        <div class="detail-item"><span class="lbl">Coordinates</span><span class="val">${h.lat && h.lng ? `${h.lat}, ${h.lng} (${h.coord_verified ? "Verified" : "Approximate"})` : "Unavailable"}</span></div>
        <div class="detail-item"><span class="lbl">Data Source</span><span class="val">${valOrNull(h.data_source)}</span></div>
        <div class="detail-item"><span class="lbl">Last Verified Date</span><span class="val">${valOrNull(h.last_verified_date)}</span></div>
      </div>
      ${h.specialties?.length ? `<div style="margin-bottom:12px;"><strong style="font-size:13px;">Specialties:</strong><div class="specialty-tags" style="margin-top:6px;">${h.specialties.map((s) => `<span class="stag">${escapeHtml(s)}</span>`).join("")}</div></div>` : ""}
      ${h.facilities?.length ? `<div style="margin-bottom:12px;"><strong style="font-size:13px;">Facilities:</strong><div class="badges" style="margin-top:6px;">${h.facilities.map((f) => `<span class="badge on">${escapeHtml(f)}</span>`).join("")}</div></div>` : ""}
      <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;">${h.lat && h.lng ? `<button class="btn-secondary" type="button" onclick="document.getElementById('hospitalModal').style.display='none'; showHospitalOnMap('${h.id}')">🗺️ Show on Map</button>` : ""}<a class="btn-primary" style="display:inline-block;text-decoration:none;" target="_blank" rel="noopener" href="${googleMapsSearchUrl(h)}">Search in Google Maps ↗</a></div>
    `;
  } catch (err) {
    body.innerHTML = `<p style="color:var(--emergency);">Error: ${escapeHtml(err.message)}</p>`;
  }
}

function initLeafletMap() {
  if (leafletMapInstance || typeof L === "undefined") {
    if (leafletMapInstance) setTimeout(() => leafletMapInstance.invalidateSize(), 150);
    return;
  }
  leafletMapInstance = L.map("leafletMap").setView([17.5, 79.0], 7);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(leafletMapInstance);
  leafletMarkersLayer = typeof L.markerClusterGroup === "function"
    ? L.markerClusterGroup({ chunkedLoading: true, maxClusterRadius: 45 }).addTo(leafletMapInstance)
    : L.layerGroup().addTo(leafletMapInstance);
}

async function showHospitalOnMap(hospitalId) {
  document.querySelectorAll(".nav-tab").forEach((t) => t.classList.remove("active"));
  document.querySelectorAll(".app-view").forEach((v) => (v.style.display = "none"));
  const mapTab = document.querySelector('.nav-tab[data-view="mapView"]');
  if (mapTab) mapTab.classList.add("active");
  const mapView = document.getElementById("mapView");
  if (mapView) mapView.style.display = "block";

  initLeafletMap();
  const badge = document.getElementById("mapCountBadge");
  badge.textContent = "Locating hospital on map…";

  try {
    const res = await fetch(`/api/hospitals/map?hospitalId=${encodeURIComponent(hospitalId)}`, { credentials: "include" });
    const data = await res.json();
    leafletMarkersLayer.clearLayers();
    const m = (data.markers || [])[0];
    if (!m) {
      badge.textContent = "This hospital has no verified coordinates.";
      return;
    }
    const marker = L.marker([m.lat, m.lng]);
    marker.bindPopup(`
      <div style="min-width:210px;font-family:'IBM Plex Sans',sans-serif;">
        <strong>${escapeHtml(m.name)}</strong><br>
        <span style="font-size:12px;color:#54655F;">${escapeHtml(m.address || m.city_town || m.district)}, ${escapeHtml(m.state)}</span><br>
        <span style="font-size:12px;">${escapeHtml(m.category)} · ${escapeHtml(m.ownership_type)}</span><br>
        <span style="font-size:11px;color:#1F6F63;">Geo: ${escapeHtml(m.geolocation_status || "Verified")} (${escapeHtml(m.location_accuracy || "Premises")})</span><br>
        <div style="margin-top:6px;">
          <button onclick="openHospitalModal('${m.id}')" style="background:#1F6F63;color:#fff;border:none;padding:4px 10px;border-radius:6px;cursor:pointer;font-size:12px;">View Details</button>
        </div>
      </div>
    `);
    leafletMarkersLayer.addLayer(marker);
    setTimeout(() => {
      leafletMapInstance.invalidateSize();
      leafletMapInstance.setView([m.lat, m.lng], 15);
      marker.openPopup();
    }, 150);
    badge.textContent = `Focused on ${m.name} (${m.geolocation_status || "Verified"})`;
  } catch (err) {
    badge.textContent = "Map error: " + err.message;
  }
}

async function loadMapMarkers() {
  if (!leafletMapInstance) return;
  const params = new URLSearchParams({
    state: document.getElementById("mapState")?.value || "",
    district: document.getElementById("mapDistrict")?.value || "",
    ownership: document.getElementById("mapOwnership")?.value || "",
    emergency: document.getElementById("mapEmergencyOnly")?.checked ? "true" : "",
    limit: "1500",
  });

  const badge = document.getElementById("mapCountBadge");
  badge.textContent = "Loading verified hospital markers…";

  try {
    const res = await fetch(`/api/hospitals/map?${params.toString()}`, { credentials: "include" });
    const data = await res.json();
    leafletMarkersLayer.clearLayers();

    const bounds = [];
    (data.markers || []).forEach((m) => {
      const color = m.emergency
        ? "#C6402E"
        : m.ownership_type === "Private"
        ? "#2F6FA8"
        : m.ownership_type === "Trust / Charitable"
        ? "#C8791E"
        : "#1F6F63";

      const marker = L.circleMarker([m.lat, m.lng], {
        radius: m.emergency ? 7 : 5,
        fillColor: color,
        color: "#ffffff",
        weight: 1.5,
        fillOpacity: 0.9,
      });

      const coordTag = `${m.geolocation_status || "Verified"} · ${m.location_accuracy || "Premises"}`;
      marker.bindPopup(`
        <div style="min-width:210px;font-family:'IBM Plex Sans',sans-serif;">
          <strong>${escapeHtml(m.name)}</strong><br>
          <span style="font-size:12px;color:#54655F;">${escapeHtml(m.address || m.city_town || m.district)}, ${escapeHtml(m.state)}</span><br>
          <span style="font-size:12px;">${escapeHtml(m.category)} · ${escapeHtml(m.ownership_type)}</span><br>
          <span style="font-size:11px;color:#1F6F63;">${escapeHtml(coordTag)}</span><br>
          <div style="margin-top:6px;">
            <button onclick="openHospitalModal('${m.id}')" style="background:#1F6F63;color:#fff;border:none;padding:4px 10px;border-radius:6px;cursor:pointer;font-size:12px;">View Details</button>
          </div>
        </div>
      `);
      leafletMarkersLayer.addLayer(marker);
      bounds.push([m.lat, m.lng]);
    });

    badge.textContent = `Showing ${data.count.toLocaleString()} verified hospital locations`;
    if (bounds.length > 0) {
      leafletMapInstance.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
    }
  } catch (err) {
    badge.textContent = "Map error: " + err.message;
  }
}

async function loadDashboard() {
  try {
    const res = await fetch("/api/hospitals/analytics", { credentials: "include" });
    if (!res.ok) throw new Error("Failed to load analytics");
    const data = await res.json();
    const s = data.summary;

    document.getElementById("kpiGrid").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Total Registered Facilities</div><div class="kpi-val">${s.total_facilities.toLocaleString()}</div><div class="kpi-sub">Operational (excl. sub-centres): ${s.operational_hospitals_excluding_subcentres.toLocaleString()}</div></div>
      <div class="kpi-card"><div class="kpi-label">Andhra Pradesh</div><div class="kpi-val">${s.ap_count.toLocaleString()}</div><div class="kpi-sub">${s.ap_districts_covered} / ${s.ap_districts_total} districts covered</div></div>
      <div class="kpi-card"><div class="kpi-label">Telangana</div><div class="kpi-val">${s.ts_count.toLocaleString()}</div><div class="kpi-sub">${s.ts_districts_covered} / ${s.ts_districts_total} districts covered</div></div>
      <div class="kpi-card"><div class="kpi-label">24×7 Emergency Ready</div><div class="kpi-val">${s.emergency_count.toLocaleString()}</div><div class="kpi-sub">Verified: ${s.verified_count.toLocaleString()} · Partial: ${s.partially_verified_count.toLocaleString()}</div></div>
    `;

    if (typeof Chart === "undefined") return;

    const renderChart = (key, canvasId, config) => {
      if (chartInstances[key]) chartInstances[key].destroy();
      const ctx = document.getElementById(canvasId)?.getContext("2d");
      if (ctx) chartInstances[key] = new Chart(ctx, config);
    };

    renderChart("topDistricts", "chartTopDistricts", {
      type: "bar",
      data: {
        labels: data.topDistricts.map((d) => `${d.district} (${d.state === "Andhra Pradesh" ? "AP" : "TS"})`),
        datasets: [{ label: "Facilities", data: data.topDistricts.map((d) => d.count), backgroundColor: "#1F6F63" }],
      },
      options: { indexAxis: "y", plugins: { legend: { display: false } } },
    });

    renderChart("ownership", "chartOwnership", {
      type: "doughnut",
      data: {
        labels: data.byOwnership.map((o) => o.label),
        datasets: [{ data: data.byOwnership.map((o) => o.count), backgroundColor: ["#1F6F63", "#2F6FA8", "#C8791E", "#9AA8A2"] }],
      },
    });

    renderChart("categories", "chartCategories", {
      type: "bar",
      data: {
        labels: data.byCategory.slice(0, 8).map((c) => c.label),
        datasets: [{ label: "Count", data: data.byCategory.slice(0, 8).map((c) => c.count), backgroundColor: "#2F6FA8" }],
      },
      options: { plugins: { legend: { display: false } } },
    });

    renderChart("verification", "chartVerification", {
      type: "doughnut",
      data: {
        labels: ["Verified", "Partially Verified", "Unverified"],
        datasets: [{ data: [s.verified_count, s.partially_verified_count, s.unverified_count], backgroundColor: ["#1F6F63", "#C8791E", "#9AA8A2"] }],
      },
    });

    renderChart("specialties", "chartSpecialties", {
      type: "bar",
      data: {
        labels: data.bySpecialty.slice(0, 10).map((sp) => sp.label),
        datasets: [{ label: "Hospitals", data: data.bySpecialty.slice(0, 10).map((sp) => sp.count), backgroundColor: "#0F3F38" }],
      },
      options: { indexAxis: "y", plugins: { legend: { display: false } } },
    });

    const m = data.missingData;
    renderChart("missing", "chartMissingData", {
      type: "bar",
      data: {
        labels: ["Missing Phone", "Missing Address", "Missing Bed Count", "Missing Coords"],
        datasets: [{ label: "Records Missing Field", data: [m.missing_phone, m.missing_address, m.missing_beds, m.missing_coords], backgroundColor: "#C6402E" }],
      },
      options: { plugins: { legend: { display: false } } },
    });
  } catch (err) {
    console.error("Dashboard load error:", err);
  }
}

function exportDataset(format) {
  const state = document.getElementById("exportState")?.value || "";
  const params = new URLSearchParams({ format });
  if (state) params.set("state", state);
  window.location.href = `/api/hospitals/export?${params.toString()}`;
}

async function runImport() {
  const fileInput = document.getElementById("importFile");
  const resultBox = document.getElementById("importResultBox");
  const file = fileInput?.files?.[0];
  if (!file) {
    alert("Please select a CSV or JSON file first.");
    return;
  }

  const text = await file.text();
  const format = file.name.toLowerCase().endsWith(".json") ? "json" : "csv";
  resultBox.style.display = "block";
  resultBox.innerHTML = "Validating and importing records…";

  try {
    const res = await fetch("/api/hospitals/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ filename: file.name, format, content: text }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Import failed");

    resultBox.innerHTML = `
      <strong>Import Completed:</strong><br>
      Total Rows: ${data.total_rows} · Inserted: <strong>${data.inserted_count}</strong> · Duplicates Skipped: <strong>${data.duplicate_count}</strong> · Errors: <strong>${data.error_count}</strong>
      ${data.errors?.length ? `<ul style="margin-top:8px;padding-left:18px;color:var(--emergency);">${data.errors.map((e) => `<li>Row ${e.row}: ${escapeHtml(e.error)}</li>`).join("")}</ul>` : ""}
    `;
    loadImportLogs();
  } catch (err) {
    resultBox.innerHTML = `<span style="color:var(--emergency);">Import Error: ${escapeHtml(err.message)}</span>`;
  }
}

async function loadImportLogs() {
  const wrap = document.getElementById("importLogsWrap");
  try {
    const res = await fetch("/api/hospitals/imports", { credentials: "include" });
    const data = await res.json();
    const logs = data.logs || [];
    if (logs.length === 0) {
      wrap.innerHTML = '<p style="color:var(--ink-soft);font-size:13.5px;">No import operations recorded yet.</p>';
      return;
    }
    wrap.innerHTML = `
      <table class="logs-table">
        <thead><tr><th>Date</th><th>Filename</th><th>Format</th><th>Total</th><th>Inserted</th><th>Duplicates</th><th>Errors</th><th>By</th></tr></thead>
        <tbody>
          ${logs.map((l) => `
            <tr>
              <td>${escapeHtml(l.imported_at.slice(0, 19).replace("T", " "))}</td>
              <td>${escapeHtml(l.filename)}</td>
              <td>${escapeHtml(l.format.toUpperCase())}</td>
              <td>${l.total_rows}</td>
              <td><strong>${l.inserted_count}</strong></td>
              <td>${l.duplicate_count}</td>
              <td>${l.error_count}</td>
              <td>${escapeHtml(l.imported_by || "—")}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `;
  } catch (err) {
    wrap.innerHTML = `<p style="color:var(--emergency);">Failed to load logs: ${escapeHtml(err.message)}</p>`;
  }
}

/* =========================================================
   DISEASE-BASED HOSPITAL RECOMMENDER UI
========================================================= */
let diseaseFinderInitialized = false;

async function initDiseaseFinder() {
  if (diseaseFinderInitialized) return;
  diseaseFinderInitialized = true;

  const disState = document.getElementById("disState");
  if (disState) {
    disState.addEventListener("change", () => {
      updateDistrictSelect("disDistrict", disState.value === "All" ? "" : disState.value);
    });
  }

  const disUseGpsBtn = document.getElementById("disUseGpsBtn");
  const disLocStatus = document.getElementById("disLocStatus");
  if (disUseGpsBtn) {
    disUseGpsBtn.addEventListener("click", async () => {
      const loc = await ensureUserLocation(true);
      if (loc && disLocStatus) {
        disLocStatus.textContent = `GPS active (${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)})`;
      } else if (disLocStatus) {
        disLocStatus.textContent = "GPS unavailable — please select a district or enter city/PIN.";
      }
    });
  }
  if (userLat !== null && disLocStatus) {
    disLocStatus.textContent = `GPS active (${userLat.toFixed(4)}, ${userLng.toFixed(4)})`;
  }

  const quickDiseases = [
    "Cancer", "Heart Disease", "Kidney Disease", "Stroke", "Brain Tumor",
    "Diabetes", "Lung Disease", "Bone Fracture", "Eye Disorders",
    "Liver Disease", "Skin Diseases", "Mental Health Disorders", "Blood Cancer"
  ];
  const chipsRow = document.getElementById("diseaseChipsRow");
  if (chipsRow) {
    quickDiseases.forEach((d) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = d;
      btn.onclick = () => {
        document.getElementById("diseaseQueryInput").value = d;
        runDiseaseSearch();
      };
      chipsRow.appendChild(btn);
    });
  }

  try {
    const res = await fetch("/api/recommend/diseases", { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      const dl = document.getElementById("diseaseSuggestions");
      if (dl) {
        (data.diseases || []).forEach((d) => {
          const opt = document.createElement("option");
          opt.value = d.name;
          dl.appendChild(opt);
        });
      }
    }
  } catch { /* non-fatal */ }

  const disSearchBtn = document.getElementById("diseaseSearchBtn");
  const disApplyBtn = document.getElementById("disApplyBtn");
  const disInput = document.getElementById("diseaseQueryInput");
  if (disSearchBtn) disSearchBtn.addEventListener("click", runDiseaseSearch);
  if (disApplyBtn) disApplyBtn.addEventListener("click", runDiseaseSearch);
  if (disInput) {
    disInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") runDiseaseSearch();
    });
  }
}

async function runDiseaseSearch() {
  const query = document.getElementById("diseaseQueryInput")?.value?.trim();
  const badge = document.getElementById("disResultBadge");
  const profileCard = document.getElementById("diseaseProfileCard");
  const noticeBox = document.getElementById("diseaseNoticeBox");
  const cardsEl = document.getElementById("diseaseCards");

  if (!query) {
    document.getElementById("diseaseQueryInput")?.focus();
    return;
  }

  const state = document.getElementById("disState")?.value || "Telangana";
  const district = document.getElementById("disDistrict")?.value || "";
  const locationQuery = document.getElementById("disLocationQuery")?.value?.trim() || "";
  const radiusKm = document.getElementById("disRadius")?.value || "";
  const ownership = document.getElementById("disOwnership")?.value || "";
  const category = document.getElementById("disCategory")?.value || "";

  // Only send GPS coordinates if user did NOT explicitly type a city/PIN or pick a district
  const useGps = !district && !locationQuery && userLat !== null && userLng !== null;

  cardsEl.innerHTML = '<div class="empty-state">Finding medically suitable hospitals…</div>';
  noticeBox.style.display = "none";
  profileCard.style.display = "none";

  try {
    const res = await fetch("/api/recommend/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        query,
        state,
        district,
        locationQuery,
        lat: useGps ? userLat : undefined,
        lng: useGps ? userLng : undefined,
        radiusKm,
        ownership,
        category,
      }),
    });
    const data = await res.json();

    if (data.status === "ambiguous" || data.status === "not_found" || data.status === "location_required" || data.status === "location_not_found") {
      badge.textContent = "Action required";
      noticeBox.style.display = "block";
      noticeBox.innerHTML = `<strong>${escapeHtml(data.message)}</strong>`;
      cardsEl.innerHTML = "";
      return;
    }

    if (data.disease) {
      const d = data.disease;
      const specsHtml = (d.specialties || [])
        .map((s) => `<span class="stag match">${escapeHtml(s.specialty_name)} (${escapeHtml(s.role_type)})</span>`)
        .join("");
      const treatsHtml = (d.treatments || [])
        .map((t) => `<span class="badge on">${escapeHtml(t.name)}</span>`)
        .join("");
      profileCard.style.display = "block";
      profileCard.className = "ai-card";
      profileCard.innerHTML = `
        <div class="ai-header">
          <div class="ai-title-row">
            <span class="ai-badge">🩺 ${escapeHtml(d.category)}</span>
            <span class="trauma-badge">${escapeHtml(d.care_level)}</span>
          </div>
          <h3>${escapeHtml(d.name)}</h3>
          <p class="ai-summary-text">${escapeHtml(d.description)}</p>
        </div>
        <div class="ai-symptoms-section">
          <span class="symptoms-label">Required Specialties:</span>
          <div class="specialty-tags" style="margin-bottom:10px;">${specsHtml}</div>
          <span class="symptoms-label">Required Treatment Capabilities:</span>
          <div class="badges">${treatsHtml}</div>
        </div>
      `;
    }

    if (data.fallbackNotice || data.message) {
      noticeBox.style.display = "block";
      noticeBox.innerHTML = `<strong>ℹ️ ${escapeHtml(data.fallbackNotice || data.message)}</strong>`;
    }

    const hospitals = data.hospitals || [];
    badge.textContent = `${hospitals.length} of ${data.totalMatches || 0} suitable hospitals · from ${data.location?.label || "your location"}`;

    if (hospitals.length === 0) {
      cardsEl.innerHTML = `<div class="empty-state">${escapeHtml(data.message || "No verified hospitals matched this disease and filter combination.")}</div>`;
      return;
    }

    cardsEl.innerHTML = "";
    hospitals.forEach((h) => {
      const card = document.createElement("div");
      card.className = "hcard";
      const matchedSpecs = (h.matchedPrimarySpecialties || [])
        .concat(h.matchedSecondarySpecialties || [])
        .map((s) => `<span class="stag match">${escapeHtml(s)}</span>`)
        .join("");
      const matchedTreats = (h.matchedTreatments || [])
        .map((t) => `<span class="badge on" style="background:var(--brand-tint);color:var(--brand-dark);border-color:#B7D8CA;">✓ ${escapeHtml(t)}</span>`)
        .join("");

      card.innerHTML = `
        <div class="hcard-top">
          <div>
            <div class="hcard-name">${escapeHtml(h.name)}</div>
            <div class="hcard-meta">${escapeHtml(h.district)}, ${escapeHtml(h.state)} · ${escapeHtml(h.category || "Hospital")} · ${escapeHtml(h.ownership_type)}</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
            <div class="hcard-dist">${h.distanceKm} km (straight-line)</div>
            ${verificationBadgeHtml(h.verification_status)}
          </div>
        </div>
        <p style="font-size:13px;color:var(--brand-dark);background:var(--bg);padding:8px 10px;border-radius:8px;margin:8px 0;">
          ${escapeHtml(h.recommendationReason)}
        </p>
        <div class="badges">${matchedTreats}</div>
        <div class="specialty-tags" style="margin-top:6px;">${matchedSpecs}</div>
        <div class="hcard-actions" style="margin-top:12px;">
          ${h.website ? `<a href="${escapeHtml(h.website)}" target="_blank" rel="noopener">Website ↗</a>` : ""}
          ${h.coord_verified ? `<button class="btn-secondary" style="padding:5px 11px;font-size:12px;" onclick="showHospitalOnMap('${h.id}')">🗺️ Map</button>` : ""}
          <button class="btn-secondary" style="padding:5px 11px;font-size:12px;" onclick="openHospitalModal('${h.id}')">Details</button>
          <a class="primary" target="_blank" rel="noopener" href="${googleMapsSearchUrl(h)}">Get directions</a>
        </div>
      `;
      cardsEl.appendChild(card);
    });
  } catch (err) {
    cardsEl.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

/* =========================================================
   ADMIN LOCATION VERIFICATION & AUDIT UI
========================================================= */
async function loadLocationAudit() {
  const sumEl = document.getElementById("locAuditSummary");
  const wrap = document.getElementById("locAuditTableWrap");
  if (!sumEl || !wrap) return;

  const status = document.getElementById("locAuditFilter")?.value || "";
  try {
    const res = await fetch(`/api/hospitals/locations/audit?status=${encodeURIComponent(status)}`, { credentials: "include" });
    const data = await res.json();
    const c = data.counts || {};
    sumEl.innerHTML = `
      <strong>Total:</strong> ${c.total ?? 0} ·
      <span style="color:#0F3F38;"><strong>Verified:</strong> ${c.verified ?? 0}</span> ·
      <span><strong>Partially Verified:</strong> ${c.partially_verified ?? 0}</span> ·
      <span style="color:#8A4F0B;"><strong>Unverified:</strong> ${c.unverified ?? 0}</span> ·
      <span style="color:var(--emergency);"><strong>Incorrect:</strong> ${c.incorrect ?? 0}</span> ·
      <span><strong>Missing:</strong> ${c.missing ?? 0}</span>
    `;

    const rows = data.flagged || [];
    if (rows.length === 0) {
      wrap.innerHTML = '<p style="color:var(--ink-soft);font-size:13px;">No flagged location records in this filter.</p>';
      return;
    }
    wrap.innerHTML = `
      <table class="logs-table">
        <thead><tr><th>ID</th><th>Hospital</th><th>District / State</th><th>Coords</th><th>Geo Status</th><th>Accuracy</th><th>Actions</th></tr></thead>
        <tbody>
          ${rows.map((r) => `
            <tr>
              <td><code>${escapeHtml(r.id)}</code></td>
              <td>${escapeHtml(r.name)}</td>
              <td>${escapeHtml(r.district)}, ${escapeHtml(r.state)}</td>
              <td>${r.lat != null && r.lng != null ? `${r.lat}, ${r.lng}` : "Missing"}</td>
              <td><strong>${escapeHtml(r.geolocation_status)}</strong></td>
              <td>${escapeHtml(r.location_accuracy || "—")}</td>
              <td style="white-space:nowrap;">
                <button class="btn-secondary" style="padding:3px 8px;font-size:11.5px;" onclick="geocodeSingleHospital('${r.id}')">🌐 Geocode</button>
                <button class="btn-secondary" style="padding:3px 8px;font-size:11.5px;" onclick="editHospitalCoords('${r.id}', ${r.lat ?? "null"}, ${r.lng ?? "null"})">✏️ Edit</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `;
  } catch (err) {
    sumEl.textContent = "Failed to load location audit: " + err.message;
  }
}

async function reAuditLocations() {
  const btn = document.getElementById("reAuditLocBtn");
  if (btn) btn.disabled = true;
  try {
    await fetch("/api/hospitals/locations/re-audit", { method: "POST", credentials: "include" });
    await loadLocationAudit();
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function geocodeSingleHospital(id) {
  try {
    const res = await fetch(`/api/hospitals/${encodeURIComponent(id)}/geocode`, {
      method: "POST",
      credentials: "include",
    });
    const data = await res.json();
    alert(data.updated ? `Geocoded! New coords: ${data.lat}, ${data.lng} (${data.location_source})` : (data.reason || data.error || "No verified match found."));
    loadLocationAudit();
  } catch (err) {
    alert("Geocode failed: " + err.message);
  }
}

async function editHospitalCoords(id, curLat, curLng) {
  const latStr = prompt("Enter verified Latitude:", curLat ?? "");
  if (latStr === null) return;
  const lngStr = prompt("Enter verified Longitude:", curLng ?? "");
  if (lngStr === null) return;
  const notes = prompt("Verification notes / source:", "Manual premise verification") || "";
  try {
    const res = await fetch(`/api/hospitals/${encodeURIComponent(id)}/location`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        lat: Number(latStr),
        lng: Number(lngStr),
        geolocation_status: "Verified",
        location_source: "Admin Manual Verification",
        notes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert("Validation Error: " + (data.error || "Invalid coordinates"));
      return;
    }
    alert(`Updated ${id} -> ${data.lat}, ${data.lng} (Verified)`);
    loadLocationAudit();
  } catch (err) {
    alert("Update failed: " + err.message);
  }
}

init();

