'use client'

import { useCallback, useEffect, useState } from 'react'
import { getSampleDataOverview, runSampleData, type SampleDataOverview } from '@/app/actions/seed'
import type { SampleRunResult } from '@/app/lib/seed/sample'
import { Chip, EmptyState, InlineMessage, Panel, useAsyncAction } from '@/components/structural/ui'

/**
 * Sample data control.
 *
 * Shows whether the sample is present and current, the cast of sign-in
 * identities, and seed / reset / remove. The actions refuse unless the
 * deployment sets SEED_SAMPLE_DATA=1, so the guard does not depend on this
 * component being hidden.
 */

type Mode = 'ensure' | 'reset' | 'remove'

const CONFIRM: Record<Exclude<Mode, 'ensure'>, { title: string; body: string; action: string }> = {
  reset: {
    title: 'Reset the sample data?',
    body: 'Every sample project is deleted and written again, including anything testers added inside those projects. Records outside the sample projects are kept. Takes one to three minutes.',
    action: 'Reset sample data',
  },
  remove: {
    title: 'Remove the sample data?',
    body: 'Deletes the sample projects, their photos and the sample audit trail, including anything testers added inside those projects. The sample accounts stay so nobody is locked out; remove them from the command line.',
    action: 'Remove sample data',
  },
}

const ROLE_ORDER = ['admin', 'engineer', 'inspector', 'viewer'] as const

