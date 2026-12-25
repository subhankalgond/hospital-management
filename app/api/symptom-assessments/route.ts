export const dynamic = "force-dynamic";

import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db";
import {
  symptomAssessments,
  doctors as doctorsT,
  patients as patientsT,
  appointments as appointmentsT,
} from "@/db/schema";
import { json, apiError, readJson, newId, requireAccount } from "@/lib/server/api";
import { recordAudit } from "@/lib/server/audit";
import { analyzeSymptoms, ANALYSIS_DISCLAIMER } from "@/lib/nlp/multi";
import { getSpecialtyDef } from "@/lib/medical-kb";

/** Per-account sliding-window rate limiter (max 30 assessments / 60s) */
const rateLimitBuckets = new Map<string, number[]>();
function isRateLimited(accountId: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const recent = (rateLimitBuckets.get(accountId) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= 30) {
    rateLimitBuckets.set(accountId, recent);
    return true;
  }
  recent.push(now);
  rateLimitBuckets.set(accountId, recent);
  return false;
}

/**
 * POST /api/symptom-assessments
 * Body: { transcript, inputMode?, patientId? }
 * - Patient accounts: patientId is forced to their own profile.
 * - Staff accounts: may pass patientId (registering on behalf), otherwise
 *   the assessment is stored unlinked to an encounter but still auditable.
 * Runs the analyzer server-side (patient text never reaches an external AI
 * provider) and persists structured output with the engine version.
 */
