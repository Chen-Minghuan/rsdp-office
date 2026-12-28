import type { OfficeObject, ZoneObject } from '~/types/office'
import type { LayoutExclusion } from '~/types/layoutPlanning'
import type { SpatialObstacle, SpatialObstacleKind } from '~/types/spatial'
import { createUuid } from '~/utils/uuid'
import { polygonBounds } from './geometry'

// 与 Java OfficeOpeningGeometry 的门洞长度契约一致，容差只吸收坐标投影尾差。
export const MIN_DOOR_OPENING_LENGTH_MM = 10
export const DEFAULT_SLIDING_DOOR_CLEARANCE_MM = 600
export const MIN_SLIDING_DOOR_CLEARANCE_MM = 100
export const MIN_DOUBLE_DOOR_LEAF_MM = 100

export function validDoorOpeningLength(lengthMm: number) {
  return Number.isFinite(lengthMm) && lengthMm >= MIN_DOOR_OPENING_LENGTH_MM - 1e-6
}

export function obstacleLabel(kind: SpatialObstacleKind) {
  return ({ COLUMN: '柱', SHAFT: '井道', NO_PLACEMENT: '禁放区', DOOR_OPENING: '门洞', DOOR_CLEARANCE: '门洞净空', DOUBLE_DOOR: '双开门', SLIDING_DOOR: '推拉门', WINDOW: '窗', OTHER: '固定障碍' } as const)[kind]
}

/** 窗的语义是中心线；1mm 标注带仅兼容既有 POLYGON 存储/校验，不代表实际窗厚。 */
export function windowLinePoints(obstacle: { geometry: { outer: Array<[number, number]> } }): Array<[number, number]> {
  const ring = obstacle.geometry.outer
  if (ring.length !== 4) return []
  const midpoint = (a: number[], b: number[]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const length = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1])
  return length(ring[0], ring[1]) >= length(ring[1], ring[2])
    ? [midpoint(ring[0], ring[3]), midpoint(ring[1], ring[2])]
    : [midpoint(ring[0], ring[1]), midpoint(ring[3], ring[2])]
}

export function windowLineObstacle(spaceId: string, start: { x: number; y: number }, end: { x: number; y: number }, obstacleId = createUuid()): SpatialObstacle | null {
  const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy)
  if (![start.x, start.y, end.x, end.y].every(Number.isFinite) || length < 1) return null
  const nx = -dy / length * 0.5, ny = dx / length * 0.5
  const outer: Array<[number, number]> = [[start.x + nx, start.y + ny], [end.x + nx, end.y + ny], [end.x - nx, end.y - ny], [start.x - nx, start.y - ny]]
  return { obstacleId, kind: 'WINDOW', spaceId, geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer, outerVertexIds: outer.map((_, index) => obstacleId + '-V-' + index), holes: [], holeVertexIds: [] }, excludesFloorArea: false, source: 'MANUAL' }
}

function windowWallEdges(zone: ZoneObject) {
  const ring = zone.reviewUnit === 'mm' ? zone.polygon?.map(([x, y]) => [x, -y]) : null
  return (ring || []).map((a, edgeIndex) => {
    const b = ring![(edgeIndex + 1) % ring!.length], length = Math.hypot(b[0] - a[0], b[1] - a[1])
    return { a, length, ux: (b[0] - a[0]) / length, uy: (b[1] - a[1]) / length, edgeIndex }
  }).filter(edge => Number.isFinite(edge.length) && edge.length >= 1)
}

function nearestWindowWall(zone: ZoneObject, point: { x: number; y: number }, minLength = 1) {
  return windowWallEdges(zone).filter(edge => edge.length + 0.001 >= minLength).map(edge => {
    const t = Math.max(0, Math.min(edge.length, (point.x - edge.a[0]) * edge.ux + (point.y - edge.a[1]) * edge.uy))
    return { ...edge, distance: Math.hypot(point.x - edge.a[0] - edge.ux * t, point.y - edge.a[1] - edge.uy * t) }
  }).sort((a, b) => a.distance - b.distance)[0]
}

/** 绘制起点选墙，终点投影到同一有限墙段；供窗与其他沿墙线型标注复用。 */
export function lineOnZoneWall(zone: ZoneObject, start: { x: number; y: number }, end: { x: number; y: number }): [[number, number], [number, number]] | null {
  const wall = nearestWindowWall(zone, start)
  if (!wall) return null
  const project = (p: { x: number; y: number }) => {
    const t = Math.max(0, Math.min(wall.length, (p.x - wall.a[0]) * wall.ux + (p.y - wall.a[1]) * wall.uy))
    return { x: wall.a[0] + t * wall.ux, y: wall.a[1] + t * wall.uy }
  }
  const a = project(start), b = project(end)
  if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return null
  return [[a.x, a.y], [b.x, b.y]]
}

/** 窗将共享的沿墙线包装为兼容既有障碍契约的 1mm 标注带。 */
export function windowOnWall(zone: ZoneObject, start: { x: number; y: number }, end: { x: number; y: number }, obstacleId = createUuid()) {
  const line = lineOnZoneWall(zone, start, end)
  return line ? windowLineObstacle(zone.id, { x: line[0][0], y: line[0][1] }, { x: line[1][0], y: line[1][1] }, obstacleId) : null
}

export function doorOpeningHasMinimumLength(obstacle: SpatialObstacle) {
  const [a, b] = windowLinePoints(obstacle)
  return !!a && !!b && validDoorOpeningLength(Math.hypot(b[0] - a[0], b[1] - a[1]))
}

/** 门洞是墙上有限开口线；1mm 标注带仅兼容 POLYGON 存储，不是避障面积。 */
export function doorOpeningOnWall(zone: ZoneObject, start: { x: number; y: number }, end: { x: number; y: number }, obstacleId = createUuid()): SpatialObstacle | null {
  const opening = windowOnWall(zone, start, end, obstacleId)
  return opening && doorOpeningHasMinimumLength(opening) ? { ...opening, kind: 'DOOR_OPENING' } : null
}

export function resizeWindowOnWall(zone: ZoneObject, obstacle: SpatialObstacle, lengthMm: number) {
  if (!['WINDOW', 'DOOR_OPENING'].includes(obstacle.kind)) return null
  const line = windowLinePoints(obstacle)
  if (line.length !== 2 || !Number.isFinite(lengthMm) || lengthMm < 1) return null
  if (obstacle.kind === 'DOOR_OPENING' && !validDoorOpeningLength(lengthMm)) return null
  const center = { x: (line[0][0] + line[1][0]) / 2, y: (line[0][1] + line[1][1]) / 2 }
  const wall = nearestWindowWall(zone, center)
  if (!wall || lengthMm > wall.length + 0.001) return null
  const offset = Math.max(lengthMm / 2, Math.min(wall.length - lengthMm / 2, (center.x - wall.a[0]) * wall.ux + (center.y - wall.a[1]) * wall.uy))
  const next = windowLineObstacle(zone.id, { x: wall.a[0] + (offset - lengthMm / 2) * wall.ux, y: wall.a[1] + (offset - lengthMm / 2) * wall.uy }, { x: wall.a[0] + (offset + lengthMm / 2) * wall.ux, y: wall.a[1] + (offset + lengthMm / 2) * wall.uy }, obstacle.obstacleId)
  return next ? { ...obstacle, geometry: next.geometry, excludesFloorArea: false } : null
}

function snapWindowToZone(zone: ZoneObject, obstacle: SpatialObstacle, toleranceMm: number) {
  const unchanged = { obstacle, snapped: false, edgeIndex: null as number | null }
  const line = windowLinePoints(obstacle)
  if (line.length !== 2 || toleranceMm <= 0 || Number.isNaN(toleranceMm)) return unchanged
  const length = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1])
  const center = { x: (line[0][0] + line[1][0]) / 2, y: (line[0][1] + line[1][1]) / 2 }
  const wall = nearestWindowWall(zone, center)
  if (!wall || wall.length + 0.001 < length || wall.distance > toleranceMm) return unchanged
  const next = resizeWindowOnWall(zone, obstacle, length)
  // 最近短墙不足以容纳整窗时不缩短窗或跳往另一墙面。
  if (!next) return unchanged
  return { obstacle: next, snapped: true, edgeIndex: wall.edgeIndex }
}

