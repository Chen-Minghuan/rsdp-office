import type { SpatialFacility, SpatialFacilityKind } from '~/types/spatial'
import type { OfficeObject, ZoneObject } from '~/types/office'
import { ringProblem, ringsOverlap, zoneRing } from './review'
import { FIRE_FACILITY_DEFAULT_CLEARANCE_MM, fireClearanceState, fireClearanceStatusText, isConfirmedFireClearance, type FireClearanceState } from './fireClearance'
export { FIRE_FACILITY_DEFAULT_CLEARANCE_MM, fireClearanceState, fireClearanceStatusText, isConfirmedFireClearance, type FireClearanceState }

/**
 * GEOM-018 设施/点位标注纯函数。
 *
 * 默认排版语义（不得升级为硬阻断）：
 * - POWER_OUTLET / DATA_OUTLET（点位型）：与电箱一致的小矩形占地标记（边长限 50–600mm，仅画布标记、
 *   不代表真实设备规格），提示接线/检修位置，不阻挡家具、不扣面积；旧版单点数据读取时迁移为同尺寸矩形；
 * - SKIRTING（线型，踢脚线）：靠墙安装提醒，不扣减室内面积；
 * - FIRE_FACILITY / ELECTRICAL_BOX（占用型）：占地为标注，操作净空 clearanceMm 必须来自人工标注，
 *   缺省只提示不阻断；需要实际禁放时应另建 NO_PLACEMENT 障碍。
 * 全部设施不扣净面积、不进入 zoneLayoutExclusions。
 * 坐标约定与障碍物一致：pointsMm 为世界毫米、Y 向上；画布坐标按 zone.reviewUnit 取反 Y。
 */

export const FIRE_FACILITY_ICON_SIZE_MM = { widthMm: 260, depthMm: 160 }
export const POINT_FACILITY_ICON_SIZE_MM = 180

export function facilityLabel(kind: SpatialFacilityKind, subKind?: 'floor' | 'wall'): string {
  if (kind === 'POWER_OUTLET') {
    if (subKind === 'wall') return '墙插'
    if (subKind === 'floor') return '地插'
  }
  return ({
    FIRE_FACILITY: '消防设备',
    ELECTRICAL_BOX: '强电弱电',
    SKIRTING: '踢脚线',
    POWER_OUTLET: '电源插座',
    DATA_OUTLET: '弱电',
    LIGHTING_POINT: '灯具点位',
    PLUMBING: '给水排水',
    ACCESS_PANEL: '检修口',
  } as const)[kind]
}

export function isFixedIconFacility(kind: SpatialFacilityKind): boolean {
  return kind === 'FIRE_FACILITY' || kind === 'POWER_OUTLET' || kind === 'LIGHTING_POINT' || kind === 'PLUMBING'
}

export function fixedFacilityRingMm(centerMm: { x: number; y: number }, kind: SpatialFacilityKind): Array<[number, number]> {
  const halfW = (kind === 'FIRE_FACILITY' ? FIRE_FACILITY_ICON_SIZE_MM.widthMm : POINT_FACILITY_ICON_SIZE_MM) / 2
  const halfD = (kind === 'FIRE_FACILITY' ? FIRE_FACILITY_ICON_SIZE_MM.depthMm : POINT_FACILITY_ICON_SIZE_MM) / 2
  return [
    [centerMm.x - halfW, centerMm.y - halfD],
    [centerMm.x + halfW, centerMm.y - halfD],
    [centerMm.x + halfW, centerMm.y + halfD],
    [centerMm.x - halfW, centerMm.y + halfD],
  ]
}

export function facilityShape(kind: SpatialFacilityKind): SpatialFacility['shape'] {
  if (kind === 'SKIRTING') return 'polyline'
  return 'polygon'
}

/** 电源/弱电判定：占地矩形渲染、等比缩放与边长限制只对这两类生效（固定图标电源插座除外）。 */
export function isOutletKind(kind: SpatialFacilityKind): boolean {
  return kind === 'POWER_OUTLET' || kind === 'DATA_OUTLET'
}

/** 矩形实际边长：相邻边向量长度，旋转后的斜矩形同样成立。 */
function rectEdgeLengthsMm(points: Array<[number, number]>): [number, number] | null {
  if (points.length !== 4) return null
  const width = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1])
  const depth = Math.hypot(points[2][0] - points[1][0], points[2][1] - points[1][1])
  return width > 1e-6 && depth > 1e-6 ? [width, depth] : null
}

