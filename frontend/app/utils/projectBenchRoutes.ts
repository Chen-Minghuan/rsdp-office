export const projectBenchPath = '/workspace/project-bench'
export const homepagePath = '/home'

export function isRenderPage(route: { path: string; query: Record<string, unknown> }) {
  return route.path === '/product-canvas' && (route.query.render === 'concept' || route.query.render === 'formal')
}

export function projectOverviewRoute(floorId: string) {
  return { path: projectBenchPath, query: { view: 'overview', floorId } }
}

/** 从空间核对进入产品选型时需要保留的上下文，避免刷新后丢失图纸版本或效果图实验参数。 */
const productSchemeContextKeys = ['analysisId', 'renderExperiment'] as const

function designContext(floorId?: string, zoneId?: string, context?: Record<string, unknown>) {
  const query: Record<string, string> = {}
  if (floorId) query.floorId = floorId
  if (zoneId) query.zoneId = zoneId
  for (const key of productSchemeContextKeys) {
    const value = context?.[key]
    if (typeof value === 'string' && value) query[key] = value
  }
  return query
}

export function productSchemeRoute(floorId?: string, zoneId?: string, context?: Record<string, unknown>) {
  return { path: '/canvas', query: { mode: 'design', view: 'products', ...designContext(floorId, zoneId, context) } }
}

export function productCanvasRoute(floorId?: string, zoneId?: string, context?: Record<string, unknown>, render?: 'concept' | 'formal', previewId?: string) {
  const query = designContext(floorId, zoneId, context)
  if (render) query.render = render
  if (render === 'formal' && previewId) query.previewId = previewId
  return { path: '/product-canvas', query }
}
