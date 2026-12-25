/**
 * CarePulse — Clinical Intelligence & Differential Matching Engine
 *
 * Hybrid 6-Layer Pipeline:
 * - Layer 1: Multilingual detection, transliteration & fuzzy spell-correction
 * - Layer 2: Clinical symptom, negation, duration & severity extraction
 * - Layer 3: WHO ICD-11 & MedlinePlus medical knowledge retrieval
 * - Layer 4: Calibrated ML probability fusion + clinical reranking
 * - Layer 5: Priority emergency triage & insufficient-information safety
 * - Layer 6: Differential-aware specialty & doctor routing
 */
import { GLOBAL_SYMPTOMS } from "./symptoms";
import { GLOBAL_DISEASES } from "./diseases";
import { KB_METADATA, MEDICAL_SOURCES } from "./sources";
import { getSpecialtyDef } from "./specialties";
import { normalizeMultilingualInput } from "./multilingual";
import {
  MatchedDiseaseResult,
  EmergencyEvaluation,
  DynamicFollowUpQuestion,
  MultiSymptomDiagnosisReport,
} from "./types";

const SYMPTOM_BY_ID = new Map(GLOBAL_SYMPTOMS.map((s) => [s.id, s]));

const NEGATION_CUES = /\b(no|not|without|denies?|never|n't|don'?t have|do not have|does not have|no signs? of|free of|absent)\b/i;
const HISTORICAL_CUES = /\b(previously|used to have|last\s+(month|year|week)|months?\s+ago|years?\s+ago|in the past|resolved|earlier in life)\b/i;
const POSSIBLE_CUES = /\b(maybe|might have|could it be|worried about|afraid (i|of)|wondering if|possibility of|suspected)\b/i;
const CLAUSE_SPLIT = /[,;.!\n]|\band\b|\balong with\b|\bwith\b|\bbut\b|\balso\b|\bas well as\b|\bplus\b|-{2,}/i;
const DURATION_RE = /\b(since|for|from)\s+(this\s+)?(morning|evening|afternoon|night|yesterday|today|a few hours|few hours|two days|three days|four days|five days|\d+\s*(day|days|week|weeks|month|months|hour|hours)\b[^,;.]*?)/i;
const SEVERITY_WORDS: [RegExp, "mild" | "moderate" | "severe"][] = [
  [/unbearable|excruciating|worst|severe|intense|10\/10|9\/10|8\/10/, "severe"],
  [/moderate|bothersome|7\/10|6\/10|5\/10|quite/, "moderate"],
  [/mild|slight|a little|manageable|2\/10|1\/10|3\/10|4\/10/, "mild"],
];

interface EmergencyRule {
  symptomIds: string[];
  minHits: number;
  reason: string;
}

const EMERGENCY_RULES: EmergencyRule[] = [
  {
    symptomIds: ["chest-pain", "chest-pain-radiating"],
    minHits: 1,
    reason: "Acute retrosternal chest discomfort or pain radiating to arm/jaw is a high-risk sign of acute myocardial infarction.",
  },
  {
    symptomIds: ["chest-pain", "shortness-of-breath"],
    minHits: 2,
    reason: "Chest discomfort with dyspnea suggests acute cardiopulmonary compromise (acute coronary syndrome or pulmonary embolism).",
  },
  {
    symptomIds: ["face-drooping"],
    minHits: 1,
    reason: "Acute facial drooping is a critical stroke warning sign requiring immediate emergency intervention.",
  },
  {
    symptomIds: ["slurred-speech"],
    minHits: 1,
    reason: "Sudden slurring of speech or dysarthria is a primary neurological stroke indicator.",
  },
  {
    symptomIds: ["one-sided-weakness"],
    minHits: 1,
    reason: "Sudden weakness or numbness on one side of the body represents an acute stroke emergency.",
  },
  {
    symptomIds: ["loss-of-consciousness"],
    minHits: 1,
    reason: "Loss of consciousness / syncope requires immediate emergency stabilization and cardiac/neurological assessment.",
  },
  {
    symptomIds: ["seizure"],
    minHits: 1,
    reason: "Active or recurrent seizures require emergent evaluation to ensure airway protection and terminate seizure activity.",
  },
  {
    symptomIds: ["shortness-of-breath"],
    minHits: 1,
    reason: "Acute breathing difficulty or respiratory distress requires urgent emergency triage to maintain airway and oxygenation.",
  },
  {
    symptomIds: ["rlq-abdominal-pain"],
    minHits: 1,
    reason: "Localized right lower quadrant abdominal pain strongly suggests acute appendicitis requiring urgent surgical evaluation.",
  },
  {
    symptomIds: ["coughing-blood"],
    minHits: 1,
    reason: "Hemoptysis (coughing up blood) warrants immediate clinical investigation to rule out pulmonary embolism or active hemorrhage.",
  },
  {
    symptomIds: ["blood-in-stool"],
    minHits: 1,
    reason: "Active gastrointestinal bleeding (blood in stool or black tarry stools) requires urgent clinical assessment.",
  },
];

