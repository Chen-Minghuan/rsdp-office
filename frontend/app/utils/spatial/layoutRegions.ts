import polygonClipping from 'polygon-clipping'
import type { LayoutRegion } from '~/types/spatial'
import type { ZoneObject } from '~/types/office'
import { ringProblem, zoneRing } from './review'

/**
 * GEOM-016 家具布置区（layoutRegions）纯函数。
 *
 * 坐标约定：LayoutRegion.polygonMm 为世界毫米、Y 向上（与 SpatialObstacle.geometry.outer 同一约定）；
 * 画布/排版坐标与 zone.polygon 一致（毫米场景 Y 向下），用 layoutRegionRing 换算。
 *
 * 泡泡图仅用于布置可视化，不参与家具可排范围或确认校验。
 * 真实房间轮廓、硬禁放区/门洞净空/通道仍由各自校验处理。
 * visible 只影响渲染，enabled 只影响显示样式。
 */

type Ring = Array<[number, number]>
type MultiPolygon = Array<Array<Ring>>
type Point = [number, number]

export const DEFAULT_LAYOUT_REGION_COLOR = '#589153'
export const LAYOUT_REGION_CIRCLE_SEGMENTS = 64
export const LAYOUT_REGION_ELLIPSE_SEGMENTS = LAYOUT_REGION_CIRCLE_SEGMENTS
export const LAYOUT_REGION_ROUNDED_CORNER_SEGMENTS = 8
export const LAYOUT_REGION_ROUNDED_RADIUS_RATIO = 0.12

type StandardLayoutRegionShape = 'rect' | 'roundedRect' | 'circle'

export function normalizeLayoutRegionColor(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toUpperCase() : undefined
}

export function layoutRegionColor(region: LayoutRegion): string {
  return normalizeLayoutRegionColor(region.color) || DEFAULT_LAYOUT_REGION_COLOR
}

export function layoutRegionBorderColor(region: LayoutRegion): string {
  return normalizeLayoutRegionColor(region.borderColor) || layoutRegionColor(region)
}

export function layoutRegionBorderStyle(region: LayoutRegion): 'solid' | 'dashed' {
  return region.borderStyle === 'solid' ? 'solid' : 'dashed'
}

export function normalizeLayoutRegionOpacity(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined
}

export function normalizeLayoutRegionBorderWidth(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.min(12, Math.round(value))) : undefined
}

export function layoutRegionFillOpacity(region: LayoutRegion): number {
  return normalizeLayoutRegionOpacity(region.fillOpacity) ?? (region.isPrimary ? 0.16 : 0.07)
}

export function layoutRegionBorderOpacity(region: LayoutRegion): number {
  return normalizeLayoutRegionOpacity(region.borderOpacity) ?? 1
}

export function layoutRegionBorderWidth(region: LayoutRegion): number {
  return normalizeLayoutRegionBorderWidth(region.borderWidth) ?? 2
}

interface RectangleFrame {
  anchor: Point
  nextIndex: number
  previousIndex: number
  u: Point
  v: Point
}

/** 从被拖角及其固定对角读取旋转矩形局部轴；拒绝非四点、非正交和非闭合矩形。 */
function rectangleFrame(ring: Ring, vertexIndex: number): RectangleFrame | null {
  if (ring.length !== 4 || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex > 3) return null
  if (ring.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) return null
  const anchorIndex = (vertexIndex + 2) % 4
  const nextIndex = (anchorIndex + 1) % 4
  const previousIndex = (anchorIndex + 3) % 4
  const anchor = ring[anchorIndex]!
  const u: Point = [ring[nextIndex]![0] - anchor[0], ring[nextIndex]![1] - anchor[1]]
  const v: Point = [ring[previousIndex]![0] - anchor[0], ring[previousIndex]![1] - anchor[1]]
  const uLength2 = u[0] * u[0] + u[1] * u[1], vLength2 = v[0] * v[0] + v[1] * v[1]
  if (uLength2 <= 0 || vLength2 <= 0) return null
  if (Math.abs(u[0] * v[0] + u[1] * v[1]) > Math.sqrt(uLength2 * vLength2) * 1e-6) return null
  const closureError = Math.hypot(ring[vertexIndex]![0] - anchor[0] - u[0] - v[0], ring[vertexIndex]![1] - anchor[1] - u[1] - v[1])
  if (closureError > Math.max(0.01, (Math.hypot(...u) + Math.hypot(...v)) * 1e-6)) return null
  return { anchor, nextIndex, previousIndex, u, v }
}

