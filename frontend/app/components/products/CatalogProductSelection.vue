<script setup lang="ts">
import { hasSelectedProduct, slotItemBadge } from '~/utils/catalogSelection'

const props = defineProps<{
  rspuId?: string
  variantId: string
  available: boolean
}>()
const busy = defineModel<boolean>('busy', { default: false })
const router = useRouter()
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
  if (ids.length > 1 && ids.length < slot.items.length) {
    const replacementCount = slot.selectedItems.filter(item => ids.includes(item.id)).length
    return replacementCount
      ? `本次 ${ids.length} 件（将替换 ${replacementCount} 件已选商品）`
      : `本次 ${ids.length} 件（仅未选家具）`
  }
  const n = ids.length > 1 ? ids.length : slot.items.length
  return slot.selectedItems.length ? `整组 ${n} 件（全部替换，含已选）` : `整组 ${n} 件`
})
const { bind, error: bindingError } = useModuleProductBinding()
const canChoose = computed(() => selectionActive.value && selectionReady.value && !!selectionActiveSlot.value
  && !!effectiveTargetIds.value.length && props.available && !!props.variantId)
const positionLabel = computed(() => selectionActiveSlot.value?.label || '当前目标')
const chooseLabel = computed(() => busy.value ? '正在核验并填入…' : '选择该商品')

async function chooseProduct() {
  if (!canChoose.value || busy.value) return
  const request = {
    floorId: selectionFloorId.value,
    zoneId: selectionZoneId.value,
    targetIds: [...effectiveTargetIds.value],
    rspuId: props.rspuId,
    variantId: props.variantId,
  }
  const returnQuery = productLinkQuery(request.targetIds)
  const source = router.currentRoute.value.fullPath
  busy.value = true
  try {
    if (await bind(request) && router.currentRoute.value.fullPath === source) {
      await router.push({ path: '/products', query: returnQuery })
    }
  } finally {
    busy.value = false
  }
}

onMounted(() => { if (selectionActive.value) void ensureSelectionCanvas() })
</script>

<template>
  <div v-if="selectionActive" class="fixed bottom-5 right-5 z-40 w-[min(380px,calc(100vw-2.5rem))]">
    <div class="border border-line bg-white p-3 shadow-[0_12px_32px_rgba(15,23,42,0.18)]">
      <p class="text-xs leading-5 text-muted">
        将填入「<strong class="text-ink">{{ positionLabel }}</strong>」位置 · {{ effectiveTargetIds.length > 1 ? `同组 ${effectiveTargetIds.length} 件` : '仅 1 件' }}
      </p>
      <div v-if="selectionActiveSlot && selectionActiveSlot.items.length > 1" class="mt-2 space-y-1.5 text-xs text-ink" data-testid="catalog-apply-scope">
        <label class="flex items-center gap-1.5">
          <input v-model="applyScope" type="radio" value="group" :disabled="busy" data-testid="catalog-apply-scope-group">
          {{ groupScopeLabel }}
        </label>
        <label class="flex items-center gap-1.5">
          <input v-model="applyScope" type="radio" value="single" :disabled="busy" data-testid="catalog-apply-scope-single">
          仅换此把
        </label>
        <select v-if="applyScope === 'single'" v-model="singleTargetId" aria-label="选择家具子项" :disabled="busy"
          class="ml-5 border border-line bg-white px-1.5 py-1" data-testid="catalog-single-target">
          <option v-for="item in selectionActiveSlot.items" :key="item.id" :value="item.id">
            {{ slotItemBadge(selectionActiveSlot, item.id) }}{{ hasSelectedProduct(item) ? '（已选）' : '（未选）' }}
          </option>
        </select>
      </div>
      <p v-if="bindingError || selectionLoadError" role="alert" class="mt-2 border border-red-100 bg-red-50 px-2 py-1.5 text-xs leading-5 text-red-800">{{ bindingError || selectionLoadError }}</p>
      <div class="mt-2 flex items-center gap-2">
        <NuxtLink :to="{ path: '/products', query: productLinkQuery(effectiveTargetIds) }" class="text-xs font-semibold text-accent-ink hover:underline">返回商品库</NuxtLink>
        <button type="button" class="ml-auto bg-bronze px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-bronze-dark disabled:opacity-50"
          :disabled="!canChoose || busy" data-testid="catalog-select-product" @click="chooseProduct">{{ chooseLabel }}</button>
      </div>
    </div>
  </div>
</template>
