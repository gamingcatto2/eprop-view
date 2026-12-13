'use client'

import { useActionState, useState, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { login } from '@/app/actions/auth'
import { fieldClass, labelClass } from '@/components/ui/field'
import type { SampleLoginCard } from '@/app/lib/seed/sample/accounts'
import { SampleAccounts } from './sample-accounts'

export function LoginForm({ sampleAccounts }: { sampleAccounts?: SampleLoginCard[] } = {}) {
  const queryClient = useQueryClient()
  const [state, action, pending] = useActionState(login, undefined)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const passwordRef = useRef<HTMLInputElement>(null)
  const submitRef = useRef<HTMLButtonElement>(null)

  const pickSample = (account: SampleLoginCard) => {
    setEmail(account.email)
    if (account.password) {
      setPassword(account.password)
      submitRef.current?.focus()
    } else {
      setPassword('')
      passwordRef.current?.focus()
    }
  }

  // Wipe stale React Query caches whenever landing on the login form
  useEffect(() => {
    queryClient.clear()
  }, [queryClient])

  // A failed attempt keeps the email, clears only the password and puts the
  // cursor back in it, so the user retypes one field instead of the whole form.
  useEffect(() => {
    if (state?.error) {
      setPassword('')
      setShowPassword(false)
      passwordRef.current?.focus()
    }
  }, [state])

  const hasError = !!state?.error

  return (
    <>
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="email" className={labelClass}>
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          required
          autoComplete="email"
          autoFocus
          aria-invalid={hasError ? 'true' : undefined}
          aria-describedby={hasError ? 'login-error' : undefined}
          className={`${fieldClass} text-base sm:text-sm min-h-11`}
        />
      </div>
      <div>
        <label htmlFor="password" className={labelClass}>
          Password
        </label>
        <div className="relative">
          <input
            ref={passwordRef}
            id="password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            required
            autoComplete="current-password"
            aria-invalid={hasError ? 'true' : undefined}
            aria-describedby={hasError ? 'login-error' : undefined}
            className={`${fieldClass} text-base sm:text-sm min-h-11 pr-12`}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-0.5 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-900 min-w-10 min-h-10 flex items-center justify-center rounded-md transition-colors"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
          >
            {showPassword ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
            )}
          </button>
        </div>
      </div>
      {state?.error && (
        <p id="login-error" role="alert" className="text-sm text-severity-critical font-medium bg-severity-critical-soft px-3.5 py-2.5 rounded-md border border-red-300">
          {state.error}
        </p>
      )}
      <button
        ref={submitRef}
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className="w-full min-h-11 py-2.5 bg-primary hover:bg-primary/90 text-white font-semibold text-sm rounded-md transition-colors disabled:opacity-60"
      >
        {pending ? 'Signing in…' : 'Login'}
      </button>
    </form>
    {sampleAccounts?.length ? <SampleAccounts accounts={sampleAccounts} selected={email} onPick={pickSample} /> : null}
    </>
  )
}
