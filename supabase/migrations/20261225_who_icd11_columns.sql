-- CarePulse — Add WHO ICD-11 MMS Hierarchy & Metadata Columns to `public.diseases`
-- Non-destructive migration; preserves all existing records and symptom links.

ALTER TABLE public.diseases
  ADD COLUMN IF NOT EXISTS who_uri TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS parent_code TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS index_terms JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS release_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS diseases_who_uri_idx ON public.diseases (who_uri) WHERE who_uri <> '';
CREATE INDEX IF NOT EXISTS diseases_parent_code_idx ON public.diseases (parent_code) WHERE parent_code <> '';
