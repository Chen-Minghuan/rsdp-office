<script setup lang="ts">
import type { ZoneObject } from '~/types/office'
import { ZONE_TYPES } from '~/utils/sample'
import { ringProblem, zoneMeasurements, zoneGeometryProblem, zoneOverlapNames, zoneReviewMessage } from '~/utils/spatial/review'
import { SPACE_ERROR_COLOR, spaceCategoryColor, type SpaceColorPair } from '~/utils/spatial/spaceColors'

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
}>(), {
  selectedId: null,
  readonly: false,
  confirmingReviewId: null,
  reviewActionBlocked: false,
  deleteDisabled: false,
  renameBlocked: false,
  showSketch: false,
})
const emit = defineEmits<{
  select: [zoneId: string]
  confirm: [zone: ZoneObject]
  delete: [zoneId: string]
  rename: [zoneId: string, name: string]
  sketch: []
}>()

const showAllSpaces = ref(false)
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
const displayedZones = computed(() => showAllSpaces.value ? props.zones : props.zones.slice(0, 6))
const geometryProblems = computed(() => new Map(props.zones.map(zone => [zone.id, zoneGeometryProblem(zone)])))

const overlapNamesByZone = computed(() => new Map(props.zones.map(zone => [zone.id, zoneOverlapNames(zone, props.zones)])))
function hasVisualProblem(zoneId: string) {
  return !!geometryProblems.value.get(zoneId) || !!overlapNamesByZone.value.get(zoneId)?.length
}

watch(() => props.readonly, value => {
  if (value) renamingId.value = null
})
watch(() => props.zones.map(zone => zone.id).join(','), () => {
  if (renamingId.value && !props.zones.some(zone => zone.id === renamingId.value)) renamingId.value = null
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
    : props.spaceColors?.get(zone.id) || spaceCategoryColor(zone.zoneType)
  return { background: colors.fill, borderColor: colors.stroke }
}
/** 阻断原因（几何/边界重叠）与提示性信息（继承修正/识别来源）共用同一行展示；未校准状态由顶部校准栏统一提示。 */
function reviewHint(zone: ZoneObject) {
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
function startRoomRename(zone: ZoneObject) {
  if (props.readonly || props.renameBlocked) return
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
    <div class="section-heading"><h4>识别空间</h4><small>{{ zones.length }} 个</small></div>
    <div v-for="zone in displayedZones" :key="zone.id" class="review-room-item" :class="{ selected: zone.id === selectedId }">
      <form v-if="renamingId === zone.id" class="review-room-rename-form" @submit.prevent="commitRoomRename(zone.id)">
        <input v-model="renameDraft" :aria-label="'重命名空间 ' + zone.name" maxlength="40" @blur="commitRoomRename(zone.id)" @keydown.esc.prevent="renamingId = null">
      </form>
      <div v-else class="review-room-card" :class="{ selected: zone.id === selectedId, 'has-problem': hasVisualProblem(zone.id) }" role="button" tabindex="0" :aria-pressed="zone.id === selectedId" :aria-label="'选择空间 ' + zone.name" @click="emit('select', zone.id)" @keydown.enter.prevent="emit('select', zone.id)" @keydown.space.prevent="emit('select', zone.id)">
        <div>
          <span class="review-room-title">
            <i class="review-room-swatch" :style="roomSwatchStyle(zone)" aria-hidden="true"></i>
            <strong class="review-room-name" :title="readonly ? zone.name : '点击改名：' + zone.name" @click.stop="!readonly && startRoomRename(zone)">{{ zone.name }}</strong>
          </span>
          <span class="review-badge" :class="statusClass(zone)" :data-review-confirm="zone.reviewConfirmation?.status || null" :data-review-source="reviewSource(zone)">{{ status(zone) }}</span>
        </div>
        <div><small class="review-room-use">{{ zoneTypeLabel(zone.zoneType) }}</small><small class="review-room-dims" :title="dimensions(zone)">{{ dimensions(zone) }}</small><small class="review-room-area">{{ area(zone) }}</small></div>
        <small v-if="reviewHint(zone)" class="review-room-hint" :title="reviewHint(zone) || undefined">{{ reviewHint(zone) }}</small>
        <button v-if="canConfirmReview(zone)" class="review-confirm-button" type="button" :disabled="reviewActionBlocked" :aria-label="reviewActionLabel(zone)" :data-tip="confirmingReviewId === zone.id ? '确认中…' : '确认该空间轮廓、尺寸与比例已人工核对'" :data-testid="'confirm-review-' + zone.id" @click.stop="emit('confirm', zone)"><AppIcon name="check" size="3" /></button>
        <button v-if="!readonly" class="review-room-delete" type="button" :disabled="deleteDisabled" :aria-label="'删除空间 ' + zone.name" data-tip="删除空间" @click.stop="emit('delete', zone.id)"><AppIcon name="close" size="3" /></button>
      </div>
    </div>
    <button v-if="zones.length > 6" class="show-more-rooms" @click="showAllSpaces = !showAllSpaces">{{ showAllSpaces ? '收起空间列表 ↑' : '查看其余 ' + (zones.length - 6) + ' 个空间 ↓' }}</button>
    <template v-if="!zones.length">
      <p class="inspector-hint">{{ readonly ? '暂无空间。' : '暂无空间：上传图纸识别，或直接手动画区。' }}</p>
      <button v-if="!readonly && showSketch" class="review-sketch-button" type="button" data-testid="sketch-start" @click="emit('sketch')">手动画新空间</button>
    </template>
  </div>
</template>

<style src="~/assets/css/space-review.css"></style>
