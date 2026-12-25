/**
 * CarePulse — Idempotent Supabase PostgreSQL KB Migration & Dataset Import Script
 *
 * 1. Applies `supabase/migrations/20261225_symptom_intelligence.sql` to the live Supabase DB.
 * 2. Upserts 23 medical specialties, 10 languages, 59 normalized symptoms,
 *    symptom synonyms, 66 clinically-validated WHO ICD-11 diseases,
 *    disease-symptom associations, and 2,326 NIH/NLM catalog diseases.
 * 3. Logs the import into `dataset_import_logs`.
 *
 * Run: node scripts/sync-supabase-kb.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const postgres = require("postgres");
const jiti = require("jiti")(path.resolve("package.json"));

for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set in .env.local");
  process.exit(1);
}

const {
  GLOBAL_DISEASES,
  GLOBAL_SYMPTOMS,
  MEDICAL_SPECIALTIES,
  LANGUAGE_LABELS,
} = jiti("./lib/medical-kb");

const catalogPath = path.resolve("lib/medical-kb/global_catalog.json");
const catalog = fs.existsSync(catalogPath)
  ? JSON.parse(fs.readFileSync(catalogPath, "utf8"))
  : { records: [] };

const sql = postgres(process.env.DATABASE_URL, {
  prepare: false,
  max: 5,
  connect_timeout: 15,
});

async function main() {
  const migrationSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261225_symptom_intelligence.sql"),
    "utf8"
  );
  await sql.unsafe(migrationSql);
  console.log("Applied SQL migration 20261225_symptom_intelligence.sql");

  // 1. Upsert medical_specialties
  for (const spec of Object.values(MEDICAL_SPECIALTIES)) {
    await sql`
      INSERT INTO public.medical_specialties (id, title, hospital_department, fallback_department, aliases, description)
      VALUES (${spec.id}, ${spec.title}, ${spec.hospitalDepartment}, ${spec.fallbackDepartment}, ${JSON.stringify(spec.doctorSpecialtyAliases)}::jsonb, ${spec.description})
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        hospital_department = EXCLUDED.hospital_department,
        fallback_department = EXCLUDED.fallback_department,
        aliases = EXCLUDED.aliases,
        description = EXCLUDED.description
    `;
  }
  console.log(`Upserted ${Object.keys(MEDICAL_SPECIALTIES).length} medical specialties.`);

  // 2. Upsert languages
  for (const [code, name] of Object.entries(LANGUAGE_LABELS)) {
    await sql`
      INSERT INTO public.languages (id, language_code, language_name)
      VALUES (${code}, ${code}, ${name})
      ON CONFLICT (id) DO UPDATE SET language_name = EXCLUDED.language_name
    `;
  }
  console.log(`Upserted ${Object.keys(LANGUAGE_LABELS).length} language definitions.`);

  // 3. Upsert symptoms & synonyms
  let synCount = 0;
  for (const sym of GLOBAL_SYMPTOMS) {
    await sql`
      INSERT INTO public.symptoms (id, standard_symptom_name, medical_term, patient_friendly_name, description, category, body_location, is_emergency, is_cancer_warning)
      VALUES (${sym.id}, ${sym.standardMedicalName}, ${sym.standardMedicalName}, ${sym.patientFriendlyName}, ${sym.clinicalSignificance}, ${sym.category}, ${sym.bodyLocation}, ${sym.isEmergencyIndicator}, ${Boolean(sym.isCancerWarningSign)})
      ON CONFLICT (id) DO UPDATE SET
        standard_symptom_name = EXCLUDED.standard_symptom_name,
        patient_friendly_name = EXCLUDED.patient_friendly_name,
        description = EXCLUDED.description,
        is_emergency = EXCLUDED.is_emergency,
        is_cancer_warning = EXCLUDED.is_cancer_warning
    `;

    for (const syn of sym.synonyms) {
      await sql`
        INSERT INTO public.symptom_synonyms (symptom_id, synonym, language, transliteration, spelling_variation)
        VALUES (${sym.id}, ${syn}, 'en', '', '')
        ON CONFLICT (symptom_id, synonym, language) DO NOTHING
      `;
      synCount++;
    }
    for (const sp of sym.spellingVariations) {
      await sql`
        INSERT INTO public.symptom_synonyms (symptom_id, synonym, language, transliteration, spelling_variation)
        VALUES (${sym.id}, ${sp}, 'en', '', ${sp})
        ON CONFLICT (symptom_id, synonym, language) DO NOTHING
      `;
      synCount++;
    }
  }
  console.log(`Upserted ${GLOBAL_SYMPTOMS.length} symptoms and ${synCount} English synonyms/variations.`);

  // 4. Upsert 66 clinically-validated WHO ICD-11 diseases & disease_symptoms
  let dsCount = 0;
  for (const d of GLOBAL_DISEASES) {
    await sql`
      INSERT INTO public.diseases (
        id, disease_name, icd_code, icd_standard, medical_category, description,
        common_symptoms, serious_symptoms, primary_specialty_id, urgency,
        review_status, source, source_version, license
      )
      VALUES (
        ${d.id}, ${d.name}, ${d.icd11.code}, 'WHO ICD-11', ${d.category}, ${d.description},
        ${JSON.stringify(d.coreSymptoms)}::jsonb, ${JSON.stringify(d.cancerWarningSigns ?? [])}::jsonb,
        ${d.specialtyId}, ${d.urgency}, 'clinically-validated',
        ${d.sources.map((s) => s.name).join(" · ")}, '2024-01',
        ${d.sources[0]?.license ?? "CC BY-NC-ND 3.0 IGO"}
      )
      ON CONFLICT (id) DO UPDATE SET
        disease_name = EXCLUDED.disease_name,
        icd_code = EXCLUDED.icd_code,
        medical_category = EXCLUDED.medical_category,
        description = EXCLUDED.description,
        common_symptoms = EXCLUDED.common_symptoms,
        primary_specialty_id = EXCLUDED.primary_specialty_id,
        urgency = EXCLUDED.urgency,
        review_status = EXCLUDED.review_status,
        last_updated = NOW()
    `;

    const links = [
      ...d.coreSymptoms.map((sid) => ({ sid, type: "core", weight: 2.0 })),
      ...d.associatedSymptoms.map((sid) => ({ sid, type: "associated", weight: 1.0 })),
      ...(d.lessLikelyIf ?? []).map((sid) => ({ sid, type: "less_likely", weight: -1.5 })),
    ];

    for (const l of links) {
      await sql`
        INSERT INTO public.disease_symptoms (disease_id, symptom_id, association_type, weight, evidence_source)
        VALUES (${d.id}, ${l.sid}, ${l.type}, ${l.weight}, 'WHO ICD-11 / MedlinePlus')
        ON CONFLICT (disease_id, symptom_id) DO UPDATE SET
          association_type = EXCLUDED.association_type,
          weight = EXCLUDED.weight
      `;
      dsCount++;
    }
  }
  console.log(`Upserted ${GLOBAL_DISEASES.length} validated diseases and ${dsCount} disease-symptom links.`);

  // 5. Batch-upsert 2,326 NIH/NLM catalog diseases
  const records = catalog.records || [];
  const BATCH = 200;
  let importedCatalog = 0;
  for (let i = 0; i < records.length; i += BATCH) {
    const slice = records.slice(i, i + BATCH).map((c) => ({
      id: c.id,
      disease_name: c.name,
      icd_code: (c.icd10Codes && c.icd10Codes[0]) || "",
      icd_standard: "ICD-10-CM (NLM)",
      medical_category: c.category,
      description: c.consumerName || c.name,
      primary_specialty_id: c.specialtyId || "general-medicine",
      urgency: "routine",
      review_status: "knowledge-base-only",
      source: c.source,
      source_version: "NLM-v3",
      license: c.license,
    }));

    await sql`
      INSERT INTO public.diseases ${sql(
        slice,
        "id",
        "disease_name",
        "icd_code",
        "icd_standard",
        "medical_category",
        "description",
        "primary_specialty_id",
        "urgency",
        "review_status",
        "source",
        "source_version",
        "license"
      )}
      ON CONFLICT (id) DO UPDATE SET
        disease_name = EXCLUDED.disease_name,
        icd_code = EXCLUDED.icd_code,
        medical_category = EXCLUDED.medical_category,
        primary_specialty_id = EXCLUDED.primary_specialty_id,
        last_updated = NOW()
    `;
    importedCatalog += slice.length;
  }
  console.log(`Batch-upserted ${importedCatalog} NIH/NLM catalog diseases.`);

  // 6. Log import
  await sql`
    INSERT INTO public.dataset_import_logs (dataset_name, source, version, records_imported, failed_records)
    VALUES (
      'CarePulse Global ICD-11 + NIH NLM Catalog',
      'WHO ICD-11 + MedlinePlus + NIH Clinical Tables v3',
      '2026-12-25',
      ${GLOBAL_DISEASES.length + importedCatalog},
      0
    )
  `;

  const counts = await sql`
    SELECT
      (SELECT count(*)::int FROM public.diseases) AS diseases,
      (SELECT count(*)::int FROM public.symptoms) AS symptoms,
      (SELECT count(*)::int FROM public.symptom_synonyms) AS synonyms,
      (SELECT count(*)::int FROM public.disease_symptoms) AS disease_symptoms,
      (SELECT count(*)::int FROM public.languages) AS languages
  `;
  console.log("Live Supabase DB Totals:", counts[0]);
}

main()
  .catch((err) => {
    console.error("Sync error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await sql.end();
  });
