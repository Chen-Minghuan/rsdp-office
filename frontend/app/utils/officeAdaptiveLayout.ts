import type { ZoneObject } from '~/types/office'
import type { LayoutRect } from '~/utils/layout'
import type { OfficeLayoutPlan, OfficeLayoutSpacing } from './officeAutoLayout'
import { layoutRectInsideRing, OFFICE_LAYOUT_SPACING, seatSideRect, seatWallClearance, workstationSeatCorner, workstationSeatOverhang } from './officeAutoLayout'
import type { OfficeArrangementPresetId, OfficeProductStyleId } from '~/types/officeArrangement'
import { officeArrangementPreset, OFFICE_ARRANGEMENT_RULE_VERSION } from './officeArrangementPresets'
import { canvasZoneBounds } from './officeCanvasView'
import { rectOverlapsBlocker } from './layoutConstraints'
import { fireClearanceBlockers } from '~/utils/spatial/fireClearance'

type Rect = { x: number; y: number; w: number; h: number }
const EPS = 0.001
const MAX_MODULES = 2000
const overlaps = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.w + gap - EPS && b.x < a.x + a.w + gap - EPS && a.y < b.y + b.h + gap - EPS && b.y < a.y + a.h + gap - EPS

/**
 * Second pass of the two-stage fill: after the reference-topology grid is
 * placed, put single modules into the leftover wall strips, panel side against
 * the nearest wall and seat facing the room interior, like reference photos
 * that mix central groups with edge desks. Fill singles never split a motif
 * cell and never move or displace main-grid slots. A fill is only kept when
 * the strip also fits the chair and the group gap in front of the seat;
 * leftover too shallow for that stays empty instead of creating a dead sliver.
 */
export function edgeFillSlots(zone: ZoneObject, w: number, d: number, spacing: OfficeLayoutSpacing, blockers: Rect[], mainSlots: LayoutRect[], limit: number, seatOverhang = 0, faceGapMm = 0, seatCorner = false, walls?: Array<'top' | 'bottom' | 'left' | 'right'>): LayoutRect[] {
  if (limit <= 0 || !zone.polygon?.length) return []
  const bounds = canvasZoneBounds(zone)
  // Panel sides may touch the wall; only the seat side keeps the wall clearance.
  const left = bounds.minX, top = bounds.minY
  const right = bounds.maxX, bottom = bounds.maxY
  if (right - left < Math.min(w, d) - EPS || bottom - top < Math.min(w, d) - EPS) return []
  const taken: LayoutRect[] = [...mainSlots]
  const placed: LayoutRect[] = []
  const frontClearance = Math.max(seatOverhang, faceGapMm)
  const wallClearance = seatWallClearance(spacing, seatOverhang)
  const fireBlockers = fireClearanceBlockers(zone)
  const fits = (slot: LayoutRect) =>
    layoutRectInsideRing(seatSideRect(slot, wallClearance, seatCorner), zone.polygon!)
    && !blockers.some(block => rectOverlapsBlocker(slot, block, spacing.aisleMm))
    && !fireBlockers.some(block => rectOverlapsBlocker(slot, block, spacing.aisleMm))
    && !taken.some(other => overlaps(slot, other, spacing.gapMm))
    && !taken.some(other => overlaps(seatSideRect(slot, frontClearance, seatCorner), other)
      || overlaps(slot, seatSideRect(other, seatOverhang, seatCorner))
      || overlaps(seatSideRect(slot, seatOverhang, seatCorner), seatSideRect(other, seatOverhang, seatCorner)))
  // The seat glyph sits on the local +y side; each wall line uses the rotation
  // that leaves the seat between the module and the room interior.
  const lines: Array<{ wall: 'top' | 'bottom' | 'left' | 'right'; x0: number; y0: number; fw: number; fh: number; stepX: number; stepY: number; rotation: number }> = [
    { wall: 'top', x0: left, y0: top, fw: w, fh: d, stepX: w + spacing.gapMm, stepY: 0, rotation: 0 },
    { wall: 'bottom', x0: left, y0: bottom - d, fw: w, fh: d, stepX: w + spacing.gapMm, stepY: 0, rotation: 180 },
    { wall: 'left', x0: left, y0: top, fw: d, fh: w, stepX: 0, stepY: w + spacing.gapMm, rotation: 270 },
    { wall: 'right', x0: right - d, y0: top, fw: d, fh: w, stepX: 0, stepY: w + spacing.gapMm, rotation: 90 },
  ]
  const wallFilter = walls ? new Set(walls) : null
  for (const line of lines) {
    if (wallFilter && !wallFilter.has(line.wall)) continue
    for (let x = line.x0, y = line.y0; x + line.fw <= right + EPS && y + line.fh <= bottom + EPS; x += line.stepX, y += line.stepY) {
      if (placed.length >= limit) return placed
      const slot: LayoutRect = { x, y, w: line.fw, h: line.fh, rotation: line.rotation, clusterId: `${OFFICE_ARRANGEMENT_RULE_VERSION}:fill:${placed.length}`, fill: true }
      if (fits(slot)) {
        placed.push(slot)
        taken.push(slot)
      }
    }
  }
  return placed
}