export function extractSymptoms(
  transcript: string,
  explicitChips?: string[]
): {
  extracted: {
    id: string;
    name: string;
    text: string;
    negated: boolean;
    status?: "present" | "absent" | "historical" | "possible";
    duration?: string;
    severity?: "mild" | "moderate" | "severe";
  }[];
  negated: string[];
  historical: string[];
  possible: string[];
  multilingual: ReturnType<typeof normalizeMultilingualInput>;
} {
  const multilingual = normalizeMultilingualInput(transcript || "");
  const extracted: {
    id: string;
    name: string;
    text: string;
    negated: boolean;
    status?: "present" | "absent" | "historical" | "possible";
    duration?: string;
    severity?: "mild" | "moderate" | "severe";
  }[] = [];
  const negated: string[] = [];
  const historical: string[] = [];
  const possible: string[] = [];

  const raw = multilingual.normalizedEnglishText;
  const sentences = raw.split(/[.!?;\n]+/).map((s) => s.trim()).filter(Boolean);
  const clauses: string[] = [];
  for (const sentence of sentences) {
    for (const part of sentence.split(CLAUSE_SPLIT)) {
      const t = part.trim().toLowerCase();
      if (t && t.length >= 2) clauses.push(t);
    }
  }

  for (const clause of clauses) {
    const isNeg = NEGATION_CUES.test(clause);
    const isHist = !isNeg && HISTORICAL_CUES.test(clause);
    const isPoss = !isNeg && !isHist && POSSIBLE_CUES.test(clause);
    const durationMatch = clause.match(DURATION_RE);
    const severityMatch = SEVERITY_WORDS.find(([re]) => re.test(clause));

    for (const sym of GLOBAL_SYMPTOMS) {
      if (sym.regexPattern.test(clause)) {
        if (isNeg) {
          if (!negated.includes(sym.id)) negated.push(sym.id);
        } else if (isHist) {
          if (!historical.includes(sym.id)) historical.push(sym.id);
        } else if (isPoss) {
          if (!possible.includes(sym.id)) possible.push(sym.id);
        } else {
          if (!extracted.some((e) => e.id === sym.id)) {
            extracted.push({
              id: sym.id,
              name: sym.patientFriendlyName,
              text: clause,
              negated: false,
              status: "present",
              duration: durationMatch ? durationMatch[0].trim() : undefined,
              severity: severityMatch ? severityMatch[1] : undefined,
            });
          }
        }
      }
    }
  }

  if (Array.isArray(explicitChips)) {
    for (const chip of explicitChips) {
      const trimmed = chip.trim().toLowerCase();
      for (const sym of GLOBAL_SYMPTOMS) {
        const matchesName =
          sym.id === trimmed ||
          sym.patientFriendlyName.toLowerCase().includes(trimmed) ||
          trimmed.includes(sym.patientFriendlyName.toLowerCase()) ||
          sym.standardMedicalName.toLowerCase().includes(trimmed) ||
          sym.synonyms.some((syn) => syn.toLowerCase() === trimmed || trimmed.includes(syn.toLowerCase()));

        if (matchesName || sym.regexPattern.test(trimmed)) {
          if (!extracted.some((e) => e.id === sym.id) && !negated.includes(sym.id)) {
            extracted.push({
              id: sym.id,
              name: sym.patientFriendlyName,
              text: chip,
              negated: false,
            });
          }
          break;
        }
      }
    }
  }

  return { extracted, negated, historical, possible, multilingual };
}

