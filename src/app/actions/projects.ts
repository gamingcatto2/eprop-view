'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/app/lib/supabase/server'
import { requireRole } from '@/app/lib/dal'
import { recordAuditEvent } from '@/app/lib/audit'
import { z } from 'zod'
import type { Project } from '@/app/types'

export type ProjectActionResult =
  | { ok: true; project: Project }
  | { ok: false; error: string }

export type DeleteProjectResult =
  | { ok: true; deletedId: string }
  | { ok: false; error: string }

const uuid = z.string().uuid('Invalid project identifier.')

const projectInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Project name is required.').max(200, 'Project name must be 200 characters or fewer.'),
    location: z.string().trim().max(500, 'Location must be 500 characters or fewer.').default(''),
    description: z.string().trim().max(5000, 'Description must be 5,000 characters or fewer.').default(''),
    status: z.enum(['active', 'completed', 'on_hold', 'cancelled']).default('active'),
    latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90.').max(90, 'Latitude must be between -90 and 90.').nullish(),
    longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180.').max(180, 'Longitude must be between -180 and 180.').nullish(),
  })
  .strict()

const projectUpdateSchema = z
  .object({
    projectId: uuid,
    name: z.string().trim().min(1, 'Project name is required.').max(200, 'Project name must be 200 characters or fewer.').optional(),
    location: z.string().trim().max(500, 'Location must be 500 characters or fewer.').optional(),
    description: z.string().trim().max(5000, 'Description must be 5,000 characters or fewer.').optional(),
    status: z.enum(['active', 'completed', 'on_hold', 'cancelled']).optional(),
    latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90.').max(90, 'Latitude must be between -90 and 90.').nullish(),
    longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180.').max(180, 'Longitude must be between -180 and 180.').nullish(),
  })
  .strict()

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof z.ZodError) {
    return err.issues[0]?.message ?? fallback
  }
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    return (err as { message: string }).message
  }
  return fallback
}

function hydrateProject(row: Record<string, unknown>): Project {
  const geom = row.geom as { coordinates?: [number, number] } | null | undefined
  const latitude = Array.isArray(geom?.coordinates) ? geom.coordinates[1] ?? null : null
  const longitude = Array.isArray(geom?.coordinates) ? geom.coordinates[0] ?? null : null
  return {
    ...(row as unknown as Project),
    latitude,
    longitude,
  }
}

function revalidateProjectViews() {
  revalidatePath('/projects')
  revalidatePath('/dashboard')
  revalidatePath('/environmental')
  revalidatePath('/reports')
  revalidatePath('/settings')
}

export async function createProject(input: z.input<typeof projectInputSchema>): Promise<ProjectActionResult> {
  try {
    const { userId } = await requireRole(['admin'])
    const parsed = projectInputSchema.parse(input)

    const hasLat = parsed.latitude != null
    const hasLng = parsed.longitude != null
    if (hasLat !== hasLng) {
      return { ok: false, error: 'Please provide both latitude and longitude (or click the map to drop a pin).' }
    }

    const supabase = await createClient()
    const geom = hasLat && hasLng
      ? `SRID=4326;POINT(${parsed.longitude} ${parsed.latitude})`
      : null

    const { data, error } = await supabase
      .from('projects')
      .insert({
        name: parsed.name,
        location: parsed.location,
        description: parsed.description,
        status: parsed.status,
        created_by: userId,
        ...(geom ? { geom } : {}),
      })
      .select()
      .single()

    if (error || !data) {
      return { ok: false, error: extractErrorMessage(error, 'Failed to create project.') }
    }

    await recordAuditEvent({
      action: 'project.create',
      entityType: 'project',
      entityId: data.id,
      after: {
        name: parsed.name,
        status: parsed.status,
        latitude: parsed.latitude ?? null,
        longitude: parsed.longitude ?? null,
      },
    })

    revalidateProjectViews()
    return { ok: true, project: hydrateProject(data as Record<string, unknown>) }
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Unable to create project.') }
  }
}