export function deskFillWalls(orientation?: 'horizontal' | 'vertical'): Array<'top' | 'bottom' | 'left' | 'right'> | undefined {
  if (orientation === 'horizontal') return ['top', 'bottom']
  if (orientation === 'vertical') return ['left', 'right']
}

export interface AdaptiveArrangementOptions {
  /** 是否在主网格评估和结果中包含沿墙补位；纯“桌岛”传 false，避免按补位选优后再丢弃补位导致容量倒挂。 */
  allowEdgeFill?: boolean
  /** 优先使用的横/竖朝向；仅在优先朝向完全放不下时才回退另一朝向。 */
  preferTurned?: boolean
  /** 严格限定横/纵朝向，不回退另一朝向。 */
  strictOrientation?: 'horizontal' | 'vertical'
}

/** Repeat the smallest intact reference cell; the reference illustration is not a capacity limit. */
export function planAdaptiveArrangement(zone: ZoneObject, w: number, d: number, style: OfficeProductStyleId, presetId: OfficeArrangementPresetId, input?: OfficeLayoutSpacing, blockers: Rect[] = [], target = 0, options?: AdaptiveArrangementOptions): OfficeLayoutPlan {
  const empty = (problem: string): OfficeLayoutPlan => ({ slots: [], rows: 0, columns: 0, rotated: false, problem, presetId, productStyleId: style })
  const preset = officeArrangementPreset(presetId)
  if (!preset?.styleIds.includes(style) || presetId.startsWith('generic-') || style === 'meeting-table') return empty('请选择当前产品样式对应的排布方式')
  const spacing = { ...OFFICE_LAYOUT_SPACING, ...preset.defaults, ...(input || {}) }
  const gap = spacing.faceGapMm ?? preset.defaults.faceGapMm ?? 900
  if (zone.reviewUnit !== 'mm' || !zone.polygon?.length || ![w, d, spacing.wallMm, spacing.aisleMm, gap, target].every(v => Number.isFinite(v) && v >= 0) || w < 10 || d < 10 || !Number.isInteger(target)) return empty('请检查空间、毫米尺寸和间距')
  const allowEdgeFill = options?.allowEdgeFill !== false
  const fillWalls = deskFillWalls(options?.strictOrientation)
  const bounds = canvasZoneBounds(zone)
  const allBlockers = [...blockers, ...fireClearanceBlockers(zone)]
  // Only the seat side owes the wall any clearance; panel sides may touch it.
  const spanX = bounds.maxX - bounds.minX, spanY = bounds.maxY - bounds.minY
  const motif: LayoutRect[] = []
  const add = (x: number, y: number, rotation = 0, mirrorX = false) => motif.push({ x, y, w, h: d, rotation, ...(mirrorX ? { mirrorX: true } : {}) })
  let cellW = w, cellH = d, gapX = 0, gapY = gap
  if (presetId === 'screen-t-face-to-face') {
    cellW = w * 2; gapX = gap; gapY = 0
    add(0, 0); add(w, 0, 0, true)
  } else if (presetId === 'screen-c-face-to-face') {
    cellW = w * 2; cellH = d * 2; gapX = gap
    add(0, 0); add(w, 0, 0, true); add(0, d, 180, true); add(w, d, 180)
  } else if (presetId === 'screen-cross-face-to-face') {
    cellW = w * 2; cellH = d * 2
    add(0, 0, 180, true); add(w, 0, 180); add(0, d); add(w, d, 0, true)
  } else if (presetId.endsWith('face-to-face')) {
    cellH = d * 2
    add(0, 0, 180, true); add(0, d)
  } else {
    // Same-direction row/F layouts can grow by one workstation at a time.
    add(0, 0)
  }
  const fit = (span: number, size: number, spacing: number) => Math.max(0, Math.floor((span + spacing + EPS) / (size + spacing)))
  // Only straight desk/screen glyphs draw the seat outside the footprint.
  const seatOverhang = workstationSeatOverhang(style)
  const seatCorner = workstationSeatCorner(style)
  const seatWall = seatWallClearance(spacing, seatOverhang)
  const candidates: OfficeLayoutPlan[] = []
  let oversized = false
  const orientationPasses: boolean[][] = options?.strictOrientation
    ? [[options.strictOrientation === 'vertical']]
    : options?.preferTurned !== undefined
      ? [[options.preferTurned], [!options.preferTurned]]
      : [[false, true]]
  for (const pass of orientationPasses) {
    if (candidates.length) break
    for (const turned of pass) {
      const width = turned ? spanY : spanX, height = turned ? spanX : spanY
      const nx = fit(width, cellW, gapX), nyRaw = fit(height, cellH, gapY)
      if (!nx || !nyRaw) continue
      // 同时评估预留双侧靠墙座席净空后的排数，避免按无净空多挤 1 排后两端整排被裁掉。
      const nySafe = fit(Math.max(0, height - 2 * seatWall), cellH, gapY)
      const nyCounts = presetId !== 'screen-t-face-to-face' && nySafe > 0 && nySafe !== nyRaw ? [nyRaw, nySafe] : [nyRaw]
      for (const ny of nyCounts) {
        if (nx * ny * motif.length > MAX_MODULES) { oversized = true; continue }
        const usedW = nx * cellW + (nx - 1) * gapX, usedH = ny * cellH + (ny - 1) * gapY
        // Compare centered and wall-aligned grids; concave rooms and retained furniture
        // may admit a different grid origin without changing the reference topology.
        const offsetsX = [...new Set([(width - usedW) / 2, 0, width - usedW])]
        const offsetsY = [...new Set([(height - usedH) / 2, 0, height - usedH])]
        for (const ox of offsetsX) for (const oy of offsetsY) {
          const slots: LayoutRect[] = []
          for (let row = 0; row < ny; row++) for (let col = 0; col < nx; col++) {
            if (target && slots.length >= target) continue
            const clusterId = `${OFFICE_ARRANGEMENT_RULE_VERSION}:${row}:${col}`
            const cell = motif.map(part => {
              const x = ox + col * (cellW + gapX) + part.x, y = oy + row * (cellH + gapY) + part.y
              return { ...part, clusterId,
                x: bounds.minX + (turned ? spanX - y - part.h : x),
                y: bounds.minY + (turned ? x : y),
                w: turned ? part.h : part.w, h: turned ? part.w : part.h,
                rotation: (part.rotation + (turned ? 90 : 0)) % 360,
              }
            })
            // The seat illustration must stay inside the room as well: desks whose
            // chair would cross a wall are dropped together with their cell.
            const valid = cell.every(slot => layoutRectInsideRing(seatSideRect(slot, seatWall, seatCorner), zone.polygon!)
              && !allBlockers.some(block => rectOverlapsBlocker(slot, block, spacing.aisleMm)))
            // A facing pair/T pair/C/cross cell is either kept whole or skipped whole.
            if (valid) slots.push(...cell)
          }
          if (slots.length) {
            if (allowEdgeFill) {
              // Second pass: fill the leftover wall strips with single modules.
              const fillBudget = Math.max(0, Math.min(target ? target - slots.length : MAX_MODULES, MAX_MODULES - slots.length))
              slots.push(...edgeFillSlots(zone, w, d, spacing, allBlockers, slots, fillBudget, seatOverhang, gap, seatCorner, fillWalls))
            }
            const mains = slots.filter(slot => !slot.fill)
            candidates.push({ slots, rows: new Set(mains.map(s => Math.round(s.y * 1000))).size, columns: new Set(mains.map(s => Math.round(s.x * 1000))).size, rotated: turned, problem: null, presetId, productStyleId: style })
          }
        }
      }
    }
  }
  if (!candidates.length && !oversized && allowEdgeFill) {
    // The intact motif fits nowhere; fall back to wall-side singles instead of
    // reporting a dead end, so tight rooms still get an editable starter layout.
    const fills = edgeFillSlots(zone, w, d, spacing, allBlockers, [], target || MAX_MODULES, seatOverhang, gap, seatCorner, fillWalls)
    if (fills.length) return { slots: fills, rows: new Set(fills.map(s => Math.round(s.y * 1000))).size, columns: new Set(fills.map(s => Math.round(s.x * 1000))).size, rotated: options?.strictOrientation === 'vertical', problem: null, presetId, productStyleId: style }
  }
  // On equal totals prefer the candidate whose main grid is more complete;
  // fills use leftovers, they never substitute for the reference grid.
  const mainCount = (plan: OfficeLayoutPlan) => plan.slots.filter(slot => !slot.fill).length
  candidates.sort((a, b) => {
    const score = (plan: OfficeLayoutPlan) => target ? Math.min(target, plan.slots.length) * 1000 - Math.max(0, plan.slots.length - target) : plan.slots.length
    return score(b) - score(a) || mainCount(b) - mainCount(a)
  })
  return candidates[0] || empty(oversized ? '预计模块超过 2000 件，请增大尺寸或缩小排版范围' : '当前空间、保留家具和预留区域无法容纳此排布单元，请调整尺寸或间距')
}
