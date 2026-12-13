-- =================================================================
-- Migration 028: Evidence cleanup, deactivated-account reads, zone RPC
--
-- Three pre-existing gaps, found while building the sample data
-- (docs/sample_data.md, "Known access gaps"):
--
--   1. forensic_evidence links a photo and/or a detection, both
--      ON DELETE SET NULL, but forensic_evidence_target requires at least
--      one of them. Deleting the only target of an evidence row (directly,
--      or through a project / inspection / photo cascade) therefore failed
--      with a CHECK violation. Intended behaviour: evidence that still has
--      a target keeps it and loses the other link; evidence that would be
--      left with no target is deleted along with it. BEFORE DELETE triggers
--      on the two target tables remove the latter, so the SET NULL actions
--      only ever touch rows that keep a target and the CHECK stays.
--
--   2. Read policies that were USING (true) let a deactivated account
--      (profiles.is_active = false, so get_my_role() is NULL) read rows
--      straight from the API even though the app refuses its session.
--      Projects, photos, detections and annotations now require a role,
--      like the inspection-images storage policy (015). Reads stay open to
--      every active role: inspectors are scoped on inspections, not on
--      photos, detections or annotations, so this adds no inspector scope.
--
--   3. upsert_geospatial_zone accepted zone types ('other') and risk levels
--      ('zone_d') that geospatial_zones rejects, and refused 'general',
--      which it allows. Its validation now matches the table CHECKs
--      (001 risk_level, 020 zone_type).
--
-- Idempotent: CREATE OR REPLACE functions, DROP ... IF EXISTS before every
-- trigger and policy. No data changes; every existing row already
-- satisfies forensic_evidence_target.
-- =================================================================
BEGIN;

-- -----------------------------------------------------------------
-- 1. forensic_evidence: drop evidence that would lose its last target
-- -----------------------------------------------------------------
-- SECURITY DEFINER: the cascade must not depend on the caller's RLS on
-- forensic_evidence. If RLS hid an evidence row here, the SET NULL that
-- follows would trip the CHECK again.

-- A photo is going away. Its detections cascade with it, so evidence whose
-- detection is missing, or belongs to this photo, has nothing left.
CREATE OR REPLACE FUNCTION public.forensic_evidence_drop_for_image()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  DELETE FROM public.forensic_evidence fe
   WHERE fe.image_id = OLD.id
     AND (
       fe.detection_id IS NULL
       OR NOT EXISTS (
         SELECT 1 FROM public.ai_damage_detections d
          WHERE d.id = fe.detection_id
            AND d.image_id <> OLD.id
       )
     );
  RETURN OLD;
END;
$fn$;

-- A detection is going away. Evidence whose photo is missing has nothing
-- left; that covers a photo deleted earlier in the same cascade, whose
-- removal this trigger already sees.
CREATE OR REPLACE FUNCTION public.forensic_evidence_drop_for_detection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  DELETE FROM public.forensic_evidence fe
   WHERE fe.detection_id = OLD.id
     AND (
       fe.image_id IS NULL
       OR NOT EXISTS (
         SELECT 1 FROM public.inspection_images i
          WHERE i.id = fe.image_id
       )
     );
  RETURN OLD;
END;
$fn$;

REVOKE ALL ON FUNCTION public.forensic_evidence_drop_for_image() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.forensic_evidence_drop_for_detection() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS inspection_images_drop_forensic_evidence ON public.inspection_images;
CREATE TRIGGER inspection_images_drop_forensic_evidence
  BEFORE DELETE ON public.inspection_images
  FOR EACH ROW EXECUTE FUNCTION public.forensic_evidence_drop_for_image();

DROP TRIGGER IF EXISTS ai_damage_detections_drop_forensic_evidence ON public.ai_damage_detections;
CREATE TRIGGER ai_damage_detections_drop_forensic_evidence
  BEFORE DELETE ON public.ai_damage_detections
  FOR EACH ROW EXECUTE FUNCTION public.forensic_evidence_drop_for_detection();

-- -----------------------------------------------------------------
-- 2. Read policies: an active role is required
-- -----------------------------------------------------------------
DROP POLICY IF EXISTS "projects_select_authenticated" ON public.projects;
CREATE POLICY "projects_select_authenticated" ON public.projects FOR SELECT TO authenticated
  USING (public.get_my_role() IS NOT NULL);

DROP POLICY IF EXISTS "inspection_images_read" ON public.inspection_images;
CREATE POLICY "inspection_images_read" ON public.inspection_images FOR SELECT TO authenticated
  USING (public.get_my_role() IS NOT NULL);

DROP POLICY IF EXISTS "ai_detections_select_policy" ON public.ai_damage_detections;
CREATE POLICY "ai_detections_select_policy" ON public.ai_damage_detections FOR SELECT TO authenticated
  USING (public.get_my_role() IS NOT NULL);

DROP POLICY IF EXISTS image_annotations_select ON public.image_annotations;
CREATE POLICY image_annotations_select ON public.image_annotations FOR SELECT TO authenticated
  USING (public.get_my_role() IS NOT NULL);

-- -----------------------------------------------------------------
-- 3. upsert_geospatial_zone: validate against the table's CHECKs
-- -----------------------------------------------------------------
-- Same signature, guard, statement and grants as 015; only the two
-- allowed-value lists change.
CREATE OR REPLACE FUNCTION public.upsert_geospatial_zone(
  p_project_id uuid,
  p_name text,
  p_zone_type text,
  p_risk_level text,
  p_geojson text,
  p_description text DEFAULT '',
  p_source_file text DEFAULT NULL,
  p_source_format text DEFAULT 'geojson',
  p_effective_date date DEFAULT CURRENT_DATE
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $fn$
DECLARE
  v_geom geometry;
  v_id uuid;
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin role required' USING ERRCODE = '42501';
  END IF;

  IF p_zone_type IS NULL OR p_zone_type NOT IN ('fault_line', 'liquefaction', 'erosion', 'flood', 'general', 'landslide') THEN
    RAISE EXCEPTION 'Invalid zone type: %', p_zone_type USING ERRCODE = '22023';
  END IF;

  IF p_risk_level IS NULL OR p_risk_level NOT IN ('zone_a', 'zone_b', 'zone_c') THEN
    RAISE EXCEPTION 'Invalid risk level: %', p_risk_level USING ERRCODE = '22023';
  END IF;

  v_geom := ST_SetSRID(ST_GeomFromGeoJSON(p_geojson), 4326);

  INSERT INTO public.geospatial_zones (
    project_id, name, zone_type, risk_level, geom, description,
    source_file, source_format, effective_date, is_active
  ) VALUES (
    p_project_id, p_name, p_zone_type, p_risk_level, v_geom, p_description,
    p_source_file, p_source_format, p_effective_date, true
  )
  ON CONFLICT (COALESCE(project_id, '00000000-0000-0000-0000-000000000000'::uuid), name, zone_type)
  DO UPDATE SET
    geom = EXCLUDED.geom,
    risk_level = EXCLUDED.risk_level,
    description = EXCLUDED.description,
    source_file = EXCLUDED.source_file,
    source_format = EXCLUDED.source_format,
    effective_date = EXCLUDED.effective_date,
    is_active = true
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.upsert_geospatial_zone(uuid, text, text, text, text, text, text, text, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_geospatial_zone(uuid, text, text, text, text, text, text, text, date)
  TO authenticated;

COMMIT;