export async function updateProject(input: z.input<typeof projectUpdateSchema>): Promise<ProjectActionResult> {
  try {
    await requireRole(['admin'])
    const parsed = projectUpdateSchema.parse(input)
    const supabase = await createClient()

    const { data: existing, error: readError } = await supabase
      .from('projects')
      .select('*')
      .eq('id', parsed.projectId)
      .single()

    if (readError || !existing) {
      return { ok: false, error: 'Project not found.' }
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (parsed.name !== undefined) updates.name = parsed.name
    if (parsed.location !== undefined) updates.location = parsed.location
    if (parsed.description !== undefined) updates.description = parsed.description
    if (parsed.status !== undefined) updates.status = parsed.status

    if (parsed.latitude !== undefined || parsed.longitude !== undefined) {
      const existingCoords = (existing.geom as { coordinates?: [number, number] } | null)?.coordinates
      const existingLng = Array.isArray(existingCoords) ? existingCoords[0] : null
      const existingLat = Array.isArray(existingCoords) ? existingCoords[1] : null

      if (parsed.latitude === null && parsed.longitude === null) {
        updates.geom = null
      } else {
        const lat = parsed.latitude !== undefined ? parsed.latitude : existingLat
        const lng = parsed.longitude !== undefined ? parsed.longitude : existingLng
        if ((lat == null) !== (lng == null)) {
          return { ok: false, error: 'Please provide both latitude and longitude (or clear both).' }
        }
        updates.geom = lat != null && lng != null ? `SRID=4326;POINT(${lng} ${lat})` : null
      }
    }

    const { data, error } = await supabase
      .from('projects')
      .update(updates)
      .eq('id', parsed.projectId)
      .select()
      .single()

    if (error || !data) {
      return { ok: false, error: extractErrorMessage(error, 'Failed to update project.') }
    }

    await recordAuditEvent({
      action: 'project.update',
      entityType: 'project',
      entityId: parsed.projectId,
      before: existing as Record<string, unknown>,
      after: updates,
    })

    revalidateProjectViews()
    return { ok: true, project: hydrateProject(data as Record<string, unknown>) }
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Unable to update project.') }
  }
}

export async function setProjectArchived(projectId: string, archived: boolean): Promise<ProjectActionResult> {
  try {
    const { userId } = await requireRole(['admin'])
    const id = uuid.parse(projectId)
    const supabase = await createClient()

    const { data, error } = await supabase
      .from('projects')
      .update({
        archived_at: archived ? new Date().toISOString() : null,
        archived_by: archived ? userId : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single()

    if (error || !data) {
      return { ok: false, error: extractErrorMessage(error, 'Failed to update archive status.') }
    }

    await recordAuditEvent({
      action: archived ? 'project.archive' : 'project.restore',
      entityType: 'project',
      entityId: id,
    })

    revalidateProjectViews()
    return { ok: true, project: hydrateProject(data as Record<string, unknown>) }
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Unable to update archive status.') }
  }
}

export async function deleteProject(projectId: string): Promise<DeleteProjectResult> {
  try {
    await requireRole(['admin'])
    const id = uuid.parse(projectId)
    const supabase = await createClient()

    const { data: existing, error: readError } = await supabase
      .from('projects')
      .select('id, name, location')
      .eq('id', id)
      .single()

    if (readError || !existing) {
      return { ok: false, error: 'Project not found.' }
    }

    const { error } = await supabase.from('projects').delete().eq('id', id)
    if (error) {
      return { ok: false, error: extractErrorMessage(error, 'Failed to delete project.') }
    }

    await recordAuditEvent({
      action: 'project.delete',
      entityType: 'project',
      entityId: id,
      before: existing as Record<string, unknown>,
    })

    revalidateProjectViews()
    return { ok: true, deletedId: id }
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Unable to delete project.') }
  }
}
