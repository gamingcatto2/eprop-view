-- Global search (migration 027): role isolation, RLS, wildcard escaping and
-- function security. Run on an isolated database after all migrations.
-- All fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.assert_true(value boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', message; END IF; END $$;

-- Users: admin, engineer, inspector A, inspector B, viewer.
INSERT INTO auth.users(id) VALUES
 ('5a111111-1111-4111-8111-111111111111'),('5a222222-2222-4222-8222-222222222222'),
 ('5a333333-3333-4333-8333-333333333333'),('5a444444-4444-4444-8444-444444444444'),
 ('5a555555-5555-4555-8555-555555555555')
 ON CONFLICT DO NOTHING;
INSERT INTO profiles(id, role, is_active, full_name) VALUES
 ('5a111111-1111-4111-8111-111111111111', 'admin', true, 'Zeta Admin'),
 ('5a222222-2222-4222-8222-222222222222', 'engineer', true, 'Zeta Engineer'),
 ('5a333333-3333-4333-8333-333333333333', 'inspector', true, 'Zeta Inspector A'),
 ('5a444444-4444-4444-8444-444444444444', 'inspector', true, 'Zeta Inspector B'),
 ('5a555555-5555-4555-8555-555555555555', 'viewer', true, 'Zeta Viewer')
 ON CONFLICT (id) DO UPDATE SET role = excluded.role, is_active = true, full_name = excluded.full_name;

-- Shared fixture.
INSERT INTO projects(id, name, location, status) VALUES
 ('5b111111-1111-4111-8111-111111111111', 'Zeta Riverside Hall', 'Marikina City', 'active'),
 ('5b222222-2222-4222-8222-222222222222', 'Zeta 100% plan', '', 'on_hold');
INSERT INTO buildings(id, project_id, name, code) VALUES
 ('5c111111-1111-4111-8111-111111111111', '5b111111-1111-4111-8111-111111111111', 'Zeta Block A', 'ZBA');
INSERT INTO floors(id, building_id, name, level, sort_order) VALUES
 ('5d111111-1111-4111-8111-111111111111', '5c111111-1111-4111-8111-111111111111', 'Zeta Level 9', 9, 9);
INSERT INTO structural_elements(id, floor_id, element_type, identifier) VALUES
 ('5e111111-1111-4111-8111-111111111111', '5d111111-1111-4111-8111-111111111111', 'column', 'ZC42');
INSERT INTO inspections(id, project_id, lead_inspector_id, inspection_date, status, risk_score, risk_level, location, building_id, floor_id, structural_element_id) VALUES
 ('5f111111-1111-4111-8111-111111111111', '5b111111-1111-4111-8111-111111111111', '5a333333-3333-4333-8333-333333333333', '2026-11-12', 'in_progress', 9, 'critical', 'Zeta own bay',
  '5c111111-1111-4111-8111-111111111111', '5d111111-1111-4111-8111-111111111111', '5e111111-1111-4111-8111-111111111111'),
 ('5f222222-2222-4222-8222-222222222222', '5b111111-1111-4111-8111-111111111111', '5a444444-4444-4444-8444-444444444444', '2026-11-13', 'in_progress', 9, 'critical', 'Zeta other bay',
  '5c111111-1111-4111-8111-111111111111', NULL, NULL);
INSERT INTO reports(id, report_id, project_id, inspection_id, title, date, status, risk_score) VALUES
 ('60111111-1111-4111-8111-111111111111', 'RPT-FIX-0142', '5b111111-1111-4111-8111-111111111111', '5f111111-1111-4111-8111-111111111111', 'Zeta completed survey', '2026-11-12', 'completed', 4),
 ('60222222-2222-4222-8222-222222222222', 'RPT-FIX-0143', '5b111111-1111-4111-8111-111111111111', NULL, 'Zeta draft review', '2026-11-13', 'open', 4);
INSERT INTO maintenance_priorities(id, project_id, title, status, risk_score) VALUES
 ('61111111-1111-4111-8111-111111111111', '5b111111-1111-4111-8111-111111111111', 'Zeta gutter repair', 'pending', 7);
INSERT INTO risk_hotspots(id, project_id, title, severity, position_x, position_y) VALUES
 ('62111111-1111-4111-8111-111111111111', '5b111111-1111-4111-8111-111111111111', 'Zeta crack cluster', 'critical', 10, 10);
INSERT INTO geospatial_zones(id, project_id, name, zone_type, risk_level) VALUES
 ('63111111-1111-4111-8111-111111111111', NULL, 'Zeta fault trace', 'fault_line', 'zone_a');

CREATE TEMP TABLE results(role text, query text, entity_type text, entity_id uuid, title text, code text, rank_order int);
GRANT ALL ON results TO authenticated;

CREATE FUNCTION pg_temp.run_as(p_user uuid, p_role text, p_query text, p_terms text[], p_types text[] DEFAULT NULL, p_states text[] DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO results
    SELECT p_role, p_query, s.entity_type, s.entity_id, s.title, s.code, s.ordinality::int
      FROM public.search_workspace(p_terms, p_types, p_states) WITH ORDINALITY AS s;
  RESET ROLE;
END $$;

SELECT pg_temp.run_as('5a111111-1111-4111-8111-111111111111', 'admin', 'zeta', ARRAY['zeta']);
SELECT pg_temp.run_as('5a222222-2222-4222-8222-222222222222', 'engineer', 'zeta', ARRAY['zeta']);
SELECT pg_temp.run_as('5a222222-2222-4222-8222-222222222222', 'engineer', 'admin-types', ARRAY['zeta'], ARRAY['user', 'hazard-layer']);
SELECT pg_temp.run_as('5a333333-3333-4333-8333-333333333333', 'inspector', 'zeta', ARRAY['zeta']);
SELECT pg_temp.run_as('5a333333-3333-4333-8333-333333333333', 'inspector', 'admin-types', ARRAY['zeta'], ARRAY['user', 'hazard-layer', 'report', 'maintenance']);
SELECT pg_temp.run_as('5a555555-5555-4555-8555-555555555555', 'viewer', 'zeta', ARRAY['zeta']);
SELECT pg_temp.run_as('5a555555-5555-4555-8555-555555555555', 'viewer', 'admin-types', ARRAY['zeta'], ARRAY['project', 'inspection', 'user', 'hazard-layer']);

-- Admin sees every type, including hazard layers and users (never an email column exists in the result).
SELECT pg_temp.assert_true((SELECT count(DISTINCT entity_type) = 10 FROM results WHERE role = 'admin' AND query = 'zeta'),
  'admin sees all ten result types');

-- Engineer: records, but no users or hazard layers even when asked for them explicitly.
SELECT pg_temp.assert_true((SELECT count(*) = 2 FROM results WHERE role = 'engineer' AND query = 'zeta' AND entity_type = 'report'), 'engineer sees both reports');
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM results WHERE role = 'engineer' AND entity_type IN ('user', 'hazard-layer')), 'engineer never gets users or hazard layers');
SELECT pg_temp.assert_true((SELECT count(*) = 2 FROM results WHERE role = 'engineer' AND query = 'zeta' AND entity_type = 'inspection'), 'engineer sees every inspection');

