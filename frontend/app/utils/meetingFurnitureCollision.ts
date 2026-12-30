import type { FurnitureObject } from '~/types/office'
import { rectOverlapsBlocker, rotatedFurnitureFootprint } from './layoutConstraints'
import { meetingRingTable } from './meetingRingTable'
import { convexPartsOverlap, footprintsOverlap, furnitureFootprintRings } from './furnitureFootprint'

type Point = [number, number]
type Footprint = Pick<FurnitureObject, 'x' | 'y' | 'w' | 'h' | 'rotation' | 'furnitureTemplateId' | 'moduleSnapshot' | 'mirrorX' | 'mirrorY' | 'wingWidthMm'>
const V_TABLE = 'table-meeting-video-v'
const ROUND_TABLES = ['table-meeting-round', 'table-meeting-round-two', 'table-conference-round', 'table-dining-round', 'coffee-round']

const glyphId = (item: Footprint) => item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''

function hasMeetingGeometry(id: string) {
  return id.startsWith('chair-meeting-') || id.startsWith('table-meeting-') || id.startsWith('table-conference-') || ROUND_TABLES.includes(id)
}

/** Convex parts used for furniture-to-furniture checks. Ring openings remain reserved. */
function parts(item: Footprint): Point[][] {
  const blocks = furnitureFootprintRings(item)
  if (blocks.length > 1) return blocks
  const { w, h } = item
  const id = glyphId(item)
  const ring = meetingRingTable(id, w, h)
  let local: Point[][]
  if (ring || ROUND_TABLES.includes(id)) {
    const rx = ring?.radiusX ?? w / 2, ry = ring?.radiusY ?? h / 2
    const run = ring?.straightRun ?? 0
    // Intersect consecutive tangents at 7.5° intervals to enclose each curve.
    const tangent = (index: number, offset: number): Point => {
      const angle = (index + 0.5) * Math.PI / 24, scale = 1 / Math.cos(Math.PI / 48)
      return [rx + offset + rx * Math.cos(angle) * scale, ry + ry * Math.sin(angle) * scale]
    }
    local = [run ? [
      ...Array.from({ length: 24 }, (_, i) => tangent(i - 12, run)),
      ...Array.from({ length: 24 }, (_, i) => tangent(i + 12, 0)),
    ] : Array.from({ length: 48 }, (_, i) => tangent(i, 0))]
  } else if (id === V_TABLE) {
    local = [
      [[0, h * 0.162], [w * 0.093, 0], [w / 2, h * 0.677], [w / 2, h]],
      [[w / 2, h], [w / 2, h * 0.677], [w * 0.907, 0], [w, h * 0.162]],
    ]
  } else return blocks
  const radians = item.rotation * Math.PI / 180
  const c = Math.cos(radians), s = Math.sin(radians)
  const signX = item.mirrorX ? -1 : 1, signY = item.mirrorY ? -1 : 1
  return local.map(part => part.map(([x, y]) => {
    const dx = (x - w / 2) * signX, dy = (y - h / 2) * signY
    return [item.x + w / 2 + dx * c - dy * s, item.y + h / 2 + dx * s + dy * c]
  }))
}

export function furnitureIntersects(a: Footprint, b: Footprint, gap = 0) {
  if (!rectOverlapsBlocker(rotatedFurnitureFootprint(a), rotatedFurnitureFootprint(b), gap)) return false
  if (!hasMeetingGeometry(glyphId(a)) && !hasMeetingGeometry(glyphId(b))) return footprintsOverlap(a, b, gap)
  return convexPartsOverlap(parts(a), parts(b), gap)
}

export function furnitureOverlapPairs(items: FurnitureObject[]) {
  const pairs: Array<[FurnitureObject, FurnitureObject]> = []
  for (const [index, item] of items.entries()) {
    for (let j = index + 1; j < items.length; j++) {
      const other = items[j]!
      if (item.id !== other.id && item.zoneId === other.zoneId && furnitureIntersects(item, other)) pairs.push([item, other])
    }
  }
  return pairs
}
