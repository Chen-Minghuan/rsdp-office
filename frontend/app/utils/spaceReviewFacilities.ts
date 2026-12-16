import type { CartItem, OfficeObject, SpaceReviewGeometrySnapshot, ZoneObject } from '~/types/office'
import type { SpatialObstacleKind } from '~/types/spatial'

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

/** 自动复核与一键复核共用同一份内容口径：任何归属对象、空间内标注或购物车行都视为非空。 */
export function spaceHasReviewContent(zone: ZoneObject, objects: OfficeObject[], cart: CartItem[]) {
  return spaceReviewFacilitySummary(zone, objects, cart).groups.length > 0
}

const REVIEW_SHAPE_FIELDS = ['id', 'zoneType', 'reviewUnit', 'mmPerSourceUnit', 'actualWidthMm', 'actualDepthMm', 'w', 'h'] as const
const REVIEW_GEOMETRY_EPSILON = 1e-6

function reviewNumberEquals(a: number, b: number) {
  return Math.abs(a - b) <= REVIEW_GEOMETRY_EPSILON
}

/** 空间复核只比较轮廓形状、面积、用途和比例；整体平移不改变这些字段。 */
export function zoneReviewGeometryEquivalent(before: ZoneObject, after: ZoneObject) {
  for (const field of REVIEW_SHAPE_FIELDS) {
    const left = before[field] ?? null, right = after[field] ?? null
    if (typeof left === 'number' || typeof right === 'number') {
      if (typeof left !== 'number' || typeof right !== 'number' || !reviewNumberEquals(left, right)) return false
    } else if (left !== right) return false
  }
  const previous = before.polygon, next = after.polygon
  if (!previous?.length || !next?.length) return (previous?.length || 0) === (next?.length || 0)
  if (previous.length !== next.length) return false
  const dx = next[0]![0] - previous[0]![0], dy = next[0]![1] - previous[0]![1]
  return previous.every(([x, y], index) => reviewNumberEquals(x + dx, next[index]![0]) && reviewNumberEquals(y + dy, next[index]![1]))
}

/** 只有服务端已判定复核失效、且仍含设施或购物车商品的空间才需要额外处理（跨空间重叠不再导致复核失效）。 */
export function modifiedSpacesWithFacilities(zones: ZoneObject[], objects: OfficeObject[], cart: CartItem[]) {
  return zones.filter(zone => zone.reviewConfirmation?.status === 'STALE')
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
