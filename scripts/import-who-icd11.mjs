/**
 * CarePulse — Repeatable WHO ICD-11 MMS Hierarchy Importer
 *
 * Authenticates via OAuth 2.0 Client Credentials (`scope: icdapi_access`),
 * traverses the WHO ICD-11 MMS linearization hierarchy, and upserts disease
 * classifications into Supabase `public.diseases` without inventing symptom
 * associations (`review_status = 'knowledge-base-only'`).
 *
 * Usage:
 *   node scripts/import-who-icd11.mjs --sample   # Test auth & print sample entities
 *   node scripts/import-who-icd11.mjs            # Full MMS hierarchy import into Supabase
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const postgres = require("postgres");

for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}

const TOKEN_ENDPOINT = "https://icdaccessmanagement.who.int/connect/token";
const MMS_ROOT = "https://id.who.int/icd/release/11/2024-01/mms";
const SAMPLE_ONLY = process.argv.includes("--sample");

let cachedToken = null;
let tokenExpiresAt = 0;

async function getToken() {
  if (cachedToken && Date.now() < tokenExpiresAt - 60_000) return cachedToken;
  const clientId = process.env.WHO_CLIENT_ID;
  const clientSecret = process.env.WHO_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("WHO_CLIENT_ID and WHO_CLIENT_SECRET must be set in .env.local or environment.");
  }
  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "icdapi_access",
      grant_type: "client_credentials",
    }),
  });
  if (!res.ok) throw new Error(`OAuth2 token failed (${res.status}): ${await res.text()}`);
  const j = await res.json();
  cachedToken = j.access_token;
  tokenExpiresAt = Date.now() + Number(j.expires_in ?? 3600) * 1000;
  return cachedToken;
}

async function whoGet(uri) {
  const token = await getToken();
  const safeUri = uri.replace(/^http:\/\//i, "https://");
  const res = await fetch(safeUri, {
    headers: {
      Authorization: `Bearer ${token}`,
      "API-Version": "v2",
      Accept: "application/json",
      "Accept-Language": "en",
    },
  });
  if (!res.ok) throw new Error(`WHO GET ${uri} failed (${res.status})`);
  return res.json();
}

function mapChapterToSpecialty(chapterCode) {
  const c = (chapterCode || "").toUpperCase();
  if (c === "01") return { category: "Infectious Diseases", specialtyId: "general-medicine" };
  if (c === "02") return { category: "Cancers & Tumors", specialtyId: "oncology" };
  if (c === "03") return { category: "Blood Disorders", specialtyId: "hematology" };
  if (c === "04") return { category: "Immune & Autoimmune", specialtyId: "rheumatology" };
  if (c === "05") return { category: "Endocrine & Metabolic", specialtyId: "endocrinology" };
  if (c === "06") return { category: "Mental & Behavioural", specialtyId: "psychiatry" };
  if (c === "08") return { category: "Neurological Diseases", specialtyId: "neurology" };
  if (c === "09") return { category: "Eye Diseases", specialtyId: "ophthalmology" };
  if (c === "10") return { category: "Ear, Nose & Throat", specialtyId: "ent" };
  if (c === "11") return { category: "Cardiovascular Diseases", specialtyId: "cardiology" };
  if (c === "12") return { category: "Respiratory Diseases", specialtyId: "pulmonology" };
  if (c === "13") return { category: "Digestive Diseases", specialtyId: "gastroenterology" };
  if (c === "14") return { category: "Skin Diseases", specialtyId: "dermatology" };
  if (c === "15") return { category: "Musculoskeletal Diseases", specialtyId: "orthopedics" };
  if (c === "16") return { category: "Kidney & Urinary / Reproductive", specialtyId: "nephrology" };
  if (c === "20") return { category: "Genetic & Congenital", specialtyId: "general-medicine" };
  return { category: "WHO ICD-11 Classification", specialtyId: "general-medicine" };
}

async function main() {
  const root = await whoGet(MMS_ROOT);
  console.log(`Connected to WHO ICD-11 MMS: ${root.title?.["@value"]} (Release ${root.releaseId})`);

  if (SAMPLE_ONLY) {
    const ch1 = await whoGet(root.child[0]);
    console.log("Sample Chapter:", ch1.code, ch1.title?.["@value"]);
    for (const u of (ch1.child ?? []).slice(0, 5)) {
      const e = await whoGet(u);
      console.log("  Entity:", e.code || "(group)", "|", e.title?.["@value"], "|", e["@id"]);
    }
    return;
  }

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required for Supabase import.");
  }

  const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 5, connect_timeout: 15 });
  const visited = new Set();
  const queue = (root.child ?? []).map((uri) => ({ uri, chapterCode: "", parentCode: "" }));
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  try {
    while (queue.length > 0) {
      const batch = queue.splice(0, 8);
      await Promise.all(
        batch.map(async ({ uri, chapterCode, parentCode }) => {
          if (visited.has(uri)) {
            skipped++;
            return;
          }
          visited.add(uri);
          try {
            const entity = await whoGet(uri);
            const code = entity.code || "";
            const title = entity.title?.["@value"] || "";
            const desc = entity.definition?.["@value"] || title;
            const currentChapter = chapterCode || code;
            const indexTerms = (entity.indexTerm ?? [])
              .map((t) => t.label?.["@value"])
              .filter(Boolean);

            for (const childUri of entity.child ?? []) {
              if (!visited.has(childUri)) {
                queue.push({ uri: childUri, chapterCode: currentChapter, parentCode: code || parentCode });
              }
            }

            if (!code || !title) {
              skipped++;
              return;
            }

            const { category, specialtyId } = mapChapterToSpecialty(currentChapter);
            const rowId = `icd11-${code}`;

            await sql`
              INSERT INTO public.diseases (
                id, disease_name, icd_code, icd_standard, medical_category, description,
                primary_specialty_id, review_status, source, source_version,
                license, who_uri, parent_code, index_terms, release_id
              )
              VALUES (
                ${rowId}, ${title}, ${code}, 'WHO ICD-11', ${category}, ${desc},
                ${specialtyId}, 'knowledge-base-only', 'World Health Organization (WHO ICD-11 API v2)',
                ${root.releaseId ?? '2024-01'}, 'CC BY-NC-ND 3.0 IGO',
                ${entity["@id"]}, ${parentCode}, ${JSON.stringify(indexTerms)}::jsonb, ${root.releaseId ?? '2024-01'}
              )
              ON CONFLICT (id) DO UPDATE SET
                disease_name = EXCLUDED.disease_name,
                description = EXCLUDED.description,
                who_uri = EXCLUDED.who_uri,
                parent_code = EXCLUDED.parent_code,
                index_terms = EXCLUDED.index_terms,
                last_updated = NOW()
            `;
            imported++;
            if (imported % 250 === 0) {
              console.log(`Progress: imported=${imported}, skipped=${skipped}, failed=${failed}, queue=${queue.length}`);
            }
          } catch (err) {
            failed++;
            console.error(`Failed ${uri}:`, err.message);
          }
        })
      );
    }

    await sql`
      INSERT INTO public.dataset_import_logs (dataset_name, source, version, records_imported, failed_records)
      VALUES ('WHO ICD-11 MMS Full Linearization', 'WHO ICD-11 API v2', ${root.releaseId ?? '2024-01'}, ${imported}, ${failed})
    `;

    console.log(`WHO ICD-11 MMS Import Finished -> imported=${imported}, skipped=${skipped}, failed=${failed}`);
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
