<script setup lang="ts">
import type { ProductDetail } from '~/types/imported-products'
import { catalogSourceLabel } from '~/utils/catalogSource'
import { hasSelectedProduct, slotItemBadge } from '~/utils/catalogSelection'

const route = useRoute()
const router = useRouter()
const api = useOfficeApi()
const rspuId = route.params.rspuId as string

const isLoading = ref(true)
const error = ref<string | null>(null)
const product = ref<ProductDetail | null>(null)
const selectedVariantId = ref('')
const materialNames = ref(new Map<string, string>())
const productMaterial = computed(() => (product.value?.materialTags ?? [])
  .map(code => materialNames.value.get(code) || code).join('、'))

const {
  active: selectionActive,
  ready: selectionReady,
  loadError: selectionLoadError,
  activeSlot: selectionActiveSlot,
  floorId: selectionFloorId,
  zoneId: selectionZoneId,
  targetIds: selectionTargetIds,
  ensureCanvas: ensureSelectionCanvas,
  productLinkQuery,
} = useCatalogSelection()
const selectedVariant = computed(() => product.value?.variants.find(variant => variant.variantId === selectedVariantId.value)
  || product.value?.variants[0] || null)
/** 应用范围：URL 多件默认整批（补选子集或整组），单件默认仅此把；可切换为从组内任选 1 把。 */
const applyScope = ref<'group' | 'single'>('group')
const singleTargetId = ref('')
watch(selectionTargetIds, ids => {
  applyScope.value = ids.length > 1 ? 'group' : 'single'
  singleTargetId.value = ids[0] || ''
}, { immediate: true })
const effectiveTargetIds = computed(() => {
  const ids = selectionTargetIds.value
  if (applyScope.value === 'single') {
    const id = singleTargetId.value || ids[0] || ''
    return id ? [id] : ids.slice(0, 1)
  }
  // 单件进入时默认仅此把，用户显式选整组才扩为完整槽位；多件进入保持 URL 子集（补选/整组）。
  if (ids.length <= 1 && selectionActiveSlot.value) return selectionActiveSlot.value.items.map(item => item.id)
  return ids
})
const groupScopeLabel = computed(() => {
  const slot = selectionActiveSlot.value
  if (!slot) return ''
  const ids = selectionTargetIds.value
  if (ids.length > 1 && ids.length < slot.items.length) return `本次 ${ids.length} 件（仅未选家具）`
  const n = ids.length > 1 ? ids.length : slot.items.length
  return slot.selectedItems.length ? `整组 ${n} 件（全部替换，含已选）` : `整组 ${n} 件`
})
const {
  loading: bindingLoading,
  applying: bindingApplying,
  error: bindingError,
  prepare: prepareBinding,
  matchingCandidates,
  choose: chooseCandidate,
} = useModuleProductBinding({
  floorId: () => selectionFloorId.value,
  zoneId: () => selectionZoneId.value,
  targetIds: () => effectiveTargetIds.value,
  rspuId: () => rspuId,
  variantId: () => selectedVariant.value?.variantId || '',
  productName: () => product.value?.productName || '',
})

const choosing = computed(() => bindingLoading.value || bindingApplying.value)
const canChoose = computed(() => selectionActive.value && !!product.value && product.value.status === 'active')
const positionLabel = computed(() => selectionActiveSlot.value?.label || '当前目标')
const chooseLabel = computed(() => {
  if (bindingApplying.value) return '正在填入…'
  if (bindingLoading.value) return '正在核验…'
  return product.value && product.value.status !== 'active' ? '非在售商品不可选择' : '选择该商品'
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
        await navigateTo({ path: `/products/local/${replacements[0]!.localProductId}`, query: { from: 'catalog' } }, { replace: true })
      }
    } catch { /* Keep the original error when the directory is unavailable. */ }
  } finally {
    isLoading.value = false
  }
}

