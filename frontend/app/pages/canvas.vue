<script setup lang="ts">
import type { FloorPlanAnalysisResponse } from '~/types/floorPlan'
import type { LayoutPreview, LayoutReferenceEditing, LayoutReferenceMark } from '~/types/layoutPlanning'
import type { FurnitureObject } from '~/types/office'
import type { OfficeModuleTemplate } from '~/types/officeModule'
import type { ProductBundle, SchemeFurnitureTarget, SchemeSlot } from '~/types/productScheme'
import { drawingMatchesPlan, drawingNotYetRecognized, recognitionRunning } from '~/utils/drawingContext'
import { drawingFileKind } from '~/utils/drawingUpload'
import { loadFloorFile } from '~/utils/floorFileStorage'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'
import { furnitureById } from '~/utils/manualFurniture'
import { catalogSelectionQuery, catalogSelectionSlots, slotItemBadge } from '~/utils/catalogSelection'
import { isMeetingAutoLayoutPrimary } from '~/utils/autoLayoutPrimary'
import { referenceFurniture } from '~/utils/mixedLayout'
import { nextSchemeSlot, schemeStateSlots } from '~/utils/schemeSlots'
import { clearRecognitionTask, readRecognitionTask, recognitionTaskStorageKey } from '~/utils/recognitionTask'
import { OVERWRITE_CONFLICT_MESSAGE, verifyFloorOverwriteBaseline } from '~/composables/useFloorDrawingUpload'
const store = useOfficeStore()
const workspace = useWorkspaceStore()
const route = useRoute()
const router = useRouter()

const tool = ref('select')
const temporaryPanning = ref(false)
const boardDragging = ref(false)
const selectedId = ref<string | null>(null)
const selectedFurnitureIds = ref<string[]>([])
const annotationLocked = computed({
  get: () => !!store.designZoneId && store.annotationsLockedForZone(store.designZoneId),
  set: locked => { store.annotationLockedZoneId = locked ? store.designZoneId : null },
})
onBeforeUnmount(() => { store.annotationLockedZoneId = null })
const layoutPreview = ref<LayoutPreview | null>(null)
const roomLayoutPasteActive = computed(() => !!layoutPreview.value?.roomLayoutPaste)
const roomLayoutPasteBusy = ref(false)
const notifyService = useNotify()
function notifyCanvas(message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info') {
  notifyService.notify({ scopeId: 'canvas-board', message, type })
}
async function confirmRoomLayoutPaste() {
  const preview = layoutPreview.value
  if (!preview?.roomLayoutPaste || roomLayoutPasteBusy.value || store.canvasCartBusy) return
  roomLayoutPasteBusy.value = true
  try {
    const result = await store.pasteRoomLayout(preview.zoneId, preview.furniture)
    if (result.ok && layoutPreview.value?.roomLayoutPaste && layoutPreview.value.zoneId === preview.zoneId) layoutPreview.value = null
    else if (!result.ok) notifyService.dismissScope('canvas-cart')
    notifyCanvas(result.message, result.ok ? 'success' : 'error')
  } finally {
    roomLayoutPasteBusy.value = false
  }
}
function cancelRoomLayoutPaste() {
  if (roomLayoutPasteBusy.value) return
  layoutPreview.value = null
  store.cancelRoomLayoutPaste()
  notifyCanvas('已取消本次粘贴，房间家具和选品未改变')
}
function onLayoutPreview(preview: LayoutPreview | null) {
  if (!roomLayoutPasteActive.value) layoutPreview.value = preview
}
const designZoneLocked = computed(() => !!store.zones.find(zone => zone.id === store.designZoneId)?.locked)
function unlockDesignZone() {
  if (!store.designZoneId) return
  const problem = store.setZoneLocked(store.designZoneId, false)
  notifyCanvas(problem || '已解锁，可继续编辑；本次操作可撤销', problem ? 'warning' : 'success')
}
const referenceEditing = ref<LayoutReferenceEditing | null>(null)
const showRenderPreview = ref(false)
const showWhiteModel = ref(false)
const showSizeDialog = ref(false)
const sizeDialogItemId = ref<string | null>(null)
const sizeDialogReferenceMark = shallowRef<LayoutReferenceMark | null>(null)
const sizeDialogReferenceIndex = computed(() => {
  const mark = sizeDialogReferenceMark.value
  if (!mark || !referenceEditing.value) return null
  const index = referenceEditing.value.marks.indexOf(mark)
  return index >= 0 ? index : null
})
const sizeDialogItemIds = ref<string[]>([])
const sizeDialogAnchor = ref<HTMLElement | null>(null)
const sizeRotationPreview = ref<{ id: string; angle: number } | null>(null)
const sizeDialogItem = computed<FurnitureObject | null>(() => {
  const index = sizeDialogReferenceIndex.value
  if (sizeDialogReferenceMark.value) {
    const state = referenceEditing.value
    return state?.crop && index !== null ? referenceFurniture(sizeDialogReferenceMark.value, state.crop, state.zoneId, `reference-${index}`) : null
  }
  return store.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === sizeDialogItemId.value) || null
})
const showBulkReplace = ref(false)
const bulkReplaceItem = ref<FurnitureObject | null>(null)
const bulkReplaceItemIds = ref<string[]>([])
const selectedRenderId = ref<string>()
/** 概念预览与正式方案共用弹窗，模式由入口决定，不跟随页面身份。 */
const renderFormal = ref(false)
function openRenderPreview(previewId?: string, formal = false) {
  renderFormal.value = formal
  selectedRenderId.value = previewId
  showRenderPreview.value = true
}
const sizeMessage = ref('')
let sizeMessageTimer: ReturnType<typeof setTimeout> | undefined
/** 改尺寸成功但含复核提示时不关静默丢弃，短暂展示在上方。 */
function onSizeApplied(message: string) {
  sizeMessage.value = message
  if (sizeMessageTimer) clearTimeout(sizeMessageTimer)
  sizeMessageTimer = setTimeout(() => { sizeMessage.value = '' }, 4000)
}

function clearSizeDialogSelection(ids: string[]) {
  const removed = new Set(ids)
  if (selectedId.value && removed.has(selectedId.value)) selectedId.value = null
  selectedFurnitureIds.value = selectedFurnitureIds.value.filter(id => !removed.has(id))
  sizeDialogItemId.value = null
  sizeDialogReferenceMark.value = null
  sizeDialogItemIds.value = []
  sizeDialogAnchor.value = null
  sizeRotationPreview.value = null
  showSizeDialog.value = false
}

function onSizeDeleted(ids: string[]) {
  const wasReference = !!sizeDialogReferenceMark.value
  clearSizeDialogSelection(ids)
  onSizeApplied(wasReference ? '已删除草稿家具，尚未应用' : '已删除模块，可点击工具栏撤销恢复')
}

function onSizeDismissed(ids: string[]) {
  clearSizeDialogSelection(ids)
}

