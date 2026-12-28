import type { DrawingCalibration, ProjectFile, ZoneObject } from '~/types/office'
import { drawingMatchesPlan } from '~/utils/drawingContext'
import type { FloorPlanAnalysisResponse, FloorPlanDrawingBounds } from '~/types/floorPlan'
import type { SpatialGeometry, SpatialSceneSnapshot } from '~/types/spatial'
import { inferRectangleFrame, polygonArea, polygonBounds, ringArea } from '~/utils/spatial/geometry'
import { obstacleRing } from './obstacles'
import { zoneDisplayCategory } from './spaceCategories'

export function zoneRing(zone: ZoneObject): Array<[number, number]> {
  return zone.polygon?.length ? zone.polygon : []
}

export function geometryForZone(zone: ZoneObject): SpatialGeometry {
  return {
    type: 'POLYGON',
    coordinateSystem: zone.reviewUnit === 'mm' ? 'WORLD_MM' : 'SOURCE_PAGE',
    outer: zoneRing(zone).map(([x, y]) => [x, zone.reviewUnit === 'mm' ? -y : y]),
    outerVertexIds: zoneRing(zone).map((_, index) => zone.id + '-V-' + index),
    holes: [], holeVertexIds: [],
  }
}

export function zoneMeasurements(zone: ZoneObject) {
  const geometry = geometryForZone(zone)
  const bounds = polygonBounds(geometry)
  const frame = inferRectangleFrame(geometry)
  const point = (id: string) => geometry.outer[geometry.outerVertexIds.indexOf(id)]
  const distance = (a: string, b: string) => {
    const p = point(a), q = point(b)
    return Math.hypot(q[0] - p[0], q[1] - p[1])
  }
  const boundaryArea = zone.reviewUnit === 'mm' ? polygonArea(geometry) / 1_000_000 : null
  const obstacleArea = boundaryArea === null ? 0 : (zone.obstacles || []).filter(obstacle => obstacle.excludesFloorArea).reduce((sum, obstacle) => sum + ringIntersectionArea(zoneRing(zone), obstacleRing(zone, obstacle)) / 1_000_000, 0)
  return {
    bounds, frame,
    width: frame ? distance(frame.cornerVertexIds.u0v0, frame.cornerVertexIds.u1v0) : bounds ? bounds.maxX - bounds.minX : null,
    depth: frame ? distance(frame.cornerVertexIds.u0v0, frame.cornerVertexIds.u0v1) : bounds ? bounds.maxY - bounds.minY : null,
    area: boundaryArea === null ? null : Math.max(0, boundaryArea - obstacleArea),
    boundaryArea,
  }
}

export function validBounds(bounds?: FloorPlanDrawingBounds | null): bounds is FloorPlanDrawingBounds {
  return !!bounds && Object.values(bounds).every(Number.isFinite) && bounds.maxX > bounds.minX && bounds.maxY > bounds.minY
}

function cross(a: number[], b: number[], c: number[]) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

export function ringProblem(ring: Array<[number, number]>): string | null {
  if (ring.length < 3) return '缺少可核对轮廓，请重新识别或人工补充'
  if (ring.some(point => point.length !== 2 || point.some(value => !Number.isFinite(value)))) return '轮廓包含无效坐标'
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length]
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) return '轮廓存在重复顶点或退化边'
    for (let j = i + 2; j < ring.length; j++) {
      if (i === 0 && j === ring.length - 1) continue
      const c = ring[j], d = ring[(j + 1) % ring.length]
      const on = (p: number[], q: number[], r: number[]) => Math.abs(cross(p, q, r)) < 1e-7 && r[0] >= Math.min(p[0], q[0]) - 1e-7 && r[0] <= Math.max(p[0], q[0]) + 1e-7 && r[1] >= Math.min(p[1], q[1]) - 1e-7 && r[1] <= Math.max(p[1], q[1]) + 1e-7
      if ((cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) || on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)) return '轮廓存在自交，请修正顶点'
    }
  }
  return Math.abs(ringArea(ring)) > 1 ? null : '轮廓面积过小'
}

