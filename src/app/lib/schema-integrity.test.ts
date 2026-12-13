import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

/**
 * Static checks over supabase/migrations, read in order with the latest
 * definition winning, for schema rules that no runtime test exercises
 * without a database.
 */

const dir = new URL('../../../supabase/migrations/', import.meta.url)
const files = readdirSync(dir).filter((name) => /^\d{3}_.*\.sql$/.test(name)).sort()
const strip = (sql: string) => sql.replace(/--[^\n]*/g, '')
const migrations = files.map((name) => ({ name, sql: strip(readFileSync(new URL(name, dir), 'utf8')) }))
const quotedList = (text: string) => [...text.matchAll(/'([^']*)'/g)].map((match) => match[1])

/** Latest `CHECK (col IN (...))` per table.column. */
function tableChecks(): Map<string, string[]> {
  const checks = new Map<string, string[]>()
  for (const { sql } of migrations) {
    for (const statement of sql.split(/;\s*\n/)) {
      const table = statement.match(/(?:CREATE TABLE(?: IF NOT EXISTS)?|ALTER TABLE(?: ONLY)?(?: IF EXISTS)?)\s+(?:public\.)?(\w+)/i)?.[1]
      if (!table) continue
      for (const match of statement.matchAll(/CHECK\s*\(\s*(\w+)\s+IN\s*\(([^)]*)\)/gi)) {
        checks.set(`${table}.${match[1]}`, quotedList(match[2]))
      }
    }
  }
  return checks
}

interface Policy {
  table: string
  command: string
  using: string | null
  file: string
}

/** Policies on public tables still in force after every migration, by `table.name`. */
function effectivePolicies(): Map<string, Policy> {
  const policies = new Map<string, Policy>()
  const pattern =
    /DROP POLICY IF EXISTS\s+"?(\w+)"?\s+ON\s+(?:public\.)?(\w+)\s*;|CREATE POLICY\s+"?(\w+)"?\s+ON\s+(?:public\.)?(\w+)\s+(?:AS\s+\w+\s+)?FOR\s+(\w+)([^;]*);/gi
  for (const { name: file, sql } of migrations) {
    for (const match of sql.matchAll(pattern)) {
      if (match[1]) {
        policies.delete(`${match[2]}.${match[1]}`)
        continue
      }
      const using = match[6].match(/USING\s*\(([\s\S]*?)\)\s*(?:WITH CHECK|$)/i)?.[1].trim() ?? null
      policies.set(`${match[4]}.${match[3]}`, { table: match[4], command: match[5].toUpperCase(), using, file })
    }
  }
  return policies
}

/** Body of the latest CREATE [OR REPLACE] FUNCTION public.<name>. */
function latestFunction(name: string): { file: string; body: string } {
  let latest: { file: string; body: string } | null = null
  for (const { name: file, sql } of migrations) {
    const pattern = new RegExp(`CREATE (?:OR REPLACE )?FUNCTION (?:public\\.)?${name}\\s*\\(([\\s\\S]*?)\\$(\\w*)\\$([\\s\\S]*?)\\$\\2\\$`, 'gi')
    for (const match of sql.matchAll(pattern)) latest = { file, body: match[1] + match[3] }
  }
  assert.ok(latest, `${name} is defined in a migration`)
  return latest
}

/** Triggers still in force, by `table.name`, with the function each runs. */
function effectiveTriggers(): Map<string, { timing: string; fn: string }> {
  const triggers = new Map<string, { timing: string; fn: string }>()
  const pattern =
    /DROP TRIGGER IF EXISTS\s+(\w+)\s+ON\s+(?:public\.)?(\w+)\s*;|CREATE TRIGGER\s+(\w+)\s+(BEFORE|AFTER)\s+([\w\s]+?)\s+ON\s+(?:public\.)?(\w+)[\s\S]*?EXECUTE (?:FUNCTION|PROCEDURE)\s+(?:public\.)?(\w+)/gi
  for (const { sql } of migrations) {
    for (const match of sql.matchAll(pattern)) {
      if (match[1]) triggers.delete(`${match[2]}.${match[1]}`)
      else triggers.set(`${match[6]}.${match[3]}`, { timing: `${match[4]} ${match[5]}`.toUpperCase(), fn: match[7] })
    }
  }
  return triggers
}

describe('Migration parsing', () => {
  test('finds the migrations, the zone checks and the read policies', () => {
    assert.ok(files.length >= 28)
    assert.ok(tableChecks().has('geospatial_zones.zone_type'))
    assert.ok(effectivePolicies().has('projects.projects_select_authenticated'))
  })
})

