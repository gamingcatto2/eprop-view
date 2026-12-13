import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as actionResult from './action-result'
import { sampleSeedingAllowed } from './seed/sample/accounts'
import { loadServerModule } from './test-support/server-module'

type SeedActions = {
  runSampleData: (mode: string) => Promise<actionResult.ActionResult<{ action: string }>>
  getSampleDataOverview: () => Promise<{ allowed: boolean; status: unknown; accounts: unknown[] }>
}

const originalFlag = process.env.SEED_SAMPLE_DATA

function load({ role = 'admin' }: { role?: string } = {}) {
  const runs: string[] = []
  const audits: Record<string, unknown>[] = []
  let serviceClients = 0
  const api = loadServerModule<SeedActions>(new URL('../actions/seed.ts', import.meta.url), {
    '@/app/lib/dal': {
      requireRole: async (allowed: string[]) => {
        if (!allowed.includes(role)) throw new Error(`Access denied: role '${role}'`)
        return { userId: 'user-1', role }
      },
    },
    '@/app/lib/supabase/service': { createServiceClient: () => (serviceClients++, {}) },
    '@/app/lib/audit': { recordAuditEvent: async (event: Record<string, unknown>) => void audits.push(event) },
    '@/app/lib/action-result': actionResult,
    '@/app/lib/seed/sample': {
      SAMPLE_DATA_VERSION: 'test',
      sampleSeedingAllowed,
      sampleLoginCards: () => [{ email: 'a@eprop.local' }],
      getSampleStatus: async () => ({ current: true }),
      runSampleSeed: async (_client: unknown, mode: string) => {
        runs.push(mode)
        return { mode, action: 'seeded', message: 'ok', counts: {} }
      },
    },
  })
  return { api, runs, audits, serviceClients: () => serviceClients }
}

afterEach(() => {
  if (originalFlag == null) delete process.env.SEED_SAMPLE_DATA
  else process.env.SEED_SAMPLE_DATA = originalFlag
})

describe('Sample data guard', () => {
  test('only the exact opt-in value enables seeding', () => {
    assert.equal(sampleSeedingAllowed({}), false)
    assert.equal(sampleSeedingAllowed({ SEED_SAMPLE_DATA: 'true' }), false)
    assert.equal(sampleSeedingAllowed({ SEED_SAMPLE_DATA: '0' }), false)
    assert.equal(sampleSeedingAllowed({ SEED_SAMPLE_DATA: '1' }), true)
  })

  test('the admin action refuses without SEED_SAMPLE_DATA=1 and never opens a service client', async () => {
    delete process.env.SEED_SAMPLE_DATA
    const { api, runs, serviceClients } = load()
    const result = await api.runSampleData('reset')
    assert.equal(result.ok, false)
    assert.match(result.ok ? '' : result.error, /SEED_SAMPLE_DATA=1/)
    assert.deepEqual(runs, [])
    assert.equal(serviceClients(), 0)
  })

  for (const role of ['engineer', 'inspector', 'viewer']) {
    test(`a ${role} is refused even when seeding is enabled`, async () => {
      process.env.SEED_SAMPLE_DATA = '1'
      const { api, runs } = load({ role })
      await assert.rejects(api.runSampleData('ensure'), /Access denied/)
      await assert.rejects(api.getSampleDataOverview(), /Access denied/)
      assert.deepEqual(runs, [])
    })
  }

  test('an admin can seed when enabled, and the run is audited without the sample tag', async () => {
    process.env.SEED_SAMPLE_DATA = '1'
    const { api, runs, audits } = load()
    const result = await api.runSampleData('ensure')
    assert.equal(result.ok, true)
    assert.deepEqual(runs, ['ensure'])
    assert.equal(audits.length, 1)
    assert.equal(audits[0].action, 'sample.ensure')
    assert.equal((audits[0].metadata as Record<string, unknown>).sample, undefined)
  })

  test('the panel cannot reach modes it does not offer', async () => {
    process.env.SEED_SAMPLE_DATA = '1'
    const { api, runs } = load()
    for (const mode of ['verify', 'remove-accounts', '']) {
      const result = await api.runSampleData(mode)
      assert.equal(result.ok, false)
    }
    assert.deepEqual(runs, [])
  })

  test('the overview reports disabled without touching the database', async () => {
    delete process.env.SEED_SAMPLE_DATA
    const { api, serviceClients } = load()
    const overview = await api.getSampleDataOverview()
    assert.equal(overview.allowed, false)
    assert.equal(overview.status, null)
    assert.equal(serviceClients(), 0)
  })

  for (const script of ['src/scripts/seed-sample.ts', 'src/scripts/seed-deploy.ts']) {
    test(`${script} writes nothing without the opt-in`, () => {
      const env: Record<string, string | undefined> = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'x' }
      delete env.SEED_SAMPLE_DATA
      // Run from an empty directory so .env.local cannot supply the flag.
      const run = spawnSync(process.execPath, ['--import', 'tsx', new URL(`../../../${script}`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1')], {
        cwd: new URL('./test-support/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
        env: env as NodeJS.ProcessEnv,
        encoding: 'utf8',
      })
      const output = `${run.stdout}${run.stderr}`
      if (script.endsWith('seed-sample.ts')) {
        assert.equal(run.status, 1, output)
        assert.match(output, /SEED_SAMPLE_DATA=1 is not set/)
      } else {
        assert.equal(run.status, 0, output)
        assert.match(output, /skipping/)
      }
    })
  }
})
