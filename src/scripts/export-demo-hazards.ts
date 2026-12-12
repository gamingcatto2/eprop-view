/**
 * Writes the synthetic demo hazard layers to supabase/samples/ as GeoJSON, so
 * they can be uploaded to any project from Settings → Geohazard layers.
 *
 *   npm run export:demo-hazards
 */

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { demoHazardFeatureCollection } from '../app/lib/seed/demo-hazards'

const target = resolve(process.cwd(), 'supabase/samples/demo-hazards-marikina.geojson')
const collection = demoHazardFeatureCollection()
writeFileSync(target, `${JSON.stringify(collection)}\n`)
console.log(`Wrote ${collection.features.length} features to ${target}`)
