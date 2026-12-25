-- CarePulse — Global Disease Knowledge Base, Multilingual Symptoms & RLS Migration
-- Non-destructive migration: creates/extends clinical KB tables alongside existing CarePulse tables.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Medical Specialties
CREATE TABLE IF NOT EXISTS public.medical_specialties (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  hospital_department TEXT NOT NULL,
  fallback_department TEXT NOT NULL DEFAULT 'General Medicine',
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  description TEXT NOT NULL DEFAULT ''
);

-- 2. Languages
CREATE TABLE IF NOT EXISTS public.languages (
  id TEXT PRIMARY KEY,
  language_code TEXT NOT NULL UNIQUE,
  language_name TEXT NOT NULL
);

-- 3. Diseases (WHO ICD-11 + NIH/NLM Catalog)
CREATE TABLE IF NOT EXISTS public.diseases (
  id TEXT PRIMARY KEY,
  disease_name TEXT NOT NULL,
  icd_code TEXT NOT NULL DEFAULT '',
  icd_standard TEXT NOT NULL DEFAULT 'WHO ICD-11',
  medical_category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  common_symptoms JSONB NOT NULL DEFAULT '[]'::jsonb,
  serious_symptoms JSONB NOT NULL DEFAULT '[]'::jsonb,
  risk_factors JSONB NOT NULL DEFAULT '[]'::jsonb,
  possible_complications JSONB NOT NULL DEFAULT '[]'::jsonb,
  prevention_information TEXT NOT NULL DEFAULT '',
  primary_specialty_id TEXT REFERENCES public.medical_specialties(id),
  urgency TEXT NOT NULL DEFAULT 'routine',
  review_status TEXT NOT NULL DEFAULT 'knowledge-base-only', -- clinically-validated | knowledge-base-only
  source TEXT NOT NULL DEFAULT 'WHO ICD-11 / MedlinePlus',
  source_version TEXT NOT NULL DEFAULT '2024-01',
  license TEXT NOT NULL DEFAULT '',
  last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS diseases_icd_idx ON public.diseases (icd_code);
CREATE INDEX IF NOT EXISTS diseases_category_idx ON public.diseases (medical_category);
CREATE INDEX IF NOT EXISTS diseases_review_status_idx ON public.diseases (review_status);

-- 4. Symptoms
CREATE TABLE IF NOT EXISTS public.symptoms (
  id TEXT PRIMARY KEY,
  standard_symptom_name TEXT NOT NULL,
  medical_term TEXT NOT NULL,
  patient_friendly_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'constitutional',
  body_location TEXT NOT NULL DEFAULT 'constitutional',
  is_emergency BOOLEAN NOT NULL DEFAULT FALSE,
  is_cancer_warning BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS symptoms_std_name_idx ON public.symptoms (standard_symptom_name);

-- 5. Symptom Synonyms & Multilingual Mappings
CREATE TABLE IF NOT EXISTS public.symptom_synonyms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  symptom_id TEXT NOT NULL REFERENCES public.symptoms(id) ON DELETE CASCADE,
  synonym TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  transliteration TEXT NOT NULL DEFAULT '',
  spelling_variation TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT symptom_synonyms_uniq UNIQUE (symptom_id, synonym, language)
);

CREATE INDEX IF NOT EXISTS symptom_synonyms_syn_idx ON public.symptom_synonyms (synonym);
CREATE INDEX IF NOT EXISTS symptom_synonyms_lang_idx ON public.symptom_synonyms (language);

-- 6. Disease-Symptom Associations
CREATE TABLE IF NOT EXISTS public.disease_symptoms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  disease_id TEXT NOT NULL REFERENCES public.diseases(id) ON DELETE CASCADE,
  symptom_id TEXT NOT NULL REFERENCES public.symptoms(id) ON DELETE CASCADE,
  association_type TEXT NOT NULL DEFAULT 'associated', -- core | associated | less_likely
  weight REAL NOT NULL DEFAULT 1.0,
  evidence_source TEXT NOT NULL DEFAULT 'WHO ICD-11 / MedlinePlus',
  CONSTRAINT disease_symptoms_uniq UNIQUE (disease_id, symptom_id)
);

CREATE INDEX IF NOT EXISTS disease_symptoms_disease_idx ON public.disease_symptoms (disease_id);
CREATE INDEX IF NOT EXISTS disease_symptoms_symptom_idx ON public.disease_symptoms (symptom_id);

-- 7. Patient Symptom Sessions & Items
CREATE TABLE IF NOT EXISTS public.symptom_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id TEXT NOT NULL,
  entered_symptoms TEXT NOT NULL,
  recognized_symptoms JSONB NOT NULL DEFAULT '[]'::jsonb,
  language TEXT NOT NULL DEFAULT 'en',
  urgency TEXT NOT NULL DEFAULT 'routine',
  suggested_specialty TEXT NOT NULL DEFAULT 'General Medicine',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS symptom_sessions_patient_idx ON public.symptom_sessions (patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.symptom_session_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.symptom_sessions(id) ON DELETE CASCADE,
  symptom_id TEXT REFERENCES public.symptoms(id),
  raw_phrase TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'present', -- present | absent | historical | possible
  duration TEXT,
  severity TEXT
);

-- 8. Dataset Import Logs
CREATE TABLE IF NOT EXISTS public.dataset_import_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_name TEXT NOT NULL,
  source TEXT NOT NULL,
  version TEXT NOT NULL,
  records_imported INTEGER NOT NULL DEFAULT 0,
  failed_records INTEGER NOT NULL DEFAULT 0,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Row Level Security (RLS) Policies
ALTER TABLE public.medical_specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.languages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diseases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.symptoms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.symptom_synonyms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disease_symptoms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.symptom_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.symptom_session_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dataset_import_logs ENABLE ROW LEVEL SECURITY;

-- Reference tables: read-only for authenticated/anon users; writes restricted to service_role/admin
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'diseases' AND policyname = 'diseases_read_all') THEN
    CREATE POLICY diseases_read_all ON public.diseases FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'symptoms' AND policyname = 'symptoms_read_all') THEN
    CREATE POLICY symptoms_read_all ON public.symptoms FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'symptom_synonyms' AND policyname = 'symptom_synonyms_read_all') THEN
    CREATE POLICY symptom_synonyms_read_all ON public.symptom_synonyms FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'disease_symptoms' AND policyname = 'disease_symptoms_read_all') THEN
    CREATE POLICY disease_symptoms_read_all ON public.disease_symptoms FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'medical_specialties' AND policyname = 'medical_specialties_read_all') THEN
    CREATE POLICY medical_specialties_read_all ON public.medical_specialties FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'languages' AND policyname = 'languages_read_all') THEN
    CREATE POLICY languages_read_all ON public.languages FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'symptom_sessions' AND policyname = 'symptom_sessions_owner_select') THEN
    CREATE POLICY symptom_sessions_owner_select ON public.symptom_sessions
      FOR SELECT USING (patient_id = auth.uid()::text);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'symptom_sessions' AND policyname = 'symptom_sessions_owner_insert') THEN
    CREATE POLICY symptom_sessions_owner_insert ON public.symptom_sessions
      FOR INSERT WITH CHECK (patient_id = auth.uid()::text);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'symptom_session_items' AND policyname = 'symptom_session_items_owner_select') THEN
    CREATE POLICY symptom_session_items_owner_select ON public.symptom_session_items
      FOR SELECT USING (
        EXISTS (
          SELECT 1 FROM public.symptom_sessions s
          WHERE s.id = session_id AND s.patient_id = auth.uid()::text
        )
      );
  END IF;
END $$;
