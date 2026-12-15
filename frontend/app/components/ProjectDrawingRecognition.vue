<script setup lang="ts">
import type { ProjectFile } from '~/types/office'
import type { FloorPlanAnalysisResponse, FloorPlanDrawingBounds } from '~/types/floorPlan'
import { drawingFileDescriptor } from '~/utils/drawingUpload'
import { drawingMatchesPlan, recognitionRunning } from '~/utils/drawingContext'
import { canKeepTraceGeometry, MAX_TRACE_DATA_URL_LENGTH, validTraceBounds } from '~/utils/drawingTrace'
import { createUuid } from '~/utils/uuid'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { mapRoomType } from '~/utils/floorPlan'
import { ZONE_TYPES } from '~/utils/sample'

const store = useOfficeStore()
const workspace = useWorkspaceStore()
const api = useOfficeApi()
const auth = useAuth()
// 系统管理员巡查视图没有项目 EDIT；图纸页只保留浏览、识别结果与进入画布。
const auditView = computed(() => workspace.currentProject?.auditView === true)
const canEdit = computed(() => !auditView.value && (!authEnabled || auth.user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, auth.user.value?.userId).includes('EDIT')))
const isDocumentManualFloor = computed(() => workspace.currentFloor?.spaceMode === 'DOCUMENT_MANUAL')
const floorPlanApi = useFloorPlanApi()

const fileInput = ref<HTMLInputElement | null>(null)
const activeTab = ref<'upload' | 'manual'>('upload')
watch(isDocumentManualFloor, manual => {
  if (manual) activeTab.value = 'manual'
}, { immediate: true })
const manualMode = ref<'blank' | 'trace'>('blank')
const traceKeepExisting = ref(true)
const previewZoom = ref(100)
const previewPan = reactive({ x: 0, y: 0 })
const isDraggingPreview = ref(false)
let previewDragOrigin = { x: 0, y: 0, panX: 0, panY: 0 }

const isParsing = ref(false)
const isUploading = ref(false)
const isApplying = ref(false)
const isPreparingTrace = ref(false)
const uploadError = ref<string | null>(null)
const uploadBusy = computed(() => isParsing.value || isUploading.value || isApplying.value || isPreparingTrace.value)
const parseError = ref<string | null>(null)
const recognitionPanel = ref<HTMLElement | null>(null)
const stopTrackingDialog = ref<HTMLDialogElement | null>(null)
const resumeTrackingButton = ref<HTMLButtonElement | null>(null)
const trackingPaused = ref(false)
const recognitionResult = ref<any>(null)
const activeFile = ref<string | null>(null)
const recognitionSource = ref<'cad' | 'vision' | null>(null)
const activityVersion = useProjectActivityVersion()
const analysisId = ref<string | null>(null)
const pdfPages = reactive<Record<string, number>>({})
const taskStorageKey = () => `rsdp-office-recognition-task-v1:${auth.storageScope.value}:${api.projectId}`
type RecognitionTask = {
  analysisId: string
  name: string
  size: number
  drawingId?: string
  projectId: string
  pageNumber: number
  source: 'cad' | 'vision'
  trackingPaused?: boolean
}
const isRecognitionRunning = recognitionRunning
const hasRunningResult = computed(() => isRecognitionRunning(recognitionResult.value))
const hasPendingTask = computed(() => !!analysisId.value && (!recognitionResult.value || hasRunningResult.value))
const canStopTracking = computed(() => canEdit.value && isParsing.value && hasPendingTask.value)
const canResumeTracking = computed(() => !isParsing.value && hasPendingTask.value && (trackingPaused.value || !!parseError.value))
let recognitionSequence = 0
let recognitionPoll: ReturnType<typeof setTimeout> | undefined
let recognitionQuery: AbortController | null = null
let disposed = false

watch(canStopTracking, canStop => {
  if (!canStop) stopTrackingDialog.value?.close()
})

// 保留真实 File 对象，用于图纸识别与本地图片垫图预览
const fileMap = ref<Map<string, File>>(new Map())
const localPreviewUrl = ref<string | null>(null)

function revokeLocalPreview() {
  if (localPreviewUrl.value) {
    URL.revokeObjectURL(localPreviewUrl.value)
    localPreviewUrl.value = null
  }
}

function syncLocalPreview() {
  revokeLocalPreview()
  const current = store.files[0]
  if (!current || fileType(current.name) !== 'IMAGE') return
  const raw = fileMap.value.get(current.name)
  if (raw) {
    localPreviewUrl.value = URL.createObjectURL(raw)
  }
}

function stopRecognitionPolling() {
  recognitionSequence++
  clearTimeout(recognitionPoll)
  recognitionPoll = undefined
  recognitionQuery?.abort()
  recognitionQuery = null
}

function forgetRecognitionTask() {
  stopRecognitionPolling()
  trackingPaused.value = false
  sessionStorage.removeItem(taskStorageKey())
}

async function pollRecognition(id: string, ticket: number) {
  if (disposed || ticket !== recognitionSequence || analysisId.value !== id) return
  recognitionPoll = undefined
  const floorId = api.projectId
  const generation = auth.sessionGeneration.value
  const isCurrent = () => !disposed && ticket === recognitionSequence && analysisId.value === id
    && api.projectId === floorId && auth.sessionGeneration.value === generation
  const auditing = auditView.value
  const controller = new AbortController()
  recognitionQuery = controller
  try {
    const detail = await floorPlanApi.getFloorPlan(id, undefined, controller.signal)
    if (!isCurrent()) return
    if (detail.analysisId !== id || (detail.projectId && detail.projectId !== floorId)) {
      throw new Error('识别结果与当前楼层图纸不一致')
    }
    const reveal = !recognitionResult.value || (!recognitionResult.value.previewUrl && detail.previewUrl)
    recognitionResult.value = detail
    if (reveal && !auditing) {
      await nextTick()
      if (!isCurrent()) return
      recognitionPanel.value?.scrollIntoView({ block: 'start' })
    }
    if (detail.status === 'failed') {
      parseError.value = detail.errorMessage || '图纸识别失败'
      isParsing.value = false
      if (!auditing) sessionStorage.removeItem(taskStorageKey())
      return
    }
    if (isRecognitionRunning(detail)) {
      recognitionPoll = setTimeout(() => pollRecognition(id, ticket), 1000)
    } else {
      isParsing.value = false
      if (!auditing) {
        activityVersion.value++
        sessionStorage.removeItem(taskStorageKey())
      }
    }
  } catch (error) {
    if (!isCurrent()) return
    parseError.value = (error instanceof Error ? error.message : '任务查询失败') + '；可继续查询，无需重新识别。'
    isParsing.value = false
  } finally {
    if (recognitionQuery === controller) recognitionQuery = null
  }
}

