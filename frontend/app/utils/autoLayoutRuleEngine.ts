import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { FurnitureTemplate } from '~/types/manualCanvas'
import type { LayoutPreferences, LayoutProposal } from '~/types/layoutPlanning'
import type { AutoLayoutSpaceRule, RuleArrangementMapping, RuleOrientation, RuleSpecOption, RuleUnitOption, RuleWallMode } from './autoLayoutRules'
import { ruleWallSidesForOrientation } from './autoLayoutRules'
import type { OfficeLayoutSpacing } from '~/utils/officeAutoLayout'
import { seatWallClearance, workstationSeatCorner, workstationSeatOverhang } from '~/utils/officeAutoLayout'
import { deskFillWalls, edgeFillSlots, planAdaptiveArrangement } from '~/utils/officeAdaptiveLayout'
import { canvasZoneBounds } from '~/utils/officeCanvasView'
import { zoneLayoutExclusions } from '~/utils/spatial/obstacles'
import { facilityLayoutHints } from '~/utils/spatial/facilities'
import { fireClearanceBlockers } from '~/utils/spatial/fireClearance'
import { channelRects } from '~/utils/layoutChannels'
import { furnitureById } from '~/utils/manualFurniture'
import { furnitureFootprintRects } from '~/utils/furnitureFootprint'
import { yDeskGeometry } from '~/utils/yDeskGeometry'
import { lPairDeskGeometry } from '~/utils/lPairDeskGeometry'
import { lPairMergeFromDesks } from '~/utils/manualFurnitureGroup'
import { officeFurnitureFootprintWithinRoom } from '~/utils/officeManualPlacement'
import { assignAutoLayoutDeskGroups } from './autoLayoutDeskGroups'
import { furnitureIntersects } from './meetingFurnitureCollision'
import { rotatedFurnitureFootprint } from '~/utils/layoutConstraints'
import { layoutSourceKey } from '~/utils/layoutPlanning'
import { productStyleForTemplate } from '~/utils/officeArrangementPresets'
import {
  commitRulePieces, createRuleContext, createRuleState, itemFromPiece, makePiece, normalizeGroup,
  placeAccessoryBundle, placeGroupAlongWalls, placeGroupGrid, placeSingleGroup, rotatePiece, rotatePointAround,
  type RuleGroup, type RuleLayoutContext, type RulePiece, type RulePlacementCounts, type RulePlacementState,
} from './autoLayoutRulePieces'

export interface RuleProposalOptions {
  template: FurnitureTemplate
  spec: RuleSpecOption
  spacing: OfficeLayoutSpacing
  preferences: LayoutPreferences
  mapping: RuleArrangementMapping
  preferTurned?: boolean
}

function ruleLayoutControl(input: Pick<RulePlanInput, 'orientation' | 'wallMode'>, spaceKey?: string) {
  const orientation = input.orientation ?? 'auto'
  const wallMode = input.wallMode ?? 'both'
  return {
    orientation,
    wallMode,
    allowedAngles: (orientation === 'horizontal' ? [0] : orientation === 'vertical' ? [90] : undefined) as Array<0 | 90> | undefined,
    wallSides: ruleWallSidesForOrientation(orientation, wallMode, spaceKey),
    strictOrientation: orientation === 'auto' ? undefined : orientation,
  }
}

const normalizeAngle = (angle: number) => ((angle % 360) + 360) % 360

type Rect = { x: number; y: number; w: number; h: number }

function contextFor(zone: ZoneObject, existing: FurnitureObject[], rule: AutoLayoutSpaceRule, options: RuleProposalOptions, layoutLabel: string) {
  const { template, spec, spacing, preferences, mapping } = options
  const style = productStyleForTemplate(template)
  const isStaffDesk = rule.key === 'staff'
  const effectiveSpacing = isStaffDesk ? { ...spacing, gapMm: 0 } : spacing
  const overhang = isStaffDesk ? workstationSeatOverhang(style) : 0
  const corner = isStaffDesk ? workstationSeatCorner(style) : false
  const seatCheck = isStaffDesk ? { clearance: seatWallClearance(effectiveSpacing, overhang), corner } : null
  return createRuleContext(zone, existing, template, spec, effectiveSpacing, preferences, mapping.presetId, style, layoutLabel, seatCheck)
}

function countSideChairs(length: number, chairWidthMm: number, gap = 100) {
  if (length < chairWidthMm - 0.001) return 0
  const pitch = chairWidthMm + gap
  return Math.max(1, Math.floor((length + gap + 0.001) / pitch))
}

function addSideChairs(
  pieces: RulePiece[],
  rect: Rect,
  side: 'north' | 'south' | 'east' | 'west',
  chairTemplateId: string,
  gap: number,
  includeChairs: boolean,
) {
  const chair = furnitureById.get(chairTemplateId)
  if (!chair) return 0
  const cw = chair.widthMm, ch = chair.depthMm
  const pitch = cw + 100
  if (side === 'north' || side === 'south') {
    const count = countSideChairs(rect.w, cw)
    for (let i = 0; i < count; i++) {
      const cx = rect.x + rect.w / 2 + (i - (count - 1) / 2) * pitch
      const cy = side === 'north' ? rect.y - gap - ch / 2 : rect.y + rect.h + gap + ch / 2
      if (includeChairs) pieces.push(makePiece(chairTemplateId, cx, cy, { rotation: side === 'north' ? 0 : 180 }))
    }
    return count
  }
  const count = countSideChairs(rect.h, cw)
  for (let i = 0; i < count; i++) {
    const cy = rect.y + rect.h / 2 + (i - (count - 1) / 2) * pitch
    const cx = side === 'west' ? rect.x - gap - ch / 2 : rect.x + rect.w + gap + ch / 2
    if (includeChairs) pieces.push(makePiece(chairTemplateId, cx, cy, { rotation: side === 'west' ? 270 : 90 }))
  }
  return count
}

function buildRectTableGroup(
  templateId: string,
  w: number,
  d: number,
  tableCount: number,
  opts: {
    tableGap?: number
    includeChairs: boolean
    sides: Array<'north' | 'south' | 'east' | 'west'>
    chairTemplateId: string
    chairGap?: number
  },
): RuleGroup {
  const gap = opts.tableGap ?? 0
  const pieces: RulePiece[] = []
  const width = tableCount * w + (tableCount - 1) * gap
  for (let i = 0; i < tableCount; i++) {
    pieces.push(makePiece(templateId, i * (w + gap) + w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 0 }))
  }
  let chairs = 0
  const rect = { x: 0, y: 0, w: width, h: d }
  for (const side of opts.sides) {
    chairs += addSideChairs(pieces, rect, side, opts.chairTemplateId, opts.chairGap ?? 0, opts.includeChairs)
  }
  return normalizeGroup(pieces, chairs, tableCount)
}

function buildUOGroup(
  templateId: string,
  w: number,
  d: number,
  count: number,
  mode: 'u' | 'o',
  opts: { includeChairs: boolean; chairTemplateId: string; chairGap?: number; tableGap?: number },
): RuleGroup {
  const tg = opts.tableGap ?? 0
  const pieces: RulePiece[] = []
  const safeCount = Math.max(mode === 'u' ? 3 : 4, count)
  let chairs = 0
  if (mode === 'u') {
    let wings = Math.max(1, Math.floor(safeCount / 3))
    let bottom = safeCount - 2 * wings
    if (bottom < 1) { wings = Math.max(0, Math.floor((safeCount - 1) / 2)); bottom = safeCount - 2 * wings }
    const bottomWidth = bottom * w + (bottom - 1) * tg
    const wingLen = wings * w + (wings - 1) * tg
    const width = Math.max(bottomWidth, 2 * d)
    const bottomX = (width - bottomWidth) / 2
    for (let i = 0; i < bottom; i++) {
      pieces.push(makePiece(templateId, bottomX + i * (w + tg) + w / 2, wingLen + d / 2, { widthMm: w, depthMm: d, rotation: 0 }))
    }
    for (let j = 0; j < wings; j++) {
      const cy = wingLen - w / 2 - j * (w + tg)
      pieces.push(makePiece(templateId, d / 2, cy, { widthMm: w, depthMm: d, rotation: 90 }))
      pieces.push(makePiece(templateId, width - d / 2, cy, { widthMm: w, depthMm: d, rotation: 90 }))
    }
    const gap = opts.chairGap ?? 0
    chairs += addSideChairs(pieces, { x: bottomX, y: wingLen, w: bottomWidth, h: d }, 'south', opts.chairTemplateId, gap, opts.includeChairs)
    chairs += addSideChairs(pieces, { x: 0, y: 0, w: d, h: wingLen }, 'west', opts.chairTemplateId, gap, opts.includeChairs)
    chairs += addSideChairs(pieces, { x: width - d, y: 0, w: d, h: wingLen }, 'east', opts.chairTemplateId, gap, opts.includeChairs)
    return normalizeGroup(pieces, chairs, safeCount)
  }
  let wings = Math.max(1, Math.round((safeCount - 2) / 4))
  let remaining = safeCount - 2 * wings
  if (remaining < 2) { wings = 1; remaining = safeCount - 2 }
  const topCount = Math.ceil(remaining / 2)
  const bottomCount = remaining - topCount
  const topWidth = topCount * w + (topCount - 1) * tg
  const bottomWidth = Math.max(1, bottomCount) * w + Math.max(0, bottomCount - 1) * tg
  const wingLen = wings * w + (wings - 1) * tg
  const width = Math.max(topWidth, bottomWidth)
  const topX = (width - topWidth) / 2
  const bottomX = (width - bottomWidth) / 2
  const bottomY = d + wingLen
  for (let i = 0; i < topCount; i++) pieces.push(makePiece(templateId, topX + i * (w + tg) + w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 0 }))
  for (let i = 0; i < bottomCount; i++) pieces.push(makePiece(templateId, bottomX + i * (w + tg) + w / 2, bottomY + d / 2, { widthMm: w, depthMm: d, rotation: 0 }))
  for (let j = 0; j < wings; j++) {
    const cy = d + j * (w + tg) + w / 2
    pieces.push(makePiece(templateId, d / 2, cy, { widthMm: w, depthMm: d, rotation: 90 }))
    pieces.push(makePiece(templateId, width - d / 2, cy, { widthMm: w, depthMm: d, rotation: 90 }))
  }
  const gap = opts.chairGap ?? 0
  chairs += addSideChairs(pieces, { x: topX, y: 0, w: topWidth, h: d }, 'north', opts.chairTemplateId, gap, opts.includeChairs)
  if (bottomCount > 0) chairs += addSideChairs(pieces, { x: bottomX, y: bottomY, w: bottomWidth, h: d }, 'south', opts.chairTemplateId, gap, opts.includeChairs)
  chairs += addSideChairs(pieces, { x: 0, y: d, w: d, h: wingLen }, 'west', opts.chairTemplateId, gap, opts.includeChairs)
  chairs += addSideChairs(pieces, { x: width - d, y: d, w: d, h: wingLen }, 'east', opts.chairTemplateId, gap, opts.includeChairs)
  return normalizeGroup(pieces, chairs, safeCount)
}

function estimateRectTableSeats(w: number, d: number, chairWidthMm = 550) {
  return 2 * countSideChairs(w, chairWidthMm) + 2 * countSideChairs(d, chairWidthMm)
}

function probeFits(state: RulePlacementState, group: RuleGroup, opts: { tryRotate?: boolean; allowedAngles?: Array<0 | 90> }) {
  const probe: RulePlacementState = {
    ...state,
    items: state.items.slice(),
    nextId: state.nextId,
  }
  return placeSingleGroup(probe, group, { tryRotate: opts.tryRotate, allowedAngles: opts.allowedAngles, counts: () => ({}) })
}

