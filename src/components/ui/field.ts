/**
 * Shared form-control classes.
 *
 * Focus is left to the global `:focus-visible` outline in globals.css (2px
 * primary, 2px offset, at least 3:1 against every surface). Never add
 * `` here: it beats the base layer and hides the indicator.
 */

export const labelClass = 'block text-xs font-medium text-slate-700 mb-1.5'

export const hintClass = 'mt-1.5 text-xs text-slate-600 leading-relaxed'

export const fieldClass =
  'w-full rounded-md border border-input bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 transition-colors focus:border-primary min-h-10 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 aria-invalid:border-severity-critical'

export const selectClass = fieldClass

export const textareaClass = `${fieldClass} min-h-24 resize-y`

/** Inline select used inside a labelled toolbar chip (e.g. "Project ▾"). */
export const toolbarSelectClass =
  'h-8 max-w-[220px] truncate rounded-sm bg-transparent pr-7 text-sm font-semibold text-slate-900'
