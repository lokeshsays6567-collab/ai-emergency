/**
 * Maps medical departments/specialties to the required specialist doctor role.
 */
const DEPT_TO_DOCTOR = {
  "Cardiology": "Cardiologist",
  "Cardiac Sciences": "Cardiologist / Cardiothoracic Surgeon",
  "Orthopaedics": "Orthopaedic Surgeon (Orthopaedist)",
  "Neurology": "Neurologist",
  "Neurosurgery": "Neurosurgeon",
  "Emergency Medicine": "Emergency Medicine Physician",
  "Trauma Care": "Trauma & Emergency Surgeon",
  "Pulmonology": "Pulmonologist",
  "General Surgery": "General Surgeon",
  "General Medicine": "General Physician (Internal Medicine)",
  "Pediatrics": "Pediatrician",
  "Pediatric Surgery": "Pediatric Surgeon",
  "Critical Care": "Intensivist (Critical Care Specialist)",
  "Gastroenterology": "Gastroenterologist",
  "Nephrology": "Nephrologist",
  "Urology": "Urologist",
  "Ophthalmology": "Ophthalmologist (Eye Specialist)",
  "ENT": "ENT Specialist",
  "Obstetrics and Gynecology": "Obstetrician & Gynecologist (OB-GYN)",
  "Infectious Diseases": "Infectious Disease Specialist",
  "Dermatology": "Dermatologist",
};

function getDoctorForDept(dept) {
  if (!dept) return "Emergency / General Physician";
  return DEPT_TO_DOCTOR[dept] || `${dept} Specialist`;
}

module.exports = { DEPT_TO_DOCTOR, getDoctorForDept };
