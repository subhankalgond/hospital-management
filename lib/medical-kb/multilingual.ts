/**
 * CarePulse — Multilingual NLP, Transliteration, & Fuzzy Spelling Normalization
 *
 * Layer 1 & Layer 2 of the Clinical Decision-Support Pipeline:
 * 1. Automatic language & script detection (English, Hindi, Kannada, Urdu, Arabic,
 *    Tamil, Telugu, Malayalam, Marathi, Bengali, plus Romanized code-mixed input).
 * 2. Native-script & Romanized regional synonym resolution.
 * 3. Phonetic normalization + Damerau-Levenshtein fuzzy matching for typos
 *    (e.g., "headch" -> "headache", "fevr" -> "fever", "stomak pain" -> "stomach pain").
 * 4. Uncertain match tracking so the UI can ask the patient to confirm/clarify
 *    rather than silently assuming an uncertain symptom.
 * 5. Multilingual negation, duration, and severity extraction.
 */

export type SupportedLanguage =
  | "en"
  | "hi"
  | "kn"
  | "ur"
  | "ar"
  | "ta"
  | "te"
  | "ml"
  | "mr"
  | "bn"
  | "mixed";

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: "English",
  hi: "Hindi (हिन्दी / Hinglish)",
  kn: "Kannada (ಕನ್ನಡ / Kanglish)",
  ur: "Urdu (اردو / Roman Urdu)",
  ar: "Arabic (العربية)",
  ta: "Tamil (தமிழ் / Tanglish)",
  te: "Telugu (తెలుగు)",
  ml: "Malayalam (മലയാളം)",
  mr: "Marathi (मराठी)",
  bn: "Bengali (বাংলা)",
  mixed: "Code-Mixed / Multilingual",
};

export interface FuzzyInterpretation {
  originalPhrase: string;
  normalizedSymptomId: string;
  normalizedLabel: string;
  confidence: "high" | "uncertain";
  editDistance: number;
  languageHint: SupportedLanguage;
}

export interface MultilingualParseResult {
  detectedLanguage: SupportedLanguage;
  detectedLanguages: SupportedLanguage[];
  normalizedEnglishText: string;
  fuzzyInterpretations: FuzzyInterpretation[];
  uncertainInterpretations: FuzzyInterpretation[];
}

/* ─────────────── 1. Script & Language Detection ─────────────── */

const SCRIPT_DETECTORS: [RegExp, SupportedLanguage][] = [
  [/[\u0C80-\u0CFF]/, "kn"], // Kannada
  [/[\u0B80-\u0BFF]/, "ta"], // Tamil
  [/[\u0C00-\u0C7F]/, "te"], // Telugu
  [/[\u0D00-\u0D7F]/, "ml"], // Malayalam
  [/[\u0980-\u09FF]/, "bn"], // Bengali
  [/[\u0900-\u097F]/, "hi"], // Devanagari (Hindi / Marathi)
  [/[\u0600-\u06FF]/, "ar"], // Arabic / Urdu script
];

const URDU_SPECIFIC_CHARS = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06AF\u06BA\u06BE\u06C1\u06D2]/;
const MARATHI_MARKERS = /\b(aahe|ahe|nahi|mala|khup|dukhate|taap|dokyat)\b|आहे|मला|खूप|डोके|ताप/i;

const ROMANIZED_MARKERS: [RegExp, SupportedLanguage][] = [
  [/\b(muje|mujhe|bukhar|bukhaar|dard|sar\s*dard|sir\s*novu|pet\s*me|ulti|khansi|kamzori|chakkar|saans|din\s*se|ho\s*rahi|hai|nahi)\b/i, "hi"],
  [/\b(nange|nanage|th?ale\s*no+vu|taleyalli\s*no+vu|no+vu|jwara|jvara|mattu|ide|illa|hotte|kemmu|vaanti|sustu|tumba|galinda|usirata)\b/i, "kn"],
  [/\b(tabiyat|seene\s*mein|sar\s*mein|saans\s*phool|kamzori|thakan|chakar)\b/i, "ur"],
  [/\b(kaichal|thalai\s*vali|vayiru\s*vali|irumal|mootchu|sornthu|illai)\b/i, "ta"],
  [/\b(jwaram|tala\s*noppi|kadupu\s*noppi|daggu|vaantulu|ledu)\b/i, "te"],
  [/\b(pani|thalavedana|vayaru\s*vedana|chuma|illa)\b/i, "ml"],
  [/\b(jor|matha\s*byatha|pet\s*byatha|kashi|bomi|durbolota|nai)\b/i, "bn"],
];

