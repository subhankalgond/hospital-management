// Supabase Edge Function: analyze-symptoms
// Server-side orchestrator combining emergency check, symptom normalization, and disease matching.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EMERGENCY_PATTERN = /\b(chest pain|difficulty breathing|shortness of breath|face drooping|slurred speech|unconscious|seizure|severe bleeding)\b/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { transcript = "", language = "auto" } = await req.json();
    if (!transcript.trim()) {
      return new Response(JSON.stringify({ error: "transcript is required" }), { status: 400, headers: corsHeaders });
    }

    const isEmergency = EMERGENCY_PATTERN.test(transcript);
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, serviceKey);

    const { data: symptoms } = await supabase
      .from("symptoms")
      .select("id, standard_symptom_name, patient_friendly_name, is_emergency");

    const lower = transcript.toLowerCase();
    const matchedIds = (symptoms ?? [])
      .filter((s) => lower.includes(s.id.replace(/-/g, " ")) || lower.includes(s.patient_friendly_name.toLowerCase()))
      .map((s) => s.id);

    return new Response(
      JSON.stringify({
        language,
        isEmergency,
        emergencyAction: isEmergency ? "Call 112 immediately or go to the nearest Emergency Center." : null,
        recognizedSymptomIds: matchedIds,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Analysis error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
