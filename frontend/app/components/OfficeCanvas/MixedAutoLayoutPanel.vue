<script setup lang="ts">
import type { LayoutPreview, LayoutProposal, LayoutReference, LayoutReferenceEditing } from '~/types/layoutPlanning'
import type { ZoneObject } from '~/types/office'
import { OFFICE_LAYOUT_SPACING } from '~/utils/officeAutoLayout'
import { confirmedLayoutProblem, defaultLayoutPreferences } from '~/utils/layoutPlanning'
import { mixedPlacementProblem, planMixedLayout, referenceLayoutSnapshot, referenceLegendHints, rotateReferenceSelection, deleteReferenceSelection, REFERENCE_TEMPLATES, MIXED_LAYOUT_CATEGORIES, MIXED_CATEGORY_IDS } from '~/utils/mixedLayout'
import { AREA_PER_SEAT_HINT_M2, zoneNetAreaMm2 } from '~/utils/layoutWarnings'
import { createLayoutReferenceCrop, cloneReferenceEditing, furnitureLayoutSignature, layoutReferenceSourceSignature, referenceSpaceContext } from '~/utils/layoutReference'
import { furnitureById } from '~/utils/manualFurniture'
import { zoneMeasurements } from '~/utils/spatial/review'
import type { LayoutReferenceTask } from '~/stores/layoutReference'

const props = defineProps<{ categoryIds: string[]; currentPreview?: LayoutPreview | null }>()
const emit = defineEmits<{ preview: [value: LayoutPreview | null] }>()
const api = useOfficeApi()
const store = useOfficeStore()
const guard = useRecognitionGuard()
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const preferences = reactive(defaultLayoutPreferences())
const applicationMessage = ref('')
const applyBtnRef = ref<HTMLElement | null>(null)
const notifyService = useNotify()
/** 就近提示：锚定底部「生成/应用」按钮，同 scope 替换旧提示。 */
function report(message: string, type: 'success' | 'error' | 'warning' | 'info') {
  if (message) notifyService.notify({ message, type, anchor: applyBtnRef.value ?? 'top-center', scopeId: 'mixed-layout' })
}
const previewReady = ref(false)
const selectedCandidateIndex = ref(0)
const referenceEditing = defineModel<LayoutReferenceEditing | null>('referenceEditing', { required: true })
const plan = computed(() => store.floorPlan)
const referenceTasks = useLayoutReferenceStore()
referenceTasks.ensureHydrated()
const referencePreparation = shallowRef<ReferenceRunContext | null>(null)
const referencePreparing = computed(() => !!referencePreparation.value)
const referenceStatus = ref('')
const referenceProblem = ref('')
const referenceClearOffered = ref(false)
const clearConfirmation = shallowRef<ReferenceRunContext | null>(null)
let disposed = false
const referenceTaskKey = computed(() => zone.value && plan.value
  ? referenceTasks.keyFor(zone.value.id, plan.value.analysisId, plan.value.analysisRevision || 1)
  : '')
const referenceTask = computed(() => zone.value && plan.value
  ? referenceTasks.taskFor(zone.value.id, plan.value.analysisId, plan.value.analysisRevision || 1)
  : null)
const activeReferenceTaskKey = ref('')
const selectedReferenceMark = computed(() => {
  const state = referenceEditing.value
  return state?.selected == null ? null : state.marks[state.selected] || null
})
const pendingReferenceCount = computed(() => referenceEditing.value?.marks.filter(mark => mark.confidence === 'low').length || 0)
const referenceLabel = (id: string) => furnitureById.get(id)?.name || id
const referenceRunning = computed(() => referenceTask.value?.status === 'running' && !referenceTask.value.dismissed)
const referenceBusy = computed(() => referencePreparing.value || referenceRunning.value)
const hasSource = computed(() => !!(plan.value && (plan.value.previewUrl || plan.value.referenceImageUrl || plan.value.imageUrl)
  && (plan.value.previewBounds || plan.value.drawingBounds) && zone.value?.mmPerSourceUnit && zone.value.reviewUnit === 'mm'))
