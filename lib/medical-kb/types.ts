/**
 * CarePulse — Medical Knowledge Base & Clinical Intelligence Types
 * 
 * Complies with WHO ICD-11 international terminology and MedlinePlus
 * clinical definitions for patient-centered differential decision support.
 */

export interface ICD11Reference {
  /** WHO ICD-11 classification code (e.g., "1D00", "2B60", "BA41") */
  code: string;
  /** Official WHO ICD-11 classification title */
  title: string;
  /** WHO ICD-11 Chapter */
  chapter: string;
  /** Direct link to WHO ICD-11 browser */
  uri?: string;
}

export interface MedicalSource {
  name: string;
  url: string;
  citation: string;
  license: string;
}

export type BodySystem =
  | "constitutional"
  | "head-neck"
  | "chest-cardiopulmonary"
  | "abdomen-gastrointestinal"
  | "pelvis-genitourinary"
  | "musculoskeletal"
  | "skin-integumentary"
  | "neurological"
  | "psychological";

export type DiseaseCategory =
  | "Oncology"
  | "Infectious Diseases"
  | "Cardiovascular"
  | "Neurology"
  | "Respiratory"
  | "Gastroenterology & Hepatology"
  | "Nephrology & Urology"
  | "Endocrine & Metabolic"
  | "Hematology"
  | "Autoimmune & Rheumatology"
  | "Dermatology"
  | "Musculoskeletal & Orthopedics"
  | "Mental Health"
  | "Reproductive & Women's Health"
  | "Ophthalmology & ENT"
  | "Genetic & Rare Diseases"
  | "Pediatrics";

export interface SymptomDefinition {
  id: string;
  standardMedicalName: string;
  patientFriendlyName: string;
  synonyms: string[];
  spellingVariations: string[];
  bodyLocation: BodySystem;
  category: string;
  isEmergencyIndicator: boolean;
  isCancerWarningSign?: boolean;
  clinicalSignificance: string;
  regexPattern: RegExp;
}

export interface DiseaseDefinition {
  id: string;
  name: string;
  alternativeNames?: string[];
  icd11: ICD11Reference;
  category: DiseaseCategory;
  /** Canonical ID in MEDICAL_SPECIALTIES (e.g. "gastroenterology", "neurology") */
  specialtyId: string;
  /** Optional alternative specialty IDs */
  alternativeSpecialtyIds?: string[];
  specialty: string;
  department: string;
  description: string;
  /** Hallmark or pathognomonic symptoms for this condition */
  coreSymptoms: string[];
  /** Secondary or commonly accompanying symptoms */
  associatedSymptoms: string[];
  /** Symptoms that make this condition less likely (distinguishing negatives) */
  lessLikelyIf?: string[];
  /** Cancer warning signs relevant to this neoplasm, if applicable */
  cancerWarningSigns?: string[];
  urgency: "emergency" | "urgent" | "routine";
  /** Evidence-based next clinical steps (labs, imaging, biopsy, consult) */
  nextSteps: string;
  /** Flag for malignancies requiring definitive tissue/imaging evaluation */
  requiresBiopsyOrImaging?: boolean;
  sources: MedicalSource[];
}

export interface MatchedDiseaseResult {
  disease: DiseaseDefinition;
  /** Calibrated evidence support label — never a fake diagnostic certainty */
  supportLevel: "Strong symptom match" | "Moderate symptom match" | "Limited symptom match";
  /** Combined ML + clinical overlap ranking score (0..100) for sorting only */
  matchScore: number;
  /** Calibrated ML probability from LogisticRegression (0..1), if available */
  calibratedMlProbability?: number;
  /** Human-readable explanation of why the symptom combination aligns with this condition */
  whyConsidered: string;
  matchedCoreSymptoms: string[];
  matchedAssociatedSymptoms: string[];
  /** Classic symptoms that the patient has NOT reported */
  missingClassicSymptoms: string[];
  /** Red-flag cancer signs present in input */
  activeCancerWarnings: string[];
  urgency: "emergency" | "urgent" | "routine";
  clinicalRecommendation: string;
  cancerSafetyDisclaimer?: string;
}

export interface EmergencyEvaluation {
  isEmergency: boolean;
  reasons: string[];
  actionPlan: string;
}

export interface DynamicFollowUpQuestion {
  id: string;
  question: string;
  reason: string;
  /** Symptom ID this question helps clarify if answered "Yes" */
  clarifiesSymptomId?: string;
}

export interface MultiSymptomDiagnosisReport {
  detectedLanguage: string;
  detectedLanguages: string[];
  normalizedText: string;
  fuzzyInterpretations: {
    originalPhrase: string;
    normalizedSymptomId: string;
    normalizedLabel: string;
    confidence: "high" | "uncertain";
  }[];
  uncertainInterpretations: {
    originalPhrase: string;
    normalizedSymptomId: string;
    normalizedLabel: string;
    confidence: "high" | "uncertain";
  }[];
  insufficientInformation: boolean;
  extractedSymptoms: {
    id: string;
    name: string;
    text: string;
    negated: boolean;
    status?: "present" | "absent" | "historical" | "possible";
    duration?: string;
    severity?: "mild" | "moderate" | "severe";
  }[];
  historicalSymptoms?: string[];
  possibleMentionedSymptoms?: string[];
  negatedSymptoms: string[];
  emergencyEvaluation: EmergencyEvaluation;
  cancerWarningFlagsDetected: {
    symptomId: string;
    warningName: string;
    advice: string;
  }[];
  possibleConditions: MatchedDiseaseResult[];
  followUpQuestions: DynamicFollowUpQuestion[];
  suggestedSpecialtyId: string;
  suggestedSpecialty: string;
  alternativeSpecialties: string[];
  suggestedDepartment: string;
  alternativeDepartments: string[];
  doctorRecommendation: {
    specialtyName: string;
    reasonForRecommendation: string;
    whyAppropriate: string;
    preferGeneralPhysicianFirst: boolean;
    consultationUrgency: "emergency" | "urgent" | "routine";
  };
  explanation: string;
  disclaimer: string;
  kbMetadata: {
    totalDiseases: number;
    totalSymptoms: number;
    icd11Standard: string;
    version: string;
    modelVersion?: string;
    sources: MedicalSource[];
  };
}
