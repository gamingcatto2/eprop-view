import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { highlightItem, highlightRanges, mergeRanges, splitByRanges } from './search/highlight'

describe('search highlight', () => {
  test('ranges in the title and in each breadcrumb segment separately', () => {
    const result = highlightItem('Baseline condition survey', ['Northgate Riverside Complex', 'Riverside Block A'], ['river', 'survey'])
    assert.deepEqual(result.title, [[19, 25]])
    assert.deepEqual(result.breadcrumb, [[[10, 15]], [[0, 5]]])
  })

  test('overlapping and adjacent ranges merge', () => {
    assert.deepEqual(mergeRanges([[4, 8], [0, 3], [2, 5], [8, 10], [12, 13]]), [[0, 10], [12, 13]])
    assert.deepEqual(highlightRanges('riverside', ['river', 'verside']), [[0, 9]])
  })

  test('ranges map back to the original string after normalisation', () => {
    const text = 'Façade review – Ñiño Hall'
    const ranges = highlightRanges(text, ['facade', 'nino'])
    assert.deepEqual(ranges.map(([start, end]) => text.slice(start, end)), ['Façade', 'Ñiño'])

    // Decomposed input (e + combining acute) keeps whole characters together.
    const decomposed = 'Café block'
    const [range] = highlightRanges(decomposed, ['cafe'])
    assert.equal(decomposed.slice(range[0], range[1]), 'Cafe')
  })

  test('finds every occurrence and ignores empty terms', () => {
    assert.deepEqual(highlightRanges('A-1 and A-2', ['a', '']), [[0, 1], [4, 5], [8, 9]])
    assert.deepEqual(highlightRanges('', ['a']), [])
  })

  test('splitByRanges returns plain and matched parts in order', () => {
    assert.deepEqual(splitByRanges('Riverside Block', [[0, 5]]), [
      { text: 'River', match: true },
      { text: 'side Block', match: false },
    ])
  })
})