describe('upsert_geospatial_zone', () => {
  const checks = tableChecks()
  const fn = latestFunction('upsert_geospatial_zone')
  const allowed = (param: string) => {
    const match = fn.body.match(new RegExp(`${param}\\s+NOT IN\\s*\\(([^)]*)\\)`, 'i'))
    assert.ok(match, `upsert_geospatial_zone validates ${param}`)
    return quotedList(match[1]).sort()
  }

  test('accepts exactly the zone types geospatial_zones allows', () => {
    assert.deepEqual(allowed('p_zone_type'), [...checks.get('geospatial_zones.zone_type')!].sort())
    assert.ok(!allowed('p_zone_type').includes('other'))
  })

  test('accepts exactly the risk levels geospatial_zones allows', () => {
    assert.deepEqual(allowed('p_risk_level'), [...checks.get('geospatial_zones.risk_level')!].sort())
    assert.ok(!allowed('p_risk_level').includes('zone_d'))
  })

  test('stays admin-only', () => {
    assert.match(fn.body, /get_my_role\(\) IS DISTINCT FROM 'admin'/)
  })
})

describe('Read access for deactivated accounts', () => {
  // get_my_role() is NULL for an inactive profile, so a read policy that
  // does not require a role leaks rows to deactivated accounts.
  const policies = effectivePolicies()
  for (const table of ['projects', 'inspection_images', 'ai_damage_detections', 'image_annotations']) {
    test(`${table}: every read policy requires a role`, () => {
      const reads = [...policies.values()].filter((policy) => policy.table === table && (policy.command === 'SELECT' || policy.command === 'ALL'))
      assert.ok(reads.some((policy) => policy.command === 'SELECT'), `${table} has a SELECT policy`)
      for (const policy of reads) {
        assert.ok(policy.using, `${table} policy from ${policy.file} has a USING clause`)
        assert.notEqual(policy.using.replace(/[\s()]/g, '').toLowerCase(), 'true', `${table} policy from ${policy.file} is USING (true)`)
        assert.match(policy.using, /get_my_role\(\)/, `${table} policy from ${policy.file} checks the role`)
      }
    })
  }
})

describe('forensic_evidence targets', () => {
  const triggers = effectiveTriggers()
  const sql = migrations.map((migration) => migration.sql).join('\n')

  test('keeps the CHECK that evidence has a photo or a detection', () => {
    assert.match(sql, /CONSTRAINT forensic_evidence_target CHECK \(image_id IS NOT NULL OR detection_id IS NOT NULL\)/)
    assert.doesNotMatch(sql, /DROP CONSTRAINT(?: IF EXISTS)? forensic_evidence_target/i)
  })

  test('links to photos and detections are still SET NULL, so evidence with another target survives', () => {
    assert.match(sql, /image_id\s+uuid REFERENCES public\.inspection_images\(id\) ON DELETE SET NULL/)
    assert.match(sql, /detection_id\s+uuid REFERENCES public\.ai_damage_detections\(id\) ON DELETE SET NULL/)
  })

  for (const [table, otherTarget] of [
    ['inspection_images', 'detection_id'],
    ['ai_damage_detections', 'image_id'],
  ] as const) {
    test(`deleting from ${table} first removes evidence left with no target`, () => {
      const trigger = [...triggers.entries()].find(([key, value]) => key.startsWith(`${table}.`) && /forensic_evidence/.test(value.fn))
      assert.ok(trigger, `${table} has a trigger that cleans forensic_evidence`)
      assert.equal(trigger[1].timing, 'BEFORE DELETE')
      const fn = latestFunction(trigger[1].fn)
      assert.match(fn.body, /SECURITY DEFINER/, 'runs regardless of the caller’s RLS')
      assert.match(fn.body, /SET search_path = public/)
      assert.match(fn.body, /DELETE FROM public\.forensic_evidence/)
      assert.match(fn.body, new RegExp(`fe\\.${otherTarget} IS NULL`), 'removes evidence whose other link is empty')
      assert.match(fn.body, /NOT EXISTS/, 'removes evidence whose other target is gone too')
      assert.match(fn.body, /RETURN OLD/, 'lets the delete proceed')
    })
  }

  test('a photo delete also removes evidence whose detection is on that photo', () => {
    const fn = latestFunction('forensic_evidence_drop_for_image')
    assert.match(fn.body, /d\.image_id <> OLD\.id/)
  })
})