export async function POST(req: Request) {
  const guard = await requireAccount();
  if ("response" in guard) return guard.response;
  const account = guard.account;

  if (isRateLimited(account.id)) {
    return apiError("Too many symptom assessment requests. Please wait a minute and try again.", 429);
  }

  const body = await readJson<{
    transcript?: string;
    inputMode?: string;
    patientId?: string;
    symptoms?: string[];
    negatedSymptoms?: string[];
  }>(req);
  if (!body) return apiError("Invalid JSON body", 400);

  const rawSymptoms = Array.isArray(body.symptoms)
    ? body.symptoms.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : [];
  const rawNegated = Array.isArray(body.negatedSymptoms)
    ? body.negatedSymptoms.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : [];

  let transcript = (body.transcript ?? "").trim();
  if (!transcript && rawSymptoms.length === 0) {
    return apiError("Please describe at least one symptom", 400);
  }
  if (!transcript && rawSymptoms.length > 0) {
    transcript = rawSymptoms.join(", ");
  }
  if (transcript.length > 2000) return apiError("transcript too long (max 2000 chars)", 400);

  const inputMode = body.inputMode === "voice" ? "voice" : "text";

  const targetPatientId =
    account.role === "patient"
      ? (account.patientId ?? null)
      : typeof body.patientId === "string" && body.patientId
        ? body.patientId
        : null;

  if (account.role === "patient" && !account.patientId) {
    return apiError("No patient profile linked to this account.", 403);
  }

  // 0. Fetch patient age & medical history from Supabase if linked
  let patientAge: number | undefined;
  let medicalHistory: string[] | undefined;
  if (targetPatientId) {
    try {
      const db = await getDb();
      const [pat] = await db
        .select({ dob: patientsT.dob, conditions: patientsT.conditions })
        .from(patientsT)
        .where(eq(patientsT.id, targetPatientId));
      if (pat?.dob) {
        const birth = new Date(pat.dob);
        if (!Number.isNaN(birth.getTime())) {
          const diffMs = Date.now() - birth.getTime();
          patientAge = Math.max(0, Math.floor(diffMs / (365.25 * 24 * 60 * 60 * 1000)));
        }
      }
      if (Array.isArray(pat?.conditions)) {
        medicalHistory = pat.conditions.map(String);
      }
    } catch {
      /* non-fatal */
    }
  }

  // 1. analyze with multilingual + ML + WHO ICD-11 clinical intelligence engine
  const analysis = analyzeSymptoms(transcript, rawSymptoms, rawNegated, {
    patientAge,
    medicalHistory,
  });

  // 2. Validated Disease-to-Specialty -> Real Doctor Database Lookup
  const specDef = getSpecialtyDef(analysis.suggestedSpecialtyId);
  let allDocs: (typeof doctorsT.$inferSelect)[] = [];
  try {
    const db = await getDb();
    allDocs = await db.select().from(doctorsT);
  } catch (err) {
    console.error("[symptom-assessments] Failed to query doctors from db:", err);
  }

  const targetDeptLower = specDef.hospitalDepartment.toLowerCase();
  const aliases = specDef.doctorSpecialtyAliases.map((a) => a.toLowerCase());

  // Match exact department or specialty aliases (case-insensitive)
  const exactSpecialists = allDocs.filter((d) => {
    const docDept = (d.department ?? "").toLowerCase();
    const docSpec = (d.specialty ?? "").toLowerCase();
    return (
      docDept === targetDeptLower ||
      aliases.some((alias) => docSpec.includes(alias) || docDept.includes(alias))
    );
  });

  const specialistAvailableInHospital = exactSpecialists.length > 0;

  let candidateDocs = exactSpecialists;
  let doctorRecommendationNote: string | null = null;

  if (!specialistAvailableInHospital && analysis.urgency !== "emergency") {
    const fallbackDeptLower = specDef.fallbackDepartment.toLowerCase();
    candidateDocs = allDocs.filter(
      (d) => (d.department ?? "").toLowerCase() === fallbackDeptLower
    );
    doctorRecommendationNote = `No ${specDef.title} is currently listed in this hospital's directory. Showing ${specDef.fallbackDepartment} clinicians for initial evaluation and specialist referral.`;
  }

  const sortedDocs = candidateDocs.sort(
    (a: typeof doctorsT.$inferSelect, b: typeof doctorsT.$inferSelect) =>
      b.rating - a.rating || b.experienceYears - a.experienceYears
  );
  const topDocs = sortedDocs.slice(0, 4);

  // Query today's booked appointments for these doctors to compute real available slots
  const todayIso = new Date().toISOString().slice(0, 10);
  const bookedByDoctor = new Map<string, Set<string>>();
  if (topDocs.length > 0 && analysis.urgency !== "emergency") {
    try {
      const db = await getDb();
      const appts = await db
        .select({ doctorId: appointmentsT.doctorId, time: appointmentsT.time })
        .from(appointmentsT)
        .where(
          and(
            inArray(appointmentsT.doctorId, topDocs.map((d) => d.id)),
            eq(appointmentsT.date, todayIso),
            ne(appointmentsT.status, "cancelled")
          )
        );
      for (const a of appts) {
        const s = bookedByDoctor.get(a.doctorId) ?? new Set<string>();
        s.add(a.time);
        bookedByDoctor.set(a.doctorId, s);
      }
    } catch {
      /* non-fatal */
    }
  }

  const shiftSlots = (shift: string): string[] => {
    if (shift === "evening") return ["14:00", "14:30", "15:00", "16:00", "16:30", "17:00"];
    if (shift === "night") return ["19:00", "19:30", "20:00", "20:30", "21:00"];
    return ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"];
  };

  const consultationFeeInr = process.env.APPOINTMENT_FEE_INR
    ? Number(process.env.APPOINTMENT_FEE_INR)
    : 500;

  const mapDoc = (d: typeof doctorsT.$inferSelect) => {
    const taken = bookedByDoctor.get(d.id) ?? new Set<string>();
    const availableSlotsToday = shiftSlots(d.shift).filter((t) => !taken.has(t)).slice(0, 4);
    return {
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      department: d.department,
      qualification: d.qualification,
      room: d.room,
      experienceYears: d.experienceYears,
      rating: d.rating,
      shift: d.shift,
      availableSlotsToday,
      consultationFeeInr: Number.isFinite(consultationFeeInr) ? consultationFeeInr : null,
    };
  };

  const availableDoctors = topDocs.map(mapDoc);
  const recommended = topDocs[0] ?? null;
  const recommendedMapped = availableDoctors[0] ?? null;

  const id = newId("SA-", 6);
  try {
    const db = await getDb();
    await db.insert(symptomAssessments).values({
      id,
      patientId: targetPatientId ?? "unlinked",
      doctorId: recommended?.id ?? null,
      transcript,
      inputMode,
      extracted: {
        detectedLanguage: analysis.detectedLanguage ?? "en",
        symptoms: analysis.symptoms,
        negated: analysis.negated,
        duration: analysis.duration ?? null,
        severity: analysis.severity ?? null,
        possibleConditions: analysis.possibleConditions,
        modelVersion: analysis.kbMetadata?.modelVersion ?? null,
        version: analysis.version,
      },
      suggestedDepartment: analysis.suggestedDepartment,
      alternativeDepartments: analysis.alternativeDepartments,
      urgency: analysis.urgency,
      urgencyNote: analysis.urgencyReason,
      followUpQuestions: analysis.followUpQuestions,
      engine: analysis.version,
    });

    await recordAudit(account, {
      action: "create",
      entity: "symptom-assessment",
      entityId: id,
      detail: `urgency=${analysis.urgency} dept=${analysis.suggestedDepartment} patient=${targetPatientId ?? "unlinked"}`,
    });
  } catch (err) {
    console.error("[symptom-assessments] Failed to persist assessment record to db:", err);
  }

  return json(
    {
      id,
      analysis,
      recommendedSpecialty: specDef.title,
      specialistAvailableInHospital,
      doctorRecommendationNote,
      doctor: recommendedMapped,
      availableDoctors,
      disclaimer: ANALYSIS_DISCLAIMER,
    },
    201
  );
}

