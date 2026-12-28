<script setup lang="ts">
import type { RenderPreview } from '~/types/renderPreview'
import { fitRenderImage, locatedProducts, snapshotProducts } from '~/utils/renderProductHotspots'

const props = defineProps<{ job: RenderPreview; src: string; alt: string }>()
const products = computed(() => snapshotProducts(props.job))
const located = computed(() => locatedProducts(products.value))
const pending = computed(() => props.job.productReferences?.productHotspots?.status === 'PENDING')
const selectedId = ref<string | null>(null)
const selected = computed(() => products.value.find(item => item.id === selectedId.value))
const showBoxes = ref(true)
const viewport = ref<HTMLDivElement>()
const width = ref(0)
const height = ref(0)
const aspect = ref(0)
const failed = ref(false)
const zoom = ref(1)
const pan = reactive({ left: 0, top: 0 })
const image = computed(() => fitRenderImage(width.value, height.value, aspect.value || 1))
const layerStyle = computed(() => ({
  width: `${image.value.width * zoom.value}px`, height: `${image.value.height * zoom.value}px`,
  transform: `translate(${image.value.left * zoom.value + pan.left}px, ${image.value.top * zoom.value + pan.top}px)`,
}))
let observer: ResizeObserver | undefined
let drag: { pointer: number; startX: number; startY: number; left: number; top: number; target: string | null } | undefined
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
  const target = (event.target as Element).closest('[data-instance]')?.getAttribute('data-instance') ?? null
  drag = { pointer: event.pointerId, startX: event.clientX, startY: event.clientY, left: pan.left, top: pan.top, target }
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
  if (!moving.value && event.type === 'pointerup') selectedId.value = drag.target
  drag = undefined
  moving.value = false
}

onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (!entry) return
    width.value = entry.contentRect.width
    height.value = entry.contentRect.height
    reset()
  })
  observer.observe(viewport.value!)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <section class="product-canvas" data-testid="render-product-canvas" aria-label="效果图商品画布">
    <div class="tools">
      <button type="button" aria-label="缩小效果图" :disabled="zoom <= .5" @click="scale(.8)">−</button>
      <span>{{ Math.round(zoom * 100) }}%</span>
      <button type="button" aria-label="放大效果图" :disabled="zoom >= 6" @click="scale(1.25)">＋</button>
      <button type="button" @click="reset">适应画布</button>
      <label><input v-model="showBoxes" type="checkbox">显示商品框</label>
    </div>
    <div class="stage">
      <div ref="viewport" class="viewport" :class="{ moving }" @pointerdown="start" @pointermove="move" @pointerup="end"
        @pointercancel="end" @lostpointercapture="end" @wheel.prevent="wheel">
        <div class="layer" :style="layerStyle">
          <img :src="src" :alt="alt" draggable="false" @load="imageLoaded" @error="failed = true">
          <svg v-if="showBoxes && aspect" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="已定位的商品">
            <rect v-for="product in located" :key="product.id" :data-instance="product.id" :class="{ active: selectedId === product.id }"
              :x="product.box[0]" :y="product.box[1]" :width="product.box[2] - product.box[0]" :height="product.box[3] - product.box[1]"
              role="button" tabindex="0" :aria-label="`${product.instance} ${product.name}`" vector-effect="non-scaling-stroke"
              @keydown.enter.prevent="selectedId = product.id" @keydown.space.prevent="selectedId = product.id">
              <title>{{ product.instance }} · {{ product.name }}</title>
            </rect>
          </svg>
          <template v-if="showBoxes && aspect">
            <span v-for="product in located" :key="product.id" class="tag" :class="{ active: selectedId === product.id }"
              :style="{ left: `${product.box[0] / 10}%`, top: `${product.box[1] / 10}%` }">{{ product.instance }}</span>
          </template>
        </div>
        <p v-if="!aspect" role="status">{{ failed ? '效果图加载失败，请刷新记录' : '正在加载效果图…' }}</p>
      </div>
      <OfficeCanvasRenderProductInfo v-if="selectedId !== null" :products="products" :selected="selected"
        @select="selectedId = $event" @close="selectedId = null" />
    </div>
    <div class="summary">
      <span role="status">{{ pending ? '正在定位商品…' : `已定位 ${located.length}/${products.length} 件商品` }}<template v-if="!pending && located.length < products.length"> · 未可靠定位的商品仅列在清单中</template></span>
      <button type="button" @click="selectedId = ''">查看商品清单</button>
    </div>
  </section>
</template>

<style scoped>
.product-canvas{flex:none;overflow:hidden;border:1px solid var(--color-line);background:#fff;border-radius:12px;font-size:12px}
.tools,.summary,.tools label{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.tools,.summary{padding:9px 12px}
.tools span{min-width:42px;text-align:center;font-variant-numeric:tabular-nums}
.tools label,.summary button{margin-left:auto;cursor:pointer;accent-color:#976332}
button{padding:5px 9px;border:1px solid var(--color-line);border-radius:6px;white-space:nowrap}
button:hover{background:#faf6f1}
button:disabled{opacity:.4}
.stage{position:relative;height:clamp(310px,62vh,920px);background:#eee9e0}
.viewport{position:absolute;inset:0;overflow:hidden;user-select:none;touch-action:none;cursor:grab}
.viewport.moving,.viewport.moving rect{cursor:grabbing}
.viewport p{position:absolute;inset:50% 0 auto;text-align:center}
.layer,img,svg{position:absolute;inset:0;width:100%;height:100%}
img{pointer-events:none}
rect{cursor:pointer;stroke:#ffe2b5;stroke-width:1.5;fill:transparent;filter:drop-shadow(0 0 1px #301e0f)}
rect:hover,rect:focus-visible,rect.active{stroke:#ffb34b;stroke-width:3;fill:#ffb34b1a}
.tag{position:absolute;pointer-events:none;background:#423221d9;color:white;padding:1px 5px;font-size:11px;font-weight:600;border-bottom-right-radius:5px}
.tag.active{background:#ffb34b;color:#352615}
.summary{color:var(--color-muted)}
.summary button{color:#8b5d30}
</style>
