/**
 * 空间核对页逐点连线与底图测距共用的轴向判断。
 * 采点坐标为场景单位；吸轴容差由调用方按屏幕 8px 换算。
 */

export type MeasureAxis = 'horizontal' | 'vertical' | null

export interface MeasurePoint {
  x: number
  y: number
}

/** 下一点接近水平/垂直时吸附到上一点所在轴。 */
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
