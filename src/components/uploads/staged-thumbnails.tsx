'use client'

import { ImageIcon, X } from 'lucide-react'
import type { StagedFile } from './use-image-upload'

export function StagedThumbnails({
  staged,
  onRemove,
  disabled,
}: {
  staged: StagedFile[]
  onRemove: (id: string) => void
  disabled?: boolean
}) {
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Photos ready to upload">
      {staged.map((item) => (
        <li key={item.id} className="relative overflow-hidden rounded-md border border-slate-200 bg-slate-50">
          {item.previewUrl ? (
            // Local object URL preview; next/image cannot optimise blob: URLs.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.previewUrl} alt={item.file.name} className="aspect-square w-full object-cover" />
          ) : (
            <div className="flex aspect-square w-full flex-col items-center justify-center gap-1 p-2 text-center">
              <ImageIcon className="h-5 w-5 text-slate-500" aria-hidden="true" />
              <span className="line-clamp-2 break-all text-xs text-slate-600">{item.file.name}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            disabled={disabled}
            aria-label={`Remove ${item.file.name}`}
            className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-md bg-white/90 text-slate-700 hover:bg-white disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}
