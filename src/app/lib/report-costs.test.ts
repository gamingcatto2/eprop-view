import { beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { loadServerModule } from './test-support/server-module'
import { COST_EDITOR_ROLES, canEditCosts, formatPhpPlain, summarizeCost } from './report-costs'

const inspectionId = '11111111-1111-4111-8111-111111111111'
const reportId = '22222222-2222-4222-8222-222222222222'
const costId = '33333333-3333-4333-8333-333333333333'
const userId = '44444444-4444-4444-8444-444444444444'

let role = 'engineer'
let writes: { table: string; op: 'insert' | 'update'; values: Record<string, unknown> }[] = []
let audits: { action: string; before?: unknown; after?: unknown }[] = []
let dbError: { code?: string; message: string } | null = null

function query(table: string) {
  let pending: { op: 'insert' | 'update'; values: Record<string, unknown> } | null = null
  const chain = {
    insert(values: Record<string, unknown>) { pending = { op: 'insert', values }; return chain },
    update(values: Record<string, unknown>) { pending = { op: 'update', values }; return chain },
    select() { return chain },
    eq() { return chain },
    async maybeSingle() {
      return { data: { id: costId, override_php: null, override_reason: null, table_estimate_php: 12000, ai_likely_php: 13000, provenance: 'gemini' }, error: null }
    },
    async single() {
      if (pending) writes.push({ table, ...pending })
      if (dbError) return { data: null, error: dbError }
      return { data: { id: costId, ...(pending?.values ?? {}) }, error: null }
    },
  }
  return chain
}

const actions = loadServerModule<typeof import('../actions/reports-v2')>(new URL('../actions/reports-v2.ts', import.meta.url), {
  '@/app/lib/supabase/server': { createClient: async () => ({ from: query }) },
  '@/app/lib/dal': {
    requireRole: async (allowed: string[]) => {
      if (!allowed.includes(role)) throw new Error('Access denied')
      return { userId, role }
    },
  },
  '@/app/lib/audit': { recordAuditEvent: async (event: { action: string; before?: unknown; after?: unknown }) => { audits.push(event) } },
})

const validInput = {
  inspectionId,
  reportId,
  damageType: 'crack' as const,
  severity: 'medium' as const,
  elementType: 'column' as const,
  amountPhp: 18_500,
  basis: 'Epoxy injection, 6 m, contractor quote dated 2 Dec 2026',
}

beforeEach(() => { role = 'engineer'; writes = []; audits = []; dbError = null })

describe('Engineer-entered repair costs', () => {
  test('only the engineer role may edit costs', () => {
    assert.deepEqual([...COST_EDITOR_ROLES], ['engineer'])
    assert.equal(canEditCosts('engineer'), true)
    for (const other of ['admin', 'inspector', 'viewer', null, undefined] as const) assert.equal(canEditCosts(other), false)
  })

  test('summaries state the engineer figure and basis with no formula or AI range', () => {
    assert.equal(formatPhpPlain(18500), 'PHP 18,500')
    assert.equal(
      summarizeCost({ override_php: 18500, table_estimate_php: null, override_reason: 'Epoxy injection, 6 m' }),
      'Engineer estimate: PHP 18,500. Basis: Epoxy injection, 6 m'
    )
    // Legacy rows fall back to the stored table value.
    assert.equal(
      summarizeCost({ override_php: null, table_estimate_php: 12000, override_reason: null }),
      'Engineer estimate: PHP 12,000. Basis: not recorded.'
    )
  })

  test('an engineer save writes an engineer row with no AI or table figures', async () => {
    const result = await actions.saveCostEstimate(validInput)
    assert.equal(result.ok, true)
    assert.equal(writes.length, 1)
    const row = writes[0].values
    assert.equal(writes[0].op, 'insert')
    assert.equal(row.provenance, 'engineer')
    assert.equal(row.override_php, 18_500)
    assert.equal(row.override_reason, validInput.basis)
    assert.equal(row.confirmed_by, userId)
    assert.ok(row.confirmed_at)
    assert.equal(row.table_estimate_php, null)
    assert.equal(row.divergence_flag, false)
    for (const key of ['ai_low_php', 'ai_likely_php', 'ai_high_php', 'ai_basis', 'ai_confidence']) assert.equal(row[key], null)
    assert.equal(audits[0].action, 'cost_estimate.create')
  })

  test('admin, inspector and viewer cannot save or update costs', async () => {
    for (const other of ['admin', 'inspector', 'viewer']) {
      role = other
      await assert.rejects(actions.saveCostEstimate(validInput), /Access denied/)
      await assert.rejects(actions.updateCostEstimate({ costEstimateId: costId, amountPhp: 1000, basis: 'Revised contractor quote' }), /Access denied/)
    }
    assert.equal(writes.length, 0)
  })

  test('invalid amounts and short bases are refused before any write', async () => {
    for (const amountPhp of [0, -5, 12.5, 100_000_001]) {
      const result = await actions.saveCostEstimate({ ...validInput, amountPhp })
      assert.equal(result.ok, false)
    }
    const short = await actions.saveCostEstimate({ ...validInput, basis: 'quote' })
    assert.equal(short.ok, false)
    assert.equal(writes.length, 0)
  })

  test('an update rewrites the row as the engineer figure and audits the previous values', async () => {
    const result = await actions.updateCostEstimate({ costEstimateId: costId, amountPhp: 21_000, basis: 'Revised contractor quote dated 9 Dec 2026' })
    assert.equal(result.ok, true)
    const row = writes[0].values
    assert.equal(writes[0].op, 'update')
    assert.equal(row.provenance, 'engineer')
    assert.equal(row.override_php, 21_000)
    assert.equal(row.ai_likely_php, null)
    assert.equal(row.table_estimate_php, null)
    assert.equal(audits[0].action, 'cost_estimate.update')
    assert.deepEqual(audits[0].before, { amountPhp: 12000, basis: null, provenance: 'gemini', aiLikelyPhp: 13000 })
  })

  test('report lock guards come back as a readable refusal', async () => {
    dbError = { code: '42501', message: 'Reopen the completed report before changing review data.' }
    const result = await actions.saveCostEstimate(validInput)
    assert.deepEqual(result, { ok: false, error: 'Reopen the completed report before changing review data.' })
  })

  test('AI drafting and costing actions are gone', () => {
    const exported = actions as unknown as Record<string, unknown>
    assert.equal(exported.getRecommendationDraftContext, undefined)
    assert.equal(exported.confirmCostEstimate, undefined)
  })
})