/** 以矩形两条局部边为椭圆主轴，生成确定方向的内接 64 边形。 */
export function ellipseRingFromBounds(ring: Ring): Ring | null {
  const frame = rectangleFrame(ring, 2)
  if (!frame) return null
  const center: Point = [frame.anchor[0] + (frame.u[0] + frame.v[0]) / 2, frame.anchor[1] + (frame.u[1] + frame.v[1]) / 2]
  const polygon = Array.from({ length: LAYOUT_REGION_ELLIPSE_SEGMENTS }, (_, index): Point => {
    const angle = index * Math.PI * 2 / LAYOUT_REGION_ELLIPSE_SEGMENTS
    const cos = Math.cos(angle), sin = Math.sin(angle)
    return [center[0] + (frame.u[0] * cos + frame.v[0] * sin) / 2, center[1] + (frame.u[1] * cos + frame.v[1] * sin) / 2]
  })
  return ringProblem(polygon) ? null : polygon
}

function boundsFrame(ring: Ring) {
  return ring.length === 4 ? rectangleFrame(ring, 2) : null
}

function standardLayoutRegionBounds(region: LayoutRegion): Ring | null {
  if (region.shape === 'rect') {
    const bounds = region.boundsMm || region.polygonMm
    return boundsFrame(bounds) ? bounds.map(([x, y]): Point => [x, y]) : null
  }
  if (region.shape === 'roundedRect' || region.shape === 'circle') {
    return region.boundsMm && boundsFrame(region.boundsMm) ? region.boundsMm.map(([x, y]): Point => [x, y]) : null
  }
  if (region.shape === 'ellipse') {
    return region.ellipseBoundsMm && boundsFrame(region.ellipseBoundsMm) ? region.ellipseBoundsMm.map(([x, y]): Point => [x, y]) : null
  }
  return null
}

/** 用短边作直径，以原控制框中心和局部轴构造正方形，避免圆形切换越出原区域。 */
function squareBoundsFromRectangle(ring: Ring): Ring | null {
  const frame = boundsFrame(ring)
  if (!frame) return null
  const uLength = Math.hypot(...frame.u), vLength = Math.hypot(...frame.v)
  const halfU = uLength / 2, halfV = vLength / 2
  const half = Math.min(halfU, halfV)
  const center: Point = [frame.anchor[0] + (frame.u[0] + frame.v[0]) / 2, frame.anchor[1] + (frame.u[1] + frame.v[1]) / 2]
  const u: Point = [frame.u[0] * half / uLength, frame.u[1] * half / uLength]
  const v: Point = [frame.v[0] * half / vLength, frame.v[1] * half / vLength]
  return [
    [center[0] - u[0] - v[0], center[1] - u[1] - v[1]],
    [center[0] + u[0] - v[0], center[1] + u[1] - v[1]],
    [center[0] + u[0] + v[0], center[1] + u[1] + v[1]],
    [center[0] - u[0] + v[0], center[1] - u[1] + v[1]],
  ]
}

/** 在控制框局部坐标生成默认圆角；半径为短边 12%，不暴露采样点为编辑手柄。 */
function roundedRectangleRingFromBounds(ring: Ring): Ring | null {
  const frame = boundsFrame(ring)
  if (!frame) return null
  const width = Math.hypot(...frame.u), height = Math.hypot(...frame.v)
  const radius = Math.min(width, height) * LAYOUT_REGION_ROUNDED_RADIUS_RATIO
  if (!(radius > 0)) return null
  const local: Point[] = []
  const corners = [
    { cx: width - radius, cy: radius, start: -Math.PI / 2 },
    { cx: width - radius, cy: height - radius, start: 0 },
    { cx: radius, cy: height - radius, start: Math.PI / 2 },
    { cx: radius, cy: radius, start: Math.PI },
  ]
  for (const corner of corners) {
    for (let index = 0; index <= LAYOUT_REGION_ROUNDED_CORNER_SEGMENTS; index++) {
      const angle = corner.start + index * Math.PI / 2 / LAYOUT_REGION_ROUNDED_CORNER_SEGMENTS
      local.push([corner.cx + radius * Math.cos(angle), corner.cy + radius * Math.sin(angle)])
    }
  }
  const polygon = local.map(([x, y]): Point => [
    frame.anchor[0] + frame.u[0] * x / width + frame.v[0] * y / height,
    frame.anchor[1] + frame.u[1] * x / width + frame.v[1] * y / height,
  ])
  return ringProblem(polygon) ? null : polygon
}

