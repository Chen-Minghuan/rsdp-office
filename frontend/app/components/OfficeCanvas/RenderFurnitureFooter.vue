<script setup lang="ts">
import type { Product } from '~/types/office'
import type { CatalogSelectionSlot } from '~/utils/catalogSelection'
import { money } from '~/utils/helpers'
import CatalogSelectionThumbnail from './CatalogSelectionThumbnail.vue'

const props = defineProps<{ slots: CatalogSelectionSlot[]; pricing: boolean; selectedFurnitureIds?: string[] }>()
const emit = defineEmits<{ select: [slot: CatalogSelectionSlot] }>()

// 同组卡片共用图片失败记录，避免重复请求已失效的商品图。
const failedImageUrls = reactive(new Set<string>())
const furnitureCount = computed(() => props.slots.reduce((sum, slot) => sum + slot.items.length, 0))
const isSelected = (slot: CatalogSelectionSlot) => !!props.selectedFurnitureIds?.length
  && slot.items.some(item => props.selectedFurnitureIds?.includes(item.id))

function dimensions(slot: CatalogSelectionSlot) {
  const size = `${Math.round(slot.widthMm)}×${Math.round(slot.depthMm)}`
  return slot.heightMm ? `${size} · 高 ${Math.round(slot.heightMm)} mm` : `${size} mm`
}

function displayedProduct(slot: CatalogSelectionSlot): Product | null {
  return slot.itemProducts.find(product => product !== null) ?? null
}

function selectionLabel(slot: CatalogSelectionSlot) {
  if (!slot.selectedItems.length) return '待选品'
  if (slot.unselectedItems.length) return `已选 ${slot.selectedItems.length}/${slot.items.length} 件`
  if (props.pricing) return '核价中…'
  const price = displayedProduct(slot)?.price ?? 0
  return price > 0 ? money(price) : '待报价'
}
</script>

<template>
  <footer class="flex-none border-t border-line bg-white shadow-[0_-6px_18px_rgba(15,23,42,0.06)]"
    aria-label="当前画布家具" data-testid="render-furniture-footer">
    <div class="flex items-stretch gap-3 px-3 py-2 sm:px-4">
      <ul class="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1" aria-label="家具列表">
        <li v-for="slot in slots" :key="slot.key" class="flex-none">
          <article class="relative flex w-[188px] cursor-pointer items-center gap-2.5 border border-line bg-white p-2.5 text-left"
            role="button" tabindex="0" :aria-pressed="isSelected(slot)" :aria-current="isSelected(slot) ? 'true' : undefined"
            :class="{ selected: isSelected(slot) }" :data-selected="isSelected(slot) ? 'true' : undefined"
            :data-testid="`render-furniture-card-${slot.items[0]?.id}`"
            @click="emit('select', slot)" @keydown.enter.prevent="emit('select', slot)" @keydown.space.prevent="emit('select', slot)">
            <span class="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-bronze px-1 text-[9px] font-bold text-white"
              :aria-label="`数量 ${slot.items.length} 件`">
              {{ slot.items.length }}
            </span>
            <CatalogSelectionThumbnail class="h-14 w-14" :slot="slot" :product="displayedProduct(slot)"
              :failed-urls="failedImageUrls" @failed="failedImageUrls.add($event)" />
            <div class="min-w-0 flex-1">
              <h3 class="truncate text-xs font-semibold text-ink" :title="displayedProduct(slot)?.name || slot.label">
                {{ displayedProduct(slot)?.name || slot.label }}
              </h3>
              <p class="truncate text-[10px] text-muted tabular-nums">{{ dimensions(slot) }}</p>
              <p class="truncate text-[10px]" :class="slot.selectedItems.length ? 'font-semibold text-bronze' : 'text-muted'">
                {{ selectionLabel(slot) }}
              </p>
            </div>
          </article>
        </li>
      </ul>
      <div class="flex w-[120px] flex-none flex-col justify-center gap-1 border-l border-line pl-3 text-[10px] leading-4 text-muted">
        <strong class="text-xs font-semibold text-ink">当前画布家具</strong>
        <span data-testid="render-furniture-summary">{{ slots.length }} 类 · {{ furnitureCount }} 件</span>
      </div>
    </div>
  </footer>
</template>

<style scoped>
article.selected { border-color: #7c3aed; background: #f5f3ff; box-shadow: 0 0 0 2px #ddd6fe; }
article:focus-visible { outline: 2px solid #7c3aed; outline-offset: 2px; }
</style>
