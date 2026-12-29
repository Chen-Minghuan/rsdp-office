<script setup lang="ts">
import type { ZoneObject } from '~/types/office'
import type { ProjectBudget, ProjectReferenceImage, WorkspaceProject } from '~/types/workspace'
import type { RoomSchemeState } from '~/types/productScheme'
import projectReferenceCover from '~/assets/project-reference-cover.png'
import { projectOverviewRoute } from '~/utils/projectBenchRoutes'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { ringProblem, zoneMeasurements } from '~/utils/spatial/review'
import { isSchemeSlot, schemeStateSlots } from '~/utils/schemeSlots'
import { ZONE_TYPES } from '~/utils/sample'
import type { DecisionCategory, DecisionExtractResponse, DecisionProfile, DecisionProjectStats } from '~/utils/decisionCard'
import { orderedQuestionIds } from '~/utils/decisionCard'
import { orderZonesByStructureFloor } from '~/utils/spaceStructureDraft'

const props = defineProps<{ project: WorkspaceProject; floorId: string }>()
const store = useOfficeStore()
const router = useRouter()
const officeApi = useOfficeApi()
const loadedBudget = ref<ProjectBudget>()
const { storageScope, user } = useAuth()
const budgetApi = useWorkspaceApi()
const workspace = useWorkspaceStore()
const referenceSaver = useFloorReferenceSaver()
const pricingRevision = ref(0)
const {
  promptOpen: spaceEditPromptOpen,
  highlightButton: spaceEditButtonHighlighted,
  clearHighlight: clearSpaceEditButtonHighlight,
  reset: resetSpaceEditGuard,
} = useSpaceEditGuard()
const canvasEditButtonRef = ref<HTMLButtonElement | null>(null)

/** 仅具有项目 EDIT 权限的成员可上传/删除楼层参考图，只读成员不显示编辑入口。 */
const canEditProject = computed(() => !props.project.auditView && (!authEnabled || user.value?.role === 'DEALER'
  || projectPermissionsFor(props.project, user.value?.userId).includes('EDIT')))

/** 项目参考图：优先显示后端 uploads/project-cover 按项目 ID 保存的上传图，没有时显示默认参考图。 */
const referenceImageInput = ref<HTMLInputElement | null>(null)
const uploadedReferenceImageUrl = ref('')
const referenceImageError = ref('')
const referenceImageSrc = computed(() => uploadedReferenceImageUrl.value || projectReferenceCover)
let referenceImageLoadToken = 0

function referenceImageUploadError(cause: unknown) {
  const message = (cause as { data?: { message?: string } } | null)?.data?.message
  if (message) return message
  return cause instanceof Error && cause.message ? cause.message : '参考图保存失败，请稍后重试'
}

function chooseReferenceImage() {
  if (!canEditProject.value) return
  referenceImageError.value = ''
  referenceImageInput.value?.click()
}

async function onReferenceImageSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !/\.(png|jpe?g)$/i.test(file.name) || !['image/png', 'image/jpeg'].includes(file.type)) {
    if (file) referenceImageError.value = '仅支持上传 JPG、PNG 格式的图片'
    return
  }
  const projectId = props.project.projectId
  const token = ++referenceImageLoadToken
  referenceImageError.value = ''
  try {
    await officeApi.uploadProjectReferenceImage(projectId, file)
    if (props.project.projectId !== projectId || token !== referenceImageLoadToken) return
    const url = URL.createObjectURL(file)
    if (uploadedReferenceImageUrl.value) URL.revokeObjectURL(uploadedReferenceImageUrl.value)
    uploadedReferenceImageUrl.value = url
  } catch (cause) {
    if (props.project.projectId === projectId && token === referenceImageLoadToken) {
      referenceImageError.value = referenceImageUploadError(cause)
    }
  }
}

watch([() => props.project.projectId, storageScope], async ([projectId], _, onCleanup) => {
  let active = true
  let blobUrl = ''
  const token = ++referenceImageLoadToken
  if (uploadedReferenceImageUrl.value) {
    URL.revokeObjectURL(uploadedReferenceImageUrl.value)
    uploadedReferenceImageUrl.value = ''
  }
  referenceImageError.value = ''
  onCleanup(() => {
    active = false
    if (blobUrl) URL.revokeObjectURL(blobUrl)
  })
  try {
    const blob = await officeApi.getProjectReferenceImage(projectId)
    if (!active || token !== referenceImageLoadToken) return
    blobUrl = URL.createObjectURL(blob)
    uploadedReferenceImageUrl.value = blobUrl
  } catch (cause) {
    if (!active || token !== referenceImageLoadToken) return
    const error = cause as { status?: number; statusCode?: number; response?: { status?: number } }
    const status = error?.response?.status ?? error?.statusCode ?? error?.status
    // 只有明确不存在上传图时静默回退；读取失败须与无图片状态区分。
    if (status !== 404) referenceImageError.value = '项目参考图读取失败，请稍后重试'
  }
}, { immediate: true })

onBeforeUnmount(() => {
  if (uploadedReferenceImageUrl.value) {
    URL.revokeObjectURL(uploadedReferenceImageUrl.value)
    uploadedReferenceImageUrl.value = ''
  }
  resetSpaceEditGuard()
})
const documentManualFloor = computed(() => workspace.currentFloor?.spaceMode === 'DOCUMENT_MANUAL')
const upload = useFloorDrawingUpload({
  canEdit: canEditProject,
  auditView: computed(() => props.project.auditView === true),
  autoRecognize: false,
  autoApplyRecognition: true,
  uploadBlocked: documentManualFloor,
})

/** 上传完成后不自动识别，由上传按钮下方的「识别图纸」按钮复用同一识别流程。 */
const recognizeDrawingLabel = computed(() => {
  if (upload.isParsing) return upload.activeFile === upload.currentFile?.name ? '识别中…' : '处理中…'
  return '识别图纸'
})

/** 总览内容区均可接收图纸文件；进入子元素时累计层级，避免提示层在元素间移动时闪烁。 */
const floorDrawingDragActive = ref(false)
let floorDrawingDragDepth = 0

function hasDraggedFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

function resetFloorDrawingDrag() {
  floorDrawingDragDepth = 0
  floorDrawingDragActive.value = false
}

function onFloorDrawingDragEnter(event: DragEvent) {
  if (!hasDraggedFiles(event) || !canEditProject.value || upload.busy) return
  event.preventDefault()
  floorDrawingDragDepth += 1
  floorDrawingDragActive.value = true
}

function onFloorDrawingDragOver(event: DragEvent) {
  if (!hasDraggedFiles(event)) return
  // 即使只读或忙碌也阻止浏览器直接打开文件，但不提供上传反馈。
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = canEditProject.value && !upload.busy ? 'copy' : 'none'
}

function onFloorDrawingDragLeave() {
  if (!floorDrawingDragDepth) return
  floorDrawingDragDepth -= 1
  if (!floorDrawingDragDepth) floorDrawingDragActive.value = false
}

function onFloorDrawingDrop(event: DragEvent) {
  resetFloorDrawingDrag()
  // 按钮自身的上传面板已经处理过的 drop 不再冒泡重复上传。
  if (event.defaultPrevented || !hasDraggedFiles(event)) return
  event.preventDefault()
  if (!canEditProject.value || upload.busy) return
  void upload.onDrop(event)
}

watch([() => props.project.projectId, () => props.floorId, storageScope], resetFloorDrawingDrag)

/** 当前楼层已有图纸，或识别成功后，上传按钮改为展示正在使用的图纸名称。 */
const currentDrawingName = computed(() => upload.currentFile?.name
  || (upload.recognitionResult && !upload.hasRunningResult && upload.recognitionResult.status !== 'failed'
    ? upload.recognitionResult.sourceName || '' : ''))

/** 楼层级参考图：按当前项目与楼层区分，整体替换保存，成功后回写工作区缓存。 */
const floorReferences = computed(() => props.project.floors.find(floor => floor.floorId === props.floorId)?.referenceImages ?? [])
const referenceSaving = computed(() => referenceSaver.isSaving(props.project.projectId, props.floorId))
const referenceSaveError = computed(() => referenceSaver.errorFor(props.project.projectId, props.floorId))

function addFloorReferences(images: ProjectReferenceImage[]) {
  if (!canEditProject.value) return
  void referenceSaver.addFloorReferences(props.project.projectId, props.floorId, images)
}

function removeFloorReference(url: string) {
  if (!canEditProject.value) return
  void referenceSaver.removeFloorReference(props.project.projectId, props.floorId, url)
}

function keepOnlyFloorReference(url: string) {
  if (!canEditProject.value) return
  void referenceSaver.keepOnlyFloorReference(props.project.projectId, props.floorId, url)
}

function replaceFloorReferences(images: ProjectReferenceImage[]) {
  if (!canEditProject.value) return
  void referenceSaver.saveFloorReferences(props.project.projectId, props.floorId, images)
}

watch([() => props.project.projectId, storageScope, pricingRevision], async ([projectId], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  loadedBudget.value = undefined
  if (!pricingRevision.value && props.project.budgetTotal != null) return
  try {
    const totals = await budgetApi.listProjectBudgets()
    if (active) loadedBudget.value = totals?.[projectId]
  } catch { /* The budget is optional in the project overview. */ }
}, { immediate: true })

const floors = computed(() => [...props.project.floors].sort((a, b) => a.sortOrder - b.sortOrder))

/** 楼层名称行内编辑与新增楼层状态。 */
const addingFloor = ref(false)
const editingFloorId = ref('')
const editingFloorName = ref('')
const editingFloorOriginal = ref('')
const savingFloorName = ref(false)
const floorActionError = ref('')
const floorNameInput = ref<HTMLInputElement | HTMLInputElement[] | null>(null)

watch(() => props.project.projectId, () => {
  editingFloorId.value = ''
  floorActionError.value = ''
})

