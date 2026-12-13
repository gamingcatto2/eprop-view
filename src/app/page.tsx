import { LoginForm } from '@/components/auth/login-form'
import Image from 'next/image'
import { connection } from 'next/server'
import { sampleLoginCards, sampleSeedingAllowed } from '@/app/lib/seed/sample/accounts'

export default async function LoginPage() {
  // The picker depends on this deployment's environment, so read it per request.
  await connection()
  const sampleAccounts = sampleSeedingAllowed() ? sampleLoginCards() : undefined

  return (
    <div className="min-h-dvh flex items-center justify-center bg-brand-gray p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-md p-6 sm:p-8 md:p-10 bg-white rounded-lg border border-slate-200">
        <div className="flex flex-col items-center text-center mb-8">
          <Image
            src="/logo-blue.png"
            alt="NDB Engineering Logo"
            width={800}
            height={349}
            priority
            className="w-48 sm:w-56 h-auto object-contain mb-5"
          />
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            EPROP VIEW
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Environmental &amp; Structural Property Monitoring
          </p>
        </div>

        <LoginForm sampleAccounts={sampleAccounts} />

        <div className="mt-8 pt-5 border-t border-slate-200 text-center">
          <p className="text-xs text-slate-500">
            NDB Engineering &copy; 2026
          </p>
        </div>
      </div>
    </div>
  )
}