/** Scan horizontal bands bounded by vertices and proper edge crossings. Shared edges have zero overlap. */
export function ringsOverlap(a: Array<[number, number]>, b: Array<[number, number]>): boolean {
  if (a.length < 3 || b.length < 3) return false
  const heights = [...a, ...b].map(p => p[1])
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    const p = a[i], q = a[(i + 1) % a.length], r = b[j], s = b[(j + 1) % b.length]
    const dx = q[0] - p[0], dy = q[1] - p[1], ex = s[0] - r[0], ey = s[1] - r[1]
    const det = dx * ey - dy * ex
    if (Math.abs(det) < 1e-9) continue
    const t = ((r[0] - p[0]) * ey - (r[1] - p[1]) * ex) / det
    const u = ((r[0] - p[0]) * dy - (r[1] - p[1]) * dx) / det
    if (t > 0 && t < 1 && u > 0 && u < 1) heights.push(p[1] + t * dy)
  }
  heights.sort((x, y) => x - y)
  const intervals = (ring: Array<[number, number]>, y: number) => {
    const xs: number[] = []
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]
      if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]))
    })
    return xs.sort((x, y) => x - y)
  }
  for (let i = 0; i < heights.length - 1; i++) {
    if (heights[i + 1] - heights[i] < 1e-6) continue
    const y = (heights[i] + heights[i + 1]) / 2
    const xs = intervals(a, y), ys = intervals(b, y)
    for (let j = 0; j < xs.length - 1; j += 2) for (let k = 0; k < ys.length - 1; k += 2) {
      if (Math.min(xs[j + 1], ys[k + 1]) - Math.max(xs[j], ys[k]) > 0.01) return true
    }
  }
  return false
}

export function ringIntersectionArea(a: Array<[number, number]>, b: Array<[number, number]>): number {
  if (a.length < 3 || b.length < 3) return 0
  const heights = [...a, ...b].map(point => point[1])
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    const p = a[i], q = a[(i + 1) % a.length], r = b[j], s = b[(j + 1) % b.length]
    const dx = q[0] - p[0], dy = q[1] - p[1], ex = s[0] - r[0], ey = s[1] - r[1]
    const det = dx * ey - dy * ex
    if (Math.abs(det) < 1e-9) continue
    const t = ((r[0] - p[0]) * ey - (r[1] - p[1]) * ex) / det
    const u = ((r[0] - p[0]) * dy - (r[1] - p[1]) * dx) / det
    if (t > 0 && t < 1 && u > 0 && u < 1) heights.push(p[1] + t * dy)
  }
  heights.sort((x, y) => x - y)
  const intervals = (ring: Array<[number, number]>, y: number) => {
    const xs: number[] = []
    ring.forEach((point, index) => {
      const next = ring[(index + 1) % ring.length]
      if ((point[1] > y) !== (next[1] > y)) xs.push(point[0] + (y - point[1]) * (next[0] - point[0]) / (next[1] - point[1]))
    })
    return xs.sort((x, y) => x - y)
  }
  const overlapWidth = (y: number) => {
    const xs = intervals(a, y), ys = intervals(b, y)
    let width = 0
    for (let i = 0; i < xs.length - 1; i += 2) for (let j = 0; j < ys.length - 1; j += 2) width += Math.max(0, Math.min(xs[i + 1], ys[j + 1]) - Math.max(xs[i], ys[j]))
    return width
  }
  let area = 0
  for (let i = 0; i < heights.length - 1; i++) {
    const low = heights[i], high = heights[i + 1], span = high - low
    if (span < 1e-6) continue
    const epsilon = span / 1000
    area += (overlapWidth(low + epsilon) + overlapWidth(high - epsilon)) * span / 2
  }
  return area
}

/** 贴墙端点容差，单位 mm，用于吸收墙线投影产生的浮点误差。 */
const DOOR_WALL_TOLERANCE_MM = 0.001

