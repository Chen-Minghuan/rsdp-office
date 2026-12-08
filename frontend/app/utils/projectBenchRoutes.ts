export const projectBenchPath = '/workspace/project-bench'
export const homepagePath = '/home'

export function projectDrawingRoute(floorId?: string) {
  return { path: projectBenchPath, query: floorId ? { floorId } : { view: 'drawing' } }
}

export function projectOverviewRoute(floorId: string) {
  return { path: projectBenchPath, query: { view: 'overview', floorId } }
}

/** 从空间核对进入产品选型时需要保留的上下文，避免刷新后丢失图纸版本或效果图实验参数。 */
const productSchemeContextKeys = ['analysisId', 'renderExperiment'] as const

/**
 * 所有“进入排版/使用模板”入口统一落到产品选型工作区。
 * 传入当前路由 query 时，保留识别版本和效果图实验参数。
 */
export function productSchemeRoute(floorId?: string, zoneId?: string, context?: Record<string, unknown>) {
  const query: Record<string, string> = { mode: 'design', view: 'products' }
  if (floorId) query.floorId = floorId
  if (zoneId) query.zoneId = zoneId
  for (const key of productSchemeContextKeys) {
    const value = context?.[key]
    if (typeof value === 'string' && value) query[key] = value
  }
  return { path: '/canvas', query }
}