export function detectLanguages(text: string): {
  primary: SupportedLanguage;
  all: SupportedLanguage[];
} {
  const found = new Set<SupportedLanguage>();

  for (const [re, lang] of SCRIPT_DETECTORS) {
    if (re.test(text)) {
      if (lang === "ar" && URDU_SPECIFIC_CHARS.test(text)) {
        found.add("ur");
      } else if (lang === "hi" && MARATHI_MARKERS.test(text)) {
        found.add("mr");
      } else {
        found.add(lang);
      }
    }
  }

  for (const [re, lang] of ROMANIZED_MARKERS) {
    if (re.test(text)) {
      found.add(lang);
    }
  }

  if (/[a-zA-Z]{3,}/.test(text) && found.size === 0) {
    found.add("en");
  } else if (/[a-zA-Z]{3,}/.test(text) && found.size > 0) {
    // Check if there are substantial English words alongside regional words
    if (/\b(i|have|and|for|since|with|pain|fever|days|no|not|feeling|my|the)\b/i.test(text)) {
      found.add("en");
    }
  }

  if (found.size === 0) {
    return { primary: "en", all: ["en"] };
  }
  const all = Array.from(found);
  const primary: SupportedLanguage = all.length > 1 ? "mixed" : all[0];
  return { primary, all };
}

/* ─────────────── 2. Multilingual & Transliterated Phrase Map ─────────────── */
/**
 * Maps native scripts + Romanized regional symptom phrases to canonical English
 * clinical phrases so downstream extractors & ML models process all languages uniformly.
 */
