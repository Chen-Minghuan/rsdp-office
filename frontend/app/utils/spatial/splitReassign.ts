import type { CartItem, FurnitureObject, OfficeObject, ZoneObject } from '~/types/office'
import type { LayoutChannel } from '~/types/layoutPlanning'
import type { LayoutRegion, SpatialFacility, SpatialObstacle } from '~/types/spatial'
import { furnitureFootprintRings, rectRing } from '~/utils/furnitureFootprint'
import { facilityLabel } from './facilities'
import { ringArea } from './geometry'
import { pointInRing } from './layoutRegions'
import { obstacleLabel, windowLinePoints } from './obstacles'
import { polygonBoundsMm } from '~/utils/floorPlan'
import { differenceRings } from './boolean'
import { ringIntersectionArea, ringsOverlap, zoneRing } from './review'

export interface SplitPiece {
  zone: ZoneObject
  ring: Array<[number, number]>
}

export interface SplitReassignmentResult {
  objects: OfficeObject[]
  cart: CartItem[]
  touchedZoneIds: string[]
  deletedZoneIds: string[]
}

type Ring = Array<[number, number]>

function toCanvasRing(points: Array<[number, number]>, reviewUnit?: 'mm' | 'source'): Ring {
  const flipY = reviewUnit === 'mm'
  return points.map(([x, y]) => [x, flipY ? -y : y])
}

function toCanvasPoint([x, y]: [number, number], reviewUnit?: 'mm' | 'source'): [number, number] {
  return [x, reviewUnit === 'mm' ? -y : y]
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function pointToRingDist(pt: [number, number], ring: Ring): number {
  let min = Infinity
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const d = pointToSegmentDist(pt[0], pt[1], a[0], a[1], b[0], b[1])
    if (d < min) min = d
  }
  return min
}

function pointInOrNearRing(pt: [number, number], ring: Ring, tolerance: number): boolean {
  return pointInRing(ring, pt[0], pt[1]) || pointToRingDist(pt, ring) <= tolerance
}

function pointStrictlyInsideRing(pt: [number, number], ring: Ring, tolerance: number): boolean {
  return pointInRing(ring, pt[0], pt[1]) && pointToRingDist(pt, ring) > tolerance
}

function classifyRingsByArea(rings: Ring[], pieces: SplitPiece[], minRatio = 0.99): SplitPiece | null {
  if (!rings.length || !pieces.length) return null
  const totalArea = rings.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0)
  if (totalArea < 1) return null
  const eps = Math.max(1, totalArea * 0.01)
  const overlaps = pieces.map(piece =>
    rings.reduce((sum, ring) => sum + ringIntersectionArea(ring, piece.ring), 0),
  )
  const hitIndices = overlaps
    .map((area, index) => ({ area, index }))
    .filter(item => item.area > eps)
  if (hitIndices.length !== 1) return null
  const hit = hitIndices[0]!
  return hit.area >= totalArea * minRatio - 1 ? pieces[hit.index]! : null
}

function classifyPointsByProximity(points: Array<[number, number]>, pieces: SplitPiece[], tolerance = 15): SplitPiece | null {
  if (!points.length || !pieces.length) return null
  const matches = pieces.filter(piece => points.every(pt => pointInOrNearRing(pt, piece.ring, tolerance)))
  if (matches.length !== 1) return null
  const target = matches[0]!
  const leaksIntoOther = pieces.some(piece =>
    piece.zone.id !== target.zone.id && points.some(pt => pointStrictlyInsideRing(pt, piece.ring, tolerance)),
  )
  return leaksIntoOther ? null : target
}

function classifyDoorClearance(outerCanvas: Ring, pieces: SplitPiece[], tolerance = 15): SplitPiece | null {
  if (outerCanvas.length < 3 || !pieces.length) return null
  const area = Math.abs(ringArea(outerCanvas))
  const eps = Math.max(1, area * 0.01)
  const matches = pieces.filter(piece => {
    const overlap = ringIntersectionArea(outerCanvas, piece.ring)
    const nearVertices = outerCanvas.filter(pt => pointInOrNearRing(pt, piece.ring, tolerance)).length
    return overlap > eps || nearVertices >= 2
  })
  if (matches.length !== 1) return null
  const target = matches[0]!
  const leaksIntoOther = pieces.some(piece =>
    piece.zone.id !== target.zone.id && outerCanvas.some(pt => pointStrictlyInsideRing(pt, piece.ring, tolerance)),
  )
  return leaksIntoOther ? null : target
}

function samplePolyline(points: Array<[number, number]>): Array<[number, number]> {
  const sampled: Array<[number, number]> = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    sampled.push(p)
    const next = points[i + 1]
    if (next) sampled.push([(p[0] + next[0]) / 2, (p[1] + next[1]) / 2])
  }
  return sampled
}