function standardRingFromBounds(bounds: Ring, shape: StandardLayoutRegionShape): Ring | null {
  if (shape === 'rect') return boundsFrame(bounds) ? bounds.map(([x, y]): Point => [x, y]) : null
  if (shape === 'roundedRect') return roundedRectangleRingFromBounds(bounds)
  const frame = boundsFrame(bounds)
  if (!frame) return null
  const uLength = Math.hypot(...frame.u), vLength = Math.hypot(...frame.v)
  if (Math.abs(uLength - vLength) > Math.max(0.01, Math.max(uLength, vLength) * 1e-6)) return null
  return ellipseRingFromBounds(bounds)
}

/** 对实际轮廓和标准形状控制框应用同一个 WORLD_MM 点变换；旧椭圆控制框也继续同步。 */
export function transformLayoutRegionGeometry(region: LayoutRegion, transform: (point: Point) => Point): LayoutRegion {
  return {
    ...region,
    polygonMm: region.polygonMm.map(transform),
    boundsMm: region.boundsMm?.map(transform),
    ellipseBoundsMm: region.ellipseBoundsMm?.map(transform),
    wallOffsetsMm: undefined,
  }
}

const toMulti = (ring: Ring): MultiPolygon => [[ring]]

/** 与 obstacleRing 同一换算：WORLD_MM（Y 向上）→ 画布坐标（毫米场景 Y 向下）。 */
export function layoutRegionRing(zone: ZoneObject, region: LayoutRegion): Ring {
  const factor = zone.reviewUnit === 'mm' ? -1 : 1
  return (region.polygonMm || []).map(([x, y]): [number, number] => [x, y * factor])
}

/** 画布编辑控制环：标准形状和旧椭圆只暴露四个控制角，多边形暴露实际顶点。 */
export function layoutRegionControlRing(zone: ZoneObject, region: LayoutRegion): Ring {
  const bounds = standardLayoutRegionBounds(region)
  const factor = zone.reviewUnit === 'mm' ? -1 : 1
  return (bounds || region.polygonMm || []).map(([x, y]): [number, number] => [x, y * factor])
}

/** 反向换算：画布坐标 → WORLD_MM（Y 向上），用于把绘制/编辑结果写回 polygonMm。 */
export function layoutRegionWorldRing(zone: ZoneObject, ring: Ring): Ring {
  const factor = zone.reviewUnit === 'mm' ? -1 : 1
  return ring.map(([x, y]): [number, number] => [x, y * factor])
}

export function layoutRegionsForZone(zone: ZoneObject): LayoutRegion[] {
  return (zone.layoutRegions || []).filter(region => region && region.spaceId === zone.id)
}

function multiArea(mp: MultiPolygon): number {
  let area = 0
  for (const polygon of mp) {
    polygon.forEach((ring, index) => {
      let sum = 0
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i]
        const [x2, y2] = ring[(i + 1) % ring.length]
        sum += x1 * y2 - x2 * y1
      }
      area += (index === 0 ? 1 : -1) * Math.abs(sum / 2)
    })
  }
  return area
}

/** ring 落在 cover 之外的面积（mm²）；cover 为空时为 ring 全部面积。 */
function ringAreaOutside(ring: Ring, cover: MultiPolygon): number {
  if (ring.length < 3) return 0
  if (!cover.length) return Math.abs(ringAreaOf(ring))
  return multiArea(polygonClipping.difference(toMulti(ring), cover) as MultiPolygon)
}

function ringAreaOf(ring: Ring): number {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    sum += x1 * y2 - x2 * y1
  }
  return sum / 2
}

/** 单块多边形区域：一个外环 + 零至多个孔洞。 */
export interface PlacementArea {
  outer: Ring
  holes: Ring[]
}

export function placementAreasToMulti(areas: PlacementArea[]): MultiPolygon {
  return areas.map(area => [area.outer, ...area.holes])
}

/**
 * 占地环是否完整落在指定多边形区域内；用于真实房间等完整包含校验。
 * toleranceMm2 默认 1 mm²，与 ringProblem 的面积下限同量级，仅吸收布尔运算浮点尾差。
 */
export function ringWithinPlacementAreas(areas: PlacementArea[] | null, ring: Ring, toleranceMm2 = 1): boolean {
  if (areas === null) return true
  if (!areas.length || ring.length < 3) return false
  return ringAreaOutside(ring, placementAreasToMulti(areas)) <= toleranceMm2
}

