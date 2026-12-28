<script setup lang="ts">
import type { ProductCanvasBlocker, ProductCanvasBlockerCode } from '~/utils/productCanvas'
import {
  PRODUCT_CANVAS_READ_ONLY_MESSAGE,
  isCanvasSyncUnsaved,
  productCanvasDisplayItems,
  productCanvasEntryBlocker,
  productCanvasReadOnly,
  productCanvasReturnRoute,
  productCanvasRouteQuery,
  productCanvasSummary,
  resolveProductCanvasScheme,
  resolveProductCanvasZoneId,
} from '~/utils/productCanvas'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { authEnabled, useAuth } from '~/composables/useAuth'
import { money } from '~/utils/helpers'
import type { ProductCanvasContext } from '~/types/productCanvas'
import type { ProductCanvasBlockerDto } from '~/types/productCanvas'

const store = useOfficeStore()
const workspace = useWorkspaceStore()
const router = useRouter()
const route = useRoute()
const auth = useAuth()

const requestedFloorId = computed(() => {
  const queryFloor = typeof route.query.floorId === 'string' ? route.query.floorId : ''
  return queryFloor || workspace.currentFloorId || store.workspaceId || ''
})
const floorStoreReady = computed(() => !!requestedFloorId.value
  && workspace.currentFloorId === requestedFloorId.value
  && !workspace.switching
  && store.initialized
  && store.workspaceId === requestedFloorId.value)
const zones = computed(() => floorStoreReady.value ? store.zones : [])
const resolvedZoneId = computed(() => resolveProductCanvasZoneId(zones.value, route.query.zoneId, store.designZoneId || store.activeZoneId))
const zone = computed(() => zones.value.find(item => item.id === resolvedZoneId.value) || null)
const localFurniture = computed(() => zone.value ? store.furnitureForZone(zone.value.id) : [])
const floorOptions = computed(() => workspace.currentProject?.floors || [])
const currentFloorId = computed(() => workspace.currentFloorId || requestedFloorId.value)

const localReadOnly = computed(() => productCanvasReadOnly({
  authEnabled,
  auditView: !!workspace.currentProject?.auditView,
  role: auth.user.value?.role,
  hasEditPermission: projectPermissionsFor(workspace.currentProject, auth.user.value?.userId).includes('EDIT'),
}))

const context = ref<ProductCanvasContext | null>(null)
const contextError = ref('')
const contextLoading = ref(false)
let contextRequest = 0

async function loadContext() {
  const floorId = requestedFloorId.value
  const zoneId = resolvedZoneId.value
  if (!floorId || !zoneId || !floorStoreReady.value) {
    contextRequest++
    context.value = null
    contextError.value = ''
    contextLoading.value = false
    return
  }
  const requestId = ++contextRequest
  context.value = null
  contextError.value = ''
  contextLoading.value = true
  try {
    const data = await useOfficeApi().loadProductCanvas(floorId, zoneId, store.canvasRevision)
    if (requestId !== contextRequest) return
    context.value = data
    contextError.value = ''
  } catch (cause) {
    if (requestId !== contextRequest) return
    context.value = null
    contextError.value = cause instanceof Error ? cause.message : '产品画布载入失败，请稍后重试'
  } finally {
    if (requestId === contextRequest) contextLoading.value = false
  }
}
watch([floorStoreReady, requestedFloorId, resolvedZoneId, () => store.canvasRevision, () => store.syncState], () => { void loadContext() }, { immediate: true })

watch(
  [floorStoreReady, resolvedZoneId, () => context.value?.scheme?.activeSlot, () => workspace.currentProjectId],
  ([ready, zoneId, activeSlot]) => {
    if (!ready || !zoneId) return
    const next = productCanvasRouteQuery({
      projectId: workspace.currentProjectId,
      floorId: requestedFloorId.value,
      zoneId,
      slot: activeSlot || (typeof route.query.slot === 'string' ? route.query.slot : undefined),
    })
    const current = route.query
    const same = ['projectId', 'floorId', 'zoneId', 'slot'].every(key => String(current[key] || '') === String(next[key] || ''))
    if (!same) void router.replace({ path: '/product-canvas', query: next })
  },
  { immediate: true, deep: true },
)

