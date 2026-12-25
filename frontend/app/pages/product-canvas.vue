<script setup lang="ts">
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { authEnabled } from '~/composables/useAuth'

const store = useOfficeStore()
const workspace = useWorkspaceStore()
const route = useRoute()
const router = useRouter()
const { user } = useAuth()
const { floorReady } = useWorkspaceNavigation()

const showRenderPreview = ref(false)
const requestForCanvas = computed(() => ({
  path: '/canvas',
  query: {
    mode: 'design',
    view: 'products',
    ...(workspace.currentFloorId ? { floorId: workspace.currentFloorId } : {}),
    ...(targetZoneId.value ? { zoneId: targetZoneId.value } : {}),
  },
}))

const canvasReadOnly = computed(() => !!workspace.currentProject?.auditView)
const canEdit = computed(() => !authEnabled || user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, user.value?.userId).includes('EDIT'))
const readonly = computed(() => canvasReadOnly.value || !canEdit.value)

function validZoneId(id: unknown): id is string {
  return typeof id === 'string' && store.zones.some(zone => zone.id === id)
}
// 地址指定空间优先，其次沿用最近设计空间、空间树当前空间，最后落到首个空间。
const targetZoneId = computed(() => {
  const requested = route.query.zoneId
  if (validZoneId(requested)) return requested
  if (validZoneId(store.designZoneId)) return store.designZoneId
  if (validZoneId(store.activeZoneId)) return store.activeZoneId
  return store.zones[0]?.id || ''
})
const zone = computed(() => store.zones.find(item => item.id === targetZoneId.value) || null)
const storeReady = computed(() => floorReady.value && store.initialized
  && !!workspace.currentFloorId && store.workspaceId === workspace.currentFloorId)
const blocker = computed(() => {
  if (!storeReady.value || !targetZoneId.value) return ''
  return store.zoneEntryBlocker(targetZoneId.value) || ''
})
const designReady = computed(() => storeReady.value && !!zone.value && !blocker.value
  && store.canvasMode === 'design' && store.designZoneId === targetZoneId.value)

const whiteModelShow = computed({
  get: () => designReady.value,
  set: (value: boolean) => {
    if (!value && designReady.value) void router.push(requestForCanvas.value)
  },
})

function syncQuery(zoneId: string) {
  if (!zoneId || route.query.zoneId === zoneId) return
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(route.query)) {
    if (typeof value === 'string') query[key] = value
  }
  if (workspace.currentFloorId) query.floorId = workspace.currentFloorId
  query.zoneId = zoneId
  void router.replace({ path: route.path, query })
}

watch(
  [floorReady, () => store.initialized, () => store.workspaceId, () => store.canvasMode,
    () => store.designZoneId, targetZoneId, () => zone.value?.id, () => route.query.zoneId, blocker],
  () => {
    if (!storeReady.value) return
    const zoneId = targetZoneId.value
    if (!zoneId) return
    if (store.canvasMode === 'design' && store.designZoneId === zoneId) {
      syncQuery(zoneId)
      return
    }
    if (blocker.value) return
    if (store.enterDesign(zoneId)) syncQuery(zoneId)
  },
  { immediate: true },
)

function locateToCanvas(id: string) {
  if (!id) return
  void router.push({ ...requestForCanvas.value, query: { ...requestForCanvas.value.query, select: id } })
}
</script>

<template>
  <section class="product-canvas-page" data-testid="product-canvas-page">
    <div v-if="!storeReady" class="product-canvas-state" data-testid="product-canvas-loading">
      <p>正在加载产品画布，请稍候。</p>
    </div>
    <div v-else-if="!store.zones.length" class="product-canvas-state" data-testid="product-canvas-empty">
      <span class="product-canvas-state-icon"><AppIcon name="cube" size="7" /></span>
      <h1>当前楼层暂无空间</h1>
      <p>请先在空间编辑中创建或识别空间，再进入产品画布查看 3D 场景。</p>
      <NuxtLink :to="{ path: '/canvas', query: workspace.currentFloorId ? { floorId: workspace.currentFloorId } : {} }" class="product-canvas-link">前往空间编辑</NuxtLink>
    </div>
    <div v-else-if="blocker" class="product-canvas-state" data-testid="product-canvas-blocked">
      <span class="product-canvas-state-icon"><AppIcon name="cube" size="7" /></span>
      <h1>{{ zone?.name || '当前空间' }} 暂不能进入产品画布</h1>
      <p>{{ blocker }}</p>
      <NuxtLink :to="{ path: '/canvas', query: { floorId: workspace.currentFloorId, ...(targetZoneId ? { zoneId: targetZoneId } : {}) } }" class="product-canvas-link">前往空间编辑处理</NuxtLink>
    </div>
    <template v-else-if="designReady">
      <OfficeCanvasWhiteModelPreview
        v-model:show="whiteModelShow"
        :zone-id="targetZoneId"
        :readonly="readonly"
        inline
        show-ai-render
        remember-view
        @ai-render="showRenderPreview = true"
        @locate="locateToCanvas"
      />
      <OfficeCanvasRenderPreviewDialog v-model:show="showRenderPreview" :formal="false" :can-generate="canEdit && !canvasReadOnly" />
    </template>
    <div v-else class="product-canvas-state" data-testid="product-canvas-loading">
      <p>正在进入空间 3D 场景，请稍候。</p>
    </div>
  </section>
</template>

<style scoped>
.product-canvas-page { display: flex; flex: 1; min-height: 0; min-width: 0; flex-direction: column; }
.product-canvas-state { display: flex; flex: 1; min-height: 100%; padding: 48px 28px; align-items: center; justify-content: center; flex-direction: column; gap: 10px; text-align: center; }
.product-canvas-state-icon { display: inline-grid; place-items: center; width: 60px; height: 60px; border-radius: 16px; background: var(--color-accent-tint); color: var(--color-accent); }
.product-canvas-state h1 { font-size: 18px; font-weight: 800; letter-spacing: -.02em; }
.product-canvas-state p { max-width: 460px; font-size: 12px; line-height: 1.7; color: #958d84; }
.product-canvas-link { display: inline-flex; align-items: center; padding: 8px 14px; border: 1px solid var(--color-accent-line); background: #fff; color: var(--color-accent-ink); font-size: 12px; font-weight: 600; }
</style>
