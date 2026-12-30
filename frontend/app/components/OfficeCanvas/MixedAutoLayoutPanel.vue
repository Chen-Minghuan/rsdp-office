<script setup lang="ts">
import type { LayoutReference, LayoutReferenceEditing } from '~/types/layoutPlanning'
import type { ZoneObject } from '~/types/office'
import type { OfficeLayoutSpacing } from '~/utils/officeAutoLayout'
import { confirmedLayoutProblem, defaultLayoutPreferences } from '~/utils/layoutPlanning'
import { referenceLayoutSnapshot, referenceLegendHints, rotateReferenceSelection, mirrorReferenceSelection, deleteReferenceSelection, REFERENCE_TEMPLATES } from '~/utils/mixedLayout'
import { createLayoutReferenceCrop, cloneReferenceEditing, furnitureLayoutSignature, isLayoutReferenceMarkInsideZone, layoutReferenceSourceSignature, referenceSpaceContext } from '~/utils/layoutReference'
import { resolveReferenceMarkOverlaps } from '~/utils/layoutReferencePostProcess'
import { furnitureById } from '~/utils/manualFurniture'
import { zoneMeasurements } from '~/utils/spatial/review'
import type { LayoutReferenceTask } from '~/stores/layoutReference'

const props = defineProps<{ readOnly?: boolean }>()
const api = useOfficeApi()
const store = useOfficeStore()
const isReadOnly = computed(() => !!props.readOnly || !store.canEditCurrentFloor)
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const preferences = reactive(defaultLayoutPreferences())
const notifications = useNotify()
const notificationScope = 'mixed-layout'
function report(message: string, type: 'success' | 'error') {
  notifications.notify({ message, type, scopeId: notificationScope })
}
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
const liveTimerOrigin = ref<number | null>(null)
const liveElapsedMs = ref(0)
let liveTimerId: ReturnType<typeof setInterval> | null = null
const liveElapsedText = computed(() => `${(liveElapsedMs.value / 1000).toFixed(1)} 秒`)

function startLiveTimer(origin = Date.now()) {
  if (liveTimerId !== null) clearInterval(liveTimerId)
  liveTimerOrigin.value = origin
  liveElapsedMs.value = Math.max(0, Date.now() - origin)
  liveTimerId = setInterval(() => {
    if (liveTimerOrigin.value == null) return
    liveElapsedMs.value = Math.max(0, Date.now() - liveTimerOrigin.value)
  }, 100)
}

function stopLiveTimer() {
  if (liveTimerId !== null) {
    clearInterval(liveTimerId)
    liveTimerId = null
  }
  liveTimerOrigin.value = null
}
const REFERENCE_MODEL_STORAGE_KEY = 'rsdp-office-layout-reference-model'
const referenceModels = ref<string[]>([])
const referenceModelsSource = ref('')
const selectedReferenceModel = ref('')
const referenceModelsLoading = ref(false)
const referenceModelsError = ref('')
let disposed = false

function readSavedReferenceModel() {
  if (typeof localStorage === 'undefined') return ''
  try { return localStorage.getItem(REFERENCE_MODEL_STORAGE_KEY) || '' } catch { return '' }
}

watch(selectedReferenceModel, (value) => {
  if (typeof localStorage === 'undefined' || !value) return
  try { localStorage.setItem(REFERENCE_MODEL_STORAGE_KEY, value) } catch { /* ignore storage errors */ }
})

async function loadReferenceModels() {
  if (referenceModelsLoading.value || !store.workspaceId || isReadOnly.value) return
  referenceModelsLoading.value = true
  referenceModelsError.value = ''
  try {
    const res = await api.listLayoutReferenceModels()
    if (disposed) return
    referenceModels.value = res.models || []
    referenceModelsSource.value = res.source || ''
    const saved = selectedReferenceModel.value || readSavedReferenceModel()
    if (saved && referenceModels.value.includes(saved)) {
      selectedReferenceModel.value = saved
    } else if (res.defaultModel && referenceModels.value.includes(res.defaultModel)) {
      selectedReferenceModel.value = res.defaultModel
    } else {
      selectedReferenceModel.value = referenceModels.value[0] || res.defaultModel || ''
    }
  } catch (error) {
    if (!disposed) {
      referenceModelsError.value = error instanceof Error ? error.message : '加载模型列表失败'
    }
  } finally {
    if (!disposed) referenceModelsLoading.value = false
  }
}