function chooseFitGroup(
  state: RulePlacementState,
  build: (count: number) => RuleGroup,
  options: { minCount: number; maxCount: number; preferredCount: number | null; tryRotate?: boolean; allowedAngles?: Array<0 | 90> },
): { count: number; group: RuleGroup } | null {
  const { minCount, maxCount, preferredCount, tryRotate = true, allowedAngles } = options
  if (preferredCount != null) {
    const start = Math.min(maxCount, Math.max(minCount, preferredCount))
    for (let count = start; count >= minCount; count--) {
      const group = build(count)
      if (probeFits(state, group, { tryRotate, allowedAngles })) return { count, group }
    }
    return null
  }
  for (let count = maxCount; count >= minCount; count--) {
    const group = build(count)
    if (probeFits(state, group, { tryRotate, allowedAngles })) return { count, group }
  }
  return null
}

function addWarning(state: RulePlacementState, message: string) {
  if (!state.ctx.warnings.includes(message)) state.ctx.warnings.push(message)
}

function blockersForPlanner(ctx: RuleLayoutContext, state: RulePlacementState): Rect[] {
  const retainedBlocks = ctx.retained.flatMap(item => furnitureFootprintRects(item) as Rect[])
  const placedBlocks = state.items.flatMap(item => furnitureFootprintRects(item) as Rect[])
  const exclusions = zoneLayoutExclusions(ctx.zone).map(area => ({ x: area.x, y: area.y, w: area.w, h: area.h }))
  const fireClearances = fireClearanceBlockers(ctx.zone).map(area => ({ x: area.x, y: area.y, w: area.w, h: area.h }))
  const channels = channelRects(ctx.zone, ctx.preferences.channels || []).map(area => ({ x: area.x, y: area.y, w: area.w, h: area.h }))
  return [...retainedBlocks, ...placedBlocks, ...exclusions, ...fireClearances, ...channels]
}

function isPrimaryDesk(item: FurnitureObject) {
  const template = furnitureById.get(item.furnitureTemplateId || '')
  return item.layoutRole !== 'seat' && template?.category === '职员桌'
}

function staffSeatsPerDesk(template: FurnitureTemplate) {
  if (template.kind === 'four-desk') return template.seatCount ?? 4
  if (template.kind === 'pair-desk') return template.seatCount ?? 2
  return template.kind === 'y-desk' ? 3 : 1
}

function staffTemplatePiece(template: FurnitureTemplate, w: number, d: number, slot: { x: number; y: number; w: number; h: number; rotation: number; mirrorX?: boolean; mirrorY?: boolean }): RulePiece {
  return makePiece(template.id, slot.x + slot.w / 2, slot.y + slot.h / 2, {
    widthMm: w, depthMm: d, rotation: slot.rotation, mirrorX: slot.mirrorX, mirrorY: slot.mirrorY,
  })
}

function commitStaffSlots(
  state: RulePlacementState,
  template: FurnitureTemplate,
  w: number,
  d: number,
  slots: Array<{ x: number; y: number; w: number; h: number; rotation: number; mirrorX?: boolean; mirrorY?: boolean }>,
) {
  let placed = 0
  const seats = staffSeatsPerDesk(template)
  for (const slot of slots) {
    const piece = staffTemplatePiece(template, w, d, slot)
    if (commitRulePieces(state, [piece], { seats }, { gapMm: 0 })) placed++
  }
  return placed
}

function addStaffEdgeFills(state: RulePlacementState, template: FurnitureTemplate, w: number, d: number, targetDesks: number, walls?: Array<'top' | 'right' | 'bottom' | 'left'>) {
  const ctx = state.ctx
  const seatsPerDesk = staffSeatsPerDesk(template)
  const limit = ctx.goal > 0
    ? Math.max(0, Math.ceil((ctx.goal - state.seats) / seatsPerDesk))
    : targetDesks > 0
      ? Math.max(0, targetDesks - state.items.filter(isPrimaryDesk).length)
      : 500
  if (!limit) return 0
  const style = productStyleForTemplate(template)
  const yDesk = template.kind === 'y-desk'
  const overhang = yDesk ? 0 : workstationSeatOverhang(style)
  const corner = yDesk ? false : workstationSeatCorner(style)
  const mainSlots = state.items.filter(isPrimaryDesk).map(item => {
    const footprint = rotatedFurnitureFootprint(item)
    return { ...footprint, rotation: item.rotation, clusterId: item.id }
  })
  const slots = edgeFillSlots(
    ctx.zone, w, d, ctx.spacing, blockersForPlanner(ctx, state), mainSlots, limit,
    overhang, ctx.spacing.faceGapMm ?? ctx.spacing.aisleMm, corner, walls,
  )
  return commitStaffSlots(state, template, w, d, slots)
}

const STAFF_CHAIR_TEMPLATE_ID = 'chair-office'
const STAFF_CHAIR_GAP_MM = 40
const STAFF_CHAIR_PAIR_GAP_MM = 1460

function localPointToWorld(desk: FurnitureObject, localX: number, localY: number) {
  const mx = desk.mirrorX ? desk.w - localX : localX
  const my = desk.mirrorY ? desk.h - localY : localY
  const center = { x: desk.w / 2, y: desk.h / 2 }
  const rotated = rotatePointAround({ x: mx, y: my }, center, desk.rotation)
  return { x: desk.x + rotated.x, y: desk.y + rotated.y }
}

function staffChairCandidatesForDesk(ctx: RuleLayoutContext, desk: FurnitureObject): RulePiece[][] {
  const chair = furnitureById.get(STAFF_CHAIR_TEMPLATE_ID)
  const template = furnitureById.get(desk.furnitureTemplateId || '')
  if (!chair || !template) return []
  const cw = chair.widthMm, ch = chair.depthMm
  const baseRotation = ((desk.rotation + (desk.mirrorY ? 180 : 0)) % 360 + 360) % 360
  const room = ctx.zone.polygon || []
  const pairFamily = template.seatlessOf || template.id

  if (pairFamily === 'desk-four-hidden' || pairFamily === 'desk-four-open') {
    const seatOptions = (localLx: number, localLy: number, localRot: number): RulePiece[] => {
      const options: RulePiece[] = []
      for (const dx of [0, -80, 80, -160, 160]) {
        for (const extraGap of [0, 60]) {
          const ly = localLy + (localLy < 0 ? -extraGap : extraGap)
          const world = localPointToWorld({ ...desk, mirrorX: false, mirrorY: false }, localLx + dx, ly)
          const piece = makePiece(STAFF_CHAIR_TEMPLATE_ID, world.x, world.y, { widthMm: cw, depthMm: ch, rotation: normalizeAngle(desk.rotation + localRot) })
          const candidateItem = itemFromPiece(ctx, piece, 'probe-chair')
          if (!furnitureIntersects(desk, candidateItem, 0) && officeFurnitureFootprintWithinRoom(candidateItem, room)) options.push(piece)
          if (options.length >= 6) return options
        }
      }
      const fallbackWorld = localPointToWorld({ ...desk, mirrorX: false, mirrorY: false }, localLx, localLy)
      return options.length ? options : [makePiece(STAFF_CHAIR_TEMPLATE_ID, fallbackWorld.x, fallbackWorld.y,
        { widthMm: cw, depthMm: ch, rotation: normalizeAngle(desk.rotation + localRot) })]
    }
    const northY = -STAFF_CHAIR_GAP_MM - ch / 2
    const southY = desk.h + STAFF_CHAIR_GAP_MM + ch / 2
    return [
      seatOptions(desk.w * 0.25, northY, 180),
      seatOptions(desk.w * 0.75, northY, 180),
      seatOptions(desk.w * 0.25, southY, 0),
      seatOptions(desk.w * 0.75, southY, 0),
    ]
  }

  if (pairFamily === 'desk-pair') {
    const seatOptions = (localLy: number, localRot: number): RulePiece[] => {
      const options: RulePiece[] = []
      for (const dx of [0, -80, 80, -160, 160]) {
        for (const extraGap of [0, 60]) {
          const ly = localLy + (localLy < 0 ? -extraGap : extraGap)
          const world = localPointToWorld({ ...desk, mirrorX: false, mirrorY: false }, desk.w / 2 + dx, ly)
          const piece = makePiece(STAFF_CHAIR_TEMPLATE_ID, world.x, world.y, { widthMm: cw, depthMm: ch, rotation: normalizeAngle(desk.rotation + localRot) })
          const candidateItem = itemFromPiece(ctx, piece, 'probe-chair')
          if (!furnitureIntersects(desk, candidateItem, 0) && officeFurnitureFootprintWithinRoom(candidateItem, room)) options.push(piece)
          if (options.length >= 6) return options
        }
      }
      const fallbackWorld = localPointToWorld({ ...desk, mirrorX: false, mirrorY: false }, desk.w / 2, localLy)
      return options.length ? options : [makePiece(STAFF_CHAIR_TEMPLATE_ID, fallbackWorld.x, fallbackWorld.y,
        { widthMm: cw, depthMm: ch, rotation: normalizeAngle(desk.rotation + localRot) })]
    }
    return [
      seatOptions(-STAFF_CHAIR_GAP_MM - ch / 2, 180),
      seatOptions(desk.h + STAFF_CHAIR_GAP_MM + ch / 2, 0),
    ]
  }

  if (pairFamily === 'desk-l-pair') {
    const geo = lPairDeskGeometry(desk.w, desk.h, desk.wingWidthMm ?? 550)
    const chairPieceAt = (lx: number, ly: number, localAngle: number): RulePiece => {
      const world = localPointToWorld(desk, lx, ly)
      const radians = localAngle * Math.PI / 180
      const front = localPointToWorld(desk, lx + Math.sin(radians) * 100, ly - Math.cos(radians) * 100)
      const rotation = normalizeAngle(Math.atan2(front.x - world.x, -(front.y - world.y)) * 180 / Math.PI)
      return makePiece(STAFF_CHAIR_TEMPLATE_ID, world.x, world.y, { widthMm: cw, depthMm: ch, rotation })
    }
    const notchOptions = (lxList: number[], lyForStep: (step: number) => number, localAngle: number): RulePiece[] => {
      const options: RulePiece[] = []
      for (const step of [0, 30, 60, 100, 150, 220, 300, 400]) {
        for (const lx of [...new Set(lxList)]) {
          const piece = chairPieceAt(lx, lyForStep(step), localAngle)
          const candidateItem = itemFromPiece(ctx, piece, 'probe-chair')
          if (furnitureIntersects(desk, candidateItem, 0)) continue
          if (!officeFurnitureFootprintWithinRoom(candidateItem, room)) continue
          options.push(piece)
          if (options.length >= 8) return options
        }
      }
      return options.length ? options : [chairPieceAt(lxList[0]!, lyForStep(0), localAngle)]
    }
    if (!geo.horizontal) {
      const cross = geo.blocks[1] || { x: geo.wing, y: desk.h / 2, w: desk.w - geo.wing, h: 0 }
      const notchW = desk.w - geo.wing
      const lxList = [geo.wing + notchW / 2, geo.wing + cw / 2 + 20, desk.w - cw / 2 - 10]
      const bottomEdge = cross.y + cross.h
      return [
        notchOptions(lxList, step => cross.y - STAFF_CHAIR_GAP_MM - ch / 2 - step, 180),
        notchOptions(lxList, step => bottomEdge + STAFF_CHAIR_GAP_MM + ch / 2 + step, 0),
      ]
    }
    const topBar = geo.blocks[0] || { x: 0, y: 0, w: desk.w, h: desk.h * 0.48 }
    const wingBlock = geo.blocks[1] || { x: desk.w / 2 - geo.wing, y: topBar.h, w: geo.wing * 2, h: desk.h - topBar.h }
    const leftW = Math.max(0, wingBlock.x)
    const lxList = [leftW * 0.42, leftW * 0.5, leftW * 0.42 - 60, leftW * 0.42 + 60, cw / 2 + 10]
    return [
      notchOptions(lxList, step => topBar.h + STAFF_CHAIR_GAP_MM + ch / 2 + step, 0),
      notchOptions(lxList.map(lx => desk.w - lx), step => topBar.h + STAFF_CHAIR_GAP_MM + ch / 2 + step, 0),
    ]
  }

  if (template.kind === 'y-desk') {
    const geometry = yDeskGeometry(desk.w, desk.h)
    const junction = geometry.seams[0]?.[0] || [desk.w / 2, desk.h / 2]
    const notchAngles = [-30, 90, 210]
    return notchAngles.map(notchDeg => {
      const radians = notchDeg * Math.PI / 180
      const rotation = ((desk.rotation + notchDeg - 90) % 360 + 360) % 360
      const options: RulePiece[] = []
      for (let radius = 820; radius <= 1360; radius += 40) {
        const lx = junction[0] + Math.cos(radians) * radius
        const ly = junction[1] + Math.sin(radians) * radius
        const world = localPointToWorld(desk, lx, ly)
        const piece = makePiece(STAFF_CHAIR_TEMPLATE_ID, world.x, world.y, { widthMm: cw, depthMm: ch, rotation })
        const candidateItem = itemFromPiece(ctx, piece, 'probe-chair')
        if (!furnitureIntersects(desk, candidateItem, 0)) {
          options.push(piece)
          break
        }
      }
      return options
    })
  }

  if (template.kind === 'l-desk' || template.kind === 'rounded-l-desk') {
    const wing = Math.min(desk.wingWidthMm ?? 550, desk.w / 2, desk.h / 2)
    const desktopDepth = Math.min(desk.h * 0.48, 650)
    const lx = (desk.w - wing) / 2
    const ly = Math.min(Math.max(desktopDepth + 15 + ch / 2, (desktopDepth + desk.h) / 2), desktopDepth + STAFF_CHAIR_GAP_MM + ch / 2)
    const world = localPointToWorld(desk, lx, ly)
    return [[makePiece(STAFF_CHAIR_TEMPLATE_ID, world.x, world.y, { widthMm: cw, depthMm: ch, rotation: baseRotation })]]
  }

  const lx = desk.w / 2
  const ly = desk.h + STAFF_CHAIR_GAP_MM + ch / 2
  const world = localPointToWorld(desk, lx, ly)
  return [[makePiece(STAFF_CHAIR_TEMPLATE_ID, world.x, world.y, { widthMm: cw, depthMm: ch, rotation: baseRotation })]]
}

