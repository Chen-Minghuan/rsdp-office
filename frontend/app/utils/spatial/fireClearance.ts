import type { ZoneObject } from '~/types/office'
import type { SpatialFacility } from '~/types/spatial'

/**
 * SE-R08 消防净空禁放规则（手动放置 / 自动排版 / 后端确认共用口径）：
 * - 依据：仅人工确认（clearanceConfirmed=true）且具备正数 clearanceMm 的 FIRE_FACILITY 净空构成禁放硬规则；
 *   历史提示型（有存量净空未确认）与无可信尺寸（缺净空）始终只提示不阻断。
 * - 受限家具：非座椅类家具（桌、柜、沙发、前台等大型/不便移动家具）；
 *   允许：座椅（layoutRole=seat、chair 模板/类目等可移动座椅）。
 * - 净空环：消防设备占地包围盒外扩 clearanceMm（与 facilities.ts 的 facilityClearanceRing 一致）。
 * 本模块保持无运行时依赖，便于各排版引擎与纯函数测试复用同一规则。
 */
export const FIRE_FACILITY_DEFAULT_CLEARANCE_MM = 300

export type FireClearanceState = 'confirmed' | 'legacy-hint' | 'no-dimension'

export interface FireClearanceRegion {
  facilityId: string
  label: string
  clearanceMm: number
  ring: Array<[number, number]>
  x: number
  y: number
  w: number
  h: number
}

export interface FireClearanceFurnitureLike {
  layoutRole?: string | null
  furnitureTemplateId?: string | null
  moduleSnapshot?: { kind?: string | null; category?: string | null; glyphTemplateId?: string | null } | null
}

function hasPositiveClearance(facility: SpatialFacility): boolean {
  return Number.isFinite(facility.clearanceMm) && (facility.clearanceMm as number) > 0
}

export function isConfirmedFireClearance(facility: SpatialFacility): boolean {
  return facility.kind === 'FIRE_FACILITY' && facility.shape === 'polygon'
    && facility.clearanceConfirmed === true && hasPositiveClearance(facility)
}

export function fireClearanceState(facility: SpatialFacility): FireClearanceState {
  if (facility.kind !== 'FIRE_FACILITY' || !hasPositiveClearance(facility)) return 'no-dimension'
  return isConfirmedFireClearance(facility) ? 'confirmed' : 'legacy-hint'
}

export function fireClearanceStatusText(facility: SpatialFacility): string {
  const state = fireClearanceState(facility)
  if (state === 'confirmed') {
    return `已确认消防净空 ${Math.round(facility.clearanceMm!)}mm 禁放范围：范围内禁止摆放大型不便移动家具（椅子等可移动座椅允许），手动放置、自动排版与确认校验一致执行。`
  }
  if (state === 'legacy-hint') {
    return `历史提示型标注：净空 ${Math.round(facility.clearanceMm!)}mm 未确认，仅提示、不阻断；确认后对大型不便移动家具生效。`
  }
  return `未设置可信净空尺寸：默认参考范围 ${FIRE_FACILITY_DEFAULT_CLEARANCE_MM}mm 仅提示、不阻断；填写并确认净空后生效。`
}

export function isFireClearanceRestrictedFurniture(item: FireClearanceFurnitureLike): boolean {
  if (item.layoutRole === 'seat') return false
  const templateId = item.furnitureTemplateId || item.moduleSnapshot?.glyphTemplateId || ''
  if (templateId.startsWith('chair-')) return false
  const kind = item.moduleSnapshot?.kind || ''
  if (kind === 'chair' || kind === 'seat') return false
  if (item.moduleSnapshot?.category === '座椅') return false
  return true
}

function confirmedFireClearanceRing(zone: ZoneObject, facility: SpatialFacility): Array<[number, number]> | null {
  if (!isConfirmedFireClearance(facility)) return null
  const points = facility.pointsMm || []
  if (points.length < 3) return null
  const factor = zone.reviewUnit === 'mm' ? -1 : 1
  const xs = points.map(point => point[0])
  const ys = points.map(point => point[1] * factor)
  if ([...xs, ...ys].some(value => !Number.isFinite(value))) return null
  const clearance = facility.clearanceMm!
  const minX = Math.min(...xs) - clearance, maxX = Math.max(...xs) + clearance
  const minY = Math.min(...ys) - clearance, maxY = Math.max(...ys) + clearance
  return [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
}

export function confirmedFireClearanceRegions(zone: ZoneObject): FireClearanceRegion[] {
  if (zone.reviewUnit !== 'mm') return []
  const regions: FireClearanceRegion[] = []
  for (const facility of zone.facilities || []) {
    if (!facility || facility.spaceId !== zone.id || !isConfirmedFireClearance(facility)) continue
    const ring = confirmedFireClearanceRing(zone, facility)
    if (!ring?.length) continue
    const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
    const minX = Math.min(...xs), minY = Math.min(...ys), maxX = Math.max(...xs), maxY = Math.max(...ys)
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) continue
    regions.push({
      facilityId: facility.facilityId,
      label: facility.name || '消防设备',
      clearanceMm: facility.clearanceMm!,
      ring,
      x: minX,
      y: minY,
      w: maxX - minX,
      h: maxY - minY,
    })
  }
  return regions
}

export function fireClearanceBlockers(zone: ZoneObject) {
  return confirmedFireClearanceRegions(zone).map(region => ({
    id: region.facilityId,
    label: region.label,
    x: region.x,
    y: region.y,
    w: region.w,
    h: region.h,
  }))
}

/** 确认净空对排版生效的绑定签名：调整净空值/位置或确认状态变化时变化，用于失效受影响排版；显隐不影响。 */
export function fireClearanceBindingSignature(zone: ZoneObject | null | undefined, facility: SpatialFacility | null | undefined): string | null {
  if (!zone || !facility || zone.reviewUnit !== 'mm' || !isConfirmedFireClearance(facility)) return null
  const ring = confirmedFireClearanceRing(zone, facility)
  if (!ring?.length) return null
  const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
  const values = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), facility.clearanceMm!]
  if (!values.every(Number.isFinite)) return null
  return values.map(value => Math.round(value * 100) / 100).join('|')
}