async function chooseProduct() {
  if (!canChoose.value || choosing.value) return
  const loaded = selectionReady.value || await ensureSelectionCanvas()
  if (!loaded) {
    bindingError.value = selectionLoadError.value || '选品清单加载失败，请从产品选型重新进入'
    return
  }
  const recommendation = await prepareBinding()
  if (!recommendation) return
  const candidates = matchingCandidates()
  if (!candidates.length) {
    bindingError.value = `「${product.value?.productName || '该商品'}」的可选规格不符合当前位置的尺寸或品类，请更换规格或其他商品。`
    return
  }
  const candidate = candidates.find(item => item.tier === 'CLOSE') || candidates[0]!
  if (await chooseCandidate(candidate)) await router.push({ path: '/products', query: productLinkQuery(effectiveTargetIds.value) })
}

function formatPrice(price: number | null) {
  return price == null ? '—' : `¥ ${price.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(date: string) {
  const ts = new Date(date)
  return Number.isNaN(ts.getTime()) ? '—' : ts.toLocaleDateString('zh-CN')
}

onMounted(() => {
  void loadProduct()
  if (selectionActive.value) void ensureSelectionCanvas()
})
</script>

<template>
  <div class="min-h-full">
  <ProductsCatalogProductDetails :name="product ? product.productName || '未命名商品' : undefined" back-to="/products"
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
    <ProductsCatalogProductSpecifications v-model:selected-id="selectedVariantId" :variants="specifications" :has-product-material="Boolean(productMaterial)" price-label="Office 展示价" />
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
  <div v-if="selectionActive" class="fixed bottom-5 right-5 z-40 w-[min(380px,calc(100vw-2.5rem))]">
    <div class="border border-line bg-white p-3 shadow-[0_12px_32px_rgba(15,23,42,0.18)]">
      <p class="text-xs leading-5 text-muted">
        将填入「<strong class="text-ink">{{ positionLabel }}</strong>」位置 · {{ effectiveTargetIds.length > 1 ? `同组 ${effectiveTargetIds.length} 件` : '仅 1 件' }}
      </p>
      <div v-if="selectionActiveSlot && selectionActiveSlot.items.length > 1" class="mt-2 space-y-1.5 text-xs text-ink" data-testid="catalog-apply-scope">
        <label class="flex items-center gap-1.5">
          <input v-model="applyScope" type="radio" value="group" :disabled="choosing" data-testid="catalog-apply-scope-group">
          {{ groupScopeLabel }}
        </label>
        <label class="flex items-center gap-1.5">
          <input v-model="applyScope" type="radio" value="single" :disabled="choosing" data-testid="catalog-apply-scope-single">
          仅换此把
        </label>
        <select v-if="applyScope === 'single'" v-model="singleTargetId" aria-label="选择家具子项" :disabled="choosing"
          class="ml-5 border border-line bg-white px-1.5 py-1" data-testid="catalog-single-target">
          <option v-for="item in selectionActiveSlot.items" :key="item.id" :value="item.id">
            {{ slotItemBadge(selectionActiveSlot, item.id) }}{{ hasSelectedProduct(item) ? '（已选）' : '（未选）' }}
          </option>
        </select>
      </div>
      <p v-if="bindingError" role="alert" class="mt-2 border border-red-100 bg-red-50 px-2 py-1.5 text-xs leading-5 text-red-800">{{ bindingError }}</p>
      <div class="mt-2 flex items-center gap-2">
        <NuxtLink :to="{ path: '/products', query: productLinkQuery(effectiveTargetIds) }" class="text-xs font-semibold text-accent-ink hover:underline">返回商品库</NuxtLink>
        <button type="button" class="ml-auto bg-bronze px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-bronze-dark disabled:opacity-50"
          :disabled="!canChoose || choosing" data-testid="catalog-select-product" @click="chooseProduct">{{ chooseLabel }}</button>
      </div>
    </div>
  </div>
  </div>
</template>