/** 将线段按窗贴墙规则吸附到空间最近且长度足够的墙边。 */
export function snapLineToZoneWall(
  zone: ZoneObject,
  start: [number, number],
  end: [number, number],
  toleranceMm = Infinity,
): [[number, number], [number, number]] | null {
  const temp = windowLineObstacle(zone.id, { x: start[0], y: start[1] }, { x: end[0], y: end[1] })
  if (!temp) return null
  const snapped = snapWindowToZone(zone, temp, toleranceMm)
  if (snapped.snapped) {
    const pts = windowLinePoints(snapped.obstacle)
    if (pts.length === 2) return [pts[0]!, pts[1]!]
  }
  const length = Math.hypot(end[0] - start[0], end[1] - start[1])
  const center = { x: (start[0] + end[0]) / 2, y: (start[1] + end[1]) / 2 }
  const wall = nearestWindowWall(zone, center, length)
  if (!wall || wall.distance > toleranceMm) return null
  const offset = Math.max(length / 2, Math.min(wall.length - length / 2, (center.x - wall.a[0]) * wall.ux + (center.y - wall.a[1]) * wall.uy))
  return [
    [wall.a[0] + (offset - length / 2) * wall.ux, wall.a[1] + (offset - length / 2) * wall.uy],
    [wall.a[0] + (offset + length / 2) * wall.ux, wall.a[1] + (offset + length / 2) * wall.uy],
  ]
}

export function rectangleObstacle(spaceId: string, kind: SpatialObstacleKind, start: { x: number; y: number }, end: { x: number; y: number }, obstacleId = createUuid()): SpatialObstacle | null {
  if (kind === 'DOOR_CLEARANCE') return doorClearanceObstacle(spaceId, start, end, obstacleId)
  const minX = Math.min(start.x, end.x), maxX = Math.max(start.x, end.x)
  const minY = Math.min(start.y, end.y), maxY = Math.max(start.y, end.y)
  if (![minX, minY, maxX, maxY].every(Number.isFinite) || maxX - minX < 1 || maxY - minY < 1) return null
  const outer: Array<[number, number]> = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
  return {
    obstacleId, kind, spaceId,
    geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer, outerVertexIds: outer.map((_, index) => obstacleId + '-V-' + index), holes: [], holeVertexIds: [] },
    excludesFloorArea: kind === 'COLUMN' || kind === 'SHAFT', source: 'MANUAL',
  }
}

function doorSectorObstacle(spaceId: string, hinge: { x: number; y: number }, leaf: { x: number; y: number }, opening: { x: number; y: number }, radius: number, obstacleId: string): SpatialObstacle | null {
  if (![hinge.x, hinge.y, leaf.x, leaf.y, opening.x, opening.y, radius].every(Number.isFinite) || radius < 1 || Math.hypot(leaf.x, leaf.y) < 0.001 || Math.hypot(opening.x, opening.y) < 0.001) return null
  const startAngle = Math.atan2(leaf.y, leaf.x)
  const sweep = (Math.sin(Math.atan2(opening.y, opening.x) - startAngle) >= 0 ? 1 : -1) * Math.PI / 2
  const outer: Array<[number, number]> = [[hinge.x, hinge.y]]
  for (let index = 0; index <= 16; index++) {
    const angle = startAngle + sweep * index / 16
    outer.push([hinge.x + radius * Math.cos(angle), hinge.y + radius * Math.sin(angle)])
  }
  return {
    obstacleId, kind: 'DOOR_CLEARANCE', spaceId,
    geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer, outerVertexIds: outer.map((_, index) => obstacleId + '-V-' + index), holes: [], holeVertexIds: [] },
    excludesFloorArea: false, source: 'MANUAL',
  }
}

function doorParts(obstacle: SpatialObstacle) {
  const hinge = obstacle.geometry.outer[0], first = obstacle.geometry.outer[1], last = obstacle.geometry.outer.at(-1)
  if (!hinge || !first || !last) return null
  const leaf = { x: first[0] - hinge[0], y: first[1] - hinge[1] }
  const opening = { x: last[0] - hinge[0], y: last[1] - hinge[1] }
  const radius = Math.hypot(leaf.x, leaf.y)
  return radius >= 1 ? { hinge: { x: hinge[0], y: hinge[1] }, leaf, opening, radius } : null
}

function singleDoorHostWall(zone: ZoneObject, parts: NonNullable<ReturnType<typeof doorParts>>) {
  const hinge: RingPoint = [parts.hinge.x, parts.hinge.y]
  const edges = windowWallEdges(zone)
  for (const vector of [parts.leaf, parts.opening]) {
    const tip: RingPoint = [hinge[0] + vector.x, hinge[1] + vector.y]
    const host = edges.find(edge => {
      const start = edge.a as RingPoint
      const end: RingPoint = [start[0] + edge.length * edge.ux, start[1] + edge.length * edge.uy]
      return pointOnFiniteWall(hinge, start, end) && pointOnFiniteWall(tip, start, end)
    })
    if (host) return { ...host, distance: 0 }
  }
  return nearestWindowWall(zone, parts.hinge)
}

export function resizeDoorClearance(obstacle: SpatialObstacle, radiusMm: number): SpatialObstacle | null {
  const parts = doorParts(obstacle)
  const next = parts ? doorSectorObstacle(obstacle.spaceId!, parts.hinge, parts.leaf, parts.opening, radiusMm, obstacle.obstacleId) : null
  return next ? { ...obstacle, geometry: next.geometry } : null
}

export function rotateDoorClearance(obstacle: SpatialObstacle): SpatialObstacle | null {
  const parts = doorParts(obstacle)
  const next = parts ? doorSectorObstacle(obstacle.spaceId!, parts.hinge,
    { x: -parts.leaf.y, y: parts.leaf.x }, { x: -parts.opening.y, y: parts.opening.x }, parts.radius, obstacle.obstacleId) : null
  return next ? { ...obstacle, geometry: next.geometry } : null
}

/** 以铰链为原点按画布轴镜像；调用方必须在保存前重新进行有限墙段校验。 */
export function mirrorDoorClearance(obstacle: SpatialObstacle, axis: 'x' | 'y'): SpatialObstacle | null {
  const parts = doorParts(obstacle)
  if (!parts) return null
  const reflect = (vector: { x: number; y: number }) => axis === 'x' ? { x: -vector.x, y: vector.y } : { x: vector.x, y: -vector.y }
  const next = doorSectorObstacle(obstacle.spaceId!, parts.hinge, reflect(parts.leaf), reflect(parts.opening), parts.radius, obstacle.obstacleId)
  return next ? { ...obstacle, geometry: next.geometry } : null
}

/** 连续复制：几何、来源和尺寸不变，但对象 ID 与所有顶点 ID 必须独立。 */
export function duplicateObstacle(obstacle: SpatialObstacle, obstacleId = createUuid()): SpatialObstacle {
  const outer = obstacle.geometry.outer.map(([x, y]): [number, number] => [x, y])
  return {
    ...obstacle,
    obstacleId,
    geometry: {
      ...obstacle.geometry,
      outer,
      outerVertexIds: outer.map((_, index) => obstacleId + '-V-' + index),
      holes: obstacle.geometry.holes.map(ring => ring.map(([x, y]): [number, number] => [x, y])),
      holeVertexIds: obstacle.geometry.holeVertexIds.map(ring => [...ring]),
    },
  }
}

export function doorClearanceObstacle(spaceId: string, hinge: { x: number; y: number }, end: { x: number; y: number }, obstacleId = createUuid()): SpatialObstacle | null {
  const dx = end.x - hinge.x, dy = end.y - hinge.y, radius = Math.max(Math.abs(dx), Math.abs(dy))
  if (![hinge.x, hinge.y, end.x, end.y, radius].every(Number.isFinite) || Math.abs(dx) < 1 || Math.abs(dy) < 1 || radius < 1) return null
  return doorSectorObstacle(spaceId, hinge, { x: dx > 0 ? 1 : -1, y: 0 }, { x: 0, y: dy > 0 ? 1 : -1 }, radius, obstacleId)
}

export function obstacleRing(zone: ZoneObject, obstacle: SpatialObstacle): Array<[number, number]> {
  const factor = zone.reviewUnit === 'mm' ? -1 : 1
  return obstacle.geometry.outer.map(([x, y]) => [x, y * factor])
}