const blocker = computed<ProductCanvasBlocker | null>(() => {
  if (zone.value && isCanvasSyncUnsaved(store)) {
    return productCanvasEntryBlocker({ zone: zone.value, furniture: localFurniture.value, unsaved: true })
  }
  const remote: ProductCanvasBlockerDto | null | undefined = context.value?.blocker
  if (remote) return { code: remote.code as ProductCanvasBlockerCode, message: remote.message }
  if (!zone.value) return null
  return productCanvasEntryBlocker({
    zone: zone.value,
    furniture: localFurniture.value,
    unsaved: isCanvasSyncUnsaved(store),
  })
})
const readOnly = computed(() => !!context.value?.readOnly || localReadOnly.value)
const scheme = computed(() => resolveProductCanvasScheme(context.value?.scheme || null))
const schemeLabel = computed(() => `当前有效方案：Plan ${scheme.value.activeSlot}${scheme.value.confirmed ? ' · 已确认' : ' · 未确认方案'}`)
const displayItems = computed(() => {
  if (context.value?.furniture?.length) {
    return context.value.furniture.map(item => ({
      id: item.id,
      label: item.label || '未命名家具',
      sizeText: `${Math.round(item.w)} × ${Math.round(item.h)} mm`,
      productId: item.productId || '',
      productName: item.productName || '',
      variantName: item.variantName || '',
      price: item.price,
      hasProduct: !!(item.productId || item.productName),
      layoutConfirmed: item.layoutConfirmed,
    }))
  }
  return productCanvasDisplayItems(localFurniture.value)
})
const summary = computed(() => productCanvasSummary(displayItems.value))
function goBack() {
  const floorId = currentFloorId.value || undefined
  const zoneId = resolvedZoneId.value || undefined
  const canEnterDesign = !!zoneId && !store.zoneEntryBlocker(zoneId)
  void router.push(productCanvasReturnRoute(floorId, zoneId, canEnterDesign))
}

function changeFloor(event: Event) {
  const nextFloorId = (event.target as HTMLSelectElement).value
  if (!nextFloorId || nextFloorId === currentFloorId.value) return
  void router.push({
    path: '/product-canvas',
    query: productCanvasRouteQuery({ projectId: workspace.currentProjectId, floorId: nextFloorId }),
  })
}

function changeRoom(event: Event) {
  const nextZoneId = (event.target as HTMLSelectElement).value
  if (!nextZoneId || nextZoneId === resolvedZoneId.value) return
  void router.replace({
    path: '/product-canvas',
    query: productCanvasRouteQuery({
      projectId: workspace.currentProjectId,
      floorId: currentFloorId.value,
      zoneId: nextZoneId,
    }),
  })
}

const retryLoading = () => { void loadContext() }
</script>

