/**
 * 空间核对页底图测距：量底图上任意两点（桌椅图案等）的实际尺寸。
 * 采点与尺寸校准共用链路：已校准场景点坐标即毫米（WORLD_MM），未校准为源像素、不给读数。
 * 轴向分量取绝对值，与 y 轴朝向无关。
 */

export type MeasureAxis = 'horizontal' | 'vertical' | null

export interface MeasurePoint {
  x: number
  y: number
}

/** 第二点接近水平/垂直时吸附到起点所在轴；tolerance 为场景单位（屏幕 8px 换算）。 */
export function snapAxisPoint(start: MeasurePoint, point: MeasurePoint, tolerance: number): { point: MeasurePoint; axis: MeasureAxis } {
  const dx = point.x - start.x, dy = point.y - start.y
  if (Math.abs(dy) <= tolerance && Math.abs(dx) > tolerance) return { point: { x: point.x, y: start.y }, axis: 'horizontal' }
  if (Math.abs(dx) <= tolerance && Math.abs(dy) > tolerance) return { point: { x: start.x, y: point.y }, axis: 'vertical' }
  return { point, axis: null }
}

export function measureAxis(a: MeasurePoint, b: MeasurePoint): MeasureAxis {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y)
  if (dx < 1e-6 && dy >= 1e-6) return 'vertical'
  if (dy < 1e-6 && dx >= 1e-6) return 'horizontal'
  return null
}

function mm(value: number): string {
  return Math.round(value).toLocaleString()
}

/** 读数：吸轴时给单向长度，斜向给宽深分量与斜距。 */
export function measureText(a: MeasurePoint, b: MeasurePoint): string {
  const width = Math.abs(b.x - a.x), depth = Math.abs(b.y - a.y)
  const length = Math.hypot(width, depth)
  return measureAxis(a, b) ? `${mm(length)} mm` : `宽 ${mm(width)} × 深 ${mm(depth)} mm · 斜距 ${mm(length)} mm`
}
