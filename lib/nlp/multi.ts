/**
 * CarePulse — Comprehensive Multi-Symptom Diagnostic Intelligence System
 *
 * Orchestrates:
 * 1. Multilingual NLP + fuzzy spell-correction (`lib/medical-kb/multilingual.ts`)
 * 2. Trained Multi-Symptom ML Model (`ml/disease_model.json` via `lib/nlp/disease-model.ts`)
 * 3. WHO ICD-11 & MedlinePlus Clinical Knowledge Reranking (`lib/medical-kb/matcher.ts`)
 * 4. Emergency Priority Triage & Specialist Routing (`lib/nlp/symptoms.ts` + CarePulse DB)
 */
import { routeSymptoms } from "./symptoms";
import { getDiseaseModel, predictDiseaseProbabilities } from "./disease-model";
import { extractSymptoms, runSymptomIntelligence } from "../medical-kb";

export const ANALYSIS_VERSION = "carepulse-multilingual-ml-v5";

export interface ExtractedSymptom {
  id?: string;
  name: string;
  text: string;
  negated: boolean;
  duration?: string;
  severity?: "mild" | "moderate" | "severe";
}

export interface MatchedCondition {
  id: string;
  name: string;
  icd11Code?: string;
  category?: string;
  department: string;
  specialty?: string;
  urgency: "emergency" | "urgent" | "routine";
  supportLevel?: "Strong symptom match" | "Moderate symptom match" | "Limited symptom match";
  description: string;
  whyConsidered?: string;
  matchScore: number;
  calibratedMlProbability?: number;
  matchedSymptoms: string[];
  otherSymptoms: string[];
  missingClassicSymptoms?: string[];
  cancerWarningSigns?: string[];
  nextSteps: string;
  cancerSafetyDisclaimer?: string;
  requiresBiopsyOrImaging?: boolean;
  sources?: string[];
}

export interface FollowUpQuestion {
  id: string;
  question: string;
  reason: string;
  clarifiesSymptomId?: string;
}

export interface MultiSymptomAnalysis {
  detectedLanguage?: string;
  detectedLanguages?: string[];
  normalizedText?: string;
  uncertainInterpretations?: {
    originalPhrase: string;
    normalizedSymptomId: string;
    normalizedLabel: string;
    confidence: "high" | "uncertain";
  }[];
  insufficientInformation?: boolean;
  symptoms: ExtractedSymptom[];
  negated: string[];
  historical?: string[];
  possibleMentioned?: string[];
  duration?: string;
  severity?: ExtractedSymptom["severity"];
  urgency: "emergency" | "urgent" | "routine";
  urgencyReason: string;
  suggestedSpecialtyId?: string;
  suggestedSpecialty?: string;
  alternativeSpecialties?: string[];
  suggestedDepartment: string;
  alternativeDepartments: string[];
  doctorRecommendation?: {
    specialtyName: string;
    reasonForRecommendation: string;
    whyAppropriate: string;
    preferGeneralPhysicianFirst: boolean;
    consultationUrgency: "emergency" | "urgent" | "routine";
  };
  possibleConditions: MatchedCondition[];
  cancerWarningsDetected?: { symptomId: string; warningName: string; advice: string }[];
  followUpQuestions: FollowUpQuestion[];
  explanation: string;
  kbMetadata?: {
    totalDiseases: number;
    totalSymptoms: number;
    icd11Standard: string;
    version: string;
    modelVersion?: string;
  };
  version: string;
}

