<script setup lang="ts">
import type { ProductDetail } from '~/types/imported-products'
import { parseProductLevels, type ProductGrade } from '~/utils/productLevels'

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
const selectedGrade = ref<ProductGrade>()
const userSelectedVariant = ref(false)
const materialNames = ref(new Map<string, string>())
const sceneNames = ref(new Map<string, string>())
const styleNames = ref(new Map<string, string>())
const productMaterial = computed(() => (product.value?.materialTags ?? [])
  .map(code => materialNames.value.get(code) || code).join('、'))
const categoryLabel = computed(() => (product.value?.categoryPath ?? []).filter(Boolean).join(' / ') || null)
const sceneLabel = computed(() => (product.value?.sceneTags ?? [])
  .map(code => sceneNames.value.get(code) || code).filter(Boolean).join('、') || null)
const styleLabel = computed(() => (product.value?.styleCodes ?? [])
  .map(code => styleNames.value.get(code) || code).filter(Boolean).join('、') || null)
const factoryLabel = computed(() => product.value?.sourceFactoryName?.trim() || product.value?.ownerFactoryCode?.trim() || null)
const warrantyLabel = computed(() => product.value?.warrantyYears != null ? `${product.value.warrantyYears} 年` : null)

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
const firstMatchedVariantId = computed(() => matchedCandidates.value[0]?.product.variantId || '')

const selecting = ref(false)
const selectedVariant = computed(() => product.value?.variants.find(variant => variant.variantId === selectedVariantId.value))
const variantLevels = computed(() => new Map((product.value?.variants ?? [])
  .map(variant => [variant.variantId, parseProductLevels(variant.productLevel)])))
const variantGrades = computed(() => parseProductLevels(...Array.from(variantLevels.value.values(), values => values.join(' '))))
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
    referencePrice: variant.status === 'active'
      ? variant.retailPrice ?? (variantGrades.value.length ? null : product.value?.retailPrice ?? null)
      : null,
    grades: variantLevels.value.get(variant.variantId),
    status: variant.status,
  }
}

const displayPrice = computed(() => {
  const specification = specifications.value.find(variant => variant.id === selectedVariantId.value)
  return specification ? specification.referencePrice : product.value?.retailPrice
})

async function loadProduct() {
  isLoading.value = true
  error.value = null
  userSelectedVariant.value = false
  try {
    product.value = await api.getProduct(rspuId)
    if (!product.value) error.value = '商品不存在或已删除'
    else {
      if (product.value.materialTags?.length || product.value.variants.some(variant => variant.materialCode && !variant.materialText?.trim())) {
        void api.listProductMaterials().then(items => {
          materialNames.value = new Map(items.map(item => [item.dictCode, item.dictName]))
        }).catch(() => { /* Keep showing the source codes while the dictionary is unavailable. */ })
      }
      if (product.value.sceneTags?.length) {
        void api.listProductScenes().then(items => {
          sceneNames.value = new Map(items.map(item => [item.dictCode, item.dictName]))
        }).catch(() => { /* Keep showing the source codes while the dictionary is unavailable. */ })
      }
      if (product.value.styleCodes?.length) {
        void api.listProductStyles().then(items => {
          styleNames.value = new Map(items.map(item => [item.dictCode, item.dictName]))
        }).catch(() => { /* Keep showing the source codes while the dictionary is unavailable. */ })
      }
    }
    const initial = product.value?.variants.find(variant => variant.status === 'active')?.variantId
      || product.value?.variants[0]?.variantId || ''
    selectVariant(selectionActive.value
      ? firstMatchedVariantId.value || initial
      : initial)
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
    selectVariant(firstMatchedVariantId.value)
  }
})

function onSelectVariant(variantId: string) {
  userSelectedVariant.value = true
  selectVariant(variantId)
}

function selectVariant(variantId: string, grade = selectedGrade.value) {
  const levels = variantLevels.value.get(variantId)
  selectedVariantId.value = variantId
  selectedGrade.value = grade && levels?.includes(grade) ? grade : levels?.[0]
}

