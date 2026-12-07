import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { LayoutExclusion } from '~/types/layoutPlanning'
import type { LayoutRegion, SpatialFacility } from '~/types/spatial'
import { furnitureFootprintRects, rectRing } from '~/utils/furnitureFootprint'
import { facilityFootprintRing } from '~/utils/spatial/facilities'
import { layoutRegionRing } from '~/utils/spatial/layoutRegions'
import { formatDimensionMm } from '~/utils/officeDimensionAnnotations'

/**
 * 选中对象后的画布距离量测（只读展示）：
 * 以选中对象的占地环为起点，分别找家具/设施/建筑标注/布置区/通道中最近的一个，
 * 返回边到边的最小净距和标注线段。全部使用画布毫米坐标，不改变任何几何。
 */

export type MeasureKind = 'furniture' | 'facility' | 'obstacle' | 'region' | 'channel'
type Point = [number, number]
type Ring = Point[]

export interface MeasureTarget {
  id: string
  kind: MeasureKind
  label: string
  rings: Ring[]
}

export interface MeasurementLabel {
  id: string
  kind: MeasureKind
  label: string
  distanceMm: number
  from: Point
  to: Point
  text: string
}

export interface MeasurementSelection {
  furnitureIds: string[]
  facilityId: string | null
  obstacleId: string | null
  regionId: string | null
  channelId: string | null
}

export interface MeasurementChannelEntry {
  id: string
  orientation: 'vertical' | 'horizontal'
  rect: { x: number; y: number; w: number; h: number }
}

/** 持久连线标注：记录两个对象的净距，随对象移动实时重算。 */
export interface MeasureLinkObject {
  id: string
  fromKind: MeasureKind
  fromId: string
  toKind: MeasureKind
  toId: string
}

export interface MeasurementInput {
  zone: ZoneObject
  furniture: FurnitureObject[]
  facilities: SpatialFacility[]
  obstacles: LayoutExclusion[]
  regions: LayoutRegion[]
  channels: MeasurementChannelEntry[]
  selection: MeasurementSelection
}

const KIND_LABEL: Record<MeasureKind, string> = {
  furniture: '家具',
  facility: '设施',
  obstacle: '建筑标注',
  region: '布置区',
  channel: '通道',
}

function obstacleRing(area: LayoutExclusion): Ring {
  return area.polygon && area.polygon.length >= 3 ? area.polygon : rectRing(area)
}

export function collectMeasureTargets(input: Omit<MeasurementInput, 'selection'>): MeasureTarget[] {
  const targets: MeasureTarget[] = []
  for (const item of input.furniture) {
    const rings = furnitureFootprintRects(item).map(rectRing)
    if (rings.length) targets.push({ id: item.id, kind: 'furniture', label: KIND_LABEL.furniture, rings })
  }
  for (const facility of input.facilities) {
    if (facility.visible === false) continue
    const ring = facilityFootprintRing(input.zone, facility)
    if (ring && ring.length >= 3) targets.push({ id: facility.facilityId, kind: 'facility', label: KIND_LABEL.facility, rings: [ring] })
  }
  for (const area of input.obstacles) {
    const ring = obstacleRing(area)
    if (ring.length >= 3) targets.push({ id: area.id, kind: 'obstacle', label: area.label || KIND_LABEL.obstacle, rings: [ring] })
  }
  for (const region of input.regions) {
    if (region.visible === false) continue
    const ring = layoutRegionRing(input.zone, region)
    if (ring.length >= 3) targets.push({ id: region.regionId, kind: 'region', label: KIND_LABEL.region, rings: [ring] })
  }
  const channels = new Map<string, MeasureTarget>()
  for (const entry of input.channels) {
    if (!(entry.rect.w > 0 && entry.rect.h > 0)) continue
    const existing = channels.get(entry.id)
    if (existing) existing.rings.push(rectRing(entry.rect))
    else channels.set(entry.id, { id: entry.id, kind: 'channel', label: KIND_LABEL.channel, rings: [rectRing(entry.rect)] })
  }
  targets.push(...channels.values())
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
function segmentDistance(p1: Point, p2: Point, p3: Point, p4: Point): { distanceMm: number; from: Point; to: Point } {
  if (segmentsIntersect(p1, p2, p3, p4)) return { distanceMm: 0, from: p1, to: p1 }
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
      if (result.distanceMm < best.distanceMm) best = result
    }
  }
  if (!Number.isFinite(best.distanceMm)) return { distanceMm: 0, from: first[0] || [0, 0], to: second[0] || [0, 0] }
  if (best.distanceMm > 1e-6) {
    const inner = pointInRing(first, second[0]!) ? second : pointInRing(second, first[0]!) ? first : null
    if (inner) {
      const center = ringCenter(inner)
      return { distanceMm: 0, from: center, to: center }
    }
  }
  return best
}

export function targetDistance(first: MeasureTarget, second: MeasureTarget): RingDistance {
  let best: RingDistance = { distanceMm: Infinity, from: [0, 0], to: [0, 0] }
  for (const a of first.rings) {
    for (const b of second.rings) {
      const result = ringDistance(a, b)
      if (result.distanceMm < best.distanceMm) best = result
    }
  }
  return Number.isFinite(best.distanceMm) ? best : { distanceMm: 0, from: [0, 0], to: [0, 0] }
}

function targetBounds(target: MeasureTarget): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const ring of target.rings) for (const [x, y] of ring) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return { minX, minY, maxX, maxY }
}

function targetCenter(target: MeasureTarget): Point {
  const bounds = targetBounds(target)
  return [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2]
}

