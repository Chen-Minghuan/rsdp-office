import type { FloorPlanAnalysisResponse } from '~/types/floorPlan'
import type { LayoutReference, LayoutReferenceEditing, LayoutReferenceMark, LayoutReferenceSpaceContext } from '~/types/layoutPlanning'
import type { ZoneObject } from '~/types/office'
import { canvasDrawingRect, canvasZoneBounds } from '~/utils/officeCanvasView'

/** 识别任务按 空间+图纸版本 键隔离，支持多空间并发。 */
export function layoutReferenceTaskKey(zoneId: string, analysisId: string, revision: number): string {
  return `${zoneId}:${analysisId}:${revision}`
}

/** 区域排版签名：识别启动时记录，结果到达时比对，防止旧结果覆盖飞行期间的新排版。 */
export function furnitureLayoutSignature(items: Array<{ id: string }>): string {
  return items.map(item => item.id).sort().join('|')
}

/** 深拷贝参考草稿：选中态与放置态不随任务持久化，家具标记及其证据完整保留。 */
export function cloneReferenceEditing(editing: LayoutReferenceEditing): LayoutReferenceEditing {
  return {
    zoneId: editing.zoneId,
    crop: editing.crop ? { ...editing.crop } : null,
    marks: editing.marks.map(mark => ({ ...mark })),
    selected: null,
    placement: null,
  }
}

/**
 * 识别提示用的实际尺度：裁图宽深始终使用世界毫米；房间宽深/面积为扣除障碍后的展示值。
 * 房间任一项缺失时只返回裁图两项，由后端保留比例、省略房间描述。
 */
export function referenceSpaceContext(
  crop: { w: number; h: number } | null,
  measurements: { width: number | null; depth: number | null; area: number | null },
): LayoutReferenceSpaceContext | null {
  if (!crop || !Number.isFinite(crop.w) || !Number.isFinite(crop.h) || crop.w <= 0 || crop.h <= 0) return null
  const context: LayoutReferenceSpaceContext = { cropWidthMm: crop.w, cropDepthMm: crop.h }
  const { width, depth, area } = measurements
  if (width == null || depth == null || area == null
    || !Number.isFinite(width) || !Number.isFinite(depth) || !Number.isFinite(area)
    || width <= 0 || depth <= 0 || area <= 0) return context
  return { ...context, roomWidthMm: width, roomDepthMm: depth, roomAreaM2: area }
}

/** 识别结果只允许落回启动时的空间几何、校准和图纸版本；同 ID 空间的后续编辑也会使旧结果失效。 */
export function layoutReferenceSourceSignature(plan: FloorPlanAnalysisResponse, zone: ZoneObject): string {
  // 布置区显隐、名称、主标记和墙距量测都不会改变可排区域。
  const activeRegionRings = (zone.layoutRegions || [])
    .filter(region => region.spaceId === zone.id && region.enabled)
    .map(region => JSON.stringify(region.polygonMm))
    .sort()
  return JSON.stringify([
    plan.analysisId, plan.analysisRevision || 1, plan.previewBounds || plan.drawingBounds || null,
    zone.id, zone.x, zone.y, zone.w, zone.h, zone.polygon, zone.mmPerSourceUnit,
    zone.sourceYAxis, zone.reviewUnit, zone.obstacles, activeRegionRings.length ? activeRegionRings : null,
  ])
}

export interface LayoutReferenceCropGeometry {
  sourceX: number
  sourceY: number
  sourceWidth: number
  sourceHeight: number
  outputWidth: number
  outputHeight: number
  crop: LayoutReference['crop']
}

export const LAYOUT_REFERENCE_MAX_EDGE_PX = 1280