const sizeDialogGroupTemplate = computed(() => {
  const item = sizeDialogItem.value
  if (sizeDialogReferenceMark.value || !item || !isMeetingAutoLayoutPrimary(item, store.zones)) return null
  const templateId = item.furnitureTemplateId || item.moduleSnapshot?.glyphTemplateId
  return templateId ? furnitureById.get(templateId) || null : null
})

function openSizeDialog(item: FurnitureObject, ids: string[], anchor?: HTMLElement) {
  if (canvasReadOnly.value) return
  if (designZoneLocked.value) { notifyCanvas('已锁定，请先解锁后再调整家具', 'warning'); return }
  sizeDialogItemId.value = item.id
  sizeDialogReferenceMark.value = null
  sizeDialogItemIds.value = ids
  sizeDialogAnchor.value = anchor || null
  sizeRotationPreview.value = null
  showSizeDialog.value = true
}

function openReferenceSizeDialog(index: number, anchor?: HTMLElement) {
  const state = referenceEditing.value, mark = state?.marks[index]
  if (!state?.crop || !mark) return
  const item = referenceFurniture(mark, state.crop, state.zoneId, `reference-${index}`)
  if (!item) return
  sizeDialogItemId.value = null
  sizeDialogReferenceMark.value = mark
  sizeDialogItemIds.value = [item.id]
  sizeDialogAnchor.value = anchor || null
  sizeRotationPreview.value = null
  showSizeDialog.value = true
}

watch(sizeDialogItem, item => {
  if (showSizeDialog.value && !item) {
    showSizeDialog.value = false
    sizeRotationPreview.value = null
  }
})
watch([() => store.workspaceId, () => store.designZoneId, () => store.schemeToken], () => {
  if (showSizeDialog.value) clearSizeDialogSelection(sizeDialogItemIds.value)
})

function openMeetingGroupLayout() {
  const item = sizeDialogItem.value
  const template = sizeDialogGroupTemplate.value
  if (!item || !template) return
  showSizeDialog.value = false
  sizeRotationPreview.value = null
  workflowRef.value?.selectModule(template, [Math.round(item.w), Math.round(item.h)])
}
function openBulkReplace(item: FurnitureObject, ids: string[]) {
  if (canvasReadOnly.value) return
  if (designZoneLocked.value) { notifyCanvas('已锁定，请先解锁后再替换商品', 'warning'); return }
  bulkReplaceItem.value = item
  bulkReplaceItemIds.value = ids
  showBulkReplace.value = true
}
function onEditFurniture(id: string, fromGroup: boolean) {
  if (isProductScheme.value && schemeStep.value === 'select') {
    selectedId.value = id
    selectedFurnitureIds.value = [id]
    return
  }
  if (canvasReadOnly.value) return
  if (designZoneLocked.value) { notifyCanvas('已锁定，请先解锁后再编辑家具', 'warning'); return }
  workflowRef.value?.openFurniture(id, fromGroup)
}
const canvasReadOnly = computed(() => !!workspace.currentProject?.auditView)
const isProductScheme = computed(() => route.query.view === 'products' && store.canvasMode === 'design')
const schemeLayoutReady = computed(() => !!store.designZoneId && store.layoutConfirmedForZone(store.designZoneId))
const schemeTarget = computed<SchemeFurnitureTarget | null>(() => {
  const furniture = store.furnitureForZone(store.designZoneId || '')
  const requested = selectedFurnitureIds.value.length ? selectedFurnitureIds.value : selectedId.value ? [selectedId.value] : []
  const items = requested.map(id => furniture.find(item => item.id === id)).filter((item): item is FurnitureObject => !!item)
  if (!items.length) return null
  return {
    ids: items.map(item => item.id),
    waitingIds: items.filter(item => !item.productId && !item.productSelection).map(item => item.id),
    label: items[0]!.label || '未命名家具',
  }
})
const {
  state: schemeState, busy: schemeBusy, error: schemeError, message: schemeMessage, source: schemeSource, step: schemeStep, favoriteSection,
  sourceError, bundles, bundleId, clipboard, room: schemeRoom, selectedCount,
  canEdit: canEditScheme, canApply, canClear, currentConfirmation, renders, refreshRenders, refreshBundles, change: changeScheme, copy: copyScheme,
  applicationDialog, applicationBusy, applyingRspuId, productMatch, applyProduct, changeProductMatchVariant, cancelProductMatch, confirmProductMatch,
  closeApplicationDialog, applyBundle, applyPreviewedProducts,
} = useProductScheme(isProductScheme, schemeTarget)
const canApplySingle = computed(() => canEditScheme.value && !designZoneLocked.value && !roomLayoutPasteActive.value && schemeLayoutReady.value && (!!schemeTarget.value || canApply.value))
watch(showRenderPreview, open => { if (!open && isProductScheme.value) void refreshRenders() })
const renderStyles = ['现代简约', '暖木自然', '深色商务']
const renderStyle = ref(renderStyles[0])
const renderFiles = useRenderPreviewApi()
/** 画布单选家具所在槽位：提供「单独选品（仅此把）」入口，不影响同组其他家具。 */
const inspectedSlot = computed(() => {
  if (!isProductScheme.value || !selectedId.value || !store.designZoneId) return null
  return catalogSelectionSlots(store.furnitureForZone(store.designZoneId))
    .find(slot => slot.items.some(item => item.id === selectedId.value)) || null
})
const inspectedBadge = computed(() => inspectedSlot.value && selectedId.value ? slotItemBadge(inspectedSlot.value, selectedId.value) : '')
const singleSelectionReady = computed(() => !!store.designZoneId && store.layoutConfirmedForZone(store.designZoneId))
function goToSingleSelection() {
  const slot = inspectedSlot.value
  if (!slot || !store.designZoneId || !selectedId.value || !singleSelectionReady.value) return
  router.push({ path: '/products', query: catalogSelectionQuery(slot, {
    floorId: workspace.currentFloorId || store.workspaceId,
    zoneId: store.designZoneId,
    targetIds: [selectedId.value],
  }) })
}
const proposalRoute = computed(() => ({ path: '/proposal', query: { floorId: workspace.currentFloorId } }))
// 方案槽按需创建：后端 State.slots 返回已创建的 Plan A/B/C，最多三种
const createdSlots = computed(() => schemeStateSlots(schemeState.value))
const nextPlanSlot = computed(() => nextSchemeSlot(createdSlots.value))
// 在方案确认页确认使用某个 Plan 后锁定切换，需先取消确认（后端同样拒绝 activate）
const schemeLocked = computed(() => !!schemeState.value?.confirmedSlot)
const schemeActionsUnavailable = computed(() => canvasReadOnly.value || designZoneLocked.value || roomLayoutPasteActive.value || !canEditScheme.value || !store.canEditCurrentFloor
  || schemeBusy.value || applicationBusy.value || !store.apiReady || !schemeRoom.value)