function placeStaffChairsForPlacedDesks(state: RulePlacementState) {
  const ctx = state.ctx
  if (!ctx.includeChairs) return
  const desks = state.items.filter(isPrimaryDesk)
  let expectedChairs = 0
  let placedChairs = 0
  for (const desk of desks) {
    const seatSlots = staffChairCandidatesForDesk(ctx, desk)
    expectedChairs += seatSlots.length
    for (const options of seatSlots) {
      for (const piece of options) {
        if (commitRulePieces(state, [piece], { seats: 0 }, { gapMm: 0 })) {
          placedChairs++
          break
        }
      }
    }
  }
  if (placedChairs < expectedChairs) {
    addWarning(state, `受净空限制，${expectedChairs} 个工位中已配置 ${placedChairs} 把办公转椅`)
  }
}

function staffSpacingForChairs(ctx: RuleLayoutContext, arrangement: string) {
  if (!ctx.includeChairs) return ctx.spacing
  if (arrangement === '对坐') {
    const style = ctx.productStyleId
    if (style === 'straight-desk' || style === 'straight-screen') {
      return {
        ...ctx.spacing,
        faceGapMm: Math.max(ctx.spacing.faceGapMm ?? ctx.spacing.aisleMm, STAFF_CHAIR_PAIR_GAP_MM),
      }
    }
  }
  return ctx.spacing
}

function placeStaffGridDesks(
  state: RulePlacementState,
  template: FurnitureTemplate,
  w: number,
  d: number,
  arrangement: string,
  targetDesks: number,
  preferTurned?: boolean,
  orientation: RuleOrientation = 'auto',
  allowedAngles?: Array<0 | 90>,
) {
  const ctx = state.ctx
  const spacing = ctx.spacing
  const bounds = canvasZoneBounds(ctx.zone)
  const wall = spacing.wallMm
  const gapX = spacing.gapMm
  const gapY = spacing.aisleMm
  const backGap = Math.max(spacing.backGapMm ?? 0, 0)
  const spanX = bounds.maxX - bounds.minX, spanY = bounds.maxY - bounds.minY
  const maxDesks = targetDesks > 0 ? targetDesks : Number.POSITIVE_INFINITY
  let placed = 0

  if (arrangement === '背靠背') {
    const pieces = [
      makePiece(template.id, w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 180 }),
      makePiece(template.id, w / 2, d + backGap + d / 2, { widthMm: w, depthMm: d, rotation: 0 }),
    ]
    const group = normalizeGroup(pieces, 2, 2)
    const chairClearance = ctx.includeChairs ? (furnitureById.get(STAFF_CHAIR_TEMPLATE_ID)?.depthMm ?? 650) + STAFF_CHAIR_GAP_MM : 0
    const count = placeGroupGrid(state, group, {
      wallMm: Math.max(wall, chairClearance),
      gapX, gapY: Math.max(gapY, spacing.faceGapMm ?? gapY, ctx.includeChairs ? STAFF_CHAIR_PAIR_GAP_MM : 0), tryRotate: true,
      preferAngle: preferTurned != null ? (preferTurned ? 90 : 0) : undefined,
      allowedAngles,
      maxGroups: Number.isFinite(maxDesks) ? Math.max(0, Math.ceil(maxDesks / 2)) : undefined,
      counts: group => ({ seats: group.seats }),
    })
    placed = count * 2
    return placed
  }

  if (arrangement === '错位') {
    // 横排沿 X 成排、奇数排错开半步；纵排沿 Y 成列、奇数列错开半步并旋转 90°。
    const chairClearance = ctx.includeChairs ? (furnitureById.get(STAFF_CHAIR_TEMPLATE_ID)?.depthMm ?? 650) + STAFF_CHAIR_GAP_MM : 0
    const effectiveWall = Math.max(wall, chairClearance)
    const buildStaggered = (vertical: boolean): { placed: number; pieces: RulePiece[] } => {
      const probe: RulePlacementState = { ...state, items: state.items.slice() }
      const uMin = (vertical ? bounds.minY : bounds.minX) + effectiveWall
      const uSpan = (vertical ? spanY : spanX) - 2 * effectiveWall
      const vMin = (vertical ? bounds.minX : bounds.minY) + effectiveWall
      const vSpan = (vertical ? spanX : spanY) - 2 * effectiveWall
      const pitchU = w + gapX
      const pitchV = d + Math.max(gapY, chairClearance)
      const maxU = Math.max(0, Math.floor((uSpan + gapX + 0.001) / pitchU))
      const maxV = Math.min(200, Math.max(0, Math.floor((vSpan + Math.max(gapY, chairClearance) + 0.001) / pitchV)))
      if (!maxU || !maxV) return { placed: 0, pieces: [] }
      const centerU = uMin + uSpan / 2
      const startV0 = vMin + Math.max(0, (vSpan - ((maxV - 1) * pitchV + d)) / 2)
      const rotation = vertical ? 90 : 0
      let countPlaced = 0
      const pieces: RulePiece[] = []
      for (let v = 0; v < maxV && countPlaced < maxDesks; v++) {
        const offset = v % 2 === 1 ? pitchU / 2 : 0
        let countU = maxU
        let startU = centerU - ((countU - 1) * pitchU + w) / 2 + offset
        while (countU > 0 && (startU < uMin - 0.001 || startU + (countU - 1) * pitchU + w > uMin + uSpan + 0.001)) {
          countU--
          startU = centerU - ((countU - 1) * pitchU + w) / 2 + offset
        }
        for (let u = 0; u < countU && countPlaced < maxDesks; u++) {
          const cU = startU + u * pitchU + w / 2
          const cV = startV0 + v * pitchV + d / 2
          const piece = makePiece(template.id, vertical ? cV : cU, vertical ? cU : cV, { widthMm: w, depthMm: d, rotation })
          if (commitRulePieces(probe, [piece], { seats: 1 }, { gapMm: 0 })) {
            pieces.push(piece)
            countPlaced++
          }
        }
      }
      return { placed: countPlaced, pieces }
    }
    let chosen: { placed: number; pieces: RulePiece[] }
    if (orientation === 'horizontal' || orientation === 'vertical') {
      chosen = buildStaggered(orientation === 'vertical')
    } else if (preferTurned != null) {
      const preferred = buildStaggered(preferTurned)
      chosen = preferred.placed > 0 ? preferred : buildStaggered(!preferTurned)
    } else {
      const horizontal = buildStaggered(false)
      const vertical = buildStaggered(true)
      chosen = vertical.placed > horizontal.placed ? vertical : horizontal
    }
    for (const piece of chosen.pieces) {
      if (commitRulePieces(state, [piece], { seats: 1 }, { gapMm: 0 })) placed++
    }
    return placed
  }
  return 0
}

function placeStaffYDesks(state: RulePlacementState, template: FurnitureTemplate, w: number, d: number, arrangement: string, targetDesks: number, orientation: RuleOrientation = 'auto') {
  const ctx = state.ctx
  const spacing = ctx.spacing
  const bounds = canvasZoneBounds(ctx.zone)
  const wall = spacing.wallMm
  const gapX = spacing.gapMm
  const gapY = spacing.aisleMm
  const faceGap = Math.max(spacing.faceGapMm ?? gapY, 0)
  const backGap = Math.max(spacing.backGapMm ?? 0, 0)
  const spanX = bounds.maxX - bounds.minX, spanY = bounds.maxY - bounds.minY
  const vertical = orientation === 'vertical'
  const uSize = vertical ? spanY : spanX, vSize = vertical ? spanX : spanY
  const usableX = uSize - 2 * wall, usableY = vSize - 2 * wall
  if (usableX < w - 0.001 || usableY < d - 0.001) return 0
  const maxDesks = targetDesks > 0 ? targetDesks : Number.POSITIVE_INFINITY
  const rows: Array<{ top: number; rotation: number; offset: number }> = []
  if (arrangement === '对坐' || arrangement === '背靠背') {
    const pairGap = arrangement === '对坐' ? faceGap : backGap
    const pairStep = 2 * d + pairGap + gapY
    let y = 0
    while (y + 2 * d + pairGap <= usableY + 0.001 && rows.length < 300) {
      if (arrangement === '对坐') {
        rows.push({ top: y, rotation: 0, offset: 0 })
        rows.push({ top: y + d + pairGap, rotation: 180, offset: 0 })
      } else {
        rows.push({ top: y, rotation: 180, offset: 0 })
        rows.push({ top: y + d + pairGap, rotation: 0, offset: 0 })
      }
      y += pairStep
    }
    if (!rows.length) rows.push({ top: 0, rotation: 0, offset: 0 })
  } else {
    const rowPitch = d + gapY
    let y = 0
    let index = 0
    while (y + d <= usableY + 0.001 && rows.length < 300) {
      if (arrangement === 'Y字') {
        rows.push({ top: y, rotation: index % 2 ? 180 : 0, offset: index % 2 ? (w + gapX) / 2 : 0 })
      } else {
        rows.push({ top: y, rotation: 0, offset: 0 })
      }
      y += rowPitch
      index++
    }
  }
  if (!rows.length) return 0
  const usedH = Math.max(...rows.map(row => row.top + d))
  const yBaseRel = -usableY / 2 + Math.max(0, (usableY - usedH) / 2)
  const centerX = (bounds.minX + bounds.maxX) / 2, centerY = (bounds.minY + bounds.maxY) / 2
  let placed = 0
  for (const row of rows) {
    if (placed >= maxDesks) break
    let cols = Math.max(0, Math.floor((usableX + gapX + 0.001) / (w + gapX)))
    const uLeftRel = -usableX / 2, uRightRel = usableX / 2
    let xStartRel = -((cols - 1) * (w + gapX) + w) / 2 + row.offset
    if (row.offset && cols > 1) {
      const direction = arrangement === 'Y字' ? -1 : 1
      xStartRel = -((cols - 1) * (w + gapX) + w) / 2 + row.offset * direction
    }
    while (cols > 0 && (xStartRel < uLeftRel - 0.001 || xStartRel + (cols - 1) * (w + gapX) + w > uRightRel + 0.001)) {
      cols--
      const direction = row.offset && arrangement === 'Y字' ? -1 : 1
      xStartRel = -((cols - 1) * (w + gapX) + w) / 2 + row.offset * direction
    }
    for (let col = 0; col < cols && placed < maxDesks; col++) {
      const lx = xStartRel + col * (w + gapX) + w / 2
      const ly = yBaseRel + row.top + d / 2
      const cx = vertical ? centerX - ly : centerX + lx
      const cy = vertical ? centerY + lx : centerY + ly
      const piece = makePiece(template.id, cx, cy, { widthMm: w, depthMm: d, rotation: vertical ? (row.rotation + 90) % 360 : row.rotation })
      if (commitRulePieces(state, [piece], { seats: 3 }, { gapMm: 0 })) placed++
    }
  }
  return placed
}

