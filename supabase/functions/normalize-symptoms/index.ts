// Supabase Edge Function: normalize-symptoms
// Normalizes multilingual/misspelled symptom text against Supabase `symptoms` & `symptom_synonyms`.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { text, language } = await req.json();
    if (!text || typeof text !== "string") {
      return new Response(JSON.stringify({ error: "text is required" }), { status: 400, headers: corsHeaders });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { data: synonyms, error } = await supabase
      .from("symptom_synonyms")
      .select("symptom_id, synonym, language, symptoms(id, standard_symptom_name, patient_friendly_name, is_emergency)");

    if (error) throw error;

    const lower = text.toLowerCase();
    const matched = new Map<string, unknown>();
    for (const row of synonyms ?? []) {
      if (lower.includes(String(row.synonym).toLowerCase())) {
        matched.set(row.symptom_id, row.symptoms);
      }
    }

    return new Response(
      JSON.stringify({
        language: language ?? "auto",
        recognizedSymptoms: Array.from(matched.values()),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Normalization error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
