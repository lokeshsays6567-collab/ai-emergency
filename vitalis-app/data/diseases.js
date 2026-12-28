/**
 * Structured Disease -> Specialty -> Treatment Mapping Ontology for AI-Emergeny.
 * Supports disease names, subtypes, medical terminology, common synonyms,
 * treatment requirements, and ambiguous query clarification.
 */

const SPECIALTY_ALIASES = {
  "orthopedics": "Orthopaedics",
  "orthopaedics": "Orthopaedics",
  "paediatrics": "Pediatrics",
  "pediatrics": "Pediatrics",
  "otolaryngology": "ENT",
  "ear nose throat": "ENT",
  "ent": "ENT",
  "gynaecology": "Obstetrics and Gynecology",
  "gynecology": "Obstetrics and Gynecology",
  "obstetrics and gynaecology": "Obstetrics and Gynecology",
  "eye": "Ophthalmology",
  "ophthalmology": "Ophthalmology",
  "cardiac": "Cardiology",
  "cardiac sciences": "Cardiology",
  "cardiac surgery": "Cardiothoracic Surgery",
  "neurosciences": "Neurology",
  "respiratory medicine": "Pulmonology",
  "diabetology": "Endocrinology",
  "dental oral maxillo facial surgery": "Oral and Maxillofacial Surgery",
  "dentist": "Dentistry",
  "skin": "Dermatology",
  "dermatovenereology": "Dermatology",
  "oncology": "Medical Oncology",
};

function normalizeSpecialty(s) {
  if (!s) return null;
  const clean = String(s).trim();
  return SPECIALTY_ALIASES[clean.toLowerCase()] || clean;
}

