import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { FurnitureTemplate } from '~/types/manualCanvas'
import type { LayoutBlocker, LayoutExclusion, LayoutObjective, LayoutPreferences } from '~/types/layoutPlanning'
import type { OfficeArrangementPresetId, OfficeProductStyleId } from '~/types/officeArrangement'
import type { OfficeLayoutSpacing } from '~/utils/officeAutoLayout'
import { layoutRectInsideRing, seatSideRect } from '~/utils/officeAutoLayout'
import { canvasZoneBounds } from '~/utils/officeCanvasView'
import { channelRects } from '~/utils/layoutChannels'
import { zoneLayoutExclusions } from '~/utils/spatial/obstacles'
import { fireClearanceBlockers } from '~/utils/spatial/fireClearance'
import { rotatedFurnitureFootprint } from '~/utils/layoutConstraints'
import { furnitureIntersects } from './meetingFurnitureCollision'
import { furnitureById } from '~/utils/manualFurniture'
import { furnitureOverlapsBlocker } from '~/utils/furnitureFootprint'
import { fireClearanceFurnitureRegion, officeFurnitureFootprintWithinRoom } from '~/utils/officeManualPlacement'
import { OFFICE_ARRANGEMENT_RULE_VERSION } from '~/utils/officeArrangementPresets'
import { replaceableLayoutIds } from '~/utils/layoutPlanning'

export type RulePieceRole = 'primary' | 'seat'

export interface RulePiece {
  templateId: string
  /** 未旋转外框左上角；旋转围绕中心进行，与现有 FurnitureObject 约定一致。 */
  x: number
  y: number
  w: number
  h: number
  rotation: number
  role: RulePieceRole
  mirrorX?: boolean
  mirrorY?: boolean
  label?: string
}

export interface RuleGroup {
  pieces: RulePiece[]
  width: number
  height: number
  /** 组合逻辑座位数（未配置椅子时也用于容量估算）。 */
  seats: number
  tables?: number
}

export interface RulePlacementCounts {
  seats?: number
  officeSeats?: number
  guestSeats?: number
}

export interface RuleSeatCheck {
  clearance: number
  corner: boolean
}

export interface RuleLayoutContext {
  zone: ZoneObject
  existing: FurnitureObject[]
  retained: FurnitureObject[]
  replaceIds: string[]
  spacing: OfficeLayoutSpacing
  preferences: LayoutPreferences
  presetId: OfficeArrangementPresetId
  productStyleId: OfficeProductStyleId
  layoutLabel: string
  includeChairs: boolean
  objective: LayoutObjective
  goal: number
  blockers: Array<LayoutBlocker | LayoutExclusion>
  template: FurnitureTemplate
  widthMm: number
  depthMm: number
  seatClearanceMm: number
  seatCheck: RuleSeatCheck | null
  warnings: string[]
}

export interface RulePlacementState {
  ctx: RuleLayoutContext
  items: FurnitureObject[]
  seats: number
  officeSeats: number
  guestSeats: number
  nextId: number
}

export interface RulePlacementMeta extends RulePlacementCounts {
  gapMm?: number
  blockerGapMm?: number
  skipSeatCheck?: boolean
}

const EPS = 0.001
const CHAIR_KINDS = new Set(['chair'])

export function createRuleContext(
  zone: ZoneObject,
  existing: FurnitureObject[],
  template: FurnitureTemplate,
  spec: { widthMm: number; depthMm: number },
  spacing: OfficeLayoutSpacing,
  preferences: LayoutPreferences,
  presetId: OfficeArrangementPresetId,
  productStyleId: OfficeProductStyleId,
  layoutLabel: string,
  seatCheck: RuleSeatCheck | null = null,
): RuleLayoutContext {
  const channels = channelRects(zone, preferences.channels || [])
  const blockers: Array<LayoutBlocker | LayoutExclusion> = [...zoneLayoutExclusions(zone), ...channels]
  const replaceIds = replaceableLayoutIds(zone, existing, {
    module: template as never,
    widthMm: spec.widthMm,
    depthMm: spec.depthMm,
    spacing,
    productStyleId,
    presetId,
    preferences,
  })
  const retained = existing.filter(item => item.zoneId === zone.id && !replaceIds.includes(item.id))
  const warnings = [
    zoneLayoutExclusions(zone).length ? '已按已记录的柱、门洞净空和禁放区避障；请复核现场通道' : '门窗、柱及真实通道尚未自动核验；请在空间核对中补充',
    ...(fireClearanceBlockers(zone).length ? ['已按已确认消防净空避让大型不便移动家具（可移动座椅允许）'] : []),
  ]
  if (preferences.objective === 'max-capacity') warnings.push('最大容量为当前硬约束下的可容纳上限探索值，不等于施工或法规核准容量')
  return {
    zone, existing, retained, replaceIds, spacing, preferences, presetId, productStyleId,
    layoutLabel, includeChairs: preferences.includeChairs, objective: preferences.objective || 'target-seats',
    goal: preferences.objective === 'max-capacity' ? 0 : preferences.objective === 'fixed-quantity' ? preferences.fixedQuantity || 0 : preferences.targetSeats,
    blockers, template, widthMm: spec.widthMm, depthMm: spec.depthMm,
    seatClearanceMm: preferences.seatClearanceMm || 0, seatCheck, warnings,
  }
}