/**
 * 电源/弱电角点等比缩放：锚定被拖角的对角，宽深同比例变化，两轴钳制在 50–600mm。
 * 输入/输出均为世界毫米（Y 向上）；非四顶点矩形返回 null。
 */
export function scaleOutletRectMm(pointsMm: Array<[number, number]>, vertexIndex: number, targetMm: [number, number]): Array<[number, number]> | null {
  if (pointsMm.length !== 4 || vertexIndex < 0 || vertexIndex > 3) return null
  const anchorIndex = (vertexIndex + 2) % 4
  const anchor = pointsMm[anchorIndex]
  const start = pointsMm[vertexIndex]
  // 钳制按锚点引出的两条邻边实际长度（rotateZone 后设施为斜矩形，对角线轴分量会退化，PR #41 评审）。
  const edgeA = Math.hypot(pointsMm[(anchorIndex + 1) % 4][0] - anchor[0], pointsMm[(anchorIndex + 1) % 4][1] - anchor[1])
  const edgeB = Math.hypot(pointsMm[(anchorIndex + 3) % 4][0] - anchor[0], pointsMm[(anchorIndex + 3) % 4][1] - anchor[1])
  if (edgeA < 1e-6 || edgeB < 1e-6) return null
  const scale = Math.hypot(targetMm[0] - anchor[0], targetMm[1] - anchor[1]) / Math.hypot(start[0] - anchor[0], start[1] - anchor[1])
  const minScale = FACILITY_POINT_MARKER_MIN_MM / Math.min(edgeA, edgeB)
  const maxScale = FACILITY_POINT_MARKER_MAX_MM / Math.max(edgeA, edgeB)
  const clamped = Math.min(Math.max(scale, minScale), maxScale)
  return pointsMm.map(([x, y]): [number, number] => [anchor[0] + (x - anchor[0]) * clamped, anchor[1] + (y - anchor[1]) * clamped])
}

/** 4 顶点矩形设施角点缩放：锚定对角点，沿两条局部邻边独立调整宽深（保持矩形不变形）。 */
export function resizeFacilityRectMm(
  pointsMm: Array<[number, number]>,
  vertexIndex: number,
  targetMm: [number, number],
  minEdgeMm = 50,
): Array<[number, number]> | null {
  if (pointsMm.length !== 4 || vertexIndex < 0 || vertexIndex > 3) return null
  const anchorIndex = (vertexIndex + 2) % 4
  const nextIndex = (anchorIndex + 1) % 4
  const prevIndex = (anchorIndex + 3) % 4
  const anchor = pointsMm[anchorIndex]!
  const u: [number, number] = [pointsMm[nextIndex]![0] - anchor[0], pointsMm[nextIndex]![1] - anchor[1]]
  const v: [number, number] = [pointsMm[prevIndex]![0] - anchor[0], pointsMm[prevIndex]![1] - anchor[1]]
  const uLen = Math.hypot(u[0], u[1])
  const vLen = Math.hypot(v[0], v[1])
  if (uLen < 1e-6 || vLen < 1e-6) return null
  const ux = u[0] / uLen, uy = u[1] / uLen
  const vx = v[0] / vLen, vy = v[1] / vLen
  const dx = targetMm[0] - anchor[0], dy = targetMm[1] - anchor[1]
  const nextW = Math.max(minEdgeMm, dx * ux + dy * uy)
  const nextD = Math.max(minEdgeMm, dx * vx + dy * vy)
  const nextPoints = pointsMm.map(([x, y]): [number, number] => [x, y])
  nextPoints[nextIndex] = [anchor[0] + ux * nextW, anchor[1] + uy * nextW]
  nextPoints[prevIndex] = [anchor[0] + vx * nextD, anchor[1] + vy * nextD]
  nextPoints[vertexIndex] = [anchor[0] + ux * nextW + vx * nextD, anchor[1] + uy * nextW + vy * nextD]
  return nextPoints
}

/** 电源/弱电占地标记的默认边长（毫米，仅画布标记，不代表实际设备尺寸）；也用于旧单点数据迁移。 */
export const FACILITY_POINT_MARKER_MM = 150
/** 电源/弱电占地标记边长允许范围，不代表真实设备规格。 */
export const FACILITY_POINT_MARKER_MIN_MM = 50
export const FACILITY_POINT_MARKER_MAX_MM = 600

function validPointMarkerSize(size: SpatialFacility['sizeMm']): boolean {
  return !!size && [size.widthMm, size.depthMm].every(value => Number.isFinite(value) && value >= FACILITY_POINT_MARKER_MIN_MM && value <= FACILITY_POINT_MARKER_MAX_MM)
}

