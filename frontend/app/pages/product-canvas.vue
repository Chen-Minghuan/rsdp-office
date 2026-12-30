<script setup lang="ts">
import { productCanvasRoute, productSchemeRoute } from '~/utils/projectBenchRoutes'

const store = useOfficeStore()
const workspace = useWorkspaceStore()
const route = useRoute()
const router = useRouter()
const { floorReady } = useWorkspaceNavigation()

const activeZoneId = ref('')
const entryError = ref('')
const readOnly = computed(() => !store.canEditCurrentFloor)
const requestedZoneId = computed(() => typeof route.query.zoneId === 'string' ? route.query.zoneId : '')
const formal = computed(() => route.query.render === 'formal')
const previewId = computed(() => formal.value && typeof route.query.previewId === 'string' ? route.query.previewId : undefined)
const currentConfirmation = useCurrentProposalConfirmation(computed(() =>
  formal.value && floorReady.value && !!activeZoneId.value && !readOnly.value))

function designRoute(furnitureId?: string) {
  const target = productSchemeRoute(store.workspaceId, activeZoneId.value, route.query)
  return { ...target, query: { ...target.query, furnitureId } }
}

function openConcept() {
  void router.push(productCanvasRoute(store.workspaceId, activeZoneId.value, route.query, 'concept'))
}

function leaveRender() {
  void router.push(formal.value ? designRoute() : productCanvasRoute(store.workspaceId, activeZoneId.value, route.query))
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
      return
    }
  }

  if ((store.canvasMode !== 'design' || store.designZoneId !== targetZoneId) && !store.enterDesign(targetZoneId)) {
    activeZoneId.value = ''
    entryError.value = store.zoneEntryBlocker(targetZoneId) || '无法进入所选空间，请返回空间编辑重试。'
    return
  }

  activeZoneId.value = targetZoneId
  entryError.value = ''
  if (requestedZoneId.value !== targetZoneId || typeof route.query.floorId !== 'string') {
    void router.replace({
      path: '/product-canvas',
      query: { ...route.query, floorId: workspace.currentFloorId || store.workspaceId, zoneId: targetZoneId },
    })
  }
}, { immediate: true })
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
    <OfficeCanvasRenderPreview
      v-else-if="activeZoneId && (formal || route.query.render === 'concept')"
      :key="JSON.stringify([store.workspaceId, activeZoneId, formal, previewId])"
      :formal="formal"
      :can-generate="!readOnly"
      :confirmation-id="currentConfirmation"
      :initial-preview-id="previewId"
      @back="leaveRender"
    />
    <OfficeCanvasWhiteModelPreview
      v-else-if="activeZoneId"
      :zone-id="activeZoneId"
      :readonly="readOnly"
      default-finish="slate"
      default-photo-view="eye"
      persist-camera-view
      @close="router.push(designRoute())"
      @confirm-view="openConcept"
      @locate="router.push(designRoute($event))"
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