export function createRuleState(ctx: RuleLayoutContext): RulePlacementState {
  return { ctx, items: [], seats: 0, officeSeats: 0, guestSeats: 0, nextId: 0 }
}

export function makePiece(
  templateId: string,
  cx: number,
  cy: number,
  opts: { widthMm?: number; depthMm?: number; rotation?: number; role?: RulePieceRole; mirrorX?: boolean; mirrorY?: boolean; label?: string } = {},
): RulePiece {
  const template = furnitureById.get(templateId)
  if (!template) throw new Error(`未找到家具模板：${templateId}`)
  const w = opts.widthMm ?? template.widthMm
  const h = opts.depthMm ?? template.depthMm
  const rotation = ((opts.rotation ?? 0) % 360 + 360) % 360
  const role = opts.role ?? (CHAIR_KINDS.has(template.kind) ? 'seat' : 'primary')
  return {
    templateId, x: cx - w / 2, y: cy - h / 2, w, h, rotation, role,
    ...(opts.mirrorX ? { mirrorX: true } : {}),
    ...(opts.mirrorY ? { mirrorY: true } : {}),
    ...(opts.label ? { label: opts.label } : {}),
  }
}

/** 围绕家具中心按画布顺时针角度旋转并用未旋转宽深定位。 */
export function rotatePointAround(point: { x: number; y: number }, center: { x: number; y: number }, angle: number) {
  const radians = angle * Math.PI / 180
  const cos = Math.cos(radians), sin = Math.sin(radians)
  const dx = point.x - center.x, dy = point.y - center.y
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos }
}

export function rotatePiece(piece: RulePiece, center: { x: number; y: number }, angle: number): RulePiece {
  const pieceCenter = { x: piece.x + piece.w / 2, y: piece.y + piece.h / 2 }
  const nextCenter = rotatePointAround(pieceCenter, center, angle)
  return {
    ...piece,
    x: nextCenter.x - piece.w / 2,
    y: nextCenter.y - piece.h / 2,
    rotation: ((piece.rotation + angle) % 360 + 360) % 360,
  }
}

export function normalizeGroup(pieces: RulePiece[], seats: number, tables?: number): RuleGroup {
  if (!pieces.length) throw new Error('组合不能为空')
  const boxes = pieces.map(piece => rotatedFurnitureFootprint(piece))
  const minX = Math.min(...boxes.map(box => box.x))
  const minY = Math.min(...boxes.map(box => box.y))
  const maxX = Math.max(...boxes.map(box => box.x + box.w))
  const maxY = Math.max(...boxes.map(box => box.y + box.h))
  return {
    pieces: pieces.map(piece => ({ ...piece, x: piece.x - minX, y: piece.y - minY })),
    width: maxX - minX,
    height: maxY - minY,
    seats,
    ...(tables != null ? { tables } : {}),
  }
}

export function rotateGroup(group: RuleGroup, angle: number): RuleGroup {
  const normalized = ((angle % 360) + 360) % 360
  if (!normalized) return group
  const center = { x: group.width / 2, y: group.height / 2 }
  return normalizeGroup(group.pieces.map(piece => rotatePiece(piece, center, normalized)), group.seats, group.tables)
}

