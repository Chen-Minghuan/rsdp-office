<script setup lang="ts">
import type { ProductDetail } from '~/types/imported-products'

const route = useRoute()
const backTo = computed(() => route.query.selectFor === '1' ? { path: '/products', query: route.query } : '/products')
const api = useOfficeApi()
const rspuId = route.params.rspuId as string

// 选品上下文：加载当前家具的框式推荐，筛出本商品下真正适配的规格。
const selection = useCatalogRecommendationSelection()
const selectionActive = selection.active
const isLoading = ref(true)
const error = ref<string | null>(null)
const product = ref<ProductDetail | null>(null)
const selectedVariantId = ref('')
const userSelectedVariant = ref(false)
const materialNames = ref(new Map<string, string>())
const productMaterial = computed(() => (product.value?.materialTags ?? [])
  .map(code => materialNames.value.get(code) || code).join('、'))

const activeVariantIds = computed(() => new Set((product.value?.variants ?? [])
  .filter(variant => variant.status === 'active')
  .map(variant => variant.variantId)))
const matchedCandidates = computed(() => {
  if (!selectionActive.value || !product.value) return []
  return (selection.recommendation.value?.candidates || [])
    .filter(candidate => candidate.product.rspuId === rspuId
      && !!candidate.product.variantId
      && activeVariantIds.value.has(candidate.product.variantId))
})
const matchedVariantIds = computed(() => new Set(matchedCandidates.value.map(candidate => candidate.product.variantId).filter((id): id is string => !!id)))
const variantMatchMap = computed(() => new Map(matchedCandidates.value.map(candidate => [candidate.product.variantId!, candidate])))
const firstMatchedVariantId = computed(() => matchedCandidates.value[0]?.product.variantId || '')

const selecting = ref(false)
const selectedVariant = computed(() => product.value?.variants.find(variant => variant.variantId === selectedVariantId.value))
const selectableVariant = computed(() => {
  return product.value?.status === 'active' && selectedVariant.value?.status === 'active'
})

const galleryImages = computed(() => {
  const current = product.value
  if (!current) return []
  const images = current.images.filter(image => image.storageUrl).map(image => ({
    id: image.imageId,
    url: image.storageUrl,
    primary: image.primary,
  }))
  if (current.primaryImageUrl && !images.some(image => image.url === current.primaryImageUrl)) {
    images.unshift({ id: 'primary', url: current.primaryImageUrl, primary: true })
  }
  return images
})

const specifications = computed(() => {
  const variants = product.value?.variants ?? []
  // 选品模式下，推荐匹配的规格优先排在前面，同时保留全部规格供手动选品。
  if (selectionActive.value && matchedCandidates.value.length) {
    const ordered: ReturnType<typeof toSpecification>[] = []
    const seen = new Set<string>()
    for (const candidate of matchedCandidates.value) {
      const id = candidate.product.variantId || ''
      if (!id || seen.has(id)) continue
      const variant = variants.find(item => item.variantId === id)
      if (!variant) continue
      seen.add(id)
      ordered.push(toSpecification(variant, id))
    }
    for (const variant of variants) {
      if (!seen.has(variant.variantId)) {
        ordered.push(toSpecification(variant, variant.variantId))
      }
    }
    return ordered
  }
  return variants.map(variant => toSpecification(variant, variant.variantId))
})

function toSpecification(variant: ProductDetail['variants'][number] | undefined, fallbackId: string) {
  if (!variant) {
    return {
      id: fallbackId,
      name: '未知规格',
      dimensions: null,
      color: null,
      material: null,
      packageCount: null,
      packageVolumeCbm: null,
      grossWeight: null,
      referencePrice: null,
      status: 'inactive',
    }
  }
  return {
    id: variant.variantId,
    name: variant.displayName,
    dimensions: variant.sizeText?.trim() || variant.dimensionsText || variant.sizeCode,
    color: variant.colorText || variant.colorCode,
    material: variant.materialText?.trim() || (variant.materialCode && (materialNames.value.get(variant.materialCode) || variant.materialCode)),
    packageCount: variant.packageCount,
    packageVolumeCbm: variant.packageVolumeCbm,
    grossWeight: variant.grossWeight,
    referencePrice: variant.status === 'active' ? variant.retailPrice ?? product.value?.retailPrice ?? null : null,
    status: variant.status,
  }
}