const categoryLabels = computed(() => props.categoryIds.map(id => MIXED_LAYOUT_CATEGORIES[MIXED_CATEGORY_IDS.indexOf(id)]?.label).filter(Boolean))
// LAYOUT-036：按面积推荐人数（2 ㎡/人为可调策略值，非规范）；一键采用，手动改过不覆盖。
const recommendedSeats = computed(() => zone.value ? Math.max(0, Math.floor(zoneNetAreaMm2(zone.value) / 1_000_000 / AREA_PER_SEAT_HINT_M2)) : 0)
const proposal = computed(() => {
  const room = zone.value
  if (!room || !props.categoryIds.length) return null
  const items = store.furnitureForZone(room.id)
  const options = { objective: preferences.objective, fixedQuantity: preferences.fixedQuantity }
  return planMixedLayout(room, items, props.categoryIds, OFFICE_LAYOUT_SPACING, preferences.targetSeats, options)
})
const activeProposal = computed(() => {
  const base = proposal.value
  if (!base) return null
  const candidate = base.candidates?.[selectedCandidateIndex.value]
  return candidate ? { ...base, ...candidate, problem: null, warnings: base.problem ? [] : base.warnings } : base
})
const activeCandidate = computed(() => proposal.value?.candidates?.[selectedCandidateIndex.value])
const liveProblem = computed(() => {
  const room = zone.value, preview = props.currentPreview, selected = activeCandidate.value
  if (!room || preview?.zoneId !== room.id || !preview.manuallyAdjusted || !selected?.spacing) return null
  const final = [...store.furnitureForZone(room.id).filter(item => !preview.replaceIds.includes(item.id)), ...preview.furniture]
  return confirmedLayoutProblem(room, final) || mixedPlacementProblem(room, final, selected.spacing)
})
watch([referenceTaskKey, () => store.workspaceId, () => store.canvasMode, () => JSON.stringify([zone.value?.polygon, zone.value?.mmPerSourceUnit])], () => {
  syncReferenceDraft()
  referenceEditing.value = null
  activeReferenceTaskKey.value = ''
  referenceStatus.value = ''
  referenceProblem.value = ''
  referenceClearOffered.value = false
  clearConfirmation.value = null
  referencePreparation.value = null
}, { flush: 'sync' })
// 草稿确认、拖动、旋转和删除都同步到任务记录；隐藏草稿时保存最后一次编辑，但不重新触发任务恢复。
watch(referenceEditing, (value, previous) => {
  if (value) syncReferenceDraft(value)
  else if (previous?.crop) syncReferenceDraft(previous)
}, { deep: true })
watch(proposal, () => {
  applicationMessage.value = ''
  notifyService.dismissScope('mixed-layout')
  previewReady.value = false
  selectedCandidateIndex.value = 0
}, { immediate: true, deep: true })
watch([activeProposal, previewReady, () => !!referenceEditing.value], () => {
  const value = activeProposal.value
  emit('preview', !referenceEditing.value && previewReady.value && zone.value && value?.furniture.length ? {
    zoneId: zone.value.id, furniture: value.furniture, replaceIds: value.replaceIds, seatClearanceMm: preferences.seatClearanceMm, mixedSpacing: activeCandidate.value?.spacing,
  } : null)
}, { immediate: true, deep: true })
// 任务在 store 内原地更新，以 updatedAt 和任务键为信号；完成结果只进入参考草稿，显式应用前不写正式家具。
watch([() => referenceTask.value?.updatedAt, referenceTaskKey, () => referenceTasks.scopeKey], () => {
  const record = referenceTask.value
  if (!record || record.dismissed) return
  if (record.status === 'running') {
    referenceStatus.value = '正在识别裁图中的家具…'
    referenceProblem.value = ''
    referenceClearOffered.value = false
    clearConfirmation.value = null
    return
  }
  referenceStatus.value = record.message
  if (record.status === 'error') {
    referenceProblem.value = record.message
    return
  }
  if (referenceEditing.value && activeReferenceTaskKey.value === referenceTaskKey.value) return
  openReferenceTask(record, referenceTaskKey.value)
}, { immediate: true })
onUnmounted(() => {
  disposed = true
  syncReferenceDraft()
  referenceEditing.value = null
  activeReferenceTaskKey.value = ''
  emit('preview', null)
})

function requestReference() {
  const room = zone.value
  if (!room || !plan.value || referenceBusy.value || referenceEditing.value) return
  applicationMessage.value = ''
  referenceStatus.value = ''
  referenceProblem.value = ''
  referenceClearOffered.value = false
  clearConfirmation.value = null
  const existing = referenceTask.value
  if (existing?.status === 'done') {
    openReferenceTask(existing, referenceTaskKey.value)
    return
  }
  if (!hasSource.value) {
    referenceProblem.value = '需要当前空间有已校准的上传底图'
    return
  }
  if (store.furnitureForZone(room.id).length > 0) {
    referenceProblem.value = '请清除当前画布上的家具'
    referenceClearOffered.value = true
    return
  }
  void prepareReferenceRecognition()
}

