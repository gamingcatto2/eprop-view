'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  finalizeInspectionImageUpload,
  prepareInspectionImageUpload,
} from '@/app/actions/uploads'
import { createClient } from '@/app/lib/supabase/client'
import type { CaptureMetadataInput, InspectionImage } from '@/app/types'

export const ACCEPTED_IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/heic,image/heif'

export interface StagedFile {
  id: string
  file: File
  /** Object URL for the thumbnail; null for formats the browser cannot preview (HEIC). */
  previewUrl: string | null
}

export interface DeviceLocation {
  latitude: number
  longitude: number
  accuracyM: number | null
  capturedAt: string
}

export interface UploadOutcome {
  uploaded: InspectionImage[]
  failed: { name: string; message: string }[]
}

const PREVIEWABLE = /^image\/(jpeg|png|webp|gif)$/

/** One position fix for "Use my current location". Resolves null when unavailable. */
export function getCurrentDeviceLocation(timeoutMs = 15_000): Promise<DeviceLocation | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null)
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyM: Number.isFinite(position.coords.accuracy) ? Math.min(position.coords.accuracy, 10_000) : null,
        capturedAt: new Date(position.timestamp || Date.now()).toISOString(),
      }),
      () => resolve(null),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: timeoutMs }
    )
  })
}

/**
 * Shared three-step upload: the server issues a signed URL, the browser sends
 * the bytes straight to storage, then the server verifies and records them.
 */
export function useImageUpload() {
  const [staged, setStaged] = useState<StagedFile[]>([])
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const stagedRef = useRef(staged)
  stagedRef.current = staged

  useEffect(() => () => {
    for (const item of stagedRef.current) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
  }, [])

  const addFiles = useCallback((files: FileList | File[] | null) => {
    if (!files) return
    const next = Array.from(files).map((file) => ({
      id: crypto.randomUUID(),
      file,
      previewUrl: PREVIEWABLE.test(file.type) ? URL.createObjectURL(file) : null,
    }))
    setStaged((current) => [...current, ...next])
  }, [])

  const removeFile = useCallback((id: string) => {
    setStaged((current) => {
      const target = current.find((item) => item.id === id)
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl)
      return current.filter((item) => item.id !== id)
    })
  }, [])

  const clear = useCallback(() => {
    setStaged((current) => {
      for (const item of current) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      return []
    })
  }, [])

  const upload = useCallback(async (params: {
    inspectionId: string
    capture: CaptureMetadataInput
    deviceLocation?: DeviceLocation | null
  }): Promise<UploadOutcome> => {
    const items = stagedRef.current
    const outcome: UploadOutcome = { uploaded: [], failed: [] }
    if (!params.inspectionId || items.length === 0) return outcome

    setUploading(true)
    setProgress({ done: 0, total: items.length })
    const supabase = createClient()
    const succeeded = new Set<string>()

    try {
      for (const [index, item] of items.entries()) {
        setProgress({ done: index, total: items.length })
        try {
          const { storagePath, token } = await prepareInspectionImageUpload({
            inspectionId: params.inspectionId,
            fileName: item.file.name.slice(0, 200) || 'photo.jpg',
            mimeType: item.file.type,
            size: item.file.size,
          })
          const { error: uploadError } = await supabase.storage
            .from('inspection-images')
            .uploadToSignedUrl(storagePath, token, item.file)
          if (uploadError) throw new Error('The file could not be sent to storage.')
          const image = await finalizeInspectionImageUpload({
            inspectionId: params.inspectionId,
            storagePath,
            caption: item.file.name.slice(0, 200),
            capture: params.capture,
            ...(params.deviceLocation ? { deviceLocation: params.deviceLocation } : {}),
          })
          outcome.uploaded.push(image)
          succeeded.add(item.id)
        } catch (error) {
          outcome.failed.push({
            name: item.file.name,
            message: error instanceof Error && error.message ? error.message : 'Upload failed. Try again.',
          })
        }
      }
    } finally {
      setProgress({ done: items.length, total: items.length })
      // Keep failed files staged so they can be retried.
      setStaged((current) => current.filter((item) => {
        if (!succeeded.has(item.id)) return true
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
        return false
      }))
      setUploading(false)
    }
    return outcome
  }, [])

  return { staged, addFiles, removeFile, clear, upload, uploading, progress }
}

/** "Uploading 2 of 5" while running. */
export function uploadProgressLabel(progress: { done: number; total: number } | null): string {
  if (!progress) return 'Uploading'
  return `Uploading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
}

export const LOW_RESOLUTION_MESSAGE =
  'Saved as evidence. It is below 1.5 MP, so it is hidden from annotation. Turn on Show low-resolution images to see it.'