function placeStaffAccessories(state: RulePlacementState, comboLabel: string) {
  if (comboLabel.includes('柜体')) {
    const cabinet = normalizeGroup([makePiece('cabinet-short', 600, 225)], 0)
    if (!placeAccessoryBundle(state, cabinet, { counts: () => ({ seats: 0 }), gapMm: state.ctx.spacing.gapMm })) {
      addWarning(state, '组合柜体在当前空间没有可用位置')
    }
  }
  if (comboLabel.includes('休闲模块')) {
    const group = normalizeGroup([
      makePiece('sofa-double', 800, 425, { widthMm: 1600, depthMm: 850 }),
      makePiece('coffee-round', 800, 850 + 300 + 350, { widthMm: 700, depthMm: 700 }),
    ], 0)
    if (!placeAccessoryBundle(state, group, { counts: () => ({ seats: 0 }), gapMm: state.ctx.spacing.gapMm })) {
      addWarning(state, '休闲模块在当前空间没有可用位置')
    }
  }
}

type WallSegment = { start: number; end: number; anchor: 'start' | 'end' }

function subtractIntervals(start: number, end: number, cuts: Array<[number, number]>): Array<{ start: number; end: number }> {
  const EPS = 0.001
  if (end - start <= EPS) return []
  const sorted = cuts
    .map(([a, b]) => [Math.max(start, a), Math.min(end, b)] as [number, number])
    .filter(([a, b]) => b - a > EPS)
    .sort((a, b) => a[0] - b[0])
  const result: Array<{ start: number; end: number }> = []
  let cursor = start
  for (const [a, b] of sorted) {
    if (a - cursor > EPS) result.push({ start: cursor, end: a })
    if (b > cursor) cursor = b
  }
  if (end - cursor > EPS) result.push({ start: cursor, end: end })
  return result
}

function bandWallSegments(
  uMin: number,
  uMax: number,
  v0: number,
  v1: number,
  vertical: boolean,
  channels: Rect[],
  minLen: number,
  wallMode: RuleWallMode,
): WallSegment[] {
  const EPS = 0.001
  const cuts: Array<[number, number]> = []
  for (const ch of channels) {
    const chV0 = vertical ? ch.x : ch.y
    const chV1 = vertical ? ch.x + ch.w : ch.y + ch.h
    if (!(chV0 < v1 - EPS && v0 < chV1 - EPS)) continue
    cuts.push(vertical ? [ch.y, ch.y + ch.h] : [ch.x, ch.x + ch.w])
  }
  const usable = subtractIntervals(uMin, uMax, cuts).filter(seg => seg.end - seg.start >= minLen - EPS)
  return usable.map((seg, index) => {
    let anchor: 'start' | 'end'
    if (wallMode === 'first') anchor = 'start'
    else if (wallMode === 'second') anchor = 'end'
    else if (usable.length >= 2 && index === usable.length - 1) anchor = 'end'
    else anchor = 'start'
    return { ...seg, anchor }
  })
}

function wallEdgeChannelFlags(uMin: number, uMax: number, vMin: number, vMax: number, vertical: boolean, channels: Rect[]) {
  const EPS = 0.001
  let firstBlocked = false
  let secondBlocked = false
  for (const ch of channels) {
    const chV0 = vertical ? ch.x : ch.y
    const chV1 = vertical ? ch.x + ch.w : ch.y + ch.h
    if (!(chV0 < vMax - EPS && vMin < chV1 - EPS)) continue
    const chU0 = vertical ? ch.y : ch.x
    const chU1 = vertical ? ch.y + ch.h : ch.x + ch.w
    if (chU0 <= uMin + EPS && chU1 > uMin + EPS) firstBlocked = true
    if (chU1 >= uMax - EPS && chU0 < uMax - EPS) secondBlocked = true
  }
  return { firstBlocked, secondBlocked }
}

type WallRegionV = { start: number; end: number; touchesMinWall: boolean; touchesMaxWall: boolean }

function splitVRegions(
  vMin: number,
  vMax: number,
  uMin: number,
  uMax: number,
  vertical: boolean,
  zone: ZoneObject,
  rawChannels: NonNullable<LayoutPreferences['channels']>,
): WallRegionV[] {
  const EPS = 0.001
  const vOrientation = vertical ? 'vertical' : 'horizontal'
  const vChannels = rawChannels.filter(ch => ch.orientation === vOrientation)
  const vRects = channelRects(zone, vChannels)
  const cuts: Array<[number, number]> = vRects.filter(ch => {
    const from = vertical ? ch.y : ch.x
    const to = from + (vertical ? ch.h : ch.w)
    return from <= uMin + EPS && to >= uMax - EPS
  }).map(ch => vertical ? [ch.x, ch.x + ch.w] : [ch.y, ch.y + ch.h])
  return subtractIntervals(vMin, vMax, cuts).map(seg => ({
    ...seg,
    touchesMinWall: Math.abs(seg.start - vMin) <= EPS,
    touchesMaxWall: Math.abs(seg.end - vMax) <= EPS,
  }))
}

function staffBandStarts(vMin: number, vMax: number, bandSize: number, gapV: number): number[][] {
  const EPS = 0.001
  const span = vMax - vMin
  if (span < bandSize - EPS) return []
  const count = Math.max(1, Math.floor((span + gapV + EPS) / (bandSize + gapV)))
  const pitch = bandSize + gapV
  const used = count * bandSize + (count - 1) * gapV
  const free = Math.max(0, span - used)
  // 优先在区块内居中（避免通道微调时突然整块跳向一侧），其次再评估贴边偏移以避开局部障碍。
  const origins = [...new Set([free / 2, 0, free].map(offset => Math.round(offset * 1000) / 1000))]
  return origins.map(offset => Array.from({ length: count }, (_, i) => vMin + offset + i * pitch))
}

function cloneProbeState(state: RulePlacementState): RulePlacementState {
  return {
    ...state,
    items: state.items.slice(),
    seats: state.seats,
    officeSeats: state.officeSeats,
    guestSeats: state.guestSeats,
    nextId: state.nextId,
  }
}

