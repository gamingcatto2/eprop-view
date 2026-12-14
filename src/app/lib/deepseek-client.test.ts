import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadServerModule } from './test-support/server-module'

type Client = typeof import('./ai/deepseek')

// A syntactically valid but fake key. Never a real credential.
const FAKE_KEY = 'sk-unit-test-not-a-real-key'
const instantTimeout = (fn: () => void) => { fn(); return 0 }

function client(key: string, fetch: typeof globalThis.fetch, env: Record<string, string> = {}) {
  return loadServerModule<Client>(new URL('./ai/deepseek.ts', import.meta.url), {}, {
    process: { env: { DEEPSEEK_API_KEY: key, ...env } },
    fetch,
    setTimeout: instantTimeout,
  })
}

function completion(content: string | null, finish_reason = 'stop', model = 'deepseek-flash') {
  return Response.json({ model, choices: [{ message: { role: 'assistant', content }, finish_reason }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })
}

const base = { system: 'Classify.', prompt: 'Test', example: { answer: 'text' }, parse: (raw: unknown) => raw as { answer: string } }

test('placeholder and malformed keys are not treated as configured', () => {
  for (const key of ['', '[SENSITIVE]', 'placeholder-key', 'your_deepseek_key', 'AIza-not-deepseek']) {
    assert.equal(client(key, globalThis.fetch).isDeepSeekConfigured(), false, key)
  }
  assert.equal(client(FAKE_KEY, globalThis.fetch).isDeepSeekConfigured(), true)
})

test('an unconfigured key fails before any network call', async () => {
  let calls = 0
  const api = client('[SENSITIVE]', async () => { calls++; return completion('{}') })
  await assert.rejects(api.generateStructured(base), (error: { code?: string }) => error.code === 'not_configured')
  assert.equal(calls, 0)
})

test('request body uses the model, json mode, disabled thinking and an image data URL', async () => {
  let seen: { url: string; headers: Record<string, string>; body: Record<string, unknown> } | null = null
  const api = client(FAKE_KEY, async (url, init) => {
    seen = { url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) }
    return completion('{"answer":"inspect first"}')
  })
  const result = await api.generateStructured({ ...base, image: { data: 'AAAA', mimeType: 'image/jpeg' } })
  assert.equal(result.value.answer, 'inspect first')
  assert.equal(result.model, 'deepseek-flash')
  assert.ok(seen)
  const { url, headers, body } = seen as NonNullable<typeof seen>
  assert.equal(url, 'https://api.deepseek.com/chat/completions')
  assert.equal(headers.authorization, `Bearer ${FAKE_KEY}`)
  assert.equal(body.model, 'deepseek-flash')
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.deepEqual(body.response_format, { type: 'json_object' })
  assert.equal(body.temperature, 0.2)
  assert.equal(body.max_tokens, 2048)
  const messages = body.messages as { role: string; content: unknown }[]
  assert.equal(messages[0].role, 'system')
  assert.match(String(messages[0].content), /json/)
  assert.match(String(messages[0].content), /"answer": "text"/)
  const parts = messages[1].content as { type: string; image_url?: { url: string; detail: string } }[]
  assert.equal(parts[0].type, 'text')
  assert.deepEqual(parts[1], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA', detail: 'high' } })
})

test('DEEPSEEK_MODEL overrides the model id', async () => {
  let model = ''
  const api = client(FAKE_KEY, async (_url, init) => {
    model = JSON.parse(String(init?.body)).model
    return completion('{"answer":"ok"}', 'stop', 'deepseek-flash-next')
  }, { DEEPSEEK_MODEL: 'deepseek-flash-next' })
  const result = await api.generateStructured(base)
  assert.equal(model, 'deepseek-flash-next')
  assert.equal(api.DEEPSEEK_MODEL, 'deepseek-flash-next')
  assert.equal(result.model, 'deepseek-flash-next')
})

test('a 503 is retried once, then succeeds', async () => {
  let calls = 0
  const api = client(FAKE_KEY, async () => {
    calls++
    return calls === 1 ? Response.json({ error: { message: 'Server overloaded' } }, { status: 503 }) : completion('{"answer":"second try"}')
  })
  const result = await api.generateStructured(base)
  assert.equal(calls, 2)
  assert.equal(result.value.answer, 'second try')
})

test('temporary failures are retried exactly once before giving up', async () => {
  for (const first of [429, 500, 504, 'network', 'insufficient_system_resource'] as const) {
    let calls = 0
    const api = client(FAKE_KEY, async () => {
      calls++
      if (first === 'network') throw new TypeError('fetch failed')
      if (first === 'insufficient_system_resource') return completion('', 'insufficient_system_resource')
      return Response.json({ error: { message: 'Temporary failure' } }, { status: first })
    })
    await assert.rejects(api.generateStructured(base), (error: { code?: string }) =>
      first === 429 ? error.code === 'rate_limited' : error.code === 'transport')
    assert.equal(calls, 2, String(first))
  }
})

test('402 maps to insufficient_balance and 401 to auth, with no retry', async () => {
  for (const [status, code] of [[402, 'insufficient_balance'], [401, 'auth']] as const) {
    let calls = 0
    const api = client(FAKE_KEY, async () => { calls++; return Response.json({ error: { message: 'No' } }, { status }) })
    await assert.rejects(api.generateStructured(base), (error: { code?: string; status?: number }) => error.code === code && error.status === status)
    assert.equal(calls, 1)
  }
})

test('request bugs (400, 422) are not retried', async () => {
  for (const status of [400, 422]) {
    let calls = 0
    const api = client(FAKE_KEY, async () => { calls++; return Response.json({ error: { message: 'Bad request' } }, { status }) })
    await assert.rejects(api.generateStructured(base))
    assert.equal(calls, 1)
  }
})

test('blank content is retried once, then rejected as invalid', async () => {
  let calls = 0
  const recovering = client(FAKE_KEY, async () => { calls++; return calls === 1 ? completion('   \n ') : completion('{"answer":"filled"}') })
  assert.equal((await recovering.generateStructured(base)).value.answer, 'filled')
  assert.equal(calls, 2)

  calls = 0
  const blank = client(FAKE_KEY, async () => { calls++; return completion('  ') })
  await assert.rejects(blank.generateStructured(base), (error: { code?: string }) => error.code === 'invalid_response')
  assert.equal(calls, 2)
})

test('any finish_reason other than stop is rejected', async () => {
  for (const finish of ['length', 'content_filter', 'tool_calls', 'aborted']) {
    let calls = 0
    const api = client(FAKE_KEY, async () => { calls++; return completion('{"answer":"partial"}', finish) })
    await assert.rejects(api.generateStructured(base), (error: { code?: string }) => error.code === 'invalid_response')
    assert.equal(calls, 1, finish)
  }
})

test('malformed JSON and failed validation are rejected without retry', async () => {
  for (const text of ['not JSON', '{"answer":0}']) {
    let calls = 0
    const api = client(FAKE_KEY, async () => { calls++; return completion(text) })
    await assert.rejects(api.generateStructured({ ...base, parse: raw => {
      if (typeof (raw as { answer: unknown }).answer !== 'string') throw new Error('Expected a useful sentence')
      return raw as { answer: string }
    } }), /valid JSON|failed validation/)
    assert.equal(calls, 1)
  }
})
