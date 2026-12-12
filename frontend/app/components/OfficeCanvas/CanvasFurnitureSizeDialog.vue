<script setup lang="ts">
import type { FurnitureObject } from '~/types/office'
import type { LayoutReferenceEditing } from '~/types/layoutPlanning'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { catalogProductPath } from '~/utils/catalogProductReference'
import { money } from '~/utils/helpers'
import { furnitureCatalogTemplates, furnitureCategories } from '~/utils/manualFurniture'
import { deleteReferenceSelection, duplicateReferenceSelection, mirrorReferenceSelection, replaceReferenceSelection, resizeReferenceSelection, rotateReferenceSelection, REFERENCE_TEMPLATES } from '~/utils/mixedLayout'

const props = defineProps<{
  item: FurnitureObject | null
  itemIds?: string[]
  anchor?: HTMLElement | null
  canEditGroup?: boolean
  referenceEditing?: LayoutReferenceEditing | null
  referenceIndex?: number | null
}>()
const show = defineModel<boolean>('show', { default: false })
const emit = defineEmits<{
  (event: 'applied', message: string): void
  (event: 'deleted', id: string): void
  (event: 'rotate-preview', preview: { id: string; angle: number } | null): void
  (event: 'edit-group'): void
}>()

const store = useOfficeStore()
const width = ref(0)
const depth = ref(0)
const rotateAngle = ref<number | ''>(45)
const rotateDirty = ref(false)
const replacing = ref(false)
const replacementId = ref('')
const replacementSelect = ref<HTMLSelectElement | null>(null)
const error = ref('')
const dialogElement = ref<HTMLElement | null>(null)
const position = ref<{ left: number; top: number; width: number } | null>(null)
let positionObserver: ResizeObserver | null = null

// 仅单件编辑时展示绑定商品（批量改尺寸时指向单一商品会误导）
const isSingle = computed(() => !props.itemIds?.length || props.itemIds.length <= 1)
const referenceTarget = computed(() => {
  const { referenceEditing: state, referenceIndex: index } = props
  const mark = index == null ? null : state?.marks[index]
  return state && index != null && mark ? { state, index, mark } : null
})
const isReference = computed(() => !!referenceTarget.value)
const showActions = computed(() => !!props.item && isSingle.value)
const referenceTemplateIds = new Set(Object.values(REFERENCE_TEMPLATES).flat())
const replacementGroups = computed(() => [
  ...(isReference.value ? [] : [{ label: '自定义图例', templates: store.customModules }]),
  ...furnitureCategories.map(label => ({
    label,
    templates: furnitureCatalogTemplates.filter(template => template.category === label && (!isReference.value || referenceTemplateIds.has(template.id))),
  })),
].filter(group => group.templates.length))
// 优先在售列表实时数据，回退 productSelection 快照（与 SelectedFurniturePanel 同口径）
const boundProduct = computed(() => {
  const item = props.item
  if (!item || !isSingle.value || !item.productSelection) return null
  return store.products.find(product => product.id === item.productId) || item.productSelection.product || null
})
const productLink = computed(() => boundProduct.value?.rspuId ? catalogProductPath(boundProduct.value.rspuId) : null)
const fmtDim = (value?: number) => value ? `${Math.round(value)}` : '—'
const productDims = computed(() => {
  const product = boundProduct.value
  if (!product) return ''
  return `宽${fmtDim(product.widthMm)} 高${fmtDim(product.heightMm)} 深${fmtDim(product.depthMm)}mm`
})
const preferredWidth = computed(() => boundProduct.value ? 424 : showActions.value ? 360 : 256)

// 草稿图元会在旋转时重新计算，用标记身份判断何时重置表单输入。
watch([() => referenceTarget.value?.mark ?? props.item, show], () => {
  emit('rotate-preview', null)
  if (props.item && show.value) {
    width.value = Math.round(props.item.w)
    depth.value = Math.round(props.item.h)
    rotateAngle.value = 45
    rotateDirty.value = false
    replacing.value = false
    replacementId.value = ''
    error.value = ''
    nextTick(updatePosition)
  }
})

watch([boundProduct, showActions], () => {
  if (show.value) nextTick(updatePosition)
})

