'use client'

import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'

const WAIT_MS = 6000
const RING = ['outline', 'outline-2', 'outline-offset-2', 'outline-ring']

/**
 * Handles `?focus=<id>[,<fallback-id>…]`, the deep links the global search uses
 * for actions and records that live inside a page (an export button, a
 * maintenance task). It waits for the first id that appears, scrolls it into
 * view, moves focus to it and shows a brief ring. It never clicks: actions
 * only take the user to the control, they do not run it.
 */
export function FocusTarget() {
  const searchParams = useSearchParams()
  const focus = searchParams.get('focus')

  useEffect(() => {
    if (!focus) return
    const ids = focus.split(',').map((id) => id.trim()).filter((id) => /^[a-z0-9-]{1,80}$/i.test(id)).slice(0, 3)
    if (ids.length === 0) return

    let done = false
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const apply = (element: HTMLElement) => {
      done = true
      observer.disconnect()
      window.clearTimeout(fallbackTimer)
      element.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
      if (!element.matches('a, button, input, select, textarea, [tabindex]')) element.setAttribute('tabindex', '-1')
      element.focus({ preventScroll: true })
      element.classList.add(...RING)
      window.setTimeout(() => element.classList.remove(...RING), 2000)
      // Drop the parameter so a reload or back step does not refocus.
      const url = new URL(window.location.href)
      url.searchParams.delete('focus')
      window.history.replaceState(window.history.state, '', url)
    }

    const find = () => {
      if (done) return
      // The exact record first; a later id is the panel to fall back to.
      const exact = document.getElementById(ids[0])
      if (exact) return apply(exact)
    }

    const observer = new MutationObserver(find)
    observer.observe(document.body, { childList: true, subtree: true })
    const fallbackTimer = window.setTimeout(() => {
      if (done) return
      observer.disconnect()
      const fallback = ids.slice(1).map((id) => document.getElementById(id)).find(Boolean)
      if (fallback) apply(fallback)
    }, WAIT_MS)
    find()

    return () => {
      done = true
      observer.disconnect()
      window.clearTimeout(fallbackTimer)
    }
  }, [focus])

  return null
}