async function switchScheme(targetSlot: SchemeSlot) {
  if (schemeActionsUnavailable.value || !schemeState.value || schemeLocked.value || !await changeScheme('activate', { targetSlot })) return
  layoutPreview.value = null
  referenceEditing.value = null
  selectedId.value = null
  selectedFurnitureIds.value = []
  tool.value = 'select'
}
function clearScheme() {
  if (schemeActionsUnavailable.value || !canClear.value) return
  if (window.confirm('清空当前房间方案中的商品？家具排版将保留。')) void changeScheme('clear-selection')
}
const viewRotation = ref(0)
const showDimensions = ref(true)
const measureLinkActive = ref(false)
const snapEnabled = ref(true)
const showUnderlay = ref(true)
const defaultUnderlayOpacity = 0.15
const underlayOpacity = ref(defaultUnderlayOpacity)
const showOutline = ref(true)
const showOriginal = ref(false)
const floorPlanImageUrl = computed(() => {
  const plan = store.floorPlan
  return sameOriginAssetUrl(plan?.previewUrl || plan?.referenceImageUrl || plan?.imageUrl || '')
})
const boardRef = ref<{
  fitBoard: () => void
  fitAllBoard: () => void
  rotateView: (degrees: number) => void
  zoomBy: (factor: number) => void
  setZoomPercent: (percent: number) => void
  zoomPercent: number
  operationFeedback: { text: string; rotationFailed: boolean; warning: boolean }
  rotateSelection: () => void
  mirrorSelection: (axis: 'x' | 'y') => void
  canRotateSelection: boolean
  canMirrorSelection: boolean
} | null>(null)
const canvasViewportHeight = ref(0)
function onCanvasViewport({ height }: { width: number; height: number }) {
  canvasViewportHeight.value = height
}
const canvasFeedback = computed(() => boardRef.value?.operationFeedback)
const workflowRef = ref<{ openFurniture: (id: string, fromGroup: boolean) => void; openManualLayout: () => void; selectModule: (module: OfficeModuleTemplate, size?: [number, number]) => void } | null>(null)
function pickSchemeSource(source: 'project' | 'favorites' | 'style') {
  if (productMatch.value) cancelProductMatch()
  schemeSource.value = source
}
function selectProductMatchTarget(ids: string[]) {
  selectedFurnitureIds.value = ids
  selectedId.value = ids.length === 1 ? ids[0]! : null
}
function clearProductMatchTarget() {
  selectedFurnitureIds.value = []
  selectedId.value = null
}
function selectSchemeBundle(bundle: ProductBundle | null) {
  if (bundle) bundleId.value = bundle.bundleId
}
watch(bundles, (current, previous) => {
  if (previous.some(bundle => bundle.bundleId === bundleId.value) && !current.some(bundle => bundle.bundleId === bundleId.value)) bundleId.value = ''
})
watch(tool, value => { if (value.startsWith('constraints')) showUnderlay.value = true })
watch(() => !!referenceEditing.value, active => {
  if (active) {
    measureLinkActive.value = false
    tool.value = 'select'
    selectedId.value = null
    selectedFurnitureIds.value = []
    showUnderlay.value = true
    store.cancelFurniturePlacement()
    store.cancelChannelPlacement()
  }
})
watch(tool, value => {
  if (value !== 'pan' && value !== 'select') referenceEditing.value = null
})

const mode = computed<'overview' | 'design'>(() => store.canvasMode)
/** 离开设计画布时重置临时平移和本次画布的图层设置。 */
watch(mode, value => {
  if (value === 'design') return
  temporaryPanning.value = false
  canvasViewportHeight.value = 0
  underlayOpacity.value = defaultUnderlayOpacity
  showOutline.value = true
  showOriginal.value = false
})

// Sync URL query -> store (browser back/forward, direct links)
watch([() => route.query, () => store.initialized, () => workspace.loading], ([q, initialized]) => {
  if (!initialized) return
  const requestedZoneId = typeof q.zoneId === 'string' ? q.zoneId : undefined
  const targetZoneId = requestedZoneId && store.zones.some(zone => zone.id === requestedZoneId)
    ? requestedZoneId
    : store.activeZoneId && store.zones.some(zone => zone.id === store.activeZoneId)
      ? store.activeZoneId
      : store.zones[0]?.id || ''
  const urlMode = q.mode === 'design' && !!targetZoneId && !store.zoneEntryBlocker(targetZoneId) ? 'design' : 'overview'
  const urlZoneId = urlMode === 'design' ? targetZoneId : undefined
  if (urlMode !== store.canvasMode || urlZoneId !== store.designZoneId) {
    if (urlMode === 'design') store.enterDesign(targetZoneId)
    else { store.canvasMode = 'overview'; store.designZoneId = null }
  }
  if (q.mode !== 'design' && requestedZoneId && store.zones.some(zone => zone.id === requestedZoneId)) {
    store.reviewFocusZoneId = requestedZoneId
  }
  // 楼层数据加载途中门禁条件会短暂不满足，等加载结束再决定是否剥离设计入口参数，避免误丢 zoneId
  if (q.mode === 'design' && (!targetZoneId || !!store.zoneEntryBlocker(targetZoneId)) && !workspace.loading) {
    const { mode, zoneId, view, ...query } = q
    router.replace({ path: '/canvas', query })
  }
}, { immediate: true, deep: true })

// Sync store -> URL
watch(() => store.canvasMode, (m, oldM) => {
  if (m === oldM) return
  const query: Record<string, string> = { ...route.query as Record<string, string> }
  if (store.floorPlan?.inputMode === 'manual' && /^(STPL|LSTPL)-/.test(store.floorPlan.analysisId)) delete query.analysisId
  if (m === 'design') {
    query.mode = 'design'
    query.zoneId = store.designZoneId || store.zones[0]?.id || ''
  } else {
    delete query.mode
    if (route.query.mode === 'design') delete query.zoneId
    delete query.view
  }
  router.replace({ path: route.path, query })
})

// 从 URL 加载户型图分析结果
const analysisIdFromQuery = computed(() => route.query.analysisId as string | undefined)
const drawing = computed(() => store.files[0])
const auth = useAuth()
// 识别任务在分析发起后写入 sessionStorage；本地文件缓存落后时仍据此识别当前图纸正在识别。
const recognitionTask = computed(() => {
  const current = drawing.value
  const floorId = workspace.currentFloorId || store.workspaceId
  if (!current || current.mock || !floorId || store.workspaceId !== floorId) return null
  const task = readRecognitionTask(auth.storageScope.value, floorId)
  if (!task) return null
  if (task.drawingId && current.drawingId && task.drawingId !== current.drawingId) return null
  if (task.name !== current.name) return null
  // 同一图纸重新识别时任务标识取代旧分析标识；任务在应用/取消后才清除。
  return task
})
const effectiveDrawing = computed(() => {
  const current = drawing.value
  if (!current) return undefined
  const task = recognitionTask.value
  if (!task || current.analysisId === task.analysisId) return current
  // 同一图纸重新识别进行中：任务分析标识覆盖可能落后或来自远端旧画布的绑定。
  return { ...current, analysisId: task.analysisId, analysisPageNumber: task.pageNumber }
})
const legacyZoneAnalysisId = computed(() => store.zones.find(zone => zone.sourceAnalysisId)?.sourceAnalysisId)
const canvasMatchesDrawing = computed(() => drawingMatchesPlan(effectiveDrawing.value, store.floorPlan)
  || (drawing.value?.mock && !!analysisIdFromQuery.value && analysisIdFromQuery.value === store.floorPlan?.analysisId))
