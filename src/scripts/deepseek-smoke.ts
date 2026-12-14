/**
 * DeepSeek smoke test: one real request through the app's own client.
 *
 *   npx tsx src/scripts/deepseek-smoke.ts
 *
 * Sends a plain 256x256 grey PNG with the image prompt shape and expects valid
 * JSON back. Prints only pass or fail, the model id and token usage. The key is
 * read from DEEPSEEK_API_KEY (or .env.local) and is never printed.
 */
import fs from 'node:fs'
import { parse } from 'dotenv'
import sharp from 'sharp'
import { z } from 'zod'
import { loadServerModule } from '../app/lib/test-support/server-module'

function loadLocalEnv() {
  if (process.env.DEEPSEEK_API_KEY || !fs.existsSync('.env.local')) return
  const parsed = parse(fs.readFileSync('.env.local'))
  for (const name of ['DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL']) {
    if (parsed[name] && !process.env[name]) process.env[name] = parsed[name]
  }
}

async function main() {
  loadLocalEnv()
  const client = loadServerModule<typeof import('../app/lib/ai/deepseek')>(
    new URL('../app/lib/ai/deepseek.ts', import.meta.url),
    {}
  )
  if (!client.isDeepSeekConfigured()) {
    console.log('fail: DEEPSEEK_API_KEY is missing or not a DeepSeek key')
    process.exitCode = 1
    return
  }

  const png = await sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 128, g: 128, b: 128 } } })
    .png()
    .toBuffer()
  const schema = z.object({ damage_type: z.string(), visible_defect: z.boolean() })

  try {
    const result = await client.generateStructured({
      system: 'You inspect building photographs and reply in json only.',
      prompt: 'Describe the visible structural defect in this photograph, if any.',
      example: { damage_type: 'none', visible_defect: false },
      image: { mimeType: 'image/png', data: png.toString('base64') },
      parse: (raw) => schema.parse(raw),
      maxTokens: 200,
    })
    const usage = result.usage
      ? `prompt ${result.usage.prompt_tokens ?? '?'}, completion ${result.usage.completion_tokens ?? '?'}, total ${result.usage.total_tokens ?? '?'}`
      : 'not reported'
    console.log(`pass: model ${result.model}; tokens ${usage}`)
  } catch (cause) {
    const code = cause instanceof client.DeepSeekUnavailableError ? cause.code : 'unexpected'
    const status = cause instanceof client.DeepSeekUnavailableError && cause.status ? ` (HTTP ${cause.status})` : ''
    console.log(`fail: ${code}${status}; model ${client.DEEPSEEK_MODEL}`)
    process.exitCode = 1
  }
}

void main()
