import type { CartItem, OfficeObject, SpaceReviewGeometrySnapshot, ZoneObject } from '~/types/office'
import type { SpatialObstacleKind } from '~/types/spatial'
import { zoneOverlapPairs } from '~/utils/spatial/review'

export interface SpaceReviewFacilityGroup {
  key: string
  label: string
  count: number
}

export interface SpaceReviewFacilitySummary {
  zone: ZoneObject
  groups: SpaceReviewFacilityGroup[]
  canRevert: boolean
}

const OBSTACLE_LABELS: Record<SpatialObstacleKind, string> = {
  COLUMN: '柱/井',
  SHAFT: '柱/井',
  NO_PLACEMENT: '禁放区',
  DOOR_CLEARANCE: '门',
  WINDOW: '窗',
  OTHER: '其他建筑约束',
}

/** 一键复核新增门槛所需的空间设施清单；只读汇总，不修改画布。 */
export function spaceReviewFacilitySummary(zone: ZoneObject, objects: OfficeObject[], cart: CartItem[]): SpaceReviewFacilitySummary {
  const groups: SpaceReviewFacilityGroup[] = []
  const add = (key: string, label: string, count: number) => {
    if (!count) return
    const existing = groups.find(group => group.key === key)
    if (existing) existing.count += count
    else groups.push({ key, label, count })
  }
  const attached = objects.filter(object => object.kind !== 'zone' && object.zoneId === zone.id)
  add('furniture', '家具', attached.filter(object => object.kind === 'furniture').length)
  for (const obstacle of zone.obstacles || []) {
    const key = obstacle.kind === 'SHAFT' ? 'COLUMN' : obstacle.kind
    add('obstacle-' + key, OBSTACLE_LABELS[obstacle.kind] || OBSTACLE_LABELS.OTHER, 1)
  }
  add('legacy-exclusions', '禁放区', zone.layoutPreferences?.exclusions?.length || 0)
  add('layout-regions', '泡泡区', zone.layoutRegions?.length || 0)
  add('channels', '通道', zone.layoutPreferences?.channels?.length || 0)
  add('facilities', '设施标注', zone.facilities?.length || 0)
  add('attachments', '附属内容', attached.filter(object => object.kind !== 'furniture').length)
  add('cart', '购物车', cart.filter(item => item.zoneId === zone.id).length)
  return {
    zone,
    groups,
    canRevert: !!zone.reviewConfirmation?.confirmedGeometry
      && Object.keys(zone.reviewConfirmation.confirmedGeometry).length > 0,
  }
}

/**
 * 只有服务端已判定复核失效、且仍含设施或购物车商品的空间才需要额外处理。
 * 当前仍与其他空间重叠的失效空间不列入：邻室重叠导致其不能通过复核，撤回或清空本空间都不能消除重叠，
 * 应先由重叠指引调整轮廓；重叠消除后保存时，未改动几何的空间会由服务端自动恢复确认。
 */
export function modifiedSpacesWithFacilities(zones: ZoneObject[], objects: OfficeObject[], cart: CartItem[]) {
  const overlapping = new Set(zoneOverlapPairs(zones).flatMap(pair => [pair.first.id, pair.second.id]))
  return zones.filter(zone => zone.reviewConfirmation?.status === 'STALE' && !overlapping.has(zone.id))
    .map(zone => spaceReviewFacilitySummary(zone, objects, cart))
    .filter(summary => summary.groups.length > 0)
}

const CONFIRMED_GEOMETRY_KEYS = ['id', 'zoneType', 'reviewUnit', 'mmPerSourceUnit', 'actualWidthMm', 'actualDepthMm', 'polygon', 'x', 'y', 'w', 'h', 'obstacles'] as const

/** 精确恢复服务端白名单快照；旧快照缺失的字段也必须从当前几何移除。 */
export function applyConfirmedSpaceGeometry(zone: ZoneObject, snapshot: SpaceReviewGeometrySnapshot) {
  const target = zone as Partial<ZoneObject>
  for (const key of CONFIRMED_GEOMETRY_KEYS) {
    if (key in snapshot) Object.assign(target, { [key]: snapshot[key] })
    else delete target[key]
  }
}
