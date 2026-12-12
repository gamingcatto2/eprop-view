-- =============================================================================
-- One-off cleanup: duplicate risk hotspots and maintenance tasks
-- =============================================================================
-- Why: the West Valley sample data was loaded twice, so every hotspot and most
-- maintenance tasks exist as two identical rows. The dashboard lists both
-- copies and the Environmental View has to group them ("×2 records").
--
-- This is NOT a migration. Run it by hand in the Supabase SQL editor (it needs
-- the postgres role; RLS would hide rows from a normal user).
--
-- HOW TO USE
--   1. Run PART 1 alone. It only reads. Check every row marked 'DELETE'.
--   2. Run PART 2. It copies the rows it removes into the private schema
--      `dedupe_backup`, deletes them, prints the counts, then ROLLS BACK.
--   3. When the counts match PART 1, change the final ROLLBACK to COMMIT and
--      run PART 2 again.
--   Undo after COMMIT: see PART 3.
--
-- EXPECTED (read-only check on 2026-12-13): 5 hotspot and 6 task rows to
-- delete, leaving 5 hotspots and 7 tasks. If PART 1 shows more, someone has
-- added data since; review before committing.
--
-- WHAT COUNTS AS A DUPLICATE
--   Hotspots: same project, title, description, severity and position
--             (case and surrounding spaces ignored). Kept: the copy that has
--             map coordinates, then the oldest.
--   Tasks:    same project, title, location, due date and risk score. The
--             assignee is NOT compared (the two loads picked different
--             engineers). Kept, in order:
--               - a task linked to an AI detection (never deleted),
--               - the most advanced status (completed > in progress >
--                 deferred > pending), so work someone recorded survives,
--               - the most recently updated,
--               - the oldest.
--             The deleted copy's assignee is shown in PART 1 so you can
--             reassign by hand if the wrong engineer remains.
-- =============================================================================


-- =============================================================================
-- PART 1 — DRY RUN (read-only)
-- =============================================================================

WITH ranked AS (
  SELECT
    h.id,
    p.name AS project,
    h.title,
    h.severity,
    h.created_at,
    h.geom IS NOT NULL AS has_coordinates,
    count(*) OVER w AS copies,
    row_number() OVER (w ORDER BY (h.geom IS NULL), h.created_at, h.id) AS keep_rank
  FROM public.risk_hotspots h
  JOIN public.projects p ON p.id = h.project_id
  WINDOW w AS (
    PARTITION BY h.project_id,
                 lower(btrim(h.title)),
                 lower(btrim(coalesce(h.description, ''))),
                 h.severity,
                 round(h.position_x::numeric, 2),
                 round(h.position_y::numeric, 2)
  )
)
SELECT
  'risk_hotspots' AS table_name,
  CASE WHEN keep_rank = 1 THEN 'KEEP' ELSE 'DELETE' END AS action,
  project, title, severity, has_coordinates, created_at, id
FROM ranked
WHERE copies > 1
ORDER BY project, title, keep_rank;

WITH ranked AS (
  SELECT
    m.id,
    p.name AS project,
    m.title,
    m.location,
    m.status,
    m.due_date,
    coalesce(pr.full_name, '(unassigned)') AS assignee,
    m.source_detection_id IS NOT NULL AS linked_to_detection,
    m.updated_at,
    count(*) OVER w AS copies,
    row_number() OVER (
      w ORDER BY (m.source_detection_id IS NOT NULL) DESC,
                 CASE m.status WHEN 'completed' THEN 3 WHEN 'in_progress' THEN 2
                               WHEN 'deferred' THEN 1 ELSE 0 END DESC,
                 m.updated_at DESC NULLS LAST,
                 m.created_at,
                 m.id
    ) AS keep_rank
  FROM public.maintenance_priorities m
  JOIN public.projects p ON p.id = m.project_id
  LEFT JOIN public.profiles pr ON pr.id = m.assigned_to
  WINDOW w AS (
    PARTITION BY m.project_id,
                 lower(btrim(m.title)),
                 lower(btrim(m.location)),
                 m.due_date,
                 round(m.risk_score::numeric, 1)
  )
)
SELECT
  'maintenance_priorities' AS table_name,
  CASE WHEN keep_rank = 1 OR linked_to_detection THEN 'KEEP' ELSE 'DELETE' END AS action,
  project, title, location, status, due_date, assignee, linked_to_detection, updated_at, id