const MULTILINGUAL_SYNONYM_MAP: [RegExp, string, SupportedLanguage][] = [
  // Regional conjunctions -> comma clause separator so SOV negation & multi-symptom clauses split cleanly
  [/\b(aur|mattu|par|lekin|magar|tatha|evam|aani|ani|ebong|matrum|mariyu)\b|और|तथा|एवं|लेकिन|पर|मगर|ಮತ್ತು|ಆದರೆ|اور|لیکن|و\s|மற்றும்|మరియు|आणि|এবং/gi, ", ", "mixed"],

  // Negation cues in regional languages -> standardized English "no "
  [/\b(nahi|nahin|na|illa|illai|ledu|nai|nathi|bina)\b|नहीं|नाही|இல்லை|లేదు|ഇല്ല|না|ನಹಿ|ಇಲ್ಲ|نہیں|لا\s/gi, " no ", "mixed"],

  // Duration cues in regional languages
  [/(\d+)\s*(din|dino|dinon)\s*(se|tak)?/gi, "for $1 days", "hi"],
  [/(\d+)\s*(dina|dinagalinda|dinagalu)/gi, "for $1 days", "kn"],
  [/(\d+)\s*(roz|din)\s*(se)?/gi, "for $1 days", "ur"],
  [/(\d+)\s*(naal|naatkal|naalaga)/gi, "for $1 days", "ta"],
  [/(\d+)\s*(rojulu|rojuluga)/gi, "for $1 days", "te"],

  // Fever
  [/बुखार|तेज\s*बुखार|ज्वर|ताप|ಜ್ವರ|بخار|حمى|حرارة|سخونة|காய்ச்சல்|జ్వరం|പനി|জ্বর|\b(bukhar|bukhaar|jwara|jvara|taap|tap|kaichal|jwaram|jor|humma)\b/gi, " fever ", "hi"],
  // Chills / shivering
  [/ठंड\s*लगना|कंपकंपी|ಚಳಿ|نಡುಕ|سردی|قشعريرة|குளிர்|చలి|തണുപ്പ്|শীত|\b(thand\s*lagna|kampkampi|chali|naduka|sardi)\b/gi, " chills ", "hi"],
  // Headache
  [/सिर\s*दर्द|सर\s*दर्द|माथा\s*दर्द|डोकं\s*दुखणे|डोकेदुखी|ತಲೆನೋವು|ತಲೆ\s*ನೋವು|ತಲೆಯಲ್ಲಿ\s*ನೋವು|سر\s*درد|صداع|தலை\s*வலி|తల\s*నొప్పి|തലവേദന|মাথা\s*ব্যথা|\b(sar\s*dard|sir\s*dard|sir\s*no+vu|sardard|th?ale\s*no+vu|th?aleno+vu|taleyalli\s*no+vu|thalai\s*vali|tala\s*noppi|thalavedana|matha\s*byatha|dokedukhi|suda)\b/gi, " headache ", "hi"],
  // Pain behind eyes
  [/आंखों\s*के\s*पीछे\s*दर्द|कಣ್ಣಿನ\s*ಹಿಂದೆ\s*ನೋವು|آنکھوں\s*کے\s*پیچھے\s*درد|\b(aankhon\s*ke\s*peeche\s*dard|kannina\s*hinde\s*novu)\b/gi, " pain behind the eyes ", "hi"],
  // Body ache
  [/बदन\s*दर्द|शरीर\s*दर्द|अंगदुखी|ಮೈ\s*ಕೈ\s*ನೋವು|ಮೈನೋವು|بدن\s*درد|جسم\s*میں\s*درد|ألم\s*في\s*الجسم|உடல்\s*வலி|ఒళ్ళు\s*నొప్పులు|ശരീരവേദന|গা\s*ব্যথা|\b(badan\s*dard|shareer\s*dard|mai\s*kai\s*novu|mainovu|udal\s*vali|ollu\s*noppulu|ga\s*byatha|angdukhi)\b/gi, " body ache ", "hi"],
  // Weakness / fatigue
  [/कमजोरी|थकान|सुस्ती|अशक्तपणा|ಸುಸ್ತು|ಆಯಾಸ|کمزوری|تھکن|تعب|إرهاق|சோர்வு|నీరസം|ക്ഷീണം|দুর্বলতা|\b(kamzori|kamjori|thakan|sustu|ayasa|sorvu|neerasam|durbolota|ashaktapana)\b/gi, " severe fatigue weakness ", "hi"],
  // Nausea & vomiting
  [/उल्टी|जी\s*मिचलाना|मळमळ|ವಾಂತಿ|الٹی|متلی|غثيان|قيء|வாந்தி|వాంతులు|ഛർദ്ദി|বমি|\b(ulti|ubkai|ji\s*michlana|vaanti|vanti|vomit|vaantulu|bomi|malmal)\b/gi, " nausea and vomiting ", "hi"],
  // Stomach / abdominal pain
  [/पेट\s*(में\s*)?दर्द|पोटदुखी|ಹೊಟ್ಟೆ\s*ನೋವು|پیٹ\s*میں\s*درد|ألم\s*في\s*البطن|வயிற்று\s*வலி|కడుపు\s*నొప్పి|വയറുവേദന|পেট\s*ব্যথা|\b(pet\s*(me|mein)?\s*dard|potdukhi|hotte\s*novu|hottenovu|vayiru\s*vali|kadupu\s*noppi|pet\s*byatha)\b/gi, " abdominal pain ", "hi"],
  // Diarrhea / loose motion
  [/दस्त|पतले\s*दस्त|जुलाब|ಭೇದಿ|اسہال|إسهال|வயிற்றுப்போக்கு|విరేచనాలు|വയറിളക്കം|পাতলা\s*পায়েখানা|\b(loose\s*motions?|dast|bhedi|julab|virechanalu)\b/gi, " diarrhea ", "hi"],
  // Cough
  [/खांसी|खोकला|ಕೆಮ್ಮು|کھانسی|سعال|كحة|இருமல்|దగ్గు|ചുമ|কাশি|\b(khansi|khasi|khokla|kemmu|irumal|daggu|chuma|kashi)\b/gi, " cough ", "hi"],
  // Shortness of breath / breathing difficulty
  [/सांस\s*(लेने\s*में\s*)?(तकलीफ|फूलना|दिक्कत)|दम\s*लगना|ಉಸಿರಾಟದ\s*ತೊಂದರೆ|سانس\s*پھولنا|سانس\s*کی\s*تکلیف|ضيق\s*التنفس|மூச்சு\s*திணறல்|శ్వాస\s*తీసుకోవడంలో\s*ఇబ్బంది|ശ്വാസതടസ്സം|শ্বাসকষ্ট|\b(saans\s*(phoolna|ki\s*takleef|lene\s*mein\s*dikkat)|usirata\s*tondare|dam\s*lagna|mootchu\s*thinaral|shwasa\s*kosto|brething\s*problem|breathing\s*problem)\b/gi, " shortness of breath ", "hi"],
  // Chest pain
  [/सीने\s*में\s*दर्द|छाती\s*में\s*दर्द|छातित\s*दुखणे|ಎದೆ\s*ನೋವು|سینے\s*میں\s*درد|ألم\s*في\s*الصدر|நெஞ்சு\s*வலி|ఛాతీ\s*నొప్పి|നെഞ്ചുവേദന|বুকে\s*ব্যথা|\b(seene\s*(me|mein)?\s*dard|chhati\s*(me|mein)?\s*dard|ede\s*novu|edenovu|nenju\s*vali|chati\s*noppi|buke\s*byatha)\b/gi, " chest pain ", "hi"],
  // Dizziness
  [/चक्कर|चक्कर\s*आना|तळे|ತಲೆ\s*ಸುತ್ತು|ತಲೆ\s*ತಿರುಗುವುದು|چکر|دوخة|دوار|தலை\s*சுற்றல்|తల\s*తిరగడం|തലകറക്കം|মাথা\s*ঘোरा|\b(chakkar|chakar|tale\s*suttu|tala\s*suthu|thalai\s*sutral|head\s*(is\s*)?spinning)\b/gi, " dizziness ", "hi"],
  // Skin rash
  [/दाने|खुजली|चकत्ते|ಚರ್ಮದ\s*ದದ್ದು|ತುರಿಕೆ|خارش|طفح\s*جلدي|தோல்\s*அரிப்பு|దద్దుర్లు|ചൊറിച്ചിൽ|চুলকানি|\b(khujli|daane|chaktte|daddu|turike|kharish|chulkani)\b/gi, " skin rash ", "hi"],
  // Joint pain
  [/जोड़ों\s*(में\s*)?दर्द|सांधेदुखी|ಕೀಲು\s*ನೋವು|جوڑوں\s*کا\s*درد|ألم\s*المفاصل|மூட்டு\s*வலி|కీళ్ల\s*నొప్పులు|സന്ധിവേദന|গাঁটে\s*ব্যথা|\b(jodon\s*(ka|mein)?\s*dard|keelu\s*novu|sandhedukhi|moottu\s*vali)\b/gi, " joint pain ", "hi"],
  // Loss of appetite
  [/भूख\s*न\s*लगना|ಹಸಿವು\s*ಇಲ್ಲದಿರುವುದು|بھوک\s*نہ\s*لگنا|فقدان\s*الشهية|\b(bhookh\s*(nahi|na)\s*lagna|hasivu\s*illa)\b/gi, " loss of appetite ", "hi"],
  // Burning urination
  [/पेशाब\s*में\s*जलन|మూತ್ರ\s*ವಿಸರ್ಜನೆಯಲ್ಲಿ\s*ಉರಿ|پیشاب\s*میں\s*جلن|حرقة\s*البول|\b(peshab\s*(me|mein)?\s*jalan|mootra\s*uri)\b/gi, " burning urination ", "hi"],
  // Night sweats
  [/रात\s*(को|में)\s*पसीना|ರಾತ್ರಿ\s*ಬೆವರು|رات\s*کو\s*پسینہ|تعرق\s*ليلي|\b(raat\s*(ko|mein)\s*paseena|ratri\s*bevaru)\b/gi, " night sweats ", "hi"],
  // Weight loss
  [/वजन\s*कम\s*होना|ತೂಕ\s*ಇಳಿಕೆ|وزن\s*کم\s*ہونا|فقدان\s*الوزن|\b(wajan\s*kam\s*hona|tooka\s*ilike)\b/gi, " unexplained weight loss ", "hi"],
  // Sore throat
  [/गले\s*में\s*खराश|गला\s*खराब|ಗಂಟಲು\s*ನೋವು|گلے\s*میں\s*خراش|التهاب\s*الحلق|\b(gale\s*(me|mein)?\s*kharash|gala\s*kharab|gantalu\s*novu)\b/gi, " sore throat ", "hi"],
];