export function obstacleExclusion(zone: ZoneObject, obstacle: SpatialObstacle): LayoutExclusion | null {
  const bounds = polygonBounds({ type: 'POLYGON', coordinateSystem: zone.reviewUnit === 'mm' ? 'WORLD_MM' : 'SOURCE_PAGE', outer: obstacleRing(zone, obstacle), outerVertexIds: [], holes: [], holeVertexIds: [] })
  if (!bounds) return null
  const polygon = obstacleRing(zone, obstacle)
  return { id: obstacle.obstacleId, label: obstacle.label || obstacleLabel(obstacle.kind), x: bounds.minX, y: bounds.minY, w: bounds.maxX - bounds.minX, h: bounds.maxY - bounds.minY, polygon }
}

/** 排版避障只认有实际占地/净空的约束；门洞开口线与窗均不扣面积、不阻挡家具。 */
export function zoneLayoutExclusions(zone: ZoneObject): LayoutExclusion[] {
  return (zone.obstacles || []).filter(obstacle => !['WINDOW', 'DOOR_OPENING'].includes(obstacle.kind)).map(obstacle => obstacleExclusion(zone, obstacle)).filter((area): area is LayoutExclusion => !!area)
}

/** 旧排版面板预留区域（layoutPreferences.exclusions）迁移为 NO_PLACEMENT 建筑约束；返回发生实际几何迁移的空间 ID。 */
export function migrateLayoutExclusions(objects: OfficeObject[]) {
  const changedZoneIds: string[] = []
  for (const object of objects) {
    if (object.kind !== 'zone') continue
    const zone = object as ZoneObject
    const preferences = zone.layoutPreferences
    if (!preferences || !('exclusions' in preferences)) continue
    const exclusions = Array.isArray(preferences.exclusions) ? preferences.exclusions : []
    delete preferences.exclusions
    if (!exclusions.length) continue
    const factor = zone.reviewUnit === 'mm' ? -1 : 1
    const obstacles = [...(zone.obstacles || [])]
    for (const area of exclusions) {
      if (![area.x, area.y, area.w, area.h].every(Number.isFinite) || area.w <= 0 || area.h <= 0) continue
      if (obstacles.some(item => item.obstacleId === area.id)) continue
      const obstacle = rectangleObstacle(zone.id, 'NO_PLACEMENT', { x: area.x, y: area.y * factor }, { x: area.x + area.w, y: (area.y + area.h) * factor }, area.id || createUuid())
      if (!obstacle) continue
      if (area.label) obstacle.label = area.label
      obstacles.push(obstacle)
    }
    zone.obstacles = obstacles
    changedZoneIds.push(zone.id)
  }
  return changedZoneIds
}

export function migrateLegacyDoorClearances(objects: OfficeObject[]) {
  const changedZoneIds: string[] = []
  for (const object of objects) {
    if (object.kind !== 'zone' || !object.polygon?.length) continue
    const roomBounds = polygonBounds({ type: 'POLYGON', coordinateSystem: 'SOURCE_PAGE', outer: object.polygon, outerVertexIds: [], holes: [], holeVertexIds: [] })
    if (!roomBounds) continue
    const roomCenter = { x: (roomBounds.minX + roomBounds.maxX) / 2, y: -(roomBounds.minY + roomBounds.maxY) / 2 }
    object.obstacles = object.obstacles?.map(obstacle => {
      if (obstacle.kind !== 'DOOR_CLEARANCE' || obstacle.geometry.outer.length !== 4) return obstacle
      const bounds = polygonBounds(obstacle.geometry)
      if (!bounds) return obstacle
      const corners: Array<[number, number]> = [[bounds.minX, bounds.minY], [bounds.maxX, bounds.minY], [bounds.maxX, bounds.maxY], [bounds.minX, bounds.maxY]]
      const hinge = corners.sort((a, b) => Math.hypot(b[0] - roomCenter.x, b[1] - roomCenter.y) - Math.hypot(a[0] - roomCenter.x, a[1] - roomCenter.y))[0]
      const signX = roomCenter.x === hinge[0] ? hinge[0] === bounds.minX ? 1 : -1 : Math.sign(roomCenter.x - hinge[0])
      const signY = roomCenter.y === hinge[1] ? hinge[1] === bounds.minY ? 1 : -1 : Math.sign(roomCenter.y - hinge[1])
      const radius = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
      const migrated = doorClearanceObstacle(obstacle.spaceId!, { x: hinge[0], y: hinge[1] }, { x: hinge[0] + signX * radius, y: hinge[1] + signY * radius }, obstacle.obstacleId)
      if (!migrated) return obstacle
      migrated.source = obstacle.source || 'MANUAL'
      if (!changedZoneIds.includes(object.id)) changedZoneIds.push(object.id)
      return migrated
    })
  }
  return changedZoneIds
}

type RingPoint = [number, number]

function ringCross(a: RingPoint, b: RingPoint, c: RingPoint) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function properSegmentCross(a: RingPoint, b: RingPoint, c: RingPoint, d: RingPoint) {
  return ringCross(a, b, c) * ringCross(a, b, d) < 0 && ringCross(c, d, a) * ringCross(c, d, b) < 0
}

function collinearSegmentOverlap(a: RingPoint, b: RingPoint, c: RingPoint, d: RingPoint) {
  if (Math.abs(ringCross(a, b, c)) > 0.001 || Math.abs(ringCross(a, b, d)) > 0.001) return false
  const axis = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 0 : 1
  return Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) - Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis])) > 0.01
}

function ringEdgeConflict(a: RingPoint, b: RingPoint, c: RingPoint, d: RingPoint) {
  return properSegmentCross(a, b, c, d) || collinearSegmentOverlap(a, b, c, d)
}

function pointInRing(point: RingPoint, ring: RingPoint[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

function ringsConflict(a: RingPoint[], b: RingPoint[]) {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    if (ringEdgeConflict(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!)) return true
  }
  return pointInRing(a[0]!, b) || pointInRing(b[0]!, a)
}

function pointOnFiniteWall(point: RingPoint, a: RingPoint, b: RingPoint) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const length2 = dx * dx + dy * dy
  if (length2 < 1) return false
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length2))
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy) <= 0.001
}

/** 两条径向边都可成为真实墙边：凸/直角墙角不得把另一条贴墙边误判为穿越。 */
function doorAttachedWallEdges(zone: ZoneObject, obstacle: SpatialObstacle, hostEdgeIndex: number) {
  const attached = new Set<number>([hostEdgeIndex])
  const room = (zone.polygon || []).map(([x, y]): RingPoint => [x, -y])
  if (obstacle.kind === 'DOUBLE_DOOR') {
    const parts = doubleDoorParts(obstacle)
    if (!parts) return attached
    const pairs: Array<[RingPoint, RingPoint]> = [
      [parts.wallStart, parts.wallEnd],
      [parts.wallStart, parts.leftTip],
      [parts.wallEnd, parts.rightTip],
    ]
    room.forEach((a, index) => {
      const b = room[(index + 1) % room.length]!
      if (pairs.some(([p, q]) => pointOnFiniteWall(p, a, b) && pointOnFiniteWall(q, a, b))) attached.add(index)
    })
    return attached
  }
  const parts = doorParts(obstacle)
  if (!parts) return attached
  const ends = [parts.leaf, parts.opening].map(vector => [parts.hinge.x + vector.x, parts.hinge.y + vector.y] as RingPoint)
  const hinge: RingPoint = [parts.hinge.x, parts.hinge.y]
  room.forEach((a, index) => {
    const b = room[(index + 1) % room.length]!
    if (ends.some(end => pointOnFiniteWall(hinge, a, b) && pointOnFiniteWall(end, a, b))) attached.add(index)
  })
  return attached
}

/** 凹墙和窗共同限制门洞：除真实贴附墙段外不得穿越其他墙边，也不得与窗带相交。 */
function doorFitsZone(zone: ZoneObject, obstacle: SpatialObstacle, hostEdgeIndex: number) {
  const room = (zone.polygon || []).map(([x, y]): RingPoint => [x, -y])
  const door = obstacle.geometry.outer as RingPoint[]
  const attached = doorAttachedWallEdges(zone, obstacle, hostEdgeIndex)
  for (let index = 0; index < room.length; index++) {
    if (attached.has(index)) continue
    const a = room[index]!, b = room[(index + 1) % room.length]!
    for (let i = 0; i < door.length; i++) {
      if (ringEdgeConflict(a, b, door[i]!, door[(i + 1) % door.length]!)) return false
    }
  }
  return !(zone.obstacles || []).filter(item => item.kind === 'WINDOW').some(item => ringsConflict(door, item.geometry.outer as RingPoint[]))
}

