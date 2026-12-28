<script setup lang="ts">
import {
  DEFAULT_FUNCTIONAL_ZONE,
  customDisplayCategory,
  displayCategoryLabel,
  displayCategoryOptions,
  isCustomDisplayCategory,
  validateFunctionalZoneName,
  type ProjectSpaceCategory,
} from '~/utils/spatial/spaceCategories'
import { spaceCategoryColor } from '~/utils/spatial/spaceColors'
import {
  groupSpacesByFunctionalZone,
  nextDraftKey,
  type DraftFloor,
  type DraftSpace,
  type DraftStructure,
} from '~/utils/spaceStructureDraft'

const props = defineProps<{
  canEdit: boolean
  saving: boolean
}>()
const emit = defineEmits<{ categoryRenamed: [oldCode: string, newCode: string] }>()
const draft = defineModel<DraftStructure>('draft', { required: true })
const workspace = useWorkspaceStore()
const workspaceApi = useWorkspaceApi()
const treeRoot = ref<HTMLElement | null>(null)
const deleteDialog = ref<HTMLDialogElement | null>(null)
const deletingFloor = ref<DraftFloor | null>(null)
const expandedFloorKeys = ref<Set<string>>(new Set())
const expandedZoneKeys = ref<Set<string>>(new Set())
const knownZoneKeys = new Set<string>()
let firstFloorKey = ''

const categoryList = ref<ProjectSpaceCategory[]>([])
const categoryLoading = ref(false)
const categoryBusy = ref(false)
const addingCategory = ref(false)
const categoryFloorKey = ref<string | null>(null)
const categoryErrorZoneKey = ref<string | null>(null)
const newCategoryName = ref('')
const categoryError = ref('')
const categoryNotice = ref('')
const renameFailed = ref(false)
let pendingCategoryRename: Promise<void> | null = null

const activeCustomCategories = computed(() => {
  const categories = new Map(categoryList.value.filter(rule => rule.available).map(rule => [rule.name, rule]))
  for (const name of draft.value.pendingFunctionalZones ?? []) {
    if (!categories.has(name)) categories.set(name, { name, available: true })
  }
  return [...categories.values()]
})
const categoryOptions = computed(() => displayCategoryOptions(activeCustomCategories.value))
const categoryOptionsFor = (floor: DraftFloor, space: DraftSpace) => {
  const options = floor.spaceMode === 'DOCUMENT_MANUAL'
    ? displayCategoryOptions(activeCustomCategories.value, undefined, { customFirst: true })
    : categoryOptions.value
  if (options.some(option => option.value === space.functionalZone)) return options
  return [...options, { value: space.functionalZone, label: displayCategoryLabel(space.functionalZone) }]
}

async function loadCategories() {
  const projectId = workspace.currentProjectId
  if (!projectId) {
    categoryList.value = []
    return
  }
  categoryLoading.value = true
  try {
    categoryList.value = await workspaceApi.listSpaceCategories(projectId)
  } catch {
    categoryList.value = []
  } finally {
    categoryLoading.value = false
  }
}

function focusCategoryInput() {
  void nextTick(() => {
    treeRoot.value?.querySelector<HTMLInputElement>('input[aria-label="新增功能分区名称"]')?.focus()
  })
}

function resetCategoryFeedback() {
  categoryError.value = ''
  categoryErrorZoneKey.value = null
  renameFailed.value = false
}

function openAddCategory(floor: DraftFloor) {
  if (!props.canEdit || props.saving) return
  categoryFloorKey.value = floor.key
  addingCategory.value = true
  resetCategoryFeedback()
  categoryNotice.value = ''
  focusCategoryInput()
}

function cancelAddCategory() {
  addingCategory.value = false
  categoryFloorKey.value = null
  newCategoryName.value = ''
  resetCategoryFeedback()
  categoryNotice.value = ''
}

function onCategoryInputKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopPropagation()
  void confirmAddCategory()
}

async function confirmAddCategory() {
  if (!props.canEdit || props.saving || categoryBusy.value) return
  const validation = validateFunctionalZoneName(newCategoryName.value, activeCustomCategories.value.map(rule => rule.name))
  if (validation) {
    categoryError.value = validation
    categoryErrorZoneKey.value = null
    categoryNotice.value = ''
    focusCategoryInput()
    return
  }
  const projectId = workspace.currentProjectId
  if (!projectId) {
    categoryError.value = '请先选择项目'
    categoryErrorZoneKey.value = null
    return
  }
  const name = newCategoryName.value.trim()
  categoryBusy.value = true
  resetCategoryFeedback()
  categoryNotice.value = ''
  try {
    const rule = await workspaceApi.activateSpaceCategory(projectId, name)
    const next = new Map(categoryList.value.map(entry => [entry.name, entry]))
    next.set(rule.name, rule)
    categoryList.value = [...next.values()]
    addingCategory.value = false
    newCategoryName.value = ''
    categoryNotice.value = `已新增功能分区「${rule.name}」，可在空间下拉中选择`
  } catch (error) {
    categoryError.value = error instanceof Error ? error.message : '新增功能分区失败'
    categoryErrorZoneKey.value = null
  } finally {
    categoryBusy.value = false
  }
}

onMounted(() => { void loadCategories() })
watch(() => workspace.currentProjectId, () => {
  addingCategory.value = false
  categoryFloorKey.value = null
  newCategoryName.value = ''
  categoryError.value = ''
  categoryNotice.value = ''
  void loadCategories()
})

function zoneGroupKey(floor: DraftFloor, functionalZone: string) {
  return `${floor.key}:${functionalZone}`
}

function isFloorExpanded(floor: DraftFloor) {
  return expandedFloorKeys.value.has(floor.key)
}

function isZoneExpanded(floor: DraftFloor, functionalZone: string) {
  return expandedZoneKeys.value.has(zoneGroupKey(floor, functionalZone))
}

function groupsForFloor(floor: DraftFloor) {
  return groupSpacesByFunctionalZone(
    floor.spaces,
    activeCustomCategories.value.map(rule => customDisplayCategory(rule.name)),
    { customFirst: floor.spaceMode === 'DOCUMENT_MANUAL' },
  )
}

function toggleFloor(floor: DraftFloor) {
  const next = new Set(expandedFloorKeys.value)
  if (next.has(floor.key)) next.delete(floor.key)
  else next.add(floor.key)
  expandedFloorKeys.value = next
}

