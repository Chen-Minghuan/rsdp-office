<script setup lang="ts">
import type { RenderPreview } from '~/types/renderPreview'
import { money } from '~/utils/helpers'
import { fitRenderImage, layoutPriceCards, layoutProductMarkers, locatedProducts, locationReason, snapshotProducts } from '~/utils/renderProductHotspots'

const props = defineProps<{ job: RenderPreview; src: string; alt: string; canRetryLocation: boolean; retryingLocation: boolean; prices: ReadonlyMap<string, number>; pricing: boolean; selectedFurnitureIds?: string[] }>()
const emit = defineEmits<{ retryLocation: []; selectFurniture: [furnitureIds: string[]] }>()
const previous = ref(false)
const last = computed(() => props.job.productReferences?.previousProductHotspots)
const current = computed(() => props.job.productReferences?.productHotspots)
const hotspots = computed(() => previous.value && last.value ? last.value : current.value)
const legacy = computed(() => hotspots.value?.version === 'product-hotspots-v1')
const products = computed(() => snapshotProducts(props.job, hotspots.value))
const pending = computed(() => hotspots.value?.status === 'PENDING')
const selectedId = ref<string | null>(null)
const selected = computed(() => products.value.find(item => item.id === selectedId.value))
const hoveredId = ref<string | null>(null)
const showFurnitureInfo = ref(true)
const showLocated = ref(true)
const showCandidates = ref(true)
const located = computed(() => locatedProducts(products.value).filter(item => item.candidate ? showCandidates.value : showLocated.value))
const selectedIds = computed(() => new Set(props.selectedFurnitureIds ?? []))
const focused = computed(() => selectedIds.value.size > 0)
const displayed = computed(() => focused.value ? located.value.filter(product => selectedIds.value.has(product.id)) : located.value)
function selectFurniture(furnitureIds: string[]) {
  const current = props.selectedFurnitureIds ?? []
  if (current.length === furnitureIds.length && current.every((id, index) => id === furnitureIds[index])) return
  emit('selectFurniture', furnitureIds)
}
watch(() => current.value?.batchId, () => { previous.value = false })
watch([previous, () => current.value?.batchId, pending], () => {
  hoveredId.value = selectedId.value = null
  showLocated.value = showCandidates.value = true
  if ((props.selectedFurnitureIds ?? []).length) emit('selectFurniture', [])
})
const canvas = ref<HTMLElement>()
const viewport = ref<HTMLDivElement>()
const width = ref(0)
const height = ref(0)
const aspect = ref(0)
const failed = ref(false)
const zoom = ref(1)
const pan = reactive({ left: 0, top: 0 })
const image = computed(() => fitRenderImage(width.value, height.value, aspect.value || 1))
const offset = computed(() => ({ left: image.value.left * zoom.value + pan.left, top: image.value.top * zoom.value + pan.top }))
const layerWidth = computed(() => image.value.width * zoom.value)
const layerHeight = computed(() => image.value.height * zoom.value)
const layerStyle = computed(() => ({
  width: `${layerWidth.value}px`, height: `${layerHeight.value}px`,
  transform: `translate(${offset.value.left}px, ${offset.value.top}px)`,
}))
const markers = computed(() => layoutProductMarkers(displayed.value, layerWidth.value, layerHeight.value))
const pins = computed(() => layoutPriceCards(markers.value, {
  left: -offset.value.left, top: -offset.value.top, width: width.value, height: height.value,
}))
const hovered = computed(() => pins.value.find(pin => pin.product.id === hoveredId.value)?.product)
const activeProducts = computed(() => focused.value ? displayed.value : hovered.value ? [hovered.value] : [])
const activeIds = computed(() => new Set(activeProducts.value.map(product => product.id)))
watch(hovered, product => { if (!product) hoveredId.value = null })

function priceLabel(productId: string) {
  if (props.pricing) return '核价中…'
  const price = props.prices.get(productId)
  return price && Number.isFinite(price) && price > 0 ? money(price) : '待报价'
}

let observer: ResizeObserver | undefined
let drag: { pointer: number; startX: number; startY: number; left: number; top: number; pinId?: string } | undefined
const moving = ref(false)

function reset() {
  zoom.value = 1
  pan.left = pan.top = 0
}

function imageLoaded(event: Event) {
  const element = event.target as HTMLImageElement
  aspect.value = element.naturalWidth / element.naturalHeight
}

function scale(factor: number, anchorX = width.value / 2, anchorY = height.value / 2) {
  const next = Math.max(.5, Math.min(6, zoom.value * factor))
  const ratio = next / zoom.value
  pan.left = anchorX - (anchorX - pan.left) * ratio
  pan.top = anchorY - (anchorY - pan.top) * ratio
  zoom.value = next
}

