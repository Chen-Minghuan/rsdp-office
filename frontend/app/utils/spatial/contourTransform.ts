import { inferRectangleFrame, resizeRectangle } from './geometry'

export type ContourPoint = { x: number; y: number }
export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export type ContourOperation = ResizeHandle | 'move' | { edge: number }
export type AxisGuides = { x: number | null; y: number | null }
export type AxisSnap = { point: ContourPoint; guides: AxisGuides }
type Ring = Array<[number, number]>

/** Design coordinates, Y down, in the zone's own mm/source unit. No camera state. */
export function transformContour(ring: Ring, operation: ContourOperation, start: ContourPoint, current: ContourPoint, keepAspect = false): Ring {
  const dx = current.x - start.x, dy = current.y - start.y
  if (operation === 'move') return ring.map(([x, y]) => [x + dx, y + dy])
  if (typeof operation === 'object') {
    const i = operation.edge, j = (i + 1) % ring.length, a = ring[i], b = ring[j]
    const ex = b[0] - a[0], ey = b[1] - a[1], length2 = ex * ex + ey * ey
    if (!length2) return ring.map(([x, y]) => [x, y])
    const offset = (-ey * dx + ex * dy) / length2
    return ring.map(([x, y], index) => index === i || index === j ? [x - ey * offset, y + ex * offset] : [x, y])
  }
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1])
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
  const width = right - left, height = bottom - top
  if (width <= 0 || height <= 0) return ring.map(([x, y]) => [x, y])
  const horizontal = operation.includes('w') ? -1 : operation.includes('e') ? 1 : 0
  const vertical = operation.includes('n') ? -1 : operation.includes('s') ? 1 : 0
  let sx = horizontal ? Math.max(1e-6, (width + horizontal * dx) / width) : 1
  let sy = vertical ? Math.max(1e-6, (height + vertical * dy) / height) : 1
  if (keepAspect && horizontal && vertical) {
    sx = sy = Math.abs(dx / width) > Math.abs(dy / height) ? sx : sy
  }
  const anchorX = horizontal < 0 ? right : left, anchorY = vertical < 0 ? bottom : top
  return ring.map(([x, y]) => [anchorX + (x - anchorX) * sx, anchorY + (y - anchorY) * sy])
}
/** 固定被拖角的对角，按指针到固定角的距离比对矩形做等比缩放。非矩形、翻转和退化返回 null。 */
export function scaleRectangleContourUniform(ring: Ring, vertexIndex: number, start: ContourPoint, current: ContourPoint): Ring | null {
  if (ring.length !== 4 || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex > 3) return null
  if (![start.x, start.y, current.x, current.y].every(Number.isFinite)) return null
  const geometry = {
    type: 'POLYGON' as const, coordinateSystem: 'WORLD_MM' as const,
    outer: ring.map(([x, y]): [number, number] => [x, y]),
    outerVertexIds: ring.map((_, index) => `V-${index}`), holes: [], holeVertexIds: [],
  }
  const frame = inferRectangleFrame(geometry)
  if (!frame) return null
  const anchorIndex = (vertexIndex + 2) % 4
  const anchor = ring[anchorIndex]!
  const original: ContourPoint = { x: start.x - anchor[0], y: start.y - anchor[1] }
  const target: ContourPoint = { x: current.x - anchor[0], y: current.y - anchor[1] }
  const originalLength = Math.hypot(original.x, original.y), targetLength = Math.hypot(target.x, target.y)
  if (!(originalLength > 0) || !(targetLength > 0) || original.x * target.x + original.y * target.y <= 0) return null
  const scale = targetLength / originalLength
  const point = (id: string) => geometry.outer[geometry.outerVertexIds.indexOf(id)]
  const first = point(frame.cornerVertexIds.u0v0), second = point(frame.cornerVertexIds.u1v0), fourth = point(frame.cornerVertexIds.u0v1)
  if (!first || !second || !fourth) return null
  const width = Math.hypot(second[0] - first[0], second[1] - first[1])
  const depth = Math.hypot(fourth[0] - first[0], fourth[1] - first[1])
  if (!(width > 0) || !(depth > 0)) return null
  return resizeRectangle(geometry, frame, width * scale, depth * scale, geometry.outerVertexIds[anchorIndex]).outer
}

/** 任意多边形以包围盒中心为固定点做正比例缩放；保留凹口、顶点顺序和顶点数量。 */
export function scalePolygonContourUniform(ring: Ring, vertexIndex: number, start: ContourPoint, current: ContourPoint): Ring | null {
  if (ring.length < 3 || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= ring.length) return null
  if (![start.x, start.y, current.x, current.y].every(Number.isFinite) || ring.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) return null
  const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
  const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
  const original = { x: start.x - center.x, y: start.y - center.y }
  const target = { x: current.x - center.x, y: current.y - center.y }
  const originalLength = Math.hypot(original.x, original.y), targetLength = Math.hypot(target.x, target.y)
  if (!(originalLength > 0) || !(targetLength > 0) || original.x * target.x + original.y * target.y <= 0) return null
  const scale = targetLength / originalLength
  return ring.map(([x, y]): [number, number] => [center.x + (x - center.x) * scale, center.y + (y - center.y) * scale])
}

/** Snap a dragged vertex to nearby horizontal/vertical alignment guides. */
export function snapPointToAxisGuides(point: ContourPoint, anchors: ContourPoint[], tolerance: number): AxisSnap {
  let x: number | null = null, y: number | null = null
  let xDistance = tolerance, yDistance = tolerance
  for (const anchor of anchors) {
    if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) continue
    const dx = Math.abs(point.x - anchor.x), dy = Math.abs(point.y - anchor.y)
    if (dx <= xDistance) { x = anchor.x; xDistance = dx }
    if (dy <= yDistance) { y = anchor.y; yDistance = dy }
  }
  return { point: { x: x ?? point.x, y: y ?? point.y }, guides: { x, y } }
}
