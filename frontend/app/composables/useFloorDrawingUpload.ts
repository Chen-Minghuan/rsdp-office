import type { CartItem, ProjectFile } from '~/types/office'
import type { FloorPlanAnalysisResponse } from '~/types/floorPlan'
import { drawingFileDescriptor, drawingFileKind, isRecognizableDrawing } from '~/utils/drawingUpload'
import { backupFloorFile, deleteFloorFile, loadFloorFile, persistFloorFile } from '~/utils/floorFileStorage'
import { drawingMatchesPlan, recognitionRunning } from '~/utils/drawingContext'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { clearRecognitionTask, recognitionTaskStorageKey, type StoredRecognitionTask } from '~/utils/recognitionTask'
import { canvasSnapshotFingerprint } from '~/utils/overwriteGuard'
import { createUuid } from '~/utils/uuid'

export const OVERWRITE_CONFLICT_MESSAGE = '画布已被其他成员修改，请核对最新画布后重新确认是否覆盖'

type OfficeStore = ReturnType<typeof useOfficeStore>
type OfficeApi = ReturnType<typeof useOfficeApi>
type RemoteCanvas = Awaited<ReturnType<OfficeApi['loadCanvas']>>
type OverwriteFailure = {
  ok: false
  conflict: boolean
  error: string
  remoteBaseline?: string
  remoteCanvas?: RemoteCanvas
  remoteCart?: CartItem[]
  localRevision?: number
}
export type OverwriteGuardResult =
  | { ok: true; expectedCanvasRevision: number }
  | OverwriteFailure

/** 总览与画布页共用同一覆盖基线核验，避免恢复入口绕过远端内容检查。 */
export async function verifyFloorOverwriteBaseline(
  store: OfficeStore,
  api: OfficeApi,
  floorId: string,
  baseline: string | null | undefined,
): Promise<OverwriteGuardResult> {
  if (!baseline) return { ok: false, conflict: true, error: OVERWRITE_CONFLICT_MESSAGE }
  if (!await store.flushPendingCanvasSave()) {
    return { ok: false, conflict: false, error: '本地画布尚未保存成功，请稍后重试' }
  }
  const localRevision = store.canvasRevision
  let remote: RemoteCanvas
  let cart: CartItem[]
  try {
    [remote, cart] = await Promise.all([api.loadCanvas(floorId), api.loadCart(floorId)])
  } catch (error) {
    return { ok: false, conflict: false, error: error instanceof Error && error.message ? error.message : '无法核对最新画布，请稍后重试' }
  }
  // 远端尚无画布时不存在他人内容可被覆盖；提交仍受服务端最新修订校验约束。
  if (!remote) return { ok: true, expectedCanvasRevision: 1 }
  const remoteBaseline = canvasSnapshotFingerprint({
    objects: remote.objects,
    cart,
    files: remote.files,
    blank: remote.blank,
  })
  if (remoteBaseline !== baseline) {
    return { ok: false, conflict: true, error: OVERWRITE_CONFLICT_MESSAGE, remoteBaseline, remoteCanvas: remote, remoteCart: cart, localRevision }
  }
  store.adoptRemoteCanvasContext(floorId, { revision: remote.revision, schemeToken: remote.schemeToken ?? null })
  return { ok: true, expectedCanvasRevision: remote.revision }
}

/**
 * 当前楼层的图纸上传与识别流程，供项目总览使用。
 * 原图保存在当前楼层的 IndexedDB 中，识别任务可在页面切换或刷新后通过 sessionStorage 恢复。
 */
