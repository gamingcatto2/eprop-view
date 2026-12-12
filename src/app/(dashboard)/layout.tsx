import React from 'react'
import { getCurrentProfile } from '@/app/lib/dal'
import { DashboardShell } from '@/components/shared/dashboard-shell'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const initialProfile = await getCurrentProfile()
  return <DashboardShell initialProfile={initialProfile}>{children}</DashboardShell>
}