function fitWallDoor(zone: ZoneObject, wall: ReturnType<typeof nearestWindowWall>, hinge: { x: number; y: number }, t: number, leafDirection: number, openingDirection: number, requestedRadius: number, obstacleId: string, preserveRadius = false) {
  if (!wall) return null
  const available = leafDirection > 0 ? wall.length - t : t
  if (preserveRadius && requestedRadius > available + 1e-6) return null
  const maximum = preserveRadius ? requestedRadius : Math.min(requestedRadius, available)
  if (maximum < 1) return null
  const normal = { x: -wall.uy, y: wall.ux }
  const create = (radius: number) => doorSectorObstacle(zone.id, hinge,
    { x: wall.ux * leafDirection, y: wall.uy * leafDirection },
    { x: normal.x * openingDirection, y: normal.y * openingDirection }, radius, obstacleId)
  const direct = create(maximum)
  if (direct && doorFitsZone(zone, direct, wall.edgeIndex)) return direct
  if (preserveRadius) return null
  let low = 0, high = maximum
  for (let iteration = 0; iteration < 24; iteration++) {
    const middle = (low + high) / 2
    const candidate = create(middle)
    if (candidate && doorFitsZone(zone, candidate, wall.edgeIndex)) low = middle
    else high = middle
  }
  return low >= 1 ? create(low) : null
}

/** 门洞强制贴墙：铰链投影到最近墙段，门扇沿墙、净空朝内或朝外，门宽受墙段剩余长度限制。 */
export function doorOnWall(zone: ZoneObject, hinge: { x: number; y: number }, end: { x: number; y: number }, obstacleId = createUuid()): SpatialObstacle | null {
  const wall = nearestWindowWall(zone, hinge)
  if (!wall) return null
  const t = Math.max(0, Math.min(wall.length, (hinge.x - wall.a[0]) * wall.ux + (hinge.y - wall.a[1]) * wall.uy))
  const snapped = { x: wall.a[0] + t * wall.ux, y: wall.a[1] + t * wall.uy }
  const drag = { x: end.x - hinge.x, y: end.y - hinge.y }
  const radius = Math.max(Math.abs(drag.x), Math.abs(drag.y))
  if (!Number.isFinite(radius) || radius < 1) return null
  const leafDirection = drag.x * wall.ux + drag.y * wall.uy >= 0 ? 1 : -1
  const normal = { x: -wall.uy, y: wall.ux }
  const openingDirection = drag.x * normal.x + drag.y * normal.y >= 0 ? 1 : -1
  return fitWallDoor(zone, wall, snapped, t, leafDirection, openingDirection, radius, obstacleId)
}

/** 移动已有门洞：目标墙可以任意旋转，但“内开/外开”继承旧墙，不能由新旧墙夹角重新猜测。 */
export function moveDoorOnWall(zone: ZoneObject, obstacle: SpatialObstacle, dx: number, dy: number): SpatialObstacle | null {
  const source = doorParts(obstacle)
  const moved = moveObstacle(obstacle, dx, dy)
  const target = doorParts(moved)
  if (!source || !target || zone.reviewUnit !== 'mm') return null
  const sourceWall = singleDoorHostWall(zone, source)
  const targetWall = nearestWindowWall(zone, target.hinge)
  if (!sourceWall || !targetWall) return null
  const room = (zone.polygon || []).map(([x, y]): RingPoint => [x, -y])
  const normal = (wall: NonNullable<ReturnType<typeof nearestWindowWall>>) => ({ x: -wall.uy, y: wall.ux })
  const plusSideInside = (wall: NonNullable<ReturnType<typeof nearestWindowWall>>) => {
    const n = normal(wall)
    return pointInRing([wall.a[0] + wall.ux * wall.length / 2 + n.x, wall.a[1] + wall.uy * wall.length / 2 + n.y], room)
  }
  const sourceNormal = normal(sourceWall)
  const sourceOpensInside = plusSideInside(sourceWall) === (source.opening.x * sourceNormal.x + source.opening.y * sourceNormal.y >= 0)
  const openingDirection = plusSideInside(targetWall) === sourceOpensInside ? 1 : -1
  const leafProjection = source.leaf.x * targetWall.ux + source.leaf.y * targetWall.uy
  const dragProjection = dx * targetWall.ux + dy * targetWall.uy
  const leafDirection = Math.abs(leafProjection) > 0.001 ? Math.sign(leafProjection) : Math.abs(dragProjection) > 0.001 ? Math.sign(dragProjection) : 1
  const t = Math.max(0, Math.min(targetWall.length, (target.hinge.x - targetWall.a[0]) * targetWall.ux + (target.hinge.y - targetWall.a[1]) * targetWall.uy))
  const hinge = { x: targetWall.a[0] + t * targetWall.ux, y: targetWall.a[1] + t * targetWall.uy }
  // 铰链位于墙段端点时，拖动分量可能指向墙外；改用仍有有限长度的另一方向，而不是误报整扇门无法贴墙。
  const preferredAvailable = leafDirection > 0 ? targetWall.length - t : t
  const effectiveLeafDirection = preferredAvailable >= 1 ? leafDirection : -leafDirection
  const next = fitWallDoor(zone, targetWall, hinge, t, effectiveLeafDirection, openingDirection, source.radius, obstacle.obstacleId)
  return next ? { ...obstacle, geometry: next.geometry } : null
}

/** 门洞贴墙吸附：保留门宽和开启方向，铰链上墙后使一条门边与墙段平行。 */
function snapDoorToZone(zone: ZoneObject, obstacle: SpatialObstacle, toleranceMm: number, preserveRadius: boolean) {
  const unchanged = { obstacle, snapped: false, edgeIndex: null as number | null }
  const parts = doorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm' || toleranceMm <= 0 || Number.isNaN(toleranceMm)) return unchanged
  const wall = nearestWindowWall(zone, parts.hinge)
  if (!wall || wall.distance > toleranceMm) return unchanged
  const t = Math.max(0, Math.min(wall.length, (parts.hinge.x - wall.a[0]) * wall.ux + (parts.hinge.y - wall.a[1]) * wall.uy))
  const hinge = { x: wall.a[0] + t * wall.ux, y: wall.a[1] + t * wall.uy }
  const firstProjection = Math.abs(parts.leaf.x * wall.ux + parts.leaf.y * wall.uy)
  const lastProjection = Math.abs(parts.opening.x * wall.ux + parts.opening.y * wall.uy)
  const along = lastProjection > firstProjection ? parts.opening : parts.leaf
  const across = lastProjection > firstProjection ? parts.leaf : parts.opening
  const leafDirection = along.x * wall.ux + along.y * wall.uy >= 0 ? 1 : -1
  const normal = { x: -wall.uy, y: wall.ux }
  const openingDirection = across.x * normal.x + across.y * normal.y >= 0 ? 1 : -1
  const next = fitWallDoor(zone, wall, hinge, t, leafDirection, openingDirection, parts.radius, obstacle.obstacleId, preserveRadius)
  if (!next) return unchanged
  return { obstacle: { ...obstacle, geometry: next.geometry }, snapped: true, edgeIndex: wall.edgeIndex }
}

export function moveObstacle(obstacle: SpatialObstacle, dx: number, dy: number): SpatialObstacle {
  return {
    ...obstacle,
    geometry: {
      ...obstacle.geometry,
      outer: obstacle.geometry.outer.map(([x, y]) => [x + dx, y + dy]),
      holes: obstacle.geometry.holes.map(ring => ring.map(([x, y]) => [x + dx, y + dy])),
    },
  }
}

