// Supabase Edge Function: match-diseases
// Queries PostgreSQL `disease_symptoms` and ranks plausible conditions using weighted evidence.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { symptomIds = [], negatedIds = [] } = await req.json();
    if (!Array.isArray(symptomIds) || symptomIds.length === 0) {
      return new Response(JSON.stringify({ matches: [], insufficientInformation: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { data: rows, error } = await supabase
      .from("disease_symptoms")
      .select("disease_id, symptom_id, association_type, weight, diseases(id, disease_name, icd_code, medical_category, description, primary_specialty_id, urgency, review_status, source)")
      .in("symptom_id", symptomIds);

    if (error) throw error;

    const negSet = new Set<string>(negatedIds);
    const byDisease = new Map<string, { disease: Record<string, unknown>; score: number; matched: string[] }>();

    for (const r of rows ?? []) {
      const d = r.diseases as Record<string, unknown> | null;
      if (!d || d.review_status !== "clinically-validated") continue;
      if (negSet.has(r.symptom_id)) continue;

      const cur = byDisease.get(r.disease_id) ?? { disease: d, score: 0, matched: [] };
      cur.score += Number(r.weight ?? 1);
      if (!cur.matched.includes(r.symptom_id)) cur.matched.push(r.symptom_id);
      byDisease.set(r.disease_id, cur);
    }

    const ranked = Array.from(byDisease.values())
      .sort((a, b) => b.score - a.score || b.matched.length - a.matched.length)
      .slice(0, 5)
      .map((item) => ({
        ...item.disease,
        matchedSymptoms: item.matched,
        supportLevel:
          item.matched.length >= 3 || item.score >= 4
            ? "Strong symptom match"
            : item.matched.length >= 2
              ? "Moderate symptom match"
              : "Limited symptom match",
      }));

    return new Response(JSON.stringify({ matches: ranked }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Matching error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