-- Inspector A: own inspection only, no reports, maintenance, hotspots, users or layers.
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM results WHERE role = 'inspector' AND query = 'zeta' AND entity_type = 'inspection'
                              AND entity_id = '5f111111-1111-4111-8111-111111111111'), 'inspector A sees own inspection');
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM results WHERE role = 'inspector' AND entity_id = '5f222222-2222-4222-8222-222222222222'), 'inspector A never sees inspector B''s inspection');
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM results WHERE role = 'inspector' AND entity_type IN ('report', 'maintenance', 'hotspot', 'user', 'hazard-layer')), 'inspector gets no reports, tasks, hotspots, users or layers');
SELECT pg_temp.assert_true((SELECT count(*) > 0 FROM results WHERE role = 'inspector' AND query = 'zeta' AND entity_type = 'project'), 'inspector can find projects');

-- Viewer: published (completed) reports only.
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM results WHERE role = 'viewer' AND entity_type = 'report' AND code = 'RPT-FIX-0142'), 'viewer sees the published report');
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM results WHERE role = 'viewer' AND code = 'RPT-FIX-0143'), 'viewer never sees an unpublished report');
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM results WHERE role = 'viewer' AND entity_type <> 'report'), 'viewer gets nothing but reports');

-- Multi-facet haystack: a report matches by its project's location ("marikina").
TRUNCATE results;
SELECT pg_temp.run_as('5a222222-2222-4222-8222-222222222222', 'engineer', 'marikina', ARRAY['marikina'], ARRAY['report']);
SELECT pg_temp.assert_true((SELECT count(*) = 2 FROM results), 'reports match through the parent project location');