/**
 * 布置区校验（绘制/编辑提交时拒绝落库；空间几何变更后用于标记「需人工修复」）：
 * 轮廓自交/退化/面积过小 → 拒绝；超出空间净轮廓 → 拒绝或标记（同一判定）。
 */
export function layoutRegionProblem(zone: ZoneObject, region: LayoutRegion): string | null {
  const ring = layoutRegionRing(zone, region)
  const problem = ringProblem(ring)
  if (problem) return '布置区' + problem
  const space = zoneRing(zone)
  if (space.length < 3) return '布置区所属空间缺少轮廓'
  if (ringAreaOutside(ring, toMulti(space)) > 1) return '布置区超出空间净轮廓，请调整边界'
  return null
}

/** 未保存的多边形草稿复用正式布置区校验，不触发保存或修订。 */
export function layoutRegionDraftProblem(zone: ZoneObject, polygonMm: Array<[number, number]>): string | null {
  return layoutRegionProblem(zone, {
    regionId: 'draft', spaceId: zone.id, name: '草稿', polygonMm,
    isPrimary: false, visible: true, enabled: true,
  })
}

/** 点到线段距离。 */
function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** 射线（p + t·n, t>0）与线段的最近交点距离；无交点返回 null。 */
function raySegmentDistance(px: number, py: number, nx: number, ny: number, ax: number, ay: number, bx: number, by: number): number | null {
  const dx = bx - ax, dy = by - ay
  const det = nx * dy - ny * dx
  if (Math.abs(det) < 1e-12) return null
  const t = ((ax - px) * dy - (ay - py) * dx) / det
  const u = ((ax - px) * ny - (ay - py) * nx) / det
  if (t <= 1e-6 || u < -1e-9 || u > 1 + 1e-9) return null
  return t
}

/**
 * 每条边的尺寸与距墙量测（只读展示，毫米；非毫米场景返回空）。
 * 距墙 = 沿该边外法线从边中点到空间轮廓边界的距离（轴对齐矩形即通常意义的墙距）；
 * 法线方向无交点时退化为中点到最近轮廓边的距离。这是量测读数，不表示几何已内缩。
 */
export function layoutRegionEdgeMeasurements(zone: ZoneObject, region: LayoutRegion): Array<{ edgeIndex: number; lengthMm: number; wallDistanceMm: number }> {
  if (zone.reviewUnit !== 'mm' || region.shape === 'ellipse' || region.shape === 'circle' || region.shape === 'roundedRect') return []
  const ring = layoutRegionRing(zone, region)
  const space = zoneRing(zone)
  if (ring.length < 3 || space.length < 3) return []
  const signedArea = ringAreaOf(ring)
  const out: Array<{ edgeIndex: number; lengthMm: number; wallDistanceMm: number }> = []
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i]
    const [bx, by] = ring[(i + 1) % ring.length]
    const midX = (ax + bx) / 2, midY = (ay + by) / 2
    const lengthMm = Math.hypot(bx - ax, by - ay)
    // 外法线：CCW 环取方向右转 90°，CW 环取左转 90°。
    let nx = signedArea > 0 ? (by - ay) : -(by - ay)
    let ny = signedArea > 0 ? -(bx - ax) : (bx - ax)
    const norm = Math.hypot(nx, ny) || 1
    nx /= norm
    ny /= norm
    let wall = Infinity
    let fallback = Infinity
    for (let j = 0; j < space.length; j++) {
      const [cx, cy] = space[j]
      const [dx, dy] = space[(j + 1) % space.length]
      const hit = raySegmentDistance(midX, midY, nx, ny, cx, cy, dx, dy)
      if (hit !== null) wall = Math.min(wall, hit)
      fallback = Math.min(fallback, pointSegmentDistance(midX, midY, cx, cy, dx, dy))
    }
    out.push({ edgeIndex: i, lengthMm, wallDistanceMm: Number.isFinite(wall) ? wall : fallback })
  }
  return out
}

/** 刷新 region.wallOffsetsMm（只读量测快照；量测失败时置为空，不保留旧值冒充当前几何）。 */
export function measureLayoutRegionWallOffsets(zone: ZoneObject, region: LayoutRegion): LayoutRegion {
  const measurements = layoutRegionEdgeMeasurements(zone, region)
  return { ...region, wallOffsetsMm: measurements.length ? measurements.map(({ edgeIndex, wallDistanceMm }) => ({ edgeIndex, distanceMm: Math.round(wallDistanceMm * 100) / 100 })) : undefined }
}

