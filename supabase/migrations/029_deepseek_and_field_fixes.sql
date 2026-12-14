-- =================================================================
-- Migration 029: DeepSeek provider and field-test fixes
--
--   1. 'deepseek' joins 'gemini' as an AI provenance. Stored 'gemini' rows
--      stay valid; no stored data is rewritten.
--   2. Capture location on inspection images and scan records.
--   3. The latest DeepSeek recommendation is stored with each analysed photo.
--   4. Repair costs are entered and edited by engineers only.
--
-- Idempotent: every constraint is dropped before it is re-added, columns use
-- IF NOT EXISTS, and policies are dropped before they are recreated.
-- =================================================================
BEGIN;

-- -----------------------------------------------------------------
-- 1. Provider provenance
-- -----------------------------------------------------------------
ALTER TABLE public.ai_damage_detections DROP CONSTRAINT IF EXISTS ai_damage_detections_provenance_check;
ALTER TABLE public.ai_damage_detections ADD CONSTRAINT ai_damage_detections_provenance_check
  CHECK (provenance IN ('model','heuristic','synthetic','legacy_synthetic','gemini','deepseek','engineer'));

ALTER TABLE public.ai_analysis_jobs DROP CONSTRAINT IF EXISTS ai_analysis_jobs_method_check;
ALTER TABLE public.ai_analysis_jobs ADD CONSTRAINT ai_analysis_jobs_method_check
  CHECK (method IN ('gemini','deepseek','heuristic','model'));

ALTER TABLE public.recommendations DROP CONSTRAINT IF EXISTS recommendations_provenance_check;
ALTER TABLE public.recommendations ADD CONSTRAINT recommendations_provenance_check
  CHECK (provenance IN ('gemini','deepseek','heuristic','engineer','synthetic'));

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_findings_provenance_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_findings_provenance_check
  CHECK (findings_provenance IN ('gemini','deepseek','heuristic','engineer'));

