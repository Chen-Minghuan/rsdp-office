import type { OfficeObject, ZoneObject } from '~/types/office'
import { polygonBoundsMm } from '~/utils/floorPlan'

export type Point = [number, number]
export type ZoneTranslation = { dx: number; dy: number }

// 仅吸收浮点加减误差的坐标比较容差：1e-6 个当前坐标单位（毫米场景即 1e-6 mm），不是业务几何容差。
const EPSILON = 1e-6

/**
 * 仅当新轮廓是旧轮廓的纯整体平移（顶点数相同且所有顶点位移一致）时返回位移。
 * 缩放、顶点/边编辑或未移动返回 null，避免误带动空间内容。
 */
export function detectTranslation(previousRing: Array<[number, number]> | undefined, nextRing: Array<[number, number]> | undefined): ZoneTranslation | null {
  if (!previousRing?.length || !nextRing?.length || previousRing.length !== nextRing.length) return null
  const first = previousRing[0], firstNext = nextRing[0]
  if (!first || !firstNext || ![...first, ...firstNext].every(Number.isFinite)) return null
  const dx = firstNext[0] - first[0], dy = firstNext[1] - first[1]
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null
  if (Math.abs(dx) <= EPSILON && Math.abs(dy) <= EPSILON) return null
  for (let index = 1; index < previousRing.length; index++) {
    const previous = previousRing[index], next = nextRing[index]
    if (!previous || !next || ![...previous, ...next].every(Number.isFinite)) return null
    if (Math.abs(next[0] - previous[0] - dx) > EPSILON || Math.abs(next[1] - previous[1] - dy) > EPSILON) return null
  }
  return { dx, dy }
}

function shiftPoints(points: Array<[number, number]>, dx: number, dy: number): Array<[number, number]> {
  return points.map(([x, y]) => [x + dx, y + dy])
}

/**
 * 生成空间整体平移后的 zone 补丁：轮廓、外包框与所有挂在 zone 上的世界坐标几何同步平移。
 * 画布坐标（zone.polygon）为 Y 向下；障碍/布置区/设施为 WORLD_MM Y 向上，按 reviewUnit 取反 Y 增量。
 * sourcePolygon 为原始识别副本、布置区墙距为相对量，均保持不变。
 */
export function translateZonePatch(zone: ZoneObject, dx: number, dy: number): Partial<ZoneObject> {
  const polygon = shiftPoints(zone.polygon || [], dx, dy)
  const bounds = polygonBoundsMm(polygon)
  const factor = zone.reviewUnit === 'mm' ? -1 : 1
  const worldDx = dx
  const worldDy = dy * factor
  const patch: Partial<ZoneObject> = {
    polygon,
    ...(bounds ? {
      x: bounds.minX,
      y: bounds.minY,
      w: bounds.maxX - bounds.minX,
      h: bounds.maxY - bounds.minY,
      actualWidthMm: zone.reviewUnit === 'mm' ? bounds.maxX - bounds.minX : undefined,
      actualDepthMm: zone.reviewUnit === 'mm' ? bounds.maxY - bounds.minY : undefined,
    } : {}),
    geometrySource: 'manual_geometry',
  }
  if (zone.obstacles?.length) {
    patch.obstacles = zone.obstacles.map(obstacle => ({
      ...obstacle,
      geometry: {
        ...obstacle.geometry,
        outer: shiftPoints(obstacle.geometry.outer, worldDx, worldDy),
        holes: obstacle.geometry.holes.map(hole => shiftPoints(hole, worldDx, worldDy)),
        outerVertexIds: [...obstacle.geometry.outerVertexIds],
        holeVertexIds: obstacle.geometry.holeVertexIds.map(ids => [...ids]),
      },
    }))
  }
  if (zone.layoutRegions?.length) {
    patch.layoutRegions = zone.layoutRegions.map(region => ({
      ...region,
      polygonMm: shiftPoints(region.polygonMm, worldDx, worldDy),
      ...(region.ellipseBoundsMm ? { ellipseBoundsMm: shiftPoints(region.ellipseBoundsMm, worldDx, worldDy) } : {}),
    }))
  }
  if (zone.facilities?.length) {
    patch.facilities = zone.facilities.map(facility => ({
      ...facility,
      pointsMm: shiftPoints(facility.pointsMm, worldDx, worldDy),
    }))
  }
  const preferences = zone.layoutPreferences
  if (preferences?.channels?.length) {
    patch.layoutPreferences = {
      ...preferences,
      channels: preferences.channels.map(channel => {
        const vertical = channel.orientation === 'vertical'
        return {
          ...channel,
          offsetMm: channel.offsetMm + (vertical ? dx : dy),
          ...(Number.isFinite(channel.startMm) ? { startMm: channel.startMm! + (vertical ? dy : dx) } : {}),
          ...(Number.isFinite(channel.endMm) ? { endMm: channel.endMm! + (vertical ? dy : dx) } : {}),
        }
      }),
    }
  }
  if (zone.measureLinks?.length) {
    const shiftLinkPoint = (kind: string, point: [number, number] | undefined) =>
      kind === 'point' && point ? [point[0] + dx, point[1] + dy] as [number, number] : point
    patch.measureLinks = zone.measureLinks.map(link => ({
      ...link,
      ...(link.fromPoint || link.toPoint ? {
        fromPoint: shiftLinkPoint(link.fromKind, link.fromPoint),
        toPoint: shiftLinkPoint(link.toKind, link.toPoint),
      } : {}),
    }))
  }
  return patch
}

/** 空间是否挂有会随空间移动的内容（建筑标注/布置区/设施/通道/测距或归属对象）。 */
export function zoneHasContent(zone: ZoneObject, objects: OfficeObject[]): boolean {
  if (zone.obstacles?.length || zone.layoutRegions?.length || zone.facilities?.length
    || zone.layoutPreferences?.channels?.length || zone.measureLinks?.length) return true
  return objects.some(object => object.kind !== 'zone' && 'zoneId' in object && object.zoneId === zone.id)
}

/** 平移归属该空间的对象（家具及其商品引用、带 zoneId 的批注/箭头/参考图）；其他对象保持原引用。 */
export function shiftZoneOwnedObjects(objects: OfficeObject[], zoneId: string, dx: number, dy: number): OfficeObject[] {
  return objects.map(object => {
    if (object.kind === 'furniture') {
      return object.zoneId === zoneId ? { ...object, x: object.x + dx, y: object.y + dy } : object
    }
    if ((object.kind === 'note' || object.kind === 'reference') && object.zoneId === zoneId) {
      return { ...object, x: object.x + dx, y: object.y + dy }
    }
    if (object.kind === 'arrow' && object.zoneId === zoneId) {
      return { ...object, x: object.x + dx, y: object.y + dy, x2: object.x2 + dx, y2: object.y2 + dy }
    }
    return object
  })
}
