import type { SupabaseClient } from '@supabase/supabase-js'
import { SAMPLE_ACCOUNTS, isActorRef, samplePassword, type AccountKey } from './accounts'
import { sampleId, type Clock } from './core'
import { TABLE_ORDER, type Row, type SampleDataset, type StorageObjectSpec } from './dataset'
import { renderScene } from './render'

/**
 * Writes the sample dataset with the service-role client.
 *
 * Service role bypasses RLS and the review guards (they return early when
 * auth.uid() is null), so the dataset carries its own actor columns,
 * timestamps and divergence flags. Triggers that derive values (risk level,
 * crack-band severity, inspection risk from detections) still run.
 */

export type Log = (message: string) => void

const CHUNK = 200
const UPLOAD_CONCURRENCY = 4

export async function listAllUsers(service: SupabaseClient) {
  const users: { id: string; email?: string; app_metadata: Record<string, unknown> }[] = []
  for (let page = 1; page < 50; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error(`Could not list users: ${error.message}`)
    users.push(...data.users.map((user) => ({ id: user.id, email: user.email, app_metadata: user.app_metadata ?? {} })))
    if (data.users.length < 1000) break
  }
  return users
}

/** Create or adopt every cast account. Returns account key → user id. */
export async function ensureSampleAccounts(service: SupabaseClient, clock: Clock, log: Log): Promise<Map<AccountKey, string>> {
  const existing = await listAllUsers(service)
  const byEmail = new Map(existing.map((user) => [user.email?.toLowerCase(), user]))
  const ids = new Map<AccountKey, string>()

  for (const account of SAMPLE_ACCOUNTS) {
    const appMetadata = { role: account.role, sample_account: true }
    const current = byEmail.get(account.email.toLowerCase())
    let id: string
    if (current) {
      const { error } = await service.auth.admin.updateUserById(current.id, {
        password: samplePassword(account),
        email_confirm: true,
        app_metadata: { ...current.app_metadata, ...appMetadata },
        user_metadata: { full_name: account.fullName },
      })
      if (error) throw new Error(`Could not update ${account.email}: ${error.message}`)
      id = current.id
    } else {
      const { data, error } = await service.auth.admin.createUser({
        email: account.email,
        password: samplePassword(account),
        email_confirm: true,
        app_metadata: appMetadata,
        user_metadata: { full_name: account.fullName },
      })
      if (error || !data.user) throw new Error(`Could not create ${account.email}: ${error?.message ?? 'no user returned'}`)
      id = data.user.id
    }
    ids.set(account.key, id)

    // The auth trigger inserts a viewer profile; the service role sets the real one.
    const { error: profileError } = await service.from('profiles').upsert({
      id,
      role: account.role,
      full_name: account.fullName,
      phone: account.phone,
      department: account.department,
      is_active: account.isActive,
      created_at: clock.ago(account.joinedDaysAgo, 10),
    })
    if (profileError) throw new Error(`Could not write the profile for ${account.email}: ${profileError.message}`)
  }
  log(`Accounts ready: ${ids.size}`)
  return ids
}

async function modelIds(service: SupabaseClient): Promise<Record<string, string | null>> {
  const { data } = await service.from('ai_models').select('id, format, is_active, created_at').order('created_at', { ascending: false })
  const rows = data ?? []
  const pick = (format: string) => rows.find((row) => row.format === format && row.is_active)?.id ?? rows.find((row) => row.format === format)?.id ?? null
  return { '$model:onnx': pick('onnx'), '$model:heuristic': pick('heuristic') }
}

function resolve(row: Row, accounts: Map<AccountKey, string>, models: Record<string, string | null>): Row {
  const out: Row = {}
  for (const [key, value] of Object.entries(row)) {
    if (isActorRef(value)) out[key] = accounts.get(value.slice(5) as AccountKey) ?? null
    else if (typeof value === 'string' && value.startsWith('$model:')) out[key] = models[value] ?? null
    else out[key] = value
  }
  return out
}

async function insertRows(service: SupabaseClient, table: string, rows: Row[]) {
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK)
    // defaultToNull false: a column a row leaves out takes its database default.
    const { error } = await service.from(table).insert(chunk, { defaultToNull: false })
    if (error) throw new Error(`Writing ${table} failed: ${error.message}${error.details ? ` (${error.details})` : ''}`)
  }
}

async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++]
        await worker(item)
      }
    })
  )
}