function pointOnWall(point: [number, number], start: [number, number], end: [number, number]) {
  const dx = end[0] - start[0], dy = end[1] - start[1]
  const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(point[0] - start[0] - t * dx, point[1] - start[1] - t * dy) <= DOOR_WALL_TOLERANCE_MM
}

/** 兼容有室内占地的旧门洞；纯外开扇形需要一条径向边连续贴附同一墙段。 */
function doorClearanceAttached(space: Array<[number, number]>, ring: Array<[number, number]>) {
  if (ringsOverlap(space, ring)) return true
  const hinge = ring[0]!, first = ring[1]!, last = ring.at(-1)!
  return space.some((start, index) => {
    const end = space[(index + 1) % space.length]!
    return pointOnWall(hinge, start, end) && (pointOnWall(first, start, end) || pointOnWall(last, start, end))
  })
}

/** Per-space geometry, obstacle, or cross-zone overlap errors (independent of global scale calibration). */
export function zoneGeometryProblem(zone: ZoneObject, zones?: ZoneObject[]): string | null {
  const problem = ringProblem(zoneRing(zone))
  if (problem) return problem
  if (zone.reviewUnit !== 'mm') return null
  for (const obstacle of zone.obstacles || []) {
    if (!['COLUMN', 'SHAFT', 'NO_PLACEMENT', 'DOOR_OPENING', 'DOOR_CLEARANCE', 'DOUBLE_DOOR', 'SLIDING_DOOR', 'WINDOW', 'OTHER'].includes(obstacle.kind)) return '建筑约束类型无效'
    if (obstacle.spaceId !== zone.id || obstacle.geometry?.coordinateSystem !== 'WORLD_MM') return '建筑约束归属或坐标无效'
    const ring = obstacleRing(zone, obstacle)
    if (ringProblem(ring)) return '柱或禁放区轮廓无效'
    const attached = (obstacle.kind === 'DOOR_CLEARANCE' || obstacle.kind === 'DOUBLE_DOOR' || obstacle.kind === 'SLIDING_DOOR') ? doorClearanceAttached(zoneRing(zone), ring) : ringsOverlap(zoneRing(zone), ring)
    if (!attached) return obstacle.kind === 'DOOR_CLEARANCE' ? '门洞净空未贴附所属空间墙线，请调整' : obstacle.kind === 'DOUBLE_DOOR' ? '双开门未贴附所属空间墙线，请调整' : obstacle.kind === 'SLIDING_DOOR' ? '推拉门未贴附所属空间墙线，请调整' : '柱或禁放区未与所属空间相交，请调整'
  }
  const solid = (zone.obstacles || []).filter(obstacle => obstacle.excludesFloorArea)
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) if (ringsOverlap(obstacleRing(zone, solid[i]), obstacleRing(zone, solid[j]))) return '实体障碍占地重叠，请合并或调整'
  if (zones?.length) {
    const other = zones.find(candidate => candidate.id !== zone.id && crossZoneOverlapBeyondTolerance(zone, candidate))
    if (other) return '与「' + other.name + '」边界重叠，请复核'
  }
  return null
}

/** Only conditions that prevent reliable physical layout calculations. */
export function zoneLayoutProblem(zone: ZoneObject, zones?: ZoneObject[]): string | null {
  const problem = zoneGeometryProblem(zone, zones)
  if (problem) return problem
  if (zone.reviewUnit !== 'mm') return '图纸比例待校准'
  return null
}

/**
 * 跨空间重叠容差：图纸相邻空间（会议室与隔壁办公室、开放区与前台等）常因识别精度/取整/墙厚产生细小重叠带。
 * 当重叠面积 ≤ max(MIN_MM2, 较小空间面积 × RATIO) 时视为可接受接触，不阻断复核签发。
 * 后端 OfficeCanvasReviewPolicy 使用相同常量与判定。
 */
