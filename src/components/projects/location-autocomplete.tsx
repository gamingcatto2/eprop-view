'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  MIN_QUERY_LENGTH,
  buildRetrieveUrl,
  buildSuggestUrl,
  newSessionToken,
  parseSuggestions,
  retrieveToCoordinates,
  suggestionLabel,
  type MapboxSuggestion,
} from '@/app/lib/geo/mapbox-search'

interface LocationAutocompleteProps {
  id: string
  value: string
  onChange: (value: string) => void
  /** Called after the user picks a place and its coordinates are known. */
  onSelect: (place: { label: string; latitude: string; longitude: string }) => void
  /** Current pin, used to bias suggestions. [lng, lat] */
  proximity?: [number, number] | null
  accessToken: string
  placeholder?: string
}

type Status = 'idle' | 'searching' | 'ready' | 'empty' | 'error'

const DEBOUNCE_MS = 250

/**
 * Address and place suggestions (Mapbox Search Box), ARIA 1.2 combobox.
 * Free text stays valid: a suggestion only helps fill the field and the pin.
 */
export function LocationAutocomplete({
  id,
  value,
  onChange,
  onSelect,
  proximity,
  accessToken,
  placeholder,
}: LocationAutocompleteProps) {
  const listboxId = useId()
  const [suggestions, setSuggestions] = useState<MapboxSuggestion[]>([])
  const [status, setStatus] = useState<Status>('idle')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const sessionRef = useRef<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const timerRef = useRef<number | null>(null)
  const skipNextSearch = useRef(false)

  const cancelPending = useCallback(() => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current)
    timerRef.current = null
    abortRef.current?.abort()
    abortRef.current = null
  }, [])

  useEffect(() => cancelPending, [cancelPending])

  const search = useCallback((query: string) => {
    cancelPending()
    if (query.trim().length < MIN_QUERY_LENGTH) {
      setSuggestions([])
      setStatus('idle')
      setOpen(false)
      return
    }
    setStatus('searching')
    setOpen(true)
    timerRef.current = window.setTimeout(async () => {
      const controller = new AbortController()
      abortRef.current = controller
      sessionRef.current ??= newSessionToken()
      try {
        const response = await fetch(buildSuggestUrl({ query, accessToken, sessionToken: sessionRef.current, proximity }), { signal: controller.signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const list = parseSuggestions(await response.json())
        if (controller.signal.aborted) return
        setSuggestions(list)
        setActiveIndex(-1)
        setStatus(list.length ? 'ready' : 'empty')
      } catch (error) {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return
        setSuggestions([])
        setStatus('error')
      }
    }, DEBOUNCE_MS)
  }, [accessToken, cancelPending, proximity])

  const choose = useCallback(async (suggestion: MapboxSuggestion) => {
    const label = suggestionLabel(suggestion)
    skipNextSearch.current = true
    onChange(label)
    setOpen(false)
    setActiveIndex(-1)
    cancelPending()
    const sessionToken = sessionRef.current ?? newSessionToken()
    // The retrieve call ends the billing session; the next search starts a new one.
    sessionRef.current = newSessionToken()
    try {
      const response = await fetch(buildRetrieveUrl({ mapboxId: suggestion.mapbox_id, accessToken, sessionToken }))
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const coordinates = retrieveToCoordinates(await response.json())
      if (coordinates) onSelect({ label, ...coordinates })
      else setStatus('error')
    } catch {
      setStatus('error')
    }
  }, [accessToken, cancelPending, onChange, onSelect])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      if (!suggestions.length) return
      event.preventDefault()
      setOpen(true)
      setActiveIndex((index) => (index + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp') {
      if (!suggestions.length) return
      event.preventDefault()
      setOpen(true)
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1))
    } else if (event.key === 'Enter') {
      if (open && activeIndex >= 0 && suggestions[activeIndex]) {
        event.preventDefault()
        void choose(suggestions[activeIndex])
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        setOpen(false)
        setActiveIndex(-1)
      }
    }
  }

  const expanded = open && status !== 'idle'
  const optionId = (index: number) => `${listboxId}-option-${index}`

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listboxId}
        aria-activedescendant={expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onFocus={() => { sessionRef.current ??= newSessionToken() }}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(event) => {
          onChange(event.target.value)
          if (skipNextSearch.current) { skipNextSearch.current = false; return }
          search(event.target.value)
        }}
        onKeyDown={handleKeyDown}
        className="w-full rounded-lg border border-input px-3.5 py-2.5 text-sm focus:border-primary"
      />
      <div
        hidden={!expanded}
        className="absolute left-0 right-0 top-full z-30 mt-1 rounded-lg border border-slate-200 bg-white"
      >
        <ul id={listboxId} role="listbox" aria-label="Suggested places" className="max-h-72 overflow-y-auto py-1">
          {status === 'ready' && suggestions.map((suggestion, index) => (
            <li
              key={suggestion.mapbox_id}
              id={optionId(index)}
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void choose(suggestion)}
              onMouseEnter={() => setActiveIndex(index)}
              className={`flex min-h-[44px] cursor-pointer flex-col justify-center px-3.5 py-2 ${index === activeIndex ? 'bg-primary/10' : 'hover:bg-slate-50'}`}
            >
              <span className="text-sm font-semibold text-slate-900">{suggestion.name}</span>
              {suggestion.place_formatted && (
                <span className="text-xs font-medium text-slate-600">{suggestion.place_formatted}</span>
              )}
            </li>
          ))}
        </ul>
        {status === 'searching' && <p role="status" className="px-3.5 py-2.5 text-xs font-medium text-slate-600">Searching...</p>}
        {status === 'empty' && (
          <p role="status" className="px-3.5 py-2.5 text-xs font-medium text-slate-600">
            No matching places. Type the address or drop the pin on the map.
          </p>
        )}
        {status === 'error' && (
          <p role="status" className="px-3.5 py-2.5 text-xs font-medium text-slate-600">
            Place suggestions are unavailable. Type the address or drop the pin on the map.
          </p>
        )}
        <p className="border-t border-slate-100 px-3.5 py-1.5 text-xs text-slate-500">
          Search by{' '}
          <a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noreferrer" className="underline">© Mapbox</a>
          {' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">© OpenStreetMap</a>
        </p>
      </div>
    </div>
  )
}