async function uploadObjects(
  service: SupabaseClient,
  objects: StorageObjectSpec[],
  log: Log
): Promise<Map<string, number>> {
  const sizes = new Map<string, number>()
  let done = 0
  await mapLimit(objects, UPLOAD_CONCURRENCY, async (object) => {
    const buffer = await renderScene(object.scene)
    const { error } = await service.storage.from(object.bucket).upload(object.path, buffer, { contentType: 'image/jpeg', upsert: true })
    if (error) throw new Error(`Uploading ${object.bucket}/${object.path} failed: ${error.message}`)
    sizes.set(`${object.bucket}/${object.path}`, buffer.length)
    done++
    if (done % 10 === 0 || done === objects.length) log(`Photos uploaded: ${done}/${objects.length}`)
  })
  return sizes
}

export async function writeSampleDataset(
  service: SupabaseClient,
  dataset: SampleDataset,
  accounts: Map<AccountKey, string>,
  log: Log
): Promise<Record<string, number>> {
  const counts: Record<string, number> = { accounts: accounts.size }
  const models = await modelIds(service)

  const sizes = await uploadObjects(service, dataset.objects, log)
  counts.photos = dataset.objects.length

  // ar_anchors.detection_id points forward (anchor → capture photo → detection),
  // so anchors go in without it and are linked once detections exist.
  const anchorLinks: [string, string][] = []

  for (const table of TABLE_ORDER) {
    let rows = dataset.tables[table].map((row) => resolve(row, accounts, models))
    if (table === 'ar_anchors') {
      rows = rows.map((row) => {
        if (row.detection_id) anchorLinks.push([String(row.id), String(row.detection_id)])
        return { ...row, detection_id: null }
      })
    }
    if (table === 'checklist_responses') continue
    await insertRows(service, table, rows)
    counts[table] = rows.length

    if (table === 'ai_damage_detections') {
      for (const [anchorId, detectionId] of anchorLinks) {
        const { error } = await service.from('ar_anchors').update({ detection_id: detectionId }).eq('id', anchorId)
        if (error) throw new Error(`Linking AR anchor ${anchorId} failed: ${error.message}`)
      }
    }
    if (table === 'forensic_evidence') {
      counts.checklist_responses = await writeChecklists(service, dataset, accounts)
    }
  }

  // Storage records for every uploaded object.
  const storageRows = dataset.objects.map((object) => {
    const project = dataset.tables.projects.find((row) => row.id === sampleId(`project:${object.site}`))
    return resolve(
      {
        id: sampleId(`storage:${object.bucket}:${object.path}`),
        bucket_id: object.bucket,
        object_path: object.path,
        size_bytes: sizes.get(`${object.bucket}/${object.path}`) ?? 0,
        owner_id: object.owner,
        project_id: project?.id ?? null,
        inspection_id: object.inspectionId,
        uploaded_at: object.uploadedAt,
        last_accessed_at: object.uploadedAt,
        storage_class: object.storageClass,
        is_orphan: Boolean(object.orphan),
      },
      accounts,
      models
    )
  })
  await insertRows(service, 'storage_audit', storageRows)
  counts.storage_audit = storageRows.length

  return counts
}

async function writeChecklists(service: SupabaseClient, dataset: SampleDataset, accounts: Map<AccountKey, string>): Promise<number> {
  const { data: templates, error } = await service.from('checklist_templates').select('code, version, items').eq('is_active', true)
  if (error) throw new Error(`Reading checklist templates failed: ${error.message}`)
  const latest = new Map<string, { version: number; items: { key: string; auto?: string }[] }>()
  for (const template of templates ?? []) {
    const current = latest.get(template.code)
    if (!current || template.version > current.version) latest.set(template.code, { version: template.version, items: template.items })
  }

  const rows = dataset.checklists.flatMap((plan) => {
    const template = latest.get(plan.template_code)
    if (!template) return []
    return [
      resolve(
        {
          id: plan.id,
          inspection_id: plan.inspection_id,
          template_code: plan.template_code,
          template_version: template.version,
          responses: template.items.map((item) => ({
            key: item.key,
            answer: plan.answers[item.key] ?? 'na',
            prefilled: Boolean(item.auto),
            ...(item.auto ? { note: 'Suggested from the mapped hazard layer, then confirmed on site.' } : {}),
          })),
          prefilled_from: 'geospatial_zones',
          completed_by: plan.completed_by,
          completed_at: plan.completed_at,
          created_at: plan.created_at,
        },
        accounts,
        {}
      ),
    ]
  })
  await insertRows(service, 'checklist_responses', rows)
  return rows.length
}