/** 旧画布兼容：原始 JSON → 合法布置区数组。缺失/畸形字段按空数组或跳过处理，严禁自动创建任何布置区。 */
export function sanitizeLayoutRegions(spaceId: string, raw: unknown): LayoutRegion[] {
  if (!Array.isArray(raw)) return []
  const regions: LayoutRegion[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as Record<string, unknown>
    const regionId = typeof candidate.regionId === 'string' && candidate.regionId ? candidate.regionId : null
    const polygon = Array.isArray(candidate.polygonMm)
      ? (candidate.polygonMm as unknown[]).filter((point): point is [number, number] => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))
      : []
    if (!regionId || seen.has(regionId) || polygon.length < 3) continue
    seen.add(regionId)
    const rawShape = candidate.shape === 'rect' || candidate.shape === 'roundedRect' || candidate.shape === 'circle' || candidate.shape === 'ellipse' || candidate.shape === 'polygon' ? candidate.shape : undefined
    const readBounds = (value: unknown): Ring | undefined => Array.isArray(value) && value.length === 4 && value.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))
      ? (value as Array<[number, number]>).map(([x, y]): Point => [x, y])
      : undefined
    const boundsMm = rawShape === 'rect' || rawShape === 'roundedRect' || rawShape === 'circle' ? readBounds(candidate.boundsMm) : undefined
    const ellipseBoundsMm = rawShape === 'ellipse' ? readBounds(candidate.ellipseBoundsMm) : undefined
    // 控制框无法确认时不从采样环猜测矩形，保留实际轮廓并按旧多边形编辑。
    let shape = rawShape
    if (shape === 'ellipse' && (!ellipseBoundsMm || !rectangleFrame(ellipseBoundsMm, 2))) shape = undefined
    if ((shape === 'roundedRect' || shape === 'circle') && (!boundsMm || !standardRingFromBounds(boundsMm, shape))) shape = undefined
    regions.push({
      regionId,
      spaceId,
      name: typeof candidate.name === 'string' && candidate.name ? candidate.name : '泡泡图',
      polygonMm: polygon,
      shape,
      boundsMm: shape === 'rect' || shape === 'roundedRect' || shape === 'circle' ? boundsMm : undefined,
      ellipseBoundsMm: shape === 'ellipse' ? ellipseBoundsMm : undefined,
      color: normalizeLayoutRegionColor(candidate.color),
      fillOpacity: normalizeLayoutRegionOpacity(candidate.fillOpacity),
      borderColor: normalizeLayoutRegionColor(candidate.borderColor),
      borderOpacity: normalizeLayoutRegionOpacity(candidate.borderOpacity),
      borderStyle: candidate.borderStyle === 'solid' ? 'solid' : candidate.borderStyle === 'dashed' ? 'dashed' : undefined,
      borderWidth: normalizeLayoutRegionBorderWidth(candidate.borderWidth),
      isPrimary: candidate.isPrimary === true,
      visible: candidate.visible !== false,
      enabled: candidate.enabled !== false,
      wallOffsetsMm: Array.isArray(candidate.wallOffsetsMm)
        ? (candidate.wallOffsetsMm as unknown[]).filter((entry): entry is { edgeIndex: number; distanceMm: number } => !!entry && typeof entry === 'object' && Number.isInteger((entry as { edgeIndex?: unknown }).edgeIndex) && Number.isFinite((entry as { distanceMm?: unknown }).distanceMm))
        : undefined,
    })
  }
  // 同空间最多一个主区：保留数组序第一个。
  let primarySeen = false
  for (const region of regions) {
    if (region.isPrimary && primarySeen) region.isPrimary = false
    if (region.isPrimary) primarySeen = true
  }
  return regions
}

/** 设为主布置区（同空间唯一）；regionId 为空表示不设主区。 */
export function setPrimaryLayoutRegion(regions: LayoutRegion[], regionId: string | null): LayoutRegion[] {
  return regions.map(region => ({ ...region, isPrimary: regionId !== null && region.regionId === regionId }))
}

/** 删除布置区；被删的是主区时按数组序把第一个剩余区提升为主区，无剩余则为空，不遗留悬空 ID。 */
export function removeLayoutRegion(regions: LayoutRegion[], regionId: string): LayoutRegion[] {
  const remaining = regions.filter(region => region.regionId !== regionId)
  if (remaining.length === regions.length) return regions
  if (remaining.length && !remaining.some(region => region.isPrimary)) {
    return remaining.map((region, index) => index === 0 ? { ...region, isPrimary: true } : region)
  }
  return remaining
}

