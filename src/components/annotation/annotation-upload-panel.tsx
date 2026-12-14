'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Camera, FolderOpen } from 'lucide-react'
import { useInspections } from '@/app/lib/queries'
import { CaptureFields, DEFAULT_CAPTURE } from '@/components/uploads/capture-fields'
import { StagedThumbnails } from '@/components/uploads/staged-thumbnails'
import {
  ACCEPTED_IMAGE_TYPES,
  LOW_RESOLUTION_MESSAGE,
  getCurrentDeviceLocation,
  uploadProgressLabel,
  useImageUpload,
} from '@/components/uploads/use-image-upload'
import type { CaptureMetadataInput } from '@/app/types'

/** Upload photos straight into the annotation queue. */
export function AnnotationUploadPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const router = useRouter()
  const { data: inspections = [], isLoading } = useInspections()
  const { staged, addFiles, removeFile, clear, upload, uploading, progress } = useImageUpload()
  const [inspectionId, setInspectionId] = useState('')
  const [capture, setCapture] = useState<CaptureMetadataInput>(DEFAULT_CAPTURE)
  const [useLocation, setUseLocation] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [messages, setMessages] = useState<string[]>([])
  const galleryRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)

  const handleFiles = (files: FileList | null) => {
    addFiles(files)
    setError(null)
    setMessages([])
  }

  const handleUpload = async () => {
    if (!inspectionId) {
      setError('Choose an inspection first.')
      return
    }
    if (staged.length === 0) {
      setError('Choose at least one photo.')
      return
    }
    setError(null)
    setMessages([])
    const deviceLocation = useLocation ? await getCurrentDeviceLocation() : null
    const outcome = await upload({ inspectionId, capture, deviceLocation })

    const notes: string[] = []
    if (outcome.uploaded.length) {
      notes.push(`${outcome.uploaded.length} photo${outcome.uploaded.length === 1 ? '' : 's'} saved.`)
    }
    if (outcome.uploaded.some((image) => !image.training_eligible)) notes.push(LOW_RESOLUTION_MESSAGE)
    if (useLocation && !deviceLocation) notes.push('Your location was not available, so the photos were saved without it.')
    setMessages(notes)
    if (outcome.failed.length) {
      setError(`Upload failed for ${outcome.failed.map((item) => item.name).join(', ')}. ${outcome.failed[0].message}`)
    }
    if (outcome.uploaded.length) router.refresh()
  }

  return (
    <section id={id} aria-labelledby={`${id}-title`} className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={`${id}-title`} className="text-sm font-semibold text-slate-900">Upload pictures</h2>
          <p className="mt-1 text-xs text-slate-600">
            Photos are saved as inspection evidence. Photos of at least 1.5 MP appear in the queue for annotation.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={uploading}
          className="min-h-[44px] rounded-md px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
        >
          Close
        </button>
      </div>

      <label className="block text-xs font-semibold text-slate-700">
        Inspection
        <select
          required
          value={inspectionId}
          onChange={(event) => setInspectionId(event.target.value)}
          disabled={uploading}
          className="mt-1.5 block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-medium"
        >
          <option value="">{isLoading ? 'Loading inspections...' : inspections.length ? 'Choose an inspection' : 'No inspections available'}</option>
          {inspections.map((inspection) => (
            <option key={inspection.id} value={inspection.id}>
              {[inspection.location || inspection.building_name || 'Inspection', inspection.inspection_date].filter(Boolean).join(' · ')}
            </option>
          ))}
        </select>
      </label>

      <CaptureFields value={capture} onChange={setCapture} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => galleryRef.current?.click()}
          disabled={uploading}
          className="flex min-h-[64px] items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
        >
          <FolderOpen className="h-5 w-5" aria-hidden="true" />
          Choose from gallery or files
        </button>
        {/* No capture attribute, so tablets offer Photos and Files. */}
        <input
          ref={galleryRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          multiple
          className="hidden"
          aria-label="Choose photos from gallery or files"
          onChange={(event) => { handleFiles(event.target.files); event.target.value = '' }}
        />
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          disabled={uploading}
          className="flex min-h-[64px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-primary hover:bg-primary/5 disabled:opacity-50"
        >
          <Camera className="h-5 w-5" aria-hidden="true" />
          Take photo
        </button>
        <input
          ref={cameraRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          capture="environment"
          className="hidden"
          aria-label="Take a photo"
          onChange={(event) => { handleFiles(event.target.files); event.target.value = '' }}
        />
      </div>

      {staged.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-700">
            {staged.length} photo{staged.length === 1 ? '' : 's'} ready to upload
          </p>
          <StagedThumbnails staged={staged} onRemove={removeFile} disabled={uploading} />
        </div>
      )}

      <label className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-slate-700">
        <input type="checkbox" checked={useLocation} onChange={(event) => setUseLocation(event.target.checked)} className="h-4 w-4" />
        Use my current location for these photos (recorded as the upload location, used only when a photo has no GPS)
      </label>

      {error && <p role="alert" className="rounded-md border border-red-100 bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}
      {messages.length > 0 && (
        <div role="status" className="space-y-1 rounded-md border border-emerald-100 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {messages.map((message) => <p key={message}>{message}</p>)}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleUpload}
          disabled={uploading || staged.length === 0}
          className="min-h-[44px] rounded-md bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {uploading ? uploadProgressLabel(progress) : `Upload ${staged.length || ''} photo${staged.length === 1 ? '' : 's'}`.replace('  ', ' ')}
        </button>
        {staged.length > 0 && (
          <button
            type="button"
            onClick={clear}
            disabled={uploading}
            className="min-h-[44px] rounded-md border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Clear
          </button>
        )}
      </div>
    </section>
  )
}
