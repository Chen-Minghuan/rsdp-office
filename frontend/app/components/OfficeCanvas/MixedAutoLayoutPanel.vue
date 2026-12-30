<script setup lang="ts">
import type { LayoutPreview, LayoutProposal, LayoutReference, LayoutReferenceEditing } from '~/types/layoutPlanning'
import type { ZoneObject } from '~/types/office'
import { OFFICE_LAYOUT_SPACING } from '~/utils/officeAutoLayout'
import { confirmedLayoutProblem, defaultLayoutPreferences } from '~/utils/layoutPlanning'
import { mixedPlacementProblem, planMixedLayout, referenceLayoutSnapshot, referenceLegendHints, rotateReferenceSelection, mirrorReferenceSelection, deleteReferenceSelection, REFERENCE_TEMPLATES, MIXED_LAYOUT_CATEGORIES, MIXED_CATEGORY_IDS } from '~/utils/mixedLayout'
import { AREA_PER_SEAT_HINT_M2, zoneNetAreaMm2 } from '~/utils/layoutWarnings'
import { createLayoutReferenceCrop, cloneReferenceEditing, furnitureLayoutSignature, isLayoutReferenceMarkInsideZone, layoutReferenceSourceSignature, referenceSpaceContext } from '~/utils/layoutReference'
import { resolveReferenceMarkOverlaps } from '~/utils/layoutReferencePostProcess'
import { furnitureById } from '~/utils/manualFurniture'
import { zoneMeasurements } from '~/utils/spatial/review'
import type { LayoutReferenceTask } from '~/stores/layoutReference'

const props = defineProps<{ categoryIds: string[]; currentPreview?: LayoutPreview | null; readOnly?: boolean }>()
const emit = defineEmits<{ preview: [value: LayoutPreview | null] }>()
const api = useOfficeApi()
const store = useOfficeStore()
const guard = useRecognitionGuard()
const isReadOnly = computed(() => !!props.readOnly || !store.canEditCurrentFloor)
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const preferences = reactive(defaultLayoutPreferences())
const notifications = useNotify()
const notificationScope = 'mixed-layout'
function report(message: string, type: 'success' | 'error') {
  notifications.notify({ message, type, scopeId: notificationScope })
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
  emit('preview', null)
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
    const hints = referenceLegendHints(props.categoryIds)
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
  report(`已应用当前方案，共 ${snapshot.furniture.length} 件参考家具`, 'success')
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
  if (isReadOnly.value) return
  if (!zone.value || !activeProposal.value || activeProposal.value.problem || !previewReady.value) return
  const zoneId = zone.value.id
  const proposal = activeProposal.value
  if (!await guard.gateFurnitureEdit(zoneId) || zone.value?.id !== zoneId || activeProposal.value !== proposal || !previewReady.value) return
  const savedPreferences = applicationPreferences(zone.value, activeCandidate.value?.spacing || OFFICE_LAYOUT_SPACING)
  const snapshot = withPreviewPositions(activeProposal.value)
  if (!snapshot || !store.applyLayoutProposal(zoneId, snapshot, savedPreferences)) {
    report('预览已过期或存在越界、重叠、约束冲突，请重新生成或调整', 'error')
    return
  }
  report(`已生成 ${snapshot.furniture.length} 件家具的组合布局，可在产品选型中继续调整`, 'success')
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
        <div v-if="!isReadOnly" class="border-t border-line pt-2">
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
          <p v-if="referenceStatus" class="mt-1 text-[10px] text-muted" role="status" data-testid="reference-recognition-status">{{ referenceStatus }}<span v-if="referenceBusy" class="ml-1 tabular-nums" data-testid="reference-live-timer">已用时 {{ liveElapsedText }}</span></p>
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
          <div v-for="(mark, index) in referenceEditing.marks" :key="index" class="border-t border-line pt-1.5">
            <button type="button" data-testid="reference-draft-mark" class="w-full px-1 py-1 text-left text-[11px] font-medium" :class="referenceEditing.selected === index ? 'bg-white text-accent-ink' : 'text-muted'" :aria-pressed="referenceEditing.selected === index" @click="referenceEditing.selected = index; referenceEditing.placement = null">
              {{ referenceLabel(mark.templateId) }} · {{ mark.confidence === 'manual' ? '人工确认' : mark.confidence === 'low' ? '低可信，待确认' : '识别估计' }} · {{ Math.round(mark.rotation) }}°
            </button>
            <div v-if="referenceEditing.selected === index" class="mt-1 flex flex-wrap gap-1 text-[10px]">
              <button v-if="mark.confidence === 'low'" type="button" data-testid="reference-confirm-selection" class="flex-1 border border-accent bg-white px-1.5 py-1 text-accent-ink" @click="confirmReferenceSelection">确认</button>
              <button type="button" data-testid="reference-rotate-minus-15" class="border border-line bg-white px-1.5 py-1" @click="rotateSelectedReference(-15)">-15°</button>
              <button type="button" data-testid="reference-rotate-plus-15" class="border border-line bg-white px-1.5 py-1" @click="rotateSelectedReference(15)">+15°</button>
              <button type="button" data-testid="reference-mirror-selection" class="border border-line bg-white px-1.5 py-1" @click="mirrorSelectedReference">镜像</button>
              <button type="button" data-testid="reference-rotate-selection" class="flex-1 border border-line bg-white px-1.5 py-1" @click="rotateSelectedReference(90)">旋转 90°</button>
              <button type="button" data-testid="reference-delete-selection" class="flex-1 border border-line bg-white px-1.5 py-1 text-[#a65e4c]" @click="deleteSelectedReference">删除</button>
            </div>
          </div>
          <p v-if="!referenceEditing.marks.length" class="text-[10px] text-muted">草稿中已没有家具，可取消草稿后重新识别。</p>
        </div>
      </div>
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
    <div v-if="!isReadOnly" class="flex-none space-y-1.5 border-t border-line bg-white p-3">
      <template v-if="referenceEditing">
        <button type="button" data-testid="reference-apply" class="w-full bg-accent px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50" :disabled="referenceBusy || !referenceEditing.crop || !referenceEditing.marks.length" @click="applyReferenceDraft">应用当前方案</button>
        <button type="button" data-testid="reference-cancel-draft" class="w-full border border-line px-3 py-2 text-xs text-muted" @click="cancelReferenceDraft">取消草稿</button>
      </template>
      <template v-else>
        <button v-if="!previewReady" data-testid="mixed-layout-generate" class="w-full rounded-none border border-dashed border-[#8bc66b] bg-[#e9f8df] px-3 py-2.5 text-xs font-semibold text-[#38682d] disabled:cursor-not-allowed disabled:opacity-50" :disabled="!categoryIds.length" @click="generate">生成组合预览</button>
        <button v-else data-testid="mixed-layout-apply" class="w-full rounded-none border border-dashed border-[#8bc66b] bg-[#e9f8df] px-3 py-2.5 text-xs font-semibold text-[#38682d] disabled:cursor-not-allowed disabled:opacity-50" :disabled="!activeCandidate || !!activeProposal?.problem || !!liveProblem" @click="apply">{{ currentPreview?.manuallyAdjusted ? '应用当前预览（含手动调整）' : '应用所选组合' }}</button>
      </template>
    </div>
  </section>
</template>