export function shiftPieces(group: RuleGroup, dx: number, dy: number): RulePiece[] {
  return group.pieces.map(piece => ({ ...piece, x: piece.x + dx, y: piece.y + dy }))
}

function templateFor(piece: RulePiece) {
  return furnitureById.get(piece.templateId)
}

function layoutContextFor(ctx: RuleLayoutContext, template: FurnitureTemplate, role: RulePieceRole): 'workstation' | 'meeting' | 'other' {
  if (role === 'seat') return template.kind === 'chair' && ctx.template.category === '会议与洽谈' ? 'meeting' : 'other'
  if (['职员桌', '主管桌', '高管桌'].includes(template.category)) return 'workstation'
  if (template.category === '会议与洽谈' || ['round-table', 'oval-table'].includes(template.kind)) return 'meeting'
  return 'other'
}

export function itemFromPiece(ctx: RuleLayoutContext, piece: RulePiece, id: string): FurnitureObject {
  const template = templateFor(piece)
  if (!template) throw new Error(`未找到家具模板：${piece.templateId}`)
  const role = piece.role
  return {
    id, kind: 'furniture', zoneId: ctx.zone.id, productId: '',
    x: piece.x, y: piece.y, w: piece.w, h: piece.h, rotation: piece.rotation,
    ...(piece.mirrorX ? { mirrorX: true } : {}),
    ...(piece.mirrorY ? { mirrorY: true } : {}),
    furnitureTemplateId: piece.templateId,
    label: piece.label || (role === 'seat' ? template.name : template.name),
    layoutGroupId: `auto:${ctx.zone.id}`,
    layoutRole: role,
    layoutConfirmed: false,
    heightMm: template.heightMm,
    ...(role === 'seat' ? {} : { wingWidthMm: 550 }),
    layoutSettings: {
      mode: 'auto',
      // 组内贴靠（椅子靠桌、拼接桌、成对工位）由规则引擎按 faceGap/backGap/chairGap 控制，
      // 统一以 0 同排净距写入，避免确认校验把组内合法贴靠误判为间距不足。
      spacing: { ...ctx.spacing, gapMm: 0 },
      productStyleId: ctx.productStyleId,
      arrangementPresetId: ctx.presetId,
      arrangementRuleVersion: OFFICE_ARRANGEMENT_RULE_VERSION,
      layoutContext: layoutContextFor(ctx, template, role),
    },
  }
}

export interface RuleCanPlaceOptions extends RulePlacementMeta {
  extraCheck?: (item: FurnitureObject) => boolean
}

function seatSideFits(ctx: RuleLayoutContext, item: FurnitureObject, template: FurnitureTemplate) {
  if (!ctx.seatCheck || item.layoutRole === 'seat') return true
  const polygon = ctx.zone.polygon || []
  if (template.kind === 'pair-desk' || template.kind === 'four-desk') {
    // 对桌/四人桌两侧都需落椅，双侧净空都不能越出房间轮廓。
    return [item.rotation, item.rotation + 180].every(rotation =>
      layoutRectInsideRing(seatSideRect({ ...rotatedFurnitureFootprint(item), rotation, mirrorX: item.mirrorX, mirrorY: item.mirrorY }, ctx.seatCheck!.clearance, false), polygon))
  }
  if (template.kind === 'y-desk' || !['desk', 'l-desk', 'rounded-l-desk'].includes(template.kind)) return true
  const footprint = rotatedFurnitureFootprint(item)
  const seatRect = seatSideRect(
    { ...footprint, rotation: item.rotation, mirrorX: item.mirrorX, mirrorY: item.mirrorY },
    ctx.seatCheck.clearance,
    ctx.seatCheck.corner,
  )
  return layoutRectInsideRing(seatRect, polygon)
}

