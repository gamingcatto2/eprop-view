'use client'

import { useId, useRef, type ComponentType, type KeyboardEvent } from 'react'
import { cn } from '@/lib/utils'

export type TabItem<K extends string> = {
  key: K
  label: string
  icon?: ComponentType<{ className?: string }>
  count?: number
}

/**
 * WAI-ARIA tabs (automatic activation). Arrow keys move between tabs,
 * Home/End jump to the ends, and only the selected tab is in the tab order.
 * Pair each panel with `tabPanelProps(baseId, key)`.
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
  idBase,
  className,
}: {
  items: TabItem<K>[]
  value: K
  onChange: (key: K) => void
  label: string
  idBase?: string
  className?: string
}) {
  const fallbackId = useId()
  const base = idBase ?? fallbackId
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = items.findIndex((item) => item.key === value)
    let next = -1
    if (event.key === 'ArrowRight') next = (current + 1) % items.length
    else if (event.key === 'ArrowLeft') next = (current - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next < 0) return
    event.preventDefault()
    onChange(items[next].key)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn('flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200', className)}
    >
      {items.map((item, index) => {
        const selected = item.key === value
        const Icon = item.icon
        return (
          <button
            key={item.key}
            ref={(node) => {
              refs.current[index] = node
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${item.key}`}
            aria-selected={selected}
            aria-controls={`${base}-panel-${item.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.key)}
            className={cn(
              '-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 min-h-11 text-sm transition-colors focus-visible:outline-offset-[-2px]',
              selected
                ? 'border-primary font-semibold text-primary-strong'
                : 'border-transparent font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900'
            )}
          >
            {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
            <span>{item.label}</span>
            {item.count != null && <span className="tabular-nums text-slate-600">({item.count})</span>}
          </button>
        )
      })}
    </div>
  )
}

export function tabPanelProps(base: string, key: string) {
  return {
    role: 'tabpanel' as const,
    id: `${base}-panel-${key}`,
    'aria-labelledby': `${base}-tab-${key}`,
    tabIndex: 0,
  }
}