export function evaluateEmergencyTriage(positiveSymptomIds: string[]): EmergencyEvaluation {
  const positiveSet = new Set(positiveSymptomIds);
  const reasons: string[] = [];

  for (const rule of EMERGENCY_RULES) {
    const hits = rule.symptomIds.filter((id) => positiveSet.has(id)).length;
    if (hits >= rule.minHits) {
      reasons.push(rule.reason);
    }
  }

  const isEmergency = reasons.length > 0;
  return {
    isEmergency,
    reasons,
    actionPlan: isEmergency
      ? "CRITICAL WARNING: Call 112 (Emergency Services) immediately or proceed to the nearest Emergency Center. Do not wait for a routine appointment."
      : "No acute emergency indicators identified. Note that this tool cannot rule out an emergency; seek immediate care if symptoms worsen.",
  };
}

export function detectCancerWarningFlags(positiveSymptomIds: string[]): {
  symptomId: string;
  warningName: string;
  advice: string;
}[] {
  const flags: { symptomId: string; warningName: string; advice: string }[] = [];
  const positiveSet = new Set(positiveSymptomIds);

  for (const sym of GLOBAL_SYMPTOMS) {
    if (sym.isCancerWarningSign && positiveSet.has(sym.id)) {
      flags.push({
        symptomId: sym.id,
        warningName: sym.patientFriendlyName,
        advice:
          "This is a clinically recognized warning sign that warrants comprehensive examination, diagnostic imaging, and tissue evaluation. Symptoms alone can neither confirm nor rule out cancer.",
      });
    }
  }

  return flags;
}

export function matchDiseases(
  positiveSymptomIds: string[],
  negatedSymptomIds: string[] = [],
  mlProbabilities?: Record<string, number>
): MatchedDiseaseResult[] {
  if (!positiveSymptomIds || positiveSymptomIds.length === 0) return [];

  const positiveSet = new Set(positiveSymptomIds);
  const negatedSet = new Set(negatedSymptomIds);
  const results: MatchedDiseaseResult[] = [];

  for (const disease of GLOBAL_DISEASES) {
    const matchedCore = disease.coreSymptoms.filter((s) => positiveSet.has(s));
    const matchedAssociated = disease.associatedSymptoms.filter((s) => positiveSet.has(s));
    const totalMatchedCount = matchedCore.length + matchedAssociated.length;
    if (totalMatchedCount === 0) continue;

    const negatedCoreCount = disease.coreSymptoms.filter((s) => negatedSet.has(s)).length;
    const lessLikelyCount = (disease.lessLikelyIf ?? []).filter((s) => positiveSet.has(s)).length;

    const weightedMatched = matchedCore.length * 2.0 + matchedAssociated.length * 1.0;
    const weightedDiseaseTotal = disease.coreSymptoms.length * 2.0 + disease.associatedSymptoms.length * 1.0;
    const weightedPatientTotal = positiveSymptomIds.length * 1.5;

    const precision = weightedMatched / weightedPatientTotal;
    const recall = weightedMatched / weightedDiseaseTotal;
    const kbF1 = (2 * precision * recall) / (precision + recall);

    const mlProb = mlProbabilities?.[disease.id];
    const rawHybrid = mlProb !== undefined ? 0.60 * kbF1 + 0.40 * Math.min(1, mlProb * 2.2) : kbF1;
    const missingClassic = disease.coreSymptoms.filter((s) => !positiveSet.has(s));
    const emergencyPenalty = disease.urgency === "emergency" && missingClassic.length > 0 ? 0.72 : 1.0;
    const penalized = Math.max(0.05, rawHybrid * emergencyPenalty - negatedCoreCount * 0.15 - lessLikelyCount * 0.22);
    const matchScore = Math.min(95, Math.max(15, Math.round(penalized * 100)));

    const supportLevel: MatchedDiseaseResult["supportLevel"] =
      matchedCore.length >= 2 && matchScore >= 60
        ? "Strong symptom match"
        : totalMatchedCount >= 2 || matchScore >= 40
          ? "Moderate symptom match"
          : "Limited symptom match";
    const matchedLabels = [...matchedCore, ...matchedAssociated].map(
      (id) => SYMPTOM_BY_ID.get(id)?.patientFriendlyName ?? id
    );

    const whyConsidered =
      matchedLabels.length >= 2
        ? `Considered because your combination of ${matchedLabels.join(", ")} aligns with the clinical presentation of ${disease.name}.`
        : `Considered as a preliminary possibility based on ${matchedLabels[0]}; additional clinical context is needed.`;

    const activeCancerWarnings = disease.category === "Oncology" ? (disease.cancerWarningSigns ?? []) : [];

    let cancerSafetyDisclaimer: string | undefined;
    if (disease.category === "Oncology") {
      cancerSafetyDisclaimer =
        "IMPORTANT ONCOLOGY NOTICE: Symptoms alone can neither confirm nor reliably exclude cancer. Definitive diagnosis requires physical examination, imaging, and tissue biopsy by an Oncologist.";
    }

    results.push({
      disease,
      supportLevel,
      matchScore,
      calibratedMlProbability: mlProb !== undefined ? Number(mlProb.toFixed(4)) : undefined,
      whyConsidered,
      matchedCoreSymptoms: matchedCore,
      matchedAssociatedSymptoms: matchedAssociated,
      missingClassicSymptoms: missingClassic,
      activeCancerWarnings,
      urgency: disease.urgency,
      clinicalRecommendation: disease.nextSteps,
      cancerSafetyDisclaimer,
    });
  }

  results.sort(
    (a, b) =>
      b.matchScore - a.matchScore ||
      b.matchedCoreSymptoms.length - a.matchedCoreSymptoms.length
  );

  if (positiveSymptomIds.length >= 2) {
    const multiMatch = results.filter(
      (r) => r.matchedCoreSymptoms.length + r.matchedAssociatedSymptoms.length >= 2
    );
    if (multiMatch.length > 0) {
      return multiMatch.slice(0, 5);
    }
  }

  return results.slice(0, 2);
}