export function canPlaceItem(state: RulePlacementState, item: FurnitureObject, opts: RuleCanPlaceOptions = {}): boolean {
  const ctx = state.ctx
  const gap = opts.gapMm ?? ctx.spacing.gapMm
  const blockerGap = opts.blockerGapMm ?? 0
  const template = furnitureById.get(item.furnitureTemplateId || '')
  if (!template) return false
  if (!officeFurnitureFootprintWithinRoom(item, ctx.zone.polygon || [])) return false
  if (!seatSideFits(ctx, item, template)) return false
  if (ctx.blockers.some(blocker => furnitureOverlapsBlocker(item, blocker as LayoutBlocker)) || (blockerGap > 0 && ctx.blockers.some(blocker => {
    const rect = rotatedFurnitureFootprint(item)
    return rect.x < blocker.x + blocker.w + blockerGap - EPS && blocker.x < rect.x + rect.w + blockerGap - EPS
      && rect.y < blocker.y + blocker.h + blockerGap - EPS && blocker.y < rect.y + rect.h + blockerGap - EPS
  }))) return false
  // SE-R08：已确认消防净空只拦截受限家具（大型不便移动家具），座椅仍可进入。
  if (fireClearanceFurnitureRegion(ctx.zone, item)) return false
  if (ctx.retained.some(other => furnitureIntersects(item, other, gap))) return false
  if (state.items.some(other => furnitureIntersects(item, other, gap))) return false
  if (opts.extraCheck && !opts.extraCheck(item)) return false
  return true
}

export function canPlacePieces(state: RulePlacementState, pieces: RulePiece[], opts: RuleCanPlaceOptions = {}): boolean {
  const ctx = state.ctx
  const items = pieces.map((piece, index) => itemFromPiece(ctx, piece, `__probe-${index}`))
  for (let i = 0; i < items.length; i++) {
    if (!canPlaceItem(state, items[i]!, { ...opts, gapMm: opts.gapMm ?? ctx.spacing.gapMm })) return false
    for (let j = 0; j < i; j++) {
      if (furnitureIntersects(items[i]!, items[j]!, 0)) return false
    }
  }
  return true
}

export function commitRulePieces(state: RulePlacementState, pieces: RulePiece[], counts: RulePlacementCounts = {}, opts: RuleCanPlaceOptions = {}): boolean {
  if (!canPlacePieces(state, pieces, opts)) return false
  const ctx = state.ctx
  for (const piece of pieces) {
    const id = `plan-rule-${state.nextId++}`
    state.items.push(itemFromPiece(ctx, piece, id))
  }
  const office = counts.officeSeats || 0
  const guest = counts.guestSeats || 0
  const total = counts.seats != null ? counts.seats : office + guest
  state.seats += total
  state.officeSeats += office
  state.guestSeats += guest
  return true
}

export function commitRuleGroup(state: RulePlacementState, pieces: RulePiece[], counts: RulePlacementCounts, opts: RuleCanPlaceOptions = {}): boolean {
  return commitRulePieces(state, pieces, counts, opts)
}

function maxGroupsForGoal(state: RulePlacementState, groupSeats: number, override?: number) {
  if (override != null) return override
  if (state.ctx.goal > 0 && groupSeats > 0) return Math.max(0, Math.ceil((state.ctx.goal - state.seats) / groupSeats))
  return Number.POSITIVE_INFINITY
}

export interface RuleGroupGridOptions {
  align?: 'center' | 'spread'
  gapX?: number
  gapY?: number
  wallMm?: number
  maxGroups?: number
  tryRotate?: boolean
  /** 优先使用的旋转角；仅在优先方向放不下任何一组时才回退另一方向。 */
  preferAngle?: 0 | 90
  /** 限定可用旋转角集合；传入后覆盖 tryRotate 与 preferAngle。 */
  allowedAngles?: Array<0 | 90>
  counts?: (group: RuleGroup) => RulePlacementCounts
  extraCheck?: (item: FurnitureObject) => boolean
  gapMm?: number
}