/** 整体平移（WORLD_MM 增量，即拖动在画布上的毫米位移，X 同向、Y 与屏幕相反）。 */
export function moveLayoutRegion(region: LayoutRegion, dxMm: number, dyMm: number): LayoutRegion {
  return transformLayoutRegionGeometry(region, ([x, y]) => [x + dxMm, y + dyMm])
}

/** 顶点调整（WORLD_MM 坐标）。 */
export function moveLayoutRegionVertex(region: LayoutRegion, vertexIndex: number, x: number, y: number): LayoutRegion {
  if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= region.polygonMm.length) return region
  return { ...region, polygonMm: region.polygonMm.map((point, index): [number, number] => index === vertexIndex ? [x, y] : point), wallOffsetsMm: undefined }
}

/** 矩形控制环角点缩放：固定对角，沿两条局部邻边独立调整宽深。 */
function resizeRectangleRing(ring: Ring, vertexIndex: number, targetMm: Point): Ring | null {
  if (!Number.isFinite(targetMm[0]) || !Number.isFinite(targetMm[1])) return null
  const frame = rectangleFrame(ring, vertexIndex)
  if (!frame) return null
  const { anchor, nextIndex, previousIndex, u, v } = frame
  const uLength2 = u[0] * u[0] + u[1] * u[1], vLength2 = v[0] * v[0] + v[1] * v[1]
  const target = [targetMm[0] - anchor[0], targetMm[1] - anchor[1]]
  const scaleU = (target[0] * u[0] + target[1] * u[1]) / uLength2
  const scaleV = (target[0] * v[0] + target[1] * v[1]) / vLength2
  if (!Number.isFinite(scaleU) || !Number.isFinite(scaleV) || scaleU <= 0 || scaleV <= 0) return null
  const polygon = ring.map(([x, y]): Point => [x, y])
  polygon[nextIndex] = [anchor[0] + scaleU * u[0], anchor[1] + scaleU * u[1]]
  polygon[previousIndex] = [anchor[0] + scaleV * v[0], anchor[1] + scaleV * v[1]]
  polygon[vertexIndex] = [anchor[0] + scaleU * u[0] + scaleV * v[0], anchor[1] + scaleU * u[1] + scaleV * v[1]]
  return ringProblem(polygon) ? null : polygon
}

function midpoint(a: Point, b: Point): Point {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}

function scaleCircleBounds(bounds: Ring, center: Point, scale: number): Ring {
  return bounds.map(([x, y]): Point => [center[0] + (x - center[0]) * scale, center[1] + (y - center[1]) * scale])
}

/** 正圆拖角与拖边同样绕圆心缩放；点积防止跨越圆心翻转。 */
function resizeCircleCorner(bounds: Ring, vertexIndex: number, targetMm: Point): Ring | null {
  const dragged = bounds[vertexIndex]
  if (!dragged || !Number.isFinite(targetMm[0]) || !Number.isFinite(targetMm[1])) return null
  const center = midpoint(bounds[0]!, bounds[2]!)
  const start: Point = [dragged[0] - center[0], dragged[1] - center[1]]
  const target: Point = [targetMm[0] - center[0], targetMm[1] - center[1]]
  const startLength = Math.hypot(...start), targetLength = Math.hypot(...target)
  if (!(startLength > 0) || !(targetLength > 0) || start[0] * target[0] + start[1] * target[1] <= 0) return null
  const scale = targetLength / startLength
  const polygon = scaleCircleBounds(bounds, center, scale)
  return ringProblem(polygon) ? null : polygon
}

/** 矩形角点缩放：固定对角，沿两条局部邻边独立调整宽深；退化、非矩形或翻转时返回 null。 */
export function resizeLayoutRegionRect(region: LayoutRegion, vertexIndex: number, targetMm: [number, number]): LayoutRegion | null {
  if (region.shape !== 'rect') return null
  const polygonMm = resizeRectangleRing(region.polygonMm, vertexIndex, targetMm)
  return polygonMm ? { ...region, polygonMm, wallOffsetsMm: undefined } : null
}

/** 自由多边形显式转标准形状时，以实际轮廓的轴对齐包围盒构造四点控制框。 */
function freePolygonBounds(region: LayoutRegion): Ring | null {
  const ring = region.polygonMm
  if (ring.length < 3 || ring.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1])) || ringProblem(ring)) return null
  const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  if (!(maxX > minX) || !(maxY > minY)) return null
  return [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
}

