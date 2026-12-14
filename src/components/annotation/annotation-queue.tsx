'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ImageIcon, MapPin } from 'lucide-react'
import { CaptureBadge } from './capture-badge'
import { formatCaptureLocation } from '@/app/lib/capture/location'
import type { AnnotationQueueItem } from '@/app/actions/annotations'

type StatusFilter = 'all' | 'not_started' | 'in_progress' | 'submitted' | 'approved'

const STATUS_OPTIONS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'not_started', label: 'Not started' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'approved', label: 'Approved' },
]

function matches(item: AnnotationQueueItem, status: StatusFilter): boolean {
  if (status === 'all') return true
  if (status === 'not_started') return item.draftCount + item.submittedCount + item.approvedCount === 0
  if (status === 'in_progress') return item.draftCount > 0
  if (status === 'submitted') return item.submittedCount > 0
  return item.approvedCount > 0
}

export function AnnotationQueue({
  items,
  showIneligible,
  canUpload,
  onUpload,
}: {
  items: AnnotationQueueItem[]
  showIneligible: boolean
  canUpload: boolean
  onUpload: () => void
}) {
  const [status, setStatus] = useState<StatusFilter>('all')

  const counts = useMemo(() => Object.fromEntries(
    STATUS_OPTIONS.map((option) => [option.id, items.filter((item) => matches(item, option.id)).length])
  ) as Record<StatusFilter, number>, [items])
  const visible = useMemo(() => items.filter((item) => matches(item, status)), [items, status])

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by annotation status">
          {STATUS_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={status === option.id}
              onClick={() => setStatus(option.id)}
              className={`min-h-[44px] rounded-md border px-3 text-xs font-semibold ${
                status === option.id
                  ? 'border-primary/40 bg-primary/10 text-primary-strong'
                  : 'border-[#EAEAEA] bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {option.label} <span className="tabular-nums">({counts[option.id]})</span>
            </button>
          ))}
        </div>
        <Link
          href={showIneligible ? '/annotate' : '/annotate?lowres=1'}
          role="switch"
          aria-checked={showIneligible}
          className="inline-flex min-h-[44px] items-center gap-2 self-start rounded-md px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <span
            aria-hidden="true"
            className={`relative inline-block h-5 w-9 rounded-full transition-colors ${showIneligible ? 'bg-primary' : 'bg-slate-300'}`}
          >
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${showIneligible ? 'translate-x-4' : 'translate-x-0.5'}`} />
          </span>
          Show low-resolution images
        </Link>
      </div>

      {visible.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-dashed border-[#EAEAEA] bg-white p-6 text-center">
          <p className="text-sm font-semibold text-slate-800">
            {items.length === 0 ? 'No images to annotate yet.' : 'No images match this filter.'}
          </p>
          <p className="text-sm text-slate-600">
            {items.length === 0
              ? showIneligible
                ? 'Upload pictures or capture photos with live image scanning.'
                : 'Upload pictures or capture photos with live image scanning. Images under 1.5 MP are hidden until Show low-resolution images is on.'
              : 'Choose another status filter.'}
          </p>
          {items.length === 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {canUpload && (
                <button
                  type="button"
                  onClick={onUpload}
                  className="min-h-[44px] rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90"
                >
                  Upload pictures
                </button>
              )}
              <Link
                href="/ar"
                className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Open live image scanning
              </Link>
            </div>
          )}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visible.map(({ image, draftCount, submittedCount, approvedCount, thumbnailUrl, siteName }) => {
            const total = draftCount + submittedCount + approvedCount
            const location = formatCaptureLocation(image)
            return (
              <li key={image.id}>
                <Link
                  href={`/annotate/${image.id}`}
                  className="flex h-full flex-col overflow-hidden rounded-lg border border-[#EAEAEA] bg-white transition-colors hover:border-primary/40"
                >
                  <div className="relative aspect-[4/3] w-full bg-slate-100">
                    {thumbnailUrl ? (
                      // Signed storage URL that expires in an hour; not optimised by next/image.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumbnailUrl} alt={image.caption || 'Inspection image'} loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <ImageIcon className="h-8 w-8 text-slate-500" aria-hidden="true" />
                      </div>
                    )}
                    {!image.training_eligible && (
                      <span className="absolute left-2 top-2 rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-700">
                        Under 1.5 MP
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#111]">{image.caption || 'Inspection image'}</p>
                      {siteName && <p className="truncate text-xs font-medium text-slate-600">{siteName}</p>}
                    </div>
                    <CaptureBadge image={image} />
                    {location && (
                      <p className="flex items-start gap-1 text-xs font-medium text-slate-600">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{location}</span>
                      </p>
                    )}
                    <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs font-semibold tabular-nums text-slate-600">
                        {approvedCount} / {total} approved
                      </span>
                      {draftCount > 0 && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          {draftCount} draft
                        </span>
                      )}
                      {submittedCount > 0 && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                          {submittedCount} to review
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
