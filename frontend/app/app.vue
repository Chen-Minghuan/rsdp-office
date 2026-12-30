<script setup lang="ts">
import { projectBenchPath } from '~/utils/projectBenchRoutes'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { authEnabled } from '~/composables/useAuth'

const { isDataEntry, storageScope, user } = useAuth()
const store = useOfficeStore()
const workspace = useWorkspaceStore()
const sidebarCollapsed = useState('app-sidebar-collapsed', () => false)
const { isProjectBench, isProjectWorkflow, isDesignWorkflow, floorReady } = useWorkspaceNavigation()
// 应用外壳先决定挂载哪个页面，不能等 NuxtPage 渲染完成后才读取路由。
const router = useRouter()
const route = router.currentRoute
const isLoginPage = computed(() => route.value.name === 'login')
const isHomepage = computed(() => route.value.name === 'home')
const isSpatialWorkbench = computed(() => route.value.path === '/spatial-canvas')
const isProposalPage = computed(() => route.value.path === '/proposal')
const isProductCatalogPage = computed(() => route.value.path === '/products')
const isFavoritesPage = computed(() => route.value.path === '/favorites')
const isLocalProductPage = computed(() => route.value.path === '/products/local' || route.value.path.startsWith('/products/local/'))
const isProjectPage = computed(() => isProjectBench.value || isProjectWorkflow.value)
const pageKey = computed(() => route.value.path === '/proposal' ? '/proposal' : isProjectWorkflow.value ? workspace.currentFloorId : route.value.path)
const floorPending = computed(() => route.value.path !== '/proposal' && isProjectWorkflow.value &&
  (workspace.switching || (!!workspace.currentFloorId && !floorReady.value)))

async function initializeWorkspace() {
  if (isLoginPage.value || isDataEntry.value) return
  await workspace.init()
  if (!isProjectWorkflow.value || !workspace.initialized || workspace.switching) return
  if (!store.initialized) await store.init()
  else if (workspace.currentFloorId && store.workspaceId !== workspace.currentFloorId) {
    await store.activateFloor(workspace.currentFloorId)
  }
}
// 项目需求一旦可用就提前让 AI 预抽取决策卡答案，进入总览/点击按钮时直接复用后端缓存。
let decisionWarmupKey = ''
watchEffect(() => {
  const project = workspace.currentProject
  const canEdit = project && !project.auditView && (!authEnabled || user.value?.role === 'DEALER'
    || projectPermissionsFor(project, user.value?.userId).includes('EDIT'))
  if (isLoginPage.value || isDataEntry.value || !project?.requirementsRevision || !canEdit) return
  const { projectId, requirementsRevision: revision } = project
  const key = `${storageScope.value}:${projectId}:${revision}`
  if (decisionWarmupKey === key) return
  decisionWarmupKey = key
  void useWorkspaceApi().extractDecisionCard(projectId, revision).catch(() => {})
})
watch([() => route.value.query.floorId, () => workspace.initialized, () => workspace.switching], ([floorId, initialized, switching]) => {
  if (!initialized || switching || typeof floorId !== 'string') return
  if (floorId === workspace.currentFloorId) return
  if (workspace.projects.some(project => project.floors.some(floor => floor.floorId === floorId))) {
    if (isProjectWorkflow.value) void workspace.activateFloor(floorId)
    else workspace.selectFloorContext(floorId)
  } else if (isProjectPage.value) {
    void router.replace(projectBenchPath)
  }
})
watch(() => route.value.path, path => {
  sidebarCollapsed.value = path === '/proposal'
}, { immediate: true })
let priceRefreshTimer: number | undefined
function refreshPricing() {
  window.clearTimeout(priceRefreshTimer)
  if (!store.workspaceId || store.workspaceId !== workspace.currentFloorId) return
  if (route.value.name === 'proposal' && route.value.query.preview !== '1') void store.loadProductCatalog(true)
  else void store.refreshProductCatalog()
}

