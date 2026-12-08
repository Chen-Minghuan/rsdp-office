<script setup lang="ts">
import type { FurnitureObject } from '~/types/office'
import type { SchemeProductTarget } from '~/types/productScheme'
import type { CatalogSelectionSlot } from '~/utils/catalogSelection'
import { catalogSelectionQuery, catalogSelectionSlots, resolveGoToCatalogTarget } from '~/utils/catalogSelection'

const router = useRouter()
const workspace = useWorkspaceStore()
const store = useOfficeStore()

const props = withDefaults(defineProps<{
  productMatchActive?: boolean
  productMatchTargets?: SchemeProductTarget[]
  productMatchSelectedIds?: string[]
}>(), { productMatchActive: false, productMatchTargets: () => [], productMatchSelectedIds: () => [] })
const selectedId = defineModel<string | null>('selectedId')
const selectedFurnitureIds = defineModel<string[]>('selectedFurnitureIds', { default: () => [] })
const emit = defineEmits<{ (event: 'editSize', item: FurnitureObject, itemIds: string[], anchor: HTMLElement): void; (event: 'bulkReplace', item: FurnitureObject, itemIds: string[]): void }>()

const zoneId = computed(() => store.designZoneId)
const slots = computed(() => zoneId.value ? catalogSelectionSlots(store.furnitureForZone(zoneId.value), store.products) : [])
const effectiveSelectedIds = computed(() => selectedFurnitureIds.value.length
  ? selectedFurnitureIds.value
  : (selectedId.value ? [selectedId.value] : []))
const selectedIds = computed(() => new Set(effectiveSelectedIds.value))
/** 选中的家具全部属于同一槽位（整组或组内单件/子集）时高亮该槽位。 */
const activeKey = computed(() => {
  if (!effectiveSelectedIds.value.length) return null
  const matched = slots.value.filter(slot => slot.items.some(item => selectedIds.value.has(item.id)))
  if (matched.length !== 1) return null
  const slot = matched[0]!
  const slotItemIds = new Set(slot.items.map(item => item.id))
  return effectiveSelectedIds.value.every(id => slotItemIds.has(id)) ? slot.key : null
})
const slotMatchStates = computed<Record<string, 'match' | 'selected' | 'unavailable' | 'muted'>>(() => {
  if (!props.productMatchActive) return {}
  const targets = new Map(props.productMatchTargets.map(item => [item.moduleId, item]))
  const selected = new Set(props.productMatchSelectedIds)
  return Object.fromEntries(slots.value.map(slot => {
    const ids = slot.items.map(item => item.id)
    const selectedIds = ids.filter(id => selected.has(id))
    if (selectedIds.length) {
      const selectedTargets = selectedIds.map(id => targets.get(id))
      return [slot.key, selectedTargets.every(item => item?.compatible) ? 'selected' : 'unavailable']
    }
    if (selected.size) return [slot.key, 'muted']
    const waitingIds = slot.unselectedItems.map(item => item.id)
    if (!waitingIds.length) return [slot.key, 'muted']
    const waitingTargets = waitingIds.map(id => targets.get(id))
    return [slot.key, waitingTargets.every(item => item?.compatible && item.waiting) ? 'match' : 'muted']
  }))
})
const layoutReady = computed(() => slots.value.length > 0 && slots.value.every(slot => slot.items.every(item => item.layoutConfirmed)))
const gateHint = computed(() => layoutReady.value ? '' : '当前空间排版尚未确认，请先确认排版后再去选品。')

function selectSlot(slot: CatalogSelectionSlot) {
  selectedFurnitureIds.value = slot.items.map(item => item.id)
  selectedId.value = slot.items[0]!.id
}

function onSlotClick(slot: CatalogSelectionSlot) {
  if (!slot.items.every(item => selectedIds.value.has(item.id))) {
    selectSlot(slot)
    return
  }
  const ids = new Set(slot.items.map(item => item.id))
  const remaining = selectedFurnitureIds.value.filter(id => !ids.has(id))
  selectedFurnitureIds.value = remaining
  if (selectedId.value && ids.has(selectedId.value)) {
    selectedId.value = remaining.length === 1 ? remaining[0]! : null
  }
}

function onBulkReplace(slot: CatalogSelectionSlot) {
  selectSlot(slot)
  emit('bulkReplace', slot.items[0]!, slot.items.map(item => item.id))
}

function onEditSize(slot: CatalogSelectionSlot, event: MouseEvent) {
  selectSlot(slot)
  emit('editSize', slot.items[0]!, slot.items.map(item => item.id), event.currentTarget as HTMLElement)
}

/** 子项弹层点选：在画布上只选该件家具，便于单独查看与替换。 */
function onSelectItem(slot: CatalogSelectionSlot, item: FurnitureObject) {
  selectedFurnitureIds.value = [item.id]
  selectedId.value = item.id
}

/** 全局「去选品」优先进入当前选中的位置；未选中时按底部栏顺序进入第一个仍有未选家具的位置；排版未确认时不允许进入。 */
function goToCatalog() {
  if (!layoutReady.value || !zoneId.value) return
  const target = resolveGoToCatalogTarget(slots.value, effectiveSelectedIds.value)
  if (!target) return
  router.push({ path: '/products', query: catalogSelectionQuery(target.slot, {
    floorId: workspace.currentFloorId || store.workspaceId,
    zoneId: zoneId.value,
    targetIds: target.targetIds,
  }) })
}
</script>

<template>
  <OfficeCanvasCatalogSelectionTray v-if="slots.length" mode="canvas"
    test-id="canvas-furniture-strip" slot-test-id-prefix="furniture-strip-item-"
    :slots="slots" :active-key="activeKey" :slot-match-states="slotMatchStates"
    :action-disabled="!layoutReady" :action-hint="gateHint"
    @select="onSlotClick" @select-item="onSelectItem" @bulk-replace="onBulkReplace" @edit-size="onEditSize" @action="goToCatalog">
    <template v-if="$slots.actions" #actions>
      <slot name="actions" />
    </template>
  </OfficeCanvasCatalogSelectionTray>
</template>
