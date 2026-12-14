import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildRetrieveUrl,
  buildSuggestUrl,
  newSessionToken,
  parseSuggestions,
  retrieveToCoordinates,
  suggestionLabel,
} from './geo/mapbox-search'

test('suggest URL is limited to the Philippines with the agreed parameters', () => {
  const url = new URL(buildSuggestUrl({ query: '  Rise Tower ', accessToken: 'pk.test', sessionToken: 'session-1' }))
  assert.equal(url.origin + url.pathname, 'https://api.mapbox.com/search/searchbox/v1/suggest')
  assert.equal(url.searchParams.get('q'), 'Rise Tower')
  assert.equal(url.searchParams.get('access_token'), 'pk.test')
  assert.equal(url.searchParams.get('session_token'), 'session-1')
  assert.equal(url.searchParams.get('language'), 'en')
  assert.equal(url.searchParams.get('country'), 'ph')
  assert.equal(url.searchParams.get('limit'), '6')
  assert.equal(url.searchParams.get('types'), 'poi,address,street,neighborhood,locality,place')
  assert.equal(url.searchParams.get('proximity'), '121.0484,14.6507')
})

test('suggest URL uses a valid map centre and ignores an invalid one', () => {
  const centred = new URL(buildSuggestUrl({ query: 'abc', accessToken: 'pk', sessionToken: 's', proximity: [120.98, 14.6] }))
  assert.equal(centred.searchParams.get('proximity'), '120.98,14.6')
  const invalid = new URL(buildSuggestUrl({ query: 'abc', accessToken: 'pk', sessionToken: 's', proximity: [500, 14] }))
  assert.equal(invalid.searchParams.get('proximity'), '121.0484,14.6507')
})

test('retrieve URL encodes the id and carries the same session', () => {
  const url = new URL(buildRetrieveUrl({ mapboxId: 'dXJuOm1ieHBvaTo/abc', accessToken: 'pk.test', sessionToken: 'session-1' }))
  assert.equal(url.pathname, '/search/searchbox/v1/retrieve/dXJuOm1ieHBvaTo%2Fabc')
  assert.equal(url.searchParams.get('session_token'), 'session-1')
  assert.equal(url.searchParams.get('access_token'), 'pk.test')
})

test('session tokens are UUID v4 and unique', () => {
  const a = newSessionToken()
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.notEqual(a, newSessionToken())
})

test('suggestions are validated and labelled as name plus place', () => {
  const list = parseSuggestions({ suggestions: [
    { name: 'OLFU Rise Tower', mapbox_id: 'poi.1', place_formatted: 'Quezon City, Metro Manila, Philippines', feature_type: 'poi' },
    { name: '', mapbox_id: 'broken' },
    { name: 'No id' },
    { name: 'Quezon City', mapbox_id: 'place.2', place_formatted: 'Quezon City, Metro Manila, Philippines' },
  ] })
  assert.equal(list.length, 2)
  assert.equal(suggestionLabel(list[0]), 'OLFU Rise Tower, Quezon City, Metro Manila, Philippines')
  // A place whose formatted line already starts with its name is not repeated.
  assert.equal(suggestionLabel(list[1]), 'Quezon City, Metro Manila, Philippines')
  assert.equal(suggestionLabel({ name: 'Rise Tower' }), 'Rise Tower')
  assert.deepEqual(parseSuggestions(null), [])
  assert.deepEqual(parseSuggestions({ suggestions: 'x' }), [])
})

test('retrieve reads [lng, lat] into 6-decimal latitude and longitude', () => {
  const coordinates = retrieveToCoordinates({ type: 'FeatureCollection', features: [{ geometry: { type: 'Point', coordinates: [121.04838123, 14.65071987] } }] })
  assert.deepEqual(coordinates, { latitude: '14.650720', longitude: '121.048381' })
  assert.equal(retrieveToCoordinates({ features: [] }), null)
  assert.equal(retrieveToCoordinates({ features: [{ geometry: { coordinates: [200, 14] } }] }), null)
  assert.equal(retrieveToCoordinates(undefined), null)
})
