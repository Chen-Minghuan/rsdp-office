<script setup lang="ts">
import type { ProductActionRef } from './CatalogProductActionBar.vue'
import { sameOriginAssetUrl } from '~/utils/apiBase'

const props = withDefaults(defineProps<{
  name: string
  images: { id: string, url: string, primary: boolean }[]
  showQuickActions?: boolean
  productRef?: ProductActionRef | null
}>(), { showQuickActions: false, productRef: null })

const selectedImageId = ref<string>()
const selectedImage = computed(() => props.images.find(image => image.id === selectedImageId.value) ?? props.images[0])
const currentImageNumber = computed(() => props.images.findIndex(image => image.id === selectedImage.value?.id) + 1)
const actionHint = ref('')

function showActionHint() {
  actionHint.value = '可在商品库列表中使用收藏与组合功能'
}
</script>

<template>
  <section class="min-w-0" aria-label="商品图片">
    <div :class="showQuickActions ? 'bg-white' : 'border border-line bg-white p-3 sm:p-5'">
      <div class="aspect-[4/3] overflow-hidden bg-white" :class="showQuickActions ? 'sm:aspect-[16/10]' : 'border border-line sm:aspect-[8/5]'">
        <ProductImagePreview :src="selectedImage?.url" :alt="`${name}图片`" :magnifier-size="300" show-zoom-hint enable-lightbox />
      </div>
    </div>

    <ProductsCatalogProductActionBar v-if="showQuickActions && productRef" :key="productRef.rspuId" :product-ref="productRef" />
    <div v-else-if="showQuickActions" class="mt-4">
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="inline-flex min-h-8 items-center gap-1.5 border border-accent-line bg-white px-3 py-1 text-xs font-medium text-accent-ink transition hover:bg-accent-tint" @click="showActionHint">
          <AppIcon name="folder" size="3.5" aria-hidden="true" />
          <span>项目收藏</span>
          <AppIcon name="chevronDown" size="3" aria-hidden="true" />
        </button>
        <button type="button" class="inline-flex min-h-8 items-center gap-1.5 border border-accent-line bg-white px-3 py-1 text-xs font-medium text-accent-ink transition hover:bg-accent-tint" @click="showActionHint">
          <AppIcon name="heart" size="3.5" aria-hidden="true" />
          <span>个人收藏</span>
          <AppIcon name="chevronDown" size="3" aria-hidden="true" />
        </button>
        <button type="button" class="inline-flex min-h-8 items-center gap-1.5 border border-line bg-white px-3 py-1 text-xs font-medium text-ink transition hover:border-accent-line hover:text-accent-ink" @click="showActionHint">
          <AppIcon name="merge" size="3.5" aria-hidden="true" />
          <span>创建组合</span>
          <AppIcon name="chevronDown" size="3" aria-hidden="true" />
        </button>
      </div>
      <p v-if="actionHint" role="status" class="mt-2 text-[11px] text-muted">{{ actionHint }}</p>
    </div>

    <template v-if="showQuickActions && images.length > 0">
      <div class="mt-4">
        <div aria-label="选择商品图片" class="flex flex-wrap gap-2.5">
          <button v-for="(image, index) in images" :key="image.id" type="button"
            class="relative size-16 overflow-hidden border bg-white transition sm:size-[68px]"
            :class="selectedImage?.id === image.id ? 'border-accent-line ring-1 ring-inset ring-accent/40' : 'border-line/70 hover:border-accent-line'"
            :aria-label="image.primary ? '查看主图' : `查看商品图片 ${index + 1}`"
            :aria-pressed="selectedImage?.id === image.id" @click="selectedImageId = image.id">
            <img :src="sameOriginAssetUrl(image.url)" alt="" class="absolute inset-0 h-full w-full object-contain p-1" loading="lazy">
          </button>
        </div>
      </div>
    </template>
    <div v-else-if="images.length > 1" class="flex min-w-0 items-center justify-between gap-3 border-x border-b border-line bg-white px-3 py-2.5 sm:px-5 sm:py-3">
      <div aria-label="选择商品图片" class="flex min-w-0 gap-2 overflow-x-auto p-1">
        <button v-for="(image, index) in images" :key="image.id" type="button"
          class="relative grid size-14 shrink-0 place-items-center overflow-hidden border bg-white transition sm:size-[68px]"
          :class="selectedImage?.id === image.id ? 'border-accent ring-1 ring-inset ring-accent' : 'border-line hover:border-accent'"
          :aria-label="image.primary ? '查看主图' : `查看商品图片 ${index + 1}`"
          :aria-pressed="selectedImage?.id === image.id" @click="selectedImageId = image.id">
          <img :src="sameOriginAssetUrl(image.url)" alt="" class="absolute inset-0 h-full w-full object-contain" loading="lazy">
          <span v-if="image.primary" class="absolute bottom-0 left-0 bg-accent-ink px-1.5 py-0.5 text-[10px] text-white">主图</span>
        </button>
      </div>
      <span class="shrink-0 text-xs text-muted tabular-nums" aria-live="polite">
        第 {{ currentImageNumber }} 张 / 共 {{ images.length }} 张
      </span>
    </div>
  </section>
</template>
