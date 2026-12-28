/**
 * AI-Emergeny AI Triage & Injury/Symptom Detection Service
 *
 * Provides:
 * 1. Generative LLM analysis via Google Gemini API (when GEMINI_API_KEY is configured)
 * 2. High-precision built-in Clinical NLP & Ontology Rule Engine (zero-downtime offline fallback)
 */

const VALID_SPECIALTIES = [
  "Emergency Medicine",
  "Trauma Care",
  "Orthopaedics",
  "Neurology",
  "Neurosurgery",
  "Cardiology",
  "Cardiac Sciences",
  "Pulmonology",
  "General Surgery",
  "General Medicine",
  "Pediatrics",
  "Pediatric Surgery",
  "Critical Care",
  "Gastroenterology",
  "Nephrology",
  "Urology",
  "Ophthalmology",
  "ENT",
  "Obstetrics and Gynecology",
  "Infectious Diseases",
  "Dermatology"
];

/**
 * Main detection entry point
 * @param {string} description - Natural language text provided by the user
 * @returns {Promise<Object>} Unified triage analysis
 */
async function analyzeDescription(description) {
  const text = (description || "").trim();
  if (!text) {
    throw new Error("No description provided for AI analysis.");
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey && apiKey.trim().length > 5) {
    try {
      console.log("[AI Service] Attempting Gemini API analysis...");
      const geminiResult = await callGeminiApi(text, apiKey);
      if (geminiResult && geminiResult.detectedCondition) {
        return {
          ...geminiResult,
          source: "gemini",
        };
      }
    } catch (err) {
      console.warn("[AI Service] Gemini API call failed or timed out. Falling back to built-in Clinical NLP engine:", err.message);
    }
  }

  // Built-in offline clinical NLP engine
  console.log("[AI Service] Running built-in Clinical NLP & Medical Ontology engine...");
  const clinicalResult = analyzeWithClinicalNLP(text);
  return {
    ...clinicalResult,
    source: "clinical-nlp",
  };
}

/**
 * Calls Google Gemini REST API with structured response schema
 */
async function callGeminiApi(text, apiKey) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = `You are AI-Emergeny AI, an expert emergency medical triage system serving Telangana, India.
Analyze the following patient/incident description carefully and determine:
1. detectedCondition: A concise medical / traumatic condition title (e.g., "Suspected Right Forearm Fracture", "Acute Stroke Alert (FAST positive)", "Severe Arterial Laceration", "Chemical Eye Burn").
2. identifiedSymptoms: An array of specific symptoms, physical signs, or injuries detected in the text (e.g. ["Severe sharp pain", "Visible bone deformity", "Swelling", "Inability to move wrist"]).
3. urgency: One of: "Emergency" (immediate life/limb threat, stroke, heart attack, unconsciousness, severe hemorrhage, respiratory arrest), "Urgent" (fractures, deep cuts, dislocations, high fever with lethargy, burns), "Routine" (mild illness, minor scrapes, seasonal symptoms).
4. trauma: boolean (true if caused by physical impact, crash, fall, violence, cuts, fractures, burns, or physical trauma; false for medical/systemic conditions).
5. dept: Primary hospital department. Must be chosen from this list if possible: ${JSON.stringify(VALID_SPECIALTIES)}.
6. secondary: Secondary relevant specialty (e.g. "Emergency Medicine", "General Surgery", "Critical Care").
7. summary: 1-2 sentence clinical summary explaining what was detected and why this priority was assigned.
8. aidDo: Immediate, evidence-based first-aid action steps to perform right now.
9. aidDont: Things the person or bystander must strictly avoid doing to prevent worsening the injury.
10. escalate: Clear red-flag warning signs that mandate calling 108 / an ambulance immediately.

Patient Description:
"${text}"

Respond with ONLY valid JSON matching this schema:
{
  "detectedCondition": "string",
  "identifiedSymptoms": ["string"],
  "urgency": "Emergency" | "Urgent" | "Routine",
  "trauma": boolean,
  "dept": "string",
  "secondary": "string",
  "summary": "string",
  "aidDo": "string",
  "aidDont": "string",
  "escalate": "string"
}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    }),
    signal: AbortSignal.timeout(10000), // 10 second timeout
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API error HTTP ${response.status}: ${errorText}`);
  }

  const data = await response.json();
  const rawContent = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawContent) {
    throw new Error("Empty response from Gemini API");
  }

  const parsed = JSON.parse(rawContent);

  // Normalize fields
  const urgency = ["Emergency", "Urgent", "Routine"].includes(parsed.urgency)
    ? parsed.urgency
    : "Urgent";

  return {
    detectedCondition: parsed.detectedCondition || "Evaluated Medical Condition",
    identifiedSymptoms: Array.isArray(parsed.identifiedSymptoms) ? parsed.identifiedSymptoms : [],
    urgency,
    trauma: Boolean(parsed.trauma),
    dept: parsed.dept || "Emergency Medicine",
    secondary: parsed.secondary || "General Medicine",
    summary: parsed.summary || "Clinical assessment completed.",
    aidDo: parsed.aidDo || "Keep the patient still and monitored. Seek professional medical evaluation.",
    aidDont: parsed.aidDont || "Do not administer unprescribed medications or food without evaluation.",
    escalate: parsed.escalate || "Immediately call 108 if breathing is compromised, consciousness is lost, or condition worsens rapidly.",
  };
}

