// Supabase Edge Function: import-disease-dataset
// Incremental server-side importer for verified ICD/NLM disease records (service-role only).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST required" }), { status: 405 });
  }
  try {
    const { datasetName, source, version, records } = await req.json();
    if (!Array.isArray(records) || records.length === 0) {
      return new Response(JSON.stringify({ error: "records array required" }), { status: 400 });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { error } = await supabase.from("diseases").upsert(records, { onConflict: "id" });
    if (error) throw error;

    await supabase.from("dataset_import_logs").insert({
      dataset_name: datasetName ?? "Incremental Import",
      source: source ?? "WHO ICD-11 / NLM",
      version: version ?? "1.0",
      records_imported: records.length,
      failed_records: 0,
    });

    return new Response(JSON.stringify({ imported: records.length }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Import failed" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});
