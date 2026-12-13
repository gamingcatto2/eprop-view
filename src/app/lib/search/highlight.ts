import type { HighlightRange } from './types'

interface NormalizedText {
  text: string
  /** For each normalised character, the [start, end) of its source character. */
  sources: HighlightRange[]
}

/** Normalises like `normalize()` while remembering where each character came from. */
function normalizeWithMap(original: string): NormalizedText {
  let text = ''
  const sources: HighlightRange[] = []
  let index = 0
  for (const char of original) {
    const start = index
    index += char.length
    const folded = char.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    for (const unit of folded) {
      text += unit
      for (let k = 0; k < unit.length; k++) sources.push([start, index])
    }
  }
  return { text, sources }
}

/** Sorts and merges overlapping or adjacent ranges. */
export function mergeRanges(ranges: HighlightRange[]): HighlightRange[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: HighlightRange[] = []
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

/**
 * Ranges in `text` that match the query terms, as [start, end) indices into
 * the original string. Matching runs on the normalised text, so "Façade"
 * highlights for "facade". Fuzzy matches are not highlighted.
 */
export function highlightRanges(text: string, terms: readonly string[]): HighlightRange[] {
  if (!text || terms.length === 0) return []
  const normalized = normalizeWithMap(text)
  const ranges: HighlightRange[] = []
  for (const term of terms) {
    if (!term) continue
    let from = 0
    while (from <= normalized.text.length - term.length) {
      const at = normalized.text.indexOf(term, from)
      if (at === -1) break
      ranges.push([normalized.sources[at][0], normalized.sources[at + term.length - 1][1]])
      from = at + term.length
    }
  }
  return mergeRanges(ranges)
}

/** Title and per-segment breadcrumb ranges for one result row. */
export function highlightItem(
  title: string,
  breadcrumb: readonly string[],
  terms: readonly string[],
): { title: HighlightRange[]; breadcrumb: HighlightRange[][] } {
  return {
    title: highlightRanges(title, terms),
    breadcrumb: breadcrumb.map((segment) => highlightRanges(segment, terms)),
  }
}

/** Splits text into plain and highlighted parts for rendering. */
export function splitByRanges(text: string, ranges: readonly HighlightRange[]): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = []
  let cursor = 0
  for (const [start, end] of ranges) {
    if (start > cursor) parts.push({ text: text.slice(cursor, start), match: false })
    parts.push({ text: text.slice(start, end), match: true })
    cursor = end
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false })
  return parts
}