export function analyzeSymptoms(
  input: string,
  explicitSymptoms?: string[],
  negatedSymptomIds?: string[],
  patientContext?: { patientAge?: number; medicalHistory?: string[] }
): MultiSymptomAnalysis {
  const raw = (input || "").trim();

  // Pre-extract positive symptom IDs so we can query the trained ML model
  const preExtract = extractSymptoms(raw, explicitSymptoms);
  const negSet = new Set([...preExtract.negated, ...(negatedSymptomIds ?? [])]);
  const posIds = preExtract.extracted
    .filter((e) => !e.negated && !negSet.has(e.id))
    .map((e) => e.id);

  // Layer 4: Run trained LogisticRegression model (`ml/disease_model.json`)
  const modelArtifact = getDiseaseModel();
  const mlPredictions = predictDiseaseProbabilities(posIds);
  const mlProbMap: Record<string, number> = {};
  for (const p of mlPredictions) {
    mlProbMap[p.diseaseId] = p.probability;
  }

  // Run full 6-layer clinical intelligence pipeline
  const report = runSymptomIntelligence(raw, explicitSymptoms, {
    mlProbabilities: mlProbMap,
    modelVersion: modelArtifact?.version,
    negatedSymptomIds,
    patientAge: patientContext?.patientAge,
    medicalHistory: patientContext?.medicalHistory,
  });

  const symptoms: ExtractedSymptom[] = report.extractedSymptoms.map((e) => ({
    id: e.id,
    name: e.name,
    text: e.text,
    negated: e.negated,
    duration: e.duration,
    severity: e.severity,
  }));

  const positiveSymptoms = symptoms.filter((s) => !s.negated);
  const positiveNames = positiveSymptoms.map((s) => s.name);

  const allDurations = symptoms.map((s) => s.duration).filter(Boolean) as string[];
  const duration = allDurations[allDurations.length - 1];
  const severities = symptoms.map((s) => s.severity).filter(Boolean) as ExtractedSymptom["severity"][];
  const severity = severities.includes("severe") ? "severe" : severities.includes("moderate") ? "moderate" : severities[0];

  const possibleConditions: MatchedCondition[] = report.possibleConditions.map((res) => ({
    id: res.disease.id,
    name: res.disease.name,
    icd11Code: res.disease.icd11.code,
    category: res.disease.category,
    department: res.disease.department,
    specialty: res.disease.specialty,
    urgency: res.urgency,
    supportLevel: res.supportLevel,
    description: res.disease.description,
    whyConsidered: res.whyConsidered,
    matchScore: res.matchScore,
    calibratedMlProbability: res.calibratedMlProbability,
    matchedSymptoms: res.matchedCoreSymptoms.concat(res.matchedAssociatedSymptoms),
    otherSymptoms: res.disease.associatedSymptoms.slice(0, 4),
    missingClassicSymptoms: res.missingClassicSymptoms,
    cancerWarningSigns: res.activeCancerWarnings,
    nextSteps: res.clinicalRecommendation,
    cancerSafetyDisclaimer: res.cancerSafetyDisclaimer,
    requiresBiopsyOrImaging: res.disease.requiresBiopsyOrImaging,
    sources: res.disease.sources.map((s) => s.name),
  }));

  let urgency: MultiSymptomAnalysis["urgency"] = "routine";
  let urgencyReason = "No immediate emergency indicators found.";
  let suggestedDepartment = report.suggestedDepartment;

  if (report.emergencyEvaluation.isEmergency) {
    urgency = "emergency";
    urgencyReason = report.emergencyEvaluation.reasons.join(" ");
    suggestedDepartment = "Emergency Center";
  } else if (report.cancerWarningFlagsDetected.length > 0) {
    urgency = "urgent";
    urgencyReason = `Potential warning sign(s) detected: ${report.cancerWarningFlagsDetected.map((w) => w.warningName).join(", ")}. Prompt diagnostic evaluation is advised.`;
  } else if (
    possibleConditions.length > 0 &&
    possibleConditions[0].urgency === "urgent" &&
    (possibleConditions[0].matchScore >= 50 || positiveSymptoms.length >= 3)
  ) {
    urgency = "urgent";
    urgencyReason = `Symptom pattern aligns with ${possibleConditions[0].name}; prompt clinical evaluation is advised.`;
  }

  // Backup department router on normalized English text (skip if insufficient info)
  const routing = routeSymptoms(report.normalizedText || positiveNames.join(", ") || "checkup");
  if (
    !report.insufficientInformation &&
    suggestedDepartment === "General Medicine" &&
    routing.confidence > 0.45 &&
    routing.department !== "Emergency Center" &&
    routing.department !== "__EMERGENCY__" &&
    (possibleConditions.length === 0 || possibleConditions[0].matchScore < 40)
  ) {
    suggestedDepartment = routing.department;
  }

  const altSet = new Set<string>(report.alternativeDepartments);
  if (routing.alternatives) {
    for (const a of routing.alternatives) {
      if (a.department !== suggestedDepartment && a.department !== "Emergency Center" && a.department !== "__EMERGENCY__") {
        altSet.add(a.department);
      }
    }
  }
  const alternativeDepartments = Array.from(altSet).slice(0, 2);

  // Pediatric rule
  const CHILD_RE = /\b(child|children|kid|baby|infant|toddler|newborn|son|daughter|year old|years old|month old|baccha|magu)\b/i;
  if (urgency === "routine" && CHILD_RE.test(raw)) {
    if (suggestedDepartment !== "Pediatrics") {
      const pedIdx = alternativeDepartments.indexOf("Pediatrics");
      if (pedIdx >= 0) alternativeDepartments.splice(pedIdx, 1);
      alternativeDepartments.unshift(suggestedDepartment);
      suggestedDepartment = "Pediatrics";
    }
  }

  return {
    detectedLanguage: report.detectedLanguage,
    detectedLanguages: report.detectedLanguages,
    normalizedText: report.normalizedText,
    uncertainInterpretations: report.uncertainInterpretations,
    insufficientInformation: report.insufficientInformation,
    symptoms,
    negated: report.negatedSymptoms,
    historical: report.historicalSymptoms,
    possibleMentioned: report.possibleMentionedSymptoms,
    duration,
    severity,
    urgency,
    urgencyReason,
    suggestedSpecialtyId: report.suggestedSpecialtyId,
    suggestedSpecialty: report.suggestedSpecialty,
    alternativeSpecialties: report.alternativeSpecialties,
    suggestedDepartment,
    alternativeDepartments,
    doctorRecommendation: report.doctorRecommendation,
    possibleConditions,
    cancerWarningsDetected: report.cancerWarningFlagsDetected,
    followUpQuestions: report.followUpQuestions,
    explanation: report.explanation,
    kbMetadata: {
      totalDiseases: report.kbMetadata.totalDiseases,
      totalSymptoms: report.kbMetadata.totalSymptoms,
      icd11Standard: report.kbMetadata.icd11Standard,
      version: report.kbMetadata.version,
      modelVersion: report.kbMetadata.modelVersion,
    },
    version: ANALYSIS_VERSION,
  };
}

export const ANALYSIS_DISCLAIMER =
  "This preliminary assessment is AI-assisted clinical decision support grounded in WHO ICD-11 terminology and MedlinePlus references. It is NOT a confirmed medical diagnosis and cannot rule out an emergency. A qualified clinician must conduct an in-person examination to confirm any diagnosis.";