function wheel(event: WheelEvent) {
  const rect = viewport.value!.getBoundingClientRect()
  scale(event.deltaY < 0 ? 1.15 : 1 / 1.15, event.clientX - rect.left, event.clientY - rect.top)
}

function start(event: PointerEvent) {
  if (drag || event.button !== 0) return
  const pinId = (event.target as Element).closest<HTMLElement>('.product-pin')?.dataset.pin
  drag = { pointer: event.pointerId, startX: event.clientX, startY: event.clientY, left: pan.left, top: pan.top, pinId }
  viewport.value!.setPointerCapture(event.pointerId)
}

function move(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return
  const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY
  if (!moving.value && Math.hypot(dx, dy) < 4) return
  moving.value = true
  pan.left = drag.left + dx
  pan.top = drag.top + dy
}

function end(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return
  if (!moving.value && event.type === 'pointerup') {
    if (drag.pinId) selectFurniture([drag.pinId])
    else selectedId.value = null
  }
  drag = undefined
  moving.value = false
}

function clearOutside(event: PointerEvent) {
  if (canvas.value?.contains(event.target as Node)) return
  hoveredId.value = null
  if ((event.target as Element | null)?.closest?.('[data-testid="render-furniture-footer"]')) return
  if ((props.selectedFurnitureIds ?? []).length) emit('selectFurniture', [])
}

onMounted(() => {
  document.addEventListener('pointerdown', clearOutside, true)
  observer = new ResizeObserver(([entry]) => {
    if (!entry) return
    width.value = entry.contentRect.width
    height.value = entry.contentRect.height
    reset()
  })
  observer.observe(viewport.value!)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', clearOutside, true)
  observer?.disconnect()
})
</script>

<template>
  <section ref="canvas" class="product-canvas" data-testid="render-product-canvas" aria-label="效果图商品画布">
    <div class="tools">
      <button type="button" aria-label="缩小效果图" :disabled="zoom <= .5" @click="scale(.8)">−</button>
      <span>{{ Math.round(zoom * 100) }}%</span>
      <button type="button" aria-label="放大效果图" :disabled="zoom >= 6" @click="scale(1.25)">＋</button>
      <button type="button" @click="reset">适应画布</button>
      <select v-if="last" v-model="previous" aria-label="定位版本">
        <option :value="false">本次定位</option><option :value="true">上次定位</option>
      </select>
      <span class="hint">悬停预览范围，左键锁定，右键查看商品详情</span>
      <label><input v-model="showLocated" type="checkbox">已定位</label>
      <label v-if="!legacy" class="candidate-text"><input v-model="showCandidates" type="checkbox">待核对</label>
      <button v-if="canRetryLocation" type="button" :disabled="retryingLocation || job.locationPending" @click="$emit('retryLocation')">
        {{ job.locationPending || retryingLocation ? '定位进行中…' : '重新定位' }}
      </button>
      <button type="button" @click="showFurnitureInfo = !showFurnitureInfo">{{ showFurnitureInfo ? '不显示家具信息' : '显示家具信息' }}</button>
    </div>
    <div class="stage">
      <div ref="viewport" class="viewport" :class="{ moving }" @pointerdown="start" @pointermove="move" @pointerup="end"
        @pointercancel="end" @lostpointercapture="end" @wheel.prevent="wheel">
        <div class="layer" :style="layerStyle">
          <img :src="src" :alt="alt" draggable="false" @load="imageLoaded" @error="failed = true">
          <svg v-if="aspect && activeProducts.length" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="商品位置">
            <rect v-for="product in activeProducts" :key="product.id" :data-instance="product.id" :x="product.box[0]" :y="product.box[1]"
              :width="product.box[2] - product.box[0]" :height="product.box[3] - product.box[1]" vector-effect="non-scaling-stroke" />
          </svg>
          <template v-if="aspect">
            <div v-for="{ product, left, top, radius, card } in pins" :key="product.id" class="product-pin" :data-pin="product.id"
              :class="{ active: activeIds.has(product.id) }"
              :style="{ left: `${left}px`, top: `${top}px` }"
              @mouseenter="hoveredId = product.id" @mouseleave="hoveredId = null"
              @contextmenu.prevent.stop="selectedId = product.id">
              <button type="button" class="marker" :class="{ candidate: product.candidate }" :data-instance="product.id"
                :aria-label="`${product.instance} ${product.name}，${product.location}，锁定定位框`" :aria-pressed="selectedIds.has(product.id)" aria-keyshortcuts="Shift+F10"
                :style="{ width: `${radius * 2}px`, height: `${radius * 2}px` }"
                @click="!$event.detail && selectFurniture([product.id])" @keydown.shift.f10.prevent="selectedId = product.id" />
              <div v-if="showFurnitureInfo" class="price-card" :data-product="product.id" :title="product.name"
                :style="{ left: `${card.left}px`, top: `${card.top}px`, width: `${card.width}px`, height: `${card.height}px` }">
                <strong>{{ product.name }}</strong>
                <span>{{ priceLabel(product.productId) }}</span>
              </div>
            </div>
          </template>
        </div>
        <p v-if="!aspect" role="status">{{ failed ? '效果图加载失败，请刷新记录' : '正在加载效果图…' }}</p>
      </div>
      <OfficeCanvasRenderProductInfo v-if="selectedId !== null" :products="products" :selected="selected"
        @select="selectedId = $event" @close="selectedId = null" />
    </div>
    <div class="summary">
      <span v-if="pending" role="status">正在定位商品…</span>
      <span v-else-if="legacy" role="status">已定位 {{ hotspots?.locatedCount }}/{{ products.length }} 件商品</span>
      <span v-else role="status">已定位 {{ hotspots?.locatedCount }} 件 · <span class="candidate-text">待核对 {{ hotspots?.candidateCount }} 件</span> · 未定位 {{ hotspots?.unlocatedCount }} 件 · 共 {{ products.length }} 件</span>
      <button type="button" @click="selectedId = ''">查看商品清单</button>
    </div>
    <details v-if="!pending && hotspots">
      <summary>查看定位详情</summary>
      <p v-if="legacy">旧版本未记录模型原始返回统计</p>
      <p v-else-if="hotspots.rawBoxCount !== undefined">整图返回 {{ hotspots.rawBoxCount }} 个框 · 有效 {{ hotspots.validBoxCount }} 个 · 局部补查新增 {{ hotspots.recoveredCount }} 件</p>
      <p v-for="(request, index) in hotspots.requests?.slice(1)" :key="index">补查 {{ index + 1 }}：{{ request.reason ? locationReason(request.reason) : `返回 ${request.rawBoxCount} 个框，有效 ${request.validBoxCount} 个` }}</p>
      <span v-for="(count, reason) in hotspots.reasonCounts" :key="reason">{{ locationReason(reason) }} {{ count }} 件　</span>
    </details>
  </section>
