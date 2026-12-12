import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { loadServerModule } from './test-support/server-module'

type ProjectsActions = typeof import('../actions/projects')

function createMockProjectsApi(overrides?: {
  existingRow?: Record<string, unknown> | null
  insertResult?: { data: Record<string, unknown> | null; error: { message: string } | null }
  updateResult?: { data: Record<string, unknown> | null; error: { message: string } | null }
  deleteError?: { message: string } | null
}) {
  const auditEvents: Record<string, unknown>[] = []
  let lastUpdatePayload: Record<string, unknown> | null = null
  let deletedId: string | null = null

  const supabase = {
    from: () => ({
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: async () =>
            overrides?.insertResult ?? {
              data: { id: '11111111-1111-4111-8111-111111111111', ...payload },
              error: null,
            },
        }),
      }),
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: overrides?.existingRow ?? null,
            error: overrides?.existingRow ? null : { message: 'not found' },
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        lastUpdatePayload = payload
        return {
          eq: () => ({
            select: () => ({
              single: async () =>
                overrides?.updateResult ?? {
                  data: { ...(overrides?.existingRow ?? {}), ...payload },
                  error: null,
                },
            }),
          }),
        }
      },
      delete: () => ({
        eq: async (_col: string, id: string) => {
          deletedId = id
          return { error: overrides?.deleteError ?? null }
        },
      }),
    }),
  }

  const api = loadServerModule<ProjectsActions>(new URL('../actions/projects.ts', import.meta.url), {
    'next/cache': { revalidatePath: () => {} },
    '@/app/lib/dal': { requireRole: async () => ({ userId: 'admin-1', role: 'admin' }) },
    '@/app/lib/audit': {
      recordAuditEvent: async (event: Record<string, unknown>) => {
        auditEvents.push(event)
      },
    },
    '@/app/lib/supabase/server': { createClient: async () => supabase },
  })

  return {
    api,
    auditEvents,
    getLastUpdatePayload: () => lastUpdatePayload,
    getDeletedId: () => deletedId,
  }
}

describe('Project CRUD server actions', () => {
  test('createProject returns structured error when only latitude is provided without longitude', async () => {
    const { api } = createMockProjectsApi()
    const result = await api.createProject({
      name: 'Partial Pin Site',
      latitude: 14.55,
      longitude: null,
    })

    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.match(result.error, /both latitude and longitude/i)
    }
  })

  test('updateProject preserves existing PostGIS geom longitude when updating only latitude', async () => {
    const existingRow = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Existing Tower',
      status: 'active',
      geom: { type: 'Point', coordinates: [121.05, 14.60] },
    }
    const { api, getLastUpdatePayload } = createMockProjectsApi({
      existingRow,
      updateResult: {
        data: { ...existingRow, geom: { type: 'Point', coordinates: [121.05, 14.65] } },
        error: null,
      },
    })

    const result = await api.updateProject({
      projectId: '11111111-1111-4111-8111-111111111111',
      latitude: 14.65,
    })

    assert.equal(result.ok, true)
    assert.equal(getLastUpdatePayload()?.geom, 'SRID=4326;POINT(121.05 14.65)')
    if (result.ok) {
      assert.equal(result.project.latitude, 14.65)
      assert.equal(result.project.longitude, 121.05)
    }
  })

  test('deleteProject removes the project and logs a project.delete audit event', async () => {
    const existingRow = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Decommissioned Site',
      location: 'Quezon City',
    }
    const { api, auditEvents, getDeletedId } = createMockProjectsApi({ existingRow })

    const result = await api.deleteProject('22222222-2222-4222-8222-222222222222')

    assert.equal(result.ok, true)
    assert.equal(getDeletedId(), '22222222-2222-4222-8222-222222222222')
    assert.equal(auditEvents[0]?.action, 'project.delete')
  })
})