interface ReferenceRunContext {
  zoneId: string
  analysisId: string
  revision: number
  taskKey: string
  sourceSignature: string
  layoutSignature: string
  canvasRevision: number
}

function captureReferenceContext(): ReferenceRunContext | null {
  const room = zone.value, currentPlan = plan.value
  if (!room || !currentPlan || !hasSource.value || store.workspaceId !== api.projectId) return null
  return {
    zoneId: room.id,
    analysisId: currentPlan.analysisId,
    revision: currentPlan.analysisRevision || 1,
    taskKey: referenceTaskKey.value,
    sourceSignature: layoutReferenceSourceSignature(currentPlan, room),
    layoutSignature: furnitureLayoutSignature(store.furnitureForZone(room.id)),
    canvasRevision: store.canvasRevision,
  }
}

function referenceContextCurrent(context: ReferenceRunContext) {
  return !disposed && store.canvasMode === 'design' && store.canEnterLayout && store.workspaceId === api.projectId
    && zone.value?.id === context.zoneId && plan.value?.analysisId === context.analysisId
    && (plan.value.analysisRevision || 1) === context.revision && referenceTaskKey.value === context.taskKey
    && layoutReferenceSourceSignature(plan.value, zone.value) === context.sourceSignature
}

function referenceLayoutCurrent(context: ReferenceRunContext, clearFurniture: boolean) {
  return (!clearFurniture || store.canvasRevision === context.canvasRevision)
    && furnitureLayoutSignature(store.furnitureForZone(context.zoneId)) === context.layoutSignature
}

/** 裁图完成后再执行已经确认的清空，识别结果仍只进入参考草稿。 */
async function prepareReferenceRecognition(confirmedClear?: ReferenceRunContext) {
  const room = zone.value, currentPlan = plan.value
  const context = confirmedClear || captureReferenceContext()
  if (!room || !currentPlan || !context || referenceBusy.value || !referenceContextCurrent(context)) return
  if (!referenceLayoutCurrent(context, !!confirmedClear)) {
    referenceProblem.value = '当前画布排版已变化，请重新确认后识别'
    return
  }
  referencePreparation.value = context
  referenceClearOffered.value = false
  referenceStatus.value = '正在读取当前空间底图…'
  referenceProblem.value = ''
  try {
    const original = await api.layoutReferenceSource(context.analysisId, context.revision)
    if (referencePreparation.value !== context || !referenceContextCurrent(context)) return
    const { upload, crop } = await createLayoutReferenceCrop(currentPlan, room, original)
    if (referencePreparation.value !== context || !referenceContextCurrent(context)) return
    if (!referenceLayoutCurrent(context, !!confirmedClear)) {
      referenceProblem.value = '准备期间画布排版已变化，请重新确认后识别'
      referenceClearOffered.value = store.furnitureForZone(context.zoneId).length > 0
      return
    }
    const hints = referenceLegendHints()
    const spaceContext = referenceSpaceContext(crop, zoneMeasurements(room)) ?? undefined
    if (confirmedClear && context.layoutSignature) store.clearFurniture(context.zoneId)
    const layoutSignature = furnitureLayoutSignature(store.furnitureForZone(context.zoneId))
    previewReady.value = false
    const recognition = referenceTasks.runRecognition({
      zoneId: context.zoneId,
      analysisId: context.analysisId,
      revision: context.revision,
      upload,
      editing: { zoneId: context.zoneId, crop, marks: [], selected: null, placement: null },
      sourceSignature: context.sourceSignature,
      layoutSignature,
      isValid: mark => !!REFERENCE_TEMPLATES[mark.categoryId]?.includes(mark.templateId) && furnitureById.has(mark.templateId),
      hints,
      spaceContext,
    })
    referenceStatus.value = '正在识别裁图中的家具…'
    referencePreparation.value = null
    await recognition
  } catch (error) {
    if (referencePreparation.value === context && referenceContextCurrent(context)) {
      referenceProblem.value = error instanceof Error ? '无法读取空间底图 · ' + error.message : '无法读取空间底图'
      referenceClearOffered.value = store.furnitureForZone(context.zoneId).length > 0
    }
  } finally {
    if (referencePreparation.value === context) {
      referencePreparation.value = null
      referenceStatus.value = ''
    }
  }
}

