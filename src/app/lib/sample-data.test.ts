import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { validatePolygon } from './annotation/geometry'
import { SAMPLE_ACCOUNTS, isActorRef, samplePassword, sampleLoginCards } from './seed/sample/accounts'
import { createClock, sampleId } from './seed/sample/core'
import { buildSampleDataset, SAMPLE_PREFIX, SAMPLE_PROJECT_IDS, TABLE_ORDER, type Row } from './seed/sample/dataset'
import { buildProbes } from './seed/sample/verify'

const NOW = new Date('2026-12-01T02:00:00Z')
const dataset = buildSampleDataset(createClock(NOW))
const t = dataset.tables

/** Every `CHECK (col IN (...))` list in the migrations, latest definition wins. */
function migrationChecks(): Map<string, string[]> {
  const dir = new URL('../../../supabase/migrations/', import.meta.url)
  const checks = new Map<string, string[]>()
  for (const file of readdirSync(dir).sort()) {
    const sql = readFileSync(new URL(file, dir), 'utf8').replace(/--[^\n]*/g, '')
    for (const statement of sql.split(/;\s*\n/)) {
      const table = statement.match(/(?:CREATE TABLE(?: IF NOT EXISTS)?|ALTER TABLE(?: ONLY)?(?: IF EXISTS)?)\s+(?:public\.)?(\w+)/i)?.[1]
      if (!table) continue
      for (const match of statement.matchAll(/CHECK\s*\(\s*\(?\s*(\w+)\s*(?:::text\s*)?\)?\s*(?:=\s*ANY\s*\(ARRAY\[|IN\s*\()([^)\]]*)/gi)) {
        const values = [...match[2].matchAll(/'([^']*)'/g)].map((value) => value[1])
        if (values.length) checks.set(`${table}.${match[1]}`, values)
      }
    }
  }
  return checks
}

const FOREIGN_KEYS: Record<string, Record<string, string>> = {
  geospatial_zones: { project_id: 'projects' },
  buildings: { project_id: 'projects' },
  floors: { building_id: 'buildings' },
  structural_elements: { floor_id: 'floors' },
  inspections: { project_id: 'projects', building_id: 'buildings', floor_id: 'floors', structural_element_id: 'structural_elements' },
  environmental_risks: { project_id: 'projects' },
  ar_sessions: { inspection_id: 'inspections' },
  ar_anchors: { session_id: 'ar_sessions', inspection_id: 'inspections', detection_id: 'ai_damage_detections' },
  inspection_images: { inspection_id: 'inspections', source_anchor_id: 'ar_anchors' },
  ai_analysis_jobs: { image_id: 'inspection_images' },
  ai_damage_detections: { image_id: 'inspection_images' },
  image_annotations: { image_id: 'inspection_images' },
  image_comments: { image_id: 'inspection_images' },
  settlement_observations: { building_id: 'buildings', inspection_id: 'inspections' },
  rebound_tests: { inspection_id: 'inspections', structural_element_id: 'structural_elements' },
  rebound_readings: { test_id: 'rebound_tests' },
  soil_investigations: { project_id: 'projects', building_id: 'buildings' },
  reports: { project_id: 'projects', inspection_id: 'inspections' },
  report_revisions: { report_id: 'reports' },
  report_limitations: { report_id: 'reports' },
  recommendations: { report_id: 'reports', inspection_id: 'inspections', detection_id: 'ai_damage_detections' },
  cost_estimates: { report_id: 'reports', inspection_id: 'inspections', detection_id: 'ai_damage_detections' },
  share_tokens: { report_id: 'reports' },
  forensic_assessments: { inspection_id: 'inspections', report_id: 'reports' },
  forensic_evidence: { assessment_id: 'forensic_assessments', image_id: 'inspection_images', detection_id: 'ai_damage_detections' },
  maintenance_priorities: { project_id: 'projects', source_detection_id: 'ai_damage_detections' },
  damage_trends: { project_id: 'projects' },
  risk_hotspots: { project_id: 'projects' },
}

const idsOf = (table: string) => new Set(t[table as keyof typeof t].map((row: Row) => String(row.id)))
const time = (value: unknown) => new Date(String(value)).getTime()

describe('Sample dataset', () => {
  test('is deterministic for a given clock', () => {
    assert.deepEqual(buildSampleDataset(createClock(NOW)), dataset)
  })

  test('sample ids are stable UUIDs derived from their key', () => {
    assert.equal(sampleId('project:northgate'), sampleId('project:northgate'))
    assert.notEqual(sampleId('project:northgate'), sampleId('project:bayview'))
    assert.match(sampleId('anything'), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.deepEqual(dataset.projectIds, SAMPLE_PROJECT_IDS)
  })

  test('every table has rows and unique ids', () => {
    for (const table of TABLE_ORDER) {
      if (table === 'checklist_responses') continue // written from the live templates
      const rows = t[table]
      assert.ok(rows.length > 0, `${table} is empty`)
      if (table === 'audit_events') continue // bigserial id
      assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, `${table} has duplicate ids`)
    }
  })

  test('every foreign key resolves inside the dataset', () => {
    for (const [table, columns] of Object.entries(FOREIGN_KEYS)) {
      for (const [column, target] of Object.entries(columns)) {
        const targets = idsOf(target)
        for (const row of t[table as keyof typeof t]) {
          const value = row[column]
          if (value == null) continue
          assert.ok(targets.has(String(value)), `${table}.${column} → ${target} missing ${value}`)
        }
      }
    }
    const projects = new Set(SAMPLE_PROJECT_IDS)
    for (const object of dataset.objects) assert.ok(object.path.startsWith(`${SAMPLE_PREFIX}/`), object.path)
    for (const image of t.inspection_images) {
      assert.ok(dataset.objects.some((object) => object.path === image.storage_path && object.bucket === image.storage_bucket), `no photo for ${image.storage_path}`)
    }
    assert.ok(t.inspections.every((row) => projects.has(String(row.project_id))))
  })

  test('every actor reference names a cast member', () => {
    for (const table of TABLE_ORDER) {
      for (const row of t[table]) {
        for (const [column, value] of Object.entries(row)) {
          if (typeof value === 'string' && value.startsWith('acct:')) assert.ok(isActorRef(value), `${table}.${column} = ${value}`)
        }
      }
    }
  })

  test('enum values satisfy the database CHECK constraints', () => {
    const checks = migrationChecks()
    assert.ok(checks.size > 30, 'the CHECK parser found too few constraints')
    let checked = 0
    for (const table of TABLE_ORDER) {
      for (const row of t[table]) {
        for (const [column, value] of Object.entries(row)) {
          const allowed = checks.get(`${table}.${column}`)
          if (!allowed || value == null) continue
          checked++
          assert.ok(allowed.includes(String(value)), `${table}.${column} = '${value}' (allowed: ${allowed.join(', ')})`)
        }
      }
    }
    for (const object of dataset.objects) {
      if (object.storageClass) assert.ok(checks.get('storage_audit.storage_class')!.includes(object.storageClass))
    }
    assert.ok(checked > 500)
  })

  test('every status of the main workflows is represented', () => {
    const statuses = (table: keyof typeof t, column = 'status') => new Set(t[table].map((row) => row[column]))
    assert.deepEqual([...statuses('projects')].sort(), ['active', 'cancelled', 'completed', 'on_hold'])
    assert.deepEqual([...statuses('inspections')].sort(), ['completed', 'in_progress', 'pending', 'requires_followup'])
    assert.deepEqual([...statuses('reports')].sort(), ['completed', 'critical', 'in_review', 'open'])
    assert.deepEqual([...statuses('image_annotations')].sort(), ['approved', 'draft', 'rejected', 'submitted'])
    assert.deepEqual([...statuses('recommendations')].sort(), ['draft', 'signed', 'superseded'])
    assert.deepEqual([...statuses('ar_sessions')].sort(), ['active', 'completed', 'paused'])
    assert.deepEqual([...statuses('maintenance_priorities')].sort(), ['completed', 'deferred', 'in_progress', 'pending'])
    assert.ok(statuses('ai_analysis_jobs').has('failed') && statuses('ai_analysis_jobs').has('running'))
    const provenance = statuses('ai_damage_detections', 'provenance')
    for (const value of ['model', 'heuristic', 'deepseek', 'engineer']) assert.ok(provenance.has(value), `no ${value} detection`)
    assert.ok(t.inspections.some((row) => row.lead_inspector_id == null), 'no unassigned inspection')
    assert.ok(t.cost_estimates.some((row) => row.divergence_flag === true), 'no divergent cost')
  })

  test('annotation geometry matches its kind and stays in the unit square', () => {
    for (const row of t.image_annotations) {
      const kind = row.geometry_kind
      if (kind === 'none') {
        assert.equal(row.polygon, null)
        assert.equal(row.bbox, null)
        assert.equal(row.severity, null)
        continue
      }
      assert.ok(row.severity, `${row.id} has geometry but no severity`)
      if (kind === 'polygon') {
        const result = validatePolygon(row.polygon as { x: number; y: number }[])
        assert.ok(result.ok, `${row.id}: ${result.ok ? '' : result.reason}`)
      } else {
        const box = row.bbox as { x: number; y: number; width: number; height: number }
        assert.ok(box.width > 0 && box.height > 0 && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1 + 1e-9 && box.y + box.height <= 1 + 1e-9, `${row.id} bbox out of range`)
      }
    }
    for (const row of t.ai_damage_detections) {
      const box = row.bbox as number[] | { x: number; y: number; width: number; height: number } | null
      if (!box || Array.isArray(box)) continue
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1 + 1e-9 && box.y + box.height <= 1 + 1e-9, `${row.id} detection bbox out of range`)
    }
  })

  test('dates are ordered and never after the seed run, whatever time it runs', () => {
    for (const at of ['2026-12-01T02:00:00Z', '2026-12-01T16:30:00Z', '2026-12-01T23:59:00Z']) checkDates(buildSampleDataset(createClock(new Date(at))).tables, new Date(at).getTime())
  })
})

function checkDates(t: ReturnType<typeof buildSampleDataset>['tables'], now: number) {
  {
    for (const row of t.inspections) {
      if (row.status !== 'pending') assert.ok(time(row.created_at) <= now, `${row.id} created in the future`)
    }
    for (const row of t.image_annotations) assert.ok(time(row.updated_at) >= time(row.created_at), `${row.id} reviewed before it was drawn`)
    for (const row of t.report_revisions) assert.ok(time(row.changed_at) <= now, `${row.id} revised in the future`)
    for (const row of t.audit_events) assert.ok(time(row.created_at) <= now, `${row.action} is in the future`)
    const audit = t.audit_events.map((row) => time(row.created_at))
    assert.deepEqual(audit, [...audit].sort((a, b) => a - b))
    for (const row of t.audit_events) assert.equal((row.metadata as Record<string, unknown>).sample, true)
  }
  // Nothing but expiry dates and scheduled (pending) inspections may sit in the future.
  for (const [table, rows] of Object.entries(t)) {
    for (const row of rows) {
      if (table === 'inspections' && row.status === 'pending') continue
      for (const [column, value] of Object.entries(row)) {
        if (!column.endsWith('_at') || column === 'expires_at' || typeof value !== 'string') continue
        assert.ok(time(value) <= now, `${table}.${column} is in the future (${value})`)
      }
    }
  }
}

describe('Sample cast', () => {
  test('covers every role, a deactivated account and a newcomer with no records', () => {
    const roles = new Set(SAMPLE_ACCOUNTS.filter((account) => account.isActive).map((account) => account.role))
    assert.deepEqual([...roles].sort(), ['admin', 'engineer', 'inspector', 'viewer'])
    assert.ok(SAMPLE_ACCOUNTS.some((account) => !account.isActive))
    assert.equal(new Set(SAMPLE_ACCOUNTS.map((account) => account.email)).size, SAMPLE_ACCOUNTS.length)
    assert.equal(dataset.expectations.inspectionsByLead.bea ?? 0, 0)
  })

  test('inspectors own different slices, and two of them share a project', () => {
    const leadOf = (key: string) => t.inspections.filter((row) => row.lead_inspector_id === `acct:${key}`)
    const alex = leadOf('alex')
    const juan = leadOf('juan')
    assert.ok(alex.length > 0 && juan.length > 0)
    assert.equal(alex.filter((row) => juan.some((other) => other.id === row.id)).length, 0)
    const shared = new Set(alex.map((row) => row.project_id))
    assert.ok(juan.some((row) => shared.has(row.project_id)), 'Alex and Juan should share a project')
  })

  test('passwords: public defaults unless overridden, and hidden from the picker when overridden', () => {
    const previous = process.env.SAMPLE_ACCOUNT_PASSWORD
    try {
      delete process.env.SAMPLE_ACCOUNT_PASSWORD
      assert.equal(samplePassword({ role: 'admin' }), 'AdminPassword123!')
      assert.ok(sampleLoginCards().every((card) => card.password))
      process.env.SAMPLE_ACCOUNT_PASSWORD = 'short'
      assert.equal(samplePassword({ role: 'viewer' }), 'ViewerPassword123!', 'too-short overrides are ignored')
      process.env.SAMPLE_ACCOUNT_PASSWORD = 'team-secret-2026'
      assert.equal(samplePassword({ role: 'viewer' }), 'team-secret-2026')
      assert.ok(sampleLoginCards().every((card) => card.password === null))
    } finally {
      if (previous == null) delete process.env.SAMPLE_ACCOUNT_PASSWORD
      else process.env.SAMPLE_ACCOUNT_PASSWORD = previous
    }
  })

  test('the identity verifier expects what the policies promise', () => {
    const ids = new Map(SAMPLE_ACCOUNTS.map((account) => [account.key, `uuid-${account.key}`]))
    const probes = buildProbes(dataset, ids)
    const expect = (key: string, table: string) => {
      const account = SAMPLE_ACCOUNTS.find((candidate) => candidate.key === key)!
      return probes.find((probe) => probe.table === table)!.expect(account, ids.get(account.key)!)
    }
    assert.equal(expect('sarah', 'reports'), t.reports.length)
    assert.equal(expect('alex', 'reports'), 0)
    assert.equal(expect('carmen', 'reports'), dataset.expectations.completedReports)
    assert.equal(expect('alex', 'inspections'), dataset.expectations.inspectionsByLead.alex + dataset.expectations.unassignedInspections)
    assert.equal(expect('bea', 'inspections'), dataset.expectations.unassignedInspections)
    assert.equal(expect('carmen', 'inspections'), t.inspections.length)
    assert.equal(expect('sarah', 'audit_events'), 0)
    assert.deepEqual(expect('admin', 'audit_events'), { atLeast: t.audit_events.length })
    assert.equal(expect('carmen', 'share_tokens'), 0)
    for (const table of ['inspection_images', 'ai_damage_detections', 'image_annotations'] as const) {
      assert.ok(t[table].length > 0)
      for (const key of ['admin', 'sarah', 'alex', 'carmen']) assert.equal(expect(key, table), t[table].length)
    }
  })
})