function updatePosition() {
  if (!props.anchor) { position.value = null; return }
  const rect = props.anchor.getBoundingClientRect()
  const width = Math.max(0, Math.min(preferredWidth.value, window.innerWidth - 24))
  const height = dialogElement.value?.getBoundingClientRect().height || 0
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
  const top = Math.max(12, Math.min(rect.top - height - 8, window.innerHeight - height - 12))
  position.value = { left, top, width }
}

watch(dialogElement, element => {
  positionObserver?.disconnect()
  positionObserver = null
  if (element && typeof ResizeObserver !== 'undefined') {
    let height = element.getBoundingClientRect().height
    positionObserver = new ResizeObserver(() => {
      const nextHeight = element.getBoundingClientRect().height
      if (Math.abs(nextHeight - height) < 0.5) return
      height = nextHeight
      updatePosition()
    })
    positionObserver.observe(element)
  }
})

function currentItem() {
  return props.item && isSingle.value ? props.item : null
}

function reportOperation(result: string | null, successMessage: string, successPrefix?: string) {
  if (result && !(successPrefix && result.startsWith(successPrefix))) {
    error.value = result
    return false
  }
  emit('applied', result || successMessage)
  return true
}

function openReplacement() {
  if (!currentItem()) return
  error.value = ''
  replacementId.value = ''
  replacing.value = true
  nextTick(() => replacementSelect.value?.focus())
}

function cancelReplacement() {
  error.value = ''
  replacing.value = false
}

function replaceCurrent() {
  const item = currentItem()
  if (!item || !replacementId.value) return
  error.value = ''
  const target = referenceTarget.value
  const result = target
    ? replaceReferenceSelection(target.state, replacementId.value, target.index)
    : store.replaceFurnitureModule(item.id, replacementId.value)
  const message = isReference.value ? '已替换草稿家具图例' : '已替换家具图例，可点击工具栏撤销'
  if (reportOperation(result, message, '已替换')) show.value = false
}

function mirrorCurrent(axis: 'x' | 'y' = 'x') {
  const item = currentItem()
  if (!item) return
  error.value = ''
  const target = referenceTarget.value
  const result = target
    ? mirrorReferenceSelection(target.state, target.index)
    : store.mirrorFurnitureGroup([item.id], item.zoneId, axis)
  const message = isReference.value ? '已水平镜像草稿家具' : axis === 'y' ? '已垂直镜像当前模块' : '已水平镜像当前模块'
  reportOperation(result, message)
}

function duplicateCurrent() {
  const item = currentItem()
  if (!item) return
  error.value = ''
  const target = referenceTarget.value
  const result = target
    ? duplicateReferenceSelection(target.state, target.index)
    : store.duplicateFurniture(item.id)
  reportOperation(result, isReference.value ? '已复制草稿家具' : '已复制当前模块', '已复制')
}

function rotateCurrent() {
  const item = currentItem()
  if (!item) return
  error.value = ''
  const target = referenceTarget.value
  const result = target
    ? rotateReferenceSelection(target.state, 90, target.index)
    : store.rotateFurnitureGroup([item.id], item.zoneId)
  reportOperation(result, isReference.value ? '已旋转草稿家具 90°' : '已旋转当前模块 90°', '已旋转')
}

function onRotateAngleInput() {
  rotateDirty.value = true
  error.value = ''
  const item = currentItem()
  const angle = Number(rotateAngle.value)
  emit('rotate-preview', item && rotateAngle.value !== '' && Number.isFinite(angle) ? { id: item.id, angle } : null)
}

function commitRotation() {
  const item = currentItem()
  if (!item || !rotateDirty.value) return
  rotateDirty.value = false
  emit('rotate-preview', null)
  error.value = ''
  const target = referenceTarget.value
  const result = target
    ? rotateReferenceSelection(target.state, Number(rotateAngle.value), target.index)
    : store.rotateFurnitureGroup([item.id], item.zoneId, Number(rotateAngle.value))
  const message = isReference.value ? `已旋转草稿家具 ${rotateAngle.value}°` : `已旋转当前模块 ${rotateAngle.value}°`
  if (!reportOperation(result, message, '已旋转')) rotateAngle.value = ''
}