const displayPrice = computed(() => {
  const specification = specifications.value.find(variant => variant.id === selectedVariantId.value)
  return specification ? specification.referencePrice : product.value?.retailPrice
})

/** 选品模式下的适配提示，用于规格面板下方的辅助说明。 */
const selectionHint = computed(() => {
  if (!selectionActive.value) return ''
  if (selection.loading.value) return '正在读取框式推荐，匹配当前家具的适配规格…'
  if (selection.error.value) return selection.error.value
  if (!matchedCandidates.value.length) return '框式推荐未匹配到本商品规格，仍可在上方选择在售规格提交系统核验。'
  return ''
})

async function loadProduct() {
  isLoading.value = true
  error.value = null
  userSelectedVariant.value = false
  try {
    product.value = await api.getProduct(rspuId)
    if (!product.value) error.value = '商品不存在或已删除'
    else if (product.value.materialTags?.length || product.value.variants.some(variant => variant.materialCode && !variant.materialText?.trim())) {
      void api.listProductMaterials().then(items => {
        materialNames.value = new Map(items.map(item => [item.dictCode, item.dictName]))
      }).catch(() => { /* Keep showing the source codes while the dictionary is unavailable. */ })
    }
    const initial = product.value?.variants.find(variant => variant.status === 'active')?.variantId
      || product.value?.variants[0]?.variantId || ''
    selectedVariantId.value = selectionActive.value
      ? firstMatchedVariantId.value || initial
      : initial
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载商品失败'
    try {
      const replacements = await api.localProductReplacements(rspuId)
      if (replacements?.length === 1) {
        await navigateTo({ path: `/products/local/${replacements[0]!.localProductId}`, query: { ...route.query, from: 'catalog' } }, { replace: true })
      }
    } catch { /* Keep the original error when the directory is unavailable. */ }
  } finally {
    isLoading.value = false
  }
}

/** 开始提交后锁定当前规格，避免慢返回的推荐结果切换界面选中项。 */
watch(selecting, (busy) => {
  if (busy) userSelectedVariant.value = true
})

/** 推荐返回后，若用户尚未手动选择、未在提交中且当前选中不在适配清单里，自动跳到首个适配规格。 */
watch([selectionActive, firstMatchedVariantId, () => product.value], () => {
  if (!selectionActive.value || !product.value || userSelectedVariant.value || selecting.value) return
  if (matchedVariantIds.value.has(selectedVariantId.value)) return
  if (firstMatchedVariantId.value) {
    selectedVariantId.value = firstMatchedVariantId.value
  }
})

function onSelectVariant(variantId: string) {
  userSelectedVariant.value = true
  selectedVariantId.value = variantId
}

/** 点选"适配规格"徽标时切到该规格。 */
function onSelectMatchedVariant(variantId: string) {
  if (selecting.value) return
  onSelectVariant(variantId)
}

