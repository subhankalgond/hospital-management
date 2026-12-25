// Supabase Edge Function: translate-symptoms
// Optional server-side translation bridge; falls back gracefully when no external translation API key is configured.
Deno.serve(async (req) => {
  try {
    const { text, targetLanguage = "en" } = await req.json();
    if (!text) {
      return new Response(JSON.stringify({ error: "text is required" }), { status: 400 });
    }

    const apiKey = Deno.env.get("TRANSLATE_API_KEY");
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          translatedText: text,
          provider: "local-multilingual-dictionary-fallback",
          targetLanguage,
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    // Server-side external translation call if TRANSLATE_API_KEY is configured
    const res = await fetch(
      `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: text, target: targetLanguage }),
      }
    );
    const data = await res.json();
    const translatedText = data?.data?.translations?.[0]?.translatedText ?? text;

    return new Response(
      JSON.stringify({ translatedText, provider: "external-api", targetLanguage }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Translation error" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});