/** 逐点重绘完成后替换当前区域；保留 regionId 和样式，退化/非法轮廓不生成候选。 */
export function replaceLayoutRegionPolygon(region: LayoutRegion, polygonMm: Ring): LayoutRegion | null {
  if (polygonMm.length < 3 || polygonMm.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1])) || ringProblem(polygonMm)) return null
  return {
    ...region,
    shape: 'polygon',
    polygonMm: polygonMm.map(([x, y]): Point => [x, y]),
    boundsMm: undefined,
    ellipseBoundsMm: undefined,
    wallOffsetsMm: undefined,
  }
}

/** 切换矩形/圆角矩形/正圆；自由多边形按实际轮廓包围盒显式转换。 */
export function changeLayoutRegionShape(region: LayoutRegion, targetShape: StandardLayoutRegionShape): LayoutRegion | null {
  let bounds = standardLayoutRegionBounds(region) || freePolygonBounds(region)
  if (!bounds) return null
  if (targetShape === 'circle') {
    bounds = squareBoundsFromRectangle(bounds)
    if (!bounds) return null
  }
  const polygonMm = standardRingFromBounds(bounds, targetShape)
  if (!polygonMm) return null
  return { ...region, shape: targetShape, polygonMm, boundsMm: bounds, ellipseBoundsMm: undefined, wallOffsetsMm: undefined }
}

/** 标准形状角点缩放：矩形/圆角独立宽深，正圆等比；随后从控制框重建实际轮廓。 */
export function resizeLayoutRegionShape(region: LayoutRegion, vertexIndex: number, targetMm: [number, number]): LayoutRegion | null {
  if (region.shape !== 'rect' && region.shape !== 'roundedRect' && region.shape !== 'circle') return null
  const bounds = standardLayoutRegionBounds(region)
  if (!bounds) return null
  const resizedBounds = region.shape === 'circle'
    ? resizeCircleCorner(bounds, vertexIndex, targetMm)
    : resizeRectangleRing(bounds, vertexIndex, targetMm)
  if (!resizedBounds) return null
  const polygonMm = standardRingFromBounds(resizedBounds, region.shape)
  if (!polygonMm) return null
  return { ...region, polygonMm, boundsMm: resizedBounds, ellipseBoundsMm: undefined, wallOffsetsMm: undefined }
}

/** 标准形状拖边：矩形/圆角固定对边单轴调整；正圆绕原圆心等比调整。 */
export function resizeLayoutRegionShapeEdge(region: LayoutRegion, edgeIndex: number, startMm: Point, currentMm: Point): LayoutRegion | null {
  if (region.shape !== 'rect' && region.shape !== 'roundedRect' && region.shape !== 'circle') return null
  const bounds = standardLayoutRegionBounds(region)
  if (!bounds || !Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex > 3) return null
  if (![...startMm, ...currentMm].every(Number.isFinite)) return null
  const nextIndex = (edgeIndex + 1) % 4
  let resizedBounds: Ring
  if (region.shape === 'circle') {
    const center = midpoint(bounds[0]!, bounds[2]!)
    const edgeCenter = midpoint(bounds[edgeIndex]!, bounds[nextIndex]!)
    const axis: Point = [edgeCenter[0] - center[0], edgeCenter[1] - center[1]]
    const original: Point = [startMm[0] - center[0], startMm[1] - center[1]]
    const target: Point = [currentMm[0] - center[0], currentMm[1] - center[1]]
    const denominator = original[0] * axis[0] + original[1] * axis[1]
    if (!(denominator > 0)) return null
    const scale = (target[0] * axis[0] + target[1] * axis[1]) / denominator
    if (!(scale > 0) || !Number.isFinite(scale)) return null
    resizedBounds = scaleCircleBounds(bounds, center, scale)
  } else {
    const oppositeA = bounds[(edgeIndex + 3) % 4]!, oppositeB = bounds[(edgeIndex + 2) % 4]!
    const fixedCenter = midpoint(oppositeA, oppositeB)
    const edgeCenter = midpoint(bounds[edgeIndex]!, bounds[nextIndex]!)
    const axis: Point = [edgeCenter[0] - fixedCenter[0], edgeCenter[1] - fixedCenter[1]]
    const original: Point = [startMm[0] - fixedCenter[0], startMm[1] - fixedCenter[1]]
    const target: Point = [currentMm[0] - fixedCenter[0], currentMm[1] - fixedCenter[1]]
    const denominator = original[0] * axis[0] + original[1] * axis[1]
    if (!(denominator > 0)) return null
    const scale = (target[0] * axis[0] + target[1] * axis[1]) / denominator
    if (!(scale > 0) || !Number.isFinite(scale)) return null
    resizedBounds = bounds.map(([x, y]): Point => [x, y])
    resizedBounds[edgeIndex] = [oppositeA[0] + (bounds[edgeIndex]![0] - oppositeA[0]) * scale, oppositeA[1] + (bounds[edgeIndex]![1] - oppositeA[1]) * scale]
    resizedBounds[nextIndex] = [oppositeB[0] + (bounds[nextIndex]![0] - oppositeB[0]) * scale, oppositeB[1] + (bounds[nextIndex]![1] - oppositeB[1]) * scale]
  }
  if (!boundsFrame(resizedBounds)) return null
  const polygonMm = standardRingFromBounds(resizedBounds, region.shape)
  return polygonMm ? { ...region, polygonMm, boundsMm: resizedBounds, ellipseBoundsMm: undefined, wallOffsetsMm: undefined } : null
}