function toggleZone(floor: DraftFloor, functionalZone: string) {
  const key = zoneGroupKey(floor, functionalZone)
  const next = new Set(expandedZoneKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedZoneKeys.value = next
}

function syncExpansionDefaults() {
  const floors = draft.value.floors
  const nextFirstFloorKey = floors[0]?.key ?? ''
  if (nextFirstFloorKey !== firstFloorKey) {
    firstFloorKey = nextFirstFloorKey
    expandedFloorKeys.value = new Set(nextFirstFloorKey ? [nextFirstFloorKey] : [])
    expandedZoneKeys.value = new Set(floors[0]
      ? groupsForFloor(floors[0]).map(group => zoneGroupKey(floors[0]!, group.functionalZone))
      : [])
    knownZoneKeys.clear()
    for (const floor of floors) {
      for (const group of groupsForFloor(floor)) knownZoneKeys.add(zoneGroupKey(floor, group.functionalZone))
    }
    return
  }
  const nextExpandedZones = new Set(expandedZoneKeys.value)
  let changed = false
  for (const floor of floors) {
    if (!expandedFloorKeys.value.has(floor.key)) continue
    for (const group of groupsForFloor(floor)) {
      const key = zoneGroupKey(floor, group.functionalZone)
      if (knownZoneKeys.has(key)) continue
      nextExpandedZones.add(key)
      changed = true
    }
  }
  if (changed) expandedZoneKeys.value = nextExpandedZones
  knownZoneKeys.clear()
  for (const floor of floors) {
    for (const group of groupsForFloor(floor)) knownZoneKeys.add(zoneGroupKey(floor, group.functionalZone))
  }
}

watch(
  () => draft.value.floors.map(floor => `${floor.key}:${groupsForFloor(floor).map(group => group.functionalZone).join(',')}`).join('|'),
  syncExpansionDefaults,
  { immediate: true },
)

async function focusNewInput(key: string) {
  await nextTick()
  const input = treeRoot.value?.querySelector<HTMLInputElement>(`input[data-draft-key="${key}"]`)
  if (!input) return
  input.focus()
  input.select()
}

function addFloor() {
  if (!props.canEdit || props.saving) return
  const floor: DraftFloor = {
    key: nextDraftKey('floor'),
    floorId: null,
    floorName: `新楼层 ${draft.value.floors.length + 1}`,
    spaces: [],
  }
  draft.value.floors.push(floor)
  expandedFloorKeys.value = new Set(expandedFloorKeys.value).add(floor.key)
  void focusNewInput(floor.key)
}

function removeFloor(floor: DraftFloor) {
  draft.value.floors = draft.value.floors.filter(item => item.key !== floor.key)
}

function askDeleteFloor(floor: DraftFloor) {
  if (!props.canEdit || props.saving || draft.value.floors.length <= 1) return
  if (!floor.floorId) {
    removeFloor(floor)
    return
  }
  deletingFloor.value = floor
  nextTick(() => deleteDialog.value?.showModal())
}

function cancelDeleteFloor() {
  if (props.saving) return
  deleteDialog.value?.close()
  deletingFloor.value = null
}

function confirmDeleteFloor() {
  if (!deletingFloor.value || props.saving) return
  removeFloor(deletingFloor.value)
  deleteDialog.value?.close()
  deletingFloor.value = null
}

function addSpace(floor: DraftFloor, functionalZone = DEFAULT_FUNCTIONAL_ZONE) {
  if (!props.canEdit || props.saving) return
  const space: DraftSpace = {
    key: nextDraftKey('space'),
    spaceId: null,
    name: '新空间',
    canvasZoneId: null,
    functionalZone,
  }
  floor.spaces.push(space)
  expandedZoneKeys.value = new Set(expandedZoneKeys.value).add(zoneGroupKey(floor, functionalZone))
  void focusNewInput(space.key)
}

function removeSpace(floor: DraftFloor, space: DraftSpace) {
  if (!props.canEdit || props.saving) return
  const index = floor.spaces.findIndex(item => item.key === space.key)
  if (index >= 0) floor.spaces.splice(index, 1)
}

function changeSpaceFunctionalZone(floor: DraftFloor, space: DraftSpace, event: Event) {
  if (!props.canEdit || props.saving) return
  const value = (event.target as HTMLSelectElement).value
  const functionalZone = value || DEFAULT_FUNCTIONAL_ZONE
  space.functionalZone = functionalZone
  expandedZoneKeys.value = new Set(expandedZoneKeys.value).add(zoneGroupKey(floor, functionalZone))
}

async function renameFunctionalZone(floor: DraftFloor, functionalZone: string, event: Event) {
  const input = event.target as HTMLInputElement
  if (!props.canEdit || props.saving || categoryBusy.value) return
  const oldName = displayCategoryLabel(functionalZone)
  const newName = input.value.trim()
  const zoneKey = zoneGroupKey(floor, functionalZone)
  if (newName === oldName) {
    input.value = oldName
    if (categoryErrorZoneKey.value === zoneKey) {
      categoryError.value = ''
      categoryErrorZoneKey.value = null
      renameFailed.value = false
    }
    return
  }
  const fail = (message: string) => {
    categoryFloorKey.value = floor.key
    categoryErrorZoneKey.value = zoneKey
    categoryError.value = message
    categoryNotice.value = ''
    renameFailed.value = true
    input.value = oldName
  }
  const otherNames = activeCustomCategories.value.map(rule => rule.name).filter(name => name !== oldName)
  const validation = validateFunctionalZoneName(newName, otherNames)
  if (validation) {
    fail(validation)
    return
  }
  const projectId = workspace.currentProjectId
  if (!projectId) {
    fail('请先选择项目')
    return
  }
  categoryBusy.value = true
  categoryFloorKey.value = floor.key
  resetCategoryFeedback()
  categoryNotice.value = ''
  const oldCode = customDisplayCategory(oldName)
  const newCode = customDisplayCategory(newName)
  try {
    if (draft.value.pendingFunctionalZones?.includes(oldName) && !categoryList.value.some(rule => rule.name === oldName && rule.available)) {
      draft.value.pendingFunctionalZones = draft.value.pendingFunctionalZones.map(name => name === oldName ? newName : name)
      renameDraftCategory(oldCode, newCode)
      return
    }
    const rule = await workspaceApi.renameSpaceCategory(projectId, oldName, newName)
    const previous = categoryList.value.find(entry => entry.name === oldName)
    const next = categoryList.value
      .filter(entry => entry.name !== oldName && entry.name !== rule.name)
      .concat([{ ...rule, color: rule.color || previous?.color || null }])
    categoryList.value = next
    if (draft.value.pendingFunctionalZones) {
      draft.value.pendingFunctionalZones = draft.value.pendingFunctionalZones.filter(name => name !== oldName)
    }
    renameDraftCategory(oldCode, newCode)
    emit('categoryRenamed', oldCode, newCode)
    categoryNotice.value = `已修改功能分区名称为「${rule.name}」`
  } catch (error) {
    fail(error instanceof Error ? error.message : '修改功能分区失败')
  } finally {
    categoryBusy.value = false
  }
}

function renameDraftCategory(oldCode: string, newCode: string) {
  for (const floor of draft.value.floors) {
    for (const space of floor.spaces) {
      if (space.functionalZone === oldCode) space.functionalZone = newCode
    }
  }
}

function queueRename(floor: DraftFloor, functionalZone: string, event: Event) {
  const task = renameFunctionalZone(floor, functionalZone, event)
  pendingCategoryRename = task
  void task.finally(() => {
    if (pendingCategoryRename === task) pendingCategoryRename = null
  })
}

async function flushCategoryEdits() {
  if (pendingCategoryRename) await pendingCategoryRename
  return !renameFailed.value
}

defineExpose({ flushCategoryEdits })

function functionalZoneColor(value: string) {
  const base = categoryOptions.value.find(option => option.value === value)?.color
  return spaceCategoryColor(value, base).fill
}
</script>

<template>
  <section ref="treeRoot" class="tree-section">
    <div class="tree-head">
      <h3>楼层名称</h3>
      <button type="button" class="add-btn" :disabled="!canEdit || saving" @click="addFloor">＋ 新增楼层</button>
    </div>
    <div class="tree-scroll">
      <div v-for="(floor, floorIndex) in draft.floors" :key="floor.key" class="floor-block" data-testid="draft-floor">
        <div class="floor-row">
          <button
            type="button"
            class="collapse-btn"
            :aria-expanded="isFloorExpanded(floor)"
            :aria-label="`${isFloorExpanded(floor) ? '收起' : '展开'}楼层 ${floor.floorName}`"
            :title="isFloorExpanded(floor) ? '收起楼层' : '展开楼层'"
            @click="toggleFloor(floor)"
          >
            <span class="chevron" :data-direction="isFloorExpanded(floor) ? 'down' : 'right'"><AppIcon :name="isFloorExpanded(floor) ? 'chevronDown' : 'chevronRight'" size="4" /></span>
          </button>
          <span class="row-label">楼层{{ floorIndex + 1 }}</span>
          <input v-model="floor.floorName" :disabled="!canEdit || saving" maxlength="200" class="row-input floor-name" :data-draft-key="floor.key" :aria-label="`编辑楼层名称 ${floorIndex + 1}`">
          <button type="button" class="icon-btn" :disabled="!canEdit || saving || draft.floors.length <= 1" :title="draft.floors.length <= 1 ? '项目至少需要保留一个楼层' : '删除楼层'" :aria-label="`删除楼层 ${floor.floorName}`" @click="askDeleteFloor(floor)">
            <AppIcon name="trash" size="4" />
          </button>
        </div>
        <div v-if="isFloorExpanded(floor)" class="floor-children">
          <div
            v-for="group in groupsForFloor(floor)"
            :key="group.functionalZone"
            class="zone-block"
            data-testid="draft-zone"
            :data-functional-zone="group.functionalZone"
          >
            <div class="zone-row">
              <button
                type="button"
                class="collapse-btn"
                :aria-expanded="isZoneExpanded(floor, group.functionalZone)"
                :aria-label="`${isZoneExpanded(floor, group.functionalZone) ? '收起' : '展开'}功能分区 ${displayCategoryLabel(group.functionalZone)}`"
                :title="isZoneExpanded(floor, group.functionalZone) ? '收起功能分区' : '展开功能分区'"
                @click="toggleZone(floor, group.functionalZone)"
              >
                <span class="chevron" :data-direction="isZoneExpanded(floor, group.functionalZone) ? 'down' : 'right'"><AppIcon :name="isZoneExpanded(floor, group.functionalZone) ? 'chevronDown' : 'chevronRight'" size="4" /></span>
              </button>
              <span class="row-label">功能分区</span>
              <input
                v-if="isCustomDisplayCategory(group.functionalZone)"
                class="row-input zone-name-input"
                type="text"
                :value="displayCategoryLabel(group.functionalZone)"
                :disabled="!canEdit || saving || categoryBusy"
                maxlength="40"
                :aria-label="`编辑功能分区名称 ${displayCategoryLabel(group.functionalZone)}`"
                @change="queueRename(floor, group.functionalZone, $event)"
              >
              <span v-else class="zone-name" data-testid="draft-zone-name">{{ displayCategoryLabel(group.functionalZone) }}</span>
              <span class="dot" :style="{ backgroundColor: functionalZoneColor(group.functionalZone) }" data-testid="draft-zone-dot"></span>
            </div>
            <p
              v-if="categoryErrorZoneKey === zoneGroupKey(floor, group.functionalZone) && categoryError"
              role="alert"
              class="category-error zone-error"
            >{{ categoryError }}</p>
            <div v-if="isZoneExpanded(floor, group.functionalZone)" class="zone-children">
              <div v-for="(space, spaceIndex) in group.spaces" :key="space.key" class="space-row" data-testid="draft-space">
                <span class="row-label">空间</span>
                <input v-model="space.name" :disabled="!canEdit || saving" maxlength="200" class="row-input" :data-draft-key="space.key" :aria-label="`编辑空间名称 ${displayCategoryLabel(group.functionalZone)} ${spaceIndex + 1}`">
                <select class="zone-select" :value="space.functionalZone" :disabled="!canEdit || saving || categoryLoading" :aria-label="`所属功能分区 ${space.name}`" @change="changeSpaceFunctionalZone(floor, space, $event)">
                  <option v-for="option in categoryOptionsFor(floor, space)" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
                <span class="dot" :style="{ backgroundColor: functionalZoneColor(space.functionalZone) }" data-testid="draft-space-dot"></span>
                <button type="button" class="icon-btn" :disabled="!canEdit || saving" :title="space.canvasZoneId ? '删除空间（画布上的空间会一起删除）' : undefined" :aria-label="`删除空间 ${space.name}`" @click="removeSpace(floor, space)">
                  <AppIcon name="trash" size="4" />
                </button>
              </div>
              <button type="button" class="add-link" :disabled="!canEdit || saving" @click="addSpace(floor, group.functionalZone)">＋ 新增空间</button>
            </div>
          </div>

          <div class="floor-actions">
            <button type="button" class="add-link" data-testid="add-functional-zone" :disabled="!canEdit || saving || categoryBusy" @click="openAddCategory(floor)">＋ 新增功能分区</button>
            <button type="button" class="add-link" :disabled="!canEdit || saving" @click="addSpace(floor)">＋ 新增空间</button>
          </div>
          <form v-if="addingCategory && categoryFloorKey === floor.key" class="category-add-form" @submit.prevent="confirmAddCategory" @keydown.esc.prevent="cancelAddCategory">
            <input
              v-model="newCategoryName"
              :disabled="categoryBusy"
              maxlength="40"
              class="row-input"
              aria-label="新增功能分区名称"
              @keydown="onCategoryInputKeydown"
            >
            <button type="submit" class="category-confirm" :disabled="categoryBusy || !newCategoryName.trim()">确定</button>
            <button type="button" class="category-cancel" :disabled="categoryBusy" @click="cancelAddCategory">取消</button>
          </form>
          <p v-if="categoryFloorKey === floor.key && categoryErrorZoneKey === null && categoryError" role="alert" class="category-error">{{ categoryError }}</p>
          <p v-if="categoryFloorKey === floor.key && categoryNotice" role="status" class="category-notice">{{ categoryNotice }}</p>
        </div>
      </div>
      <p v-if="!draft.floors.length" class="tree-hint">暂无楼层，请点击「新增楼层」。</p>
    </div>

    <dialog ref="deleteDialog" class="delete-dialog" aria-label="删除楼层" @cancel="event => { if (saving) event.preventDefault() }" @close="deletingFloor = null">
      <div class="delete-body">
        <div class="delete-head">
          <h2>删除楼层</h2>
          <button type="button" class="icon-btn" aria-label="关闭删除确认" :disabled="saving" @click="cancelDeleteFloor"><AppIcon name="close" size="5" /></button>
        </div>
        <p class="delete-warning">确定删除楼层「<strong>{{ deletingFloor?.floorName }}</strong>」吗？保存后该楼层的图纸、识别结果、画布设计、空间方案、排版、报价确认、效果图、空间模板和购物车条目将一并删除。</p>
        <p class="delete-note">此操作不可恢复；项目的历史报价单保留，仍可在报价记录中查看。</p>
        <div class="delete-actions">
          <button type="button" class="cancel-btn" :disabled="saving" @click="cancelDeleteFloor">取消</button>
          <button type="button" class="danger-btn" :disabled="saving" @click="confirmDeleteFloor">确认删除</button>
        </div>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.tree-section { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.tree-head { display: flex; align-items: center; justify-content: space-between; }
.tree-head h3 { margin: 0; font-size: 16px; font-weight: 700; }
.category-add-form { display: flex; align-items: center; gap: 8px; }
.category-confirm, .category-cancel { padding: 6px 12px; border: 1px solid #d9c6e7; border-radius: 6px; background: #fff; font: inherit; font-size: 12px; cursor: pointer; }
.category-confirm { border-color: #7733a2; background: #7733a2; color: #fff; }
.category-error { margin: 0; color: #a13427; font-size: 12px; }
.zone-error { padding-left: 102px; }
.category-notice { margin: 0; color: #437f66; font-size: 12px; }
.add-btn, .add-link { border: 0; background: transparent; color: #6b3d92; font: inherit; cursor: pointer; }
.add-btn { padding: 5px 10px; border: 1px solid #d9c6e7; border-radius: 6px; font-size: 12px; }
.add-link { align-self: flex-start; width: fit-content; padding: 4px 6px; font-size: 12px; text-align: left; }
.tree-hint { margin: 0; padding: 16px 4px; color: #8d8a8a; font-size: 12px; }
.tree-scroll { display: flex; flex-direction: column; gap: 14px; }
.floor-block { display: flex; flex-direction: column; gap: 6px; }
.floor-row, .zone-row, .space-row { display: flex; align-items: center; gap: 10px; }
.collapse-btn { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: #7d767d; cursor: pointer; }
.collapse-btn:hover { background: #f3eff5; color: #5f5765; }
.collapse-btn:focus-visible { outline: 2px solid #9a5ac2; outline-offset: 1px; }
.chevron { display: inline-flex; }
.row-label { flex: none; min-width: 68px; color: #7d767d; font-size: 13px; }
.row-input { flex: 1; min-width: 0; padding: 7px 10px; border: 1px solid #e4e0e2; border-radius: 6px; background: #fff; font: inherit; font-size: 13px; color: #2f2a2f; outline: none; }
.floor-name { font-weight: 600; }
.row-input:focus, .zone-select:focus { border-color: #9a5ac2; }
.floor-children { display: flex; flex-direction: column; gap: 6px; margin-left: 26px; padding-left: 14px; border-left: 1px solid #e5e0e4; }
.zone-block { display: flex; flex-direction: column; gap: 6px; }
.zone-children { display: flex; flex-direction: column; gap: 6px; margin-left: 26px; padding-left: 14px; border-left: 1px solid #e5e0e4; }
.zone-name { flex: 1; min-width: 0; padding: 7px 2px; font-size: 13px; font-weight: 600; color: #2f2a2f; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.zone-name-input { font-weight: 600; }
.zone-select { flex: none; max-width: 128px; padding: 6px; border: 1px solid #e4e0e2; border-radius: 6px; background: #fff; font-size: 11px; color: #5f5765; }
.dot { flex: none; display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, .08); }
.icon-btn { display: inline-flex; align-items: center; justify-content: center; padding: 4px; border: 0; border-radius: 5px; background: transparent; color: #8d8a8a; cursor: pointer; }
.icon-btn:not(:disabled):hover { background: #f3eff5; color: #5f5765; }
.floor-actions { display: flex; gap: 12px; }
input:disabled, select:disabled, button:disabled { opacity: .55; cursor: not-allowed; }
.delete-dialog { width: min(420px, calc(100% - 32px)); padding: 0; border: 1px solid #e5e0e4; border-radius: 16px; box-shadow: 0 20px 50px rgba(0, 0, 0, .25); }
.delete-dialog::backdrop { background: rgba(0, 0, 0, .4); }
.delete-body { display: flex; flex-direction: column; gap: 12px; padding: 20px; font-size: 13px; }
.delete-head { display: flex; align-items: center; justify-content: space-between; }
.delete-head h2 { margin: 0; font-size: 17px; }
.delete-warning { margin: 0; padding: 12px; border: 1px solid #f3c4bd; border-radius: 8px; background: #fdf2f0; line-height: 1.7; }
.delete-note { margin: 0; color: #8d8a8a; font-size: 12px; line-height: 1.6; }
.delete-actions { display: flex; justify-content: flex-end; gap: 10px; padding-top: 8px; border-top: 1px solid #ece8ec; }
.cancel-btn { padding: 8px 20px; border: 1px solid #ddd6e1; border-radius: 999px; background: #fff; font-size: 13px; cursor: pointer; }
.danger-btn { padding: 8px 18px; border: 0; border-radius: 8px; background: #b3402f; color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }
@media (max-width: 900px) {
  .row-label { min-width: 58px; font-size: 12px; }
  .floor-children, .zone-children { margin-left: 12px; padding-left: 10px; }
  .zone-select { max-width: 96px; font-size: 10px; }
}
</style>