export function facilitiesForZone(zone: ZoneObject): SpatialFacility[] {
  return (zone.facilities || []).filter(facility => facility && facility.spaceId === zone.id)
}

/** 与 obstacleRing 同一换算：WORLD_MM（Y 向上）→ 画布坐标（毫米场景 Y 向下）。 */
export function facilityCanvasPoints(zone: ZoneObject, facility: SpatialFacility): Array<[number, number]> {
  const factor = zone.reviewUnit === 'mm' ? -1 : 1
  return (facility.pointsMm || []).map(([x, y]): [number, number] => [x, y * factor])
}

/**
 * 占地环（画布坐标）：polygon 用自身轮廓；point 用中心 + sizeMm（缺省渲染标记尺寸）的矩形；
 * polyline 没有占地概念返回 null。占地仅用于渲染与提示，不参与面积扣减与硬校验。
 */
export function facilityFootprintRing(zone: ZoneObject, facility: SpatialFacility): Array<[number, number]> | null {
  const points = facilityCanvasPoints(zone, facility)
  if (facility.shape === 'polyline' || !points.length) return null
  if (facility.shape === 'polygon') return points.length >= 3 ? points : null
  const [cx, cy] = points[0]
  const halfW = (facility.sizeMm?.widthMm || FACILITY_POINT_MARKER_MM) / 2
  const halfD = (facility.sizeMm?.depthMm || FACILITY_POINT_MARKER_MM) / 2
  return [[cx - halfW, cy - halfD], [cx + halfW, cy - halfD], [cx + halfW, cy + halfD], [cx - halfW, cy + halfD]]
}

/**
 * 操作净空环（画布坐标）：消防设备缺省使用 300mm 提示范围，其余占用型仅在人工标注 clearanceMm > 0 时存在。
 */
export function facilityClearanceRing(zone: ZoneObject, facility: SpatialFacility): Array<[number, number]> | null {
  const clearance = Number.isFinite(facility.clearanceMm) && facility.clearanceMm! > 0
    ? facility.clearanceMm!
    : facility.kind === 'FIRE_FACILITY' ? FIRE_FACILITY_DEFAULT_CLEARANCE_MM : 0
  if (facility.shape !== 'polygon' || clearance <= 0) return null
  const footprint = facilityFootprintRing(zone, facility)
  if (!footprint) return null
  const xs = footprint.map(point => point[0]), ys = footprint.map(point => point[1])
  const minX = Math.min(...xs) - clearance, maxX = Math.max(...xs) + clearance
  const minY = Math.min(...ys) - clearance, maxY = Math.max(...ys) + clearance
  return [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
}

export interface WallGuideLine {
  x1: number
  y1: number
  x2: number
  y2: number
  distanceMm: number
}

/** 任意画布点到最近水平墙面与垂直墙面的两条正交净距辅助线，并在斜墙/缺墙时给出可解释说明。 */
export function pointWallGuides(
  zone: ZoneObject,
  cx: number,
  cy: number,
): { guides: WallGuideLine[]; note?: string } {
  const space = zoneRing(zone)
  if (space.length < 3) return { guides: [], note: '当前空间缺少有效墙面轮廓' }
  let leftHit: { coord: number; slanted: boolean } | null = null
  let rightHit: { coord: number; slanted: boolean } | null = null
  let topHit: { coord: number; slanted: boolean } | null = null
  let bottomHit: { coord: number; slanted: boolean } | null = null
  for (let i = 0; i < space.length; i++) {
    const [x1, y1] = space[i]!, [x2, y2] = space[(i + 1) % space.length]!
    const isHorizontal = Math.abs(y2 - y1) <= 1e-2
    const isVertical = Math.abs(x2 - x1) <= 1e-2
    const slanted = !isHorizontal && !isVertical
    if ((y1 <= cy && y2 >= cy) || (y2 <= cy && y1 >= cy)) {
      if (Math.abs(y2 - y1) > 1e-6) {
        const ix = x1 + ((cy - y1) / (y2 - y1)) * (x2 - x1)
        if (ix <= cx && (!leftHit || ix > leftHit.coord)) leftHit = { coord: ix, slanted }
        if (ix >= cx && (!rightHit || ix < rightHit.coord)) rightHit = { coord: ix, slanted }
      }
    }
    if ((x1 <= cx && x2 >= cx) || (x2 <= cx && x1 >= cx)) {
      if (Math.abs(x2 - x1) > 1e-6) {
        const iy = y1 + ((cx - x1) / (x2 - x1)) * (y2 - y1)
        if (iy <= cy && (!topHit || iy > topHit.coord)) topHit = { coord: iy, slanted }
        if (iy >= cy && (!bottomHit || iy < bottomHit.coord)) bottomHit = { coord: iy, slanted }
      }
    }
  }
  const guides: WallGuideLine[] = []
  let hitSlanted = false
  const hTarget = leftHit && rightHit
    ? (cx - leftHit.coord <= rightHit.coord - cx ? leftHit : rightHit)
    : leftHit ?? rightHit
  if (hTarget) {
    if (hTarget.slanted) hitSlanted = true
    guides.push({ x1: cx, y1: cy, x2: hTarget.coord, y2: cy, distanceMm: Math.round(Math.abs(cx - hTarget.coord)) })
  }
  const vTarget = topHit && bottomHit
    ? (cy - topHit.coord <= bottomHit.coord - cy ? topHit : bottomHit)
    : topHit ?? bottomHit
  if (vTarget) {
    if (vTarget.slanted) hitSlanted = true
    guides.push({ x1: cx, y1: cy, x2: cx, y2: vTarget.coord, distanceMm: Math.round(Math.abs(cy - vTarget.coord)) })
  }
  if (!guides.length) return { guides, note: '当前位置无有效正交参照墙面' }
  if (guides.length === 1 || hitSlanted) return { guides, note: '附近包含斜墙或缺少正交墙面，仅显示可用方向净距' }
  return { guides }
}

/** 电源插座（及点位）到最近水平墙面与垂直墙面的两条正交净距辅助线及说明（画布坐标）。 */
export function facilityWallGuideInfo(zone: ZoneObject, facility: SpatialFacility): { guides: WallGuideLine[]; note?: string } {
  const ring = facilityFootprintRing(zone, facility)
  if (!ring?.length) return { guides: [] }
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1])
  return pointWallGuides(zone, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)
}

