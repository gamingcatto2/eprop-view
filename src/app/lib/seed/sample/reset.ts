import type { SupabaseClient } from '@supabase/supabase-js'
import { GLOBAL_ZONE_NAME } from './catalog/hazards'
import { SAMPLE_PREFIX, SAMPLE_PROJECT_IDS } from './dataset'
import { listAllUsers, type Log } from './writer'

/**
 * Removes the sample dataset, and only the sample dataset.
 *
 * Everything sample-owned is identifiable: projects by their deterministic
 * ids (deleting them cascades to every child row, including anything a tester
 * added inside a sample project), storage under the `sample/` prefix, audit
 * events tagged `metadata.sample`, the global sample fault trace by name, and
 * accounts tagged `app_metadata.sample_account`. The legacy single-project
 * demo seed is removed too.
 */

export const LEGACY_DEMO_PROJECT = 'Northgate Riverside Complex'
const BUCKETS = ['inspection-images', 'reports-archive', 'annotations'] as const

async function listRecursive(service: SupabaseClient, bucket: string, prefix: string): Promise<string[]> {
  const paths: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await service.storage.from(bucket).list(prefix, { limit: 1000, offset })
    if (error) {
      if (/not found/i.test(error.message)) return paths
      throw new Error(`Listing ${bucket}/${prefix} failed: ${error.message}`)
    }
    for (const entry of data ?? []) {
      const path = `${prefix}/${entry.name}`
      if (entry.id == null) paths.push(...(await listRecursive(service, bucket, path)))
      else paths.push(path)
    }
    if (!data || data.length < 1000) return paths
  }
}

async function removeObjects(service: SupabaseClient, bucket: string, paths: string[]) {
  for (let start = 0; start < paths.length; start += 100) {
    const { error } = await service.storage.from(bucket).remove(paths.slice(start, start + 100))
    if (error) throw new Error(`Removing objects from ${bucket} failed: ${error.message}`)
  }
}

export interface RemoveResult {
  objects: number
  projects: number
  auditEvents: number
  accountsDeleted: number
  accountsDeactivated: string[]
}

export async function removeSampleData(
  service: SupabaseClient,
  { includeAccounts = false, log = () => {} }: { includeAccounts?: boolean; log?: Log } = {}
): Promise<RemoveResult> {
  const result: RemoveResult = { objects: 0, projects: 0, auditEvents: 0, accountsDeleted: 0, accountsDeactivated: [] }

  // Database rows go first and photos last: if a step fails, a rerun finds the
  // leftover files by prefix, and no row is left pointing at a missing photo.

  // Legacy demo seed: one project by name, images under <inspection>/demo/.
  const { data: legacy } = await service.from('projects').select('id').eq('name', LEGACY_DEMO_PROJECT).not('id', 'in', `(${SAMPLE_PROJECT_IDS.join(',')})`)
  const legacyIds = (legacy ?? []).map((row) => row.id as string)
  const legacyPaths: string[] = []
  if (legacyIds.length) {
    const { data: inspections } = await service.from('inspections').select('id').in('project_id', legacyIds)
    const inspectionIds = (inspections ?? []).map((row) => row.id as string)
    if (inspectionIds.length) {
      const { data: images } = await service.from('inspection_images').select('storage_path').in('inspection_id', inspectionIds)
      legacyPaths.push(...(images ?? []).map((row) => row.storage_path as string).filter((path) => path.includes('/demo/')))
    }
  }

  // Storage records (their project link is ON DELETE SET NULL, so they would outlive the projects)
  {
    const { error } = await service.from('storage_audit').delete().like('object_path', `${SAMPLE_PREFIX}/%`)
    if (error) throw new Error(`Removing storage records failed: ${error.message}`)
  }

  // Projects: cascades to everything beneath them.
  const projectIds = [...SAMPLE_PROJECT_IDS, ...legacyIds]
  {
    // Before migration 028, forensic_evidence nulled its photo and detection
    // links on delete while a CHECK required one of them, so the project
    // cascade tripped it. Removing the assessments (and with them their
    // evidence) first keeps reset working on databases without 028.
    const { data: inspections, error: listError } = await service.from('inspections').select('id').in('project_id', projectIds)
    if (listError) throw new Error(`Listing sample inspections failed: ${listError.message}`)
    const inspectionIds = (inspections ?? []).map((row) => row.id as string)
    for (let start = 0; start < inspectionIds.length; start += 100) {
      const { error } = await service.from('forensic_assessments').delete().in('inspection_id', inspectionIds.slice(start, start + 100))
      if (error) throw new Error(`Removing sample forensic assessments failed: ${error.message}`)
    }
  }
  {
    const { data, error } = await service.from('projects').delete().in('id', projectIds).select('id')
    if (error) throw new Error(`Removing sample projects failed: ${error.message}`)
    result.projects = data?.length ?? 0
  }
  {
    const { error } = await service.from('geospatial_zones').delete().is('project_id', null).eq('name', GLOBAL_ZONE_NAME)
    if (error) throw new Error(`Removing the global sample layer failed: ${error.message}`)
  }

  // Audit trail written by the seed (including the seed's own run records).
  {
    const { data, error } = await service.from('audit_events').delete().eq('metadata->>sample', 'true').select('id')
    if (error) throw new Error(`Removing sample audit events failed: ${error.message}`)
    result.auditEvents = data?.length ?? 0
  }

  // Photos, now that nothing references them.
  for (const bucket of BUCKETS) {
    const paths = await listRecursive(service, bucket, SAMPLE_PREFIX)
    await removeObjects(service, bucket, paths)
    result.objects += paths.length
  }
  await removeObjects(service, 'inspection-images', legacyPaths)
  result.objects += legacyPaths.length

  // Accounts, only when asked: they may be the only way into the deployment.
  if (includeAccounts) {
    const users = (await listAllUsers(service)).filter((user) => user.app_metadata?.sample_account === true)
    for (const user of users) {
      const { error } = await service.auth.admin.deleteUser(user.id)
      if (!error) {
        result.accountsDeleted++
        continue
      }
      // Rows outside the sample (for example a photo a tester uploaded elsewhere) still reference this user.
      await service.from('profiles').update({ is_active: false }).eq('id', user.id)
      result.accountsDeactivated.push(user.email ?? user.id)
    }
  }

  log(
    `Removed ${result.projects} projects, ${result.objects} stored photos, ${result.auditEvents} audit events` +
      (includeAccounts ? `, ${result.accountsDeleted} accounts` : '') +
      (result.accountsDeactivated.length ? ` (deactivated instead of deleted: ${result.accountsDeactivated.join(', ')})` : '')
  )
  return result
}
