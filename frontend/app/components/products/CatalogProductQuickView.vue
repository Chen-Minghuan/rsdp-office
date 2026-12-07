<script setup lang="ts">
import { localProductId, localProductReference } from '~/utils/catalogProductReference'

const props = withDefaults(defineProps<{
  reference: string
  fallbackName?: string | null
  showApply?: boolean
  applyDisabled?: boolean
  applying?: boolean
}>(), { fallbackName: null, showApply: false, applyDisabled: false, applying: false })

const emit = defineEmits<{ close: [], apply: [variantId: string] }>()

const api = useOfficeApi()
const isLoading = ref(true)
const error = ref<string | null>(null)
const name = ref('')
const badge = ref('')
const onSale = ref(false)
const priceLabel = ref('参考价')
const facts = ref<{ label: string, value: string, wide?: boolean }[]>([])
const images = ref<{ id: string, url: string, primary: boolean }[]>([])
const specifications = ref<{
  id: string
  name?: string | null
  dimensions?: string | null
  color?: string | null
  material?: string | null
  referencePrice?: number | null
  status?: string
}[]>([])
const productRetailPrice = ref<number | null>(null)
const selectedVariantId = ref('')
const closeButton = ref<HTMLButtonElement>()

const selected = computed(() => specifications.value.find(variant => variant.id === selectedVariantId.value))
const displayPrice = computed(() => selected.value?.referencePrice !== undefined
  ? selected.value.referencePrice
  : productRetailPrice.value)
const selectedAvailable = computed(() => !selected.value || selected.value.status === undefined || selected.value.status === 'active')
const applyEnabled = computed(() => props.showApply && !props.applyDisabled && !props.applying && !isLoading.value && !error.value && selectedAvailable.value)
function applySelected() {
  if (selectedVariantId.value) emit('apply', selectedVariantId.value)
}

async function load() {
  isLoading.value = true
  error.value = null
  try {
    const localId = localProductId(props.reference)
    if (localId) await loadLocal(localId)
    else await loadShared()
    selectedVariantId.value = specifications.value.find(variant => variant.status === 'active')?.id
      || specifications.value[0]?.id || ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '加载商品失败'
  } finally {
    isLoading.value = false
  }
}

async function loadShared() {
  const product = await api.getProduct(props.reference)
  name.value = product.productName || props.fallbackName || '未命名商品'
  badge.value = 'RSDP 商品'
  onSale.value = product.status === 'active'
  priceLabel.value = '公共销售价'
  productRetailPrice.value = product.retailPrice
  const gallery = product.images.filter(image => image.storageUrl).map(image => ({
    id: image.imageId, url: image.storageUrl, primary: image.primary,
  }))
  if (product.primaryImageUrl && !gallery.some(image => image.url === product.primaryImageUrl)) {
    gallery.unshift({ id: 'primary', url: product.primaryImageUrl, primary: true })
  }
  images.value = gallery
  const materialNames = (product.materialTags ?? []).join('、')
  facts.value = [
    { label: '商品编码', value: product.rspuCode || product.rspuId },
    { label: '外部编码', value: product.externalCode || '—' },
    { label: '主色', value: product.colorPrimaryName || '—' },
    ...(materialNames ? [{ label: '材质', value: materialNames, wide: true }] : []),
    ...(product.description?.trim() ? [{ label: '商品描述', value: product.description, wide: true }] : []),
  ]
  specifications.value = product.variants.map(variant => ({
    id: variant.variantId,
    name: variant.displayName,
    dimensions: variant.sizeText?.trim() || variant.dimensionsText || variant.sizeCode,
    color: variant.colorText || variant.colorCode,
    material: variant.materialText?.trim() || variant.materialCode,
    referencePrice: variant.status === 'active' ? variant.retailPrice ?? product.retailPrice ?? null : null,
    status: variant.status,
  }))
}