function discardRotation() {
  rotateAngle.value = 45
  rotateDirty.value = false
  emit('rotate-preview', null)
  error.value = ''
}

function editCurrentGroup() {
  if (!props.canEditGroup || !currentItem()) return
  error.value = ''
  emit('rotate-preview', null)
  show.value = false
  emit('edit-group')
}

function deleteCurrent() {
  const item = currentItem()
  if (!item) return
  error.value = ''
  const target = referenceTarget.value
  if (target) {
    deleteReferenceSelection(target.state, target.index)
    show.value = false
    emit('deleted', item.id)
    return
  }
  if (store.deleteObject(item.id)) {
    show.value = false
    emit('deleted', item.id)
    return
  }
  error.value = '删除失败，请刷新后重试'
}

function apply() {
  if (!props.item) return
  error.value = ''
  const target = referenceTarget.value
  if (target) {
    if (props.item.w === width.value && props.item.h === depth.value) {
      show.value = false
      emit('applied', '尺寸未变化，无需更新')
      return
    }
    const result = resizeReferenceSelection(target.state, width.value, depth.value, target.index)
    if (result) {
      error.value = result
      return
    }
    show.value = false
    emit('applied', `已调整草稿尺寸为 ${width.value}×${depth.value}mm，应用当前方案后生效`)
    return
  }
  const ids = props.itemIds?.length ? props.itemIds : [props.item.id]
  const idSet = new Set(ids)
  const selectedItems = store.objects.filter((object): object is FurnitureObject => object.kind === 'furniture' && idSet.has(object.id))
  const changedCount = selectedItems.filter(item => item.w !== width.value || item.h !== depth.value).length
  if (selectedItems.length === idSet.size && changedCount === 0) {
    show.value = false
    emit('applied', '尺寸未变化，无需更新')
    return
  }
  const result = ids.length === 1
    ? store.resizeFurniture(ids[0]!, width.value, depth.value)
    : store.resizeFurnitureBatch(ids, width.value, depth.value)
  if (result) {
    if (result.startsWith('已调整尺寸')) {
      show.value = false
      emit('applied', result)
      return
    }
    error.value = result.includes('超出空间边界') || result.includes('超出已启用的家具布置区')
      ? `${result}。请缩小宽度或深度，也可先移动家具再重试。`
      : result
    return
  }
  show.value = false
  emit('applied', `已更新 ${changedCount} 个家具尺寸为 ${width.value}×${depth.value}mm`)
}

function onWindowKeydown(event: KeyboardEvent) {
  if (
    !show.value
    || replacing.value
    || event.key !== 'Enter'
    || event.defaultPrevented
    || event.repeat
    || event.isComposing
    || event.altKey
    || event.ctrlKey
    || event.metaKey
    || event.shiftKey
  ) return
  const target = event.target
  if (target instanceof Element) {
    if (target.closest('[data-testid="size-dialog-rotate-angle-form"]')) return
    if (target.closest('button, a, select, textarea, [contenteditable], [role="button"]')) return
    if (target instanceof HTMLInputElement && !target.hasAttribute('data-size-dimension')) return
  }
  event.preventDefault()
  apply()
}

function onBackdropClick() {
  show.value = false
}