/** 在房间内按网格重复组合；被柱/保留家具挡住的位置跳过，其余位置继续排布。 */
export function placeGroupGrid(state: RulePlacementState, group: RuleGroup, opts: RuleGroupGridOptions = {}): number {
  const ctx = state.ctx
  const bounds = canvasZoneBounds(ctx.zone)
  const wall = opts.wallMm ?? ctx.spacing.wallMm
  const gapX = opts.gapX ?? ctx.spacing.gapMm
  const gapY = opts.gapY ?? ctx.spacing.aisleMm
  const limit = maxGroupsForGoal(state, group.seats, opts.maxGroups)
  if (!Number.isFinite(limit) ? false : limit <= 0) return 0
  const align = opts.align || 'center'
  const orientationPasses: Array<Array<0 | 90>> = opts.allowedAngles
    ? (opts.allowedAngles.length ? [[...new Set(opts.allowedAngles)]] : [])
    : opts.tryRotate && opts.preferAngle != null
      ? [[opts.preferAngle], [opts.preferAngle === 0 ? 90 : 0]]
      : [opts.tryRotate ? [0, 90] : [0]]
  let best: { rotated: number; pieces: RulePiece[] } | null = null
  let bestScore = -1
  for (const orientations of orientationPasses) {
    if (best) break
    for (const angle of orientations) {
      const rotated = rotateGroup(group, angle)
      const spanX = bounds.maxX - bounds.minX, spanY = bounds.maxY - bounds.minY
      if (rotated.width + wall * 2 > spanX + EPS || rotated.height + wall * 2 > spanY + EPS) continue
      const nxRaw = Math.max(0, Math.floor((spanX - wall * 2 + gapX + EPS) / (rotated.width + gapX)))
      const nyRaw = Math.max(0, Math.floor((spanY - wall * 2 + gapY + EPS) / (rotated.height + gapY)))
      if (!nxRaw || !nyRaw) continue
      // 当外排因座席净空贴墙被整排剔除时，尝试退 1 排/列重新居中，避免少于更松档位。
      const nxChoices = align === 'spread' ? [nxRaw] : nxRaw > 1 ? [nxRaw, nxRaw - 1] : [nxRaw]
      const nyChoices = align === 'spread' ? [nyRaw] : nyRaw > 1 ? [nyRaw, nyRaw - 1] : [nyRaw]
      for (const nx of nxChoices) for (const ny of nyChoices) {
        const usedW = nx * rotated.width + (nx - 1) * gapX
        const usedH = ny * rotated.height + (ny - 1) * gapY
        const stepX = align === 'spread' && nx > 1 ? (spanX - wall * 2 - rotated.width) / (nx - 1) : rotated.width + gapX
        const stepY = align === 'spread' && ny > 1 ? (spanY - wall * 2 - rotated.height) / (ny - 1) : rotated.height + gapY
        const x0 = align === 'spread' ? bounds.minX + wall : bounds.minX + wall + (spanX - wall * 2 - usedW) / 2
        const y0 = align === 'spread' ? bounds.minY + wall : bounds.minY + wall + (spanY - wall * 2 - usedH) / 2
        const placements: RulePiece[] = []
        let count = 0
        for (let row = 0; row < ny && count < limit; row++) {
          for (let col = 0; col < nx && count < limit; col++) {
            const pieces = shiftPieces(rotated, x0 + col * stepX, y0 + row * stepY)
            if (!canPlacePieces(state, pieces, { gapMm: opts.gapMm, extraCheck: opts.extraCheck })) continue
            placements.push(...pieces)
            count++
          }
        }
        const score = count * (group.seats || 1)
        if (count && score > bestScore) {
          bestScore = score
          best = { rotated: angle, pieces: placements }
        }
      }
    }
  }
  if (!best) return 0
  let committed = 0
  const counts = opts.counts ? opts.counts(group) : { seats: group.seats }
  const total = best.pieces.length / group.pieces.length
  for (let index = 0; index < total; index++) {
    const pieces = best.pieces.slice(index * group.pieces.length, (index + 1) * group.pieces.length)
    if (commitRulePieces(state, pieces, counts, { gapMm: opts.gapMm, extraCheck: opts.extraCheck })) committed++
  }
  return committed
}

export interface RuleWallOptions {
  wallMm?: number
  gapMm?: number
  maxGroups?: number
  walls?: Array<'top' | 'right' | 'bottom' | 'left'>
  counts?: (group: RuleGroup) => RulePlacementCounts
  extraCheck?: (item: FurnitureObject) => boolean
}

export const WALL_ROTATIONS: Record<'top' | 'right' | 'bottom' | 'left', number> = { top: 0, right: 90, bottom: 180, left: 270 }

