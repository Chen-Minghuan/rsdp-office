import type { CartItem, OfficeObject, ZoneObject } from '~/types/office'
import type { SpatialObstacleKind } from '~/types/spatial'

/** 弹窗逐空间展示的结构类内容明细；批注/箭头/参考图/测距不参与拦截与清空。 */
export interface ZoneStructuralContent {
  furniture: number
  selectedProducts: number
  obstacles: number
  obstacleKinds: Record<SpatialObstacleKind, number>
  layoutRegions: number
  channels: number
  facilities: number
  legacyExclusions: number
  cartLines: number
  total: number
}

export type GeometryGuardDecision = 'undo' | 'clear'
/** per-row：逐空间独立「撤销/清空」；merge：合并前按空间展示内容，右下角统一「撤销/清空」；confirm：拆分类操作按空间展示内容，右下角统一「取消/清空」。 */
export type GeometryGuardVariant = 'per-row' | 'merge' | 'confirm'
export interface GeometryGuardRow {
  zoneId: string
  zoneName: string
  content: ZoneStructuralContent
  /** 合并等操作补充说明，例如被并入空间名称。 */
  note?: string
}

const OBSTACLE_KINDS: SpatialObstacleKind[] = ['DOOR_OPENING', 'DOOR_CLEARANCE', 'DOUBLE_DOOR', 'SLIDING_DOOR', 'WINDOW', 'NO_PLACEMENT', 'COLUMN', 'SHAFT', 'OTHER']

function emptyObstacleCounts(): Record<SpatialObstacleKind, number> {
  return { DOOR_OPENING: 0, DOOR_CLEARANCE: 0, DOUBLE_DOOR: 0, SLIDING_DOOR: 0, WINDOW: 0, NO_PLACEMENT: 0, COLUMN: 0, SHAFT: 0, OTHER: 0 }
}

/** 统计指定空间内的结构类对象；多个空间合并统计时购物车行按行 ID 去重。 */
export function structuralContentForZones(zones: ZoneObject[], objects: OfficeObject[], cart: CartItem[]): ZoneStructuralContent {
  const zoneIds = new Set(zones.map(zone => zone.id))
  const furniture = objects.filter(object => object.kind === 'furniture' && zoneIds.has(object.zoneId))
  const obstacleKinds = emptyObstacleCounts()
  let obstacles = 0, layoutRegions = 0, facilities = 0, channels = 0, legacyExclusions = 0
  for (const zone of zones) {
    for (const obstacle of zone.obstacles || []) {
      obstacles++
      if (OBSTACLE_KINDS.includes(obstacle.kind)) obstacleKinds[obstacle.kind]++
      else obstacleKinds.OTHER++
    }
    layoutRegions += zone.layoutRegions?.length || 0
    facilities += zone.facilities?.length || 0
    channels += zone.layoutPreferences?.channels?.length || 0
    legacyExclusions += zone.layoutPreferences?.exclusions?.length || 0
  }
  const referencedLines = new Set(furniture.map(item => item.productSelection?.cartLineId).filter((id): id is string => !!id))
  const cartLines = cart.filter(row => (row.zoneId ? zoneIds.has(row.zoneId) : false) || referencedLines.has(row.id)).length
  const selectedProducts = furniture.filter(item => !!item.productSelection || !!item.productId).length
  return {
    furniture: furniture.length,
    selectedProducts,
    obstacles,
    obstacleKinds,
    layoutRegions,
    channels,
    facilities,
    legacyExclusions,
    cartLines,
    total: furniture.length + obstacles + layoutRegions + channels + facilities + legacyExclusions + cartLines,
  }
}

export function zoneStructuralContent(zone: ZoneObject, objects: OfficeObject[], cart: CartItem[]): ZoneStructuralContent {
  return structuralContentForZones([zone], objects, cart)
}

export function hasStructuralContent(content: ZoneStructuralContent): boolean {
  return content.total > 0
}

/**
 * 清空空间内结构类对象时对 zone 的补丁：建筑障碍、泡泡布置区、设施、通道与旧版禁放区；
 * 保留名称、用途、轮廓、测距连线和其余排版偏好。
 */
export function clearZoneStructuralPatch(zone: ZoneObject): Partial<ZoneObject> {
  const patch: Partial<ZoneObject> = {
    obstacles: [],
    layoutRegions: [],
    facilities: [],
  }
  const preferences = zone.layoutPreferences
  if (preferences && (preferences.channels?.length || preferences.exclusions?.length)) {
    const { channels: _channels, exclusions: _exclusions, ...rest } = preferences
    patch.layoutPreferences = rest
  }
  return patch
}