export function useFloorDrawingUpload(options: {
  canEdit: Ref<boolean>
  auditView: Ref<boolean>
  autoRecognize?: boolean
  autoApplyRecognition?: boolean
  uploadBlocked?: Ref<boolean>
}) {
  const store = useOfficeStore()
  const api = useOfficeApi()
  const auth = useAuth()
  const floorPlanApi = useFloorPlanApi()
  const activityVersion = useProjectActivityVersion()

  const state = reactive({
    isUploading: false,
    isApplying: false,
    isParsing: false,
    uploadError: null as string | null,
    parseError: null as string | null,
    recognitionResult: null as FloorPlanAnalysisResponse | null,
    activeFile: null as string | null,
    recognitionSource: null as 'cad' | 'vision' | null,
    analysisId: null as string | null,
    pdfPages: {} as Record<string, number>,
    trackingPaused: false,
    localPreviewUrl: null as string | null,
    zoneOverwritePending: false,
    zoneOverwritePhase: null as 'before' | 'after' | null,
    zoneOverwriteError: null as string | null,
    zoneOverwriteTargetDrawingId: null as string | null,
    overwriteZonesConfirmed: false,
    /** 用户确认覆盖时的画布内容指纹；远端内容变化时须重新确认。 */
    overwriteBaseline: null as string | null,
    recognitionPreviousAnalysisId: undefined as string | undefined,
    recognitionPreviousAnalysisPageNumber: undefined as number | undefined,
    /** 覆盖前画布所绑定图纸的快照，用于覆盖被撤销后恢复图纸、识别记录与画布的一致性。 */
    designFilesBeforeOverwrite: null as ProjectFile[] | null,
  })

  const fileMap = new Map<string, File>()
  let recognitionSequence = 0
  let recognitionPoll: ReturnType<typeof setTimeout> | undefined
  let recognitionQuery: AbortController | null = null
  let disposed = false
  let autoApplyAnalysisId: string | null = null

  const taskStorageKey = () => recognitionTaskStorageKey(auth.storageScope.value, api.projectId)

  type RecognitionTask = StoredRecognitionTask

  function cloneDrawingFiles(files: ProjectFile[]): ProjectFile[] {
    return files.map(file => ({ ...file, ...(file.trace ? { trace: { ...file.trace } } : {}) }))
  }

  function sameDrawingFile(left: ProjectFile, right: ProjectFile) {
    return left.drawingId && right.drawingId
      ? left.drawingId === right.drawingId
      : left.name === right.name && left.size === right.size
  }

  function drawingBelongsToCurrentCanvas(file: ProjectFile) {
    const plan = store.floorPlan
    if (!plan) return false
    if (plan.sourceDrawingId && file.drawingId) return plan.sourceDrawingId === file.drawingId
    if (plan.analysisId && (file.analysisId === plan.analysisId || file.appliedAnalysisId === plan.analysisId)) return true
    return drawingMatchesPlan(file, plan)
  }

  function captureDesignFilesBeforeOverwrite() {
    if (state.designFilesBeforeOverwrite?.length) return
    if (!store.floorPlan && !store.zones.length) return
    state.designFilesBeforeOverwrite = cloneDrawingFiles(store.files)
  }

  function localCanvasFingerprint() {
    return canvasSnapshotFingerprint({
      objects: store.objects,
      cart: store.cart,
      files: store.files,
      blank: store.blank,
    })
  }

  function patchStoredTask(patch: Partial<RecognitionTask>) {
    try {
      const key = taskStorageKey()
      const raw = sessionStorage.getItem(key)
      if (!raw) return
      const stored = JSON.parse(raw) as RecognitionTask | null
      if (!stored || stored.analysisId !== state.analysisId || stored.projectId !== api.projectId) return
      sessionStorage.setItem(key, JSON.stringify({ ...stored, ...patch }))
    } catch { /* 当前会话内仍保留内存中的覆盖基线。 */ }
  }

  function ensureOverwriteBaseline() {
    if (state.overwriteBaseline) return
    state.overwriteBaseline = localCanvasFingerprint()
    patchStoredTask({ overwriteBaseline: state.overwriteBaseline })
  }

  function revokeLocalPreview() {
    if (state.localPreviewUrl) {
      URL.revokeObjectURL(state.localPreviewUrl)
      state.localPreviewUrl = null
    }
  }

  function syncLocalPreview() {
    revokeLocalPreview()
    const current = store.files[0]
    if (!current || drawingFileKind(current.name) !== 'IMAGE') return
    const raw = fileMap.get(current.name)
    if (raw) state.localPreviewUrl = URL.createObjectURL(raw)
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
    state.trackingPaused = false
    clearRecognitionTask(auth.storageScope.value, api.projectId)
  }

  function resetZoneOverwriteDialog() {
    state.zoneOverwritePending = false
    state.zoneOverwritePhase = null
    state.zoneOverwriteError = null
    state.zoneOverwriteTargetDrawingId = null
  }

  function resetRecognitionView() {
    autoApplyAnalysisId = null
    state.activeFile = null
    state.recognitionResult = null
    state.recognitionSource = null
    state.analysisId = null
    state.parseError = null
    state.trackingPaused = false
    state.overwriteZonesConfirmed = false
    state.overwriteBaseline = null
    resetZoneOverwriteDialog()
    state.recognitionPreviousAnalysisId = undefined
    state.recognitionPreviousAnalysisPageNumber = undefined
  }

  const currentFile = computed(() => store.files[0] ?? null)
  const readOnly = computed(() => options.auditView.value || !options.canEdit.value)

  const hasRunningResult = computed(() => recognitionRunning(state.recognitionResult))
  const hasPendingTask = computed(() => !!state.analysisId && (!state.recognitionResult || hasRunningResult.value))
  const canStopTracking = computed(() => options.canEdit.value && state.isParsing && hasPendingTask.value)
  const canResumeTracking = computed(() => !state.isParsing && hasPendingTask.value
    && (state.trackingPaused || !!state.parseError))
  const busy = computed(() => state.isParsing || state.isUploading || state.isApplying)
  const recognizeDisabled = computed(() => busy.value || hasPendingTask.value || auth.sessionChangePending.value
    || !currentFile.value || !isRecognizableDrawing(currentFile.value.name))

  const totalRecognizedRooms = computed(() => {
    if (!state.recognitionResult || hasRunningResult.value || state.recognitionResult.status === 'failed') return 0
    return (state.recognitionResult.rooms?.length || 0) + (state.recognitionResult.unnamedRegions?.length || 0)
  })

  const activeTrace = computed(() => {
    const plan = store.floorPlan
    return plan?.inputMode === 'manual' && plan.analysisId.startsWith('TRACE-')
      && drawingMatchesPlan(store.files[0], plan)
  })

  async function pollRecognition(id: string, ticket: number) {
    if (disposed || ticket !== recognitionSequence || state.analysisId !== id) return
    recognitionPoll = undefined
    const floorId = api.projectId
    const generation = auth.sessionGeneration.value
    const drawing = currentFile.value
    const readingOnly = readOnly.value
    const isCurrent = () => !disposed && ticket === recognitionSequence && state.analysisId === id
      && api.projectId === floorId && store.workspaceId === floorId && auth.sessionGeneration.value === generation
      && !auth.sessionChangePending.value && readOnly.value === readingOnly && savedAnalysisId.value === id
      && (drawing?.drawingId ? currentFile.value?.drawingId === drawing.drawingId : currentFile.value === drawing)
    const controller = new AbortController()
    recognitionQuery = controller
    try {
      const detail = await floorPlanApi.getFloorPlan(id, undefined, controller.signal)
      if (!isCurrent()) return
      if (detail.analysisId !== id || (detail.projectId && detail.projectId !== floorId)) {
        throw new Error('识别结果与当前楼层图纸不一致')
      }
      state.recognitionResult = detail
      if (detail.status === 'failed') {
        state.parseError = detail.errorMessage || '图纸识别失败'
        state.isParsing = false
        // 失败任务仍属于当前图纸；保留任务与覆盖基线，刷新后可继续查询或显式重新识别。
        return
      }
      if (recognitionRunning(detail)) {
        recognitionPoll = setTimeout(() => pollRecognition(id, ticket), 1000)
      } else {
        state.isParsing = false
        if (!readingOnly) activityVersion.value++
        let keepTask = false
        if (options.autoApplyRecognition && autoApplyAnalysisId === id && !readingOnly) {
          if (store.zones.length) {
            if (!detail.rooms?.length) {
              state.parseError = '当前图纸未识别出可用空间，请重新识别'
            } else if (state.overwriteZonesConfirmed) {
              // 覆盖任务保留到真实应用成功；保存失败或刷新后可继续应用同一结果。
              keepTask = true
              void applyOverwriteRecognition(id, detail, drawing, ticket, floorId, generation)
            } else {
              // 识别完成但未事先确认覆盖：等待用户确认，取消时丢弃结果并恢复原识别绑定。
              keepTask = true
              ensureOverwriteBaseline()
              state.zoneOverwriteError = null
              state.zoneOverwritePhase = 'after'
              state.zoneOverwriteTargetDrawingId = drawing.drawingId || null
              state.zoneOverwritePending = true
            }
          } else if (store.objects.length || store.floorPlan || store.blank) {
            state.parseError = '识别已完成；为保护现有设计编辑，未自动应用。'
          } else {
            void applyRecognitionToCanvas()
          }
        }
        if (!readingOnly && !keepTask) clearRecognitionTask(auth.storageScope.value, floorId)
      }
    } catch (error) {
      if (!isCurrent()) return
      state.parseError = (error instanceof Error ? error.message : '任务查询失败') + '；可继续查询，无需重新识别。'
      state.isParsing = false
    } finally {
      if (recognitionQuery === controller) recognitionQuery = null
    }
  }

  function setTrackingPaused(paused: boolean) {
    state.trackingPaused = paused
    if (!options.canEdit.value) return
    const key = taskStorageKey()
    try {
      const task = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (task && task.analysisId === state.analysisId) {
        sessionStorage.setItem(key, JSON.stringify({ ...task, trackingPaused: paused }))
      }
    } catch { /* The current view can stop or resume even if session storage is unavailable. */ }
  }

  function resumeRecognition() {
    if (!state.analysisId) return
    stopRecognitionPolling()
    if (state.trackingPaused) setTrackingPaused(false)
    state.parseError = null
    state.isParsing = true
    void pollRecognition(state.analysisId, recognitionSequence)
  }

  const savedAnalysisId = computed(() => {
    const drawing = store.files[0]
    if (!drawing) return undefined
    if (drawing.analysisId) return drawing.analysisId
    const plan = store.floorPlan
    if (!drawing.drawingId && plan?.inputMode !== 'manual' && drawingMatchesPlan(drawing, plan)) return plan?.analysisId
  })

  const currentRecognitionResult = computed(() => {
    const result = state.recognitionResult
    if (!store.initialized || store.workspaceId !== api.projectId || !result || result.analysisId !== savedAnalysisId.value
      || (result.projectId && result.projectId !== api.projectId)) return null
    return result
  })

  onMounted(() => {
    watch([() => api.projectId, () => auth.storageScope.value, () => auth.sessionGeneration.value], () => {
      state.designFilesBeforeOverwrite = null
    }, { immediate: true })
    watch([readOnly, () => store.initialized, () => api.projectId, savedAnalysisId, () => currentFile.value?.drawingId, auth.sessionGeneration],
      ([readingOnly, ready, floorId, id]) => {
        if (!readingOnly) return
        stopRecognitionPolling()
        resetRecognitionView()
        state.isParsing = false
        state.uploadError = null
        state.analysisId = ready && floorId === store.workspaceId ? id ?? null : null
        if (!state.analysisId) return
        const plan = store.floorPlan
        if (plan?.analysisId === state.analysisId && (!plan.projectId || plan.projectId === floorId)
          && !recognitionRunning(plan) && plan.status !== 'failed') {
          state.recognitionResult = plan
          return
        }
        resumeRecognition()
      }, { immediate: true })

    watch([() => store.initialized, readOnly, () => api.projectId, auth.sessionGeneration], ([ready, readingOnly]) => {
      if (readingOnly) return
      stopRecognitionPolling()
      resetRecognitionView()
      state.isParsing = false
      state.uploadError = null
      if (!ready) return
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
        projectId: floorId, pageNumber: drawing.analysisPageNumber ?? 1,
        source: drawingFileKind(drawing.name) === 'CAD' ? 'cad' : 'vision',
      } : null
      if (!task) return
      if (storedMatches && (!drawing.drawingId || drawing.analysisId !== task.analysisId)) {
        const bound = { ...drawing, drawingId: drawing.drawingId || createUuid(), analysisId: task.analysisId, analysisPageNumber: task.pageNumber }
        store.$patch({ files: [bound], canvasRevision: store.canvasRevision + 1 })
        store.schedulePersist()
        task.drawingId = bound.drawingId
      }
      state.activeFile = task.name
      state.pdfPages[task.name] = task.pageNumber
      state.analysisId = task.analysisId
      if (storedMatches && task.autoApply) autoApplyAnalysisId = task.analysisId
      state.overwriteBaseline = storedMatches && typeof task.overwriteBaseline === 'string' && task.overwriteBaseline
        ? task.overwriteBaseline : null
      state.overwriteZonesConfirmed = storedMatches && task.overwriteZones === true && !!state.overwriteBaseline
      state.recognitionSource = task.source
      state.trackingPaused = task.trackingPaused === true
      state.recognitionPreviousAnalysisId = storedMatches ? task.previousAnalysisId : undefined
      state.recognitionPreviousAnalysisPageNumber = storedMatches ? task.previousAnalysisPageNumber : undefined
      state.designFilesBeforeOverwrite = storedMatches && Array.isArray(task.previousFiles) && task.previousFiles.length
        ? cloneDrawingFiles(task.previousFiles)
        : null
      const plan = store.floorPlan
      if (!storedMatches && plan?.analysisId === task.analysisId && !recognitionRunning(plan) && plan.status !== 'failed') {
        state.recognitionResult = plan
        return
      }
      try { sessionStorage.setItem(key, JSON.stringify(task)) } catch { /* In-memory tracking is still available. */ }
      if (!state.trackingPaused) resumeRecognition()
    }, { immediate: true })

    watch([options.canEdit, () => store.initialized, () => store.files[0]], async ([editable, ready, drawing], _, onCleanup) => {
      if (!editable || !ready || !drawing || drawing.mock || drawingFileKind(drawing.name) !== 'IMAGE') {
        revokeLocalPreview()
        return
      }
      if (fileMap.has(drawing.name) && state.localPreviewUrl) return
      let cancelled = false
      onCleanup(() => { cancelled = true })
      try {
        const restored = await loadFloorFile(drawing.name, auth.storageScope.value, api.projectId, drawing.drawingId)
        if (disposed || cancelled || !restored) return
        fileMap.set(drawing.name, restored)
        syncLocalPreview()
      } catch { /* Saved recognition and trace previews remain available. */ }
    }, { immediate: true })
  })

  onBeforeUnmount(() => {
    disposed = true
    stopRecognitionPolling()
    revokeLocalPreview()
  })

  async function acceptDrawing(list: FileList | null) {
    if (options.uploadBlocked?.value) {
      state.uploadError = '当前楼层已选择文档手画空间，不能再上传图纸；如需识别，请清空楼层数据后重选'
      return
    }
    if (!options.canEdit.value || !list?.length || busy.value) return
    state.uploadError = null
    if (list.length !== 1) {
      state.uploadError = '一次只能上传一张图纸，请只选择一个文件。'
      return
    }
    const file = list[0]!
    const previousDrawing = store.files[0]
    const floorId = api.projectId
    const scope = auth.storageScope.value
    if (previousDrawing && !state.designFilesBeforeOverwrite?.length && drawingBelongsToCurrentCanvas(previousDrawing)) {
      state.designFilesBeforeOverwrite = cloneDrawingFiles(store.files)
    }
    const retainPreviousFile = !!previousDrawing
      && !!state.designFilesBeforeOverwrite?.some(file => sameDrawingFile(file, previousDrawing))
    state.isUploading = true
    let drawing: ProjectFile | undefined
    try {
      drawing = drawingFileDescriptor(file)
      forgetRecognitionTask()
      // 替换图纸属于一次明确的画布变更：推进本地修订，避免整页刷新时被旧远端画布回覆盖。
      store.$patch({ files: [drawing], canvasRevision: store.canvasRevision + 1 })
      store.schedulePersist()
      fileMap.clear()
      fileMap.set(file.name, file)
      syncLocalPreview()
      resetRecognitionView()
      for (const name of Object.keys(state.pdfPages)) delete state.pdfPages[name]
      await persistFloorFile(file, scope, floorId, drawing.drawingId)
      if (previousDrawing && !retainPreviousFile
        && (previousDrawing.drawingId !== drawing.drawingId || previousDrawing.name !== drawing.name)) {
        await deleteFloorFile(previousDrawing.name, scope, floorId, previousDrawing.drawingId)
      }
      if (previousDrawing && retainPreviousFile
        && (previousDrawing.drawingId !== drawing.drawingId || previousDrawing.name !== drawing.name)) {
        const previousRaw = await loadFloorFile(previousDrawing.name, scope, floorId, previousDrawing.drawingId)
        if (previousRaw) await backupFloorFile(previousRaw, scope, floorId, previousDrawing.drawingId)
        await deleteFloorFile(previousDrawing.name, scope, floorId, previousDrawing.drawingId)
      }
    } catch (error) {
      state.uploadError = error instanceof Error ? error.message : '上传图纸失败'
    } finally {
      state.isUploading = false
    }
    if (drawing && options.autoRecognize && options.canEdit.value && !state.uploadError
      && drawingFileKind(drawing.name) !== 'PDF'
      && store.files[0]?.drawingId === drawing.drawingId) {
      await recognizeFile(drawing)
    }
  }

  async function onDrop(e: DragEvent) {
    if (!options.canEdit.value) return
    await acceptDrawing(e.dataTransfer?.files || null)
  }

  async function removeFile(name: string) {
    if (!options.canEdit.value || busy.value) return
    state.isUploading = true
    state.uploadError = null
    try {
      const drawingId = store.files.find(file => file.name === name)?.drawingId
      forgetRecognitionTask()
      store.removeFile(name)
      fileMap.delete(name)
      syncLocalPreview()
      if (state.activeFile === name) resetRecognitionView()
      await deleteFloorFile(name, auth.storageScope.value, api.projectId, drawingId)
    } finally {
      state.isUploading = false
    }
  }

  /** 已有空间时先确认覆盖，再开始识别；无空间时直接开始。 */
  function requestRecognition(file: ProjectFile) {
    if (options.uploadBlocked?.value) {
      state.parseError = '当前楼层已选择文档手画空间，不能再上传图纸；如需识别，请清空楼层数据后重选'
      return
    }
    if (!options.canEdit.value || busy.value || hasPendingTask.value) return
    if (auth.sessionChangePending.value) {
      state.parseError = '正在核对登录账号，请稍候重试。'
      return
    }
    if (!api.projectId) {
      state.parseError = '请先选择项目和楼层，再识别图纸'
      return
    }
    if (store.zones.some(zone => zone.locked)) {
      state.parseError = '存在已锁定空间，请先解锁后再清空并识别'
      return
    }
    if (store.zones.length) {
      state.parseError = null
      state.zoneOverwriteError = null
      state.zoneOverwritePhase = 'before'
      state.zoneOverwriteTargetDrawingId = file.drawingId || null
      state.zoneOverwritePending = true
      return
    }
    void recognizeFile(file)
  }

  async function recognizeFile(file: ProjectFile, recognizeOptions: { overwriteZones?: boolean } = {}) {
    if (options.uploadBlocked?.value) {
      state.parseError = '当前楼层已选择文档手画空间，不能再上传图纸；如需识别，请清空楼层数据后重选'
      return
    }
    if (!options.canEdit.value || busy.value || hasPendingTask.value) return
    if (auth.sessionChangePending.value) {
      state.parseError = '正在核对登录账号，请稍候重试。'
      return
    }
    const floorId = api.projectId
    const scope = auth.storageScope.value
    const generation = auth.sessionGeneration.value
    if (!floorId) {
      state.parseError = '请先选择项目和楼层，再识别图纸'
      return
    }
    if (recognizeOptions.overwriteZones && store.zones.some(zone => zone.locked)) {
      state.parseError = '存在已锁定空间，请先解锁后再清空并识别'
      return
    }
    forgetRecognitionTask()
    const ticket = recognitionSequence
    const isCurrent = () => !disposed && options.canEdit.value && ticket === recognitionSequence
      && api.projectId === floorId && store.workspaceId === floorId && auth.storageScope.value === scope
      && auth.sessionGeneration.value === generation
    state.activeFile = file.name
    state.isParsing = true
    state.parseError = null
    state.recognitionResult = null
    state.recognitionSource = null
    state.analysisId = null
    resetZoneOverwriteDialog()
    state.overwriteZonesConfirmed = recognizeOptions.overwriteZones === true && store.zones.length > 0
    state.overwriteBaseline = state.overwriteZonesConfirmed ? localCanvasFingerprint() : null
    state.recognitionPreviousAnalysisId = file.analysisId
    state.recognitionPreviousAnalysisPageNumber = file.analysisPageNumber
    captureDesignFilesBeforeOverwrite()

    try {
      let rawFile = fileMap.get(file.name)
      if (!rawFile && !file.mock) {
        rawFile = await loadFloorFile(file.name, scope, floorId, file.drawingId)
        if (!isCurrent()) return
        if (rawFile) {
          fileMap.set(file.name, rawFile)
          syncLocalPreview()
        }
      }
      if (!rawFile) {
        state.parseError = '找不到对应的文件，请重新上传'
        return
      }

      const kind = drawingFileKind(file.name)
      const isCad = kind === 'CAD'
      const pageNumber = kind === 'PDF' ? (state.pdfPages[file.name] ?? 1) : 1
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
      state.recognitionSource = isCad ? 'cad' : 'vision'
      state.analysisId = result.analysisId
      autoApplyAnalysisId = options.autoApplyRecognition ? result.analysisId : null
      // 识别开始即绑定新分析标识并推进本地修订，避免刷新后被旧远端画布覆盖或忽略进行中的任务。
      store.$patch({
        files: store.files.map(drawing => drawing === file || drawing.drawingId && drawing.drawingId === file.drawingId
          ? { ...drawing, analysisId: result.analysisId, analysisPageNumber: pageNumber } : drawing),
        canvasRevision: store.canvasRevision + 1,
      })
      store.schedulePersist()
      sessionStorage.setItem(taskStorageKey(), JSON.stringify({
        analysisId: result.analysisId, name: file.name, size: file.size,
        drawingId: file.drawingId, projectId: floorId, pageNumber, source: state.recognitionSource,
        autoApply: options.autoApplyRecognition,
        ...(state.overwriteZonesConfirmed ? {
          overwriteZones: true,
          ...(state.overwriteBaseline ? { overwriteBaseline: state.overwriteBaseline } : {}),
        } : {}),
        ...(state.recognitionPreviousAnalysisId ? { previousAnalysisId: state.recognitionPreviousAnalysisId } : {}),
        ...(state.recognitionPreviousAnalysisPageNumber !== undefined ? { previousAnalysisPageNumber: state.recognitionPreviousAnalysisPageNumber } : {}),
        ...(state.designFilesBeforeOverwrite?.length ? { previousFiles: cloneDrawingFiles(state.designFilesBeforeOverwrite) } : {}),
      }))
      await pollRecognition(result.analysisId, ticket)
    } catch (e: any) {
      if (!isCurrent()) return
      state.parseError = e?.message || '图纸识别失败'
    } finally {
      if (!recognitionPoll && ticket === recognitionSequence) state.isParsing = false
    }
  }

  async function stopTracking() {
    if (!canStopTracking.value) return
    stopRecognitionPolling()
    setTrackingPaused(true)
    state.isParsing = false
    state.parseError = null
  }

  async function applyRecognitionToCanvas() {
    if (!options.canEdit.value) return false
    if (!state.analysisId) {
      state.parseError = '尚未完成图纸分析'
      return false
    }
    if (busy.value || hasRunningResult.value || state.recognitionResult?.status === 'failed') return false
    const id = state.analysisId
    const drawing = store.files[0]
    const floorId = api.projectId
    const scope = auth.storageScope.value
    const generation = auth.sessionGeneration.value
    const ticket = recognitionSequence
    const replacingTrace = activeTrace.value
    if (!drawing || !floorId || drawing.analysisId !== id) return false
    if (replacingTrace && !window.confirm('应用识别结果将替换当前描摹稿中的空间、家具和选品。是否继续？')) return false
    const isCurrent = () => !disposed && options.canEdit.value && ticket === recognitionSequence
      && api.projectId === floorId && store.workspaceId === floorId && auth.storageScope.value === scope
      && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
    state.isApplying = true
    try {
      const detail = await floorPlanApi.getFloorPlan(id)
      if (!isCurrent() || store.files[0] !== drawing) return false
      if (detail.analysisId !== id) throw new Error('识别结果与当前图纸任务不一致，请重新识别')
      if (detail.projectId && detail.projectId !== floorId) throw new Error('识别结果不属于当前楼层')
      if (recognitionRunning(detail) || detail.status === 'failed') throw new Error('空间识别尚未完成，请稍后再应用')
      if (!detail.rooms?.length) throw new Error('当前图纸未识别出可用空间，请重新识别')
      if (replacingTrace) {
        if (!await store.replaceTraceWithRecognition(detail, floorId, drawing) || !isCurrent()) return false
      } else {
        store.importFloorPlanToZones({ ...detail, sourceDrawingId: drawing.drawingId })
      }
      state.designFilesBeforeOverwrite = null
      return true
    } catch (error) {
      if (isCurrent()) state.parseError = error instanceof Error ? error.message : '导入空间失败'
      return false
    } finally {
      state.isApplying = false
    }
  }

  type OverwriteCommitResult =
    | { ok: true }
    | OverwriteFailure

  /** 将本地待保存画布落盘后，用最新远端画布内容核对用户确认时的基线。 */
  async function verifyOverwriteBaseline(floorId: string): Promise<OverwriteGuardResult> {
    return verifyFloorOverwriteBaseline(store, api, floorId, state.overwriteBaseline)
  }

  /** 冲突时停止自动覆盖、载入可核对的最新远端内容，并等待用户显式再次确认。 */
  async function resolveOverwriteConflict(floorId: string, isCurrent: () => boolean, result: OverwriteFailure) {
    if (!isCurrent()) return
    state.overwriteZonesConfirmed = false
    state.parseError = null
    state.zoneOverwriteError = OVERWRITE_CONFLICT_MESSAGE
    state.zoneOverwritePhase = 'after'
    state.zoneOverwriteTargetDrawingId = store.files[0]?.drawingId || null
    state.zoneOverwritePending = true
    let baseline = result.remoteBaseline ?? state.overwriteBaseline ?? null
    let remote = result.remoteCanvas
    let remoteCart = result.remoteCart
    let localRevision = result.localRevision ?? store.canvasRevision
    patchStoredTask({ overwriteZones: false })
    if (!remote) {
      localRevision = store.canvasRevision
      try {
        [remote, remoteCart] = await Promise.all([api.loadCanvas(floorId), api.loadCart(floorId)])
        if (!isCurrent()) return
      } catch { /* 保留已有基线；用户再次确认前仍会重新校验远端。 */ }
    }
    if (!isCurrent()) return
    if (remote && remoteCart) {
      baseline = canvasSnapshotFingerprint({ objects: remote.objects, cart: remoteCart, files: remote.files, blank: remote.blank })
      store.adoptRemoteCanvasForOverwrite(floorId, remote, remoteCart, localRevision)
    }
    if (baseline) state.overwriteBaseline = baseline
    patchStoredTask({
      overwriteZones: false,
      ...(baseline ? { overwriteBaseline: baseline } : {}),
    })
  }

  /** 校验识别结果归属与画布基线后清空当前楼层并应用；失败返回可直接展示的原因。 */
  async function commitRecognitionOverwrite(
    id: string,
    detail: FloorPlanAnalysisResponse,
    drawing: ProjectFile,
    floorId: string,
  ): Promise<OverwriteCommitResult> {
    if (store.files[0] !== drawing) return { ok: false, conflict: false, error: '当前图纸已变更，请重新识别' }
    if (detail.analysisId !== id) return { ok: false, conflict: false, error: '识别结果与当前图纸任务不一致，请重新识别' }
    if (detail.projectId && detail.projectId !== floorId) return { ok: false, conflict: false, error: '识别结果不属于当前楼层' }
    if (recognitionRunning(detail) || detail.status === 'failed') return { ok: false, conflict: false, error: '空间识别尚未完成，请稍后再应用' }
    if (!detail.rooms?.length) return { ok: false, conflict: false, error: '当前图纸未识别出可用空间，请重新识别' }
    const guard = await verifyOverwriteBaseline(floorId)
    if (!guard.ok) return guard
    const result = await store.replaceFloorWithRecognition(
      { ...detail, sourceDrawingId: drawing.drawingId },
      floorId,
      {
        expectedCanvasRevision: guard.expectedCanvasRevision,
        ...(state.designFilesBeforeOverwrite?.length ? { previousFiles: cloneDrawingFiles(state.designFilesBeforeOverwrite) } : {}),
      },
    )
    if (!result.ok) {
      return { ok: false, conflict: result.conflict === true, error: result.error || '清空空间并应用识别结果失败，请稍后重试' }
    }
    return { ok: true }
  }

  function finishOverwriteRecognition(detail: FloorPlanAnalysisResponse, floorId: string) {
    clearRecognitionTask(auth.storageScope.value, floorId)
    autoApplyAnalysisId = null
    state.overwriteZonesConfirmed = false
    state.overwriteBaseline = null
    state.recognitionPreviousAnalysisId = undefined
    state.recognitionPreviousAnalysisPageNumber = undefined
    state.designFilesBeforeOverwrite = null
    state.parseError = null
    state.recognitionResult = detail
  }

  /** 识别完成且已确认覆盖时，清空当前楼层空间与内容并应用最新识别结果。 */
  async function applyOverwriteRecognition(
    id: string,
    detail: FloorPlanAnalysisResponse,
    drawing: ProjectFile | undefined,
    ticket: number,
    floorId: string,
    generation: string,
  ) {
    const scope = auth.storageScope.value
    const sameContext = () => !disposed && options.canEdit.value && ticket === recognitionSequence
      && api.projectId === floorId && store.workspaceId === floorId && auth.storageScope.value === scope
      && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
    state.isApplying = true
    try {
      if (!sameContext() || !drawing) return false
      const result = await commitRecognitionOverwrite(id, detail, drawing, floorId)
      if (!sameContext()) return false
      if (result.ok) {
        finishOverwriteRecognition(detail, floorId)
        return true
      }
      if (result.conflict) {
        await resolveOverwriteConflict(floorId, sameContext, result)
        return false
      }
      state.parseError = result.error
      return false
    } catch (error) {
      if (sameContext()) {
        state.parseError = error instanceof Error && error.message ? error.message : '清空空间并应用识别结果失败，请稍后重试'
      }
      return false
    } finally {
      state.isApplying = false
    }
  }

  /** 确认覆盖：开始识别前确认时启动识别并保留覆盖意图；识别完成后确认时清空并应用结果。 */
  async function confirmZoneOverwrite() {
    if (!options.canEdit.value || !state.zoneOverwritePending || state.isApplying) return
    if (state.zoneOverwritePhase === 'before') {
      const file = store.files[0]
      const targetId = state.zoneOverwriteTargetDrawingId
      if (!file || (targetId && file.drawingId !== targetId)) {
        state.zoneOverwriteError = '图纸已变更，请关闭弹窗后重新识别'
        return
      }
      if (store.zones.some(zone => zone.locked)) {
        state.zoneOverwriteError = '存在已锁定空间，请先解锁后再清空并识别'
        return
      }
      if (busy.value || hasPendingTask.value) {
        state.zoneOverwriteError = '当前正在处理识别任务，请稍候重试'
        return
      }
      resetZoneOverwriteDialog()
      await recognizeFile(file, { overwriteZones: true })
      return
    }
    const id = state.analysisId
    const drawing = store.files[0]
    const floorId = api.projectId
    const scope = auth.storageScope.value
    const generation = auth.sessionGeneration.value
    const ticket = recognitionSequence
    if (!id || !drawing || !floorId || drawing.analysisId !== id || state.isParsing || state.isUploading) {
      state.zoneOverwriteError = '识别结果已失效，请重新识别'
      return
    }
    const sameContext = () => !disposed && options.canEdit.value && ticket === recognitionSequence
      && api.projectId === floorId && store.workspaceId === floorId && auth.storageScope.value === scope
      && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
    const isCurrent = () => sameContext() && store.files[0] === drawing
    state.isApplying = true
    state.zoneOverwriteError = null
    try {
      const detail = await floorPlanApi.getFloorPlan(id)
      if (!isCurrent()) return
      const result = await commitRecognitionOverwrite(id, detail, drawing, floorId)
      if (!sameContext()) return
      if (result.ok) {
        finishOverwriteRecognition(detail, floorId)
        resetZoneOverwriteDialog()
      } else if (result.conflict) {
        await resolveOverwriteConflict(floorId, sameContext, result)
      } else {
        state.zoneOverwriteError = result.error
      }
    } catch (error) {
      if (sameContext()) {
        state.zoneOverwriteError = error instanceof Error && error.message ? error.message : '清空空间并应用识别结果失败，请稍后重试'
      }
    } finally {
      state.isApplying = false
    }
  }

  /** 取消覆盖：识别开始前取消则不启动识别；识别完成后取消则丢弃本次结果且不改动画布。 */
  function cancelZoneOverwrite() {
    if (state.isApplying) return
    if (state.zoneOverwritePhase === 'before') {
      resetZoneOverwriteDialog()
      return
    }
    const id = state.analysisId
    const previousAnalysisId = state.recognitionPreviousAnalysisId
    const previousPageNumber = state.recognitionPreviousAnalysisPageNumber
    const drawing = store.files[0]
    forgetRecognitionTask()
    resetRecognitionView()
    state.isParsing = false
    if (drawing && id && drawing.analysisId === id && drawing.appliedAnalysisId !== id) {
      const restoreAnalysisId = previousAnalysisId ?? drawing.appliedAnalysisId
      store.$patch({
        files: store.files.map(item => {
          if (item !== drawing) return item
          const next = { ...item }
          if (restoreAnalysisId) next.analysisId = restoreAnalysisId
          else delete next.analysisId
          if (previousPageNumber !== undefined) next.analysisPageNumber = previousPageNumber
          else delete next.analysisPageNumber
          return next
        }),
      })
      store.schedulePersist()
    }
  }

  function recognizedPreviewImage() {
    if (!store.initialized || store.workspaceId !== api.projectId) return null
    const detail = currentRecognitionResult.value
    if (detail?.previewUrl) return sameOriginAssetUrl(detail.previewUrl)
    if (detail?.preview?.pngBase64) return `data:image/png;base64,${detail.preview.pngBase64}`
    if (currentFile.value && drawingMatchesPlan(currentFile.value, store.floorPlan)) {
      const fallback = store.floorPlan?.previewUrl || store.floorPlan?.referenceImageUrl || store.floorPlan?.imageUrl
      if (fallback) return sameOriginAssetUrl(fallback)
    }
    return null
  }

  return reactive({
    isUploading: computed(() => state.isUploading),
    isApplying: computed(() => state.isApplying),
    isParsing: computed(() => state.isParsing),
    uploadError: computed(() => state.uploadError),
    parseError: computed(() => state.parseError),
    recognitionResult: currentRecognitionResult,
    activeFile: computed(() => state.activeFile),
    recognitionSource: computed(() => state.recognitionSource),
    analysisId: computed(() => state.analysisId),
    pdfPages: state.pdfPages,
    trackingPaused: computed(() => state.trackingPaused),
    localPreviewUrl: computed(() => state.localPreviewUrl),
    currentFile,
    busy,
    recognizeDisabled,
    hasRunningResult,
    hasPendingTask,
    canStopTracking,
    canResumeTracking,
    totalRecognizedRooms,
    activeTrace,
    acceptDrawing,
    onDrop,
    removeFile,
    requestRecognition,
    recognizeFile,
    resumeRecognition,
    stopTracking,
    applyRecognitionToCanvas,
    confirmZoneOverwrite,
    cancelZoneOverwrite,
    zoneOverwritePending: computed(() => state.zoneOverwritePending),
    zoneOverwriteError: computed(() => state.zoneOverwriteError),
    recognizedPreviewImage,
    revokeLocalPreview,
  })
}

export type FloorDrawingUpload = ReturnType<typeof useFloorDrawingUpload>
