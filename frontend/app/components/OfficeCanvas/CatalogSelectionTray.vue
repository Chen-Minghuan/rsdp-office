<script setup lang="ts">
import type { CatalogSelectionSlot } from '~/utils/catalogSelection'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { money } from '~/utils/helpers'

const props = withDefaults(defineProps<{
  slots: CatalogSelectionSlot[]
  mode: 'canvas' | 'catalog'
  activeKey?: string | null
  loading?: boolean
  error?: string
  testId?: string
  slotTestIdPrefix?: string
  actionDisabled?: boolean
  actionHint?: string
  slotMatchStates?: Record<string, 'match' | 'selected' | 'unavailable' | 'muted'>
}>(), {
  activeKey: null,
  loading: false,
  error: '',
  testId: 'catalog-selection-tray',
  slotTestIdPrefix: 'catalog-selection-slot-',
  actionDisabled: false,
  actionHint: '',
  slotMatchStates: () => ({}),
})

const emit = defineEmits<{
  select: [slot: CatalogSelectionSlot]
  action: []
  editSize: [slot: CatalogSelectionSlot, event: MouseEvent]
  bulkReplace: [slot: CatalogSelectionSlot]
}>()

const actionLabel = computed(() => props.mode === 'canvas' ? '去选品' : '返回产品选型')
const hint = computed(() => props.mode === 'canvas'
  ? '单击选择/取消，双击替换选品，右键修改尺寸；「去选品」按底部顺序进入商品库。'
  : '单击底部位置按品类筛选；在商品详情点「选择该商品」填入对应位置。')
const summary = computed(() => props.mode === 'canvas'
  ? `共 ${props.slots.length} 个位置`
  : `已选 ${props.slots.filter(slot => !slot.unselectedItems.length).length}/${props.slots.length} 个位置`)

function dimensions(slot: CatalogSelectionSlot) {
  const size = `${Math.round(slot.widthMm)}×${Math.round(slot.depthMm)}`
  return slot.heightMm ? `${size} · 高 ${Math.round(slot.heightMm)}` : `${size} mm`
}

function matchState(slot: CatalogSelectionSlot) {
  return props.slotMatchStates[slot.key] || ''
}
function slotClass(slot: CatalogSelectionSlot) {
  const state = matchState(slot)
  if (state === 'match' || state === 'selected') return 'border-[#36836b] bg-[#eef7f2] ring-1 ring-[#36836b]'
  if (state === 'unavailable') return 'border-[#9a642c] bg-[#fbf5ec] ring-1 ring-[#9a642c]'
  if (state === 'muted') return 'border-line bg-white opacity-40'
  return slot.key === props.activeKey ? 'border-bronze bg-[#fbf7f2] ring-1 ring-bronze' : 'border-line bg-white hover:bg-[#f7f3ef]'
}

function selectedLabel(slot: CatalogSelectionSlot) {
  const state = matchState(slot)
  if (state === 'selected') return ''
  if (state === 'match') return '可应用'
  if (state === 'unavailable') return '当前目标不可应用'
  if (state === 'muted') return '非匹配目标'
  const product = slot.product
  if (!product) return '待选品'
  if (slot.unselectedItems.length) return `已选 ${slot.selectedItems.length}/${slot.items.length} 件`
  return product.price > 0 ? money(product.price) : '待报价'
}

function slotAriaLabel(slot: CatalogSelectionSlot) {
  if (!slot.product) return `${slot.label}：待选品`
  if (slot.unselectedItems.length) return `${slot.label}：已选 ${slot.selectedItems.length}/${slot.items.length} 件`
  return `${slot.label}：已选 ${slot.product.name}`
}

function onContextMenu(event: MouseEvent, slot: CatalogSelectionSlot) {
  if (props.mode !== 'canvas') return
  emit('editSize', slot, event)
}

function onDoubleClick(slot: CatalogSelectionSlot) {
  if (props.mode !== 'canvas') return
  emit('bulkReplace', slot)
}
</script>

<template>
  <section class="relative flex-none border-t border-line bg-white shadow-[0_-6px_18px_rgba(15,23,42,0.06)]"
    :data-testid="testId">
    <div class="flex items-stretch gap-3 px-3 pt-2 sm:px-4">
      <div class="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1">
        <p v-if="loading" role="status" class="py-6 text-xs text-muted">正在加载选品清单…</p>
        <p v-else-if="error" role="alert" class="py-6 text-xs text-red-700">{{ error }}</p>
        <p v-else-if="!slots.length" class="py-6 text-xs text-muted">当前空间还没有家具位置，请先回到产品选型排版。</p>
        <template v-else>
          <button v-for="slot in slots" :key="slot.key" type="button"
            :data-testid="slotTestIdPrefix + slot.items[0]?.id"
            :data-product-match="matchState(slot) || undefined"
            :aria-pressed="slot.key === activeKey" :aria-label="slotAriaLabel(slot)"
            class="relative flex w-[188px] flex-none items-center gap-2.5 border p-2.5 text-left transition"
            :class="slotClass(slot)"
            @click="emit('select', slot)"
            @dblclick="onDoubleClick(slot)"
            @contextmenu.prevent="onContextMenu($event, slot)">
            <span class="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-bronze px-1 text-[9px] font-bold text-white">
              {{ slot.items.length }}
            </span>
            <span class="grid h-14 w-14 flex-none place-items-center overflow-hidden bg-bg/50">
              <img v-if="slot.product?.imageUrl" :src="sameOriginAssetUrl(slot.product.imageUrl)" alt=""
                class="h-full w-full object-contain">
              <OfficeCanvasFurniturePreview v-else :template-id="slot.glyphTemplateId"
                :width-mm="slot.widthMm" :depth-mm="slot.depthMm" thumbnail />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-xs font-semibold text-ink" :title="slot.product?.name || slot.label">
                {{ slot.product?.name || slot.label }}
              </span>
              <span class="block truncate text-[10px] text-muted tabular-nums">{{ dimensions(slot) }}</span>
              <span class="block truncate text-[10px]" data-testid="catalog-selection-price" :class="slot.product ? 'font-semibold text-bronze' : 'text-muted'">
                {{ selectedLabel(slot) }}
              </span>
            </span>
          </button>
        </template>
      </div>
      <div class="flex w-[120px] flex-none flex-col justify-center gap-1.5 border-l border-line pl-3">
        <p class="text-[10px] leading-4 text-muted">{{ summary }}</p>
        <button type="button" class="bg-bronze px-3 py-2 text-xs font-semibold text-white transition hover:bg-bronze-dark disabled:cursor-not-allowed disabled:opacity-45"
          :disabled="actionDisabled" :title="actionDisabled ? actionHint : undefined"
          data-testid="catalog-selection-action" @click="emit('action')">{{ actionLabel }}</button>
        <div v-if="mode === 'canvas' && $slots.actions" class="mt-0.5">
          <slot name="actions" />
        </div>
      </div>
    </div>
    <!-- 提示行浮在底部栏上方，不占底部栏内部高度 -->
    <p v-if="actionHint" role="status" data-testid="catalog-selection-gate"
      class="absolute bottom-full left-0 max-w-full px-3 pb-1 text-[10px] text-amber-700 sm:px-4">{{ actionHint }}</p>
    <p v-else class="pointer-events-none absolute bottom-full left-0 max-w-full px-3 pb-1 text-[10px] text-muted sm:px-4">{{ hint }}</p>
  </section>
</template>
