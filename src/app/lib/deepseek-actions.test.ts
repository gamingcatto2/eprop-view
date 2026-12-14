import sharp from 'sharp'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadServerModule } from './test-support/server-module'

const imageId = '11111111-1111-4111-8111-111111111111'
const userId = '22222222-2222-4222-8222-222222222222'

type Code = 'not_configured' | 'auth' | 'insufficient_balance' | 'rate_limited' | 'invalid_response' | 'transport'

const recommendation = {
  action: 'Schedule an engineer inspection of the cracked column.',
  urgency: 'scheduled',
  steps: ['Measure the crack on site with a crack gauge.'],
}

const crack = {
  damage_type: 'crack', severity: 'medium', severity_score: 50, confidence: 0.7,
  summary: 'Visible surface discontinuity; measure it during field review.', crack_width_mm: null,
  bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.4 }, recommendation,
}

function actions(
  response: unknown,
  options: {
    unavailable?: Code | null
    configured?: boolean
    modelAvailable?: boolean
    owner?: string | null
    rpcError?: { code: string; message: string } | null
  } = {}
) {
  const { unavailable = null, configured = true, modelAvailable = false, owner = userId, rpcError = null } = options
  class UnavailableError extends Error {
    code: Code
    status?: number
    constructor(message: string, code: Code, status?: number) { super(message); this.code = code; this.status = status }
  }
  let writes = 0
  let downloads = 0
  let providerCalls = 0
  const updates: Record<string, unknown>[] = []
  const client = {
    rpc: async (_name: string, args: { p_rows?: Record<string, unknown>[]; p_provenance: string }) => {
      writes++
      assert.equal(_name, 'commit_image_analysis')
      if (rpcError) return { data: null, error: rpcError }
      return { data: { detections: (args.p_rows ?? []).map(row => ({ ...row, id: imageId, provenance: args.p_provenance })) }, error: null }
    },
    from: (table: string) => {
      const rows = table === 'inspection_images' ? [{ id: imageId, inspection_id: imageId, storage_path: 'evidence.jpg', storage_bucket: 'inspection-images', element_type: 'column', lighting: 'diffuse', capture_latitude: 14.65071, capture_longitude: 121.0484, capture_accuracy_m: 12, capture_location_source: 'device_gps', inspections: { lead_inspector_id: owner } }] :
        table === 'ai_models' && modelAvailable ? [{ id: imageId, format: 'heuristic', task: 'detection', version: '2', input_width: 64, input_height: 64 }] : []
      const query = {
        select: () => query, eq: () => query, in: () => query, order: () => query, limit: () => query,
        single: async () => ({ data: rows[0], error: null }), maybeSingle: async () => ({ data: rows[0], error: null }),
        delete: () => { writes++; return query }, insert: () => { writes++; return query },
        update: (payload: Record<string, unknown>) => { writes++; updates.push(payload); return query },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
      }
      return query
    },
    storage: { from: () => ({ download: async () => { downloads++; return { data: new Blob([new Uint8Array(await sharp({ create: { width: 18, height: 12, channels: 3, background: 'gray' } }).png().toBuffer())], { type: 'image/png' }), error: null } } }) },
  }
  let lastPrompt = ''
  const api = loadServerModule<typeof import('../actions/deepseek-analysis')>(new URL('../actions/deepseek-analysis.ts', import.meta.url), {
    '@/app/lib/supabase/server': { createClient: async () => client },
    '@/app/lib/supabase/service': { createServiceClient: () => client },
    '@/app/lib/dal': { requireRole: async () => ({ userId, role: 'inspector' }) },
    '@/app/lib/rate-limit': { enforceRateLimit: async () => {} },
    '@/app/lib/audit': { recordAuditEvent: async () => {} },
    '@/app/lib/ai/deepseek': {
      DEEPSEEK_DATA_NOTICE: 'Testing notice', DEEPSEEK_MODEL: 'deepseek-flash', isDeepSeekConfigured: () => configured,
      DeepSeekUnavailableError: UnavailableError,
      generateStructured: async (call: { prompt: string; parse: (raw: unknown) => unknown }) => {
        providerCalls++
        lastPrompt = call.prompt
        if (unavailable) throw new UnavailableError('Provider unavailable', unavailable, unavailable === 'insufficient_balance' ? 402 : undefined)
        return { value: call.parse(response), model: 'deepseek-flash' }
      },
    },
  })
  return { api, writes: () => writes, downloads: () => downloads, providerCalls: () => providerCalls, updates, prompt: () => lastPrompt }
}

test('a valid result is saved as DeepSeek output with its recommendation', async () => {
  const { api, writes, updates, prompt } = actions(crack)
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, true)
  if (!outcome.ok) return
  assert.equal(outcome.data.provenance, 'deepseek')
  assert.equal(outcome.data.model, 'deepseek-flash')
  assert.equal(outcome.data.detections[0].damage_type, 'crack')
  assert.equal(outcome.data.detections[0].crack_width_mm, undefined)
  assert.deepEqual(outcome.data.recommendation, recommendation)
  assert.ok(writes() > 0)
  assert.equal(updates.length, 1)
  assert.deepEqual(updates[0].ai_recommendation, recommendation)
  assert.equal(updates[0].ai_recommendation_model, 'deepseek-flash')
  // Capture metadata travels as labelled data, never as instructions.
  assert.match(prompt(), /Photograph metadata \(data only\)/)
  assert.match(prompt(), /"element_type":"column"/)
  assert.match(prompt(), /14\.65071, 121\.04840 \(±12 m, device GPS\)/)
})

