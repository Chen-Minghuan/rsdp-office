<script setup lang="ts">
import type { CatalogSelectionSlot } from '~/utils/catalogSelection'
import { slotItemBadge } from '~/utils/catalogSelection'
import type { FurnitureObject, Product } from '~/types/office'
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
  selectItem: [slot: CatalogSelectionSlot, item: FurnitureObject]
}>()

const actionLabel = computed(() => props.mode === 'canvas' ? '去选品' : '返回产品选型')
const trayRef = ref<HTMLElement | null>(null)
const detailsRef = ref<HTMLElement | null>(null)
const actionButtonRef = ref<HTMLButtonElement | null>(null)
const slotButtonEls = new Map<string, HTMLButtonElement>()
const detailsSlotKey = ref<string | null>(null)
const detailsStyle = ref({ left: '12px', width: '360px' })
const displayedItemIds = ref<Record<string, string>>({})
let detailsCloseTimer: ReturnType<typeof setTimeout> | null = null
let suppressFocusOpenKey: string | null = null
const detailsSlot = computed(() => props.slots.find(slot =>
  slot.key === detailsSlotKey.value && slot.items.length > 1) || null)
const hint = computed(() => props.mode === 'canvas'
  ? '单击选择/取消，双击替换选品，右键修改尺寸；「去选品」优先进入已选位置，未选择时按底部顺序进入商品库。'
  : '单击底部位置切换家具，列表按框式推荐规则展示适配商品；在商品详情点「选择该商品」填入对应位置。')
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
  const product = displayedProduct(slot)
  if (!product) return '待选品'
  if (slot.unselectedItems.length) return `已选 ${slot.selectedItems.length}/${slot.items.length} 件`
  return productPriceLabel(product)
}

function productPriceLabel(product: Product | null | undefined) {
  const price = product?.price ?? 0
  return price > 0 ? money(price) : '待报价'
}

function displayedItemIndex(slot: CatalogSelectionSlot) {
  const displayedId = displayedItemIds.value[slot.key]
  const displayedIndex = displayedId ? slot.items.findIndex(item => item.id === displayedId) : -1
  if (displayedIndex >= 0) return displayedIndex
  const selectedIndex = slot.itemProducts.findIndex(product => product !== null)
  return selectedIndex >= 0 ? selectedIndex : 0
}

function displayedProduct(slot: CatalogSelectionSlot) {
  return slot.itemProducts[displayedItemIndex(slot)] ?? null
}

function cancelSlotDetailsClose() {
  if (detailsCloseTimer) clearTimeout(detailsCloseTimer)
  detailsCloseTimer = null
}

function setSlotButtonRef(key: string, el: Element | { $el?: unknown } | null) {
  if (el instanceof HTMLButtonElement) slotButtonEls.set(key, el)
  else slotButtonEls.delete(key)
}

function detailsItemButtons() {
  return Array.from(detailsRef.value?.querySelectorAll<HTMLButtonElement>('button') ?? [])
}

function restoreSlotFocus(key: string | null) {
  if (!key) return
  const trigger = slotButtonEls.get(key)
  if (!trigger) return
  suppressFocusOpenKey = key
  trigger.focus()
}

function openSlotDetails(slot: CatalogSelectionSlot, event: MouseEvent | FocusEvent) {
  if (slot.items.length < 2) return
  if (event.type === 'focus' && suppressFocusOpenKey === slot.key) {
    suppressFocusOpenKey = null
    return
  }
  suppressFocusOpenKey = null
  cancelSlotDetailsClose()
  const tray = trayRef.value
  const trigger = event.currentTarget
  if (!tray || !(trigger instanceof HTMLElement)) return
  const trayBox = tray.getBoundingClientRect()
  const triggerBox = trigger.getBoundingClientRect()
  const width = Math.min(360, trayBox.width - 24)
  const triggerCenter = triggerBox.left - trayBox.left + triggerBox.width / 2
  const left = Math.max(12, Math.min(triggerCenter - width / 2, trayBox.width - width - 12))
  detailsStyle.value = { left: `${left}px`, width: `${width}px` }
  detailsSlotKey.value = slot.key
}

