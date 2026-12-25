"use client";

import * as React from "react";
import Link from "next/link";
import {
  Mic,
  Square,
  Keyboard,
  AlertTriangle,
  PhoneCall,
  RotateCcw,
  ClipboardEdit,
  Check,
  X,
  Activity,
  ArrowRight,
  ShieldAlert,
  Info,
  BookOpen,
  Globe,
} from "lucide-react";
import { useStore } from "@/lib/store";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";
import { PageHeader } from "@/components/ui/misc";

/* ─────────────── types from the API ─────────────── */

export interface MatchedConditionUI {
  id: string;
  name: string;
  icd11Code?: string;
  category?: string;
  department: string;
  specialty?: string;
  urgency: "emergency" | "urgent" | "routine";
  supportLevel?: "Strong symptom match" | "Moderate symptom match" | "Limited symptom match";
  description: string;
  whyConsidered?: string;
  matchScore: number;
  matchedSymptoms: string[];
  otherSymptoms: string[];
  missingClassicSymptoms?: string[];
  cancerWarningSigns?: string[];
  nextSteps: string;
  cancerSafetyDisclaimer?: string;
  requiresBiopsyOrImaging?: boolean;
  sources?: string[];
}

export interface AvailableDoctorUI {
  id: string;
  name: string;
  specialty: string;
  department: string;
  qualification: string;
  room: string;
  experienceYears: number;
  rating?: number;
  shift?: string;
  availableSlotsToday?: string[];
  consultationFeeInr?: number | null;
}

interface AnalysisResult {
  id: string;
  analysis: {
    detectedLanguage?: string;
    detectedLanguages?: string[];
    normalizedText?: string;
    uncertainInterpretations?: {
      originalPhrase: string;
      normalizedSymptomId: string;
      normalizedLabel: string;
      confidence: "high" | "uncertain";
    }[];
    insufficientInformation?: boolean;
    urgency: "emergency" | "urgent" | "routine";
    urgencyReason: string;
    suggestedSpecialtyId?: string;
    suggestedSpecialty?: string;
    alternativeSpecialties?: string[];
    suggestedDepartment: string;
    alternativeDepartments: string[];
    doctorRecommendation?: {
      specialtyName: string;
      reasonForRecommendation: string;
      whyAppropriate: string;
      preferGeneralPhysicianFirst: boolean;
      consultationUrgency: "emergency" | "urgent" | "routine";
    };
    possibleConditions?: MatchedConditionUI[];
    cancerWarningsDetected?: { symptomId: string; warningName: string; advice: string }[];
    symptoms: { id?: string; name: string; negated: boolean; text: string; duration?: string }[];
    negated: string[];
    duration?: string;
    severity?: string;
    followUpQuestions: {
      id: string;
      question: string;
      reason: string;
      clarifiesSymptomId?: string;
    }[];
    explanation: string;
    kbMetadata?: {
      totalDiseases: number;
      totalSymptoms: number;
      icd11Standard: string;
      version: string;
      modelVersion?: string;
    };
    version: string;
  };
  recommendedSpecialty?: string;
  specialistAvailableInHospital?: boolean;
  doctorRecommendationNote?: string | null;
  doctor: AvailableDoctorUI | null;
  availableDoctors?: AvailableDoctorUI[];
  disclaimer: string;
}

const LANGUAGE_DISPLAY: Record<string, string> = {
  en: "English",
  hi: "Hindi / Hinglish",
  kn: "Kannada / Kanglish",
  ur: "Urdu",
  ar: "Arabic",
  ta: "Tamil",
  te: "Telugu",
  ml: "Malayalam",
  mr: "Marathi",
  bn: "Bengali",
  mixed: "Multilingual / Code-Mixed",
};

const SPEECH_LANG_OPTIONS = [
  { code: "en-US", label: "Auto / English (India/US)" },
  { code: "hi-IN", label: "हिन्दी (Hindi)" },
  { code: "kn-IN", label: "ಕನ್ನಡ (Kannada)" },
  { code: "ur-IN", label: "اردو (Urdu)" },
  { code: "ar-SA", label: "العربية (Arabic)" },
  { code: "ta-IN", label: "தமிழ் (Tamil)" },
  { code: "te-IN", label: "తెలుగు (Telugu)" },
  { code: "ml-IN", label: "മലയാളം (Malayalam)" },
  { code: "mr-IN", label: "मराठी (Marathi)" },
  { code: "bn-IN", label: "বাংলা (Bengali)" },
];