function planStaffWallAligned(
  state: RulePlacementState,
  input: RulePlanInput,
  preferTurned?: boolean,
): string | null {
  const ctx = state.ctx
  const template = ctx.template
  const w = ctx.widthMm, d = ctx.depthMm
  const unitId = input.unit?.id || ''
  const isYDesk = unitId === 'y-desk'
  const arrangement = input.arrangementLabel
  const orientation = input.orientation ?? 'auto'
  const wallMode = input.wallMode ?? 'both'
  const bounds = canvasZoneBounds(ctx.zone)
  const effectiveSpacing = staffSpacingForChairs(ctx, arrangement)
  const style = productStyleForTemplate(template)
  const overhang = isYDesk ? 0 : workstationSeatOverhang(style)
  const corner = isYDesk ? false : workstationSeatCorner(style)
  const seatWall = seatWallClearance(effectiveSpacing, overhang)
  const chairDepth = furnitureById.get(STAFF_CHAIR_TEMPLATE_ID)?.depthMm ?? 650
  const chairSpace = ctx.includeChairs ? chairDepth + STAFF_CHAIR_GAP_MM : 0
  const gapU = effectiveSpacing.gapMm
  const backGap = Math.max(effectiveSpacing.backGapMm ?? 0, 0)
  const faceGap = Math.max(effectiveSpacing.faceGapMm ?? effectiveSpacing.aisleMm, ctx.includeChairs ? STAFF_CHAIR_PAIR_GAP_MM : 0)
  const seatsPerDesk = staffSeatsPerDesk(template)
  const maxDesks = ctx.goal > 0 ? Math.ceil(ctx.goal / seatsPerDesk) : Number.POSITIVE_INFINITY
  const channels: Rect[] = channelRects(ctx.zone, ctx.preferences.channels || []).map(area => ({ x: area.x, y: area.y, w: area.w, h: area.h }))

  // 朝向选择：
  // - 显式横/纵排严格遵循用户选择；
  // - auto + 单侧靠墙（面板显示上靠墙/下靠墙）固定纵排，保证选项标签与几何语义一致；
  // - auto + both 按 preferTurned 优先或对比横/纵排容量选优。
  const orientationPasses: boolean[][] = orientation === 'horizontal'
    ? [[false]]
    : orientation === 'vertical'
      ? [[true]]
      : (wallMode === 'first' || wallMode === 'second')
        ? [[true]]
        : preferTurned != null
          ? [[preferTurned], [!preferTurned]]
          : [[false, true]]

  const evaluate = (vertical: boolean): { probe: RulePlacementState; deskCount: number; vertical: boolean } | null => {
    const uMin = vertical ? bounds.minY : bounds.minX
    const uMax = vertical ? bounds.maxY : bounds.maxX
    const vMin = vertical ? bounds.minX : bounds.minY
    const vMax = vertical ? bounds.maxX : bounds.maxY
    const isPair = !isYDesk && arrangement === '对坐'
    const isBackToBack = !isYDesk && arrangement === '背靠背'
    const isStaggered = !isYDesk && arrangement === '错位'
    const pairTemplateId = template.kind === 'desk' ? 'desk-pair-desk-only' : 'desk-l-pair-desk-only'

    let bandSize: number
    let gapV: number

    if (isYDesk) {
      if (arrangement === '对坐') {
        bandSize = 2 * d + Math.max(effectiveSpacing.faceGapMm ?? effectiveSpacing.aisleMm, 0)
        gapV = effectiveSpacing.aisleMm
      } else if (arrangement === '背靠背') {
        bandSize = 2 * d + backGap
        gapV = effectiveSpacing.aisleMm
      } else {
        bandSize = d
        gapV = effectiveSpacing.aisleMm
      }
    } else if (isPair) {
      bandSize = 2 * d
      gapV = faceGap
    } else if (isBackToBack) {
      bandSize = 2 * d + backGap
      gapV = Math.max(effectiveSpacing.aisleMm, effectiveSpacing.faceGapMm ?? effectiveSpacing.aisleMm, ctx.includeChairs ? STAFF_CHAIR_PAIR_GAP_MM : 0)
    } else if (isStaggered) {
      bandSize = d
      gapV = Math.max(effectiveSpacing.aisleMm, chairSpace)
    } else {
      // 单排：横排 rot=0（背北椅南），纵排 rot=90（背东椅西）
      bandSize = d
      gapV = Math.max(effectiveSpacing.aisleMm, chairSpace)
    }

    const vRegions = splitVRegions(vMin, vMax, uMin, uMax, vertical, ctx.zone, ctx.preferences.channels || [])
    const chairMinClear = chairSpace
    const regionBandOptions = vRegions.map(reg => {
      let regVMin: number
      let regVMax: number
      if (isYDesk) {
        regVMin = reg.start + Math.max(reg.touchesMinWall ? effectiveSpacing.wallMm : 0, chairMinClear)
        regVMax = reg.end - Math.max(reg.touchesMaxWall ? effectiveSpacing.wallMm : 0, chairMinClear)
      } else if (isPair || isBackToBack) {
        // 双侧坐人：无论靠外墙还是靠通道边，两端均提前预留椅子净空。
        regVMin = reg.start + (reg.touchesMinWall ? seatWall : chairMinClear)
        regVMax = reg.end - (reg.touchesMaxWall ? seatWall : chairMinClear)
      } else if (isStaggered) {
        if (vertical) {
          regVMin = reg.start + (reg.touchesMinWall ? Math.max(effectiveSpacing.wallMm, seatWall, chairMinClear) : chairMinClear)
          regVMax = reg.end - (reg.touchesMaxWall ? Math.max(effectiveSpacing.wallMm, 0) : 0)
        } else {
          regVMin = reg.start + (reg.touchesMinWall ? Math.max(effectiveSpacing.wallMm, 0) : 0)
          regVMax = reg.end - (reg.touchesMaxWall ? Math.max(effectiveSpacing.wallMm, seatWall, chairMinClear) : chairMinClear)
        }
      } else {
        // 单排：桌背侧可贴墙/贴通道边，坐人侧必须预留椅子净空。
        if (vertical) {
          regVMin = reg.start + (reg.touchesMinWall ? seatWall : chairMinClear)
          regVMax = reg.end
        } else {
          regVMin = reg.start
          regVMax = reg.end - (reg.touchesMaxWall ? seatWall : chairMinClear)
        }
      }
      return staffBandStarts(regVMin, regVMax, bandSize, gapV)
    }).filter(opts => opts.length > 0)

    if (!regionBandOptions.length) return null

    const probe = cloneProbeState(state)
    let deskCount = 0
    const stepU = w + gapU

    const makeSingleAt = (u: number, v: number, rotation: number, mirrorX?: boolean): RulePiece => {
      const fpW = vertical ? d : w
      const fpH = vertical ? w : d
      const fpX = vertical ? v : u
      const fpY = vertical ? u : v
      return makePiece(template.id, fpX + fpW / 2, fpY + fpH / 2, { widthMm: w, depthMm: d, rotation, mirrorX })
    }

    const fillBandsInto = (target: RulePlacementState, bandStarts: number[], remainingLimit: number) => {
      let added = 0
      const commitSlot = (pieces: RulePiece[], seats: number, desksAdded: number) => {
        if (commitRulePieces(target, pieces, { seats }, { gapMm: 0 })) {
          added += desksAdded
          return true
        }
        return false
      }
      for (let bandIndex = 0; bandIndex < bandStarts.length && added < remainingLimit; bandIndex++) {
        const bandV = bandStarts[bandIndex]!
        const segments = bandWallSegments(uMin, uMax, bandV, bandV + bandSize, vertical, channels, w, wallMode)
        for (const seg of segments) {
          if (added >= remainingLimit) break
          const segLen = seg.end - seg.start
          const countU = Math.max(0, Math.floor((segLen + gapU + 0.001) / stepU))
          if (!countU) continue

          const offsetForBand = (isYDesk && arrangement === 'Y字' && bandIndex % 2 === 1) || (isStaggered && bandIndex % 2 === 1)
            ? stepU / 2
            : 0
          const usedU = countU * w + (countU - 1) * gapU
          let u0 = seg.anchor === 'start' ? seg.start + offsetForBand : seg.end - usedU - offsetForBand
          // 奇数排错位时若超出区段边界则少放 1 张或钳制回区段内。
          if (offsetForBand > 0 && (u0 < seg.start - 0.001 || u0 + usedU > seg.end + 0.001)) {
            if (countU > 1) {
              const reducedUsed = (countU - 1) * w + (countU - 2) * gapU
              u0 = seg.anchor === 'start' ? seg.start + offsetForBand : seg.end - reducedUsed - offsetForBand
              if (u0 < seg.start - 0.001 || u0 + reducedUsed > seg.end + 0.001) {
                u0 = seg.anchor === 'start' ? seg.start : seg.end - usedU
              }
            } else {
              u0 = seg.anchor === 'start' ? seg.start : seg.end - usedU
            }
          }
          const positions: number[] = []
          for (let i = 0; i < countU; i++) {
            const u = u0 + i * stepU
            if (u < seg.start - 0.001 || u + w > seg.end + 0.001) continue
            positions.push(u)
          }
          if (seg.anchor === 'end') positions.reverse()

          for (let posIdx = 0; posIdx < positions.length && added < remainingLimit; ) {
            const u = positions[posIdx]!
            if (isYDesk) {
              if (arrangement === '对坐' || arrangement === '背靠背') {
                const pairGap = arrangement === '对坐' ? Math.max(effectiveSpacing.faceGapMm ?? effectiveSpacing.aisleMm, 0) : backGap
                const r1 = arrangement === '对坐' ? (vertical ? 270 : 0) : (vertical ? 90 : 180)
                const r2 = arrangement === '对坐' ? (vertical ? 90 : 180) : (vertical ? 270 : 0)
                commitSlot([makeSingleAt(u, bandV, r1)], 3, 1)
                if (added < remainingLimit) commitSlot([makeSingleAt(u, bandV + d + pairGap, r2)], 3, 1)
              } else {
                const baseRot = vertical ? 90 : 0
                const rot = arrangement === 'Y字' && bandIndex % 2 === 1 ? (baseRot + 180) % 360 : baseRot
                commitSlot([makeSingleAt(u, bandV, rot)], 3, 1)
              }
              posIdx++
              continue
            }

            if (isPair) {
              if (template.kind === 'desk') {
                const nextU = positions[posIdx + 1]
                if (nextU !== undefined && Math.abs(Math.abs(nextU - u) - stepU) <= 1 && gapU <= 1 && remainingLimit - added >= 4) {
                  const uLo = Math.min(u, nextU)
                  const fpW = vertical ? 2 * d : 2 * w
                  const fpH = vertical ? 2 * w : 2 * d
                  const fpX = vertical ? bandV : uLo
                  const fpY = vertical ? uLo : bandV
                  const quadPiece = makePiece('desk-four-hidden-desk-only', fpX + fpW / 2, fpY + fpH / 2, {
                    widthMm: w * 2, depthMm: d * 2, rotation: vertical ? 90 : 0,
                  })
                  if (commitSlot([quadPiece], 4, 4)) {
                    posIdx += 2
                    continue
                  }
                }
                const fpW = vertical ? 2 * d : w
                const fpH = vertical ? w : 2 * d
                const fpX = vertical ? bandV : u
                const fpY = vertical ? u : bandV
                const pairPiece = makePiece(pairTemplateId, fpX + fpW / 2, fpY + fpH / 2, {
                  widthMm: w, depthMm: d * 2, rotation: vertical ? 90 : 0,
                })
                commitSlot([pairPiece], 2, 2)
                posIdx++
                continue
              }
              let pairPiece: RulePiece | null = null
              const firstRot = vertical ? 90 : 180
              const secondRot = vertical ? 270 : 0
              const firstPiece = makeSingleAt(u, bandV, firstRot, true)
              const secondPiece = makeSingleAt(u, bandV + d, secondRot, false)
              const sourceA = itemFromPiece(ctx, firstPiece, '__pair-source-a')
              const sourceB = itemFromPiece(ctx, secondPiece, '__pair-source-b')
              const merged = lPairMergeFromDesks(sourceA, sourceB)
              if (merged) {
                pairPiece = makePiece(pairTemplateId, merged.x + merged.w / 2, merged.y + merged.h / 2, {
                  widthMm: merged.w, depthMm: merged.h, rotation: merged.rotation, mirrorX: merged.mirrorX, mirrorY: merged.mirrorY,
                })
              }
              if (pairPiece) commitSlot([pairPiece], 2, 2)
              posIdx++
              continue
            }

            if (isBackToBack) {
              const r1 = vertical ? 90 : 180
              const r2 = vertical ? 270 : 0
              const p1 = makeSingleAt(u, bandV, r1)
              const p2 = makeSingleAt(u, bandV + d + backGap, r2)
              commitSlot([p1, p2], 2, 2)
              posIdx++
              continue
            }

            // 单排或错位：L型桌靠墙端头按 mirrorX 规避座位缺口朝墙面被 seatSideFits 拦截。
            const rot = vertical ? 90 : 0
            const mirrorX = corner ? (seg.anchor === 'start') : undefined
            commitSlot([makeSingleAt(u, bandV, rot, mirrorX)], seatsPerDesk, 1)
            posIdx++
          }
        }
      }
      return added
    }

    // 每个 V 轴区块独立评估偏移，选该区块容量最大（平局优先居中）的排布，避免跨通道整体跳动。
    for (const startCandidates of regionBandOptions) {
      const remaining = maxDesks - deskCount
      if (remaining <= 0) break
      let bestRegion: { state: RulePlacementState; added: number } | null = null
      for (const bandStarts of startCandidates) {
        const regProbe = cloneProbeState(probe)
        const added = fillBandsInto(regProbe, bandStarts, remaining)
        if (added > 0 && (!bestRegion || added > bestRegion.added)) {
          bestRegion = { state: regProbe, added }
        }
      }
      if (bestRegion) {
        probe.items = bestRegion.state.items
        probe.seats = bestRegion.state.seats
        probe.officeSeats = bestRegion.state.officeSeats
        probe.guestSeats = bestRegion.state.guestSeats
        probe.nextId = bestRegion.state.nextId
        deskCount += bestRegion.added
      }
    }
    return deskCount > 0 ? { probe, deskCount, vertical } : null
  }

  let chosen: { probe: RulePlacementState; deskCount: number; vertical: boolean } | null = null
  for (const pass of orientationPasses) {
    if (chosen) break
    for (const vertical of pass) {
      const candidate = evaluate(vertical)
      if (candidate && (!chosen || candidate.deskCount > chosen.deskCount)) chosen = candidate
    }
  }
  if (!chosen || !chosen.deskCount) return '当前空间无法沿墙布置所选单元体'

  state.items = chosen.probe.items
  state.seats = chosen.probe.seats
  state.officeSeats = chosen.probe.officeSeats
  state.guestSeats = chosen.probe.guestSeats
  state.nextId = chosen.probe.nextId

  // 若目标墙面存在通道，记录提示说明已贴通道内侧边缘排布。
  const uMin = chosen.vertical ? bounds.minY : bounds.minX
  const uMax = chosen.vertical ? bounds.maxY : bounds.maxX
  const vMin = chosen.vertical ? bounds.minX : bounds.minY
  const vMax = chosen.vertical ? bounds.maxX : bounds.maxY
  const { firstBlocked, secondBlocked } = wallEdgeChannelFlags(uMin, uMax, vMin, vMax, chosen.vertical, channels)
  const firstName = chosen.vertical ? '上墙' : '左墙'
  const secondName = chosen.vertical ? '下墙' : '右墙'
  if (firstBlocked && (wallMode === 'first' || wallMode === 'both')) {
    addWarning(state, `${firstName}存在通道，已贴通道内侧边缘排布`)
  }
  if (secondBlocked && (wallMode === 'second' || wallMode === 'both')) {
    addWarning(state, `${secondName}存在通道，已贴通道内侧边缘排布`)
  }

  placeStaffChairsForPlacedDesks(state)
  return null
}

