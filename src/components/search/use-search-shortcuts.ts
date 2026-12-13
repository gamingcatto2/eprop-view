'use client'

import { useEffect, useRef } from 'react'

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    navigator.userAgent
  return /mac|iphone|ipad|ipod/i.test(platform)
}

/** Inputs, text areas, selects, contenteditable and role="textbox" own their keys. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true
  return !!target.closest('[contenteditable=""], [contenteditable="true"], [role="textbox"]')
}

function anotherDialogOpen(): boolean {
  return !!document.querySelector('[role="dialog"]:not([data-global-search]), [role="alertdialog"], dialog[open]')
}

/**
 * ⌘K on macOS and Ctrl K elsewhere toggle the palette from anywhere. "/" opens
 * it only outside editable elements and other dialogs (WCAG 2.1.4). Nothing
 * fires in the immersive WebXR camera view.
 */
export function useSearchShortcuts(options: {
  enabled: boolean
  open: boolean
  onToggle: () => void
  onOpen: () => void
}) {
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })

  useEffect(() => {
    if (!options.enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || document.documentElement.classList.contains('ar-immersive')) return
      const { open, onToggle, onOpen } = latest.current
      const mac = isMacPlatform()
      const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      // On macOS Ctrl K deletes to the end of the line, so it is left alone.
      if (modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onToggle()
        return
      }
      if (
        event.key === '/' &&
        !open &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.defaultPrevented &&
        !isEditableTarget(event.target) &&
        !anotherDialogOpen()
      ) {
        event.preventDefault()
        onOpen()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [options.enabled])
}
