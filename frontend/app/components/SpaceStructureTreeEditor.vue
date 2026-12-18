<script setup lang="ts">
import {
  NEUTRAL_SPACE_COLOR,
  nextDraftKey,
  nextZoneColor,
  type DraftFloor,
  type DraftSpace,
  type DraftStructure,
  type DraftZone,
} from '~/utils/spaceStructureDraft'

const props = defineProps<{
  canEdit: boolean
  saving: boolean
}>()
const draft = defineModel<DraftStructure>('draft', { required: true })
const treeRoot = ref<HTMLElement | null>(null)
const deleteDialog = ref<HTMLDialogElement | null>(null)
const deletingFloor = ref<DraftFloor | null>(null)
const expandedFloorKeys = ref<Set<string>>(new Set())
const expandedZoneKeys = ref<Set<string>>(new Set())
const knownZoneKeys = new Set<string>()
let firstFloorKey = ''

function isFloorExpanded(floor: DraftFloor) {
  return expandedFloorKeys.value.has(floor.key)
}

function isZoneExpanded(zone: DraftZone) {
  return expandedZoneKeys.value.has(zone.key)
}

function toggleFloor(floor: DraftFloor) {
  const next = new Set(expandedFloorKeys.value)
  if (next.has(floor.key)) next.delete(floor.key)
  else next.add(floor.key)
  expandedFloorKeys.value = next
}

function toggleZone(zone: DraftZone) {
  const next = new Set(expandedZoneKeys.value)
  if (next.has(zone.key)) next.delete(zone.key)
  else next.add(zone.key)
  expandedZoneKeys.value = next
}

function syncExpansionDefaults() {
  const floors = draft.value.floors
  const nextFirstFloorKey = floors[0]?.key ?? ''
  if (nextFirstFloorKey !== firstFloorKey) {
    firstFloorKey = nextFirstFloorKey
    expandedFloorKeys.value = new Set(nextFirstFloorKey ? [nextFirstFloorKey] : [])
    expandedZoneKeys.value = new Set(floors[0]?.zones.map(zone => zone.key) ?? [])
    knownZoneKeys.clear()
    for (const floor of floors) {
      for (const zone of floor.zones) knownZoneKeys.add(zone.key)
    }
    return
  }
  let nextExpandedZones: Set<string> | null = null
  for (const zone of floors[0]?.zones ?? []) {
    if (knownZoneKeys.has(zone.key)) continue
    if (!nextExpandedZones) nextExpandedZones = new Set(expandedZoneKeys.value)
    nextExpandedZones.add(zone.key)
  }
  if (nextExpandedZones) expandedZoneKeys.value = nextExpandedZones
  knownZoneKeys.clear()
  for (const floor of floors) {
    for (const zone of floor.zones) knownZoneKeys.add(zone.key)
  }
}