function nearestTarget(selected: MeasureTarget[], candidates: MeasureTarget[]): { target: MeasureTarget; distance: RingDistance } | null {
  let best: { target: MeasureTarget; distance: RingDistance } | null = null
  for (const candidate of candidates) {
    for (const source of selected) {
      const distance = targetDistance(source, candidate)
      if (!best || distance.distanceMm < best.distance.distanceMm) best = { target: candidate, distance }
    }
  }
  return best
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

/** 选中对象和所有同类型候选的最近距离；选中对象自身不参与。 */
function nearestByKind(selected: MeasureTarget[], targets: MeasureTarget[], kind: MeasureKind): MeasurementLabel | null {
  const selectedIds = new Set(selected.map(target => target.id))
  const candidates = targets.filter(target => target.kind === kind && !selectedIds.has(target.id))
  const nearest = nearestTarget(selected, candidates)
  return nearest ? toLabel(`${kind}:${nearest.target.id}`, kind, nearest.target.label, nearest.distance) : null
}

/** 通道选中时，左右（纵向）/上下（横向）各取最近一件家具，避免只标同一侧。 */
function channelSideFurniture(selected: MeasureTarget, targets: MeasureTarget[], orientation: 'vertical' | 'horizontal'): MeasurementLabel[] {
  const bounds = targetBounds(selected)
  const siblings = targets.filter(target => target.kind === 'furniture' && target.id !== selected.id)
  const groups: Array<{ side: string; candidates: MeasureTarget[] }> = orientation === 'vertical'
    ? [
        { side: 'left', candidates: siblings.filter(target => targetCenter(target)[0] <= bounds.minX + 1e-6) },
        { side: 'right', candidates: siblings.filter(target => targetCenter(target)[0] >= bounds.maxX - 1e-6) },
      ]
    : [
        { side: 'top', candidates: siblings.filter(target => targetCenter(target)[1] <= bounds.minY + 1e-6) },
        { side: 'bottom', candidates: siblings.filter(target => targetCenter(target)[1] >= bounds.maxY - 1e-6) },
      ]
  return groups.flatMap(({ side, candidates }) => {
    const nearest = nearestTarget([selected], candidates)
    return nearest ? [toLabel(`furniture:${side}:${nearest.target.id}`, 'furniture', nearest.target.label, nearest.distance)] : []
  })
}

/** 多选时返回所有选中对象之间的两两距离。 */
function pairwiseMeasurements(selected: MeasureTarget[]): MeasurementLabel[] {
  const labels: MeasurementLabel[] = []
  for (let i = 0; i < selected.length; i++) {
    for (let j = i + 1; j < selected.length; j++) {
      const first = selected[i]!
      const second = selected[j]!
      const distance = targetDistance(first, second)
      const sameKind = first.kind === second.kind
      const label = sameKind && first.kind === 'furniture' ? '组内' : `${first.label}–${second.label}`
      labels.push(toLabel(`pair:${first.kind}:${first.id}:${second.kind}:${second.id}`, second.kind, label, distance))
    }
  }
  return labels
}

/**
 * 选中驱动的距离标注：
 * - 未选中任何对象 → 空；
 * - 多选 → 所有选中对象两两之间的净距；
 * - 单选 → 五种类型各取最近一个（同类排除自身）；
 * - 选中通道 → 家具按左右（或上下）两侧分别取最近，其余类型各取一个；
 * - 选中布置区 → 保留既有边长/墙距标注，这里补跨类型净距。
 */
export function selectionMeasurements(input: MeasurementInput): MeasurementLabel[] {
  const { selection } = input
  const targets = collectMeasureTargets(input)
  const selected = targets.filter(target => {
    if (target.kind === 'furniture') return selection.furnitureIds.includes(target.id)
    if (target.kind === 'facility') return target.id === selection.facilityId
    if (target.kind === 'obstacle') return target.id === selection.obstacleId
    if (target.kind === 'region') return target.id === selection.regionId
    return target.id === selection.channelId
  })
  if (!selected.length) return []
  if (selected.length > 1) return pairwiseMeasurements(selected)

  const labels: MeasurementLabel[] = []
  const selectedChannel = selected[0]!.kind === 'channel' ? selected[0]! : null
  if (selectedChannel && selection.channelId) {
    const entry = input.channels.find(channel => channel.id === selection.channelId)
    labels.push(...channelSideFurniture(selectedChannel, targets, entry?.orientation || 'vertical'))
    for (const kind of ['facility', 'obstacle', 'region'] as const) {
      const label = nearestByKind(selected, targets, kind)
      if (label) labels.push(label)
    }
    return labels
  }

  for (const kind of ['furniture', 'facility', 'obstacle', 'region', 'channel'] as const) {
    const label = nearestByKind(selected, targets, kind)
    if (label) labels.push(label)
  }
  return labels
}

/** 持久连线标注：把两个对象的净距钉成常驻标注，随对象移动实时重算；端点缺失时隐藏。 */
export function linkAnnotationLabels(links: MeasureLinkObject[], targets: MeasureTarget[]): MeasurementLabel[] {
  const find = (kind: MeasureKind, id: string) => targets.find(target => target.kind === kind && target.id === id)
  const labels: MeasurementLabel[] = []
  for (const link of links) {
    const from = find(link.fromKind, link.fromId)
    const to = find(link.toKind, link.toId)
    if (!from || !to) continue
    const distance = targetDistance(from, to)
    const label = from.kind === 'furniture' && to.kind === 'furniture' ? '组内' : `${from.label}–${to.label}`
    labels.push(toLabel(link.id, to.kind, label, distance))
  }
  return labels
}