function formatPrice(price: number | null) {
  return price == null ? '—' : `¥ ${price.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(date: string) {
  const ts = new Date(date)
  return Number.isNaN(ts.getTime()) ? '—' : ts.toLocaleDateString('zh-CN')
}

onMounted(loadProduct)
</script>

<template>
  <div class="min-h-full">
  <ProductsCatalogProductDetails :name="product ? product.productName || '未命名商品' : undefined" :back-to="backTo"
    :images="galleryImages" :loading="isLoading" :error="error" @retry="loadProduct">
    <template v-if="product" #badges>
      <span class="border border-accent-line bg-accent-tint px-2 py-1 text-xs font-semibold text-accent-ink">RSDP 商品</span>
      <span v-if="product.status === 'active'" class="bg-green/10 px-2 py-1 text-xs font-semibold text-green">在售</span>
      <span v-if="selectionActive && matchedCandidates.length" class="border border-bronze bg-bronze/10 px-2 py-1 text-xs font-semibold text-bronze" data-testid="catalog-selection-badge">
        已适配 {{ matchedCandidates.length }} 个规格
      </span>
    </template>
    <template v-if="displayPrice != null" #price>
      <span class="text-lg font-bold text-accent-ink tabular-nums sm:text-xl" aria-live="polite">{{ formatPrice(displayPrice) }}</span>
    </template>
    <template v-if="product" #facts>
      <div class="min-w-0">
        <dt class="text-xs text-muted">商品编码</dt>
        <dd class="mt-1 break-words text-sm font-semibold tabular-nums">{{ product.rspuCode || product.rspuId }}</dd>
      </div>
      <div class="min-w-0">
        <dt class="text-xs text-muted">外部编码</dt>
        <dd class="mt-1 break-words text-sm font-semibold tabular-nums">{{ product.externalCode || '—' }}</dd>
      </div>
      <div class="min-w-0">
        <dt class="text-xs text-muted">主色</dt>
        <dd class="mt-1 break-words text-sm font-medium">{{ product.colorPrimaryName || '—' }}</dd>
      </div>
      <div v-if="productMaterial" class="col-span-2 min-w-0">
        <dt class="text-xs text-muted">材质</dt>
        <dd class="mt-1 break-words text-sm font-medium">{{ productMaterial }}</dd>
      </div>
      <div v-if="product.description?.trim()" class="col-span-2 min-w-0">
        <dt class="text-xs text-muted">商品描述</dt>
        <dd class="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{{ product.description }}</dd>
      </div>
    </template>
    <ProductsCatalogProductSpecifications :selected-id="selectedVariantId" :variants="specifications"
      :selection-disabled="selecting" :product-material="productMaterial"
      :always-show-select="selectionActive" @update:selected-id="onSelectVariant" />
    <section v-if="selectionActive" class="border border-line bg-white p-4 sm:p-5" aria-labelledby="catalog-selection-matches">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="catalog-selection-matches" class="text-base font-semibold">适配当前家具的规格</h2>
        <span v-if="matchedCandidates.length" class="text-xs text-muted">共 {{ matchedCandidates.length }} 条</span>
      </div>
      <p v-if="selectionHint" class="mt-3 text-xs" :class="selection.error.value ? 'text-red-700' : 'text-muted'">{{ selectionHint }}</p>
      <ul v-else class="mt-3 space-y-2" data-testid="catalog-matched-variants">
        <li v-for="candidate in matchedCandidates" :key="candidate.product.id">
          <button type="button"
            class="flex w-full items-center justify-between gap-3 border px-3 py-2 text-left text-xs transition"
            :class="candidate.product.variantId === selectedVariantId ? 'border-bronze bg-bronze/5' : 'border-line bg-white hover:bg-bg'"
            :disabled="selecting"
            :data-testid="`catalog-matched-variant-${candidate.product.variantId}`"
            @click="onSelectMatchedVariant(candidate.product.variantId || '')">
            <span class="min-w-0">
              <span class="block truncate text-sm font-semibold text-ink">{{ candidate.product.variant || candidate.product.variantId }}</span>
              <span class="mt-0.5 block text-muted">{{ candidate.product.widthMm }}×{{ candidate.product.depthMm }}mm<span v-if="candidate.rotationDeg"> · 需旋转 90°</span></span>
              <span class="mt-0.5 block text-muted">{{ candidate.matchReason || '同品类' }}</span>
            </span>
            <span class="flex-none text-right">
              <span class="block text-sm font-bold text-bronze">适配度 {{ candidate.relevanceScore == null ? '—' : Number(candidate.relevanceScore.toFixed(2)) }}</span>
              <span class="block text-muted">{{ Math.floor(candidate.fitRatio * 100) }}% 贴合</span>
            </span>
          </button>
        </li>
      </ul>
    </section>
    <template v-if="product?.createdAt || product?.updatedAt" #more>
      <details class="border border-line bg-white">
        <summary class="cursor-pointer px-4 py-3 text-sm font-semibold sm:px-5">商品记录</summary>
        <div class="border-t border-line p-4 sm:p-5">
          <dl class="grid grid-cols-2 gap-4">
            <div v-if="product.createdAt"><dt class="text-xs text-muted">创建时间</dt><dd class="mt-1 text-sm tabular-nums">{{ formatDate(product.createdAt) }}</dd></div>
            <div v-if="product.updatedAt"><dt class="text-xs text-muted">更新时间</dt><dd class="mt-1 text-sm tabular-nums">{{ formatDate(product.updatedAt) }}</dd></div>
          </dl>
        </div>
      </details>
    </template>
  </ProductsCatalogProductDetails>
  <ProductsCatalogProductSelection v-model:busy="selecting" :rspu-id="rspuId" :variant-id="selectedVariantId"
    :available="selectableVariant" />
  </div>
</template>
