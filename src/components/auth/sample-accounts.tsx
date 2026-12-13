'use client'

import type { SampleLoginCard } from '@/app/lib/seed/sample/accounts'

/**
 * Sample identity picker under the login form.
 *
 * Rendered only where the deployment opts into sample data
 * (SEED_SAMPLE_DATA=1). Picking an identity fills the form; it never signs in
 * by itself, so the sign-in path under test is the real one.
 */

const ROLES: { role: SampleLoginCard['role']; label: string }[] = [
  { role: 'admin', label: 'Admins' },
  { role: 'engineer', label: 'Engineers' },
  { role: 'inspector', label: 'Inspectors' },
  { role: 'viewer', label: 'Viewers' },
]

export function SampleAccounts({
  accounts,
  selected,
  onPick,
}: {
  accounts: SampleLoginCard[]
  selected: string
  onPick: (account: SampleLoginCard) => void
}) {
  const passwordsHidden = accounts.every((account) => account.password == null)

  return (
    <section aria-labelledby="sample-accounts-title" className="mt-6 rounded-md border border-slate-200 bg-slate-50">
      <div className="px-4 pt-3.5 pb-2">
        <h2 id="sample-accounts-title" className="text-sm font-semibold text-slate-900">
          Try a sample identity
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          This deployment holds fictional sample data. Pick someone to fill in the form
          {passwordsHidden ? '; the password is the one your team shared.' : '.'}
        </p>
      </div>
      <div className="max-h-80 overflow-y-auto px-2 pb-2">
        {ROLES.map(({ role, label }) => {
          const group = accounts.filter((account) => account.role === role)
          if (!group.length) return null
          return (
            <div key={role} className="mt-1">
              <h3 className="px-2 py-1 text-xs font-semibold text-slate-500">{label}</h3>
              <ul className="space-y-0.5">
                {group.map((account) => {
                  const active = selected === account.email
                  return (
                    <li key={account.email}>
                      <button
                        type="button"
                        onClick={() => onPick(account)}
                        aria-pressed={active}
                        className={`w-full min-h-11 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${
                          active ? 'bg-white ring-1 ring-primary/40' : 'hover:bg-white'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-800">{account.fullName}</span>
                          {!account.isActive && (
                            <span className="shrink-0 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-600">
                              deactivated
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-slate-600">{account.story}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