export function snapObstacleToZone(zone: ZoneObject, obstacle: SpatialObstacle, toleranceMm: number, { preserveDoorRadius = false } = {}) {
  if (obstacle.kind === 'WINDOW' || obstacle.kind === 'DOOR_OPENING') return snapWindowToZone(zone, obstacle, toleranceMm)
  if (obstacle.kind === 'DOOR_CLEARANCE') return snapDoorToZone(zone, obstacle, toleranceMm, preserveDoorRadius)
  if (obstacle.kind === 'DOUBLE_DOOR') return snapDoubleDoorToZone(zone, obstacle, toleranceMm)
  if (obstacle.kind === 'SLIDING_DOOR') return snapSlidingDoorToZone(zone, obstacle, toleranceMm)
  const unchanged = { obstacle, snapped: false, edgeIndex: null as number | null }
  if (!['COLUMN', 'SHAFT', 'WINDOW'].includes(obstacle.kind) || obstacle.geometry.outer.length !== 4 || zone.reviewUnit !== 'mm' || !Number.isFinite(toleranceMm) || toleranceMm <= 0) return unchanged
  const bounds = polygonBounds(obstacle.geometry), ring = zone.polygon?.map(([x, y]): [number, number] => [x, -y])
  if (!bounds || !ring?.length) return unchanged
  let candidate: { distance: number; dx: number; dy: number; edgeIndex: number } | null = null
  const offer = (distance: number, dx: number, dy: number, edgeIndex: number) => {
    if (distance <= toleranceMm && (!candidate || distance < candidate.distance)) candidate = { distance, dx, dy, edgeIndex }
  }
  for (let index = 0; index < ring.length; index++) {
    const start = ring[index], end = ring[(index + 1) % ring.length]
    if (Math.abs(start[0] - end[0]) < 0.001 && Math.abs(start[1] - end[1]) > 1) {
      const minY = Math.min(start[1], end[1]), maxY = Math.max(start[1], end[1])
      if (bounds.maxY < minY - 0.001 || bounds.minY > maxY + 0.001) continue
      offer(Math.abs(bounds.minX - start[0]), start[0] - bounds.minX, 0, index)
      offer(Math.abs(bounds.maxX - start[0]), start[0] - bounds.maxX, 0, index)
    } else if (Math.abs(start[1] - end[1]) < 0.001 && Math.abs(start[0] - end[0]) > 1) {
      const minX = Math.min(start[0], end[0]), maxX = Math.max(start[0], end[0])
      if (bounds.maxX < minX - 0.001 || bounds.minX > maxX + 0.001) continue
      offer(Math.abs(bounds.minY - start[1]), 0, start[1] - bounds.minY, index)
      offer(Math.abs(bounds.maxY - start[1]), 0, start[1] - bounds.maxY, index)
    }
  }
  if (!candidate) return unchanged
  return { obstacle: moveObstacle(obstacle, candidate.dx, candidate.dy), snapped: true, edgeIndex: candidate.edgeIndex }
}

export function reshapeObstacle(obstacle: SpatialObstacle, handle: string, point: { x: number; y: number }): SpatialObstacle | null {
  let next: SpatialObstacle | null = null
  if (obstacle.kind === 'DOOR_CLEARANCE') {
    const parts = doorParts(obstacle)
    if (!parts) return null
    next = resizeDoorClearance(obstacle, Math.hypot(point.x - parts.hinge.x, point.y - parts.hinge.y))
  } else if (obstacle.kind === 'SLIDING_DOOR' && handle === 'depth') {
    const parts = slidingDoorParts(obstacle)
    if (!parts) return null
    const rawDepth = (point.x - parts.wallStart[0]) * parts.nx + (point.y - parts.wallStart[1]) * parts.ny
    const nextDepth = Math.max(MIN_SLIDING_DOOR_CLEARANCE_MM, Math.round(rawDepth))
    next = buildSlidingDoorObstacle(obstacle.spaceId!, parts.wallStart, parts.wallEnd, { x: parts.nx, y: parts.ny }, nextDepth, obstacle.obstacleId)
  } else {
    if (obstacle.geometry.outer.length !== 4) return null
    const index = Number(handle), anchor = obstacle.geometry.outer[(index + 2) % 4]
    if (!Number.isInteger(index) || index < 0 || index > 3 || !anchor) return null
    next = rectangleObstacle(obstacle.spaceId!, obstacle.kind, { x: anchor[0], y: anchor[1] }, point, obstacle.obstacleId)
  }
  if (!next) return null
  next.source = obstacle.source
  next.excludesFloorArea = obstacle.excludesFloorArea
  return next
}

export interface DoubleDoorParts {
  wallStart: [number, number]
  wallEnd: [number, number]
  leftTip: [number, number]
  rightTip: [number, number]
  leftWidthMm: number
  rightWidthMm: number
  totalWidthMm: number
  ux: number
  uy: number
  nx: number
  ny: number
}

export function doubleDoorParts(obstacle: SpatialObstacle): DoubleDoorParts | null {
  if (obstacle.kind !== 'DOUBLE_DOOR') return null
  const outer = obstacle.geometry.outer
  if (outer.length < 6) return null
  const wallStart = outer[0]! as [number, number]
  const leftTip = outer[1]! as [number, number]
  const rightTip = outer[outer.length - 2]! as [number, number]
  const wallEnd = outer[outer.length - 1]! as [number, number]
  const dx = wallEnd[0] - wallStart[0], dy = wallEnd[1] - wallStart[1]
  const totalWidthMm = Math.hypot(dx, dy)
  const leftWidthMm = Math.hypot(leftTip[0] - wallStart[0], leftTip[1] - wallStart[1])
  const rightWidthMm = Math.hypot(rightTip[0] - wallEnd[0], rightTip[1] - wallEnd[1])
  if (!Number.isFinite(totalWidthMm) || totalWidthMm < MIN_DOUBLE_DOOR_LEAF_MM * 2 - 1e-6) return null
  if (!Number.isFinite(leftWidthMm) || leftWidthMm < 1 || !Number.isFinite(rightWidthMm) || rightWidthMm < 1) return null
  return {
    wallStart, wallEnd, leftTip, rightTip,
    leftWidthMm, rightWidthMm, totalWidthMm,
    ux: dx / totalWidthMm, uy: dy / totalWidthMm,
    nx: (leftTip[0] - wallStart[0]) / leftWidthMm,
    ny: (leftTip[1] - wallStart[1]) / leftWidthMm,
  }
}

function buildDoubleDoorObstacle(
  spaceId: string,
  wallStart: [number, number],
  wallEnd: [number, number],
  normal: { x: number; y: number },
  leftWidthMm: number,
  rightWidthMm: number,
  obstacleId = createUuid(),
): SpatialObstacle | null {
  const dx = wallEnd[0] - wallStart[0], dy = wallEnd[1] - wallStart[1]
  const total = Math.hypot(dx, dy)
  if (!Number.isFinite(leftWidthMm) || !Number.isFinite(rightWidthMm)
    || leftWidthMm < MIN_DOUBLE_DOOR_LEAF_MM - 1e-6 || rightWidthMm < MIN_DOUBLE_DOOR_LEAF_MM - 1e-6
    || total < 1) return null
  const ux = dx / total, uy = dy / total
  const segments = 16
  // Bridge vertex stays slightly off the wall segment so the 35-point ring is strictly non-self-intersecting.
  const bridgeOffset = Math.min(1, Math.min(leftWidthMm, rightWidthMm) * 0.05)
  const outer: Array<[number, number]> = [[wallStart[0], wallStart[1]]]
  for (let i = 0; i < segments; i++) {
    const theta = (Math.PI / 2) * (i / segments)
    const c = Math.cos(theta), s = Math.sin(theta)
    outer.push([
      wallStart[0] + ux * (leftWidthMm * s) + normal.x * (leftWidthMm * c),
      wallStart[1] + uy * (leftWidthMm * s) + normal.y * (leftWidthMm * c),
    ])
  }
  outer.push([
    wallStart[0] + ux * leftWidthMm + normal.x * bridgeOffset,
    wallStart[1] + uy * leftWidthMm + normal.y * bridgeOffset,
  ])
  for (let i = segments - 1; i >= 0; i--) {
    const theta = (Math.PI / 2) * (i / segments)
    const c = Math.cos(theta), s = Math.sin(theta)
    outer.push([
      wallEnd[0] - ux * (rightWidthMm * s) + normal.x * (rightWidthMm * c),
      wallEnd[1] - uy * (rightWidthMm * s) + normal.y * (rightWidthMm * c),
    ])
  }
  outer.push([wallEnd[0], wallEnd[1]])
  return {
    obstacleId,
    kind: 'DOUBLE_DOOR',
    spaceId,
    geometry: {
      type: 'POLYGON',
      coordinateSystem: 'WORLD_MM',
      outer,
      outerVertexIds: outer.map((_, index) => obstacleId + '-V-' + index),
      holes: [],
      holeVertexIds: [],
    },
    excludesFloorArea: false,
    source: 'MANUAL',
  }
}

