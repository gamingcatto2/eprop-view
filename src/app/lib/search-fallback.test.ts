import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { searchWithoutRpc } from './search/fallback-search'

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'

const TABLES: Record<string, unknown[]> = {
  projects: [
    { id: P1, name: 'Antipolo Hillside Residences', location: 'Sumulong Highway, Antipolo, Rizal', status: 'active', archived_at: null, updated_at: '2026-11-01' },
    { id: P2, name: 'Lakeside Logistics Warehouse', location: 'C-6 Road, Taguig City', status: 'on_hold', archived_at: null, updated_at: '2026-10-01' },
  ],
  reports: [
    { id: 'r1', title: 'Slope stability review', report_id: 'RPT-001', location: '', status: 'in_review', risk_score: 8.5, project_id: P1, updated_at: '2026-11-02' },
    { id: 'r2', title: 'Roof survey', report_id: 'RPT-002', location: '', status: 'completed', risk_score: 3, project_id: P2, updated_at: '2026-11-03' },
  ],
  buildings: [{ id: 'b1', name: 'Tower A', code: 'TA', project_id: P1, updated_at: '2026-11-01' }],
}

const fakeClient = (reads: string[] = []) =>
  ({
    from: (table: string) => ({
      select: () => ({
        limit: async () => {
          reads.push(table)
          return { data: TABLES[table] ?? [], error: null }
        },
      }),
    }),
  }) as unknown as SupabaseClient

const ALL = { types: ['project', 'report', 'building'] as const, states: [] as string[], limit: 6 }

describe('search without the search_workspace function', () => {
  test('a place name finds the project and the records under it', async () => {
    const rows = await searchWithoutRpc(fakeClient(), { ...ALL, types: [...ALL.types], terms: ['antipolo'] })
    assert.deepEqual(rows.map((row) => `${row.entity_type}:${row.entity_id}`), [`project:${P1}`, 'report:r1', 'building:b1'])
    assert.deepEqual(rows[1].breadcrumb, ['Antipolo Hillside Residences'])
    assert.deepEqual(rows[1].keywords, ['in_review', 'critical', 'Sumulong Highway, Antipolo, Rizal'])
  })

  test('every term must match, accents and case ignored', async () => {
    const rows = await searchWithoutRpc(fakeClient(), { ...ALL, types: [...ALL.types], terms: ['ANTÍPOLO', 'slope'] })
    assert.deepEqual(rows.map((row) => row.entity_id), ['r1'])
  })

  test('state facets filter by status or risk band', async () => {
    const rows = await searchWithoutRpc(fakeClient(), { ...ALL, types: ['report'], terms: [], states: ['critical'] })
    assert.deepEqual(rows.map((row) => row.entity_id), ['r1'])
  })

  test('reads only the tables the allowed types need', async () => {
    const reads: string[] = []
    await searchWithoutRpc(fakeClient(reads), { ...ALL, types: ['report'], terms: ['roof'] })
    assert.deepEqual(reads.sort(), ['projects', 'reports'])
  })
})
