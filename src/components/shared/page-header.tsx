import type { ReactNode } from 'react'

/**
 * Page sub-header.
 *
 * The top application bar renders the route's primary title, so `title` here is
 * optional and reserved for detail routes (such as an individual image or report).
 */
export function PageHeader({
  title,
  description,
  actions,
  meta,
}: {
  title?: string
  description?: string
  actions?: ReactNode
  meta?: ReactNode
}) {
  return (
    <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {title && (
          <h2 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
            {title}
          </h2>
        )}
        {description && (
          <p className={`${title ? 'mt-1' : ''} max-w-prose text-sm text-slate-600`}>
            {description}
          </p>
        )}
        {meta && <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
