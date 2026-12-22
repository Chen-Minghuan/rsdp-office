import type { FloorPlanAnalysisResponse } from '~/types/floorPlan'
import type { ZoneObject } from '~/types/office'

type RecognitionSource = Pick<FloorPlanAnalysisResponse, 'analysisId' | 'imageSha256' | 'sourceDrawingId' | 'unitResolution'>

function sourceOutlineKey(zone: ZoneObject): string | undefined {
  const ring = zone.sourcePolygon
  if (!ring || ring.length < 3 || !ring.every(point => point.every(Number.isFinite))) return undefined
  const points = ring.map(([x, y]) => `${x},${y}`)
  if (points[0] === points.at(-1)) points.pop()
  if (points.length < 3) return undefined
  const first = points.reduce((min, point, index) => point < points[min]! ? index : min, 0)
  const forward = [...points.slice(first), ...points.slice(0, first)]
  const reverse = [forward[0], ...forward.slice(1).reverse()]
  const key = forward.join(';')
  const reversed = reverse.join(';')
  return `${zone.sourceYAxis ?? 'down'}:${key < reversed ? key : reversed}`
}

function uniqueBy(zones: ZoneObject[], keyFor: (zone: ZoneObject) => string | undefined) {
  const matches = new Map<string, ZoneObject | null>()
  for (const zone of zones) {
    const key = keyFor(zone)
    if (key) matches.set(key, matches.has(key) ? null : zone)
  }
  return matches
}

/** 手动分区只能带入同一识别来源中 ID 或原始轮廓可唯一对应的空间。 */
export function preserveManualFunctionalZones(incoming: ZoneObject[], existing: ZoneObject[],
  source: RecognitionSource, previousSource: RecognitionSource | null | undefined): ZoneObject[] {
  const page = (value: RecognitionSource['unitResolution']) => (value as { pageNumber?: number } | null)?.pageNumber ?? 1
  const samePage = page(source.unitResolution) === page(previousSource?.unitResolution)
  const sameSource = existing.filter(zone => {
    if (!zone.sourceAnalysisId) return false
    if (zone.sourceAnalysisId === source.analysisId) {
      return !source.imageSha256 || !zone.sourceImageSha256 || source.imageSha256 === zone.sourceImageSha256
    }
    if (!samePage || !previousSource || zone.sourceAnalysisId !== previousSource.analysisId) return false
    const previousHash = zone.sourceImageSha256 || previousSource.imageSha256
    if (source.imageSha256 && previousHash) return source.imageSha256 === previousHash
    return !!source.sourceDrawingId && source.sourceDrawingId === previousSource.sourceDrawingId
  })
  const oldById = uniqueBy(sameSource.filter(zone => zone.sourceAnalysisId === source.analysisId), zone => zone.id)
  const newById = uniqueBy(incoming, zone => zone.id)
  const oldByOutline = uniqueBy(sameSource, sourceOutlineKey)
  const newByOutline = uniqueBy(incoming, sourceOutlineKey)

  const used = new Set<ZoneObject>()
  const matched = new Map<ZoneObject, ZoneObject>()
  for (const zone of incoming) {
    const previous = newById.get(zone.id) === zone ? oldById.get(zone.id) : null
    if (!previous) continue
    matched.set(zone, previous)
    used.add(previous)
  }

  return incoming.map(zone => {
    let previous = matched.get(zone)
    if (!previous) {
      const outline = sourceOutlineKey(zone)
      const candidate = outline && newByOutline.get(outline) === zone ? oldByOutline.get(outline) : null
      if (candidate && !used.has(candidate)) previous = candidate
    }
    if (!previous?.displayCategoryManual || !previous.displayCategory) return zone
    return {
      ...zone,
      displayCategory: previous.displayCategory,
      displayCategoryColor: previous.displayCategoryColor,
      displayCategoryGeneration: previous.displayCategoryGeneration,
      displayCategoryManual: true,
    }
  })
}