onMounted(() => { void loadReferenceModels() })
watch(() => store.workspaceId, () => { void loadReferenceModels() })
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
watch([referenceBusy, () => referenceTask.value?.startedAt], ([busy, startedAt]) => {
  if (busy) {
    if (liveTimerOrigin.value == null || (startedAt != null && !referencePreparing.value)) {
      startLiveTimer(startedAt ?? liveTimerOrigin.value ?? Date.now())
    }
  } else {
    stopLiveTimer()
  }
}, { immediate: true })
const referenceEntryProblem = computed(() => {
  const room = zone.value, currentPlan = plan.value
  if (!room || store.canvasMode !== 'design') return '请先进入要摆位的房间'
  const blocker = store.zoneEntryBlocker(room.id)
  if (blocker) return blocker
  if (store.workspaceId !== api.projectId) return '正在切换楼层，请稍后重试'
  if (!currentPlan || !(currentPlan.previewUrl || currentPlan.referenceImageUrl || currentPlan.imageUrl)) return '当前房间没有可用的上传底图'
  if (!(currentPlan.previewBounds || currentPlan.drawingBounds)) return '底图缺少可用于裁图的坐标范围'
  if (!room.mmPerSourceUnit || !Number.isFinite(room.mmPerSourceUnit) || room.mmPerSourceUnit <= 0) return '请先校准当前房间的底图比例'
  return null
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
let cachedReferenceCrop: { sourceSignature: string; upload: Blob; crop: LayoutReference['crop'] } | null = null
let prefetchTimerId: ReturnType<typeof setTimeout> | null = null
let prefetchIdleId: number | null = null
function cancelSourcePrefetch() {
  if (prefetchTimerId !== null) {
    clearTimeout(prefetchTimerId)
    prefetchTimerId = null
  }
  if (prefetchIdleId !== null && typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(prefetchIdleId)
    prefetchIdleId = null
  }
}
watch([() => zone.value?.id, () => plan.value?.analysisId, () => plan.value?.analysisRevision, isReadOnly, referenceEntryProblem], () => {
  cancelSourcePrefetch()
  const currentPlan = plan.value
  if (disposed || isReadOnly.value || referenceEntryProblem.value || !currentPlan?.analysisId) return
  const analysisId = currentPlan.analysisId
  const revision = currentPlan.analysisRevision || 1
  const run = () => {
    prefetchTimerId = null
    prefetchIdleId = null
    if (disposed) return
    void api.layoutReferenceSource(analysisId, revision).catch(() => {})
  }
  if (typeof requestIdleCallback === 'function') prefetchIdleId = requestIdleCallback(run, { timeout: 1500 })
  else prefetchTimerId = setTimeout(run, 300)
}, { immediate: true })
onUnmounted(() => {
  disposed = true
  cancelSourcePrefetch()
  stopLiveTimer()
  notifications.dismissScope(notificationScope)
  syncReferenceDraft()
  referenceEditing.value = null
  activeReferenceTaskKey.value = ''
})
function requestReference() {
  if (isReadOnly.value) return
  const room = zone.value
  if (!room || referenceEntryProblem.value || referenceBusy.value || referenceEditing.value) return
  notifications.dismissScope(notificationScope)
  referenceStatus.value = ''
  referenceProblem.value = ''
  referenceClearOffered.value = false
  clearConfirmation.value = null
  const existing = referenceTask.value
  if (existing?.status === 'done') {
    openReferenceTask(existing, referenceTaskKey.value)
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
  if (!room || !currentPlan || referenceEntryProblem.value) return null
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
  return !disposed && !referenceEntryProblem.value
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
  if (referenceBusy.value) return
  if (!room || !currentPlan || !context || !referenceContextCurrent(context)) {
    referenceProblem.value = referenceEntryProblem.value || '当前房间或底图已变化，请重新发起识别'
    return
  }
  if (!referenceLayoutCurrent(context, !!confirmedClear)) {
    referenceProblem.value = '当前画布排版已变化，请重新确认后识别'
    return
  }
  const clickStartedAt = Date.now()
  startLiveTimer(clickStartedAt)
  referencePreparation.value = context
  referenceClearOffered.value = false
  referenceStatus.value = '正在读取当前空间底图…'
  referenceProblem.value = ''
  try {
    let upload: Blob
    let crop: LayoutReference['crop']
    if (cachedReferenceCrop && cachedReferenceCrop.sourceSignature === context.sourceSignature) {
      upload = cachedReferenceCrop.upload
      crop = cachedReferenceCrop.crop
      console.info('[layout-reference] 复用已裁切底图缓存')
    } else {
      const fetchStartedAt = Date.now()
      const original = await api.layoutReferenceSource(context.analysisId, context.revision)
      const fetchMs = Math.max(0, Date.now() - fetchStartedAt)
      if (referencePreparation.value !== context || !referenceContextCurrent(context)) return
      referenceStatus.value = '正在裁切当前空间轮廓…'
      const cropStartedAt = Date.now()
      const cropped = await createLayoutReferenceCrop(currentPlan, room, original)
      const cropMs = Math.max(0, Date.now() - cropStartedAt)
      upload = cropped.upload
      crop = cropped.crop
      cachedReferenceCrop = { sourceSignature: context.sourceSignature, upload, crop }
      console.info('[layout-reference] 准备阶段耗时', { fetchMs, cropMs, bytes: upload.size, mime: upload.type })
    }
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
    const recognition = referenceTasks.runRecognition({
      zoneId: context.zoneId,
      analysisId: context.analysisId,
      revision: context.revision,
      upload,
      editing: { zoneId: context.zoneId, crop, marks: [], selected: null, placement: null },
      sourceSignature: context.sourceSignature,
      layoutSignature,
      isValid: mark => !!REFERENCE_TEMPLATES[mark.categoryId]?.includes(mark.templateId)
        && furnitureById.has(mark.templateId)
        && isLayoutReferenceMarkInsideZone(mark, crop, room),
      postProcess: marks => resolveReferenceMarkOverlaps(marks, crop, room),
      hints,
      spaceContext,
      model: selectedReferenceModel.value || undefined,
      startedAt: clickStartedAt,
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
  syncReferenceDraft(draft)
  if (!record.consumed) referenceTasks.consume(key)
}

function confirmReferenceSelection() {
  const mark = selectedReferenceMark.value
  if (mark?.confidence !== 'low') return
  mark.confidence = 'manual'
  referenceProblem.value = ''
}

function confirmAllPendingReference() {
  if (!referenceEditing.value) return
  let changed = false
  for (const mark of referenceEditing.value.marks) {
    if (mark.confidence === 'low') {
      mark.confidence = 'manual'
      changed = true
    }
  }
  if (changed) referenceProblem.value = ''
}

function rotateSelectedReference(angleDeg = 90) {
  if (!referenceEditing.value || !selectedReferenceMark.value) return
  rotateReferenceSelection(referenceEditing.value, angleDeg)
  referenceProblem.value = ''
}

function mirrorSelectedReference() {
  if (!referenceEditing.value || !selectedReferenceMark.value) return
  mirrorReferenceSelection(referenceEditing.value)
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
  const snapshot = referenceLayoutSnapshot(room, items, [], value)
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
  referenceStatus.value = ''
  referenceProblem.value = ''
  referenceClearOffered.value = false
  clearConfirmation.value = null
  report(`已应用当前方案，共 ${snapshot.furniture.length} 件参考家具`, 'success')
}

function applicationPreferences(room: ZoneObject, appliedSpacing: OfficeLayoutSpacing) {
  const currentPreferences = { ...preferences }
  delete currentPreferences.scoreMode
  return {
    ...currentPreferences,
    targetSeats: 0,
    fixedQuantity: 0,
    mixed: { spacing: { ...appliedSpacing } },
    channels: JSON.parse(JSON.stringify(room.layoutPreferences?.channels || [])),
  }
}
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" data-testid="mixed-auto-layout-panel">
    <div class="min-h-0 flex-1 overflow-y-auto px-3 py-3">
      <div class="border-b border-line pb-2.5">
        <h3 class="text-[12px] font-semibold text-accent-ink">方案二：根据参考图布局</h3>
      </div>
      <div class="space-y-2 py-2.5 text-[11px]">
        <div v-if="!isReadOnly">
          <div class="mb-2 space-y-1">
            <div class="flex items-center justify-between gap-2 text-[10px] text-muted">
              <label for="layout-reference-model-select">识别模型<span v-if="referenceModels.length" class="ml-1">({{ referenceModels.length }})</span></label>
              <button type="button" class="underline decoration-dotted hover:text-accent-ink disabled:opacity-50" :disabled="referenceModelsLoading || referenceBusy" @click="loadReferenceModels">{{ referenceModelsLoading ? '检测中…' : '刷新' }}</button>
            </div>
            <select
              id="layout-reference-model-select"
              v-model="selectedReferenceModel"
              data-testid="reference-model-select"
              class="w-full rounded-none border border-line bg-white px-2 py-1 text-[11px] text-[#403a33] disabled:opacity-50"
              :disabled="referenceBusy || referenceModelsLoading || !referenceModels.length"
            >
              <option v-if="!referenceModels.length" value="">{{ referenceModelsLoading ? '正在检测可用模型…' : '默认模型' }}</option>
              <option v-for="modelId in referenceModels" :key="modelId" :value="modelId">{{ modelId }}</option>
            </select>
            <p v-if="referenceModelsError" class="text-[10px] text-[#a65e4c]">{{ referenceModelsError }}</p>
          </div>
          <button type="button" data-testid="mixed-layout-reference" class="w-full border border-accent bg-accent px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-accent-ink disabled:opacity-50" :disabled="!!referenceEntryProblem || referenceBusy || !!referenceEditing" @click="requestReference">{{ referenceEditing ? '参考草稿待应用' : referencePreparing ? `正在准备底图… (${liveElapsedText})` : referenceRunning ? `正在识别… (${liveElapsedText})` : '参考原图摆位' }}</button>
          <button v-if="referenceBusy" type="button" data-testid="reference-cancel-recognize" class="mt-1 w-full border border-accent px-2 py-1 text-[11px] text-accent-ink hover:bg-accent-tint" @click="cancelRecognition">取消识别</button>
          <p v-if="referenceEntryProblem" class="mt-1 text-[10px] text-muted" role="status">{{ referenceEntryProblem }}</p>
          <p v-if="referenceStatus && !referenceBusy" class="mt-1 text-[10px] text-muted" role="status" data-testid="reference-recognition-status">{{ referenceStatus }}</p>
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
            <div class="flex items-center justify-between gap-2">
              <p class="font-semibold text-accent-ink">参考草稿 · 未应用</p>
              <button
                v-if="pendingReferenceCount > 0"
                type="button"
                data-testid="reference-confirm-all"
                class="shrink-0 border border-accent bg-white px-1.5 py-0.5 text-[10px] font-medium text-accent-ink hover:bg-accent-tint"
                @click="confirmAllPendingReference"
              >一键确认全部 ({{ pendingReferenceCount }})</button>
            </div>
            <p class="mt-0.5 text-[10px] text-muted">共 {{ referenceEditing.marks.length }} 件 · <span data-testid="reference-pending-count">{{ pendingReferenceCount }}</span> 件待确认</p>
            <p class="mt-1 text-[10px] leading-relaxed text-muted">在画布上拖动家具调整位置；低可信项需逐项确认或删除，确认无冲突后再应用。</p>
          </div>
          <div v-if="selectedReferenceMark" class="border-t border-line pt-1.5">
            <p data-testid="reference-draft-mark" class="bg-white px-1 py-1 text-left text-[11px] font-medium text-accent-ink">
              {{ referenceLabel(selectedReferenceMark.templateId) }} · {{ selectedReferenceMark.confidence === 'manual' ? '人工确认' : selectedReferenceMark.confidence === 'low' ? '低可信，待确认' : '识别估计' }} · {{ Math.round(selectedReferenceMark.rotation) }}°
            </p>
            <div class="mt-1 flex flex-wrap gap-1 text-[10px]">
              <button v-if="selectedReferenceMark.confidence === 'low'" type="button" data-testid="reference-confirm-selection" class="flex-1 border border-accent bg-white px-1.5 py-1 text-accent-ink" @click="confirmReferenceSelection">确认</button>
              <button type="button" data-testid="reference-rotate-minus-15" class="border border-line bg-white px-1.5 py-1" @click="rotateSelectedReference(-15)">-15°</button>
              <button type="button" data-testid="reference-rotate-plus-15" class="border border-line bg-white px-1.5 py-1" @click="rotateSelectedReference(15)">+15°</button>
              <button type="button" data-testid="reference-mirror-selection" class="border border-line bg-white px-1.5 py-1" @click="mirrorSelectedReference">镜像</button>
              <button type="button" data-testid="reference-rotate-selection" class="flex-1 border border-line bg-white px-1.5 py-1" @click="rotateSelectedReference(90)">旋转 90°</button>
              <button type="button" data-testid="reference-delete-selection" class="flex-1 border border-line bg-white px-1.5 py-1 text-[#a65e4c]" @click="deleteSelectedReference">删除</button>
            </div>
          </div>
          <p v-else-if="referenceEditing.marks.length" class="border-t border-line pt-1.5 text-[10px] text-muted">点击画布上的家具查看或调整。</p>
          <p v-else class="text-[10px] text-muted">草稿中已没有家具，可取消草稿后重新识别。</p>
        </div>
      </div>
    </div>
    <div v-if="!isReadOnly && referenceEditing" class="flex-none space-y-1.5 border-t border-line bg-white p-3">
      <button type="button" data-testid="reference-apply" class="w-full bg-accent px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50" :disabled="referenceBusy || !referenceEditing.crop || !referenceEditing.marks.length" @click="applyReferenceDraft">应用当前方案</button>
      <button type="button" data-testid="reference-cancel-draft" class="w-full border border-line px-3 py-2 text-xs text-muted" @click="cancelReferenceDraft">取消草稿</button>
    </div>
  </section>
</template>