/** 双开门贴墙生成：沿墙线段生成两个四分之一圆扇形（默认等宽，可通过 ratio 设为子母门）。 */
export function doubleDoorOnWall(
  zone: ZoneObject,
  start: { x: number; y: number },
  end: { x: number; y: number },
  ratio = 0.5,
  obstacleId = createUuid(),
): SpatialObstacle | null {
  if (zone.reviewUnit !== 'mm') return null
  const line = lineOnZoneWall(zone, start, end)
  if (!line) return null
  const total = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1])
  const clampedRatio = Math.max(0.1, Math.min(0.9, ratio))
  const leftWidthMm = total * clampedRatio
  const rightWidthMm = total - leftWidthMm
  if (leftWidthMm < MIN_DOUBLE_DOOR_LEAF_MM - 1e-6 || rightWidthMm < MIN_DOUBLE_DOOR_LEAF_MM - 1e-6) return null
  const mid = { x: (line[0][0] + line[1][0]) / 2, y: (line[0][1] + line[1][1]) / 2 }
  const wall = nearestWindowWall(zone, mid)
  if (!wall) return null
  const normal = inwardNormalForWall(zone, wall)
  const candidate = buildDoubleDoorObstacle(zone.id, line[0], line[1], normal, leftWidthMm, rightWidthMm, obstacleId)
  if (!candidate || !doorFitsZone(zone, candidate, wall.edgeIndex)) return null
  return candidate
}

function snapDoubleDoorToZone(zone: ZoneObject, obstacle: SpatialObstacle, toleranceMm: number) {
  const unchanged = { obstacle, snapped: false, edgeIndex: null as number | null }
  const parts = doubleDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm' || toleranceMm <= 0 || Number.isNaN(toleranceMm)) return unchanged
  const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const wall = nearestWindowWall(zone, mid, parts.totalWidthMm)
  if (!wall || wall.distance > toleranceMm) return unchanged
  const offset = Math.max(parts.totalWidthMm / 2, Math.min(wall.length - parts.totalWidthMm / 2, (mid.x - wall.a[0]) * wall.ux + (mid.y - wall.a[1]) * wall.uy))
  const startPt = pointOnWallWorld(wall, offset - parts.totalWidthMm / 2)
  const endPt = pointOnWallWorld(wall, offset + parts.totalWidthMm / 2)
  const n = { x: -wall.uy, y: wall.ux }
  const sideSign = parts.nx * n.x + parts.ny * n.y >= 0 ? 1 : -1
  const next = buildDoubleDoorObstacle(zone.id, startPt, endPt, { x: n.x * sideSign, y: n.y * sideSign }, parts.leftWidthMm, parts.rightWidthMm, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return unchanged
  return { obstacle: { ...obstacle, geometry: next.geometry, excludesFloorArea: false }, snapped: true, edgeIndex: wall.edgeIndex }
}

/** 沿墙拖动双开门：保持左右扇宽（含子母门比例）与内外开向。 */
export function moveDoubleDoorOnWall(zone: ZoneObject, obstacle: SpatialObstacle, dx: number, dy: number): SpatialObstacle | null {
  const parts = doubleDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm') return null
  const oldMid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const sourceWall = nearestWindowWall(zone, oldMid)
  const targetMid = { x: oldMid.x + dx, y: oldMid.y + dy }
  const targetWall = nearestWindowWall(zone, targetMid, parts.totalWidthMm)
  if (!sourceWall || !targetWall) return null
  const sourceInward = inwardNormalForWall(zone, sourceWall)
  const isInward = parts.nx * sourceInward.x + parts.ny * sourceInward.y >= 0
  const targetInward = inwardNormalForWall(zone, targetWall)
  const normal = isInward ? targetInward : { x: -targetInward.x, y: -targetInward.y }
  const offset = Math.max(parts.totalWidthMm / 2, Math.min(targetWall.length - parts.totalWidthMm / 2, (targetMid.x - targetWall.a[0]) * targetWall.ux + (targetMid.y - targetWall.a[1]) * targetWall.uy))
  const startPt = pointOnWallWorld(targetWall, offset - parts.totalWidthMm / 2)
  const endPt = pointOnWallWorld(targetWall, offset + parts.totalWidthMm / 2)
  const next = buildDoubleDoorObstacle(zone.id, startPt, endPt, normal, parts.leftWidthMm, parts.rightWidthMm, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, targetWall.edgeIndex)) return null
  return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
}