/** 电源插座（及点位）到最近水平墙面与垂直墙面的两条正交净距辅助线（画布坐标）。 */
export function facilityWallGuides(zone: ZoneObject, facility: SpatialFacility): WallGuideLine[] {
  return facilityWallGuideInfo(zone, facility).guides
}

/** 墙插吸附：将画布点投影到最近的空间墙边上。 */
export function snapPointToNearestZoneWall(zone: ZoneObject, pointCanvas: { x: number; y: number }): { x: number; y: number } {
  const space = zoneRing(zone)
  if (space.length < 2) return pointCanvas
  let best = pointCanvas
  let bestDist = Infinity
  for (let i = 0; i < space.length; i++) {
    const [ax, ay] = space[i]!, [bx, by] = space[(i + 1) % space.length]!
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy
    if (len2 < 1e-6) continue
    const t = Math.max(0, Math.min(1, ((pointCanvas.x - ax) * dx + (pointCanvas.y - ay) * dy) / len2))
    const px = ax + t * dx, py = ay + t * dy
    const dist = Math.hypot(pointCanvas.x - px, pointCanvas.y - py)
    if (dist < bestDist) {
      bestDist = dist
      best = { x: px, y: py }
    }
  }
  return best
}

/** 点位提示环：电源/弱电附近需要预留接线时的提示范围（取占地环，仅提示用）。 */
export function facilityNoticeRing(zone: ZoneObject, facility: SpatialFacility): Array<[number, number]> | null {
  return facilityClearanceRing(zone, facility) || facilityFootprintRing(zone, facility)
}

