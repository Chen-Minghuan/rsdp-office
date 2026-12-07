<script setup lang="ts">
import type { LocalProductDetail } from '~/types/local-products'
import { localProductReference } from '~/utils/catalogProductReference'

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
let productRequest = 0
const selectedVariant = computed(() => detail.value?.variants.find(variant => variant.id === selectedVariantId.value))
const variantReference = computed(() => selectedVariant.value?.id ? localProductReference(selectedVariant.value.id) : '')
const backTo = computed(() => {
  if (adminView.value) return { path: '/products/admin', query: route.query }
  if (route.query.selectFor === '1') return { path: '/products', query: route.query }
  return route.query.from === 'catalog' ? '/products' : '/products/local'
})
const images = computed(() => (detail.value?.images ?? []).flatMap((image, index) => image.id
  ? [{ id: image.id, url: adminView.value ? api.adminLocalProductImagePath(workspaceId.value, image.id)
    : api.localProductImagePath(image.id), primary: index === 0 }]
  : []))
const specifications = computed(() => (detail.value?.variants ?? []).map((variant, index) => {
  const dimensions = [variant.widthMm, variant.depthMm, variant.heightMm].filter(value => value != null)
  return {
    id: variant.id ?? String(index),
    name: variant.name,
    dimensions: dimensions.length ? `${dimensions.join(' × ')} mm` : variant.sizeText?.trim(),
    color: variant.color,
    material: variant.material,
    referencePrice: variant.referencePrice ?? null,
  }
}))

async function loadProduct() {
  const request = ++productRequest
  isLoading.value = true
  error.value = ''
  detail.value = undefined
  categoryName.value = undefined
  try {
    if (adminView.value && !workspaceId.value) throw new Error('请返回商品管理选择工作区')
    const product = await (adminView.value ? api.getAdminLocalProduct(workspaceId.value, String(route.params.productId))
      : api.getLocalProduct(String(route.params.productId)))
    if (request !== productRequest) return
    detail.value = product
    selectedVariantId.value = product.variants[0]?.id || ''
    void api.listLocalProductCategories().then(categories => {
      if (request === productRequest) categoryName.value = categories.find(item => item.dictCode === product.product.categoryCode)?.dictName
    }).catch(() => {})
  } catch (cause) {
    if (request === productRequest) error.value = cause instanceof Error ? cause.message : '本地商品加载失败'
  } finally {
    if (request === productRequest) isLoading.value = false
  }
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
    <ProductsCatalogProductDetails :name="detail?.product.name" :back-to="backTo" :images="images" :back-label="adminView ? '返回商品管理' : undefined"
      :loading="isLoading" :error="error" @retry="loadProduct">
      <template #badges>
        <span v-if="detail" class="border border-accent-line bg-accent-tint px-2 py-1 text-xs font-semibold text-accent-ink">本地商品</span>
      </template>
      <template #actions>
        <NuxtLink v-if="!adminView && detail?.canWrite === true" :to="{ path: '/products/local', query: { edit: detail.product.id } }"
          class="inline-flex min-h-10 shrink-0 items-center gap-2 bg-accent-ink px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent">
          <AppIcon name="pencil" size="4" aria-hidden="true" />编辑商品
        </NuxtLink>
      </template>
      <template v-if="detail" #facts>
        <div class="min-w-0">
          <dt class="text-xs text-muted">厂内型号</dt>
          <dd class="mt-1 break-words text-sm font-semibold tabular-nums">{{ detail.product.factoryModel }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted">产品分类</dt>
          <dd class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 break-words text-sm font-semibold">
            <span>{{ categoryName || detail.product.categoryCode }}</span>
            <span v-if="categoryName" class="bg-bg px-1.5 py-0.5 text-xs font-medium text-muted">{{ detail.product.categoryCode }}</span>
          </dd>
        </div>
      </template>
      <ProductsCatalogProductSpecifications v-model:selected-id="selectedVariantId" :variants="specifications" :selection-disabled="selecting" />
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
      :available="!!variantReference" />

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
