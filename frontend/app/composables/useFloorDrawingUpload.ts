import type { ProjectFile } from '~/types/office'
import type { FloorPlanAnalysisResponse } from '~/types/floorPlan'
import { drawingFileDescriptor, drawingFileKind, isRecognizableDrawing } from '~/utils/drawingUpload'
import { backupFloorFile, deleteFloorFile, loadFloorFile, persistFloorFile } from '~/utils/floorFileStorage'
import { drawingMatchesPlan, recognitionRunning } from '~/utils/drawingContext'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import {
  clearRecognitionTask, readRecognitionTask, recognitionTaskMatchesDrawing, writeRecognitionTask, type StoredRecognitionTask,
} from '~/utils/recognitionTask'
import { canvasSnapshotFingerprint } from '~/utils/overwriteGuard'

// 跨楼层切换及组件重建，仅最新提交能更新同一楼层的恢复记录。
const latestRecognitionSubmissions = new Map<string, symbol>()

const OVERWRITE_CONFLICT_MESSAGE = '画布已被其他成员修改，请核对最新画布后重新确认是否覆盖'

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
    isDeletingDrawing: false,
    isParsing: false,
    uploadError: null as string | null,
    parseError: null as string | null,
    recognitionResult: null as FloorPlanAnalysisResponse | null,
    activeFile: null as string | null,
    recognitionSource: null as 'cad' | 'vision' | null,
    analysisId: null as string | null,
    pdfPages: {} as Record<string, number>,
    selectedModel: undefined as string | undefined,
    loadingModels: false,
    localPreviewUrl: null as string | null,
    zoneOverwritePending: false,
    zoneOverwritePhase: null as 'before' | 'after' | null,
    zoneOverwriteError: null as string | null,
    zoneOverwriteTargetDrawingId: null as string | null,
    task: null as StoredRecognitionTask | null,
  })

  const fileMap = new Map<string, File>()
  const fileKey = (file: ProjectFile) => file.drawingId || file.name
  let recognitionSequence = 0
  let recognitionPoll: ReturnType<typeof setTimeout> | undefined
  let recognitionQuery: AbortController | null = null
  let disposed = false
  let overwriteModel: string | undefined
  function persistTask(patch: Partial<StoredRecognitionTask> = {}) {
    if (!state.task) return
    state.task = { ...state.task, ...patch }
    writeRecognitionTask(auth.storageScope.value, state.task)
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
    const raw = fileMap.get(fileKey(current))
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
    clearRecognitionTask(auth.storageScope.value, api.projectId)
    state.task = null
  }

  function resetZoneOverwriteDialog() {
    state.zoneOverwritePending = false
    state.zoneOverwritePhase = null
    state.zoneOverwriteError = null
    state.zoneOverwriteTargetDrawingId = null
    overwriteModel = undefined
  }

  function resetRecognitionView() {
    state.activeFile = null
    state.recognitionResult = null
    state.recognitionSource = null
    state.analysisId = null
    state.parseError = null
    state.task = null
    resetZoneOverwriteDialog()
  }

  const currentFile = computed(() => store.files[0] ?? null)
  const readOnly = computed(() => options.auditView.value || !options.canEdit.value)

  const hasRunningResult = computed(() => recognitionRunning(state.recognitionResult))
  const hasPendingTask = computed(() => !!state.analysisId && (!state.recognitionResult || hasRunningResult.value))
  const canResumeTracking = computed(() => !state.isParsing && hasPendingTask.value && !!state.parseError)
  const busy = computed(() => state.isParsing || state.isUploading || state.isApplying || state.isDeletingDrawing)
  const recognizeDisabled = computed(() => busy.value || hasPendingTask.value || auth.sessionChangePending.value
    || state.loadingModels || !currentFile.value || !isRecognizableDrawing(currentFile.value.name))

  const totalRecognizedRooms = computed(() => {
    if (!state.recognitionResult || hasRunningResult.value || state.recognitionResult.status === 'failed') return 0
    return (state.recognitionResult.rooms?.length || 0) + (state.recognitionResult.unnamedRegions?.length || 0)
  })

  const activeTrace = computed(() => {
    const plan = store.floorPlan
    return !!store.files[0]?.trace || plan?.inputMode === 'manual' && plan.analysisId.startsWith('TRACE-')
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
        if (!readingOnly) clearRecognitionTask(auth.storageScope.value, floorId)
        return
      }
      if (recognitionRunning(detail)) {
        recognitionPoll = setTimeout(() => pollRecognition(id, ticket), 1000)
      } else {
        state.isParsing = false
        if (!readingOnly) activityVersion.value++
        const task = state.task
        if (!readingOnly && task?.analysisId === id && task.autoApply) {
          if (task.requiresConfirmation || task.overwriteZones === false) {
            askToConfirmOverwrite(task.confirmationMessage ?? OVERWRITE_CONFLICT_MESSAGE)
          } else {
            await applyCompletedTask(detail, task, isCurrent)
          }
        }
      }
    } catch (error) {
      if (!isCurrent()) return
      state.parseError = (error instanceof Error ? error.message : '任务查询失败') + '；可继续查询，无需重新识别。'
      state.isParsing = false
    } finally {
      if (recognitionQuery === controller) recognitionQuery = null
    }
  }

  function resumeRecognition() {
    if (!state.analysisId) return
    stopRecognitionPolling()
    state.parseError = null
    state.isParsing = true
    void pollRecognition(state.analysisId, recognitionSequence)
  }

  const savedAnalysisId = computed(() => {
    const drawing = store.files[0]
    if (!drawing) return undefined
    if (state.task && recognitionTaskMatchesDrawing(state.task, drawing)) return state.task.analysisId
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
    watch([() => api.projectId, auth.storageScope, auth.sessionGeneration], () => {
      fileMap.clear()
      revokeLocalPreview()
    })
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
      const stored = readRecognitionTask(auth.storageScope.value, floorId)
      const storedMatches = !!stored && recognitionTaskMatchesDrawing(stored, drawing)
        && drawing.appliedAnalysisId !== stored.analysisId
      const task: StoredRecognitionTask | null = storedMatches ? stored : drawing.analysisId ? {
        analysisId: drawing.analysisId, name: drawing.name, size: drawing.size, drawingId: drawing.drawingId,
        projectId: floorId, pageNumber: drawing.analysisPageNumber ?? 1,
        source: drawingFileKind(drawing.name) === 'CAD' ? 'cad' : 'vision',
      } : null
      if (!task) return
      state.task = storedMatches ? task : null
      state.activeFile = task.name
      state.pdfPages[task.name] = task.pageNumber
      state.analysisId = task.analysisId
      state.recognitionSource = task.source
      const plan = store.floorPlan
      if (!storedMatches && plan?.analysisId === task.analysisId && !recognitionRunning(plan) && plan.status !== 'failed') {
        state.recognitionResult = plan
        return
      }
      resumeRecognition()
    }, { immediate: true })

    watch([() => store.initialized, () => store.files[0], auth.storageScope], async ([ready, drawing], _, onCleanup) => {
      if (!ready || !drawing || drawing.mock || drawingFileKind(drawing.name) !== 'IMAGE') {
        revokeLocalPreview()
        return
      }
      if (fileMap.has(fileKey(drawing)) && state.localPreviewUrl) return
      let cancelled = false
      onCleanup(() => { cancelled = true })
      try {
        const restored = await loadFloorFile(drawing.name, auth.storageScope.value, api.projectId, drawing.drawingId)
        if (disposed || cancelled || !restored) return
        fileMap.set(fileKey(drawing), restored)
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
    const previousDesignDrawing = previousDrawing?.previousDesignDrawing
      ?? (previousDrawing && (store.zones.length || store.floorPlan || previousDrawing.trace) ? previousDrawing : undefined)
    const retainPreviousFile = previousDrawing && previousDesignDrawing === previousDrawing
    state.isUploading = true
    let drawing: ProjectFile | undefined
    try {
      drawing = drawingFileDescriptor(file)
      if (previousDesignDrawing) {
        const { previousDesignDrawing: _previous, ...previous } = previousDesignDrawing as ProjectFile
        drawing.previousDesignDrawing = previous
      }
      if (retainPreviousFile) {
        const previousRaw = await loadFloorFile(previousDrawing.name, scope, floorId, previousDrawing.drawingId)
        if (previousRaw) await backupFloorFile(previousRaw, scope, floorId, previousDrawing.drawingId)
      }
      if (disposed || floorId !== api.projectId || floorId !== store.workspaceId || scope !== auth.storageScope.value) return
      forgetRecognitionTask()
      // 替换图纸属于一次明确的画布变更：推进本地修订，避免整页刷新时被旧远端画布回覆盖。
      store.$patch({ files: [drawing], canvasRevision: store.canvasRevision + 1 })
      store.schedulePersist()
      fileMap.clear()
      fileMap.set(fileKey(drawing), file)
      syncLocalPreview()
      resetRecognitionView()
      for (const name of Object.keys(state.pdfPages)) delete state.pdfPages[name]
      await persistFloorFile(file, scope, floorId, drawing.drawingId)
      if (previousDrawing && (previousDrawing.drawingId !== drawing.drawingId || previousDrawing.name !== drawing.name)) {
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
      fileMap.delete(drawingId || name)
      syncLocalPreview()
      if (state.activeFile === name) resetRecognitionView()
      await deleteFloorFile(name, auth.storageScope.value, api.projectId, drawingId)
    } finally {
      state.isUploading = false
    }
  }

  /** 删除当前楼层平面图并清空全部空间及其内容/对应购物车；成功后清理本地识别与原图缓存。 */
  async function deleteDrawingAndSpaces(expected: ReturnType<typeof store.floorDrawingRemovalSnapshot>): Promise<{ ok: true } | { ok: false; error: string }> {
    const drawing = expected.drawing
    const floorId = api.projectId
    const scope = auth.storageScope.value
    if (!options.canEdit.value || !drawing || busy.value || !floorId || store.workspaceId !== floorId) {
      return { ok: false, error: '当前图纸不可删除或正在处理中，请稍后重试' }
    }
    if (store.zones.some(zone => zone.locked)) {
      const message = '存在已锁定空间，请先解锁后再删除平面图'
      state.uploadError = message
      return { ok: false, error: message }
    }
    state.isDeletingDrawing = true
    state.uploadError = null
    state.parseError = null
    try {
      const raw = fileMap.get(fileKey(drawing)) ?? (drawing.mock ? null : await loadFloorFile(drawing.name, scope, floorId, drawing.drawingId))
      if (disposed || api.projectId !== floorId || store.workspaceId !== floorId || auth.storageScope.value !== scope) {
        return { ok: false, error: '当前楼层或登录账号已变化，请重试' }
      }
      if (raw) await backupFloorFile(raw, scope, floorId, drawing.drawingId)
      const result = await store.clearFloorDrawingAndSpaces(expected)
      if (!result.ok) {
        if (!disposed && api.projectId === floorId && auth.storageScope.value === scope) state.uploadError = result.error
        return result
      }
      if (disposed || api.projectId !== floorId || store.workspaceId !== floorId || auth.storageScope.value !== scope) {
        return { ok: true }
      }
      forgetRecognitionTask()
      resetRecognitionView()
      for (const name of Object.keys(state.pdfPages)) delete state.pdfPages[name]
      // 读取 IndexedDB 期间可能切层或切账号，只清理仍属于当前上下文的内存映射与预览。
      if (!disposed && api.projectId === floorId && auth.storageScope.value === scope) {
        fileMap.clear()
        revokeLocalPreview()
      }
      // 原图移入覆盖撤销备份表，当前文件表立即清空；撤销恢复 files 后仍可回读原图。
      await deleteFloorFile(drawing.name, scope, floorId, drawing.drawingId)
      return { ok: true }
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : '删除楼层平面图失败，请稍后重试'
      if (!disposed && api.projectId === floorId && auth.storageScope.value === scope) state.uploadError = message
      return { ok: false, error: message }
    } finally {
      state.isDeletingDrawing = false
    }
  }

  /** 已有空间时先确认覆盖，再开始识别；无空间时直接开始。 */
  function requestRecognition(file: ProjectFile) {
    if (options.uploadBlocked?.value) {
      state.parseError = '当前楼层已选择文档手画空间，不能再上传图纸；如需识别，请清空楼层数据后重选'
      return
    }
    if (!options.canEdit.value || busy.value || hasPendingTask.value || state.loadingModels) return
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
    if (store.zones.length || activeTrace.value) {
      state.parseError = null
      state.zoneOverwriteError = null
      state.zoneOverwritePhase = 'before'
      state.zoneOverwriteTargetDrawingId = file.drawingId || null
      overwriteModel = state.selectedModel
      state.zoneOverwritePending = true
      return
    }
    void recognizeFile(file, { modelId: state.selectedModel })
  }

  async function recognizeFile(file: ProjectFile, recognizeOptions: { overwriteZones?: boolean; modelId?: string } = {}) {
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
    const projectId = useWorkspaceStore().currentProjectId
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
    const submissionKey = JSON.stringify([scope, floorId])
    const submission = Symbol()
    latestRecognitionSubmissions.set(submissionKey, submission)
    // 切楼层/离开页面后界面轮询停止，但已发起的识别仍属于原楼层，拿到任务编号后必须落盘供回来恢复。
    const isCurrent = () => !disposed && options.canEdit.value && ticket === recognitionSequence
      && api.projectId === floorId && store.workspaceId === floorId && auth.storageScope.value === scope
      && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
      && recognitionTaskMatchesDrawing(file, store.files[0])
    const canSubmitForFloor = () => latestRecognitionSubmissions.get(submissionKey) === submission
      && auth.storageScope.value === scope
      && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
    state.activeFile = file.name
    state.isParsing = true
    state.parseError = null
    state.recognitionResult = null
    state.recognitionSource = null
    state.analysisId = null
    resetZoneOverwriteDialog()
    const kind = drawingFileKind(file.name)
    const isCad = kind === 'CAD'
    const pageNumber = kind === 'PDF' ? (state.pdfPages[file.name] ?? 1) : 1
    try {
      const saved = await store.flushPendingCanvasSave()
      if (!canSubmitForFloor()) return
      if (!saved) {
        if (isCurrent()) state.parseError = '当前图纸尚未保存成功，请稍后重试'
        return
      }
      const overwriteBaseline = canvasSnapshotFingerprint(store)
      let rawFile = fileMap.get(fileKey(file))
      if (!rawFile && !file.mock) {
        rawFile = await loadFloorFile(file.name, scope, floorId, file.drawingId)
        if (!canSubmitForFloor()) return
        if (rawFile) {
          fileMap.set(fileKey(file), rawFile)
          if (isCurrent()) syncLocalPreview()
        }
      }
      if (!rawFile) {
        if (isCurrent()) state.parseError = '找不到对应的文件，请重新上传'
        return
      }

      if (!Number.isInteger(pageNumber) || pageNumber < 1) {
        throw new Error('请输入从 1 开始的整数 PDF 页码')
      }
      let expectedStructureRevision: number | undefined
      if (recognizeOptions.overwriteZones) {
        const structure = await useWorkspaceApi().getSpaceStructure(projectId)
        if (!canSubmitForFloor()) return
        if (!Number.isInteger(structure.revision)) throw new Error('无法核对空间结构，请稍后重试')
        expectedStructureRevision = structure.revision
      }
      const result = await floorPlanApi.analyzeFloorPlan({
        image: isCad ? undefined : rawFile,
        cad: isCad ? rawFile : undefined,
        floorId,
        sourceName: file.name,
        pageNumber,
        modelId: recognizeOptions.modelId,
      })
      if (!canSubmitForFloor()) return
      const task: StoredRecognitionTask = {
        analysisId: result.analysisId, name: file.name, size: file.size,
        drawingId: file.drawingId, projectId: floorId, pageNumber, source: isCad ? 'cad' : 'vision',
        autoApply: options.autoApplyRecognition, overwriteBaseline, expectedStructureRevision,
        ...(recognizeOptions.overwriteZones ? { overwriteZones: true } : {}),
      }
      writeRecognitionTask(scope, task)
      if (!isCurrent()) return
      state.recognitionSource = task.source
      state.analysisId = result.analysisId
      state.task = task
      await pollRecognition(result.analysisId, ticket)
    } catch (e: any) {
      if (!isCurrent()) return
      state.parseError = e?.message || '图纸识别失败'
    } finally {
      if (latestRecognitionSubmissions.get(submissionKey) === submission) latestRecognitionSubmissions.delete(submissionKey)
      if (!recognitionPoll && ticket === recognitionSequence) state.isParsing = false
    }
  }

  function askToConfirmOverwrite(message: string) {
    state.parseError = null
    state.zoneOverwriteError = message
    state.zoneOverwritePhase = 'after'
    state.zoneOverwritePending = true
  }

  async function applyCompletedTask(detail: FloorPlanAnalysisResponse, task: StoredRecognitionTask, isCurrent: () => boolean) {
    const scope = auth.storageScope.value
    state.isApplying = true
    try {
      const result = await store.replaceFloorWithRecognition(detail, task, isCurrent)
      if (result.ok) {
        // 提交后的图纸已变更；按任务 ID 清理，避免清掉期间启动的新任务。
        if (readRecognitionTask(scope, task.projectId)?.analysisId === task.analysisId) {
          clearRecognitionTask(scope, task.projectId)
        }
        if (disposed || scope !== auth.storageScope.value || state.task?.analysisId !== task.analysisId) return
        state.task = null
        state.parseError = null
        resetZoneOverwriteDialog()
      } else if (isCurrent() && result.conflict) {
        persistTask({ overwriteZones: false, requiresConfirmation: true, overwriteBaseline: result.remoteBaseline, confirmationMessage: result.error,
          expectedStructureRevision: result.expectedStructureRevision, confirmationRooms: result.confirmationRooms })
        askToConfirmOverwrite(result.error)
      } else if (isCurrent()) {
        if (state.zoneOverwritePhase === 'after') state.zoneOverwriteError = result.error
        else state.parseError = result.error
      }
    } catch (error) {
      if (!isCurrent()) return
      const message = error instanceof Error ? error.message : '清空空间并应用识别结果失败，请稍后重试'
      if (state.zoneOverwritePhase === 'after') state.zoneOverwriteError = message
      else state.parseError = message
    } finally {
      state.isApplying = false
    }
  }

  async function confirmZoneOverwrite() {
    if (!options.canEdit.value || !state.zoneOverwritePending || state.isApplying) return
    const drawing = store.files[0]
    if (state.zoneOverwritePhase === 'before') {
      const targetId = state.zoneOverwriteTargetDrawingId
      if (!drawing || (targetId && drawing.drawingId !== targetId)) {
        state.zoneOverwriteError = '图纸已变更，请关闭弹窗后重新识别'
        return
      }
      if (store.zones.some(zone => zone.locked)) {
        state.zoneOverwriteError = '存在已锁定空间，请先解锁后再清空并识别'
        return
      }
      if (busy.value || hasPendingTask.value) return
      const modelId = overwriteModel
      resetZoneOverwriteDialog()
      await recognizeFile(drawing, { overwriteZones: true, modelId })
      return
    }
    const task = state.task
    const detail = state.recognitionResult
    if (!task || !detail || state.isParsing || state.isUploading) return
    const scope = auth.storageScope.value
    const generation = auth.sessionGeneration.value
    const ticket = recognitionSequence
    const isCurrent = () => !disposed && options.canEdit.value && ticket === recognitionSequence
      && api.projectId === task.projectId && store.workspaceId === task.projectId && auth.storageScope.value === scope
      && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
      && recognitionTaskMatchesDrawing(task, store.files[0])
    if (!isCurrent()) {
      state.zoneOverwriteError = '当前图纸已变更，请重新识别'
      return
    }
    state.zoneOverwriteError = null
    await applyCompletedTask(detail, task, isCurrent)
  }

  function cancelZoneOverwrite() {
    if (state.isApplying) return
    if (state.zoneOverwritePhase === 'before') {
      resetZoneOverwriteDialog()
      return
    }
    forgetRecognitionTask()
    resetRecognitionView()
    state.isParsing = false
    const drawing = store.files[0]
    const plan = store.floorPlan
    if (drawing && plan && drawingMatchesPlan(drawing, plan)) {
      state.analysisId = plan.analysisId
      state.recognitionResult = plan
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
    isDeletingDrawing: computed(() => state.isDeletingDrawing),
    isParsing: computed(() => state.isParsing),
    uploadError: computed(() => state.uploadError),
    parseError: computed(() => state.parseError),
    recognitionResult: currentRecognitionResult,
    activeFile: computed(() => state.activeFile),
    recognitionSource: computed(() => state.recognitionSource),
    analysisId: computed(() => state.analysisId),
    pdfPages: state.pdfPages,
    selectedModel: toRef(state, 'selectedModel'),
    loadingModels: toRef(state, 'loadingModels'),
    localPreviewUrl: computed(() => state.localPreviewUrl),
    currentFile,
    busy,
    recognizeDisabled,
    hasRunningResult,
    hasPendingTask,
    canResumeTracking,
    totalRecognizedRooms,
    activeTrace,
    acceptDrawing,
    onDrop,
    removeFile,
    deleteDrawingAndSpaces,
    requestRecognition,
    recognizeFile,
    resumeRecognition,
    confirmZoneOverwrite,
    cancelZoneOverwrite,
    zoneOverwritePending: computed(() => state.zoneOverwritePending),
    confirmationRooms: computed(() => state.zoneOverwritePhase === 'after' ? state.task?.confirmationRooms : undefined),
    zoneOverwriteError: computed(() => state.zoneOverwriteError),
    recognizedPreviewImage,
    revokeLocalPreview,
  })
}

export type FloorDrawingUpload = ReturnType<typeof useFloorDrawingUpload>