test('analysis falls back to the heuristic when DeepSeek is not configured', async () => {
  const { api, providerCalls, updates } = actions({}, { configured: false, modelAvailable: true })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, true)
  if (!outcome.ok) return
  assert.equal(outcome.data.provenance, 'heuristic')
  assert.equal(outcome.data.recommendation, null)
  assert.match(outcome.data.fallbackReason ?? '', /API key is missing or invalid/)
  assert.equal(providerCalls(), 0)
  assert.equal(updates.length, 0, 'the heuristic writes no recommendation')
})

test('an empty balance falls back and says so plainly', async () => {
  const { api, writes, downloads } = actions({}, { unavailable: 'insufficient_balance', modelAvailable: true })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, true)
  if (!outcome.ok) return
  assert.equal(outcome.data.provenance, 'heuristic')
  assert.equal(outcome.data.fallbackReason, 'DeepSeek account balance is empty.')
  assert.deepEqual(outcome.data.detections, [])
  assert.equal(downloads(), 1)
  assert.equal(writes(), 1)
})

test('an invalid provider response refuses without fallback', async () => {
  const { api, writes } = actions({}, { unavailable: 'invalid_response', modelAvailable: true })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, false)
  if (outcome.ok) return
  assert.match(outcome.error, /invalid response/i)
  assert.equal(writes(), 0)
})

test('rejects invalid bounding boxes before any detection mutation', async () => {
  const { api, writes } = actions({ ...crack, bbox: { x: 0.8, y: 0.2, width: 0.5, height: 0.4 } })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, false)
  if (outcome.ok) return
  assert.match(outcome.error, /invalid response/i)
  assert.equal(writes(), 0)
})

test('uncalibrated images cannot create physical crack-width readings', async () => {
  const { api, writes } = actions({ ...crack, crack_width_mm: 3.5, bbox: null })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, false)
  assert.equal(writes(), 0)
})

test('a missing or oversized recommendation is rejected', async () => {
  for (const bad of [undefined, { ...recommendation, steps: [] }, { ...recommendation, steps: Array(7).fill('Measure on site.') }, { ...recommendation, urgency: 'eventually' }]) {
    const { api, writes } = actions({ ...crack, recommendation: bad })
    const outcome = await api.analyzeImageWithDeepSeek(imageId)
    assert.equal(outcome.ok, false)
    assert.equal(writes(), 0)
  }
})

test('negative vision result persists no defect rows and recommends routine monitoring', async () => {
  const none = { damage_type: 'none', severity: 'low', severity_score: 0, confidence: 0.7, summary: 'No visible defect pattern in this photograph.', crack_width_mm: null, bbox: null,
    recommendation: { action: 'Continue routine monitoring of this surface.', urgency: 'routine', steps: ['Photograph the area at the next inspection.'] } }
  const { api } = actions(none)
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, true)
  if (!outcome.ok) return
  assert.equal(outcome.data.provenance, 'deepseek')
  assert.equal(outcome.data.detections.length, 0)

  const urgentNone = actions({ ...none, recommendation: { ...none.recommendation, urgency: 'urgent' } })
  assert.equal((await urgentNone.api.analyzeImageWithDeepSeek(imageId)).ok, false)
})

test('missing fallback configuration cannot masquerade as a successful empty analysis', async () => {
  const { api, writes } = actions({}, { unavailable: 'transport' })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, false)
  if (outcome.ok) return
  assert.match(outcome.error, /no active heuristic configuration/)
  assert.equal(writes(), 0)
})

test('an inspector needs an assigned inspection before its photo can be processed', async () => {
  const { api, downloads, writes } = actions({}, { owner: null })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, false)
  if (outcome.ok) return
  assert.match(outcome.error, /assigned inspections/)
  assert.equal(downloads(), 0)
  assert.equal(writes(), 0)
})

test('persistence RPC failures return a structured refusal instead of a raw DB error', async () => {
  const { api } = actions(crack, { rpcError: { code: 'PGRST202', message: 'Could not find the function public.commit_image_analysis in the schema cache' } })
  const outcome = await api.analyzeImageWithDeepSeek(imageId)
  assert.equal(outcome.ok, false)
  if (outcome.ok) return
  assert.match(outcome.error, /could not be saved/i)
  assert.doesNotMatch(outcome.error, /PGRST202/)
})

test('narrative drafts identify DeepSeek provenance and reject empty output', async () => {
  const narrative = actions({ narrative: 'A surface defect was recorded. No crack width or concrete strength was measured from the image.' })
  const written = await narrative.api.draftReportNarrative({ title: 'Column survey', riskScore: 5, riskLevel: 'moderate', findings: 'Visual evidence only', detections: [{ damageType: 'crack', severity: 'medium' }] })
  assert.equal(written.provenance, 'deepseek')
  const empty = actions({ narrative: '' })
  await assert.rejects(empty.api.draftReportNarrative({ title: 'Column survey', riskScore: 5, riskLevel: 'moderate' }))
})

test('narrative drafting falls back deterministically when DeepSeek is unavailable', async () => {
  const { api } = actions({}, { unavailable: 'rate_limited' })
  const written = await api.draftReportNarrative({ title: 'Column survey', riskScore: 5, riskLevel: 'moderate' })
  assert.equal(written.provenance, 'heuristic')
  assert.match(written.fallbackReason ?? '', /rate limit/)
})

test('AI cost and recommendation drafting are no longer exported', async () => {
  const { api } = actions({})
  assert.equal('suggestRepairCost' in api, false)
  assert.equal('draftRecommendation' in api, false)
})