function planStaff(state: RulePlacementState, input: RulePlanInput, preferTurned?: boolean): string | null {
  const ctx = state.ctx
  const template = ctx.template
  const w = ctx.widthMm, d = ctx.depthMm
  const { orientation, allowedAngles, strictOrientation } = ruleLayoutControl(input, 'staff')
  const fillWalls = deskFillWalls(strictOrientation)
  const unitId = input.unit?.id || ''
  const arrangement = input.arrangementLabel
  const layout = ctx.layoutLabel
  const seatsPerDesk = staffSeatsPerDesk(template)
  const targetDesks = ctx.goal > 0 ? Math.ceil(ctx.goal / seatsPerDesk) : 0
  placeStaffAccessories(state, input.comboLabel)

  if (layout === '靠墙') {
    return planStaffWallAligned(state, input, preferTurned)
  }

  if (unitId === 'y-desk') {
    const placed = placeStaffYDesks(state, template, w, d, arrangement, targetDesks, orientation)
    if (!placed) return '当前空间无法容纳 Y 型桌排布'
    if (layout === '混合') addStaffEdgeFills(state, template, w, d, targetDesks, fillWalls)
    placeStaffChairsForPlacedDesks(state)
    return null
  }

  if (arrangement === '背靠背' || arrangement === '错位') {
    const placed = placeStaffGridDesks(state, template, w, d, arrangement, targetDesks, preferTurned, orientation, allowedAngles)
    if (!placed) return `当前空间无法容纳${arrangement}排布`
    if (layout === '混合') addStaffEdgeFills(state, template, w, d, targetDesks, fillWalls)
    placeStaffChairsForPlacedDesks(state)
    return null
  }

  // 单排 / 对坐：复用现有自适应排布，按布局方式选择桌岛（仅主网格，不按补位打分）、混合（主网格 + 沿墙补位）。
  const style = productStyleForTemplate(template)
  const effectiveSpacing = staffSpacingForChairs(ctx, arrangement)
  const plan = planAdaptiveArrangement(
    ctx.zone, w, d, style, ctx.presetId, effectiveSpacing,
    blockersForPlanner(ctx, state) as never,
    ctx.goal > 0 ? targetDesks : 0,
    {
      allowEdgeFill: layout !== '桌岛',
      preferTurned: orientation === 'auto' ? preferTurned : orientation === 'vertical',
      strictOrientation,
    },
  )
  const slots = layout === '桌岛' ? plan.slots.filter(slot => !slot.fill) : plan.slots
  if (!slots.length) return plan.problem || '当前空间无法容纳所选排布'
  let placed = 0
  if (arrangement === '对坐') {
    // 一字桌对坐优先两两合并为四人桌（desk-four-hidden-desk-only），落单或受阻再回退直线对桌；
    // L 型桌对坐按 clusterId 成对合并为 L 型对桌；剩余单槽位保持单桌。
    const clusters = new Map<string, typeof slots>()
    for (const slot of slots) {
      if (slot.fill) continue
      const group = clusters.get(slot.clusterId) || []
      group.push(slot)
      clusters.set(slot.clusterId, group)
    }
    const mergedSlotSet = new Set<(typeof slots)[number]>()
    const pairTemplateId = template.kind === 'desk' ? 'desk-pair-desk-only' : 'desk-l-pair-desk-only'
    if (template.kind === 'desk') {
      const rot = plan.rotated ? 90 : 0
      const pairs = [...clusters.values()]
        .filter(group => group.length === 2)
        .map(group => {
          const first = group[0]!, second = group[1]!
          const cx = (first.x + first.w / 2 + second.x + second.w / 2) / 2
          const cy = (first.y + first.h / 2 + second.y + second.h / 2) / 2
          return {
            first, second, cx, cy,
            u: plan.rotated ? cy : cx,
            v: plan.rotated ? cx : cy,
          }
        })
      const rows = new Map<number, typeof pairs>()
      for (const pair of pairs) {
        const key = Math.round(pair.v)
        const list = rows.get(key) || []
        list.push(pair)
        rows.set(key, list)
      }
      for (const rowPairs of rows.values()) {
        rowPairs.sort((a, b) => a.u - b.u)
        for (let idx = 0; idx < rowPairs.length; ) {
          const curr = rowPairs[idx]!
          const next = rowPairs[idx + 1]
          if (next && Math.abs((next.u - curr.u) - w) <= 1) {
            const quadPiece = makePiece('desk-four-hidden-desk-only', (curr.cx + next.cx) / 2, (curr.cy + next.cy) / 2, {
              widthMm: w * 2, depthMm: d * 2, rotation: rot,
            })
            if (commitRulePieces(state, [quadPiece], { seats: 4 }, { gapMm: 0 })) {
              mergedSlotSet.add(curr.first)
              mergedSlotSet.add(curr.second)
              mergedSlotSet.add(next.first)
              mergedSlotSet.add(next.second)
              placed++
              idx += 2
              continue
            }
          }
          const pairPiece = makePiece(pairTemplateId, curr.cx, curr.cy, { widthMm: w, depthMm: d * 2, rotation: rot })
          if (commitRulePieces(state, [pairPiece], { seats: 2 }, { gapMm: 0 })) {
            mergedSlotSet.add(curr.first)
            mergedSlotSet.add(curr.second)
            placed++
          }
          idx++
        }
      }
    } else {
      for (const group of clusters.values()) {
        if (group.length !== 2) continue
        const first = group[0]!, second = group[1]!
        const sourceA = itemFromPiece(ctx, staffTemplatePiece(template, w, d, first), '__pair-source-a')
        const sourceB = itemFromPiece(ctx, staffTemplatePiece(template, w, d, second), '__pair-source-b')
        const merged = lPairMergeFromDesks(sourceA, sourceB)
        if (!merged) continue
        const piece = makePiece(pairTemplateId, merged.x + merged.w / 2, merged.y + merged.h / 2, {
          widthMm: merged.w, depthMm: merged.h, rotation: merged.rotation, mirrorX: merged.mirrorX, mirrorY: merged.mirrorY,
        })
        if (commitRulePieces(state, [piece], { seats: 2 }, { gapMm: 0 })) {
          mergedSlotSet.add(first)
          mergedSlotSet.add(second)
          placed++
        }
      }
    }
    placed += commitStaffSlots(state, template, w, d, slots.filter(slot => !mergedSlotSet.has(slot)))
  } else {
    placed = commitStaffSlots(state, template, w, d, slots)
  }
  if (!placed) return plan.problem || '当前空间无法容纳所选排布'
  if (layout === '混合') addStaffEdgeFills(state, template, w, d, targetDesks, fillWalls)
  placeStaffChairsForPlacedDesks(state)
  return null
}

export type RulePlanInput = {
  unit: RuleUnitOption | null
  spec: RuleSpecOption | null
  arrangementLabel: string
  layoutLabel: string
  comboLabel: string
  capacityMode: 'MAX' | 'CUSTOM'
  capacityValue: number
  orientation?: RuleOrientation
  wallMode?: RuleWallMode
}

function planExecutive(state: RulePlacementState, input: RulePlanInput): string | null {
  const ctx = state.ctx
  const template = ctx.template
  const w = ctx.widthMm, d = ctx.depthMm
  const { allowedAngles, wallSides } = ruleLayoutControl(input)
  const arrangement = input.arrangementLabel
  const layout = ctx.layoutLabel
  const combo = input.comboLabel
  const spacing = ctx.spacing
  const desks = arrangement === '双席并排' || arrangement === '双席对坐' ? 2 : 1
  const deskCounts = (): RulePlacementCounts => ({ officeSeats: desks })

  const wantsSofa = combo.includes('沙发')
  const wantsCabinet = combo.includes('储物柜')
  const accessoryWallPreference = layout === '功能分区' ? ['bottom', 'left', 'right', 'top'] as const : undefined

  if (wantsSofa) {
    const sofa = normalizeGroup([makePiece('sofa-double', 800, 425, { widthMm: 1600, depthMm: 850 })], 0)
    if (!placeAccessoryBundle(state, sofa, {
      counts: () => ({ guestSeats: 2 }), gapMm: spacing.gapMm,
      walls: accessoryWallPreference ? [...accessoryWallPreference] : undefined,
    })) addWarning(state, '接待沙发在当前空间没有可用位置')
  }
  if (wantsCabinet) {
    const cabinet = normalizeGroup([makePiece('cabinet-high', 600, 225, { widthMm: 1200, depthMm: 450 })], 0)
    if (!placeAccessoryBundle(state, cabinet, {
      counts: () => ({ seats: 0 }), gapMm: spacing.gapMm,
      walls: layout === '功能分区' ? ['left', 'right', 'top', 'bottom'] : undefined,
    })) addWarning(state, '储物柜在当前空间没有可用位置')
  }

  let group: RuleGroup
  if (desks === 1) {
    group = normalizeGroup([makePiece(template.id, w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 0 })], 1, 1)
  } else if (arrangement === '双席并排') {
    const gap = Math.max(spacing.gapMm, 0)
    group = normalizeGroup([
      makePiece(template.id, w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 0 }),
      makePiece(template.id, w + gap + w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 0 }),
    ], 2, 2)
  } else {
    const faceGap = Math.max(spacing.faceGapMm ?? spacing.aisleMm, 900)
    group = normalizeGroup([
      makePiece(template.id, w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 0 }),
      makePiece(template.id, w / 2, d + faceGap + d / 2, { widthMm: w, depthMm: d, rotation: 180 }),
    ], 2, 2)
  }
  group = { ...group, seats: desks }

  let placed = false
  if (layout === '靠墙') {
    placed = placeGroupAlongWalls(state, group, { maxGroups: 1, counts: deskCounts, gapMm: 0, walls: wallSides }) > 0
  } else if (layout === '功能分区') {
    placed = placeSingleGroup(state, group, { align: 'upper', tryRotate: true, allowedAngles, counts: deskCounts })
  } else {
    placed = placeSingleGroup(state, group, { align: 'center', tryRotate: true, allowedAngles, counts: deskCounts })
  }
  return placed ? null : '当前空间无法容纳所选主管桌排布'
}

function meetingSeatEstimate(w: number, d: number) {
  return estimateRectTableSeats(w, d, 550)
}

function buildObserverGroup(): RuleGroup {
  const tw = 1400, td = 450
  const pieces: RulePiece[] = [makePiece('table-meeting-observer', tw / 2, td / 2, { widthMm: tw, depthMm: td, rotation: 0 })]
  const chairs = addSideChairs(pieces, { x: 0, y: 0, w: tw, h: td }, 'south', 'chair-meeting-observer', 50, true)
  return normalizeGroup(pieces, chairs, 1)
}

function maxJoinCount(ctx: RuleLayoutContext, w: number, d: number) {
  const bounds = canvasZoneBounds(ctx.zone)
  const area = (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY)
  return Math.max(1, Math.min(12, Math.floor(area / Math.max(1, w * d * 2))))
}

