import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SAMPLE_ACCOUNTS, samplePassword, type SampleAccount } from './accounts'
import { SAMPLE_PREFIX, type Row, type SampleDataset } from './dataset'

/**
 * Signs in as every sample identity with the public (anon) key and checks
 * that row-level security shows each one exactly the slice of the sample it
 * should. Expected counts come from the dataset itself, so the check stays
 * correct when fixtures change; it doubles as a regression test of the RLS
 * policies in supabase/migrations.
 */

export interface IdentityCheck {
  account: string
  role: string
  table: string
  expected: number | string
  actual: number | string
  ok: boolean
}

export interface VerifyResult {
  ok: boolean
  checks: IdentityCheck[]
  /** Behaviour that is pre-existing and allowed, but worth knowing about. */
  notes: string[]
}

type Probe = {
  table: string
  ids?: string[]
  /** Which dataset rows this identity should see. Null when the expectation is "at least". */
  expect: (account: SampleAccount, accountId: string) => number | { atLeast: number }
  query?: (client: SupabaseClient) => PromiseLike<{ count: number | null; error: { message: string } | null }>
}

const staff = (account: SampleAccount) => account.role === 'admin' || account.role === 'engineer'

export function buildProbes(dataset: SampleDataset, accountIds: Map<string, string>): Probe[] {
  const t = dataset.tables
  const ownerOf = (ref: unknown) => (typeof ref === 'string' && ref.startsWith('acct:') ? accountIds.get(ref.slice(5)) ?? null : null)
  const inspectionLead = new Map(t.inspections.map((row) => [String(row.id), ownerOf(row.lead_inspector_id)]))
  const leads = (inspectionId: unknown, accountId: string) => inspectionId != null && inspectionLead.get(String(inspectionId)) === accountId
  const ids = (rows: Row[]) => rows.map((row) => String(row.id))
  const count = (rows: Row[], keep: (row: Row) => boolean) => rows.filter(keep).length
  const reportStatus = new Map(t.reports.map((row) => [String(row.id), String(row.status)]))

  return [
    { table: 'projects', ids: ids(t.projects), expect: () => t.projects.length },
    {
      table: 'inspections',
      ids: ids(t.inspections),
      expect: (account, id) =>
        account.role === 'inspector' ? count(t.inspections, (row) => row.lead_inspector_id == null || ownerOf(row.lead_inspector_id) === id) : t.inspections.length,
    },
    {
      table: 'reports',
      ids: ids(t.reports),
      expect: (account) =>
        staff(account) ? t.reports.length : account.role === 'viewer' ? count(t.reports, (row) => row.status === 'completed') : 0,
    },
    {
      table: 'report_revisions',
      ids: ids(t.report_revisions),
      expect: (account) => (staff(account) ? t.report_revisions.length : 0),
    },
    {
      table: 'cost_estimates',
      ids: ids(t.cost_estimates),
      expect: (account, id) => {
        if (staff(account)) return t.cost_estimates.length
        if (account.role === 'viewer') return count(t.cost_estimates, (row) => reportStatus.get(String(row.report_id)) === 'completed')
        return count(t.cost_estimates, (row) => leads(row.inspection_id, id))
      },
    },
    {
      table: 'settlement_observations',
      ids: ids(t.settlement_observations),
      expect: (account, id) =>
        staff(account) ? t.settlement_observations.length : account.role === 'inspector' ? count(t.settlement_observations, (row) => leads(row.inspection_id, id)) : 0,
    },
    {
      table: 'soil_investigations',
      ids: ids(t.soil_investigations),
      expect: (account, id) =>
        staff(account) ? t.soil_investigations.length : account.role === 'inspector' ? count(t.soil_investigations, (row) => ownerOf(row.recorded_by) === id) : 0,
    },
    {
      table: 'forensic_assessments',
      ids: ids(t.forensic_assessments),
      expect: (account, id) =>
        staff(account) ? t.forensic_assessments.length : account.role === 'inspector' ? count(t.forensic_assessments, (row) => leads(row.inspection_id, id)) : 0,
    },
    {
      table: 'share_tokens',
      ids: ids(t.share_tokens),
      expect: (account) => (staff(account) ? t.share_tokens.length : 0),
    },
    {
      table: 'audit_events',
      expect: (account) => (account.role === 'admin' ? { atLeast: t.audit_events.length } : 0),
      query: (client) => client.from('audit_events').select('id', { count: 'exact', head: true }).eq('metadata->>sample', 'true'),
    },
    {
      table: 'storage_audit',
      expect: (account) => (account.role === 'admin' ? dataset.objects.length : 0),
      query: (client) => client.from('storage_audit').select('id', { count: 'exact', head: true }).like('object_path', `${SAMPLE_PREFIX}/%`),
    },
  ]
}

