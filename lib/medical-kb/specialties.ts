/**
 * CarePulse — Validated Medical Specialty Registry & Disease-to-Doctor Mapping
 *
 * Provides stable, normalized specialty IDs, display titles, hospital department
 * mappings, and search aliases for matching real clinicians in CarePulse's
 * `doctors` table without ever relying on ad-hoc string guesses.
 */

export interface MedicalSpecialtyDef {
  id: string;
  /** Patient-facing specialist title, e.g. "Gastroenterologist" */
  title: string;
  /** CarePulse hospital department name */
  hospitalDepartment: string;
  /** Fallback CarePulse department if no specialist is registered locally */
  fallbackDepartment: string;
  /** Normalized aliases for matching `doctors.specialty` in PostgreSQL */
  doctorSpecialtyAliases: string[];
  description: string;
}

export const MEDICAL_SPECIALTIES: Record<string, MedicalSpecialtyDef> = {
  gastroenterology: {
    id: "gastroenterology",
    title: "Gastroenterologist",
    hospitalDepartment: "Gastroenterology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["gastroenterologist", "gastroenterology", "gi specialist", "digestive"],
    description: "Specializes in digestive tract, stomach, intestinal, liver, and pancreatic disorders.",
  },
  hepatology: {
    id: "hepatology",
    title: "Hepatologist / Gastroenterologist",
    hospitalDepartment: "Gastroenterology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["hepatologist", "gastroenterologist", "hepatobiliary"],
    description: "Specializes in liver, gallbladder, biliary tree, and hepatic diseases.",
  },
  neurology: {
    id: "neurology",
    title: "Neurologist",
    hospitalDepartment: "Neurology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["neurologist", "neurology", "headache", "movement disorders", "stroke"],
    description: "Specializes in brain, spinal cord, peripheral nerve, headache, and seizure disorders.",
  },
  neurosurgery: {
    id: "neurosurgery",
    title: "Neurosurgeon / Neuro-oncologist",
    hospitalDepartment: "Neurology",
    fallbackDepartment: "Neurology",
    doctorSpecialtyAliases: ["neurosurgeon", "neuro-oncologist", "neurologist", "neurosurgery"],
    description: "Specializes in surgical and oncological disorders of the brain and central nervous system.",
  },
  oncology: {
    id: "oncology",
    title: "Medical Oncologist",
    hospitalDepartment: "Oncology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["oncologist", "medical oncologist", "oncology", "cancer"],
    description: "Specializes in cancer diagnosis, staging, systemic therapy, and multidisciplinary oncology care.",
  },
  "surgical-oncology": {
    id: "surgical-oncology",
    title: "Surgical Oncologist / Breast Specialist",
    hospitalDepartment: "Oncology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["surgical oncologist", "breast surgeon", "oncologist", "oncology"],
    description: "Specializes in diagnostic biopsy and surgical management of solid tumors and breast masses.",
  },
  "gynecologic-oncology": {
    id: "gynecologic-oncology",
    title: "Gynecologic Oncologist",
    hospitalDepartment: "Gynecology",
    fallbackDepartment: "Gynecology",
    doctorSpecialtyAliases: ["gynecologic oncologist", "gynecologist", "oncologist"],
    description: "Specializes in cancers of the female reproductive system.",
  },
  pulmonology: {
    id: "pulmonology",
    title: "Pulmonologist",
    hospitalDepartment: "Pulmonology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["pulmonologist", "pulmonology", "respiratory", "chest physician"],
    description: "Specializes in asthma, COPD, pneumonia, tuberculosis, and lung diseases.",
  },
  cardiology: {
    id: "cardiology",
    title: "Cardiologist",
    hospitalDepartment: "Cardiology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["cardiologist", "interventional cardiologist", "cardiology", "electrophysiologist"],
    description: "Specializes in heart, coronary artery, rhythm, and vascular disorders.",
  },
  dermatology: {
    id: "dermatology",
    title: "Dermatologist",
    hospitalDepartment: "Dermatology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["dermatologist", "cosmetic dermatologist", "dermatology", "skin"],
    description: "Specializes in skin, hair, nail, allergic rash, and cutaneous lesion disorders.",
  },
  orthopedics: {
    id: "orthopedics",
    title: "Orthopedic Specialist",
    hospitalDepartment: "Orthopedics",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["orthopedic surgeon", "orthopedic", "sports medicine", "orthopedics"],
    description: "Specializes in bones, joints, fractures, spine, and musculoskeletal injuries.",
  },
  rheumatology: {
    id: "rheumatology",
    title: "Rheumatologist",
    hospitalDepartment: "Rheumatology",
    fallbackDepartment: "Orthopedics",
    doctorSpecialtyAliases: ["rheumatologist", "rheumatology", "autoimmune"],
    description: "Specializes in autoimmune and inflammatory joint/connective tissue disorders.",
  },
  endocrinology: {
    id: "endocrinology",
    title: "Endocrinologist",
    hospitalDepartment: "Endocrinology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["endocrinologist", "endocrinology", "diabetes", "thyroid"],
    description: "Specializes in diabetes, thyroid disorders, metabolism, and hormonal conditions.",
  },
  urology: {
    id: "urology",
    title: "Urologist",
    hospitalDepartment: "Urology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["urologist", "urology", "urologic"],
    description: "Specializes in kidney stones, urinary tract disorders, bladder, and prostate conditions.",
  },
  nephrology: {
    id: "nephrology",
    title: "Nephrologist",
    hospitalDepartment: "Nephrology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["nephrologist", "nephrology", "renal"],
    description: "Specializes in chronic kidney disease, acute kidney injury, and renal function.",
  },
  hematology: {
    id: "hematology",
    title: "Hematologist",
    hospitalDepartment: "Hematology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["hematologist", "hematology", "hemato-oncologist", "blood"],
    description: "Specializes in anemia, clotting disorders, leukemia, lymphoma, and myeloma.",
  },
  ophthalmology: {
    id: "ophthalmology",
    title: "Ophthalmologist",
    hospitalDepartment: "Ophthalmology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["ophthalmologist", "ophthalmology", "eye"],
    description: "Specializes in eye and vision disorders.",
  },
  ent: {
    id: "ent",
    title: "ENT Specialist",
    hospitalDepartment: "ENT",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["otolaryngologist", "ent", "ear nose throat"],
    description: "Specializes in ear, nose, sinus, and throat disorders.",
  },
  psychiatry: {
    id: "psychiatry",
    title: "Psychiatrist",
    hospitalDepartment: "Psychiatry",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["psychiatrist", "psychiatry", "mental health"],
    description: "Specializes in mood, anxiety, sleep, and behavioral health conditions.",
  },
  gynecology: {
    id: "gynecology",
    title: "Obstetrician / Gynecologist",
    hospitalDepartment: "Gynecology",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["gynecologist", "obstetrician", "gynecology", "ob/gyn"],
    description: "Specializes in women's reproductive health, menstrual disorders, and pregnancy care.",
  },
  pediatrics: {
    id: "pediatrics",
    title: "Pediatrician",
    hospitalDepartment: "Pediatrics",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["pediatrician", "neonatologist", "pediatrics"],
    description: "Specializes in infant, child, and adolescent health.",
  },
  "general-medicine": {
    id: "general-medicine",
    title: "General Physician",
    hospitalDepartment: "General Medicine",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["internal medicine", "family physician", "general physician", "general medicine"],
    description: "Provides primary medical evaluation, infectious disease care, and specialist referrals.",
  },
  "infectious-disease": {
    id: "infectious-disease",
    title: "Infectious Disease Specialist",
    hospitalDepartment: "General Medicine",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["infectious disease", "internal medicine", "general medicine"],
    description: "Specializes in complex bacterial, viral, parasitic, and vector-borne infections.",
  },
  dentistry: {
    id: "dentistry",
    title: "Dentist",
    hospitalDepartment: "Dental",
    fallbackDepartment: "General Medicine",
    doctorSpecialtyAliases: ["dentist", "dental", "oral surgeon"],
    description: "Specializes in teeth, gums, oral cavity, and jaw pain disorders.",
  },
  psychology: {
    id: "psychology",
    title: "Psychologist",
    hospitalDepartment: "Psychiatry",
    fallbackDepartment: "Psychiatry",
    doctorSpecialtyAliases: ["psychologist", "clinical psychologist", "psychiatrist", "psychiatry"],
    description: "Specializes in behavioral therapy, counseling, and psychological assessment.",
  },
  obstetrics: {
    id: "obstetrics",
    title: "Obstetrician",
    hospitalDepartment: "Gynecology",
    fallbackDepartment: "Gynecology",
    doctorSpecialtyAliases: ["obstetrician", "ob/gyn", "gynecologist"],
    description: "Specializes in pregnancy, prenatal care, and childbirth.",
  },
  emergency: {
    id: "emergency",
    title: "Emergency Medicine Specialist",
    hospitalDepartment: "Emergency Medicine",
    fallbackDepartment: "Emergency Center",
    doctorSpecialtyAliases: ["emergency", "emergency physician", "trauma", "critical care"],
    description: "Immediate emergency stabilization for life-threatening presentations.",
  },
};

export function getSpecialtyDef(specialtyId?: string): MedicalSpecialtyDef {
  if (specialtyId && MEDICAL_SPECIALTIES[specialtyId]) {
    return MEDICAL_SPECIALTIES[specialtyId];
  }
  return MEDICAL_SPECIALTIES["general-medicine"];
}
