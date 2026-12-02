export const dynamic = "force-dynamic";

import fs from "node:fs";
import path from "node:path";
import { json, apiError, requireAccount } from "@/lib/server/api";
import {
  GLOBAL_DISEASES,
  GLOBAL_SYMPTOMS,
  MEDICAL_SPECIALTIES,
  getSpecialtyDef,
} from "@/lib/medical-kb";

interface NlmCatalogEntry {
  id: string;
  nlmKeyId: string;
  name: string;
  consumerName: string;
  icd10Codes: string[];
  synonyms: string[];
  category: string;
  specialtyId: string;
  reviewStatus: string;
  symptomEvidenceStatus: string;
  source: string;
  license: string;
  importedAt: string;
}

interface GlobalCatalogFile {
  source: string;
  license: string;
  importedAt: string;
  totalRecords: number;
  records: NlmCatalogEntry[];
}

let cachedCatalog: GlobalCatalogFile | null = null;

function getCatalog(): GlobalCatalogFile | null {
  if (cachedCatalog) return cachedCatalog;
  try {
    const p = path.join(process.cwd(), "lib", "medical-kb", "global_catalog.json");
    if (!fs.existsSync(p)) return null;
    cachedCatalog = JSON.parse(fs.readFileSync(p, "utf8")) as GlobalCatalogFile;
    return cachedCatalog;
  } catch {
    return null;
  }
}

function getEvaluationReport(): Record<string, unknown> | null {
  try {
    const p = path.join(process.cwd(), "ml", "evaluation_report.json");
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * GET /api/admin/diseases?q=&category=&status=all|validated|catalog&limit=60
 * Admin-only endpoint to inspect imported diseases, ICD codes, symptom links,
 * specialty mappings, and ML evaluation metrics.
 */
export async function GET(req: Request) {
  const guard = await requireAccount();
  if ("response" in guard) return guard.response;
  if (guard.account.role !== "admin") {
    return apiError("Forbidden — admin access required.", 403);
  }

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const categoryFilter = (url.searchParams.get("category") ?? "").trim();
  const statusFilter = (url.searchParams.get("status") ?? "all").trim();
  const limit = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? 60)));

  const catalog = getCatalog();
  const evalReport = getEvaluationReport();

  const validatedItems = GLOBAL_DISEASES.map((d) => {
    const spec = getSpecialtyDef(d.specialtyId);
    return {
      id: d.id,
      name: d.name,
      icdCode: d.icd11.code,
      icdStandard: "WHO ICD-11",
      category: d.category,
      specialtyId: spec.id,
      specialtyTitle: spec.title,
      department: spec.hospitalDepartment,
      urgency: d.urgency,
      symptomCount: d.coreSymptoms.length + d.associatedSymptoms.length,
      symptoms: [...d.coreSymptoms, ...d.associatedSymptoms],
      reviewStatus: "clinically-validated",
      source: d.sources.map((s) => s.name).join(" · "),
      license: d.sources[0]?.license ?? "Clinical Standard",
    };
  });

  const catalogItems = (catalog?.records ?? []).map((c) => {
    const spec = getSpecialtyDef(c.specialtyId);
    return {
      id: c.id,
      name: c.name,
      icdCode: c.icd10Codes[0] ?? "Unassigned",
      icdStandard: "ICD-10-CM (NLM)",
      category: c.category,
      specialtyId: spec.id,
      specialtyTitle: spec.title,
      department: spec.hospitalDepartment,
      urgency: "routine",
      symptomCount: 0,
      symptoms: c.synonyms,
      reviewStatus: "knowledge-base-only",
      source: c.source,
      license: c.license,
    };
  });

  const combined =
    statusFilter === "validated"
      ? validatedItems
      : statusFilter === "catalog"
        ? catalogItems
        : [...validatedItems, ...catalogItems];

  const categories = Array.from(new Set(combined.map((item) => item.category))).sort();

  const filtered = combined.filter((item) => {
    if (categoryFilter && categoryFilter !== "All" && item.category !== categoryFilter) {
      return false;
    }
    if (q) {
      const hay = `${item.id} ${item.name} ${item.icdCode} ${item.specialtyTitle} ${item.category} ${item.symptoms.join(" ")}`.toLowerCase();
      return hay.includes(q);
    }
    return true;
  });

  const unmappedCount = combined.filter(
    (item) => !item.specialtyId || !MEDICAL_SPECIALTIES[item.specialtyId]
  ).length;

  return json({
    summary: {
      totalDiseases: validatedItems.length + catalogItems.length,
      validatedDiseases: validatedItems.length,
      catalogDiseases: catalogItems.length,
      totalSymptoms: GLOBAL_SYMPTOMS.length,
      totalSpecialties: Object.keys(MEDICAL_SPECIALTIES).length,
      unmappedCount,
      catalogImportedAt: catalog?.importedAt ?? null,
    },
    categories,
    evaluation: evalReport,
    totalMatched: filtered.length,
    items: filtered.slice(0, limit),
  });
}
