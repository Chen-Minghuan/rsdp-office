<script setup lang="ts">
import { locationReason } from '~/utils/renderProductHotspots'
import type { Ref } from 'vue'
import { useDecorRenderStore } from '~/stores/decorRender'
import type { RenderDecoration, RenderFurnitureSpacing, RenderModelOptions, RenderPreview, RenderPreviewRequest } from '~/types/renderPreview'
import type { FurnitureObject, OfficeObject } from '~/types/office'
import { renderPreviewSnapshot, renderSnapshotKey, renderPreviewActive } from '~/utils/renderPreview'
import { catalogSelectionSlots, type CatalogSelectionSlot } from '~/utils/catalogSelection'
import { createUuid } from '~/utils/uuid'
import { roomDecorThemes } from '~/utils/furniture3d/roomDecorPlan'
import { cameraViewSnapshotKey, cameraViewStorageKey, parseCameraViewSnapshot, type CameraViewSnapshot } from '~/utils/furniture3d/cameraView'
import { cameraViewImageMatches, loadCameraViewImage, pngDataUrlToBlob, saveCameraViewImage } from '~/utils/furniture3d/cameraViewImageStorage'

const emit = defineEmits<{ back: [] }>()
const props = defineProps<{ formal?: boolean; canGenerate: boolean; confirmationId?: string; initialPreviewId?: string }>()
const store = useOfficeStore()
const workspace = useWorkspaceStore()
const auth = useAuth()
const api = useRenderPreviewApi()
const auditView = computed(() => !!workspace.currentProject?.auditView)
const priceVisible = computed(() => !auditView.value && !workspace.switching && workspace.currentFloorId === store.workspaceId)
useProjectPriceStream(computed(() => !priceVisible.value), false)
const priceStatus = computed(() => store.selectedCatalog?.status ?? store.catalogStatus)
const pricing = computed(() => priceVisible.value && (priceStatus.value === 'loading' || priceStatus.value === 'idle'))
const pricedProducts = computed(() => {
  if (!priceVisible.value || priceStatus.value !== 'ready') return []
  return (store.selectedCatalog?.products ?? store.products).filter(product => store.selectedProductIds.has(product.id))
})
const prices = computed(() => new Map(pricedProducts.value.map(product => [product.id, product.price])))
const zoneId = computed(() => store.designZoneId || '')
const snapshot = computed(() => renderPreviewSnapshot(store.objects, zoneId.value))
const furnitureSlots = computed(() => zoneId.value
  ? catalogSelectionSlots(store.furnitureForZone(zoneId.value), pricedProducts.value)
  : [])
const selectedProductCount = computed(() => new Set(snapshot.value?.furniture.map(item => item.productId).filter(Boolean)).size)
const allFurnitureHaveProducts = computed(() => {
  const furniture = snapshot.value?.furniture ?? []
  return furniture.length > 0 && furniture.every(item => !!item.productId)
})
const currentKey = computed(() => renderSnapshotKey(snapshot.value))
const instructions = ref('')
const modelOptions = ref<RenderModelOptions | null>(null)
const selectedModel = ref('')
const loadingModels = ref(false)
const modelError = ref('')
const PREFERRED_MODEL = 'gemini-nano-banana-3'
const modelOption = (id?: string) => modelOptions.value?.options?.find(option => option.id === id)
const orderedModels = (models: string[]) => {
  const preferred = models.find(id => id === PREFERRED_MODEL || modelOption(id)?.label === PREFERRED_MODEL)
  return preferred ? [preferred, ...models.filter(model => model !== preferred)] : models
}
const modelIds = computed(() => orderedModels(modelOptions.value?.models || []))
const jobOption = (job: RenderPreview) => job.modelOption ?? modelOption(job.model)
const capabilities = computed(() => modelOption(selectedModel.value)?.capabilities)
const renderMode = ref<'standard' | 'decor' | 'decor-products'>(allFurnitureHaveProducts.value ? 'decor-products' : 'standard')
const decoration = ref<RenderDecoration>({ theme: 'slate', plant: false, wallAccent: false, linearLights: false })
const decorOptions = { plant: '绿植', wallAccent: '墙饰', linearLights: '线性灯' } as const
const cameraMode = ref<'auto' | 'preserve'>('auto')
const preserveLayout = computed(() => capabilities.value?.preserveLayout && cameraMode.value === 'preserve')
const useDecoration = computed(() => capabilities.value?.decoration && renderMode.value !== 'standard'
  && (renderMode.value !== 'decor-products' || capabilities.value.decorProducts))
watch(capabilities, support => {
  if (support && !support.decorProducts && renderMode.value === 'decor-products') renderMode.value = 'standard'
})
const useDecorProducts = computed(() => useDecoration.value && renderMode.value === 'decor-products')
function readSavedCameraView(): CameraViewSnapshot | null {
  try {
    return parseCameraViewSnapshot(localStorage.getItem(cameraViewStorageKey(store.workspaceId || '', zoneId.value)))
  } catch { return null }
}
const viewPreviewUrl = ref('')
const viewPreviewState = ref<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle')
let viewPreviewSequence = 0
let viewPreviewObjectUrl = ''
function releaseViewPreviewUrl() {
  if (viewPreviewObjectUrl) URL.revokeObjectURL(viewPreviewObjectUrl)
  viewPreviewObjectUrl = ''
  viewPreviewUrl.value = ''
}
function showViewPreview(png: Blob) {
  releaseViewPreviewUrl()
  viewPreviewObjectUrl = URL.createObjectURL(png)
  viewPreviewUrl.value = viewPreviewObjectUrl
  viewPreviewState.value = 'ready'
}
async function refreshViewPreview() {
  const ticket = ++viewPreviewSequence
  releaseViewPreviewUrl()
  const cameraView = readSavedCameraView()
  if (!cameraView || !zoneId.value) {
    viewPreviewState.value = cameraView ? 'error' : 'missing'
    return
  }
  viewPreviewState.value = 'loading'
  const sceneKey = currentKey.value
  try {
    const workspaceId = store.workspaceId || ''
    const stored = await loadCameraViewImage(workspaceId, zoneId.value)
    if (ticket !== viewPreviewSequence) return
    if (stored && cameraViewImageMatches(stored, { workspaceId, zoneId: zoneId.value, sceneKey, camera: cameraView }, cameraViewSnapshotKey)) {
      showViewPreview(stored.png)
      return
    }
    const room = store.objects.find(item => item.kind === 'zone' && item.id === zoneId.value)
    if (!room || room.kind !== 'zone' || !room.polygon || room.polygon.length < 3) {
      viewPreviewState.value = 'error'
      return
    }
    const { captureCameraViewReference } = await import('~/utils/furniture3d/captureRenderScene')
    const items = store.objects.filter((item): item is FurnitureObject => item.kind === 'furniture' && item.zoneId === room.id)
    const reference = captureCameraViewReference(room, items, cameraView)
    if (ticket !== viewPreviewSequence) return
    if (!reference?.png) {
      viewPreviewState.value = 'error'
      return
    }
    const png = pngDataUrlToBlob(reference.png)
    await saveCameraViewImage({ workspaceId, zoneId: zoneId.value, png, sceneKey, cameraKey: cameraViewSnapshotKey(cameraView) })
    if (ticket !== viewPreviewSequence) return
    showViewPreview(png)
  } catch {
    if (ticket === viewPreviewSequence) viewPreviewState.value = 'error'
  }
}
const modelLabel = (model?: string) => modelOption(model)?.label ?? model ?? ''
const modelReady = computed(() => modelOptions.value?.models.includes(selectedModel.value) ?? false)
const route = useRoute()
const experimentEnabled = computed(() => route.query.renderExperiment === '1' && capabilities.value?.seed
  && capabilities.value.promptExtend === 'DIRECT' && !preserveLayout.value && !useDecoration.value)
const experimentGroup = ref<'A' | 'B' | 'C' | 'D' | 'E'>('E')
const experimentSample = ref(1)
const experimentSeed = computed(() => 1100 + experimentSample.value)
function experimentRequestOptions() {
  if (!experimentEnabled.value) return {}
  return { promptMode: experimentGroup.value === 'A' || experimentGroup.value === 'E' ? 'TECHNICAL_V10' as const : 'CONCISE_V11' as const,
    referenceMode: experimentGroup.value === 'C' ? 'GUIDE_PRODUCT' as const : 'GUIDE_PLAN_PRODUCT' as const,
    promptExtend: experimentGroup.value === 'D' || experimentGroup.value === 'E', seed: experimentSeed.value, sampleIndex: experimentSample.value }
}
const jobs = ref<RenderPreview[]>([])
const selectedId = ref('')
const selected = computed(() => jobs.value.find(item => item.previewId === selectedId.value) || jobs.value[0])
const selectedFurnitureIds = ref<string[]>([])
watch(() => selected.value?.previewId, () => { selectedFurnitureIds.value = [] })
function selectFooterSlot(slot: CatalogSelectionSlot) {
  const slotIds = slot.items.map(item => item.id)
  const selected = new Set(selectedFurnitureIds.value)
  selectedFurnitureIds.value = slotIds.some(id => selected.has(id)) ? [] : slotIds
}
const showProductCanvas = computed(() => {
  const job = selected.value
  const version = job?.productReferences?.productHotspots?.version
  return job?.status === 'SUCCEEDED' && !!job.imageUrl && !job.layoutSafeImageUrl
    && (version === 'product-hotspots-v1' || version === 'product-hotspots-v2')
})
const canRetryLocation = computed(() => props.canGenerate && !auditView.value && !!selected.value?.canRetryLocation)
const usesBindingGuide = computed(() => selected.value?.productReferences?.generationImages?.some(item => item.role === 'FURNITURE_BINDING_GUIDE'))
const orientationPlanNumber = computed(() => usesBindingGuide.value
  ? (selected.value?.productReferences?.generationImages?.findIndex(item => item.role === 'SEMANTIC_PLAN') ?? -1) + 1 : 0)