function planMeeting(state: RulePlacementState, input: RulePlanInput): string | null {
  const ctx = state.ctx
  const template = ctx.template
  const w = ctx.widthMm, d = ctx.depthMm
  const { orientation, allowedAngles, wallSides } = ruleLayoutControl(input)
  const surroundWalls = orientation !== 'auto' ? wallSides : undefined
  const arrangement = input.arrangementLabel
  const layout = ctx.layoutLabel
  const combo = input.comboLabel
  const spacing = ctx.spacing
  const include = ctx.includeChairs
  const chairGap = Math.min(spacing.gapMm, 300)
  const chairTemplateId = 'chair-meeting'
  const allSides: Array<'north' | 'south' | 'east' | 'west'> = ['north', 'south', 'east', 'west']

  if (combo.includes('旁听席')) {
    const observer = buildObserverGroup()
    if (!placeAccessoryBundle(state, observer, { counts: () => ({ seats: observer.seats }), gapMm: spacing.gapMm, walls: ['bottom', 'top', 'left', 'right'] })) {
      addWarning(state, '旁听席在当前空间没有可用位置')
    }
  }

  const singleGroup = buildRectTableGroup(template.id, w, d, 1, {
    includeChairs: include, sides: allSides, chairTemplateId, chairGap,
  })

  if (arrangement === '岛式') {
    const maxGroups = ctx.goal > 0 ? Math.max(1, Math.ceil(ctx.goal / Math.max(1, singleGroup.seats))) : undefined
    if (layout === '围合') {
      const alongWalls = placeGroupAlongWalls(state, singleGroup, { gapMm: spacing.gapMm, maxGroups, walls: surroundWalls, counts: group => ({ seats: group.seats }) })
      if (alongWalls) return null
    }
    const count = placeGroupGrid(state, singleGroup, {
      gapX: spacing.aisleMm, gapY: spacing.aisleMm, tryRotate: false, allowedAngles,
      align: layout === '分区' ? 'spread' : 'center',
      maxGroups,
      counts: group => ({ seats: group.seats }),
    })
    return count ? null : '当前空间无法容纳岛式会议桌排布'
  }

  if (arrangement === '单桌' || arrangement === '拼接') {
    if (layout === '分区') {
      const count = placeGroupGrid(state, singleGroup, {
        gapX: Math.max(spacing.aisleMm, 900), gapY: Math.max(spacing.aisleMm, 900),
        tryRotate: false, allowedAngles, align: 'spread',
        maxGroups: ctx.goal > 0 ? Math.max(1, Math.ceil(Math.max(0, ctx.goal - state.seats) / Math.max(1, singleGroup.seats))) : undefined,
        counts: group => ({ seats: group.seats }),
      })
      return count ? null : '当前空间无法容纳分区会议桌排布'
    }
    if (arrangement === '单桌') {
      if (layout === '围合' && placeGroupAlongWalls(state, singleGroup, { gapMm: spacing.gapMm, maxGroups: 1, walls: surroundWalls, counts: group => ({ seats: group.seats }) })) return null
      const placed = placeSingleGroup(state, singleGroup, { tryRotate: true, allowedAngles, counts: group => ({ seats: group.seats }) })
      return placed ? null : '当前空间无法容纳所选会议桌'
    }
    const tableSeats = Math.max(1, meetingSeatEstimate(w, d))
    const chosen = chooseFitGroup(
      state,
      count => buildRectTableGroup(template.id, w, d, count, { includeChairs: include, sides: allSides, chairTemplateId, chairGap }),
      {
        minCount: 1,
        maxCount: maxJoinCount(ctx, w, d),
        preferredCount: ctx.goal > 0 ? Math.max(1, Math.ceil(ctx.goal / tableSeats)) : null,
        tryRotate: true,
        allowedAngles,
      },
    )
    if (!chosen) return '当前空间无法容纳拼接会议桌'
    if (layout === '围合' && placeGroupAlongWalls(state, chosen.group, { gapMm: spacing.gapMm, maxGroups: 1, walls: surroundWalls, counts: group => ({ seats: group.seats }) })) return null
    const placed = placeSingleGroup(state, chosen.group, { tryRotate: true, allowedAngles, counts: group => ({ seats: group.seats }) })
    return placed ? null : '当前空间无法容纳拼接会议桌'
  }

  if (arrangement === 'U型' || arrangement === 'O型') {
    const mode = arrangement === 'U型' ? 'u' : 'o'
    const minCount = mode === 'u' ? 3 : 4
    const tableSeats = Math.max(1, meetingSeatEstimate(w, d))
    const chosen = chooseFitGroup(
      state,
      count => buildUOGroup(template.id, w, d, count, mode, { includeChairs: include, chairTemplateId, chairGap }),
      {
        minCount,
        maxCount: 12,
        preferredCount: ctx.goal > 0 ? Math.max(minCount, Math.ceil(ctx.goal / tableSeats)) : null,
        tryRotate: true,
        allowedAngles,
      },
    )
    if (!chosen) return `当前空间无法容纳${arrangement}会议排布`
    if (layout === '分区') {
      const count = placeGroupGrid(state, chosen.group, {
        gapX: Math.max(spacing.aisleMm, 900), gapY: Math.max(spacing.aisleMm, 900),
        tryRotate: true, allowedAngles, align: 'spread', counts: group => ({ seats: group.seats }),
      })
      if (count) return null
    }
    if (layout === '围合' && placeGroupAlongWalls(state, chosen.group, { gapMm: spacing.gapMm, maxGroups: 1, walls: surroundWalls, counts: group => ({ seats: group.seats }) })) return null
    const placed = placeSingleGroup(state, chosen.group, { tryRotate: true, allowedAngles, counts: group => ({ seats: group.seats }) })
    return placed ? null : `当前空间无法容纳${arrangement}会议排布`
  }
  return '该会议排版方式暂不支持'
}

function trainingSeatsPerTable(w: number) {
  return Math.max(1, Math.floor((w + 100) / 600))
}

function trainingTablePieces(
  templateId: string,
  w: number,
  d: number,
  cx: number,
  cy: number,
  rotation: number,
  seats: number,
  includeChairs: boolean,
  chairTemplateId: string,
  chairGap: number,
) {
  const pieces: RulePiece[] = [makePiece(templateId, cx, cy, { widthMm: w, depthMm: d, rotation })]
  const chair = furnitureById.get(chairTemplateId)
  if (!chair) return { pieces, chairs: 0 }
  const pitch = chair.widthMm + 100
  for (let i = 0; i < seats; i++) {
    const localX = (i - (seats - 1) / 2) * pitch
    const localY = d / 2 + chairGap + chair.depthMm / 2
    if (!includeChairs) continue
    const base = makePiece(chairTemplateId, cx + localX, cy + localY, { rotation: 180 })
    pieces.push(rotatePiece(base, { x: cx, y: cy }, rotation))
  }
  return { pieces, chairs: seats }
}

function buildTrainingRowGroup(templateId: string, w: number, d: number, seats: number, includeChairs: boolean, chairTemplateId: string, chairGap: number) {
  const { pieces } = trainingTablePieces(templateId, w, d, 0, 0, 0, seats, includeChairs, chairTemplateId, chairGap)
  return normalizeGroup(pieces, seats, 1)
}

function buildTrainingIslandGroup(templateId: string, w: number, d: number, seats: number, includeChairs: boolean, chairTemplateId: string, chairGap: number) {
  const gap = 100
  const left = trainingTablePieces(templateId, w, d, -(w + gap) / 2, 0, 0, seats, includeChairs, chairTemplateId, chairGap)
  const right = trainingTablePieces(templateId, w, d, (w + gap) / 2, 0, 0, seats, includeChairs, chairTemplateId, chairGap)
  return normalizeGroup([...left.pieces, ...right.pieces], seats * 2, 2)
}

function buildTrainingFishboneGroup(templateId: string, w: number, d: number, seats: number, includeChairs: boolean, chairTemplateId: string, chairGap: number) {
  const offset = w * 0.62 + 100
  const left = trainingTablePieces(templateId, w, d, -offset, d / 2, 30, seats, includeChairs, chairTemplateId, chairGap)
  const right = trainingTablePieces(templateId, w, d, offset, d / 2, -30, seats, includeChairs, chairTemplateId, chairGap)
  return normalizeGroup([...left.pieces, ...right.pieces], seats * 2, 2)
}

function planTraining(state: RulePlacementState, input: RulePlanInput): string | null {
  const ctx = state.ctx
  const template = ctx.template
  const w = ctx.widthMm, d = ctx.depthMm
  const { orientation, allowedAngles } = ruleLayoutControl(input)
  const arrangement = input.arrangementLabel
  const combo = input.comboLabel
  const spacing = ctx.spacing
  const include = ctx.includeChairs
  const chairTemplateId = 'chair-meeting-training'
  const chairGap = Math.min(spacing.gapMm, 200)
  const seats = trainingSeatsPerTable(w)

  if (combo.includes('讲台')) {
    const podium = normalizeGroup([makePiece('podium-teacher', 700, 300, { widthMm: 1400, depthMm: 600 })], 0)
    if (!placeAccessoryBundle(state, podium, { counts: () => ({ seats: 0 }), gapMm: spacing.gapMm, walls: ['top', 'left', 'right', 'bottom'] })) {
      addWarning(state, '讲台在当前空间没有可用位置')
    }
  }

  if (arrangement === '单向') {
    const group = buildTrainingRowGroup(template.id, w, d, seats, include, chairTemplateId, chairGap)
    const count = placeGroupGrid(state, group, {
      gapX: Math.max(spacing.gapMm, 150), gapY: Math.max(spacing.aisleMm, 400),
      tryRotate: false, allowedAngles: orientation === 'vertical' ? [90] : [0], counts: g => ({ seats: g.seats }),
    })
    return count ? null : '当前空间无法容纳单向培训排布'
  }
  if (arrangement === '岛式') {
    const group = buildTrainingIslandGroup(template.id, w, d, seats, include, chairTemplateId, chairGap)
    const count = placeGroupGrid(state, group, {
      gapX: spacing.aisleMm, gapY: spacing.aisleMm, tryRotate: true, allowedAngles, counts: g => ({ seats: g.seats }),
    })
    return count ? null : '当前空间无法容纳岛式培训排布'
  }
  if (arrangement === '鱼骨式') {
    const group = buildTrainingFishboneGroup(template.id, w, d, seats, include, chairTemplateId, chairGap)
    const count = placeGroupGrid(state, group, {
      gapX: spacing.aisleMm, gapY: Math.max(spacing.aisleMm, 400), tryRotate: false,
      allowedAngles: orientation === 'vertical' ? [90] : [0], counts: g => ({ seats: g.seats }),
    })
    return count ? null : '当前空间无法容纳鱼骨式培训排布'
  }
  if (arrangement === 'U型' || arrangement === 'O型') {
    const mode = arrangement === 'U型' ? 'u' : 'o'
    const minCount = mode === 'u' ? 3 : 4
    const chosen = chooseFitGroup(
      state,
      count => buildUOGroup(template.id, w, d, count, mode, { includeChairs: include, chairTemplateId, chairGap }),
      {
        minCount,
        maxCount: 12,
        preferredCount: ctx.goal > 0 ? Math.max(minCount, Math.ceil(ctx.goal / Math.max(1, seats))) : null,
        tryRotate: true,
        allowedAngles,
      },
    )
    if (!chosen) return `当前空间无法容纳${arrangement}培训排布`
    const placed = placeSingleGroup(state, chosen.group, { tryRotate: true, allowedAngles, counts: g => ({ seats: g.seats }) })
    return placed ? null : `当前空间无法容纳${arrangement}培训排布`
  }
  return '该培训排版方式暂不支持'
}

function sofaSeatsPerPiece(unitId: string, w: number) {
  if (unitId === 'sofa-single') return 1
  if (unitId === 'sofa-double') return 2
  if (unitId === 'sofa-triple') return 3
  if (unitId === 'sofa-module') return Math.max(1, Math.round(w / 1440) * 2)
  return 1
}

function sofaTableTemplate(w: number) {
  return w >= 1200 ? 'coffee-rect' : 'coffee-round'
}