/* ─────────────── 3. Phonetic & Damerau-Levenshtein Fuzzy Vocabulary ─────────────── */

interface FuzzyLexiconEntry {
  term: string;
  symptomId: string;
  label: string;
  phonetic: string;
}

function phoneticKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/q/g, "k")
    .replace(/z/g, "s")
    .replace(/(.)\1+/g, "$1") // collapse repeated chars (e.g. vomitting -> vomiting, headeaache -> headeache)
    .replace(/[aeiou]+/g, ""); // consonant skeleton for phonetic comparison
}

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
      }
    }
  }
  return dp[m][n];
}

const RAW_FUZZY_VOCAB: [string, string, string][] = [
  ["headache", "headache", "Headache or head pain"],
  ["migraine", "headache", "Headache or head pain"],
  ["fever", "fever", "Fever or high temperature"],
  ["pyrexia", "fever", "Fever or high temperature"],
  ["vomiting", "nausea-vomiting", "Nausea and vomiting"],
  ["vomit", "nausea-vomiting", "Nausea and vomiting"],
  ["nausea", "nausea-vomiting", "Nausea and vomiting"],
  ["dizziness", "dizziness", "Dizziness or feeling lightheaded"],
  ["dizzy", "dizziness", "Dizziness or feeling lightheaded"],
  ["vertigo", "dizziness", "Dizziness or feeling lightheaded"],
  ["weakness", "fatigue-profound", "Extreme tiredness or exhaustion"],
  ["fatigue", "fatigue-profound", "Extreme tiredness or exhaustion"],
  ["tiredness", "fatigue-profound", "Extreme tiredness or exhaustion"],
  ["stomach", "abdominal-pain-general", "Stomach pain or belly cramps"],
  ["abdominal", "abdominal-pain-general", "Stomach pain or belly cramps"],
  ["diarrhea", "diarrhea-chronic", "Persistent loose watery stools or changes in bowel habits"],
  ["cough", "cough-general", "Cough or chest congestion"],
  ["coughing", "cough-general", "Cough or chest congestion"],
  ["breathing", "shortness-of-breath", "Shortness of breath or breathing difficulty"],
  ["breathless", "shortness-of-breath", "Shortness of breath or breathing difficulty"],
  ["dyspnea", "shortness-of-breath", "Shortness of breath or breathing difficulty"],
  ["wheezing", "wheezing", "Whistling or wheezing sound when breathing"],
  ["swelling", "swelling-legs", "Swelling in ankles, legs, or feet"],
  ["jaundice", "jaundice", "Yellowing of the skin or eyes"],
  ["seizure", "seizure", "Seizure or convulsions"],
  ["palpitations", "palpitations", "Racing, pounding, or fluttering heartbeat"],
  ["tremors", "tremors", "Shaking hands or body tremors"],
  ["rash", "skin-rash", "Skin rash, spots, or red patches"],
  ["chills", "chills", "Chills and shivering"],
  ["shivering", "chills", "Chills and shivering"],
  ["swallowing", "dysphagia", "Difficulty swallowing food or liquids"],
  ["urination", "dysuria-burning", "Burning or painful urination"],
  ["anxiety", "severe-anxiety", "Overwhelming anxiety, panic attacks, or constant worry"],
  ["depression", "depressed-mood", "Persistent sadness, hopelessness, or loss of interest"],
  ["fainting", "loss-of-consciousness", "Fainting or loss of consciousness"],
  ["bleeding", "bleeding-general", "Abnormal bleeding"],
  ["sweating", "sweating", "Sweating or cold sweats"],
];

