<script setup lang="ts">
import type { Product } from '~/types/office'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { catalogSelectionReferenceImage, type CatalogSelectionSlot } from '~/utils/catalogSelection'

const props = defineProps<{
  slot: CatalogSelectionSlot
  product?: Product | null
  failedUrls: ReadonlySet<string>
}>()
const emit = defineEmits<{ failed: [url: string] }>()
const store = useOfficeStore()

function availableUrl(url?: string) {
  const src = url && sameOriginAssetUrl(url)
  return src && !props.failedUrls.has(src) ? src : null
}

const image = computed(() => {
  if (!props.product) return null
  const original = availableUrl(props.product.imageUrl)
  if (original) return { src: original, reference: false }
  if (store.catalogStatus !== 'ready') return null
  const reference = availableUrl(catalogSelectionReferenceImage(props.product, store.products))
  return reference ? { src: reference, reference: true } : null
})

function onError(event: Event) {
  const src = (event.target as HTMLImageElement).getAttribute('src')
  if (src) emit('failed', src)
}
</script>

<template>
  <span class="relative grid flex-none place-items-center overflow-hidden bg-bg/50"
    :title="image?.reference ? '原图不可用，显示名称、尺寸和颜色一致的本地商品参考图。原选品未变更。' : undefined">
    <img v-if="image" :key="image.src" :src="image.src" alt="" class="h-full w-full object-contain"
      :class="{ 'pb-3': image.reference }" @error="onError">
    <OfficeCanvasFurniturePreview v-else :template-id="slot.glyphTemplateId"
      :width-mm="slot.widthMm" :depth-mm="slot.depthMm" thumbnail />
    <span v-if="image?.reference" class="absolute bottom-0 text-[9px] leading-3 text-muted">参考图</span>
  </span>
</template>
