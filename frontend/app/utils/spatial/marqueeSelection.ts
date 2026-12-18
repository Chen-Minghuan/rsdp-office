import type { SpatialGeometry } from '~/types/spatial'

export interface MarqueeRect {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function marqueeRect(a: { x: number; y: number }, b: { x: number; y: number }): MarqueeRect {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  }
}

export function clipMarquee(rect: MarqueeRect, viewport: MarqueeRect): MarqueeRect | null {
  const clipped = {
    minX: Math.max(rect.minX, viewport.minX),
    minY: Math.max(rect.minY, viewport.minY),
    maxX: Math.min(rect.maxX, viewport.maxX),
    maxY: Math.min(rect.maxY, viewport.maxY),
  }
  return clipped.minX > clipped.maxX || clipped.minY > clipped.maxY ? null : clipped
}

function pointInRect(point: { x: number; y: number }, rect: MarqueeRect) {
  return point.x >= rect.minX && point.x <= rect.maxX && point.y >= rect.minY && point.y <= rect.maxY
}

function pointOnSegment(a: [number, number], b: [number, number], px: number, py: number) {
  const cross = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])
  if (Math.abs(cross) > 1e-6) return false
  return px >= Math.min(a[0], b[0]) - 1e-6 && px <= Math.max(a[0], b[0]) + 1e-6
    && py >= Math.min(a[1], b[1]) - 1e-6 && py <= Math.max(a[1], b[1]) + 1e-6
}

function pointInRing(ring: Array<[number, number]>, px: number, py: number) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!, b = ring[i]!
    if (pointOnSegment(a, b, px, py)) return true
    const intersects = (a[1] > py) !== (b[1] > py)
      && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]
    if (intersects) inside = !inside
  }
  return inside
}

function orientation(a: [number, number], b: [number, number], c: [number, number]) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function segmentsIntersect(a: [number, number], b: [number, number], c: [number, number], d: [number, number]) {
  const o1 = orientation(a, b, c)
  const o2 = orientation(a, b, d)
  const o3 = orientation(c, d, a)
  const o4 = orientation(c, d, b)
  const eps = 1e-6
  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps))
    && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) return true
  if (Math.abs(o1) <= eps && pointOnSegment(a, b, c[0], c[1])) return true
  if (Math.abs(o2) <= eps && pointOnSegment(a, b, d[0], d[1])) return true
  if (Math.abs(o3) <= eps && pointOnSegment(c, d, a[0], a[1])) return true
  if (Math.abs(o4) <= eps && pointOnSegment(c, d, b[0], b[1])) return true
  return false
}

/**
 * 判定空间外轮廓与轴对齐选框是否相交（包含被选框完全覆盖、选框在空间内和边线相交）。
 * 仅用包围盒做快速排除，凹多边形和 L 形按真实轮廓判断；孔洞不参与选框命中。
 */
export function polygonIntersectsMarquee(geometry: SpatialGeometry | null | undefined, rect: MarqueeRect) {
  const ring = geometry?.outer
  if (!ring?.length || rect.maxX < rect.minX || rect.maxY < rect.minY) return false
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of ring) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  if (maxX < rect.minX || minX > rect.maxX || maxY < rect.minY || minY > rect.maxY) return false
  if (ring.some(point => pointInRect({ x: point[0], y: point[1] }, rect))) return true
  const corners: Array<[number, number]> = [
    [rect.minX, rect.minY],
    [rect.maxX, rect.minY],
    [rect.maxX, rect.maxY],
    [rect.minX, rect.maxY],
  ]
  if (corners.some(([x, y]) => pointInRing(ring, x, y))) return true
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!
    for (let j = 0; j < corners.length; j++) {
      const c = corners[j]!, d = corners[(j + 1) % corners.length]!
      if (segmentsIntersect(a, b, c, d)) return true
    }
  }
  return false
}