FROM ranked
WHERE copies > 1
ORDER BY project, title, keep_rank;


-- =============================================================================
-- PART 2 — CLEANUP (ends in ROLLBACK until you change it to COMMIT)
-- =============================================================================

BEGIN;

-- Private schema: not exposed through the Supabase API, so the backups are not
-- readable by app users.
CREATE SCHEMA IF NOT EXISTS dedupe_backup;
REVOKE ALL ON SCHEMA dedupe_backup FROM PUBLIC, anon, authenticated;

CREATE TEMP TABLE hotspots_to_delete ON COMMIT DROP AS
SELECT id FROM (
  SELECT
    h.id,
    row_number() OVER (
      PARTITION BY h.project_id,
                   lower(btrim(h.title)),
                   lower(btrim(coalesce(h.description, ''))),
                   h.severity,
                   round(h.position_x::numeric, 2),
                   round(h.position_y::numeric, 2)
      ORDER BY (h.geom IS NULL), h.created_at, h.id
    ) AS keep_rank
  FROM public.risk_hotspots h
) ranked
WHERE keep_rank > 1;

CREATE TEMP TABLE tasks_to_delete ON COMMIT DROP AS
SELECT id FROM (
  SELECT
    m.id,
    m.source_detection_id,
    row_number() OVER (
      PARTITION BY m.project_id,
                   lower(btrim(m.title)),
                   lower(btrim(m.location)),
                   m.due_date,
                   round(m.risk_score::numeric, 1)
      ORDER BY (m.source_detection_id IS NOT NULL) DESC,
               CASE m.status WHEN 'completed' THEN 3 WHEN 'in_progress' THEN 2
                             WHEN 'deferred' THEN 1 ELSE 0 END DESC,
               m.updated_at DESC NULLS LAST,
               m.created_at,
               m.id
    ) AS keep_rank
  FROM public.maintenance_priorities m
) ranked
WHERE keep_rank > 1
  AND source_detection_id IS NULL;

-- Backups (one table per run, named by date; re-running the same day appends).
CREATE TABLE IF NOT EXISTS dedupe_backup.risk_hotspots_20261213
  (LIKE public.risk_hotspots INCLUDING DEFAULTS);
INSERT INTO dedupe_backup.risk_hotspots_20261213
SELECT h.* FROM public.risk_hotspots h JOIN hotspots_to_delete d ON d.id = h.id;

CREATE TABLE IF NOT EXISTS dedupe_backup.maintenance_priorities_20261213
  (LIKE public.maintenance_priorities INCLUDING DEFAULTS);
INSERT INTO dedupe_backup.maintenance_priorities_20261213
SELECT m.* FROM public.maintenance_priorities m JOIN tasks_to_delete d ON d.id = m.id;

DELETE FROM public.risk_hotspots h USING hotspots_to_delete d WHERE h.id = d.id;
DELETE FROM public.maintenance_priorities m USING tasks_to_delete d WHERE m.id = d.id;

-- Compare these with the 'DELETE' rows from PART 1.
SELECT
  (SELECT count(*) FROM hotspots_to_delete) AS hotspots_deleted,
  (SELECT count(*) FROM tasks_to_delete)    AS tasks_deleted,
  (SELECT count(*) FROM public.risk_hotspots)          AS hotspots_remaining,
  (SELECT count(*) FROM public.maintenance_priorities) AS tasks_remaining;

ROLLBACK;  -- change to COMMIT once the counts look right


-- =============================================================================
-- PART 3 — UNDO (only after a COMMIT; run by hand)
-- =============================================================================
-- INSERT INTO public.risk_hotspots
--   SELECT * FROM dedupe_backup.risk_hotspots_20261213
--   ON CONFLICT (id) DO NOTHING;
-- INSERT INTO public.maintenance_priorities
--   SELECT * FROM dedupe_backup.maintenance_priorities_20261213
--   ON CONFLICT (id) DO NOTHING;
--
-- When you no longer need the backups:
-- DROP SCHEMA dedupe_backup CASCADE;
