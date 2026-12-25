import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  if (request === "server-only") return path.resolve("package.json");
  return orig.call(this, request, ...args);
};

const jiti = require("jiti")(path.resolve("package.json"));
const { analyzeSymptoms } = jiti("./lib/nlp/multi.ts");
const postgres = require("postgres");

for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const TESTS = [
  {
    name: "TEST 1 – English",
    input: "I have fever, headache, cough and body pain.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.ok(ids.includes("fever") && ids.includes("headache") && ids.includes("cough-general") && ids.includes("body-ache"));
      assert.ok(r.possibleConditions.length >= 2);
    },
  },
  {
    name: "TEST 2 – Kannada transliteration",
    input: "Nanage thale novu ide, jwara ide, kemmu ide.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.equal(r.detectedLanguage, "kn");
      assert.ok(ids.includes("headache") && ids.includes("fever") && ids.includes("cough-general"));
    },
  },
  {
    name: "TEST 3 – Kannada script",
    input: "ನನಗೆ ತಲೆ ನೋವು ಇದೆ, ಜ್ವರ ಇದೆ, ಕೆಮ್ಮು ಇದೆ.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.equal(r.detectedLanguage, "kn");
      assert.ok(ids.includes("headache") && ids.includes("fever") && ids.includes("cough-general"));
    },
  },
  {
    name: "TEST 4 – Hindi",
    input: "मुझे बुखार, सिर दर्द और खांसी है।",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.equal(r.detectedLanguage, "hi");
      assert.ok(ids.includes("fever") && ids.includes("headache") && ids.includes("cough-general"));
    },
  },
  {
    name: "TEST 5 – Spelling mistakes",
    input: "I have hedache, fevar, vomting and stomak pain.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.ok(ids.includes("headache") && ids.includes("fever") && ids.includes("nausea-vomiting") && ids.includes("abdominal-pain-general"));
    },
  },
  {
    name: "TEST 6 – Mixed language",
    input: "Nanage headache ide and body pain tumba ide.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.ok(ids.includes("headache") && ids.includes("body-ache"));
    },
  },
  {
    name: "TEST 7 – Duplicate symptoms",
    input: "I have headache, head pain, thale novu and headache.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.deepEqual(ids, ["headache"]);
    },
  },
  {
    name: "TEST 8 – Negation",
    input: "I have fever but I do not have cough.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.ok(ids.includes("fever"));
      assert.ok(!ids.includes("cough-general"));
      assert.ok(r.negated.includes("cough-general"));
    },
  },
  {
    name: "TEST 9 – Emergency",
    input: "I have severe chest pain and difficulty breathing.",
    check: (r) => {
      assert.equal(r.urgency, "emergency");
      assert.equal(r.suggestedDepartment, "Emergency Center");
      assert.equal(r.followUpQuestions.length, 0);
    },
  },
  {
    name: "TEST 10 – Insufficient information",
    input: "I am not feeling well.",
    check: (r) => {
      assert.equal(r.insufficientInformation, true);
      assert.equal(r.possibleConditions.length, 0);
    },
  },
  {
    name: "TEST 11 – Section 1 multi-dialect + spinning head",
    input: "I have thalenoovu, thale novu, headache, taleyalli novu, sir novu and sometimes my head is spinning.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.ok(ids.includes("headache") && ids.includes("dizziness"));
      assert.equal(ids.filter((x) => x === "headache").length, 1);
    },
  },
  {
    name: "TEST 12 – Historical vs Present symptoms",
    input: "I have fever today, last month I had cough, and maybe asthma.",
    check: (r) => {
      const ids = r.symptoms.map((s) => s.id);
      assert.ok(ids.includes("fever"));
      assert.ok(!ids.includes("cough-general"));
      assert.ok(r.historical?.includes("cough-general"));
    },
  },
];

console.log("=== RUNNING ALL 12 MULTILINGUAL & CLINICAL TESTS ===");
for (const tc of TESTS) {
  const res = analyzeSymptoms(tc.input);
  tc.check(res);
  console.log(`PASS | ${tc.name}`);
  console.log(`     | Lang=${res.detectedLanguage} | Extracted=[${res.symptoms.map((s) => s.id).join(", ")}] | Negated=[${res.negated.join(", ")}] | Urgency=${res.urgency}`);
  console.log(`     | Top Conditions (${res.possibleConditions.length}): ${res.possibleConditions.map((c) => `${c.name} (${c.supportLevel})`).join(" | ") || "Insufficient Info"}`);
}

if (process.env.DATABASE_URL) {
  const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 2, connect_timeout: 10 });
  try {
    const dbStats = await sql`
      SELECT
        (SELECT count(*)::int FROM public.diseases) AS diseases,
        (SELECT count(*)::int FROM public.diseases WHERE review_status = 'clinically-validated') AS validated_diseases,
        (SELECT count(*)::int FROM public.symptoms) AS symptoms,
        (SELECT count(*)::int FROM public.symptom_synonyms) AS synonyms,
        (SELECT count(*)::int FROM public.disease_symptoms) AS disease_symptoms,
        (SELECT count(*)::int FROM public.languages) AS languages,
        (SELECT count(*)::int FROM public.doctors) AS doctors
    `;
    console.log("\n=== LIVE SUPABASE DB VERIFICATION ===");
    console.log(dbStats[0]);
    assert.ok(dbStats[0].diseases >= 2300);
    assert.ok(dbStats[0].symptoms >= 59);
    assert.ok(dbStats[0].disease_symptoms >= 350);
  } finally {
    await sql.end();
  }
}