// 仅上传图片未识别时，画布用本地上传原图作底图；已识别/描摹沿用方案底图，未上传则不显示底图。
const localUnderlayUrl = ref('')
let localUnderlayObjectUrl: string | null = null
function revokeLocalUnderlay() {
  if (localUnderlayObjectUrl) URL.revokeObjectURL(localUnderlayObjectUrl)
  localUnderlayObjectUrl = null
  localUnderlayUrl.value = ''
}
const localUnderlayCandidate = computed(() => {
  const file = drawing.value
  if (!import.meta.client || !file || !drawingNotYetRecognized(file) || recognitionTask.value || canvasMatchesDrawing.value) return null
  if (drawingFileKind(file.name) !== 'IMAGE') return null
  const floorId = workspace.currentFloorId || store.workspaceId
  if (!floorId || store.workspaceId !== floorId) return null
  return { name: file.name, drawingId: file.drawingId, floorId, scope: auth.storageScope.value }
})
watch(localUnderlayCandidate, async (candidate, _, onCleanup) => {
  let cancelled = false
  onCleanup(() => { cancelled = true })
  revokeLocalUnderlay()
  if (!candidate) return
  const restored = await loadFloorFile(candidate.name, candidate.scope, candidate.floorId, candidate.drawingId)
  if (cancelled || !restored) return
  const current = localUnderlayCandidate.value
  if (!current || current.name !== candidate.name || current.drawingId !== candidate.drawingId
    || current.floorId !== candidate.floorId || current.scope !== candidate.scope) return
  const url = URL.createObjectURL(restored)
  localUnderlayObjectUrl = url
  localUnderlayUrl.value = url
}, { immediate: true })
onBeforeUnmount(revokeLocalUnderlay)
// 总览重新识别只生成待核对结果；没有显式 analysisId 时，进入画布不得借恢复流程覆盖已有设计。
// 但识别进行中必须停留在识别状态页，不能提前显示旧画布。
const protectedUnappliedDrawing = computed(() => {
  const current = effectiveDrawing.value
  const id = current?.analysisId
  return !!current?.drawingId && !!id && current.appliedAnalysisId !== id
    && !analysisIdFromQuery.value && !canvasMatchesDrawing.value
    && (store.objects.length > 0 || !!store.floorPlan || store.blank)
})
const targetAnalysisId = computed(() => {
  if (store.floorPlan?.inputMode === 'manual' && store.floorPlan.analysisId.startsWith('TRACE-') && canvasMatchesDrawing.value) return undefined
  if (effectiveDrawing.value?.drawingId) {
    if (store.floorPlan?.inputMode === 'manual' && canvasMatchesDrawing.value && !analysisIdFromQuery.value) return undefined
    return effectiveDrawing.value.analysisId
  }
  return analysisIdFromQuery.value || (!canvasMatchesDrawing.value ? (effectiveDrawing.value?.analysisId || legacyZoneAnalysisId.value) : undefined)
})
const entryResult = ref<FloorPlanAnalysisResponse | null>(null)
const entryLoading = ref(false), entryError = ref(''), entryRetry = ref(0)
const requestedFloorId = computed(() => typeof route.query.floorId === 'string' ? route.query.floorId : undefined)
// 地址中的 floorId 必须就是当前已加载的楼层，楼层切换完成前不得渲染画布或误用其他楼层数据。
const entryFloorMismatch = computed(() => !!requestedFloorId.value && (
  workspace.loading || workspace.switching || !store.initialized
  || workspace.currentFloorId !== requestedFloorId.value || store.workspaceId !== requestedFloorId.value
))
const entryDrawingUnrecognizedUpload = computed(() => !!drawing.value && !effectiveDrawing.value?.analysisId)
/** 本地文件缓存缺失识别标识但 sessionStorage 任务仍在时，绑定回当前图纸，供应用/覆盖校验使用。 */
function bindDrawingAnalysisId(id: string) {
  const current = drawing.value
  if (!current || current.analysisId === id) return
  store.$patch({ files: store.files.map(item => item === current ? { ...item, analysisId: id } : item), canvasRevision: store.canvasRevision + 1 })
  store.schedulePersist()
}
const entryBlocked = computed(() => entryLoading.value || !!entryError.value
  || (!entryDrawingUnrecognizedUpload.value && !canvasMatchesDrawing.value && !protectedUnappliedDrawing.value))
