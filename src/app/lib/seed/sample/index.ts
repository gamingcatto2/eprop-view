import type { SupabaseClient } from '@supabase/supabase-js'
import { SAMPLE_ACCOUNTS } from './accounts'
import { ACTIVE_SHARE_TOKEN } from './catalog/reports'
import { createClock } from './core'
import { buildSampleDataset, SAMPLE_PROJECT_IDS, TABLE_ORDER, type SampleDataset } from './dataset'
import { removeSampleData } from './reset'
import { verifySampleIdentities, type VerifyResult } from './verify'
import { ensureSampleAccounts, listAllUsers, writeSampleDataset, type Log } from './writer'

/**
 * Entry point for the sample dataset, shared by the CLI, the deploy hook and
 * the admin settings panel.
 *
 * Bump SAMPLE_DATA_VERSION whenever the fixtures change: `ensure` reseeds an
 * environment whose recorded version differs, and skips one that matches.
 */
export const SAMPLE_DATA_VERSION = '2026.12.2'

/** Days the public sample share link stays valid after each seed or deploy. */
const ACTIVE_SHARE_DAYS = 60

export type SampleMode = 'ensure' | 'reset' | 'remove' | 'verify'

export interface SampleStatus {
  /** Version recorded by the last successful seed, if any. */
  version: string | null
  seededAt: string | null
  counts: Record<string, number> | null
  /** Sample projects currently present (out of SAMPLE_PROJECT_IDS.length). */
  projectsPresent: number
  projectsExpected: number
  current: boolean
}

export async function getSampleStatus(service: SupabaseClient): Promise<SampleStatus> {
  const [{ data: runs, error: runError }, { count, error: countError }] = await Promise.all([
    service
      .from('audit_events')
      .select('metadata, created_at')
      .eq('action', 'sample.seed')
      .eq('metadata->>sample', 'true')
      .order('created_at', { ascending: false })
      .limit(1),
    service.from('projects').select('id', { count: 'exact', head: true }).in('id', SAMPLE_PROJECT_IDS),
  ])
  if (runError) throw new Error(`Reading the sample status failed: ${runError.message}`)
  if (countError) throw new Error(`Reading the sample status failed: ${countError.message}`)

  const last = runs?.[0]
  const metadata = (last?.metadata ?? {}) as { version?: string; counts?: Record<string, number> }
  const projectsPresent = count ?? 0
  return {
    version: metadata.version ?? null,
    seededAt: last?.created_at ?? null,
    counts: metadata.counts ?? null,
    projectsPresent,
    projectsExpected: SAMPLE_PROJECT_IDS.length,
    current: metadata.version === SAMPLE_DATA_VERSION && projectsPresent === SAMPLE_PROJECT_IDS.length,
  }
}

/**
 * Fails early, with one readable message, when the target database is missing
 * a table or column the dataset writes (migrations not applied yet).
 */
export async function preflight(service: SupabaseClient, dataset: SampleDataset) {
  const missing: string[] = []
  const tables: Record<string, Set<string>> = {}
  for (const table of TABLE_ORDER) {
    const columns = new Set<string>()
    for (const row of dataset.tables[table]) for (const key of Object.keys(row)) columns.add(key)
    if (columns.size) tables[table] = columns
  }
  tables.storage_audit = new Set(['id', 'bucket_id', 'object_path', 'size_bytes', 'storage_class', 'is_orphan'])
  tables.checklist_responses = new Set(['id', 'inspection_id', 'template_code', 'template_version', 'responses', 'prefilled_from'])
  tables.checklist_templates = new Set(['code', 'version', 'items', 'is_active'])

  await Promise.all(
    Object.entries(tables).map(async ([table, columns]) => {
      const { error } = await service.from(table).select([...columns].join(',')).limit(0)
      if (error) missing.push(`${table}: ${error.message}`)
    })
  )
  if (missing.length) {
    throw new Error(`The database is missing what the sample needs. Apply supabase/migrations first.\n  ${missing.sort().join('\n  ')}`)
  }
}