function channelCanvasRing(channel: LayoutChannel, sourceZone: ZoneObject): Ring | null {
  const bounds = polygonBoundsMm(zoneRing(sourceZone))
  if (!bounds) return null
  const asMm = sourceZone.reviewUnit === 'mm'
  const halfW = Math.max(1, channel.widthMm / 2 + (channel.clearanceMm ?? 0))
  if (channel.orientation === 'vertical') {
    const x0 = channel.offsetMm - halfW
    const x1 = channel.offsetMm + halfW
    const y0 = channel.startMm != null ? (asMm ? -channel.startMm : channel.startMm) : bounds.minY
    const y1 = channel.endMm != null ? (asMm ? -channel.endMm : channel.endMm) : bounds.maxY
    return rectRing({ x: x0, y: Math.min(y0, y1), w: x1 - x0, h: Math.max(1, Math.abs(y1 - y0)) })
  }
  const cy = asMm ? -channel.offsetMm : channel.offsetMm
  const y0 = cy - halfW
  const y1 = cy + halfW
  const x0 = channel.startMm ?? bounds.minX
  const x1 = channel.endMm ?? bounds.maxX
  return rectRing({ x: Math.min(x0, x1), y: y0, w: Math.max(1, Math.abs(x1 - x0)), h: y1 - y0 })
}

function formatBlockersError(blockers: string[]): string {
  const unique = [...new Set(blockers)]
  const preview = unique.slice(0, 5).join('、')
  const suffix = unique.length > 5 ? ` 等 ${unique.length} 项` : ''
  return `以下对象横跨拆分边界或位于被剔除的重叠区域，请先移动或删除后再拆分：${preview}${suffix}`
}

/**
 * 拆分几何前置校验与轮廓计算（A - B 与 B - A）。
 * 页面先调用本函数决定是否弹出内容清空确认；store 拆分时再次调用，共用同一校验与轮廓计算。
 */
export function planSplitGeometry(first: ZoneObject, second: ZoneObject): { firstRings: Ring[]; secondRings: Ring[] } | { problem: string } {
  if (first.reviewUnit !== second.reviewUnit) return { problem: '两个空间的单位基准不一致，请先完成两点校准' }
  if (!ringsOverlap(zoneRing(first), zoneRing(second))) return { problem: '两个空间没有重叠区域，无需拆分' }
  const resA = differenceRings(zoneRing(first), zoneRing(second))
  if ('problem' in resA) return { problem: resA.problem }
  const resB = differenceRings(zoneRing(second), zoneRing(first))
  if ('problem' in resB) return { problem: resB.problem }
  if (!resA.rings.length && !resB.rings.length) return { problem: '两个空间完全重合，拆分后不剩任何区域' }
  return { firstRings: resA.rings, secondRings: resB.rings }
}

/**
 * 拆分空间后的对象与选品重分配：
 * - 家具、建筑/设施标注、泡泡分区、通道与便签按实际几何位置分配到对应新空间；
 * - 横跨拆分边界或落入被剔除重叠区的对象先阻断并提示具体名称；
 * - 同步拆分/改挂受影响的选品清单行及家具 cartLineId，保证画布与选品可原子保存与撤销。
 */