watch([
  targetAnalysisId, () => store.initialized, () => drawing.value?.drawingId, () => effectiveDrawing.value?.analysisId,
  protectedUnappliedDrawing, entryRetry,
], ([id, initialized], _, onCleanup) => {
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => { cancelled = true; clearTimeout(timer) })
  entryResult.value = null
  entryError.value = ''
  entryLoading.value = false
  if (!initialized || !id || store.floorPlan?.analysisId === id && canvasMatchesDrawing.value) return
  const protectedOnly = protectedUnappliedDrawing.value
  entryLoading.value = true
  async function load() {
    try {
      const snapshot = await useFloorPlanApi().getFloorPlan(id!)
      if (cancelled || targetAnalysisId.value !== id) return
      if (snapshot.analysisId !== id) throw new Error('识别结果与当前图纸任务不一致，请重新识别')
      if (snapshot.projectId && snapshot.projectId !== store.workspaceId) throw new Error('识别结果不属于当前楼层，请返回对应楼层查看')
      if (drawing.value && !drawing.value.drawingId && !drawing.value.mock && snapshot.sourceName !== drawing.value.name) {
        throw new Error('当前识别结果不属于 ' + drawing.value.name + '，请返回项目总览重新识别当前图纸')
      }
      entryResult.value = snapshot
      if (snapshot.status === 'failed') {
        if (protectedOnly) {
          // 保留失败任务与覆盖意图，刷新或返回总览后仍可恢复。
          entryError.value = snapshot.errorMessage || '当前图纸识别失败，请返回项目总览重新识别'
          entryLoading.value = false
          return
        }
        throw new Error(snapshot.errorMessage || '当前图纸识别失败，请返回项目总览重新识别')
      }
      if (recognitionRunning(snapshot)) { timer = setTimeout(load, 1000); return }
      if (protectedOnly) {
        // 识别中已确认覆盖清空时，完成后直接应用新结果；否则保留已有设计，由总览确认后再应用。
        const floorId = workspace.currentFloorId || store.workspaceId
        const task = recognitionTask.value
        if (snapshot.rooms?.length && task?.overwriteZones && floorId && effectiveDrawing.value?.drawingId) {
          try {
            bindDrawingAnalysisId(id)
            const guard = await verifyFloorOverwriteBaseline(store, useOfficeApi(), floorId, task.overwriteBaseline)
            if (cancelled || targetAnalysisId.value !== id) return
            if (!guard.ok) {
              if (!guard.conflict) throw new Error(guard.error)
              sessionStorage.setItem(recognitionTaskStorageKey(auth.storageScope.value, floorId), JSON.stringify({
                ...task, overwriteZones: false,
                ...(guard.remoteBaseline ? { overwriteBaseline: guard.remoteBaseline } : {}),
              }))
              if (guard.remoteCanvas && guard.remoteCart) {
                store.adoptRemoteCanvasForOverwrite(floorId, guard.remoteCanvas, guard.remoteCart, guard.localRevision)
              }
              notifyCanvas(OVERWRITE_CONFLICT_MESSAGE, 'error')
              await router.push(projectOverviewRoute(floorId))
              return
            }
            const result = await store.replaceFloorWithRecognition({ ...snapshot, sourceDrawingId: effectiveDrawing.value.drawingId }, floorId,
              { previousFiles: task.previousFiles, expectedCanvasRevision: guard.expectedCanvasRevision })
            if (result.ok) {
              // 应用成功会改变图纸 appliedAnalysisId 并触发本 watch 重跑，必须无条件清理已完成任务。
              clearRecognitionTask(auth.storageScope.value, floorId)
              if (cancelled) return
              entryResult.value = null
              entryLoading.value = false
              return
            }
            if (cancelled) return
            if (result.conflict) {
              sessionStorage.setItem(recognitionTaskStorageKey(auth.storageScope.value, floorId), JSON.stringify({ ...task, overwriteZones: false }))
              notifyCanvas(OVERWRITE_CONFLICT_MESSAGE, 'error')
              await router.push(projectOverviewRoute(floorId))
              return
            }
            notifyCanvas(result.error || '清空空间并应用识别结果失败，请稍后重试', 'error')
          } catch (error) {
            if (cancelled) return
            notifyCanvas(error instanceof Error ? error.message : '清空空间并应用识别结果失败，请稍后重试', 'error')
          }
        }
        if (cancelled) return
        entryLoading.value = false
        return
      }
      if (!snapshot.rooms?.length) throw new Error('当前图纸未识别出可用空间，请返回项目总览重新识别')
      if (canvasReadOnly.value) throw new Error('当前图纸尚未应用到空间，可返回项目总览查看识别结果')
      bindDrawingAnalysisId(id)
      // Preserve intentionally empty legacy drafts; a newly selected drawing is an explicit new import.
      if (!store.blank || store.zones.length || effectiveDrawing.value?.analysisId === id && effectiveDrawing.value.appliedAnalysisId !== id) {
        store.importFloorPlanToZones({ ...snapshot, sourceDrawingId: effectiveDrawing.value?.analysisId === id ? effectiveDrawing.value.drawingId : undefined })
      } else {
        store.setFloorPlan({ ...snapshot, sourceDrawingId: effectiveDrawing.value?.drawingId })
        store.saveLocal()
      }
      const floorId = workspace.currentFloorId || store.workspaceId
      if (floorId && recognitionTask.value) clearRecognitionTask(auth.storageScope.value, floorId)
      entryLoading.value = false
    } catch (error) {
      if (cancelled) return
      entryLoading.value = false
      if (protectedOnly && !recognitionTask.value) return
      entryError.value = error instanceof Error ? error.message : '当前图纸加载失败'
    }
  }
  void load()
}, { immediate: true })

watch(() => store.designZoneId, (id, oldId) => {
  if (id === oldId) return
  store.annotationLockedZoneId = null
  if (store.canvasMode !== 'design') return
  if (layoutPreview.value?.roomLayoutPaste) layoutPreview.value = null
  selectedId.value = null
  tool.value = 'select'
  showRenderPreview.value = false
  showWhiteModel.value = false
  store.cancelFurniturePlacement()
  store.cancelChannelPlacement()
  if (id && route.query.zoneId !== id) {
    const query: Record<string, string> = { ...route.query as Record<string, string>, mode: 'design', zoneId: id }
    if (store.floorPlan?.inputMode === 'manual' && /^(STPL|LSTPL)-/.test(store.floorPlan.analysisId)) delete query.analysisId
    router.replace({ path: route.path, query })
  }
})

// 从总览右键粘贴进入目标房间后，消费一次性会话预览；刷新或其他房间不会误消费。
watch([() => store.pendingRoomLayoutPaste, () => store.canvasMode, () => store.designZoneId, () => store.initialized], ([pending, canvasMode, zoneId, initialized]) => {
  if (!initialized || !pending || canvasMode !== 'design' || pending.zoneId !== zoneId || pending.floorId !== store.workspaceId) return
  const items = store.consumeRoomLayoutPaste(pending.zoneId)
  if (!items) return
  selectedId.value = null
  selectedFurnitureIds.value = []
  referenceEditing.value = null
  tool.value = 'select'
  layoutPreview.value = {
    zoneId: pending.zoneId,
    furniture: items,
    replaceIds: [],
    seatClearanceMm: store.zones.find(zone => zone.id === pending.zoneId)?.layoutPreferences?.seatClearanceMm || 0,
    roomLayoutPaste: true,
  }
  nextTick(() => boardRef.value?.fitBoard())
}, { immediate: true, flush: 'post' })

// 3D「定位到 2D」：关闭预览并在无限画布中选中同一家具实例
function onLocateFrom3d(id: string) {
  showWhiteModel.value = false
  selectedId.value = id
}

function fitBoard() {
  boardRef.value?.fitBoard()
}

function fitAllBoard() {
  boardRef.value?.fitAllBoard()
}

watch(() => store.designZoneId && store.canEnterZoneLayout(store.designZoneId), (confirmed) => {
  if (!confirmed && store.canvasMode === 'design') store.setCanvasMode('overview')
})

</script>