export function buildDynamicFollowUps(
  extracted: MultiSymptomDiagnosisReport["extractedSymptoms"],
  possibleConditions: MatchedDiseaseResult[],
  isEmergency: boolean
): DynamicFollowUpQuestion[] {
  if (isEmergency) return [];

  const questions: DynamicFollowUpQuestion[] = [];
  const hasDuration = extracted.some((e) => Boolean(e.duration));
  const hasSeverity = extracted.some((e) => Boolean(e.severity));
  const presentIds = new Set(extracted.map((e) => e.id));

  const candidateMissingIds = new Set<string>();
  for (const cond of possibleConditions.slice(0, 2)) {
    for (const missingId of cond.missingClassicSymptoms) {
      if (!presentIds.has(missingId)) {
        candidateMissingIds.add(missingId);
      }
    }
  }

  for (const missingId of Array.from(candidateMissingIds).slice(0, 2)) {
    const sym = SYMPTOM_BY_ID.get(missingId);
    if (!sym) continue;
    questions.push({
      id: `clarify-${missingId}`,
      question: `Are you also experiencing ${sym.patientFriendlyName.toLowerCase()}?`,
      reason: `Helps distinguish between ${possibleConditions
        .slice(0, 2)
        .map((c) => c.disease.name)
        .join(" and ")}.`,
      clarifiesSymptomId: missingId,
    });
  }

  if (!hasDuration) {
    questions.push({
      id: "duration",
      question: "How many days or hours have you had these symptoms?",
      reason: "Duration helps separate acute infections from chronic conditions.",
    });
  }

  if (!hasSeverity) {
    questions.push({
      id: "severity",
      question: "Is the discomfort mild, moderate, or severe?",
      reason: "Severity guides how urgently you should be seen.",
    });
  }

  return questions.slice(0, 3);
}