const FUZZY_LEXICON: FuzzyLexiconEntry[] = RAW_FUZZY_VOCAB.map(([term, symptomId, label]) => ({
  term,
  symptomId,
  label,
  phonetic: phoneticKey(term),
}));

const STOPWORDS = new Set([
  "have", "having", "feel", "feeling", "since", "from", "days", "weeks", "months",
  "hours", "with", "without", "pain", "ache", "problem", "issue", "severe", "mild",
  "moderate", "very", "much", "also", "some", "sometimes", "body", "chest", "head",
  "eyes", "behind", "throat", "urine", "stool", "blood", "skin", "joint", "joints",
  "high", "little", "more", "than", "today", "yesterday", "morning", "night",
  "breath", "hurts", "hurt", "loss", "appetite", "shortness", "abdominal",
  // Regional pronouns / auxiliaries / postpositions
  "muje", "mujhe", "nange", "nanage", "mala", "rahi", "raha", "rahe", "hai", "hain",
  "ide", "illa", "aahe", "ahe", "nahi", "nahin", "mattu", "aur", "bhi", "par",
  "din", "dina", "mein", "kar", "lag", "hona", "ho", "mere", "meri", "mera", "tumba",
]);

/**
 * Normalizes multilingual input, translates regional terms into canonical English
 * clinical text, and performs Damerau-Levenshtein + phonetic fuzzy matching.
 */
