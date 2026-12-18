/** 共享缩放控件与按钮/滚轮统一的缩放范围（相对适屏倍率的百分比，PR #41 评审）。 */
export const CANVAS_ZOOM_MIN_PERCENT = 10
export const CANVAS_ZOOM_MAX_PERCENT = 500

import type { OfficeObject, ZoneObject } from '~/types/office'
import type { FloorPlanDrawingBounds } from '~/types/floorPlan'
import { polygonBoundsMm } from '~/utils/floorPlan'

/** A view filters the scene without deleting or relocating design data. */
export function canvasObjectsForView(objects: OfficeObject[], mode: 'overview' | 'design', zoneId: string | null): OfficeObject[] {
  if (mode === 'overview') return objects
  if (!zoneId || !objects.some(object => object.kind === 'zone' && object.id === zoneId)) return []
  return objects.filter(object => object.kind === 'zone' ? object.id === zoneId : 'zoneId' in object && object.zoneId === zoneId)
}

type CanvasBoundsSource = Pick<ZoneObject, 'x' | 'y' | 'w' | 'h' | 'polygon'>

export function canvasZoneBounds(zone: CanvasBoundsSource) {
  return polygonBoundsMm(zone.polygon) || { minX: zone.x, minY: zone.y, maxX: zone.x + zone.w, maxY: zone.y + zone.h }
}

/** The preview's source bounds in the canvas's millimetre, Y-down coordinate system. */
export function canvasDrawingRect(bounds: FloorPlanDrawingBounds, scale: number, sourceYAxis?: string) {
  if (!Number.isFinite(scale) || scale <= 0 || !(bounds.maxX > bounds.minX && bounds.maxY > bounds.minY)) return null
  return {
    x: bounds.minX * scale,
    y: (sourceYAxis === 'up' ? -bounds.maxY : bounds.minY) * scale,
    w: (bounds.maxX - bounds.minX) * scale,
    h: (bounds.maxY - bounds.minY) * scale,
  }
}

/** Camera values are screen pixels; all bounds and geometry remain in world units. */
export function fitCanvasZone(zone: CanvasBoundsSource, world: { minX: number; minY: number; width: number; height: number }, viewportWidth: number, viewportHeight: number, padding = 80, rotation = 0) {
  const bounds = canvasZoneBounds(zone)
  const angle = rotation * Math.PI / 180
  const w = bounds.maxX - bounds.minX + padding * 2, h = bounds.maxY - bounds.minY + padding * 2
  const spanX = Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * h
  const spanY = Math.abs(Math.sin(angle)) * w + Math.abs(Math.cos(angle)) * h
  const offset = rotateCanvasVector({ x: world.width / 2 - ((bounds.minX + bounds.maxX) / 2 - world.minX), y: world.height / 2 - ((bounds.minY + bounds.maxY) / 2 - world.minY) }, rotation)
  const zoom = Math.max(0.00001, Math.min(1.6,
    (viewportWidth - 40) / spanX,
    (viewportHeight - 40) / spanY))
  return {
    zoom,
    panX: offset.x * zoom,
    panY: offset.y * zoom,
  }
}

export function rotateCanvasVector(point: { x: number; y: number }, degrees: number) {
  const angle = degrees * Math.PI / 180
  return { x: point.x * Math.cos(angle) - point.y * Math.sin(angle), y: point.x * Math.sin(angle) + point.y * Math.cos(angle) }
}

/** 场景视图按 90° 步进旋转；奇数次旋转后屏幕水平/垂直对应另一根画布轴。 */
export function canvasMirrorAxisForView(axis: 'x' | 'y', viewRotation = 0): 'x' | 'y' {
  return Math.abs(Math.round(viewRotation / 90)) % 2 === 1 ? (axis === 'x' ? 'y' : 'x') : axis
}

/** Project world geometry into viewport pixels using the canvas camera. */
export function canvasWorldToScreen(point: { x: number; y: number }, viewport: { width: number; height: number }, world: { minX: number; minY: number; width: number; height: number }, camera: { zoom: number; panX: number; panY: number }, rotation = 0) {
  const local = rotateCanvasVector({
    x: point.x - world.minX - world.width / 2,
    y: point.y - world.minY - world.height / 2,
  }, rotation)
  return {
    x: viewport.width / 2 + camera.panX + local.x * camera.zoom,
    y: viewport.height / 2 + camera.panY + local.y * camera.zoom,
  }
}

/** Pointer inversion uses the same center/rotation as CSS; pan remains in screen pixels. */
export function canvasPointerWorld(point: { x: number; y: number }, viewport: { width: number; height: number }, world: { minX: number; minY: number; width: number; height: number }, camera: { zoom: number; panX: number; panY: number }, rotation = 0) {
  const local = rotateCanvasVector({ x: (point.x - viewport.width / 2 - camera.panX) / camera.zoom, y: (point.y - viewport.height / 2 - camera.panY) / camera.zoom }, -rotation)
  return { x: local.x + world.minX + world.width / 2, y: local.y + world.minY + world.height / 2 }
}

/** 框选判定：exact=true 时仅完整包围才选中；false 时相交即选中。 */
export function rectMatchesMarquee(
  rect: { x: number; y: number; w: number; h: number },
  bounds: { left: number; right: number; top: number; bottom: number },
  exact = false,
): boolean {
  return exact
    ? rect.x >= bounds.left && rect.x + rect.w <= bounds.right && rect.y >= bounds.top && rect.y + rect.h <= bounds.bottom
    : rect.x < bounds.right && rect.x + rect.w > bounds.left && rect.y < bounds.bottom && rect.y + rect.h > bounds.top
}
