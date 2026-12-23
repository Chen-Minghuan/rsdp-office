import type { RectangleFrame } from '~/types/spatial'
import { inferRectangleFrame, resizeRectangle } from './geometry'

/** 与 docs/spatial/geometry-rules.md 一致：最短有效边 > 1 mm。 */
export const MIN_VALID_EDGE_LENGTH_MM = 1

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

/** 固定被拖角的对角，沿矩形自身正交轴独立缩放宽深（保留 90° 与旋转角）。非矩形、翻转和退化返回 null。 */
export function scaleRectangleContourFree(ring: Ring, vertexIndex: number, start: ContourPoint, current: ContourPoint): Ring | null {
  if (ring.length !== 4 || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex > 3) return null
  if (![start.x, start.y, current.x, current.y].every(Number.isFinite) || ring.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) return null
  const geometry = {
    type: 'POLYGON' as const, coordinateSystem: 'WORLD_MM' as const,
    outer: ring.map(([x, y]): [number, number] => [x, y]),
    outerVertexIds: ring.map((_, index) => `V-${index}`), holes: [], holeVertexIds: [],
  }
  if (!inferRectangleFrame(geometry)) return null
  const anchorIndex = (vertexIndex + 2) % 4
  const uIndex = (anchorIndex + 1) % 4
  const vIndex = (anchorIndex + 3) % 4
  const anchor = ring[anchorIndex]!
  const uVec = [ring[uIndex]![0] - anchor[0], ring[uIndex]![1] - anchor[1]]
  const vVec = [ring[vIndex]![0] - anchor[0], ring[vIndex]![1] - anchor[1]]
  const uLen = Math.hypot(uVec[0], uVec[1]), vLen = Math.hypot(vVec[0], vVec[1])
  if (!(uLen > 0) || !(vLen > 0)) return null
  const ux = uVec[0] / uLen, uy = uVec[1] / uLen
  const vx = vVec[0] / vLen, vy = vVec[1] / vLen
  const targetX = ring[vertexIndex]![0] + (current.x - start.x)
  const targetY = ring[vertexIndex]![1] + (current.y - start.y)
  const relX = targetX - anchor[0], relY = targetY - anchor[1]
  const newULen = relX * ux + relY * uy
  const newVLen = relX * vx + relY * vy
  if (!(newULen > 0) || !(newVLen > 0)) return null
  const result: Ring = ring.map(([x, y]): [number, number] => [x, y])
  result[anchorIndex] = [anchor[0], anchor[1]]
  result[uIndex] = [anchor[0] + ux * newULen, anchor[1] + uy * newULen]
  result[vIndex] = [anchor[0] + vx * newVLen, anchor[1] + vy * newVLen]
  result[vertexIndex] = [anchor[0] + ux * newULen + vx * newVLen, anchor[1] + uy * newULen + vy * newVLen]
  return result
}

/** 任意多边形自由缩放：固定被拖角点对侧的包围盒边，按被拖顶点相对固定边的实际投影计算 sx/sy，确保被拖顶点跟手。翻转或退化返回 null。 */
export function scalePolygonContourFree(ring: Ring, vertexIndex: number, start: ContourPoint, current: ContourPoint): Ring | null {
  if (ring.length < 3 || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= ring.length) return null
  if (![start.x, start.y, current.x, current.y].every(Number.isFinite) || ring.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) return null
  const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
  if (!(right - left > 0) || !(bottom - top > 0)) return null
  const centerX = (left + right) / 2, centerY = (top + bottom) / 2
  const vertex = ring[vertexIndex]!
  const horizontal = vertex[0] >= centerX ? 1 : -1
  const vertical = vertex[1] >= centerY ? 1 : -1
  const anchorX = horizontal < 0 ? right : left, anchorY = vertical < 0 ? bottom : top
  const baseDx = vertex[0] - anchorX, baseDy = vertex[1] - anchorY
  if (!(Math.abs(baseDx) > 0) || !(Math.abs(baseDy) > 0)) return null
  const nextDx = vertex[0] + (current.x - start.x) - anchorX
  const nextDy = vertex[1] + (current.y - start.y) - anchorY
  const sx = nextDx / baseDx, sy = nextDy / baseDy
  if (!(sx > 0) || !(sy > 0)) return null
  return ring.map(([x, y]): [number, number] => [anchorX + (x - anchorX) * sx, anchorY + (y - anchorY) * sy])
}

/** 从指定稳定顶点 ID 按输入边长（> 1 mm）调整相邻边；仅当显式传入有效 rectangleFrame 时按矩形传播对边，否则只移动该顶点。 */
export function resizeEdgeFromVertex(
  ring: Ring,
  outerVertexIds: readonly string[],
  edgeVertexIds: readonly [string, string],
  movingVertexId: string,
  newLength: number,
  rectangleFrame: RectangleFrame | null = null,
): Ring | null {
  const n = ring.length
  if (n < 3 || outerVertexIds.length !== n) return null
  if (!Number.isFinite(newLength) || !(newLength > MIN_VALID_EDGE_LENGTH_MM)) return null
  if (ring.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) return null
  const aIndex = outerVertexIds.indexOf(edgeVertexIds[0])
  const bIndex = outerVertexIds.indexOf(edgeVertexIds[1])
  if (aIndex < 0 || bIndex < 0) return null
  if ((aIndex + 1) % n !== bIndex && (bIndex + 1) % n !== aIndex) return null
  if (movingVertexId !== edgeVertexIds[0] && movingVertexId !== edgeVertexIds[1]) return null
  const movingIndex = outerVertexIds.indexOf(movingVertexId)
  const fixedVertexId = movingVertexId === edgeVertexIds[0] ? edgeVertexIds[1] : edgeVertexIds[0]
  const fixedIndex = outerVertexIds.indexOf(fixedVertexId)
  const fixed = ring[fixedIndex]!, moving = ring[movingIndex]!
  const dx = moving[0] - fixed[0], dy = moving[1] - fixed[1]
  const oldLen = Math.hypot(dx, dy)
  if (!(oldLen > 0)) return null
  const ux = dx / oldLen, uy = dy / oldLen
  const delta = newLength - oldLen
  const result: Ring = ring.map(([x, y]): [number, number] => [x, y])
  if (rectangleFrame && n === 4) {
    const corners = rectangleFrame.cornerVertexIds
    const cornerIds = [corners.u0v0, corners.u1v0, corners.u1v1, corners.u0v1]
    if (cornerIds.every(id => outerVertexIds.includes(id))) {
      const oppositeMap: Record<string, string> = {
        [corners.u0v0]: corners.u1v1,
        [corners.u1v1]: corners.u0v0,
        [corners.u1v0]: corners.u0v1,
        [corners.u0v1]: corners.u1v0,
      }
      const otherMovingId = oppositeMap[fixedVertexId]
      const otherMovingIndex = otherMovingId ? outerVertexIds.indexOf(otherMovingId) : -1
      if (otherMovingIndex >= 0 && otherMovingIndex !== fixedIndex) {
        result[movingIndex] = [moving[0] + ux * delta, moving[1] + uy * delta]
        result[otherMovingIndex] = [ring[otherMovingIndex]![0] + ux * delta, ring[otherMovingIndex]![1] + uy * delta]
        return result
      }
    }
  }
  result[movingIndex] = [fixed[0] + ux * newLength, fixed[1] + uy * newLength]
  return result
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