</template>

<style scoped>
.product-canvas{flex:none;overflow:hidden;border:1px solid var(--color-line);background:#fff;border-radius:12px;font-size:12px}
.tools,.summary,.tools label{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.tools,.summary{padding:9px 12px}
.tools span{min-width:42px;text-align:center;font-variant-numeric:tabular-nums}
.hint{color:var(--color-muted);margin-left:6px}
.tools label,.summary button{margin-left:auto;cursor:pointer;accent-color:#7c3aed}
.tools .candidate-text,.candidate-text{color:#a94706;accent-color:#d76911;margin-left:4px}
details{padding:0 12px 10px;line-height:1.9;color:var(--color-muted)}
summary{cursor:pointer;color:#8b5d30}
button{padding:5px 9px;border:1px solid var(--color-line);border-radius:6px;white-space:nowrap}
button:hover{background:#faf6f1}
button:disabled{opacity:.4}
.stage{position:relative;height:clamp(310px,62vh,920px);background:#eee9e0}
.viewport{position:absolute;inset:0;overflow:hidden;user-select:none;touch-action:none;cursor:grab}
.viewport.moving,.viewport.moving .marker,.viewport.moving .price-card{cursor:grabbing}
.viewport p{position:absolute;inset:50% 0 auto;text-align:center}
.layer,img,svg{position:absolute;inset:0;width:100%;height:100%}
img,svg{pointer-events:none}
rect{stroke:#7c3aed;stroke-width:2;stroke-dasharray:6 4;fill:#7c3aed;fill-opacity:.06}
.product-pin{position:absolute}
.marker{position:absolute;z-index:2;transform:translate(-50%,-50%);padding:0;border:none;border-radius:50%!important;background:#fff;cursor:pointer;box-shadow:inset 0 0 0 2px #7c3aed,0 1px 5px #1b102f66!important;transition:transform .12s}
.product-pin.active .marker{background:#7c3aed;box-shadow:inset 0 0 0 2px white,0 0 0 4px #a78bfa66,0 1px 6px #31106b66!important}
.marker.candidate{outline:2px solid #f97316;outline-offset:1px}
.marker:hover,.marker:focus-visible{transform:translate(-50%,-50%) scale(1.12)}
.price-card{position:absolute;display:flex;flex-direction:column;justify-content:center;padding:0 10px;border-radius:8px!important;background:#fff;color:#252333;line-height:16px;box-shadow:0 2px 10px #1b102f30!important;cursor:pointer}
.product-pin.active .price-card{z-index:1;outline:1px solid #7c3aed}
.price-card strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.price-card span{color:#7c3aed;font-weight:600;font-variant-numeric:tabular-nums}
.summary{color:var(--color-muted)}
.summary button{color:#8b5d30}
</style>