function formatDate(value: string | null) {
  if (!value) return 'never'
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function SampleDataPanel() {
  const [overview, setOverview] = useState<SampleDataOverview | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Exclude<Mode, 'ensure'> | null>(null)
  const [result, setResult] = useState<SampleRunResult | null>(null)
  const { pending, error, success, run } = useAsyncAction()

  const load = useCallback(async () => {
    try {
      setOverview(await getSampleDataOverview())
      setLoadError(null)
    } catch {
      setLoadError('Could not read the sample data status.')
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    getSampleDataOverview()
      .then((value) => {
        if (!cancelled) setOverview(value)
      })
      .catch(() => {
        if (!cancelled) setLoadError('Could not read the sample data status.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const execute = async (mode: Mode) => {
    setConfirming(null)
    setResult(null)
    // useAsyncAction unwraps the ActionResult: a refusal becomes `error` and null here.
    const done = (await run(mode === 'remove' ? 'Sample data removed.' : 'Sample data is ready.', () => runSampleData(mode))) as unknown as SampleRunResult | null
    if (done) setResult(done)
    await load()
  }

  const status = overview?.status ?? null
  const present = status ? status.projectsPresent > 0 : false
  const current = status?.current ?? false

  return (
    <Panel
      title="Sample data"
      description="A complete, fictional workload for trying the app as every role: 8 sites, 36 inspections, rendered photos with detections and annotations, AR sessions, field tests, 14 reports and a cast of 12 sign-in identities. Sample rows are tagged, so reset and remove never touch anything outside the sample projects."
    >
      {!overview && !loadError && <p className="text-xs text-slate-500 font-medium">Checking sample data…</p>}
      {loadError && <InlineMessage tone="error">{loadError}</InlineMessage>}

      {overview && !overview.allowed && (
        <EmptyState title="Not enabled for this deployment" message={overview.reason} />
      )}

      {overview?.allowed && (
        <>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-md border border-slate-200 p-3">
              <dt className="text-xs font-semibold text-slate-500">Status</dt>
              <dd className="mt-1 flex items-center gap-2">
                <Chip tone={current ? 'good' : present ? 'warn' : 'neutral'}>
                  {current ? 'current' : present ? 'out of date' : 'not seeded'}
                </Chip>
              </dd>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <dt className="text-xs font-semibold text-slate-500">Version</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-800">
                {status?.version ?? 'none'}
                {status?.version !== overview.codeVersion && (
                  <span className="ml-1 text-xs font-medium text-slate-500">(this build: {overview.codeVersion})</span>
                )}
              </dd>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <dt className="text-xs font-semibold text-slate-500">Last seeded</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-800">{formatDate(status?.seededAt ?? null)}</dd>
            </div>
          </dl>
          {status && present && !current && (
            <InlineMessage tone="info">
              {status.projectsPresent} of {status.projectsExpected} sample projects are present. Seeding brings them up to version {overview.codeVersion}.
            </InlineMessage>
          )}
          {overview.statusError && <InlineMessage tone="error">{overview.statusError}</InlineMessage>}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => execute('ensure')}
              disabled={pending || current}
              className="inline-flex items-center justify-center bg-primary text-white text-xs font-semibold px-5 py-2.5 rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 min-h-[44px]"
            >
              {pending ? 'Working… (up to 3 minutes)' : current ? 'Sample data is current' : 'Seed sample data'}
            </button>
            {present && (
              <>
                <button
                  type="button"
                  onClick={() => setConfirming('reset')}
                  disabled={pending}
                  className="inline-flex items-center justify-center border border-slate-300 bg-white text-slate-800 text-xs font-semibold px-4 py-2.5 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 min-h-[44px]"
                >
                  Reset…
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming('remove')}
                  disabled={pending}
                  className="inline-flex items-center justify-center border border-red-200 bg-white text-red-700 text-xs font-semibold px-4 py-2.5 rounded-md hover:bg-red-50 transition-colors disabled:opacity-50 min-h-[44px]"
                >
                  Remove…
                </button>
              </>
            )}
          </div>

          {confirming && (
            <div role="alertdialog" aria-labelledby="sample-confirm-title" className="rounded-md border border-amber-200 bg-amber-50 p-4 space-y-3">
              <p id="sample-confirm-title" className="text-sm font-semibold text-amber-900">{CONFIRM[confirming].title}</p>
              <p className="text-xs sm:text-sm text-amber-900 font-medium max-w-prose">{CONFIRM[confirming].body}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => execute(confirming)}
                  className="inline-flex items-center justify-center bg-red-700 text-white text-xs font-semibold px-4 py-2.5 rounded-md hover:bg-red-800 transition-colors min-h-[44px]"
                >
                  {CONFIRM[confirming].action}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  className="inline-flex items-center justify-center border border-slate-300 bg-white text-slate-800 text-xs font-semibold px-4 py-2.5 rounded-md hover:bg-slate-50 transition-colors min-h-[44px]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {error && <InlineMessage tone="error">{error}</InlineMessage>}
          {success && result && <InlineMessage tone="success">{result.message}</InlineMessage>}

          {result?.counts && result.action !== 'removed' && (
            <details className="rounded-md border border-slate-200 bg-slate-50 p-4">
              <summary className="cursor-pointer text-xs font-semibold text-slate-800">Rows written</summary>
              <ul className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {Object.entries(result.counts).map(([key, value]) => (
                  <li key={key} className="text-xs text-slate-700 font-medium">
                    {key.replaceAll('_', ' ')}: <strong>{value}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {overview && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-800">Sign-in identities</h4>
          <div className="overflow-x-auto rounded-md border border-slate-200">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Name</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Email</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Role</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Password</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Use it to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...overview.accounts]
                  .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
                  .map((account) => (
                    <tr key={account.email} className="align-top">
                      <td className="px-3 py-2 font-semibold text-slate-800">{account.fullName}</td>
                      <td className="px-3 py-2 font-mono text-slate-700">{account.email}</td>
                      <td className="px-3 py-2">
                        <Chip tone={account.isActive ? 'info' : 'neutral'}>{account.isActive ? account.role : 'deactivated'}</Chip>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">{account.password ?? 'SAMPLE_ACCOUNT_PASSWORD'}</td>
                      <td className="px-3 py-2 text-slate-600 font-medium min-w-[16rem]">{account.story}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  )
}