const DISEASES = [
  {
    name: "Cancer",
    slug: "cancer",
    category: "Oncology",
    description: "Malignant neoplasms requiring multidisciplinary oncology evaluation, chemotherapy, surgical resection, or radiation therapy.",
    care_level: "Tertiary Oncology Care",
    requires_emergency: false,
    synonyms: ["cancer", "carcinoma", "tumor", "tumour", "malignancy", "oncology", "chemotherapy", "radiotherapy", "radiation therapy", "breast cancer", "lung cancer", "oral cancer", "cervical cancer"],
    specialties: [
      { name: "Medical Oncology", role: "Primary", priority: 1 },
      { name: "Surgical Oncology", role: "Primary", priority: 2 },
      { name: "Radiation Oncology", role: "Primary", priority: 3 },
      { name: "Oncology", role: "Primary", priority: 4 },
    ],
    treatments: [
      { name: "Chemotherapy", category: "Oncology", essential: true },
      { name: "Surgical Oncology", category: "Oncology", essential: true },
      { name: "Radiotherapy", category: "Oncology", essential: false },
    ],
  },
  {
    name: "Blood Cancer",
    slug: "blood-cancer",
    category: "Hematology & Oncology",
    description: "Hematologic malignancies including leukemia, lymphoma, and multiple myeloma requiring specialized hematology and medical oncology.",
    care_level: "Tertiary Hematology / Oncology Care",
    requires_emergency: false,
    synonyms: ["blood cancer", "leukemia", "leukaemia", "lymphoma", "myeloma", "multiple myeloma", "hematologic malignancy"],
    specialties: [
      { name: "Hematology", role: "Primary", priority: 1 },
      { name: "Medical Oncology", role: "Primary", priority: 2 },
      { name: "Oncology", role: "Primary", priority: 3 },
    ],
    treatments: [
      { name: "Hematology & Bone Marrow Care", category: "Hematology", essential: true },
      { name: "Chemotherapy", category: "Oncology", essential: true },
    ],
  },
  {
    name: "Brain Tumor",
    slug: "brain-tumor",
    category: "Neuro-Oncology & Neurosurgery",
    description: "Intracranial tumors requiring neurosurgical resection, neuro-oncology, and stereotactic radiotherapy.",
    care_level: "Tertiary Neurosurgery & Neuro-Oncology",
    requires_emergency: false,
    synonyms: ["brain tumor", "brain tumour", "glioma", "meningioma", "intracranial tumor", "neuro-oncology", "neuro oncology", "brain mass"],
    specialties: [
      { name: "Neurosurgery", role: "Primary", priority: 1 },
      { name: "Neuro-Oncology", role: "Primary", priority: 2 },
      { name: "Radiation Oncology", role: "Secondary", priority: 3 },
      { name: "Neurology", role: "Secondary", priority: 4 },
    ],
    treatments: [
      { name: "Neurosurgery / Craniotomy", category: "Neurosurgery", essential: true },
      { name: "Radiotherapy", category: "Oncology", essential: false },
    ],
  },
  {
    name: "Heart Disease",
    slug: "heart-disease",
    category: "Cardiology",
    description: "Coronary artery disease, myocardial infarction, arrhythmias, and structural heart disease requiring interventional cardiology or cardiac surgery.",
    care_level: "Cardiac Specialty & Emergency Care",
    requires_emergency: true,
    synonyms: ["heart disease", "heart problem", "cardiac", "heart attack", "coronary artery disease", "chest pain", "angina", "arrhythmia", "heart failure", "valve disease", "angioplasty", "bypass surgery", "cardiology"],
    specialties: [
      { name: "Cardiology", role: "Primary", priority: 1 },
      { name: "Cardiothoracic Surgery", role: "Primary", priority: 2 },
      { name: "Cardiac Sciences", role: "Primary", priority: 3 },
    ],
    treatments: [
      { name: "Cardiac Catheterization (Cath Lab)", category: "Cardiology", essential: true },
      { name: "CABG / Heart Surgery", category: "Cardiothoracic", essential: false },
    ],
  },
  {
    name: "Kidney Disease",
    slug: "kidney-disease",
    category: "Nephrology & Urology",
    description: "Chronic kidney disease, acute renal failure, and glomerular disorders requiring nephrology management and renal replacement therapy.",
    care_level: "Renal Specialty Care",
    requires_emergency: false,
    synonyms: ["kidney disease", "kidney failure", "renal failure", "ckd", "chronic kidney disease", "nephritis", "kidney stone", "nephrology", "renal"],
    specialties: [
      { name: "Nephrology", role: "Primary", priority: 1 },
      { name: "Urology", role: "Secondary", priority: 2 },
    ],
    treatments: [
      { name: "Hemodialysis", category: "Nephrology", essential: true },
      { name: "Nephrology & Renal Care", category: "Nephrology", essential: true },
    ],
  },
  {
    name: "Dialysis Requirement",
    slug: "dialysis-requirement",
    category: "Nephrology",
    description: "End-stage renal disease or acute kidney injury requiring scheduled or emergency hemodialysis.",
    care_level: "Dialysis & Nephrology Unit",
    requires_emergency: false,
    synonyms: ["dialysis", "hemodialysis", "haemodialysis", "dialysis requirement", "peritoneal dialysis"],
    specialties: [
      { name: "Nephrology", role: "Primary", priority: 1 },
    ],
    treatments: [
      { name: "Hemodialysis", category: "Nephrology", essential: true },
    ],
  },
  {
    name: "Stroke",
    slug: "stroke",
    category: "Neurology & Critical Care",
    description: "Acute ischemic or hemorrhagic cerebrovascular accident requiring immediate CT/MRI, thrombolysis, and neuro-critical care.",
    care_level: "Emergency Stroke Center",
    requires_emergency: true,
    synonyms: ["stroke", "brain stroke", "paralysis", "cerebrovascular accident", "cva", "ischemic stroke", "hemorrhagic stroke", "tia"],
    specialties: [
      { name: "Neurology", role: "Primary", priority: 1 },
      { name: "Neurosurgery", role: "Secondary", priority: 2 },
      { name: "Critical Care", role: "Secondary", priority: 3 },
    ],
    treatments: [
      { name: "Stroke Thrombolysis & Neuro ICU", category: "Neurology", essential: true },
      { name: "Neurosurgery / Craniotomy", category: "Neurosurgery", essential: false },
    ],
  },
  {
    name: "Epilepsy",
    slug: "epilepsy",
    category: "Neurology",
    description: "Recurrent seizure disorders requiring neurology evaluation, EEG monitoring, and antiepileptic management.",
    care_level: "Neurology Care",
    requires_emergency: false,
    synonyms: ["epilepsy", "seizure", "seizures", "fits", "convulsions"],
    specialties: [
      { name: "Neurology", role: "Primary", priority: 1 },
    ],
    treatments: [
      { name: "Neurology & EEG Diagnostics", category: "Neurology", essential: true },
    ],
  },
  {
    name: "Diabetes",
    slug: "diabetes",
    category: "Endocrinology",
    description: "Type 1, Type 2, and complicated diabetes mellitus requiring endocrinology/diabetology management.",
    care_level: "Endocrine & Metabolic Care",
    requires_emergency: false,
    synonyms: ["diabetes", "diabetes mellitus", "high blood sugar", "diabetic foot", "insulin", "diabetology", "endocrinology"],
    specialties: [
      { name: "Endocrinology", role: "Primary", priority: 1 },
      { name: "Diabetology", role: "Primary", priority: 2 },
    ],
    treatments: [
      { name: "Endocrine & Diabetes Clinic", category: "Endocrinology", essential: true },
    ],
  },
  {
    name: "Thyroid Disorders",
    slug: "thyroid-disorders",
    category: "Endocrinology",
    description: "Hypothyroidism, hyperthyroidism, thyroid nodules, and endocrine tumors.",
    care_level: "Endocrine Specialty Care",
    requires_emergency: false,
    synonyms: ["thyroid", "thyroid disorder", "thyroid disorders", "hypothyroidism", "hyperthyroidism", "goitre", "goiter"],
    specialties: [
      { name: "Endocrinology", role: "Primary", priority: 1 },
      { name: "Endocrine Surgery", role: "Secondary", priority: 2 },
    ],
    treatments: [
      { name: "Endocrine & Diabetes Clinic", category: "Endocrinology", essential: true },
    ],
  },
  {
    name: "Liver Disease",
    slug: "liver-disease",
    category: "Hepatology & Gastroenterology",
    description: "Cirrhosis, viral hepatitis, fatty liver, portal hypertension, and liver failure requiring hepatology and GI care.",
    care_level: "Hepatology & GI Care",
    requires_emergency: false,
    synonyms: ["liver disease", "cirrhosis", "hepatitis", "jaundice", "liver failure", "fatty liver", "hepatology", "liver transplant"],
    specialties: [
      { name: "Hepatology", role: "Primary", priority: 1 },
      { name: "Gastroenterology", role: "Primary", priority: 2 },
      { name: "GI Surgery", role: "Secondary", priority: 3 },
    ],
    treatments: [
      { name: "Hepatology & Liver Care", category: "Gastroenterology", essential: true },
      { name: "Endoscopic GI", category: "Gastroenterology", essential: false },
    ],
  },
  {
    name: "Gastrointestinal Diseases",
    slug: "gastrointestinal-diseases",
    category: "Gastroenterology",
    description: "Peptic ulcer, IBD, pancreatitis, gallbladder disease, and GI bleeding.",
    care_level: "Gastroenterology & GI Surgery",
    requires_emergency: false,
    synonyms: ["gastrointestinal", "gastric", "stomach ulcer", "pancreatitis", "gallstones", "ibd", "gastroenterology", "endoscopy"],
    specialties: [
      { name: "Gastroenterology", role: "Primary", priority: 1 },
      { name: "GI Surgery", role: "Secondary", priority: 2 },
    ],
    treatments: [
      { name: "Endoscopic GI", category: "Gastroenterology", essential: true },
    ],
  },
  {
    name: "Lung Disease",
    slug: "lung-disease",
    category: "Pulmonology",
    description: "COPD, asthma, pneumonia, tuberculosis, interstitial lung disease, and respiratory failure.",
    care_level: "Pulmonary & Respiratory Care",
    requires_emergency: false,
    synonyms: ["lung disease", "asthma", "copd", "pneumonia", "tuberculosis", "tb", "respiratory", "pulmonology", "bronchitis", "shortness of breath"],
    specialties: [
      { name: "Pulmonology", role: "Primary", priority: 1 },
      { name: "Respiratory Medicine", role: "Primary", priority: 2 },
    ],
    treatments: [
      { name: "Pulmonary & Respiratory Care", category: "Pulmonology", essential: true },
    ],
  },
  {
    name: "Bone Fracture",
    slug: "bone-fracture",
    category: "Orthopaedics & Trauma",
    description: "Traumatic fractures, joint dislocations, and musculoskeletal injuries requiring orthopedic fixation and trauma surgery.",
    care_level: "Orthopaedic & Trauma Care",
    requires_emergency: true,
    synonyms: ["bone fracture", "fracture", "broken bone", "dislocation", "orthopedic", "orthopaedic", "joint replacement", "road accident"],
    specialties: [
      { name: "Orthopaedics", role: "Primary", priority: 1 },
      { name: "Trauma Care", role: "Secondary", priority: 2 },
    ],
    treatments: [
      { name: "Trauma & Fracture Fixation", category: "Orthopaedics", essential: true },
    ],
  },
  {
    name: "Spinal Disorders",
    slug: "spinal-disorders",
    category: "Orthopaedics & Neurosurgery",
    description: "Disc herniation, spinal stenosis, scoliosis, and spinal trauma.",
    care_level: "Spine Surgery & Neuro-Ortho",
    requires_emergency: false,
    synonyms: ["spinal disorder", "spinal disorders", "spine", "slip disc", "sciatica", "spine surgery", "spinal cord"],
    specialties: [
      { name: "Orthopaedics", role: "Primary", priority: 1 },
      { name: "Neurosurgery", role: "Primary", priority: 2 },
      { name: "Spine Surgery", role: "Primary", priority: 3 },
    ],
    treatments: [
      { name: "Trauma & Fracture Fixation", category: "Orthopaedics", essential: false },
      { name: "Neurosurgery / Craniotomy", category: "Neurosurgery", essential: false },
    ],
  },
  {
    name: "Eye Disorders",
    slug: "eye-disorders",
    category: "Ophthalmology",
    description: "Cataract, glaucoma, retinal detachment, corneal injury, and vision disorders.",
    care_level: "Ophthalmic Specialty Care",
    requires_emergency: false,
    synonyms: ["eye disease", "eye disorders", "cataract", "glaucoma", "retina", "vision loss", "cornea", "ophthalmology", "eye"],
    specialties: [
      { name: "Ophthalmology", role: "Primary", priority: 1 },
    ],
    treatments: [
      { name: "Ophthalmic / Retinal Surgery", category: "Ophthalmology", essential: true },
    ],
  },
  {
    name: "Skin Diseases",
    slug: "skin-diseases",
    category: "Dermatology",
    description: "Psoriasis, eczema, severe dermatitis, vitiligo, and cutaneous infections.",
    care_level: "Dermatology Specialty Care",
    requires_emergency: false,
    synonyms: ["skin disease", "skin diseases", "psoriasis", "eczema", "dermatitis", "vitiligo", "rash", "dermatology", "acne"],
    specialties: [
      { name: "Dermatology", role: "Primary", priority: 1 },
    ],
    treatments: [
      { name: "Dermatology & Phototherapy", category: "Dermatology", essential: true },
    ],
  },
  {
    name: "Mental Health Disorders",
    slug: "mental-health-disorders",
    category: "Psychiatry & Behavioral Health",
    description: "Depression, bipolar disorder, schizophrenia, anxiety disorders, and psychiatric emergencies.",
    care_level: "Psychiatric Specialty Care",
    requires_emergency: false,
    synonyms: ["mental health", "mental illness", "depression", "anxiety", "schizophrenia", "bipolar", "psychiatry", "psychiatric", "psychology"],
    specialties: [
      { name: "Psychiatry", role: "Primary", priority: 1 },
      { name: "Clinical Psychology", role: "Secondary", priority: 2 },
    ],
    treatments: [
      { name: "Psychiatric & Behavioral Care", category: "Psychiatry", essential: true },
    ],
  },
  {
    name: "Pregnancy Complications",
    slug: "pregnancy-complications",
    category: "Obstetrics & Gynecology",
    description: "High-risk pregnancy, preeclampsia, obstetric hemorrhage, and emergency C-section / maternal-fetal care.",
    care_level: "Maternal & Perinatal Care",
    requires_emergency: true,
    synonyms: ["pregnancy", "pregnancy complications", "maternity", "delivery", "preeclampsia", "obstetrics", "gynecology", "obg"],
    specialties: [
      { name: "Obstetrics and Gynecology", role: "Primary", priority: 1 },
      { name: "Fetal Medicine", role: "Secondary", priority: 2 },
    ],
    treatments: [
      { name: "Emergency Obstetric Care", category: "Obstetrics", essential: true },
    ],
  },
  {
    name: "Infertility",
    slug: "infertility",
    category: "Reproductive Medicine",
    description: "Male and female infertility evaluation, IVF, and assisted reproductive technology.",
    care_level: "Fertility & Reproductive Care",
    requires_emergency: false,
    synonyms: ["infertility", "fertility", "ivf", "reproductive medicine"],
    specialties: [
      { name: "Reproductive Medicine", role: "Primary", priority: 1 },
      { name: "Fertility", role: "Primary", priority: 2 },
      { name: "Obstetrics and Gynecology", role: "Secondary", priority: 3 },
    ],
    treatments: [
      { name: "Fertility & Reproductive Care", category: "Reproductive", essential: true },
    ],
  },
  {
    name: "Dental Disorders",
    slug: "dental-disorders",
    category: "Dentistry & Maxillofacial",
    description: "Dental caries, root canal, impacted teeth, jaw fractures, and oral/maxillofacial surgery.",
    care_level: "Dental & Maxillofacial Care",
    requires_emergency: false,
    synonyms: ["dental", "dental disorders", "toothache", "oral surgery", "maxillofacial", "dentistry"],
    specialties: [
      { name: "Dentistry", role: "Primary", priority: 1 },
      { name: "Oral and Maxillofacial Surgery", role: "Primary", priority: 2 },
    ],
    treatments: [
      { name: "Oral & Maxillofacial Surgery", category: "Dentistry", essential: true },
    ],
  },
  {
    name: "Blood Disorders",
    slug: "blood-disorders",
    category: "Hematology",
    description: "Thalassemia, sickle cell disease, hemophilia, and severe anemias.",
    care_level: "Hematology Specialty Care",
    requires_emergency: false,
    synonyms: ["blood disorder", "blood disorders", "thalassemia", "sickle cell", "hemophilia", "anemia", "hematology"],
    specialties: [
      { name: "Hematology", role: "Primary", priority: 1 },
    ],
    treatments: [
      { name: "Hematology & Bone Marrow Care", category: "Hematology", essential: true },
    ],
  },
  {
    name: "Burns",
    slug: "burns",
    category: "Burn Care & Plastic Surgery",
    description: "Thermal, chemical, and electrical burns requiring specialized burn unit care and reconstructive surgery.",
    care_level: "Burn Unit & Reconstructive Care",
    requires_emergency: true,
    synonyms: ["burn", "burns", "scald", "acid burn", "plastic surgery", "burn unit"],
    specialties: [
      { name: "Plastic Surgery", role: "Primary", priority: 1 },
      { name: "Burn Care", role: "Primary", priority: 2 },
      { name: "Emergency Medicine", role: "Secondary", priority: 3 },
    ],
    treatments: [
      { name: "Burn Care & Reconstructive Surgery", category: "Plastic Surgery", essential: true },
    ],
  },
  {
    name: "Ear, Nose and Throat Disorders",
    slug: "ent-disorders",
    category: "ENT",
    description: "Sinusitis, hearing loss, tonsillitis, vertigo, and head & neck ENT disorders.",
    care_level: "ENT Specialty Care",
    requires_emergency: false,
    synonyms: ["ent", "ear nose throat", "sinusitis", "hearing loss", "tonsillitis", "vertigo", "ear infection"],
    specialties: [
      { name: "ENT", role: "Primary", priority: 1 },
    ],
    treatments: [
      { name: "ENT Microsurgery", category: "ENT", essential: true },
    ],
  },
  {
    name: "Pediatric Diseases",
    slug: "pediatric-diseases",
    category: "Pediatrics & Neonatology",
    description: "Childhood illnesses, neonatal intensive care, and pediatric surgical conditions.",
    care_level: "Pediatric & Neonatal Care",
    requires_emergency: false,
    synonyms: ["pediatric", "pediatrics", "child fever", "neonatal", "newborn", "child illness", "nicu"],
    specialties: [
      { name: "Pediatrics", role: "Primary", priority: 1 },
      { name: "Neonatology", role: "Secondary", priority: 2 },
      { name: "Pediatric Surgery", role: "Secondary", priority: 3 },
    ],
    treatments: [
      { name: "NICU / PICU", category: "Pediatrics", essential: true },
    ],
  },
  {
    name: "Rheumatoid Arthritis",
    slug: "rheumatoid-arthritis",
    category: "Rheumatology",
    description: "Autoimmune inflammatory arthritis, lupus, and connective tissue disorders.",
    care_level: "Rheumatology Specialty Care",
    requires_emergency: false,
    synonyms: ["rheumatoid arthritis", "arthritis", "lupus", "joint pain", "autoimmune", "rheumatology"],
    specialties: [
      { name: "Rheumatology", role: "Primary", priority: 1 },
      { name: "Orthopaedics", role: "Secondary", priority: 2 },
    ],
    treatments: [
      { name: "Rheumatology Care", category: "Rheumatology", essential: true },
    ],
  },
];

const AMBIGUOUS_QUERIES = {
  "pain": "Please specify where the pain is located (e.g., 'chest pain', 'joint pain', 'toothache', or 'abdominal pain') so we can match the right specialist.",
  "fever": "Fever can have many causes. Please specify if it is for a child ('pediatric fever'), accompanied by breathing issues ('lung disease'), or jaundice ('liver disease').",
  "infection": "Please specify the affected area (e.g., 'ear infection', 'lung infection', 'skin infection', or 'kidney infection').",
  "problem": "Please specify the condition or organ system (e.g., 'heart problem', 'kidney problem', 'eye problem', or 'skin problem').",
  "swelling": "Please specify where the swelling is or the suspected condition (e.g., 'bone fracture', 'kidney disease', or 'joint pain').",
  "sick": "Please enter a specific disease, condition, or specialty (e.g., 'Cancer', 'Heart Disease', 'Kidney Disease', 'Diabetes').",
};

module.exports = {
  DISEASES,
  SPECIALTY_ALIASES,
  AMBIGUOUS_QUERIES,
  normalizeSpecialty,
};
