import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { OfficeModuleTemplate } from '~/types/officeModule'
import type { OfficeLayoutSpacing } from '~/utils/officeAutoLayout'
import { layoutRectInsideRing, seatSideRect } from '~/utils/officeAutoLayout'
import { furnitureById, manualFurnitureDisplayName } from '~/utils/manualFurniture'
import { uid } from '~/utils/helpers'
import { zoneLayoutExclusions } from './spatial/obstacles'
import { confirmedFireClearanceRegions, isFireClearanceRestrictedFurniture, type FireClearanceRegion } from './spatial/fireClearance'
import { ringWithinPlacementAreas } from './spatial/layoutRegions'
import { rotatedFurnitureFootprint as officeFurnitureFootprint, type LayoutBlocker } from './layoutConstraints'
import { channelRects } from './layoutChannels'
import { furnitureIntersects } from './meetingFurnitureCollision'
import { RACETRACK_TABLE } from './meetingRingTable'
import { furnitureFootprintRings, furnitureOverlapsBlocker, furnitureUsesPolygonFootprint, hasObliqueRotation, rectRing } from './furnitureFootprint'

export const OFFICE_MODULE_DRAG_TYPE = 'application/x-rsdp-office-module'

export interface OfficeFurniturePlacement {
  zoneId: string
  template: OfficeModuleTemplate
  widthMm: number
  depthMm: number
  rotation: 0 | 90 | 180 | 270
  spacing: OfficeLayoutSpacing
}

export { rotatedFurnitureFootprint as officeFurnitureFootprint } from './layoutConstraints'

export function layoutFurnitureName(item: FurnitureObject) {
  const template = furnitureById.get(item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || '')
  return manualFurnitureDisplayName(item.label?.trim() || item.moduleSnapshot?.name || template?.name || '家具',
    item.moduleSnapshot?.category || template?.category)
}

export function manualOfficeFurniture(draft: OfficeFurniturePlacement, xMm: number, yMm: number): FurnitureObject {
  return {
    id: '', kind: 'furniture', zoneId: draft.zoneId, productId: '', furnitureTemplateId: draft.template.id,
    x: xMm - draft.widthMm / 2, y: yMm - draft.depthMm / 2,
    w: draft.widthMm, h: draft.depthMm, rotation: draft.rotation, label: draft.template.name,
    ...('custom' in draft.template ? { moduleSnapshot: { ...draft.template } } : {}),
    heightMm: draft.template.heightMm, wingWidthMm: 550, layoutConfirmed: false,
  }
}

/** 返回家具占用的已确认消防净空（仅受限家具；座椅允许进入）。 */
export function fireClearanceFurnitureRegion(zone: ZoneObject, item: FurnitureObject): FireClearanceRegion | null {
  if (!isFireClearanceRestrictedFurniture(item)) return null
  for (const region of confirmedFireClearanceRegions(zone)) {
    if (furnitureOverlapsBlocker(item, region)) return region
  }
  return null
}

export function fireClearancePlacementProblem(zone: ZoneObject, item: FurnitureObject): string | null {
  const region = fireClearanceFurnitureRegion(zone, item)
  return region
    ? `此位置进入「${region.label}」的已确认消防净空 ${Math.round(region.clearanceMm)}mm 禁放范围，大型不便移动家具不可摆放`
    : null
}

/** 返回完全落在空间内的占地多边形，供草稿提示和正式放置共用。 */
export function officeFurnitureFootprintWithinRoom(candidate: FurnitureObject, room: Array<[number, number]>) {
  if (room.length < 3) return null
  if (!furnitureUsesPolygonFootprint(candidate)) {
    const footprint = officeFurnitureFootprint(candidate)
    return layoutRectInsideRing(footprint, room) ? [rectRing(footprint)] : null
  }
  const rings = furnitureFootprintRings(candidate)
  const roomArea = [{ outer: room, holes: [] }]
  return rings.every(ring => ringWithinPlacementAreas(roomArea, ring)) ? rings : null
}