function setTrackingPaused(paused: boolean) {
  trackingPaused.value = paused
  if (!canEdit.value) return
  const key = taskStorageKey()
  try {
    const task = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (task && task.analysisId === analysisId.value) {
      sessionStorage.setItem(key, JSON.stringify({ ...task, trackingPaused: paused }))
    }
  } catch { /* The current view can stop or resume even if session storage is unavailable. */ }
}

function resumeRecognition() {
  if (!analysisId.value) return
  stopRecognitionPolling()
  if (trackingPaused.value) setTrackingPaused(false)
  parseError.value = null
  isParsing.value = true
  void pollRecognition(analysisId.value, recognitionSequence)
}

const savedAuditAnalysisId = computed(() => {
  const drawing = store.files[0]
  if (!drawing) return undefined
  if (drawing.analysisId) return drawing.analysisId
  const plan = store.floorPlan
  if (!drawing.drawingId && plan?.inputMode !== 'manual' && drawingMatchesPlan(drawing, plan)) return plan?.analysisId
})

onMounted(() => {
  watch([auditView, () => store.initialized, () => api.projectId, savedAuditAnalysisId], ([audit, ready, floorId, id]) => {
    if (!audit) return
    stopRecognitionPolling()
    recognitionResult.value = null
    parseError.value = null
    isParsing.value = false
    analysisId.value = ready && floorId === store.workspaceId ? id ?? null : null
    if (!analysisId.value) return
    const plan = store.floorPlan
    if (plan?.analysisId === analysisId.value && (!plan.projectId || plan.projectId === floorId)
      && !isRecognitionRunning(plan) && plan.status !== 'failed') {
      recognitionResult.value = plan
      return
    }
    resumeRecognition()
  }, { immediate: true })
  watch([() => store.initialized, canEdit], ([ready, editable]) => {
    if (!ready || !editable || isParsing.value) return
    const drawing = store.files[0]
    const floorId = api.projectId
    if (!drawing || drawing.mock || !floorId || store.workspaceId !== floorId) return
    const key = taskStorageKey()
    let stored: RecognitionTask | null = null
    try {
      stored = JSON.parse(sessionStorage.getItem(key) || 'null')
    } catch { /* A saved drawing can still supply the current task. */ }
    const storedMatches = !!stored?.analysisId && stored.projectId === floorId && stored.name === drawing.name
      && stored.size === drawing.size && (!stored.drawingId || stored.drawingId === drawing.drawingId)
      && (!drawing.analysisId || drawing.analysisId === stored.analysisId)
    const task: RecognitionTask | null = storedMatches ? stored : drawing.analysisId ? {
      analysisId: drawing.analysisId, name: drawing.name, size: drawing.size, drawingId: drawing.drawingId,
      projectId: floorId, pageNumber: drawing.analysisPageNumber ?? 1, source: fileType(drawing.name) === 'CAD' ? 'cad' : 'vision',
    } : null
    if (!task) return
    if (storedMatches && (!drawing.drawingId || drawing.analysisId !== task.analysisId)) {
      const bound = { ...drawing, drawingId: drawing.drawingId || createUuid(), analysisId: task.analysisId, analysisPageNumber: task.pageNumber }
      store.$patch({ files: [bound] })
      store.schedulePersist()
      task.drawingId = bound.drawingId
    }
    activeFile.value = task.name
    pdfPages[task.name] = task.pageNumber
    analysisId.value = task.analysisId
    recognitionSource.value = task.source
    trackingPaused.value = task.trackingPaused === true
    const plan = store.floorPlan
    if (!storedMatches && plan?.analysisId === task.analysisId && !isRecognitionRunning(plan) && plan.status !== 'failed') {
      recognitionResult.value = plan
      return
    }
    try { sessionStorage.setItem(key, JSON.stringify(task)) } catch { /* In-memory tracking is still available. */ }
    if (!trackingPaused.value) resumeRecognition()
  }, { immediate: true })
})

onMounted(() => {
  watch([canEdit, () => store.initialized, () => store.files[0]], async ([editable, ready, drawing], _, onCleanup) => {
    if (!editable || !ready || !drawing || drawing.mock || fileType(drawing.name) !== 'IMAGE') {
      revokeLocalPreview()
      return
    }
    if (fileMap.value.has(drawing.name) && localPreviewUrl.value) return
    let cancelled = false
    onCleanup(() => { cancelled = true })
    try {
      const restored = await loadFloorFile(drawing.name, auth.storageScope.value, api.projectId, drawing.drawingId)
      if (disposed || cancelled || !restored) return
      fileMap.value.set(drawing.name, restored)
      syncLocalPreview()
    } catch { /* Saved recognition and trace previews remain available. */ }
  }, { immediate: true })
})

onBeforeUnmount(() => {
  disposed = true
  stopRecognitionPolling()
  stopTrackingDialog.value?.close()
  revokeLocalPreview()
})

function fileType(name: string) {
  const ext = (name.split('.').pop() || '').toUpperCase()
  if (ext === 'PDF') return 'PDF'
  if (['PNG', 'JPG', 'JPEG', 'WEBP'].includes(ext)) return 'IMAGE'
  if (['DWG', 'DXF'].includes(ext)) return 'CAD'
  return 'OTHER'
}

function isRecognizable(name: string) {
  const t = fileType(name)
  return t === 'CAD' || t === 'IMAGE' || t === 'PDF'
}

function recognizeLabel(name: string, mock: boolean) {
  if (mock) return '演示文件'
  return fileType(name) === 'CAD' ? '识别 CAD' : '识别图纸'
}

function canRecognize(f: ProjectFile) {
  return isRecognizable(f.name) && !f.mock
}

function fileIcon(type: string) {
  if (type === 'PDF') return 'file'
  if (type === 'IMAGE') return 'photo'
  if (type === 'CAD') return 'cube'
  return 'folder'
}

function fileLabel(type: string) {
  if (type === 'PDF') return 'PDF 文档'
  if (type === 'IMAGE') return '图片'
  if (type === 'CAD') return 'CAD 图纸'
  return '文件'
}