/** 将组合背靠墙沿四周排布；每个墙面居中成排，放不下的位置跳过。 */
export function placeGroupAlongWalls(state: RulePlacementState, group: RuleGroup, opts: RuleWallOptions = {}): number {
  const ctx = state.ctx
  const bounds = canvasZoneBounds(ctx.zone)
  const wall = opts.wallMm ?? ctx.spacing.wallMm
  const gap = opts.gapMm ?? ctx.spacing.gapMm
  const limit = maxGroupsForGoal(state, group.seats, opts.maxGroups)
  const walls = opts.walls || ['top', 'bottom', 'left', 'right']
  let committed = 0
  for (const side of walls) {
    if (committed >= limit) break
    const rotated = rotateGroup(group, WALL_ROTATIONS[side])
    const vertical = side === 'left' || side === 'right'
    const span = vertical ? bounds.maxY - bounds.minY : bounds.maxX - bounds.minX
    const usable = span - wall * 2
    if (rotated.width > usable + EPS && !vertical) continue
    if (vertical && rotated.height > usable + EPS) continue
    if (!vertical && rotated.height + wall * 2 > bounds.maxY - bounds.minY + EPS) continue
    if (vertical && rotated.width + wall * 2 > bounds.maxX - bounds.minX + EPS) continue
    const step = (vertical ? rotated.height : rotated.width) + gap
    const count = Math.max(0, Math.floor((usable + gap + EPS) / step))
    if (!count) continue
    const used = count * (vertical ? rotated.height : rotated.width) + (count - 1) * gap
    const offset = (usable - used) / 2
    for (let index = 0; index < count && committed < limit; index++) {
      let x0: number, y0: number
      if (!vertical) {
        x0 = bounds.minX + wall + offset + index * step
        y0 = side === 'top' ? bounds.minY + wall : bounds.maxY - wall - rotated.height
      } else {
        y0 = bounds.minY + wall + offset + index * step
        x0 = side === 'left' ? bounds.minX + wall : bounds.maxX - wall - rotated.width
      }
      const pieces = shiftPieces(rotated, x0, y0)
      const counts = opts.counts ? opts.counts(group) : { seats: group.seats }
      if (commitRulePieces(state, pieces, counts, { extraCheck: opts.extraCheck, gapMm: ctx.spacing.gapMm })) committed++
    }
  }
  return committed
}

export interface RuleSingleGroupOptions {
  tryRotate?: boolean
  /** 优先使用的旋转角；仅在优先方向放不下任何一组时才回退另一方向。 */
  preferAngle?: 0 | 90
  /** 限定可用旋转角集合；传入后覆盖 tryRotate。 */
  allowedAngles?: Array<0 | 90>
  wallMm?: number
  align?: 'center' | 'top' | 'bottom' | 'left' | 'right' | 'upper' | 'lower' | 'upperLeft' | 'lowerRight'
  counts?: (group: RuleGroup) => RulePlacementCounts
  extraCheck?: (item: FurnitureObject) => boolean
  gapMm?: number
}

export function placeSingleGroup(state: RulePlacementState, group: RuleGroup, opts: RuleSingleGroupOptions = {}): boolean {
  const ctx = state.ctx
  const bounds = canvasZoneBounds(ctx.zone)
  const wall = opts.wallMm ?? ctx.spacing.wallMm
  const align = opts.align || 'center'
  const angles: Array<0 | 90> = opts.allowedAngles
    ? [...new Set(opts.allowedAngles)]
    : opts.tryRotate ? [0, 90] : [0]
  for (const angle of angles) {
    const rotated = rotateGroup(group, angle)
    const spanX = bounds.maxX - bounds.minX, spanY = bounds.maxY - bounds.minY
    if (rotated.width + wall * 2 > spanX + EPS || rotated.height + wall * 2 > spanY + EPS) continue
    const freeX = spanX - wall * 2 - rotated.width
    const freeY = spanY - wall * 2 - rotated.height
    let x = bounds.minX + wall + freeX / 2
    let y = bounds.minY + wall + freeY / 2
    if (align === 'top') y = bounds.minY + wall
    else if (align === 'bottom') y = bounds.maxY - wall - rotated.height
    else if (align === 'left') x = bounds.minX + wall
    else if (align === 'right') x = bounds.maxX - wall - rotated.width
    else if (align === 'upper') y = bounds.minY + wall + freeY * 0.2
    else if (align === 'lower') y = bounds.minY + wall + freeY * 0.8
    else if (align === 'upperLeft') { x = bounds.minX + wall + freeX * 0.2; y = bounds.minY + wall + freeY * 0.2 }
    else if (align === 'lowerRight') { x = bounds.minX + wall + freeX * 0.8; y = bounds.minY + wall + freeY * 0.8 }
    const pieces = shiftPieces(rotated, x, y)
    const counts = opts.counts ? opts.counts(group) : { seats: group.seats }
    if (commitRulePieces(state, pieces, counts, { gapMm: opts.gapMm, extraCheck: opts.extraCheck })) return true
  }
  return false
}