onMounted(() => {
  window.addEventListener('resize', updatePosition)
  window.addEventListener('keydown', onWindowKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', updatePosition)
  window.removeEventListener('keydown', onWindowKeydown)
  positionObserver?.disconnect()
  emit('rotate-preview', null)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="fixed inset-0 z-[95]" data-testid="furniture-size-dialog" @click.self="onBackdropClick">
      <section
        ref="dialogElement"
        role="dialog"
        aria-modal="true"
        aria-label="修改尺寸"
        class="bg-white text-xs shadow-xl max-[420px]:max-h-[calc(100dvh-24px)] max-[420px]:overflow-y-auto"
        :class="[boundProduct ? 'w-[26.5rem]' : showActions ? 'w-[22.5rem]' : 'w-64', 'max-w-[calc(100vw-24px)]', position ? 'fixed' : 'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2']"
        :style="position ? { left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px` } : undefined"
      >
        <header class="flex items-center justify-between border-b border-line px-3 py-2">
          <h2 class="text-[11px] font-bold">修改尺寸 · {{ item?.label || '家具' }}</h2>
          <button aria-label="关闭" class="px-1 py-0.5 text-muted" @click="show = false">✕</button>
        </header>
        <form v-if="replacing" class="space-y-2 p-3" @submit.prevent="replaceCurrent" @keydown.esc.prevent.stop="cancelReplacement">
          <p v-if="error" role="alert" class="bg-red-50 px-2 py-1 text-[10px] text-red-700">{{ error }}</p>
          <label class="block text-[11px] text-muted">
            新家具图例
            <select ref="replacementSelect" v-model="replacementId" class="mt-1 w-full border border-line bg-white p-2 text-xs">
              <option value="" disabled>选择图例</option>
              <optgroup v-for="group in replacementGroups" :key="group.label" :label="group.label">
                <option v-for="template in group.templates" :key="template.id" :value="template.id">{{ template.name }}</option>
              </optgroup>
            </select>
          </label>
          <div class="flex justify-end gap-2">
            <button type="button" class="border border-line px-3 py-1.5" @click="cancelReplacement">返回</button>
            <button :disabled="!replacementId" class="bg-bronze px-3 py-1.5 font-semibold text-white disabled:opacity-50">应用替换</button>
          </div>
        </form>
        <div v-else class="relative flex gap-2 p-3 max-[420px]:flex-col">
          <div class="min-w-0 flex-1">
            <p v-if="error" role="alert" class="mb-2 rounded-none bg-red-50 px-2 py-1 text-[10px] text-red-700">{{ error }}</p>
            <div class="grid grid-cols-2 gap-2">
              <label class="text-[10px] text-muted">
                宽度 mm
                <input v-model.number="width" type="number" min="10" step="50" data-size-dimension class="mt-1 w-full rounded-none border border-line bg-white px-2 py-1.5 text-[11px]">
              </label>
              <label class="text-[10px] text-muted">
                深度 mm
                <input v-model.number="depth" type="number" min="10" step="50" data-size-dimension class="mt-1 w-full rounded-none border border-line bg-white px-2 py-1.5 text-[11px]">
              </label>
            </div>
            <p class="mt-1.5 text-[10px] text-muted">当前占地 {{ Math.round(item?.w || 0) }}×{{ Math.round(item?.h || 0) }}mm</p>
            <button class="mt-2 w-full rounded-none bg-bronze py-1.5 text-[11px] font-semibold text-white" @click="apply">应用尺寸</button>
          </div>
          <div v-if="boundProduct" class="flex w-27 flex-none flex-col self-stretch max-[420px]:w-full max-[420px]:flex-row max-[420px]:items-center max-[420px]:gap-2" data-testid="size-dialog-product">
            <div class="group relative flex min-h-0 flex-1 max-[420px]:size-12 max-[420px]:flex-none" :title="boundProduct.name">
              <NuxtLink v-if="productLink" :to="productLink" class="block h-full w-full">
                <img v-if="boundProduct.imageUrl" :src="sameOriginAssetUrl(boundProduct.imageUrl)" :alt="boundProduct.name" class="h-full w-full rounded-none border border-line bg-[#f7f4f0] object-contain">
                <span v-else class="grid h-full w-full place-items-center rounded-none border border-dashed border-line text-[9px] text-muted">暂无图片</span>
              </NuxtLink>
              <template v-else>
                <img v-if="boundProduct.imageUrl" :src="sameOriginAssetUrl(boundProduct.imageUrl)" :alt="boundProduct.name" class="h-full w-full rounded-none border border-line bg-[#f7f4f0] object-contain">
                <span v-else class="grid h-full w-full place-items-center rounded-none border border-dashed border-line text-[9px] text-muted">暂无图片</span>
              </template>
              <div class="absolute right-0 top-full z-10 mt-1 hidden w-40 rounded-none border border-line bg-white p-2 shadow-lg group-hover:block max-[420px]:right-auto max-[420px]:left-0" data-testid="size-dialog-product-tip">
                <p class="text-[11px] font-bold text-ink">{{ boundProduct.name }}</p>
                <p class="mt-0.5 text-[11px] text-bronze">{{ boundProduct.price > 0 ? money(boundProduct.price) : '待报价' }}</p>
                <p class="mt-0.5 text-[10px] text-muted">主色：{{ boundProduct.colorPrimaryName || '未分类' }}</p>
                <p class="mt-0.5 text-[10px] text-muted">宽度：{{ fmtDim(boundProduct.widthMm) }}mm</p>
                <p class="mt-0.5 text-[10px] text-muted">高度：{{ fmtDim(boundProduct.heightMm) }}mm</p>
                <p class="mt-0.5 text-[10px] text-muted">深度：{{ fmtDim(boundProduct.depthMm) }}mm</p>
              </div>
            </div>
            <p class="mt-1 flex-none text-[6.3px] leading-tight text-muted max-[420px]:min-w-0 max-[420px]:flex-1 max-[420px]:text-[10px]" title="商品规格（mm）">{{ productDims }}</p>
          </div>
          <div v-if="showActions" class="w-24 flex-none self-stretch max-[420px]:w-full" data-testid="size-dialog-actions">
            <div class="absolute inset-y-3 right-3 grid w-24 auto-rows-fr gap-1 max-[420px]:static max-[420px]:w-full max-[420px]:auto-rows-[minmax(28px,auto)] max-[420px]:grid-cols-2" role="group" aria-label="当前模块操作">
              <button v-if="canEditGroup" type="button" class="min-h-0 rounded-none border border-line bg-white px-1 text-[10px] leading-none text-[#596252] hover:bg-[#f7f9f4]" data-testid="size-dialog-edit-group" @click="editCurrentGroup">组合尺寸调整</button>
              <button type="button" class="min-h-0 rounded-none border border-line bg-white px-1 text-[10px] leading-none text-[#596252] hover:bg-[#f7f9f4]" data-testid="size-dialog-replace" @click="openReplacement">原位换图例</button>
              <div class="grid min-h-0 grid-cols-2 gap-1">
                <button type="button" class="min-h-0 rounded-none border border-line bg-white px-1 text-[10px] leading-none text-[#596252] hover:bg-[#f7f9f4]" data-testid="size-dialog-mirror" @click="mirrorCurrent('x')">水平镜像</button>
                <button v-if="!isReference" type="button" class="min-h-0 rounded-none border border-line bg-white px-1 text-[10px] leading-none text-[#596252] hover:bg-[#f7f9f4]" data-testid="size-dialog-mirror-y" @click="mirrorCurrent('y')">垂直镜像</button>
              </div>
              <button type="button" class="min-h-0 rounded-none border border-line bg-white px-1 text-[10px] leading-none text-[#596252] hover:bg-[#f7f9f4]" data-testid="size-dialog-duplicate" @click="duplicateCurrent">单个复制</button>
              <button type="button" class="min-h-0 rounded-none border border-line bg-white px-1 text-[10px] leading-none text-[#596252] hover:bg-[#f7f9f4]" data-testid="size-dialog-rotate-90" @click="rotateCurrent">旋转90°</button>
              <form class="flex min-h-0 items-center gap-1 text-[10px] text-[#596252]" data-testid="size-dialog-rotate-angle-form" title="输入相对当前方向的旋转角度，顺时针为正；Enter 或失焦应用，Esc 放弃" @submit.prevent="commitRotation">
                <span class="flex-none">旋转</span>
                <input v-model.number="rotateAngle" type="number" min="-360" max="360" step="5" aria-label="当前模块旋转角度（度，顺时针为正）" class="h-full min-w-0 flex-1 rounded-none border border-line bg-white px-1 py-0 text-[10px] leading-none" data-testid="size-dialog-rotate-angle" @input="onRotateAngleInput" @keydown.enter.prevent="commitRotation" @keydown.esc.prevent="discardRotation" @blur="commitRotation">
                <span class="flex-none">°</span>
              </form>
              <button type="button" class="min-h-0 rounded-none border border-[#ead7d2] bg-white px-1 text-[10px] leading-none text-[#a65e4c] hover:bg-red-50" data-testid="size-dialog-delete" @click="deleteCurrent">删除当前模块</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>
