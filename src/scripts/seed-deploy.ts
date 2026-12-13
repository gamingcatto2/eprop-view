/**
 * Runs after `next build` on Vercel (see vercel.json).
 *
 * A no-op unless the deployment's environment sets SEED_SAMPLE_DATA=1. When it
 * does, the sample is written if missing or out of date; deployments that share
 * a database find the current version and skip in a second or two. A failure
 * is reported loudly but never fails the build: the app does not depend on it.
 */

import { createClient } from '@supabase/supabase-js'
import { runSampleSeed, sampleSeedingAllowed } from '../app/lib/seed/sample'

async function main() {
  if (!sampleSeedingAllowed()) {
    console.log('[sample-data] SEED_SAMPLE_DATA is not 1 for this deployment; skipping.')
    return
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) {
    console.warn('[sample-data] WARNING: SEED_SAMPLE_DATA=1 but the Supabase URL or service-role key is missing; nothing seeded.')
    return
  }
  const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const result = await runSampleSeed(service, 'ensure', { log: (message) => console.log(`[sample-data] ${message}`) })
  console.log(`[sample-data] ${result.message}`)
}

main().catch((error) => {
  console.warn('[sample-data] WARNING: seeding failed; the deployment continues without fresh sample data.')
  console.warn(`[sample-data] ${error instanceof Error ? error.message : String(error)}`)
})
