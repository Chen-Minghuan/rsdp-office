<script setup lang="ts">
const store = useOfficeStore()
const workspace = useWorkspaceStore()
const route = useRoute()
const router = useRouter()
const { floorReady } = useWorkspaceNavigation()

const activeZoneId = ref('')
const entryError = ref('')
const showPreview = ref(true)
const showRenderPreview = ref(false)
const readOnly = computed(() => !store.canEditCurrentFloor)
const requestedZoneId = computed(() => typeof route.query.zoneId === 'string' ? route.query.zoneId : '')

function designRoute(furnitureId?: string) {
  return {
    path: '/canvas',
    query: {
      floorId: workspace.currentFloorId || store.workspaceId || undefined,
      mode: 'design',
      view: 'products',
      zoneId: activeZoneId.value,
      furnitureId: furnitureId || undefined,
    },
  }
}

function returnToDesign() {
  void router.push(designRoute())
}

function onPreviewShow(value: boolean) {
  showPreview.value = value
  if (!value) returnToDesign()
}

watch([floorReady, requestedZoneId, () => store.workspaceId], ([ready]) => {
  if (!ready) {
    activeZoneId.value = ''
    entryError.value = ''
    return
  }

  const explicitZoneId = requestedZoneId.value
  let targetZoneId = explicitZoneId
  if (explicitZoneId) {
    const zoneExists = store.zones.some(zone => zone.id === explicitZoneId)
    const blocker = zoneExists ? store.zoneEntryBlocker(explicitZoneId) : '所选空间不存在或已被删除，请返回空间编辑重新选择。'
    if (blocker) {
      activeZoneId.value = ''
      entryError.value = blocker
      showRenderPreview.value = false
      return
    }
  } else {
    const candidates = [store.designZoneId, store.activeZoneId, ...store.zones.map(zone => zone.id)]
    targetZoneId = candidates.find((id): id is string => !!id && !store.zoneEntryBlocker(id)) || ''
    if (!targetZoneId) {
      activeZoneId.value = ''
      entryError.value = store.zones.length
        ? '当前楼层暂无可进入产品画布的空间，请先完成图纸比例校准与空间复核。'
        : '当前楼层还没有空间，请先返回空间编辑识别或创建空间。'
      showRenderPreview.value = false
      return
    }
  }

  if ((store.canvasMode !== 'design' || store.designZoneId !== targetZoneId) && !store.enterDesign(targetZoneId)) {
    activeZoneId.value = ''
    entryError.value = store.zoneEntryBlocker(targetZoneId) || '无法进入所选空间，请返回空间编辑重试。'
    showRenderPreview.value = false
    return
  }

  if (activeZoneId.value !== targetZoneId) showRenderPreview.value = false
  activeZoneId.value = targetZoneId
  entryError.value = ''
  if (requestedZoneId.value !== targetZoneId || typeof route.query.floorId !== 'string') {
    void router.replace({
      path: '/product-canvas',
      query: { ...route.query, floorId: workspace.currentFloorId || store.workspaceId, zoneId: targetZoneId },
    })
  }
}, { immediate: true, flush: 'post' })
</script>

<template>
  <section class="product-canvas-page" data-testid="product-canvas-page">
    <div v-if="!floorReady" class="product-canvas-state" role="status">
      <AppIcon name="cube" size="8" />
      <p>正在加载当前楼层的产品画布…</p>
    </div>
    <div v-else-if="entryError" class="product-canvas-state" data-testid="product-canvas-entry-error">
      <AppIcon name="cube" size="8" />
      <h1>产品画布</h1>
      <p role="alert">{{ entryError }}</p>
      <NuxtLink :to="{ path: '/canvas', query: { floorId: workspace.currentFloorId || undefined } }">返回空间编辑</NuxtLink>
    </div>
    <OfficeCanvasWhiteModelPreview
      v-else-if="activeZoneId"
      :show="showPreview"
      :zone-id="activeZoneId"
      :readonly="readOnly"
      :show-ai-action="true"
      :show-viewpoint-controls="true"
      default-finish="slate"
      default-photo-view="eye"
      inline
      @update:show="onPreviewShow"
      @ai-render="showRenderPreview = true"
      @locate="router.push(designRoute($event))"
    />
    <OfficeCanvasRenderPreviewDialog
      v-if="activeZoneId"
      v-model:show="showRenderPreview"
      :can-generate="!readOnly"
    />
  </section>
</template>

<style scoped>
.product-canvas-page { display: flex; flex: 1; width: 100%; height: 100%; min-height: 0; overflow: hidden; background: #faf8f5; }
.product-canvas-state { display: flex; width: min(460px, calc(100% - 40px)); margin: auto; padding: 36px 28px; flex-direction: column; align-items: center; gap: 12px; border: 1px solid var(--color-line); border-radius: 16px; background: #fff; color: var(--color-muted); text-align: center; }
.product-canvas-state h1 { color: var(--color-ink); font-size: 20px; font-weight: 800; }
.product-canvas-state p { font-size: 13px; line-height: 1.7; }
.product-canvas-state a { margin-top: 4px; padding: 8px 16px; border: 1px solid var(--color-line); border-radius: 8px; color: var(--color-ink); font-size: 12px; }
</style>