function roomTypeText(type?: string) {
  if (!type) return '未命名空间'
  const zoneType = mapRoomType(type)
  return ZONE_TYPES.find(([key]) => key === zoneType)?.[1] ?? '未命名空间'
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

async function acceptDrawing(list: FileList | null) {
  if (!canEdit.value || !list?.length || uploadBusy.value) return
  uploadError.value = null
  if (list.length !== 1) {
    uploadError.value = '一次只能上传一张图纸，请只选择一个文件。'
    return
  }
  const file = list[0]!
  isUploading.value = true
  try {
    const drawing = drawingFileDescriptor(file)
    forgetRecognitionTask()
    store.$patch({ files: [drawing] })
    store.schedulePersist()
    fileMap.value.clear()
    fileMap.value.set(file.name, file)
    syncLocalPreview()
    resetPreviewView()
    activeFile.value = null
    recognitionResult.value = null
    recognitionSource.value = null
    analysisId.value = null
    parseError.value = null
    for (const name of Object.keys(pdfPages)) delete pdfPages[name]
    await persistFloorFile(file, auth.storageScope.value, api.projectId, drawing.drawingId)
  } catch (error) {
    uploadError.value = error instanceof Error ? error.message : '上传图纸失败'
  } finally {
    isUploading.value = false
  }
}

async function onDrop(e: DragEvent) {
  if (!canEdit.value) return
  await acceptDrawing(e.dataTransfer?.files || null)
}

async function onFileChange(e: Event) {
  if (!canEdit.value) return
  const input = e.target as HTMLInputElement
  try {
    await acceptDrawing(input.files)
  } finally {
    input.value = ''
  }
}

async function removeFile(name: string) {
  if (!canEdit.value || uploadBusy.value) return
  isUploading.value = true
  uploadError.value = null
  try {
    const drawingId = store.files.find(file => file.name === name)?.drawingId
    forgetRecognitionTask()
    store.removeFile(name)
    fileMap.value.delete(name)
    syncLocalPreview()
    if (activeFile.value === name) {
      activeFile.value = null
      recognitionResult.value = null
      recognitionSource.value = null
      analysisId.value = null
      parseError.value = null
    }
    await deleteFloorFile(name, auth.storageScope.value, api.projectId, drawingId)
  } finally {
    isUploading.value = false
  }
}

const currentFile = computed(() => store.files[0] ?? null)

async function recognizeFile(file: ProjectFile) {
  if (isDocumentManualFloor.value) {
    parseError.value = '当前楼层已选择文档手画空间，不能再上传图纸；如需识别，请清空楼层数据后重选'
    return
  }
  if (!canEdit.value || uploadBusy.value || hasPendingTask.value) return
  if (auth.sessionChangePending.value) {
    parseError.value = '正在核对登录账号，请稍候重试。'
    return
  }
  const floorId = api.projectId
  const scope = auth.storageScope.value
  const generation = auth.sessionGeneration.value
  if (!floorId) {
    parseError.value = '请先选择项目和楼层，再识别图纸'
    return
  }
  forgetRecognitionTask()
  const ticket = recognitionSequence
  const isCurrent = () => !disposed && canEdit.value && ticket === recognitionSequence
    && api.projectId === floorId && store.workspaceId === floorId && auth.storageScope.value === scope
    && auth.sessionGeneration.value === generation
  activeFile.value = file.name
  isParsing.value = true
  parseError.value = null
  recognitionResult.value = null
  recognitionSource.value = null
  analysisId.value = null

  try {
    let rawFile = fileMap.value.get(file.name)
    if (!rawFile && !file.mock) {
      rawFile = await loadFloorFile(file.name, scope, floorId, file.drawingId)
      if (!isCurrent()) return
      if (rawFile) {
        fileMap.value.set(file.name, rawFile)
        syncLocalPreview()
      }
    }
    if (!rawFile) {
      parseError.value = '找不到对应的文件，请重新上传'
      return
    }

    const type = fileType(file.name)
    const isCad = type === 'CAD'
    const pageNumber = type === 'PDF' ? (pdfPages[file.name] ?? 1) : 1
    if (!Number.isInteger(pageNumber) || pageNumber < 1) {
      throw new Error('请输入从 1 开始的整数 PDF 页码')
    }
    const result = await floorPlanApi.analyzeFloorPlan({
      image: isCad ? undefined : rawFile,
      cad: isCad ? rawFile : undefined,
      floorId,
      sourceName: file.name,
      pageNumber,
    })
    if (!isCurrent()) return
    recognitionSource.value = isCad ? 'cad' : 'vision'
    analysisId.value = result.analysisId
    store.$patch({ files: store.files.map(drawing => drawing === file || drawing.drawingId && drawing.drawingId === file.drawingId
      ? { ...drawing, analysisId: result.analysisId, analysisPageNumber: pageNumber } : drawing) })
    store.schedulePersist()
    sessionStorage.setItem(taskStorageKey(), JSON.stringify({
      analysisId: result.analysisId, name: file.name, size: file.size,
      drawingId: file.drawingId, projectId: floorId, pageNumber, source: recognitionSource.value,
    }))
    await pollRecognition(result.analysisId, ticket)
  } catch (e: any) {
    if (!isCurrent()) return
    parseError.value = e?.message || '图纸识别失败'
  } finally {
    if (!recognitionPoll && ticket === recognitionSequence) isParsing.value = false
  }
}

async function confirmStopRecognitionTracking() {
  if (!canStopTracking.value) return
  stopTrackingDialog.value?.close()
  stopRecognitionPolling()
  setTrackingPaused(true)
  isParsing.value = false
  parseError.value = null
  await nextTick()
  resumeTrackingButton.value?.focus()
}

function recognizedPreviewImage(): string | null {
  if (recognitionResult.value?.previewUrl) return sameOriginAssetUrl(recognitionResult.value.previewUrl)
  if (recognitionResult.value?.preview?.pngBase64) return `data:image/png;base64,${recognitionResult.value.preview.pngBase64}`
  if (currentFile.value && drawingMatchesPlan(currentFile.value, store.floorPlan)) {
    const fallback = store.floorPlan?.previewUrl || store.floorPlan?.referenceImageUrl || store.floorPlan?.imageUrl
    if (fallback) return sameOriginAssetUrl(fallback)
  }
  return null
}

const traceDraftPreview = computed(() => activeTrace.value && store.floorPlan?.previewUrl
  ? sameOriginAssetUrl(store.floorPlan.previewUrl) : null)
const displayPreviewUrl = computed(() => (activeTab.value === 'manual' ? traceDraftPreview.value : null)
  || recognizedPreviewImage() || localPreviewUrl.value)
const displayPreviewAlt = computed(() => (recognizedPreviewImage() ? '图纸预览' : '本地图纸预览'))

const totalRecognizedRooms = computed(() => {
  if (!recognitionResult.value || hasRunningResult.value || recognitionResult.value.status === 'failed') return 0
  return (recognitionResult.value.rooms?.length || 0) + (recognitionResult.value.unnamedRegions?.length || 0)
})

const uploadSummaryHint = computed(() => {
  if (trackingPaused.value) return '后台识别继续进行，可随时继续查询'
  if (isParsing.value || hasRunningResult.value) return '正在识别图纸空间，完成后即可进入空间设计'
  if (activeTrace.value) return '描摹稿已就绪，可继续编辑现有空间'
  if (recognitionResult.value && recognitionResult.value.status !== 'failed') {
    const count = totalRecognizedRooms.value
    return count > 0
      ? `已识别 ${count} 个空间区域 · 点击右侧进入空间设计微调与校准`
      : '识别已完成 · 点击右侧进入空间设计核对与补充'
  }
  if (canOpenCurrentDrawing.value) return '图纸已就绪，点击右侧进入空间设计'
  return '上传并识别图纸后即可进入空间设计'
})

const activeTrace = computed(() => {
  const plan = store.floorPlan
  return plan?.inputMode === 'manual' && plan.analysisId.startsWith('TRACE-') && drawingMatchesPlan(store.files[0], plan)
})

async function applyRecognitionToCanvas() {
  if (!canEdit.value) return
  if (!analysisId.value) {
    parseError.value = '尚未完成图纸分析'
    return
  }

  if (uploadBusy.value || hasRunningResult.value || recognitionResult.value?.status === 'failed') return
  const id = analysisId.value
  const drawing = store.files[0]
  const floorId = api.projectId
  const scope = auth.storageScope.value
  const generation = auth.sessionGeneration.value
  const ticket = recognitionSequence
  const replacingTrace = activeTrace.value
  if (!drawing || !floorId || drawing.analysisId !== id) return
  if (replacingTrace && !window.confirm('应用识别结果将替换当前描摹稿中的空间、家具和选品。是否继续？')) return
  const isCurrent = () => !disposed && canEdit.value && ticket === recognitionSequence
    && api.projectId === floorId && store.workspaceId === floorId && auth.storageScope.value === scope
    && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
  isApplying.value = true
  try {
    const detail = await floorPlanApi.getFloorPlan(id)
    if (!isCurrent() || store.files[0] !== drawing) return
    if (detail.analysisId !== id) throw new Error('识别结果与当前图纸任务不一致，请重新识别')
    if (detail.projectId && detail.projectId !== floorId) throw new Error('识别结果不属于当前楼层')
    if (isRecognitionRunning(detail) || detail.status === 'failed') throw new Error('空间识别尚未完成，请稍后再应用')
    if (!detail.rooms?.length) throw new Error('当前图纸未识别出可用空间，请重新识别')
    if (replacingTrace) {
      if (!await store.replaceTraceWithRecognition(detail, floorId, drawing) || !isCurrent()) return
    } else {
      store.importFloorPlanToZones({ ...detail, sourceDrawingId: drawing.drawingId })
    }
    await navigateTo({ path: '/canvas', query: { analysisId: id, mode: 'overview', floorId } })
  } catch (error) {
    if (!isCurrent()) return
    parseError.value = error instanceof Error ? error.message : '导入空间失败'
  } finally {
    isApplying.value = false
  }
}

const canOpenCurrentDrawing = computed(() => {
  const drawing = store.files[0]
  if (auditView.value) return store.initialized && drawingMatchesPlan(drawing, store.floorPlan)
  return !isUploading.value && !isApplying.value && (!isParsing.value || !!analysisId.value)
    && (!!drawing?.analysisId || drawingMatchesPlan(drawing, store.floorPlan))
})

async function enterCurrentDrawing() {
  if (!canOpenCurrentDrawing.value) return
  if (store.floorPlan?.inputMode === 'manual' && drawingMatchesPlan(store.files[0], store.floorPlan)) {
    await navigateTo({ path: '/canvas', query: { mode: 'overview', floorId: api.projectId } })
    return
  }
  const id = store.files[0]?.analysisId
  if (canEdit.value && id && id === analysisId.value && recognitionResult.value && !hasRunningResult.value && recognitionResult.value.status !== 'failed') {
    await applyRecognitionToCanvas()
  } else {
    await navigateTo(id
      ? { path: '/canvas', query: { analysisId: id, mode: 'overview', floorId: api.projectId } }
      : { path: '/canvas', query: { floorId: api.projectId } })
  }
}

const hasCanvasContent = computed(() => !!store.files.length || !!store.floorPlan || !!store.zones.length)

async function startHandDrawing() {
  if (!canEdit.value || uploadBusy.value || auth.sessionChangePending.value) return
  const floorId = api.projectId
  const scope = auth.storageScope.value
  const generation = auth.sessionGeneration.value
  const revision = store.canvasRevision
  if (!floorId || store.workspaceId !== floorId) return
  if (hasCanvasContent.value && !window.confirm('手动画图将从空白画布开始：当前图纸与已绘空间会被清空（空间可在画布中撤销，图纸需重新上传）。是否继续？')) return
  forgetRecognitionTask()
  const current = store.files[0]
  fileMap.value.clear()
  revokeLocalPreview()
  activeFile.value = null
  recognitionResult.value = null
  recognitionSource.value = null
  analysisId.value = null
  parseError.value = null
  uploadError.value = null
  for (const name of Object.keys(pdfPages)) delete pdfPages[name]
  if (current) await deleteFloorFile(current.name, scope, floorId, current.drawingId)
  if (disposed || !canEdit.value || api.projectId !== floorId || store.workspaceId !== floorId
    || auth.storageScope.value !== scope || auth.sessionGeneration.value !== generation || auth.sessionChangePending.value
    || store.files[0] !== current || store.canvasRevision !== revision) return
  store.startHandDrawing()
  await navigateTo({ path: '/canvas', query: { mode: 'overview', entry: 'blank', floorId } })
}

const traceImageUrl = computed(() => traceDraftPreview.value || recognizedPreviewImage() || localPreviewUrl.value)
const traceSourcePlan = computed<FloorPlanAnalysisResponse | null>(() => {
  const file = currentFile.value
  const url = traceImageUrl.value
  if (!file || !url || url === localPreviewUrl.value) return null
  const saved = store.floorPlan
  if (saved && drawingMatchesPlan(file, saved)
    && sameOriginAssetUrl(saved.previewUrl || saved.referenceImageUrl || saved.imageUrl || '') === url) return saved
  const recognized = recognitionResult.value
  if (file.analysisId && recognized?.analysisId === file.analysisId
    && (!recognized.projectId || recognized.projectId === api.projectId)) return recognized
  return null
})
const traceSourceBounds = computed(() => {
  const bounds = traceSourcePlan.value?.previewBounds || traceSourcePlan.value?.drawingBounds
  return validTraceBounds(bounds) ? bounds : null
})
const traceCanKeepExisting = computed(() => {
  const file = currentFile.value
  const bounds = traceSourceBounds.value
  const url = traceImageUrl.value
  return !!(file && bounds && url && canKeepTraceGeometry(file, store.floorPlan, traceSourcePlan.value, bounds, url))
})
const canStartUnderlayTracing = computed(() => canEdit.value && !uploadBusy.value && !!currentFile.value && !!traceImageUrl.value
  && (!store.zones.length || !traceKeepExisting.value || traceCanKeepExisting.value))
const needsPdfOrCadPreviewHint = computed(() => {
  if (!currentFile.value) return false
  const t = fileType(currentFile.value.name)
  return (t === 'PDF' || t === 'CAD') && !traceImageUrl.value
})

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('无法读取图纸图像，请重新上传后再试'))
    img.src = src
  })
}