<template>
  <section v-if="entryFloorMismatch" class="flex h-full flex-col gap-4 overflow-auto rounded-none border border-line bg-white p-6" data-testid="canvas-floor-pending">
    <p class="text-sm text-muted">正在加载当前楼层画布，请稍候。</p>
    <NuxtLink :to="projectBenchPath" class="w-fit rounded-none border border-line px-4 py-2 text-sm">返回项目工作台</NuxtLink>
  </section>
  <section v-else-if="entryBlocked" class="flex h-full flex-col gap-4 overflow-auto rounded-none border border-line bg-white p-6" data-testid="drawing-entry">
    <h1 class="text-xl font-bold">当前图纸：{{ drawing?.name || entryResult?.sourceName || '图纸' }}</h1>
    <p v-if="entryError" role="alert" class="text-sm text-red-700">{{ entryError }}</p>
    <p v-else-if="entryLoading" class="text-sm text-muted">正在准备当前图纸的空间，识别完成后进入编辑。</p>
    <p v-else class="text-sm text-muted">请先识别当前图纸，再进入空间。已有图纸的编辑仍保留。</p>
    <RecognitionProgress v-if="entryLoading || entryResult?.processing" :progress="entryResult?.processing" :pending="entryLoading" />
    <img v-if="entryResult?.previewUrl" :src="sameOriginAssetUrl(entryResult.previewUrl)" alt="当前图纸预览" class="min-h-0 max-h-[60vh] w-full object-contain">
    <div class="flex gap-3">
      <NuxtLink :to="projectOverviewRoute(workspace.currentFloorId)" class="rounded-none border border-line px-4 py-2 text-sm">返回项目总览</NuxtLink>
      <button v-if="entryError && targetAnalysisId" class="rounded-none border border-line px-4 py-2 text-sm" @click="entryRetry++">重试查询当前图纸</button>
    </div>
  </section>
  <OfficeCanvasSpaceReview v-else-if="mode === 'overview'" :local-underlay-url="localUnderlayUrl" />
  <div v-else class="flex h-full min-w-0 flex-col" :data-testid="isProductScheme ? 'product-scheme' : undefined">
    <div v-if="workspace.currentProject?.auditView" class="flex-none border-b border-bronze/40 bg-cream px-4 py-1 text-[11px] font-semibold text-bronze-dark" data-testid="canvas-audit-badge">
      只读查看：{{ workspace.currentProject.workspaceName || '未归属工作区' }} · 管理员巡查视图，画布修改不会保存。
    </div>
    <div class="flex-1 min-h-0" :class="{ 'scheme-body': isProductScheme, flex: !isProductScheme }" :inert="schemeBusy || undefined">
      <div class="flex-1 min-w-0 flex flex-col overflow-hidden border-y border-r border-line bg-white" :class="{ 'scheme-board': isProductScheme }">
        <OfficeCanvasToolbar
          v-model:tool="tool"
          v-model:annotation-locked="annotationLocked"
          v-model:show-dimensions="showDimensions"
          v-model:measure-link-active="measureLinkActive"
          v-model:show-underlay="showUnderlay"
          v-model:underlay-opacity="underlayOpacity"
          v-model:show-outline="showOutline"
          v-model:show-original="showOriginal"
          v-model:snap-enabled="snapEnabled"
          :has-drawing-underlay="!!floorPlanImageUrl"
          :view-rotation="viewRotation"
          :mode="mode"
          :preview-in-footer="isProductScheme"
          :zoom-percent="boardRef?.zoomPercent ?? 100"
          :temporary-panning="temporaryPanning"
          :object-dragging="boardDragging"
          :canvas-height="canvasViewportHeight"
          :read-only="canvasReadOnly"
          :locked="designZoneLocked"
          :can-mirror="!canvasReadOnly && !designZoneLocked && !!boardRef?.canMirrorSelection"
          :can-rotate="!canvasReadOnly && !designZoneLocked && !!boardRef?.canRotateSelection"
          @undo="!canvasReadOnly && !roomLayoutPasteActive && store.undo()"
          @redo="!canvasReadOnly && !roomLayoutPasteActive && store.redo()"
          @zoom-in="boardRef?.zoomBy(1.2)"
          @zoom-out="boardRef?.zoomBy(1 / 1.2)"
          @zoom-percent="boardRef?.setZoomPercent($event)"
          @fit="fitBoard"
          @fit-all="fitAllBoard"
          @render="openRenderPreview()"
          @white-model="showWhiteModel = true"
          @rotate="boardRef?.rotateView($event)"
          @exit-room="store.setCanvasMode('overview')"
          @mirror="boardRef?.mirrorSelection($event)"
          @rotate-furniture="boardRef?.rotateSelection()"
        />
        <div v-if="productMatch" class="scheme-match-banner" data-testid="scheme-product-match-banner">
          <AppIcon name="cube" size="4" /><span>正在应用：<strong>{{ productMatch.productName }}</strong> · {{ productMatch.variants.find(item => item.variantId === productMatch.variantId)?.displayName }}</span>
          <button type="button" @click="cancelProductMatch">取消应用</button>
        </div>
        <div data-testid="canvas-operation-status" class="pointer-events-none relative z-[25] h-0 flex-none">
          <div class="absolute inset-x-3 top-1 grid justify-items-center gap-1">
            <p v-if="canvasFeedback?.text" class="flex justify-center"
              :role="canvasFeedback.rotationFailed ? 'alert' : 'status'" :data-testid="canvasFeedback.rotationFailed ? 'rotate-commit-problem' : undefined">
              <span class="max-w-full rounded border bg-white px-2 py-1 text-center text-[11px] leading-4 shadow-sm"
                :class="canvasFeedback.warning ? 'border-red-200 text-red-700' : 'border-line text-muted'">{{ canvasFeedback.text }}</span>
            </p>
            <p v-if="sizeMessage" role="status" class="max-w-full border border-[#d8e6c8] bg-[#f3f9ee] px-2 py-1.5 text-[10px] text-[#4d713d]">{{ sizeMessage }}</p>
            <NotifyHost :scope-ids="['canvas-board', 'design-layout', 'mixed-layout', 'rule-layout']" />
          </div>
        </div>
        <div v-if="designZoneLocked && mode === 'design' && !roomLayoutPasteActive" class="room-locked-banner" data-testid="room-locked-banner">
          <span>此房间已锁定：可查看和选中家具，修改、删除与自动排版已暂停。</span>
          <button v-if="!canvasReadOnly" type="button" data-testid="design-room-unlock" @click="unlockDesignZone">解锁房间</button>
        </div>
        <OfficeCanvasBoard ref="boardRef" v-model:view-rotation="viewRotation" v-model:layout-preview="layoutPreview" v-model:reference-editing="referenceEditing"
          v-model:tool="tool" v-model:selected-id="selectedId" v-model:selected-furniture-ids="selectedFurnitureIds" v-model:snap-enabled="snapEnabled" v-model:measure-link-active="measureLinkActive"
          v-model:annotation-locked="annotationLocked"
          :mode="mode" :show-dimensions="showDimensions" :floor-plan-image-url="floorPlanImageUrl" :show-underlay="showUnderlay"
          :underlay-opacity="underlayOpacity" :show-outline="showOutline" :show-original="showOriginal" :size-rotation-preview="sizeRotationPreview"
          :updating-scheme="schemeBusy" :read-only="canvasReadOnly" :product-match-active="!!productMatch" :product-match-targets="productMatch?.preview.targets || []" :product-match-selected-ids="productMatch?.selectedIds || []"
          @product-match-cancel="cancelProductMatch" @room-layout-paste-confirm="confirmRoomLayoutPaste" @room-layout-paste-cancel="cancelRoomLayoutPaste" @pan-change="temporaryPanning = $event" @drag-change="boardDragging = $event" @viewport="onCanvasViewport"
          @edit-furniture="onEditFurniture"
          @edit-size="(id, anchor) => openSizeDialog(store.objects.find(o => o.id === id) as FurnitureObject, [id], anchor)"
          @edit-reference-size="openReferenceSizeDialog" />
        <OfficeCanvasFurnitureStrip v-if="mode === 'design' && !canvasReadOnly && !designZoneLocked && !roomLayoutPasteActive && (!isProductScheme || canEditScheme)" v-model:selected-id="selectedId" v-model:selected-furniture-ids="selectedFurnitureIds" :product-match-active="!!productMatch" :product-match-targets="productMatch?.preview.targets || []" :product-match-selected-ids="productMatch?.selectedIds || []" @edit-size="(item, ids, anchor) => openSizeDialog(item, ids, anchor)" @bulk-replace="(item, ids) => openBulkReplace(item, ids)">
          <template v-if="isProductScheme" #actions>
            <div class="canvas-selection-actions" data-testid="canvas-selection-actions">
              <button v-if="inspectedSlot && canEditScheme" type="button" data-testid="single-furniture-selection"
                :disabled="!singleSelectionReady"
                :title="singleSelectionReady ? `仅为家具 ${inspectedBadge} 选择商品，不影响同组其他家具` : '当前空间排版尚未确认，请先确认排版后再去选品。'"
                @click="goToSingleSelection">单独选品（仅此把）</button>
              <div>
                <button type="button" :disabled="!selectedCount" @click="copyScheme">复制选品</button>
                <button type="button" :disabled="!canApply || !clipboard.length" @click="changeScheme('apply-products', { items: clipboard })">粘贴选品</button>
              </div>
            </div>
          </template>
        </OfficeCanvasFurnitureStrip>
        <div v-if="!isProductScheme" class="h-12 flex-none border-t border-line flex items-center justify-between px-4 text-xs bg-white">
          <div class="text-muted">当前空间：{{ store.zones.find(zone => zone.id === store.designZoneId)?.name || '未选择' }}</div>
          <button data-testid="complete-current-space" type="button" class="bg-bronze px-4 py-2 text-xs font-semibold text-white hover:bg-bronze-dark" @click="store.setCanvasMode('overview')">完成当前空间</button>
        </div>
      </div>
      <OfficeCanvasDesignWorkflowSidebar ref="workflowRef" v-model:selected-id="selectedId" v-model:reference-editing="referenceEditing"
        :current-preview="layoutPreview?.roomLayoutPaste ? null : layoutPreview" :open-selection="isProductScheme" :read-only="canvasReadOnly || designZoneLocked || roomLayoutPasteActive" v-model:scheme-source="schemeSource" v-model:scheme-step="schemeStep" @preview="onLayoutPreview">
        <template v-if="isProductScheme" #room-scheme>
          <div class="scheme-versions">
            <div role="group" aria-label="房间方案" class="scheme-sources">
              <button type="button" :aria-pressed="schemeState?.activeSlot === 'A'"
                :disabled="schemeActionsUnavailable || !schemeState || schemeLocked" @click="switchScheme('A')">Plan A</button>
              <button v-for="slot in createdSlots.filter(item => item !== 'A')" :key="slot" type="button" :aria-pressed="schemeState?.activeSlot === slot"
                :disabled="schemeActionsUnavailable || schemeLocked" @click="switchScheme(slot)">Plan {{ slot }}</button>
              <button v-if="nextPlanSlot" type="button" class="scheme-add-plan" :title="`以 Plan ${schemeState?.activeSlot || 'A'} 为起点创建 Plan ${nextPlanSlot}`" :aria-label="`新建 Plan ${nextPlanSlot}`"
                :disabled="schemeActionsUnavailable || !schemeState || schemeLocked" @click="switchScheme(nextPlanSlot)">+</button>
            </div>
            <button type="button" :disabled="schemeActionsUnavailable || !canClear" @click="clearScheme">清空选品</button>
            <p v-if="schemeLocked" class="scheme-feedback text-muted">已确认使用 Plan {{ schemeState?.confirmedSlot }}，请在全案清单取消确认后切换。</p>
            <p v-if="schemeError && !productMatch && !applicationDialog" class="scheme-feedback text-red-700" role="alert">{{ schemeError }}</p>
          </div>
        </template>
        <template v-if="isProductScheme" #scheme-tools>
          <div class="scheme-tools">
            <template v-if="schemeStep === 'select' && schemeLayoutReady">
              <div class="scheme-sources" aria-label="选品来源">
                <button type="button" :aria-pressed="schemeSource === 'project'" @click="pickSchemeSource('project')">项目选品库</button>
                <button type="button" :aria-pressed="schemeSource === 'favorites'" @click="pickSchemeSource('favorites')">收藏</button>
                <button type="button" :aria-pressed="schemeSource === 'style'" @click="pickSchemeSource('style')">款式推荐</button>
              </div>
              <p v-if="sourceError" role="alert" class="text-xs text-red-700">{{ sourceError }}</p>
            </template>
            <button v-if="schemeStep !== 'select'" type="button" class="scheme-auto" :disabled="!canApply" @click="changeScheme('apply-products', { automatic: true })">一键匹配待选家具</button>
          </div>
        </template>
        <template v-if="isProductScheme && schemeStep === 'select' && schemeLayoutReady && schemeSource !== 'style'" #scheme-content>
          <OfficeCanvasSchemeProductMatchPanel v-if="productMatch" :match="productMatch" :busy="applicationBusy" :error="schemeError"
            @select="selectProductMatchTarget" @clear-target="clearProductMatchTarget" @variant="changeProductMatchVariant"
            @cancel="cancelProductMatch" @confirm="confirmProductMatch" />
          <ProductBundlePanel v-if="schemeSource === 'project'" v-show="!productMatch"
            :can-apply-single="canApplySingle" :can-batch-apply="canApply" :applying="schemeBusy || applicationBusy"
            @selected="selectSchemeBundle" @apply="applyBundle" @apply-item="applyProduct" />
          <OfficeCanvasSchemeFavoritesPanel v-else v-show="!productMatch" v-model:section="favoriteSection" :target="schemeTarget"
            :can-apply-single="canApplySingle" :applying="schemeBusy || applicationBusy" :applying-id="applyingRspuId"
            @apply="(product, variantId) => applyProduct(product, { fromFavorites: true, variantId })" />
        </template>
      </OfficeCanvasDesignWorkflowSidebar>
      <footer v-if="isProductScheme" class="scheme-output" :inert="schemeBusy || undefined">
        <div class="scheme-styles" aria-label="效果图风格">
          <button v-for="style in renderStyles" :key="style" type="button" :aria-pressed="style === renderStyle" @click="renderStyle = style">{{ style }}</button>
        </div>
        <button type="button" :disabled="!schemeRoom" @click="showWhiteModel = true">3D 白模</button>
        <button v-if="canEditScheme" type="button" @click="openRenderPreview()">AI 效果图</button>
        <button v-if="canEditScheme && currentConfirmation" class="scheme-generate" type="button" @click="openRenderPreview(undefined, true)">生成方案效果图</button>
        <NuxtLink v-else-if="canEditScheme" class="scheme-generate" :to="proposalRoute">去全案清单确认</NuxtLink>
        <button type="button" @click="openRenderPreview(undefined, true)">生成记录</button>
        <button v-for="image in renders" :key="image.previewId" class="scheme-thumbnail" type="button" :aria-label="image.style + '效果图'" @click="openRenderPreview(image.previewId, true)">
          <img :src="renderFiles.imageUrl(image.imageUrl)" :alt="image.style" :class="{ 'opacity-50': image.stale }">
        </button>
      </footer>
    </div>

    <OfficeCanvasSchemeProductApplyDialog :dialog="applicationDialog" :busy="schemeBusy || applicationBusy" :error="schemeError"
      @close="closeApplicationDialog" @apply-preview="applyPreviewedProducts" />
    <OfficeCanvasRenderPreviewDialog v-model:show="showRenderPreview" :formal="renderFormal" :can-generate="canEditScheme"
      :confirmation-id="renderFormal && canEditScheme ? currentConfirmation : undefined" :initial-style="isProductScheme ? renderStyle : undefined" :initial-preview-id="selectedRenderId" />
    <OfficeCanvasWhiteModelPreview v-model:show="showWhiteModel" :readonly="canvasReadOnly || (isProductScheme && !canEditScheme)" @ai-render="openRenderPreview()" @locate="onLocateFrom3d" />
    <OfficeCanvasFurnitureSizeDialog v-if="store.designZoneId" v-model:show="showSizeDialog" :item="sizeDialogItem" :item-ids="sizeDialogItemIds" :anchor="sizeDialogAnchor"
      :can-edit-group="!!sizeDialogGroupTemplate" :reference-editing="sizeDialogReferenceIndex !== null ? referenceEditing : null" :reference-index="sizeDialogReferenceIndex"
      :view-rotation="viewRotation"
      :shortcuts-blocked="canvasReadOnly || !store.canEditCurrentFloor || schemeBusy || boardDragging"
      @applied="onSizeApplied" @deleted="onSizeDeleted" @dismissed="onSizeDismissed" @rotate-preview="sizeRotationPreview = $event" @edit-group="openMeetingGroupLayout" />
    <OfficeCanvasFurnitureProductSelector v-if="store.designZoneId" v-model:show="showBulkReplace" :zone-id="store.designZoneId" :item="bulkReplaceItem" :target-ids="bulkReplaceItemIds" bulk-mode />
  </div>