<template>
  <section class="product-canvas-page flex min-h-full flex-col bg-bg" data-testid="product-canvas-page">
    <header class="flex flex-none flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-3">
      <div class="flex min-w-0 flex-col gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-lg font-extrabold text-ink">产品画布</h1>
          <span class="text-xs text-muted" data-testid="product-canvas-project">
            项目：{{ context?.projectName || workspace.currentProjectName || '未选择项目' }}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-3 text-xs text-muted" data-testid="product-canvas-context">
          <label class="flex items-center gap-1.5">
            楼层
            <select
              class="border border-line bg-white px-2 py-1 text-xs text-ink"
              :value="currentFloorId"
              :disabled="!floorOptions.length"
              aria-label="产品画布楼层"
              data-testid="product-canvas-floor-select"
              @change="changeFloor"
            >
              <option v-for="floor in floorOptions" :key="floor.floorId" :value="floor.floorId">{{ floor.floorName }}</option>
            </select>
          </label>
          <label class="flex items-center gap-1.5">
            房间
            <select
              class="border border-line bg-white px-2 py-1 text-xs text-ink"
              :value="resolvedZoneId"
              :disabled="!zones.length"
              aria-label="产品画布房间"
              data-testid="product-canvas-room-select"
              @change="changeRoom"
            >
              <option v-for="item in zones" :key="item.id" :value="item.id">{{ item.name }}</option>
            </select>
          </label>
          <span v-if="context" data-testid="product-canvas-scheme">{{ schemeLabel }}</span>
        </div>
      </div>
      <div class="flex flex-none items-center gap-2">
        <button type="button" class="border border-line bg-white px-4 py-2 text-xs font-semibold text-ink hover:bg-bg" data-testid="product-canvas-back" @click="goBack">返回空间</button>
      </div>
    </header>

    <div v-if="!floorStoreReady" class="grid flex-1 place-items-center p-8 text-sm text-muted" data-testid="product-canvas-loading">正在加载当前楼层画布…</div>

    <div v-else class="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <p v-if="readOnly" class="border border-bronze/40 bg-cream px-3 py-2 text-xs font-semibold text-bronze-dark" role="status" data-testid="product-canvas-readonly">{{ PRODUCT_CANVAS_READ_ONLY_MESSAGE }}</p>

      <div v-if="!zones.length" class="grid flex-1 place-items-center border border-line bg-white p-8 text-center" data-testid="product-canvas-empty">
        <div>
          <h2 class="text-base font-semibold">当前楼层还没有可用空间</h2>
          <p class="mt-2 text-xs leading-6 text-muted">请先在空间编辑中识别或创建房间，再回到产品画布查看方案内容。</p>
          <NuxtLink :to="{ path: '/canvas', query: { floorId: currentFloorId } }" class="mt-4 inline-block border border-line bg-white px-4 py-2 text-xs font-semibold">去空间编辑</NuxtLink>
        </div>
      </div>

      <div v-else-if="contextError && !context" class="grid flex-1 place-items-center border border-line bg-white p-8 text-center" data-testid="product-canvas-error">
        <div>
          <h2 class="text-base font-semibold">产品画布暂不可用</h2>
          <p class="mt-2 text-sm text-red-700" role="alert">{{ contextError }}</p>
          <button type="button" class="mt-4 border border-line bg-white px-4 py-2 text-xs font-semibold" @click="retryLoading">重新加载</button>
        </div>
      </div>

      <div v-else-if="contextLoading" class="grid flex-1 place-items-center border border-line bg-white p-8 text-sm text-muted" data-testid="product-canvas-loading">正在校验产品画布上下文…</div>

      <div v-else-if="blocker" class="grid flex-1 place-items-center border border-line bg-white p-8 text-center" data-testid="product-canvas-blocker" :data-blocker-code="blocker.code">
        <div class="max-w-md">
          <h2 class="text-base font-semibold">当前空间暂不能进入产品画布</h2>
          <p class="mt-2 text-sm leading-6 text-[#a65e4c]" role="alert" data-testid="product-canvas-blocker-message">{{ blocker.message }}</p>
          <button type="button" class="mt-4 border border-line bg-white px-4 py-2 text-xs font-semibold" @click="goBack">返回空间处理</button>
        </div>
      </div>

      <div v-else-if="context" class="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]" data-testid="product-canvas-content">
        <section class="flex min-h-[320px] flex-col border border-line bg-white" data-testid="product-canvas-plan">
          <div class="flex flex-none items-center justify-between border-b border-line px-3 py-2 text-xs font-semibold">
            <span>{{ zone?.name }} · 真实排版预览</span>
            <span class="font-normal text-muted">单位：毫米</span>
          </div>
          <div class="min-h-0 flex-1 p-2">
            <OfficeCanvasLayoutPlanPreview :zone="zone" :furniture="localFurniture" :products="store.products" />
          </div>
        </section>
        <aside class="flex min-h-0 flex-col border border-line bg-white" data-testid="product-canvas-products">
          <div class="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 text-xs">
            <strong>方案内容</strong>
            <span class="text-muted" data-testid="product-canvas-summary">
              共 {{ summary.totalCount }} 件家具 · 已选品 {{ summary.selectedCount }} 件 · 待选品 {{ summary.pendingCount }} 件 · 合计 {{ displayItems.some(item => item.hasProduct && item.price == null) ? '待核价' : money(summary.totalPrice) }}
            </span>
          </div>
          <ul class="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            <li v-for="item in displayItems" :key="item.id" class="flex flex-col gap-1 px-3 py-2.5 text-xs" data-testid="product-canvas-item">
              <div class="flex items-center justify-between gap-2">
                <strong class="truncate">{{ item.label }}</strong>
                <span class="flex-none text-[11px] text-muted">{{ item.sizeText }}</span>
              </div>
              <div v-if="item.hasProduct" class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span class="text-accent-ink">{{ item.productName || '已选商品' }}<template v-if="item.variantName"> · {{ item.variantName }}</template></span>
                <span v-if="item.price !== null" class="text-muted">{{ money(item.price) }}</span>
              </div>
              <span v-else class="text-[11px] text-[#a65e4c]">未选品</span>
            </li>
          </ul>
        </aside>
      </div>

      <div v-else class="grid flex-1 place-items-center border border-line bg-white p-8 text-sm text-muted" data-testid="product-canvas-loading">正在加载产品画布…</div>
    </div>
  </section>
</template>

<style scoped>
.product-canvas-page { min-height: 100%; }
</style>