async function loadLocal(localId: string) {
  const detail = await api.getLocalProduct(localId)
  name.value = detail.product.name || props.fallbackName || '未命名商品'
  badge.value = '本地商品'
  productRetailPrice.value = detail.variants[0]?.referencePrice ?? null
  images.value = detail.images.flatMap((image, index) => image.id
    ? [{ id: image.id, url: api.localProductImagePath(image.id), primary: index === 0 }]
    : [])
  facts.value = [
    { label: '厂内型号', value: detail.product.factoryModel || '—' },
    { label: '产品分类', value: detail.product.categoryCode || '—' },
  ]
  specifications.value = detail.variants.map((variant, index) => {
    const dimensions = [variant.widthMm, variant.depthMm, variant.heightMm].filter(value => value != null)
    return {
      id: variant.id ? localProductReference(variant.id) : String(index),
      name: variant.name,
      dimensions: dimensions.length ? `${dimensions.join(' × ')} mm` : variant.sizeText?.trim(),
      color: variant.color,
      material: variant.material,
      referencePrice: variant.referencePrice ?? null,
    }
  })
}

function formatPrice(price: number) {
  return `¥ ${price.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

onMounted(async () => {
  await load()
  closeButton.value?.focus()
})
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[130] flex items-center justify-center bg-black/45 p-4" @click.self="emit('close')" @keydown.esc="emit('close')">
      <section role="dialog" aria-modal="true" aria-label="商品详情" data-testid="catalog-product-quick-view"
        class="flex max-h-[90vh] w-full max-w-4xl flex-col bg-white shadow-2xl" tabindex="-1">
        <header class="flex min-w-0 items-center gap-2 border-b border-line px-5 py-4">
          <h2 class="min-w-0 truncate text-lg font-bold text-ink">{{ name || fallbackName || '商品详情' }}</h2>
          <template v-if="!isLoading && !error">
            <span class="shrink-0 border border-accent-line bg-accent-tint px-2 py-1 text-xs font-semibold text-accent-ink">{{ badge }}</span>
            <span v-if="onSale" class="shrink-0 bg-green/10 px-2 py-1 text-xs font-semibold text-green">在售</span>
          </template>
          <button ref="closeButton" type="button" aria-label="关闭商品详情" title="关闭"
            class="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-bg hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            @click="emit('close')">
            <AppIcon name="close" size="4" />
          </button>
        </header>

        <p v-if="isLoading" role="status" class="grid min-h-48 place-items-center text-sm text-muted">加载商品中…</p>
        <div v-else-if="error" role="alert" class="flex flex-wrap items-center gap-3 border border-red-100 bg-red-50 p-4 text-sm text-red-800">
          <span>{{ error }}</span>
          <button type="button" class="font-semibold underline" @click="load">重试</button>
        </div>
        <div v-else class="grid min-w-0 gap-4 overflow-y-auto p-4 sm:p-5 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <ProductsCatalogProductGallery :name="name" :images="images" />
          <div class="grid min-w-0 gap-4">
            <section class="border border-line bg-white p-4 sm:p-5" aria-label="商品资料">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-base font-semibold">商品资料</h3>
                <span v-if="displayPrice != null" class="text-lg font-bold text-accent-ink tabular-nums" aria-live="polite">{{ formatPrice(displayPrice) }}</span>
              </div>
              <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
                <div v-for="fact in facts" :key="fact.label" class="min-w-0" :class="fact.wide ? 'col-span-2' : ''">
                  <dt class="text-xs text-muted">{{ fact.label }}</dt>
                  <dd class="mt-1 whitespace-pre-wrap break-words text-sm font-medium" :class="fact.wide ? '' : 'font-semibold tabular-nums'">{{ fact.value }}</dd>
                </div>
              </dl>
            </section>
            <ProductsCatalogProductSpecifications v-model:selected-id="selectedVariantId" :variants="specifications" :price-label="priceLabel" />
          </div>
        </div>

        <footer class="flex items-center justify-end gap-3 border-t border-line px-5 py-3">
          <button type="button" class="border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" @click="emit('close')">关闭</button>
          <button v-if="showApply" type="button" :disabled="!applyEnabled"
            class="border border-accent bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-45"
            @click="applySelected">{{ applying ? '应用中…' : '应用到当前家具' }}</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>
