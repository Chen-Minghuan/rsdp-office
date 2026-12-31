<script setup lang="ts">
import type { LocalProductDetail } from '~/types/local-products'
import { localProductReference } from '~/utils/catalogProductReference'
import { parseProductLevels } from '~/utils/productLevels'

definePageMeta({ alias: '/products/admin/:productId' })

const route = useRoute()
const router = useRouter()
const api = useOfficeApi()
const adminView = computed(() => route.path.startsWith('/products/admin/'))
const workspaceId = computed(() => typeof route.query.workspaceId === 'string' ? route.query.workspaceId : '')
const detail = ref<LocalProductDetail>()
const categoryName = ref<string>()
const isLoading = ref(true)
const error = ref('')
const selecting = ref(false)
const deleting = ref(false)
const deleteError = ref('')
const deleteDialog = ref<HTMLDialogElement | null>(null)
const selectedVariantId = ref('')
const userSelectedVariant = ref(false)
let productRequest = 0

const localProductId = String(route.params.productId)
const localRspuReference = computed(() => localProductReference(localProductId))

// 选品上下文：与公共详情一致，通过框式推荐识别真正适配的规格。
const selection = useCatalogRecommendationSelection()
const selectionActive = computed(() => !adminView.value && selection.active.value)
const availableVariantIds = computed(() => new Set((detail.value?.variants ?? [])
  .map(variant => variant.id)
  .filter(Boolean)))
const matchedCandidates = computed(() => {
  if (!selectionActive.value || !detail.value) return []
  return (selection.recommendation.value?.candidates || [])
    .filter(candidate => candidate.product.rspuId === localRspuReference.value)
    .filter(candidate => {
      const localId = localVariantIdOf(candidate)
      return !!localId && availableVariantIds.value.has(localId)
    })
})
const matchedVariantLocalIds = computed(() => {
  // 推荐侧变体 ID 形如 OFFICE-LOCAL-<variantId>，剥回本地 variant.id。
  const prefix = localProductReference('')
  return new Set(
    matchedCandidates.value
      .map(candidate => candidate.product.variantId || candidate.product.id || '')
      .filter(Boolean)
      .map(id => id.startsWith(prefix) ? id.slice(prefix.length) : id),
  )
})
const firstMatchedVariantLocalId = computed(() => {
  const candidate = matchedCandidates.value[0]
  if (!candidate) return ''
  const prefix = localProductReference('')
  const id = candidate.product.variantId || candidate.product.id || ''
  return id.startsWith(prefix) ? id.slice(prefix.length) : id
})
const selectedVariant = computed(() => detail.value?.variants.find(variant => variant.id === selectedVariantId.value))
const availableLevels = computed(() => parseProductLevels(detail.value?.product.productLevel))
const variantReference = computed(() => selectedVariant.value?.id ? localProductReference(selectedVariant.value.id) : '')
const selectableVariant = computed(() => {
  return !!variantReference.value
})
const backTo = computed(() => {
  if (adminView.value) return { path: '/products/admin', query: route.query }
  if (route.query.selectFor === '1') return { path: '/products', query: route.query }
  return route.query.from === 'catalog' ? '/products' : '/products/local'
})
const images = computed(() => (detail.value?.images ?? []).flatMap((image, index) => image.id
  ? [{ id: image.id, url: adminView.value ? api.adminLocalProductImagePath(workspaceId.value, image.id)
    : api.localProductImagePath(image.id), primary: index === 0 }]
  : []))

const specifications = computed(() => {
  const variants = detail.value?.variants ?? []
  // 选品模式下，推荐匹配的规格优先排在前面，同时保留全部规格供手动选品。
  if (selectionActive.value && matchedCandidates.value.length) {
    const ordered: ReturnType<typeof toSpecification>[] = []
    const seen = new Set<string>()
    for (const candidate of matchedCandidates.value) {
      const localId = localVariantIdOf(candidate)
      if (!localId || seen.has(localId)) continue
      const variant = variants.find(item => item.id === localId)
      if (!variant) continue
      seen.add(localId)
      ordered.push(toSpecification(variant, localId))
    }
    for (const variant of variants) {
      if (!seen.has(variant.id)) {
        ordered.push(toSpecification(variant))
      }
    }
    return ordered
  }
  return variants.map(variant => toSpecification(variant))
})