function focusFloorNameInput(select = false) {
  const input = Array.isArray(floorNameInput.value) ? floorNameInput.value[0] : floorNameInput.value
  input?.focus()
  if (select) input?.select()
}

/** 生成不与现有楼层重名的默认名称，如已存在 3F 则顺延。 */
function nextFloorName() {
  const existing = new Set(floors.value.map(floor => floor.floorName.trim().toLowerCase()))
  let index = floors.value.length + 1
  let name = `${index}F`
  while (existing.has(name.toLowerCase())) {
    index += 1
    name = `${index}F`
  }
  return name
}

async function addFloor() {
  if (!canEditProject.value || addingFloor.value) return
  const projectId = props.project.projectId
  floorActionError.value = ''
  addingFloor.value = true
  try {
    const floor = await workspace.createFloor(projectId, nextFloorName())
    if (props.project.projectId !== projectId) return
    startFloorRename(floor)
  } catch (cause) {
    if (props.project.projectId !== projectId) return
    floorActionError.value = cause instanceof Error ? cause.message : '新增楼层失败'
  } finally {
    addingFloor.value = false
  }
}

function startFloorRename(floor: { floorId: string; floorName: string }) {
  if (!canEditProject.value || savingFloorName.value) return
  floorActionError.value = ''
  editingFloorId.value = floor.floorId
  editingFloorName.value = floor.floorName
  editingFloorOriginal.value = floor.floorName
  nextTick(() => focusFloorNameInput(true))
}

function cancelFloorRename() {
  if (!savingFloorName.value) editingFloorId.value = ''
}

async function saveFloorName() {
  if (!editingFloorId.value || savingFloorName.value) return
  const projectId = props.project.projectId
  const floorId = editingFloorId.value
  const name = editingFloorName.value.trim()
  if (!name) {
    floorActionError.value = '楼层名称不能为空'
    nextTick(() => focusFloorNameInput())
    return
  }
  if (name === editingFloorOriginal.value) {
    editingFloorId.value = ''
    return
  }
  savingFloorName.value = true
  floorActionError.value = ''
  try {
    await workspace.updateFloorName(projectId, floorId, name)
    if (editingFloorId.value === floorId) editingFloorId.value = ''
  } catch (cause) {
    if (props.project.projectId !== projectId) return
    floorActionError.value = cause instanceof Error ? cause.message : '楼层名称保存失败'
    nextTick(() => focusFloorNameInput())
  } finally {
    savingFloorName.value = false
  }
}

const showProposalDate = ref(false)
const proposalTargetDate = ref('')
const proposalDateStorageKey = (projectId: string) => `rsdp-office:proposal-target-date:${projectId}`

watch(() => props.project.projectId, (projectId) => {
  const stored = localStorage.getItem(proposalDateStorageKey(projectId)) ?? ''
  proposalTargetDate.value = /^\d{4}-\d{2}-\d{2}$/.test(stored) ? stored : ''
}, { immediate: true })

function onProposalDateSave(date: string) {
  proposalTargetDate.value = date
  if (date) localStorage.setItem(proposalDateStorageKey(props.project.projectId), date)
  else localStorage.removeItem(proposalDateStorageKey(props.project.projectId))
  showProposalDate.value = false
}

const todayStamp = ref(new Date().toDateString())
function refreshToday() { todayStamp.value = new Date().toDateString() }
function refreshBudget() { pricingRevision.value++ }
function onZoneOverwriteKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !upload.zoneOverwritePending || upload.isApplying) return
  event.preventDefault()
  upload.cancelZoneOverwrite()
}
function openDrawingDeleteDialog() {
  if (!canEditProject.value || !hasFloorDrawing.value || upload.busy || store.canvasCartBusy) return
  drawingDeleteSnapshot.value = store.floorDrawingRemovalSnapshot()
  drawingDeleteError.value = ''
  drawingDeleteDialogOpen.value = true
  void nextTick(() => drawingDeleteCancelButton.value?.focus())
}
function closeDrawingDeleteDialog() {
  if (upload.isDeletingDrawing || !drawingDeleteDialogOpen.value) return
  drawingDeleteDialogOpen.value = false
  drawingDeleteSnapshot.value = null
  drawingDeleteError.value = ''
}
async function confirmDeleteDrawing() {
  if (!canEditProject.value || !hasFloorDrawing.value || upload.isDeletingDrawing || hasLockedDrawingSpace.value) return
  const contextFloorId = props.floorId
  const contextScope = storageScope.value
  drawingDeleteError.value = ''
  const expected = drawingDeleteSnapshot.value
  if (!expected) return
  const result = await upload.deleteDrawingAndSpaces(expected)
  if (props.floorId !== contextFloorId || storageScope.value !== contextScope || !canEditProject.value) return
  if (result.ok) {
    drawingDeleteDialogOpen.value = false
    drawingDeleteError.value = ''
  } else {
    drawingDeleteError.value = result.error
  }
}
function onDrawingDeleteKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !drawingDeleteDialogOpen.value || upload.isDeletingDrawing) return
  event.preventDefault()
  event.stopPropagation()
  closeDrawingDeleteDialog()
}
let todayTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  todayTimer = setInterval(refreshToday, 60_000)
  document.addEventListener('visibilitychange', refreshToday)
  window.addEventListener('office:pricing-changed', refreshBudget)
  window.addEventListener('keydown', onZoneOverwriteKeydown)
  window.addEventListener('keydown', onDrawingDeleteKeydown)
})
onBeforeUnmount(() => {
  clearInterval(todayTimer)
  document.removeEventListener('visibilitychange', refreshToday)
  window.removeEventListener('office:pricing-changed', refreshBudget)
  window.removeEventListener('keydown', onZoneOverwriteKeydown)
  window.removeEventListener('keydown', onDrawingDeleteKeydown)
})

const proposalDays = computed(() => {
  todayStamp.value // 跨日后触发重新计算
  if (!proposalTargetDate.value) return null
  const target = new Date(`${proposalTargetDate.value}T00:00:00`)
  if (Number.isNaN(target.getTime())) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.max(0, Math.round((target.getTime() - today.getTime()) / 86400000))
})

const memberName = (member: { displayName: string; username: string } | null) => member ? member.displayName || member.username : ''
const teamText = computed(() => {
  const leader = memberName(props.project.leader)
  const collaborators = props.project.collaborators.map(memberName).filter(Boolean)
  if (leader && collaborators.length) return `${leader} | ${collaborators.join('；')}`
  return leader || collaborators.join('；') || '暂无团队成员'
})
const budget = computed(() => {
  const { budgetTotal, budgetStatus } = loadedBudget.value ?? props.project
  if (budgetTotal == null || budgetStatus === 'UNAVAILABLE') return '—'
  return money(budgetTotal)
})
const drawing = computed(() => store.initialized && store.workspaceId === props.floorId ? store.files[0] : undefined)
/** 仅当前楼层的画布已加载且存在图纸文件时显示删除入口；无图纸时隐藏。 */
const hasFloorDrawing = computed(() => Boolean(drawing.value))
const drawingDeleteDialogOpen = ref(false)
const drawingDeleteSnapshot = shallowRef<ReturnType<typeof store.floorDrawingRemovalSnapshot> | null>(null)
const drawingDeleteError = ref('')
const drawingDeleteCancelButton = ref<HTMLButtonElement | null>(null)
const hasLockedDrawingSpace = computed(() => store.zones.some(zone => zone.locked))
watch(hasFloorDrawing, (present) => {
  if (!present) {
    drawingDeleteDialogOpen.value = false
    drawingDeleteError.value = ''
  }
})
const drawingPreview = computed(() => drawing.value ? upload.recognizedPreviewImage() : null)
const readOnlyDrawingPreview = ref<HTMLDialogElement | null>(null)

/** 上传按钮背景：优先当前上传的图片原图，其次识别/已匹配方案预览；加载失败的地址自动回退为文字卡片。 */
const failedButtonBackgroundUrls = ref<string[]>([])
const buttonBackgroundImage = computed(() => {
  const candidates = [upload.localPreviewUrl, drawingPreview.value]
  return candidates.find((url): url is string => Boolean(url) && !failedButtonBackgroundUrls.value.includes(url!)) ?? ''
})

watch([() => props.floorId, storageScope, drawing, drawingPreview], () => {
  failedButtonBackgroundUrls.value = []
})

/** 当前楼层各空间的 Plan A/B/C 方案状态：与方案确认页共用同一后端状态。 */
const zoneSchemeStates = reactive<Record<string, RoomSchemeState>>({})
const zoneSchemeErrors = reactive<Record<string, string>>({})
const zoneSchemeRequests = new Map<string, symbol>()
const zoneIdsKey = computed(() => store.zones.map(zone => zone.id).join('|'))

function clearZoneSchemeReads() {
  zoneSchemeRequests.clear()
  for (const key of Object.keys(zoneSchemeStates)) delete zoneSchemeStates[key]
  for (const key of Object.keys(zoneSchemeErrors)) delete zoneSchemeErrors[key]
}

async function loadZoneSchemes() {
  const floorId = props.floorId
  const projectId = props.project.projectId
  if (!floorId || !store.apiReady || store.workspaceId !== floorId) return
  const pendingIds = store.zones
    .map(zone => zone.id)
    .filter(id => !Object.hasOwn(zoneSchemeStates, id) && !Object.hasOwn(zoneSchemeErrors, id) && !zoneSchemeRequests.has(id))
  await Promise.all(pendingIds.map(async (id) => {
    const request = Symbol()
    zoneSchemeRequests.set(id, request)
    const current = () => zoneSchemeRequests.get(id) === request
      && props.floorId === floorId && props.project.projectId === projectId
    try {
      const state = await officeApi.loadRoomScheme(floorId, id)
      if (!current()) return
      if (!state || !isSchemeSlot(state.activeSlot)
        || (state.confirmedSlot != null && !isSchemeSlot(state.confirmedSlot))
        || (state.slots != null && (!Array.isArray(state.slots) || state.slots.some(slot => !isSchemeSlot(slot))))) {
        throw new Error('方案状态读取失败')
      }
      zoneSchemeStates[id] = {
        activeSlot: state.activeSlot,
        alternativeSaved: state.alternativeSaved === true,
        confirmedSlot: state.confirmedSlot ?? null,
        slots: state.slots?.filter(isSchemeSlot),
      }
    } catch (cause) {
      if (current()) {
        zoneSchemeErrors[id] = cause instanceof Error && cause.message ? cause.message : '方案状态读取失败'
      }
    } finally {
      if (zoneSchemeRequests.get(id) === request) zoneSchemeRequests.delete(id)
    }
  }))
}