function wallOriginsForRotation(bounds: ReturnType<typeof canvasZoneBounds>, width: number, height: number, wall: number, rotation: number) {
  const origins: Array<{ x: number; y: number }> = []
  const spanX = bounds.maxX - bounds.minX, spanY = bounds.maxY - bounds.minY
  const freeX = spanX - wall * 2 - width, freeY = spanY - wall * 2 - height
  if (freeX < -EPS || freeY < -EPS) return origins
  const left = bounds.minX + wall, right = bounds.maxX - wall - width
  const top = bounds.minY + wall, bottom = bounds.maxY - wall - height
  const push = (x: number, y: number) => {
    if (origins.some(origin => Math.abs(origin.x - x) < 1 && Math.abs(origin.y - y) < 1)) return
    origins.push({ x, y })
  }
  if (rotation === 0) { for (const t of [0.5, 0.25, 0.75, 0, 1]) push(left + freeX * t, top) }
  else if (rotation === 180) { for (const t of [0.5, 0.25, 0.75, 0, 1]) push(left + freeX * t, bottom) }
  else if (rotation === 90) { for (const t of [0.5, 0.25, 0.75, 0, 1]) push(right, top + freeY * t) }
  else { for (const t of [0.5, 0.25, 0.75, 0, 1]) push(left, top + freeY * t) }
  return origins
}

function interiorOrigins(bounds: ReturnType<typeof canvasZoneBounds>, width: number, height: number, wall: number) {
  const origins: Array<{ x: number; y: number }> = []
  const spanX = bounds.maxX - bounds.minX, spanY = bounds.maxY - bounds.minY
  const freeX = spanX - wall * 2 - width, freeY = spanY - wall * 2 - height
  if (freeX < -EPS || freeY < -EPS) return origins
  const left = bounds.minX + wall, top = bounds.minY + wall
  for (const py of [0.5, 0.25, 0.75]) for (const px of [0.5, 0.25, 0.75]) origins.push({ x: left + freeX * px, y: top + freeY * py })
  return origins
}

/** 在剩余空间放置一组组合家具（柜体/茶几/讲台/沙发等），靠墙时按朝向匹配对应墙面。 */
export function placeAccessoryBundle(
  state: RulePlacementState,
  group: RuleGroup,
  opts: { counts?: (group: RuleGroup) => RulePlacementCounts; gapMm?: number; wallMm?: number; tryRotate?: boolean; walls?: Array<'top' | 'right' | 'bottom' | 'left'>; extraCheck?: (item: FurnitureObject) => boolean } = {},
): boolean {
  const ctx = state.ctx
  const bounds = canvasZoneBounds(ctx.zone)
  const wall = opts.wallMm ?? ctx.spacing.wallMm
  const wallSides = opts.walls || ['top', 'bottom', 'left', 'right']
  const rotations = wallSides.map(side => WALL_ROTATIONS[side])
  if (opts.tryRotate) rotations.push(...[0, 90, 180, 270].filter(angle => !rotations.includes(angle)))
  for (const angle of [...new Set(rotations)]) {
    const rotated = rotateGroup(group, angle)
    for (const origin of wallOriginsForRotation(bounds, rotated.width, rotated.height, wall, angle)) {
      const pieces = shiftPieces(rotated, origin.x, origin.y)
      const counts = opts.counts ? opts.counts(group) : { seats: 0 }
      if (commitRulePieces(state, pieces, counts, { gapMm: opts.gapMm, extraCheck: opts.extraCheck })) return true
    }
  }
  // 房间内没有合适墙面（或贴墙位置被占）时，再尝试室内空位。
  for (const angle of [0, 90]) {
    const rotated = rotateGroup(group, angle)
    for (const origin of interiorOrigins(bounds, rotated.width, rotated.height, wall)) {
      const pieces = shiftPieces(rotated, origin.x, origin.y)
      const counts = opts.counts ? opts.counts(group) : { seats: 0 }
      if (commitRulePieces(state, pieces, counts, { gapMm: opts.gapMm, extraCheck: opts.extraCheck })) return true
    }
  }
  return false
}