/** 设施校验：点位/线型/占用型分别核验点数与有限坐标；polygon 过 ringProblem；整体须与空间轮廓相交。 */
export function facilityProblem(zone: ZoneObject, facility: SpatialFacility): string | null {
  const label = facilityLabel(facility.kind)
  const points = facilityCanvasPoints(zone, facility)
  if (points.some(point => point.length !== 2 || point.some(value => !Number.isFinite(value)))) return label + '包含无效坐标'
  if (facility.shape === 'point' && points.length !== 1) return label + '需要恰好一个点位'
  if (facility.shape === 'point' && facility.sizeMm && !validPointMarkerSize(facility.sizeMm)) return `${label}宽度和深度需在 ${FACILITY_POINT_MARKER_MIN_MM}–${FACILITY_POINT_MARKER_MAX_MM} mm 之间`
  if (facility.shape === 'polyline' && points.length < 2) return label + '至少需要两个点'
  if (facility.shape === 'polygon') {
    if (points.length < 3) return label + '至少需要三个顶点'
    const problem = ringProblem(points)
    if (problem) return label + problem
    if (isOutletKind(facility.kind)) {
      // 按矩形实际边长校验：rotateZone 后设施随轮廓倾斜，轴对齐包围盒会把 500×500 误判为 707（PR #41 评审）。
      const edges = rectEdgeLengthsMm(points)
      if (edges && edges.some(value => value < FACILITY_POINT_MARKER_MIN_MM || value > FACILITY_POINT_MARKER_MAX_MM)) return `${label}占地边长需在 ${FACILITY_POINT_MARKER_MIN_MM}–${FACILITY_POINT_MARKER_MAX_MM} mm 之间`
    }
  }
  const space = zoneRing(zone)
  if (space.length < 3) return null
  if (facility.shape === 'polygon') {
    if (!ringsOverlap(space, points)) return label + '未与所属空间相交，请调整'
  } else {
    const bounds = space.reduce((acc, point) => ({ minX: Math.min(acc.minX, point[0]), minY: Math.min(acc.minY, point[1]), maxX: Math.max(acc.maxX, point[0]), maxY: Math.max(acc.maxY, point[1]) }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
    for (const [x, y] of points) {
      if (x < bounds.minX - 1 || x > bounds.maxX + 1 || y < bounds.minY - 1 || y > bounds.maxY + 1) return label + '不在所属空间范围内，请调整'
    }
  }
  return null
}

export interface FacilityLayoutHint {
  facilityId: string
  kind: SpatialFacilityKind
  targetId: string
  message: string
}

/**
 * 排版提示（全部提示级，不阻断）：
 * - 占用型：家具压占占地或人工标注的操作净空 → 提示现场复核；
 * - 点位型：家具压住点位 → 提示接线/检修位置被遮挡；
 * - 线型（踢脚线）：不参与逐件提示（靠墙安装的全局提醒由 UI 文案承担）。
 */
export function facilityLayoutHints(zone: ZoneObject, targets: Array<{ id: string; label?: string; ring: Array<[number, number]>; role?: 'primary' | 'seat'; movable?: boolean }>): FacilityLayoutHint[] {
  const hints: FacilityLayoutHint[] = []
  for (const facility of facilitiesForZone(zone)) {
    if (facility.visible === false) continue
    const label = facility.name || facilityLabel(facility.kind)
    const notice = facility.shape === 'point' ? facilityFootprintRing(zone, facility) : facilityNoticeRing(zone, facility)
    if (!notice) continue
    for (const target of targets) {
      if (target.ring.length < 3 || !ringsOverlap(notice, target.ring)) continue
      if (facility.kind === 'FIRE_FACILITY' && (target.role === 'seat' || target.movable)) continue
      const name = target.label || target.id
      if (facility.kind === 'FIRE_FACILITY') {
        const state = fireClearanceState(facility)
        if (state === 'confirmed') {
          hints.push({ facilityId: facility.facilityId, kind: facility.kind, targetId: target.id, message: `家具「${name}」进入${label}的已确认消防净空 ${Math.round(facility.clearanceMm!)}mm 禁放范围，大型不便移动家具不可摆放，请调整` })
        } else if (state === 'legacy-hint') {
          hints.push({ facilityId: facility.facilityId, kind: facility.kind, targetId: target.id, message: `家具「${name}」进入${label}的历史提示型净空 ${Math.round(facility.clearanceMm!)}mm 范围（未确认，仅提示，不阻断）` })
        } else {
          hints.push({ facilityId: facility.facilityId, kind: facility.kind, targetId: target.id, message: `家具「${name}」靠近${label}，未设置可信净空尺寸（默认参考范围 ${FIRE_FACILITY_DEFAULT_CLEARANCE_MM}mm，仅提示，不阻断）` })
        }
      } else if (facility.shape === 'point' || isOutletKind(facility.kind)) {
        hints.push({ facilityId: facility.facilityId, kind: facility.kind, targetId: target.id, message: `家具「${name}」压住了${label}，接线或检修位置被遮挡，请现场复核` })
      } else {
        const clearance = Number.isFinite(facility.clearanceMm) && facility.clearanceMm! > 0 ? `（含人工标注操作净空 ${Math.round(facility.clearanceMm!)}mm）` : '（未标注操作净空，仅提示）'
        hints.push({ facilityId: facility.facilityId, kind: facility.kind, targetId: target.id, message: `家具「${name}」压占${label}范围${clearance}，请现场复核或调整` })
      }
    }
  }
  return hints
}

/**
 * 画布读取流程迁移（PR #41 评审）：旧版单点电源/弱电 → 同尺寸矩形，迁移逻辑复用 sanitizeFacilities。
 * 返回标注格式发生转换的空间 id。转换不会改变排版确认条件。
 */
export function migrateLegacyPointOutlets(objects: OfficeObject[]): string[] {
  const migrated: string[] = []
  for (const object of objects) {
    if (object.kind !== 'zone' || !object.facilities?.length) continue
    const hasLegacy = object.facilities.some(facility =>
      (facility.kind === 'POWER_OUTLET' || facility.kind === 'DATA_OUTLET') && (facility.shape === 'point' || facility.pointsMm?.length === 1))
    if (!hasLegacy) continue
    object.facilities = sanitizeFacilities(object.id, object.facilities)
    migrated.push(object.id)
  }
  return migrated
}

/** 旧画布兼容：原始 JSON → 合法设施数组；缺失按空数组，畸形项跳过。 */
export function sanitizeFacilities(spaceId: string, raw: unknown): SpatialFacility[] {
  if (!Array.isArray(raw)) return []
  const facilities: SpatialFacility[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as Record<string, unknown>
    const facilityId = typeof candidate.facilityId === 'string' && candidate.facilityId ? candidate.facilityId : null
    const kind = typeof candidate.kind === 'string' && ['FIRE_FACILITY', 'ELECTRICAL_BOX', 'SKIRTING', 'POWER_OUTLET', 'DATA_OUTLET', 'LIGHTING_POINT', 'PLUMBING', 'ACCESS_PANEL'].includes(candidate.kind) ? candidate.kind as SpatialFacilityKind : null
    const points = Array.isArray(candidate.pointsMm)
      ? (candidate.pointsMm as unknown[]).filter((point): point is [number, number] => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))
      : []
    if (!facilityId || !kind || seen.has(facilityId)) continue
    const shape = facilityShape(kind)
    const sizeRaw = candidate.sizeMm as { widthMm?: unknown; depthMm?: unknown } | undefined
    const legacySize = sizeRaw && validPointMarkerSize({ widthMm: sizeRaw.widthMm as number, depthMm: sizeRaw.depthMm as number }) ? { widthMm: sizeRaw.widthMm as number, depthMm: sizeRaw.depthMm as number } : null
    // 旧版电源/弱电为单点标记：迁移为以点为中心的小矩形占地，沿用当时合法标记尺寸，超范围回退默认。
    let ring = points
    if (isOutletKind(kind) && ring.length === 1) {
      const [cx, cy] = ring[0]
      const halfW = (legacySize?.widthMm ?? FACILITY_POINT_MARKER_MM) / 2
      const halfD = (legacySize?.depthMm ?? FACILITY_POINT_MARKER_MM) / 2
      ring = [[cx - halfW, cy - halfD], [cx + halfW, cy - halfD], [cx + halfW, cy + halfD], [cx - halfW, cy + halfD]]
    }
    if ((shape === 'point' && ring.length !== 1) || (shape === 'polyline' && ring.length < 2) || (shape === 'polygon' && ring.length < 3)) continue
    const clearanceRaw = candidate.clearanceMm
    const clearanceMm = Number.isFinite(clearanceRaw) && (clearanceRaw as number) > 0 ? clearanceRaw as number : undefined
    const clearanceConfirmed = kind === 'FIRE_FACILITY' && candidate.clearanceConfirmed === true && clearanceMm !== undefined ? true : undefined
    seen.add(facilityId)
    facilities.push({
      facilityId,
      kind,
      subKind: candidate.subKind === 'floor' || candidate.subKind === 'wall' ? candidate.subKind : undefined,
      spaceId,
      shape,
      pointsMm: ring,
      name: typeof candidate.name === 'string' && candidate.name ? candidate.name : undefined,
      sizeMm: shape === 'point' && legacySize ? legacySize : undefined,
      rotationDeg: Number.isFinite(candidate.rotationDeg) ? candidate.rotationDeg as number : undefined,
      clearanceMm,
      clearanceConfirmed,
      visible: candidate.visible !== false,
      source: candidate.source === 'CAD_GEOMETRY' || candidate.source === 'AI_VISION' ? candidate.source : 'MANUAL',
      note: typeof candidate.note === 'string' && candidate.note ? candidate.note : undefined,
    })
  }
  return facilities
}
