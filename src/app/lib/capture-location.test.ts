import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import exifReader from 'exif-reader'
import {
  captureLocationSchema,
  dmsToDecimal,
  exifDateToIso,
  exifGpsToDecimal,
  formatCaptureLocation,
  toExifGpsIfd,
  toLocationColumns,
} from './capture/location'

test('degrees, minutes and seconds convert to signed decimals', () => {
  assert.ok(Math.abs((dmsToDecimal([14, 39, 2.556], 'N') ?? 0) - 14.65071) < 1e-5)
  assert.ok(Math.abs((dmsToDecimal([121, 2, 54.24], 'E') ?? 0) - 121.0484) < 1e-5)
  assert.ok((dmsToDecimal([33, 52, 4], 'S') ?? 0) < 0)
  assert.ok((dmsToDecimal([[70, 1], [30, 1], [0, 1]], 'W') ?? 0) === -70.5)
  assert.equal(dmsToDecimal(undefined, 'N'), null)
  assert.equal(dmsToDecimal([[1, 0]], 'N'), null)
})

test('EXIF GPS blocks become a position, and empty fixes are ignored', () => {
  const fix = exifGpsToDecimal({ GPSLatitude: [14, 39, 2.556], GPSLatitudeRef: 'N', GPSLongitude: [121, 2, 54.24], GPSLongitudeRef: 'E', GPSHPositioningError: 8 })
  assert.ok(fix)
  assert.equal(fix.accuracyM, 8)
  assert.equal(exifGpsToDecimal({ GPSLatitude: [0, 0, 0], GPSLatitudeRef: 'N', GPSLongitude: [0, 0, 0], GPSLongitudeRef: 'E' }), null)
  assert.equal(exifGpsToDecimal({ GPSLatitudeRef: 'N' }), null)
  assert.equal(exifGpsToDecimal(null), null)
})

test('EXIF capture times parse from Date objects and EXIF strings', () => {
  assert.equal(exifDateToIso('2026:12:10 09:15:30'), '2026-12-10T09:15:30.000Z')
  assert.equal(exifDateToIso(new Date('2026-12-10T09:15:30Z')), '2026-12-10T09:15:30.000Z')
  assert.equal(exifDateToIso('not a date'), null)
  assert.equal(exifDateToIso(42), null)
})

test('captured locations are validated for range, accuracy and time', () => {
  const now = Date.parse('2026-12-14T08:00:00Z')
  const schema = captureLocationSchema(now)
  const valid = { latitude: 14.65, longitude: 121.04, accuracyM: 12, capturedAt: '2026-12-14T07:59:00Z' }
  assert.equal(schema.safeParse(valid).success, true)
  for (const bad of [
    { ...valid, latitude: 91 },
    { ...valid, longitude: -181 },
    { ...valid, latitude: Number.NaN },
    { ...valid, accuracyM: -1 },
    { ...valid, accuracyM: 10_001 },
    { ...valid, capturedAt: '2026-12-13T07:00:00Z' },
    { ...valid, capturedAt: '2026-12-14T08:03:00Z' },
    { ...valid, extra: true },
  ]) assert.equal(schema.safeParse(bad).success, false, JSON.stringify(bad))
  assert.equal(schema.safeParse({ ...valid, capturedAt: '2026-12-14T08:01:30Z' }).success, true, 'two minutes of clock skew allowed')
})

test('locations format as decimal degrees with accuracy and source', () => {
  const columns = toLocationColumns({ latitude: 14.650712345, longitude: 121.04840001, accuracyM: 12.34 }, 'device_gps')
  assert.equal(formatCaptureLocation(columns), '14.65071, 121.04840 (±12 m, device GPS)')
  assert.equal(formatCaptureLocation({ capture_latitude: 14.5, capture_longitude: 121, capture_location_source: 'exif' }), '14.50000, 121.00000 (photo EXIF)')
  assert.equal(formatCaptureLocation({ capture_latitude: null, capture_longitude: 121 }), null)
  assert.equal(formatCaptureLocation({}), null)
})

test('sharp writes a GPS block that exif-reader reads back', async () => {
  const position = { latitude: -14.650712, longitude: 121.048401 }
  const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'gray' } })
    .jpeg().withExifMerge({ IFD3: toExifGpsIfd(position) }).toBuffer()
  const { exif } = await sharp(jpeg).metadata()
  assert.ok(exif)
  const fix = exifGpsToDecimal(exifReader(exif).GPSInfo as Parameters<typeof exifGpsToDecimal>[0])
  assert.ok(fix)
  assert.ok(Math.abs(fix.latitude - position.latitude) < 1e-5)
  assert.ok(Math.abs(fix.longitude - position.longitude) < 1e-5)
})

test('rounding near a whole minute never writes 60 seconds', () => {
  const ifd = toExifGpsIfd({ latitude: 14.9999999, longitude: 120.9999999 })
  assert.equal(ifd.GPSLatitude, '15/1 0/1 0/100')
  assert.equal(ifd.GPSLongitude, '121/1 0/1 0/100')
})
