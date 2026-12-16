import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'

export function useWorkspaceNavigation() {
  const route = useRouter().currentRoute
  const store = useOfficeStore()
  const workspace = useWorkspaceStore()
  const isProjectBench = computed(() => route.value.name === 'workspace-project-bench' || route.value.path.replace(/\/$/, '') === projectBenchPath)
  const isProjectOverview = computed(() => isProjectBench.value && route.value.query.view === 'overview')
  const isProjectDrawing = computed(() => isProjectBench.value
    && !isProjectOverview.value
    && (typeof route.value.query.floorId === 'string' || route.value.query.view === 'drawing'))
  const isDesignWorkflow = computed(() => ['canvas', 'proposal', 'agent'].includes(String(route.value.name)) || ['/canvas', '/proposal', '/agent'].includes(route.value.path))
  const isProjectWorkflow = computed(() => isProjectOverview.value || isProjectDrawing.value || isDesignWorkflow.value)
  const floorReady = computed(() => {
    const floorId = workspace.currentFloorId
    const requestedFloorId = route.value.query.floorId
    return !!floorId && !workspace.switching && store.initialized && store.workspaceId === floorId
      && (typeof requestedFloorId !== 'string' || requestedFloorId === floorId)
  })

  const links = computed(() => {
    const floorId = workspace.currentFloorId || undefined
    return [
      { id: 'workbench', label: '项目工作台', to: floorId ? projectOverviewRoute(floorId) : projectBenchPath },
      { id: 'products', label: '产品库', to: '/products' },
      { id: 'space', label: '空间编辑', to: { path: '/canvas', query: { floorId } } },
      { id: 'proposal', label: '项目清单', to: { path: '/proposal', query: { floorId } } },
    ]
  })
  const activeLink = computed(() => {
    const { name, path } = route.value
    if (isProjectBench.value) return 'workbench'
    if (String(name).startsWith('products') || path === '/products' || path.startsWith('/products/')) return 'products'
    if (name === 'proposal' || path === '/proposal') return 'proposal'
    if (name === 'canvas' || path === '/canvas' || name === 'agent' || path === '/agent') return 'space'
  })

  return { isProjectBench, isProjectDrawing, isProjectOverview, isDesignWorkflow, isProjectWorkflow, floorReady, links, activeLink }
}