function toSpecification(variant: LocalProductDetail['variants'][number] | undefined, fallbackId = '') {
  if (!variant) {
    return { id: fallbackId, name: '未知规格', dimensions: null, color: null, material: null, referencePrice: null }
  }
  const dimensions = [variant.widthMm, variant.depthMm, variant.heightMm].filter(value => value != null)
  return {
    id: variant.id ?? fallbackId,
    name: variant.name,
    dimensions: dimensions.length ? `${dimensions.join(' × ')} mm` : variant.sizeText?.trim(),
    color: variant.color,
    material: variant.material,
    referencePrice: variant.referencePrice ?? null,
  }
}

async function loadProduct() {
  const request = ++productRequest
  isLoading.value = true
  error.value = ''
  detail.value = undefined
  categoryName.value = undefined
  userSelectedVariant.value = false
  try {
    if (adminView.value && !workspaceId.value) throw new Error('请返回商品管理选择工作区')
    const product = await (adminView.value ? api.getAdminLocalProduct(workspaceId.value, localProductId)
      : api.getLocalProduct(localProductId))
    if (request !== productRequest) return
    detail.value = product
    const initial = product.variants[0]?.id || ''
    selectedVariantId.value = selectionActive.value
      ? firstMatchedVariantLocalId.value || initial
      : initial
    void api.listLocalProductCategories().then(categories => {
      if (request === productRequest) categoryName.value = categories.find(item => item.dictCode === product.product.categoryCode)?.dictName
    }).catch(() => {})
  } catch (cause) {
    if (request === productRequest) error.value = cause instanceof Error ? cause.message : '本地商品加载失败'
  } finally {
    if (request === productRequest) isLoading.value = false
  }
}

watch(selecting, (busy) => {
  if (busy) userSelectedVariant.value = true
})

watch([selectionActive, firstMatchedVariantLocalId, () => detail.value], () => {
  if (!selectionActive.value || !detail.value || userSelectedVariant.value || selecting.value) return
  if (matchedVariantLocalIds.value.has(selectedVariantId.value)) return
  if (firstMatchedVariantLocalId.value) {
    selectedVariantId.value = firstMatchedVariantLocalId.value
  }
})

function onSelectVariant(localId: string) {
  userSelectedVariant.value = true
  selectedVariantId.value = localId
}

/** 把推荐候选里的 variantId（OFFICE-LOCAL-<id> 或原始 id）剥回本地 variant.id。 */
function localVariantIdOf(candidate: { product: { id: string; variantId?: string } }) {
  const raw = candidate.product.variantId || candidate.product.id || ''
  const prefix = localProductReference('')
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
}

function askDelete() {
  if (!detail.value || deleting.value) return
  deleteError.value = ''
  nextTick(() => deleteDialog.value?.showModal())
}

function cancelDelete() {
  if (deleting.value) return
  deleteDialog.value?.close()
}

async function confirmDelete() {
  if (!detail.value || deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    await api.deleteLocalProduct(detail.value.product.id)
    deleteDialog.value?.close()
    await router.replace(backTo.value)
  } catch (cause) {
    deleteError.value = cause instanceof Error ? cause.message : '删除失败'
  } finally {
    deleting.value = false
  }
}

onMounted(loadProduct)
watch(workspaceId, () => { if (adminView.value) void loadProduct() })
onBeforeUnmount(() => { productRequest++ })
</script>