function beginClearConfirmation() {
  if (!referenceBusy.value) clearConfirmation.value = captureReferenceContext()
}

function confirmClearAndRecognize() {
  const context = clearConfirmation.value
  clearConfirmation.value = null
  if (context) void prepareReferenceRecognition(context)
}

function cancelRecognition() {
  if (referencePreparing.value) referencePreparation.value = null
  else if (referenceRunning.value) referenceTasks.dismiss(referenceTaskKey.value)
  else return
  referenceStatus.value = '已取消识别'
  referenceProblem.value = ''
}

function syncReferenceDraft(editing = referenceEditing.value) {
  const key = activeReferenceTaskKey.value
  if (!key || !editing?.crop) return
  referenceTasks.syncEditing(key, editing)
}

function failReferenceTask(key: string, message: string) {
  if (referenceTaskKey.value !== key) return
  referenceStatus.value = ''
  referenceProblem.value = message
  referenceEditing.value = null
  activeReferenceTaskKey.value = ''
  referenceTasks.clear(key)
}

/** 识别结果只消费一次；后续跨页面恢复用户编辑后的草稿，绝不自动应用。 */
function openReferenceTask(record: LayoutReferenceTask, key: string) {
  if (key !== referenceTaskKey.value) return
  const room = zone.value, currentPlan = plan.value
  if (!room || !currentPlan || room.id !== record.zoneId || currentPlan.analysisId !== record.analysisId
    || (currentPlan.analysisRevision || 1) !== record.revision) return failReferenceTask(key, '当前空间或原图版本已变化，请重新识别')
  if (!record.sourceSignature || record.sourceSignature !== layoutReferenceSourceSignature(currentPlan, room)) {
    return failReferenceTask(key, '空间几何、校准或底图范围已变化，请重新识别')
  }
  const items = store.furnitureForZone(room.id)
  if (furnitureLayoutSignature(items) !== record.layoutSignature) {
    return failReferenceTask(key, '识别期间画布排版已变化，结果已失效，请清除家具后重新识别')
  }
  if (!record.editing.crop) return failReferenceTask(key, '识别结果缺少底图范围，请重新识别')
  if (!record.consumed && !record.marks.length) return failReferenceTask(key, '裁图中未识别到可靠家具')
  const draft = cloneReferenceEditing(record.editing)
  if (!record.consumed) draft.marks = record.marks.map(mark => ({ ...mark }))
  activeReferenceTaskKey.value = key
  referenceEditing.value = draft
  referenceStatus.value = record.message
  referenceProblem.value = ''
  referenceClearOffered.value = false
  clearConfirmation.value = null
  previewReady.value = false
  syncReferenceDraft(draft)
  if (!record.consumed) referenceTasks.consume(key)
}

function confirmReferenceSelection() {
  const mark = selectedReferenceMark.value
  if (mark?.confidence !== 'low') return
  mark.confidence = 'manual'
  referenceProblem.value = ''
}

function rotateSelectedReference() {
  if (!referenceEditing.value || !selectedReferenceMark.value) return
  rotateReferenceSelection(referenceEditing.value)
  referenceProblem.value = ''
}

function deleteSelectedReference() {
  if (!referenceEditing.value || !selectedReferenceMark.value) return
  deleteReferenceSelection(referenceEditing.value)
  referenceProblem.value = ''
}

function cancelReferenceDraft() {
  const key = activeReferenceTaskKey.value || referenceTaskKey.value
  referenceTasks.clear(key)
  referenceEditing.value = null
  activeReferenceTaskKey.value = ''
  referenceStatus.value = '已取消参考草稿，未应用家具'
  referenceProblem.value = ''
  referenceClearOffered.value = false
  clearConfirmation.value = null
  previewReady.value = false
}