/** 独立调整双开门左扇宽与右扇宽（支持子母门），保持中心在当前墙段内。 */
export function resizeDoubleDoor(zone: ZoneObject, obstacle: SpatialObstacle, leftWidthMm: number, rightWidthMm: number): SpatialObstacle | null {
  const parts = doubleDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm') return null
  if (!Number.isFinite(leftWidthMm) || !Number.isFinite(rightWidthMm)
    || leftWidthMm < MIN_DOUBLE_DOOR_LEAF_MM - 1e-6 || rightWidthMm < MIN_DOUBLE_DOOR_LEAF_MM - 1e-6) return null
  const total = leftWidthMm + rightWidthMm
  const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const wall = nearestWindowWall(zone, mid)
  if (!wall || total > wall.length + 0.001) return null
  const offset = Math.max(total / 2, Math.min(wall.length - total / 2, (mid.x - wall.a[0]) * wall.ux + (mid.y - wall.a[1]) * wall.uy))
  const startPt = pointOnWallWorld(wall, offset - total / 2)
  const endPt = pointOnWallWorld(wall, offset + total / 2)
  const next = buildDoubleDoorObstacle(zone.id, startPt, endPt, { x: parts.nx, y: parts.ny }, leftWidthMm, rightWidthMm, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return null
  return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
}

/** 切换双开门内外开向。 */
export function flipDoubleDoorSide(zone: ZoneObject, obstacle: SpatialObstacle): SpatialObstacle | null {
  const parts = doubleDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm') return null
  const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const wall = nearestWindowWall(zone, mid)
  if (!wall) return null
  const next = buildDoubleDoorObstacle(zone.id, parts.wallStart, parts.wallEnd, { x: -parts.nx, y: -parts.ny }, parts.leftWidthMm, parts.rightWidthMm, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return null
  return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
}

/** 互换双开门左右扇宽（子母门快速切换主副扇方向）。 */
export function swapDoubleDoorLeaves(zone: ZoneObject, obstacle: SpatialObstacle): SpatialObstacle | null {
  const parts = doubleDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm') return null
  return resizeDoubleDoor(zone, obstacle, parts.rightWidthMm, parts.leftWidthMm)
}

export interface SlidingDoorParts {
  wallStart: [number, number]
  wallEnd: [number, number]
  clearEnd: [number, number]
  clearStart: [number, number]
  widthMm: number
  depthMm: number
  ux: number
  uy: number
  nx: number
  ny: number
}

export function slidingDoorParts(obstacle: SpatialObstacle): SlidingDoorParts | null {
  if (obstacle.kind !== 'SLIDING_DOOR') return null
  const outer = obstacle.geometry.outer
  if (outer.length !== 4) return null
  const [wallStart, wallEnd, clearEnd, clearStart] = outer as [[number, number], [number, number], [number, number], [number, number]]
  const dx = wallEnd[0] - wallStart[0], dy = wallEnd[1] - wallStart[1]
  const widthMm = Math.hypot(dx, dy)
  const ndx = clearStart[0] - wallStart[0], ndy = clearStart[1] - wallStart[1]
  const depthMm = Math.hypot(ndx, ndy)
  if (!Number.isFinite(widthMm) || widthMm < 1 || !Number.isFinite(depthMm) || depthMm < 1) return null
  return {
    wallStart, wallEnd, clearEnd, clearStart,
    widthMm, depthMm,
    ux: dx / widthMm, uy: dy / widthMm,
    nx: ndx / depthMm, ny: ndy / depthMm,
  }
}

function buildSlidingDoorObstacle(
  spaceId: string,
  wallStart: [number, number],
  wallEnd: [number, number],
  normal: { x: number; y: number },
  depthMm: number,
  obstacleId = createUuid(),
): SpatialObstacle | null {
  const widthMm = Math.hypot(wallEnd[0] - wallStart[0], wallEnd[1] - wallStart[1])
  if (!validDoorOpeningLength(widthMm) || !Number.isFinite(depthMm) || depthMm < MIN_SLIDING_DOOR_CLEARANCE_MM - 1e-6) return null
  const outer: Array<[number, number]> = [
    [wallStart[0], wallStart[1]],
    [wallEnd[0], wallEnd[1]],
    [wallEnd[0] + normal.x * depthMm, wallEnd[1] + normal.y * depthMm],
    [wallStart[0] + normal.x * depthMm, wallStart[1] + normal.y * depthMm],
  ]
  return {
    obstacleId,
    kind: 'SLIDING_DOOR',
    spaceId,
    geometry: {
      type: 'POLYGON',
      coordinateSystem: 'WORLD_MM',
      outer,
      outerVertexIds: outer.map((_, index) => obstacleId + '-V-' + index),
      holes: [],
      holeVertexIds: [],
    },
    excludesFloorArea: false,
    source: 'MANUAL',
  }
}

function inwardNormalForWall(zone: ZoneObject, wall: NonNullable<ReturnType<typeof nearestWindowWall>>) {
  const room = (zone.polygon || []).map(([x, y]): RingPoint => [x, -y])
  const n = { x: -wall.uy, y: wall.ux }
  const mid: RingPoint = [wall.a[0] + wall.ux * wall.length / 2 + n.x, wall.a[1] + wall.uy * wall.length / 2 + n.y]
  const sign = room.length >= 3 && pointInRing(mid, room) ? 1 : -1
  return { x: n.x * sign, y: n.y * sign }
}

/** 推拉门贴墙生成：沿墙线段 `[start, end]` 向室内（或指定法线）展开固定深度的门前净空禁放区。 */
export function slidingDoorOnWall(
  zone: ZoneObject,
  start: { x: number; y: number },
  end: { x: number; y: number },
  depthMm = DEFAULT_SLIDING_DOOR_CLEARANCE_MM,
  obstacleId = createUuid(),
): SpatialObstacle | null {
  if (zone.reviewUnit !== 'mm') return null
  const line = lineOnZoneWall(zone, start, end)
  if (!line) return null
  const mid = { x: (line[0][0] + line[1][0]) / 2, y: (line[0][1] + line[1][1]) / 2 }
  const wall = nearestWindowWall(zone, mid)
  if (!wall) return null
  const normal = inwardNormalForWall(zone, wall)
  const candidate = buildSlidingDoorObstacle(zone.id, line[0], line[1], normal, depthMm, obstacleId)
  if (!candidate || !doorFitsZone(zone, candidate, wall.edgeIndex)) return null
  return candidate
}

function snapSlidingDoorToZone(zone: ZoneObject, obstacle: SpatialObstacle, toleranceMm: number) {
  const unchanged = { obstacle, snapped: false, edgeIndex: null as number | null }
  const parts = slidingDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm' || toleranceMm <= 0 || Number.isNaN(toleranceMm)) return unchanged
  const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const wall = nearestWindowWall(zone, mid, parts.widthMm)
  if (!wall || wall.distance > toleranceMm) return unchanged
  const offset = Math.max(parts.widthMm / 2, Math.min(wall.length - parts.widthMm / 2, (mid.x - wall.a[0]) * wall.ux + (mid.y - wall.a[1]) * wall.uy))
  const startPt = pointOnWallWorld(wall, offset - parts.widthMm / 2)
  const endPt = pointOnWallWorld(wall, offset + parts.widthMm / 2)
  const n = { x: -wall.uy, y: wall.ux }
  const sideSign = parts.nx * n.x + parts.ny * n.y >= 0 ? 1 : -1
  const next = buildSlidingDoorObstacle(zone.id, startPt, endPt, { x: n.x * sideSign, y: n.y * sideSign }, parts.depthMm, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return unchanged
  return { obstacle: { ...obstacle, geometry: next.geometry, excludesFloorArea: false }, snapped: true, edgeIndex: wall.edgeIndex }
}

/** 沿墙拖动推拉门：保持门宽、净空深度及内外侧语义不变。 */
export function moveSlidingDoorOnWall(zone: ZoneObject, obstacle: SpatialObstacle, dx: number, dy: number): SpatialObstacle | null {
  const parts = slidingDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm') return null
  const oldMid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const sourceWall = nearestWindowWall(zone, oldMid)
  const targetMid = { x: oldMid.x + dx, y: oldMid.y + dy }
  const targetWall = nearestWindowWall(zone, targetMid, parts.widthMm)
  if (!sourceWall || !targetWall) return null
  const sourceInward = inwardNormalForWall(zone, sourceWall)
  const isInward = parts.nx * sourceInward.x + parts.ny * sourceInward.y >= 0
  const targetInward = inwardNormalForWall(zone, targetWall)
  const normal = isInward ? targetInward : { x: -targetInward.x, y: -targetInward.y }
  const offset = Math.max(parts.widthMm / 2, Math.min(targetWall.length - parts.widthMm / 2, (targetMid.x - targetWall.a[0]) * targetWall.ux + (targetMid.y - targetWall.a[1]) * targetWall.uy))
  const startPt = pointOnWallWorld(targetWall, offset - parts.widthMm / 2)
  const endPt = pointOnWallWorld(targetWall, offset + parts.widthMm / 2)
  const next = buildSlidingDoorObstacle(zone.id, startPt, endPt, normal, parts.depthMm, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, targetWall.edgeIndex)) return null
  return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
}

/** 调整推拉门门宽与/或门前净空深度（保持中心点在所在墙段内）。 */
export function resizeSlidingDoor(zone: ZoneObject, obstacle: SpatialObstacle, widthMm: number, depthMm?: number): SpatialObstacle | null {
  const parts = slidingDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm') return null
  const nextDepth = depthMm === undefined ? parts.depthMm : depthMm
  if (!validDoorOpeningLength(widthMm) || !Number.isFinite(nextDepth) || nextDepth < MIN_SLIDING_DOOR_CLEARANCE_MM - 1e-6) return null
  const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const wall = nearestWindowWall(zone, mid)
  if (!wall || widthMm > wall.length + 0.001) return null
  const offset = Math.max(widthMm / 2, Math.min(wall.length - widthMm / 2, (mid.x - wall.a[0]) * wall.ux + (mid.y - wall.a[1]) * wall.uy))
  const startPt = pointOnWallWorld(wall, offset - widthMm / 2)
  const endPt = pointOnWallWorld(wall, offset + widthMm / 2)
  const next = buildSlidingDoorObstacle(zone.id, startPt, endPt, { x: parts.nx, y: parts.ny }, nextDepth, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return null
  return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
}

/** 切换推拉门前净空禁放区所在侧（室内/室外）。 */
export function flipSlidingDoorSide(zone: ZoneObject, obstacle: SpatialObstacle): SpatialObstacle | null {
  const parts = slidingDoorParts(obstacle)
  if (!parts || zone.reviewUnit !== 'mm') return null
  const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
  const wall = nearestWindowWall(zone, mid)
  if (!wall) return null
  const next = buildSlidingDoorObstacle(zone.id, parts.wallStart, parts.wallEnd, { x: -parts.nx, y: -parts.ny }, parts.depthMm, obstacle.obstacleId)
  if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return null
  return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
}

export interface WallObstacleDistances {
  edgeIndex: number
  wallLengthMm: number
  startDistanceMm: number
  widthMm: number
  endDistanceMm: number
  wallStartCanvas: [number, number]
  segStartCanvas: [number, number]
  segEndCanvas: [number, number]
  wallEndCanvas: [number, number]
  wallNormalCanvas: [number, number]
}

function pointOnWallWorld(wall: ReturnType<typeof windowWallEdges>[number], t: number): [number, number] {
  return [wall.a[0] + wall.ux * t, wall.a[1] + wall.uy * t]
}

function worldToCanvasPoint([x, y]: [number, number]): [number, number] {
  return [x, -y]
}

/**
 * Computes the host wall segment distances for wall-mounted obstacles
 * (`DOOR_CLEARANCE`, `DOOR_OPENING`, `WINDOW`) in millimeters, returning
 * endpoints in canvas Y-down coordinates for screen-space dimension overlays.
 */
export function wallObstacleDistances(zone: ZoneObject, obstacle: SpatialObstacle): WallObstacleDistances | null {
  if (zone.reviewUnit !== 'mm') return null
  if (obstacle.kind !== 'DOOR_CLEARANCE' && obstacle.kind !== 'DOUBLE_DOOR' && obstacle.kind !== 'SLIDING_DOOR' && obstacle.kind !== 'DOOR_OPENING' && obstacle.kind !== 'WINDOW') return null

  let wall: ReturnType<typeof nearestWindowWall> | undefined
  let segStart = 0
  let segEnd = 0

  if (obstacle.kind === 'DOOR_CLEARANCE') {
    const parts = doorParts(obstacle)
    if (!parts) return null
    wall = singleDoorHostWall(zone, parts)
    if (!wall) return null
    const tHinge = (parts.hinge.x - wall.a[0]) * wall.ux + (parts.hinge.y - wall.a[1]) * wall.uy
    const leafProj = Math.abs(parts.leaf.x * wall.ux + parts.leaf.y * wall.uy)
    const openingProj = Math.abs(parts.opening.x * wall.ux + parts.opening.y * wall.uy)
    const along = openingProj > leafProj ? parts.opening : parts.leaf
    const alongProj = along.x * wall.ux + along.y * wall.uy
    const tOther = tHinge + alongProj
    segStart = Math.max(0, Math.min(tHinge, tOther))
    segEnd = Math.min(wall.length, Math.max(tHinge, tOther))
  } else if (obstacle.kind === 'DOUBLE_DOOR') {
    const parts = doubleDoorParts(obstacle)
    if (!parts) return null
    const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
    wall = nearestWindowWall(zone, mid)
    if (!wall) return null
    const t0 = (parts.wallStart[0] - wall.a[0]) * wall.ux + (parts.wallStart[1] - wall.a[1]) * wall.uy
    const t1 = (parts.wallEnd[0] - wall.a[0]) * wall.ux + (parts.wallEnd[1] - wall.a[1]) * wall.uy
    segStart = Math.max(0, Math.min(t0, t1))
    segEnd = Math.min(wall.length, Math.max(t0, t1))
  } else if (obstacle.kind === 'SLIDING_DOOR') {
    const parts = slidingDoorParts(obstacle)
    if (!parts) return null
    const mid = { x: (parts.wallStart[0] + parts.wallEnd[0]) / 2, y: (parts.wallStart[1] + parts.wallEnd[1]) / 2 }
    wall = nearestWindowWall(zone, mid)
    if (!wall) return null
    const t0 = (parts.wallStart[0] - wall.a[0]) * wall.ux + (parts.wallStart[1] - wall.a[1]) * wall.uy
    const t1 = (parts.wallEnd[0] - wall.a[0]) * wall.ux + (parts.wallEnd[1] - wall.a[1]) * wall.uy
    segStart = Math.max(0, Math.min(t0, t1))
    segEnd = Math.min(wall.length, Math.max(t0, t1))
  } else {
    const line = windowLinePoints(obstacle)
    if (line.length !== 2) return null
    const mid = { x: (line[0]![0] + line[1]![0]) / 2, y: (line[0]![1] + line[1]![1]) / 2 }
    wall = nearestWindowWall(zone, mid)
    if (!wall) return null
    const t0 = (line[0]![0] - wall.a[0]) * wall.ux + (line[0]![1] - wall.a[1]) * wall.uy
    const t1 = (line[1]![0] - wall.a[0]) * wall.ux + (line[1]![1] - wall.a[1]) * wall.uy
    segStart = Math.max(0, Math.min(t0, t1))
    segEnd = Math.min(wall.length, Math.max(t0, t1))
  }

  const widthMm = Math.max(0, segEnd - segStart)
  const room = (zone.polygon || []).map(([x, y]): RingPoint => [x, -y])
  const nWorld = { x: -wall.uy, y: wall.ux }
  const midWorld: RingPoint = [wall.a[0] + wall.ux * wall.length / 2 + nWorld.x, wall.a[1] + wall.uy * wall.length / 2 + nWorld.y]
  const inwardSign = room.length >= 3 && pointInRing(midWorld, room) ? 1 : -1
  // In canvas Y-down coordinates, invert Y component of the inward unit normal.
  const wallNormalCanvas: [number, number] = [nWorld.x * inwardSign, -nWorld.y * inwardSign]

  return {
    edgeIndex: wall.edgeIndex,
    wallLengthMm: wall.length,
    startDistanceMm: segStart,
    widthMm,
    endDistanceMm: Math.max(0, wall.length - segEnd),
    wallStartCanvas: worldToCanvasPoint(pointOnWallWorld(wall, 0)),
    segStartCanvas: worldToCanvasPoint(pointOnWallWorld(wall, segStart)),
    segEndCanvas: worldToCanvasPoint(pointOnWallWorld(wall, segEnd)),
    wallEndCanvas: worldToCanvasPoint(pointOnWallWorld(wall, wall.length)),
    wallNormalCanvas,
  }
}

/**
 * Slides a wall-mounted obstacle along its host wall segment so that the
 * specified wall-corner distance equals `distanceMm`, preserving component width
 * and door swing orientation while enforcing wall/window fit checks.
 */
export function moveWallObstacleByDistance(
  zone: ZoneObject,
  obstacle: SpatialObstacle,
  side: 'start' | 'end',
  distanceMm: number,
): SpatialObstacle | null {
  if (!Number.isFinite(distanceMm) || distanceMm < 0) return null
  const info = wallObstacleDistances(zone, obstacle)
  if (!info) return null
  const wall = windowWallEdges(zone).find(edge => edge.edgeIndex === info.edgeIndex)
  if (!wall) return null
  const maxDist = Math.max(0, info.wallLengthMm - info.widthMm)
  if (distanceMm > maxDist + 0.001) return null
  const clamped = Math.max(0, Math.min(maxDist, distanceMm))
  const targetStart = side === 'start' ? clamped : info.wallLengthMm - info.widthMm - clamped

  if (obstacle.kind === 'DOOR_CLEARANCE') {
    const parts = doorParts(obstacle)
    if (!parts) return null
    const tHinge = (parts.hinge.x - wall.a[0]) * wall.ux + (parts.hinge.y - wall.a[1]) * wall.uy
    const shift = targetStart - info.startDistanceMm
    const newT = Math.max(0, Math.min(wall.length, tHinge + shift))
    const newHinge = { x: wall.a[0] + wall.ux * newT, y: wall.a[1] + wall.uy * newT }
    const leafProj = Math.abs(parts.leaf.x * wall.ux + parts.leaf.y * wall.uy)
    const openingProj = Math.abs(parts.opening.x * wall.ux + parts.opening.y * wall.uy)
    const along = openingProj > leafProj ? parts.opening : parts.leaf
    const across = openingProj > leafProj ? parts.leaf : parts.opening
    const leafDirection = along.x * wall.ux + along.y * wall.uy >= 0 ? 1 : -1
    const normal = { x: -wall.uy, y: wall.ux }
    const openingDirection = across.x * normal.x + across.y * normal.y >= 0 ? 1 : -1
    const next = fitWallDoor(zone, wall, newHinge, newT, leafDirection, openingDirection, parts.radius, obstacle.obstacleId, true)
    return next ? { ...obstacle, geometry: next.geometry } : null
  }

  if (obstacle.kind === 'DOUBLE_DOOR') {
    const parts = doubleDoorParts(obstacle)
    if (!parts) return null
    const startPt = pointOnWallWorld(wall, targetStart)
    const endPt = pointOnWallWorld(wall, targetStart + info.widthMm)
    const next = buildDoubleDoorObstacle(zone.id, startPt, endPt, { x: parts.nx, y: parts.ny }, parts.leftWidthMm, parts.rightWidthMm, obstacle.obstacleId)
    if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return null
    return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
  }

  if (obstacle.kind === 'SLIDING_DOOR') {
    const parts = slidingDoorParts(obstacle)
    if (!parts) return null
    const startPt = pointOnWallWorld(wall, targetStart)
    const endPt = pointOnWallWorld(wall, targetStart + info.widthMm)
    const next = buildSlidingDoorObstacle(zone.id, startPt, endPt, { x: parts.nx, y: parts.ny }, parts.depthMm, obstacle.obstacleId)
    if (!next || !doorFitsZone(zone, next, wall.edgeIndex)) return null
    return { ...obstacle, geometry: next.geometry, excludesFloorArea: false }
  }

  if (obstacle.kind === 'DOOR_OPENING' || obstacle.kind === 'WINDOW') {
    const startPt = pointOnWallWorld(wall, targetStart)
    const endPt = pointOnWallWorld(wall, targetStart + info.widthMm)
    const next = windowLineObstacle(zone.id, { x: startPt[0], y: startPt[1] }, { x: endPt[0], y: endPt[1] }, obstacle.obstacleId)
    if (!next) return null
    return { ...obstacle, kind: obstacle.kind, geometry: next.geometry, excludesFloorArea: false }
  }

  return null
}
