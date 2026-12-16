import polygonClipping from 'polygon-clipping'
import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { LayoutExclusion } from '~/types/layoutPlanning'
import type { LayoutRegion, SpatialFacility } from '~/types/spatial'
import { furnitureFootprintRings, rectRing } from '~/utils/furnitureFootprint'
import { facilityCanvasPoints, facilityFootprintRing, facilityLabel } from '~/utils/spatial/facilities'
import { layoutRegionRing } from '~/utils/spatial/layoutRegions'
import { zoneRing } from '~/utils/spatial/review'
import { formatDimensionMm } from '~/utils/officeDimensionAnnotations'
import { measureText } from '~/utils/spatial/reviewMeasure'

/**
 * 选中对象后的画布距离量测（只读展示）：
 * 以选中对象的占地环为起点，分别找家具/设施/建筑标注/布置区/通道中最近的一个，
 * 返回边到边的最小净距和标注线段。全部使用画布毫米坐标，不改变任何几何。
 * 测距目标几何分两类：闭合占地环（rings）与开口折线（polylines，踢脚线、墙边），
 * 环↔环保留包含判 0，涉及折线的组合只算边到边线段距离。
 */

export type MeasureKind = 'furniture' | 'facility' | 'obstacle' | 'region' | 'channel' | 'wall' | 'point'
type Point = [number, number]
type Ring = Point[]

export interface MeasureTarget {
  id: string
  kind: MeasureKind
  label: string
  rings: Ring[]
  polylines: Ring[]
  /** 坐标点端点：量底图时点击空白位置产生，退化为单点参与距离计算。 */
  point?: Point
}

export interface MeasurementLabel {
  id: string
  kind: MeasureKind
  label: string
  distanceMm: number
  from: Point
  to: Point
  text: string
  /** 端点是否为底图坐标点：用于画端点圆点标记。 */
  fromIsPoint?: boolean
  toIsPoint?: boolean
}

export interface MeasurementChannelEntry {
  id: string
  orientation: 'vertical' | 'horizontal'
  rect: { x: number; y: number; w: number; h: number }
}

/** 当前测距的两个端点引用：对象为 kind+id，底图坐标点为 kind='point' 加内联坐标。 */
export interface MeasureLinkObject {
  id: string
  fromKind: MeasureKind
  fromId: string
  toKind: MeasureKind
  toId: string
  fromPoint?: Point
  toPoint?: Point
}

export interface MeasurementInput {
  zone: ZoneObject
  furniture: FurnitureObject[]
  facilities: SpatialFacility[]
  obstacles: LayoutExclusion[]
  regions: LayoutRegion[]
  channels: MeasurementChannelEntry[]
}

const KIND_LABEL: Record<MeasureKind, string> = {
  furniture: '家具',
  facility: '设施',
  obstacle: '建筑标注',
  region: '布置区',
  channel: '通道',
  wall: '墙',
  point: '位置',
}

function obstacleRing(area: LayoutExclusion): Ring {
  return area.polygon && area.polygon.length >= 3 ? area.polygon : rectRing(area)
}

/** 墙边测距目标 id：点哪面墙测哪面，边序号与 zoneRing 顶点序一致。 */
export function wallEdgeId(zoneId: string, edgeIndex: number): string {
  return `${zoneId}#wall-${edgeIndex}`
}

export function parseWallEdgeId(id: string): { zoneId: string; edgeIndex: number } | null {
  const match = /^(.*)#wall-(\d+)$/.exec(id)
  return match ? { zoneId: match[1]!, edgeIndex: Number(match[2]) } : null
}

