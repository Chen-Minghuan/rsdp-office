<script setup lang="ts">
import ManualFurnitureGlyph from './ManualFurnitureGlyph.vue'
import { furnitureById, furnitureTemplateShowsSeat } from '~/utils/manualFurniture'
import { furnitureGlyphItem } from '~/utils/officeFurniture'

const props = withDefaults(defineProps<{
  templateId: string
  widthMm?: number
  depthMm?: number
  wingWidthMm?: number
  showSeat?: boolean
  selected?: boolean
  productSelected?: boolean
  highlightColor?: string
  thumbnail?: boolean
  strokeScale?: number
}>(), { showSeat: undefined })
const template = computed(() => furnitureById.get(props.templateId))
const item = computed(() => template.value ? {
  ...furnitureGlyphItem(template.value, props.widthMm, props.depthMm),
  ...(props.wingWidthMm ? { wingWidthMm: props.wingWidthMm } : {}),
} : null)
const seatVisible = computed(() => props.showSeat ?? furnitureTemplateShowsSeat(template.value))
const viewBox = computed(() => {
  if (!item.value) return '0 0 1 1'
  const { widthMm: w, depthMm: d } = item.value
  const padding = props.thumbnail ? Math.max(w, d) * 0.09 : 0
  if (props.thumbnail && seatVisible.value && template.value?.kind === 'desk') return `${-padding} ${-padding} ${w + padding * 2} ${d + 540 + padding * 2}`
  if (props.thumbnail && seatVisible.value && ['four-desk', 'pair-desk'].includes(template.value?.kind || '')
    && !(template.value?.id || '').startsWith('desk-l-pair')) return `${-padding} ${-540 - padding} ${w + padding * 2} ${d + 1080 + padding * 2}`
  return `${-padding} ${-padding} ${w + padding * 2} ${d + padding * 2}`
})
</script>

<template>
  <svg :viewBox="viewBox" :data-furniture-template="templateId" class="block h-full w-full overflow-visible" aria-hidden="true">
    <ManualFurnitureGlyph v-if="item" :item="item" :selected="selected" :product-selected="productSelected" :highlight-color="highlightColor" :stroke-scale="strokeScale" :show-seat="seatVisible" />
  </svg>
</template>