</template>

<style scoped>
.room-locked-banner { z-index: 28; display: flex; flex: none; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px; border-bottom: 1px solid #e2d7bc; background: #fbf7ed; color: #775f34; font-size: 11px; }
.room-locked-banner button { flex: none; padding: 6px 11px; border: 1px solid #bac8b4; border-radius: 5px; background: #fff; color: #40503f; font-size: 11px; font-weight: 600; }
.scheme-output {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .6rem;
  background: #fff;
  border: 1px solid var(--color-line);
  padding: .7rem;
}

.scheme-output button,
.scheme-output a,
.scheme-tools button,
.scheme-versions button,
.scheme-tools select {
  padding: .37rem .55rem;
  border: 1px solid var(--color-accent-line);
  color: var(--color-accent-ink);
  background: white;
  font-size: .75rem;
  font-weight: 600;
}

.scheme-tools button[aria-pressed=true],
.scheme-versions button[aria-pressed=true],
.scheme-output .scheme-generate,
.scheme-output button[aria-pressed=true] {
  background: var(--color-accent);
  color: white;
  border-color: var(--color-accent);
}

.scheme-output button:disabled,
.scheme-tools button:disabled,
.scheme-versions button:disabled {
  opacity: .45;
}

.scheme-match-banner {
  flex: none;
  display: flex;
  align-items: center;
  gap: .5rem;
  margin: .5rem .75rem 0;
  padding: .55rem .7rem;
  border: 1px solid var(--color-accent);
  background: #fff;
  color: var(--color-accent-ink);
  font-size: .7rem;
}
.scheme-match-banner span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.scheme-match-banner button { flex: none; margin-left: auto; border: 0; background: transparent; color: var(--color-accent-ink); font-size: .68rem; }

.scheme-versions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .3rem;
  margin-bottom: .5rem;
}
.scheme-versions > button { margin-left: auto; }
.scheme-feedback { flex-basis: 100%; font-size: .68rem; }

.scheme-tools {
  display: grid;
  gap: .4rem;
  padding: .55rem;
  background: var(--color-accent-tint);
  border-bottom: 1px solid var(--color-line);
}

.scheme-sources,
.scheme-bundle,
.scheme-styles {
  display: flex;
  gap: .3rem;
  flex-wrap: wrap;
}

.scheme-sources button {
  flex: 1 1 auto;
}

.scheme-sources .scheme-add-plan {
  flex: none;
  min-width: 1.75rem;
  padding: .37rem .45rem;
  font-weight: 700;
}

.scheme-bundle select {
  min-width: 0;
  flex: 1;
}

.canvas-selection-actions {
  display: grid;
  gap: 4px;
  /* 预留单独选品行高，避免指针按下后画布高度变化被误判为拖动。 */
  min-height: 50px;
}

.canvas-selection-actions > div {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.canvas-selection-actions button {
  min-width: 0;
  padding: 4px 2px;
  border: 1px solid var(--color-line);
  background: #fff;
  color: var(--color-accent-ink);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.25;
}

.canvas-selection-actions button:hover:not(:disabled) {
  background: var(--color-accent-tint);
}

.canvas-selection-actions button:disabled {
  opacity: .45;
}

.scheme-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: minmax(0, 1fr) auto;
}

.scheme-body > :deep([data-testid=design-workflow-sidebar]) {
  grid-column: 2;
  grid-row: 1 / -1;
}

.scheme-body > .scheme-output {
  grid-column: 1;
  grid-row: 2;
}

.scheme-output {
  flex: none;
  border-top: 0;
}

.scheme-output .scheme-thumbnail {
  padding: 0;
}

.scheme-thumbnail img {
  width: 3.25rem;
  height: 2rem;
  object-fit: cover;
}

@media (max-width: 1100px) {
  .scheme-body {
    display: flex;
    flex-direction: column;
    overflow: auto;
  }

  .scheme-body .scheme-board {
    flex: none;
    height: max(28rem, 62vh);
  }

  .scheme-body :deep([data-testid=design-workflow-sidebar]) {
    width: 100%;
    min-height: 34rem;
  }
}
</style>