function onSelectGrade(grade: ProductGrade) {
  if (selecting.value) return
  const matching = (product.value?.variants ?? []).filter(variant => variantLevels.value.get(variant.variantId)?.includes(grade))
  const next = matching.find(variant => variant.variantId === selectedVariantId.value && variant.status === 'active')
    ?? matching.find(variant => matchedVariantIds.value.has(variant.variantId))
    ?? matching.find(variant => variant.status === 'active') ?? matching[0]
  if (!next) return
  userSelectedVariant.value = true
  selectVariant(next.variantId, grade)
}

function formatPrice(price: number | null) {
  return price == null ? '—' : `¥ ${price.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

onMounted(loadProduct)
</script>

<template>
  <div class="min-h-full">
  <ProductsCatalogProductDetails :name="product ? product.productName || '未命名商品' : undefined"
    :subtitle="product ? `型号：${product.rspuCode || product.rspuId}` : undefined"
    :category-label="categoryLabel"
    :scene-label="sceneLabel"
    :style-label="styleLabel"
    :factory-label="factoryLabel"
    :warranty-label="warrantyLabel"
    :product-level="product?.productLevel"
    :variant-grades="variantGrades" :selected-grade="selectedGrade" :grade-selection-disabled="selecting"
    :product-ref="product ? { rspuId: product.rspuId, variantId: selectedVariantId, productName: product.productName || '未命名商品', primaryImageUrl: galleryImages[0]?.url || null } : null"
    :back-to="backTo" :images="galleryImages" :loading="isLoading" :error="error" @retry="loadProduct" @select-grade="onSelectGrade">
    <template #default>
      <ProductsCatalogProductSpecifications :selected-id="selectedVariantId" :variants="specifications"
        editorial :selected-grade="selectedGrade"
        :selection-disabled="selecting" :product-material="productMaterial"
        :always-show-select="selectionActive" @update:selected-id="onSelectVariant" />
    </template>
    <template v-if="product" #badges>
      <span class="border border-accent-line bg-accent-tint px-2 py-0.5 text-xs font-semibold text-accent-ink">RSDP 商品</span>
      <span v-if="product.status === 'active'" class="bg-green/10 px-2 py-0.5 text-xs font-semibold text-green">在售</span>
      <span v-if="selectionActive && matchedCandidates.length" class="border border-bronze bg-bronze/10 px-2 py-0.5 text-xs font-semibold text-bronze" data-testid="catalog-selection-badge">
        已适配 {{ matchedCandidates.length }} 个规格
      </span>
    </template>
    <template v-if="displayPrice != null" #price>
      <span class="text-base font-bold text-accent-ink tabular-nums sm:text-lg" aria-live="polite">{{ formatPrice(displayPrice) }}</span>
    </template>
    <template v-if="product" #facts>
      <div class="grid grid-cols-2 gap-x-6">
        <div>商品编码：<span class="text-ink tabular-nums">{{ product.rspuCode || product.rspuId || '待核' }}</span></div>
        <div>外部编码：<span class="text-ink tabular-nums">{{ product.externalCode || '—' }}</span></div>
      </div>
      <div>主色：<span class="text-ink">{{ product.colorPrimaryName || '—' }}</span></div>
      <div>材质：<span class="text-ink">{{ productMaterial || selectedVariant?.materialText || '待核' }}</span></div>
      <div v-if="product.description?.trim()" class="whitespace-pre-wrap break-words">商品描述：<span class="text-ink">{{ product.description }}</span></div>
      <div>定制尺寸：<span class="text-ink">待核</span></div>
      <div>定制材料/面料：<span class="text-ink">待核（视厂家或款式是否支持来料加工）</span></div>
    </template>
  </ProductsCatalogProductDetails>
  <ProductsCatalogProductSelection v-model:busy="selecting" :rspu-id="rspuId" :variant-id="selectedVariantId"
    :available="selectableVariant" />
  </div>
</template>