async function countRows(client: SupabaseClient, probe: Probe): Promise<number | string> {
  if (probe.query) {
    const { count, error } = await probe.query(client)
    return error ? `error: ${error.message}` : count ?? 0
  }
  let total = 0
  const ids = probe.ids ?? []
  // Keep each request URL short.
  for (let start = 0; start < ids.length; start += 60) {
    const { count, error } = await client.from(probe.table).select('id', { count: 'exact', head: true }).in('id', ids.slice(start, start + 60))
    if (error) return `error: ${error.message}`
    total += count ?? 0
  }
  return total
}

export async function verifySampleIdentities(
  { url, anonKey }: { url: string; anonKey: string },
  dataset: SampleDataset,
  accountIds: Map<string, string>,
  log: (message: string) => void = () => {}
): Promise<VerifyResult> {
  const probes = buildProbes(dataset, accountIds)
  const checks: IdentityCheck[] = []
  const notes: string[] = []

  for (const account of SAMPLE_ACCOUNTS) {
    const id = accountIds.get(account.key)
    const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { error: signInError } = await client.auth.signInWithPassword({ email: account.email, password: samplePassword(account) })

    if (!account.isActive) {
      // Supabase Auth still issues a session; the app refuses it (dal.ts) and RLS returns nothing role-gated.
      if (signInError) {
        checks.push({ account: account.email, role: 'deactivated', table: 'sign-in', expected: 'refused', actual: 'refused', ok: true })
        log(`${account.email.padEnd(32)} ok (sign-in refused)`)
        continue
      }
      for (const probe of probes) {
        const actual = await countRows(client, probe)
        if (probe.table === 'projects') {
          if (typeof actual === 'number' && actual > 0) notes.push(`Deactivated accounts can still list projects (projects_select_authenticated is USING (true)); the app blocks them at sign-in.`)
          continue
        }
        checks.push({ account: account.email, role: 'deactivated', table: probe.table, expected: 0, actual, ok: actual === 0 })
      }
      const annotations = await client.from('image_annotations').select('id', { count: 'exact', head: true }).in('image_id', dataset.tables.inspection_images.slice(0, 60).map((row) => String(row.id)))
      if ((annotations.count ?? 0) > 0) notes.push('Deactivated accounts can still read annotations (image_annotations_select is USING (true)); the app blocks them at sign-in.')
      await client.auth.signOut()
      const failed = checks.filter((check) => check.account === account.email && !check.ok).length
      log(`${account.email.padEnd(32)} ${failed ? `${failed} check(s) failed` : 'ok (deactivated: role-gated data hidden)'}`)
      continue
    }

    if (signInError || !id) {
      checks.push({ account: account.email, role: account.role, table: 'sign-in', expected: 'ok', actual: signInError?.message ?? 'no id', ok: false })
      continue
    }
    for (const probe of probes) {
      const expected = probe.expect(account, id)
      const actual = await countRows(client, probe)
      const ok =
        typeof actual === 'number' && (typeof expected === 'number' ? actual === expected : actual >= expected.atLeast)
      checks.push({
        account: account.email,
        role: account.role,
        table: probe.table,
        expected: typeof expected === 'number' ? expected : `≥${expected.atLeast}`,
        actual,
        ok,
      })
    }
    await client.auth.signOut()
    const failed = checks.filter((check) => check.account === account.email && !check.ok).length
    log(`${account.email.padEnd(32)} ${failed ? `${failed} check(s) failed` : 'ok'}`)
  }

  return { ok: checks.every((check) => check.ok), checks, notes: [...new Set(notes)] }
}