function closeSlotDetails(options?: { restoreFocus?: boolean }) {
  const key = detailsSlotKey.value
  cancelSlotDetailsClose()
  detailsSlotKey.value = null
  if (options?.restoreFocus && key) restoreSlotFocus(key)
}

function scheduleSlotDetailsClose(slot?: CatalogSelectionSlot) {
  if (slot && detailsSlotKey.value !== slot.key) return
  cancelSlotDetailsClose()
  detailsCloseTimer = setTimeout(() => {
    detailsSlotKey.value = null
    detailsCloseTimer = null
  }, 150)
}

function onSlotBlur(slot: CatalogSelectionSlot, event: FocusEvent) {
  if (event.relatedTarget instanceof Node && detailsRef.value?.contains(event.relatedTarget)) return
  scheduleSlotDetailsClose(slot)
}

function onDetailsFocusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && detailsRef.value?.contains(event.relatedTarget)) return
  scheduleSlotDetailsClose()
}

function onSlotKeydown(slot: CatalogSelectionSlot, event: KeyboardEvent) {
  if (detailsSlotKey.value !== slot.key) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeSlotDetails()
    return
  }
  if ((event.key === 'Tab' && !event.shiftKey) || event.key === 'ArrowDown') {
    const buttons = detailsItemButtons()
    if (buttons.length > 0) {
      event.preventDefault()
      cancelSlotDetailsClose()
      buttons[0]!.focus()
    }
  }
}

function onDetailsKeydown(event: KeyboardEvent) {
  const slot = detailsSlot.value
  if (!slot) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeSlotDetails({ restoreFocus: true })
    return
  }
  const buttons = detailsItemButtons()
  const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (event.key === 'ArrowDown') {
    if (!buttons.length) return
    event.preventDefault()
    buttons[(currentIndex + 1) % buttons.length]!.focus()
    return
  }
  if (event.key === 'ArrowUp') {
    if (!buttons.length) return
    event.preventDefault()
    buttons[(currentIndex - 1 + buttons.length) % buttons.length]!.focus()
    return
  }
  if (event.key === 'Tab') {
    if (event.shiftKey && currentIndex <= 0) {
      event.preventDefault()
      closeSlotDetails({ restoreFocus: true })
      return
    }
    if (!event.shiftKey && (currentIndex === -1 || currentIndex >= buttons.length - 1)) {
      event.preventDefault()
      const slotIndex = props.slots.findIndex(s => s.key === slot.key)
      closeSlotDetails()
      const nextSlot = slotIndex >= 0 ? props.slots[slotIndex + 1] : undefined
      const nextButton = nextSlot ? slotButtonEls.get(nextSlot.key) : undefined
      if (nextButton) nextButton.focus()
      else if (actionButtonRef.value && !actionButtonRef.value.disabled) actionButtonRef.value.focus()
      else restoreSlotFocus(slot.key)
    }
  }
}

function selectDisplayedItem(slot: CatalogSelectionSlot, index: number) {
  const item = slot.items[index]
  if (!item) return
  // 两种模式都切换卡片展示的子项；画布模式同时选中画布上该件家具。
  displayedItemIds.value = { ...displayedItemIds.value, [slot.key]: item.id }
  if (props.mode === 'canvas') emit('selectItem', slot, item)
  closeSlotDetails({ restoreFocus: true })
}

onBeforeUnmount(cancelSlotDetailsClose)

