import 'server-only'

/**
 * DeepSeek client (OpenAI-compatible Chat Completions).
 *
 * A thin `fetch` wrapper rather than an SDK: one endpoint, one model, and a
 * small dependency graph keeps CI and the Vercel build predictable.
 *
 * Rules enforced here (see docs/capstone_v2_scope_contract.md §6):
 *  - the key is read server-side only, never logged and never returned
 *  - thinking mode is disabled on every call (structured output, lower latency)
 *  - every response is validated by the caller's parser before use
 *  - a rate limit, server error or network failure is retried once, then the
 *    caller decides on its deterministic fallback
 *  - no live AR frame path may call this module
 */

export const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions'
const DEFAULT_MODEL = 'deepseek-flash'

function resolveModel(): string {
  const configured = process.env.DEEPSEEK_MODEL?.trim()
  return configured && /^[\w.-]{1,64}$/.test(configured) ? configured : DEFAULT_MODEL
}

/** Model id sent with every request. Override with DEEPSEEK_MODEL. */
export const DEEPSEEK_MODEL = resolveModel()

export { DEEPSEEK_DATA_NOTICE } from './notices'

const RETRY_DELAY_MS = 1500
const RETRYABLE_STATUS = new Set([429, 500, 503, 504])

export type DeepSeekErrorCode =
  | 'not_configured'
  | 'auth'
  | 'insufficient_balance'
  | 'rate_limited'
  | 'invalid_response'
  | 'transport'

export class DeepSeekUnavailableError extends Error {
  readonly code: DeepSeekErrorCode
  readonly status?: number
  /** Internal: whether one more attempt may succeed. */
  readonly retryable: boolean

  constructor(message: string, code: DeepSeekErrorCode, status?: number, retryable = false) {
    super(message)
    this.name = 'DeepSeekUnavailableError'
    this.code = code
    this.status = status
    this.retryable = retryable
  }
}

export function isDeepSeekConfigured(): boolean {
  const key = process.env.DEEPSEEK_API_KEY?.trim()
  return Boolean(
    key &&
    key !== '[SENSITIVE]' &&
    !/^(placeholder|your[-_])/i.test(key) &&
    key.startsWith('sk-')
  )
}

export type DeepSeekImageMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'

export interface GenerateOptions<T> {
  /** Task rules. The json instruction and example are appended here. */
  system: string
  /** Request data for this call. */
  prompt: string
  /** An example of the exact object to return. DeepSeek has no json_schema mode. */
  example: unknown
  /** Base64-encoded image data, no data: prefix. */
  image?: { data: string; mimeType: DeepSeekImageMime }
  parse: (value: unknown) => T
  timeoutMs?: number
  maxTokens?: number
  temperature?: number
}

export interface DeepSeekUsage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

interface ChatCompletionResponse {
  model?: string
  choices?: { message?: { content?: string | null }; finish_reason?: string | null }[]
  usage?: DeepSeekUsage
}

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail: 'high' } }

function buildBody<T>(options: GenerateOptions<T>, model: string) {
  const system = [
    options.system.trim(),
    'Respond with one json object only, with no prose and no markdown fences.',
    'Use exactly the keys and value types of this example json object:',
    JSON.stringify(options.example, null, 2),
  ].join('\n\n')

  const userContent: ContentPart[] = [{ type: 'text', text: options.prompt }]
  if (options.image) {
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:${options.image.mimeType};base64,${options.image.data}`, detail: 'high' },
    })
  }

  return {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userContent },
    ],
    response_format: { type: 'json_object' },
    thinking: { type: 'disabled' },
    max_tokens: options.maxTokens ?? 2048,
    temperature: options.temperature ?? 0.2,
    stream: false,
  }
}

function statusError(status: number): DeepSeekUnavailableError {
  if (status === 401) return new DeepSeekUnavailableError('DeepSeek rejected the API key.', 'auth', 401)
  if (status === 402) return new DeepSeekUnavailableError('DeepSeek account balance is empty.', 'insufficient_balance', 402)
  if (status === 429) return new DeepSeekUnavailableError('DeepSeek rate limit reached.', 'rate_limited', 429, true)
  if (RETRYABLE_STATUS.has(status)) {
    return new DeepSeekUnavailableError(`DeepSeek is temporarily unavailable (HTTP ${status}).`, 'transport', status, true)
  }
  // 400 and 422 are request bugs; retrying the same body cannot help.
  return new DeepSeekUnavailableError(`DeepSeek rejected the request (HTTP ${status}).`, 'transport', status)
}

async function callOnce<T>(
  options: GenerateOptions<T>,
  apiKey: string,
  model: string
): Promise<{ text: string; model: string; usage?: DeepSeekUsage }> {
  let response: Response
  try {
    response = await fetch(DEEPSEEK_ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(buildBody(options, model)),
      signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
      cache: 'no-store',
    })
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    throw new DeepSeekUnavailableError(
      timedOut ? 'DeepSeek did not answer in time.' : 'DeepSeek could not be reached.',
      'transport',
      undefined,
      true
    )
  }

  if (!response.ok) throw statusError(response.status)

  let payload: ChatCompletionResponse
  try {
    payload = (await response.json()) as ChatCompletionResponse
  } catch {
    throw new DeepSeekUnavailableError('DeepSeek returned a malformed response body.', 'invalid_response')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new DeepSeekUnavailableError('DeepSeek returned a malformed response body.', 'invalid_response')
  }

  const choice = payload.choices?.[0]
  const finish = choice?.finish_reason ?? null
  if (finish === 'insufficient_system_resource') {
    throw new DeepSeekUnavailableError('DeepSeek is short of capacity.', 'transport', undefined, true)
  }
  if (finish !== 'stop') {
    throw new DeepSeekUnavailableError(
      `DeepSeek did not complete the response (finish: ${finish ?? 'none'}).`,
      'invalid_response'
    )
  }

  const text = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : ''
  if (!text) {
    // Documented behaviour: JSON mode can occasionally return only whitespace.
    throw new DeepSeekUnavailableError('DeepSeek returned empty content.', 'invalid_response', undefined, true)
  }

  return { text, model: typeof payload.model === 'string' && payload.model ? payload.model : model, usage: payload.usage }
}

/**
 * One request, at most one retry. Authorization, balance, request and
 * validation errors fail immediately; the caller labels any fallback.
 */
export async function generateStructured<T>(
  options: GenerateOptions<T>
): Promise<{ value: T; model: string; usage?: DeepSeekUsage }> {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim()
  if (!apiKey || !isDeepSeekConfigured()) {
    throw new DeepSeekUnavailableError('DeepSeek API key is missing or invalid.', 'not_configured')
  }
  const model = resolveModel()

  let attempt = 0
  for (;;) {
    attempt++
    let result: Awaited<ReturnType<typeof callOnce<T>>>
    try {
      result = await callOnce(options, apiKey, model)
    } catch (error) {
      if (attempt === 1 && error instanceof DeepSeekUnavailableError && error.retryable) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
        continue
      }
      throw error
    }

    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(result.text)
    } catch {
      throw new DeepSeekUnavailableError('DeepSeek returned text that is not valid JSON.', 'invalid_response')
    }

    let value: T
    try {
      value = options.parse(parsedJson)
    } catch (error) {
      throw new DeepSeekUnavailableError(
        `DeepSeek response failed validation: ${error instanceof Error ? error.message : 'unknown schema error'}`,
        'invalid_response'
      )
    }

    return { value, model: result.model, usage: result.usage }
  }
}