watch([() => props.floorId, () => props.project.projectId, zoneIdsKey, () => store.apiReady,
  () => store.workspaceId, storageScope], () => {
  clearZoneSchemeReads()
  void loadZoneSchemes()
}, { immediate: true })

onBeforeUnmount(() => {
  zoneSchemeRequests.clear()
})

/**
 * 客户确认状态：只有 confirmedSlot 非空才表示已确认；
 * 仅有 Plan A 或已保存 Plan B 但未确认，都显示待确认。
 */
function zoneCustomerConfirmStatus(zoneId: string) {
  if (Object.hasOwn(zoneSchemeErrors, zoneId)) return { label: '—', title: zoneSchemeErrors[zoneId], tone: '' }
  const state = zoneSchemeStates[zoneId]
  if (!state) return { label: '—', title: '正在读取方案状态', tone: '' }
  if (state.confirmedSlot) return { label: `已确认|Plan ${state.confirmedSlot}`, title: '', tone: 'confirmed' }
  return { label: '待确认', title: '', tone: 'pending' }
}

/**
 * 空间方案状态：
 * 无方案状态或读取失败 → 未完成；仅有 Plan A → Plan A；已保存多个方案 → 按 A/B/C 顺序显示。
 */
function zonePlanStatus(zoneId: string) {
  if (Object.hasOwn(zoneSchemeErrors, zoneId)) return { label: '未完成', title: zoneSchemeErrors[zoneId] }
  const state = zoneSchemeStates[zoneId]
  if (!state) return { label: '未完成', title: '' }
  if (state.alternativeSaved) return { label: schemeStateSlots(state).map(slot => `Plan ${slot}`).join(' | '), title: '' }
  return { label: 'Plan A', title: '' }
}

/** 空间用途标签（开放办公区/会议室等），与空间核对画布下拉一致；未知类型回退原始值。 */
function zoneUsageLabel(type: string | undefined) {
  return ZONE_TYPES.find(([value]) => value === type)?.[1] || type || '未设置用途'
}

const tableStructureFloor = computed(() => workspace.spaceStructure && workspace.spaceStructureProjectId === props.project.projectId
  ? workspace.spaceStructure.floors.find(floor => floor.floorId === props.floorId) || null : null)

const zoneRows = computed(() => {
  const mismatches = new Map(store.proposalFurnitureCartMismatches.map(item => [item.zoneId, item]))
  return orderZonesByStructureFloor(store.zones, tableStructureFloor.value).map(zone => {
    const modules = store.furnitureForZone(zone.id)
    const missing = mismatches.get(zone.id)?.missing.reduce((total, item) => total + item.quantity, 0) ?? 0
    const area = zone.polygon && !ringProblem(zone.polygon) ? zoneMeasurements(zone).area : null
    const confirmStatus = zoneCustomerConfirmStatus(zone.id)
    const planStatus = zonePlanStatus(zone.id)
    return {
      id: zone.id,
      name: zone.name,
      category: zoneUsageLabel(zone.zoneType),
      demo: zone.evidenceKind === 'DEMO',
      area: area === null ? (zone.reviewUnit === 'mm' ? '待修正' : '待校准') : `${area.toFixed(1)} m²`,
      selectedCount: modules.length - missing,
      moduleCount: modules.length,
      customerConfirmStatus: confirmStatus.label,
      customerConfirmTitle: confirmStatus.title,
      customerConfirmTone: confirmStatus.tone,
      planStatus: planStatus.label,
      planTitle: planStatus.title,
    }
  })
})

type ZoneFilterKind = 'name' | 'category' | 'plan' | 'status'

/** 表头筛选只影响总览展示；用途、方案与状态选项始终来自当前楼层的完整空间列表。 */
const zoneNameQuery = ref('')
const zoneCategoryFilter = ref('')
const zonePlanFilter = ref('')
const zoneConfirmStatusFilter = ref('')
const activeZoneFilter = ref<ZoneFilterKind | null>(null)
const activeZoneFilterTrigger = ref<HTMLButtonElement | null>(null)
const zoneFilterPanel = ref<HTMLElement | null>(null)
const zoneNameInput = ref<HTMLInputElement | null>(null)
const zoneFilterPanelStyle = ref<Record<string, string>>({})

const zoneCategoryOptions = computed(() => [...new Set(zoneRows.value.map(zone => zone.category))])
const zonePlanOptions = computed(() => [...new Set(zoneRows.value.map(zone => zone.planStatus))])
const zoneConfirmStatusOptions = computed(() => [...new Set(zoneRows.value.map(zone => zone.customerConfirmStatus))])
const normalizedZoneNameQuery = computed(() => zoneNameQuery.value.normalize('NFKC').trim().toLocaleLowerCase())
const filteredZoneRows = computed(() => zoneRows.value.filter((zone) => {
  const nameMatches = !normalizedZoneNameQuery.value
    || zone.name.normalize('NFKC').toLocaleLowerCase().includes(normalizedZoneNameQuery.value)
  return nameMatches
    && (!zoneCategoryFilter.value || zone.category === zoneCategoryFilter.value)
    && (!zonePlanFilter.value || zone.planStatus === zonePlanFilter.value)
    && (!zoneConfirmStatusFilter.value || zone.customerConfirmStatus === zoneConfirmStatusFilter.value)
}))
const hasZoneFilters = computed(() => Boolean(
  normalizedZoneNameQuery.value || zoneCategoryFilter.value || zonePlanFilter.value || zoneConfirmStatusFilter.value,
))
const zoneFilterChoices = computed(() => {
  if (activeZoneFilter.value === 'category') {
    return [
      { value: '', label: '全部空间用途' },
      ...zoneCategoryOptions.value.map(value => ({ value, label: value })),
    ]
  }
  if (activeZoneFilter.value === 'plan') {
    return [
      { value: '', label: '全部方案' },
      ...zonePlanOptions.value.map(value => ({ value, label: value })),
    ]
  }
  if (activeZoneFilter.value === 'status') {
    return [
      { value: '', label: '全部确认状态' },
      ...zoneConfirmStatusOptions.value.map(value => ({ value, label: value })),
    ]
  }
  return []
})
const selectedZoneFilterChoice = computed(() => {
  if (activeZoneFilter.value === 'category') return zoneCategoryFilter.value
  if (activeZoneFilter.value === 'plan') return zonePlanFilter.value
  return zoneConfirmStatusFilter.value
})
const zoneFilterPanelTitle = computed(() => {
  if (activeZoneFilter.value === 'category') return '按空间用途筛选'
  if (activeZoneFilter.value === 'plan') return '按方案筛选'
  return '按客户确认状态筛选'
})

function zoneFilterActive(kind: ZoneFilterKind) {
  if (kind === 'name') return Boolean(normalizedZoneNameQuery.value)
  if (kind === 'category') return Boolean(zoneCategoryFilter.value)
  if (kind === 'plan') return Boolean(zonePlanFilter.value)
  return Boolean(zoneConfirmStatusFilter.value)
}

function updateZoneFilterPosition() {
  const trigger = activeZoneFilterTrigger.value
  if (!trigger || !activeZoneFilter.value) return
  const rect = trigger.getBoundingClientRect()
  let width = Math.min(activeZoneFilter.value === 'name' ? 224 : 208, window.innerWidth - 16)
  let anchorLeft = rect.right - width
  if (activeZoneFilter.value !== 'name') {
    // 列表筛选浮层宽度与左边缘均以所在列为准，避免超出当前列覆盖相邻列。
    const column = trigger.closest('th')?.getBoundingClientRect()
    if (column) {
      width = Math.min(column.width, window.innerWidth - 16)
      anchorLeft = column.left
    }
  }
  const left = Math.max(8, Math.min(anchorLeft, window.innerWidth - width - 8))
  let top = rect.bottom + 6
  const panelHeight = zoneFilterPanel.value?.offsetHeight ?? 0
  if (panelHeight && top + panelHeight > window.innerHeight - 8) {
    top = Math.max(8, rect.top - panelHeight - 6)
  }
  zoneFilterPanelStyle.value = { width: `${width}px`, left: `${left}px`, top: `${top}px` }
}

function setZoneFilterListeners(listen: boolean) {
  const method = listen ? 'addEventListener' : 'removeEventListener'
  window[method]('resize', updateZoneFilterPosition)
  window[method]('scroll', updateZoneFilterPosition, true)
  document[method]('pointerdown', onZoneFilterDocumentPointerDown)
  document[method]('keydown', onZoneFilterDocumentKeydown)
}

function toggleZoneFilter(kind: ZoneFilterKind, event: Event) {
  if (activeZoneFilter.value === kind) {
    closeZoneFilter()
    return
  }
  activeZoneFilterTrigger.value = event.currentTarget as HTMLButtonElement
  activeZoneFilter.value = kind
}

function closeZoneFilter(restoreFocus = false) {
  if (!activeZoneFilter.value) return
  activeZoneFilter.value = null
  if (restoreFocus) void nextTick(() => activeZoneFilterTrigger.value?.focus())
}