/** 只有用户显式应用时才执行完整冲突校验并写入正式画布；失败保留当前草稿。 */
async function applyReferenceDraft() {
  const state = referenceEditing.value, key = activeReferenceTaskKey.value
  const record = key ? referenceTasks.tasks[key] : null
  const room = zone.value, currentPlan = plan.value
  if (!state?.crop || !state.marks.length || !record || !room || !currentPlan || key !== referenceTaskKey.value) return
  if (room.id !== record.zoneId || currentPlan.analysisId !== record.analysisId || (currentPlan.analysisRevision || 1) !== record.revision) {
    referenceProblem.value = '当前空间或原图版本已变化，请取消草稿后重新识别'
    return
  }
  if (!record.sourceSignature || record.sourceSignature !== layoutReferenceSourceSignature(currentPlan, room)) {
    referenceProblem.value = '空间几何、校准或底图范围已变化，请取消草稿后重新识别'
    return
  }
  const items = store.furnitureForZone(room.id)
  if (items.length || furnitureLayoutSignature(items) !== record.layoutSignature) {
    referenceProblem.value = '识别后画布排版已变化，不能覆盖当前家具；请取消草稿后重新识别'
    return
  }
  const value: LayoutReference = { crop: state.crop, analysisId: record.analysisId, revision: record.revision, marks: state.marks.map(mark => ({ ...mark })), includeOtherCategories: true }
  const snapshot = referenceLayoutSnapshot(room, items, props.categoryIds, value)
  const retained = items.filter(item => !snapshot.replaceIds.includes(item.id))
  referenceProblem.value = snapshot.problem || confirmedLayoutProblem(room, [...retained, ...snapshot.furniture]) || ''
  if (referenceProblem.value) return
  // 原图定位只保留物理约束，不套用自动生成的组间净距。
  const manualSpacing = { wallMm: 0, aisleMm: 0, gapMm: 0 }
  if (!store.applyLayoutProposal(room.id, snapshot, applicationPreferences(room, manualSpacing))) {
    referenceProblem.value = '当前排版未应用，请核对家具位置或空间状态'
    return
  }
  referenceTasks.clear(key)
  referenceEditing.value = null
  activeReferenceTaskKey.value = ''
  previewReady.value = false
  referenceStatus.value = ''
  referenceProblem.value = ''
  referenceClearOffered.value = false
  clearConfirmation.value = null
  // 应用家具会触发组合 proposal watch；等其重置完成后再展示本次参考识别结果。
  await nextTick()
  if (!disposed && referenceTaskKey.value === key && !referenceTask.value) {
    applicationMessage.value = `已应用当前方案，共 ${snapshot.furniture.length} 件参考家具`
    report(applicationMessage.value, 'success')
  }
}

