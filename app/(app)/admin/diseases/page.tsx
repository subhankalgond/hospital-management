"use client";

import * as React from "react";
import { BookOpen, Brain, Search, ShieldCheck, AlertCircle, Stethoscope } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";
import { PageHeader } from "@/components/ui/misc";

interface DiseaseRow {
  id: string;
  name: string;
  icdCode: string;
  icdStandard: string;
  category: string;
  specialtyId: string;
  specialtyTitle: string;
  department: string;
  urgency: string;
  symptomCount: number;
  symptoms: string[];
  reviewStatus: "clinically-validated" | "knowledge-base-only";
  source: string;
  license: string;
}

interface AdminDiseasesResponse {
  summary: {
    totalDiseases: number;
    validatedDiseases: number;
    catalogDiseases: number;
    totalSymptoms: number;
    totalSpecialties: number;
    unmappedCount: number;
    catalogImportedAt: string | null;
  };
  categories: string[];
  evaluation: {
    model_type?: string;
    num_diseases?: number;
    num_symptoms?: number;
    held_out_top1_accuracy?: number;
    held_out_top3_accuracy?: number;
    macro_f1?: number;
    micro_f1?: number;
    expected_calibration_error?: number;
    trained_at_utc?: string;
  } | null;
  totalMatched: number;
  items: DiseaseRow[];
}

export default function AdminDiseasesPage() {
  const [data, setData] = React.useState<AdminDiseasesResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [category, setCategory] = React.useState("All");
  const [status, setStatus] = React.useState<"all" | "validated" | "catalog">("all");
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    const params = new URLSearchParams({
      q,
      category,
      status,
      limit: "60",
    });
    fetch(`/api/admin/diseases?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Failed to load");
        return res.json();
      })
      .then((d: AdminDiseasesResponse) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [q, category, status]);

  return (
    <>
      <PageHeader
        kicker="Clinical Knowledge & ML Governance"
        title="Global Disease Database & Model Evaluation"
        description="Inspect WHO ICD-11 clinically validated diseases, NIH/NLM imported condition catalogs, specialty mappings, and held-out ML evaluation metrics."
      />

      {error && (
        <Card className="mb-6 border-destructive/40 bg-destructive/10">
          <CardContent className="p-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      )}

      {/* Summary KPIs */}
      {data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Total Indexed Diseases
              </p>
              <p className="font-serif text-3xl font-bold">{data.summary.totalDiseases.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">
                {data.summary.validatedDiseases} ML-validated · {data.summary.catalogDiseases.toLocaleString()} NLM catalog
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Normalized Symptoms & Specialties
              </p>
              <p className="font-serif text-3xl font-bold">
                {data.summary.totalSymptoms} / {data.summary.totalSpecialties}
              </p>
              <p className="text-xs text-muted-foreground">
                Unmapped specialty records: {data.summary.unmappedCount}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                ML Model Top-1 / Top-3 Accuracy
              </p>
              <p className="font-serif text-3xl font-bold">
                {data.evaluation?.held_out_top1_accuracy
                  ? `${Math.round(data.evaluation.held_out_top1_accuracy * 100)}%`
                  : "—"}{" "}
                /{" "}
                {data.evaluation?.held_out_top3_accuracy
                  ? `${Math.round(data.evaluation.held_out_top3_accuracy * 100)}%`
                  : "—"}
              </p>
              <p className="text-xs text-muted-foreground">
                Macro-F1: {data.evaluation?.macro_f1 ?? "—"} · ECE: {data.evaluation?.expected_calibration_error ?? "—"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Model Architecture
              </p>
              <p className="text-sm font-semibold text-foreground line-clamp-2">
                {data.evaluation?.model_type ?? "Multinomial LogisticRegression"}
              </p>
              <p className="text-xs text-muted-foreground">
                Trained on {data.evaluation?.num_diseases ?? 66} ICD-11 classes
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Search & Filters */}
      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input
              type="text"
              className="h-9 w-full rounded border border-border bg-card pl-9 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              placeholder="Search disease name, ICD code, specialty, or symptom..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          <select
            className="h-9 rounded border border-border bg-card px-3 text-xs"
            value={status}
            onChange={(e) => setStatus(e.target.value as "all" | "validated" | "catalog")}
          >
            <option value="all">All Records ({data?.summary.totalDiseases ?? 0})</option>
            <option value="validated">ML & Symptom Validated ({data?.summary.validatedDiseases ?? 0})</option>
            <option value="catalog">NLM Knowledge-Base Only ({data?.summary.catalogDiseases ?? 0})</option>
          </select>

          <select
            className="h-9 rounded border border-border bg-card px-3 text-xs"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="All">All Categories</option>
            {(data?.categories ?? []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </CardContent>
      </Card>

      {/* Disease Table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <BookOpen className="size-4 text-primary" />
              Indexed Conditions
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              {loading ? "Loading…" : `Showing ${data?.items.length ?? 0} of ${data?.totalMatched ?? 0} matches`}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          {(data?.items ?? []).map((item) => (
            <div key={item.id} className="rounded-lg border border-border p-4 space-y-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-serif text-base font-bold text-foreground">{item.name}</span>
                  <Badge variant="secondary" className="font-mono text-xs">
                    {item.icdStandard}: {item.icdCode}
                  </Badge>
                  <Badge variant="outline" className="text-xs">
                    {item.category}
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  {item.reviewStatus === "clinically-validated" ? (
                    <Badge className="bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 text-xs flex items-center gap-1">
                      <ShieldCheck className="size-3" /> ML & Symptom Validated
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-xs text-muted-foreground flex items-center gap-1">
                      <AlertCircle className="size-3" /> Catalog Only (Unverified for ML)
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1 text-foreground font-medium">
                  <Stethoscope className="size-3.5 text-primary" />
                  Specialty: {item.specialtyTitle} ({item.department})
                </span>
                {item.symptomCount > 0 && (
                  <span>
                    Linked Symptoms ({item.symptomCount}): {item.symptoms.slice(0, 6).join(", ")}
                    {item.symptomCount > 6 ? "…" : ""}
                  </span>
                )}
              </div>

              <p className="text-[11px] text-muted-foreground">
                Source: {item.source} · License: {item.license}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