async function refreshActiveShare(service: SupabaseClient) {
  const expires = new Date(Date.now() + ACTIVE_SHARE_DAYS * 86_400_000).toISOString()
  await service.from('share_tokens').update({ expires_at: expires }).eq('token', ACTIVE_SHARE_TOKEN).is('revoked_at', null)
}

async function seed(service: SupabaseClient, log: Log, reason: string) {
  const clock = createClock()
  const dataset = buildSampleDataset(clock)
  await preflight(service, dataset)

  log('Removing any previous sample data')
  await removeSampleData(service, { log })

  const accounts = await ensureSampleAccounts(service, clock, log)
  log('Writing the sample dataset (rendering photos takes a minute or two)')
  const counts = await writeSampleDataset(service, dataset, accounts, log)

  const { error } = await service.from('audit_events').insert({
    actor_id: null,
    actor_role: null,
    action: 'sample.seed',
    entity_type: 'sample_dataset',
    entity_id: null,
    metadata: { sample: true, version: SAMPLE_DATA_VERSION, reason, counts },
  })
  if (error) throw new Error(`Recording the seed run failed: ${error.message}`)
  return counts
}

export interface SampleRunResult {
  mode: SampleMode
  action: 'seeded' | 'skipped' | 'removed' | 'verified'
  message: string
  counts?: Record<string, number>
  verify?: VerifyResult
}

export interface SampleRunOptions {
  log?: Log
  /** For `remove`: also delete the sample accounts. */
  includeAccounts?: boolean
  /** For `verify`: the public URL and anon key used to sign in as each identity. */
  publicClient?: { url: string; anonKey: string }
}

export async function runSampleSeed(service: SupabaseClient, mode: SampleMode, options: SampleRunOptions = {}): Promise<SampleRunResult> {
  const log = options.log ?? (() => {})

  if (mode === 'remove') {
    const result = await removeSampleData(service, { includeAccounts: options.includeAccounts, log })
    return {
      mode,
      action: 'removed',
      message: `Removed ${result.projects} sample projects and ${result.objects} photos${options.includeAccounts ? ` and ${result.accountsDeleted} accounts` : ''}.`,
      counts: { projects: result.projects, photos: result.objects, audit_events: result.auditEvents, accounts: result.accountsDeleted },
    }
  }

  if (mode === 'verify') {
    if (!options.publicClient) throw new Error('Verification needs the public Supabase URL and anon key.')
    const users = await listAllUsers(service)
    const byEmail = new Map(users.map((user) => [user.email?.toLowerCase(), user.id]))
    const accountIds = new Map<string, string>()
    for (const account of SAMPLE_ACCOUNTS) {
      const id = byEmail.get(account.email.toLowerCase())
      if (id) accountIds.set(account.key, id)
    }
    const verify = await verifySampleIdentities(options.publicClient, buildSampleDataset(createClock()), accountIds, log)
    const failed = verify.checks.filter((check) => !check.ok).length
    return {
      mode,
      action: 'verified',
      message: verify.ok ? `All ${verify.checks.length} identity checks passed.` : `${failed} of ${verify.checks.length} identity checks failed.`,
      verify,
    }
  }

  if (mode === 'ensure') {
    const status = await getSampleStatus(service)
    if (status.current) {
      await refreshActiveShare(service)
      return { mode, action: 'skipped', message: `Sample data ${SAMPLE_DATA_VERSION} is already present.`, counts: status.counts ?? undefined }
    }
    const reason = status.version ? `version ${status.version} → ${SAMPLE_DATA_VERSION}` : status.projectsPresent ? 'incomplete sample' : 'first seed'
    const counts = await seed(service, log, reason)
    return { mode, action: 'seeded', message: `Sample data ${SAMPLE_DATA_VERSION} written (${reason}).`, counts }
  }

  const counts = await seed(service, log, 'reset')
  return { mode, action: 'seeded', message: `Sample data ${SAMPLE_DATA_VERSION} reset.`, counts }
}

export { SAMPLE_ACCOUNTS, sampleLoginCards, hasPasswordOverride, sampleSeedingAllowed } from './accounts'
export type { SampleLoginCard } from './accounts'
