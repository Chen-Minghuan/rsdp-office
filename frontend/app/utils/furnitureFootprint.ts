import type { FurnitureObject } from '~/types/office'
import { furnitureById } from '~/utils/manualFurniture'
import { rectOverlapsBlocker, rotatedFurnitureFootprint, type LayoutBlocker } from '~/utils/layoutConstraints'
import { ringIntersectionArea } from './spatial/review'
import { workstationSeatGeometry } from '~/utils/furniture3d/workstationSeating'
import { yDeskGeometry } from './yDeskGeometry'

export interface FootprintRect {
  x: number
  y: number
  w: number
  h: number
}

const EPSILON = 0.001
const L_DESK_KINDS = ['l-desk', 'rounded-l-desk']

function baseTemplateId(item: Pick<FootprintSource, 'furnitureTemplateId' | 'moduleSnapshot'>) {
  const id = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  return id.endsWith('-desk-only') ? id.slice(0, -'-desk-only'.length) : id
}

function isLPairDesk(item: Pick<FootprintSource, 'furnitureTemplateId' | 'moduleSnapshot'>) {
  return baseTemplateId(item) === 'desk-l-pair'
}

type FootprintSource = Pick<FurnitureObject, 'x' | 'y' | 'w' | 'h' | 'rotation' | 'mirrorX' | 'mirrorY'
  | 'wingWidthMm' | 'furnitureTemplateId' | 'moduleSnapshot'>

export function furnitureKind(item: FootprintSource): string {
  return item.moduleSnapshot?.kind || furnitureById.get(item.furnitureTemplateId || '')?.kind || ''
}

type Point = [number, number]

export function rectRing({ x, y, w, h }: FootprintRect): Point[] {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
}

export function hasObliqueRotation(item: Pick<FootprintSource, 'rotation'>) {
  return Math.abs(item.rotation - Math.round(item.rotation / 90) * 90) > 1e-8
}

/** Y 型桌保留三臂和弧形凹口；margin>0 时使用保守外接块做预留。 */
export function furnitureFootprintRings(item: FootprintSource, margin = 0): Point[][] {
  const { w, h } = item
  const kind = furnitureKind(item)
  if (kind === 'y-desk' && margin === 0) {
    const rightAngle = !hasObliqueRotation(item)
    const radians = item.rotation * Math.PI / 180
    const cos = rightAngle ? Math.round(Math.cos(radians)) : Math.cos(radians)
    const sin = rightAngle ? Math.round(Math.sin(radians)) : Math.sin(radians)
    return yDeskGeometry(w, h).parts.map(part => part.map(([x, y]): Point => {
      const localX = item.mirrorX ? w - x : x, localY = item.mirrorY ? h - y : y
      return [
        item.x + w / 2 + (localX - w / 2) * cos - (localY - h / 2) * sin,
        item.y + h / 2 + (localX - w / 2) * sin + (localY - h / 2) * cos,
      ]
    }))
  }
  const shape = L_DESK_KINDS.includes(kind) ? workstationSeatGeometry(item as FurnitureObject, kind) : null
  let blocks: Array<{ x: number, y: number, w: number, h: number }>
  if (isLPairDesk(item)) {
    if (w > h) {
      const wing = Math.min(item.wingWidthMm ?? 550, w / 4, h / 2)
      const desktopDepth = Math.min(h * 0.48, 650)
      blocks = wing > 0 && desktopDepth > 0 && desktopDepth < h
        ? [{ x: 0, y: 0, w, h: desktopDepth },
            { x: w / 2 - wing, y: desktopDepth, w: wing * 2, h: h - desktopDepth }]
        : [{ x: 0, y: 0, w, h }]
    } else {
      const wing = Math.min(item.wingWidthMm ?? 550, w / 2, h / 4)
      const desktopDepth = Math.min((h / 2) * 0.48, 650)
      blocks = wing > 0 && desktopDepth > 0 && desktopDepth < h / 2
        ? [{ x: 0, y: 0, w: wing, h },
            { x: wing, y: h / 2 - desktopDepth, w: w - wing, h: desktopDepth * 2 }]
        : [{ x: 0, y: 0, w, h }]
    }
  } else {
    blocks = shape && shape.wing > 0 && shape.desktopDepth > 0 && shape.desktopDepth < h
      ? [{ x: 0, y: 0, w, h: shape.desktopDepth },
          { x: w - shape.wing, y: shape.desktopDepth, w: shape.wing, h: h - shape.desktopDepth }]
      : [{ x: 0, y: 0, w, h }]
  }
  const rightAngle = !hasObliqueRotation(item)
  const radians = item.rotation * Math.PI / 180
  const cos = rightAngle ? Math.round(Math.cos(radians)) : Math.cos(radians)
  const sin = rightAngle ? Math.round(Math.sin(radians)) : Math.sin(radians)
  return blocks.map(block => {
    const left = item.mirrorX ? w - block.x - block.w : block.x
    const top = item.mirrorY ? h - block.y - block.h : block.y
    return rectRing({ x: left - margin, y: top - margin, w: block.w + 2 * margin, h: block.h + 2 * margin })
      .map(([x, y]): Point => [
        item.x + w / 2 + (x - w / 2) * cos - (y - h / 2) * sin,
        item.y + h / 2 + (x - w / 2) * sin + (y - h / 2) * cos,
      ])
  })
}