-- Record codes: full ID first, and the trailing digits find it.
TRUNCATE results;
SELECT pg_temp.run_as('5a222222-2222-4222-8222-222222222222', 'engineer', 'code', ARRAY['rpt-fix-0142']);
SELECT pg_temp.assert_true((SELECT code = 'RPT-FIX-0142' FROM results WHERE rank_order = 1), 'full report ID comes first');
TRUNCATE results;
SELECT pg_temp.run_as('5a222222-2222-4222-8222-222222222222', 'engineer', 'digits', ARRAY['0142']);
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM results WHERE code = 'RPT-FIX-0142'), 'trailing digits find the report');

-- One typo in a project name still finds it (pg_trgm word similarity).
TRUNCATE results;
SELECT pg_temp.run_as('5a222222-2222-4222-8222-222222222222', 'engineer', 'typo', ARRAY['marikna'], ARRAY['project']);
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM results WHERE entity_id = '5b111111-1111-4111-8111-111111111111'), 'a one-letter typo still matches');

-- Facet-only query: "critical inspections".
TRUNCATE results;
SELECT pg_temp.run_as('5a222222-2222-4222-8222-222222222222', 'engineer', 'facets', ARRAY[]::text[], ARRAY['inspection'], ARRAY['critical']);
SELECT pg_temp.assert_true((SELECT count(*) >= 2 AND bool_and(entity_type = 'inspection') FROM results), 'state facets filter by risk level');

-- Wildcards are literal.
TRUNCATE results;
SELECT pg_temp.run_as('5a111111-1111-4111-8111-111111111111', 'admin', 'percent', ARRAY['%']);
SELECT pg_temp.assert_true((SELECT count(*) = 1 AND bool_and(entity_id = '5b222222-2222-4222-8222-222222222222') FROM results), '% matches only a literal percent sign');
TRUNCATE results;
SELECT pg_temp.run_as('5a111111-1111-4111-8111-111111111111', 'admin', 'underscore', ARRAY['zeta_']);
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM results), '_ is not a single-character wildcard');
TRUNCATE results;
SELECT pg_temp.run_as('5a111111-1111-4111-8111-111111111111', 'admin', 'backslash', ARRAY['\']);
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM results), 'a backslash is literal');

-- Function security.
SELECT pg_temp.assert_true((SELECT NOT prosecdef FROM pg_proc WHERE oid = 'public.search_workspace(text[],text[],text[],uuid,int)'::regprocedure),
  'search_workspace is SECURITY INVOKER');
SELECT pg_temp.assert_true((SELECT proconfig::text LIKE '%search_path=public, extensions%' FROM pg_proc WHERE oid = 'public.search_workspace(text[],text[],text[],uuid,int)'::regprocedure),
  'search_workspace pins its search_path');
SELECT pg_temp.assert_true(NOT has_function_privilege('anon', 'public.search_workspace(text[],text[],text[],uuid,int)', 'EXECUTE'), 'anon cannot execute search_workspace');
SELECT pg_temp.assert_true(has_function_privilege('authenticated', 'public.search_workspace(text[],text[],text[],uuid,int)', 'EXECUTE'), 'authenticated can execute search_workspace');

-- No session, no rows.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT pg_temp.assert_true((SELECT count(*) = 0 FROM public.search_workspace(ARRAY['zeta'])), 'no session returns nothing');
RESET ROLE;

ROLLBACK;
\echo PASS global search role isolation, wildcard escaping and function security