watch(
  () => draft.value.floors.map(floor => `${floor.key}:${floor.zones.map(zone => zone.key).join(',')}`).join('|'),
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
    zones: [],
    ungroupedSpaces: [],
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

function addZone(floor: DraftFloor) {
  if (!props.canEdit || props.saving) return
  const zone: DraftZone = {
    key: nextDraftKey('zone'),
    zoneId: null,
    name: '新功能分区',
    color: nextZoneColor(floor.zones),
    spaces: [],
  }
  floor.zones.push(zone)
  expandedZoneKeys.value = new Set(expandedZoneKeys.value).add(zone.key)
  void focusNewInput(zone.key)
}

function removeZone(floor: DraftFloor, zone: DraftZone) {
  if (!props.canEdit || props.saving) return
  floor.ungroupedSpaces.push(...zone.spaces)
  const index = floor.zones.findIndex(item => item.key === zone.key)
  if (index >= 0) floor.zones.splice(index, 1)
}

function addSpace(zone: DraftZone) {
  if (!props.canEdit || props.saving) return
  const space: DraftSpace = { key: nextDraftKey('space'), spaceId: null, name: '新空间', canvasZoneId: null }
  zone.spaces.push(space)
  void focusNewInput(space.key)
}

function addUngroupedSpace(floor: DraftFloor) {
  if (!props.canEdit || props.saving) return
  const space: DraftSpace = { key: nextDraftKey('space'), spaceId: null, name: '新空间', canvasZoneId: null }
  floor.ungroupedSpaces.push(space)
  void focusNewInput(space.key)
}

function removeSpace(list: DraftSpace[], space: DraftSpace) {
  if (!props.canEdit || props.saving || space.canvasZoneId) return
  const index = list.findIndex(item => item.key === space.key)
  if (index >= 0) list.splice(index, 1)
}

function moveSpace(floor: DraftFloor, fromZone: DraftZone, space: DraftSpace, event: Event) {
  if (!props.canEdit || props.saving) return
  const targetKey = (event.target as HTMLSelectElement).value
  const fromIndex = fromZone.spaces.findIndex(item => item.key === space.key)
  if (fromIndex < 0) return
  const target = targetKey ? floor.zones.find(zone => zone.key === targetKey) : null
  if (!targetKey) {
    fromZone.spaces.splice(fromIndex, 1)
    floor.ungroupedSpaces.push(space)
    return
  }
  if (!target || target.key === fromZone.key) return
  fromZone.spaces.splice(fromIndex, 1)
  target.spaces.push(space)
}

function moveUngroupedSpace(floor: DraftFloor, space: DraftSpace, event: Event) {
  if (!props.canEdit || props.saving) return
  const targetKey = (event.target as HTMLSelectElement).value
  if (!targetKey) return
  const target = floor.zones.find(zone => zone.key === targetKey)
  if (!target) return
  const index = floor.ungroupedSpaces.findIndex(item => item.key === space.key)
  if (index < 0) return
  floor.ungroupedSpaces.splice(index, 1)
  target.spaces.push(space)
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
          <div v-for="(zone, zoneIndex) in floor.zones" :key="zone.key" class="zone-block" data-testid="draft-zone">
            <div class="zone-row">
              <button
                type="button"
                class="collapse-btn"
                :aria-expanded="isZoneExpanded(zone)"
                :aria-label="`${isZoneExpanded(zone) ? '收起' : '展开'}功能分区 ${zone.name}`"
                :title="isZoneExpanded(zone) ? '收起功能分区' : '展开功能分区'"
                @click="toggleZone(zone)"
              >
                <span class="chevron" :data-direction="isZoneExpanded(zone) ? 'down' : 'right'"><AppIcon :name="isZoneExpanded(zone) ? 'chevronDown' : 'chevronRight'" size="4" /></span>
              </button>
              <span class="row-label">功能分区</span>
              <input v-model="zone.name" :disabled="!canEdit || saving" maxlength="200" class="row-input" :data-draft-key="zone.key" :aria-label="`编辑功能分区名称 ${floor.floorName} ${zoneIndex + 1}`">
              <label class="color-picker" title="自定义分区颜色">
                <input type="color" :value="zone.color" :disabled="!canEdit || saving" :aria-label="`功能分区颜色 ${zone.name}`" @input="zone.color = ($event.target as HTMLInputElement).value.toUpperCase()">
                <span class="dot" :style="{ backgroundColor: zone.color }"></span>
              </label>
              <button type="button" class="icon-btn" :disabled="!canEdit || saving" :aria-label="`删除功能分区 ${zone.name}`" @click="removeZone(floor, zone)">
                <AppIcon name="trash" size="4" />
              </button>
            </div>
            <div v-if="isZoneExpanded(zone)" class="zone-children">
              <div v-for="(space, spaceIndex) in zone.spaces" :key="space.key" class="space-row" data-testid="draft-space">
                <span class="row-label">空间</span>
                <input v-model="space.name" :disabled="!canEdit || saving" maxlength="200" class="row-input" :data-draft-key="space.key" :aria-label="`编辑空间名称 ${zone.name} ${spaceIndex + 1}`">
                <select class="zone-select" :value="zone.key" :disabled="!canEdit || saving" :aria-label="`所属功能分区 ${space.name}`" @change="moveSpace(floor, zone, space, $event)">
                  <option v-for="option in floor.zones" :key="option.key" :value="option.key">{{ option.name || '未命名功能分区' }}</option>
                  <option value="">未分区</option>
                </select>
                <span class="dot" :style="{ backgroundColor: zone.color }" data-testid="draft-space-dot"></span>
                <button type="button" class="icon-btn" :disabled="!canEdit || saving || !!space.canvasZoneId" :title="space.canvasZoneId ? '请先在画布中删除该空间' : undefined" :aria-label="`删除空间 ${space.name}`" @click="removeSpace(zone.spaces, space)">
                  <AppIcon name="trash" size="4" />
                </button>
              </div>
              <button type="button" class="add-link" :disabled="!canEdit || saving" @click="addSpace(zone)">＋ 新增空间</button>
            </div>
          </div>

          <div v-for="(space, spaceIndex) in floor.ungroupedSpaces" :key="space.key" class="space-row ungrouped" data-testid="draft-space">
            <span class="row-label">空间</span>
            <input v-model="space.name" :disabled="!canEdit || saving" maxlength="200" class="row-input" :data-draft-key="space.key" :aria-label="`编辑未分区空间名称 ${floor.floorName} ${spaceIndex + 1}`">
            <select class="zone-select" value="" :disabled="!canEdit || saving || !floor.zones.length" :aria-label="`所属功能分区 ${space.name}`" @change="moveUngroupedSpace(floor, space, $event)">
              <option value="">未分区</option>
              <option v-for="option in floor.zones" :key="option.key" :value="option.key">{{ option.name || '未命名功能分区' }}</option>
            </select>
            <span class="dot" :style="{ backgroundColor: NEUTRAL_SPACE_COLOR }" data-testid="draft-space-dot"></span>
            <button type="button" class="icon-btn" :disabled="!canEdit || saving || !!space.canvasZoneId" :title="space.canvasZoneId ? '请先在画布中删除该空间' : undefined" :aria-label="`删除空间 ${space.name}`" @click="removeSpace(floor.ungroupedSpaces, space)">
              <AppIcon name="trash" size="4" />
            </button>
          </div>

          <div class="floor-actions">
            <button type="button" class="add-link" :disabled="!canEdit || saving" @click="addZone(floor)">＋ 新增功能分区</button>
            <button type="button" class="add-link" :disabled="!canEdit || saving" @click="addUngroupedSpace(floor)">＋ 新增空间</button>
          </div>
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
.zone-select { flex: none; max-width: 128px; padding: 6px; border: 1px solid #e4e0e2; border-radius: 6px; background: #fff; font-size: 11px; color: #5f5765; }
.color-picker { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; cursor: pointer; }
.color-picker input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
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