function generate() {
  previewReady.value = true
}
/** 预览在家具 id 不变（未重新生成）时可能已被用户在画布上拖动，应用时以预览位置为准。 */
function withPreviewPositions(base: LayoutProposal): LayoutProposal | null {
  const live = props.currentPreview
  if (!live || live.zoneId !== zone.value?.id || live.furniture.length !== base.furniture.length) return null
  const positions = new Map(live.furniture.map(item => [item.id, item] as const))
  if (!base.furniture.every(item => positions.has(item.id))) return null
  return { ...base, furniture: base.furniture.map(item => positions.get(item.id)!) }
}
function applicationPreferences(room: ZoneObject, appliedSpacing: OfficeLayoutSpacing) {
  const hasWorkstations = props.categoryIds.includes('workstation')
  const currentPreferences = { ...preferences }
  delete currentPreferences.scoreMode
  return {
    ...currentPreferences,
    targetSeats: hasWorkstations && (preferences.objective || 'target-seats') === 'target-seats' ? preferences.targetSeats : 0,
    fixedQuantity: hasWorkstations && preferences.objective === 'fixed-quantity' ? preferences.fixedQuantity : 0,
    mixed: { spacing: { ...appliedSpacing } },
    channels: JSON.parse(JSON.stringify(room.layoutPreferences?.channels || [])),
  }
}
async function apply() {
  if (!zone.value || !activeProposal.value || activeProposal.value.problem || !previewReady.value) return
  const zoneId = zone.value.id
  const proposal = activeProposal.value
  if (!await guard.gateFurnitureEdit(zoneId) || zone.value?.id !== zoneId || activeProposal.value !== proposal || !previewReady.value) return
  const savedPreferences = applicationPreferences(zone.value, activeCandidate.value?.spacing || OFFICE_LAYOUT_SPACING)
  const snapshot = withPreviewPositions(activeProposal.value)
  if (!snapshot || !store.applyLayoutProposal(zone.value.id, snapshot, savedPreferences)) { applicationMessage.value = '预览已过期或存在越界、重叠、约束冲突，请重新生成或调整'; report(applicationMessage.value, 'error'); return }
  applicationMessage.value = `已生成 ${activeProposal.value.furniture.length} 件家具的组合布局，可在产品选型中继续调整`
  report(applicationMessage.value, 'success')
}
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" data-testid="mixed-auto-layout-panel">
    <div class="min-h-0 flex-1 overflow-y-auto px-3 py-3">
      <div class="border-b border-line pb-2.5">
        <h3 class="text-[12px] font-semibold text-accent-ink">方案二：根据参考图布局</h3>
      </div>
      <div class="space-y-2 border-b border-line py-2.5 text-[11px]">
        <div v-if="categoryIds.includes('workstation')" class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-muted">求解目标</span>
            <div class="flex gap-1" role="radiogroup" aria-label="求解目标">
              <button type="button" data-testid="mixed-objective-target-seats" :aria-pressed="(preferences.objective || 'target-seats') === 'target-seats'" :class="['rounded-none border px-1.5 py-0.5 text-[10px]', (preferences.objective || 'target-seats') === 'target-seats' ? 'border-[#83c95a] bg-[#eef8e7] text-[#38523a]' : 'border-line text-muted']" @click="preferences.objective = 'target-seats'">目标人数</button>
              <button type="button" data-testid="mixed-objective-fixed-quantity" :aria-pressed="preferences.objective === 'fixed-quantity'" :class="['rounded-none border px-1.5 py-0.5 text-[10px]', preferences.objective === 'fixed-quantity' ? 'border-[#83c95a] bg-[#eef8e7] text-[#38523a]' : 'border-line text-muted']" @click="preferences.objective = 'fixed-quantity'">固定套数</button>
              <button type="button" data-testid="mixed-objective-max-capacity" :aria-pressed="preferences.objective === 'max-capacity'" :class="['rounded-none border px-1.5 py-0.5 text-[10px]', preferences.objective === 'max-capacity' ? 'border-[#83c95a] bg-[#eef8e7] text-[#38523a]' : 'border-line text-muted']" @click="preferences.objective = 'max-capacity'">最大容量</button>
            </div>
          </div>
          <label v-if="(preferences.objective || 'target-seats') === 'target-seats'" class="flex items-center justify-between gap-2">办公座位目标<input v-model.number="preferences.targetSeats" data-testid="mixed-target-seats" type="number" min="0" max="500" class="w-24 rounded-none border border-line px-2 py-1"></label>
          <p v-if="(preferences.objective || 'target-seats') === 'target-seats' && recommendedSeats > 0 && !preferences.targetSeats" class="text-right text-[10px] text-muted">按面积约可容 {{ recommendedSeats }} 人（策略参考值）<button type="button" data-testid="mixed-adopt-recommended-seats" class="ml-1 underline decoration-dotted" @click="preferences.targetSeats = recommendedSeats">采用</button></p>
          <label v-else-if="preferences.objective === 'fixed-quantity'" class="flex items-center justify-between gap-2">工位套数<input v-model.number="preferences.fixedQuantity" data-testid="mixed-fixed-quantity" type="number" min="0" max="500" class="w-24 rounded-none border border-line px-2 py-1"></label>
          <p v-else-if="preferences.objective === 'max-capacity'" class="text-[10px] leading-relaxed text-muted">探索当前硬约束下可容纳的工位上限（估计值，非核准容量）。</p>
        </div>
        <div class="border-t border-line pt-2">
          <button type="button" data-testid="mixed-layout-reference" class="w-full border border-accent bg-accent px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-accent-ink disabled:opacity-50" :disabled="!hasSource || referenceBusy || !!referenceEditing" @click="requestReference">{{ referenceEditing ? '参考草稿待应用' : referencePreparing ? '正在准备底图…' : referenceRunning ? '正在识别…' : '参考原图摆位' }}</button>
          <button v-if="referenceBusy" type="button" data-testid="reference-cancel-recognize" class="mt-1 w-full border border-accent px-2 py-1 text-[11px] text-accent-ink hover:bg-accent-tint" @click="cancelRecognition">取消识别</button>
          <p v-if="!hasSource" class="mt-1 text-[10px] text-muted">需要当前空间有已校准的上传底图</p>
          <p v-if="referenceStatus" class="mt-1 text-[10px] text-muted" role="status" data-testid="reference-recognition-status">{{ referenceStatus }}</p>
          <p v-if="referenceProblem" class="mt-1 text-[10px] text-[#a65e4c]" role="status" data-testid="reference-recognition-problem">{{ referenceProblem }}</p>
          <div v-if="referenceClearOffered" class="mt-1">
            <button v-if="!clearConfirmation" type="button" data-testid="reference-clear-and-recognize" class="w-full border border-accent bg-accent-tint px-2 py-1.5 text-[11px] font-medium text-accent-ink disabled:opacity-50" :disabled="referenceBusy" @click="beginClearConfirmation">清空画布家具并继续识别</button>
            <div v-else role="alertdialog" aria-label="确认清空画布家具" data-testid="reference-clear-confirm" class="border border-accent bg-white p-2 text-[11px]">
              <p class="font-semibold text-[#403a33]">确认清空「{{ zone?.name }}」画布上的全部家具？</p>
              <p class="mt-0.5 text-[10px] text-muted">底图准备完成后清空并继续识别，可通过工具栏撤销清空。</p>
              <div class="mt-2 flex gap-2">
                <button type="button" data-testid="reference-clear-confirm-ok" class="flex-1 bg-accent px-2 py-1.5 font-semibold text-white disabled:opacity-50" :disabled="referenceBusy" @click="confirmClearAndRecognize">确认清空并继续</button>
                <button type="button" class="flex-1 border border-line px-2 py-1.5 text-muted" @click="clearConfirmation = null">取消</button>
              </div>
            </div>
          </div>
        </div>
        <div v-if="referenceEditing" class="space-y-2 border border-accent bg-accent-tint/40 p-2" data-testid="reference-draft-panel">
          <div>
            <p class="font-semibold text-accent-ink">参考草稿 · 未应用</p>
            <p class="mt-0.5 text-[10px] text-muted">共 {{ referenceEditing.marks.length }} 件 · <span data-testid="reference-pending-count">{{ pendingReferenceCount }}</span> 件待确认</p>
            <p class="mt-1 text-[10px] leading-relaxed text-muted">在画布上拖动家具调整位置；低可信项需逐项确认或删除，确认无冲突后再应用。</p>
          </div>
          <div v-for="(mark, index) in referenceEditing.marks" :key="index" class="border-t border-line pt-1.5">
            <button type="button" data-testid="reference-draft-mark" class="w-full px-1 py-1 text-left text-[11px] font-medium" :class="referenceEditing.selected === index ? 'bg-white text-accent-ink' : 'text-muted'" :aria-pressed="referenceEditing.selected === index" @click="referenceEditing.selected = index; referenceEditing.placement = null">
              {{ referenceLabel(mark.templateId) }} · {{ mark.confidence === 'manual' ? '人工确认' : mark.confidence === 'low' ? '低可信，待确认' : '识别估计' }}
            </button>
            <div v-if="referenceEditing.selected === index" class="mt-1 flex gap-1 text-[10px]">
              <button v-if="mark.confidence === 'low'" type="button" data-testid="reference-confirm-selection" class="flex-1 border border-accent bg-white px-1.5 py-1 text-accent-ink" @click="confirmReferenceSelection">确认</button>
              <button type="button" data-testid="reference-rotate-selection" class="flex-1 border border-line bg-white px-1.5 py-1" @click="rotateSelectedReference">旋转 90°</button>
              <button type="button" data-testid="reference-delete-selection" class="flex-1 border border-line bg-white px-1.5 py-1 text-[#a65e4c]" @click="deleteSelectedReference">删除</button>
            </div>
          </div>
          <p v-if="!referenceEditing.marks.length" class="text-[10px] text-muted">草稿中已没有家具，可取消草稿后重新识别。</p>
        </div>
      </div>
      <p v-if="applicationMessage" class="mt-2 text-[10px] text-[#56636e]" role="status">{{ applicationMessage }}</p>
      <div v-if="categoryIds.length && !referenceEditing" class="py-2.5 text-[11px]" data-testid="mixed-layout-results">
        <div class="flex items-center justify-between"><span class="text-muted">组合预估</span><strong data-testid="mixed-layout-count" class="text-[#4f7d3e]">{{ activeProposal?.furniture.length || 0 }} 件</strong></div>
        <template v-if="previewReady">
          <p v-if="activeProposal?.problem" role="status" class="mt-2 text-[10px] leading-relaxed text-[#a65e4c]">{{ activeProposal.problem }}</p>
          <ul v-if="activeProposal?.problem && activeProposal.problemAdvice?.length" class="mt-1 list-inside list-disc text-[10px] leading-relaxed text-muted" data-testid="mixed-problem-advice">
            <li v-for="advice in activeProposal.problemAdvice" :key="advice">{{ advice }}</li>
          </ul>
          <div v-for="warning in activeProposal?.warnings || []" :key="warning" data-testid="mixed-layout-warning" class="mt-2 border border-[#f0d9b3] bg-[#fff8e8] px-2 py-1.5 text-[10px] leading-relaxed text-[#8a6a2c]">{{ warning }}</div>
          <p v-if="activeCandidate?.shortfall" class="mt-2 text-[10px] text-[#a65e4c]">当前目标还差 {{ activeCandidate.shortfall }} {{ preferences.objective === 'fixed-quantity' ? '套' : '个办公工位' }}</p>
          <ul v-if="activeCandidate?.notes?.length" class="mt-2 list-inside list-disc text-[10px] text-muted"><li v-for="note in activeCandidate.notes" :key="note">{{ note }}</li></ul>
        </template>
        <!-- 候选卡落在画布右下角浮层（CanvasBoard 的 #layout-candidate-dock），随选随预览 -->
        <Teleport to="#layout-candidate-dock" defer>
          <div v-if="previewReady && activeProposal?.candidates?.length" class="pointer-events-auto rounded-xl border border-line bg-white/95 p-2 shadow-panel" data-testid="mixed-layout-candidates" @pointerdown.stop>
            <p class="mb-1.5 text-[10px] text-muted">方案选择</p>
            <div class="flex flex-col gap-1.5">
              <button
                v-for="(candidate, index) in activeProposal?.candidates || []"
                :key="index"
                type="button"
                data-testid="mixed-layout-candidate"
                :class="['rounded-none border px-2 py-2 text-left text-[10px] leading-snug', index === selectedCandidateIndex ? 'border-[#83c95a] bg-[#eef8e7] text-[#38523a]' : 'border-line bg-white text-muted hover:bg-[#f7f9f4]']"
                :aria-pressed="index === selectedCandidateIndex"
                @click="selectedCandidateIndex = index"
              >
                <span class="block font-semibold">{{ candidate.label }}</span>
                <span class="mt-0.5 block">{{ candidate.furniture.length }} 件 · 办公 {{ candidate.officeSeats || 0 }} · 会客 {{ candidate.guestSeats || 0 }} · 占地 {{ Math.round(candidate.metrics.utilization * 100) }}%</span>
                <span class="mt-0.5 block">{{ candidate.passageMm === null ? '入口待核验' : candidate.passageMm ? '通路估计 ≥ ' + candidate.passageMm + ' mm' : '通行需复核' }}</span>
              </button>
            </div>
          </div>
        </Teleport>
        <p v-if="currentPreview?.manuallyAdjusted" data-testid="mixed-preview-manually-adjusted" class="mt-2 text-[10px] text-[#4d713d]">已手动调整 · 应用时保留当前预览位置</p>
        <p v-if="liveProblem" class="mt-2 text-[10px] text-[#a65e4c]" role="status">{{ liveProblem }}</p>
      </div>
    </div>
    <div class="flex-none space-y-1.5 border-t border-line bg-white p-3">
      <template v-if="referenceEditing">
        <button type="button" data-testid="reference-apply" class="w-full bg-accent px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50" :disabled="referenceBusy || !referenceEditing.crop || !referenceEditing.marks.length" @click="applyReferenceDraft">应用当前方案</button>
        <button type="button" data-testid="reference-cancel-draft" class="w-full border border-line px-3 py-2 text-xs text-muted" @click="cancelReferenceDraft">取消草稿</button>
      </template>
      <template v-else>
        <button v-if="!previewReady" data-testid="mixed-layout-generate" class="w-full rounded-none border border-dashed border-[#8bc66b] bg-[#e9f8df] px-3 py-2.5 text-xs font-semibold text-[#38682d] disabled:cursor-not-allowed disabled:opacity-50" :disabled="!categoryIds.length" @click="generate">生成组合预览</button>
        <button v-else ref="applyBtnRef" data-testid="mixed-layout-apply" class="w-full rounded-none border border-dashed border-[#8bc66b] bg-[#e9f8df] px-3 py-2.5 text-xs font-semibold text-[#38682d] disabled:cursor-not-allowed disabled:opacity-50" :disabled="!activeCandidate || !!activeProposal?.problem || !!liveProblem" @click="apply">{{ currentPreview?.manuallyAdjusted ? '应用当前预览（含手动调整）' : '应用所选组合' }}</button>
      </template>
    </div>
  </section>
</template>