const instanceGuideUrl = computed(() => selected.value?.productReferences?.generationImages?.find(item => item.role === 'INSTANCE_LAYOUT_GUIDE')?.url)
const alternateDecorModel = computed(() => {
  const job = selected.value
  if (job?.status !== 'FAILED' || !job.decoration) return
  const format = jobOption(job)?.alternateFormat
  if (!format) return
  return modelOptions.value?.options?.find(option => option.format === format && option.id !== job.model
    && option.capabilities.decoration && (job.generationExperiment?.referenceMode !== 'GUIDE_PRODUCT' || option.capabilities.decorProducts))
})
const loading = ref(false), standardSubmitting = ref(false), error = ref(''), notice = ref('')
const decorTasks = useDecorRenderStore()
const pendingStorageKey = () => 'rsdp-render-request:' + auth.storageScope.value + ':' + store.workspaceId + ':' + zoneId.value + (props.formal ? ':formal' : '')
const receipt = computed(() => props.canGenerate ? decorTasks.receipts[pendingStorageKey()] : undefined)
const decorSubmitting = computed(() => !!receipt.value?.waiting)
const submitting = computed(() => standardSubmitting.value || decorSubmitting.value)
const reviewingInstances = ref(false)
const ready = computed(() => snapshot.value?.zone.reviewUnit === 'mm' && (snapshot.value?.furniture.length || 0) > 0 && (!props.formal || !!props.confirmationId))
const retryProblem = computed(() => {
  const job = selected.value
  if (job?.purpose !== 'CONFIRMED_SCHEME') return ''
  if (!props.formal) return '请在产品选型的「生成记录」中重试正式效果图。'
  if (job.stale || !props.confirmationId || job.confirmationId !== props.confirmationId) {
    return '此记录绑定的方案已失效，请确认当前方案后生成新的效果图。'
  }
  return ''
})
const measuredSpacing = ref<RenderFurnitureSpacing | null>(null)
const measuringSpacing = ref(false)
const spacingError = ref('')
let spacingRequestId = 0
watch([currentKey, () => props.confirmationId], () => {
  spacingRequestId++
  measuredSpacing.value = null
  measuringSpacing.value = false
  spacingError.value = ''
})
async function measureSpacing() {
  if (!ready.value || measuringSpacing.value) return
  const requestId = ++spacingRequestId
  const expectedKey = currentKey.value
  measuringSpacing.value = true
  spacingError.value = ''
  measuredSpacing.value = null
  try {
    const result = await api.layoutSpacing(zoneId.value, props.formal ? props.confirmationId : undefined)
    if (requestId !== spacingRequestId || expectedKey !== currentKey.value) return
    if (!result?.spacing) throw new Error('间距工具暂不可用，请刷新后重试')
    if (renderSnapshotKey(result.snapshot) !== expectedKey) throw new Error('当前排版与已保存版本不同，请保存后重新测量')
    measuredSpacing.value = result.spacing
  } catch (failure) {
    if (requestId === spacingRequestId) spacingError.value = message(failure)
  } finally {
    if (requestId === spacingRequestId) measuringSpacing.value = false
  }
}
const stale = (job: RenderPreview) => job.stale || renderSnapshotKey(job.snapshot) !== currentKey.value
const currentJobs = computed(() => jobs.value.filter(item => !stale(item)
  && (props.formal ? item.confirmationId === props.confirmationId : item.purpose === 'CONCEPT_PREVIEW')))