async function prepareTraceAsset(url: string, fromLocalObjectUrl: boolean): Promise<{ previewUrl: string; width: number; height: number }> {
  const img = await loadImageElement(url)
  const rawW = img.naturalWidth
  const rawH = img.naturalHeight
  if (!rawW || !rawH) throw new Error('底图没有可用的图像尺寸')
  if (!fromLocalObjectUrl) return { previewUrl: url, width: rawW, height: rawH }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器无法准备可保存的底图')
  for (const maxDimension of [2400, 1800, 1200, 900]) {
    const scale = Math.min(1, maxDimension / Math.max(rawW, rawH))
    canvas.width = Math.max(1, Math.round(rawW * scale))
    canvas.height = Math.max(1, Math.round(rawH * scale))
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const png = canvas.toDataURL('image/png')
    const previewUrl = png.length <= MAX_TRACE_DATA_URL_LENGTH ? png : canvas.toDataURL('image/jpeg', 0.86)
    if (previewUrl.length <= MAX_TRACE_DATA_URL_LENGTH) return { previewUrl, width: canvas.width, height: canvas.height }
  }
  throw new Error('底图无法压缩到可保存的大小，请缩小图片后再试')
}

async function startUnderlayTracing() {
  const file = currentFile.value
  const imageUrl = traceImageUrl.value
  const sourcePlan = traceSourcePlan.value
  const sourceBounds = traceSourceBounds.value
  const floorId = api.projectId
  const scope = auth.storageScope.value
  const generation = auth.sessionGeneration.value
  const revision = store.canvasRevision
  if (!canStartUnderlayTracing.value || !file || !imageUrl || !floorId || auth.sessionChangePending.value) return
  const isCurrent = () => !disposed && canEdit.value && api.projectId === floorId && store.workspaceId === floorId
    && auth.storageScope.value === scope && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
  const keepExistingZones = store.zones.length > 0 && traceKeepExisting.value
  if (!keepExistingZones && (store.objects.length || store.cart.length)
    && !window.confirm('重新描摹将清空当前楼层的空间、家具和选品。是否继续？')) return
  isPreparingTrace.value = true
  uploadError.value = null
  try {
    const asset = await prepareTraceAsset(imageUrl, imageUrl === localPreviewUrl.value)
    if (!isCurrent() || currentFile.value !== file || store.canvasRevision !== revision) return
    const previewBounds: FloorPlanDrawingBounds = sourceBounds ?? { minX: 0, minY: 0, maxX: asset.width, maxY: asset.height }
    const started = await store.startUnderlayTracing({
      floorId,
      drawing: file,
      previewUrl: asset.previewUrl,
      previewBounds,
      sourcePlan: sourceBounds ? sourcePlan : null,
      keepExistingZones,
    })
    if (started && isCurrent()) await navigateTo({ path: '/canvas', query: { mode: 'overview', entry: 'trace', floorId } })
  } catch (error) {
    if (isCurrent()) uploadError.value = error instanceof Error ? error.message : '准备描摹底图失败'
  } finally {
    isPreparingTrace.value = false
  }
}