export function collectMeasureTargets(input: MeasurementInput): MeasureTarget[] {
  const targets: MeasureTarget[] = []
  for (const item of input.furniture) {
    // 按毫米占地轮廓计算，旋转后外接矩形的空角不能算作接触。
    const rings = furnitureFootprintRings(item)
    if (rings.length) targets.push({ id: item.id, kind: 'furniture', label: KIND_LABEL.furniture, rings, polylines: [] })
  }
  for (const facility of input.facilities) {
    if (facility.visible === false) continue
    if (facility.shape === 'polyline') {
      const line = facilityCanvasPoints(input.zone, facility)
      if (line.length >= 2) targets.push({ id: facility.facilityId, kind: 'facility', label: facilityLabel(facility.kind), rings: [], polylines: [line] })
      continue
    }
    const ring = facilityFootprintRing(input.zone, facility)
    if (ring && ring.length >= 3) targets.push({ id: facility.facilityId, kind: 'facility', label: KIND_LABEL.facility, rings: [ring], polylines: [] })
  }
  for (const area of input.obstacles) {
    const ring = obstacleRing(area)
    if (ring.length >= 3) targets.push({ id: area.id, kind: 'obstacle', label: area.label || KIND_LABEL.obstacle, rings: [ring], polylines: [] })
  }
  for (const region of input.regions) {
    if (region.visible === false) continue
    const ring = layoutRegionRing(input.zone, region)
    if (ring.length >= 3) targets.push({ id: region.regionId, kind: 'region', label: KIND_LABEL.region, rings: [ring], polylines: [] })
  }
  const channels = new Map<string, MeasureTarget>()
  for (const entry of input.channels) {
    if (!(entry.rect.w > 0 && entry.rect.h > 0)) continue
    const existing = channels.get(entry.id)
    if (existing) existing.rings.push(rectRing(entry.rect))
    else channels.set(entry.id, { id: entry.id, kind: 'channel', label: KIND_LABEL.channel, rings: [rectRing(entry.rect)], polylines: [] })
  }
  targets.push(...channels.values())
  const wall = zoneRing(input.zone)
  for (let index = 0; index < wall.length; index++) {
    const a = wall[index]!, b = wall[(index + 1) % wall.length]!
    targets.push({ id: wallEdgeId(input.zone.id, index), kind: 'wall', label: KIND_LABEL.wall, rings: [], polylines: [[a, b]] })
  }
  return targets
}

function subtract(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1]]
}

function dot(a: Point, b: Point): number {
  return a[0] * b[0] + a[1] * b[1]
}

