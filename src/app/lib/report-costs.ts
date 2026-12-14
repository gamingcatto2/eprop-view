import { z } from 'zod'
import type { CostEstimate, Role } from '@/app/types'

/**
 * Repair cost entry.
 *
 * The reviewing engineer enters the planning-level figure and states its basis.
 * Admin can be allowed later by adding it here; every check reads this list.
 */
export const COST_EDITOR_ROLES = ['engineer'] as const satisfies readonly Role[]

export const COST_EDITOR_NOTE = 'Only an engineer can enter or edit repair costs.'

export function canEditCosts(role: Role | null | undefined): boolean {
  return role != null && (COST_EDITOR_ROLES as readonly Role[]).includes(role)
}

export const costAmountSchema = z
  .number({ error: 'Enter the estimated repair cost in PHP.' })
  .int('Enter whole pesos.')
  .positive('The estimated repair cost must be greater than 0.')
  .max(100_000_000, 'The estimated repair cost cannot exceed PHP 100,000,000.')

export const costBasisSchema = z
  .string()
  .trim()
  .min(10, 'State the basis of the estimate in at least 10 characters.')
  .max(2000, 'Keep the basis of the estimate under 2000 characters.')

/** "PHP 18,500". Plain text so print, export and summaries agree. */
export function formatPhpPlain(value: number): string {
  return `PHP ${Math.round(value).toLocaleString('en-US')}`
}

/** The amount a row stands for: the engineer figure, else a legacy table value. */
export function costAmount(row: Pick<CostEstimate, 'override_php' | 'table_estimate_php'>): number | null {
  return row.override_php ?? row.table_estimate_php ?? null
}

/** "Engineer estimate: PHP 18,500. Basis: ..." with no formula and no AI range. */
export function summarizeCost(
  row: Pick<CostEstimate, 'override_php' | 'table_estimate_php' | 'override_reason'>
): string {
  const amount = costAmount(row)
  const figure = amount == null ? 'Engineer estimate: not recorded.' : `Engineer estimate: ${formatPhpPlain(amount)}.`
  const basis = row.override_reason?.trim()
  return basis ? `${figure} Basis: ${basis}` : `${figure} Basis: not recorded.`
}