/**
 * GET /api/symptom-assessments?patientId=...
 * - Patients: only their own rows.
 * - Doctors/admins: all rows, optionally filtered by patientId.
 */
export async function PATCH(req: Request) {
  const guard = await requireAccount();
  if ("response" in guard) return guard.response;
  const account = guard.account;
  if (account.role !== "doctor" && account.role !== "admin") {
    return apiError("Only clinicians can review assessments.", 403);
  }

  const body = await readJson<{ id?: string; outcome?: string; note?: string }>(req);
  const id = body?.id ?? "";
  const outcome = body?.outcome ?? "";
  if (!id) return apiError("Assessment id is required.", 422);
  if (!["agreed", "changed", "dismissed"].includes(outcome)) {
    return apiError("outcome must be agreed, changed or dismissed.", 422);
  }

  const db = await getDb();
  const rows = await db.select().from(symptomAssessments).where(eq(symptomAssessments.id, id)).limit(1);
  if (!rows[0]) return apiError("Assessment not found.", 404);

  await db
    .update(symptomAssessments)
    .set({
      reviewOutcome: outcome,
      reviewNote: (body?.note ?? "").toString().slice(0, 500) || null,
      reviewedBy: account.id,
      reviewedAt: new Date().toISOString(),
    })
    .where(eq(symptomAssessments.id, id));

  await recordAudit(account, {
    action: "update",
    entity: "symptom-assessment",
    entityId: id,
    detail: `review=${outcome}`,
  });

  return json({ ok: true });
}

/**
 * GET /api/symptom-assessments?patientId=...
 */
export async function GET(req: Request) {
  const guard = await requireAccount();
  if ("response" in guard) return guard.response;
  const account = guard.account;

  const db = await getDb();
  const url = new URL(req.url);
  const requested = url.searchParams.get("patientId");

  if (account.role === "patient") {
    const rows = await db
      .select()
      .from(symptomAssessments)
      .where(eq(symptomAssessments.patientId, account.patientId ?? "__none__"))
      .orderBy(desc(symptomAssessments.createdAt))
      .limit(50);
    return json({ assessments: rows });
  }

  if (account.role === "doctor" || account.role === "admin") {
    const rows = requested
      ? await db
        .select()
        .from(symptomAssessments)
        .where(eq(symptomAssessments.patientId, requested))
        .orderBy(desc(symptomAssessments.createdAt))
        .limit(100)
      : await db
        .select()
        .from(symptomAssessments)
        .orderBy(desc(symptomAssessments.createdAt))
        .limit(100);

    // Viewing a specific patient's assessments is audited.
    if (requested) {
      await recordAudit(account, {
        action: "view",
        entity: "symptom-assessment",
        entityId: requested,
        detail: `list row_count=${rows.length}`,
      });
    }
    return json({ assessments: rows });
  }

  return apiError("Forbidden", 403);
}
