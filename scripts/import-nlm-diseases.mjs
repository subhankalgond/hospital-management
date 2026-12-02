/**
 * CarePulse — Legitimate NIH/NLM Global Disease Catalog Importer
 *
 * Fetches all 2,418 medical conditions from the U.S. National Library of Medicine
 * Clinical Tables API (`https://clinicaltables.nlm.nih.gov/api/conditions/v3/search`),
 * deduplicates, maps ICD-10-CM chapters to CarePulse categories & specialties,
 * and saves `lib/medical-kb/global_catalog.json` with explicit provenance and
 * review status (`knowledge-base-only` vs `clinically-validated`).
 *
 * Run: node scripts/import-nlm-diseases.mjs
 */
import fs from "node:fs";
import path from "node:path";

const OUT_PATH = path.resolve("lib/medical-kb/global_catalog.json");

function mapIcdToCategoryAndSpecialty(icdCode) {
  const code = (icdCode || "").trim().toUpperCase();
  if (!code) return { category: "Other Recognized Conditions", specialtyId: "general-medicine" };
  const letter = code[0];
  const num = parseInt(code.slice(1, 3), 10);

  if (letter === "A" || letter === "B") return { category: "Infectious Diseases", specialtyId: "general-medicine" };
  if (letter === "C") return { category: "Cancers & Tumors", specialtyId: "oncology" };
  if (letter === "D") {
    if (!Number.isNaN(num) && num < 50) return { category: "Cancers & Tumors", specialtyId: "oncology" };
    return { category: "Blood & Immune Disorders", specialtyId: "hematology" };
  }
  if (letter === "E") return { category: "Endocrine & Metabolic", specialtyId: "endocrinology" };
  if (letter === "F") return { category: "Mental & Behavioural Disorders", specialtyId: "psychiatry" };
  if (letter === "G") return { category: "Neurological Diseases", specialtyId: "neurology" };
  if (letter === "H") {
    if (!Number.isNaN(num) && num < 60) return { category: "Eye Diseases", specialtyId: "ophthalmology" };
    return { category: "Ear, Nose & Throat", specialtyId: "ent" };
  }
  if (letter === "I") return { category: "Cardiovascular Diseases", specialtyId: "cardiology" };
  if (letter === "J") return { category: "Respiratory Diseases", specialtyId: "pulmonology" };
  if (letter === "K") return { category: "Digestive Diseases", specialtyId: "gastroenterology" };
  if (letter === "L") return { category: "Skin Diseases", specialtyId: "dermatology" };
  if (letter === "M") return { category: "Musculoskeletal Diseases", specialtyId: "orthopedics" };
  if (letter === "N") {
    if (!Number.isNaN(num) && num >= 70) return { category: "Reproductive Health", specialtyId: "gynecology" };
    return { category: "Kidney & Urinary Diseases", specialtyId: "nephrology" };
  }
  if (letter === "O") return { category: "Reproductive Health", specialtyId: "gynecology" };
  if (letter === "P") return { category: "Pediatric & Perinatal", specialtyId: "pediatrics" };
  if (letter === "Q") return { category: "Genetic & Congenital", specialtyId: "general-medicine" };
  return { category: "Other Recognized Conditions", specialtyId: "general-medicine" };
}

async function fetchBatch(term, count = 500) {
  const url = `https://clinicaltables.nlm.nih.gov/api/conditions/v3/search?terms=${encodeURIComponent(term)}&maxList=${count}&ef=key_id,primary_name,consumer_name,icd10cm_codes,synonyms`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`NLM API HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const first = await fetchBatch("", 500);
  const total = first[0];
  console.log(`NLM Clinical Tables reports ${total} total conditions.`);

  const allRecords = new Map();

  const processBatch = (data) => {
    const ids = data[1] || [];
    const fields = data[2] || {};
    for (let i = 0; i < ids.length; i++) {
      const keyId = String(ids[i]);
      const primaryName = (fields.primary_name?.[i] || "").trim();
      const consumerName = (fields.consumer_name?.[i] || primaryName).trim();
      const icdRaw = fields.icd10cm_codes?.[i] || "";
      const icdCodes = Array.isArray(icdRaw)
        ? icdRaw
        : String(icdRaw)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
      const synonyms = Array.isArray(fields.synonyms?.[i]) ? fields.synonyms[i] : [];

      if (!primaryName || allRecords.has(keyId)) continue;
      const { category, specialtyId } = mapIcdToCategoryAndSpecialty(icdCodes[0]);

      allRecords.set(keyId, {
        id: `nlm-${keyId}`,
        nlmKeyId: keyId,
        name: primaryName,
        consumerName,
        icd10Codes: icdCodes,
        synonyms,
        category,
        specialtyId,
        reviewStatus: "knowledge-base-only",
        symptomEvidenceStatus: "unverified-for-ml",
        source: "NIH / U.S. National Library of Medicine (Clinical Tables Conditions v3)",
        license: "Public Domain / U.S. Government Work",
        importedAt: new Date().toISOString().slice(0, 10),
      });
    }
  };

  processBatch(first);
  const queries = "abcdefghijklmnopqrstuvwxyz0123456789".split("");
  for (const q of queries) {
    const batch = await fetchBatch(q, 500);
    processBatch(batch);
  }

  const records = Array.from(allRecords.values());
  const payload = {
    source: "NIH / U.S. National Library of Medicine (Clinical Tables API v3)",
    license: "Public Domain / U.S. Government Work",
    importedAt: new Date().toISOString(),
    totalRecords: records.length,
    records,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(payload));
  console.log(`Saved ${records.length} deduplicated NLM conditions to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