function selectZoneFilterChoice(value: string) {
  if (activeZoneFilter.value === 'category') zoneCategoryFilter.value = value
  if (activeZoneFilter.value === 'plan') zonePlanFilter.value = value
  if (activeZoneFilter.value === 'status') zoneConfirmStatusFilter.value = value
  closeZoneFilter(true)
}

function resetZoneFilters() {
  zoneNameQuery.value = ''
  zoneCategoryFilter.value = ''
  zonePlanFilter.value = ''
  zoneConfirmStatusFilter.value = ''
  closeZoneFilter()
}

function onZoneFilterDocumentPointerDown(event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Element) || !target.closest('[data-zone-filter-root]')) closeZoneFilter()
}

function onZoneFilterDocumentKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !activeZoneFilter.value) return
  event.preventDefault()
  event.stopPropagation()
  closeZoneFilter(true)
}

watch(activeZoneFilter, (kind) => {
  setZoneFilterListeners(Boolean(kind))
  if (!kind) return
  void nextTick(() => {
    if (kind === 'name') {
      zoneNameInput.value?.focus()
      return
    }
    updateZoneFilterPosition()
    zoneFilterPanel.value?.querySelector<HTMLButtonElement>('button')?.focus()
  })
})

watch([() => props.project.projectId, () => props.floorId, storageScope], resetZoneFilters)

onBeforeUnmount(() => setZoneFilterListeners(false))

function roomRoute(zoneId: string) {
  return {
    path: '/canvas',
    query: { floorId: props.floorId, zoneId, ...(!store.layoutEntryBlocker ? { mode: 'design', view: 'products' } : {}) },
  }
}

function openRoom(zoneId: string) {
  // 空间列表点击进入整层空间核对画布并选中目标空间；不携带 mode=design，避免只渲染当前空间。
  store.setActiveZone(zoneId)
  return router.push({ path: '/canvas', query: { floorId: props.floorId } })
}

interface DecisionPrefetchState {
  key: string
  status: 'idle' | 'loading' | 'ready' | 'error'
  data?: DecisionExtractResponse
  error?: string
}

const decisionPrefetch = ref<DecisionPrefetchState>({ key: '', status: 'idle' })
let decisionPrefetchPromise: Promise<DecisionExtractResponse> | null = null
let decisionPrefetchToken = 0
const DECISION_PREFETCH_WAIT_MS = 10_000
const decisionProceeding = ref(false)
const decisionWaiting = ref(false)
const decisionModalOpen = ref(false)
const overviewModalOpen = computed(() => showProposalDate.value || decisionModalOpen.value || drawingDeleteDialogOpen.value
  || upload.zoneOverwritePending || spaceEditPromptOpen.value)
const decisionModalRevision = ref<number | null>(null)
const decisionModalSteps = ref<DecisionCategory[]>([])
const decisionContextAnswers = ref<DecisionProfile>({})
const decisionStats = ref<DecisionProjectStats | null>(null)
const decisionSaving = ref(false)
const decisionSaveError = ref('')
const decisionModalKey = ref(0)

const decisionHasReferenceImages = computed(() =>
  (props.project.floors.find(floor => floor.floorId === props.floorId)?.referenceImages?.length ?? 0) > 0)

function decisionKey() {
  return `${props.project.projectId}:${props.project.requirementsRevision}`
}

function decisionErrorMessage(cause: unknown) {
  const data = (cause as { data?: { message?: string } } | null)?.data
  if (data?.message) return data.message
  return cause instanceof Error && cause.message ? cause.message : '项目需求识别失败，请稍后重试'
}

function normalizeDecisionProfile(input: DecisionProfile | null | undefined): DecisionProfile {
  const profile: DecisionProfile = {}
  if (!input || typeof input !== 'object') return profile
  for (const category of ['delivery', 'quality', 'budget', 'layout', 'style', 'redlines'] as DecisionCategory[]) {
    const answer = input[category]
    if (answer?.value && typeof answer.value === 'object' && Object.keys(answer.value).length) {
      profile[category] = { value: answer.value, source: answer.source || 'ai' }
    }
  }
  return profile
}

function startDecisionPrefetch(force = false): Promise<DecisionExtractResponse> {
  const key = decisionKey()
  if (!force && decisionPrefetch.value.key === key && decisionPrefetch.value.status === 'ready' && decisionPrefetch.value.data) {
    return Promise.resolve(decisionPrefetch.value.data)
  }
  if (!force && decisionPrefetch.value.key === key && decisionPrefetch.value.status === 'loading' && decisionPrefetchPromise) {
    return decisionPrefetchPromise
  }
  const token = ++decisionPrefetchToken
  const projectId = props.project.projectId
  const revision = props.project.requirementsRevision
  decisionPrefetch.value = { key, status: 'loading' }
  const promise = budgetApi.extractDecisionCard(projectId, revision).then((data) => {
    if (token === decisionPrefetchToken && decisionKey() === key) {
      if (!data || typeof data !== 'object' || !data.answers || !data.stats) {
        throw new Error('项目需求识别响应无效')
      }
      decisionPrefetch.value = { key, status: 'ready', data }
      decisionPrefetchPromise = null
    }
    return data
  }).catch((cause) => {
    if (token === decisionPrefetchToken && decisionKey() === key) {
      decisionPrefetch.value = { key, status: 'error', error: decisionErrorMessage(cause) }
      decisionPrefetchPromise = null
    }
    throw cause
  })
  decisionPrefetchPromise = promise
  return promise
}

function fallbackDecisionStats(): DecisionProjectStats {
  return {
    floorCount: props.project.floors?.length ?? 0,
    spaceCount: props.project.zoneTotal ?? 0,
    areaSqm: null,
  }
}