-- The source check on image_annotations was declared inline in 023, so its
-- name is generated. Find every CHECK that constrains the source column.
DO $$
DECLARE constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
     WHERE c.conrelid = 'public.image_annotations'::regclass
       AND c.contype = 'c'
       AND a.attname = 'source'
  LOOP
    EXECUTE format('ALTER TABLE public.image_annotations DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;
ALTER TABLE public.image_annotations ADD CONSTRAINT image_annotations_source_check
  CHECK (source IN ('manual','heuristic','gemini','deepseek','model'));

-- Latest body from 025, unchanged except for the provider whitelist.
CREATE OR REPLACE FUNCTION public.replace_image_detections(
  p_image_id uuid,p_actor_id uuid,p_provenance text,p_rows jsonb
) RETURNS SETOF public.ai_damage_detections
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions
AS $$
DECLARE actor_role text; owner_id uuid; image_inspection uuid;
BEGIN
  SELECT role INTO actor_role FROM public.profiles WHERE id=p_actor_id AND is_active;
  SELECT i.lead_inspector_id,i.id INTO owner_id,image_inspection
    FROM public.inspection_images im JOIN public.inspections i ON i.id=im.inspection_id WHERE im.id=p_image_id FOR UPDATE OF im;
  IF actor_role IS NULL OR actor_role NOT IN ('admin','engineer','inspector') OR image_inspection IS NULL
    OR (actor_role='inspector' AND owner_id IS DISTINCT FROM p_actor_id) THEN
    RAISE EXCEPTION 'Analysis access denied' USING ERRCODE='42501';
  END IF;
  IF p_provenance NOT IN ('heuristic','gemini','deepseek') OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>100 THEN
    RAISE EXCEPTION 'Invalid analysis payload';
  END IF;
  -- A failed insert rolls the deletion back. Confirmed engineer findings remain.
  DELETE FROM public.ai_damage_detections
    WHERE image_id=p_image_id AND provenance=p_provenance AND verified_by IS NULL AND NOT is_rejected;
  RETURN QUERY INSERT INTO public.ai_damage_detections
    (image_id,model_id,damage_type,severity,severity_score,confidence,bbox,notes,provenance,
     crack_width_mm,crack_width_band,crack_orientation,crack_pattern,crack_cause,aci_reference)
  SELECT p_image_id,x.model_id,x.damage_type,x.severity,x.severity_score,x.confidence,x.bbox,x.notes,p_provenance,
    NULL,NULL,x.crack_orientation,x.crack_pattern,x.crack_cause,NULL
  FROM jsonb_to_recordset(p_rows) AS x(model_id uuid,damage_type text,severity text,severity_score double precision,
    confidence double precision,bbox jsonb,notes text,crack_orientation text,crack_pattern text,crack_cause text)
  WHERE NOT EXISTS (
    SELECT FROM public.ai_damage_detections reviewed WHERE reviewed.image_id=p_image_id
      AND reviewed.provenance=p_provenance AND (reviewed.is_rejected OR reviewed.verified_by IS NOT NULL)
      AND reviewed.damage_type=x.damage_type AND reviewed.bbox IS NOT DISTINCT FROM x.bbox
  )
  RETURNING *;
  PERFORM public.recompute_inspection_damage_risk(image_inspection);
END $$;
REVOKE ALL ON FUNCTION public.replace_image_detections(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.replace_image_detections(uuid,uuid,text,jsonb) TO service_role;
-- commit_image_analysis delegates to replace_image_detections and needs no
-- change. commit_image_analysis_v2 (026) is left as it is.

-- -----------------------------------------------------------------
-- 2. Capture location
-- -----------------------------------------------------------------
ALTER TABLE public.inspection_images
  ADD COLUMN IF NOT EXISTS capture_latitude double precision,
  ADD COLUMN IF NOT EXISTS capture_longitude double precision,
  ADD COLUMN IF NOT EXISTS capture_accuracy_m real,
  ADD COLUMN IF NOT EXISTS capture_location_source text;

ALTER TABLE public.ar_anchors
  ADD COLUMN IF NOT EXISTS capture_latitude double precision,
  ADD COLUMN IF NOT EXISTS capture_longitude double precision,
  ADD COLUMN IF NOT EXISTS capture_accuracy_m real,
  ADD COLUMN IF NOT EXISTS capture_location_source text,
  ADD COLUMN IF NOT EXISTS captured_at timestamptz;

DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['inspection_images','ar_anchors'] LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', target, target || '_capture_location_source_check');
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (capture_location_source IN (''device_gps'',''exif'',''manual''))',
      target, target || '_capture_location_source_check');
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', target, target || '_capture_location_range_check');
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (
        (capture_latitude IS NULL OR capture_latitude BETWEEN -90 AND 90)
        AND (capture_longitude IS NULL OR capture_longitude BETWEEN -180 AND 180)
        AND (capture_accuracy_m IS NULL OR capture_accuracy_m >= 0)
        AND ((capture_latitude IS NULL) = (capture_longitude IS NULL)))',
      target, target || '_capture_location_range_check');
  END LOOP;
END $$;

-- -----------------------------------------------------------------
-- 3. Photo recommendation from the latest DeepSeek analysis
-- -----------------------------------------------------------------
ALTER TABLE public.inspection_images
  ADD COLUMN IF NOT EXISTS ai_recommendation jsonb,
  ADD COLUMN IF NOT EXISTS ai_recommendation_model text,
  ADD COLUMN IF NOT EXISTS ai_recommendation_at timestamptz;

ALTER TABLE public.inspection_images DROP CONSTRAINT IF EXISTS inspection_images_ai_recommendation_check;
ALTER TABLE public.inspection_images ADD CONSTRAINT inspection_images_ai_recommendation_check
  CHECK (ai_recommendation IS NULL OR jsonb_typeof(ai_recommendation) = 'object');

-- -----------------------------------------------------------------
-- 4. Repair costs: only engineers insert or update
-- -----------------------------------------------------------------
DROP POLICY IF EXISTS costs_insert ON public.cost_estimates;
CREATE POLICY costs_insert ON public.cost_estimates FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() = 'engineer');

DROP POLICY IF EXISTS costs_review ON public.cost_estimates;
CREATE POLICY costs_review ON public.cost_estimates FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'engineer')
  WITH CHECK (public.get_my_role() = 'engineer');
-- costs_read and costs_delete are unchanged.

COMMIT;
