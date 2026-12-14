'use client'

import { useState } from 'react'
import { Upload } from 'lucide-react'
import { PageHeader } from '@/components/shared/page-header'
import { AnnotationQueue } from '@/components/annotation/annotation-queue'
import { AnnotationUploadPanel } from '@/components/annotation/annotation-upload-panel'
import type { AnnotationQueueItem } from '@/app/actions/annotations'

export function AnnotateWorkspace({
  items,
  canUpload,
  showIneligible,
}: {
  items: AnnotationQueueItem[]
  canUpload: boolean
  showIneligible: boolean
}) {
  const [uploadOpen, setUploadOpen] = useState(false)

  return (
    <div className="space-y-5">
      <PageHeader
        description="Label inspection evidence for model training. Inspectors label their own captures; engineers approve before anything enters a dataset."
        actions={canUpload ? (
          <button
            type="button"
            aria-expanded={uploadOpen}
            aria-controls="annotation-upload-panel"
            onClick={() => setUploadOpen((open) => !open)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary/90"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload pictures
          </button>
        ) : undefined}
      />
      {canUpload && uploadOpen && (
        <AnnotationUploadPanel id="annotation-upload-panel" onClose={() => setUploadOpen(false)} />
      )}
      <AnnotationQueue
        items={items}
        showIneligible={showIneligible}
        canUpload={canUpload}
        onUpload={() => setUploadOpen(true)}
      />
    </div>
  )
}
