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

-- -----------------------------------------------------------------
-- Global search on Postgres 17
-- -----------------------------------------------------------------
-- 027 writes `'x' = ANY ((SELECT types FROM wanted))`. Postgres 17 reads that
-- as ANY (subquery) and compares the text to the whole text[] row, so a new
-- project rejects the function ("malformed array literal"). The cast makes it
-- the ANY (array) form on every version. Body otherwise identical to 027.
CREATE OR REPLACE FUNCTION public.search_workspace(
  p_terms text[],
  p_types text[] DEFAULT NULL,
  p_states text[] DEFAULT NULL,
  p_project uuid DEFAULT NULL,
  p_limit int DEFAULT 6
)
RETURNS TABLE (
  entity_type text,
  entity_id uuid,
  title text,
  code text,
  breadcrumb text[],
  status text,
  keywords text[],
  project_id uuid,
  building_id uuid,
  floor_id uuid,
  updated_at timestamptz,
  rank real
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
  WITH params AS (
    SELECT
      public.get_my_role() AS role,
      least(greatest(coalesce(p_limit, 6), 1), 8) AS lim,
      coalesce(array_length(p_states, 1), 0) > 0 AS has_states,
      coalesce(p_states, ARRAY[]::text[]) AS states
  ),
  term_list AS (
    SELECT left(lower(x), 100) AS term
      FROM unnest(coalesce(p_terms, ARRAY[]::text[])) WITH ORDINALITY AS u(x, n)
     WHERE n <= 8 AND btrim(x) <> ''
  ),
  t AS (
    SELECT
      coalesce(
        array_agg('%' || replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') || '%'),
        ARRAY['%']
      ) AS pats,
      coalesce(string_agg(term, ' '), '') AS q
    FROM term_list
  ),
  -- Result types each role may see: the pages it can open (brief §4.3).
  allowed AS (
    SELECT CASE (SELECT role FROM params)
      WHEN 'admin' THEN ARRAY['project','report','inspection','building','floor','element','maintenance','hotspot','hazard-layer','user']
      WHEN 'engineer' THEN ARRAY['project','report','inspection','building','floor','element','maintenance','hotspot']
      WHEN 'inspector' THEN ARRAY['project','inspection','building','floor','element']
      WHEN 'viewer' THEN ARRAY['report']
      ELSE ARRAY[]::text[]
    END AS types
  ),
  wanted AS (
    SELECT array(
      SELECT x FROM unnest((SELECT types FROM allowed)) x
       WHERE p_types IS NULL OR x = ANY (p_types)
    ) AS types
  )

  -- Projects ---------------------------------------------------------
  (SELECT 'project'::text, p.id, p.name, NULL::text,
          CASE WHEN coalesce(p.location, '') <> '' THEN ARRAY[p.location] ELSE ARRAY[]::text[] END,
          CASE WHEN p.archived_at IS NOT NULL THEN 'archived' ELSE p.status END,
          array_remove(ARRAY[CASE WHEN p.archived_at IS NOT NULL THEN 'archived' ELSE p.status END, nullif(p.location, '')], NULL),
          p.id, NULL::uuid, NULL::uuid, p.updated_at,
          (greatest(word_similarity(t.q, p.name), CASE WHEN lower(p.name) LIKE t.q || '%' AND t.q <> '' THEN 1 ELSE 0 END)
            + CASE WHEN p.id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.projects p, t, params
    WHERE 'project' = ANY ((SELECT types FROM wanted)::text[])
      AND (lower(concat_ws(' ', p.name, p.location)) LIKE ALL (t.pats)
           OR (t.q <> '' AND t.q <% concat_ws(' ', p.name, p.location)))
      AND (NOT params.has_states OR (CASE WHEN p.archived_at IS NOT NULL THEN 'archived' ELSE p.status END) = ANY (params.states))
    ORDER BY 12 DESC, p.updated_at DESC NULLS LAST
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Reports: haystack is title, report ID, project and building names -
  (SELECT 'report'::text, r.id, r.title, r.report_id,
          array_remove(ARRAY[p.name, b.name], NULL),
          r.status,
          array_remove(ARRAY[
            r.status,
            CASE WHEN r.risk_score >= 8 THEN 'critical' WHEN r.risk_score >= 6 THEN 'high' WHEN r.risk_score >= 4 THEN 'moderate' ELSE 'low' END,
            nullif(p.location, '')
          ], NULL),
          r.project_id, b.id, NULL::uuid, r.updated_at,
          (greatest(
              word_similarity(t.q, r.title),
              CASE WHEN t.q <> '' AND lower(r.report_id) = t.q THEN 3
                   WHEN t.q <> '' AND lower(r.report_id) LIKE '%' || t.q THEN 2
                   WHEN t.q <> '' AND lower(r.title) LIKE t.q || '%' THEN 1 ELSE 0 END)
            + CASE WHEN r.project_id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.reports r
     JOIN public.projects p ON p.id = r.project_id
     LEFT JOIN public.inspections i ON i.id = r.inspection_id
     LEFT JOIN public.buildings b ON b.id = i.building_id,
     t, params
    WHERE 'report' = ANY ((SELECT types FROM wanted)::text[])
      AND (lower(concat_ws(' ', r.title, r.report_id, r.location, p.name, p.location, b.name)) LIKE ALL (t.pats)
           OR (t.q <> '' AND t.q <% concat_ws(' ', r.title, p.name)))
      AND (NOT params.has_states OR r.status = ANY (params.states)
           OR (CASE WHEN r.risk_score >= 8 THEN 'critical' WHEN r.risk_score >= 6 THEN 'high' WHEN r.risk_score >= 4 THEN 'moderate' ELSE 'low' END) = ANY (params.states))
    ORDER BY 12 DESC, r.updated_at DESC NULLS LAST
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Inspections: "<Element> inspection · <date>" ----------------------
  (SELECT 'inspection'::text, i.id,
          initcap(replace(coalesce(nullif(concat_ws(' ', se.element_type, se.identifier), ''), nullif(i.structural_element, ''), 'general'), '_', ' '))
            || ' inspection · ' || to_char(i.inspection_date, 'YYYY-MM-DD'),
          NULL::text,
          array_remove(ARRAY[p.name, b.name, coalesce(f.name, nullif(i.floor, ''))], NULL),
          i.status,
          array_remove(ARRAY[i.status, i.risk_level, coalesce(se.element_type, nullif(i.structural_element, '')), nullif(i.location, ''), nullif(p.location, '')], NULL),
          i.project_id, b.id, f.id, i.updated_at,
          (word_similarity(t.q, concat_ws(' ', i.location, p.name))
            + CASE WHEN i.project_id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.inspections i
     JOIN public.projects p ON p.id = i.project_id
     LEFT JOIN public.buildings b ON b.id = i.building_id
     LEFT JOIN public.floors f ON f.id = i.floor_id
     LEFT JOIN public.structural_elements se ON se.id = i.structural_element_id,
     t, params
    WHERE 'inspection' = ANY ((SELECT types FROM wanted)::text[])
      AND lower(concat_ws(' ', i.location, i.structural_element, i.floor, se.element_type, se.identifier,
                          f.name, b.name, p.name, p.location, replace(i.status, '_', ' '), i.risk_level,
                          to_char(i.inspection_date, 'YYYY-MM-DD'))) LIKE ALL (t.pats)
      AND (NOT params.has_states OR i.status = ANY (params.states) OR i.risk_level = ANY (params.states))
    ORDER BY 12 DESC, i.inspection_date DESC
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Buildings ----------------------------------------------------------
  (SELECT 'building'::text, b.id, b.name, b.code, ARRAY[p.name], NULL::text,
          array_remove(ARRAY[b.code, nullif(p.location, '')], NULL),
          b.project_id, b.id, NULL::uuid, b.updated_at,
          (greatest(word_similarity(t.q, b.name), CASE WHEN t.q <> '' AND lower(b.name) LIKE t.q || '%' THEN 1 ELSE 0 END)
            + CASE WHEN b.project_id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.buildings b
     JOIN public.projects p ON p.id = b.project_id, t, params
    WHERE 'building' = ANY ((SELECT types FROM wanted)::text[]) AND NOT params.has_states
      AND (lower(concat_ws(' ', b.name, b.code, p.name, p.location)) LIKE ALL (t.pats)
           OR (t.q <> '' AND t.q <% b.name))
    ORDER BY 12 DESC, b.updated_at DESC NULLS LAST
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Floors -------------------------------------------------------------
  (SELECT 'floor'::text, f.id, f.name, NULL::text, ARRAY[p.name, b.name], NULL::text,
          ARRAY[]::text[], b.project_id, b.id, f.id, f.created_at,
          (word_similarity(t.q, concat_ws(' ', f.name, b.name))
            + CASE WHEN b.project_id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.floors f
     JOIN public.buildings b ON b.id = f.building_id
     JOIN public.projects p ON p.id = b.project_id, t, params
    WHERE 'floor' = ANY ((SELECT types FROM wanted)::text[]) AND NOT params.has_states
      AND lower(concat_ws(' ', f.name, b.name, p.name)) LIKE ALL (t.pats)
    ORDER BY 12 DESC, f.sort_order
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Structural elements ------------------------------------------------
  (SELECT 'element'::text, se.id,
          initcap(replace(se.element_type, '_', ' ')) || ' ' || se.identifier,
          NULL::text, ARRAY[p.name, b.name, f.name], NULL::text,
          ARRAY[se.element_type], b.project_id, b.id, f.id, se.created_at,
          (word_similarity(t.q, concat_ws(' ', se.element_type, se.identifier))
            + CASE WHEN b.project_id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.structural_elements se
     JOIN public.floors f ON f.id = se.floor_id
     JOIN public.buildings b ON b.id = f.building_id
     JOIN public.projects p ON p.id = b.project_id, t, params
    WHERE 'element' = ANY ((SELECT types FROM wanted)::text[]) AND NOT params.has_states
      AND lower(concat_ws(' ', se.element_type, se.identifier, f.name, b.name, p.name)) LIKE ALL (t.pats)
    ORDER BY 12 DESC, se.identifier
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Maintenance tasks (admin, engineer) -------------------------------
  (SELECT 'maintenance'::text, m.id, m.title, NULL::text,
          array_remove(ARRAY[p.name, nullif(m.location, '')], NULL),
          m.status,
          array_remove(ARRAY[
            m.status,
            CASE WHEN m.risk_score >= 8 THEN 'critical' WHEN m.risk_score >= 6 THEN 'high' WHEN m.risk_score >= 4 THEN 'moderate' ELSE 'low' END,
            nullif(p.location, '')
          ], NULL),
          m.project_id, NULL::uuid, NULL::uuid, m.updated_at,
          (greatest(word_similarity(t.q, m.title), CASE WHEN t.q <> '' AND lower(m.title) LIKE t.q || '%' THEN 1 ELSE 0 END)
            + CASE WHEN m.project_id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.maintenance_priorities m
     JOIN public.projects p ON p.id = m.project_id, t, params
    WHERE 'maintenance' = ANY ((SELECT types FROM wanted)::text[])
      AND (lower(concat_ws(' ', m.title, m.location, p.name, p.location)) LIKE ALL (t.pats)
           OR (t.q <> '' AND t.q <% m.title))
      AND (NOT params.has_states OR m.status = ANY (params.states)
           OR (CASE WHEN m.risk_score >= 8 THEN 'critical' WHEN m.risk_score >= 6 THEN 'high' WHEN m.risk_score >= 4 THEN 'moderate' ELSE 'low' END) = ANY (params.states))
    ORDER BY 12 DESC, m.updated_at DESC NULLS LAST
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Hotspots (admin, engineer) ------------------------------------------
  (SELECT 'hotspot'::text, h.id, h.title, NULL::text, ARRAY[p.name], h.severity,
          array_remove(ARRAY[h.severity, nullif(p.location, '')], NULL),
          h.project_id, NULL::uuid, NULL::uuid, h.created_at,
          (word_similarity(t.q, h.title) + CASE WHEN h.project_id = p_project THEN 0.5 ELSE 0 END)::real
     FROM public.risk_hotspots h
     JOIN public.projects p ON p.id = h.project_id, t, params
    WHERE 'hotspot' = ANY ((SELECT types FROM wanted)::text[])
      AND lower(concat_ws(' ', h.title, p.name, p.location)) LIKE ALL (t.pats)
      AND (NOT params.has_states OR h.severity = ANY (params.states))
    ORDER BY 12 DESC, h.created_at DESC NULLS LAST
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Hazard layers (admin only, also enforced by the role gate) --------
  (SELECT 'hazard-layer'::text, z.id, z.name, NULL::text,
          CASE WHEN p.name IS NOT NULL THEN ARRAY[p.name] ELSE ARRAY['Regional layer'] END,
          z.zone_type,
          array_remove(ARRAY[z.zone_type, z.risk_level, CASE WHEN z.is_active IS FALSE THEN 'inactive' END], NULL),
          z.project_id, NULL::uuid, NULL::uuid, z.created_at,
          word_similarity(t.q, z.name)::real
     FROM public.geospatial_zones z
     LEFT JOIN public.projects p ON p.id = z.project_id, t, params
    WHERE 'hazard-layer' = ANY ((SELECT types FROM wanted)::text[])
      AND params.role = 'admin' AND NOT params.has_states
      AND lower(concat_ws(' ', z.name, replace(z.zone_type, '_', ' '), p.name)) LIKE ALL (t.pats)
    ORDER BY 12 DESC, z.created_at DESC NULLS LAST
    LIMIT (SELECT lim FROM params))

  UNION ALL

  -- Users (admin only). Display name and role; never an email. --------
  (SELECT 'user'::text, pr.id, coalesce(nullif(pr.full_name, ''), 'Unnamed user'), NULL::text,
          array_remove(ARRAY[nullif(pr.department, '')], NULL),
          pr.role,
          array_remove(ARRAY[pr.role, CASE WHEN pr.is_active IS FALSE THEN 'deactivated' END], NULL),
          NULL::uuid, NULL::uuid, NULL::uuid, pr.created_at,
          word_similarity(t.q, coalesce(pr.full_name, ''))::real
     FROM public.profiles pr, t, params
    WHERE 'user' = ANY ((SELECT types FROM wanted)::text[])
      AND params.role = 'admin' AND NOT params.has_states
      AND lower(concat_ws(' ', pr.full_name, pr.role, pr.department)) LIKE ALL (t.pats)
    ORDER BY 12 DESC, pr.full_name
    LIMIT (SELECT lim FROM params))
$$;

REVOKE ALL ON FUNCTION public.search_workspace(text[], text[], text[], uuid, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_workspace(text[], text[], text[], uuid, int) FROM anon;
GRANT EXECUTE ON FUNCTION public.search_workspace(text[], text[], text[], uuid, int) TO authenticated;

COMMENT ON FUNCTION public.search_workspace(text[], text[], text[], uuid, int) IS
  'Global quick search candidates. SECURITY INVOKER: RLS applies to every row; a per-role type gate limits results to pages the role can open.';

COMMIT;