/** 手动摆放/移动/旋转的硬校验：占地在轮廓内、不与他人重叠、不占入口/禁放区。座椅净空等设计建议不在这里拦截。 */
export function officePlacementHardProblem(zone: ZoneObject, candidate: FurnitureObject, existing: FurnitureObject[], spacing: OfficeLayoutSpacing): string | null {
  if (zone.reviewUnit !== 'mm' || candidate.zoneId !== zone.id) return '请在当前已校准空间内放置'
  if (![candidate.x, candidate.y, candidate.w, candidate.h, candidate.rotation, spacing.wallMm, spacing.gapMm].every(Number.isFinite)
    || candidate.w < 10 || candidate.h < 10 || spacing.wallMm < 0 || spacing.gapMm < 0) return '家具尺寸或间距无效'
  if ((candidate.moduleSnapshot?.glyphTemplateId || candidate.furnitureTemplateId) === RACETRACK_TABLE && candidate.w <= candidate.h) return '跑道形环桌的宽度必须大于进深'
  const rings = officeFurnitureFootprintWithinRoom(candidate, zone.polygon || [])
  if (!rings) return '此位置超出空间边界'
  // 泡泡图仅作布置可视化，不限制家具位置；真实房间轮廓仍是硬边界。
  // L 型桌按主台面 + 侧翼两块判定，内角可放椅子或相邻家具。
  for (const item of existing) {
    if (item.zoneId !== zone.id || !furnitureIntersects(candidate, item, spacing.gapMm)) continue
    const names = `「${layoutFurnitureName(candidate)}」与「${layoutFurnitureName(item)}」`
    if (spacing.gapMm === 0 || furnitureIntersects(candidate, item)) return names + '的占地重叠'
    return `${names}的间距不足 ${spacing.gapMm} mm`
  }
  for (const area of zoneLayoutExclusions(zone)) {
    if (furnitureOverlapsBlocker(candidate, area)) return '此位置占用了入口或禁放区'
  }
  // SE-R08：已人工确认的消防净空对受限家具硬阻断，可移动座椅允许；历史/无尺寸仅提示。
  const fireProblem = fireClearancePlacementProblem(zone, candidate)
  if (fireProblem) return fireProblem
  return null
}

/** Like server confirmation, use the first finite saved depth; zero leaves the channel unshortened. */
export function savedFurnitureChannelBlockers(zone: ZoneObject, furniture: FurnitureObject[]): LayoutBlocker[] {
  const channels = zone.layoutPreferences?.channels || []
  if (!channels.length) return []
  const firstLayout = furniture.find(item => Number.isFinite(item.layoutSettings?.firstBlockDepthMm))?.layoutSettings
  return channelRects(zone, channels, firstLayout?.firstBlockDepthMm)
}

export function furnitureChannelProblem(item: FurnitureObject, blockers: LayoutBlocker[]): string | null {
  return blockers.some(blocker => furnitureOverlapsBlocker(item, blocker))
    ? '家具压占通道，请调整家具或通道位置' : null
}

/** 座椅净空软提示：桌子座椅侧净空（默认 560mm）延伸出轮廓时返回提示文案；手动操作和确认均不据此拦截。 */
export function officePlacementSoftWarning(zone: ZoneObject, candidate: FurnitureObject, spacing: OfficeLayoutSpacing): string | null {
  const footprint = officeFurnitureFootprint(candidate)
  // Chairs (meeting seats) keep the clearance on all sides; desks and other
  // modules only owe the wall clearance on the seat side — panel sides may
  // touch the wall.
  const kind = candidate.moduleSnapshot?.kind || furnitureById.get(candidate.furnitureTemplateId || '')?.kind
  const corner = !!kind && ['l-desk', 'rounded-l-desk', 'u-desk'].includes(kind)
  // Manual placement and confirmation only owe the configured wall distance on the seat side; the stricter seat aisle is enforced by the auto planner.
  const seatWall = Math.max(spacing.wallMm, kind === 'desk' ? 560 : 0)
  const wallChecked = candidate.layoutRole === 'seat'
    ? { x: footprint.x - spacing.wallMm, y: footprint.y - spacing.wallMm, w: footprint.w + spacing.wallMm * 2, h: footprint.h + spacing.wallMm * 2 }
    : seatSideRect({ ...footprint, rotation: candidate.rotation, mirrorX: candidate.mirrorX, mirrorY: candidate.mirrorY }, seatWall, corner)
  if (!layoutRectInsideRing(wallChecked, zone.polygon || [])) return '座椅一侧离墙净空不足 560mm'
  return null
}

/** Validate a translated selection against the room and furniture outside the selection. */
export function officeFurnitureMoveProblem(zone: ZoneObject, candidates: FurnitureObject[], existing: FurnitureObject[]): string | null {
  if (!candidates.length || candidates.some(item => item.zoneId !== zone.id)) return '只能移动当前空间的家具'
  const movingIds = new Set(candidates.map(item => item.id))
  const others = existing.filter(item => !movingIds.has(item.id))
  const spacing: OfficeLayoutSpacing = { wallMm: 0, gapMm: 0, aisleMm: 0 }
  for (const candidate of candidates) {
    const problem = officePlacementHardProblem(zone, candidate, others, spacing)
    if (problem) return problem
  }
  return null
}

/** 移动/旋转生效后的软提示（座椅净空不足等），仅用于展示，不影响操作结果。 */
export function officeFurnitureMoveWarning(zone: ZoneObject, items: FurnitureObject[]): string | null {
  const spacing: OfficeLayoutSpacing = { wallMm: 0, gapMm: 0, aisleMm: 0 }
  for (const item of items) {
    const warning = officePlacementSoftWarning(zone, item, spacing)
    if (warning) return warning
  }
  return null
}

export function identifyManualFurniture(candidate: FurnitureObject): FurnitureObject {
  return { ...candidate, id: uid('f') }
}