export const CROSS_ZONE_OVERLAP_TOLERANCE_RATIO = 0.01
export const CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2 = 0.01
export const CROSS_ZONE_OVERLAP_EPSILON_MM2 = 1e-6

function crossZoneOverlapBeyondTolerance(zone: ZoneObject, other: ZoneObject): boolean {
  if (zone.reviewUnit !== 'mm' || other.reviewUnit !== 'mm') return false
  const a = zoneRing(zone), b = zoneRing(other)
  if (a.length < 3 || b.length < 3) return false
  // 平移到共同局部原点，避免大坐标损失面积精度。
  const [originX, originY] = a[0]!
  const local = (ring: Array<[number, number]>) => ring.map(([x, y]): [number, number] => [x - originX, y - originY])
  const intersection = ringIntersectionArea(local(a), local(b))
  if (intersection <= CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2) return false
  const areaA = Math.abs(ringArea(a))
  const areaB = Math.abs(ringArea(b))
  const minArea = Math.min(areaA, areaB)
  const threshold = Math.max(CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2, minArea * CROSS_ZONE_OVERLAP_TOLERANCE_RATIO)
  return intersection > threshold + CROSS_ZONE_OVERLAP_EPSILON_MM2
}

/** 返回与指定空间存在超容差重叠的其他空间名称列表（仅用于提示，不阻断进入房间或家具摆放）。 */
export function zoneOverlapNames(zone: ZoneObject, zones: ZoneObject[]): string[] {
  if (!zones?.length || zone.reviewUnit !== 'mm') return []
  return zones
    .filter(candidate => candidate.id !== zone.id && crossZoneOverlapBeyondTolerance(zone, candidate))
    .map(candidate => candidate.name || candidate.id)
}

/** 与 zoneLayoutProblem(zone, zones) 等价；保留独立导出以兼容历史调用方。 */
export function zoneProblem(zone: ZoneObject, zones: ZoneObject[]): string | null {
  return zoneLayoutProblem(zone, zones)
}

export function zoneReviewMessage(zone: ZoneObject, zones: ZoneObject[]): string | null {
  return zoneProblem(zone, zones) || (zone.contourCorrection ? '已沿用同一底图的人工修正轮廓，可对照原图继续调整' : null) || (zone.geometrySource === 'ai_vision' && !zone.confirmed
    ? '图像识别轮廓建议对照原图复核；发现不符可直接修改，不影响继续排版' : null)
}

/** 当前楼层 ID 来自 Nuxt 自动注入的 workspace store；纯函数单测环境没有该注入，回退占位符，不阻断几何场景构建。 */
function workspaceFloorId(): string {
  try {
    return typeof useWorkspaceStore === 'function' ? useWorkspaceStore().currentFloorId ?? 'LOCAL-FLOOR' : 'LOCAL-FLOOR'
  } catch {
    return 'LOCAL-FLOOR'
  }
}

export function planScaleMm(plan: FloorPlanAnalysisResponse | null | undefined) {
  const unit = plan?.unitResolution as { canonicalUnit?: string; confirmed?: boolean; mmPerUnit?: number } | null | undefined
  if (unit?.canonicalUnit !== 'mm' || unit.confirmed !== true) return null
  const scale = unit.mmPerUnit ?? 1
  return Number.isFinite(scale) && scale > 0 ? scale : null
}

export function drawingCalibrationFor(file: ProjectFile | null | undefined): DrawingCalibration | null {
  const record = file?.reviewCalibration
  if (!record || record.version !== 1 || !file?.drawingId || record.drawingId !== file.drawingId
    || !Number.isFinite(record.mmPerSourceUnit) || record.mmPerSourceUnit <= 0) return null
  return record
}

export interface ReviewDrawingBasis {
  /** 是否有真实比例；为 false 时坐标只能按底图像素保存。 */
  calibrated: boolean
  /** 从源坐标到毫米的比例；未校准时为 1，仅用于保持坐标数值不变。 */
  mmPerSourceUnit: number
  /** 来源只用于说明比例来自哪里，调用方不应再用来源分支决定保存单位。 */
  source: 'blank' | 'calibration' | 'plan' | 'pixel'
}

