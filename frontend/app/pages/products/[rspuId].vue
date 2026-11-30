<script setup lang="ts">
import type { ProductDetail } from '~/types/imported-products'
import { catalogSourceLabel } from '~/utils/catalogSource'

const route = useRoute()
const backTo = computed(() => route.query.selectFor === '1' ? { path: '/products', query: route.query } : '/products')
const api = useOfficeApi()
const rspuId = route.params.rspuId as string

const isLoading = ref(true)
const error = ref<string | null>(null)
const product = ref<ProductDetail | null>(null)
const selectedVariantId = ref('')
const materialNames = ref(new Map<string, string>())
const productMaterial = computed(() => (product.value?.materialTags ?? [])
  .map(code => materialNames.value.get(code) || code).join('、'))

const selecting = ref(false)
const selectedVariant = computed(() => product.value?.variants.find(variant => variant.variantId === selectedVariantId.value))
const selectableVariant = computed(() => product.value?.status === 'active' && selectedVariant.value?.status === 'active')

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
const specifications = computed(() => (product.value?.variants ?? []).map(variant => ({
  id: variant.variantId,
  name: variant.displayName,
  dimensions: variant.sizeText?.trim() || variant.dimensionsText || variant.sizeCode,
  color: variant.colorText || variant.colorCode,
  material: variant.materialText?.trim() || (variant.materialCode && (materialNames.value.get(variant.materialCode) || variant.materialCode)),
  packageCount: variant.packageCount,
  packageVolumeCbm: variant.packageVolumeCbm,
  grossWeight: variant.grossWeight,
  referencePrice: variant.retailPrice,
  status: variant.status,
})))

async function loadProduct() {
  isLoading.value = true
  error.value = null
  try {
    product.value = await api.getProduct(rspuId)
    if (!product.value) error.value = '商品不存在或已删除'
    else if (product.value.materialTags?.length || product.value.variants.some(variant => variant.materialCode && !variant.materialText?.trim())) {
      void api.listProductMaterials().then(items => {
        materialNames.value = new Map(items.map(item => [item.dictCode, item.dictName]))
      }).catch(() => { /* Keep showing the source codes while the dictionary is unavailable. */ })
    }
    selectedVariantId.value = product.value?.variants.find(variant => variant.status === 'active')?.variantId
      || product.value?.variants[0]?.variantId || ''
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
      <span v-if="product.status" class="px-2 py-1 text-xs font-semibold"
        :class="product.status === 'active' ? 'bg-green/10 text-green' : 'bg-white text-muted'">
        {{ product.status === 'active' ? '在售' : '非在售' }}
      </span>
    </template>
    <template v-if="product?.retailPrice != null" #price>
      <span class="text-lg font-bold text-accent-ink tabular-nums sm:text-xl">{{ formatPrice(product.retailPrice) }}</span>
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
      <div class="min-w-0">
        <dt class="text-xs text-muted">商品来源</dt>
        <dd class="mt-1 break-words text-sm font-medium">{{ catalogSourceLabel(product.sourceChannel, product.sourceFactoryName || product.ownerFactoryCode) }}</dd>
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
    <ProductsCatalogProductSpecifications v-model:selected-id="selectedVariantId" :variants="specifications" :selection-disabled="selecting" :has-product-material="Boolean(productMaterial)" price-label="Office 展示价" />
    <template v-if="product" #more>
      <details class="border border-line bg-white">
        <summary class="cursor-pointer px-4 py-3 text-sm font-semibold sm:px-5">商品记录</summary>
        <div class="border-t border-line p-4 sm:p-5">
          <dl class="grid grid-cols-2 gap-4">
            <div><dt class="text-xs text-muted">创建时间</dt><dd class="mt-1 text-sm tabular-nums">{{ formatDate(product.createdAt) }}</dd></div>
            <div><dt class="text-xs text-muted">更新时间</dt><dd class="mt-1 text-sm tabular-nums">{{ formatDate(product.updatedAt) }}</dd></div>
          </dl>
        </div>
      </details>
    </template>
  </ProductsCatalogProductDetails>
  <ProductsCatalogProductSelection v-model:busy="selecting" :variant-id="selectedVariantId"
    :available="selectableVariant" />
  </div>
</template>