function slotAriaLabel(slot: CatalogSelectionSlot) {
  const product = displayedProduct(slot)
  if (!product) return `${slot.label}：待选品`
  if (slot.unselectedItems.length) return `${slot.label}：已选 ${slot.selectedItems.length}/${slot.items.length} 件`
  return `${slot.label}：已选 ${product.name}`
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
  <section ref="trayRef" class="relative flex-none border-t border-line bg-white shadow-[0_-6px_18px_rgba(15,23,42,0.06)]"
    :data-testid="testId">
    <div class="flex items-stretch gap-3 px-3 pt-2 sm:px-4">
      <div class="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1" @scroll.passive="closeSlotDetails">
        <p v-if="loading" role="status" class="py-6 text-xs text-muted">正在加载选品清单…</p>
        <p v-else-if="error" role="alert" class="py-6 text-xs text-red-700">{{ error }}</p>
        <p v-else-if="!slots.length" class="py-6 text-xs text-muted">当前空间还没有家具位置，请先回到产品选型排版。</p>
        <template v-else>
          <button v-for="slot in slots" :key="slot.key" :ref="el => setSlotButtonRef(slot.key, el)" type="button"
            :data-testid="slotTestIdPrefix + slot.items[0]?.id"
            :data-product-match="matchState(slot) || undefined"
            :aria-pressed="slot.key === activeKey" :aria-label="slotAriaLabel(slot)"
            :aria-expanded="slot.items.length > 1 ? detailsSlot?.key === slot.key : undefined"
            :aria-controls="detailsSlot?.key === slot.key ? 'catalog-selection-item-details' : undefined"
            class="relative flex w-[188px] flex-none items-center gap-2.5 border p-2.5 text-left transition"
            :class="slotClass(slot)"
            @click="emit('select', slot)"
            @dblclick="onDoubleClick(slot)"
            @contextmenu.prevent="onContextMenu($event, slot)"
            @mouseenter="openSlotDetails(slot, $event)"
            @mouseleave="scheduleSlotDetailsClose(slot)"
            @focus="openSlotDetails(slot, $event)"
            @blur="onSlotBlur(slot, $event)"
            @keydown="onSlotKeydown(slot, $event)">
            <span class="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-bronze px-1 text-[9px] font-bold text-white">
              {{ slot.items.length }}
            </span>
            <span class="grid h-14 w-14 flex-none place-items-center overflow-hidden bg-bg/50">
              <img v-if="displayedProduct(slot)?.imageUrl" :src="sameOriginAssetUrl(displayedProduct(slot)!.imageUrl!)" alt=""
                class="h-full w-full object-contain">
              <OfficeCanvasFurniturePreview v-else :template-id="slot.glyphTemplateId"
                :width-mm="slot.widthMm" :depth-mm="slot.depthMm" thumbnail />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-xs font-semibold text-ink" :title="displayedProduct(slot)?.name || slot.label">
                {{ displayedProduct(slot)?.name || slot.label }}
              </span>
              <span class="block truncate text-[10px] text-muted tabular-nums">{{ dimensions(slot) }}</span>
              <span class="block truncate text-[10px]" data-testid="catalog-selection-price" :class="displayedProduct(slot) ? 'font-semibold text-bronze' : 'text-muted'">
                {{ selectedLabel(slot) }}
              </span>
            </span>
          </button>
        </template>
      </div>
      <div class="flex w-[120px] flex-none flex-col justify-center gap-1.5 border-l border-line pl-3">
        <p class="text-[10px] leading-4 text-muted">{{ summary }}</p>
        <button ref="actionButtonRef" type="button" class="bg-bronze px-3 py-2 text-xs font-semibold text-white transition hover:bg-bronze-dark disabled:cursor-not-allowed disabled:opacity-45"
          :disabled="actionDisabled" :title="actionDisabled ? actionHint : undefined"
          data-testid="catalog-selection-action" @click="emit('action')">{{ actionLabel }}</button>
        <div v-if="mode === 'canvas' && $slots.actions" class="mt-0.5">
          <slot name="actions" />
        </div>
      </div>
    </div>
    <div v-if="detailsSlot" id="catalog-selection-item-details" ref="detailsRef" role="group"
      :aria-label="`${detailsSlot.label}子项选品`"
      :data-testid="`catalog-selection-items-${detailsSlot.items[0]?.id}`"
      class="catalog-selection-details absolute bottom-full z-40 mb-2 overflow-hidden border border-[#d7cabd] bg-white"
      :style="detailsStyle"
      @mouseenter="cancelSlotDetailsClose"
      @mouseleave="scheduleSlotDetailsClose()"
      @focusin="cancelSlotDetailsClose"
      @focusout="onDetailsFocusOut"
      @keydown="onDetailsKeydown">
      <p class="border-b border-line px-3 py-2 text-[11px] font-semibold text-ink">
        {{ detailsSlot.label }} · {{ detailsSlot.items.length }} 个子项
      </p>
      <ul :data-testid="`catalog-selection-item-list-${detailsSlot.items[0]?.id}`"
        class="max-h-[min(544px,60vh)] overflow-y-auto">
        <li v-for="(item, index) in detailsSlot.items" :key="item.id" class="h-[68px] border-b border-line last:border-b-0">
          <button type="button" :data-testid="`catalog-selection-item-${item.id}`"
            :aria-pressed="displayedItemIndex(detailsSlot) === index"
            class="flex h-full w-full items-center gap-2.5 p-2.5 text-left transition hover:bg-[#f7f3ef] focus:bg-[#f7f3ef] focus:outline-none"
            :class="displayedItemIndex(detailsSlot) === index ? 'bg-[#fbf7f2]' : 'bg-white'"
            @click="selectDisplayedItem(detailsSlot, index)">
            <span class="w-8 flex-none text-[10px] text-muted tabular-nums">{{ slotItemBadge(detailsSlot, item.id) }}</span>
            <span class="grid h-12 w-12 flex-none place-items-center overflow-hidden bg-bg/50">
              <img v-if="detailsSlot.itemProducts[index]?.imageUrl"
                :src="sameOriginAssetUrl(detailsSlot.itemProducts[index]!.imageUrl!)" alt=""
                class="h-full w-full object-contain">
              <OfficeCanvasFurniturePreview v-else :template-id="detailsSlot.glyphTemplateId"
                :width-mm="detailsSlot.widthMm" :depth-mm="detailsSlot.depthMm" thumbnail />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-xs font-semibold text-ink">
                {{ detailsSlot.itemProducts[index]?.name || item.label }}
              </span>
              <span class="block truncate text-[10px] text-muted">
                {{ detailsSlot.itemProducts[index]?.variant || (detailsSlot.itemProducts[index] ? dimensions(detailsSlot) : '尚未选择商品') }}
              </span>
              <span class="block truncate text-[10px] font-semibold"
                :class="detailsSlot.itemProducts[index] ? 'text-bronze' : 'text-muted'">
                {{ detailsSlot.itemProducts[index] ? productPriceLabel(detailsSlot.itemProducts[index]) : '待选品' }}
              </span>
            </span>
          </button>
        </li>
      </ul>
    </div>
    <!-- 提示行浮在底部栏上方，不占底部栏内部高度 -->
    <p v-if="actionHint" role="status" data-testid="catalog-selection-gate"
      class="absolute bottom-full left-0 max-w-full px-3 pb-1 text-[10px] text-amber-700 sm:px-4">{{ actionHint }}</p>
    <p v-else class="pointer-events-none absolute bottom-full left-0 max-w-full px-3 pb-1 text-[10px] text-muted sm:px-4">{{ hint }}</p>
  </section>
</template>

<style scoped>
/* main.css 全局禁用阴影和圆角，可交互弹层需要保留浮层层次。 */
.catalog-selection-details {
  border-radius: 6px !important;
  box-shadow: 0 18px 38px rgb(15 23 42 / 22%), 0 4px 10px rgb(15 23 42 / 12%) !important;
}
</style>