/** 外接矩形用于测量、吸附和自动排版的粗筛。 */
export function furnitureFootprintRects(item: FootprintSource): FootprintRect[] {
  if ((!L_DESK_KINDS.includes(furnitureKind(item)) && !isLPairDesk(item)) || furnitureKind(item) === 'y-desk') return [rotatedFurnitureFootprint(item)]
  return furnitureFootprintRings(item).map(ring => {
    const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
    const x = Math.min(...xs), y = Math.min(...ys)
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  })
}

export function rectsOverlap(first: FootprintRect[], second: FootprintRect[], gap = 0): boolean {
  return first.some(a => second.some(b =>
    a.x < b.x + b.w + gap - EPSILON && b.x < a.x + a.w + gap - EPSILON
    && a.y < b.y + b.h + gap - EPSILON && b.y < a.y + a.h + gap - EPSILON))
}

function separated(a: Point[], b: Point[], gap: number) {
  return a.some(([x, y], index) => {
    const [nextX, nextY] = a[(index + 1) % a.length]!
    const length = Math.hypot(nextX - x, nextY - y)
    if (length < EPSILON) return false
    const nx = (y - nextY) / length, ny = (nextX - x) / length
    const pa = a.map(point => point[0] * nx + point[1] * ny)
    const pb = b.map(point => point[0] * nx + point[1] * ny)
    return Math.min(Math.max(...pa), Math.max(...pb)) <= Math.max(Math.min(...pa), Math.min(...pb)) - gap + EPSILON
  })
}

export function convexPartsOverlap(first: Point[][], second: Point[][], gap = 0): boolean {
  return first.some(a => second.some(b => !separated(a, b, gap) && !separated(b, a, gap)))
}

export function furnitureUsesPolygonFootprint(item: FootprintSource) {
  return hasObliqueRotation(item) || furnitureKind(item) === 'y-desk'
}

export function footprintsOverlap(first: FootprintSource, second: FootprintSource, gap = 0): boolean {
  if (!rectsOverlap(furnitureFootprintRects(first), furnitureFootprintRects(second), gap)) return false
  return !furnitureUsesPolygonFootprint(first) && !furnitureUsesPolygonFootprint(second)
    || convexPartsOverlap(furnitureFootprintRings(first), furnitureFootprintRings(second), gap)
}

export function furnitureOverlapsBlocker(item: FootprintSource, blocker: LayoutBlocker): boolean {
  if (!furnitureUsesPolygonFootprint(item)) return furnitureFootprintRects(item).some(rect => rectOverlapsBlocker(rect, blocker))
  const ring = blocker.polygon?.length ? blocker.polygon : rectRing(blocker)
  return furnitureFootprintRings(item).some(part => ringIntersectionArea(part, ring) > 0.001)
}

export function rectOverlapsFootprints(rect: FootprintRect, item: FootprintSource, gap = 0): boolean {
  if (!furnitureUsesPolygonFootprint(item)) return rectsOverlap([rect], furnitureFootprintRects(item), gap)
  return convexPartsOverlap([rectRing(rect)], furnitureFootprintRings(item), gap)
}
