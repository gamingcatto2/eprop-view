-- =================================================================
-- Migration 027: Global quick search
--
-- One read-only RPC, public.search_workspace, that returns candidate records
-- for the global search palette. It is SECURITY INVOKER, so every row passes
-- the caller's own RLS policies, and it adds a per-role type gate on top:
-- several tables are readable by every authenticated user (projects,
-- inspections and hotspots for viewers; maintenance, hotspots, buildings,
-- hazard zones and profiles for everyone), but search must only surface
-- records on pages the role can open. No materialised view or copied table:
-- RLS would not apply to them.
--
-- Additive and idempotent: an extension, trigram indexes and one function.
-- =================================================================

-- pg_trgm, in the same schema 001 uses for postgis. If it is already
-- installed elsewhere this is a no-op and the function finds it through its
-- search_path or the index block below.
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA extensions;

-- Trigram indexes on the main name columns, built with whichever schema
-- holds pg_trgm.
DO $$
DECLARE
  trgm_schema text;
BEGIN
  SELECT n.nspname INTO trgm_schema
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
   WHERE e.extname = 'pg_trgm';
  EXECUTE format('CREATE INDEX IF NOT EXISTS projects_name_trgm ON public.projects USING gin (lower(name) %I.gin_trgm_ops)', trgm_schema);
  EXECUTE format('CREATE INDEX IF NOT EXISTS reports_title_trgm ON public.reports USING gin (lower(title) %I.gin_trgm_ops)', trgm_schema);
  EXECUTE format('CREATE INDEX IF NOT EXISTS buildings_name_trgm ON public.buildings USING gin (lower(name) %I.gin_trgm_ops)', trgm_schema);
  EXECUTE format('CREATE INDEX IF NOT EXISTS maintenance_title_trgm ON public.maintenance_priorities USING gin (lower(title) %I.gin_trgm_ops)', trgm_schema);
END $$;

-- p_terms   name tokens, already lower-cased and normalised by the caller.
--           Every term must match somewhere in a row's haystack (the row's
--           own names plus its parents' names). Wildcards are escaped here.
-- p_types   restrict to these result types (scope chip, or type words in a
--           facet-only query). NULL means every type the role may see.
-- p_states  facet-only queries ("critical inspections"): status or risk
--           level must be one of these.
-- p_project the current ?project=, a ranking boost only.
-- p_limit   candidates per type, 1-8.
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
    WHERE 'project' = ANY ((SELECT types FROM wanted))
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
    WHERE 'report' = ANY ((SELECT types FROM wanted))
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
    WHERE 'inspection' = ANY ((SELECT types FROM wanted))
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
    WHERE 'building' = ANY ((SELECT types FROM wanted)) AND NOT params.has_states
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
    WHERE 'floor' = ANY ((SELECT types FROM wanted)) AND NOT params.has_states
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
    WHERE 'element' = ANY ((SELECT types FROM wanted)) AND NOT params.has_states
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
    WHERE 'maintenance' = ANY ((SELECT types FROM wanted))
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
    WHERE 'hotspot' = ANY ((SELECT types FROM wanted))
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
    WHERE 'hazard-layer' = ANY ((SELECT types FROM wanted))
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
    WHERE 'user' = ANY ((SELECT types FROM wanted))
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
