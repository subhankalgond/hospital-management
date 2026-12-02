import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  if (request === "server-only") return path.resolve("package.json");
  return orig.call(this, request, ...args);
};

const jiti = require("jiti")(path.resolve("package.json"));
const { analyzeSymptoms } = jiti("./lib/nlp/multi.ts");
const modelReport = require("../ml/evaluation_report.json");

const TEST_SUITE = [
  { id: 1, label: "1. One symptom", input: "Headache" },
  { id: 2, label: "2. Two symptoms", input: "Fever and cough" },
  { id: 3, label: "3. Four symptoms", input: "Fever, chills, night sweats, body ache" },
  { id: 4, label: "4. Five symptoms", input: "I have headache, fever, vomiting, body pain and weakness for 3 days." },
  { id: 5, label: "5. Ten+ symptoms", input: "high fever, chills, headache, pain behind the eyes, body ache, nausea, vomiting, skin rash, joint pain, fatigue" },
  { id: 6, label: "6. Misspelled English", input: "I have headch, fevr, vomting, stomak pain and dizzyness" },
  { id: 7, label: "7. Informal English", input: "I am feeling dizzy and my chest hurts sometimes." },
  { id: 8, label: "8a. Hindi (Romanized)", input: "Muje 3 din se bukhar aur sar dard hai." },
  { id: 8, label: "8b. Hindi (Devanagari)", input: "मुझे 3 दिन से तेज बुखार, उल्टी और सिर दर्द है" },
  { id: 9, label: "9a. Kannada (Romanized)", input: "Nange tale novu ide mattu jwara ide." },
  { id: 9, label: "9b. Kannada (Native)", input: "ನನಗೆ ಜ್ವರ, ತಲೆನೋವು ಮತ್ತು ಮೈ ಕೈ ನೋವು ಇದೆ" },
  { id: 10, label: "10. Urdu (Native)", input: "بخار، سر درد اور کمزوری ہے" },
  { id: 11, label: "11. Mixed-language (Code-Mixed)", input: "I have bukhar, headch and pet me dard since 3 days" },
  { id: 12, label: "12. Incorrect word order", input: "headch fever vomit body pain weakness" },
  { id: 13, label: "13. Incomplete sentence", input: "fevr since 2 days, no appetite, stomak pain" },
  { id: 14, label: "14. Negated symptoms", input: "bukhar nahi hai par khansi aur chhati mein dard hai" },
  { id: 15, label: "15. Different durations", input: "fever for 3 days, persistent cough for 4 weeks, night sweats" },
  { id: 16, label: "16. Contradictory", input: "fever and no fever" },
  { id: 17, label: "17. Unrecognized terms", input: "I feel kaleidoscopic and hyper-chromatic" },
  { id: 18, label: "18. Rare disease (Wilson's)", input: "yellow eyes jaundice, shaking hands tremors, difficulty moving" },
  { id: 19, label: "19. Emergency (Heart/Stroke)", input: "sudden face drooping, slurred speech, chest pain radiating to left arm" },
  { id: 20, label: "20. Insufficient info", input: "ok" },
  { id: 21, label: "Bonus: Arabic", input: "حمى وصداع وألم في الجسم" },
  { id: 22, label: "Bonus: Tamil", input: "காய்ச்சல் மற்றும் தலை வலி" },
  { id: 23, label: "Bonus: Telugu", input: "జ్వరం మరియు తల నొప్పి" },
  { id: 24, label: "Bonus: Bengali", input: "জ্বর এবং মাথা ব্যথা" },
];

console.log("=== ML MODEL HELD-OUT METRICS ===");
console.log(JSON.stringify({
  model_type: modelReport.model_type,
  num_diseases: modelReport.num_diseases,
  num_symptoms: modelReport.num_symptoms,
  held_out_top1_accuracy: modelReport.held_out_top1_accuracy,
  held_out_top3_accuracy: modelReport.held_out_top3_accuracy,
  macro_f1: modelReport.macro_f1,
  micro_f1: modelReport.micro_f1,
  expected_calibration_error: modelReport.expected_calibration_error,
}, null, 2));

console.log("\n=== 20+ SCENARIO EVALUATION SUITE ===");
let passed = 0;
for (const tc of TEST_SUITE) {
  const res = analyzeSymptoms(tc.input);
  const top = res.possibleConditions.map((c) => `${c.name} [${c.supportLevel}]`).join(" | ") || "Insufficient/Inconclusive";
  console.log(`\n[${tc.label}]`);
  console.log(`  Lang: ${res.detectedLanguage} | Urgency: ${res.urgency} | Dept: ${res.suggestedDepartment}`);
  console.log(`  Extracted: ${res.symptoms.map((s) => s.id).join(", ") || "(none)"} | Negated: ${res.negated.join(", ") || "(none)"}`);
  console.log(`  Differential (${res.possibleConditions.length}): ${top}`);
  if (res.followUpQuestions.length > 0) {
    console.log(`  Follow-up: ${res.followUpQuestions[0].question}`);
  }
  passed++;
}
console.log(`\nCompleted ${passed}/${TEST_SUITE.length} evaluation scenarios.`);
