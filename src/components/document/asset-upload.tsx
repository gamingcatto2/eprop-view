'use client'
import { FolderOpen, Camera } from 'lucide-react'

import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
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

interface AssetUploadProps {
  inspectionId: string
  onSuccess?: () => void
}

export function AssetUpload({ inspectionId, onSuccess }: AssetUploadProps) {
  const { staged, addFiles, removeFile, clear, upload, uploading, progress } = useImageUpload()
  const [error, setError] = useState<string | null>(null)
  const [messages, setMessages] = useState<string[]>([])
  const [capture, setCapture] = useState<CaptureMetadataInput>(DEFAULT_CAPTURE)
  const [useLocation, setUseLocation] = useState(false)
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)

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
    if (staged.length === 0) return
    setError(null)
    setMessages([])

    const deviceLocation = useLocation ? await getCurrentDeviceLocation() : null
    const outcome = await upload({ inspectionId, capture, deviceLocation })
    const notes: string[] = []
    if (outcome.uploaded.length) notes.push(`${outcome.uploaded.length} photo${outcome.uploaded.length === 1 ? '' : 's'} saved.`)
    if (outcome.uploaded.some((image) => !image.training_eligible)) notes.push(LOW_RESOLUTION_MESSAGE)
    if (useLocation && !deviceLocation) notes.push('Your location was not available, so the photos were saved without it.')
    setMessages(notes)
    if (outcome.failed.length) {
      setError(`Upload failed for ${outcome.failed.map((item) => item.name).join(', ')}. ${outcome.failed[0].message}`)
    }
    if (outcome.uploaded.length) {
      await queryClient.invalidateQueries({ queryKey: ['inspection-images', inspectionId] })
      onSuccess?.()
    }
  }

  return (
    <div className="bg-white p-5 sm:p-6 lg:p-8 rounded-lg border border-slate-200 space-y-5">
      <div className="border-b border-slate-200 pb-3">
        <h3 className="text-xs font-semibold text-slate-700">Upload photos</h3>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-lg p-4 bg-slate-50/70 hover:bg-slate-100/70 transition-colors min-h-[72px]"
        >
          <FolderOpen className="mb-1 h-6 w-6 text-slate-600" aria-hidden="true" />
          <span className="text-xs font-semibold text-slate-700">Choose photos</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          multiple
          className="hidden"
          onChange={(e) => { handleFiles(e.target.files); e.target.value = '' }}
        />

        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          className="flex flex-col items-center justify-center border-2 border-slate-200 rounded-lg p-4 bg-primary/[0.03] hover:bg-primary/[0.08] transition-colors min-h-[72px]"
        >
          <Camera className="mb-1 h-6 w-6 text-primary" aria-hidden="true" />
          <span className="text-xs font-semibold text-primary">Take photo</span>
        </button>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => { handleFiles(e.target.files); e.target.value = '' }}
        />
      </div>

      {staged.length > 0 && (
        <div className="space-y-3">
          <StagedThumbnails staged={staged} onRemove={removeFile} disabled={uploading} />
          <CaptureFields value={capture} onChange={setCapture} />
          <label className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={useLocation} onChange={(e) => setUseLocation(e.target.checked)} className="h-4 w-4" />
            Use my current location for these photos (recorded as the upload location)
          </label>
          <div className="flex items-center justify-between bg-primary/5 p-3 rounded-md border border-primary/10">
            <span className="text-xs font-semibold text-primary truncate flex-1 tabular-nums">
              {staged.length} photo{staged.length === 1 ? '' : 's'} ready to upload
            </span>
            <button type="button" onClick={clear} disabled={uploading} className="min-h-[44px] text-xs font-semibold text-slate-500 hover:text-red-600 transition-colors px-2">Clear</button>
          </div>
          <Button
            onClick={handleUpload}
            disabled={uploading}
            className="w-full min-h-[44px] py-3 text-xs font-semibold"
          >
            {uploading ? uploadProgressLabel(progress) : 'Upload photos'}
          </Button>
        </div>
      )}

      {error && <p role="alert" className="text-xs font-semibold text-red-600 bg-red-50 p-3 rounded-md border border-red-100">{error}</p>}
      {messages.length > 0 && (
        <div role="status" className="space-y-1 text-xs font-semibold text-emerald-700 bg-emerald-50 p-3 rounded-md border border-emerald-100">
          {messages.map((message) => <p key={message}>{message}</p>)}
        </div>
      )}
    </div>
  )
}
