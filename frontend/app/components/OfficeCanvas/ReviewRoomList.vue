<script setup lang="ts">
import type { ZoneObject } from '~/types/office'
import { ZONE_TYPES } from '~/utils/sample'
import { ringProblem, zoneMeasurements, zoneGeometryProblem, zoneOverlapNames, zoneReviewMessage } from '~/utils/spatial/review'
import { SPACE_ERROR_COLOR, type SpaceColorPair } from '~/utils/spatial/spaceColors'
import { zoneSpaceColor } from '~/utils/spatial/spaceCategories'
import { composeBatchRenameItems, type BatchRenameKind, type ZoneRenameItem } from '~/utils/spatial/spaceBatchRename'

const props = withDefaults(defineProps<{
  zones: ZoneObject[]
  selectedId?: string | null
  readonly?: boolean
  confirmingReviewId?: string | null
  reviewActionBlocked?: boolean
  deleteDisabled?: boolean
  renameBlocked?: boolean
  showSketch?: boolean
  spaceColors?: Map<string, SpaceColorPair>
  batchEnabled?: boolean
  canBatchEdit?: boolean
  completedCount?: number
  contextKey?: string | number
  allowSingleDelete?: boolean
  showSwatches?: boolean
  suppressWarnings?: boolean
  renameMany?: (items: ZoneRenameItem[]) => Promise<boolean>
}>(), {
  selectedId: null,
  readonly: false,
  confirmingReviewId: null,
  reviewActionBlocked: false,
  deleteDisabled: false,
  renameBlocked: false,
  showSketch: false,
  batchEnabled: false,
  canBatchEdit: false,
  completedCount: 0,
  contextKey: '',
  allowSingleDelete: true,
  showSwatches: true,
  suppressWarnings: false,
})
const emit = defineEmits<{
  select: [zoneId: string]
  confirm: [zone: ZoneObject]
  delete: [zoneId: string]
  deleteMany: [zoneIds: string[]]
  rename: [zoneId: string, name: string]
  locked: [zoneId: string]
  sketch: []
}>()

const showAllSpaces = ref(false)
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
const batchMode = ref(false), checkedZoneIds = ref<string[]>([])
const showBatchRename = ref(false), batchPrefix = ref(''), batchSuffix = ref('')
const displayedZones = computed(() => props.batchEnabled || showAllSpaces.value ? props.zones : props.zones.slice(0, 6))
const selectableZones = computed(() => props.zones.filter(zone => !zone.locked))
const checkedZoneIdSet = computed(() => new Set(checkedZoneIds.value))
const allZonesChecked = computed(() => selectableZones.value.length > 0 && selectableZones.value.every(zone => checkedZoneIdSet.value.has(zone.id)))
const canBatchDelete = computed(() => props.canBatchEdit && batchMode.value && checkedZoneIds.value.length > 0 && !props.reviewActionBlocked)
const hasBatchRename = computed(() => !!props.renameMany && props.canBatchEdit && batchMode.value && checkedZoneIds.value.length > 0 && !props.readonly)
const canBatchRename = computed(() => hasBatchRename.value && !props.reviewActionBlocked)
const canApplyPrefix = computed(() => canBatchRename.value && !!batchPrefix.value.trim())
const canApplySuffix = computed(() => canBatchRename.value && !!batchSuffix.value.trim())
const geometryProblems = computed(() => new Map(props.suppressWarnings ? [] : props.zones.map(zone => [zone.id, zoneGeometryProblem(zone)])))
const overlapNamesByZone = computed(() => new Map(props.suppressWarnings ? [] : props.zones.map(zone => [zone.id, zoneOverlapNames(zone, props.zones)])))
function hasVisualProblem(zoneId: string) {
  return !!geometryProblems.value.get(zoneId) || !!overlapNamesByZone.value.get(zoneId)?.length
}