/** 矩形与内接椭圆互换；椭圆保存控制框，因此切回不会丢失原始四角。 */
export function toggleLayoutRegionShape(region: LayoutRegion): LayoutRegion | null {
  if (region.shape === 'rect') {
    const polygonMm = ellipseRingFromBounds(region.polygonMm)
    if (!polygonMm) return null
    return { ...region, shape: 'ellipse', polygonMm, ellipseBoundsMm: region.polygonMm.map(([x, y]): Point => [x, y]), wallOffsetsMm: undefined }
  }
  if (region.shape === 'ellipse') {
    const bounds = region.ellipseBoundsMm
    if (!bounds || !rectangleFrame(bounds, 2)) return null
    return { ...region, shape: 'rect', polygonMm: bounds.map(([x, y]): Point => [x, y]), ellipseBoundsMm: undefined, wallOffsetsMm: undefined }
  }
  return null
}

/** 椭圆角点缩放：缩放控制框后重新采样，二维显示与白模始终使用同一实际轮廓。 */
export function resizeLayoutRegionEllipse(region: LayoutRegion, vertexIndex: number, targetMm: [number, number]): LayoutRegion | null {
  if (region.shape !== 'ellipse' || !region.ellipseBoundsMm) return null
  const resized = resizeLayoutRegionRect({ ...region, shape: 'rect', polygonMm: region.ellipseBoundsMm, ellipseBoundsMm: undefined }, vertexIndex, targetMm)
  if (!resized) return null
  const polygonMm = ellipseRingFromBounds(resized.polygonMm)
  if (!polygonMm) return null
  return { ...region, shape: 'ellipse', polygonMm, ellipseBoundsMm: resized.polygonMm, wallOffsetsMm: undefined }
}

export function nextLayoutRegionName(regions: LayoutRegion[]): string {
  let index = regions.length + 1
  const names = new Set(regions.map(region => region.name))
  while (names.has('泡泡图 ' + index)) index++
  return '泡泡图 ' + index
}

/** 射线法点在环内（含边界容差 1e-6）。 */
export function pointInRing(ring: Ring, x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** 闭合多边形（≥3 点）点击加点：按点到线段距离找最近边，在该边两端之间插入点击点；<3 点按开放折线追加。 */
export function insertPointIntoNearestPolygonEdge<T extends { x: number; y: number }>(
  points: readonly T[],
  point: T,
): { points: T[]; index: number } {
  const index = points.length < 3 ? points.length : nearestPolygonEdgeIndex(points, point) + 1
  return { points: [...points.slice(0, index), point, ...points.slice(index)], index }
}

function nearestPolygonEdgeIndex(points: readonly { x: number; y: number }[], point: { x: number; y: number }): number {
  let bestIndex = 0
  let bestDistance = Infinity
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!
    const dx = b.x - a.x, dy = b.y - a.y
    const lengthSq = dx * dx + dy * dy
    const t = lengthSq ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq)) : 0
    const distance = Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
    if (distance < bestDistance) { bestDistance = distance; bestIndex = i }
  }
  return bestIndex
}

/** 拖绘矩形/椭圆时，按住 Shift 锁定正方形包围盒（正圆）。 */
export function constrainSquareEnd(
  start: { x: number; y: number },
  current: { x: number; y: number },
  lockSquare: boolean,
): { x: number; y: number } {
  if (!lockSquare) return current
  const dx = current.x - start.x
  const dy = current.y - start.y
  const side = Math.max(Math.abs(dx), Math.abs(dy))
  if (!side) return current
  return {
    x: start.x + (dx >= 0 ? side : -side),
    y: start.y + (dy >= 0 ? side : -side),
  }
}