const activeCurrent = computed(() => currentJobs.value.find(item => renderPreviewActive(item.status)))
const settingsLocked = computed(() => submitting.value || !!activeCurrent.value?.generationStage)
const downloading = (job: RenderPreview) => job.status === 'DOWNLOAD_PENDING' || job.status === 'DOWNLOADING'
function stageText(job: RenderPreview) {
  if (job.generationStage === 'SAVING') return '正在保存生成结果…'
  if (job.generationStage === 'QUEUED') return '任务已进入生成队列…'
  if (job.generationStage === 'PREPARING') return job.generationExperiment?.referenceMode === 'GUIDE_PRODUCT'
    ? '正在收集商品参考图并构建提示词…' : '正在准备装修底图并构建提示词…'
  return 'AI 正在生成空间效果图…'
}
const statusText = (job: RenderPreview) => ({
  SUBMITTING: jobOption(job)?.capabilities.background ? '生成中' : '正在提交', PENDING: '排队中', POLLING: '正在查询', RUNNING: '生成中',
  DOWNLOAD_PENDING: '效果图已生成，正在等待下载', DOWNLOADING: '效果图已生成，正在下载并保存',
  SUCCEEDED: '已生成', FAILED: job.failureStage === 'DOWNLOAD' ? '图片保存失败' : '生成失败',
}[job.status] || job.status)
const imageKind = (job: RenderPreview) => job.layoutSafeImageUrl ? '保留排版预览' : job.decoration ? '软装概念图' : job.purpose === 'CONFIRMED_SCHEME' ? '方案效果图' : '概念效果图'
const qualityStatus = (job: RenderPreview) => {
  const product = job.qualityAudit?.status || 'UNAVAILABLE'
  const checks = [product]
  if (job.view !== 'AUTO' && job.productReferences?.spatialControl) checks.push(job.geometryAudit?.status || 'UNCERTAIN')
  if (job.instanceAudit || job.preserveLayout) checks.push(job.instanceAudit?.status || 'UNCERTAIN')
  if (checks.includes('FAIL')) return 'FAIL'
  if (checks.includes('UNCERTAIN')) return 'UNCERTAIN'
  if (checks.includes('UNAVAILABLE')) return 'UNAVAILABLE'
  return 'PASS'
}
const qualityAuditRunning = (job: RenderPreview) => job.qualityAuditPending ?? job.auditPending ?? false
const qualityText = (job: RenderPreview) => qualityAuditRunning(job) ? '正在自动核对布局与商品' : ({
  PASS: '布局与商品参考检查通过', FAIL: '布局或商品还原未通过',
  UNCERTAIN: '部分内容需要人工核对', UNAVAILABLE: '自动检查不可用，请人工核对',
}[qualityStatus(job)])
const clock = ref(Date.now())
let clockTimer: ReturnType<typeof setInterval> | undefined
const duration = (ms?: number) => {
  if (ms === undefined || ms < 0) return '未记录'
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds}秒` : `${Math.floor(seconds / 60)}分${seconds % 60}秒`
}
const timingTitle = (job: RenderPreview) => {
  const active = renderPreviewActive(job.status)
  const elapsed = active && job.generationTiming?.requestStartedAt ? clock.value - job.generationTiming.requestStartedAt : job.generationTiming?.totalMs
  return active ? `已等待 ${duration(elapsed)}` : `本次耗时 ${duration(elapsed)}`
}
const timingDetail = (job: RenderPreview) => {
  const value = job.generationTiming
  if (!value) return ''
  const parts = []
  if (value.preparationMs !== undefined || value.submitMs !== undefined) parts.push(`准备与提交 ${duration((value.preparationMs || 0) + (value.submitMs || 0))}`)
  if (value.guideMs !== undefined) {
    for (const [key, name] of Object.entries({ guideMs: '底图受理', queueWaitMs: '排队', collectionMs: '商品图片', understandingMs: '商品理解', drawingMs: '参考图', compilationMs: '提示词' }) as [keyof typeof value, string][]) {
      const elapsed = value[key]
      if (elapsed !== undefined) parts.push(`${name} ${duration(elapsed)}`)
    }
  }
  if (value.providerMs !== undefined) parts.push(`服务生成 ${duration(value.providerMs)}`)
  if (value.downloadMs !== undefined) parts.push(`图片就绪 ${duration(value.downloadMs)}`)
  return parts.join(' · ')
}
const percent = (value?: number) => value === undefined ? '未测得' : `${(value * 100).toFixed(1)}%`
const productAgentText = (job: RenderPreview) => {
  const value = job.productUnderstanding
  if (!value) return ''
  const counts = `新识别 ${value.generatedCount || 0} 款 · 缓存命中 ${value.cacheHits || 0} 款`
  return ({
    SUCCEEDED: `本次使用了商品理解智能体 · ${counts}`,
    PARTIAL: `部分商品使用理解智能体，其余按静态规则生成 · ${counts}`,
    UNAVAILABLE: '商品理解不可用，本次按静态规则生成',
    DISABLED: '商品理解智能体未启用，本次按静态规则生成',
    NOT_REQUIRED: '本次没有需要理解的已选商品',
  } as Record<string, string>)[value.status] || '商品理解状态未知，请人工核对'
}
const productAgentItemStatus = (status?: string) => ({
  GENERATED: '已完成商品理解', CACHE_HIT: '使用已缓存商品档案', INVALID_RESPONSE: '理解结果未通过校验，已静态降级',
  UNAVAILABLE: '理解不可用，已静态降级', SKIPPED: '超过本次理解数量，已静态降级', DISABLED: '静态规则',
} as Record<string, string>)[status || ''] || '未使用商品理解'
const imageCompositionText = (value?: string) => ({
  SINGLE_PRODUCT: '单品参考', PRODUCT_SET: '套组图片', MULTIPLE_PRODUCTS: '多商品图片',
  MULTI_VIEW: '同商品多视角', UNKNOWN: '图片构成未知',
} as Record<string, string>)[value || ''] || '旧版商品档案'
const message = (failure: any) => failure?.data?.message || failure?.message || '请求失败，请重试'
const time = (value: string) => new Date(value).toLocaleString('zh-CN', { hour12: false })
let sequence = 0
let timer: ReturnType<typeof setTimeout> | undefined
// Persist an uncertain submission's ID across reopening/reload. Retrying it cannot create a second billed task.
let pending: RenderPreviewRequest | null = null
const missingPendingModel = ref(false)

function remember(value: RenderPreviewRequest | null, key = pendingStorageKey()) {
  pending = value
  try { if (value) sessionStorage.setItem(key, JSON.stringify(value)); else sessionStorage.removeItem(key) } catch {}
}

function generationKey(request: Partial<RenderPreviewRequest>) {
  const { clientChangeId, canvasRevision, sceneReference, ...options } = request
  return renderSnapshotKey(options)
}

function merge(job: RenderPreview) {
  if (!job?.previewId || !job.snapshot || !['CONCEPT_PREVIEW', 'CONFIRMED_SCHEME'].includes(job.purpose)) throw new Error('效果预览接口返回无效，请启动最新后端')
  if (props.formal && job.purpose !== 'CONFIRMED_SCHEME') return
  jobs.value = [job, ...jobs.value.filter(item => item.previewId !== job.previewId)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.previewId.localeCompare(a.previewId)).slice(0, 30)
}

const needsPolling = (job: RenderPreview) => renderPreviewActive(job.status) || !!job.auditPending || !!job.locationPending
const retryingLocation = ref(false)
const retryingQualityAudit = ref(false)

async function retryLocation(job: RenderPreview) {
  if (!props.canGenerate || auditView.value || !job.canRetryLocation || job.locationPending || retryingLocation.value) return
  if (!window.confirm('将调用视觉模型重新定位商品，可能产生费用（一次整图、最多两次局部识别）。不会重新生图或重新审核商品。继续吗？')) return
  await runFollowUp(() => api.retryLocation(job.previewId), retryingLocation)
}

async function retryQualityAudit(job: RenderPreview) {
  if (!props.canGenerate || auditView.value || !job.canRetryQualityAudit || qualityAuditRunning(job) || retryingQualityAudit.value) return
  if (!window.confirm('将使用已保存的效果图重新审核布局与商品，可能产生一次视觉审核费用。继续吗？')) return
  await runFollowUp(() => api.retryQualityAudit(job.previewId), retryingQualityAudit)
}

async function runFollowUp(request: () => Promise<RenderPreview>, busy: Ref<boolean>) {
  const ticket = sequence
  busy.value = true
  error.value = ''
  try {
    const updated = await request()
    if (ticket === sequence) {
      merge(updated)
      schedule(ticket)
    }
  } catch (failure) { if (ticket === sequence) error.value = message(failure) }
  finally { busy.value = false }
}

function schedule(ticket: number) {
  clearTimeout(timer)
  if (ticket === sequence && !auditView.value && jobs.value.some(needsPolling)) timer = setTimeout(() => poll(ticket), 3000)
}

async function poll(ticket = sequence) {
  if (ticket !== sequence || auditView.value) return
  const active = jobs.value.filter(needsPolling)
  const results = await Promise.allSettled(active.map(item => api.get(item.previewId)))
  if (ticket !== sequence || auditView.value) return
  let failure = ''
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      if (!jobs.value.includes(active[index]!)) return
      try { merge(result.value) } catch (problem) { failure = message(problem) }
    }
    else failure = message(result.reason)
  })
  error.value = failure
  // Stop automatic polling on failure; the user can query again without submitting another task.
  if (!failure) schedule(ticket)
}

async function loadModels(ticket = sequence) {
  loadingModels.value = true
  modelOptions.value = null
  modelError.value = ''
  try {
    const response = await api.models()
    if (ticket !== sequence) return
    if (!Array.isArray(response?.models)) throw new Error('暂时无法读取可用模型')
    modelOptions.value = response
    const models = orderedModels(response.models)
    const restored = [pending?.model, selectedModel.value]
      .find((model): model is string => !!model && models.includes(model))
    selectedModel.value = missingPendingModel.value ? '' : restored ?? models[0] ?? ''
  } catch (failure) {
    if (ticket === sequence) modelError.value = message(failure)
  } finally {
    if (ticket === sequence) loadingModels.value = false
  }
}

async function load() {
  const ticket = ++sequence
  clearTimeout(timer); jobs.value = []; selectedId.value = ''; error.value = ''; notice.value = ''; loading.value = true
  try {
    const raw = sessionStorage.getItem(pendingStorageKey())
    pending = raw ? JSON.parse(raw) : null
  } catch { pending = null }
  missingPendingModel.value = !!pending && (typeof pending.model !== 'string' || !pending.model.trim())
  if (missingPendingModel.value) pending = null
  if (pending?.decoration) {
    renderMode.value = pending.referenceMode === 'GUIDE_PRODUCT' ? 'decor-products' : 'decor'
    decoration.value = { ...pending.decoration }
    instructions.value = pending.instructions
  }
  if (props.canGenerate) void loadModels(ticket)
  try {
    const response = await api.list(zoneId.value)
    if (ticket !== sequence) return
    if (!Array.isArray(response)) throw new Error('效果预览接口尚未就绪，请启动最新后端')
    response.forEach(merge)
    const initial = jobs.value.find(job => job.previewId === props.initialPreviewId)
    if (props.initialPreviewId && !initial) notice.value = '指定的效果图不在当前空间的生成记录中。'
    selectedId.value = initial?.previewId || activeCurrent.value?.previewId || jobs.value[0]?.previewId || ''
    await poll(ticket)
  } catch (failure) { if (ticket === sequence) error.value = message(failure) }
  finally { if (ticket === sequence) loading.value = false }
}

watch([receipt, loading], ([result, busy]) => {
  if (!result || result.waiting || busy || !sequence) return
  const job = result.job
  if (job) {
    pending = null
    if (!jobs.value.some(item => item.previewId === job.previewId)) merge(job)
    selectedId.value = job.previewId
    if (stale(job)) notice.value = '布局已变化，本次结果将保留为历史预览。'
    else if (result.fallback) notice.value = '当前空间未保存 3D 视角，本次图1已回退使用默认 3D 机位生成。'
    schedule(sequence)
  } else {
    pending = result.uncertain ?? pending
    error.value = result.error || '软装提交失败，请重试。'
  }
  delete decorTasks.receipts[pendingStorageKey()]
})

async function generate() {
  if (!props.canGenerate || loading.value || submitting.value || !ready.value || activeCurrent.value
    || !modelReady.value || (useDecorProducts.value && !selectedProductCount.value)) return
  const ticket = sequence, expectedKey = currentKey.value, storageKey = pendingStorageKey()
  if (missingPendingModel.value) {
    if (!window.confirm('旧请求缺少模型 ID，无法查回原请求。请核对历史任务及平台计费记录。确认使用已选模型创建新的收费任务吗？')) return
    remember(null, storageKey)
    missingPendingModel.value = false
  }
  const revision = store.canvasRevision
  const objects: OfficeObject[] = JSON.parse(JSON.stringify(store.objects))
  const room = objects.find(object => object.kind === 'zone' && object.id === zoneId.value)
  const regions = room?.kind === 'zone' ? (room.layoutRegions ?? [])
    .filter(region => region.enabled && region.visible !== false && region.polygonMm?.length >= 3)
    .map(region => region.polygonMm) : []
  const expectedSnapshot = JSON.parse(JSON.stringify(snapshot.value))
  const options: Omit<RenderPreviewRequest, 'clientChangeId'> = { zoneId: zoneId.value, canvasRevision: revision, model: selectedModel.value, expectedSnapshot, view: 'AUTO', instructions: instructions.value.trim(), ...experimentRequestOptions(),
    ...(preserveLayout.value ? { preserveLayout: true } : {}),
    ...(useDecoration.value ? { decoration: { ...decoration.value }, expectedDecorationRegions: regions } : {}),
    ...(useDecorProducts.value ? { promptMode: 'CONCISE_V11', referenceMode: 'GUIDE_PRODUCT' } : {}),
    ...(props.formal ? { confirmationId: props.confirmationId } : {}) }
  const stillCurrent = () => ticket === sequence && expectedKey === currentKey.value && props.canGenerate
    && (!props.formal || (options.confirmationId === props.confirmationId && revision === store.canvasRevision))
  const replayOptions = pending?.decoration && !pending.expectedDecorationRegions
    ? { ...options, expectedDecorationRegions: undefined } : options
  const retry = pending && generationKey(pending) === generationKey(replayOptions) ? pending : null
  if (!retry && (selected.value?.failureStage === 'DOWNLOAD' || currentJobs.value[0]?.failureStage === 'DOWNLOAD')
    && !window.confirm('原任务可能已计费，重新生成可能产生额外费用。请先核对平台记录。确定要重新生成吗？')) return
  error.value = ''; notice.value = ''
  const request: RenderPreviewRequest = retry ? { ...retry, canvasRevision: revision } : { ...options, clientChangeId: createUuid() }
  if (request.decoration) {
    if (!store.workspaceId) { error.value = '请先选择楼层'; return }
    void decorTasks.submit({ key: storageKey, floorId: store.workspaceId, request, camera: readSavedCameraView(),
      orientationPlan: !!modelOption(request.model)?.capabilities.decorOrientationPlan,
      canvas: { objects, files: JSON.parse(JSON.stringify(store.files)), schemeToken: store.schemeToken,
        mode: store.canvasMode, designZoneId: store.designZoneId, revision, blank: store.blank } })
    return
  }
  standardSubmitting.value = true
  try {
    // Flush a copy; backend compares both the revision and the selected room snapshot.
    await useOfficeApi().saveCanvas({ objects, files: JSON.parse(JSON.stringify(store.files)),
      mode: store.canvasMode, designZoneId: store.designZoneId, revision, blank: store.blank })
    if (!stillCurrent()) return
    if (!retry && (modelOption(request.model)?.capabilities.fixedScene || request.preserveLayout)) {
      if (room?.kind === 'zone' && room.polygon && room.polygon.length >= 3) {
        try {
          const { captureRenderScene } = await import('~/utils/furniture3d/captureRenderScene')
          const items = objects.filter((object): object is FurnitureObject => object.kind === 'furniture' && object.zoneId === room.id)
          request.sceneReference = captureRenderScene(room, items, undefined, request.preserveLayout) ?? undefined
        } catch { /* Standard renders allow a server-generated structural guide. */ }
      }
    }
    if (!stillCurrent()) return
    if (request.preserveLayout && !request.sceneReference) throw new Error('固定机位白模导出失败，请重试。')
    remember(request, storageKey)
    const job = await api.create(request)
    try { sessionStorage.removeItem(storageKey) } catch {}
    if (ticket !== sequence) return
    pending = null
    merge(job); selectedId.value = job.previewId
    if (expectedKey !== currentKey.value) notice.value = '布局已变化，本次结果将保留为历史预览。'
    schedule(ticket)
  } catch (failure) { if (ticket === sequence) error.value = message(failure) }
  finally { standardSubmitting.value = false }
}

function retrySelected(model?: string) {
  if (retryProblem.value) return
  const job = selected.value
  renderMode.value = job?.decoration ? job.generationExperiment?.referenceMode === 'GUIDE_PRODUCT' ? 'decor-products' : 'decor' : 'standard'
  if (job?.preserveLayout) {
    if (!modelOption(job.model)?.capabilities.preserveLayout) {
      error.value = '此模型暂不可用，请选择可用的生图模型。'
      return
    }
    selectedModel.value = job.model
    cameraMode.value = 'preserve'
    instructions.value = job.instructions
  }
  if (job?.decoration) {
    const retryModel = model ?? job.model
    const support = modelOption(retryModel)?.capabilities
    if (!support?.decoration || (renderMode.value === 'decor-products' && !support.decorProducts)) {
      error.value = '此模型暂不可用，请选择可用的生图模型。'
      return
    }
    selectedModel.value = retryModel
    decoration.value = { ...job.decoration }
    instructions.value = job.instructions
  }
  void generate()
}

async function reviewInstances(job: RenderPreview) {
  if (reviewingInstances.value) return
  const ticket = sequence
  reviewingInstances.value = true
  error.value = ''
  try {
    const updated = await api.reviewInstances(job.previewId)
    if (ticket === sequence) merge(updated)
  } catch (failure) { if (ticket === sequence) error.value = message(failure) }
  finally { reviewingInstances.value = false }
}

function useProductDecoration(job: RenderPreview) {
  if (!job.decoration || !modelOption(job.model)?.capabilities.decorProducts) return
  renderMode.value = 'decor-products'
  if (modelOptions.value?.models.includes(job.model)) selectedModel.value = job.model
  decoration.value = { ...job.decoration }
  instructions.value = job.instructions
}

async function download(job: RenderPreview) {
  error.value = ''
  try {
    const imageUrl = api.imageUrl(job.layoutSafeImageUrl || job.imageUrl)
    if (!imageUrl) throw new Error('图片地址无效，请刷新后重试')
    const response = await fetch(imageUrl, { credentials: 'include' })
    if (response.status === 401) throw new Error('登录已过期，请重新登录后下载图片')
    if (response.status === 404) throw new Error('图片不存在或无权访问')
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw new Error('图片下载失败，请重试')
    const url = URL.createObjectURL(await response.blob())
    const anchor = document.createElement('a')
    anchor.href = url; anchor.download = `${job.zoneName}-${imageKind(job)}-${job.previewId}.png`; anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (failure) { error.value = message(failure) }
}

function handleEscape(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.key !== 'Escape') return
  event.preventDefault()
  emit('back')
}
watch(() => props.canGenerate, load)
watch([() => store.workspaceId, zoneId, currentKey], () => { if (import.meta.client) void refreshViewPreview() })
onMounted(() => {
  void load()
  void refreshViewPreview()
  clockTimer = setInterval(() => { clock.value = Date.now() }, 1000)
  window.addEventListener('keydown', handleEscape)
})
onBeforeUnmount(() => {
  sequence++
  spacingRequestId++
  viewPreviewSequence++
  releaseViewPreviewUrl()
  clearTimeout(timer)
  clearInterval(clockTimer)
  window.removeEventListener('keydown', handleEscape)
})
</script>

<template>
      <section aria-labelledby="render-preview-title" class="render-preview" data-testid="render-preview">
        <header>
          <button type="button" class="render-back" @click="emit('back')">
            <AppIcon name="arrowLeft" size="3.5" aria-hidden="true" />
            <span>{{ props.formal ? '返回空间编辑' : '返回调整视角' }}</span>
          </button>
          <h2 id="render-preview-title">{{ props.formal ? '方案效果图' : '单空间效果预览' }}</h2>
        </header>
        <div class="render-content">
          <aside class="render-settings">
            <div v-if="props.formal" class="render-concept">生成绑定所确认的方案版本，请对照排版和商品核对图片。</div>
            <p v-if="snapshot?.zone.evidenceKind === 'DEMO'" class="render-hint">当前为演示空间，生成结果也保留演示来源。</p>
            <figure class="render-view-preview" data-testid="render-view-preview">
              <img v-if="viewPreviewState === 'ready' && viewPreviewUrl" :src="viewPreviewUrl" alt="已确认的 3D 白模视角图" data-testid="render-view-preview-image">
              <div v-else-if="viewPreviewState === 'loading'" class="render-view-preview-empty" role="status">正在生成 3D 视角图…</div>
              <div v-else-if="viewPreviewState === 'error'" class="render-view-preview-empty" role="status">3D 视角图暂不可用，不影响生成；将以已保存机位为准。</div>
              <div v-else class="render-view-preview-empty">尚未保存 3D 视角，将使用默认机位<template v-if="props.canGenerate">；可在 3D 白模右侧点击「确认视角」保存</template>。</div>
              <figcaption>{{ viewPreviewState === 'ready' ? '已确认的 3D 视角' : '3D 视角' }}</figcaption>
            </figure>
            <label v-if="props.canGenerate">生成模型
              <select v-model="selectedModel" aria-label="生成模型" :disabled="settingsLocked || !modelOptions?.models.length">
                <option value="" disabled>{{ loadingModels ? '正在读取模型…' : modelOptions?.models.length ? '请选择模型' : '暂无可用模型' }}</option>
                <option v-for="model in modelIds" :key="model" :value="model">{{ modelLabel(model) }}</option>
              </select>
            </label>
            <p v-if="modelError" role="status" class="render-hint">{{ modelError }} <button type="button" class="underline" @click="loadModels()">重新读取模型</button></p>
            <label v-if="props.canGenerate && capabilities?.preserveLayout">出图方式
              <select v-model="cameraMode" aria-label="构图方式" :disabled="settingsLocked">
                <option value="auto">自动构图</option>
                <option value="preserve">保留排版</option>
              </select>
            </label>
            <template v-if="props.canGenerate && capabilities?.decoration">
              <label>出图方式
                <select v-model="renderMode" :disabled="settingsLocked">
                  <option value="standard">标准多图</option>
                  <option value="decor">单图软装预览（试验）</option>
                  <option v-if="capabilities.decorProducts" value="decor-products" :disabled="!selectedProductCount">装修底图＋已选商品</option>
                </select>
              </label>
              <template v-if="useDecoration">
                <label>装修风格
                  <select v-model="decoration.theme" :disabled="settingsLocked">
                    <option v-for="(theme, key) in roomDecorThemes" :key="key" :value="key">{{ theme.label }}</option>
                  </select>
                </label>
                <fieldset class="render-decor" :disabled="settingsLocked">
                  <legend>添加软装</legend>
                  <div>
                    <label v-for="(label, key) in decorOptions" :key="key">
                      <input v-model="decoration[key]" type="checkbox">{{ label }}
                    </label>
                  </div>
                </fieldset>
              </template>
            </template>
            <label>补充偏好（选填）<textarea v-model="instructions" aria-label="效果图补充偏好" maxlength="500" rows="3" :disabled="settingsLocked" placeholder="例如：灰色地毯、柔和自然光"></textarea></label>
            <details v-if="experimentEnabled" class="render-experiment" data-testid="render-experiment-panel" open><summary>生图提示词 A/B 实验</summary><label>实验组<select v-model="experimentGroup" aria-label="生图实验组" :disabled="submitting"><option value="A">A · 当前完整技术版</option><option value="B">B · 精简视觉任务版</option><option value="C">C · 精简版且不发送平面图</option><option value="D">D · 精简版＋Direct改写</option><option value="E">E · 完整技术版＋Direct改写</option></select></label><label>样本序号<input v-model.number="experimentSample" aria-label="实验样本序号" type="number" min="1" max="999" :disabled="submitting"></label><p>Seed {{ experimentSeed }} · 每次点击只创建1次收费生图，不会自动批量生成。</p></details>
            <p v-if="experimentEnabled" class="render-hint">当前选择实验 {{ experimentGroup }}：{{ experimentGroup === 'A' || experimentGroup === 'E' ? '完整提示词' : '精简提示词' }}，{{ experimentGroup === 'C' ? '不发送平面图，但保留审核平面图' : '发送无编号平面图' }}，Prompt Extend {{ experimentGroup === 'D' || experimentGroup === 'E' ? 'direct' : 'false' }}。</p>
            <p v-else-if="useDecoration && !useDecorProducts" class="render-hint">使用一张固定机位的装修底图。可布置的位置不足时略过相应软装。家具外观以底图中的示意模型为参考。</p>
            <button class="rounded-lg border border-line px-3 py-2 text-xs disabled:opacity-50" :disabled="!ready || measuringSpacing" @click="measureSpacing">{{ measuringSpacing ? '正在测量…' : '测量已保存的家具间距' }}</button>
            <p v-if="spacingError" role="status" class="render-hint">{{ spacingError }}</p>
            <OfficeCanvasRenderFurnitureSpacing v-if="measuredSpacing" :spacing="measuredSpacing" data-testid="render-current-spacing" />
            <button v-if="props.canGenerate" class="render-primary" :disabled="loading || !ready || submitting || !!activeCurrent || !modelReady || (useDecorProducts && !selectedProductCount)" @click="generate">{{ decorSubmitting ? '生成中，请稍后' : submitting ? '正在理解商品并提交…' : activeCurrent ? (downloading(activeCurrent) ? '正在获取已生成的图片…' : '当前布局正在生成…') : useDecoration ? '生成软装预览' : props.formal ? '生成方案效果图' : '生成效果预览' }}</button>
            <p v-if="!props.canGenerate" class="render-hint">只读成员可查看生成记录。</p>
            <p v-else-if="!ready" class="render-hint">{{ props.formal && !props.confirmationId ? '请到全案清单确认当前楼层方案。' : '请先校准当前空间，并摆放家具。' }}</p>
            <p v-if="props.canGenerate && missingPendingModel" role="status" class="render-hint">旧请求缺少模型 ID，请先核对历史任务和平台计费记录。重新选择模型会创建新任务。</p>
            <p v-else-if="props.canGenerate && pending && !submitting" class="render-hint">上次提交结果可能未知。保持参数重试会查询同一生成请求；改动参数会创建新任务。</p>
            <div class="render-history-heading"><strong>生成记录</strong><button :disabled="loading || submitting" @click="load">刷新记录</button></div>
            <p v-if="loading" role="status" class="render-hint">正在读取记录…</p>
            <p v-else-if="!jobs.length" class="render-hint">尚无效果预览</p>
            <button v-for="job in jobs" :key="job.previewId" class="render-history-item" :class="{ selected: selected?.previewId === job.previewId }" @click="selectedId = job.previewId">
              <span>{{ job.decoration ? '软装概念图' : job.generationExperiment?.planHasInstanceLabels ? '场景图机位' : job.view === 'AUTO' ? '自动构图' : job.sourceType === 'whiteModelView' ? '白模视角' : job.view === 'ISOMETRIC' ? '鸟瞰' : '室内透视' }} · {{ statusText(job) }} <b v-if="stale(job)">历史布局</b></span><small>{{ job.modelOption?.label ?? modelLabel(job.model) }}<template v-if="job.view !== 'AUTO'"> · {{ job.style }}</template> · {{ time(job.createdAt) }}</small>
            </button>
          </aside>
          <div class="render-result" :aria-busy="submitting || (!auditView && selected && renderPreviewActive(selected.status))">
            <div class="render-result-body">
            <p v-if="priceVisible && priceStatus === 'error'" role="alert" class="render-error">家具价格暂不可用。<button @click="store.loadProductCatalog(false, true)">重新核价</button></p>
            <p v-if="error" role="alert" class="render-error">{{ error }} <button v-if="!auditView && jobs.some(needsPolling)" @click="poll()">重新查询任务</button></p>
            <p v-if="notice" role="status" class="render-hint">{{ notice }}</p>
            <div v-if="decorSubmitting" class="render-wait" role="status">
              <div class="render-spinner"></div><strong>生成中，请稍后</strong>
              <p>正在准备空间和装修底图…</p>
              <p>可返回继续设计，稍后在生成记录中查看结果。</p>
            </div>
            <template v-else-if="selected">
              <OfficeCanvasRenderProductCanvas
                v-if="showProductCanvas && selected.imageUrl"
                :prices="prices" :pricing="pricing"
                :key="selected.previewId" :job="selected" :src="api.imageUrl(selected.imageUrl)" :alt="selected.zoneName + imageKind(selected)"
                :can-retry-location="canRetryLocation" :retrying-location="retryingLocation" @retry-location="retryLocation(selected)"
                :selected-furniture-ids="selectedFurnitureIds"
                @select-furniture="selectedFurnitureIds = $event"
              />
              <img v-else-if="selected.status === 'SUCCEEDED' && selected.imageUrl" class="render-image" :src="api.imageUrl(selected.layoutSafeImageUrl || selected.imageUrl)" :alt="selected.zoneName + imageKind(selected)">
              <div v-else-if="renderPreviewActive(selected.status)" class="render-wait" role="status">
                <div class="render-spinner"></div><strong>{{ selected.generationStage ? '生成中，请稍后' : statusText(selected) + '，请稍候' }}</strong>
                <template v-if="selected.generationStage">
                  <p>{{ stageText(selected) }}</p>
                  <p>可返回继续设计，稍后在生成记录中查看结果。</p>
                </template>
                <template v-else-if="downloading(selected)">
                  <p v-if="auditView">仅查看已保存的状态，项目成员查询时可继续下载。</p>
                  <template v-else>
                    <p v-if="selected.errorMessage">{{ selected.errorMessage }}</p>
                    <p>离开预览后，已开始的下载会继续。如需重试，请尽快返回生成记录，临时链接可能过期。</p>
                  </template>
                </template>
                <p v-else>可返回继续排版，稍后在生成记录中查看。</p>
              </div>
              <div v-else class="render-wait">
                <strong>{{ selected.failureStage === 'DOWNLOAD' ? '效果图已生成，但未能保存' : '本次生成未完成' }}</strong><p>{{ selected.errorMessage || '请重试生成' }}</p>
                <p v-if="props.canGenerate && retryProblem" class="render-hint">{{ retryProblem }}</p>
                <template v-else-if="props.canGenerate">
                  <button v-if="alternateDecorModel" class="render-primary" :disabled="loading || submitting || !ready || !!activeCurrent" @click="retrySelected(alternateDecorModel.id)">改用 {{ alternateDecorModel.label }} 生成</button>
                  <button class="render-primary" :disabled="loading || submitting || !ready || !!activeCurrent || !modelReady" @click="retrySelected()">按当前布局重试生成</button>
                </template>
                <figure v-if="selected.decoration && selected.layoutGuideUrl" class="w-full max-w-2xl text-left">
                  <figcaption class="mb-2 text-xs">本次装修底图 · 3D 预览</figcaption>
                  <img class="render-image" :src="api.imageUrl(selected.layoutGuideUrl)" alt="本次已保存的装修底图">
                </figure>
              </div>
              <div v-if="(!showProductCanvas && canRetryLocation) || selected.locationError" class="render-hint flex flex-wrap items-center gap-2">
                <button v-if="!showProductCanvas && canRetryLocation" type="button" class="underline" :disabled="retryingLocation || selected.locationPending" @click="retryLocation(selected)">
                  {{ selected.locationPending || retryingLocation ? '定位进行中…' : '重新定位商品' }}
                </button>
                <span v-if="selected.locationError" role="status">{{ locationReason(selected.locationError) }}<template v-if="selected.productReferences?.productHotspots?.locatedCount || selected.productReferences?.productHotspots?.candidateCount">，已保留原定位结果</template></span>
              </div>
              <div v-if="qualityAuditRunning(selected) || selected.qualityAudit?.status === 'UNAVAILABLE' || selected.canRetryQualityAudit"
                class="render-hint flex flex-wrap items-center gap-2">
                <span v-if="qualityAuditRunning(selected) || retryingQualityAudit" role="status">正在核对布局与商品…</span>
                <span v-else-if="selected.qualityAudit?.status === 'UNAVAILABLE'" role="status">{{
                  selected.qualityAudit.failureCode === 'TIMEOUT' ? '审核超时' : selected.qualityAudit.failureCode === 'QUEUE_FULL' ? '审核队列已满' : '自动审核暂不可用'
                }}</span>
                <button v-if="props.canGenerate && !auditView && selected.canRetryQualityAudit" type="button" class="underline"
                  data-testid="retry-render-quality-audit" :disabled="retryingQualityAudit || qualityAuditRunning(selected)" @click="retryQualityAudit(selected)">重新审核布局与商品</button>
              </div>
              <details class="render-result-info" data-testid="render-result-info">
                <summary>查看生成信息与审核详情</summary>
                <div class="render-result-info-body">
              <div class="render-result-heading"><strong>{{ selected.zoneName }} · {{ statusText(selected) }}</strong><span>{{ stale(selected) ? '布局已变化，需重新生成' : '对应当前布局' }}</span></div>
              <div v-if="selected.productReferences?.modelRoute || selected.qualityAudit?.route || selected.productReferences?.productHotspots?.requests?.length || selected.productReferences?.failedLocation?.requests?.length"
                class="render-hint" data-testid="render-model-routes">
                <p v-if="selected.productReferences?.modelRoute">生图 · {{ selected.productReferences.modelRoute.modelName || selected.model }}<template v-if="selected.productReferences.modelRoute.gatewayHost"> · {{ selected.productReferences.modelRoute.gatewayHost }}</template></p>
                <p v-for="(request, index) in selected.productReferences?.failedLocation?.requests ?? selected.productReferences?.productHotspots?.requests ?? []"
                  :key="index">商品定位{{ request.source === 'VISION_REGION' ? '补查' : '' }} · {{ request.model || request.requestedModel || '模型未记录' }}<template v-if="request.gatewayHost"> · {{ request.gatewayHost }}</template></p>
                <p v-if="selected.qualityAudit?.route">质量审核 · {{ selected.qualityAudit.model || selected.qualityAudit.route.requestedModel || '模型未记录' }}<template v-if="selected.qualityAudit.route.gatewayHost"> · {{ selected.qualityAudit.route.gatewayHost }}</template></p>
              </div>
              <p v-if="selected.generationExperiment && !jobOption(selected)?.capabilities.fixedScene" class="render-hint" data-testid="render-generation-experiment">实验 {{ selected.generationExperiment.sampleGroup }}<template v-if="selected.generationExperiment.sampleIndex">-{{ selected.generationExperiment.sampleIndex }}</template> · {{ selected.generationExperiment.promptMode }} · {{ selected.generationExperiment.referenceMode }} · Prompt Extend {{ selected.generationExperiment.promptExtend ? selected.generationExperiment.promptExtendMode : 'false' }} · Seed {{ selected.generationExperiment.seed ?? '默认' }}</p>
              <div v-if="selected.generationTiming" class="render-timing" data-testid="render-generation-timing"><strong>{{ timingTitle(selected) }}</strong><p v-if="timingDetail(selected)">{{ timingDetail(selected) }}</p><small v-if="selected.generationExperiment?.promptExtendMode === 'direct'">Direct改写包含在本次任务耗时中，当前无法从服务商单独拆出改写耗时。</small></div>
              <p v-if="selected.sourceType === 'whiteModelView'" class="render-hint" data-testid="render-source-type">结构参考：3D 白模视角截图（视角与布局以截图为准）</p>
              <div v-if="selected.decoration" class="render-hint flex flex-wrap items-baseline gap-x-3" data-testid="render-decor-result">
                <span>软装概念图 · {{ roomDecorThemes[selected.decoration.theme].label }}。本次使用装修底图{{ selected.productImagesUsed ? '和已选商品参考。' : '和示意家具。' }}</span>
                <a v-if="selected.layoutGuideUrl" :href="api.imageUrl(selected.layoutGuideUrl)" target="_blank" rel="noopener" class="underline">查看实际提交的装修底图</a>
                <button v-if="props.canGenerate && modelOption(selected.model)?.capabilities.decorProducts && selectedProductCount && selected.status === 'SUCCEEDED' && !selected.productImagesUsed"
                  type="button" class="underline" :disabled="settingsLocked || !modelReady" @click="useProductDecoration(selected)">切换到装修底图＋已选商品</button>
              </div>
              <p v-else-if="selected.snapshot.furniture.some(item => item.productId) && !selected.productImagesUsed" class="render-outdated" role="status">此任务未使用所选商品图片，请重新生成以参考商品外观。</p>
              <p v-if="selected.productImagesUsed" class="render-hint" data-testid="render-product-images-used">已使用 {{ selected.productReferences?.items.length || 0 }} 款所选商品、{{ selected.productReferences?.items.reduce((sum, item) => sum + (item.usedImageCount || 1), 0) || 0 }} 张图片作为外观参考。</p>
              <p v-if="productAgentText(selected)" class="render-agent" :class="'agent-' + (selected.productUnderstanding?.status || '').toLowerCase()" data-testid="render-product-agent">{{ productAgentText(selected) }}</p>
              <p v-for="item in selected.productReferences?.items.filter(item => item.warnings?.length)" :key="item.productId" class="render-hint">{{ item.name }}：{{ item.warnings?.join('；') }}</p>
              <div v-if="selected.qualityAudit" class="render-audit" :class="'audit-' + qualityStatus(selected).toLowerCase()" data-testid="render-quality-audit">
                <strong>{{ qualityText(selected) }}</strong>
                <p v-if="selected.view === 'AUTO'">{{ selected.generationExperiment?.planHasInstanceLabels ? '机位以场景图为参考，家具位置和间距可对照平面实例图。' : '自动构图采用画面核对，实际位置和间距请对照平面图。' }}</p>
                <p v-if="selected.qualityAudit.furnitureCount && !selected.instanceAudit">家具数量：要求 {{ selected.qualityAudit.furnitureCount.expected }} 件<template v-if="selected.qualityAudit.furnitureCount.observed !== undefined">，识别到 {{ selected.qualityAudit.furnitureCount.observed }} 件</template>。</p>
                <p v-if="selected.qualityAudit.layout?.reason">{{ selected.qualityAudit.layout.reason }}</p>
                <p v-if="selected.qualityAudit.architecture?.reason">建筑：{{ selected.qualityAudit.architecture.reason }}</p>
                <p v-if="selected.qualityAudit.imageQuality?.reason">画面：{{ selected.qualityAudit.imageQuality.reason }}</p>
                <p v-for="item in selected.qualityAudit.items?.filter(item => item.reason)" :key="item.furnitureReferenceId">{{ item.furnitureReferenceId }}<template v-if="item.productReferenceId"> / {{ item.productReferenceId }}</template>：{{ item.reason }}</p>
                <p v-if="selected.qualityAudit.reason">{{ selected.qualityAudit.reason }}</p>
              </div>
              <div v-if="selected.instanceAudit" class="render-audit" :class="'audit-' + selected.instanceAudit.status.toLowerCase()" data-testid="render-instance-audit">
                <strong>逐件审核：{{ { PASS: '通过', FAIL: '未通过', UNCERTAIN: '需人工核对', UNAVAILABLE: '不可用' }[selected.instanceAudit.status] }}</strong>
                <p v-if="selected.instanceAudit.expectedDesks">完整办公桌 {{ selected.instanceAudit.completeDesks }} / {{ selected.instanceAudit.expectedDesks }} 张</p>
                <p v-if="selected.instanceAudit.reason">{{ selected.instanceAudit.reason }}</p>
                <p v-for="item in selected.instanceAudit.items?.filter(item => item.status !== 'PASS')" :key="item.referenceId">{{ item.referenceId }}：{{ item.reason }}</p>
                <p v-for="item in selected.instanceAudit.observations?.filter(item => item.kind === 'DESK' && ['PARTIAL','MERGED'].includes(item.state))" :key="item.detectionId">{{ item.state === 'MERGED' ? '疑似合并' : '结构不完整' }}：{{ item.reason }}</p>
              </div>
              <details v-if="instanceGuideUrl" class="render-reference"><summary>查看图2 · 实例定位图</summary><img :src="api.imageUrl(instanceGuideUrl)" alt="实际提交的同机位编号图及平面实例图"></details>
              <button v-if="props.canGenerate && jobOption(selected)?.capabilities.instanceAudit && selected.status === 'SUCCEEDED' && !selected.auditPending && (!selected.instanceAudit || selected.instanceAudit.status === 'UNAVAILABLE')"
                type="button" class="underline" :disabled="reviewingInstances" @click="reviewInstances(selected)">{{ reviewingInstances ? '正在逐件审核…' : '逐件复核' }}</button>
              <div v-if="selected.geometryAudit" class="render-audit" :class="'audit-' + selected.geometryAudit.status.toLowerCase()" data-testid="render-geometry-audit">
                <strong>位置几何审核：{{ { PASS: '通过', FAIL: '未通过', UNCERTAIN: '需人工核对', UNAVAILABLE: '不可用' }[selected.geometryAudit.status] }}</strong>
                <p v-if="selected.geometryAudit.furnitureCount">几何检测家具：要求 {{ selected.geometryAudit.furnitureCount.expected }} 件，有效识别 {{ selected.geometryAudit.furnitureCount.observed }} 件。</p>
                <p v-if="selected.geometryAudit.composition?.reason">构图：{{ selected.geometryAudit.composition.reason }}</p>
                <p v-if="selected.geometryAudit.room?.iou !== undefined">房间轮廓 IoU：{{ percent(selected.geometryAudit.room.iou) }}</p>
                <p v-for="item in selected.geometryAudit.items" :key="item.referenceId">{{ item.referenceId }}<template v-if="item.productReferenceId"> / {{ item.productReferenceId }}</template>：{{ item.status }} · 中心偏移 {{ percent(item.centerErrorRatio) }} · 地面 IoU {{ percent(item.groundPolygonIou) }}<template v-if="item.reason">；{{ item.reason }}</template></p>
                <p v-if="selected.geometryAudit.reason">{{ selected.geometryAudit.reason }}</p>
              </div>
              <p v-if="stale(selected)" class="render-outdated" role="status">此图绑定生成时的布局快照，仅作为历史预览。</p>
              <div v-if="selected.status === 'SUCCEEDED'" class="render-actions"><span v-if="selected.layoutSafeImageUrl">保留排版预览 · {{ selected.layoutSafeTone ? '3D 家具与 AI 色调' : '3D 家具底图' }}</span><span v-else>AI 生成 · {{ selected.decoration ? '软装概念图' : '概念预览' }} · {{ jobOption(selected)?.label ?? selected.model }}</span><button @click="download(selected)">下载图片</button></div>
              <details v-if="selected.layoutSafeImageUrl && selected.imageUrl" class="render-reference">
                <summary>查看逐件审核有问题的原图</summary>
                <p class="render-hint">上方预览使用画布家具的 3D 几何，实际款式细节可对照商品板。</p>
                <img :src="api.imageUrl(selected.imageUrl)" alt="逐件审核有问题的原图">
              </details>
              <details v-if="selected.productReferences?.furnitureBindings?.length" class="render-reference" data-testid="render-fp-bindings"><summary>查看本次 F/P 商品映射与地面坐标</summary><div class="render-hint"><template v-for="binding in selected.productReferences.furnitureBindings" :key="binding.referenceId"><p><strong>{{ binding.referenceId }} → {{ binding.productReferenceId || '未绑定商品' }}</strong>　{{ binding.type }} · {{ binding.location }}</p><p v-if="selected.productReferences.spatialControl?.furniture.find(item => item.F === binding.referenceId)" class="render-coordinate">世界中心 {{ selected.productReferences.spatialControl.furniture.find(item => item.F === binding.referenceId)?.worldCenterMm.join(', ') }} mm · 旋转 {{ binding.rotation }}° · 平面地面中心 {{ selected.productReferences.spatialControl.furniture.find(item => item.F === binding.referenceId)?.plan.groundCenter1000.join(', ') }} · 白模地面中心 {{ selected.productReferences.spatialControl.furniture.find(item => item.F === binding.referenceId)?.guide.groundCenter1000.join(', ') }}</p></template><p>坐标范围均为 0～1000；地面中心不是家具顶部或标签位置。编号不应出现在最终效果图中。</p></div></details>
              <details v-if="selected.productReferences?.spatialControl?.layoutSemantics?.length" class="render-reference" data-testid="render-layout-semantics"><summary>查看程序识别的排列特征</summary><div class="render-hint"><p v-for="(fact, index) in selected.productReferences.spatialControl.layoutSemantics" :key="index">{{ fact.description }}</p></div></details>
              <details v-if="selected.productReferences?.spatialControl?.furnitureSpacing" class="render-reference" data-testid="render-snapshot-spacing">
                <summary>查看本次生图使用的实测间距</summary>
                <OfficeCanvasRenderFurnitureSpacing :spacing="selected.productReferences.spatialControl.furnitureSpacing" />
              </details>
              <details v-if="selected.productReferences?.items.length" class="render-reference" data-testid="render-product-agent-details"><summary>查看商品理解与选图结果</summary><div v-for="item in selected.productReferences.items" :key="item.productId" class="render-hint"><strong>{{ item.name }} · {{ productAgentItemStatus(item.agentStatus) }}</strong><p>候选 {{ item.candidateImageCount || item.availableImageCount || 0 }} 张，实际使用 {{ item.usedImageCount || 1 }} 张；选中 {{ item.images?.map(image => image.viewId).join('、') || item.imageSha256.slice(0, 12) }}。</p><template v-for="view in item.visualProfile?.views || []" :key="item.productId + ':' + view.imageId"><p v-if="view.imageComposition">{{ view.imageId }}：{{ imageCompositionText(view.imageComposition) }}<template v-if="view.target?.description">；目标：{{ view.target.description }}</template></p><p v-if="view.requiresSubjectIsolation">原图含非目标商品，需主体隔离；{{ view.target?.bbox?.length === 4 ? '已提供目标区域。' : '没有可靠目标区域。' }}</p></template><p v-for="image in item.images?.filter(image => image.isolationMethod && image.isolationMethod !== 'NONE') || []" :key="item.productId + ':crop:' + image.viewId">{{ image.viewId }} 已使用目标框裁剪，原图与生成图摘要分别保存；裁剪不等于像素级分割，请人工核对。</p><p v-if="item.visualProfile?.appearancePrompt">{{ item.visualProfile.appearancePrompt }}</p><p v-if="item.visualProfile?.uncertainties?.length">不确定项：{{ item.visualProfile.uncertainties.join('；') }}</p><p v-if="item.visualProfile">档案 {{ item.visualProfile.schemaVersion }} · {{ item.visualProfile.agentModel }} · {{ item.visualProfile.cacheKey.slice(0, 12) }}</p></div></details>
              <details v-if="selected.productReferences?.sheetUrls.length" class="render-reference"><summary>查看生成时使用的商品参考板</summary><p class="render-hint"><strong v-for="item in selected.productReferences.items" :key="item.referenceId" style="margin-right:12px">{{ item.referenceId }} × {{ item.quantity || item.furnitureReferenceIds?.length || item.furnitureNumbers.length }}</strong></p><img v-for="url in selected.productReferences.sheetUrls" :key="url" :src="api.imageUrl(url)" alt="生成时所选商品外观参考板"><p>每款商品只展示一次，数量由 F/P 映射决定；商品板不负责家具数量和布局。</p></details>
              <details v-if="selected.layoutContext" class="render-reference" data-testid="render-layout-context"><summary>查看本次生成参考的空间与间距</summary><div class="render-hint">
                <p>空间 {{ selected.layoutContext.widthMm }} × {{ selected.layoutContext.depthMm }} mm · 净面积 {{ selected.layoutContext.netAreaM2.toFixed(2) }} ㎡</p>
                <p>主体 {{ selected.layoutContext.primaryCount }} 件 · {{ selected.layoutContext.rowCount }} 排 × {{ selected.layoutContext.columnCount }} 列（混合尺寸按实际位置）</p>
                <p>离墙净距：<span v-for="side in (['left','right','top','bottom'] as const)" :key="side">{{ {left:'左',right:'右',top:'上',bottom:'下'}[side] }} {{ selected.layoutContext.wallClearancesMm[side] ?? '未知' }} mm　</span></p>
                <p v-for="gap in selected.layoutContext.groupGaps" :key="gap.axis + ':' + gap.distanceMm">{{ gap.axis === 'x' ? '横向' : '纵向' }}组间净距 {{ gap.distanceMm }} mm · {{ gap.count }} 处</p>
                <p>{{ selected.layoutContext.sourceDrawing.status === 'AVAILABLE' ? '已关联原户型中的当前空间，采用当前编辑后的轮廓。' : '原户型来源未能可靠对应，采用当前空间轮廓。' }} {{ selected.layoutContext.openingsKnown ? `已按人工标注保留 ${selected.layoutContext.openings?.length || 0} 处门窗；高度为渲染示意。` : '门窗位置未有可靠数据，生成时不作为既有事实。' }}</p>
                <p v-if="selected.layoutContext.unresolvedOpeningIds?.length">另有 {{ selected.layoutContext.unresolvedOpeningIds.length }} 处门窗净空未能可靠贴墙，未在效果图中猜测位置。</p>
              </div></details>
              <details v-if="selected.layoutGuideUrl && !(selected.decoration && selected.status === 'FAILED')" class="render-reference"><summary>{{ selected.decoration ? '查看本次装修底图' : selected.sourceType === 'sharedThreeScene' ? '查看图1 · 固定机位 Three.js 白模' : '查看实际参与生图的图1 · 无编号45°空间参考' }}</summary><img :src="api.imageUrl(selected.layoutGuideUrl)" :alt="selected.decoration ? '实际参与生图的装修底图' : '实际参与生图的无编号空间立体参考'"><p v-if="selected.sourceType === 'sharedThreeScene'">沿用 3D 白模的家具和墙体模型，以固定机位导出。</p><p v-else-if="!selected.decoration">用于核对空间和家具的立体布局。</p></details>
              <details v-if="selected.planGuideUrl" class="render-reference" data-testid="render-plan-guide">
                <summary v-if="orientationPlanNumber">查看图{{ orientationPlanNumber }} · 平面核对图</summary>
                <summary v-else>{{ selected.generationExperiment?.referenceMode === 'GUIDE_PRODUCT' ? '查看平面核对图' : `查看图2 · ${selected.generationExperiment?.planHasInstanceLabels ? '平面实例图' : '平面布局'}` }}</summary>
                <img :src="api.imageUrl(selected.planGuideUrl)" alt="平面布局参考">
                <p v-if="orientationPlanNumber">按 F 编号对照图2。箭头指向椅子和沙发的面向、办公桌坐人侧、柜门开启侧或前台接待面；多向工位分别标出各坐人侧。无明确正面的家具仅用线段标示布局轴向。</p>
                <p v-else-if="selected.generationExperiment?.planHasInstanceLabels">F 编号对应每件家具，箭头表示朝向。未选款家具单独标出。</p>
                <p v-else>用于核对家具数量、位置、朝向和间距。</p>
              </details>
              <details v-if="selected.productReferences?.bindingGuideUrl" class="render-reference" data-testid="render-binding-guide">
                <summary>{{ usesBindingGuide ? '查看图2 · 同机位家具编号图' : '查看仅供审核的 F 编号45°参考' }}</summary>
                <img :src="api.imageUrl(selected.productReferences.bindingGuideUrl)" :alt="usesBindingGuide ? '本次提交的同机位家具编号图' : '仅供商品审核和人工追溯的带F编号空间参考'">
                <p>{{ usesBindingGuide ? '同机位的 F 编号标出每件家具在装修底图中的位置，与商品板上的绑定对应。' : '用于商品审核和人工核对 F/P 对应关系。' }}</p>
              </details>
              <details v-if="selected.viewImageUrl" class="render-reference" data-testid="render-view-source-detail"><summary>查看生成时的视角截图</summary><img :src="api.imageUrl(selected.viewImageUrl)" alt="生成时使用的 3D 白模视角截图"><p>本图以该白模截图的视角、透视与家具布局为结构参考生成。</p></details>
              <details v-if="selected.referenceUrl && !selected.planGuideUrl" class="render-reference"><summary>查看历史任务的布局参考 · {{ selected.snapshot.furniture.length }} 个模块</summary><img :src="api.imageUrl(selected.referenceUrl)" alt="历史任务的空间与家具布局参考图"><p>旧版平面图仅供人工核对，未参与生图。</p></details>
                </div>
              </details>
            </template>
            <div v-else class="render-empty"><span>空间排版 → 效果预览</span><h3>看看这个空间的立体效果</h3><p>{{ capabilities?.fixedScene ? '机位沿用立体场景图，模型根据空间选择材质和光照。' : '模型会根据空间和家具自行选择风格与取景。' }}</p></div>
            </div>
            <OfficeCanvasRenderFurnitureFooter v-if="furnitureSlots.length" :slots="furnitureSlots" :pricing="pricing" :selected-furniture-ids="selectedFurnitureIds" @select="selectFooterSlot" />
          </div>
        </div>
      </section>
</template>

<style scoped>
.render-decor legend{font-size:12px;font-weight:600;margin-bottom:6px}
.render-decor > div{display:flex;flex-wrap:wrap;gap:6px 12px}
.render-settings .render-decor label{flex-direction:row;align-items:center;font-weight:400;cursor:pointer}
.render-settings .render-decor input{width:14px;height:14px;padding:0;accent-color:#9c7047}
.render-preview{display:flex;flex:1;min-width:0;flex-direction:column;background:#fff;color:#45413b;overflow:hidden;overflow-wrap:anywhere}
.render-preview header{display:flex;align-items:center;gap:12px;padding:8px 16px;border-bottom:1px solid #e9e3db}
.render-preview h2{font-size:16px;font-weight:700}
.render-preview header button{flex:none;display:inline-flex;align-items:center;gap:6px;padding:6px 10px;font-size:12px;border:1px solid #ded8cf;border-radius:8px}
.render-preview header button:hover{background:#faf8f5}
.render-content{display:flex;flex:1;min-height:0}
.render-settings{width:300px;flex:none;border-left:1px solid #e9e3db;overflow:auto;padding:18px;display:flex;flex-direction:column;gap:14px}
.render-settings>*{flex-shrink:0;min-width:0}
.render-concept{font-size:12px;line-height:1.7;background:#f7efe1;color:#866a39;padding:12px;border-radius:10px}
.render-settings label{display:flex;flex-direction:column;gap:7px;font-size:12px;font-weight:600}
.render-settings input,.render-settings select,.render-settings textarea{border:1px solid #ded8cf;border-radius:8px;padding:9px;font-size:12px;font-weight:400;background:white;width:100%}
.render-hint{font-size:11px;line-height:1.8;color:#888075}
.render-view-preview{margin:0;display:flex;flex-direction:column;gap:6px}
.render-view-preview img{display:block;width:100%;aspect-ratio:3/2;object-fit:contain;border:1px solid #e9e3db;border-radius:8px;background:#f3f0ea}
.render-view-preview-empty{display:grid;place-items:center;min-height:110px;padding:12px;border:1px dashed #ded8cf;border-radius:8px;background:#faf8f5;color:#888075;font-size:11px;line-height:1.7;text-align:center}
.render-view-preview figcaption{font-size:11px;color:#82786b}
.render-primary{border-radius:9px;background:#9c7047;color:white;padding:11px 14px;font-size:12px;font-weight:600}
.render-primary:disabled{opacity:.5;cursor:not-allowed}
.render-history-heading{display:flex;justify-content:space-between;font-size:12px;border-top:1px solid #e9e3db;padding-top:16px}
.render-history-heading button,.render-actions button{color:#976c43;font-size:12px}
.render-history-item{text-align:left;border:1px solid #e8e1d8;border-radius:8px;padding:10px;font-size:11px}
.render-history-item.selected{border-color:#ae8254;background:#fcf7ef}
.render-history-item small{display:block;color:#8a8073;margin-top:5px}
.render-history-item b{font-size:10px;color:#b17529;margin-left:4px}
.render-result{order:-1;flex:1;min-width:0;min-height:0;overflow:hidden;background:#faf8f5;display:flex;flex-direction:column}
.render-result-body{flex:1;min-height:0;overflow:auto;padding:22px;display:flex;flex-direction:column;gap:14px}
.render-result-info>summary{cursor:pointer;padding:8px 0;font-size:12px;font-weight:600;color:#82786b}
.render-result-info-body{display:flex;flex-direction:column;gap:14px;padding-top:6px}
.render-result-heading{display:flex;justify-content:space-between;gap:10px;font-size:13px}
.render-result-heading span{font-size:11px;color:#8a8073}
.render-outdated{background:#fff0d9;color:#986f2d;padding:10px;border-radius:8px;font-size:12px}
.render-error{background:#fff0ed;color:#a64c38;padding:12px;border-radius:8px;font-size:12px;line-height:1.7}
.render-error button{text-decoration:underline;margin-left:8px}
.render-image{width:100%;flex:none;max-height:70vh;object-fit:contain;background:#eee9e0;border-radius:12px}
.render-wait,.render-empty{flex:1;min-height:280px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:16px;text-align:center;padding:30px}
.render-wait p,.render-empty p{font-size:12px;line-height:1.8;color:#8a8073}
.render-empty span{font-size:11px;color:#a17d54;letter-spacing:2px}
.render-empty h3{font-size:23px;font-weight:600}
.render-spinner{width:34px;height:34px;border:3px solid #e8dfd1;border-top-color:#9c7047;border-radius:50%;animation:render-spin 1s linear infinite}
.render-actions{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
.render-actions span{font-size:10px;color:#8a8073}
.render-actions button{border:1px solid #d9c9b5;border-radius:8px;padding:7px 14px}
.render-reference{font-size:11px;color:#82786b}
.render-reference summary{cursor:pointer;padding:6px 0}
.render-reference img{width:100%;max-height:320px;object-fit:contain;background:white;border-radius:8px}
.render-reference p{margin-top:7px}
@keyframes render-spin{to{transform:rotate(360deg)}}
@media(max-width:760px){
  .render-content{flex-direction:column;overflow:auto}
  .render-settings{width:auto;border-left:0;border-top:1px solid #e9e3db;overflow:visible}
  .render-result{flex:none;overflow:visible;min-height:320px}
  .render-result-body{flex:none;overflow:visible;padding:16px}
  .render-result-heading{flex-direction:column}
}
.render-agent{padding:10px 12px;border-radius:8px;font-size:12px;line-height:1.7;background:#edf4f6;color:#39616b}.agent-partial,.agent-unavailable{background:#fff0d9;color:#986f2d}.agent-disabled,.agent-not_required{background:#f3f0eb;color:#82786b}.render-audit{padding:11px 13px;border-radius:8px;font-size:12px;line-height:1.7}.render-audit p{margin-top:4px}.audit-pass{background:#edf6ed;color:#376b3d}.audit-fail{background:#fff0ed;color:#a64c38}.audit-uncertain,.audit-unavailable{background:#fff0d9;color:#986f2d}
.render-coordinate{padding-left:10px;color:#6d7478}.render-experiment{padding:10px 0;font-size:11px}.render-experiment summary{cursor:pointer;font-weight:600}.render-experiment p{color:#82786b;line-height:1.5}.render-timing{padding:8px 12px;border-radius:8px;background:#edf4f6;color:#39616b;font-size:12px}.render-timing p,.render-timing small{display:block;margin-top:3px}.render-hint strong{color:#62574b}
</style>