export function planSplitReassignment(
  objects: OfficeObject[],
  cart: CartItem[],
  sourceSplits: Map<string, SplitPiece[]>,
  newLineId: () => string,
): SplitReassignmentResult | { problem: string } {
  const sourceZones = new Map<string, ZoneObject>()
  for (const object of objects) {
    if (object.kind === 'zone' && sourceSplits.has(object.id)) {
      sourceZones.set(object.id, object)
    }
  }

  const blockers: string[] = []
  const deletedZoneIds: string[] = []
  const touchedZoneIds: string[] = []
  const pieceById = new Map<string, SplitPiece>()

  for (const [sourceId, pieces] of sourceSplits) {
    if (!pieces.length) {
      deletedZoneIds.push(sourceId)
      continue
    }
    for (const piece of pieces) {
      const cloned: ZoneObject = {
        ...piece.zone,
        obstacles: [],
        layoutRegions: [],
        facilities: [],
        layoutPreferences: piece.zone.layoutPreferences
          ? { ...piece.zone.layoutPreferences, channels: undefined }
          : undefined,
      }
      const nextPiece: SplitPiece = { zone: cloned, ring: piece.ring }
      pieceById.set(cloned.id, nextPiece)
      touchedZoneIds.push(cloned.id)
    }
  }

  const piecesForSource = (sourceId: string): SplitPiece[] =>
    (sourceSplits.get(sourceId) || [])
      .map(piece => pieceById.get(piece.zone.id))
      .filter((piece): piece is SplitPiece => !!piece)

  // 1. 重分配原空间内的障碍（门/窗/门洞/柱体/禁放区）、泡泡分区、设施与通道
  for (const [sourceId, sourceZone] of sourceZones) {
    const pieces = piecesForSource(sourceId)
    const reviewUnit = sourceZone.reviewUnit

    for (const obstacle of sourceZone.obstacles || []) {
      const label = `建筑标注「${obstacleLabel(obstacle.kind)}」`
      let target: SplitPiece | null = null
      if (obstacle.kind === 'WINDOW') {
        const line = windowLinePoints(obstacle).map(pt => toCanvasPoint(pt, reviewUnit))
        const pts: Array<[number, number]> = line.length === 2
          ? [line[0]!, [(line[0]![0] + line[1]![0]) / 2, (line[0]![1] + line[1]![1]) / 2], line[1]!]
          : []
        target = classifyPointsByProximity(pts, pieces, 15)
      } else if (obstacle.kind === 'DOOR_CLEARANCE') {
        target = classifyDoorClearance(toCanvasRing(obstacle.geometry.outer, reviewUnit), pieces, 15)
      } else {
        const minRatio = obstacle.kind === 'DOOR_OPENING' ? 0.9 : 0.99
        target = classifyRingsByArea([toCanvasRing(obstacle.geometry.outer, reviewUnit)], pieces, minRatio)
      }
      if (!target) {
        blockers.push(label)
        continue
      }
      const nextObstacle: SpatialObstacle = { ...obstacle, spaceId: target.zone.id }
      target.zone.obstacles = [...(target.zone.obstacles || []), nextObstacle]
    }

    for (const region of sourceZone.layoutRegions || []) {
      const target = classifyRingsByArea([toCanvasRing(region.polygonMm, reviewUnit)], pieces)
      if (!target) {
        blockers.push(`泡泡分区「${region.name || '布置区'}」`)
        continue
      }
      const hasPrimary = (target.zone.layoutRegions || []).some(item => item.isPrimary)
      const nextRegion: LayoutRegion = {
        ...region,
        spaceId: target.zone.id,
        isPrimary: hasPrimary ? false : region.isPrimary,
      }
      target.zone.layoutRegions = [...(target.zone.layoutRegions || []), nextRegion]
    }

    for (const facility of sourceZone.facilities || []) {
      const label = `设施标注「${facilityLabel(facility.kind, facility.subKind)}」`
      const canvasPts = toCanvasRing(facility.pointsMm, reviewUnit)
      const target = facility.shape === 'polyline'
        ? classifyPointsByProximity(samplePolyline(canvasPts), pieces, 15)
        : classifyRingsByArea([canvasPts], pieces)
      if (!target) {
        blockers.push(label)
        continue
      }
      const nextFacility: SpatialFacility = { ...facility, spaceId: target.zone.id }
      target.zone.facilities = [...(target.zone.facilities || []), nextFacility]
    }

    for (const channel of sourceZone.layoutPreferences?.channels || []) {
      const ring = channelCanvasRing(channel, sourceZone)
      const target = ring ? classifyRingsByArea([ring], pieces, 0.95) : null
      if (!target) {
        blockers.push('通道标注')
        continue
      }
      const existing = target.zone.layoutPreferences?.channels || []
      target.zone.layoutPreferences = {
        ...(target.zone.layoutPreferences || { strategy: 'recommended' }),
        channels: [...existing, channel],
      }
    }
  }

  // 2. 重分配画布级对象（家具、便签、箭头、参考图）
  const furnitureAssignments = new Map<string, string>()
  const deletedSet = new Set(deletedZoneIds)
  const touchedSet = new Set(touchedZoneIds)

  const reassignedObjects: OfficeObject[] = []
  for (const object of objects) {
    if (object.kind === 'zone') {
      if (!sourceSplits.has(object.id)) {
        reassignedObjects.push(object)
        continue
      }
      const pieces = piecesForSource(object.id)
      for (const piece of pieces) reassignedObjects.push(piece.zone)
      continue
    }

    const ownerId = object.zoneId
    if (!ownerId || !sourceSplits.has(ownerId)) {
      reassignedObjects.push(object)
      continue
    }

    const pieces = piecesForSource(ownerId)
    if (object.kind === 'furniture') {
      const target = classifyRingsByArea(furnitureFootprintRings(object), pieces)
      if (!target) {
        blockers.push(`家具「${object.label || '家具'}」`)
        continue
      }
      furnitureAssignments.set(object.id, target.zone.id)
      reassignedObjects.push({
        ...object,
        zoneId: target.zone.id,
        layoutConfirmed: false,
      })
      continue
    }

    if (object.kind === 'note' || object.kind === 'reference') {
      const target = classifyPointsByProximity([[object.x, object.y]], pieces, 5)
      if (!target) {
        blockers.push(object.kind === 'note' ? '便签标注' : '参考标注')
        continue
      }
      reassignedObjects.push({ ...object, zoneId: target.zone.id })
      continue
    }

    if (object.kind === 'arrow') {
      const target = classifyPointsByProximity([[object.x, object.y], [object.x2, object.y2]], pieces, 5)
      if (!target) {
        blockers.push('箭头标注')
        continue
      }
      reassignedObjects.push({ ...object, zoneId: target.zone.id })
      continue
    }

    reassignedObjects.push(object)
  }

  if (blockers.length) {
    return { problem: formatBlockersError(blockers) }
  }

  // 3. 同步重分配与拆分选品清单（CartItem）及家具 cartLineId
  const nextZones = new Map<string, ZoneObject>()
  for (const object of reassignedObjects) {
    if (object.kind === 'zone') nextZones.set(object.id, object)
  }

  const furnitureByLine = new Map<string, FurnitureObject[]>()
  for (const object of reassignedObjects) {
    if (object.kind !== 'furniture' || !object.productId || !object.productSelection?.cartLineId) continue
    const lineId = object.productSelection.cartLineId
    const list = furnitureByLine.get(lineId) ?? []
    list.push(object)
    furnitureByLine.set(lineId, list)
  }

  const lineBindings = new Map<string, string>()
  const nextCart: CartItem[] = []
  for (const line of cart) {
    const linked = (furnitureByLine.get(line.id) || []).filter(item => item.productId === line.productId)
    const ownerTouched = !!line.zoneId && (sourceSplits.has(line.zoneId) || deletedSet.has(line.zoneId) || touchedSet.has(line.zoneId))
    const hasMovedFurniture = linked.some(item => item.zoneId !== line.zoneId || touchedSet.has(item.zoneId))

    if (!ownerTouched && !hasMovedFurniture) {
      nextCart.push(line)
      continue
    }

    const groups = new Map<string, FurnitureObject[]>()
    for (const item of linked) {
      if (!nextZones.has(item.zoneId)) continue
      const list = groups.get(item.zoneId) ?? []
      list.push(item)
      groups.set(item.zoneId, list)
    }

    if (!groups.size) {
      if (line.zoneId && deletedSet.has(line.zoneId)) continue
      if (line.zoneId && nextZones.has(line.zoneId)) {
        nextCart.push({ ...line, zoneName: nextZones.get(line.zoneId)!.name })
      } else if (!line.zoneId) {
        nextCart.push(line)
      }
      continue
    }

    const linkedCount = [...groups.values()].reduce((sum, items) => sum + items.length, 0)
    if (line.qty < linkedCount) {
      return { problem: '共享选品数量不足，请先核对全案清单' }
    }

    const keepZoneId = line.zoneId && groups.has(line.zoneId) ? line.zoneId : groups.keys().next().value!
    const emitted: CartItem[] = []
    for (const [zoneId, items] of groups) {
      const id = zoneId === keepZoneId ? line.id : newLineId()
      for (const item of items) lineBindings.set(item.id, id)
      emitted.push({
        ...line,
        id,
        zoneId,
        zoneName: nextZones.get(zoneId)!.name,
        qty: items.length,
      })
    }

    const surplus = line.qty - linkedCount
    if (surplus > 0 && (!line.zoneId || (!deletedSet.has(line.zoneId) && nextZones.has(line.zoneId)))) {
      const ownerRow = emitted.find(row => row.zoneId === line.zoneId)
      if (ownerRow) {
        ownerRow.qty += surplus
      } else {
        emitted.push({
          ...line,
          id: newLineId(),
          zoneName: line.zoneId ? nextZones.get(line.zoneId)!.name : line.zoneName,
          qty: surplus,
        })
      }
    }
    nextCart.push(...emitted)
  }

  const finalObjects = reassignedObjects.map(object => {
    if (object.kind !== 'furniture' || !object.productSelection) return object
    const nextLineId = lineBindings.get(object.id)
    if (!nextLineId || nextLineId === object.productSelection.cartLineId) return object
    return {
      ...object,
      productSelection: {
        ...object.productSelection,
        cartLineId: nextLineId,
      },
    }
  })

  return {
    objects: finalObjects,
    cart: nextCart,
    touchedZoneIds,
    deletedZoneIds,
  }
}