watch([() => props.readonly, () => props.canBatchEdit, () => props.contextKey], () => {
  clearBatchSelection()
  if (props.readonly) renamingId.value = null
})
watch(() => props.zones.map(zone => zone.id).join(','), () => {
  const validIds = new Set(props.zones.map(zone => zone.id))
  const retained = checkedZoneIds.value.filter(id => validIds.has(id))
  if (checkedZoneIds.value.length && !retained.length) clearBatchSelection()
  else checkedZoneIds.value = retained
  if (renamingId.value && !validIds.has(renamingId.value)) renamingId.value = null
})
// 锁定后立即移出勾选，避免锁定房间残留于批量删除选择。
watch(() => props.zones.filter(zone => zone.locked).map(zone => zone.id).join(','), () => {
  const lockedIds = new Set(props.zones.filter(zone => zone.locked).map(zone => zone.id))
  const retained = checkedZoneIds.value.filter(id => !lockedIds.has(id))
  if (checkedZoneIds.value.length !== retained.length) checkedZoneIds.value = retained
})
watch(checkedZoneIds, ids => {
  if (!ids.length) resetBatchRename()
})

/** 用途区域标签（开放办公区/会议室等），未知类型回退原始值。 */
function zoneTypeLabel(type: string | undefined) {
  return ZONE_TYPES.find(([value]) => value === type)?.[1] || type || '未设置用途'
}
function dimensions(zone: ZoneObject) {
  if (zone.reviewUnit !== 'mm') return '尺寸待校准'
  const metrics = zoneMeasurements(zone)
  return metrics.width && metrics.depth ? Math.round(metrics.width).toLocaleString() + ' × ' + Math.round(metrics.depth).toLocaleString() + ' mm' : '轮廓待补充'
}
function area(zone: ZoneObject) {
  if (zone.reviewUnit !== 'mm') return '面积待校准'
  if (ringProblem(zone.polygon || [])) return '面积待修正'
  const value = zoneMeasurements(zone).area
  return value == null || !Number.isFinite(value) ? '面积待修正' : `${value.toFixed(1)} m²`
}
function reviewSource(zone: ZoneObject) {
  return zone.reviewConfirmation?.status === 'CONFIRMED' ? zone.reviewConfirmation.confirmSource || 'MANUAL' : null
}
function status(zone: ZoneObject) {
  if (geometryProblems.value.get(zone.id)) return '需修正'
  if (zone.reviewUnit !== 'mm') return '待校准'
  const source = reviewSource(zone)
  if (source) return source === 'SYSTEM_AUTO' ? '系统已核验' : '可用'
  return zone.reviewConfirmation?.status === 'STALE' ? '复核失效' : '待复核'
}
function statusClass(zone: ZoneObject) {
  const label = status(zone)
  if (label === '需修正') return 'error'
  return label === '可用' || label === '系统已核验' ? 'verified' : 'pending'
}
function roomSwatchStyle(zone: ZoneObject) {
  const colors = hasVisualProblem(zone.id)
    ? SPACE_ERROR_COLOR
    : props.spaceColors?.get(zone.id) || zoneSpaceColor(zone)
  return { background: colors.fill, borderColor: colors.stroke }
}
/** 阻断原因（几何/边界重叠）与提示性信息（继承修正/识别来源）共用同一行展示；未校准状态由顶部校准栏统一提示。 */
function reviewHint(zone: ZoneObject) {
  if (props.suppressWarnings) return null
  const geomProblem = geometryProblems.value.get(zone.id)
  if (geomProblem) return geomProblem
  if (zone.reviewUnit !== 'mm') return null
  const overlapNames = overlapNamesByZone.value.get(zone.id)
  if (overlapNames?.length) return `与「${overlapNames.join('」「')}」存在空间重叠，不影响各自家具摆放`
  return zoneReviewMessage(zone, props.zones)
}
function canConfirmReview(zone: ZoneObject) {
  return !props.readonly && zone.reviewUnit === 'mm' && !geometryProblems.value.get(zone.id) && reviewSource(zone) !== 'MANUAL'
}
function reviewActionLabel(zone: ZoneObject) {
  if (reviewSource(zone) === 'SYSTEM_AUTO') return `人工确认复核 ${zone.name}`
  return `${zone.reviewConfirmation?.status === 'STALE' ? '重新确认复核' : '确认复核'} ${zone.name}`
}
function resetBatchRename() {
  showBatchRename.value = false
  batchPrefix.value = ''
  batchSuffix.value = ''
}
function clearBatchSelection() {
  batchMode.value = false
  checkedZoneIds.value = []
  resetBatchRename()
}
function toggleBatchMode() {
  if (!props.canBatchEdit) return
  if (batchMode.value) { clearBatchSelection(); return }
  renamingId.value = null
  resetBatchRename()
  batchMode.value = true
}
function toggleBatchRename() {
  if (!canBatchRename.value) return
  if (showBatchRename.value) { resetBatchRename(); return }
  batchPrefix.value = ''
  batchSuffix.value = ''
  showBatchRename.value = true
}
async function applyBatchRename(kind: BatchRenameKind) {
  if (!canBatchRename.value || !props.renameMany) return
  const draft = kind === 'prefix' ? batchPrefix : batchSuffix
  const submitted = draft.value
  const items = composeBatchRenameItems(
    props.zones,
    checkedZoneIdSet.value,
    kind,
    submitted,
  )
  if (!items.length) return
  if (await props.renameMany(items) && draft.value === submitted) draft.value = ''
}
function toggleZoneChecked(zoneId: string, event?: Event) {
  if (!props.canBatchEdit) return
  const zone = props.zones.find(item => item.id === zoneId)
  if (zone?.locked) {
    // 恢复浏览器原生切换，锁定房间只提示不勾选。
    if (event?.target instanceof HTMLInputElement) event.target.checked = checkedZoneIdSet.value.has(zoneId)
    emit('locked', zoneId)
    return
  }
  checkedZoneIds.value = checkedZoneIdSet.value.has(zoneId)
    ? checkedZoneIds.value.filter(id => id !== zoneId)
    : [...checkedZoneIds.value, zoneId]
}
function selectAllZones() {
  checkedZoneIds.value = allZonesChecked.value ? [] : selectableZones.value.map(zone => zone.id)
}
function selectZonesByStatus(label: '可用' | '待复核') {
  const completedLabels = new Set(['可用', '系统已核验'])
  checkedZoneIds.value = selectableZones.value.filter(zone => completedLabels.has(status(zone)) === (label === '可用')).map(zone => zone.id)
}
function deleteCheckedSpaces() {
  if (!props.canBatchEdit || props.reviewActionBlocked) return
  const checked = props.zones.filter(zone => checkedZoneIdSet.value.has(zone.id))
  const lockedZone = checked.find(zone => zone.locked)
  if (lockedZone) { emit('locked', lockedZone.id); return }
  const ids = checked.map(zone => zone.id)
  if (!ids.length) return
  emit('deleteMany', ids)
}
function startRoomRename(zone: ZoneObject) {
  if (zone.locked) { emit('locked', zone.id); return }
  if (props.readonly || props.renameBlocked || batchMode.value) return
  renamingId.value = zone.id
  renameDraft.value = zone.name
  nextTick(() => (document.querySelector('.review-room-rename-form input') as HTMLInputElement | null)?.focus())
}
function commitRoomRename(zoneId: string) {
  if (props.readonly) { renamingId.value = null; return }
  if (renamingId.value !== zoneId) return
  renamingId.value = null
  const zone = props.zones.find(item => item.id === zoneId), trimmed = renameDraft.value.trim()
  if (!zone || !trimmed || trimmed === zone.name) return
  emit('rename', zone.id, trimmed)
}
</script>

