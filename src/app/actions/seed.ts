'use server'

import { requireRole } from '@/app/lib/dal'
import { createServiceClient } from '@/app/lib/supabase/service'
import { recordAuditEvent } from '@/app/lib/audit'
import { actionOk, actionRefuse, type ActionResult } from '@/app/lib/action-result'
import {
  getSampleStatus,
  runSampleSeed,
  sampleLoginCards,
  sampleSeedingAllowed,
  SAMPLE_DATA_VERSION,
  type SampleLoginCard,
  type SampleRunResult,
  type SampleStatus,
} from '@/app/lib/seed/sample'

/**
 * Sample data controls for admins.
 *
 * The writes use the service-role client, so they are gated on the deployment
 * as well as on the caller: SEED_SAMPLE_DATA=1 must be set for this
 * environment. An admin elsewhere cannot reach them even by invoking the action
 * directly. Sample accounts are never deleted from here (the caller may be one).
 */

const NOT_ENABLED =
  'Sample data is not enabled for this deployment. Set SEED_SAMPLE_DATA=1 in its environment to allow it (see docs/sample_data.md).'

export interface SampleDataOverview {
  allowed: boolean
  reason: string
  codeVersion: string
  status: SampleStatus | null
  statusError: string | null
  accounts: SampleLoginCard[]
}

export async function getSampleDataOverview(): Promise<SampleDataOverview> {
  await requireRole(['admin'])
  const allowed = sampleSeedingAllowed()
  let status: SampleStatus | null = null
  let statusError: string | null = null
  if (allowed) {
    try {
      status = await getSampleStatus(createServiceClient())
    } catch (error) {
      statusError = error instanceof Error ? error.message : 'Could not read the sample status.'
    }
  }
  return {
    allowed,
    reason: allowed ? 'SEED_SAMPLE_DATA=1 is set for this deployment.' : NOT_ENABLED,
    codeVersion: SAMPLE_DATA_VERSION,
    status,
    statusError,
    accounts: sampleLoginCards(),
  }
}

const MODES = ['ensure', 'reset', 'remove'] as const
type PanelMode = (typeof MODES)[number]

export async function runSampleData(mode: PanelMode): Promise<ActionResult<SampleRunResult>> {
  await requireRole(['admin'])
  if (!MODES.includes(mode)) return actionRefuse('Unknown sample data action.')
  if (!sampleSeedingAllowed()) return actionRefuse(NOT_ENABLED)

  let result: SampleRunResult
  try {
    result = await runSampleSeed(createServiceClient(), mode)
  } catch (error) {
    return actionRefuse(error instanceof Error ? error.message : 'The sample data action failed.')
  }

  // Not tagged as sample, so the record of who reset or removed it survives the reset.
  await recordAuditEvent({
    action: `sample.${mode}`,
    entityType: 'sample_dataset',
    metadata: { version: SAMPLE_DATA_VERSION, outcome: result.action, counts: result.counts ?? {} },
  })
  return actionOk(result)
}