function buildSofaGroup(
  unitId: string,
  templateId: string,
  w: number,
  d: number,
  arrangement: string,
  comboLabel: string,
  spacing: OfficeLayoutSpacing,
): RuleGroup {
  const pieces: RulePiece[] = []
  const sofaSeats = sofaSeatsPerPiece(unitId, w)
  const includesTable = comboLabel.includes('茶几')
  const includesLounge = comboLabel.includes('休闲椅')
  const gap = 300
  const chairTemplateId = 'chair-lounge'
  const chair = furnitureById.get(chairTemplateId)!
  const cw = chair.widthMm, cd = chair.depthMm
  let sofaCount = 1
  let totalSeats = 0

  const addSofa = (cx: number, cy: number, rotation: number) => {
    pieces.push(makePiece(templateId, cx, cy, { widthMm: w, depthMm: d, rotation }))
  }
  const addCoffee = (cx: number, cy: number) => {
    const tableId = sofaTableTemplate(w)
    const table = furnitureById.get(tableId)!
    pieces.push(makePiece(tableId, cx, cy, { widthMm: table.widthMm, depthMm: table.depthMm, rotation: 0 }))
  }
  const addLounge = (cx: number, cy: number, rotation: number) => {
    pieces.push(makePiece(chairTemplateId, cx, cy, { widthMm: cw, depthMm: cd, rotation }))
  }

  if (arrangement === 'L型') {
    sofaCount = 2
    addSofa(w / 2, d / 2, 0)
    addSofa(w - d / 2, d + w / 2, 90)
    if (includesTable) {
      const tableId = sofaTableTemplate(w)
      const table = furnitureById.get(tableId)!
      const interiorWidth = w - d
      if (interiorWidth >= table.widthMm + 20) {
        addCoffee(interiorWidth / 2, d + gap + table.depthMm / 2)
      } else {
        addCoffee(w / 2, d + w + gap + table.depthMm / 2)
      }
    }
    if (includesLounge) addLounge(-gap - cd / 2, d / 2, 270)
  } else if (arrangement === 'U型') {
    sofaCount = 3
    addSofa(w / 2, d / 2, 0)
    addSofa(-d / 2, d + w / 2, 270)
    addSofa(w + d / 2, d + w / 2, 90)
    if (includesTable) {
      const tableId = sofaTableTemplate(w)
      const table = furnitureById.get(tableId)!
      addCoffee(w / 2, d + Math.max(w / 2, table.depthMm / 2 + gap))
    }
    if (includesLounge) addLounge(w / 2, d + w + gap + cd / 2, 180)
  } else if (arrangement === '对坐') {
    sofaCount = 2
    const tableId = sofaTableTemplate(w)
    const table = furnitureById.get(tableId)!
    const faceGap = Math.max(spacing.faceGapMm ?? spacing.aisleMm, 600, includesTable ? table.depthMm + 2 * gap : 600)
    addSofa(w / 2, d / 2, 0)
    addSofa(w / 2, d + faceGap + d / 2, 180)
    if (includesTable) addCoffee(w / 2, d + faceGap / 2)
    if (includesLounge) addLounge(w + gap + cd / 2, d + faceGap / 2, 90)
  } else {
    // 一字型
    addSofa(w / 2, d / 2, 0)
    if (includesTable) {
      const tableId = sofaTableTemplate(w)
      const table = furnitureById.get(tableId)!
      addCoffee(w / 2, d + gap + table.depthMm / 2)
    }
    if (includesLounge) addLounge(w + gap + cd / 2, d / 2, 90)
  }
  totalSeats = sofaSeats * sofaCount + (includesLounge ? 1 : 0)
  return normalizeGroup(pieces, totalSeats, sofaCount)
}

function planReception(state: RulePlacementState, input: RulePlanInput): string | null {
  const ctx = state.ctx
  const unit = input.unit
  const template = ctx.template
  const { allowedAngles, wallSides } = ruleLayoutControl(input)
  const arrangement = input.arrangementLabel
  const layout = ctx.layoutLabel
  const spacing = ctx.spacing
  const group = buildSofaGroup(unit?.id || '', template.id, ctx.widthMm, ctx.depthMm, arrangement, input.comboLabel, spacing)
  const counts = (g: RuleGroup): RulePlacementCounts => ({ seats: g.seats })
  if (layout === '靠墙') {
    const count = placeGroupAlongWalls(state, group, { gapMm: spacing.gapMm, walls: wallSides, counts })
    return count ? null : '当前空间无法沿墙排布所选沙发'
  }
  if (layout === '混合') {
    const wallLimit = ctx.goal > 0 ? Math.max(1, Math.ceil(Math.ceil(ctx.goal / Math.max(1, group.seats)) / 2)) : undefined
    let placed = placeGroupAlongWalls(state, group, { gapMm: spacing.gapMm, maxGroups: wallLimit, walls: wallSides, counts })
    placed += placeGroupGrid(state, group, {
      gapX: spacing.aisleMm, gapY: spacing.aisleMm, tryRotate: true, allowedAngles, counts,
    })
    return placed ? null : '当前空间无法容纳所选沙发组合'
  }
  const count = placeGroupGrid(state, group, {
    gapX: spacing.aisleMm, gapY: spacing.aisleMm, tryRotate: true, allowedAngles, counts,
  })
  return count ? null : '当前空间无法容纳所选沙发组合'
}

function buildRoundTableGroup(
  templateId: string,
  w: number,
  d: number,
  arrangement: string,
  includeChairs: boolean,
  chairTemplateId: string,
  chairGap: number,
): RuleGroup {
  const pieces: RulePiece[] = [makePiece(templateId, w / 2, d / 2, { widthMm: w, depthMm: d, rotation: 0 })]
  const chair = furnitureById.get(chairTemplateId)!
  const cw = chair.widthMm, ch = chair.depthMm
  const radiusX = w / 2 + chairGap + Math.max(cw, ch) / 2
  const radiusY = d / 2 + chairGap + Math.max(cw, ch) / 2
  let count = 0
  const angles: number[] = []
  if (arrangement === '对坐') {
    angles.push(-90, 90)
  } else {
    const around = Math.max(2, Math.min(6, Math.floor(Math.PI * (w + d) / 2 / (cw + 100))))
    for (let i = 0; i < around; i++) angles.push(-90 + i * 360 / around)
  }
  for (const angleDeg of angles) {
    count++
    if (!includeChairs) continue
    const radians = angleDeg * Math.PI / 180
    pieces.push(makePiece(chairTemplateId, w / 2 + Math.cos(radians) * radiusX, d / 2 + Math.sin(radians) * radiusY, { rotation: angleDeg + 90 }))
  }
  return normalizeGroup(pieces, count, 1)
}

function planNegotiation(state: RulePlacementState, input: RulePlanInput): string | null {
  const ctx = state.ctx
  const unit = input.unit
  const template = ctx.template
  const w = ctx.widthMm, d = ctx.depthMm
  const { allowedAngles, wallSides } = ruleLayoutControl(input)
  const arrangement = input.arrangementLabel
  const layout = ctx.layoutLabel
  const spacing = ctx.spacing
  const include = ctx.includeChairs
  const unitId = unit?.id || ''
  const isRound = template.kind === 'round-table'
  const isHigh = unitId === 'high'
  const chairTemplateId = isHigh ? 'chair-bar' : 'chair-meeting'
  const chairGap = Math.min(spacing.gapMm, 300)

  if (input.comboLabel.includes('边柜')) {
    const cabinet = normalizeGroup([makePiece('cabinet-side', 400, 200)], 0)
    if (!placeAccessoryBundle(state, cabinet, { counts: () => ({ seats: 0 }), gapMm: spacing.gapMm, walls: ['left', 'right', 'top', 'bottom'] })) {
      addWarning(state, '边柜在当前空间没有可用位置')
    }
  }

  let group: RuleGroup
  if (isRound) {
    group = buildRoundTableGroup(template.id, w, d, arrangement, include, chairTemplateId, chairGap)
  } else {
    const sides: Array<'north' | 'south' | 'east' | 'west'> = arrangement === '对坐'
      ? ['north', 'south']
      : (arrangement === '围坐' || !isHigh)
        ? ['north', 'south', 'east', 'west']
        : ['south']
    group = buildRectTableGroup(template.id, w, d, 1, { includeChairs: include, sides, chairTemplateId, chairGap })
  }
  const counts = (g: RuleGroup): RulePlacementCounts => ({ seats: g.seats })

  if (arrangement === '单组') {
    let placed = false
    if (layout === '靠墙') placed = placeGroupAlongWalls(state, group, { maxGroups: 1, walls: wallSides, counts, gapMm: spacing.gapMm }) > 0
    else placed = placeSingleGroup(state, group, { align: 'center', tryRotate: true, allowedAngles, counts })
    return placed ? null : '当前空间无法容纳所选洽谈桌'
  }

  if (layout === '靠墙') {
    const count = placeGroupAlongWalls(state, group, { gapMm: spacing.gapMm, walls: wallSides, counts })
    return count ? null : '当前空间无法沿墙排布洽谈桌'
  }
  const count = placeGroupGrid(state, group, {
    gapX: spacing.aisleMm, gapY: spacing.aisleMm,
    tryRotate: arrangement !== '围坐',
    allowedAngles,
    align: layout === '分散' ? 'spread' : 'center',
    counts,
  })
  return count ? null : '当前空间无法容纳所选洽谈桌排布'
}

function buildProposal(state: RulePlacementState, rule: AutoLayoutSpaceRule, input: RulePlanInput, problem: string | null): LayoutProposal {
  const ctx = state.ctx
  const totalSeats = state.seats
  return {
    furniture: problem ? [] : state.items,
    replaceIds: ctx.replaceIds,
    retainedIds: ctx.retained.map(item => item.id),
    seats: problem ? 0 : totalSeats,
    shortfall: problem ? (ctx.goal || 0) : Math.max(0, ctx.goal - totalSeats),
    label: `${rule.label} · ${input.unit?.name || ''} · ${input.arrangementLabel} · ${ctx.layoutLabel}`.trim(),
    problem,
    warnings: [
      ...ctx.warnings,
      ...(problem ? [] : facilityLayoutHints(ctx.zone, state.items.map(item => {
        const f = rotatedFurnitureFootprint(item)
        return { id: item.id, label: item.label, role: item.layoutRole, ring: [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.h], [f.x, f.y + f.h]] as Array<[number, number]> }
      })).map(hint => hint.message)),
    ],
    sourceKey: layoutSourceKey(ctx.zone, ctx.existing),
    ...(rule.key === 'executive' ? { officeSeats: problem ? 0 : state.officeSeats, guestSeats: problem ? 0 : state.guestSeats } : {}),
  }
}

export function planRuleLayoutProposal(
  zone: ZoneObject,
  existing: FurnitureObject[],
  rule: AutoLayoutSpaceRule,
  input: RulePlanInput,
  options: RuleProposalOptions,
): LayoutProposal {
  const ctx = contextFor(zone, existing, rule, options, input.layoutLabel)
  const state = createRuleState(ctx)
  let problem: string | null = null
  if (rule.key === 'staff') problem = planStaff(state, input, options.preferTurned)
  else if (rule.key === 'executive') problem = planExecutive(state, input)
  else if (rule.key === 'meeting') problem = planMeeting(state, input)
  else if (rule.key === 'training') problem = planTraining(state, input)
  else if (rule.key === 'reception') problem = planReception(state, input)
  else if (rule.key === 'negotiation') problem = planNegotiation(state, input)
  else problem = '当前空间类型暂无对应的自动排版规则'
  if (!problem && state.items.length === 0) problem = '当前空间没有可应用的排版结果'
  if (!problem && rule.key === 'staff' && !state.items.some(isPrimaryDesk)) problem = '当前空间没有可应用的工位排版结果'
  if (!problem && rule.key === 'staff') {
    state.items = assignAutoLayoutDeskGroups(state.items)
  }
  return buildProposal(state, rule, input, problem)
}

export { createRuleContext }