<template>
  <div class="review-room-list">
    <div class="section-heading" :class="{ 'review-room-heading': batchEnabled }">
      <template v-if="batchEnabled">
        <button v-if="!readonly && zones.length" type="button" class="review-batch-toggle" :class="{ active: batchMode }" data-testid="batch-space-toggle" :disabled="!canBatchEdit" :aria-label="batchMode ? '退出批量选择' : '进入批量选择'" :aria-expanded="batchMode" :title="!canBatchEdit ? '当前成员仅有查看权限' : batchMode ? '退出批量选择并清空勾选' : '批量选择空间'" @click="toggleBatchMode"><AppIcon name="minus" size="3.5" /></button>
        <h4>房间信息</h4>
        <small data-testid="review-completion-count">完成空间：<b>{{ completedCount }}</b> / {{ zones.length }}</small>
      </template>
      <template v-else><h4>识别空间</h4><small>{{ zones.length }} 个</small></template>
    </div>
    <div v-if="batchEnabled && !readonly && zones.length" v-show="canBatchDelete" class="review-room-commandbar">
      <span v-if="batchMode && checkedZoneIds.length" class="review-batch-selected" data-testid="batch-selected-count">已选 {{ checkedZoneIds.length }} 项</span>
      <button type="button" class="review-batch-rename" :class="{ active: showBatchRename }" data-testid="batch-rename-spaces" :aria-expanded="showBatchRename" title="为勾选空间批量添加前缀或后缀" @click="toggleBatchRename"><AppIcon name="pencil" size="3" />重命名</button>
      <button v-show="canBatchDelete" type="button" class="review-batch-delete" data-testid="batch-delete-spaces" title="删除勾选空间，可一次撤销恢复" @click="deleteCheckedSpaces"><AppIcon name="trash" size="3" />删除</button>
    </div>
    <div v-if="showBatchRename && hasBatchRename" class="review-batch-rename-panel" data-testid="batch-rename-panel">
      <form class="review-batch-rename-row" @submit.prevent="applyBatchRename('prefix')">
        <span>前缀</span>
        <input v-model="batchPrefix" type="text" maxlength="40" placeholder="输入前缀" aria-label="批量重命名前缀" data-testid="batch-rename-prefix">
        <button type="submit" :disabled="!canApplyPrefix" data-testid="batch-rename-prefix-confirm">确认</button>
      </form>
      <form class="review-batch-rename-row" @submit.prevent="applyBatchRename('suffix')">
        <span>后缀</span>
        <input v-model="batchSuffix" type="text" maxlength="40" placeholder="输入后缀" aria-label="批量重命名后缀" data-testid="batch-rename-suffix">
        <button type="submit" :disabled="!canApplySuffix" data-testid="batch-rename-suffix-confirm">确认</button>
      </form>
    </div>
    <div v-if="batchEnabled && batchMode" class="review-batch-toolbar">
      <div class="review-batch-filters">
        <button type="button" data-testid="batch-select-all" :aria-label="allZonesChecked ? '清空空间选择' : '全选空间'" :disabled="!selectableZones.length" @click="selectAllZones">{{ allZonesChecked ? '清空' : '全选' }}</button>
        <button type="button" data-testid="batch-select-available" @click="selectZonesByStatus('可用')">可用</button>
        <button type="button" data-testid="batch-select-pending" @click="selectZonesByStatus('待复核')">待复核</button>
      </div>
    </div>
    <div v-for="zone in displayedZones" :key="zone.id" class="review-room-item" :class="{ selected: zone.id === selectedId, 'batch-mode': batchEnabled && batchMode, 'batch-checked': batchEnabled && batchMode && checkedZoneIdSet.has(zone.id) }">
      <input v-if="batchEnabled && batchMode" class="review-room-batch-check" :class="{ 'cursor-not-allowed opacity-40': zone.locked }" type="checkbox" :checked="checkedZoneIdSet.has(zone.id)" :aria-label="'批量选择 ' + zone.name" :data-testid="'batch-check-' + zone.id" :title="zone.locked ? '已锁定，请先解锁' : undefined" @click.stop @change="toggleZoneChecked(zone.id, $event)">
      <form v-if="renamingId === zone.id" class="review-room-rename-form" @submit.prevent="commitRoomRename(zone.id)">
        <input v-model="renameDraft" :aria-label="'重命名空间 ' + zone.name" maxlength="40" @blur="commitRoomRename(zone.id)" @keydown.esc.prevent="renamingId = null">
      </form>
      <div v-else class="review-room-card" :class="{ selected: zone.id === selectedId, 'batch-checked': batchEnabled && batchMode && checkedZoneIdSet.has(zone.id), 'has-problem': hasVisualProblem(zone.id) }" role="button" tabindex="0" :aria-pressed="zone.id === selectedId" :aria-label="'选择空间 ' + zone.name" @click="emit('select', zone.id)" @keydown.enter.prevent="emit('select', zone.id)" @keydown.space.prevent="emit('select', zone.id)">
        <div>
          <span class="review-room-title">
            <i v-if="showSwatches || spaceColors?.has(zone.id)" class="review-room-swatch" :style="roomSwatchStyle(zone)" aria-hidden="true"></i>
            <strong class="review-room-name" :title="zone.locked ? '已锁定，请先解锁' : readonly || batchMode ? zone.name : '点击改名：' + zone.name" @click.stop="!readonly && !batchMode && startRoomRename(zone)">{{ zone.name }}</strong>
            <span v-if="zone.locked" class="review-room-locked" title="已锁定：可进入查看和复制，修改前请右键解锁" data-testid="room-list-locked">锁定</span>
          </span>
          <span class="review-badge" :class="statusClass(zone)" :data-review-confirm="zone.reviewConfirmation?.status || null" :data-review-source="reviewSource(zone)">{{ status(zone) }}</span>
        </div>
        <div><small class="review-room-use">{{ zoneTypeLabel(zone.zoneType) }}</small><small class="review-room-dims" :title="dimensions(zone)">{{ dimensions(zone) }}</small><small class="review-room-area">{{ area(zone) }}</small></div>
        <small v-if="reviewHint(zone)" class="review-room-hint" :title="reviewHint(zone) || undefined">{{ reviewHint(zone) }}</small>
        <button v-if="!batchMode && canConfirmReview(zone)" class="review-confirm-button" type="button" :disabled="reviewActionBlocked" :aria-label="reviewActionLabel(zone)" :data-tip="confirmingReviewId === zone.id ? '确认中…' : '确认该空间轮廓、尺寸与比例已人工核对'" :data-testid="'confirm-review-' + zone.id" @click.stop="emit('confirm', zone)"><AppIcon name="check" size="3" /></button>
        <button v-if="allowSingleDelete && !readonly && !batchMode" class="review-room-delete" type="button" :disabled="deleteDisabled" :aria-label="'删除空间 ' + zone.name" data-tip="删除空间" @click.stop="emit('delete', zone.id)"><AppIcon name="close" size="3" /></button>
      </div>
    </div>
    <button v-if="!batchEnabled && zones.length > 6" class="show-more-rooms" @click="showAllSpaces = !showAllSpaces">{{ showAllSpaces ? '收起空间列表 ↑' : '查看其余 ' + (zones.length - 6) + ' 个空间 ↓' }}</button>
    <template v-if="!zones.length">
      <p class="inspector-hint">{{ readonly ? '暂无空间。' : '暂无空间：上传图纸识别，或直接手动画区。' }}</p>
      <button v-if="!readonly && showSketch" class="review-sketch-button" type="button" data-testid="sketch-start" @click="emit('sketch')">手动画新空间</button>
    </template>
  </div>
</template>

<style src="~/assets/css/space-review.css"></style>
<style scoped>
.review-room-locked { flex: none; padding: 1px 4px; border: 1px solid #ddd3bc; border-radius: 3px; background: #faf6eb; color: #806737; font-size: 9px; line-height: 1.4; }
</style>