export function normalizeMultilingualInput(rawInput: string): MultilingualParseResult {
  const { primary, all } = detectLanguages(rawInput);
  let text = rawInput.trim();

  // Step 1: Replace native-script & Romanized regional clinical phrases
  for (const [re, replacement] of MULTILINGUAL_SYNONYM_MAP) {
    text = text.replace(re, replacement);
  }

  // Normalize extra whitespace
  text = text.replace(/\s+/g, " ").trim();

  // Step 2: Fuzzy & phonetic spell-correction on remaining English tokens
  const fuzzyInterpretations: FuzzyInterpretation[] = [];
  const uncertainInterpretations: FuzzyInterpretation[] = [];

  // Handle multi-word informal phrases first
  const INFORMAL_PHRASES: [RegExp, string][] = [
    [/\bbre[ae]?th(ing|e)?\s*(problem|issue|trouble|hard)\b/gi, "shortness of breath"],
    [/\bstom[aeu]k\s*(pain|ache|problem)?\b/gi, "stomach pain"],
    [/\bloose\s*motions?\b/gi, "diarrhea"],
    [/\bbody\s*pain\b/gi, "body ache"],
    [/\bhead\s*pain\b/gi, "headache"],
    [/\bchest\s*hurts?\b/gi, "chest pain"],
    [/\bno\s*appetite\b/gi, "loss of appetite"],
  ];
  for (const [re, rep] of INFORMAL_PHRASES) {
    text = text.replace(re, rep);
  }

  const tokens = text.split(/(\s+|[,;.!?]+)/);
  const correctedTokens = tokens.map((tok) => {
    const clean = tok.toLowerCase().replace(/[^a-z]/g, "");
    if (!clean || clean.length < 4 || STOPWORDS.has(clean)) return tok;

    // Exact match in vocabulary? No correction needed
    if (FUZZY_LEXICON.some((entry) => entry.term === clean)) return tok;

    const tokPhonetic = phoneticKey(clean);
    let bestEntry: FuzzyLexiconEntry | null = null;
    let bestDist = Infinity;
    let phoneticHit = false;

    for (const entry of FUZZY_LEXICON) {
      const dist = damerauLevenshtein(clean, entry.term);
      const maxAllowed = entry.term.length <= 4 ? 1 : entry.term.length <= 7 ? 2 : 3;
      const isPhoneticMatch = tokPhonetic.length >= 3 && tokPhonetic === entry.phonetic;

      if (dist <= maxAllowed || (isPhoneticMatch && dist <= maxAllowed + 1)) {
        const effectiveDist = isPhoneticMatch ? Math.min(dist, 1) : dist;
        if (effectiveDist < bestDist) {
          bestDist = effectiveDist;
          bestEntry = entry;
          phoneticHit = isPhoneticMatch;
        }
      }
    }

    if (bestEntry) {
      const confidence: "high" | "uncertain" =
        bestDist <= 1 || (phoneticHit && bestDist <= 2) ? "high" : "uncertain";
      const interp: FuzzyInterpretation = {
        originalPhrase: clean,
        normalizedSymptomId: bestEntry.symptomId,
        normalizedLabel: bestEntry.label,
        confidence,
        editDistance: bestDist,
        languageHint: primary,
      };
      fuzzyInterpretations.push(interp);
      if (confidence === "uncertain") {
        uncertainInterpretations.push(interp);
      }
      return bestEntry.term;
    }

    return tok;
  });

  return {
    detectedLanguage: primary,
    detectedLanguages: all,
    normalizedEnglishText: correctedTokens.join("").replace(/\s+/g, " ").trim(),
    fuzzyInterpretations,
    uncertainInterpretations,
  };
}