export function runSymptomIntelligence(
  transcript: string,
  explicitChips?: string[],
  options?: {
    mlProbabilities?: Record<string, number>;
    modelVersion?: string;
    negatedSymptomIds?: string[];
    patientAge?: number;
    medicalHistory?: string[];
  }
): MultiSymptomDiagnosisReport {
  const { extracted, negated, historical, possible, multilingual } = extractSymptoms(transcript, explicitChips);
  const extraNegated = options?.negatedSymptomIds ?? [];
  const allNegated = Array.from(new Set([...negated, ...extraNegated]));
  const negatedSet = new Set(allNegated);

  const filteredExtracted = extracted.filter((e) => !negatedSet.has(e.id));
  const positiveSymptomIds = filteredExtracted.filter((e) => !e.negated).map((e) => e.id);

  const emergencyEvaluation = evaluateEmergencyTriage(positiveSymptomIds);
  const cancerWarningFlagsDetected = detectCancerWarningFlags(positiveSymptomIds);
  const possibleConditions = matchDiseases(
    positiveSymptomIds,
    allNegated,
    options?.mlProbabilities
  );

  const insufficientInformation =
    !emergencyEvaluation.isEmergency &&
    (positiveSymptomIds.length === 0 ||
      (positiveSymptomIds.length === 1 && possibleConditions.length === 0));

  const followUpQuestions = buildDynamicFollowUps(
    filteredExtracted,
    possibleConditions,
    emergencyEvaluation.isEmergency
  );

  // Layer 6: Validated Disease-to-Specialty & Clinical Referral Logic
  let suggestedSpecialtyId = "general-medicine";
  let suggestedSpecialty = getSpecialtyDef("general-medicine").title;
  let suggestedDepartment = getSpecialtyDef("general-medicine").hospitalDepartment;
  const altDeptSet = new Set<string>();
  const altSpecSet = new Set<string>();
  let preferGeneralPhysicianFirst = false;
  let reasonForRecommendation = "";
  let whyAppropriate = "";
  let consultationUrgency: "emergency" | "urgent" | "routine" = "routine";

  const isPediatricPatient = options?.patientAge !== undefined && options.patientAge < 18;
  const hasSpecificMultiSymptomPattern =
    positiveSymptomIds.length >= 2 &&
    possibleConditions.length > 0 &&
    possibleConditions[0].supportLevel !== "Limited symptom match";

  if (emergencyEvaluation.isEmergency) {
    const emSpec = getSpecialtyDef("emergency");
    suggestedSpecialtyId = emSpec.id;
    suggestedSpecialty = emSpec.title;
    suggestedDepartment = "Emergency Center";
    consultationUrgency = "emergency";
    reasonForRecommendation = emergencyEvaluation.reasons.join(" ");
    whyAppropriate = "Emergency red-flag symptoms override routine specialist appointments; immediate stabilization is required.";
  } else if (isPediatricPatient) {
    const pedSpec = getSpecialtyDef("pediatrics");
    suggestedSpecialtyId = pedSpec.id;
    suggestedSpecialty = pedSpec.title;
    suggestedDepartment = pedSpec.hospitalDepartment;
    consultationUrgency = cancerWarningFlagsDetected.length > 0 || possibleConditions[0]?.urgency === "urgent" ? "urgent" : "routine";
    reasonForRecommendation = `Patient age (${options?.patientAge} years) indicates pediatric care.`;
    whyAppropriate = pedSpec.description;
  } else if (!hasSpecificMultiSymptomPattern && cancerWarningFlagsDetected.length === 0) {
    const gpSpec = getSpecialtyDef("general-medicine");
    suggestedSpecialtyId = gpSpec.id;
    suggestedSpecialty = gpSpec.title;
    suggestedDepartment = gpSpec.hospitalDepartment;
    preferGeneralPhysicianFirst = true;
    consultationUrgency = "routine";
    reasonForRecommendation =
      positiveSymptomIds.length <= 1
        ? "Only a single or nonspecific symptom was reported."
        : "Reported symptoms do not yet point strongly to a single organ-system subspecialty.";
    whyAppropriate =
      "A General Physician provides comprehensive initial evaluation, baseline investigations, and targeted specialist referral if needed.";
    if (possibleConditions.length > 0) {
      const altSpec = getSpecialtyDef(possibleConditions[0].disease.specialtyId);
      if (altSpec.id !== "general-medicine" && altSpec.id !== "emergency") {
        altSpecSet.add(altSpec.title);
        altDeptSet.add(altSpec.hospitalDepartment);
      }
    }
  } else if (possibleConditions.length > 0) {
    const primaryMatch =
      possibleConditions.find((c) => c.disease.department !== "Emergency Center") ??
      possibleConditions[0];
    const specDef = getSpecialtyDef(primaryMatch.disease.specialtyId);
    suggestedSpecialtyId = specDef.id;
    suggestedSpecialty = specDef.title;
    suggestedDepartment = specDef.hospitalDepartment;
    consultationUrgency =
      cancerWarningFlagsDetected.length > 0 || primaryMatch.urgency === "urgent"
        ? "urgent"
        : "routine";
    preferGeneralPhysicianFirst = specDef.id === "general-medicine";
    reasonForRecommendation = `Multi-symptom combination aligns with ${primaryMatch.disease.name} (${primaryMatch.supportLevel}).`;
    whyAppropriate = specDef.description;

    for (const altId of primaryMatch.disease.alternativeSpecialtyIds ?? []) {
      const altDef = getSpecialtyDef(altId);
      if (altDef.id !== suggestedSpecialtyId && altDef.id !== "emergency") {
        altSpecSet.add(altDef.title);
        altDeptSet.add(altDef.hospitalDepartment);
      }
    }
    for (const res of possibleConditions) {
      const resSpec = getSpecialtyDef(res.disease.specialtyId);
      if (resSpec.id !== suggestedSpecialtyId && resSpec.id !== "emergency") {
        altSpecSet.add(resSpec.title);
        altDeptSet.add(resSpec.hospitalDepartment);
      }
    }
  }
  const alternativeSpecialties = Array.from(altSpecSet).slice(0, 2);
  const alternativeDepartments = Array.from(altDeptSet).slice(0, 2);

  if (!reasonForRecommendation) {
    const gpSpec = getSpecialtyDef("general-medicine");
    reasonForRecommendation = "Initial clinical evaluation is recommended for your reported symptoms.";
    whyAppropriate = gpSpec.description;
  }

  let explanation = "";
  if (emergencyEvaluation.isEmergency) {
    explanation = `Emergency warning identified: ${emergencyEvaluation.reasons.join(" ")} Please call 112 or visit the nearest Emergency Center immediately.`;
  } else if (insufficientInformation) {
    explanation =
      positiveSymptomIds.length === 0
        ? "We could not recognize specific medical symptoms from your description. Please describe how you feel in plain words or answer the clarifying questions."
        : "Only one general symptom was identified. More context (duration, severity, or accompanying symptoms) is needed for a reliable differential.";
  } else if (cancerWarningFlagsDetected.length > 0) {
    explanation = `Recognized warning sign(s) detected: ${cancerWarningFlagsDetected.map((w) => w.warningName).join(", ")}. While often caused by benign conditions, prompt clinical evaluation is recommended.`;
  } else if (possibleConditions.length > 0) {
    const deptSpan =
      alternativeDepartments.length > 0
        ? ` Because the top possibilities span ${[suggestedDepartment, ...alternativeDepartments].join(" and ")}, ${suggestedDepartment} is recommended first.`
        : ` Recommended specialty: ${suggestedDepartment}.`;
    explanation = `Evaluated ${positiveSymptomIds.length} combined symptom(s) together.${deptSpan}`;
  } else {
    explanation =
      "Your combination of symptoms did not strongly match a single pattern in our knowledge base. A General Medicine physician can evaluate these symptoms in person.";
  }

  const disclaimer =
    "This preliminary assessment is AI-assisted clinical decision support grounded in WHO ICD-11 terminology and MedlinePlus references. It is NOT a confirmed medical diagnosis and cannot rule out an emergency. A qualified clinician must conduct an in-person examination to confirm any diagnosis.";

  return {
    detectedLanguage: multilingual.detectedLanguage,
    detectedLanguages: multilingual.detectedLanguages,
    normalizedText: multilingual.normalizedEnglishText,
    fuzzyInterpretations: multilingual.fuzzyInterpretations.map(
      ({ originalPhrase, normalizedSymptomId, normalizedLabel, confidence }) => ({
        originalPhrase,
        normalizedSymptomId,
        normalizedLabel,
        confidence,
      })
    ),
    uncertainInterpretations: multilingual.uncertainInterpretations.map(
      ({ originalPhrase, normalizedSymptomId, normalizedLabel, confidence }) => ({
        originalPhrase,
        normalizedSymptomId,
        normalizedLabel,
        confidence,
      })
    ),
    insufficientInformation,
    extractedSymptoms: filteredExtracted,
    negatedSymptoms: allNegated,
    historicalSymptoms: historical,
    possibleMentionedSymptoms: possible,
    emergencyEvaluation,
    cancerWarningFlagsDetected,
    possibleConditions,
    followUpQuestions,
    suggestedSpecialtyId,
    suggestedSpecialty,
    alternativeSpecialties,
    suggestedDepartment,
    alternativeDepartments,
    doctorRecommendation: {
      specialtyName: suggestedSpecialty,
      reasonForRecommendation,
      whyAppropriate,
      preferGeneralPhysicianFirst,
      consultationUrgency,
    },
    explanation,
    disclaimer,
    kbMetadata: {
      totalDiseases: GLOBAL_DISEASES.length,
      totalSymptoms: GLOBAL_SYMPTOMS.length,
      icd11Standard: KB_METADATA.icd11Release,
      version: KB_METADATA.version,
      modelVersion: options?.modelVersion,
      sources: Object.values(MEDICAL_SOURCES),
    },
  };
}
