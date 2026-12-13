import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { detectCode, detectScopePrefix, fallbackTerms, normalize, parseQuery, serverTerms, shouldQueryServer, tokenize } from './search/parse'

describe('search parse: scope prefixes', () => {
  test('recognises short and long prefixes and removes them', () => {
    assert.deepEqual(detectScopePrefix('r: riverside'), { scope: ['report'], label: 'Reports', rest: 'riverside' })
    assert.deepEqual(detectScopePrefix('project:north'), { scope: ['project'], label: 'Projects', rest: 'north' })
    assert.deepEqual(detectScopePrefix('B: block a')?.scope, ['building', 'floor', 'element'])
    assert.deepEqual(detectScopePrefix('>new'), { scope: ['action'], label: 'Actions', rest: 'new' })
    assert.deepEqual(detectScopePrefix('go: settings')?.scope, ['page', 'setting'])
    assert.equal(detectScopePrefix('m:')?.label, 'Maintenance')
    assert.equal(detectScopePrefix('i: ')?.rest, '')
  })

  test('does not treat words as prefixes', () => {
    assert.equal(detectScopePrefix('riverside'), null)
    assert.equal(detectScopePrefix('progress'), null)
  })

  test('a chip scope is carried into the parsed query', () => {
    const parsed = parseQuery('riverside', ['report'], 'Reports')
    assert.deepEqual(parsed.scope, ['report'])
    assert.equal(parsed.scopeLabel, 'Reports')
  })
})

describe('search parse: facets', () => {
  test('a name plus a type word splits into a term and a facet', () => {
    const parsed = parseQuery('marikina reports')
    assert.deepEqual(parsed.terms, ['marikina'])
    assert.deepEqual(parsed.typeFacets, ['report'])
    assert.deepEqual(parsed.pageFacets, ['reports'])
    assert.equal(parsed.allFacet, false)
  })

  test('multi-word facets are matched before single words', () => {
    const review = parseQuery('riverside in review')
    assert.deepEqual(review.terms, ['riverside'])
    assert.deepEqual(review.stateFacets, ['in_review'])
    assert.equal(review.facets[0].word, 'in review')

    const hazard = parseQuery('hazard map')
    assert.deepEqual(hazard.pageFacets, ['environmental'])
    assert.equal(hazard.facets.length, 1)
    assert.equal(hazard.facets[0].word, 'hazard map')

    assert.deepEqual(parseQuery('on hold').stateFacets, ['on_hold'])
    assert.deepEqual(parseQuery('follow-up').stateFacets, ['requires_followup'])
  })

  test('an all-facet query falls back to using the words as name terms', () => {
    const parsed = parseQuery('reports')
    assert.equal(parsed.allFacet, true)
    assert.deepEqual(parsed.terms, ['reports'])
    assert.deepEqual(serverTerms(parsed), [])

    const critical = parseQuery('critical inspections')
    assert.equal(critical.allFacet, true)
    assert.deepEqual(critical.stateFacets, ['critical'])
    assert.deepEqual(critical.typeFacets, ['inspection'])
    assert.equal(shouldQueryServer(critical), true)
  })
})

describe('search parse: record codes', () => {
  test('detects the real report ID formats', () => {
    assert.equal(detectCode('RPT-001'), 'rpt-001')
    assert.equal(detectCode('rpt001'), 'rpt001')
    assert.equal(detectCode('RPT-2026-DEMO-01'), 'rpt-2026-demo-01')
    assert.equal(detectCode('RPT-2026-0142'), 'rpt-2026-0142')
    assert.equal(detectCode('0142'), '0142')
    assert.equal(detectCode('42'), null)
    assert.equal(detectCode('riverside'), null)
  })

  test('a full code stays one term and is sent to the server', () => {
    const parsed = parseQuery('RPT-2026-DEMO-01')
    assert.deepEqual(parsed.terms, ['rpt-2026-demo-01'])
    assert.equal(parsed.code, 'rpt-2026-demo-01')
    assert.equal(shouldQueryServer(parsed), true)
  })

  test('bare digits are both a code suffix and a term', () => {
    const parsed = parseQuery('0142')
    assert.equal(parsed.code, '0142')
    assert.deepEqual(parsed.terms, ['0142'])
  })
})

describe('search parse: normalisation', () => {
  test('lower-cases, strips diacritics and splits on punctuation', () => {
    assert.equal(normalize('Façade Ñino'), 'facade nino')
    assert.deepEqual(tokenize('  Block-A, Floor 2/Column C1 '), ['block', 'a', 'floor', '2', 'column', 'c1'])
    assert.deepEqual(parseQuery('Pañgasinan—Hall').terms, ['pangasinan', 'hall'])
  })

  test('one character never reaches the server; two do', () => {
    assert.equal(shouldQueryServer(parseQuery('r')), false)
    assert.equal(shouldQueryServer(parseQuery('ri')), true)
    assert.equal(shouldQueryServer(parseQuery('ri', ['page', 'setting'])), false)
    assert.equal(shouldQueryServer(parseQuery('new', ['action'])), false)
  })
})

describe('search parse: record search fallback', () => {
  test('drops page words when the full query matched nothing ("antipolo map")', () => {
    assert.deepEqual(fallbackTerms(serverTerms(parseQuery('Antipolo map'))), ['antipolo'])
    assert.deepEqual(fallbackTerms(['antipolo', 'photos', 'scan']), ['antipolo'])
  })

  test('no retry with one term, no page words, or only page words', () => {
    assert.equal(fallbackTerms(['antipolo']), null)
    assert.equal(fallbackTerms(['antipolo', 'hillside']), null)
    assert.equal(fallbackTerms(['map', 'photos']), null)
    assert.equal(fallbackTerms([]), null)
  })
})