<template>
  <div class="min-h-full">
    <ProductsCatalogProductDetails :name="detail?.product.name"
      :subtitle="detail ? `型号：${detail.product.factoryModel}` : undefined"
      :category-label="categoryName || detail?.product.categoryCode || null"
      :factory-label="detail?.product.factoryCode?.trim() || null"
      :product-level="detail?.product.productLevel"
      :available-levels="availableLevels"
      :product-ref="!adminView && detail ? { rspuId: localRspuReference, variantId: variantReference, productName: detail.product.name, primaryImageUrl: images[0]?.url || null } : null"
      :back-to="backTo" :images="images" :back-label="adminView ? '返回商品管理' : undefined"
      :loading="isLoading" :error="error" @retry="loadProduct">
      <template #default="{ selectedGrade }">
        <ProductsCatalogProductSpecifications :selected-id="selectedVariantId" :variants="specifications"
          editorial :selected-grade="selectedGrade"
          :selection-disabled="selecting" :always-show-select="selectionActive" @update:selected-id="onSelectVariant" />
      </template>
      <template #badges>
        <span v-if="detail" class="border border-accent-line bg-accent-tint px-2 py-0.5 text-xs font-semibold text-accent-ink">本地商品</span>
        <span v-if="selectionActive && matchedCandidates.length" class="border border-bronze bg-bronze/10 px-2 py-0.5 text-xs font-semibold text-bronze" data-testid="catalog-selection-badge">
          已适配 {{ matchedCandidates.length }} 个规格
        </span>
      </template>
      <template #actions>
        <NuxtLink v-if="!adminView && detail?.canWrite === true" :to="{ path: '/products/local', query: { edit: detail.product.id } }"
          class="inline-flex min-h-8 shrink-0 items-center gap-1.5 bg-accent-ink px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent">
          <AppIcon name="pencil" size="3.5" aria-hidden="true" />编辑商品
        </NuxtLink>
      </template>
      <template v-if="detail" #facts>
        <div class="grid grid-cols-2 gap-x-6">
          <div>商品编码：<span class="text-ink tabular-nums">{{ detail.product.factoryModel || '待核' }}</span></div>
          <div>外部编码：<span class="text-ink">—</span></div>
        </div>
        <div>材质：<span class="text-ink">{{ selectedVariant?.material || '待核' }}</span></div>
        <div>颜色：<span class="text-ink">{{ selectedVariant?.color || '—' }}</span></div>
        <div>定制尺寸：<span class="text-ink">待核</span></div>
        <div>定制材料/面料：<span class="text-ink">待核（视厂家或款式是否支持来料加工）</span></div>
      </template>
      <template v-if="detail?.canWrite === true && detail.product.shelfStatus === 'off'" #more>
        <div class="flex justify-end border-t border-line pt-4">
          <button type="button" :disabled="deleting"
            class="inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-[#b3402f] transition hover:bg-red-100 disabled:opacity-50"
            @click="askDelete">
            <AppIcon name="trash" size="4" aria-hidden="true" />删除商品
          </button>
        </div>
      </template>
    </ProductsCatalogProductDetails>
    <ProductsCatalogProductSelection v-if="!adminView" v-model:busy="selecting" :variant-id="variantReference"
      :available="selectableVariant" />

    <dialog ref="deleteDialog"
      class="m-auto w-[min(400px,calc(100%_-_32px))] rounded-2xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/40"
      aria-label="删除商品" @cancel="event => { if (deleting) event.preventDefault() }" @close="deleteError = ''">
      <div class="p-6">
        <h2 class="text-lg font-bold">删除商品</h2>
        <div class="mt-4 flex gap-3 rounded-xl border border-red-100 bg-red-50 p-3.5">
          <AppIcon name="warning" size="5" class="mt-0.5 flex-none text-[#b3402f]" />
          <p class="text-sm leading-6">是否确认要删除商品「<strong>{{ detail?.product.name }}</strong>」？删除后无法恢复。</p>
        </div>
        <p v-if="deleteError" class="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{{ deleteError }}</p>
        <div class="mt-6 flex justify-end gap-3 border-t border-line pt-4">
          <button type="button" class="rounded-lg border border-line px-5 py-2.5 text-sm disabled:opacity-50" :disabled="deleting" @click="cancelDelete">取消</button>
          <button type="button" class="rounded-lg bg-[#b3402f] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#9c3627] disabled:opacity-50" :disabled="deleting" @click="confirmDelete">{{ deleting ? '删除中…' : '确认删除' }}</button>
        </div>
      </div>
    </dialog>
  </div>
</template>
