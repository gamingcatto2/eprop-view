'use client'

import { ReportDialog } from '@/components/reports/report-dialog'
import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { SettingsCards } from '@/components/settings/settings-cards'
import { CreateInspectorForm } from '@/components/settings/create-inspector-form'
import { UserList } from '@/components/settings/user-list'
import { BuildingsManager } from '@/components/settings/buildings-manager'
import { FloorManager } from '@/components/settings/floor-manager'
import { StructuralElementManager } from '@/components/settings/structural-element-manager'
import { GeohazardLayerManager } from '@/components/settings/geohazard-layer-manager'
import { AuditLog } from '@/components/settings/audit-log'
import { SystemHealth } from '@/components/settings/system-health'
import { ConfigurationPanel } from '@/components/settings/configuration-panel'
import { SampleDataPanel } from '@/components/settings/sample-data'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/shared/page-header'
import { useProfile } from '@/app/lib/queries'

type SettingsTab = 'overview' | 'users' | 'buildings' | 'geohazard' | 'audit' | 'health' | 'config' | 'demo'

const TABS: { key: SettingsTab; label: string }[] = [
  { key: 'overview', label: 'Overview & profile' },
  { key: 'users', label: 'User directory' },
  { key: 'buildings', label: 'Buildings' },
  { key: 'geohazard', label: 'Geohazard layers' },
  { key: 'audit', label: 'Audit log' },
  { key: 'health', label: 'System health' },
  { key: 'config', label: 'Thresholds' },
  { key: 'demo', label: 'Sample data' },
]

const isSettingsTab = (value: string | null): value is SettingsTab => TABS.some((tab) => tab.key === value)

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsPageContent />
    </Suspense>
  )
}

function SettingsPageContent() {
  const { data: profile } = useProfile()
  const searchParams = useSearchParams()
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  // `?tab=` deep-links to a section (used by the global search).
  const tabParam = searchParams.get('tab')
  const [activeTab, setActiveTab] = useState<SettingsTab>(isSettingsTab(tabParam) ? tabParam : 'overview')
  const [syncedTabParam, setSyncedTabParam] = useState(tabParam)
  if (tabParam !== syncedTabParam) {
    setSyncedTabParam(tabParam)
    if (isSettingsTab(tabParam)) setActiveTab(tabParam)
  }
  const isAdmin = profile?.role === 'admin'

  return (
    <div className="space-y-6">
      <PageHeader
        description={
          isAdmin
            ? 'Manage your account, team directory, building hierarchy, geohazard layers, and system governance. Project management, storage lifecycle, and report exports live in their own pages.'
            : 'Manage your account profile and workspace preferences.'
        }
        actions={
          isAdmin ? (
            <Button
              onClick={() => setIsCreateModalOpen(true)}
              className="min-h-[44px] text-sm font-semibold"
            >
              Add user
            </Button>
          ) : undefined
        }
      />

      {isAdmin && (
        <nav
          aria-label="Settings categories"
          className="no-scrollbar flex gap-1 overflow-x-auto border-b border-slate-200"
        >
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-left text-sm transition-colors ${
                activeTab === tab.key
                  ? 'border-primary font-semibold text-primary'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {(!isAdmin || activeTab === 'overview') && (
        <div className="grid grid-cols-1 gap-6">
          <SettingsCards />
        </div>
      )}

      {isAdmin && activeTab === 'users' && (
        <div className="grid grid-cols-1 gap-6">
          <UserList />
        </div>
      )}

      {isAdmin && activeTab === 'buildings' && (
        <div className="space-y-6">
          <BuildingsManager />
          <FloorManager />
          <StructuralElementManager />
        </div>
      )}

      {isAdmin && activeTab === 'geohazard' && (
        <div className="grid grid-cols-1 gap-6">
          <GeohazardLayerManager />
        </div>
      )}

      {isAdmin && activeTab === 'audit' && (
        <div className="grid grid-cols-1 gap-6">
          <AuditLog />
        </div>
      )}

      {isAdmin && activeTab === 'health' && (
        <div className="grid grid-cols-1 gap-6">
          <SystemHealth />
        </div>
      )}

      {isAdmin && activeTab === 'config' && (
        <div className="grid grid-cols-1 gap-6">
          <ConfigurationPanel />
        </div>
      )}

      {isAdmin && activeTab === 'demo' && (
        <div className="grid grid-cols-1 gap-6">
          <SampleDataPanel />
        </div>
      )}

      {isCreateModalOpen && (
        <ReportDialog title="Add user" onClose={() => setIsCreateModalOpen(false)}>
          <CreateInspectorForm onClose={() => setIsCreateModalOpen(false)} />
        </ReportDialog>
      )}
    </div>
  )
}
