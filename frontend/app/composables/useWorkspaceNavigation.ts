import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'
import { productCanvasRouteQuery } from '~/utils/productCanvas'

export function useWorkspaceNavigation() {
  const route = useRouter().currentRoute
  const store = useOfficeStore()
  const workspace = useWorkspaceStore()
  const isProjectBench = computed(() => route.value.name === 'workspace-project-bench' || route.value.path.replace(/\/$/, '') === projectBenchPath)
  const isProjectOverview = computed(() => isProjectBench.value && route.value.query.view === 'overview')
  const isDesignWorkflow = computed(() => ['canvas', 'proposal', 'agent', 'product-canvas'].includes(String(route.value.name)) || ['/canvas', '/proposal', '/agent', '/product-canvas'].includes(route.value.path))
  const isProjectWorkflow = computed(() => isProjectOverview.value || isDesignWorkflow.value)
  const floorReady = computed(() => {
    const floorId = workspace.currentFloorId
    const requestedFloorId = route.value.query.floorId
    return !!floorId && !workspace.switching && store.initialized && store.workspaceId === floorId
      && (typeof requestedFloorId !== 'string' || requestedFloorId === floorId)
  })

  const links = computed(() => {
    const floorId = workspace.currentFloorId || undefined
    const productCanvasQuery = productCanvasRouteQuery({
      projectId: workspace.currentProjectId || undefined,
      floorId,
      zoneId: store.designZoneId || store.activeZoneId || undefined,
    })
    return [
      { id: 'products', label: '产品库', to: '/products', pending: false },
      { id: 'workbench', label: '项目工作台', to: floorId ? projectOverviewRoute(floorId) : projectBenchPath, pending: false },
      { id: 'space', label: '空间编辑', to: { path: '/canvas', query: { floorId } }, pending: false },
      { id: 'productCanvas', label: '产品画布', to: { path: '/product-canvas', query: productCanvasQuery }, pending: false },
      { id: 'proposalBook', label: '提案册', to: { path: '/proposal-book', query: { floorId } }, pending: false },
      { id: 'proposal', label: '全案清单', to: { path: '/proposal', query: { floorId } }, pending: false },
    ]
  })
  const activeLink = computed(() => {
    const { name, path } = route.value
    if (isProjectBench.value) return 'workbench'
    if (name === 'proposal-book' || path === '/proposal-book' || path.startsWith('/proposal-book/')) return 'proposalBook'
    if (String(name).startsWith('products') || path === '/products' || path.startsWith('/products/')) return 'products'
    if (name === 'proposal' || path === '/proposal') return 'proposal'
    if (name === 'product-canvas' || path === '/product-canvas' || path.startsWith('/product-canvas/')) return 'productCanvas'
    if (name === 'canvas' || path === '/canvas' || name === 'agent' || path === '/agent') return 'space'
  })

  return { isProjectBench, isProjectOverview, isDesignWorkflow, isProjectWorkflow, floorReady, links, activeLink }
}