function adjustZoom(delta: number) {
  previewZoom.value = Math.min(400, Math.max(40, previewZoom.value + delta))
}

function resetPreviewView() {
  previewZoom.value = 100
  previewPan.x = 0
  previewPan.y = 0
}

function onPreviewWheel(e: WheelEvent) {
  adjustZoom(e.deltaY < 0 ? 12 : -12)
}

function onPreviewPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  const el = e.currentTarget as HTMLElement | null
  el?.setPointerCapture?.(e.pointerId)
  isDraggingPreview.value = true
  previewDragOrigin = { x: e.clientX, y: e.clientY, panX: previewPan.x, panY: previewPan.y }
}

function onPreviewPointerMove(e: PointerEvent) {
  if (!isDraggingPreview.value) return
  previewPan.x = previewDragOrigin.panX + (e.clientX - previewDragOrigin.x)
  previewPan.y = previewDragOrigin.panY + (e.clientY - previewDragOrigin.y)
}

function onPreviewPointerUp(e: PointerEvent) {
  if (!isDraggingPreview.value) return
  const el = e.currentTarget as HTMLElement | null
  if (el?.hasPointerCapture?.(e.pointerId)) {
    el.releasePointerCapture(e.pointerId)
  }
  isDraggingPreview.value = false
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col gap-3">
    <!-- 1. 楼层标识 + 平级模式切换（两行紧凑排布） -->
    <div class="flex flex-none flex-col gap-2">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 data-testid="drawing-workbench-floor" class="inline-flex items-center gap-1.5 rounded-full bg-accent-tint px-3 py-1 text-xs font-semibold text-accent-ink">
          {{ workspace.currentFloorName }} · 图纸与绘图
        </h2>
        <span v-if="!canEdit" class="text-xs font-semibold text-accent-ink">只读查看</span>
      </div>

      <div v-if="canEdit" role="tablist" aria-label="图纸与绘图模式" class="inline-flex w-fit overflow-hidden rounded-xl border border-line bg-white p-1">
        <button
          type="button"
          role="tab"
          data-testid="mode-tab-upload"
          :aria-selected="activeTab === 'upload'"
          :disabled="isDocumentManualFloor"
          :title="isDocumentManualFloor ? '当前楼层已选择文档手画空间，不能上传图纸' : undefined"
          class="flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition"
          :class="activeTab === 'upload'
            ? 'bg-accent text-white shadow-xs'
            : 'text-muted hover:bg-[#f8f7fa] hover:text-ink'"
          @click="activeTab = 'upload'"
        >
          <AppIcon name="upload" size="4" />
          <span>上传图纸</span>
        </button>
        <button
          type="button"
          role="tab"
          data-testid="mode-tab-manual"
          :aria-selected="activeTab === 'manual'"
          class="flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition"
          :class="activeTab === 'manual'
            ? 'bg-accent text-white shadow-xs'
            : 'text-muted hover:bg-[#f8f7fa] hover:text-ink'"
          @click="activeTab = 'manual'"
        >
          <AppIcon name="pencil" size="4" />
          <span>手动画图</span>
        </button>
      </div>
      <p v-if="isDocumentManualFloor" class="text-xs text-muted">当前楼层已选择文档手画空间，不能上传图纸；如需识别，请清空楼层数据后重选。</p>
    </div>

    <input
      v-if="canEdit"
      ref="fileInput"
      type="file"
      :disabled="uploadBusy || isDocumentManualFloor"
      aria-label="上传一张办公图纸"
      accept=".pdf,.png,.jpg,.jpeg,.dwg,.dxf"
      hidden
      @change="onFileChange"
    >

    <!-- 2. 主体两栏：左窄通高一体卡片 + 右宽展示区 -->
    <div class="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[290px_1fr]">
      <!-- 左栏 -->
      <aside class="flex h-full min-h-0 flex-col gap-4 overflow-auto rounded-2xl border border-line bg-white p-4">
        <!-- Tab 1: 上传图纸左栏 -->
        <template v-if="!canEdit || activeTab === 'upload'">
          <div class="flex flex-col gap-3">
            <div
              v-if="canEdit"
              role="button"
              :tabindex="uploadBusy ? -1 : 0"
              :aria-disabled="uploadBusy"
              class="flex min-h-[156px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-accent-line bg-[#faf9fc] px-3 py-4 text-center transition hover:border-accent hover:bg-accent-tint/50"
              @click="!uploadBusy && fileInput?.click()"
              @keydown.enter.prevent="!uploadBusy && fileInput?.click()"
              @keydown.space.prevent="!uploadBusy && fileInput?.click()"
              @drop.prevent="onDrop"
              @dragover.prevent
            >
              <div class="grid h-10 w-10 place-items-center rounded-full bg-accent-tint text-accent-ink">
                <AppIcon name="upload" size="5" />
              </div>
              <strong class="text-sm text-ink">{{ currentFile ? '点击或拖拽以更换图纸' : '点击或拖拽上传办公图纸' }}</strong>
              <span class="text-[11px] text-muted">支持单张 PDF、PNG/JPG、DWG/DXF</span>
              <div class="flex flex-wrap justify-center gap-1.5">
                <span class="rounded-md border border-line bg-white px-2 py-0.5 text-[10px] text-muted">PDF</span>
                <span class="rounded-md border border-line bg-white px-2 py-0.5 text-[10px] text-muted">PNG/JPG</span>
                <span class="rounded-md border border-line bg-white px-2 py-0.5 text-[10px] text-muted">DWG/DXF</span>
              </div>
            </div>

            <div v-if="uploadError" role="alert" class="rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-2.5 text-xs text-[#9e3a3a]">
              {{ uploadError }}
            </div>

            <!-- 当前已选文件 -->
            <div
              v-if="currentFile"
              class="flex items-center gap-2.5 rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5"
            >
              <div class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-tint text-accent-ink">
                <AppIcon :name="fileIcon(fileType(currentFile.name))" size="4" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="truncate text-xs font-semibold text-ink">{{ currentFile.name }}</div>
                <div class="text-[11px] text-muted">{{ fileLabel(fileType(currentFile.name)) }} · {{ fmtSize(currentFile.size) }}</div>
              </div>
              <label v-if="canEdit && fileType(currentFile.name) === 'PDF' && !currentFile.mock" class="flex items-center gap-1 text-[11px] text-muted">
                第
                <input
                  v-model.number="pdfPages[currentFile.name]"
                  placeholder="1"
                  type="number"
                  min="1"
                  step="1"
                  :disabled="uploadBusy || hasPendingTask"
                  :aria-label="`${currentFile.name} 识别页码`"
                  class="w-11 rounded border border-line bg-white px-1 py-0.5 text-center text-xs text-ink"
                  @click.stop
                >
                页
              </label>
              <button
                v-if="canEdit"
                type="button"
                class="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-white hover:text-[#9e3a3a]"
                :disabled="uploadBusy"
                :aria-label="`移除 ${currentFile.name}`"
                @click.stop="removeFile(currentFile.name)"
              >
                <AppIcon name="close" size="3.5" />
              </button>
            </div>

            <!-- 识别与停止轮询 -->
            <div v-if="canEdit" class="flex items-center gap-2">
              <button
                type="button"
                data-testid="recognize-drawing"
                class="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="uploadBusy || hasPendingTask || auth.sessionChangePending.value || !currentFile || !canRecognize(currentFile)"
                :title="currentFile?.mock ? '演示文件无法识别，请重新上传真实文件' : ''"
                @click="currentFile && recognizeFile(currentFile)"
              >
                <AppIcon name="fitScreen" size="4" />
                <span v-if="isParsing">{{ activeFile === currentFile?.name ? '识别中…' : '处理中…' }}</span>
                <span v-else>{{ currentFile ? recognizeLabel(currentFile.name, currentFile.mock) : '识别图纸' }}</span>
              </button>
              <button
                v-if="canStopTracking"
                type="button"
                data-testid="stop-recognition-tracking"
                class="shrink-0 rounded-xl border border-line bg-white px-3 py-2.5 text-xs font-semibold text-muted transition hover:bg-[#faf9fc] hover:text-ink"
                @click="stopTrackingDialog?.showModal()"
              >
                停止查看进度
              </button>
            </div>

            <div
              v-if="trackingPaused"
              role="status"
              data-testid="recognition-tracking-paused"
              class="rounded-xl border border-line bg-[#faf9fc] px-3 py-2 text-xs text-muted"
            >
              已停止查看进度，后台会继续识别。
            </div>
          </div>

          <div ref="recognitionPanel" class="flex flex-col gap-3">
            <h3 v-if="!canEdit" class="text-sm font-semibold text-ink">图纸识别结果</h3>
            <!-- 识别进度条 -->
            <RecognitionProgress
              v-if="isParsing || recognitionResult?.processing"
              :progress="recognitionResult?.processing"
              :pending="isParsing"
              :room-count="totalRecognizedRooms"
              :source="recognitionSource"
            />

            <!-- 识别完成概览（填补左栏重心） -->
            <div
              v-if="recognitionResult && !hasRunningResult && recognitionResult.status !== 'failed'"
              class="grid grid-cols-2 gap-2"
            >
              <div class="rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5">
                <div class="text-[11px] text-muted">识别空间</div>
                <div class="mt-0.5 text-base font-bold text-ink tabular-nums">{{ totalRecognizedRooms }} 个</div>
              </div>
              <div class="rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5">
                <div class="text-[11px] text-muted">尺寸状态</div>
                <div class="mt-0.5 text-sm font-bold" :class="recognitionResult?.unitResolution?.canonicalUnit === 'px' ? 'text-[#c97d1a]' : 'text-accent-ink'">
                  {{ recognitionResult?.unitResolution?.canonicalUnit === 'px' ? '待校准' : '已校准' }}
                </div>
              </div>
            </div>

            <details v-if="!canEdit && !hasRunningResult && recognitionResult?.rooms?.length" class="text-xs text-muted">
              <summary class="font-semibold text-ink">房间明细</summary>
              <ul class="mt-2 space-y-1">
                <li v-for="room in recognitionResult.rooms" :key="room.roomId">{{ room.label || roomTypeText(room.roomType) }}</li>
              </ul>
            </details>

            <!-- 未开始识别时的轻量流程指引 -->
            <div
              v-if="canEdit && !isParsing && !recognitionResult && !parseError && !trackingPaused"
              class="rounded-xl border border-line bg-[#faf9fc] p-3 text-[11px] text-muted space-y-2"
            >
              <div class="font-semibold text-ink">识别流程</div>
              <ol class="space-y-1.5">
                <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-white border border-line text-[10px]">1</span>上传平面图纸（PDF / 图片 / CAD）</li>
                <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-white border border-line text-[10px]">2</span>解析生成标准底图</li>
                <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-white border border-line text-[10px]">3</span>提取空间轮廓与房间名称</li>
                <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-white border border-line text-[10px]">4</span>进入空间设计校准与微调</li>
              </ol>
            </div>
            <p v-if="!canEdit && !isParsing && !recognitionResult && !parseError" class="text-xs text-muted">当前图纸暂无识别结果</p>

            <div v-if="parseError" role="alert" class="flex flex-col gap-2 rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-3 text-xs text-[#9e3a3a]">
              <div class="flex items-start gap-2">
                <AppIcon name="warning" size="4" class="mt-0.5 shrink-0" />
                <span>{{ parseError }}</span>
              </div>
            </div>
            <button
              v-if="canResumeTracking"
              ref="resumeTrackingButton"
              type="button"
              class="self-start text-xs font-semibold text-accent-ink underline"
              @click="resumeRecognition"
            >
              继续查询识别进度
            </button>
          </div>
        </template>

        <!-- Tab 2: 手动画图左栏 -->
        <template v-else>
          <div class="flex flex-col gap-3">
            <div class="text-xs font-semibold text-ink">选择手动画图起手方式</div>

            <button
              type="button"
              data-testid="manual-mode-blank"
              class="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition"
              :class="manualMode === 'blank'
                ? 'border-accent bg-accent-tint/60'
                : 'border-line bg-white hover:border-accent-line'"
              @click="manualMode = 'blank'"
            >
              <span class="text-sm font-semibold text-ink">从空白页面开始画</span>
              <span
                class="grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[10px]"
                :class="manualMode === 'blank' ? 'border-accent bg-accent text-white' : 'border-line bg-white'"
              >
                <span v-if="manualMode === 'blank'">✓</span>
              </span>
            </button>

            <button
              type="button"
              data-testid="manual-mode-trace"
              class="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition"
              :class="manualMode === 'trace'
                ? 'border-accent bg-accent-tint/60'
                : 'border-line bg-white hover:border-accent-line'"
              @click="manualMode = 'trace'"
            >
              <span class="text-sm font-semibold text-ink">垫图描摹</span>
              <span
                class="grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[10px]"
                :class="manualMode === 'trace' ? 'border-accent bg-accent text-white' : 'border-line bg-white'"
              >
                <span v-if="manualMode === 'trace'">✓</span>
              </span>
            </button>

            <div v-if="manualMode === 'trace'" class="mt-1 flex flex-col gap-3 border-t border-line pt-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-ink">描摹底图</span>
                <button
                  type="button"
                  class="text-xs font-semibold text-accent-ink hover:underline"
                  :disabled="uploadBusy"
                  @click="!uploadBusy && fileInput?.click()"
                >
                  {{ currentFile ? '更换图纸' : '上传图纸' }}
                </button>
              </div>

              <div v-if="currentFile" class="flex items-center gap-2.5 rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5">
                <div class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-tint text-accent-ink">
                  <AppIcon :name="fileIcon(fileType(currentFile.name))" size="4" />
                </div>
                <div class="min-w-0 flex-1">
                  <div class="truncate text-xs font-semibold text-ink">{{ currentFile.name }}</div>
                  <div class="text-[11px] text-muted">已关联当前楼层图纸 · 跳过识别直接描摹</div>
                </div>
              </div>

              <div
                v-else
                role="button"
                :tabindex="uploadBusy ? -1 : 0"
                :aria-disabled="uploadBusy"
                class="flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-accent-line bg-[#faf9fc] px-3 py-4 text-center transition hover:border-accent hover:bg-accent-tint/50"
                @click="!uploadBusy && fileInput?.click()"
                @keydown.enter.prevent="!uploadBusy && fileInput?.click()"
                @keydown.space.prevent="!uploadBusy && fileInput?.click()"
                @drop.prevent="onDrop"
                @dragover.prevent
              >
                <AppIcon name="upload" size="5" class="text-accent-ink" />
                <span class="text-xs font-semibold text-ink">点击或拖拽上传底图（推荐 PNG/JPG）</span>
              </div>

              <div v-if="uploadError" role="alert" class="rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-2.5 text-xs text-[#9e3a3a]">
                {{ uploadError }}
              </div>

              <div v-if="needsPdfOrCadPreviewHint" class="rounded-xl border border-[#f1d7ad] bg-[#fffaf1] p-2.5 text-[11px] leading-relaxed text-[#8b6b42]">
                PNG/JPG 可直接免识别垫图描摹；当前 PDF/CAD 需先在「上传图纸」中触发一次解析以生成标准底图。
              </div>

              <div v-if="store.zones.length > 0" class="rounded-xl border border-line bg-[#faf9fc] p-3 space-y-2">
                <div class="text-xs font-semibold text-ink">当前楼层已有 {{ store.zones.length }} 个空间</div>
                <label class="flex cursor-pointer items-center gap-2 text-xs text-ink">
                  <input v-model="traceKeepExisting" type="radio" :value="true" :disabled="!traceCanKeepExisting" class="accent-[var(--accent)]">
                  <span>保留现有空间，对照底图继续补画</span>
                </label>
                <label class="flex cursor-pointer items-center gap-2 text-xs text-ink">
                  <input v-model="traceKeepExisting" type="radio" :value="false" class="accent-[var(--accent)]">
                  <span>清空现有空间，纯底图重新描摹</span>
                </label>
                <p v-if="!traceCanKeepExisting" class="text-[11px] text-muted">底图与现有空间的来源或坐标范围不一致。请使用原底图，或选择清空后重新描摹。</p>
              </div>
            </div>
          </div>

          <div class="mt-auto border-t border-line pt-3 text-[11px] text-muted">
            当前楼层：{{ workspace.currentFloorName }} · 统一毫米坐标
          </div>
        </template>
      </aside>

      <!-- 右栏：图纸预览区 + 底部跳转 -->
      <section class="flex min-h-0 flex-col gap-3">
        <div class="relative flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-white">
          <!-- 预览缩放控件 -->
          <div
            v-if="!(activeTab === 'manual' && manualMode === 'blank') && displayPreviewUrl"
            class="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-lg border border-line bg-white/95 p-1 shadow-sm"
          >
            <button type="button" class="h-7 w-7 rounded text-xs font-semibold hover:bg-[#f4f2f7]" title="放大" @click="adjustZoom(15)">+</button>
            <button type="button" class="h-7 w-7 rounded text-xs font-semibold hover:bg-[#f4f2f7]" title="缩小" @click="adjustZoom(-15)">-</button>
            <button type="button" class="rounded px-2 py-1 text-[11px] font-medium text-muted hover:bg-[#f4f2f7] hover:text-ink" @click="resetPreviewView">
              适应视图 ({{ previewZoom }}%)
            </button>
          </div>

          <!-- 空白画布预览 -->
          <div
            v-if="activeTab === 'manual' && manualMode === 'blank'"
            class="flex flex-1 flex-col items-center justify-center gap-4 bg-[#faf9fc] p-6 text-center"
            style="background-image: linear-gradient(to right, rgba(124, 58, 237, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(124, 58, 237, 0.06) 1px, transparent 1px); background-size: 28px 28px;"
          >
            <div class="flex h-44 w-full max-w-[440px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-accent bg-accent-tint/40 px-6">
              <span class="text-base font-bold text-accent-ink">{{ workspace.currentFloorName }} · 空白毫米画布</span>
              <span class="text-xs text-muted">自由绘制房间轮廓，画完直接用于家具排版、选品与效果图</span>
            </div>
            <div class="flex flex-wrap justify-center gap-2 text-[11px] text-muted">
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">矩形快画</span>
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">多边形描边</span>
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">数值改尺寸</span>
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">空间模板</span>
            </div>
          </div>

          <!-- 图纸图片预览（支持鼠标滚轮缩放 & 左键拖动平移） -->
          <div
            v-else-if="displayPreviewUrl"
            class="flex min-h-0 flex-1 select-none items-center justify-center overflow-hidden bg-[#faf9fc] p-4"
            :class="isDraggingPreview ? 'cursor-grabbing' : 'cursor-grab'"
            @wheel.prevent="onPreviewWheel"
            @pointerdown="onPreviewPointerDown"
            @pointermove="onPreviewPointerMove"
            @pointerup="onPreviewPointerUp"
            @pointercancel="onPreviewPointerUp"
          >
            <img
              :src="displayPreviewUrl"
              :alt="displayPreviewAlt"
              draggable="false"
              class="pointer-events-none max-h-full max-w-full rounded-lg object-contain"
              :class="isDraggingPreview ? '' : 'transition-transform duration-75'"
              :style="{ transform: `translate(${previewPan.x}px, ${previewPan.y}px) scale(${previewZoom / 100})`, transformOrigin: 'center center' }"
            >
          </div>

          <!-- 无图预览占位 -->
          <div v-else class="flex flex-1 flex-col items-center justify-center gap-2 bg-[#faf9fc] p-8 text-center text-xs text-muted">
            <AppIcon name="photo" size="8" class="text-muted/70" />
            <template v-if="currentFile">
              <strong class="text-sm text-ink">{{ currentFile.name }} 已就绪</strong>
              <span>
                {{ activeTab === 'upload'
                  ? '点击左侧「识别图纸」开始解析，或切换「手动画图 → 垫图描摹」'
                  : '请先在「上传图纸」中触发一次解析以生成底图，或直接上传 PNG/JPG 图片' }}
              </span>
            </template>
            <template v-else>
              <strong class="text-sm text-ink">图纸预览区</strong>
              <span>上传 PDF、PNG/JPG 或 CAD 图纸后，将在这里实时展示图纸与识别结果</span>
            </template>
          </div>
        </div>

        <!-- 底部统一入口栏 -->
        <div class="flex flex-none flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white px-4 py-3">
          <template v-if="!canEdit || activeTab === 'upload'">
            <span class="text-xs text-muted">{{ canEdit ? uploadSummaryHint : '可查看已保存的图纸和空间' }}</span>
            <button
              v-if="canEdit && activeTrace && recognitionResult?.rooms?.length && !hasRunningResult && recognitionResult.status !== 'failed'"
              type="button" class="px-3 py-2 text-xs font-semibold text-accent-ink underline" :disabled="uploadBusy"
              @click="applyRecognitionToCanvas"
            >应用识别结果</button>
            <button
              type="button"
              data-testid="enter-space-design"
              :disabled="!canOpenCurrentDrawing"
              :title="canOpenCurrentDrawing ? undefined : '请先上传并识别当前图纸'"
              class="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
              @click="enterCurrentDrawing"
            >
              <span>进入空间设计</span>
              <AppIcon name="arrowRight" size="4" />
            </button>
          </template>

          <template v-else-if="manualMode === 'blank'">
            <span class="text-xs text-muted">将进入空白毫米画布，并自动激活「画新空间」工具</span>
            <button
              type="button"
              data-testid="start-hand-drawing"
              :disabled="uploadBusy"
              class="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
              @click="startHandDrawing"
            >
              <span>进入空间设计</span>
              <AppIcon name="arrowRight" size="4" />
            </button>
          </template>

          <template v-else>
            <span class="text-xs text-muted">
              {{ canStartUnderlayTracing ? '底图已就绪，进入空间设计后校准比例即可沿图描摹' : '请先在左侧准备可描摹的图纸底图' }}
            </span>
            <button
              type="button"
              data-testid="start-underlay-tracing"
              :disabled="!canStartUnderlayTracing"
              class="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
              @click="startUnderlayTracing"
            >
              <span>{{ isPreparingTrace ? '正在准备底图…' : '进入空间设计（垫图描摹）' }}</span>
              <AppIcon name="arrowRight" size="4" />
            </button>
          </template>
        </div>
      </section>
    </div>

    <dialog
      ref="stopTrackingDialog"
      aria-labelledby="stop-recognition-tracking-title"
      data-testid="stop-recognition-tracking-dialog"
      class="m-auto w-11/12 max-w-sm rounded-2xl border border-line bg-white p-0 text-ink shadow-xl backdrop:bg-black/35"
      @click.self="stopTrackingDialog?.close()"
    >
      <div class="space-y-4 p-5">
        <h3 id="stop-recognition-tracking-title" class="text-sm font-bold">停止查看进度？</h3>
        <p class="text-xs leading-relaxed text-muted">「{{ activeFile || currentFile?.name || '当前图纸' }}」会在后台继续识别。稍后可继续查询同一任务。</p>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            autofocus
            class="rounded-xl border border-line bg-white px-4 py-2 text-xs font-semibold transition hover:bg-[#f8f7fa]"
            @click="stopTrackingDialog?.close()"
          >
            继续查看
          </button>
          <button
            type="button"
            class="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-ink"
            @click="confirmStopRecognitionTracking"
          >
            停止查看进度
          </button>
        </div>
      </div>
    </dialog>
  </div>
</template>
