/**
 * CarePulse — Trained Multi-Symptom Differential ML Inference (Layer 4)
 *
 * Loads the trained Multinomial LogisticRegression weights from
 * `ml/disease_model.json` (trained by `ml/train_disease_model.py`)
 * and computes calibrated class probabilities over normalized multi-symptom
 * feature vectors for differential reranking.
 */
import "server-only";
import fs from "node:fs";
import path from "node:path";

export interface DiseaseModelArtifact {
  version: string;
  symptom_vocab: string[];
  classes: string[];
  coef: number[][];
  intercept: number[];
  metrics: {
    model_type: string;
    held_out_top1_accuracy: number;
    held_out_top3_accuracy: number;
    macro_f1: number;
    micro_f1: number;
    expected_calibration_error: number;
    num_diseases: number;
    num_symptoms: number;
    trained_at_utc: string;
  };
}

let cachedModel: DiseaseModelArtifact | null = null;

export function getDiseaseModel(): DiseaseModelArtifact | null {
  if (cachedModel) return cachedModel;
  try {
    const modelPath = path.join(process.cwd(), "ml", "disease_model.json");
    if (!fs.existsSync(modelPath)) return null;
    const raw = fs.readFileSync(modelPath, "utf8");
    cachedModel = JSON.parse(raw) as DiseaseModelArtifact;
    return cachedModel;
  } catch (err) {
    console.error("[disease-model] Failed to load ml/disease_model.json:", err);
    return null;
  }
}

/**
 * Computes calibrated softmax probabilities for every disease class
 * given the patient's positive normalized symptom IDs.
 */
export function predictDiseaseProbabilities(
  positiveSymptomIds: string[]
): { diseaseId: string; probability: number }[] {
  const model = getDiseaseModel();
  if (!model || positiveSymptomIds.length === 0) return [];

  const symSet = new Set(positiveSymptomIds);
  const activeIndices: number[] = [];
  for (let i = 0; i < model.symptom_vocab.length; i++) {
    if (symSet.has(model.symptom_vocab[i])) {
      activeIndices.push(i);
    }
  }
  if (activeIndices.length === 0) return [];

  const logits: number[] = new Array(model.classes.length);
  let maxLogit = -Infinity;

  for (let c = 0; c < model.classes.length; c++) {
    let z = model.intercept[c];
    const row = model.coef[c];
    for (const idx of activeIndices) {
      z += row[idx];
    }
    logits[c] = z;
    if (z > maxLogit) maxLogit = z;
  }

  let sumExp = 0;
  const exps = new Array<number>(logits.length);
  for (let c = 0; c < logits.length; c++) {
    const e = Math.exp(logits[c] - maxLogit);
    exps[c] = e;
    sumExp += e;
  }

  return model.classes
    .map((diseaseId, c) => ({
      diseaseId,
      probability: exps[c] / sumExp,
    }))
    .sort((a, b) => b.probability - a.probability);
}