function schedulePriceRefresh() {
  // 合并本页保存、推送和返回前台时相邻的事件。切换账号、楼层或页面后丢弃旧请求。
  const scope = storageScope.value
  const floorId = workspace.currentFloorId
  const path = route.value.fullPath
  window.clearTimeout(priceRefreshTimer)
  priceRefreshTimer = window.setTimeout(() => {
    if (scope === storageScope.value && floorId === workspace.currentFloorId && path === route.value.fullPath) {
      refreshPricing()
    }
  }, 80)
}

// RSDP 报价按上海自然日生效，浏览器所在时区可能不同。
const dayMs = 24 * 60 * 60 * 1000
const shanghaiOffsetMs = 8 * 60 * 60 * 1000
let midnightTimer: number | undefined
let nextMidnight = 0
function schedulePriceCheck() {
  window.clearTimeout(midnightTimer)
  const now = Date.now()
  const delay = dayMs - (now + shanghaiOffsetMs) % dayMs
  nextMidnight = now + delay
  midnightTimer = window.setTimeout(recheckPricing, delay)
}
function recheckPricing() {
  if (document.hidden) return
  const crossedMidnight = Date.now() >= nextMidnight
  schedulePriceCheck()
  if (isLoginPage.value || isDataEntry.value || workspace.switching) return
  // 跨日时必须立即作废昨天仍在途的查询。
  if (crossedMidnight) refreshPricing()
  else if (store.catalogStatus !== 'loading') schedulePriceRefresh()
}
onMounted(() => {
  void initializeWorkspace()
  schedulePriceCheck()
  document.addEventListener('visibilitychange', recheckPricing)
  window.addEventListener('focus', recheckPricing)
  window.addEventListener('office:pricing-changed', schedulePriceRefresh)
})
onBeforeUnmount(() => {
  window.clearTimeout(midnightTimer)
  window.clearTimeout(priceRefreshTimer)
  document.removeEventListener('visibilitychange', recheckPricing)
  window.removeEventListener('focus', recheckPricing)
  window.removeEventListener('office:pricing-changed', schedulePriceRefresh)
})
watch(() => route.value.name === 'proposal' && route.value.query.preview !== '1', entering => {
  if (entering && floorReady.value) recheckPricing()
})
watch([() => route.value.path, isProjectWorkflow], () => { void initializeWorkspace() })
</script>

<template>
  <NuxtPage v-if="isLoginPage || isHomepage" />
  <div v-else :class="isSpatialWorkbench ? '' : 'flex h-dvh min-h-[600px] flex-col overflow-hidden bg-white text-ink'">
    <AppTopbar v-if="!isSpatialWorkbench" :inert="store.canvasCartBusy" />
    <div v-if="store.canvasCartBusy" role="status" class="absolute left-1/2 top-4 z-50 -translate-x-1/2 rounded-md bg-white px-4 py-2 text-xs shadow">正在提交画布和选品…</div>
    <NotifyHost class="fixed left-1/2 top-14 z-50 -translate-x-1/2" :scope-ids="['canvas-cart', 'canvas-annotation', 'product-canvas']" />
    <div :inert="store.canvasCartBusy" :class="isSpatialWorkbench ? '' : 'flex flex-1 min-h-0 flex-col md:flex-row'">
      <AppSidebar v-if="!isSpatialWorkbench && !isProductCatalogPage && !isFavoritesPage && !isLocalProductPage" :collapsible="isProposalPage" />
      <main :class="isSpatialWorkbench ? '' : 'flex flex-1 flex-col min-w-0 min-h-0 overflow-y-auto'">
        <div v-if="floorPending" class="grid flex-1 place-items-center text-sm text-muted">正在加载当前楼层…</div>
        <ProjectEmptyState v-else-if="isDesignWorkflow && !workspace.currentFloorId" />
        <NuxtPage v-else :key="pageKey" />
      </main>
    </div>
  </div>
</template>