export interface ZoneCalibrationScale {
  /** 该空间是否属于当前底图的校准组。 */
  convert: boolean
  /** 本次校准是否真的改变几何或单位框架；仅补归属或比例不变时为 false。 */
  geometryChanged: boolean
  /** 该空间原坐标到毫米的旧比例。 */
  oldZoneScale: number
  /** 本次几何缩放倍数。 */
  zoneFactor: number
}

function positiveScale(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/** 当前可保存校准的稳定底图 ID；旧文件无 drawingId 时只接受与当前方案明确匹配的 ID。 */
export function currentCalibrationDrawingId(
  drawing?: ProjectFile | null,
  plan?: FloorPlanAnalysisResponse | null,
): string | undefined {
  const direct = drawing?.drawingId?.trim()
  if (direct) return direct
  if (!drawing || !plan || !drawingMatchesPlan(drawing, plan)) return undefined
  return plan.sourceDrawingId?.trim() || undefined
}

/**
 * 空间实际归属的底图 ID。显式记录优先；仅当旧数据缺少记录、来源分析与当前已匹配底图一致时才回填，
 * 不从毫米尺寸或房间名称猜测。
 */
export function zoneCalibrationDrawingId(
  zone: Pick<ZoneObject, 'calibrationDrawingId' | 'sourceAnalysisId'>,
  drawing?: ProjectFile | null,
  plan?: FloorPlanAnalysisResponse | null,
): string | undefined {
  const explicit = zone.calibrationDrawingId?.trim()
  if (explicit) return explicit
  const currentDrawingId = currentCalibrationDrawingId(drawing, plan)
  if (!drawing || !currentDrawingId || !zone.sourceAnalysisId) return undefined
  if (plan?.inputMode === 'manual') return undefined
  if (drawing.drawingId && plan?.sourceDrawingId && drawing.drawingId !== plan.sourceDrawingId) return undefined
  if (!plan && drawing.analysisId && drawing.analysisId === zone.sourceAnalysisId) return currentDrawingId
  if (!plan || plan.analysisId !== zone.sourceAnalysisId || (drawing.analysisId && drawing.analysisId !== plan.analysisId)) return undefined
  if (!drawingMatchesPlan(drawing, plan)) return undefined
  return currentDrawingId
}

export function zoneFollowsCalibrationDrawing(
  zone: Pick<ZoneObject, 'calibrationDrawingId' | 'sourceAnalysisId'>,
  drawing?: ProjectFile | null,
  plan?: FloorPlanAnalysisResponse | null,
): boolean {
  const currentDrawingId = currentCalibrationDrawingId(drawing, plan)
  return !!currentDrawingId && zoneCalibrationDrawingId(zone, drawing, plan) === currentDrawingId
}

/** 几何派生结果只有在全部来源归属于同一张底图时才继承该归属。 */
export function sharedZoneCalibrationDrawingId(
  zones: Array<Pick<ZoneObject, 'calibrationDrawingId' | 'sourceAnalysisId'>>,
  drawing?: ProjectFile | null,
  plan?: FloorPlanAnalysisResponse | null,
): string | undefined {
  if (!zones.length) return undefined
  const ids = zones.map(zone => zoneCalibrationDrawingId(zone, drawing, plan))
  return ids.every(id => !!id && id === ids[0]) ? ids[0] : undefined
}

/**
 * 逐空间判断校准换算：只有明确属于当前底图的空间参与。新底图上的源坐标空间先转换并绑定；
 * 已校准底图再次校准时，毫米空间从自身旧比例换算到当前全局新比例；其他底图或独立空间保持原样。
 */
export function zoneCalibrationScale(
  zone: Pick<ZoneObject, 'reviewUnit' | 'mmPerSourceUnit'>,
  basis: ReviewDrawingBasis,
  nextScale: number,
  followsCurrentDrawing: boolean,
): ZoneCalibrationScale {
  const oldZoneScale = zone.reviewUnit === 'source'
    ? 1
    : positiveScale(zone.mmPerSourceUnit) ?? positiveScale(basis.mmPerSourceUnit) ?? 1
  const unchanged = { convert: false, geometryChanged: false, oldZoneScale, zoneFactor: 1 }
  if (!followsCurrentDrawing) return unchanged
  if (zone.reviewUnit === 'source') {
    return { convert: true, geometryChanged: true, oldZoneScale: 1, zoneFactor: nextScale }
  }
  if (!basis.calibrated) return unchanged
  const zoneFactor = nextScale / oldZoneScale
  return {
    convert: true,
    geometryChanged: Math.abs(zoneFactor - 1) > 1e-9,
    oldZoneScale,
    zoneFactor,
  }
}

/**
 * 楼层的唯一坐标基准。空白画布直接是毫米；有底图时只有明确保存的校准或以当前图纸为来源的已确认识别比例才算毫米，
 * 不能从“有没有识别结果”或“已有房间是不是毫米”反推。
 */
export function resolveReviewDrawingBasis(drawing?: ProjectFile | null, plan?: FloorPlanAnalysisResponse | null,
                                           hasDrawing = drawing === undefined ? !!plan : !!drawing): ReviewDrawingBasis {
  if (!hasDrawing) return { calibrated: true, mmPerSourceUnit: 1, source: 'blank' }
  const calibration = drawingCalibrationFor(drawing)
  if (calibration) return { calibrated: true, mmPerSourceUnit: calibration.mmPerSourceUnit, source: 'calibration' }
  if (plan && (drawing === undefined || drawingMatchesPlan(drawing, plan))) {
    const scale = planScaleMm(plan)
    if (scale) return { calibrated: true, mmPerSourceUnit: scale, source: 'plan' }
  }
  return { calibrated: false, mmPerSourceUnit: 1, source: 'pixel' }
}

export function reviewScene(zones: ZoneObject[], plan: FloorPlanAnalysisResponse | null, pixelBounds?: FloorPlanDrawingBounds | null, drawing?: ProjectFile | null): SpatialSceneSnapshot {
  const traceBasis = plan?.traceSourceYAxis
  const legacyBlankBasis = drawing === undefined && !plan && zones.length > 0 && zones.every(zone => zone.reviewUnit === 'mm')
  const basis = legacyBlankBasis
    ? { calibrated: true, mmPerSourceUnit: zones[0]?.mmPerSourceUnit || 1, source: 'blank' as const }
    : resolveReviewDrawingBasis(drawing, plan, drawing === undefined ? !!plan || zones.length > 0 : undefined)
  const calibrated = basis.calibrated
  const rawBounds = validBounds(plan?.previewBounds) ? plan.previewBounds : validBounds(plan?.drawingBounds) ? plan.drawingBounds : pixelBounds
  const sourceYAxis = traceBasis ?? zones[0]?.sourceYAxis
  const bounds = rawBounds && sourceYAxis === 'up' ? { ...rawBounds, minY: -rawBounds.maxY, maxY: -rawBounds.minY } : rawBounds
  const scale = basis.mmPerSourceUnit
  const evidenceKind = zones[0]?.evidenceKind ?? 'ESTIMATED'
  // 未校准楼层上的全部轮廓都以底图像素为准，即使旧稿曾把它误标成毫米；校准事务会统一改正标记和坐标。
  const sceneZones = calibrated ? zones : zones.map(zone => ({ ...zone, reviewUnit: 'source' as const, mmPerSourceUnit: undefined }))
  return {
    schemaVersion: '1.2', sceneId: plan?.analysisId ?? 'LOCAL-DRAFT', projectId: workspaceFloorId(),
    revision: 1, scopeRevision: 1, geometryPolicyVersion: 'GEOM-P1-1', sourcePageId: plan?.imageId ?? 'PAGE',
    sourceSceneId: plan?.analysisId ?? null, failedRunId: null,
    workingCoordinateSystem: calibrated ? 'WORLD_MM' : 'SOURCE_PAGE',
    calibration: { revision: 1, status: calibrated ? 'CONFIRMED' : 'UNKNOWN', sourceToWorld: calibrated ? [scale, 0, 0, -scale, 0, 0] : null },
    underlays: validBounds(bounds) ? [{
      underlayId: 'UNDERLAY', sourcePageId: plan?.imageId ?? 'PAGE', assetId: '',
      widthPx: bounds.maxX - bounds.minX, heightPx: bounds.maxY - bounds.minY,
      imagePixelToWorld: calibrated ? [scale, 0, 0, -scale, bounds.minX * scale, -bounds.minY * scale] : [1, 0, 0, 1, bounds.minX, bounds.minY],
      transformRevision: 1,
    }] : [],
    spaces: sceneZones.map(zone => {
      const geometry = geometryForZone(zone)
      const metrics = zoneMeasurements(zone)
      return {
        spaceId: zone.id, kind: 'ROOM', parentSpaceId: null, name: zone.name, category: zone.zoneType,
        displayCategory: zoneDisplayCategory(zone), displayCategoryColor: zone.displayCategoryColor,
        displayCategoryGeneration: zone.displayCategoryGeneration,
        includedInDesign: true, exclusionReason: null, boundaryBasis: 'INNER_WALL_FACE',
        designGeometry: geometry, rectangleFrame: metrics.frame,
        origin: zone.geometrySource === 'cad_geometry' ? 'CAD' : zone.geometrySource === 'ai_vision' ? 'VISION' : 'MANUAL',
        evidenceKind: zone.evidenceKind ?? 'ESTIMATED', sourceRef: null, confidence: null,
        geometryRevision: 1, requirementRevision: 1, metadataRevision: 1,
        derived: {
          areaM2: metrics.area, boundaryAreaM2: metrics.boundaryArea, boundsMm: calibrated ? metrics.bounds : null,
          rectangleDimensions: calibrated && metrics.frame ? { widthMm: metrics.width!, depthMm: metrics.depth! } : null,
        },
        confirmation: { status: zone.confirmed && !zoneProblem(zone, zones) ? 'CONFIRMED' : 'UNCONFIRMED', confirmationId: null, confirmedRevision: null, confirmedGeometryRevision: null, calibrationRevision: null },
      }
    }),
    walls: [], openings: [], obstacles: zones.flatMap(zone => zone.obstacles || []), annotations: [], boundaryRelations: [], issueDispositions: [],
    layerAvailability: { walls: 'UNKNOWN', openings: zones.some(zone => zone.obstacles?.some(obstacle => obstacle.kind === 'DOOR_CLEARANCE' || obstacle.kind === 'DOUBLE_DOOR' || obstacle.kind === 'SLIDING_DOOR' || obstacle.kind === 'DOOR_OPENING')) ? 'PARTIAL' : 'UNKNOWN', obstacles: zones.some(zone => zone.obstacles?.length) ? 'PARTIAL' : 'UNKNOWN' },
    qualityIssues: [], tombstones: [], confirmedSceneId: null,
  }
}

export function reviewSceneBounds(scene: SpatialSceneSnapshot) {
  const points = scene.spaces.flatMap(space => space.designGeometry.outer)
  for (const underlay of scene.underlays) {
    const matrix = underlay.imagePixelToWorld ?? [1, 0, 0, 1, 0, 0]
    for (const [x, y] of [[0, 0], [underlay.widthPx, 0], [underlay.widthPx, underlay.heightPx], [0, underlay.heightPx]]) {
      points.push([matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]])
    }
  }
  if (!points.length) return { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }
  return { minX: Math.min(...points.map(point => point[0])), maxX: Math.max(...points.map(point => point[0])), minY: Math.min(...points.map(point => point[1])), maxY: Math.max(...points.map(point => point[1])) }
}
