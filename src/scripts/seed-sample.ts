/**
 * Seed, reset, remove or verify the sample dataset from the command line.
 *
 *   npm run seed                         seed if missing or out of date
 *   npm run seed -- --reset              remove and reseed
 *   npm run seed -- --verify             sign in as every identity and check RLS
 *   npm run seed -- --remove             remove sample data, keep the accounts
 *   npm run seed -- --remove --include-accounts
 *
 * Reads .env.local (values already in the environment win) and refuses to run
 * unless SEED_SAMPLE_DATA=1 is set, so a database is only ever seeded on purpose.
 * See docs/sample_data.md.
 */

import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { hasPasswordOverride, runSampleSeed, sampleLoginCards, sampleSeedingAllowed, SAMPLE_DATA_VERSION, type SampleMode } from '../app/lib/seed/sample'

config({ path: '.env.local', quiet: true })

function parseMode(args: string[]): SampleMode {
  if (args.includes('--remove')) return 'remove'
  if (args.includes('--reset')) return 'reset'
  if (args.includes('--verify')) return 'verify'
  return 'ensure'
}

async function main() {
  const args = process.argv.slice(2)
  const mode = parseMode(args)

  if (!sampleSeedingAllowed()) {
    console.error('Refusing to run: SEED_SAMPLE_DATA=1 is not set.')
    console.error('Add SEED_SAMPLE_DATA=1 to .env.local (or the environment) for a database that should hold sample data.')
    process.exit(1)
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !serviceKey) {
    console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.')
    process.exit(1)
  }

  console.log('──────────────────────────────────────────────')
  console.log(`  ePropView sample data ${SAMPLE_DATA_VERSION}`)
  console.log(`  Target : ${new URL(url).hostname}`)
  console.log(`  Mode   : ${mode}${mode === 'remove' && args.includes('--include-accounts') ? ' (including accounts)' : ''}`)
  console.log('──────────────────────────────────────────────')

  const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const started = Date.now()
  const result = await runSampleSeed(service, mode, {
    includeAccounts: args.includes('--include-accounts'),
    publicClient: anonKey ? { url, anonKey } : undefined,
    log: (message) => console.log(`  ${message}`),
  })

  console.log(`\n${result.message} (${((Date.now() - started) / 1000).toFixed(1)} s)`)

  if (result.counts && result.action !== 'removed') {
    console.log('\nRows:')
    for (const [table, count] of Object.entries(result.counts)) console.log(`  ${table.padEnd(26)} ${count}`)
  }

  if (result.verify) {
    const failed = result.verify.checks.filter((check) => !check.ok)
    for (const check of failed) {
      console.log(`  FAIL ${check.account} (${check.role}) ${check.table}: expected ${check.expected}, saw ${check.actual}`)
    }
    for (const note of result.verify.notes) console.log(`  note: ${note}`)
    if (!result.verify.ok) process.exit(1)
  }

  if (result.action === 'seeded' || result.action === 'skipped') {
    console.log('\nSign in as:')
    for (const card of sampleLoginCards()) {
      const status = card.isActive ? '' : '  (deactivated: sign-in is refused)'
      console.log(`  ${card.role.padEnd(10)} ${card.email.padEnd(32)} ${card.password ?? '(SAMPLE_ACCOUNT_PASSWORD)'}${status}`)
    }
    if (hasPasswordOverride()) console.log('\nEvery sample account uses SAMPLE_ACCOUNT_PASSWORD.')
  }
}

main().catch((error) => {
  console.error('\nSample data failed:', error instanceof Error ? error.message : error)
  process.exit(1)
})