/* ─────────────── speech recognition hook ─────────────── */

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
interface SpeechRecognitionEvent {
  resultIndex: number;
  results: { length: number; [i: number]: { isFinal: boolean; 0: { transcript: string } } };
}

function getRecognition(): SpeechRecognitionLike | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  const Ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as
    | (new () => SpeechRecognitionLike)
    | undefined;
  return Ctor ? new Ctor() : null;
}

/* ─────────────── main page ─────────────── */

export default function SymptomCheckPage() {
  const doctors = useStore((s) => s.doctors);
  const toast = useStore((s) => s.toast);

  const [text, setText] = React.useState("");
  const [confirmedExtraSymptoms, setConfirmedExtraSymptoms] = React.useState<string[]>([]);
  const [removedSymptomIds, setRemovedSymptomIds] = React.useState<string[]>([]);
  const [followUpNote, setFollowUpNote] = React.useState("");
  const [listening, setListening] = React.useState(false);
  const [speechError, setSpeechError] = React.useState<string | null>(null);
  const [supported, setSupported] = React.useState(true);
  const [lang, setLang] = React.useState("en-US");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<AnalysisResult | null>(null);
  const [inputMode, setInputMode] = React.useState<"text" | "voice">("text");
  const [editedAfter, setEditedAfter] = React.useState(false);
  const [listRefresh, setListRefresh] = React.useState(0);

  const isListeningRef = React.useRef(false);
  const recRef = React.useRef<SpeechRecognitionLike | null>(null);
  const baseRef = React.useRef("");

  React.useEffect(() => {
    const rec = getRecognition();
    setSupported(rec !== null || typeof window === "undefined" ? true : false);
    const w = window as unknown as Record<string, unknown>;
    if (!(w.SpeechRecognition || w.webkitSpeechRecognition)) setSupported(false);

    return () => {
      isListeningRef.current = false;
      if (recRef.current) {
        try {
          recRef.current.abort();
        } catch {}
      }
    };
  }, []);

  function stopRecognition() {
    isListeningRef.current = false;
    setListening(false);
    if (recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        try {
          recRef.current.abort();
        } catch {}
      }
      recRef.current = null;
    }
  }

  async function startRecognition() {
    setSpeechError(null);
    setResult(null);

    if (recRef.current) {
      try {
        recRef.current.abort();
      } catch {}
      recRef.current = null;
    }

    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch (micErr: unknown) {
        const errName = (micErr as { name?: string })?.name;
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          setSpeechError("Microphone permission was denied. Please allow microphone access in your browser address bar.");
          setListening(false);
          isListeningRef.current = false;
          return;
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          setSpeechError("No microphone hardware was detected. Please connect a microphone or type your symptoms.");
          setListening(false);
          isListeningRef.current = false;
          return;
        }
      }
    }

    const rec = getRecognition();
    if (!rec) {
      setSupported(false);
      setSpeechError("Voice recognition is not supported in this browser. Please use Google Chrome or Microsoft Edge, or type your symptoms.");
      return;
    }

    baseRef.current = text.trim();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (e: SpeechRecognitionEvent) => {
      let sessionTranscript = "";
      for (let i = 0; i < e.results.length; i++) {
        sessionTranscript += e.results[i][0].transcript + " ";
      }
      sessionTranscript = sessionTranscript.trim();
      if (sessionTranscript) {
        setInputMode("voice");
        setEditedAfter(false);
        const combined = baseRef.current
          ? `${baseRef.current} ${sessionTranscript}`
          : sessionTranscript;
        setText(combined);
      }
    };

    rec.onerror = (e) => {
      if (e.error === "no-speech") return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setSpeechError("Microphone access is blocked. Please allow microphone permissions in your browser address bar.");
        isListeningRef.current = false;
        setListening(false);
      } else if (e.error === "network") {
        setSpeechError("Voice recognition network service is temporarily unavailable. You can type your symptoms instead.");
        isListeningRef.current = false;
        setListening(false);
      } else if (e.error !== "aborted") {
        setSpeechError(`Microphone notice (${e.error}). You can continue typing your symptoms.`);
        isListeningRef.current = false;
        setListening(false);
      }
    };

    rec.onend = () => {
      if (isListeningRef.current) {
        try {
          rec.start();
        } catch {
          isListeningRef.current = false;
          setListening(false);
        }
      } else {
        setListening(false);
      }
    };

    recRef.current = rec;
    isListeningRef.current = true;
    try {
      rec.start();
      setListening(true);
    } catch (err) {
      setSpeechError(err instanceof Error ? err.message : "Could not start the microphone.");
      isListeningRef.current = false;
      setListening(false);
    }
  }

  function reset() {
    baseRef.current = "";
    setText("");
    setConfirmedExtraSymptoms([]);
    setRemovedSymptomIds([]);
    setFollowUpNote("");
    setResult(null);
    setSpeechError(null);
    setEditedAfter(false);
    stopRecognition();
  }

  async function runAssessment(
    transcriptOverride?: string,
    extraAdd?: string[],
    extraNeg?: string[]
  ) {
    const activeTranscript = (transcriptOverride ?? text).trim();
    const activeExtra = extraAdd ?? confirmedExtraSymptoms;
    const activeNeg = extraNeg ?? removedSymptomIds;

    if (activeTranscript.length < 2 && activeExtra.length === 0) {
      toast({
        title: "Please describe your symptoms first.",
        variant: "destructive",
      });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/symptom-assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: activeTranscript,
          symptoms: activeExtra,
          negatedSymptoms: activeNeg,
          inputMode,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast({ title: err.error ?? "Could not analyze your symptoms.", variant: "destructive" });
        setBusy(false);
        return;
      }
      const data = (await res.json()) as AnalysisResult;
      setResult(data);
      setListRefresh((n) => n + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      toast({ title: "Network error — check your connection and try again.", variant: "destructive" });
    }
    setBusy(false);
  }

  function handleRemoveDetectedSymptom(symptomId?: string) {
    if (!symptomId) return;
    const nextNeg = Array.from(new Set([...removedSymptomIds, symptomId]));
    const nextPos = confirmedExtraSymptoms.filter((id) => id !== symptomId);
    setRemovedSymptomIds(nextNeg);
    setConfirmedExtraSymptoms(nextPos);
    void runAssessment(text, nextPos, nextNeg);
  }

  function handleConfirmSymptom(symptomId: string) {
    const nextPos = Array.from(new Set([...confirmedExtraSymptoms, symptomId]));
    const nextNeg = removedSymptomIds.filter((id) => id !== symptomId);
    setConfirmedExtraSymptoms(nextPos);
    setRemovedSymptomIds(nextNeg);
    void runAssessment(text, nextPos, nextNeg);
  }

  function handleFollowUpAnswer(clarifiesSymptomId: string | undefined, isYes: boolean) {
    if (!clarifiesSymptomId) return;
    if (isYes) {
      handleConfirmSymptom(clarifiesSymptomId);
    } else {
      handleRemoveDetectedSymptom(clarifiesSymptomId);
    }
  }

  function handleAddFollowUpText() {
    const extra = followUpNote.trim();
    if (!extra) return;
    const updated = `${text.trim()}, ${extra}`.replace(/^,\s*/, "");
    setText(updated);
    setFollowUpNote("");
    void runAssessment(updated, confirmedExtraSymptoms, removedSymptomIds);
  }

  const r = result;

  return (
    <>
      <PageHeader
        kicker="WHO ICD-11 & MedlinePlus Aligned · Multilingual AI"
        title="Multi-Symptom Clinical Decision Support"
        description="Describe your symptoms naturally in English, Hindi, Kannada, Urdu, Arabic, Tamil, Telugu, Malayalam, Marathi, or Bengali — even with typos or mixed languages."
      />

      {/* classification standard notice */}
      <Card className="mb-6 border-info/30 bg-info/5">
        <CardContent className="flex items-start gap-3 p-4 text-sm">
          <BookOpen className="mt-0.5 size-4 shrink-0 text-info" />
          <div className="space-y-1 text-muted-foreground">
            <p className="font-semibold text-foreground">
              Multilingual Clinical Intelligence (WHO ICD-11 & MedlinePlus Reference)
            </p>
            <p>
              Evaluates all reported symptoms together using multilingual NLP, spelling normalization, a trained multi-symptom differential model, and clinical safety rules. This is decision support, not a medical diagnosis.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* ══════════ INPUT FORM (Always visible) ══════════ */}
      <Card className="mb-6">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between text-base">
            <span>Describe your symptoms</span>
            <span className="text-xs font-normal text-muted-foreground">
              {editedAfter ? "edited by you" : inputMode === "voice" ? "from voice" : "typed"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <textarea
            className="min-h-32 w-full rounded border border-border bg-card px-3.5 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
            placeholder='Type or speak in any supported language, e.g. "I have headch, fever and body pain for 3 days" or "Muje 3 din se bukhar aur sar dard hai" or "Nange tale novu ide mattu jwara ide"'
            value={text}
            maxLength={2000}
            onChange={(e) => {
              setText(e.target.value);
              setInputMode(e.target.value ? inputMode : "text");
              setEditedAfter(true);
              stopRecognition();
            }}
            aria-label="Describe your symptoms"
          />

          {/* mic & language controls */}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant={listening ? "destructive" : "outline"}
              onClick={listening ? stopRecognition : startRecognition}
              disabled={!supported}
              aria-label={listening ? "Stop recording" : "Start recording"}
            >
              {listening ? <Square className="size-4" /> : <Mic className="size-4" />}
              {listening ? "Stop" : "Speak symptoms"}
            </Button>
            {listening && (
              <span className="flex items-center gap-2 text-sm text-destructive" role="status">
                <span className="size-2 animate-pulse rounded-full bg-destructive" /> Listening… speak now
              </span>
            )}
            <select
              className="rounded border border-border bg-card px-2 py-1.5 text-xs"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              aria-label="Preferred language"
            >
              {SPEECH_LANG_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
            {!supported && (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Keyboard className="size-3.5" /> Voice not supported here — typing works everywhere.
              </span>
            )}
          </div>

          {speechError && (
            <p className="rounded border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning" role="alert">
              {speechError}
            </p>
          )}

          <div className="flex items-center justify-between pt-2 border-t">
            <p className="text-xs text-muted-foreground">
              {text.length}/2000 characters · supports 10 languages & mixed input
            </p>
            <div className="flex items-center gap-2">
              {r && (
                <Button type="button" variant="outline" onClick={reset} disabled={busy}>
                  <RotateCcw className="size-4" /> Clear
                </Button>
              )}
              <Button
                onClick={() => runAssessment()}
                disabled={busy || text.trim().length < 2}
                className="font-semibold"
              >
                {busy ? "Evaluating clinical profile…" : r ? "Re-evaluate Symptoms" : "Evaluate Symptoms"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ══════════ RESULTS VIEW ══════════ */}
      {r && (
        <div className="mb-8 space-y-6">
          {/* Emergency Alert Banner (Priority 1) */}
          {r.analysis.urgency === "emergency" && (
            <Card className="border-2 border-destructive bg-destructive/10 shadow-lg">
              <CardContent className="space-y-3 p-6">
                <div className="flex items-center gap-3 text-destructive">
                  <AlertTriangle className="size-6 shrink-0 animate-bounce" />
                  <h3 className="text-lg font-bold uppercase tracking-wider">
                    Critical Emergency: Immediate Hospital Care Required
                  </h3>
                </div>
                <p className="text-sm font-medium text-foreground">
                  {r.analysis.urgencyReason}
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <a
                    href="tel:112"
                    className="inline-flex items-center gap-2 rounded bg-destructive px-5 py-2.5 text-sm font-semibold uppercase tracking-wider text-destructive-foreground shadow hover:bg-destructive/90 transition-colors"
                  >
                    <PhoneCall className="size-4" /> Call 112 (India Emergency)
                  </a>
                  <p className="text-xs font-semibold text-destructive">
                    Do not wait for a routine appointment. Proceed immediately to the nearest Emergency Center.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Cancer Warning Signs Safety Alert */}
          {r.analysis.cancerWarningsDetected && r.analysis.cancerWarningsDetected.length > 0 && (
            <Card className="border border-amber-500/50 bg-amber-500/10 shadow-sm">
              <CardContent className="space-y-3 p-5">
                <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <h4 className="font-bold uppercase tracking-wider text-sm">
                    Clinical Warning Sign Screening Alert
                  </h4>
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.analysis.cancerWarningsDetected.map((w) => (
                    <Badge
                      key={w.symptomId}
                      className="bg-amber-500/20 text-amber-950 dark:text-amber-100 border-amber-500/40 text-xs py-1"
                    >
                      Warning: {w.warningName}
                    </Badge>
                  ))}
                </div>
                <div className="rounded border border-amber-500/30 bg-background/80 p-3 text-xs leading-relaxed text-muted-foreground">
                  <span className="font-semibold text-foreground">Important Clinical Safety Notice: </span>
                  Symptoms alone can <span className="font-semibold">never confirm or rule out cancer</span>. Many warning signs are caused by benign conditions, but timely examination, imaging, or biopsy by a specialist is advised.
                </div>
              </CardContent>
            </Card>
          )}

          {/* Detected Symptoms & Patient Confirmation / Correction Bar */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Globe className="size-4 text-primary" />
                  <span>Detected Symptoms (Click × to remove if misunderstood)</span>
                </CardTitle>
                {r.analysis.detectedLanguage && (
                  <Badge variant="outline" className="text-xs">
                    Language: {LANGUAGE_DISPLAY[r.analysis.detectedLanguage] ?? r.analysis.detectedLanguage}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {r.analysis.symptoms.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {r.analysis.symptoms.map((s) => (
                    <span
                      key={s.id ?? s.name}
                      className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-xs font-medium text-foreground"
                    >
                      <Check className="size-3 text-primary" />
                      {s.name}
                      {s.duration && <span className="text-muted-foreground">({s.duration})</span>}
                      {s.id && (
                        <button
                          type="button"
                          onClick={() => handleRemoveDetectedSymptom(s.id)}
                          disabled={busy}
                          className="ml-0.5 text-muted-foreground hover:text-destructive"
                          aria-label={`Remove ${s.name}`}
                          title="Remove if misunderstood"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No specific symptoms were recognized yet. Please clarify below or edit your description.
                </p>
              )}

              {r.analysis.negated.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="font-semibold">Reported as absent:</span>
                  {r.analysis.negated.map((neg) => (
                    <Badge key={neg} variant="outline" className="text-xs line-through opacity-75">
                      {neg}
                    </Badge>
                  ))}
                </div>
              )}

              {/* Uncertain fuzzy spelling clarification */}
              {r.analysis.uncertainInterpretations && r.analysis.uncertainInterpretations.length > 0 && (
                <div className="rounded border border-info/30 bg-info/5 p-3 space-y-2 text-xs">
                  <p className="font-semibold text-foreground">
                    Please confirm uncertain spelling interpretations:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {r.analysis.uncertainInterpretations.map((u) => (
                      <div key={u.originalPhrase} className="flex items-center gap-2 rounded border bg-card px-2.5 py-1.5">
                        <span>
                          Did &ldquo;{u.originalPhrase}&rdquo; mean{" "}
                          <strong>{u.normalizedLabel}</strong>?
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => handleConfirmSymptom(u.normalizedSymptomId)}
                          disabled={busy}
                        >
                          Yes
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => handleRemoveDetectedSymptom(u.normalizedSymptomId)}
                          disabled={busy}
                        >
                          No
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Possible Conditions & Differential Analysis */}
          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="size-5 text-primary" />
                  <CardTitle className="text-lg">Plausible Differential Conditions</CardTitle>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs font-mono">
                    WHO ICD-11 + ML Differential
                  </Badge>
                  <Badge
                    variant={
                      r.analysis.urgency === "emergency"
                        ? "destructive"
                        : r.analysis.urgency === "urgent"
                          ? "warning"
                          : "outline"
                    }
                    className="uppercase tracking-wider text-[11px]"
                  >
                    Triage: {r.analysis.urgency}
                  </Badge>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Based on your combined symptoms. Support levels reflect clinical pattern alignment, not a guaranteed diagnosis.
              </p>
            </CardHeader>
            <CardContent className="space-y-5 p-6">
              {r.analysis.possibleConditions && r.analysis.possibleConditions.length > 0 ? (
                <div className="space-y-4">
                  {r.analysis.possibleConditions.map((cond, idx) => (
                    <div
                      key={cond.id}
                      className="rounded-lg border border-border bg-card p-5 shadow-sm transition-all hover:border-primary/40 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-muted-foreground">
                            Condition {idx + 1}:
                          </span>
                          <h4 className="font-serif text-lg font-bold text-foreground">
                            {cond.name}
                          </h4>
                          {cond.icd11Code && (
                            <Badge variant="secondary" className="font-mono text-xs">
                              ICD-11: {cond.icd11Code}
                            </Badge>
                          )}
                          {cond.supportLevel && (
                            <Badge
                              variant={cond.supportLevel === "Strong symptom match" ? "default" : "outline"}
                              className="text-xs"
                            >
                              {cond.supportLevel}
                            </Badge>
                          )}
                        </div>
                        <Badge variant="secondary" className="text-xs font-semibold">
                          Specialty: {cond.department}
                        </Badge>
                      </div>

                      <p className="text-sm text-foreground/90 leading-relaxed">
                        {cond.description}
                      </p>

                      {cond.whyConsidered && (
                        <p className="text-xs text-muted-foreground">
                          <strong className="text-foreground">Why considered:</strong> {cond.whyConsidered}
                        </p>
                      )}

                      {/* Supporting symptoms */}
                      {cond.matchedSymptoms.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                            Supporting symptoms:
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {cond.matchedSymptoms.map((sym) => (
                              <Badge
                                key={sym}
                                className="bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1 text-xs py-0.5"
                              >
                                <Check className="size-3" /> {sym}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Missing / Clarifying symptoms */}
                      {cond.missingClassicSymptoms && cond.missingClassicSymptoms.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                            Missing / clarifying symptoms:
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {cond.missingClassicSymptoms.map((sym) => (
                              <Badge
                                key={sym}
                                variant="outline"
                                className="text-xs text-muted-foreground border-dashed"
                              >
                                {sym}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}

                      {cond.cancerSafetyDisclaimer && (
                        <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                          {cond.cancerSafetyDisclaimer}
                        </div>
                      )}

                      <div className="rounded border border-primary/20 bg-primary/5 p-3 text-xs leading-relaxed">
                        <span className="font-semibold text-primary">Recommended Next Step: </span>
                        <span className="text-foreground/90">{cond.nextSteps}</span>
                        {cond.sources && cond.sources.length > 0 && (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Reference: {cond.sources.join(" · ")}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-border bg-muted/30 p-5 text-sm text-muted-foreground space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-foreground">
                    <Info className="size-4 text-info" />
                    <span>Insufficient Information / Inconclusive</span>
                  </div>
                  <p>{r.analysis.explanation}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Interactive Follow-Up Questions (Never shown in emergencies) */}
          {r.analysis.followUpQuestions.length > 0 && r.analysis.urgency !== "emergency" && (
            <Card className="border-amber-500/30 bg-amber-500/5">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                  <ClipboardEdit className="size-4" /> Clarifying Questions to Refine Your Assessment
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.analysis.followUpQuestions.map((q) => (
                  <div
                    key={q.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-500/20 bg-card p-3 text-xs"
                  >
                    <div>
                      <p className="font-medium text-foreground">{q.question}</p>
                      <p className="text-muted-foreground">{q.reason}</p>
                    </div>
                    {q.clarifiesSymptomId && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-3 text-xs"
                          onClick={() => handleFollowUpAnswer(q.clarifiesSymptomId, true)}
                          disabled={busy}
                        >
                          Yes
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-3 text-xs"
                          onClick={() => handleFollowUpAnswer(q.clarifiesSymptomId, false)}
                          disabled={busy}
                        >
                          No
                        </Button>
                      </div>
                    )}
                  </div>
                ))}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    className="h-9 flex-1 rounded border border-border bg-card px-3 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    placeholder='Add duration, severity, or more details (e.g. "for 3 days, severe")'
                    value={followUpNote}
                    onChange={(e) => setFollowUpNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddFollowUpText();
                      }
                    }}
                  />
                  <Button
                    size="sm"
                    onClick={handleAddFollowUpText}
                    disabled={busy || !followUpNote.trim()}
                  >
                    Recalculate
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Recommended Doctor & Real Hospital Clinician */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Recommended Doctor Specialty
                  </CardTitle>
                  <Badge
                    variant={
                      (r.analysis.doctorRecommendation?.consultationUrgency ?? r.analysis.urgency) === "emergency"
                        ? "destructive"
                        : (r.analysis.doctorRecommendation?.consultationUrgency ?? r.analysis.urgency) === "urgent"
                          ? "warning"
                          : "outline"
                    }
                    className="uppercase text-[10px]"
                  >
                    {r.analysis.doctorRecommendation?.consultationUrgency ?? r.analysis.urgency} consultation
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <p className="font-serif text-2xl font-bold text-foreground">
                  {r.analysis.doctorRecommendation?.specialtyName ??
                    r.recommendedSpecialty ??
                    r.analysis.suggestedSpecialty ??
                    r.analysis.suggestedDepartment}
                </p>
                {r.analysis.doctorRecommendation?.reasonForRecommendation && (
                  <p className="text-xs text-foreground/90 leading-relaxed">
                    <span className="font-semibold">Reason: </span>
                    {r.analysis.doctorRecommendation.reasonForRecommendation}
                  </p>
                )}
                {r.analysis.doctorRecommendation?.whyAppropriate && (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <span className="font-semibold text-foreground">Why appropriate: </span>
                    {r.analysis.doctorRecommendation.whyAppropriate}
                  </p>
                )}
                {r.analysis.doctorRecommendation?.preferGeneralPhysicianFirst && (
                  <p className="rounded border border-info/30 bg-info/5 p-2 text-xs text-muted-foreground">
                    An initial <strong className="text-foreground">General Physician</strong> consultation is preferable to evaluate nonspecific symptoms before specialist referral.
                  </p>
                )}
                {(r.analysis.alternativeSpecialties?.length ?? 0) > 0 && (
                  <p className="text-xs text-muted-foreground pt-1">
                    <span className="font-semibold">Alternative specialties:</span>{" "}
                    {r.analysis.alternativeSpecialties!.join(", ")}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Available Hospital Clinician (CarePulse DB)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.doctorRecommendationNote && (
                  <p className="rounded border border-info/30 bg-info/5 p-2.5 text-xs text-muted-foreground">
                    {r.doctorRecommendationNote}
                  </p>
                )}
                {r.doctor ? (
                  <>
                    <div>
                      <p className="font-serif text-xl font-bold text-foreground">
                        {r.doctor.name}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {r.doctor.specialty} · {r.doctor.department} · {r.doctor.qualification} · Room {r.doctor.room} ·{" "}
                        {r.doctor.experienceYears} yrs experience
                      </p>
                      {typeof r.doctor.consultationFeeInr === "number" && (
                        <p className="text-xs font-medium text-foreground mt-1">
                          Consultation Fee: ₹{r.doctor.consultationFeeInr}
                        </p>
                      )}
                    </div>
                    {r.analysis.urgency !== "emergency" && (r.doctor.availableSlotsToday?.length ?? 0) > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Available Slots Today ({r.doctor.shift ?? "morning"} shift):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {r.doctor.availableSlotsToday!.map((slot) => (
                            <Badge key={slot} variant="outline" className="font-mono text-[11px]">
                              {slot}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                    {r.analysis.urgency !== "emergency" ? (
                      <Link
                        href={`/patient/appointments?dept=${encodeURIComponent(
                          r.doctor.department
                        )}`}
                        className="inline-flex h-9 items-center gap-1.5 rounded bg-primary px-4 text-xs font-semibold uppercase tracking-wider text-primary-foreground transition-colors hover:bg-primary/90"
                      >
                        Book an appointment <ArrowRight className="size-3.5" />
                      </Link>
                    ) : (
                      <p className="text-xs text-destructive font-semibold">
                        Emergency condition: Do not wait for a routine appointment — call 112 or proceed directly to the Emergency Center.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">
                      No doctor in <span className="font-semibold">{r.recommendedSpecialty ?? r.analysis.suggestedSpecialty ?? r.analysis.suggestedDepartment}</span> is currently listed in this hospital&apos;s directory.
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Please consult{" "}
                      <Link href="/patient/appointments?dept=General%20Medicine" className="text-primary underline">
                        General Medicine
                      </Link>{" "}
                      or contact the hospital front desk for an external referral.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Other available clinicians in this facility */}
          {r.availableDoctors && r.availableDoctors.length > 1 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                  Other available clinicians in {r.analysis.suggestedDepartment}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                  {r.availableDoctors
                    .filter((d) => d.id !== r.doctor?.id)
                    .map((doc) => (
                      <div
                        key={doc.id}
                        className="rounded border border-border p-3 space-y-1 text-sm bg-muted/10"
                      >
                        <p className="font-semibold text-foreground">{doc.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {doc.specialty} · {doc.experienceYears} yrs exp · Room {doc.room}
                        </p>
                        <Link
                          href={`/patient/appointments?dept=${encodeURIComponent(
                            doc.department
                          )}`}
                          className="inline-block text-xs font-semibold text-primary hover:underline pt-1"
                        >
                          Book appointment →
                        </Link>
                      </div>
                    ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Medical Disclaimer & Actions */}
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="rounded border border-border bg-muted/40 p-3 text-xs text-muted-foreground flex items-start gap-2">
                <ShieldAlert className="size-4 shrink-0 mt-0.5 text-primary" />
                <span>{r.disclaimer}</span>
              </div>

              <div className="flex flex-wrap gap-3">
                <Button variant="outline" onClick={reset}>
                  <RotateCcw className="size-4" /> Start new assessment
                </Button>
                <Button variant="ghost" onClick={() => setResult(null)}>
                  <ClipboardEdit className="size-4" /> Edit description & re-check
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* past assessments from DB */}
      <PastAssessments
        doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
        refreshKey={listRefresh}
      />
    </>
  );
}

/* ─────────────── past assessments list (real DB rows) ─────────────── */

interface AssessmentRow {
  id: string;
  suggestedDepartment: string;
  urgency: string;
  transcript: string;
  createdAt: string;
  doctorId: string | null;
}

function PastAssessments({
  doctors,
  refreshKey,
}: {
  doctors: { id: string; name: string }[];
  refreshKey: number;
}) {
  const [rows, setRows] = React.useState<AssessmentRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    fetch("/api/symptom-assessments")
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Failed to load");
        return res.json();
      })
      .then((d: { assessments: AssessmentRow[] }) => {
        if (alive) setRows(d.assessments);
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  if (error) return null;
  if (!rows || rows.length === 0) return null;

  return (
    <Card className="mt-8">
      <CardHeader className="pb-0">
        <CardTitle className="text-base">Your previous assessments</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-6">
        {rows.map((row) => (
          <div key={row.id} className="rounded border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  row.urgency === "emergency"
                    ? "destructive"
                    : row.urgency === "urgent"
                      ? "warning"
                      : "outline"
                }
              >
                {row.urgency}
              </Badge>
              <span className="font-semibold">{row.suggestedDepartment}</span>
              <span className="text-xs text-muted-foreground">
                {new Date(row.createdAt).toLocaleString()}
              </span>
              {row.doctorId && (
                <span className="text-xs text-muted-foreground">
                  · suggested {doctors.find((d) => d.id === row.doctorId)?.name ?? "doctor"}
                </span>
              )}
            </div>
            <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">“{row.transcript}”</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
