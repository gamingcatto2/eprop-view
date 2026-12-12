type Position = [number, number]

/** Even–odd ray cast. `ring` is a closed or open list of [x, y] positions. */
export function ringContains(ring: readonly (readonly number[])[], [px, py]: Position): boolean {
  let inside = false
  for (let k = 0, l = ring.length - 1; k < ring.length; l = k++) {
    const [xi, yi] = ring[k]
    const [xj, yj] = ring[l]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function polygonContains(polygon: readonly (readonly (readonly number[])[])[], point: Position): boolean {
  const [outer, ...holes] = polygon
  return !!outer && ringContains(outer, point) && !holes.some((hole) => ringContains(hole, point))
}

/** True when a Polygon / MultiPolygon covers the point. Other geometry types never do. */
export function geometryCoversPoint(geometry: { type: string; coordinates: unknown } | null | undefined, point: Position): boolean {
  if (!geometry || !Array.isArray(geometry.coordinates)) return false
  if (geometry.type === 'Polygon') return polygonContains(geometry.coordinates as number[][][], point)
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates as number[][][][]).some((polygon) => polygonContains(polygon, point))
  }
  return false
}