async function decisionExtractionWithin(ms: number): Promise<DecisionExtractResponse | null> {
  const key = decisionKey()
  if (decisionPrefetch.value.key === key && decisionPrefetch.value.status === 'ready' && decisionPrefetch.value.data) {
    return decisionPrefetch.value.data
  }
  const pending = decisionPrefetch.value.key === key && decisionPrefetch.value.status === 'loading' && decisionPrefetchPromise
    ? decisionPrefetchPromise
    : startDecisionPrefetch()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const outcome = await Promise.race([
      pending.then(data => ({ type: 'data' as const, data })).catch(() => ({ type: 'error' as const })),
      new Promise<{ type: 'timeout' }>(resolve => { timer = setTimeout(() => resolve({ type: 'timeout' }), ms) }),
    ])
    return outcome.type === 'data' ? outcome.data : null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

watch([() => props.project.projectId, () => props.project.requirementsRevision, canEditProject, storageScope], ([, , canEdit, scope], [, , , previousScope]) => {
  decisionPrefetchPromise = null
  if (!canEdit || scope !== previousScope) {
    decisionPrefetchToken++
    decisionPrefetch.value = { key: '', status: 'idle' }
  }
  if (canEdit) void startDecisionPrefetch().catch(() => {})
}, { immediate: true })

async function openCanvasEdit() {
  if (decisionProceeding.value || overviewModalOpen.value) return
  clearSpaceEditButtonHighlight()
  if (!canEditProject.value) return router.push({ path: '/canvas', query: { floorId: props.floorId } })
  decisionProceeding.value = true
  decisionWaiting.value = true
  const projectId = props.project.projectId
  const floorId = props.floorId
  const scope = storageScope.value
  try {
    const revision = props.project.requirementsRevision
    const extracted = await decisionExtractionWithin(DECISION_PREFETCH_WAIT_MS)
    if (overviewModalOpen.value || props.project.projectId !== projectId || props.floorId !== floorId || scope !== storageScope.value
      || !canEditProject.value || props.project.requirementsRevision !== revision) return
    const data = extracted && extracted.sourceRevision === revision ? extracted : null
    decisionModalRevision.value = revision
    if (props.project.projectId !== projectId || props.floorId !== floorId) return
    const profile = data ? normalizeDecisionProfile(data.answers) : {}
    decisionStats.value = data?.stats ?? fallbackDecisionStats()
    decisionContextAnswers.value = profile
    decisionModalSteps.value = orderedQuestionIds(profile)
    decisionSaveError.value = ''
    decisionModalKey.value++
    decisionModalOpen.value = true
  } finally {
    decisionWaiting.value = false
    decisionProceeding.value = false
  }
}

async function completeDecisionCard(payload: { answers: DecisionProfile }) {
  const revision = decisionModalRevision.value
  if (!canEditProject.value || !decisionModalOpen.value || decisionSaving.value || revision === null) return
  const projectId = props.project.projectId
  const floorId = props.floorId
  const scope = storageScope.value
  decisionSaving.value = true
  decisionSaveError.value = ''
  const stillCurrent = () => props.project.projectId === projectId && props.floorId === floorId && scope === storageScope.value
  try {
    if (revision !== props.project.requirementsRevision) {
      decisionSaveError.value = '项目需求已更新，请关闭问答卡后重新打开'
      return
    }
    const saved = await budgetApi.saveDecisionAnswers(projectId, revision, payload.answers)
    if (!stillCurrent()) return
    const project = workspace.projects.find(item => item.projectId === projectId)
    if (project && Number.isInteger(saved?.requirementsRevision) && saved.requirementsRevision >= project.requirementsRevision) {
      if (typeof saved.customerRequirements === 'string') project.customerRequirements = saved.customerRequirements
      project.requirementsRevision = saved.requirementsRevision
    }
    decisionModalOpen.value = false
    await router.push({ path: '/canvas', query: { floorId } })
  } catch (cause) {
    if (stillCurrent()) {
      decisionSaveError.value = decisionErrorMessage(cause)
    }
  } finally {
    decisionSaving.value = false
  }
}

watch([() => props.project.projectId, () => props.floorId, storageScope, canEditProject], () => {
  decisionModalOpen.value = false
  decisionModalRevision.value = null
  drawingDeleteDialogOpen.value = false
  drawingDeleteError.value = ''
  resetSpaceEditGuard()
})
watch(spaceEditButtonHighlighted, highlighted => {
  if (highlighted) nextTick(() => canvasEditButtonRef.value?.focus())
})

const confirmingReviewId = ref<string | null>(null)
const spaceActionError = ref('')
const reviewActionBlocked = computed(() => store.canvasCartBusy || !!confirmingReviewId.value)

/** 表格多选：只保留当前楼层仍存在的空间，切换项目、楼层或权限时清空。 */
const selectedZoneIds = ref<string[]>([])
const selectedZoneIdSet = computed(() => new Set(selectedZoneIds.value))
const selectedZoneCount = computed(() => store.zones.filter(zone => selectedZoneIdSet.value.has(zone.id)).length)
const allVisibleZonesSelected = computed(() => filteredZoneRows.value.length > 0
  && filteredZoneRows.value.every(zone => selectedZoneIdSet.value.has(zone.id)))
const someVisibleZonesSelected = computed(() => filteredZoneRows.value.some(zone => selectedZoneIdSet.value.has(zone.id)))
const deletingZones = ref(false)
const zoneDeleteError = ref('')

function toggleZoneSelection(zoneId: string) {
  if (!canEditProject.value) return
  selectedZoneIds.value = selectedZoneIdSet.value.has(zoneId)
    ? selectedZoneIds.value.filter(id => id !== zoneId)
    : [...selectedZoneIds.value, zoneId]
}

function toggleAllVisibleZones() {
  if (!canEditProject.value) return
  const visibleIds = filteredZoneRows.value.map(zone => zone.id)
  if (allVisibleZonesSelected.value) {
    const visibleSet = new Set(visibleIds)
    selectedZoneIds.value = selectedZoneIds.value.filter(id => !visibleSet.has(id))
  } else {
    selectedZoneIds.value = [...new Set([...selectedZoneIds.value, ...visibleIds])]
  }
}

function clearZoneSelection() {
  if (deletingZones.value) return
  selectedZoneIds.value = []
  zoneDeleteError.value = ''
}

/** 点击整行即切换该空间的复选状态；行内链接、按钮等交互元素保持各自行为。 */
function onZoneRowClick(event: MouseEvent, zoneId: string) {
  if (!canEditProject.value) return
  const target = event.target
  if (target instanceof Element && target.closest('a, button, input, select, textarea, label')) return
  toggleZoneSelection(zoneId)
}

/** 批量删除选中空间及其全部内容（家具、便签、箭头、选品清单等由 deleteZones 一并处理）。 */
async function deleteSelectedRooms() {
  if (!canEditProject.value || deletingZones.value || reviewActionBlocked.value) return
  const projectId = props.project.projectId
  const floorId = props.floorId
  const ids = store.zones.filter(zone => selectedZoneIdSet.value.has(zone.id)).map(zone => zone.id)
  if (!ids.length) return
  zoneDeleteError.value = ''
  deletingZones.value = true
  try {
    const deleted = await store.deleteZones(ids)
    if (props.project.projectId !== projectId || props.floorId !== floorId) return
    if (deleted) {
      const removed = new Set(ids)
      selectedZoneIds.value = selectedZoneIds.value.filter(id => !removed.has(id))
    } else if (!store.canvasCartBusy) {
      zoneDeleteError.value = store.syncError || '删除空间失败，请稍后重试'
    }
  } catch (cause) {
    if (props.project.projectId !== projectId || props.floorId !== floorId) return
    zoneDeleteError.value = cause instanceof Error && cause.message ? cause.message : '删除空间失败，请稍后重试'
  } finally {
    if (props.project.projectId === projectId && props.floorId === floorId) deletingZones.value = false
  }
}

watch(() => store.zones.map(zone => zone.id).join('|'), () => {
  const valid = new Set(store.zones.map(zone => zone.id))
  const retained = selectedZoneIds.value.filter(id => valid.has(id))
  if (retained.length !== selectedZoneIds.value.length) selectedZoneIds.value = retained
})

watch([() => props.project.projectId, () => props.floorId, storageScope, canEditProject], () => {
  confirmingReviewId.value = null
  spaceActionError.value = ''
  selectedZoneIds.value = []
  deletingZones.value = false
  zoneDeleteError.value = ''
})

function renameRoom(zoneId: string, name: string) {
  if (!canEditProject.value) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (!zone || !name || name === zone.name) return
  store.updateObject(zone.id, { name } as Partial<ZoneObject>)
}

function deleteRoom(zoneId: string) {
  if (!canEditProject.value) return
  store.deleteZone(zoneId)
}

async function confirmRoomReview(zone: ZoneObject) {
  if (!canEditProject.value || reviewActionBlocked.value) return
  const projectId = props.project.projectId
  const floorId = props.floorId
  spaceActionError.value = ''
  confirmingReviewId.value = zone.id
  try {
    const applied = await store.confirmSpaceReview(zone.id)
    if (props.project.projectId !== projectId || props.floorId !== floorId) return
    if (!applied) spaceActionError.value = '画布已有后续编辑，请重新复核'
  } catch (cause) {
    if (props.project.projectId !== projectId || props.floorId !== floorId) return
    spaceActionError.value = cause instanceof Error ? cause.message : '复核确认失败，请稍后重试'
  } finally {
    if (props.project.projectId === projectId && props.floorId === floorId) confirmingReviewId.value = null
  }
}
</script>

<template>
  <div class="grid gap-5 text-neutral-900" data-testid="project-bench-overview"
    @dragenter="onFloorDrawingDragEnter" @dragover="onFloorDrawingDragOver"
    @dragleave="onFloorDrawingDragLeave" @drop="onFloorDrawingDrop">
    <section class="overview-hero grid items-stretch gap-4 border-y border-neutral-200 py-4" aria-label="项目概况">
      <figure class="m-0 min-w-0">
        <button type="button" :aria-label="uploadedReferenceImageUrl ? '更换项目参考图' : '上传项目参考图'"
          :disabled="!canEditProject"
          class="group relative block w-full overflow-hidden border border-neutral-200 disabled:cursor-default"
          :class="canEditProject ? 'cursor-pointer' : 'cursor-default'"
          data-testid="project-reference-image-upload" @click="chooseReferenceImage">
          <img :src="referenceImageSrc" alt="项目参考图" width="865" height="481" data-testid="project-overview-fixed-image"
            class="aspect-[865/481] w-full object-cover">
          <span v-if="canEditProject"
            class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <span class="reference-upload-icon grid size-12 place-items-center bg-white/90 text-neutral-900 shadow">
              <AppIcon name="upload" size="6" />
            </span>
          </span>
        </button>
        <input ref="referenceImageInput" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" class="hidden"
          data-testid="project-reference-image-input" @change="onReferenceImageSelected">
        <p v-if="referenceImageError" role="alert" class="mt-1 text-xs text-red-700">{{ referenceImageError }}</p>
      </figure>
      <div class="flex min-w-0 flex-col justify-between gap-3">
        <h2 class="wrap-break-word text-xl font-bold leading-tight xl:text-2xl">{{ project.projectName }}</h2>
        <p v-if="project.auditView" class="flex flex-wrap items-center gap-2 text-sm text-neutral-600">
          <span class="wrap-break-word">{{ project.workspaceName || '未归属工作区' }}</span>
          <span class="border border-bronze/40 px-1.5 py-px text-[11px] leading-4 text-bronze-dark">只读查看</span>
        </p>
        <p class="text-sm text-neutral-600">{{ floors.length }} 个楼层</p>
      </div>
      <div class="min-w-0">
        <p class="wrap-break-word text-[clamp(1.65rem,3.4vw,3.75rem)] font-bold leading-none tracking-tight tabular-nums" data-testid="project-reference-budget">{{ budget }}</p>
        <p class="mt-2 text-sm font-medium">商品参考金额</p>
        <p v-if="(loadedBudget ?? project).budgetStatus === 'PENDING_PRICING'" class="mt-1 text-xs text-amber-800">部分商品待补价</p>
        <p v-else-if="budget === '—'" class="mt-1 text-xs text-neutral-600">暂无可用价格</p>
      </div>
      <div class="min-w-0 text-sm">
        <p class="flex items-end gap-2">
          <span class="grid text-xs leading-tight text-neutral-600"><span>距离</span><span>汇报提案</span></span>
          <span class="text-[clamp(1.65rem,3vw,3rem)] font-bold leading-none tracking-tight tabular-nums" data-testid="proposal-countdown">{{ proposalDays ?? '—' }}</span>
          <span v-if="proposalDays !== null" class="font-semibold">天</span>
          <button v-if="!project.auditView" type="button" aria-label="设置汇报提案日期" class="ml-auto rounded-lg p-2 text-neutral-600 hover:bg-accent-tint"
            @click="showProposalDate = true"><AppIcon name="settings" /></button>
        </p>
        <p v-if="proposalDays === null && !project.auditView" class="mt-1 text-xs text-neutral-600">点击右侧按钮设置提案日期</p>
        <h3 class="mb-2 mt-3 font-semibold">项目团队</h3>
        <p class="wrap-break-word text-xs text-neutral-600" data-testid="project-team">{{ teamText }}</p>
      </div>
    </section>

    <ProjectActivityTimeline :key="project.projectId" :project-id="project.projectId" />

    <section aria-labelledby="planning-heading">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-neutral-300 pb-3">
        <h2 id="planning-heading" class="text-xl font-semibold">空间规划</h2>
        <div class="flex max-w-full flex-wrap items-center gap-2">
          <nav class="flex max-w-full flex-wrap gap-2" aria-label="项目总览楼层">
            <template v-for="floor in floors" :key="floor.floorId">
              <input v-if="canEditProject && editingFloorId === floor.floorId" ref="floorNameInput" v-model="editingFloorName"
                maxlength="200" aria-label="编辑楼层名称" :disabled="savingFloorName"
                class="w-32 border border-accent-line bg-white px-3 py-1.5 text-sm font-semibold text-neutral-900 outline-none focus:border-accent"
                @keydown.enter.prevent="saveFloorName" @keydown.esc.prevent="cancelFloorRename" @blur="saveFloorName">
              <NuxtLink v-else :to="projectOverviewRoute(floor.floorId)"
                :aria-current="floor.floorId === floorId ? 'page' : undefined"
                :title="canEditProject ? '双击修改楼层名称' : undefined"
                class="floor-link px-3 py-1.5 text-sm font-semibold"
                @dblclick.stop.prevent="startFloorRename(floor)"
              >{{ floor.floorName }}</NuxtLink>
            </template>
          </nav>
          <button v-if="canEditProject" type="button" aria-label="新增楼层" title="新增楼层"
            class="floor-add-button grid size-8 shrink-0 cursor-pointer place-items-center bg-accent text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="addingFloor || savingFloorName" @click="addFloor">
            <AppIcon name="plus" size="4" />
          </button>
        </div>
        <p v-if="floorActionError" role="alert" class="w-full text-xs text-red-700">{{ floorActionError }}</p>
      </div>

      <div class="min-w-0 pt-4">
        <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div class="min-w-0 space-y-5">
          <section class="min-w-0" aria-label="楼层参考图">
            <div class="floor-reference-panel text-sm">
              <ProjectReferenceImagesEditor :images="floorReferences" heading="楼层参考图" list-mode="cards"
                class="floor-reference-editor" :class="{ 'floor-reference-editor-empty': !floorReferences.length }"
                :disabled="!canEditProject || referenceSaving" data-testid="floor-reference-editor"
                @add-images="addFloorReferences" @remove-image="removeFloorReference"
                @keep-only-image="keepOnlyFloorReference" @replace-images="replaceFloorReferences" />
              <p v-if="referenceSaving" class="mt-1 text-xs text-neutral-600">正在保存…</p>
              <p v-if="referenceSaveError" role="alert" class="mt-1 text-xs text-red-700">{{ referenceSaveError }}</p>
            </div>
          </section>
          <div v-if="zoneRows.length" class="min-w-0">
            <div v-if="zoneDeleteError || (canEditProject && selectedZoneCount)" class="mb-2 flex items-center justify-end gap-3">
              <p v-if="zoneDeleteError" role="alert" class="mr-auto text-xs text-red-700" data-testid="overview-zone-delete-error">{{ zoneDeleteError }}</p>
              <template v-if="canEditProject && selectedZoneCount">
                <span class="text-xs text-neutral-600" data-testid="overview-selected-zone-count">已选 {{ selectedZoneCount }} 个空间</span>
                <button type="button" data-testid="overview-delete-selected-zones"
                  :disabled="reviewActionBlocked || deletingZones"
                  :title="deletingZones ? '正在删除空间' : '删除选中的空间及其全部内容，可通过画布撤销恢复'"
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                  @click="deleteSelectedRooms">
                  <AppIcon name="trash" size="3.5" />{{ deletingZones ? '正在删除…' : '批量删除' }}
                </button>
                <button type="button" data-testid="overview-cancel-zone-selection"
                  :disabled="deletingZones" title="取消选中全部空间"
                  class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-60"
                  @click="clearZoneSelection">取消</button>
              </template>
            </div>
            <div class="overflow-x-auto">
            <table class="w-full min-w-[40rem] table-fixed border-collapse text-left text-sm" aria-label="当前楼层房间进度">
              <colgroup>
                <col v-if="canEditProject" class="w-[5%]">
                <col class="w-[22%]">
                <col class="w-[12%]">
                <col class="w-[10%]">
                <col class="w-[12%]">
                <col class="w-[18%]">
                <col class="w-[21%]">
              </colgroup>
              <thead class="text-neutral-600">
                <tr>
                  <th v-if="canEditProject" scope="col">
                    <input type="checkbox" class="size-4 cursor-pointer accent-[#693299]" :checked="allVisibleZonesSelected"
                      :indeterminate.prop="someVisibleZonesSelected && !allVisibleZonesSelected"
                      aria-label="全选当前列表空间" data-testid="overview-select-all-zones" @change="toggleAllVisibleZones">
                  </th>
                  <th scope="col">
                    <div class="flex min-w-0 items-center overflow-hidden" data-zone-filter-root>
                      <span class="shrink-0">房间名称</span>
                      <button type="button" aria-label="筛选房间名称" title="筛选房间名称" aria-controls="zone-table-filter-panel"
                        :aria-expanded="activeZoneFilter === 'name'" :data-active="zoneFilterActive('name') || undefined"
                        data-testid="filter-room-name"
                        class="ml-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded text-neutral-400 hover:bg-accent-tint hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent"
                        :class="{ 'bg-accent-tint text-accent-ink': activeZoneFilter === 'name' || zoneFilterActive('name') }"
                        @click="toggleZoneFilter('name', $event)">
                        <AppIcon name="filter" size="3.5" />
                      </button>
                      <input v-if="activeZoneFilter === 'name'" ref="zoneNameInput" v-model="zoneNameQuery" type="search"
                        maxlength="200" aria-label="搜索房间名称" placeholder="搜索房间名称" data-testid="room-name-filter-input"
                        class="room-name-filter-input ml-1 w-0 min-w-0 max-w-full flex-1 rounded border border-accent-line bg-white px-1 py-0.5 text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-accent [&::-webkit-search-cancel-button]:hidden">
                    </div>
                  </th>
                  <th scope="col">
                    <div class="flex min-w-0 items-center">
                      <span class="shrink-0">空间用途</span>
                      <button type="button" aria-label="筛选空间用途" title="筛选空间用途" aria-controls="zone-table-filter-panel"
                        :aria-expanded="activeZoneFilter === 'category'" :data-active="zoneFilterActive('category') || undefined"
                        data-testid="filter-space-category" data-zone-filter-root
                        class="ml-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded text-neutral-400 hover:bg-accent-tint hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent"
                        :class="{ 'bg-accent-tint text-accent-ink': activeZoneFilter === 'category' || zoneFilterActive('category') }"
                        @click="toggleZoneFilter('category', $event)">
                        <AppIcon name="filter" size="3.5" />
                      </button>
                    </div>
                  </th>
                  <th scope="col">面积</th><th scope="col">已选品</th>
                  <th scope="col">
                    <div class="flex min-w-0 items-center">
                      <span class="shrink-0">方案</span>
                      <button type="button" aria-label="筛选方案" title="筛选方案" aria-controls="zone-table-filter-panel"
                        :aria-expanded="activeZoneFilter === 'plan'" :data-active="zoneFilterActive('plan') || undefined"
                        data-testid="filter-plan" data-zone-filter-root
                        class="ml-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded text-neutral-400 hover:bg-accent-tint hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent"
                        :class="{ 'bg-accent-tint text-accent-ink': activeZoneFilter === 'plan' || zoneFilterActive('plan') }"
                        @click="toggleZoneFilter('plan', $event)">
                        <AppIcon name="filter" size="3.5" />
                      </button>
                    </div>
                  </th>
                  <th scope="col">
                    <div class="flex min-w-0 items-center">
                      <span class="shrink-0">客户确认状态</span>
                      <button type="button" aria-label="筛选客户确认状态" title="筛选客户确认状态" aria-controls="zone-table-filter-panel"
                        :aria-expanded="activeZoneFilter === 'status'" :data-active="zoneFilterActive('status') || undefined"
                        data-testid="filter-confirm-status" data-zone-filter-root
                        class="ml-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded text-neutral-400 hover:bg-accent-tint hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent"
                        :class="{ 'bg-accent-tint text-accent-ink': activeZoneFilter === 'status' || zoneFilterActive('status') }"
                        @click="toggleZoneFilter('status', $event)">
                        <AppIcon name="filter" size="3.5" />
                      </button>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="zone in filteredZoneRows" :key="zone.id"
                  class="border-t border-neutral-200"
                  :class="canEditProject ? ['cursor-pointer', { 'bg-neutral-200': selectedZoneIdSet.has(zone.id) }] : ''"
                  :data-selected="canEditProject && selectedZoneIdSet.has(zone.id) ? 'true' : undefined"
                  @click="onZoneRowClick($event, zone.id)">
                  <td v-if="canEditProject">
                    <input type="checkbox" class="size-4 cursor-pointer accent-[#693299]" :checked="selectedZoneIdSet.has(zone.id)"
                      :aria-label="`选择空间 ${zone.name}`" :data-testid="`overview-select-zone-${zone.id}`"
                      @click.stop @change="toggleZoneSelection(zone.id)">
                  </td>
                  <th scope="row" class="room-name-cell wrap-break-word">
                    <NuxtLink :to="roomRoute(zone.id)" class="room-name-link font-semibold text-accent-ink">{{ zone.name }}</NuxtLink>
                    <span v-if="zone.demo" class="room-name-demo ml-1 text-xs font-normal text-neutral-600">演示</span>
                  </th>
                  <td data-testid="overview-zone-category" class="whitespace-nowrap">{{ zone.category }}</td>
                  <td class="whitespace-nowrap">{{ zone.area }}</td>
                  <td class="whitespace-nowrap">{{ zone.selectedCount }} / {{ zone.moduleCount }} 件</td>
                  <td data-testid="overview-zone-plan" class="whitespace-normal" :title="zone.planTitle || undefined">{{ zone.planStatus.replaceAll('Plan ', 'Plan\u00a0') }}</td>
                  <td data-testid="overview-zone-customer-confirm" class="whitespace-nowrap" :title="zone.customerConfirmTitle || undefined">
                    <span class="inline-flex items-center gap-1.5">
                      <span v-if="zone.customerConfirmTone" aria-hidden="true" data-testid="overview-zone-confirm-dot"
                        class="status-dot size-2 shrink-0"
                        :class="zone.customerConfirmTone === 'confirmed' ? 'bg-green-500' : 'bg-orange-500'" />
                      <span>{{ zone.customerConfirmStatus }}</span>
                    </span>
                  </td>
                </tr>
                <tr v-if="!filteredZoneRows.length" class="border-t border-neutral-200">
                  <td :colspan="canEditProject ? 7 : 6" class="text-center text-neutral-600">
                    <p>未找到符合当前筛选条件的空间</p>
                    <button type="button" class="mt-2 cursor-pointer font-medium text-accent-ink hover:underline"
                      data-testid="clear-zone-filters" @click="resetZoneFilters">清除筛选</button>
                  </td>
                </tr>
              </tbody>
            </table>
            </div>
          </div>
          <p v-else class="preview-message">当前楼层暂无空间。<template v-if="canEditProject">可上传图纸识别，或前往空间设计进行手绘。</template></p>
          </div>
          <aside class="min-w-0 self-stretch" :aria-label="canEditProject ? '楼层图纸上传' : '楼层图纸'">
            <div class="rounded-2xl bg-white p-4">
              <FloorDrawingUploadPanel v-if="canEditProject && !documentManualFloor" :upload="upload" :can-edit="canEditProject" :show-recognize-button="false" bar-only>
                <template #trigger="{ openFilePicker, busy, editable, recognizing, progressPercent, progressStage }">
                  <button type="button" aria-label="上传楼层图纸" data-testid="floor-drawing-upload-entry"
                    :data-drawing-name="currentDrawingName || undefined"
                    :disabled="!editable || busy"
                    class="drawing-upload-panel group relative flex min-h-[11rem] w-full cursor-pointer flex-col justify-center overflow-hidden rounded-xl border border-neutral-300 bg-white text-center text-neutral-900 transition-colors active:border-[#693299] disabled:cursor-not-allowed disabled:opacity-60"
                    @click="openFilePicker">
                    <img v-if="buttonBackgroundImage" :key="buttonBackgroundImage" :src="buttonBackgroundImage" alt="" aria-hidden="true"
                      data-testid="floor-drawing-upload-background"
                      class="pointer-events-none absolute inset-0 size-full object-cover"
                      @error="failedButtonBackgroundUrls.push(buttonBackgroundImage)">
                    <span v-if="buttonBackgroundImage && recognizing" aria-hidden="true"
                      class="pointer-events-none absolute inset-0 bg-white/65" />
                    <span v-if="editable && !busy" aria-hidden="true"
                      class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                      <span class="drawing-upload-icon grid size-12 place-items-center bg-white/90 text-neutral-900 shadow">
                        <AppIcon name="upload" size="6" />
                      </span>
                    </span>
                    <span v-if="recognizing" class="relative flex flex-col items-center px-4 pb-5 pt-5">
                      <span class="text-2xl font-bold leading-tight tracking-wide">正在识别</span>
                      <span class="mt-2 text-sm font-bold leading-5">
                        <span data-testid="overview-recognition-stage">{{ progressStage }}</span>
                        <span data-testid="overview-recognition-percent" class="ml-1 tabular-nums">{{ progressPercent }}%</span>
                      </span>
                    </span>
                    <template v-else-if="!buttonBackgroundImage">
                      <span v-if="currentDrawingName" class="flex flex-col items-center px-4 pb-5 pt-5">
                        <span class="text-2xl font-bold leading-tight tracking-wide">当前图纸</span>
                        <span :title="currentDrawingName" data-testid="overview-current-drawing-name"
                          class="mx-auto mt-2 block w-full max-w-[12rem] truncate text-sm font-bold leading-5">{{ currentDrawingName }}</span>
                      </span>
                      <span v-else class="flex flex-col items-center px-4 pb-5 pt-5">
                        <span class="text-2xl font-bold leading-tight tracking-wide">平面图</span>
                        <span class="mt-2 text-sm font-bold leading-5">点击或拖放以更换图纸</span>
                        <span class="text-xs leading-5">一次只能上传一张图纸（&lt;10mb）</span>
                        <span class="text-xs leading-5">支持PDF、PNG、JPG、DWG、DXF</span>
                      </span>
                    </template>
                  </button>
                </template>
                <template #result-actions>
                  <button v-if="hasFloorDrawing" type="button" data-testid="overview-recognize-drawing"
                    :disabled="upload.recognizeDisabled"
                    :title="upload.currentFile?.mock ? '演示文件无法识别，请重新上传真实文件' : ''"
                    class="recognize-drawing-button flex w-full cursor-pointer items-center justify-center gap-2 bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
                    @click="upload.currentFile && upload.requestRecognition(upload.currentFile)">
                    <AppIcon name="fitScreen" size="4" />
                    <span>{{ recognizeDrawingLabel }}</span>
                  </button>
                  <button v-if="hasFloorDrawing" type="button" data-testid="overview-delete-drawing"
                    :disabled="upload.busy || store.canvasCartBusy"
                    class="delete-drawing-button flex w-full cursor-pointer items-center justify-center gap-2 border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                    @click="openDrawingDeleteDialog">
                    <AppIcon name="trash" size="4" />
                    <span>删除楼层平面图</span>
                  </button>
                </template>
              </FloorDrawingUploadPanel>
              <div v-else-if="currentDrawingName" class="rounded-xl border border-neutral-300 bg-white p-3">
                <p class="break-all text-sm font-semibold" data-testid="overview-current-drawing-name">{{ currentDrawingName }}</p>
                <button v-if="buttonBackgroundImage" type="button" class="mt-2 block w-full" aria-label="放大图纸预览"
                  @click="readOnlyDrawingPreview?.showModal()">
                  <img :src="buttonBackgroundImage" :alt="currentDrawingName" class="max-h-48 w-full object-contain"
                    @error="failedButtonBackgroundUrls.push(buttonBackgroundImage)">
                </button>
                <dialog ref="readOnlyDrawingPreview" aria-label="图纸预览" class="m-auto max-h-[90vh] max-w-[90vw] rounded bg-white p-4 backdrop:bg-black/50">
                  <button type="button" class="mb-3" @click="readOnlyDrawingPreview?.close()">关闭预览</button>
                  <img v-if="buttonBackgroundImage" :src="buttonBackgroundImage" :alt="currentDrawingName" class="max-h-[75vh] object-contain">
                </dialog>
              </div>
              <OfficeCanvasReviewRoomList
                class="mt-3 border-t border-line pt-1"
                :zones="store.zones"
                :readonly="!canEditProject"
                :confirming-review-id="confirmingReviewId"
                :review-action-blocked="reviewActionBlocked"
                @select="openRoom"
                @rename="renameRoom"
                @delete="deleteRoom"
                @confirm="confirmRoomReview"
              />
              <button ref="canvasEditButtonRef" type="button" data-testid="overview-open-canvas-edit"
                :disabled="decisionProceeding || overviewModalOpen"
                :class="{ 'canvas-edit-button-guided': spaceEditButtonHighlighted }"
                :aria-describedby="spaceEditButtonHighlighted ? 'overview-open-canvas-guide' : undefined"
                class="canvas-edit-button fixed bottom-6 right-6 z-40 flex min-w-64 cursor-pointer items-center justify-between rounded-full bg-accent-tint py-2 pl-4 pr-2 text-sm font-medium text-neutral-900 transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-70"
                @click="openCanvasEdit">
                <span class="flex-1 text-center">{{ decisionWaiting ? '正在分析需求…' : '直接跳转到空间编辑' }}</span>
                <span class="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-white">
                  <AppIcon name="arrowRight" size="5" />
                </span>
              </button>
              <div v-if="spaceEditButtonHighlighted" id="overview-open-canvas-guide"
                class="canvas-edit-guide-bubble" role="status" data-testid="overview-open-canvas-guide">请点这里</div>
              <p v-if="spaceActionError" role="alert" class="mt-1 text-xs text-red-700">{{ spaceActionError }}</p>
            </div>
          </aside>
        </div>
      </div>
    </section>
    <ProposalTargetDateDialog v-if="showProposalDate" :date="proposalTargetDate"
      @save="onProposalDateSave" @close="showProposalDate = false" />
    <Teleport to="body">
      <div v-if="floorDrawingDragActive" aria-hidden="true" data-testid="floor-drawing-page-drop-overlay"
        class="pointer-events-none fixed inset-0 z-[90] grid place-items-center bg-[#693299]/10 p-6">
        <div class="rounded-2xl border-2 border-dashed border-accent bg-white/95 px-8 py-6 text-center shadow-xl">
          <AppIcon name="upload" size="8" class="mx-auto text-accent-ink" />
          <p class="mt-3 text-lg font-semibold text-neutral-900">释放以上传楼层图纸</p>
          <p class="mt-1 text-xs text-neutral-600">一次一张，支持 PDF、PNG、JPG、DWG、DXF</p>
        </div>
      </div>
      <div v-if="activeZoneFilter && activeZoneFilter !== 'name'" id="zone-table-filter-panel" ref="zoneFilterPanel"
        class="fixed z-[85] rounded-lg border border-line bg-white p-3 text-sm text-neutral-900 shadow-xl"
        :style="zoneFilterPanelStyle" role="dialog" aria-modal="false" :aria-label="zoneFilterPanelTitle"
        data-testid="zone-table-filter-panel" data-zone-filter-root>
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-neutral-600">{{ zoneFilterPanelTitle }}</span>
          <button type="button" aria-label="关闭筛选" title="关闭筛选"
            class="grid size-6 cursor-pointer place-items-center rounded text-neutral-500 hover:bg-accent-tint hover:text-accent-ink"
            @click="closeZoneFilter(true)"><AppIcon name="close" size="3.5" /></button>
        </div>
        <ul class="max-h-60 overflow-y-auto" :aria-label="zoneFilterPanelTitle">
          <li v-for="choice in zoneFilterChoices" :key="choice.value || 'all'">
            <button type="button" :aria-pressed="selectedZoneFilterChoice === choice.value"
              class="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-2 text-left hover:bg-accent-tint"
              :class="{ 'bg-accent-tint font-medium text-accent-ink': selectedZoneFilterChoice === choice.value }"
              data-testid="zone-filter-option" @click="selectZoneFilterChoice(choice.value)">
              <span class="grid size-4 shrink-0 place-items-center">
                <AppIcon v-if="selectedZoneFilterChoice === choice.value" name="check" size="3.5" />
              </span>
              <span class="min-w-0 flex-1 wrap-break-word">{{ choice.label }}</span>
            </button>
          </li>
        </ul>
      </div>
    </Teleport>
    <Teleport to="body">
      <div v-if="drawingDeleteDialogOpen" data-testid="delete-drawing-dialog"
        class="fixed inset-0 z-[95] grid place-items-center bg-black/35 p-4"
        role="dialog" aria-modal="true" aria-labelledby="delete-drawing-title" @click.self="closeDrawingDeleteDialog">
        <div class="w-full max-w-md rounded-2xl bg-white p-6 text-neutral-900 shadow-2xl">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h2 id="delete-drawing-title" class="text-lg font-bold">删除楼层平面图</h2>
              <p class="mt-2 text-sm leading-6 text-neutral-600">
                确定删除当前楼层的平面图「{{ drawing?.name }}」吗？同时会清空当前楼层的全部 {{ store.zones.length }} 个空间及其中家具、泡泡图、设施和对应购物车商品。
              </p>
            </div>
            <button type="button" aria-label="关闭" :disabled="upload.isDeletingDrawing"
              class="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50"
              @click="closeDrawingDeleteDialog"><AppIcon name="close" /></button>
          </div>
          <p class="mt-3 text-xs leading-5 text-neutral-600">项目参考图与楼层参考图不会被删除；可通过画布撤销恢复删除前的空间、选品与图纸记录。</p>
          <p v-if="hasLockedDrawingSpace" data-testid="delete-drawing-locked-hint"
            class="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800">存在已锁定空间，请先解锁后再删除平面图。</p>
          <p v-if="drawingDeleteError" role="alert" data-testid="delete-drawing-error" class="mt-3 text-xs text-red-700">{{ drawingDeleteError }}</p>
          <div class="mt-5 flex justify-end gap-3">
            <button ref="drawingDeleteCancelButton" type="button" data-testid="delete-drawing-cancel" :disabled="upload.isDeletingDrawing"
              class="rounded-xl border border-line px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              @click="closeDrawingDeleteDialog">取消</button>
            <button type="button" data-testid="delete-drawing-confirm" :disabled="upload.isDeletingDrawing || hasLockedDrawingSpace"
              class="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              @click="confirmDeleteDrawing">{{ upload.isDeletingDrawing ? '正在删除…' : '删除并清空' }}</button>
          </div>
        </div>
      </div>
    </Teleport>
    <DecisionCardDialog
      v-if="decisionModalOpen"
      :key="decisionModalKey"
      :project-name="project.projectName"
      :area-sqm="decisionStats?.areaSqm ?? null"
      :floor-count="decisionStats?.floorCount ?? project.floors?.length ?? 0"
      :space-count="decisionStats?.spaceCount ?? 0"
      :has-reference-images="decisionHasReferenceImages"
      :steps="decisionModalSteps"
      :context-answers="decisionContextAnswers"
      :saving="decisionSaving"
      :save-error="decisionSaveError"
      @complete="completeDecisionCard"
      @close="decisionModalOpen = false"
    />
    <Teleport to="body">
      <div v-if="upload.zoneOverwritePending" data-testid="overwrite-zones-dialog"
        class="fixed inset-0 z-[95] grid place-items-center bg-black/35 p-4"
        role="dialog" aria-modal="true" aria-labelledby="overwrite-zones-title" @click.self="upload.cancelZoneOverwrite">
        <div class="w-full max-w-md rounded-2xl bg-white p-6 text-neutral-900 shadow-2xl">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h2 id="overwrite-zones-title" class="text-lg font-bold">{{ upload.activeTrace ? '替换描摹稿' : '当前画布已有空间' }}</h2>
              <p class="mt-2 text-sm leading-6 text-neutral-600">{{ upload.activeTrace
                ? '识别完成后将用新结果替换当前描摹稿，是否继续？'
                : '当前画布上已有空间，是否替换本楼层的画布空间和待画空间？' }}</p>
            </div>
            <button type="button" aria-label="关闭" :disabled="upload.isApplying"
              class="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50"
              @click="upload.cancelZoneOverwrite"><AppIcon name="close" /></button>
          </div>
          <p class="mt-3 rounded-xl bg-red-50 px-4 py-3 text-xs leading-5 text-red-700">
            清空后将删除当前楼层的全部空间及其中内容，包括家具、泡泡图、设施和购物车，并应用最新识别结果。
          </p>
          <p v-if="upload.zoneOverwriteError" role="alert" data-testid="overwrite-zones-error"
            class="mt-2 text-xs text-red-700">{{ upload.zoneOverwriteError }}</p>
          <div v-if="upload.confirmationRooms?.length" class="mt-3 text-xs leading-5 text-neutral-600">
            <p>本次覆盖涉及本楼层的 {{ upload.confirmationRooms.length }} 个空间</p>
            <ul class="mt-1 max-h-32 list-disc overflow-auto pl-5">
              <li v-for="(room, index) in upload.confirmationRooms" :key="index">{{ room.name }}{{ room.locked ? '（已锁定）' : '' }}</li>
            </ul>
          </div>
          <div class="mt-5 flex justify-end gap-3">
            <button type="button" data-testid="overwrite-zones-cancel" :disabled="upload.isApplying"
              class="rounded-xl border border-line px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              @click="upload.cancelZoneOverwrite">取消</button>
            <button type="button" data-testid="overwrite-zones-confirm" :disabled="upload.isApplying"
              class="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              @click="upload.confirmZoneOverwrite">{{ upload.isApplying ? '清空中…' : '清空' }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.overview-hero { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.floor-link:hover { background: var(--color-accent-tint); color: var(--color-accent-ink); }
/* 全局样式重置了 border-radius，这里显式覆盖为圆形。 */
.floor-add-button { border-radius: 9999px !important; }
.status-dot { border-radius: 9999px !important; }
.reference-upload-icon,
.drawing-upload-icon { border-radius: 9999px !important; }
.canvas-edit-button,
.canvas-edit-button > span:last-child { border-radius: 9999px !important; }
/* 识别图纸按钮保持直角，显式覆盖全局圆角重置。 */
.recognize-drawing-button,
.delete-drawing-button { border-radius: 0 !important; }

.canvas-edit-button.canvas-edit-button-guided {
  outline: 3px solid var(--color-accent) !important;
  outline-offset: 5px;
  box-shadow: 0 0 24px rgba(129, 70, 183, 0.35) !important;
}
.canvas-edit-button.canvas-edit-button-guided::before,
.canvas-edit-button.canvas-edit-button-guided::after {
  content: '';
  position: absolute;
  inset: -8px;
  border: 2px solid var(--color-accent);
  border-radius: 9999px !important;
  pointer-events: none;
  animation: canvas-edit-guide-pulse 1.6s ease-out infinite;
}
.canvas-edit-button.canvas-edit-button-guided::after { animation-delay: 0.8s; }
@keyframes canvas-edit-guide-pulse {
  0% { transform: scale(1); opacity: 0.55; }
  70%, 100% { transform: scale(1.12); opacity: 0; }
}
.canvas-edit-guide-bubble {
  position: fixed;
  right: 56px;
  bottom: 96px;
  z-index: 41;
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 0 14px;
  border-radius: 10px !important;
  background: #642f92;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  box-shadow: 0 8px 20px rgba(100, 47, 146, 0.24) !important;
  pointer-events: none;
}
.canvas-edit-guide-bubble::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -5px;
  width: 10px;
  height: 10px;
  border-radius: 2px !important;
  background: #642f92;
  transform: translateX(-50%) rotate(45deg);
}
@media (prefers-reduced-motion: reduce) {
  .canvas-edit-button.canvas-edit-button-guided::before,
  .canvas-edit-button.canvas-edit-button-guided::after { animation: none; opacity: 0.45; }
}
.floor-link[aria-current='page'] { background: var(--color-accent); color: white; }
.preview-message { background: #f5f5f5; color: #525252; padding: 1.1rem; font-size: 0.875rem; }
th, td { padding: 0.65rem 0.5rem; }
.room-name-cell { position: relative; transition: background-color 0.15s ease; }
.room-name-cell:hover { background: var(--color-accent); }
.room-name-link { position: static; }
/* 链接伪元素铺满整个房间名称单元格，点击该列任意位置都进入对应空间。 */
.room-name-link::after { content: ''; position: absolute; inset: 0; cursor: pointer; }
.room-name-cell:hover .room-name-link,
.room-name-cell:hover .room-name-demo { color: white; }
.room-name-filter-input { font-size: inherit; line-height: 1.25; box-sizing: border-box; }
/* 参考图列表为空时，让上传按钮所在的列表区域撑满面板的剩余高度并纵向居中。 */
.floor-reference-panel { display: flex; flex-direction: column; }
.floor-reference-panel :deep(.floor-reference-editor) { flex: 1 1 auto; }
.floor-reference-panel :deep(.floor-reference-editor-empty) { grid-template-rows: auto minmax(0, 1fr); }

@media (max-width: 520px) {
  table { font-size: 0.75rem; }
  th, td { padding: 0.55rem 0.25rem; }
}

@media (min-width: 1120px) {
  .overview-hero { grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 1.25fr) minmax(0, 0.8fr); }
}
</style>
