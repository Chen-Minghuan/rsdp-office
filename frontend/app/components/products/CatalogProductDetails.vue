<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import type { ProductActionRef } from './CatalogProductActionBar.vue'
import type { RenderGalleryPreviewItem } from './CatalogProductRenderGalleryPlaceholder.vue'
import { parseProductLevels, type ProductGrade } from '~/utils/productLevels'

const props = withDefaults(defineProps<{
  name?: string | null
  subtitle?: string | null
  categoryLabel?: string | null
  sceneLabel?: string | null
  styleLabel?: string | null
  factoryLabel?: string | null
  leadTimeLabel?: string | null
  warrantyLabel?: string | null
  productLevel?: string | null
  availableLevels?: ProductGrade[]
  backTo: RouteLocationRaw
  backLabel?: string
  images: { id: string, url: string, primary: boolean }[]
  loading: boolean
  error?: string | null
  showMaterialsPlaceholder?: boolean
  productRef?: ProductActionRef | null
}>(), { showMaterialsPlaceholder: true, productRef: null, productLevel: null, availableLevels: undefined })

defineEmits<{ retry: [] }>()

const grades = computed<ProductGrade[]>(() => props.availableLevels ?? parseProductLevels(props.productLevel))
const selectedGrade = ref<ProductGrade | ''>('')
watch([grades, () => props.productLevel], ([list, level]) => {
  if (!list.length) {
    selectedGrade.value = ''
    return
  }
  const preferred = parseProductLevels(level)[0]
  if (preferred && list.includes(preferred)) {
    selectedGrade.value = preferred
  } else if (!selectedGrade.value || !list.includes(selectedGrade.value)) {
    selectedGrade.value = list[0]!
  }
}, { immediate: true })
const extraRenders = ref<RenderGalleryPreviewItem[]>([])

function summaryText(value: string | null | undefined) {
  if (value === undefined) return '待核'
  const trimmed = value?.trim()
  return trimmed ? trimmed : '—'
}

function onRenderSwatch(payload: { swatchName: string, swatchColor: string }) {
  extraRenders.value = [
    ...extraRenders.value,
    { id: `preview-${Date.now()}-${extraRenders.value.length}`, ...payload },
  ]
}
</script>

<template>
  <div class="min-h-full min-w-0 bg-bg px-3 py-4 sm:px-6 sm:py-6">
    <div class="catalog-detail mx-auto w-full max-w-[1280px] border border-line/80 bg-white px-4 py-4 shadow-sm sm:px-7 sm:py-6">
      <header class="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
        <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <NuxtLink :to="backTo" :aria-label="backLabel || '返回商品库'" :title="backLabel || '返回商品库'" class="-ml-1.5 inline-flex size-8 shrink-0 items-center justify-center text-muted transition hover:text-ink">
            <AppIcon name="arrowLeft" size="4" aria-hidden="true" />
          </NuxtLink>
          <h1 class="min-w-0 break-words text-xl font-bold leading-tight tracking-tight text-ink sm:text-2xl">
            {{ name || '商品详情' }}
          </h1>
          <span v-if="subtitle" class="text-xs text-muted tabular-nums">{{ subtitle }}</span>
          <span v-if="subtitle && categoryLabel" class="text-xs text-line" aria-hidden="true">·</span>
          <span v-if="categoryLabel" class="text-xs text-muted">{{ categoryLabel }}</span>
          <span class="inline-flex items-center gap-0.5 text-[11px] leading-none" aria-label="评分 4.5 星">
            <span v-for="n in 4" :key="`h-star-${n}`" class="text-amber-500">★</span>
            <span class="text-amber-500/40">★</span>
          </span>
          <span class="inline-flex items-center gap-1 text-xs text-muted tabular-nums">
            <AppIcon name="heart" size="3.5" aria-hidden="true" />56
          </span>
          <slot name="badges" />
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <div v-if="grades.length" class="inline-flex border border-line" role="group" aria-label="面料等级" data-testid="product-grade-switcher">
            <button
              v-for="grade in grades"
              :key="grade"
              type="button"
              class="min-w-12 px-3 py-1.5 text-xs font-semibold transition"
              :class="selectedGrade === grade ? 'bg-accent text-white' : 'bg-white text-ink hover:bg-bg'"
              :aria-pressed="selectedGrade === grade"
              @click="selectedGrade = grade"
            >
              {{ grade }}级
            </button>
          </div>
          <slot name="actions" />
        </div>
      </header>

      <p v-if="loading" role="status" class="grid min-h-48 place-items-center text-sm text-muted">加载商品中…</p>
      <div v-else-if="error" role="alert" class="mt-4 flex flex-wrap items-center gap-3 border border-red-100 bg-red-50 p-4 text-sm text-red-800">
        <span>{{ error }}</span>
        <button type="button" class="font-semibold underline" @click="$emit('retry')">重试</button>
      </div>
      <div v-else>
        <div class="catalog-detail-body mt-5 grid min-w-0 items-start gap-6 lg:gap-8">
          <ProductsCatalogProductGallery :name="name || '商品'" :images="images" show-quick-actions :product-ref="productRef" />

          <div class="min-w-0 space-y-6">
            <slot :selected-grade="selectedGrade" />

            <ProductsCatalogProductMaterialsPlaceholder v-if="showMaterialsPlaceholder" :selected-grade="selectedGrade || undefined" @render-swatch="onRenderSwatch" />

            <div class="grid grid-cols-2 gap-x-6 gap-y-1 border-t border-line pt-4 text-xs leading-5 text-muted">
              <div>品类：<span class="text-ink">{{ summaryText(categoryLabel) }}</span></div>
              <div>场景：<span class="text-ink">{{ summaryText(sceneLabel) }}</span></div>
              <div>风格：<span class="text-ink">{{ summaryText(styleLabel) }}</span></div>
              <div>厂家：<span class="text-ink">{{ summaryText(factoryLabel) }}</span></div>
              <div>交期/发货时间：<span class="text-ink">{{ summaryText(leadTimeLabel) }}</span></div>
              <div>保修：<span class="text-ink">{{ summaryText(warrantyLabel) }}</span></div>
            </div>

            <section class="min-w-0 pt-1" aria-labelledby="catalog-product-info">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <span class="h-4 w-1 shrink-0 bg-accent" aria-hidden="true" />
                  <h2 id="catalog-product-info" class="text-sm font-bold text-ink">商品资料</h2>
                </div>
                <slot name="price" />
              </div>
              <div class="mt-2.5 space-y-1 text-xs leading-5 text-muted">
                <slot name="facts" />
              </div>
            </section>

            <div v-if="$slots.more" class="min-w-0">
              <slot name="more" />
            </div>
          </div>
        </div>

        <ProductsCatalogProductRenderGalleryPlaceholder v-if="showMaterialsPlaceholder" :name="name" :hero-image-url="images[0]?.url" :extra-renders="extraRenders" />
        <ProductsCatalogProductReviewsPlaceholder v-if="showMaterialsPlaceholder" />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 全局重置了 border-radius，这里显式覆盖为圆形。 */
.catalog-detail-back {
  border-radius: 9999px !important;
}

.catalog-detail {
  container-type: inline-size;
}

@container (min-width: 780px) {
  .catalog-detail-body {
    grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr);
  }
}
</style>