/**
 * Built-in Clinical NLP & Medical Ontology Classifier
 * Comprehensive rule-based triage system for offline and zero-config operation.
 */
function analyzeWithClinicalNLP(rawText) {
  const text = rawText.toLowerCase();
  const extractedSymptoms = [];

  const isTraumaIncident =
    text.includes("fell") ||
    text.includes("fall") ||
    text.includes("ladder") ||
    text.includes("fracture") ||
    text.includes("bone") ||
    text.includes("bent") ||
    text.includes("deform") ||
    text.includes("accident") ||
    text.includes("crash");

  // 1. STROKE / CEREBROVASCULAR (FAST signs)
  const hasStrokeSigns =
    (text.includes("stroke") && !text.includes("heat stroke")) ||
    text.includes("facial droop") ||
    text.includes("face drooping") ||
    text.includes("slurred speech") ||
    text.includes("speech is slurred") ||
    text.includes("speech is completely slurred") ||
    text.includes("slurring") ||
    text.includes("paralysis") ||
    (text.includes("droop") && (text.includes("face") || text.includes("mouth") || text.includes("eye"))) ||
    ((text.includes("face") || text.includes("mouth")) && (text.includes("crooked") || text.includes("asymmetry") || text.includes("numb"))) ||
    (!isTraumaIncident && (
      (text.includes("arm") && (text.includes("weak") || text.includes("limp") || text.includes("drift") || text.includes("cannot lift"))) ||
      (text.includes("one side") && (text.includes("body") || text.includes("weak") || text.includes("numb")))
    ));

  if (hasStrokeSigns) {
    if (text.includes("slur") || text.includes("speech")) extractedSymptoms.push("Slurred / impaired speech");
    if (text.includes("droop") || text.includes("face") || text.includes("crooked")) extractedSymptoms.push("Facial drooping / asymmetry");
    if (text.includes("arm") || text.includes("side") || text.includes("weak") || text.includes("limp")) extractedSymptoms.push("Unilateral limb weakness / numbness");
    if (extractedSymptoms.length === 0) extractedSymptoms.push("Sudden acute neurological deficit");

    return {
      detectedCondition: "Suspected Acute Stroke / Cerebrovascular Event (FAST Positive)",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: false,
      dept: "Neurology",
      secondary: "Emergency Medicine",
      summary: "Symptoms strongly point to acute brain ischemia or stroke. Time is brain: every minute matters for thrombolysis window.",
      aidDo: "Note the exact time symptoms began. Keep the patient safely seated or lying with head slightly elevated. Keep them calm and warm.",
      aidDont: "Do not give any food, water, or aspirin/medicines (swallowing may be paralyzed, or this could be a hemorrhagic bleed). Do not let them sleep.",
      escalate: "Immediately — call 108 for an emergency stroke-ready hospital transfer.",
    };
  }

  // 2. CARDIAC / HEART ATTACK
  if (
    text.includes("chest pain") ||
    text.includes("chest tight") ||
    text.includes("chest pressure") ||
    text.includes("heart attack") ||
    (text.includes("pain") && (text.includes("left arm") || text.includes("jaw")) && (text.includes("sweat") || text.includes("breath")))
  ) {
    if (text.includes("chest")) extractedSymptoms.push("Severe chest pain / pressure / tightness");
    if (text.includes("left arm") || text.includes("jaw")) extractedSymptoms.push("Radiating pain to left arm, neck, or jaw");
    if (text.includes("sweat") || text.includes("cold sweat")) extractedSymptoms.push("Profuse cold sweating (diaphoresis)");
    if (text.includes("short of breath") || text.includes("breath")) extractedSymptoms.push("Shortness of breath");
    if (extractedSymptoms.length === 0) extractedSymptoms.push("Cardiac distress symptoms");

    return {
      detectedCondition: "Suspected Acute Coronary Syndrome / Heart Attack",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: false,
      dept: "Cardiology",
      secondary: "Emergency Medicine",
      summary: "High-risk cardiac presentation with chest discomfort and associated autonomic symptoms requiring immediate ECG and emergency cardiology care.",
      aidDo: "Help the person sit down in a comfortable half-sitting position with knees bent. Loosen tight clothing around neck and waist. Keep them calm and still.",
      aidDont: "Do not let the person walk, climb stairs, or exert themselves. Do not leave them unattended.",
      escalate: "Call 108 immediately. If the person loses consciousness and stops normal breathing, begin chest compressions (CPR) immediately.",
    };
  }

  // 3. SEVERE RESPIRATORY DISTRESS / CHOKING / ASTHMA
  if (
    text.includes("choking") ||
    text.includes("suffocat") ||
    text.includes("can't breathe") ||
    text.includes("cannot breathe") ||
    text.includes("blue lips") ||
    text.includes("stridor") ||
    (text.includes("shortness of breath") && (text.includes("severe") || text.includes("gasping") || text.includes("wheez")))
  ) {
    if (text.includes("choking")) extractedSymptoms.push("Airway obstruction / choking");
    if (text.includes("wheez") || text.includes("asthma")) extractedSymptoms.push("Severe bronchospasm / audible wheezing");
    if (text.includes("blue")) extractedSymptoms.push("Cyanosis (bluish tint around lips or fingernails)");
    extractedSymptoms.push("Severe respiratory difficulty / dyspnea");

    const isChoking = text.includes("choking");

    return {
      detectedCondition: isChoking ? "Foreign Body Airway Obstruction (Choking)" : "Severe Respiratory Distress / Acute Bronchospasm",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: false,
      dept: "Pulmonology",
      secondary: "Emergency Medicine",
      summary: "Compromised oxygenation and severe respiratory distress requiring urgent oxygen therapy and airway management.",
      aidDo: isChoking
        ? "Perform Heimlich maneuver (abdominal thrusts) if the person cannot cough, breathe, or speak. Lean them forward and deliver 5 back blows between shoulder blades."
        : "Sit the person upright in a 'tripod' position (leaning slightly forward). Open windows for fresh air. Administer prescribed rescue inhaler if available.",
      aidDont: "Do not force them to lie flat. Do not give liquids or food. Never perform blind finger sweeps in the mouth.",
      escalate: "Immediately call 108 if lips turn blue, patient becomes drowsy, or breathing ceases.",
    };
  }

  // 4. SEVERE BLEEDING / ARTERIAL HEMORRHAGE / AMPUTATION
  if (
    text.includes("spurting") ||
    text.includes("severe bleeding") ||
    text.includes("heavy bleeding") ||
    text.includes("bleeding heavily") ||
    text.includes("gushing blood") ||
    text.includes("deep cut") ||
    text.includes("laceration") ||
    text.includes("stab") ||
    text.includes("amputat") ||
    text.includes("severed")
  ) {
    if (text.includes("spurting")) extractedSymptoms.push("Spurting arterial hemorrhage");
    else extractedSymptoms.push("Severe acute blood loss / deep wound");
    if (text.includes("cut") || text.includes("lacerat") || text.includes("stab")) extractedSymptoms.push("Deep penetrating wound or laceration");
    if (text.includes("faint") || text.includes("dizzy") || text.includes("pale")) extractedSymptoms.push("Signs of hypovolemic shock (dizziness / pallor)");

    return {
      detectedCondition: "Severe Acute Hemorrhage / Deep Tissue Laceration",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: true,
      dept: "Emergency Medicine",
      secondary: "General Surgery",
      summary: "Active high-volume or arterial bleeding poses immediate risk of circulatory collapse and hypovolemic shock.",
      aidDo: "Apply immediate, direct, firm pressure over the wound using a clean cloth or sterile gauze. Elevate the injured limb above heart level if no fracture is suspected. Keep pressing continuously without lifting.",
      aidDont: "Do not remove embedded objects (knife, glass) — stabilize them in place. Do not periodically lift the cloth to peek.",
      escalate: "Immediately call 108 if bleeding does not stop after 10 minutes of direct pressure, blood is spurting, or person feels cold and faint.",
    };
  }

  // 5. ROAD ACCIDENT / HIGH-ENERGY TRAUMA / VEHICLE COLLISION
  if (
    text.includes("road accident") ||
    text.includes("car accident") ||
    text.includes("bike accident") ||
    text.includes("motorcycle") ||
    text.includes("hit by a") ||
    text.includes("traffic accident") ||
    text.includes("collision") ||
    text.includes("crash")
  ) {
    extractedSymptoms.push("High-energy vehicular trauma impact");
    if (text.includes("bleed")) extractedSymptoms.push("External hemorrhage / trauma wounds");
    if (text.includes("head") || text.includes("helmet")) extractedSymptoms.push("Possible head / cervical spine trauma");
    if (text.includes("pain") || text.includes("fracture") || text.includes("broken")) extractedSymptoms.push("Musculoskeletal injury / fracture");

    return {
      detectedCondition: "High-Energy Motor Vehicle Collision / Poly-Trauma",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: true,
      dept: "Trauma Care",
      secondary: "Emergency Medicine",
      summary: "High-velocity road collision with potential multi-system trauma, internal injury, or spinal instability.",
      aidDo: "Ensure scene safety first. Keep the victim completely still on their back. Stabilize the head and neck in a neutral line to protect the spinal cord. Control visible bleeding with direct pressure. Keep them warm.",
      aidDont: "Do NOT move the person unless there is immediate danger of fire or explosion. Do NOT violently remove motorcycle helmets. Do not give water.",
      escalate: "Call 108 immediately for high-priority ambulance response with trauma-trained personnel.",
    };
  }

  // 6. HEAD TRAUMA / CONCUSSION / LOSS OF CONSCIOUSNESS
  if (
    text.includes("head injury") ||
    text.includes("hit on head") ||
    text.includes("head impact") ||
    text.includes("unconscious") ||
    text.includes("knocked out") ||
    text.includes("blacked out") ||
    text.includes("concussion") ||
    (text.includes("head") && (text.includes("vomit") || text.includes("dizzy") || text.includes("confus")))
  ) {
    if (text.includes("unconscious") || text.includes("knocked out")) extractedSymptoms.push("Loss of consciousness / altered mental state");
    if (text.includes("vomit")) extractedSymptoms.push("Post-traumatic vomiting (raised intracranial pressure)");
    if (text.includes("confus") || text.includes("disorient")) extractedSymptoms.push("Disorientation / memory loss");
    extractedSymptoms.push("Blunt head trauma / cranial impact");

    return {
      detectedCondition: "Acute Traumatic Brain Injury (TBI) / Severe Head Trauma",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: true,
      dept: "Neurosurgery",
      secondary: "Emergency Medicine",
      summary: "Head trauma with neurological warning signs carries acute risk of intracranial hemorrhage, skull fracture, or brain edema.",
      aidDo: "Keep the person lying flat and still with neck supported. If breathing normally but unconscious, place in recovery position (on their side) to keep airway open. Apply cold compress to localized swelling.",
      aidDont: "Do not leave them alone. Do not shake them or force them to stand. Do not administer pain relievers like aspirin or ibuprofen.",
      escalate: "Call 108 immediately if there is vomiting, seizures, fluid/blood from ears or nose, unequal pupils, or progressive drowsiness.",
    };
  }

  // 7. FRACTURES / DISLOCATIONS / ORTHOPEDIC INJURIES
  if (
    text.includes("fracture") ||
    text.includes("broken bone") ||
    text.includes("broken arm") ||
    text.includes("broken leg") ||
    text.includes("dislocat") ||
    text.includes("fell") ||
    text.includes("fall") ||
    text.includes("twisted") ||
    text.includes("sprain") ||
    text.includes("deform") ||
    text.includes("cannot move") ||
    text.includes("can't move") ||
    text.includes("cannot bear weight") ||
    text.includes("can't bear weight")
  ) {
    if (text.includes("deform") || text.includes("bent")) extractedSymptoms.push("Visible limb deformity / angulation");
    if (text.includes("swell") || text.includes("swollen")) extractedSymptoms.push("Rapid localized swelling & edema");
    if (text.includes("pain")) extractedSymptoms.push("Severe focal bone / joint tenderness");
    if (text.includes("cannot move") || text.includes("can't move") || text.includes("cannot bear weight")) extractedSymptoms.push("Loss of functional limb mobility");
    if (extractedSymptoms.length === 0) extractedSymptoms.push("Musculoskeletal trauma");

    const isOpen = text.includes("bone poking") || text.includes("bone stick") || text.includes("piercing") || text.includes("compound");

    return {
      detectedCondition: isOpen ? "Compound (Open) Fracture" : "Suspected Bone Fracture / Acute Joint Dislocation",
      identifiedSymptoms: extractedSymptoms,
      urgency: isOpen ? "Emergency" : "Urgent",
      trauma: true,
      dept: "Orthopaedics",
      secondary: "Emergency Medicine",
      summary: "Mechanical injury with acute structural bone or joint disruption requiring radiographic imaging, reduction, and orthopedic splinting.",
      aidDo: "Immobilize the limb in the exact position found using a splint, board, or sling. Support joints both above and below the injury. Apply an ice pack wrapped in cloth (not directly on skin) to reduce swelling.",
      aidDont: "Do not attempt to push the bone back or force the limb straight. Do not allow the patient to walk or put weight on the injured limb.",
      escalate: "Call 108 immediately if bone penetrates the skin (open fracture), the limb below the injury becomes pale, cold, or numb, or pain is uncontrollable.",
    };
  }

  // 8. SNAKE BITE / ANIMAL BITE / STINGS / VENOM
  if (
    text.includes("snake") ||
    text.includes("snakebite") ||
    text.includes("scorpion") ||
    text.includes("dog bite") ||
    text.includes("animal bite") ||
    text.includes("rabies") ||
    text.includes("bee sting")
  ) {
    if (text.includes("snake")) extractedSymptoms.push("Suspected venomous snake envenomation");
    if (text.includes("puncture") || text.includes("fang")) extractedSymptoms.push("Visible fang puncture marks");
    if (text.includes("swell")) extractedSymptoms.push("Rapid spreading local edema & discoloration");
    if (text.includes("dog") || text.includes("animal")) extractedSymptoms.push("Animal bite laceration (rabies & tetanus risk)");

    const isSnake = text.includes("snake");

    return {
      detectedCondition: isSnake ? "Acute Snakebite Envenomation" : "Animal Bite / Envenomation Injury",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: true,
      dept: "Emergency Medicine",
      secondary: "General Medicine",
      summary: isSnake
        ? "Potential cytotoxic, hemotoxic, or neurotoxic snakebite requiring immediate antivenom (ASV) protocol monitoring."
        : "Animal bite presenting acute infection, tetanus, and rabies transmission risks.",
      aidDo: isSnake
        ? "Keep the victim calm and still. Immobilize the bitten limb at or slightly below heart level with a splint. Note the appearance of the snake if safely observed."
        : "Wash animal bite wounds immediately and thoroughly with soap and running water for at least 15 minutes. Apply an antiseptic.",
      aidDont: isSnake
        ? "Do NOT apply a tight arterial tourniquet. Do NOT cut the wound, suck out venom, or apply electric shocks, ice, or herbal pastes."
        : "Do not suture open bite wounds without professional medical debridement.",
      escalate: "Immediately transport to an antivenom-equipped hospital or call 108. Watch for difficulty breathing, eyelid drooping, or bleeding.",
    };
  }

  // 9. BURNS / SCALDS / ELECTRICAL INJURY
  if (
    text.includes("burn") ||
    text.includes("scald") ||
    text.includes("blister") ||
    text.includes("hot oil") ||
    text.includes("boiling water") ||
    text.includes("boiling liquid") ||
    text.includes("electric shock") ||
    text.includes("chemical splash")
  ) {
    if (text.includes("blister")) extractedSymptoms.push("Blistering and epidermal detachment");
    if (text.includes("electric")) extractedSymptoms.push("Electrical current contact / shock");
    if (text.includes("chemical")) extractedSymptoms.push("Chemical corrosive exposure");
    extractedSymptoms.push("Thermal burn injury with tissue damage");

    const isSevere = text.includes("electric") || text.includes("chemical") || text.includes("large") || text.includes("face") || text.includes("chest");

    return {
      detectedCondition: text.includes("chemical") ? "Corrosive Chemical Burn" : text.includes("electric") ? "High-Voltage Electrical Injury" : "Thermal Burn / Scald Injury",
      identifiedSymptoms: extractedSymptoms,
      urgency: isSevere ? "Emergency" : "Urgent",
      trauma: true,
      dept: "Emergency Medicine",
      secondary: "General Surgery",
      summary: "Thermal or chemical damage to skin layers with risk of fluid loss, shock, and secondary infection.",
      aidDo: "Immediately cool the burn with clean, cool running tap water for at least 15–20 minutes. Gently remove loose rings or watches before swelling begins. Cover loosely with a clean, non-adherent sterile dressing or clean plastic wrap.",
      aidDont: "Do NOT apply ice, iced water, butter, toothpaste, turmeric, or oily ointments. Do NOT break blisters. Do NOT peel off clothes stuck to the burn.",
      escalate: "Call 108 if burns cover a large area, involve face, hands, joints, or genitals, or if caused by electricity or strong chemicals.",
    };
  }

  // 10. SEIZURES / CONVULSIONS
  if (
    text.includes("seizure") ||
    text.includes("convulsion") ||
    text.includes("fit") ||
    text.includes("shaking uncontrollably") ||
    text.includes("frothing") ||
    text.includes("epilepsy")
  ) {
    extractedSymptoms.push("Generalized tonic-clonic convulsions");
    if (text.includes("froth")) extractedSymptoms.push("Oral frothing / salivation");
    extractedSymptoms.push("Post-ictal loss of awareness");

    return {
      detectedCondition: "Acute Seizure Episode / Status Epilepticus Risk",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: false,
      dept: "Neurology",
      secondary: "Emergency Medicine",
      summary: "Abnormal cerebral electrical discharge presenting with active convulsions or post-ictal altered state.",
      aidDo: "Protect the person from injury: guide them safely to the floor and clear hard or sharp objects. Place a soft pad under their head. Loosen tight neckwear. Turn them onto their side once jerking stops.",
      aidDont: "Do NOT restrain their movements. Do NOT force any object, spoon, key, or finger into their mouth. Do not give liquids until fully alert.",
      escalate: "Call 108 immediately if the seizure lasts over 5 minutes, if a second seizure begins immediately, or if the person has difficulty breathing.",
    };
  }

  // 11. SEVERE ABDOMINAL PAIN / ACUTE ABDOMEN
  if (
    text.includes("abdominal pain") ||
    text.includes("stomach pain") ||
    text.includes("belly pain") ||
    text.includes("appendicitis") ||
    text.includes("vomiting blood") ||
    (text.includes("stomach") && text.includes("severe"))
  ) {
    if (text.includes("vomiting blood") || text.includes("blood in vomit")) extractedSymptoms.push("Hematemesis (vomiting blood)");
    if (text.includes("rigid") || text.includes("hard")) extractedSymptoms.push("Abdominal guarding / rigidity");
    extractedSymptoms.push("Severe acute abdominal pain");

    const isBleed = text.includes("vomiting blood");

    return {
      detectedCondition: isBleed ? "Acute Gastrointestinal Hemorrhage" : "Acute Abdomen (Suspected Appendicitis / Peritonitis)",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: false,
      dept: isBleed ? "Gastroenterology" : "General Surgery",
      secondary: "Emergency Medicine",
      summary: "Severe focal or generalized abdominal pain indicating potential peritoneal inflammation, visceral obstruction, or perforation.",
      aidDo: "Allow the patient to rest comfortably in a position of ease (such as lying with knees flexed). Keep them calm and still.",
      aidDont: "Do NOT give food, milk, or water (in case urgent emergency surgery is required). Do NOT give NSAID pain relievers or laxatives. Do NOT apply heating pads.",
      escalate: "Call 108 if the abdomen becomes board-like and hard, fever rises, pain is excruciating, or vomiting blood occurs.",
    };
  }

  // 12. PEDIATRIC EMERGENCIES (FEVER, LETHARGY, DEHYDRATION)
  if (
    text.includes("baby") ||
    text.includes("child") ||
    text.includes("infant") ||
    text.includes("toddler") ||
    text.includes("son") ||
    text.includes("daughter") ||
    text.includes("kid")
  ) {
    if (text.includes("fever")) extractedSymptoms.push("High pediatric pyrexia / fever");
    if (text.includes("letharg") || text.includes("unresponsive") || text.includes("drowsy")) extractedSymptoms.push("Pediatric lethargy / decreased responsiveness");
    if (text.includes("vomit") || text.includes("diarrhea")) extractedSymptoms.push("Gastroenteritis / acute dehydration signs");
    if (extractedSymptoms.length === 0) extractedSymptoms.push("Pediatric acute illness presentation");

    const isEmergency = text.includes("seizure") || text.includes("unresponsive") || text.includes("breath") || text.includes("blue");

    return {
      detectedCondition: "Acute Pediatric Illness / Febrile Evaluation",
      identifiedSymptoms: extractedSymptoms,
      urgency: isEmergency ? "Emergency" : "Urgent",
      trauma: false,
      dept: "Pediatrics",
      secondary: "Emergency Medicine",
      summary: "Pediatric patient displaying systemic symptoms requiring prompt clinical examination and vital sign stabilization.",
      aidDo: "Keep the child comfortable in light clothing in a well-ventilated room. Offer small, frequent sips of oral rehydration solution (ORS) if awake and not vomiting.",
      aidDont: "Do NOT use cold baths or alcohol rubs to lower fever (causes shivering and spikes core temperature). Do not administer adult medications or aspirin.",
      escalate: "Call 108 if the child has extreme lethargy, stiff neck, continuous crying, grunting breath, or sunken fontanelle/eyes.",
    };
  }

  // 13. OPHTHALMIC / EYE INJURY
  if (
    text.includes("eye") &&
    (text.includes("pain") || text.includes("chemical") || text.includes("cut") || text.includes("vision") || text.includes("blood"))
  ) {
    if (text.includes("chemical")) extractedSymptoms.push("Chemical ocular burn");
    if (text.includes("vision")) extractedSymptoms.push("Acute visual acuity impairment");
    extractedSymptoms.push("Ocular trauma / severe eye pain");

    return {
      detectedCondition: "Acute Ophthalmic Trauma / Chemical Eye Injury",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Urgent",
      trauma: true,
      dept: "Ophthalmology",
      secondary: "Emergency Medicine",
      summary: "Direct ocular injury or chemical exposure with potential threat to cornea and eyesight.",
      aidDo: text.includes("chemical")
        ? "Immediately flush the eye continuously with clean lukewarm tap water or saline for at least 15-20 minutes, holding eyelids open."
        : "Protect the eye with a rigid shield (e.g. bottom of a paper cup) taped over the eye socket without pressing on the eyeball.",
      aidDont: "Do NOT rub or touch the eye. Do NOT attempt to remove foreign objects embedded in the eyeball. Do NOT apply eye drops or ointments.",
      escalate: "Go immediately to an eye emergency center if vision is lost, pupil is irregular, or blood is visible in the iris.",
    };
  }

  // 14. POISONING / INGESTION
  if (
    text.includes("poison") ||
    text.includes("swallowed") ||
    text.includes("ingested") ||
    text.includes("pesticide") ||
    text.includes("overdose") ||
    text.includes("detergent")
  ) {
    extractedSymptoms.push("Toxic substance ingestion / chemical intoxication");
    if (text.includes("vomit")) extractedSymptoms.push("Induced nausea / vomiting");

    return {
      detectedCondition: "Toxic Ingestion / Acute Chemical Poisoning",
      identifiedSymptoms: extractedSymptoms,
      urgency: "Emergency",
      trauma: false,
      dept: "Emergency Medicine",
      secondary: "Critical Care",
      summary: "Exposure to toxic chemicals or pharmaceutical agents posing acute organ toxicity and respiratory depression.",
      aidDo: "Keep the container/label of the ingested substance to show medical teams. Keep patient calm and in recovery position if conscious.",
      aidDont: "Do NOT induce vomiting (corrosives will cause secondary burns to the esophagus). Do NOT give milk, oil, or activated charcoal unless directed by doctors.",
      escalate: "Call 108 immediately or rush to an emergency medicine center with ICU facilities.",
    };
  }

  // 15. GENERAL / MILD / ROUTINE FALLBACK
  const genericSymptoms = [];
  if (text.includes("fever")) genericSymptoms.push("Fever");
  if (text.includes("headache")) genericSymptoms.push("Headache");
  if (text.includes("cough")) genericSymptoms.push("Cough / throat irritation");
  if (text.includes("rash") || text.includes("itch")) genericSymptoms.push("Cutaneous rash / skin irritation");
  if (text.includes("pain")) genericSymptoms.push("Mild-to-moderate physical discomfort");
  if (genericSymptoms.length === 0) genericSymptoms.push("Non-specific systemic symptoms");

  return {
    detectedCondition: "General Health Symptom Evaluation",
    identifiedSymptoms: genericSymptoms,
    urgency: "Routine",
    trauma: false,
    dept: "General Medicine",
    secondary: "Emergency Medicine",
    summary: "Reported symptoms do not exhibit critical red flags; recommended for outpatient consultation at nearest clinic or general hospital.",
    aidDo: "Rest, ensure adequate hydration with clean water, and monitor temperature and symptoms periodically.",
    aidDont: "Do not self-medicate with unprescribed antibiotics or heavy analgesics.",
    escalate: "Seek emergency evaluation or call 108 if symptoms abruptly worsen, breathing becomes difficult, or confusion develops.",
  };
}

module.exports = {
  analyzeDescription,
  analyzeWithClinicalNLP,
  VALID_SPECIALTIES,
};