/** 纯计算：空间外扩 120 mm，裁切到原图边界，输出最长边不超过 1280 px。 */
export function layoutReferenceCropGeometry(plan: FloorPlanAnalysisResponse, zone: ZoneObject, imageWidth: number, imageHeight: number): LayoutReferenceCropGeometry {
  const bounds = plan.previewBounds || plan.drawingBounds
  const scale = zone.mmPerSourceUnit
  if (!bounds || !scale || scale <= 0 || zone.reviewUnit !== 'mm') throw new Error('当前图纸没有与毫米画布对齐的可用底图')
  if (!Number.isFinite(imageWidth) || !Number.isFinite(imageHeight) || imageWidth <= 0 || imageHeight <= 0) throw new Error('底图尺寸无效')
  const world = canvasDrawingRect(bounds, scale, zone.sourceYAxis)
  if (!world) throw new Error('底图范围无效')
  const { x: left, y: top, w: worldW, h: worldH } = world
  const zoneBounds = canvasZoneBounds(zone)
  const margin = 120
  const x1 = Math.max(0, Math.floor((zoneBounds.minX - margin - left) / worldW * imageWidth))
  const y1 = Math.max(0, Math.floor((zoneBounds.minY - margin - top) / worldH * imageHeight))
  const x2 = Math.min(imageWidth, Math.ceil((zoneBounds.maxX + margin - left) / worldW * imageWidth))
  const y2 = Math.min(imageHeight, Math.ceil((zoneBounds.maxY + margin - top) / worldH * imageHeight))
  if (x2 <= x1 || y2 <= y1) throw new Error('当前空间不在底图范围内')
  const sourceWidth = x2 - x1, sourceHeight = y2 - y1
  const resize = Math.min(1, LAYOUT_REFERENCE_MAX_EDGE_PX / Math.max(sourceWidth, sourceHeight))
  return {
    sourceX: x1,
    sourceY: y1,
    sourceWidth,
    sourceHeight,
    outputWidth: Math.max(1, Math.round(sourceWidth * resize)),
    outputHeight: Math.max(1, Math.round(sourceHeight * resize)),
    crop: {
      x: left + x1 / imageWidth * worldW,
      y: top + y1 / imageHeight * worldH,
      w: sourceWidth / imageWidth * worldW,
      h: sourceHeight / imageHeight * worldH,
    },
  }
}

/** 浏览器侧解码与 PNG 生成；坐标和尺寸均由纯函数计算，便于无 DOM 回归。 */
export async function createLayoutReferenceCrop(plan: FloorPlanAnalysisResponse, zone: ZoneObject, original: Blob): Promise<{ upload: Blob; crop: LayoutReference['crop'] }> {
  const url = URL.createObjectURL(original)
  const image = new Image()
  image.src = url
  try { await image.decode() } finally { URL.revokeObjectURL(url) }
  const geometry = layoutReferenceCropGeometry(plan, zone, image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = geometry.outputWidth
  canvas.height = geometry.outputHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建裁图画布')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  const polygon = zone.polygon
  if (polygon && polygon.length >= 3) {
    context.save()
    context.beginPath()
    polygon.forEach(([wx, wy], index) => {
      const px = (wx - geometry.crop.x) / geometry.crop.w * geometry.outputWidth
      const py = (wy - geometry.crop.y) / geometry.crop.h * geometry.outputHeight
      if (index === 0) context.moveTo(px, py)
      else context.lineTo(px, py)
    })
    context.closePath()
    context.clip()
    context.drawImage(image, geometry.sourceX, geometry.sourceY, geometry.sourceWidth, geometry.sourceHeight, 0, 0, canvas.width, canvas.height)
    context.restore()
  } else {
    context.drawImage(image, geometry.sourceX, geometry.sourceY, geometry.sourceWidth, geometry.sourceHeight, 0, 0, canvas.width, canvas.height)
  }
  let upload = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
  if (!upload) upload = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!upload) throw new Error('无法生成裁图')
  return { upload, crop: geometry.crop }
}

/** 点到线段距离（用于房间多边形边界容差判断）。 */
function pointToSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-9) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** 射线法判断点是否在多边形内部或边界容差范围内（mm）。 */
export function pointInsideLayoutPolygon(px: number, py: number, polygon: Array<[number, number]>, toleranceMm = 20): boolean {
  if (polygon.length < 3) return true
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!
    const [xj, yj] = polygon[j]!
    if (pointToSegmentDistance(px, py, xi, yi, xj, yj) <= toleranceMm) return true
    const intersects = ((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)
    if (intersects) inside = !inside
  }
  return inside
}

/** 过滤中心点落在当前房间多边形外的识别标记（防止 L 形外接矩形带入隔壁房间家具）。 */
export function isLayoutReferenceMarkInsideZone(
  mark: LayoutReferenceMark,
  crop: LayoutReference['crop'],
  zone: Pick<ZoneObject, 'polygon'>,
): boolean {
  const polygon = zone.polygon
  if (!polygon || polygon.length < 3) return true
  const cx = crop.x + (mark.x + mark.width / 2) * crop.w
  const cy = crop.y + (mark.y + mark.depth / 2) * crop.h
  return Number.isFinite(cx) && Number.isFinite(cy) && pointInsideLayoutPolygon(cx, cy, polygon, 20)
}
