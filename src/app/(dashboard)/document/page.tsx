'use client'

import { WorkspaceFilterBar, useReportFilters } from '@/components/shared/report-filters'
import {
  INSPECTION_FILTER_FIELDS,
  filterInspections,
} from '@/app/lib/workspace-filtering'

import { Suspense, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ScanLine, Microscope, HardDrive, Images } from 'lucide-react'
import { InspectionForm } from '@/components/document/inspection-form'
import { AssetFeed } from '@/components/document/asset-feed'
import { AssetUpload } from '@/components/document/asset-upload'
import { StructuralTabs } from '@/components/structural/structural-tabs'
import { StorageManager } from '@/components/settings/storage-manager'
import { useInspections, useProfile, useProjects, useTotalInspectionImageCount } from '@/app/lib/queries'
import { hasCapability } from '@/app/lib/role-utils'
import { resolveDocumentImageScope } from '@/app/lib/ui-helpers'

function DocumentPageContent() {
  const searchParams = useSearchParams()
  const projectParam = searchParams.get('project') ?? ''

  const { data: profile } = useProfile()
  const { data: projects } = useProjects()
  const { data: inspections, isLoading } = useInspections(projectParam || undefined)
  const { data: totalImagesCount } = useTotalInspectionImageCount()
  const { filters } = useReportFilters()

  // `?inspection=` and `?tab=storage` deep-link here from the global search.
  const inspectionParam = searchParams.get('inspection')
  const tabParam = searchParams.get('tab')
  const [inspectionId, setInspectionId] = useState<string>(inspectionParam || 'all')
  const [activeTab, setActiveTab] = useState<'vault' | 'storage'>(tabParam === 'storage' ? 'storage' : 'vault')
  const [syncedParams, setSyncedParams] = useState(`${inspectionParam}|${tabParam}`)
  if (`${inspectionParam}|${tabParam}` !== syncedParams) {
    setSyncedParams(`${inspectionParam}|${tabParam}`)
    if (inspectionParam) setInspectionId(inspectionParam)
    setActiveTab(tabParam === 'storage' ? 'storage' : 'vault')
  }

  const visibleInspections = useMemo(
    () => filterInspections(inspections, filters),
    [inspections, filters]
  )

  const canCreateInspection = hasCapability(profile?.role, 'inspection:create')
  const canUpload = hasCapability(profile?.role, 'image:upload')
  const canUseAR = hasCapability(profile?.role, 'ar:use')
  const isAdmin = profile?.role === 'admin'

  const activeProjectName = useMemo(
    () => projects?.find((p) => p.id === projectParam)?.name ?? null,
    [projects, projectParam]
  )

  const selectedInspection = useMemo(() => {
    if (!inspectionId || inspectionId === 'all' || !inspections) return null
    return inspections.find((item) => item.id === inspectionId) ?? null
  }, [inspectionId, inspections])

  const selectedInspectionLabel = useMemo(() => {
    if (inspectionId === 'all') {
      return activeProjectName
        ? `All inspections · ${activeProjectName}`
        : `All inspections (${totalImagesCount ?? 0} pictures taken)`
    }
    if (!selectedInspection) return null
    return `${new Date(selectedInspection.inspection_date).toLocaleDateString()} · ${selectedInspection.location}`
  }, [inspectionId, selectedInspection, activeProjectName, totalImagesCount])

  const uploadTargetInspectionId =
    inspectionId !== 'all' ? inspectionId : (visibleInspections[0]?.id ?? '')

  const imageScope = useMemo(
    () =>
      resolveDocumentImageScope(
        inspectionId,
        projectParam,
        visibleInspections.map((item) => item.id)
      ),
    [inspectionId, projectParam, visibleInspections]
  )
  const scopedInspectionIds =
    imageScope.mode === 'inspections' ? imageScope.inspectionIds : undefined

  if (isLoading) {
    return <div className="bg-white p-6 sm:p-10 rounded-lg h-80 animate-pulse border border-slate-200" />
  }

  return (
    <div className="space-y-6">
      <WorkspaceFilterBar fields={INSPECTION_FILTER_FIELDS} />

      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 md:flex-row md:items-center md:justify-between">
        <p className="max-w-prose text-sm text-slate-600">
          {selectedInspectionLabel
            ? `Viewing: ${selectedInspectionLabel}`
            : 'Review site photography, structural records, and storage retention.'}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          {projectParam && (
            <Link
              href="/document"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Show all projects
            </Link>
          )}

          {activeTab === 'vault' && (
            <label className="flex w-full items-center gap-2 text-sm text-slate-600 sm:w-auto">
              <span className="font-medium">Inspection</span>
              <select
                value={inspectionId}
                onChange={(event) => setInspectionId(event.target.value)}
                className="h-10 min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 sm:flex-initial"
              >
                <option value="all">
                  All inspections ({totalImagesCount ?? 0} pictures)
                </option>
                {visibleInspections.map((inspection) => (
                  <option key={inspection.id} value={inspection.id}>
                    {new Date(inspection.inspection_date).toLocaleDateString()} · {inspection.location}
                  </option>
                ))}
              </select>
            </label>
          )}

          {canUseAR && uploadTargetInspectionId && (
            <Link
              href={`/ar?inspectionId=${encodeURIComponent(uploadTargetInspectionId)}`}
              className="inline-flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-white font-semibold text-xs px-4 py-2.5 rounded-lg transition-colors min-h-[40px]"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              <span>Launch live scanning</span>
            </Link>
          )}
        </div>
      </div>

      {isAdmin && (
        <nav aria-label="Document sections" className="flex gap-1 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('vault')}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm transition-colors ${
              activeTab === 'vault'
                ? 'border-primary font-semibold text-primary'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Images className="h-4 w-4" />
            <span>Pictures & Inspections ({totalImagesCount ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('storage')}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm transition-colors ${
              activeTab === 'storage'
                ? 'border-primary font-semibold text-primary'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <HardDrive className="h-4 w-4" />
            <span>Storage lifecycle</span>
          </button>
        </nav>
      )}

      {activeTab === 'storage' && isAdmin ? (
        <StorageManager />
      ) : (
        <>
          <StructuralTabs inspection={selectedInspection} />

          <div className="grid grid-cols-1 gap-6 sm:gap-8 lg:grid-cols-[1.6fr_1fr]">
            <div className="order-1 min-w-0">
              <AssetFeed
                inspectionId={inspectionId}
                scopedInspectionIds={scopedInspectionIds}
                label={selectedInspectionLabel}
              />
            </div>

            <div className="space-y-6 order-2 min-w-0">
              {canUpload && (
                <div className="space-y-2">
                  {inspectionId === 'all' && visibleInspections.length > 0 && (
                    <p className="text-xs text-slate-500 px-1">
                      Uploading to latest inspection ({visibleInspections[0].location}). Pick a specific inspection above to target another one.
                    </p>
                  )}
                  <AssetUpload inspectionId={uploadTargetInspectionId} />
                </div>
              )}
              {canCreateInspection && (
                <div id="new-inspection" className="scroll-mt-20">
                  <InspectionForm />
                </div>
              )}
              {!canUpload && !canCreateInspection && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-3">
                  <div className="flex items-center gap-3">
                    <Microscope className="h-5 w-5 text-slate-500" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Engineering Review Mode</h3>
                      <p className="text-xs text-slate-500">Read-only photo vault</p>
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    You can inspect site photography, validate AI defect detections, adjust severities, and assign maintenance tasks. Photo uploads and inspection creation are limited to field inspectors and admins.
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default function DocumentPage() {
  return (
    <Suspense fallback={<div className="bg-white p-6 rounded-lg h-80 animate-pulse border border-slate-200" />}>
      <DocumentPageContent />
    </Suspense>
  )
}