function pointAt(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** 点到线段的最近点参数 t ∈ [0,1]。 */
function closestParamOnSegment(point: Point, a: Point, b: Point): number {
  const ab = subtract(b, a)
  const length2 = dot(ab, ab)
  if (length2 < 1e-12) return 0
  return Math.min(1, Math.max(0, dot(subtract(point, a), ab) / length2))
}

function orientation(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

/** 点到线段的距离（毫米）：测距点墙吸附的命中判定用。 */
export function pointToSegmentDistanceMm(point: Point, a: Point, b: Point): number {
  const t = closestParamOnSegment(point, a, b)
  const q = pointAt(a, b, t)
  return Math.hypot(point[0] - q[0], point[1] - q[1])
}

function segmentsIntersect(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const d1 = orientation(p3, p4, p1)
  const d2 = orientation(p3, p4, p2)
  const d3 = orientation(p1, p2, p3)
  const d4 = orientation(p1, p2, p4)
  return (d1 > 0) !== (d2 > 0) && (d3 > 0) !== (d4 > 0)
    || Math.abs(d1) < 1e-9 && onSegment(p3, p4, p1)
    || Math.abs(d2) < 1e-9 && onSegment(p3, p4, p2)
    || Math.abs(d3) < 1e-9 && onSegment(p1, p2, p3)
    || Math.abs(d4) < 1e-9 && onSegment(p1, p2, p4)
}

function onSegment(a: Point, b: Point, p: Point): boolean {
  return Math.min(a[0], b[0]) - 1e-9 <= p[0] && p[0] <= Math.max(a[0], b[0]) + 1e-9
    && Math.min(a[1], b[1]) - 1e-9 <= p[1] && p[1] <= Math.max(a[1], b[1]) + 1e-9
}

/** 两条线段的最小距离与最近点对；相交时为 0。 */
function segmentDistance(p1: Point, p2: Point, p3: Point, p4: Point): RingDistance {
  if (segmentsIntersect(p1, p2, p3, p4)) return { distanceMm: 0, from: p1, to: p1 }
  // 平行且投影重叠时最近点不唯一：取重叠段中点，让标注线落在可视中部而不是边端点。
  const ab = subtract(p2, p1)
  const cd = subtract(p4, p3)
  const length2 = dot(ab, ab)
  if (length2 > 1e-12) {
    const cross = ab[0] * cd[1] - ab[1] * cd[0]
    if (Math.abs(cross) <= 1e-6 * Math.sqrt(length2 * dot(cd, cd))) {
      const t3 = dot(subtract(p3, p1), ab) / length2
      const t4 = dot(subtract(p4, p1), ab) / length2
      const lo = Math.max(0, Math.min(t3, t4)), hi = Math.min(1, Math.max(t3, t4))
      if (hi - lo > 1e-6) {
        const from = pointAt(p1, p2, (lo + hi) / 2)
        const to = pointAt(p3, p4, closestParamOnSegment(from, p3, p4))
        return { distanceMm: Math.hypot(from[0] - to[0], from[1] - to[1]), from, to, centered: true }
      }
    }
  }
  const candidates: Array<{ distanceMm: number; from: Point; to: Point }> = []
  const t1 = closestParamOnSegment(p1, p3, p4)
  const q1 = pointAt(p3, p4, t1)
  candidates.push({ distanceMm: Math.hypot(p1[0] - q1[0], p1[1] - q1[1]), from: p1, to: q1 })
  const t2 = closestParamOnSegment(p2, p3, p4)
  const q2 = pointAt(p3, p4, t2)
  candidates.push({ distanceMm: Math.hypot(p2[0] - q2[0], p2[1] - q2[1]), from: p2, to: q2 })
  const t3 = closestParamOnSegment(p3, p1, p2)
  const q3 = pointAt(p1, p2, t3)
  candidates.push({ distanceMm: Math.hypot(p3[0] - q3[0], p3[1] - q3[1]), from: q3, to: p3 })
  const t4 = closestParamOnSegment(p4, p1, p2)
  const q4 = pointAt(p1, p2, t4)
  candidates.push({ distanceMm: Math.hypot(p4[0] - q4[0], p4[1] - q4[1]), from: q4, to: p4 })
  return candidates.reduce((best, item) => item.distanceMm < best.distanceMm ? item : best)
}

function ringEdges(ring: Ring): Array<[Point, Point]> {
  const edges: Array<[Point, Point]> = []
  for (let index = 0; index < ring.length; index++) edges.push([ring[index]!, ring[(index + 1) % ring.length]!])
  return edges
}

function ringCenter(ring: Ring): Point {
  return [ring.reduce((sum, point) => sum + point[0], 0) / ring.length, ring.reduce((sum, point) => sum + point[1], 0) / ring.length]
}

/** 射线法点在环内（含边界容差）。 */
export function pointInRing(ring: Ring, point: Point): boolean {
  let inside = false
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi, yi] = ring[index]!
    const [xj, yj] = ring[previous]!
    if ((yi > point[1]) !== (yj > point[1]) && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export interface RingDistance {
  distanceMm: number
  from: Point
  to: Point
  /** 平行重叠边的中点解：距离并列时优先用它，让标注线落在可视中部。 */
  centered?: boolean
}

/** 距离更小者优先；并列时优先居中解，读数不变、只改标注落点。 */
function betterRingDistance(candidate: RingDistance, best: RingDistance): boolean {
  if (candidate.distanceMm < best.distanceMm - 1e-6) return true
  return !!candidate.centered && !best.centered && candidate.distanceMm <= best.distanceMm + 1e-6
}

/** 面积重叠的标注点：优先最大交集区域质心；凹形质心不在交集内时回退到交集边界顶点。 */
function overlapAnnotationPoint(first: Ring, second: Ring): Point | null {
  const intersection = polygonClipping.intersection([first], [second]) as Ring[][]
  let bestArea = 0
  let bestPoint: Point | null = null
  for (const polygon of intersection) {
    const outer = polygon[0]
    if (!outer || outer.length < 3) continue
    let crossSum = 0, cx = 0, cy = 0
    for (let index = 0; index < outer.length; index++) {
      const a = outer[index]!, b = outer[(index + 1) % outer.length]!
      const cross = a[0] * b[1] - b[0] * a[1]
      crossSum += cross
      cx += (a[0] + b[0]) * cross
      cy += (a[1] + b[1]) * cross
    }
    const area = Math.abs(crossSum) / 2
    if (area <= 1e-9 || area <= bestArea) continue
    let point: Point = [cx / (3 * crossSum), cy / (3 * crossSum)]
    if (!pointInRing(first, point) || !pointInRing(second, point) || polygon.slice(1).some(hole => pointInRing(hole, point))) point = [...outer[0]!]
    bestArea = area
    bestPoint = point
  }
  return bestPoint
}

/**
 * 两个占地环的最小净距（边到边）。一个环完整包住另一个时按 0 处理，
 * 并把标注点放在被包住环的中心，避免画出穿模的负距离线。
 */
export function ringDistance(first: Ring, second: Ring): RingDistance {
  let best: RingDistance = { distanceMm: Infinity, from: [0, 0], to: [0, 0] }
  for (const [a1, a2] of ringEdges(first)) {
    for (const [b1, b2] of ringEdges(second)) {
      const result = segmentDistance(a1, a2, b1, b2)
      if (betterRingDistance(result, best)) best = result
    }
  }
  if (!Number.isFinite(best.distanceMm)) return { distanceMm: 0, from: first[0] || [0, 0], to: second[0] || [0, 0] }
  if (best.distanceMm <= 1e-6) {
    const overlap = overlapAnnotationPoint(first, second)
    if (overlap) return { distanceMm: 0, from: overlap, to: overlap }
  }
  if (best.distanceMm > 1e-6) {
    const inner = pointInRing(first, second[0]!) ? second : pointInRing(second, first[0]!) ? first : null
    if (inner) {
      const center = ringCenter(inner)
      return { distanceMm: 0, from: center, to: center }
    }
  }
  return best
}

/** 开口折线的边：相邻点对，不像环一样闭合。 */
function openEdges(line: Ring): Array<[Point, Point]> {
  const edges: Array<[Point, Point]> = []
  for (let index = 0; index + 1 < line.length; index++) edges.push([line[index]!, line[index + 1]!])
  return edges
}

function edgeSetDistance(first: Array<[Point, Point]>, second: Array<[Point, Point]>): RingDistance {
  let best: RingDistance = { distanceMm: Infinity, from: [0, 0], to: [0, 0] }
  for (const [a1, a2] of first) {
    for (const [b1, b2] of second) {
      const result = segmentDistance(a1, a2, b1, b2)
      if (betterRingDistance(result, best)) best = result
    }
  }
  return best
}

function ringPolylineDistance(ring: Ring, line: Ring): RingDistance {
  const best = edgeSetDistance(ringEdges(ring), openEdges(line))
  // 折线自身没有内部；若所有顶点都在闭合环内且边线不相交，则整段折线被环包含，净距为 0。
  if (best.distanceMm > 1e-6 && line.every(point => pointInRing(ring, point))) {
    const center = ringCenter(line)
    return { distanceMm: 0, from: center, to: center }
  }
  return best
}

function flip(distance: RingDistance): RingDistance {
  return { distanceMm: distance.distanceMm, from: distance.to, to: distance.from }
}

/** 含坐标点端点的距离：点↔点为直线距离，点↔对象为目标边到点的最短距离（点在环内为 0）。 */
function pointEndpointDistance(first: MeasureTarget, second: MeasureTarget): RingDistance {
  const pointTarget = first.point ? first : second
  const other = first.point ? second : first
  const p = pointTarget.point!
  let best: RingDistance = { distanceMm: Infinity, from: p, to: p }
  const consider = (to: Point) => {
    const distanceMm = Math.hypot(p[0] - to[0], p[1] - to[1])
    if (distanceMm < best.distanceMm) best = { distanceMm, from: p, to }
  }
  if (other.point) consider(other.point)
  for (const ring of other.rings) {
    if (pointInRing(ring, p)) return { distanceMm: 0, from: p, to: p }
    for (const [a, b] of ringEdges(ring)) consider(pointAt(a, b, closestParamOnSegment(p, a, b)))
  }
  for (const line of other.polylines) {
    for (const [a, b] of openEdges(line)) consider(pointAt(a, b, closestParamOnSegment(p, a, b)))
  }
  if (!Number.isFinite(best.distanceMm)) best = { distanceMm: 0, from: p, to: p }
  return first.point ? best : flip(best)
}

export function targetDistance(first: MeasureTarget, second: MeasureTarget): RingDistance {
  if (first.point || second.point) return pointEndpointDistance(first, second)
  let best: RingDistance = { distanceMm: Infinity, from: [0, 0], to: [0, 0] }
  const pick = (result: RingDistance) => { if (betterRingDistance(result, best)) best = result }
  for (const a of first.rings) {
    for (const b of second.rings) pick(ringDistance(a, b))
    for (const b of second.polylines) pick(ringPolylineDistance(a, b))
  }
  for (const a of first.polylines) {
    for (const b of second.rings) pick(flip(ringPolylineDistance(b, a)))
    for (const b of second.polylines) pick(edgeSetDistance(openEdges(a), openEdges(b)))
  }
  return Number.isFinite(best.distanceMm) ? best : { distanceMm: 0, from: [0, 0], to: [0, 0] }
}

function toLabel(id: string, kind: MeasureKind, label: string, distance: RingDistance): MeasurementLabel {
  return {
    id,
    kind,
    label,
    distanceMm: distance.distanceMm,
    from: distance.from,
    to: distance.to,
    text: `${label} ${formatDimensionMm(distance.distanceMm)}`,
  }
}

/** 当前两端点之间的临时读数；对象端点缺失时不显示。两端都是坐标点时给宽深与斜距（量底图标尺）。 */
export function linkAnnotationLabels(links: MeasureLinkObject[], targets: MeasureTarget[]): MeasurementLabel[] {
  const find = (kind: MeasureKind, id: string, point?: Point): MeasureTarget | undefined | null => {
    if (kind === 'point') return point ? { id: 'point', kind: 'point', label: KIND_LABEL.point, rings: [], polylines: [], point } : null
    return targets.find(target => target.kind === kind && target.id === id)
  }
  const labels: MeasurementLabel[] = []
  for (const link of links) {
    const from = find(link.fromKind, link.fromId, link.fromPoint)
    const to = find(link.toKind, link.toId, link.toPoint)
    if (!from || !to) continue
    const distance = targetDistance(from, to)
    const label = from.kind === 'furniture' && to.kind === 'furniture' ? '组内' : `${from.label}–${to.label}`
    const entry = toLabel(link.id, to.kind, label, distance)
    if (from.point && to.point) entry.text = measureText({ x: from.point[0], y: from.point[1] }, { x: to.point[0], y: to.point[1] })
    entry.fromIsPoint = !!from.point
    entry.toIsPoint = !!to.point
    labels.push(entry)
  }
  return labels
}
