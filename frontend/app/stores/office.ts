import type { CanvasStructureChange, CanvasStructureRestore, SpaceStructure } from '~/types/workspace'
import { defineStore } from 'pinia'
import type { RoomSchemeResult, SchemeSlot } from '~/types/productScheme'
import type {
  ProjectFile,
  OfficeObject,
  ZoneObject,
  FurnitureObject,
  CartItem,
  ZoneType,
  CanvasMode,
  Product,
  ProductCatalogStatus,
  ProductCombo,
  CustomerComment,
} from '~/types/office'
import type { FloorPlanAnalysisResponse } from '~/types/floorPlan'
import { useFloorPlanApi } from '~/composables/useFloorPlanApi'
import {
  PRODUCTS as SAMPLE_PRODUCTS,
  PRODUCT_COMBOS as SAMPLE_COMBOS,
  TONES,
} from '~/utils/sample'
import { uid, money } from '~/utils/helpers'
import { createFurnitureObjects } from '~/utils/layout'
import type { OfficeLayoutMode, OfficeLayoutSpacing } from '~/utils/officeAutoLayout'
import { restoreBackedUpFloorFile } from '~/utils/floorFileStorage'
import { furnitureById } from '~/utils/manualFurniture'
import { createTemplateFurniture } from '~/utils/officeFurniture'
import type { CustomOfficeModule, OfficeModuleInput } from '~/types/officeModule'
import type { OfficeLayoutSettingsMeta } from '~/types/officeArrangement'
import { customModuleDefinition, moduleInputProblem, restoreCustomModules } from '~/utils/officeModules'
import { furnitureChannelProblem, identifyManualFurniture, manualOfficeFurniture, officePlacementHardProblem, officePlacementSoftWarning, officeFurnitureFootprint, officeFurnitureMoveProblem, officeFurnitureMoveWarning, savedFurnitureChannelBlockers } from '~/utils/officeManualPlacement'
import type { OfficeFurniturePlacement } from '~/utils/officeManualPlacement'
import { OFFICE_LAYOUT_SPACING } from '~/utils/officeAutoLayout'
import { normalizePolygon, polygonBoundsMm, mapRoomType } from '~/utils/floorPlan'
import {
  currentCalibrationDrawingId, geometryForZone, resolveReviewDrawingBasis, ringProblem, ringsOverlap,
  sharedZoneCalibrationDrawingId, zoneCalibrationDrawingId, zoneCalibrationScale, zoneFollowsCalibrationDrawing,
  zoneRing, zoneLayoutProblem,
} from '~/utils/spatial/review'
import { inferRectangleFrame, polygonCentroid, resizeRectangle, rotateRing } from '~/utils/spatial/geometry'
import { intersectRings, planColumnCutouts, subtractRings, unionRings } from '~/utils/spatial/boolean'
import { planSplitGeometry, planSplitReassignment, type SplitPiece } from '~/utils/spatial/splitReassign'
import type { SpaceTemplate } from '~/types/spaceTemplate'
import { captureSpaceTemplate, templateMatches, templateLayoutProblem, zonesFromTemplate, templatePlan } from '~/utils/spatial/spaceTemplate'
import { applyDesignCorrections } from '~/utils/spatial/designCorrections'
import { drawingMatchesPlan, recognitionRunning } from '~/utils/drawingContext'
import { shouldAdoptRemoteCanvas } from '~/utils/canvasCacheSync'
import { tracePlanForFile } from '~/utils/drawingTrace'
import { canvasSnapshotFingerprint } from '~/utils/overwriteGuard'
import { recognitionTaskMatchesDrawing, type StoredRecognitionTask } from '~/utils/recognitionTask'
import { drawingFileKind } from '~/utils/drawingUpload'
import { createUuid } from '~/utils/uuid'
import type { LayoutChannel, LayoutPreferences, LayoutProposal } from '~/types/layoutPlanning'
import type { LayoutRegion, SpatialFacility, SpatialObstacle } from '~/types/spatial'
import { MIN_DOOR_OPENING_LENGTH_MM, doorOpeningHasMinimumLength, migrateLegacyDoorClearances, migrateLayoutExclusions, obstacleRing } from '~/utils/spatial/obstacles'
import { layoutRegionProblem, layoutRegionRing, measureLayoutRegionWallOffsets, transformLayoutRegionGeometry } from '~/utils/spatial/layoutRegions'
import { facilityCanvasPoints, facilityProblem, migrateLegacyPointOutlets } from '~/utils/spatial/facilities'
import { fireClearanceBindingSignature } from '~/utils/spatial/fireClearance'
import { planFurnitureArrayCopies, furnitureArrayOptionsProblem, type FurnitureArrayOptions } from '~/utils/furnitureArray'
import { layoutSourceKey, confirmedArrangementSeatCount, confirmedLayoutProblem, confirmedLayoutWarning } from '~/utils/layoutPlanning'
import { mixedOfficeSeats, mixedOfficeUnits, mixedPlacementProblem } from '~/utils/mixedLayout'
import { clampChannelsToZone } from '~/utils/layoutChannels'
import { detectTranslation, shiftZoneOwnedObjects, translateZonePatch } from '~/utils/spatial/zoneTranslation'
import { MAX_SPACE_NAME_LENGTH, planZoneRenames } from '~/utils/spatial/spaceBatchRename'
import { preserveManualFunctionalZones } from '~/utils/spatial/recognitionFunctionalZones'
import { DEFAULT_FUNCTIONAL_ZONE, clearDisplayCategory, isCustomDisplayCategory, normalizeLegacyDisplayCategory } from '~/utils/spatial/spaceCategories'
import { proposalFurnitureCartMismatches, type ProposalFurnitureCartMismatch } from '~/utils/proposalFurnitureGate'
import { normalizeCustomerComment } from '~/utils/proposalCustomerComment'
import { planCartLineReduction, planZoneCartRestore, planZoneContentClear, planZoneDeletion } from '~/utils/cartLineReduction'
import { clearZoneStructuralPatch } from '~/utils/spatial/zoneContent'
import { authEnabled, useAuth } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { canSetManualFurnitureMain, manualFurnitureGroupIds, normalizeManualFurnitureGroups, planManualFurniturePlacement, prepareManualFurnitureCopies, reconcileManualFurnitureMove, rekeyManualFurnitureCopies, withManualFurnitureMain } from '~/utils/manualFurnitureGroup'
import { expandProductGroupSelection, furniturePlanKey, normalizeProductGroups, readFurnitureProductGroups } from '~/utils/furnitureProductGroups'
import { readFurnitureProductLocks } from '~/utils/furnitureProductLocks'
import { mirrorFurnitureItemsWithProductGroups, rotateFurnitureItemsWithProductGroups } from '~/utils/furnitureProductTransforms'
import { planManualFurnitureGrowth, type ManualGrowthCombination, type ManualGrowthHandle, type ManualGrowthType } from '~/utils/manualFurnitureGrowth'
import { rekeyAppliedProposalFurniture } from '~/utils/autoLayoutDeskGroups'
import { hasSelectedProduct } from '~/utils/catalogSelection'
import { isRenderPage } from '~/utils/projectBenchRoutes'
import { createRoomLayoutClipboard, createRoomLayoutPreview, planRoomLayoutPaste, type RoomLayoutClipboard } from '~/utils/roomLayoutPaste'
import { planFurnitureCopySelection } from '~/utils/furnitureCopySelection'
import { applyFurnitureStyle, captureFurnitureStyle, furnitureStyleFootprintChanged, sameFurnitureStyle, type FurnitureStyleSnapshot } from '~/utils/furnitureStyle'
import { furnitureLockedProblem } from '~/utils/furnitureLock'

const STORAGE_KEY = 'rsdp-office-v01'
const LEGACY_STORAGE_KEY = 'rsdp-office-demo-v01'
const LEGACY_WORKSPACE_ID = 'OFFICE-PROJECT-001'
const CANVAS_HISTORY_LIMIT = 20
/** 会使空间复核失效的轮廓与比例字段。 */
const ZONE_GEOMETRY_KEYS = ['polygon', 'x', 'y', 'w', 'h', 'zoneType', 'pixelToMeter'] as const
const ZONE_TEMPLATE_KEYS = [...ZONE_GEOMETRY_KEYS, 'obstacles', 'name', 'actualWidthMm', 'actualDepthMm', 'displayCategory', 'displayCategoryColor'] as const

function zonePatchHits(zone: ZoneObject, patch: Partial<OfficeObject>, keys: readonly string[]) {
  return keys.some(key => key in patch && (key !== 'zoneType' || ('zoneType' in patch && patch.zoneType !== zone.zoneType)))
}

/** 规范化旧画布数据，返回建筑约束发生变化、需重新确认排版的空间。 */
function migrateLegacyCanvasObjects(objects: OfficeObject[]) {
  for (const object of objects) {
    if (object.kind === 'zone') normalizeLegacyDisplayCategory(object)
  }
  const changedLayoutZones = [...new Set([
    ...migrateLegacyDoorClearances(objects),
    ...migrateLayoutExclusions(objects),
  ])]
  // 旧电源和弱电只转换标记形状。沿用已保存的修订和确认，随下次正常保存写回。
  migrateLegacyPointOutlets(objects)
  return changedLayoutZones
}

function invalidateMigratedZoneLayouts(objects: OfficeObject[], zoneIds: string[]) {
  if (!zoneIds.length) return
  objects.forEach(object => {
    if (object.kind === 'furniture' && zoneIds.includes(object.zoneId)) object.layoutConfirmed = false
  })
}
function derivedZoneName(baseName: string, suffix: string): string {
  const clean = Array.from(baseName.trim() || '空间')
  return clean.slice(0, MAX_SPACE_NAME_LENGTH - suffix.length).join('') + suffix
}

function nextDerivedZoneName(baseName: string, existingNames: Set<string>): string {
  let index = 2
  let candidate = derivedZoneName(baseName, ` ${index}`)
  while (existingNames.has(candidate)) {
    index++
    candidate = derivedZoneName(baseName, ` ${index}`)
  }
  existingNames.add(candidate)
  return candidate
}

function buildDerivedZone(
  template: ZoneObject,
  ring: Array<[number, number]>,
  name: string,
  toneIndex: number,
  calibrationDrawingId = template.calibrationDrawingId,
): ZoneObject {
  const bounds = polygonBoundsMm(ring)!
  const asMm = template.reviewUnit === 'mm'
  const scale = template.mmPerSourceUnit ?? 1
  const tone = (['blue', 'green', 'pink', 'yellow', 'purple'] as const)[toneIndex % 5]
  return {
    id: uid('zone'),
    kind: 'zone',
    x: bounds.minX,
    y: bounds.minY,
    w: bounds.maxX - bounds.minX,
    h: bounds.maxY - bounds.minY,
    name,
    zoneType: template.zoneType,
    seats: 0,
    note: '',
    tone,
    polygon: ring,
    sourcePolygon: ring.map(([x, y]) => [x / scale, y / scale] as [number, number]),
    reviewUnit: template.reviewUnit,
    mmPerSourceUnit: scale,
    calibrationDrawingId,
    pixelToMeter: asMm ? 0.001 : template.pixelToMeter,
    actualWidthMm: asMm ? bounds.maxX - bounds.minX : undefined,
    actualDepthMm: asMm ? bounds.maxY - bounds.minY : undefined,
    source: 'user_annotation',
    geometrySource: 'manual_geometry',
    evidenceKind: 'MANUAL',
    sourceYAxis: template.sourceYAxis,
    confirmed: false,
  }
}

let cartMutationQueue = Promise.resolve()
const floorSyncQueues = new Map<string, Promise<void>>()
let persistTimer: ReturnType<typeof setTimeout> | null = null
const cartLineIdAliases = new Map<string, string>()
type CatalogRequest = { key: string; promise: Promise<void>; changed?: boolean; newerPrices?: Product[] }
type CatalogRequests = { full?: CatalogRequest; selected?: CatalogRequest }
const catalogRequests = new WeakMap<object, CatalogRequests>()
const canvasCartOperations = new WeakMap<object, Promise<boolean>>()

function cancelScheduledPersist() {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
}

function floorSyncKey(floorId: string, storageScope: string) {
  return JSON.stringify([storageScope, floorId])
}

function enqueueFloorSync<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = floorSyncQueues.get(key) ?? Promise.resolve()
  const run = prev.then(task)
  const tail = run.then(() => undefined, () => undefined)
  floorSyncQueues.set(key, tail)
  void tail.then(() => {
    if (floorSyncQueues.get(key) === tail) floorSyncQueues.delete(key)
  })
  return run
}

function canEditFloor(floorId: string) {
  if (!authEnabled) return true
  const project = useWorkspaceStore().projects.find(item => item.floors.some(floor => floor.floorId === floorId))
  if (project?.auditView) return false
  const { user } = useAuth()
  if (user.value?.role === 'DEALER') return true
  return projectPermissionsFor(project, user.value?.userId).includes('EDIT')
}

function enqueueCartMutation<T>(task: () => Promise<T>) {
  const operation = cartMutationQueue.then(task)
  cartMutationQueue = operation.then(() => undefined, () => undefined)
  return operation
}

function currentCartLineId(id: string) {
  const seen = new Set<string>()
  while (cartLineIdAliases.has(id) && !seen.has(id)) {
    seen.add(id)
    id = cartLineIdAliases.get(id)!
  }
  return id
}

/** 串行执行购物车行的服务端删除/扣减，固定使用行所属楼层，不受楼层切换影响。 */
function syncCartLineReductions(toDelete: CartItem[], toUpdate: Array<{ line: CartItem, qty: number }>, workspaceId: string, schemeToken: string | null) {
  if ((!toDelete.length && !toUpdate.length) || !canEditFloor(workspaceId)) return
  void enqueueCartMutation(async () => {
    const api = useOfficeApi()
    for (const entry of toUpdate) {
      try {
        await api.updateCartItemQty(currentCartLineId(entry.line.id), entry.qty, workspaceId, schemeToken)
      } catch (error) {
        console.warn('扣减购物车商品数量失败', error)
      }
    }
    for (const line of toDelete) {
      try {
        await api.deleteCartItem(currentCartLineId(line.id), workspaceId, schemeToken)
      } catch (error) {
        console.warn('删除购物车商品失败', error)
      }
    }
  })
}

function legacyStorageKey(workspaceId: string) {
  return workspaceId === LEGACY_WORKSPACE_ID ? STORAGE_KEY : `${STORAGE_KEY}:${workspaceId}`
}

function storageKey(workspaceId: string) {
  return authEnabled ? `${STORAGE_KEY}:${useAuth().storageScope.value}:${workspaceId}` : legacyStorageKey(workspaceId)
}

function canMigrateLegacyDefaultDraft(workspaceId: string) {
  if (!authEnabled || workspaceId !== LEGACY_WORKSPACE_ID) return false
  const user = useAuth().user.value
  const project = useWorkspaceStore().currentProject
  return !!user && project?.projectId === LEGACY_WORKSPACE_ID && project.leader?.userId === user.userId
}

interface OfficeChannelDraft {
  zoneId: string
  sourceId: string
  channel: LayoutChannel
}

interface OfficeState {
  workspaceId: string
  files: ProjectFile[]
  objects: OfficeObject[]
  blank: boolean
  canvasRevision: number
  savedCanvasRevision: number
  canvasCartBusy: boolean
  schemeToken: string | null
  roomSchemeSlots: Record<string, SchemeSlot>
  canvasMode: CanvasMode
  designZoneId: string | null
  /** 当前房间的会话标注锁，不写入草稿或历史快照。 */
  annotationLockedZoneId: string | null
  cart: CartItem[]
  activeZoneId: string | null
  undoStack: string[]
  redoStack: string[]
  zoom: number
  panX: number
  panY: number
  products: Product[]
  catalogStatus: ProductCatalogStatus
  selectedCatalog: { products: Product[]; status: ProductCatalogStatus } | null
  combos: ProductCombo[]
  apiReady: boolean
  loading: boolean
  initialized: boolean
  floorPlan: FloorPlanAnalysisResponse | null
  floorPlanLoading: boolean
  floorPlanError: string | null
  spaceTemplate: SpaceTemplate | null
  /** 删除/合并/重识别等真实空间修改后标记模板失效；区别于重新加载导致的内存模板缺失。 */
  spaceTemplateDirty: boolean
  customModules: CustomOfficeModule[]
  furniturePlacement: OfficeFurniturePlacement | null
  /** Session-only 家具复制快照；粘贴时生成新 ID，保留有效商品选品并同步清单。 */
  furnitureClipboard: { zoneId: string; items: FurnitureObject[]; cart?: CartItem[] } | null
  /** Session-only 单件家具样式快照；只包含约定样式字段，按楼层隔离，不随刷新保存。 */
  furnitureStyleClipboard: { floorId: string; sourceId: string; style: FurnitureStyleSnapshot } | null
  /** Session-only 房间家具方案：保留有效选品快照，跨房间粘贴由用户确认位置。 */
  roomLayoutClipboard: RoomLayoutClipboard | null
  /** 总览进入目标房间后由 canvas.vue 消费的临时预览，不持久化。 */
  pendingRoomLayoutPaste: { floorId: string; zoneId: string; items: FurnitureObject[] } | null
  /** Session-only 通道复制快照与连续放置草稿；实际通道仍保存在 zone.layoutPreferences.channels。 */
  channelClipboard: OfficeChannelDraft | null
  channelPlacement: OfficeChannelDraft | null
  /** Session-only 柱体复制快照与连续放置草稿；实际柱体仍保存在 zone.obstacles。 */
  obstacleClipboard: { zoneId: string; sourceId: string; obstacle: SpatialObstacle } | null
  obstaclePlacement: { zoneId: string; sourceId: string; obstacle: SpatialObstacle } | null
  /** Session-only signal: the user manually edited furniture in a zone (delete/clear/move/place); the design sidebar pauses the proposal preview so the canvas shows only what is actually placed. */
  lastManualFurnitureEdit: { zoneId: string; at: number } | null
  /** Session-only：排版面板「返回空间核对标注」携带的待聚焦空间（GEOM-013），SpaceReview 消费后清空，不持久化。 */
  reviewFocusZoneId: string | null
  /** Session-only：方案 C 自动复核标记（两点校准后全量 / 手动调整空间后局部），不持久化。 */
  pendingAutoConfirmAll: boolean
  pendingAutoConfirmZoneIds: string[]
  syncState: 'idle' | 'saving' | 'saved' | 'error'
  syncError: string | null
}

type GeometryCanvas = Pick<OfficeState, 'objects' | 'files' | 'floorPlan' | 'spaceTemplate' | 'spaceTemplateDirty'
  | 'canvasMode' | 'designZoneId' | 'activeZoneId'>
type CanvasHistoryState = Pick<GeometryCanvas, 'objects' | 'files' | 'floorPlan' | 'spaceTemplate' | 'spaceTemplateDirty'>
  & Pick<OfficeState, 'blank' | 'cart'>
type ReviewGeometryEdit = {
  clearIds?: string[]
  reviewIds?: string[]
  reviewAll?: boolean
}
type CanvasHistorySnapshot = Pick<CanvasHistoryState, 'objects' | 'blank' | 'floorPlan' | 'spaceTemplate' | 'cart'> & {
  restoreStructure?: CanvasStructureRestore
  files?: ProjectFile[]
  traceDrawingId?: string
  trace?: ProjectFile['trace']
  spaceTemplateDirty?: boolean
  atomicCart?: boolean
}
type CanvasSyncState = Pick<OfficeState, 'workspaceId' | 'schemeToken'>
type CanvasSyncContext = CanvasSyncState & { storageScope: string }
type RecognitionCommitResult =
  | { ok: true }
  | { ok: false; error: string; conflict?: boolean; remoteBaseline?: string; expectedStructureRevision?: number; confirmationRooms?: StoredRecognitionTask['confirmationRooms'] }

type SpaceReviewSource = 'MANUAL' | 'SYSTEM_AUTO'
type ReviewApi = ReturnType<typeof useOfficeApi>
type SpaceReviewResult = Awaited<ReturnType<ReviewApi['confirmSpaceReview']>>
type SpaceReviewBatchResult = Awaited<ReturnType<ReviewApi['confirmAllSpaceReviews']>>

function canvasSyncContext(state: CanvasSyncState): CanvasSyncContext {
  return { workspaceId: state.workspaceId, schemeToken: state.schemeToken, storageScope: useAuth().storageScope.value }
}

function sameCanvasSyncContext(state: CanvasSyncState, context: CanvasSyncContext) {
  return state.workspaceId === context.workspaceId && state.schemeToken === context.schemeToken
    && useAuth().storageScope.value === context.storageScope
}

function canWriteCanvas(state: OfficeState, context: CanvasSyncContext) {
  return !!context.workspaceId && state.apiReady && sameCanvasSyncContext(state, context) && canEditFloor(context.workspaceId)
}

function isCanvasConflictError(error: unknown) {
  const candidate = error as { statusCode?: number; status?: number; data?: { code?: number; message?: string }; message?: string } | null
  if (candidate?.statusCode === 409 || candidate?.status === 409 || candidate?.data?.code === 409) return true
  const message = typeof candidate?.data?.message === 'string' ? candidate.data.message : candidate?.message || ''
  return /画布已变化|画布或房间方案已变化|画布版本已过期|空间结构已更新/.test(message)
}

function canvasSavePayload(state: OfficeState) {
  const { objects, files, canvasMode: mode, designZoneId, canvasRevision: revision, schemeToken, blank } = state
  return { objects, files, mode, designZoneId, revision, schemeToken, blank }
}

function invalidateSpaceReview(zone: ZoneObject) {
  if (zone.reviewConfirmation?.status === 'CONFIRMED') zone.reviewConfirmation.status = 'STALE'
}

/** 取与服务端复核凭据相同的空间字段，等待队列时允许仅确认版本变化。 */
function reviewGeometryKey(zones: ZoneObject[]) {
  return JSON.stringify(zones.map(zone => [zone.id, zone.zoneType, zone.reviewUnit, zone.mmPerSourceUnit,
    zone.actualWidthMm, zone.actualDepthMm, zone.polygon, zone.x, zone.y, zone.w, zone.h]))
}

function cloneProjectFiles(files: ProjectFile[]): ProjectFile[] {
  return files.map(file => ({ ...file, ...(file.trace ? { trace: { ...file.trace } } : {}) }))
}

/** 将图纸绑定还原为指定识别结果，避免撤销后旧画布再次被新识别结果导入覆盖。 */
function restoreDrawingFiles(files: ProjectFile[], floorPlan: FloorPlanAnalysisResponse | null): ProjectFile[] {
  const restored = cloneProjectFiles(files)
  if (!floorPlan?.analysisId || floorPlan.inputMode === 'manual') return restored
  return restored.map((file) => {
    if (floorPlan.sourceDrawingId && file.drawingId && floorPlan.sourceDrawingId !== file.drawingId) return file
    return { ...file, analysisId: floorPlan.analysisId, appliedAnalysisId: floorPlan.analysisId }
  })
}

function canvasHistorySnapshot(state: CanvasHistoryState, traceDrawingId = state.files[0]?.drawingId): CanvasHistorySnapshot {
  const { objects, files, blank, floorPlan, spaceTemplate, spaceTemplateDirty, cart } = state
  const trace = files[0]?.trace
  return { objects, files: cloneProjectFiles(files), blank, floorPlan: trace?.id === floorPlan?.analysisId ? null : floorPlan,
    spaceTemplate, spaceTemplateDirty, cart, traceDrawingId, trace }
}

type HistoryDirection = 'undo' | 'redo'

function roomAnnotationsKey(objects: OfficeObject[], zoneId: string) {
  const zone = objects.find((object): object is ZoneObject => object.kind === 'zone' && object.id === zoneId)
  return zone ? JSON.stringify([
    zone.obstacles ?? [],
    zone.layoutRegions ?? [],
    zone.facilities ?? [],
    zone.layoutPreferences?.channels ?? [],
    zone.layoutPreferences?.exclusions ?? [],
  ]) : null
}

function changesLockedAnnotations(state: OfficeState, target: CanvasHistorySnapshot) {
  const zoneId = state.designZoneId
  return !!zoneId && state.annotationLockedZoneId === zoneId && state.canvasMode === 'design'
    && roomAnnotationsKey(state.objects, zoneId) !== roomAnnotationsKey(target.objects, zoneId)
}

function invalidateCanvasZoneLayout(canvas: GeometryCanvas, zoneId: string) {
  canvas.objects.forEach(object => {
    if (object.kind === 'furniture' && object.zoneId === zoneId) object.layoutConfirmed = false
  })
  canvas.canvasMode = 'overview'
  canvas.designZoneId = null
}

function patchCanvasObject(canvas: GeometryCanvas, object: OfficeObject, patch: Partial<OfficeObject>) {
  const geometryChanged = object.kind === 'zone' && zonePatchHits(object, patch, ZONE_GEOMETRY_KEYS)
  const templateChanged = object.kind === 'zone' && zonePatchHits(object, patch, ZONE_TEMPLATE_KEYS)
  Object.assign(object, patch)
  if (object.kind !== 'zone') return
  // 真实修改后标记模板过期，包括模板尚在恢复中的情况。
  if (templateChanged) canvas.spaceTemplateDirty = true
  if (geometryChanged) {
    object.confirmed = false
    object.confirmedAt = undefined
    invalidateSpaceReview(object)
    invalidateCanvasZoneLayout(canvas, object.id)
    canvas.objects.forEach(other => {
      if (other.kind !== 'zone' || other.id === object.id || !ringsOverlap(zoneRing(object), zoneRing(other))) return
      other.confirmed = false
      other.confirmedAt = undefined
      invalidateCanvasZoneLayout(canvas, other.id)
    })
  } else if ('obstacles' in patch) {
    invalidateCanvasZoneLayout(canvas, object.id)
  }
}

function pushHistorySnapshot(stack: string[], snapshot: CanvasHistorySnapshot) {
  stack.push(JSON.stringify(snapshot))
  if (stack.length > CANVAS_HISTORY_LIMIT) stack.shift()
}

function pushCanvasHistory(stack: string[], state: OfficeState, traceDrawingId = state.files[0]?.drawingId) {
  pushHistorySnapshot(stack, canvasHistorySnapshot(state, traceDrawingId))
}

function defaultState(): OfficeState {
  return {
    workspaceId: '',
    files: [],
    objects: [],
    blank: false,
    canvasRevision: 1,
    savedCanvasRevision: 1,
    canvasCartBusy: false,
    schemeToken: null,
    roomSchemeSlots: {},
    canvasMode: 'overview',
    designZoneId: null,
    annotationLockedZoneId: null,
    cart: [],
    activeZoneId: null,
    undoStack: [],
    redoStack: [],
    zoom: 0.62,
    panX: 0,
    panY: 0,
    products: [],
    catalogStatus: 'idle',
    selectedCatalog: null,
    combos: [],
    apiReady: false,
    loading: false,
    initialized: false,
    floorPlan: null,
    floorPlanLoading: false,
    floorPlanError: null,
    spaceTemplate: null,
    spaceTemplateDirty: false,
    customModules: [],
    furniturePlacement: null,
    furnitureClipboard: null,
    furnitureStyleClipboard: null,
    roomLayoutClipboard: null,
    pendingRoomLayoutPaste: null,
    channelClipboard: null,
    channelPlacement: null,
    obstacleClipboard: null,
    obstaclePlacement: null,
    lastManualFurnitureEdit: null,
    reviewFocusZoneId: null,
    pendingAutoConfirmAll: false,
    pendingAutoConfirmZoneIds: [],
    syncState: 'idle',
    syncError: null,
  }
}

function planFurnitureCopies(zone: ZoneObject, items: FurnitureObject[], existing: FurnitureObject[]): FurnitureObject[] | string {
  if (!items.length) return '所选家具无效'
  const footprints = items.map(item => officeFurnitureFootprint(item))
  const minX = Math.min(...footprints.map(item => item.x))
  const minY = Math.min(...footprints.map(item => item.y))
  const right = Math.max(...footprints.map(item => item.x + item.w)) - minX + 200
  const down = Math.max(...footprints.map(item => item.y + item.h)) - minY + 200
  const groupWidth = right - 200, groupDepth = down - 200
  const offsets: Array<[number, number]> = [
    [200, 200], [right, down], [right, 0], [0, down], [right, -down],
    [-right, down], [-right, 0], [0, -down], [-right, -down],
    [right * 2, down], [right, down * 2], [-right * 2, down], [right, -down * 2],
  ]
  for (const gap of [20, 0]) {
    const compactRight = groupWidth + gap, compactDown = groupDepth + gap
    offsets.push(
      [compactRight, 0], [0, compactDown], [-compactRight, 0], [0, -compactDown],
      [compactRight, compactDown], [compactRight, -compactDown], [-compactRight, compactDown], [-compactRight, -compactDown],
    )
  }
  const room = zone.polygon || []
  if (room.length) {
    const roomMinX = Math.min(...room.map(point => point[0])), roomMaxX = Math.max(...room.map(point => point[0]))
    const roomMinY = Math.min(...room.map(point => point[1])), roomMaxY = Math.max(...room.map(point => point[1]))
    const groupMaxX = minX + groupWidth, groupMaxY = minY + groupDepth
    offsets.push(
      [roomMinX - minX, 0], [roomMaxX - groupMaxX, 0], [0, roomMinY - minY], [0, roomMaxY - groupMaxY],
      [roomMinX - minX, roomMinY - minY], [roomMaxX - groupMaxX, roomMinY - minY],
      [roomMinX - minX, roomMaxY - groupMaxY], [roomMaxX - groupMaxX, roomMaxY - groupMaxY],
    )
  }
  const uniqueOffsets = [...new Map(offsets.map(offset => [offset.join(','), offset])).values()]
  const channelBlockers = savedFurnitureChannelBlockers(zone, [...existing, ...items])
  const spacing: OfficeLayoutSpacing = { wallMm: 0, gapMm: 0, aisleMm: 0 }
  for (const [dx, dy] of uniqueOffsets) {
    const copies: FurnitureObject[] = []
    for (const item of items) {
      const candidate: FurnitureObject = {
        ...item, x: item.x + dx, y: item.y + dy,
        layoutGroupId: undefined, layoutClusterId: undefined,
        mixedBundleId: undefined, layoutReference: undefined,
        productSelection: item.productSelection ? JSON.parse(JSON.stringify(item.productSelection)) : undefined,
        layoutConfirmed: false,
        locked: undefined,
      }
      if (furnitureChannelProblem(candidate, channelBlockers)
        || officePlacementHardProblem(zone, candidate, [...existing, ...copies], spacing)) break
      copies.push(candidate)
    }
    if (copies.length === items.length) return copies
  }
  return '附近没有可放置副本的空位，请先挪动原模块或腾出空间'
}

function planFurnitureClipboardPaste(zoneId: string, clipboard: OfficeState['furnitureClipboard'], zone: ZoneObject | undefined, existing: FurnitureObject[]) {
  if (!clipboard) return '没有可粘贴的家具'
  if (clipboard.zoneId !== zoneId) return '请切换到复制来源空间后再粘贴'
  if (!zone) return '家具所属空间无效'
  const copies = planFurnitureCopies(zone, clipboard.items, existing)
  return typeof copies === 'string' ? copies : { zone, copies }
}

function singleDrawing(files: ProjectFile[] = [], sourceName?: string): ProjectFile[] {
  const file = files.find(file => file.name === sourceName) || files[0]
  return file ? [file] : []
}

function syncDrawingAnalysisId(files: ProjectFile[], floorPlan: FloorPlanAnalysisResponse | null, zones: ZoneObject[]) {
  const drawing = files[0]
  if (!drawing || drawing.analysisId || !drawing.drawingId) return
  if (!floorPlan?.analysisId || floorPlan.inputMode === 'manual' || recognitionRunning(floorPlan) || floorPlan.status === 'failed') return
  if (floorPlan.sourceDrawingId !== drawing.drawingId) return
  if (!zones.some(zone => zone.sourceAnalysisId === floorPlan.analysisId)) return
  drawing.analysisId = floorPlan.analysisId
  drawing.appliedAnalysisId = floorPlan.analysisId
}

function recognizedZones(plan: FloorPlanAnalysisResponse, calibrationDrawingId?: string): ZoneObject[] {
  const unit = plan.unitResolution as { canonicalUnit?: string; confirmed?: boolean } | null
  const calibrated = unit?.canonicalUnit === 'mm' && unit.confirmed === true
  const sourceYAxis = plan.inputMode === 'cad' || plan.geometrySource === 'cad_geometry' ? 'up' : 'down'

  // 将多边形房间映射为 ZoneObject，保留 polygon 用于渲染
  const newZones: ZoneObject[] = plan.rooms.map((room, idx) => {
    const toneKeys = Object.keys(TONES) as Array<keyof typeof TONES>
    const tone = toneKeys[idx % toneKeys.length]
    const polygon = normalizePolygon(room.polygon).map(([x, y]): [number, number] => [x, sourceYAxis === 'up' ? -y : y])
    const bounds = polygonBoundsMm(polygon)
    return {
      id: room.roomId,
      kind: 'zone',
      x: bounds ? bounds.minX : 0,
      y: bounds ? bounds.minY : 0,
      w: bounds ? bounds.maxX - bounds.minX : 0,
      h: bounds ? bounds.maxY - bounds.minY : 0,
      name: room.label || '未命名空间',
      zoneType: mapRoomType(room.roomType),
      displayCategory: room.functionalZone || DEFAULT_FUNCTIONAL_ZONE,
      seats: 0,
      note: '',
      tone,
      calibratedWidth: room.widthMm ? room.widthMm / 1000 : undefined,
      calibratedHeight: room.depthMm ? room.depthMm / 1000 : undefined,
      actualWidthMm: room.widthMm,
      actualDepthMm: room.depthMm,
      polygon,
      source: 'recognition',
      geometrySource: room.geometrySource || plan.geometrySource,
      confirmed: false,
      reviewUnit: calibrated ? 'mm' : 'source',
      mmPerSourceUnit: 1,
      calibrationDrawingId: calibrationDrawingId?.trim() || undefined,
      pixelToMeter: calibrated ? 0.001 : undefined,
      sourceAnalysisId: plan.analysisId,
      sourceAnalysisRevision: plan.analysisRevision || 1,
      sourceImageSha256: plan.imageSha256 || undefined,
      sourceYAxis,
      sourcePolygon: polygon.map(([x, y]) => [x, y]),
      evidenceKind: plan.evidenceKind || 'ESTIMATED',
    } as ZoneObject
  })

  applyDesignCorrections(newZones, plan)
  return newZones
}

function loadLocalState(workspaceId: string): Partial<OfficeState> {
  if (typeof window === 'undefined') return {}
  try {
    const key = storageKey(workspaceId)
    let raw = localStorage.getItem(key)
    const migrateLegacy = !raw && canMigrateLegacyDefaultDraft(workspaceId)
    if (migrateLegacy) raw = localStorage.getItem(legacyStorageKey(workspaceId)) || localStorage.getItem(LEGACY_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw, (key, value) => {
      if (key === 'project' || key === 'projectContext') return undefined
      if (key === 'projectId' && value === 'DEMO-PROJECT-001') return 'OFFICE-PROJECT-001'
      if ((key === 'productId' || key === 'id') && typeof value === 'string' && /^DEMO-OF-0[1-7]$/.test(value)) {
        return value.replace('DEMO-OF-', 'SAMPLE-OF-')
      }
      if (key === 'imageAssetId' && value === 'demo-reference') return 'sample-reference'
      if (key === 'source' && value === 'demo') return 'sample'
      return value
    }) as OfficeState & { chat?: unknown }
    delete parsed.chat
    // 旧示例底图已下线，已保存的空间和来源标记继续保留。
    if (parsed.floorPlan?.previewUrl === '/examples/office-review.svg') delete parsed.floorPlan.previewUrl
    parsed.files = singleDrawing(parsed.files, parsed.floorPlan?.sourceName)
    // 旧缓存未记录服务端确认修订号时按已同步处理，避免旧草稿永久压住远端新版本；
    // 本地修订领先远端的情况仍由 canvasCacheSync 保护。
    if (!Number.isFinite(parsed.savedCanvasRevision)) parsed.savedCanvasRevision = parsed.canvasRevision || 1
    const objects = parsed.objects ?? []
    const changedLayoutZones = migrateLegacyCanvasObjects(objects)
    if (changedLayoutZones.length) {
      parsed.canvasRevision = (parsed.canvasRevision || 0) + 1
      invalidateMigratedZoneLayouts(objects, changedLayoutZones)
    }
    localStorage.setItem(key, JSON.stringify(parsed))
    if (migrateLegacy) {
      localStorage.removeItem(legacyStorageKey(workspaceId))
      localStorage.removeItem(LEGACY_STORAGE_KEY)
    } else if (workspaceId === LEGACY_WORKSPACE_ID && !authEnabled) {
      localStorage.removeItem(LEGACY_STORAGE_KEY)
    }
    const { undoStack, redoStack, workspaceId: storedWorkspaceId, initialized, loading, apiReady, products, catalogStatus, selectedCatalog, canvasCartBusy, annotationLockedZoneId, ...rest } = parsed
    return { ...rest, customModules: restoreCustomModules(rest.customModules), furniturePlacement: null, furnitureClipboard: null, furnitureStyleClipboard: null, roomLayoutClipboard: null, pendingRoomLayoutPaste: null, channelClipboard: null, channelPlacement: null, obstacleClipboard: null, obstaclePlacement: null }
  } catch {
    return {}
  }
}

function debounce<T extends (this: any, ...args: any[]) => any>(fn: T, ms: number): (this: any, ...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  return function (this: any, ...args: Parameters<T>) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => fn.apply(this, args), ms)
  }
}

/** 读取当前工作区/楼层保存的产品组合，并过滤掉已不存在的家具。 */
function storedProductGroups(workspaceId: string, planKey: string, items: FurnitureObject[]) {
  const all = readFurnitureProductGroups(useAuth().storageScope.value, workspaceId)
  return normalizeProductGroups(all[planKey], items.map(item => item.id))
}

export const useOfficeStore = defineStore('office', {
  state: (): OfficeState => ({ ...defaultState(), initialized: false, loading: false, floorPlanLoading: false, syncState: 'idle', syncError: null }),

  getters: {
    selectedProductIds(state): Set<string> {
      const ids = new Set(state.cart.map(item => item.productId))
      for (const item of state.objects) {
        if (item.kind === 'furniture' && item.productId) ids.add(item.productId)
      }
      return ids
    },
    drawingName: (state): string => state.files[0]?.name || state.floorPlan?.sourceName || '办公空间',
    canEditCurrentFloor: (state): boolean => canEditFloor(state.workspaceId),
    annotationsLockedForZone: state => (zoneId: string) =>
      state.annotationLockedZoneId === zoneId && state.canvasMode === 'design' && state.designZoneId === zoneId,
    canvasHistoryAvailable: state => (direction: HistoryDirection) => {
      const snapshot = (direction === 'undo' ? state.undoStack : state.redoStack).at(-1)
      if (!snapshot) return false
      return !state.annotationLockedZoneId || !changesLockedAnnotations(state, JSON.parse(snapshot) as CanvasHistorySnapshot)
    },
    zones: (state): ZoneObject[] => state.objects.filter((o) => o.kind === 'zone') as ZoneObject[],
    activeZone: (state): ZoneObject | null => {
      const list = (state.objects.filter((o) => o.kind === 'zone') as ZoneObject[])
      return list.find((z) => z.id === state.activeZoneId) || list[0] || null
    },
    zoneCount: (state) => state.objects.filter((o) => o.kind === 'zone').length,
    refCount: (state) => state.objects.filter((o) => o.kind === 'reference').length,
    furnitureForZone: (state) => (zoneId: string) =>
      state.objects.filter((o): o is FurnitureObject => o.kind === 'furniture' && o.zoneId === zoneId),
    totalPrice(): number {
      const allProducts = this.products.length ? this.products : SAMPLE_PRODUCTS
      return this.cart.reduce((sum, c) => {
        const p = allProducts.find((x) => x.id === c.productId)
        return sum + (p?.price || 0) * c.qty
      }, 0)
    },
    templateGeometryBlocker(): string | null {
      if (this.floorPlanLoading) return '正在加载图纸'
      if (this.floorPlanError) return this.floorPlanError
      if (!drawingMatchesPlan(this.files[0], this.floorPlan)) return '当前图纸尚未应用识别结果，请先识别并进入对应空间'
      if (!this.zones.length) return '请先识别或创建空间'
      const ids = this.zones.map(zone => zone.id)
      if (ids.some(id => !id) || new Set(ids).size !== ids.length) return '空间 ID 缺失或重复'
      for (const zone of this.zones) {
        const problem = zoneLayoutProblem(zone)
        if (problem) return zone.name + '：' + problem
      }
      return null
    },
    layoutBlocker(): string | null {
      if (this.templateGeometryBlocker) return this.templateGeometryBlocker
      for (const zone of this.zones) {
        const problem = zoneLayoutProblem(zone)
        if (problem) return zone.name + '：' + problem
      }
      return null
    },
    canEnterLayout(): boolean {
      return !this.layoutBlocker
    },
    /** 单个空间进入精确排版的几何与比例校验，不被楼层内其他空间阻塞。 */
    zoneLayoutBlocker(): (zoneId: string) => string | null {
      return (zoneId: string) => {
        if (this.floorPlanLoading) return '正在加载图纸'
        if (this.floorPlanError) return this.floorPlanError
        if (!drawingMatchesPlan(this.files[0], this.floorPlan)) return '当前图纸尚未应用识别结果，请先识别并进入对应空间'
        const zone = this.zones.find(item => item.id === zoneId)
        if (!zone) return '请选择有效的空间'
        const problem = zoneLayoutProblem(zone)
        return problem ? zone.name + '：' + problem : null
      }
    },
    canEnterZoneLayout(): (zoneId: string) => boolean {
      return (zoneId: string) => !this.zoneLayoutBlocker(zoneId)
    },
    /** 单个空间进入房间的门禁：几何可排版之外，要求该空间已完成复核确认。 */
    zoneEntryBlocker(): (zoneId: string) => string | null {
      return (zoneId: string) => {
        const blocker = this.zoneLayoutBlocker(zoneId)
        if (blocker) return blocker
        const zone = this.zones.find(item => item.id === zoneId)
        return zone?.reviewConfirmation?.status !== 'CONFIRMED' ? '当前空间待复核确认' : null
      }
    },
    /** 尚未持有有效复核确认（服务端签发且未失效）的空间；进入家具排版前必须为零。 */
    pendingReviewZones(): ZoneObject[] {
      return this.zones.filter(zone => zone.reviewConfirmation?.status !== 'CONFIRMED' || zoneLayoutProblem(zone))
    },
    /** 进入排版的门禁：几何可排版之外，还要求全部空间已完成复核确认。 */
    layoutEntryBlocker(): string | null {
      if (this.layoutBlocker) return this.layoutBlocker
      const pending = this.pendingReviewZones
      return pending.length ? '还有 ' + pending.length + ' 个空间待复核确认，请逐个确认或点击「一键复核」' : null
    },
    spaceTemplateCurrent(): boolean {
      return this.canEnterLayout && !!this.spaceTemplate && templateMatches(this.spaceTemplate, this.zones, this.floorPlan)
    },
    allZonesConfirmed(): boolean {
      if (this.floorPlanLoading || this.floorPlanError) return false
      return this.zones.length > 0 && this.zones.every((z) => z.confirmed && !zoneLayoutProblem(z))
    },
    layoutConfirmedForZone(): (zoneId: string) => boolean {
      return (zoneId: string) => {
        const items = this.objects.filter((o): o is FurnitureObject => o.kind === 'furniture' && o.zoneId === zoneId)
        return items.length > 0 && items.every(item => item.layoutConfirmed)
      }
    },
    proposalFurnitureCartMismatches(): ProposalFurnitureCartMismatch[] {
      return proposalFurnitureCartMismatches(this.zones, this.objects, this.cart)
    },
    comboById(): (id: string) => ProductCombo | undefined {
      const allCombos = this.combos.length ? this.combos : SAMPLE_COMBOS
      return (id: string) => allCombos.find((c) => c.id === id)
    },
  },

  actions: {
    async init() {
      if (this.loading || this.initialized) return
      const workspaceId = useWorkspaceStore().currentFloorId
      if (!workspaceId) {
        this.$patch({ ...defaultState(), initialized: true })
        return
      }
      this.workspaceId = workspaceId
      const storageScope = useAuth().storageScope.value
      if (canEditFloor(workspaceId)) this.$patch(loadLocalState(workspaceId))
      this.loading = true
      const api = useOfficeApi()
      void this.loadProductCatalog(false, isRenderPage(useRouter().currentRoute.value))
      try {
        const [canvasResult, cart] = await Promise.all([
          api.loadCanvas().then(canvas => ({ available: true, canvas })).catch(() => ({ available: false, canvas: null })),
          api.loadCart().catch(() => null),
        ])
        if (this.workspaceId !== workspaceId || storageScope !== useAuth().storageScope.value) return

        this.apiReady = canvasResult.available
        const canvas = canvasResult.canvas
        const remoteFiles = canvas ? singleDrawing(canvas.files, this.floorPlan?.sourceName) : []
        const adoptRemoteCanvas = canvas != null && shouldAdoptRemoteCanvas({
          localRevision: this.canvasRevision,
          localSavedRevision: this.savedCanvasRevision,
          localSchemeToken: this.schemeToken,
          remoteRevision: canvas.revision,
          remoteSchemeToken: canvas.schemeToken,
          remoteObjects: canvas.objects,
        })
        if (canvas && adoptRemoteCanvas) {
          this.objects = canvas.objects
          this.files = remoteFiles
          this.canvasMode = canvas.mode
          this.designZoneId = canvas.designZoneId
          this.canvasRevision = canvas.revision
          this.savedCanvasRevision = canvas.revision
          this.schemeToken = canvas.schemeToken
          this.blank = canvas.blank
          this.syncState = 'saved'
        }
        if (cart && (!canvas || adoptRemoteCanvas) && (canvas || cart.length || this.files[0]?.trace)) {
          this.cart = cart
        }
        this.combos = SAMPLE_COMBOS
      } catch (e) {
        if (this.workspaceId !== workspaceId || storageScope !== useAuth().storageScope.value) return
        console.warn('后端不可用，当前使用本地画布', e)
        this.apiReady = false
        this.combos = SAMPLE_COMBOS
      }
      const changedLayoutZones = migrateLegacyCanvasObjects(this.objects)
      if (changedLayoutZones.length) {
        this.snapshotUndo()
        this.canvasRevision++
        invalidateMigratedZoneLayouts(this.objects, changedLayoutZones)
        this.schedulePersist()
      }

      const currentDrawing = this.files[0]
      const tracePlan = tracePlanForFile(currentDrawing)
      if (tracePlan) this.floorPlan = tracePlan
      else if (this.floorPlan?.traceSourceYAxis) this.floorPlan = null
      if (currentDrawing && !drawingMatchesPlan(currentDrawing, this.floorPlan)) {
        const zoneAnalysisId = this.zones.find(zone => zone.sourceAnalysisId)?.sourceAnalysisId
        const restoreAnalysisId = currentDrawing.analysisId
          || (!currentDrawing.drawingId ? zoneAnalysisId : undefined)
        const emptyAppliedDraft = this.blank && !this.zones.length && currentDrawing.appliedAnalysisId === restoreAnalysisId
        if (restoreAnalysisId && (emptyAppliedDraft || this.zones.some(zone => zone.sourceAnalysisId === restoreAnalysisId))) {
          try {
            const snapshot = await useFloorPlanApi().getFloorPlan(restoreAnalysisId)
            if (this.workspaceId === workspaceId && storageScope === useAuth().storageScope.value
              && snapshot.analysisId === restoreAnalysisId
              && (!snapshot.projectId || snapshot.projectId === workspaceId)
              && !recognitionRunning(snapshot) && snapshot.status !== 'failed' && !!snapshot.rooms?.length
              && (!!currentDrawing.analysisId || !currentDrawing.name || snapshot.sourceName === currentDrawing.name)) {
              const existing = this.zones.filter(zone => zone.sourceAnalysisId === snapshot.analysisId)
              const sourceRevision = snapshot.analysisRevision || 1
              const previous = this.floorPlan?.analysisId === snapshot.analysisId ? this.floorPlan : null
              if (existing.every(zone => (zone.sourceAnalysisRevision ?? previous?.analysisRevision ?? 1) === sourceRevision)) {
                this.floorPlan = {
                  ...snapshot,
                  sourceDrawingId: currentDrawing.analysisId ? (currentDrawing.drawingId || snapshot.sourceDrawingId) : snapshot.sourceDrawingId,
                }
              }
            }
          } catch { /* Keep silent and let canvas.vue handle explicit recovery/retry. */ }
        }
      }

      const templateId = this.zones[0]?.spaceTemplateId
      if (templateId?.startsWith('STPL-') && this.zones.every(zone => zone.spaceTemplateId === templateId) && !this.spaceTemplateCurrent) {
        try {
          const saved = await useSpaceTemplateApi().get(templateId)
          if (this.workspaceId === workspaceId && storageScope === useAuth().storageScope.value && saved?.scene && templateMatches(saved, this.zones, this.floorPlan)) this.spaceTemplate = { ...saved, storage: 'SAVED' }
        } catch { /* Keep the editable canvas even if its saved template cannot currently be fetched. */ }
      }
      if (this.workspaceId !== workspaceId || storageScope !== useAuth().storageScope.value) return
      if (this.canvasMode === 'design' ? (!this.designZoneId || this.zoneEntryBlocker(this.designZoneId)) : false) {
        this.canvasMode = 'overview'
        this.designZoneId = null
      }
      this.loading = false
      this.initialized = true
    },

    loadProductCatalog(reprice = false, selectedOnly = false, changed = false): Promise<void> | undefined {
      const workspace = useWorkspaceStore()
      const floorId = this.workspaceId
      if (!floorId || workspace.currentFloorId !== floorId) return
      const { storageScope, sessionGeneration } = useAuth()
      const requestKey = () => JSON.stringify([storageScope.value, sessionGeneration.value, floorId])
      const key = requestKey()
      const kind = selectedOnly ? 'selected' : 'full'
      const requests: CatalogRequests = catalogRequests.get(this) ?? {}
      catalogRequests.set(this, requests)
      const pending = requests[kind]
      if (pending?.key === key) {
        if (changed) pending.changed = true
        return pending.promise
      }
      if (!selectedOnly && requests.selected?.key === key) {
        const selected = requests.selected
        return selected.promise.then(() => this.loadProductCatalog(reprice, false, changed))
      }
      if (!reprice && (this.catalogStatus === 'ready' || (selectedOnly && this.selectedCatalog?.status === 'ready'))) return
      const previous = selectedOnly ? null : new Set(this.products)
      const selectedAtStart = requests.selected
      const fullAtStart = requests.full
      const route = useRouter().currentRoute
      if (selectedOnly) {
        if (this.catalogStatus !== 'ready' && this.selectedCatalog?.status !== 'ready') {
          this.selectedCatalog = { products: [], status: 'loading' }
        }
        if (reprice && requests.full) {
          delete requests.full
          if (this.catalogStatus === 'loading') this.catalogStatus = 'idle'
        }
      } else if (this.catalogStatus !== 'ready') {
        this.catalogStatus = 'loading'
      }
      const isCurrent = () => catalogRequests.get(this) === requests && requests[kind] === request
        && this.workspaceId === floorId && workspace.currentFloorId === floorId && requestKey() === key
      const promise = useOfficeApi().loadProducts(floorId, selectedOnly).then(products => {
        if (!isCurrent() || request.changed) return
        if (selectedOnly) {
          if (fullAtStart && requests.full === fullAtStart) fullAtStart.newerPrices = products
          if (this.catalogStatus === 'ready') {
            this.mergeSelectedPrices(products)
            this.selectedCatalog = null
          } else this.selectedCatalog = { products, status: 'ready' }
          return
        }
        const available = products.length || authEnabled ? products : SAMPLE_PRODUCTS
        const byId = new Map(available.map(product => [product.id, product]))
        for (const product of this.products) {
          if (!previous?.has(product)) byId.set(product.id, product)
        }
        if (selectedAtStart && requests.selected === selectedAtStart) delete requests.selected
        this.products = [...byId.values()]
        if (request.newerPrices) this.mergeSelectedPrices(request.newerPrices)
        this.catalogStatus = 'ready'
        this.selectedCatalog = null
      }).catch(() => {
        if (!isCurrent() || request.changed) return
        if (selectedOnly) {
          if (requests.full === fullAtStart) delete requests.full
          this.$patch({ products: [], catalogStatus: requests.full ? 'loading' : 'idle', selectedCatalog: { products: [], status: 'error' } })
        } else {
          this.products = []
          this.catalogStatus = 'error'
          if (!request.newerPrices && this.selectedCatalog?.status === 'ready') this.selectedCatalog = null
        }
      }).finally(() => {
        const repeat = request.changed && isCurrent()
        if (requests[kind] === request) delete requests[kind]
        if (repeat) void this.loadProductCatalog(true, isRenderPage(route.value))
      })
      const request: CatalogRequest = { key, promise }
      requests[kind] = request
      return promise
    },

    mergeSelectedPrices(products: Product[]) {
      const selected = this.selectedProductIds
      const updates = new Map(products.filter(product => selected.has(product.id)).map(product => [product.id, product]))
      const merged: Product[] = []
      for (const product of this.products) {
        if (!selected.has(product.id)) merged.push(product)
        else {
          const update = updates.get(product.id)
          if (update) merged.push({ ...product, price: update.price, projectPriced: update.projectPriced })
          updates.delete(product.id)
        }
      }
      this.products = [...merged, ...updates.values()]
    },

    invalidateProductCatalog() {
      catalogRequests.delete(this)
      this.$patch({ products: [], catalogStatus: 'idle', selectedCatalog: null })
    },

    refreshProductCatalog(selectedOnly = false) {
      this.invalidateProductCatalog()
      return this.loadProductCatalog(false, selectedOnly)
    },

    async refreshCanvasAfterStructureRename(floorId: string) {
      const context = canvasSyncContext(this)
      const revision = this.canvasRevision
      const unchanged = () => sameCanvasSyncContext(this, context) && this.workspaceId === floorId
        && !this.canvasCartBusy && this.syncState !== 'saving' && this.syncState !== 'error'
        && this.canvasRevision === revision && this.savedCanvasRevision === revision
      if (!this.apiReady || !unchanged()) return
      const api = useOfficeApi()
      const [canvas, cart] = await Promise.all([
        api.loadCanvas(floorId).catch(() => null),
        api.loadCart(floorId).catch(() => null),
      ])
      if (!canvas || !unchanged() || canvas.revision <= revision) return
      this.files = singleDrawing(canvas.files, this.floorPlan?.sourceName)
      this.canvasMode = canvas.mode
      this.designZoneId = canvas.designZoneId
      this.blank = canvas.blank
      this.applyRoomScheme({ canvas: { ...canvas, projectId: floorId }, cart: cart ?? this.cart, scheme: null }, floorId)
    },

    async activateFloor(workspaceId: string) {
      if (this.workspaceId === workspaceId && this.initialized) return
      await canvasCartOperations.get(this)?.catch(() => undefined)
      const previous = canvasSyncContext(this)
      cancelScheduledPersist()
      this.saveLocal()
      if (canWriteCanvas(this, previous)) {
        try {
          await enqueueFloorSync(floorSyncKey(previous.workspaceId, previous.storageScope), async () => {
            if (!canWriteCanvas(this, previous)) return
            if (!this.canvasCartBusy) {
              await useOfficeApi().saveCanvas(canvasSavePayload(this), previous.workspaceId)
            }
          })
        } catch { /* The floor-scoped local draft remains available when the remote save is unavailable. */ }
      }
      if (previous.storageScope !== useAuth().storageScope.value || this.workspaceId !== previous.workspaceId) return
      catalogRequests.delete(this)
      this.$patch({ ...defaultState(), workspaceId })
      await this.init()
    },

    saveLocal() {
      if (typeof window === 'undefined' || !this.workspaceId || !canEditFloor(this.workspaceId)) return
      const { furniturePlacement, furnitureClipboard, furnitureStyleClipboard, roomLayoutClipboard, pendingRoomLayoutPaste, channelClipboard, channelPlacement, obstacleClipboard, obstaclePlacement, syncState, syncError, canvasCartBusy, annotationLockedZoneId, lastManualFurnitureEdit, reviewFocusZoneId, pendingAutoConfirmAll, pendingAutoConfirmZoneIds, redoStack, products, catalogStatus, selectedCatalog, ...persisted } = this.$state
      const trace = this.files[0]?.trace
      const payload = { ...persisted, floorPlan: trace?.id === this.floorPlan?.analysisId ? null : this.floorPlan, undoStack: [] }
      try {
        localStorage.setItem(storageKey(this.workspaceId), JSON.stringify(payload))
      } catch (error) {
        // A full or unavailable local cache must not prevent remote saves or switching floors.
        console.warn('无法更新本地画布缓存', error)
      }
    },

    async flushSchemeCanvas(floorId: string) {
      const context = canvasSyncContext(this)
      await cartMutationQueue.catch(() => undefined)
      if (floorId !== context.workspaceId || !canWriteCanvas(this, context)) throw new Error('当前楼层画布不可保存')
      return await enqueueFloorSync(floorSyncKey(floorId, context.storageScope), async () => {
        if (!canWriteCanvas(this, context)) throw new Error('当前楼层画布不可保存')
        syncDrawingAnalysisId(this.files, this.floorPlan, this.zones)
        const payload = canvasSavePayload(this)
        const saved = await useOfficeApi().saveCanvas(payload, floorId)
        if (!saved || !canWriteCanvas(this, context) || this.canvasRevision !== payload.revision) {
          throw new Error('当前画布已变化，请重试')
        }
        this.savedCanvasRevision = saved.revision ?? payload.revision
        this.saveLocal()
        return { revision: payload.revision, schemeToken: context.schemeToken }
      })
    },

    async saveCustomerComment(floorId: string, zoneId: string, customerComment: CustomerComment | null) {
      const context = canvasSyncContext(this)
      await cartMutationQueue.catch(() => undefined)
      if (floorId !== context.workspaceId || !canWriteCanvas(this, context)) throw new Error('当前楼层画布不可保存')
      return await enqueueFloorSync(floorSyncKey(floorId, context.storageScope), async () => {
        if (!canWriteCanvas(this, context)) throw new Error('当前楼层画布不可保存')
        const currentZone = this.zones.find(zone => zone.id === zoneId)
        if (!currentZone) throw new Error('当前空间不存在')
        const api = useOfficeApi()
        const localRevision = this.canvasRevision
        const hasCanvasDraft = this.syncState !== 'saved'
        let baseCanvasRevision = localRevision
        if (hasCanvasDraft) {
          // 本地几何草稿可能领先服务端。用已保存空间的批注与版本发起修改，保留两边的几何。
          const remote = await api.loadCanvas(floorId)
          if (!canWriteCanvas(this, context) || (remote && remote.schemeToken !== context.schemeToken)) {
            throw new Error('当前画布已变化，请刷新后重试')
          }
          if (!this.zones.some(zone => zone.id === zoneId)) throw new Error('当前空间不存在')
          const remoteZone = remote?.objects.find((object): object is ZoneObject => object.kind === 'zone' && object.id === zoneId)
          if (!remote || !remoteZone) throw new Error('当前空间尚未同步，请先保存画布')
          if (JSON.stringify(normalizeCustomerComment(currentZone.customerComment))
            !== JSON.stringify(normalizeCustomerComment(remoteZone.customerComment))) {
            throw new Error('客户批注已变化，请刷新后重试')
          }
          baseCanvasRevision = remote.revision
        }
        const saved = await api.saveCustomerComment(floorId, zoneId, {
          baseCanvasRevision, schemeToken: context.schemeToken, customerComment,
        })
        const savedZone = saved?.objects?.find((object): object is ZoneObject => object.kind === 'zone' && object.id === zoneId)
        if (!canWriteCanvas(this, context) || !savedZone || saved.projectId !== floorId
          || (saved.schemeToken ?? null) !== context.schemeToken
          || (saved.revision !== baseCanvasRevision && saved.revision !== baseCanvasRevision + 1)) {
          throw new Error('当前画布已变化，请刷新后重试')
        }
        this.savedCanvasRevision = saved.revision
        const hasCanvasEdits = hasCanvasDraft || this.canvasRevision !== localRevision || this.syncState !== 'saved'
        const zone = this.zones.find(item => item.id === zoneId)
        if (zone && saved.revision > baseCanvasRevision) {
          this.snapshotUndo()
          if (savedZone.customerComment) zone.customerComment = savedZone.customerComment
          else delete zone.customerComment
        }
        if (hasCanvasEdits) {
          this.canvasRevision = Math.max(this.canvasRevision, saved.revision + 1)
        } else {
          this.canvasRevision = saved.revision
          this.mergeServerReviewConfirmations(saved.objects)
          this.syncState = 'saved'
          this.syncError = null
        }
        this.saveLocal()
        return saved.revision
      })
    },

    applyRoomScheme(result: RoomSchemeResult, floorId: string) {
      if (this.workspaceId !== floorId || result.canvas.projectId !== floorId) return
      if (this.designZoneId && result.scheme?.activeSlot) this.roomSchemeSlots[this.designZoneId] = result.scheme.activeSlot
      this.objects = result.canvas.objects
      this.cart = result.cart
      this.canvasRevision = result.canvas.revision
      this.savedCanvasRevision = result.canvas.revision
      this.schemeToken = result.canvas.schemeToken
      this.undoStack = []
      this.redoStack = []
      this.furniturePlacement = null
      this.furnitureClipboard = null
      this.roomLayoutClipboard = null
      this.pendingRoomLayoutPaste = null
      this.channelClipboard = null
      this.channelPlacement = null
      this.pendingAutoConfirmAll = false
      this.pendingAutoConfirmZoneIds = []
      this.syncState = 'saved'
      this.syncError = null
      const changedLayoutZones = migrateLegacyCanvasObjects(this.objects)
      if (changedLayoutZones.length) {
        this.canvasRevision++
        invalidateMigratedZoneLayouts(this.objects, changedLayoutZones)
        this.schedulePersist()
      } else this.saveLocal()
    },

    schedulePersist() {
      if (!canEditFloor(this.workspaceId)) return
      syncDrawingAnalysisId(this.files, this.floorPlan, this.zones)
      this.saveLocal()
      this.syncState = this.apiReady ? 'saving' : 'saved'
      this.syncError = null
      cancelScheduledPersist()
      const context = canvasSyncContext(this)
      persistTimer = setTimeout(() => {
        persistTimer = null
        void this.flushPersistToApi(context)
      }, 800)
    },

    async waitForFloorSync(floorId = this.workspaceId) {
      await floorSyncQueues.get(floorSyncKey(floorId, useAuth().storageScope.value))
    },

    async flushPersistToApi(context: CanvasSyncContext): Promise<boolean> {
      if (!canWriteCanvas(this, context) || this.canvasCartBusy) return false
      return await enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), async () => {
        if (!canWriteCanvas(this, context) || this.canvasCartBusy) return false
        const payload = canvasSavePayload(this)
        try {
          const saved = await useOfficeApi().saveCanvas(payload, context.workspaceId)
          if (!canWriteCanvas(this, context)) return false
          if (saved) this.savedCanvasRevision = saved.revision ?? payload.revision
          if (this.canvasRevision !== payload.revision) return false
          if (saved?.objects) this.mergeServerReviewConfirmations(saved.objects)
          if (saved) this.saveLocal()
          // 普通编辑可以在等待旧版复核回执期间继续；只更新与送审版本匹配的状态。
          const syncedRevision = await this.autoConfirmReviewedSpaces(context, payload.revision)
          if (canWriteCanvas(this, context) && this.canvasRevision === syncedRevision) {
            this.syncState = 'saved'
            this.syncError = null
          }
          return true
        } catch (e) {
          if (!canWriteCanvas(this, context) || this.canvasRevision !== payload.revision) return false
          this.syncState = 'error'
          this.syncError = e instanceof Error ? e.message : '远端保存失败'
          console.warn('同步到后端失败', e)
          return false
        }
      })
    },

    /** 开始识别前确认上传和此前的画布修改已保存。 */
    async flushPendingCanvasSave(): Promise<boolean> {
      const context = canvasSyncContext(this)
      if (!canWriteCanvas(this, context)) return false
      if (persistTimer) {
        cancelScheduledPersist()
        return await this.flushPersistToApi(context)
      }
      await this.waitForFloorSync(context.workspaceId)
      return canWriteCanvas(this, context) && !persistTimer && this.syncState !== 'error'
    },

    snapshotUndo(traceDrawingId?: string) {
      pushCanvasHistory(this.undoStack, this, traceDrawingId)
      this.redoStack = []
    },

    objectUpdate(fn: () => void) {
      if (!canEditFloor(this.workspaceId) || this.canvasCartBusy) return
      this.snapshotUndo()
      fn()
      this.canvasRevision++
      this.schedulePersist()
    },

    reset() {
      this.$patch(defaultState())
      this.saveLocal()
    },

    /** 删除楼层时清理该楼层（workspaceId 即楼层 ID）的本地画布草稿。 */
    removeDraft(workspaceId: string) {
      if (typeof window === 'undefined') return
      localStorage.removeItem(storageKey(workspaceId))
    },

    setBlank() {
      this.snapshotUndo()
      this.blank = true
      this.objects = []
      this.canvasRevision++
      this.schedulePersist()
    },

    removeFile(name: string) {
      this.files = this.files.filter((f) => f.name !== name)
      this.schedulePersist()
    },

    addObject(o: OfficeObject) {
      if (o.kind === 'furniture' && this.zoneLockedProblem(o.zoneId, '添加家具')) return false
      this.objectUpdate(() => this.objects.push(o))
      return true
    },

    /** 空间总览手动画区。空白画布（无图纸）或已校准底图直接按毫米建空间；未校准底图上以源单位记录，随两点校准统一换算。 */
    addDrawnZone(polygon: Array<[number, number]>, asMm: boolean, target?: { structureSpaceId: string, name: string, category?: Pick<ZoneObject, 'displayCategory' | 'displayCategoryColor' | 'displayCategoryGeneration'> }) {
      const bounds = polygonBoundsMm(polygon)
      if (!bounds || ringProblem(polygon)) return null
      const count = this.zones.length
      const tone = (['blue', 'green', 'pink', 'yellow', 'purple'] as const)[count % 5]
      const basis = resolveReviewDrawingBasis(this.files[0], this.floorPlan)
      const inheritedScale = asMm ? basis.mmPerSourceUnit : 1
      const calibrationDrawingId = currentCalibrationDrawingId(this.files[0], this.floorPlan)
      const zone: ZoneObject = {
        id: uid('zone'), kind: 'zone',
        x: bounds.minX, y: bounds.minY, w: bounds.maxX - bounds.minX, h: bounds.maxY - bounds.minY,
        name: target?.name ?? `手动空间 ${count + 1}`, structureSpaceId: target?.structureSpaceId, zoneType: 'OPEN_OFFICE', displayCategory: DEFAULT_FUNCTIONAL_ZONE, ...target?.category, seats: 0, note: '', tone,
        polygon, sourcePolygon: polygon.map(([x, y]) => [x / inheritedScale, y / inheritedScale] as [number, number]),
        reviewUnit: asMm ? 'mm' : 'source', mmPerSourceUnit: inheritedScale,
        calibrationDrawingId,
        pixelToMeter: asMm ? 0.001 : undefined,
        actualWidthMm: asMm ? bounds.maxX - bounds.minX : undefined,
        actualDepthMm: asMm ? bounds.maxY - bounds.minY : undefined,
        source: 'user_annotation', geometrySource: 'manual_geometry', evidenceKind: 'MANUAL',
        sourceYAxis: this.floorPlan?.traceSourceYAxis ?? this.zones[0]?.sourceYAxis ?? 'down', confirmed: false,
      }
      this.addObject(zone)
      if (asMm) this.queueAutoConfirmZones([zone.id])
      return zone
    },

    overlappingZoneIdsFor(zone: ZoneObject): string[] {
      const ring = zoneRing(zone)
      if (!ring.length) return []
      return this.zones.filter(other => other.id !== zone.id && ringsOverlap(ring, zoneRing(other))).map(other => other.id)
    },

    queueAutoConfirmZones(zoneIds: string[]) {
      if (this.canvasMode !== 'overview') return
      const next = new Set(this.pendingAutoConfirmZoneIds)
      for (const id of zoneIds) {
        if (id) next.add(id)
      }
      this.pendingAutoConfirmZoneIds = [...next]
    },

    updateObject(id: string, patch: Partial<OfficeObject>) {
      if (!canEditFloor(this.workspaceId) || this.canvasCartBusy) return
      const target = this.objects.find(object => object.id === id)
      if (!target) return
      const lockOnlyPatch = (target.kind === 'zone' || target.kind === 'furniture') && Object.keys(patch).length === 1 && 'locked' in patch
      if (!lockOnlyPatch && target.kind === 'zone' && this.zoneLockedProblem(target.id)) return
      if (!lockOnlyPatch && target.kind === 'furniture' && target.locked) return
      if (target.kind === 'furniture' && this.zoneLockedProblem(target.zoneId)) return
      const queuedIds = this.canvasMode === 'overview' && target.kind === 'zone' && zonePatchHits(target, patch, ZONE_GEOMETRY_KEYS)
        ? [id, ...this.overlappingZoneIdsFor(target)] : []
      this.objectUpdate(() => patchCanvasObject(this, target, patch))
      if (queuedIds.length) this.queueAutoConfirmZones(queuedIds)
    },

    /** 服务端保存名称后才更新画布和撤销记录。 */
    async renameZones(items: Array<{ zoneId: string; name: string }>) {
      if (!canEditFloor(this.workspaceId) || this.canvasCartBusy) return { renamed: 0, skippedLocked: 0, problem: null }
      const { updates, skippedLocked, problem } = planZoneRenames(this.objects, items)
      if (problem || !updates.size) return { renamed: 0, skippedLocked, problem }

      const priorContext = canvasSyncContext(this)
      const hadPendingSave = !!persistTimer
      const reviewAll = this.pendingAutoConfirmAll
      const reviewIds = [...this.pendingAutoConfirmZoneIds]
      const committed = await this.commitCanvasCart(() => {
        const snapshot = canvasHistorySnapshot(this)
        const objects = snapshot.objects.map(object => {
          const name = updates.get(object.id)
          return object.kind === 'zone' && name ? { ...object, name } : object
        })
        return {
          target: { ...snapshot, objects, spaceTemplateDirty: true },
          recordHistory: () => {
            pushHistorySnapshot(this.undoStack, { ...snapshot, atomicCart: true })
            this.redoStack = []
          },
        }
      })
      if (!committed && hadPendingSave && sameCanvasSyncContext(this, priorContext)) this.schedulePersist()
      if (committed && (reviewAll || reviewIds.length)) {
        this.pendingAutoConfirmAll = reviewAll
        this.queueAutoConfirmZones(reviewIds)
        const context = canvasSyncContext(this)
        const revision = this.canvasRevision
        void enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), () => this.autoConfirmReviewedSpaces(context, revision))
      }
      return { renamed: committed ? updates.size : 0, skippedLocked: committed ? skippedLocked : 0, problem: null }
    },

    deleteObject(id: string) {
      if (!canEditFloor(this.workspaceId)) return false
      const target = this.objects.find(object => object.id === id)
      if (!target) return false
      if (target.kind === 'zone' && this.zoneLockedProblem(target.id, '删除')) return false
      if (target.kind === 'furniture') return this.deleteFurnitureGroup([target.id], target.zoneId)
      this.objectUpdate(() => {
        this.objects = this.objects.filter(object => object.id !== id)
      })
      return true
    },

    deleteZone(id: string) {
      return this.deleteZones([id])
    },

    /** 批量删除与清单变更共用一次持久化提交和一条历史记录。 */
    async deleteZones(ids: string[]) {
      if (!canEditFloor(this.workspaceId) || this.canvasCartBusy) return false
      const deletedIds = new Set(ids)
      const targets = this.zones.filter(zone => deletedIds.has(zone.id))
      if (!targets.length) return false
      if (targets.some(zone => zone.locked)) {
        useNotify().notify({ type: 'warning', scopeId: 'space-review', message: '已锁定，请先解锁后再删除空间' })
        return false
      }
      const reviewAll = this.pendingAutoConfirmAll
      const reviewIds = [...this.pendingAutoConfirmZoneIds, ...targets.flatMap(zone => this.overlappingZoneIdsFor(zone))]
        .filter(id => !deletedIds.has(id))
      const deleted = await this.commitCanvasCart(() => {
        const snapshot = canvasHistorySnapshot(this)
        const plan = planZoneDeletion(snapshot.objects, snapshot.cart, deletedIds, createUuid)
        const target = { ...snapshot, ...plan.next, spaceTemplate: null, spaceTemplateDirty: true,
          blank: !plan.next.objects.some(item => item.kind === 'zone') }
        return { target, recordHistory: () => {
          pushHistorySnapshot(this.undoStack, { ...snapshot, ...plan.undo, atomicCart: true })
          this.redoStack = []
        } }
      })
      if (deleted && this.canvasMode === 'overview' && (reviewAll || reviewIds.length)) {
        this.pendingAutoConfirmAll = reviewAll
        this.queueAutoConfirmZones(reviewIds)
        const context = canvasSyncContext(this)
        const revision = this.canvasRevision
        void enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), () => this.autoConfirmReviewedSpaces(context, revision))
      }
      return deleted
    },

    floorDrawingRemovalSnapshot() {
      return {
        workspaceId: this.workspaceId,
        storageScope: useAuth().storageScope.value,
        drawing: cloneProjectFiles(this.files)[0] ?? null,
        zoneIds: this.zones.map(zone => zone.id).sort(),
        fingerprint: canvasSnapshotFingerprint(this),
      }
    },

    /** 总览删除已确认的楼层平面图与空间，提交一次画布与选品原子事务。 */
    async clearFloorDrawingAndSpaces(expected: { workspaceId: string; storageScope: string; drawing: ProjectFile | null; zoneIds: string[]; fingerprint: string }): Promise<{ ok: true } | { ok: false; error: string }> {
      if (!canEditFloor(this.workspaceId)) return { ok: false, error: '当前为只读查看模式，无法删除楼层平面图' }
      const context = canvasSyncContext(this)
      const floorId = context.workspaceId
      if (floorId !== expected.workspaceId || context.storageScope !== expected.storageScope) {
        return { ok: false, error: '当前楼层或登录账号已变化，请重试' }
      }
      if (!floorId || !canWriteCanvas(this, context)) return { ok: false, error: '当前无法连接画布服务，请连接后重试' }
      if (this.canvasCartBusy) return { ok: false, error: '画布正在保存，请稍后重试' }
      const localMatches = () => expected.fingerprint === canvasSnapshotFingerprint(this)
      if (!localMatches()) return { ok: false, error: '当前图纸或空间已变化，请重新打开确认窗口核对' }
      await this.waitForFloorSync(floorId)
      if (!sameCanvasSyncContext(this, context) || this.canvasCartBusy) return { ok: false, error: '当前楼层已变化，请重试' }
      if (persistTimer) {
        if (!await this.flushPersistToApi(context) || !sameCanvasSyncContext(this, context)) {
          return { ok: false, error: '当前画布尚未保存成功，请稍后重试' }
        }
        await this.waitForFloorSync(floorId)
      }
      if (this.canvasRevision > this.savedCanvasRevision) {
        return { ok: false, error: '当前画布尚有未保存修改，请稍后重试' }
      }

      const api = useOfficeApi()
      let loaded: [Awaited<ReturnType<typeof api.loadCanvas>>, CartItem[]] | null = null
      try {
        loaded = await Promise.all([api.loadCanvas(floorId), api.loadCart(floorId)])
      } catch (error) {
        return { ok: false, error: error instanceof Error && error.message ? error.message : '读取最新画布失败，请稍后重试' }
      }
      const remote = loaded[0]
      const remoteCart = loaded[1]
      if (!sameCanvasSyncContext(this, context)) return { ok: false, error: '当前楼层或登录账号已变化，请重试' }
      const remoteDrawing = remote?.files[0]
      const drawingMatches = !!remoteDrawing && !!expected.drawing
        && canvasSnapshotFingerprint({ objects: [], cart: [], files: [remoteDrawing] })
          === canvasSnapshotFingerprint({ objects: [], cart: [], files: [expected.drawing] })
      if (!remote || !remoteDrawing || !drawingMatches) {
        return { ok: false, error: '当前图纸已变更或已被删除，请刷新后核对' }
      }
      if (remote.objects.some(object => object.kind === 'zone' && object.locked)) {
        return { ok: false, error: '存在已锁定空间，请先解锁后再删除平面图' }
      }
      const currentZones = remote.objects.filter(object => object.kind === 'zone').map(object => object.id).sort()
      if (!localMatches() || remote.revision !== this.savedCanvasRevision || remote.schemeToken !== this.schemeToken
        || currentZones.length !== expected.zoneIds.length || currentZones.some((id, index) => id !== expected.zoneIds[index])) {
        return { ok: false, error: '画布已被其他成员修改，请刷新核对后再删除' }
      }

      const localRevisionAtPrepare = this.canvasRevision
      const allZoneIds = new Set(remote.objects.filter(object => object.kind === 'zone').map(object => object.id))
      const plan = planZoneDeletion(remote.objects, remoteCart, allZoneIds, createUuid)
      const snapshot = canvasHistorySnapshot({
        objects: remote.objects, cart: remoteCart, files: remote.files, blank: remote.blank,
        floorPlan: drawingMatchesPlan(remoteDrawing, this.floorPlan) ? this.floorPlan : null,
        spaceTemplate: this.spaceTemplateCurrent ? this.spaceTemplate : null, spaceTemplateDirty: true,
      })
      let localChanged = false
      let commitError: unknown
      const applied = await this.commitCanvasCart(() => {
        if (this.canvasRevision !== localRevisionAtPrepare || !localMatches()) {
          localChanged = true
          return null
        }
        const next: CanvasHistorySnapshot = {
          ...snapshot,
          files: [],
          objects: plan.next.objects,
          cart: plan.next.cart,
          blank: true,
          floorPlan: null,
          spaceTemplate: null,
          spaceTemplateDirty: true,
        }
        return { target: next, recordHistory: () => {
          pushHistorySnapshot(this.undoStack, { ...snapshot, ...plan.undo, atomicCart: true })
          this.redoStack = []
        } }
      }, {
        forceOverview: true,
        remote: { revision: remote.revision, version: remote.canvasVersion, schemeToken: remote.schemeToken, cart: remoteCart },
        onError: error => { commitError = error },
      })
      if (applied) return { ok: true }
      if (localChanged || isCanvasConflictError(commitError)) {
        return { ok: false, error: '画布已被其他成员修改，请刷新核对后再删除' }
      }
      return { ok: false, error: this.syncError || '删除楼层平面图并清空空间失败，请稍后重试' }
    },

    /** 总览和画布共用同一覆盖事务，提交的数据和撤销记录均来自已核对的远端快照。 */
    async replaceFloorWithRecognition(source: FloorPlanAnalysisResponse, task: StoredRecognitionTask,
      isCurrent: () => boolean): Promise<RecognitionCommitResult> {
      const floorId = task.projectId
      const context = canvasSyncContext(this)
      const current = () => isCurrent() && canWriteCanvas(this, context) && this.workspaceId === floorId
        && recognitionTaskMatchesDrawing(task, this.files[0])
      if (!current() || this.canvasCartBusy) return { ok: false, error: '当前楼层或图纸已变化，请重新核对' }
      if (source.analysisId !== task.analysisId || (source.projectId && source.projectId !== floorId)) {
        return { ok: false, error: '识别结果与当前楼层图纸任务不一致，请重新识别' }
      }
      if (recognitionRunning(source) || source.status === 'failed' || !source.rooms?.length) {
        return { ok: false, error: '当前图纸未识别出可用空间，请重新识别' }
      }
      await this.waitForFloorSync(floorId)
      if (!current() || persistTimer || this.canvasRevision > this.savedCanvasRevision) {
        return { ok: false, error: '当前画布尚未保存成功，请返回项目总览核对后重试' }
      }
      const localRevision = this.canvasRevision
      const localBaseline = canvasSnapshotFingerprint(this)
      const localChanged = () => this.canvasRevision !== localRevision || canvasSnapshotFingerprint(this) !== localBaseline
      const projectId = useWorkspaceStore().currentProjectId
      const replaceStructure = task.overwriteZones === true || task.requiresConfirmation === true
      const api = useOfficeApi()
      const remoteState = (readStructure: boolean) => Promise.all([
        api.loadCanvas(floorId), api.loadCart(floorId),
        readStructure ? useWorkspaceApi().getSpaceStructure(projectId) : Promise.resolve(null),
      ])
      const [remote, cart, structure] = await remoteState(replaceStructure)
      if (!current()) return { ok: false, error: '当前楼层或图纸已变化，请重新核对' }
      if (!remote || !recognitionTaskMatchesDrawing(task, remote.files[0])) {
        return { ok: false, error: '服务端图纸已变更或尚未保存，请核对当前图纸后重试' }
      }
      if (!remote.canvasVersion) return { ok: false, error: '无法核对服务端画布版本，请稍后重试' }
      if (replaceStructure && !Number.isInteger(structure?.revision)) {
        return { ok: false, error: '无法核对服务端空间结构版本，请稍后重试' }
      }

      const conflict = (canvas: typeof remote, currentCart: CartItem[], tree: SpaceStructure | null): RecognitionCommitResult => {
        const floor = tree?.floors.find(item => item.floorId === floorId)
        const pending = floor
          ? [...floor.ungroupedSpaces, ...floor.zones.flatMap(zone => zone.spaces)].filter(space => !space.canvasZoneId) : []
        return {
          ok: false, conflict: true, remoteBaseline: canvasSnapshotFingerprint({ ...canvas, cart: currentCart }),
          expectedStructureRevision: tree?.revision,
          confirmationRooms: [
            ...canvas.objects.flatMap(object => object.kind === 'zone' ? [{ name: object.name, locked: !!object.locked }] : []),
            ...pending.map(space => ({ name: space.name + '（待画）', locked: false })),
          ],
          error: replaceStructure && tree?.revision !== task.expectedStructureRevision
            ? '空间结构已更新，请核对本楼层空间后重新确认是否覆盖'
            : '画布已被其他成员修改，请核对最新画布后重新确认是否覆盖',
        }
      }
      const baseline = canvasSnapshotFingerprint({ ...remote, cart })
      if (baseline !== task.overwriteBaseline || localChanged()
        || (replaceStructure && structure?.revision !== task.expectedStructureRevision)) {
        const tree = structure ?? await useWorkspaceApi().getSpaceStructure(projectId).catch(() => null)
        return conflict(remote, cart, tree)
      }
      if (remote.objects.some(object => object.kind === 'zone' && object.locked)) {
        return { ok: false, error: '存在已锁定空间，请先解锁后再清空' }
      }

      const drawing = remote.files[0]!
      // 旧任务的 previousFiles 只用于没有持久化换图快照的存量记录。
      const legacyDrawing = task.previousFiles?.[0]
      const previousDrawing = drawing.previousDesignDrawing
        ?? (legacyDrawing && this.floorPlan && drawingMatchesPlan(legacyDrawing, this.floorPlan) ? legacyDrawing : undefined)
        ?? drawing
      const { previousDesignDrawing: _previous, ...nextDrawing } = drawing
      const historyDrawing = previousDrawing.analysisId === task.analysisId && previousDrawing.appliedAnalysisId !== task.analysisId
        ? { ...previousDrawing, analysisId: task.previousAnalysisId ?? previousDrawing.appliedAnalysisId,
            analysisPageNumber: task.previousAnalysisPageNumber }
        : previousDrawing
      const capturedPlan = tracePlanForFile(historyDrawing)
        ?? (drawingMatchesPlan(historyDrawing, this.floorPlan) ? this.floorPlan : null)
      const previousFiles = restoreDrawingFiles([historyDrawing], capturedPlan)
      const fetchedPlan = !capturedPlan && historyDrawing.analysisId
        ? await useFloorPlanApi().getFloorPlan(historyDrawing.analysisId).catch(() => null) : null
      const previousPlan = capturedPlan ?? (fetchedPlan && fetchedPlan.analysisId === historyDrawing.analysisId
        ? { ...fetchedPlan, sourceDrawingId: historyDrawing.drawingId } : null)
      if (!current() || localChanged()) return conflict(remote, cart, structure)
      const plan = { ...source, sourceDrawingId: drawing.drawingId }
      const snapshot = canvasHistorySnapshot({
        objects: remote.objects, cart, files: previousFiles, blank: remote.blank,
        floorPlan: previousPlan?.projectId && previousPlan.projectId !== floorId ? null : previousPlan,
        spaceTemplate: this.spaceTemplateCurrent ? this.spaceTemplate : null, spaceTemplateDirty: true,
      })
      const previousZones = remote.objects.filter((object): object is ZoneObject => object.kind === 'zone')
      const existingZoneIds = new Set(previousZones.map(zone => zone.id))
      const newZones = preserveManualFunctionalZones(
        recognizedZones(plan, plan.inputMode === 'manual' ? undefined : currentCalibrationDrawingId(drawing, plan)),
        previousZones, plan, snapshot.floorPlan,
      )
      let commitError: unknown
      let changedLocally = false
      const applied = await this.commitCanvasCart(() => {
        if (!current() || localChanged()) {
          changedLocally = true
          return null
        }
        const target: CanvasHistorySnapshot = {
          ...snapshot,
          files: [{ ...nextDrawing, trace: undefined, reviewCalibration: undefined,
            analysisId: plan.analysisId, appliedAnalysisId: plan.analysisId, analysisPageNumber: task.pageNumber }],
          traceDrawingId: undefined,
          trace: undefined,
          objects: [...remote.objects.filter(object => object.kind !== 'zone'
            && (!('zoneId' in object) || !object.zoneId || !existingZoneIds.has(object.zoneId))), ...newZones],
          blank: false,
          floorPlan: plan,
          spaceTemplate: null,
          cart: cart.filter(row => !row.zoneId || !existingZoneIds.has(row.zoneId)),
        }
        return { target, recordHistory: (change?: CanvasStructureChange) => {
          pushHistorySnapshot(this.undoStack, { ...snapshot, atomicCart: true,
            ...(change ? { restoreStructure: { expectedSpaces: change.currentSpaces, spaces: change.previousSpaces } } : {}),
          })
          this.redoStack = []
        } }
      }, {
        forceOverview: true,
        expectedStructureRevision: replaceStructure ? structure?.revision : undefined,
        remote: { revision: remote.revision, version: remote.canvasVersion, schemeToken: remote.schemeToken, cart },
        onError: error => { commitError = error },
      })
      if (!applied) {
        if (changedLocally) return conflict(remote, cart, structure)
        if (isCanvasConflictError(commitError)) {
          const fresh = await remoteState(true).catch(() => null)
          if (fresh?.[0] && current()) return conflict(fresh[0], fresh[1], fresh[2])
          return { ok: false, conflict: true, error: '画布或空间结构已更新，请核对后重新确认是否覆盖' }
        }
        return { ok: false, error: this.syncError || '清空空间并应用识别结果失败，请稍后重试' }
      }
      this.floorPlanError = null
      this.activeZoneId = null
      await Promise.all(previousFiles.map(file => restoreBackedUpFloorFile(file.name, context.storageScope, floorId, file.drawingId)))
      return { ok: true }
    },

    async commitCanvasCart(prepare: () => { target: CanvasHistorySnapshot; recordHistory: (change?: CanvasStructureChange) => void } | null,
      options: {
        forceOverview?: boolean
        expectedStructureRevision?: number
        remote?: { revision: number; version: string; schemeToken: string | null; cart: CartItem[] }
        onError?: (error: unknown) => void
      } = {}) {
      const context = canvasSyncContext(this)
      if (this.canvasCartBusy || !canEditFloor(context.workspaceId)) return false
      if (!canWriteCanvas(this, context)) {
        this.syncError = '当前无法连接画布服务，请连接后重试'
        useNotify().notify({ type: 'error', scopeId: 'canvas-cart', message: this.syncError })
        return false
      }
      const notify = useNotify()
      notify.dismissScope('canvas-cart')
      this.canvasCartBusy = true
      this.syncError = null
      cancelScheduledPersist()
      const operation = enqueueCartMutation(() => enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), async () => {
        if (!canWriteCanvas(this, context)) return false
        const prepared = prepare()
        if (!prepared) return false
        const { target, recordHistory } = prepared
        const expectedCanvasRevision = options.remote?.revision ?? this.savedCanvasRevision
        const revision = Math.max(this.canvasRevision, this.savedCanvasRevision, expectedCanvasRevision) + 1
        const retainRoom = !options.forceOverview && this.canvasMode === 'design' && target.objects.some(item => item.kind === 'zone'
          && item.id === this.designZoneId && !zoneLayoutProblem(item))
        const baseFiles = Array.isArray(target.files) ? cloneProjectFiles(target.files) : cloneProjectFiles(this.files)
        const drawing = baseFiles[0]
        const files = drawing && target.traceDrawingId && drawing.drawingId === target.traceDrawingId
          ? [{ ...drawing, trace: target.trace }, ...baseFiles.slice(1)] : baseFiles
        const mode = retainRoom ? 'design' : 'overview'
        const designZoneId = retainRoom ? this.designZoneId : null
        syncDrawingAnalysisId(files, target.floorPlan || tracePlanForFile(files[0]), target.objects.filter(item => item.kind === 'zone'))
        const result = await useOfficeApi().saveCanvasAndCart(context.workspaceId, {
          objects: target.objects, files, blank: target.blank, mode, designZoneId,
          ...(options.expectedStructureRevision !== undefined
            ? { replaceStructureSpaces: true, expectedStructureRevision: options.expectedStructureRevision } : {}),
          ...(target.restoreStructure ? { restoreStructure: target.restoreStructure } : {}),
          revision, expectedCanvasRevision,
          expectedCanvasVersion: options.remote?.version,
          schemeToken: options.remote ? options.remote.schemeToken : context.schemeToken,
        }, options.remote?.cart ?? this.cart, target.cart)
        if (!sameCanvasSyncContext(this, context)) return false
        if (result.canvas.projectId !== context.workspaceId || result.canvas.revision !== revision || !result.canvas.schemeToken) {
          throw new Error('无法确认提交结果，请刷新画布后重试')
        }
        const comboIds = new Map(target.cart.flatMap(row => row.comboId ? [[row.id, row.comboId] as const] : []))
        const committedCart = result.cart.map(row => {
          const comboId = comboIds.get(row.id)
          return comboId ? { ...row, comboId } : row
        })
        recordHistory(result.structureChange)
        this.applyCanvasHistory({ ...target, objects: result.canvas.objects, cart: committedCart })
        this.files = result.canvas.files
        this.canvasMode = result.canvas.mode
        this.designZoneId = result.canvas.designZoneId
        this.canvasRevision = revision
        this.savedCanvasRevision = revision
        this.schemeToken = result.canvas.schemeToken
        this.syncState = 'saved'
        this.saveLocal()
        return true
      }))
      canvasCartOperations.set(this, operation)
      try {
        return await operation
      } catch (error) {
        options.onError?.(error)
        if (sameCanvasSyncContext(this, context)) {
          this.syncState = 'error'
          this.syncError = error instanceof Error ? error.message : '画布和选品保存失败，请重试'
          notify.notify({ type: 'error', scopeId: 'canvas-cart', message: this.syncError })
        }
        return false
      } finally {
        if (canvasCartOperations.get(this) === operation) {
          canvasCartOperations.delete(this)
          this.canvasCartBusy = false
        }
      }
    },

    /** 几何和清空计划只在事务草稿上计算，成功后才应用画布、清单与撤销历史。 */
    async commitReviewGeometry(mutate: (canvas: GeometryCanvas) => void, { clearIds = [], reviewIds = [], reviewAll = false }: ReviewGeometryEdit = {}): Promise<string | null> {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '画布正在保存，请稍后重试'
      if (!clearIds.length) {
        this.objectUpdate(() => mutate(this))
        if (reviewAll) this.pendingAutoConfirmAll = true
        this.queueAutoConfirmZones(reviewIds)
        return null
      }

      const ids = new Set(clearIds)
      const pendingReviewAll = this.pendingAutoConfirmAll || reviewAll
      const pendingReviewIds = [...this.pendingAutoConfirmZoneIds, ...reviewIds]
      let editedZoneId: string | undefined
      const workspaceId = this.workspaceId
      const committed = await this.commitCanvasCart(() => {
        const before = canvasHistorySnapshot(this)
        const beforeActiveZoneId = this.activeZoneId
        const draft: GeometryCanvas = {
          objects: JSON.parse(JSON.stringify(before.objects)) as OfficeObject[],
          files: this.files.map(file => ({ ...file })),
          floorPlan: this.floorPlan,
          spaceTemplate: this.spaceTemplate,
          spaceTemplateDirty: this.spaceTemplateDirty,
          canvasMode: this.canvasMode,
          designZoneId: this.designZoneId,
          activeZoneId: beforeActiveZoneId,
        }
        mutate(draft)
        const plan = planZoneContentClear(draft.objects, before.cart, ids, createUuid)
        const target = canvasHistorySnapshot({ ...draft, objects: plan.objects, cart: plan.cart, blank: before.blank })
        editedZoneId = plan.removedFurniture[0]?.zoneId
        return { target, recordHistory: () => {
          if (this.activeZoneId === beforeActiveZoneId) this.activeZoneId = draft.activeZoneId
          pushHistorySnapshot(this.undoStack, { ...before, atomicCart: true })
          this.redoStack = []
        } }
      })
      if (!committed) return this.syncError || '画布和选品保存失败，请重试'
      if (this.workspaceId !== workspaceId) return null

      if (this.furniturePlacement && ids.has(this.furniturePlacement.zoneId)) this.furniturePlacement = null
      if (this.furnitureClipboard && ids.has(this.furnitureClipboard.zoneId)) this.furnitureClipboard = null
      if (this.channelPlacement && ids.has(this.channelPlacement.zoneId)) this.channelPlacement = null
      if (this.channelClipboard && ids.has(this.channelClipboard.zoneId)) this.channelClipboard = null
      if (editedZoneId) this.lastManualFurnitureEdit = { zoneId: editedZoneId, at: Date.now() }
      if (this.canvasMode === 'overview' && (pendingReviewAll || pendingReviewIds.length)) {
        this.pendingAutoConfirmAll = pendingReviewAll
        this.queueAutoConfirmZones(pendingReviewIds)
        const context = canvasSyncContext(this)
        const revision = this.canvasRevision
        void enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), () => this.autoConfirmReviewedSpaces(context, revision))
      }
      return null
    },

    /** 合并轮廓并将保留对象改挂主空间。需要清空时，两个来源空间在同一次事务处理。 */
    async mergeZones(keepId: string, dropId: string, clearIds: string[] = []) {
      const keep = this.zones.find(zone => zone.id === keepId)
      const drop = this.zones.find(zone => zone.id === dropId)
      if (!keep || !drop || keepId === dropId) return '请选择两个不同的空间'
      if (this.zoneLockedProblem(keepId, '合并') || this.zoneLockedProblem(dropId, '合并')) return '已锁定，请先解锁后再合并空间'
      if (keep.reviewUnit !== drop.reviewUnit) return '两个空间的单位基准不一致，请先完成尺寸校准'
      const result = unionRings(zoneRing(keep), zoneRing(drop))
      if ('problem' in result) return result.problem
      const ring = result.ring
      const bounds = polygonBoundsMm(ring)
      if (!bounds) return '合并结果无效'
      const overlapIds = [...this.overlappingZoneIdsFor(keep), ...this.overlappingZoneIdsFor(drop)]
      const sharedDrawingId = sharedZoneCalibrationDrawingId([keep, drop], this.files[0], this.floorPlan)
      return this.commitReviewGeometry(canvas => {
        const keep = canvas.objects.find((object): object is ZoneObject => object.kind === 'zone' && object.id === keepId)!
        keep.polygon = ring
        keep.x = bounds.minX
        keep.y = bounds.minY
        keep.w = bounds.maxX - bounds.minX
        keep.h = bounds.maxY - bounds.minY
        keep.actualWidthMm = keep.reviewUnit === 'mm' ? keep.w : undefined
        keep.actualDepthMm = keep.reviewUnit === 'mm' ? keep.h : undefined
        keep.geometrySource = 'manual_geometry'
        if (sharedDrawingId) keep.calibrationDrawingId = sharedDrawingId
        else delete keep.calibrationDrawingId
        keep.confirmed = false
        keep.confirmedAt = undefined
        invalidateSpaceReview(keep)
        keep.obstacles = [...(keep.obstacles || []), ...(drop.obstacles || []).map(obstacle => ({ ...obstacle, spaceId: keep.id }))]
        // 布置区/设施随空间并入（GEOM-016/018）；保留空间已有主区时被并入空间的主区降级，保证同空间最多一个主区。
        const keepHasPrimary = (keep.layoutRegions || []).some(region => region.isPrimary)
        keep.layoutRegions = [...(keep.layoutRegions || []), ...(drop.layoutRegions || []).map(region => ({ ...region, spaceId: keep.id, isPrimary: keepHasPrimary ? false : region.isPrimary }))]
        keep.facilities = [...(keep.facilities || []), ...(drop.facilities || []).map(facility => ({ ...facility, spaceId: keep.id }))]
        canvas.objects.forEach(object => {
          if (object.kind !== 'zone' && object.zoneId === dropId) {
            object.zoneId = keepId
            if (object.kind === 'furniture') object.layoutConfirmed = false
          }
        })
        canvas.objects = canvas.objects.filter(object => !(object.kind === 'zone' && object.id === dropId))
        canvas.spaceTemplate = null
        canvas.spaceTemplateDirty = true
        if (canvas.activeZoneId === dropId) canvas.activeZoneId = keepId
        invalidateCanvasZoneLayout(canvas, keepId)
        canvas.objects.forEach(other => {
          if (other.kind !== 'zone' || other.id === keepId || !ringsOverlap(ring, zoneRing(other))) return
          other.confirmed = false
          other.confirmedAt = undefined
          invalidateCanvasZoneLayout(canvas, other.id)
        })
      }, { clearIds, reviewIds: [keepId, ...overlapIds.filter(id => id !== dropId)] })
    },

    /** 剔除区域：取两空间交集，删除原两个空间，只保留交集生成的新空间，并与选品清单原子保存/撤销。 */
    async subtractZone(firstId: string, secondId: string): Promise<string | null> {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '正在保存画布与选品，请稍候'
      const first = this.zones.find(zone => zone.id === firstId)
      const second = this.zones.find(zone => zone.id === secondId)
      if (!first || !second || firstId === secondId) return '请选择两个不同的空间'
      if (first.locked || second.locked) return '已锁定，请先解锁后再剔除空间'
      if (first.reviewUnit !== second.reviewUnit) return '两个空间的单位基准不一致，请先完成尺寸校准'
      if (!ringsOverlap(zoneRing(first), zoneRing(second))) return '两个空间没有重叠区域，无法取交集'
      const result = intersectRings(zoneRing(first), zoneRing(second))
      if ('problem' in result) return result.problem
      if (!result.rings.length || result.rings.some(ring => !polygonBoundsMm(ring))) return '交集结果无效'
      const overlapIds = [...this.overlappingZoneIdsFor(first), ...this.overlappingZoneIdsFor(second)]
      const deletedIds = new Set([firstId, secondId])
      const usedNames = new Set(this.zones.filter(zone => !deletedIds.has(zone.id)).map(zone => zone.name))
      const baseName = derivedZoneName(first.name, '（交集）')
      const baseZoneCount = this.zones.length
      const sharedDrawingId = sharedZoneCalibrationDrawingId([first, second], this.files[0], this.floorPlan)
      const created = result.rings.map((ring, index) => {
        const name = index === 0 && !usedNames.has(baseName)
          ? (usedNames.add(baseName), baseName)
          : nextDerivedZoneName(baseName, usedNames)
        return buildDerivedZone(first, ring, name, baseZoneCount + index, sharedDrawingId)
      })
      try {
        planZoneDeletion(this.objects, this.cart, deletedIds, createUuid)
      } catch (error) {
        return error instanceof Error ? error.message : '选品清单校验失败，请重试'
      }
      const reviewAll = this.pendingAutoConfirmAll
      const reviewIds = [...this.pendingAutoConfirmZoneIds, ...created.map(zone => zone.id), ...overlapIds]
        .filter(id => !deletedIds.has(id))
      const committed = await this.commitCanvasCart(() => {
        const snapshot = canvasHistorySnapshot(this)
        const plan = planZoneDeletion(snapshot.objects, snapshot.cart, deletedIds, createUuid)
        const nextObjects = [...plan.next.objects, ...created]
        const target = {
          ...snapshot,
          objects: nextObjects,
          cart: plan.next.cart,
          spaceTemplate: null,
          spaceTemplateDirty: true,
          blank: !nextObjects.some(item => item.kind === 'zone'),
        }
        return {
          target,
          recordHistory: () => {
            pushHistorySnapshot(this.undoStack, { ...snapshot, ...plan.undo, atomicCart: true })
            this.redoStack = []
          },
        }
      })
      if (!committed) return this.syncError || '画布和选品保存失败，请重试'
      if (!this.activeZoneId || deletedIds.has(this.activeZoneId)) {
        this.activeZoneId = created[0]?.id || this.zones[0]?.id || null
      }
      this.saveLocal()
      if (this.canvasMode === 'overview' && ((first.reviewUnit === 'mm' && created.length) || reviewAll)) {
        this.pendingAutoConfirmAll = reviewAll
        this.queueAutoConfirmZones(reviewIds)
        const context = canvasSyncContext(this)
        const revision = this.canvasRevision
        void enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), () => this.autoConfirmReviewedSpaces(context, revision))
      }
      return null
    },

    /** 拆分空间：去掉两空间相交部分（A - B 与 B - A）；clearIds 内的来源空间先清空结构内容，再拆分并原子保存/撤销。 */
    async splitZones(firstId: string, secondId: string, clearIds: string[] = []): Promise<string | null> {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '正在保存画布与选品，请稍候'
      const first = this.zones.find(zone => zone.id === firstId)
      const second = this.zones.find(zone => zone.id === secondId)
      if (!first || !second || firstId === secondId) return '请选择两个不同的空间'
      if (first.locked || second.locked) return '已锁定，请先解锁后再拆分空间'
      const geometry = planSplitGeometry(first, second)
      if ('problem' in geometry) return geometry.problem
      const clearSourceIds = clearIds.filter(id => id === firstId || id === secondId)
      const overlapIds = [...this.overlappingZoneIdsFor(first), ...this.overlappingZoneIdsFor(second)]
      const usedNames = new Set(this.zones.map(zone => zone.name))
      const baseZoneCount = this.zones.length

      const clearSet = new Set(clearSourceIds)
      const revision = this.canvasRevision
      const objects = this.objects
      const cart = this.cart
      const sourceDrawingIds = new Map([
        [first.id, zoneCalibrationDrawingId(first, this.files[0], this.floorPlan)],
        [second.id, zoneCalibrationDrawingId(second, this.files[0], this.floorPlan)],
      ])
      const splitTemplate = (zone: ZoneObject): ZoneObject => {
        const base = clearSet.has(zone.id) ? { ...zone, ...clearZoneStructuralPatch(zone) } : { ...zone }
        const drawingId = sourceDrawingIds.get(zone.id)
        if (drawingId) base.calibrationDrawingId = drawingId
        else delete base.calibrationDrawingId
        return base
      }
      const buildPieces = (zone: ZoneObject, rings: Array<Array<[number, number]>>): SplitPiece[] => {
        const validRings = rings.filter(ring => !!polygonBoundsMm(ring))
        if (!validRings.length) return []
        const mainRing = validRings[0]!
        const bounds = polygonBoundsMm(mainRing)!
        const mainZone: ZoneObject = {
          ...zone,
          polygon: mainRing,
          x: bounds.minX,
          y: bounds.minY,
          w: bounds.maxX - bounds.minX,
          h: bounds.maxY - bounds.minY,
          actualWidthMm: zone.reviewUnit === 'mm' ? bounds.maxX - bounds.minX : undefined,
          actualDepthMm: zone.reviewUnit === 'mm' ? bounds.maxY - bounds.minY : undefined,
          geometrySource: 'manual_geometry',
          confirmed: false,
          confirmedAt: undefined,
          reviewConfirmation: zone.reviewConfirmation?.status === 'CONFIRMED'
            ? { ...zone.reviewConfirmation, status: 'STALE' }
            : zone.reviewConfirmation,
        }
        const pieces: SplitPiece[] = [{ zone: mainZone, ring: mainRing }]
        validRings.slice(1).forEach((extraRing, idx) => {
          const derived = buildDerivedZone(zone, extraRing, nextDerivedZoneName(zone.name, usedNames), baseZoneCount + idx)
          pieces.push({ zone: derived, ring: extraRing })
        })
        return pieces
      }

      const sourceSplits = new Map<string, SplitPiece[]>([
        [first.id, buildPieces(splitTemplate(first), geometry.firstRings)],
        [second.id, buildPieces(splitTemplate(second), geometry.secondRings)],
      ])
      // 预览与提交共用同一清空/重分配流程；提交阶段在 commitCanvasCart 内重新计算以匹配服务端快照。
      const planSplit = (objects: OfficeObject[], cart: CartItem[]) => {
        const base = clearSourceIds.length
          ? planZoneContentClear(objects, cart, clearSourceIds, createUuid)
          : { objects, cart }
        return planSplitReassignment(base.objects, base.cart, sourceSplits, createUuid)
      }
      let previewPlan: ReturnType<typeof planSplit>
      try {
        previewPlan = planSplit(this.objects, this.cart)
      } catch (error) {
        return error instanceof Error ? error.message : '清空空间内容失败，请重试'
      }
      if ('problem' in previewPlan) return previewPlan.problem

      const deletedIds = new Set(previewPlan.deletedZoneIds)
      const touchedIds = previewPlan.touchedZoneIds
      const reviewAll = this.pendingAutoConfirmAll
      const reviewIds = [...this.pendingAutoConfirmZoneIds, ...touchedIds, ...overlapIds]
        .filter(id => !deletedIds.has(id))

      const committed = await this.commitCanvasCart(() => {
        if (this.canvasRevision !== revision || this.objects !== objects || this.cart !== cart) {
          throw new Error('画布内容已更新，请重新确认拆分')
        }
        const snapshot = canvasHistorySnapshot(this)
        const plan = planSplit(snapshot.objects, snapshot.cart)
        if ('problem' in plan) throw new Error(plan.problem)
        const undo = clearSet.size ? planZoneCartRestore(snapshot.objects, snapshot.cart, clearSet, createUuid) : {}
        const target = {
          ...snapshot,
          objects: plan.objects,
          cart: plan.cart,
          spaceTemplate: null,
          spaceTemplateDirty: true,
          blank: !plan.objects.some(item => item.kind === 'zone'),
        }
        return {
          target,
          recordHistory: () => {
            pushHistorySnapshot(this.undoStack, { ...snapshot, ...undo, atomicCart: true })
            this.redoStack = []
          },
        }
      })
      if (!committed) return this.syncError || '画布和选品保存失败，请重试'
      if (!this.activeZoneId || deletedIds.has(this.activeZoneId)) {
        this.activeZoneId = touchedIds[0] || this.zones[0]?.id || null
      }
      this.saveLocal()
      if (this.canvasMode === 'overview' && ((first.reviewUnit === 'mm' && touchedIds.length) || reviewAll)) {
        this.pendingAutoConfirmAll = reviewAll
        this.queueAutoConfirmZones(reviewIds)
        const context = canvasSyncContext(this)
        const revision = this.canvasRevision
        void enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), () => this.autoConfirmReviewedSpaces(context, revision))
      }
      return null
    },

    /** 统一校验所有裁剪轮廓，跳过弹窗中选择「撤销」的空间。 */
    async cutColumnsFromZones(columns: Array<Array<[number, number]>>, excludedZoneIds: string[] = [], clearIds: string[] = []): Promise<{ zoneIds: string[] } | { problem: string }> {
      if (!canEditFloor(this.workspaceId)) return { problem: '当前为只读查看模式' }
      const plan = planColumnCutouts(this.zones, columns)
      if ('problem' in plan) return plan
      const excluded = new Set(excludedZoneIds)
      const changes = plan.changes.filter(change => !excluded.has(change.zoneId))
      if (!changes.length) return { zoneIds: [] }
      const targets = changes.map(change => ({
        ...change,
        zone: this.zones.find(zone => zone.id === change.zoneId)!,
        bounds: polygonBoundsMm(change.ring),
      }))
      const units = new Set(targets.map(target => `${target.zone.reviewUnit}:${target.zone.mmPerSourceUnit ?? ''}`))
      if (units.size > 1) return { problem: '涉及空间的单位基准不一致，请先完成两点校准' }
      if (targets.some(target => !target.bounds)) return { problem: '剔除结果无效，整批未应用' }
      const zoneIds = targets.map(target => target.zoneId)
      const affectedIds = new Set(zoneIds)
      const problem = await this.commitReviewGeometry(canvas => {
        for (const { zoneId, ring, bounds } of targets) {
          const zone = canvas.objects.find((object): object is ZoneObject => object.kind === 'zone' && object.id === zoneId)!
          zone.polygon = ring
          zone.x = bounds!.minX
          zone.y = bounds!.minY
          zone.w = bounds!.maxX - bounds!.minX
          zone.h = bounds!.maxY - bounds!.minY
          zone.actualWidthMm = zone.reviewUnit === 'mm' ? zone.w : undefined
          zone.actualDepthMm = zone.reviewUnit === 'mm' ? zone.h : undefined
          zone.geometrySource = 'manual_geometry'
          zone.confirmed = false
          zone.confirmedAt = undefined
          invalidateSpaceReview(zone)
          invalidateCanvasZoneLayout(canvas, zone.id)
        }
        canvas.spaceTemplate = null
        canvas.spaceTemplateDirty = true
      }, { clearIds: clearIds.filter(id => affectedIds.has(id)), reviewIds: zoneIds })
      return problem ? { problem } : { zoneIds }
    },

    deleteFurnitureGroup(ids: string[], zoneId: string) {
      if (!canEditFloor(this.workspaceId)) return false
      if (this.zoneLockedProblem(zoneId, '删除家具')) {
        useNotify().notify({ type: 'warning', scopeId: 'canvas-board', message: '已锁定，请先解锁后再删除家具' })
        return false
      }
      const selected = new Set(ids)
      const items = this.furnitureForZone(zoneId).filter(item => selected.has(item.id))
      if (!items.length || items.length !== selected.size) return false
      const locked = furnitureLockedProblem(items, '删除家具')
      if (locked) {
        useNotify().notify({ type: 'warning', scopeId: 'canvas-board', message: locked })
        return false
      }
      const { nextCart, toDelete, toUpdate } = planCartLineReduction(this.cart, items)
      const workspaceId = this.workspaceId
      this.objectUpdate(() => {
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
        this.objects = this.objects.filter(object => !selected.has(object.id))
        const normalized = new Map(normalizeManualFurnitureGroups(this.furnitureForZone(zoneId)).map(item => [item.id, item]))
        this.furnitureForZone(zoneId).forEach(item => {
          const next = normalized.get(item.id)
          if (next) Object.assign(item, next)
        })
        this.cart = nextCart
        this.furnitureForZone(zoneId).forEach(item => { item.layoutConfirmed = false })
      })
      if (this.apiReady) syncCartLineReductions(toDelete, toUpdate, workspaceId, this.schemeToken)
      return true
    },

    productFurniturePlanKey(zoneId: string) {
      return furniturePlanKey(zoneId, this.roomSchemeSlots[zoneId])
    },

    moveFurnitureGroup(ids: string[], zoneId: string, dx: number, dy: number, options: { exact?: boolean } = {}): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const zone = this.zones.find(item => item.id === zoneId)
      if (this.zoneLockedProblem(zoneId, '移动家具')) return '已锁定，请先解锁后再移动家具'
      const current = this.furnitureForZone(zoneId)
      const planKey = this.productFurniturePlanKey(zoneId)
      const radialLocks = new Set(readFurnitureProductLocks(useAuth().storageScope.value, this.workspaceId)[planKey] || [])
      const selected = new Set(expandProductGroupSelection(storedProductGroups(this.workspaceId, planKey, current), ids))
      const items = current.filter(item => selected.has(item.id))
      if (!zone || !items.length || items.length !== selected.size || !Number.isFinite(dx) || !Number.isFinite(dy)) return '所选家具或位移无效'
      const locked = furnitureLockedProblem(items, '移动家具')
      if (locked) return locked
      if (items.some(item => radialLocks.has(item.id))) return '已上锁，请先解锁后再移动家具'
      if (dx === 0 && dy === 0) return null
      const candidates = items.map(item => ({ ...item, x: item.x + dx, y: item.y + dy }))
      const problem = officeFurnitureMoveProblem(zone, candidates, current)
      if (problem) return problem
      const { updates, removedIds } = reconcileManualFurnitureMove(current, candidates, uid, radialLocks, !options.exact)
      if (current.some(item => (item.locked || radialLocks.has(item.id))
        && (removedIds.includes(item.id) || updates.has(item.id) && JSON.stringify(updates.get(item.id)) !== JSON.stringify(item)))) {
        return '移动将改变已锁定家具的分组，请先解锁'
      }
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        if (removedIds.length) this.objects = this.objects.filter(object => !removedIds.includes(object.id))
        current.forEach(item => {
          if (removedIds.includes(item.id)) return
          const next = updates.get(item.id)
          if (next) Object.assign(item, next)
          item.layoutConfirmed = false
        })
      })
      const moveWarning = officeFurnitureMoveWarning(zone, items)
      return moveWarning ? `已移动；提示：${moveWarning}，确认排版时会被拦截` : null
    },

    rotateFurnitureGroup(ids: string[], zoneId: string, angleDeg = 90): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const zone = this.zones.find(item => item.id === zoneId)
      if (this.zoneLockedProblem(zoneId, '旋转家具')) return '已锁定，请先解锁后再旋转家具'
      const requested = new Set(ids)
      const current = this.furnitureForZone(zoneId)
      const requestedItems = current.filter(item => requested.has(item.id))
      if (!zone || !requestedItems.length || requestedItems.length !== requested.size) return '所选家具无效'
      if (!Number.isFinite(angleDeg) || angleDeg % 360 === 0) return '请输入非零旋转角度'
      const groups = storedProductGroups(this.workspaceId, this.productFurniturePlanKey(zoneId), current)
      const selected = new Set(expandProductGroupSelection(groups, ids))
      const items = current.filter(item => selected.has(item.id))
      const locked = furnitureLockedProblem(items, '旋转家具')
      if (locked) return locked
      // 产品组合与手动组绕共同中心刚体旋转；普通多选保留原逐件原地旋转语义。
      const candidates = rotateFurnitureItemsWithProductGroups(items, current, groups, angleDeg)
      const remaining = current.filter(item => !selected.has(item.id))
      const rotatedLayout = [...remaining, ...candidates]
      const channelBlockers = savedFurnitureChannelBlockers(zone, current)
      for (const candidate of candidates) {
        const problem = officeFurnitureMoveProblem(zone, [candidate], rotatedLayout) || furnitureChannelProblem(candidate, channelBlockers)
        if (problem) return problem
      }
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        items.forEach((item, index) => {
          const candidate = candidates[index]!
          item.x = candidate.x
          item.y = candidate.y
          item.rotation = candidate.rotation
          item.manualFlowAngle = candidate.manualFlowAngle
        })
        this.furnitureForZone(zoneId).forEach(item => { item.layoutConfirmed = false })
      })
      const rotateWarning = officeFurnitureMoveWarning(zone, items)
      return rotateWarning ? `已旋转；提示：${rotateWarning}，确认排版时会被拦截` : null
    },

    resizeFurniture(id: string, widthMm: number, depthMm: number): string | null {
      const item = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === id)
      if (!item || !Number.isFinite(widthMm) || !Number.isFinite(depthMm) || widthMm < 10 || depthMm < 10) return '家具尺寸无效'
      const zone = this.zones.find(zone => zone.id === item.zoneId)
      if (!zone) return '家具所属空间无效'
      if (zone.locked) return '已锁定，请先解锁后再调整家具'
      if (item.locked) return '已锁定，请先解锁后再调整尺寸'
      if (item.w === widthMm && item.h === depthMm) return null
      const current = this.furnitureForZone(zone.id)
      const resized = { ...item, w: widthMm, h: depthMm }
      // Keep the visible footprint's anchor so a rotated module stays against the wall.
      const before = officeFurnitureFootprint(item)
      const after = officeFurnitureFootprint(resized)
      resized.x += before.x - after.x
      resized.y += before.y - after.y
      const problem = officeFurnitureMoveProblem(zone, [resized], current)
      if (problem) return problem
      this.lastManualFurnitureEdit = { zoneId: zone.id, at: Date.now() }
      this.objectUpdate(() => {
        Object.assign(item, { x: resized.x, y: resized.y, w: widthMm, h: depthMm })
        current.forEach(entry => { entry.layoutConfirmed = false })
      })
      const warning = officeFurnitureMoveWarning(zone, [resized])
      return warning ? `已调整尺寸；请复核：${warning}` : null
    },

    resizeFurnitureBatch(ids: string[], widthMm: number, depthMm: number): string | null {
      if (!Array.isArray(ids) || ids.length === 0) return '未选择要调整尺寸的家具'
      if (!Number.isFinite(widthMm) || !Number.isFinite(depthMm) || widthMm < 10 || depthMm < 10) return '家具尺寸无效'
      const items: FurnitureObject[] = []
      for (const id of ids) {
        const item = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === id)
        if (!item) return '所选家具不存在'
        items.push(item)
      }
      const zoneId = items[0]?.zoneId
      if (!zoneId || items.some(item => item.zoneId !== zoneId)) return '批量调整尺寸的家具必须在同一空间'
      const zone = this.zones.find(zone => zone.id === zoneId)
      if (!zone) return '家具所属空间无效'
      if (zone.locked) return '已锁定，请先解锁后再调整家具'
      const locked = furnitureLockedProblem(items, '调整尺寸')
      if (locked) return locked
      const current = this.furnitureForZone(zone.id)
      const resizedMap = new Map<string, FurnitureObject>()
      for (const item of items) {
        if (item.w === widthMm && item.h === depthMm) continue
        const resized = { ...item, w: widthMm, h: depthMm }
        const before = officeFurnitureFootprint(item)
        const after = officeFurnitureFootprint(resized)
        resized.x += before.x - after.x
        resized.y += before.y - after.y
        resizedMap.set(item.id, resized)
      }
      if (resizedMap.size === 0) return null
      const final = current.map(item => resizedMap.get(item.id) ?? item)
      const zeroSpacing: OfficeLayoutSpacing = { wallMm: 0, gapMm: 0, aisleMm: 0 }
      for (const item of final) {
        const others = final.filter(other => other.id !== item.id)
        const problem = officePlacementHardProblem(zone, item, others, zeroSpacing)
        if (problem) return problem
      }
      this.lastManualFurnitureEdit = { zoneId: zone.id, at: Date.now() }
      this.objectUpdate(() => {
        for (const [id, resized] of resizedMap) {
          const item = items.find(i => i.id === id)
          if (item) Object.assign(item, { x: resized.x, y: resized.y, w: resized.w, h: resized.h })
        }
        current.forEach(entry => { entry.layoutConfirmed = false })
      })
      const resizedItems = Array.from(resizedMap.values())
      const warning = officeFurnitureMoveWarning(zone, resizedItems)
      return warning ? `已调整尺寸；请复核：${warning}` : null
    },

    replaceFurnitureModule(id: string, templateId: string): string | null {
      const item = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === id)
      const template = this.customModules.find(module => module.id === templateId) || furnitureById.get(templateId)
      if (!item || !template) return '所选家具或新模块无效'
      if (item.furnitureTemplateId === template.id && item.w === template.widthMm && item.h === template.depthMm) return null
      const zone = this.zones.find(zone => zone.id === item.zoneId)
      if (!zone) return '家具所属空间无效'
      if (zone.locked) return '已锁定，请先解锁后再替换家具模块'
      if (item.locked) return '已锁定，请先解锁后再替换家具模块'
      const current = this.furnitureForZone(zone.id)
      const replacement: FurnitureObject = {
        ...item,
        furnitureTemplateId: template.id,
        moduleSnapshot: 'custom' in template ? { ...template } : undefined,
        x: item.x + (item.w - template.widthMm) / 2,
        y: item.y + (item.h - template.depthMm) / 2,
        w: template.widthMm,
        h: template.depthMm,
        label: template.name,
        heightMm: template.heightMm,
        wingWidthMm: 550,
        productId: '',
        productSelection: undefined,
        layoutConfirmed: false,
      }
      const candidates = current.map(candidate => candidate.id === id ? replacement : candidate)
      const problem = officeFurnitureMoveProblem(zone, candidates, current)
      if (problem) return problem
      const previousProductId = item.productId
      this.lastManualFurnitureEdit = { zoneId: zone.id, at: Date.now() }
      this.objectUpdate(() => {
        Object.assign(item, replacement)
        current.forEach(entry => { entry.layoutConfirmed = false })
        if (previousProductId) {
          let removed = false
          this.cart = this.cart.flatMap(cartItem => {
            if (removed || cartItem.zoneId !== zone.id || cartItem.productId !== previousProductId) return [cartItem]
            removed = true
            return cartItem.qty > 1 ? [{ ...cartItem, qty: cartItem.qty - 1 }] : []
          })
        }
      })
      const warning = officeFurnitureMoveWarning(zone, current)
      return warning ? `已替换模块；提示：${warning}，确认排版时会被拦截` : null
    },

    setManualFurnitureMain(id: string): boolean {
      if (!canEditFloor(this.workspaceId)) return false
      const item = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === id)
      if (!item?.manualGroupId || !canSetManualFurnitureMain(this.furnitureForZone(item.zoneId), id)) return false
      if (item.locked) return false
      if (this.zoneLockedProblem(item.zoneId, '设置主家具')) return false
      const zoneId = item.zoneId
      this.objectUpdate(() => {
        const normalized = withManualFurnitureMain(this.furnitureForZone(zoneId), id)
        const byId = new Map(normalized.map(entry => [entry.id, entry]))
        this.furnitureForZone(zoneId).forEach(entry => {
          const next = byId.get(entry.id)
          if (next) Object.assign(entry, next)
        })
      })
      return true
    },

    growManualFurniture(requested: ManualGrowthHandle, count = 1, combination: ManualGrowthCombination = 'mirror', growthType: ManualGrowthType = 'straight'): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const source = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === requested.sourceId)
      if (!source) return '所选家具无效'
      if (hasSelectedProduct(source)) return '已选品的职员桌不能扩展'
      const zoneId = source.zoneId
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone || this.canvasMode !== 'design' || this.designZoneId !== zoneId || !this.canEnterZoneLayout(zoneId)) return '请重新选择当前空间的家具'
      if (zone.locked) return '已锁定，请先解锁后再扩展家具'
      const current = this.furnitureForZone(zoneId)
      const ids = manualFurnitureGroupIds(current, source.id)
      const scope = current.filter(item => ids.includes(item.id))
      const locked = furnitureLockedProblem(scope, '扩展家具')
      if (locked) return locked
      const idFactory = (prefix: string) => {
        let id = uid(prefix)
        while (this.objects.some(object => object.id === id)) id = uid(prefix)
        return id
      }
      const plan = planManualFurnitureGrowth(scope, requested, count, idFactory, combination, growthType)
      if (typeof plan === 'string') return plan
      const updates = new Map(plan.updates.map(item => [item.id, item]))
      const changed = plan.updates.some(update => {
        const before = current.find(item => item.id === update.id)
        return !!before && JSON.stringify(before) !== JSON.stringify(update)
      })
      if (!plan.additions.length && !changed) return '扩展位置已变化，请重新选择'
      const final = current.map(item => updates.get(item.id) || item).concat(plan.additions)
      const spacing: OfficeLayoutSpacing = { wallMm: 0, gapMm: 0, aisleMm: 0 }
      const channelBlockers = savedFurnitureChannelBlockers(zone, current)
      for (const candidate of plan.additions) {
        const problem = officePlacementHardProblem(zone, candidate, final.filter(item => item.id !== candidate.id), spacing)
          || furnitureChannelProblem(candidate, channelBlockers)
        if (problem) return problem
      }
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        this.furnitureForZone(zoneId).forEach(item => {
          const next = updates.get(item.id)
          if (next) Object.assign(item, next)
          item.layoutConfirmed = false
        })
        this.objects.push(...plan.additions)
      })
      const mergedPair = !plan.additions.length
      const warning = officeFurnitureMoveWarning(zone, mergedPair ? plan.updates : plan.additions)
      const unitText = growthType === 'y' ? `${plan.additions.length} 张`
        : ['y-arm', 'y-chain'].includes(requested.kind) ? `${plan.additions.length} 张对桌`
          : requested.unitKind === 'pair' && requested.kind !== 'y-arm' ? `${count} 组` : `${plan.additions.length} 张`
      return warning ? `${mergedPair ? '已合并为对桌' : `已新增 ${unitText}`}；提示：${warning}，请现场复核` : null
    },

    duplicateFurniture(id: string): string | null {
      const item = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === id)
      return item ? this.duplicateFurnitureGroup([id], item.zoneId) : '所选家具无效'
    },

    duplicateFurnitureGroup(ids: string[], zoneId: string): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '画布正在保存，请稍后重试'
      const zone = this.zones.find(zone => zone.id === zoneId)
      if (!zone) return '家具所属空间无效'
      const selected = new Set(ids)
      const current = this.furnitureForZone(zoneId)
      const items = current.filter(item => selected.has(item.id))
      if (!items.length || items.length !== selected.size) return '所选家具无效'
      const copies = planFurnitureCopies(zone, items, current)
      if (typeof copies === 'string') return copies
      const idFactory = (prefix: string) => {
        let id = uid(prefix)
        while (this.objects.some(object => object.id === id)) id = uid(prefix)
        return id
      }
      const rekeyed = rekeyManualFurnitureCopies(prepareManualFurnitureCopies(copies, current), idFactory)
      const selectionPlan = planFurnitureCopySelection({
        copies: rekeyed,
        zone,
        cart: this.cart,
        sourceCart: this.cart,
        canvasRevision: this.canvasRevision + 1,
        idFactory: uid,
      })
      const workspaceId = this.workspaceId
      const schemeToken = this.schemeToken
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        this.objects.push(...selectionPlan.copies)
        this.cart = selectionPlan.nextCart
        current.forEach(entry => { entry.layoutConfirmed = false })
      })
      if (this.apiReady && (selectionPlan.toUpdate.length || selectionPlan.toAdd.length)) {
        this.syncCartLineAdditions(selectionPlan.toUpdate, selectionPlan.toAdd, workspaceId, schemeToken)
      }
      const warning = officeFurnitureMoveWarning(zone, selectionPlan.copies)
      const parts: string[] = []
      if (selectionPlan.skippedSelectionCount) {
        parts.push(`${selectionPlan.skippedSelectionCount} 件原选品已失效或无法沿用，请重新选品`)
      }
      if (warning) parts.push(`提示：${warning}，请现场复核`)
      return parts.length ? `已复制；${parts.join('；')}` : null
    },

    zoneLockedProblem(zoneId: string, action = '修改'): string | null {
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone) return '空间不存在或已被删除'
      return zone.locked ? `「${zone.name}」已锁定，无法${action}；请先解锁` : null
    },

    setZoneLocked(zoneId: string, locked: boolean): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone) return '空间不存在或已被删除'
      if (!!zone.locked === locked) return null
      this.updateObject(zoneId, { locked } as Partial<ZoneObject>)
      return null
    },

    /** 单件家具锁定/解锁：可撤销并随画布持久化；允许查看与选中，阻止后续编辑写入。 */
    setFurnitureLocked(ids: string[], locked: boolean): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '正在保存，请稍后重试'
      if (!Array.isArray(ids) || !ids.length) return '未选择要锁定的家具'
      const items: FurnitureObject[] = []
      for (const id of ids) {
        const item = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === id)
        if (!item) return '所选家具不存在'
        items.push(item)
      }
      const zoneId = items[0]?.zoneId
      if (!zoneId || items.some(item => item.zoneId !== zoneId)) return '只能锁定同一空间内的家具'
      const zoneLocked = this.zoneLockedProblem(zoneId, locked ? '锁定家具' : '解锁家具')
      if (zoneLocked) return zoneLocked
      const changes = items.filter(item => !!item.locked !== locked)
      if (!changes.length) return null
      this.objectUpdate(() => {
        for (const item of changes) {
          if (locked) item.locked = true
          else delete item.locked
        }
      })
      return null
    },

    /** 复制单件家具的样式快照（只读操作，已锁定家具也可作为来源）。 */
    copyFurnitureStyle(id: string): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const item = this.objects.find((object): object is FurnitureObject => object.kind === 'furniture' && object.id === id)
      if (!item) return '所选家具不存在'
      this.furnitureStyleClipboard = { floorId: this.workspaceId, sourceId: item.id, style: captureFurnitureStyle(item) }
      return null
    },

    /** 粘贴样式：只更新约定样式字段；款式/尺寸/侧翼/镜像变化须按目标位置校验占地，任一失败整批不改。 */
    pasteFurnitureStyle(ids: string[], zoneId: string): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '正在保存，请稍后重试'
      const clipboard = this.furnitureStyleClipboard
      if (!clipboard || clipboard.floorId !== this.workspaceId) return '请先复制家具样式'
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone) return '家具所属空间无效'
      const zoneLocked = this.zoneLockedProblem(zoneId, '粘贴样式')
      if (zoneLocked) return zoneLocked
      const selected = new Set(ids)
      const current = this.furnitureForZone(zoneId)
      const targets = current.filter(item => selected.has(item.id))
      if (!targets.length || targets.length !== selected.size) return '所选家具无效'
      const locked = furnitureLockedProblem(targets, '粘贴样式')
      if (locked) return locked
      const changed: Array<{ item: FurnitureObject; candidate: FurnitureObject }> = []
      for (const target of targets) {
        if (sameFurnitureStyle(target, clipboard.style)) continue
        changed.push({ item: target, candidate: applyFurnitureStyle(target, clipboard.style) })
      }
      if (!changed.length) return '样式相同，无需更新'
      const candidateById = new Map(changed.map(({ item, candidate }) => [item.id, candidate]))
      const final = current.map(item => candidateById.get(item.id) ?? item)
      const channelBlockers = savedFurnitureChannelBlockers(zone, final)
      for (const { item, candidate } of changed) {
        if (!furnitureStyleFootprintChanged(item, clipboard.style)) continue
        const problem = officeFurnitureMoveProblem(zone, [candidate], final)
          || furnitureChannelProblem(candidate, channelBlockers)
        if (problem) return `无法粘贴样式：${problem}，原对象已保留`
      }
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        for (const { item, candidate } of changed) {
          Object.assign(item, {
            furnitureTemplateId: candidate.furnitureTemplateId,
            moduleSnapshot: candidate.moduleSnapshot,
            label: candidate.label,
            w: candidate.w,
            h: candidate.h,
            heightMm: candidate.heightMm,
            wingWidthMm: candidate.wingWidthMm,
            mirrorX: candidate.mirrorX,
            mirrorY: candidate.mirrorY,
          })
        }
        current.forEach(entry => { entry.layoutConfirmed = false })
      })
      return null
    },

    copyRoomLayout(zoneId: string): string | null {
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone) return '空间不存在或已被删除'
      const clipboard = createRoomLayoutClipboard(this.workspaceId, zone, this.furnitureForZone(zoneId), this.cart)
      if (!clipboard) return '当前房间没有可复制的家具'
      this.roomLayoutClipboard = clipboard
      this.pendingRoomLayoutPaste = null
      return null
    },

    beginRoomLayoutPaste(zoneId: string): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const locked = this.zoneLockedProblem(zoneId, '粘贴到该房间')
      if (locked) return locked
      const clipboard = this.roomLayoutClipboard
      const target = this.zones.find(item => item.id === zoneId)
      if (!clipboard || clipboard.floorId !== this.workspaceId) return '没有可粘贴的房间家具方案'
      if (!target) return '目标空间不存在或已被删除'
      const items = createRoomLayoutPreview(clipboard, target, new Set(this.objects.map(item => item.id)), uid)
      this.pendingRoomLayoutPaste = { floorId: this.workspaceId, zoneId, items }
      return null
    },

    consumeRoomLayoutPaste(zoneId: string): FurnitureObject[] | null {
      const pending = this.pendingRoomLayoutPaste
      if (!pending || pending.floorId !== this.workspaceId || pending.zoneId !== zoneId) return null
      this.pendingRoomLayoutPaste = null
      return pending.items
    },

    cancelRoomLayoutPaste() { this.pendingRoomLayoutPaste = null },

    async pasteRoomLayout(zoneId: string, previewItems: FurnitureObject[]): Promise<{ ok: boolean; message: string; copiedIds: string[] }> {
      const failure = (message: string) => ({ ok: false, message, copiedIds: [] as string[] })
      if (!canEditFloor(this.workspaceId)) return failure('当前为只读查看模式')
      const locked = this.zoneLockedProblem(zoneId, '粘贴到该房间')
      if (locked) return failure(locked)
      const clipboard = this.roomLayoutClipboard
      const targetZone = this.zones.find(item => item.id === zoneId)
      if (!clipboard || clipboard.floorId !== this.workspaceId || !targetZone) return failure('粘贴内容或目标空间已变化，请重新复制')
      let copiedIds: string[] = []
      const committed = await this.commitCanvasCart(() => {
        const currentTarget = this.zones.find(item => item.id === zoneId)
        if (!currentTarget || currentTarget.locked || this.roomLayoutClipboard !== clipboard) throw new Error('目标房间或复制内容已变化，请重新粘贴')
        const snapshot = canvasHistorySnapshot(this)
        const revision = Math.max(this.canvasRevision, this.savedCanvasRevision) + 1
        const plan = planRoomLayoutPaste({
          clipboard, previewItems, target: currentTarget, objects: snapshot.objects, cart: snapshot.cart,
          canvasRevision: revision, idFactory: uid,
        })
        copiedIds = plan.copiedIds
        return {
          target: { ...snapshot, objects: plan.objects, cart: plan.cart },
          recordHistory: () => {
            pushHistorySnapshot(this.undoStack, { ...snapshot, atomicCart: true })
            this.redoStack = []
          },
        }
      })
      if (!committed) return failure(this.syncError || '家具与选品粘贴失败，请重试')
      this.pendingRoomLayoutPaste = null
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      const selectedIds = new Set(this.furnitureForZone(zoneId)
        .filter(item => item.productSelection?.cartLineId && item.productId).map(item => item.id))
      const skippedSelectionCount = previewItems.filter(item => (item.productId || item.productSelection)
        && !selectedIds.has(item.id)).length
      return {
        ok: true,
        copiedIds,
        message: skippedSelectionCount
          ? `已粘贴 ${copiedIds.length} 件家具；${skippedSelectionCount} 件原选品已失效或无法沿用，请重新选品`
          : `已粘贴 ${copiedIds.length} 件家具及已有选品，可撤销`,
      }
    },

    copyFurnitureSelection(ids: string[], zoneId: string): boolean {
      const selected = new Set(ids)
      const current = this.furnitureForZone(zoneId)
      const items = current.filter(item => selected.has(item.id))
      if (!items.length || items.length !== selected.size) return false
      const copies = prepareManualFurnitureCopies(items, current)
      this.furnitureClipboard = {
        zoneId,
        items: JSON.parse(JSON.stringify(copies)) as FurnitureObject[],
        cart: JSON.parse(JSON.stringify(this.cart)) as CartItem[],
      }
      this.channelClipboard = null
      this.channelPlacement = null
      return true
    },

    furnitureClipboardPasteProblem(zoneId: string): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.zoneLockedProblem(zoneId, '粘贴家具')) return '已锁定，请先解锁后再粘贴家具'
      const zone = this.zones.find(zone => zone.id === zoneId)
      const plan = planFurnitureClipboardPaste(zoneId, this.furnitureClipboard, zone, this.furnitureForZone(zoneId))
      return typeof plan === 'string' ? plan : null
    },

    pasteFurnitureClipboard(zoneId: string): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '画布正在保存，请稍后重试'
      if (this.zoneLockedProblem(zoneId, '粘贴家具')) return '已锁定，请先解锁后再粘贴家具'
      const zone = this.zones.find(zone => zone.id === zoneId)
      const current = this.furnitureForZone(zoneId)
      const plan = planFurnitureClipboardPaste(zoneId, this.furnitureClipboard, zone, current)
      if (typeof plan === 'string') return plan
      const idFactory = (prefix: string) => {
        let id = uid(prefix)
        while (this.objects.some(object => object.id === id)) id = uid(prefix)
        return id
      }
      const copies = rekeyManualFurnitureCopies(plan.copies, idFactory)
      const selectionPlan = planFurnitureCopySelection({
        copies,
        zone: plan.zone,
        cart: this.cart,
        sourceCart: this.furnitureClipboard?.cart ?? this.cart,
        canvasRevision: this.canvasRevision + 1,
        idFactory: uid,
      })
      const workspaceId = this.workspaceId
      const schemeToken = this.schemeToken
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        this.objects.push(...selectionPlan.copies)
        this.cart = selectionPlan.nextCart
        current.forEach(entry => { entry.layoutConfirmed = false })
      })
      if (this.apiReady && (selectionPlan.toUpdate.length || selectionPlan.toAdd.length)) {
        this.syncCartLineAdditions(selectionPlan.toUpdate, selectionPlan.toAdd, workspaceId, schemeToken)
      }
      const warning = officeFurnitureMoveWarning(plan.zone, selectionPlan.copies)
      const parts: string[] = []
      if (selectionPlan.skippedSelectionCount) {
        parts.push(`${selectionPlan.skippedSelectionCount} 件原选品已失效或无法沿用，请重新选品`)
      }
      if (warning) parts.push(`提示：${warning}，请现场复核`)
      return parts.length ? `已粘贴；${parts.join('；')}` : null
    },

    mirrorFurnitureGroup(ids: string[], zoneId: string, axis: 'x' | 'y' = 'x'): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.zoneLockedProblem(zoneId, '镜像家具')) return '已锁定，请先解锁后再镜像家具'
      const zone = this.zones.find(item => item.id === zoneId)
      const requested = new Set(ids)
      const current = this.furnitureForZone(zoneId)
      const requestedItems = current.filter(item => requested.has(item.id))
      if (!zone || !requestedItems.length || requestedItems.length !== requested.size) return '所选家具无效'
      const groups = storedProductGroups(this.workspaceId, this.productFurniturePlanKey(zoneId), current)
      const selected = new Set(expandProductGroupSelection(groups, ids))
      const items = current.filter(item => selected.has(item.id))
      const locked = furnitureLockedProblem(items, '镜像家具')
      if (locked) return locked
      // M·R(θ)·S = R(-θ)·M·S：按钮始终相对画布镜像，底层仍使用局部镜像几何；产品组合整体镜像。
      const candidates = mirrorFurnitureItemsWithProductGroups(items, current, groups, axis)
      const remaining = current.filter(item => !selected.has(item.id))
      const mirroredLayout = [...remaining, ...candidates]
      const channelBlockers = savedFurnitureChannelBlockers(zone, current)
      for (const candidate of candidates) {
        const problem = officeFurnitureMoveProblem(zone, [candidate], mirroredLayout) || furnitureChannelProblem(candidate, channelBlockers)
        if (problem) return problem
      }
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        items.forEach((item, index) => {
          const candidate = candidates[index]!
          item.x = candidate.x
          item.y = candidate.y
          item.rotation = candidate.rotation
          item.mirrorX = candidate.mirrorX
          item.mirrorY = candidate.mirrorY
          item.manualFlowAngle = candidate.manualFlowAngle
        })
        this.furnitureForZone(zoneId).forEach(item => { item.layoutConfirmed = false })
      })
      return null
    },
    /** 阵列：预览与提交共用 planFurnitureArrayCopies 的偏移公式；经 objectUpdate 进入历史栈可撤销。 */
    arrayFurnitureGroup(ids: string[], zoneId: string, options: FurnitureArrayOptions): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.zoneLockedProblem(zoneId, '阵列家具')) return '已锁定，请先解锁后再阵列家具'
      const optionProblem = furnitureArrayOptionsProblem(options)
      if (optionProblem) return optionProblem
      const zone = this.zones.find(item => item.id === zoneId)
      const selected = new Set(ids)
      const current = this.furnitureForZone(zoneId)
      const items = current.filter(item => selected.has(item.id))
      if (!zone || !items.length || items.length !== selected.size) return '所选家具无效'
      const lock = furnitureLockedProblem(items, '阵列家具')
      if (lock) return lock
      const copiesIdSet = new Set<string>()
      const nextId = () => {
        let id = uid('f')
        while (this.objects.some(object => object.id === id) || copiesIdSet.has(id)) id = uid('f')
        copiesIdSet.add(id)
        return id
      }
      const { copies, sourceUpdates } = planFurnitureArrayCopies(items, options, () => nextId())
      if (!copies.length) return '阵列至少需要生成一个新的副本'
      const channelBlockers = savedFurnitureChannelBlockers(zone, current)
      const accepted: FurnitureObject[] = []
      for (let index = 0; index < copies.length; index += items.length) {
        const batch = copies.slice(index, index + items.length)
        const finalLayout = [...current, ...accepted, ...batch]
        const problem = batch.map(candidate => officeFurnitureMoveProblem(zone, [candidate], finalLayout)).find(Boolean)
          || batch.map(candidate => furnitureChannelProblem(candidate, channelBlockers)).find(Boolean)
        if (problem) return `阵列无法放置：${problem}`
        accepted.push(...batch)
      }
      this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      this.objectUpdate(() => {
        for (const update of sourceUpdates) {
          const target = this.objects.find(object => object.kind === 'furniture' && object.id === update.id)
          if (target) Object.assign(target, update.patch)
        }
        this.objects.push(...accepted)
        current.forEach(entry => { entry.layoutConfirmed = false })
      })
      const warning = officeFurnitureMoveWarning(zone, accepted)
      return warning ? `已阵列；提示：${warning}` : null
    },

    moveObject(id: string, x: number, y: number) {
      if (!canEditFloor(this.workspaceId)) return
      const o = this.objects.find((o) => o.id === id)
      if (!o) return
      if ((o.kind === 'zone' && o.locked) || (o.kind === 'furniture' && (o.locked || this.zoneLockedProblem(o.zoneId)))) return
      if (o.kind === 'zone' && o.polygon?.length) {
        this.updateZonePolygon(id, o.polygon.map(([px, py]) => [px + x - o.x, py + y - o.y]))
        return
      }
      if (o.kind === 'furniture') {
        o.layoutConfirmed = false
        this.lastManualFurnitureEdit = { zoneId: o.zoneId, at: Date.now() }
      }
      o.x = x
      o.y = y
      this.canvasRevision++
      this.schedulePersist()
    },

    undo() {
      return this.changeCanvasHistory('undo')
    },

    redo() {
      return this.changeCanvasHistory('redo')
    },

    changeCanvasHistory(direction: HistoryDirection) {
      if (this.canvasCartBusy || !canEditFloor(this.workspaceId)) return
      const from = direction === 'undo' ? this.undoStack : this.redoStack
      const to = direction === 'undo' ? this.redoStack : this.undoStack
      const snapshot = from.at(-1)
      if (!snapshot) return
      const target = JSON.parse(snapshot) as CanvasHistorySnapshot
      if (changesLockedAnnotations(this, target)) return
      if (target.atomicCart) {
        return this.commitCanvasCart(() => {
          if (changesLockedAnnotations(this, target)) return null
          const inverse = canvasHistorySnapshot(this)
          return { target, recordHistory: change => {
            from.pop()
            pushHistorySnapshot(to, { ...inverse, atomicCart: true,
              ...(change ? { restoreStructure: { expectedSpaces: change.currentSpaces, spaces: change.previousSpaces } } : {}),
            })
          } }
        }, { forceOverview: !!target.restoreStructure })
      }
      const previousCart = this.cart.map(item => ({ ...item }))
      from.pop()
      pushCanvasHistory(to, this)
      this.applyCanvasHistory(target)
      this.canvasRevision++
      this.schedulePersist()
      void this.syncCartHistoryOnServer(previousCart)
    },

    applyCanvasHistory(state: CanvasHistorySnapshot) {
      this.pendingAutoConfirmAll = false
      this.pendingAutoConfirmZoneIds = []
      if (Array.isArray(state.files)) this.files = cloneProjectFiles(state.files)
      const drawing = this.files[0]
      if (drawing && state.traceDrawingId && drawing.drawingId === state.traceDrawingId) drawing.trace = state.trace
      this.objects = state.objects
      this.blank = state.blank
      if ('floorPlan' in state) this.floorPlan = tracePlanForFile(drawing) ?? state.floorPlan
      if ('spaceTemplate' in state) this.spaceTemplate = state.spaceTemplate
      if ('spaceTemplateDirty' in state) this.spaceTemplateDirty = !!state.spaceTemplateDirty
      if ('cart' in state) this.cart = state.cart.map(item => ({ ...item, id: currentCartLineId(item.id) }))
      this.objects.forEach(object => {
        if (object.kind !== 'furniture' || !object.productSelection?.cartLineId) return
        object.productSelection.cartLineId = currentCartLineId(object.productSelection.cartLineId)
      })
      if (this.activeZoneId && !this.zones.some(zone => zone.id === this.activeZoneId)) this.activeZoneId = this.zones[0]?.id || null
      if (this.canvasMode === 'design' && (!this.designZoneId || !this.canEnterZoneLayout(this.designZoneId))) {
        this.canvasMode = 'overview'
        this.designZoneId = null
      }
    },

    syncCartLineAdditions(toUpdate: Array<{ line: CartItem; qty: number }>, toAdd: CartItem[], workspaceId: string, schemeToken: string | null) {
      if ((!toUpdate.length && !toAdd.length) || !canEditFloor(workspaceId)) return
      const storageScope = useAuth().storageScope.value
      void enqueueCartMutation(async () => {
        const api = useOfficeApi()
        for (const entry of toUpdate) {
          try {
            await api.updateCartItemQty(currentCartLineId(entry.line.id), entry.qty, workspaceId, schemeToken)
          } catch (error) {
            console.warn('增加购物车商品数量失败', error)
          }
        }
        for (const line of toAdd) {
          try {
            const requestedId = currentCartLineId(line.id)
            const saved = await api.addCartItem({ ...line, id: requestedId }, workspaceId, schemeToken)
            if (!saved.id) {
              console.warn('新增购物车商品响应缺少有效行 ID', requestedId)
              continue
            }
            if (saved.id === requestedId) continue
            cartLineIdAliases.set(requestedId, saved.id)
            if (this.workspaceId !== workspaceId || useAuth().storageScope.value !== storageScope) continue
            this.cart = this.cart.map(item => currentCartLineId(item.id) === saved.id ? { ...item, id: saved.id } : item)
            this.objects.forEach(object => {
              if (object.kind !== 'furniture' || !object.productSelection?.cartLineId
                || currentCartLineId(object.productSelection.cartLineId) !== saved.id) return
              object.productSelection = { ...object.productSelection, cartLineId: saved.id }
            })
            this.schedulePersist()
          } catch (error) {
            console.warn('新增购物车商品失败', error)
          }
        }
      })
    },

    async syncCartHistoryOnServer(previousCart: CartItem[]) {
      if (!this.apiReady || !canEditFloor(this.workspaceId)) return
      const workspaceId = this.workspaceId
      const schemeToken = this.schemeToken
      const storageScope = useAuth().storageScope.value
      const previousById = new Map(previousCart.map(item => [currentCartLineId(item.id), item]))
      const nextById = new Map(this.cart.map(item => [currentCartLineId(item.id), { ...item }]))
      const removed = [...previousById].filter(([id]) => !nextById.has(id)).map(([id]) => id)
      const restored = [...nextById].filter(([id]) => !previousById.has(id)).map(([, item]) => item)
      const changed = [...nextById].filter(([id, item]) => previousById.has(id) && previousById.get(id)!.qty !== item.qty).map(([, item]) => item)
      if (!removed.length && !restored.length && !changed.length) return
      await enqueueCartMutation(async () => {
        const api = useOfficeApi()
        for (const id of removed) {
          try {
            await api.deleteCartItem(currentCartLineId(id), workspaceId, schemeToken)
          } catch (error) {
            console.warn('同步历史购物车删除失败', error)
          }
        }
        for (const line of changed) {
          try {
            await api.updateCartItemQty(currentCartLineId(line.id), line.qty, workspaceId, schemeToken)
          } catch (error) {
            console.warn('同步历史购物车数量失败', error)
          }
        }
        for (const line of restored) {
          try {
            const requestedId = currentCartLineId(line.id)
            const saved = await api.addCartItem({ ...line, id: requestedId }, workspaceId, schemeToken)
            if (!saved.id) {
              console.warn('恢复购物车商品响应缺少有效行 ID', requestedId)
              continue
            }
            if (saved.id === requestedId) continue
            cartLineIdAliases.set(requestedId, saved.id)
            if (this.workspaceId !== workspaceId || useAuth().storageScope.value !== storageScope) continue
            // 只回写服务端生成的行 ID；较早响应不能覆盖连续撤销/重做后的最新数量。
            this.cart = this.cart.map(item => currentCartLineId(item.id) === saved.id ? { ...item, id: saved.id } : item)
            this.objects.forEach(object => {
              if (object.kind !== 'furniture' || !object.productSelection?.cartLineId
                || currentCartLineId(object.productSelection.cartLineId) !== saved.id) return
              object.productSelection = { ...object.productSelection, cartLineId: saved.id }
            })
            this.schedulePersist()
          } catch (error) {
            console.warn('恢复购物车商品失败', error)
          }
        }
      })
    },

    setActiveZone(id: string | null) {
      this.activeZoneId = id
      this.saveLocal()
    },

    setCanvasMode(mode: CanvasMode, zoneId?: string | null) {
      if (mode === 'design') {
        const targetId = zoneId || this.activeZoneId || this.zones[0]?.id || ''
        if (!targetId || this.zoneEntryBlocker(targetId)) return false
        return this.enterDesign(targetId)
      }
      this.canvasMode = mode
      this.designZoneId = zoneId ?? null
      this.schedulePersist()
      return true
    },

    captureSpaceTemplate(name?: string) {
      if (this.templateGeometryBlocker) return null
      return captureSpaceTemplate(this.zones, this.floorPlan, this.canvasRevision, name || this.drawingName + ' · 空间模板')
    },
    attachSpaceTemplate(template: SpaceTemplate) {
      if (!templateMatches(template, this.zones, this.floorPlan)) return false
      this.spaceTemplate = JSON.parse(JSON.stringify(template)) as SpaceTemplate
      this.saveLocal()
      return true
    },
    useSpaceTemplate(template: SpaceTemplate) {
      if (templateLayoutProblem(template)) return false
      if (templateMatches(template, this.zones, this.floorPlan)) {
        this.spaceTemplate = JSON.parse(JSON.stringify(template)) as SpaceTemplate
      } else {
        this.objectUpdate(() => {
          this.objects = zonesFromTemplate(template)
          this.floorPlan = { ...templatePlan(template), sourceDrawingId: this.files[0]?.drawingId }
          this.floorPlanError = null
          this.spaceTemplate = JSON.parse(JSON.stringify(template)) as SpaceTemplate
          this.blank = false
        })
      }
      const zone = this.zones.find(zone => zone.zoneType === 'OPEN_OFFICE') || this.zones[0]
      return zone?.id || null
    },
    enterDesign(zoneId: string) {
      if (this.zoneEntryBlocker(zoneId) || !this.zones.some(zone => zone.id === zoneId)) return false
      if (!this.templateGeometryBlocker && !this.spaceTemplateCurrent) {
        // 空间仍统一绑定某模板、而内存模板缺失或指向其他模板时，内容并未因此变化：
        // 重建内存模板但沿用原 ID，避免无意义的 UUID 轮换改变方案确认指纹。
        const sharedId = this.zones.length && this.zones.every(zone => zone.spaceTemplateId && zone.spaceTemplateId === this.zones[0]!.spaceTemplateId)
          ? this.zones[0]!.spaceTemplateId! : null
        const previousId = this.spaceTemplate?.templateId
        const captured = this.captureSpaceTemplate()
        if (captured) {
          if (sharedId && !this.spaceTemplateDirty && previousId !== sharedId) {
            captured.templateId = sharedId
            captured.scene.sceneId = sharedId
          }
          this.spaceTemplate = captured
        }
      }
      if (this.spaceTemplate) {
        this.spaceTemplateDirty = false
        this.zones.forEach(zone => { zone.spaceTemplateId = this.spaceTemplate!.templateId; zone.templateSpaceId = zone.id })
      }
      this.canvasMode = 'design'
      this.designZoneId = zoneId
      this.activeZoneId = zoneId
      this.schedulePersist()
      return true
    },

    confirmZone(id: string) {
      const zone = this.zones.find(item => item.id === id)
      if (!zone || zoneLayoutProblem(zone)) return false
      this.updateObject(id, { confirmed: true, confirmedAt: Date.now() } as Partial<OfficeObject>)
      return true
    },

    /**
     * 设计复核确认（SPACE_REVIEW）：先落盘当前画布，再由服务端按当前修订签发凭据。
     * 与排版确认、客户方案确认相互独立；几何失效由服务端在后续保存时比对快照置 STALE。
     */
    async confirmSpaceReview(zoneId: string, source: SpaceReviewSource = 'MANUAL') {
      if (!this.zones.some(zone => zone.id === zoneId)) throw new Error('空间不存在或已被删除')
      const context = canvasSyncContext(this)
      const geometry = reviewGeometryKey(this.zones)
      if (!canWriteCanvas(this, context)) return false
      return await enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), async () => {
        const isCurrent = () => canWriteCanvas(this, context) && useWorkspaceStore().currentFloorId === context.workspaceId
        if (!isCurrent() || geometry !== reviewGeometryKey(this.zones)) return false
        const api = useOfficeApi()
        const payload = canvasSavePayload(this)
        const saved = await api.saveCanvas(payload, context.workspaceId)
        if (!isCurrent()) return false
        if (typeof saved?.revision === 'number' && saved.revision !== payload.revision) throw new Error('画布版本已变化，请重新复核')
        this.savedCanvasRevision = saved?.revision ?? payload.revision
        const result = await api.confirmSpaceReview(zoneId, payload.revision, context.workspaceId, source)
        if (!isCurrent()) return false
        this.savedCanvasRevision = result.canvasRevision
        if (this.canvasRevision !== payload.revision) return false
        this.applySpaceReviewResult(result, source)
        this.pendingAutoConfirmZoneIds = this.pendingAutoConfirmZoneIds.filter(id => id !== zoneId)
        this.saveLocal()
        this.syncState = 'saved'
        this.syncError = null
        return true
      })
    },

    /** 先保存送审版本，再由服务端逐签。等待期间编辑的新画布不接收本次复核凭据。 */
    async confirmAllSpaceReviews(source: SpaceReviewSource = 'MANUAL') {
      const context = canvasSyncContext(this)
      const geometry = reviewGeometryKey(this.zones)
      if (!canWriteCanvas(this, context)) return
      cancelScheduledPersist()
      return await enqueueFloorSync(floorSyncKey(context.workspaceId, context.storageScope), async () => {
        const isCurrent = () => canWriteCanvas(this, context) && useWorkspaceStore().currentFloorId === context.workspaceId
        if (!isCurrent() || geometry !== reviewGeometryKey(this.zones)) return
        const api = useOfficeApi()
        const payload = canvasSavePayload(this)
        const saved = await api.saveCanvas(payload, context.workspaceId)
        if (!isCurrent()) return
        if (typeof saved?.revision === 'number' && saved.revision !== payload.revision) throw new Error('画布版本已变化，请重新复核')
        this.savedCanvasRevision = saved?.revision ?? payload.revision
        const result = await api.confirmAllSpaceReviews(payload.revision, context.workspaceId, source)
        if (!isCurrent()) return
        this.savedCanvasRevision = result.canvasRevision
        const canvasChanged = this.canvasRevision !== payload.revision
        if (canvasChanged) return { ...result, canvasChanged }
        this.applySpaceReviewBatch(result, source)
        this.pendingAutoConfirmAll = false
        this.pendingAutoConfirmZoneIds = []
        this.saveLocal()
        this.syncState = 'saved'
        this.syncError = null
        return { ...result, canvasChanged }
      })
    },

    applySpaceReviewResult(item: SpaceReviewResult, source: SpaceReviewSource) {
      this.savedCanvasRevision = Math.max(this.savedCanvasRevision, item.canvasRevision)
      const zone = this.zones.find(entry => entry.id === item.spaceId)
      if (zone) {
        zone.reviewConfirmation = {
          status: item.status,
          confirmSource: item.confirmSource ?? source,
          confirmedCanvasRevision: item.confirmedCanvasRevision,
          confirmedByUserId: item.confirmedByUserId,
          confirmedAt: item.confirmedAt,
        }
      }
      if (item.canvasRevision > this.canvasRevision) {
        this.canvasRevision = item.canvasRevision
        this.redoStack = []
      }
    },

    applySpaceReviewBatch(result: SpaceReviewBatchResult, source: SpaceReviewSource) {
      this.savedCanvasRevision = Math.max(this.savedCanvasRevision, result.canvasRevision)
      for (const item of [...result.confirmed, ...result.alreadyConfirmed]) this.applySpaceReviewResult(item, source)
      for (const item of result.failed) {
        const zone = this.zones.find(entry => entry.id === item.spaceId)
        if (zone) invalidateSpaceReview(zone)
      }
      if (result.canvasRevision > this.canvasRevision) {
        this.canvasRevision = result.canvasRevision
        this.redoStack = []
      }
    },

    /** 保存后把服务端维护的复核确认状态（STALE/CONFIRMED）合并回本地空间。 */
    mergeServerReviewConfirmations(objects: OfficeObject[]) {
      const savedZones = new Map(objects.filter(item => item.kind === 'zone').map(item => [item.id, item]))
      this.objects.forEach(item => {
        if (item.kind !== 'zone') return
        const saved = savedZones.get(item.id)
        if (!saved) return
        item.reviewConfirmation = saved.reviewConfirmation
        if (isCustomDisplayCategory(item.displayCategory) && !saved.displayCategory) {
          clearDisplayCategory(item)
          this.spaceTemplateDirty = true
        }
      })
    },

    /** 校准后全量核验。其他保存仅自动复核本次几何操作涉及的空间。 */
    async autoConfirmReviewedSpaces(context: CanvasSyncContext, revision: number): Promise<number> {
      const isCurrent = () => canWriteCanvas(this, context) && useWorkspaceStore().currentFloorId === context.workspaceId
        && this.canvasMode === 'overview' && this.canvasRevision === revision
      if (!isCurrent()) return revision
      const canConfirm = (zone: ZoneObject) => zone.reviewConfirmation?.status !== 'CONFIRMED' && !zoneLayoutProblem(zone)
      const api = useOfficeApi()
      const floorId = context.workspaceId
      try {
        if (this.pendingAutoConfirmAll) {
          const eligible = this.zones.filter(canConfirm)
          if (eligible.length && this.zones.every(zone => !zoneLayoutProblem(zone))) {
            const result = await api.confirmAllSpaceReviews(revision, floorId, 'SYSTEM_AUTO')
            if (!isCurrent()) return revision
            this.applySpaceReviewBatch(result, 'SYSTEM_AUTO')
            this.pendingAutoConfirmAll = false
            this.pendingAutoConfirmZoneIds = []
            this.saveLocal()
            return this.canvasRevision
          }
          // 部分空间无法通过本地约束核验时，仍可分别处理其余空间。
          this.pendingAutoConfirmAll = false
          this.pendingAutoConfirmZoneIds = eligible.map(zone => zone.id)
        }
        for (const zoneId of this.pendingAutoConfirmZoneIds) {
          if (!isCurrent()) return revision
          const zone = this.zones.find(item => item.id === zoneId)
          if (zone && canConfirm(zone)) {
            const result = await api.confirmSpaceReview(zoneId, revision, floorId, 'SYSTEM_AUTO')
            if (!isCurrent()) return revision
            this.applySpaceReviewResult(result, 'SYSTEM_AUTO')
            revision = this.canvasRevision
            this.saveLocal()
          }
          // 并发编辑或请求失败时保留尚未处理的 ID，下次提交仍可重试。
          this.pendingAutoConfirmZoneIds = this.pendingAutoConfirmZoneIds.filter(id => id !== zoneId)
        }
      } catch (e) {
        console.warn('自动复核空间失败，保留待确认状态', e)
      }
      return revision
    },

    unconfirmZone(id: string) {
      this.updateObject(id, { confirmed: false, confirmedAt: undefined } as Partial<OfficeObject>)
      this.invalidateZoneLayout(id)
      this.schedulePersist()
    },

    async resizeZoneByMm(id: string, widthMm: number, depthMm: number, clearIds: string[] = [], attributes: Partial<Pick<ZoneObject, 'name' | 'zoneType' | 'displayCategory' | 'displayCategoryColor' | 'displayCategoryGeneration' | 'clearHeightMm'>> = {}) {
      const zone = this.zones.find(item => item.id === id)
      if (!zone || !Number.isFinite(widthMm) || !Number.isFinite(depthMm) || widthMm <= 0 || depthMm <= 0) return '请输入有效的空间宽度与进深'
      if (zone.polygon?.length) {
        if (zone.reviewUnit !== 'mm') return '请先完成尺寸校准'
        const geometry = geometryForZone(zone)
        const frame = inferRectangleFrame(geometry)
        if (!frame) return '当前轮廓不能通过宽度与进深调整'
        const next = resizeRectangle(geometry, frame, widthMm, depthMm)
        return this.updateZonePolygon(id, next.outer.map(([x, y]) => [x, -y]), clearIds, attributes)
      }
      const pxPerMeter = zone.pixelToMeter && zone.pixelToMeter > 0 ? 1 / zone.pixelToMeter : 50
      return this.updateReviewZone(zone, {
        ...attributes,
        w: Math.round((widthMm / 1000) * pxPerMeter),
        h: Math.round((depthMm / 1000) * pxPerMeter),
        actualWidthMm: widthMm,
        actualDepthMm: depthMm,
        confirmed: false,
      }, clearIds)
    },

    invalidateZoneLayout(zoneId: string) {
      invalidateCanvasZoneLayout(this, zoneId)
    },

    async updateReviewZone(zone: ZoneObject, patch: Partial<ZoneObject>, clearIds: string[], translation?: { dx: number; dy: number }) {
      const zoneId = zone.id
      const lockedProblem = this.zoneLockedProblem(zoneId, '修改轮廓')
      if (lockedProblem) return lockedProblem
      const reviewIds = this.canvasMode === 'overview' ? [zoneId, ...this.overlappingZoneIdsFor(zone)] : []
      return this.commitReviewGeometry(canvas => {
        const draftZone = canvas.objects.find(object => object.kind === 'zone' && object.id === zoneId)!
        if (translation) canvas.objects = shiftZoneOwnedObjects(canvas.objects, zoneId, translation.dx, translation.dy)
        patchCanvasObject(canvas, draftZone, patch)
      }, { clearIds, reviewIds })
    },

    async updateZonePolygon(id: string, polygon: Array<[number, number]>, clearIds: string[] = [], attributes: Partial<Pick<ZoneObject, 'name' | 'zoneType' | 'displayCategory' | 'displayCategoryColor' | 'displayCategoryGeneration' | 'clearHeightMm'>> = {}) {
      const zone = this.zones.find(item => item.id === id)
      const bounds = polygonBoundsMm(polygon)
      if (!zone || !bounds) return '缺少有效的空间轮廓'
      const problem = ringProblem(polygon)
      if (problem) return problem
      // 整体平移时，轮廓与各对象同时移动。
      const translation = detectTranslation(zone.polygon, polygon)
      if (translation) {
        return this.updateReviewZone(zone, { ...attributes, ...translateZonePatch(zone, translation.dx, translation.dy) }, clearIds, translation)
      }
      return this.updateReviewZone(zone, {
        ...attributes,
        polygon, x: bounds.minX, y: bounds.minY, w: bounds.maxX - bounds.minX, h: bounds.maxY - bounds.minY,
        actualWidthMm: zone.reviewUnit === 'mm' ? bounds.maxX - bounds.minX : undefined,
        actualDepthMm: zone.reviewUnit === 'mm' ? bounds.maxY - bounds.minY : undefined,
        geometrySource: 'manual_geometry',
      }, clearIds)
    },

    /** 旋转已确认/绘制空间轮廓：默认绕面积质心，传入 center 时绕指定中心（画布手柄拖拽用包围盒中心）；屏幕顺时针为正（存储环 Y 向下，直接按正角旋转即屏幕顺时针）。柱/门洞等建筑约束随轮廓同步旋转，校验失败不落库。 */
    async rotateZone(id: string, angleDeg: number, clearIds: string[] = [], center?: { x: number; y: number }) {
      const zone = this.zones.find(item => item.id === id)
      if (!zone?.polygon?.length) return '空间缺少可旋转轮廓'
      if (zone.locked) return '已锁定，请先解锁后再旋转空间'
      if (!Number.isFinite(angleDeg) || !angleDeg) return '请输入非零旋转角度'
      const polygon = rotateRing(zoneRing(zone), angleDeg, center)
      if (!polygon) return '轮廓退化，无法旋转'
      const problem = ringProblem(polygon)
      if (problem) return problem
      const factor = zone.reviewUnit === 'mm' ? -1 : 1
      const obstacles = (zone.obstacles || []).map(obstacle => {
        const ring = rotateRing(obstacleRing(zone, obstacle), angleDeg, center)
        if (!ring) return obstacle
        return { ...obstacle, geometry: { ...obstacle.geometry, outer: ring.map(([x, y]): [number, number] => [x, y * factor]) } }
      })
      // 泡泡图实际轮廓、标准形状控制框与旧椭圆控制框共用同一中心点变换，避免旋转后漂移。传入 center 时所有子对象绕同一中心，缺省保持各区域自身质心。
      const rad = angleDeg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad)
      const layoutRegions = (zone.layoutRegions || []).map(region => {
        const ring = layoutRegionRing(zone, region)
        const regionCenter = center ?? polygonCentroid({ type: 'POLYGON', coordinateSystem: 'SOURCE_PAGE', outer: ring, outerVertexIds: [], holes: [], holeVertexIds: [] })
        if (!regionCenter) return region
        return transformLayoutRegionGeometry(region, ([x, y]) => {
          const canvasY = y * factor
          return [
            regionCenter.x + (x - regionCenter.x) * cos - (canvasY - regionCenter.y) * sin,
            (regionCenter.y + (x - regionCenter.x) * sin + (canvasY - regionCenter.y) * cos) * factor,
          ]
        })
      })
      const centroid = center ?? polygonCentroid({ type: 'POLYGON', coordinateSystem: 'SOURCE_PAGE', outer: zoneRing(zone), outerVertexIds: [], holes: [], holeVertexIds: [] })
      const facilities = (zone.facilities || []).map(facility => {
        if (!centroid) return facility
        const points = facilityCanvasPoints(zone, facility).map(([x, y]): [number, number] => [centroid.x + (x - centroid.x) * cos - (y - centroid.y) * sin, centroid.y + (x - centroid.x) * sin + (y - centroid.y) * cos])
        return { ...facility, pointsMm: points.map(([x, y]): [number, number] => [x, y * factor]) }
      })
      if (zone.reviewUnit === 'mm') {
        const layoutProblem = zoneLayoutProblem({ ...zone, polygon, obstacles })
        if (layoutProblem) return layoutProblem
      }
      const bounds = polygonBoundsMm(polygon)!
      return this.updateReviewZone(zone, {
        polygon, obstacles, layoutRegions, facilities, x: bounds.minX, y: bounds.minY, w: bounds.maxX - bounds.minX, h: bounds.maxY - bounds.minY,
        actualWidthMm: zone.reviewUnit === 'mm' ? bounds.maxX - bounds.minX : undefined,
        actualDepthMm: zone.reviewUnit === 'mm' ? bounds.maxY - bounds.minY : undefined,
        geometrySource: 'manual_geometry',
      }, clearIds)
    },

    saveZoneObstacle(zoneId: string, obstacle: SpatialObstacle) {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.annotationsLockedForZone(zoneId)) return '已锁定标注，请先开锁'
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone || obstacle.spaceId !== zoneId) return '建筑约束归属无效'
      if (zone.locked) return '已锁定，请先解锁后再修改建筑约束'
      if (obstacle.kind === 'DOOR_OPENING' && !doorOpeningHasMinimumLength(obstacle)) return `门洞长度不能小于 ${MIN_DOOR_OPENING_LENGTH_MM} mm`
      const obstacles = zone.obstacles?.some(item => item.obstacleId === obstacle.obstacleId)
        ? zone.obstacles.map(item => item.obstacleId === obstacle.obstacleId ? obstacle : item)
        : [...(zone.obstacles || []), obstacle]
      const problem = zoneLayoutProblem({ ...zone, obstacles })
      if (problem) return problem
      const stayInDesign = this.canvasMode === 'design' && this.designZoneId === zoneId
      this.updateObject(zoneId, { obstacles } as Partial<ZoneObject>)
      if (stayInDesign && this.canEnterZoneLayout(zoneId)) {
        this.canvasMode = 'design'
        this.designZoneId = zoneId
      }
      return null
    },

    removeZoneObstacle(zoneId: string, obstacleId: string) {
      if (!canEditFloor(this.workspaceId) || this.annotationsLockedForZone(zoneId)) return false
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone || !zone.obstacles?.some(item => item.obstacleId === obstacleId)) return false
      if (zone.locked) return false
      const stayInDesign = this.canvasMode === 'design' && this.designZoneId === zoneId
      this.updateObject(zoneId, { obstacles: zone.obstacles.filter(item => item.obstacleId !== obstacleId) } as Partial<ZoneObject>)
      if (stayInDesign && this.canEnterZoneLayout(zoneId)) {
        this.canvasMode = 'design'
        this.designZoneId = zoneId
      }
      return true
    },

    /** GEOM-016 布置区几何变化使本空间排版确认失效（不改空间复核确认，reviewConfirmation 由服务端快照管理）。 */
    _invalidateZoneLayoutForRegions(zoneId: string) {
      this._invalidateZoneLayoutConfirmation(zoneId)
    },

    /** 使本空间排版确认失效但不退出设计页，供消防净空等规则性标注变更后复核受影响排版。 */
    _invalidateZoneLayoutConfirmation(zoneId: string) {
      this.objects.forEach(object => {
        if (object.kind === 'furniture' && object.zoneId === zoneId) object.layoutConfirmed = false
      })
    },

    /** GEOM-016 保存/更新单个布置区（绘制、拖动、顶点编辑提交）：完整校验（含须在空间净轮廓内）后落库。 */
    saveZoneLayoutRegion(zoneId: string, region: LayoutRegion): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.annotationsLockedForZone(zoneId)) return '已锁定标注，请先开锁'
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone || region.spaceId !== zoneId) return '布置区归属无效'
      if (zone.locked) return '已锁定，请先解锁后再修改布置区'
      const measured = measureLayoutRegionWallOffsets(zone, region)
      const problem = layoutRegionProblem(zone, measured)
      if (problem) return problem
      const layoutRegions = zone.layoutRegions?.some(item => item.regionId === region.regionId)
        ? zone.layoutRegions.map(item => item.regionId === region.regionId ? measured : item)
        : [...(zone.layoutRegions || []), measured]
      this.updateObject(zoneId, { layoutRegions } as Partial<ZoneObject>)
      this._invalidateZoneLayoutForRegions(zoneId)
      return null
    },

    /**
     * GEOM-016 布置区列表操作（改名/设主/启用/显隐/删除）：几何仅做轮廓级校验；
     * 空间几何变化造成的越界区允许保留并由 UI 标记「需人工修复」（B1.6），不静默裁切或删除。
     * 启用集合或多边形实际变化时才使排版确认失效；改名/显隐/设主不失效。
     */
    updateZoneLayoutRegions(zoneId: string, layoutRegions: LayoutRegion[]): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.annotationsLockedForZone(zoneId)) return '已锁定标注，请先开锁'
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone) return '空间不存在'
      if (zone.locked) return '已锁定，请先解锁后再修改布置区'
      if (layoutRegions.some(region => region.spaceId !== zoneId)) return '布置区归属无效'
      for (const region of layoutRegions) {
        const problem = ringProblem(layoutRegionRing(zone, region))
        if (problem) return '布置区' + problem
      }
      const signature = (regions: LayoutRegion[]) => JSON.stringify((regions || []).filter(region => region.enabled).map(region => region.polygonMm).sort())
      const changed = signature(zone.layoutRegions || []) !== signature(layoutRegions)
      this.updateObject(zoneId, { layoutRegions } as Partial<ZoneObject>)
      if (changed) this._invalidateZoneLayoutForRegions(zoneId)
      return null
    },

    /** GEOM-018 保存/更新设施标注（校验通过才落库）；提示型对象不失效排版，唯消防净空确认/调整使受影响排版确认失效。 */
    saveZoneFacility(zoneId: string, facility: SpatialFacility): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '画布正在保存，请稍后重试'
      if (this.annotationsLockedForZone(zoneId)) return '已锁定标注，请先开锁'
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone || facility.spaceId !== zoneId) return '设施标注归属无效'
      if (zone.locked) return '已锁定，请先解锁后再修改设施标注'
      const problem = facilityProblem(zone, facility)
      if (problem) return problem
      const previous = zone.facilities?.find(item => item.facilityId === facility.facilityId)
      const bindingChanged = fireClearanceBindingSignature(zone, previous) !== fireClearanceBindingSignature(zone, facility)
      const facilities = zone.facilities?.some(item => item.facilityId === facility.facilityId)
        ? zone.facilities.map(item => item.facilityId === facility.facilityId ? facility : item)
        : [...(zone.facilities || []), facility]
      this.objectUpdate(() => {
        zone.facilities = facilities
        if (bindingChanged) this._invalidateZoneLayoutConfirmation(zoneId)
      })
      return null
    },

    removeZoneFacility(zoneId: string, facilityId: string): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      if (this.canvasCartBusy) return '画布正在保存，请稍后重试'
      if (this.annotationsLockedForZone(zoneId)) return '已锁定标注，请先开锁'
      const zone = this.zones.find(item => item.id === zoneId)
      const removed = zone?.facilities?.find(item => item.facilityId === facilityId)
      if (!zone || !removed) return '设施标注不存在'
      if (zone.locked) return '已锁定，请先解锁后再修改设施标注'
      const bindingChanged = fireClearanceBindingSignature(zone, removed) !== null
      this.objectUpdate(() => {
        zone.facilities = zone.facilities?.filter(item => item.facilityId !== facilityId)
        if (bindingChanged) this._invalidateZoneLayoutConfirmation(zoneId)
      })
      return null
    },

    async calibrateReviewPage(referenceDistance: number, lengthMm: number, excludedZoneIds: string[] = [], clearIds: string[] = []) {
      if (!Number.isFinite(referenceDistance) || !Number.isFinite(lengthMm)
        || referenceDistance <= 0 || lengthMm <= 0) return '校准需要有效的参考点和实际长度'
      const drawing = this.files[0]
      if (!drawing) return '当前楼层没有可校准的底图'
      const planMatchesDrawing = !!this.floorPlan && drawingMatchesPlan(drawing, this.floorPlan)
      if (drawingFileKind(drawing.name) !== 'IMAGE' && !planMatchesDrawing) {
        return '当前楼层没有可校准的底图'
      }
      if (!drawing.drawingId && !planMatchesDrawing) return '底图缺少标识，无法保存校准，请重新上传'
      const matchedPlan = planMatchesDrawing ? this.floorPlan : null
      const basis = resolveReviewDrawingBasis(drawing, matchedPlan)
      const currentDrawingId = currentCalibrationDrawingId(drawing, matchedPlan)
      const factor = lengthMm / referenceDistance
      const excluded = new Set(excludedZoneIds)
      // 首次校准必须换算当前底图的全部源坐标空间；其他底图或独立空间不在此列。
      if (!basis.calibrated && this.zones.some(zone =>
        excluded.has(zone.id) && zoneCalibrationScale(
          zone, basis, 1, zoneFollowsCalibrationDrawing(zone, drawing, matchedPlan),
        ).convert)) {
        return '首次校准必须统一应用到全部空间'
      }
      const trace = drawing.trace?.id === this.floorPlan?.analysisId ? drawing.trace : undefined
      const prevScale = basis.mmPerSourceUnit
      const nextScale = prevScale * factor
      if (!Number.isFinite(nextScale) || nextScale <= 0) return '无效的校准比例'
      const affected = this.zones.filter(zone => !excluded.has(zone.id))
      const targets = affected
        .map(zone => ({
          zone,
          scale: zoneCalibrationScale(zone, basis, nextScale, zoneFollowsCalibrationDrawing(zone, drawing, matchedPlan)),
        }))
        .filter(entry => entry.scale.convert)
      const geometryTargets = targets.filter(entry => entry.scale.geometryChanged)
      const lockedZone = geometryTargets.find(entry => entry.zone.locked)?.zone
      if (lockedZone) return `「${lockedZone.name}」已锁定，请先解锁后再校准`
      const changes = geometryTargets.map(({ zone, scale }) => {
        const ring = zoneRing(zone)
        const { oldZoneScale, zoneFactor } = scale
        const polygon = ring.map(([x, y]): [number, number] => [x * zoneFactor, y * zoneFactor])
        return { id: zone.id, ring, oldZoneScale, zoneFactor, polygon, bounds: polygonBoundsMm(polygon) }
      })
      if (changes.some(change => !change.bounds || ringProblem(change.polygon))) return '校准后空间轮廓无效，请调整校准长度'
      const draftChanges = new Map(changes.map(change => [change.id, change]))
      const targetIds = new Set(targets.map(entry => entry.zone.id))
      return this.commitReviewGeometry(canvas => {
        const draftDrawing = canvas.files[0]
        const tracePlan = trace && draftDrawing ? tracePlanForFile({ ...draftDrawing, trace: { ...trace, mmPerSourceUnit: nextScale } }) : null
        if (draftDrawing) {
          canvas.files = canvas.files.map((file, index) => index === 0
            ? {
                ...file,
                trace: trace ? { ...trace, mmPerSourceUnit: nextScale } : file.trace,
                reviewCalibration: file.drawingId ? { version: 1 as const, drawingId: file.drawingId, mmPerSourceUnit: nextScale } : file.reviewCalibration,
              }
            : file)
          if (tracePlan) canvas.floorPlan = tracePlan
          else if (canvas.floorPlan && draftDrawing && drawingMatchesPlan(draftDrawing, canvas.floorPlan)) {
            canvas.floorPlan = {
              ...canvas.floorPlan,
              unitResolution: {
                ...((canvas.floorPlan.unitResolution as Record<string, unknown>) || {}),
                canonicalUnit: 'mm',
                confirmed: true,
                mmPerUnit: nextScale,
              },
            }
          }
        }
        canvas.objects.forEach(zone => {
          if (zone.kind !== 'zone') return
          if (targetIds.has(zone.id) && currentDrawingId) zone.calibrationDrawingId = currentDrawingId
          const change = draftChanges.get(zone.id)
          if (!change) {
            if (targetIds.has(zone.id)) zone.mmPerSourceUnit = nextScale
            return
          }
          const { ring, oldZoneScale, zoneFactor, polygon, bounds } = change
          if (!zone.sourcePolygon) zone.sourcePolygon = ring.map(([x, y]) => [x / oldZoneScale, y / oldZoneScale])
          zone.polygon = polygon
          zone.obstacles?.forEach(obstacle => { obstacle.geometry.outer = obstacle.geometry.outer.map(([x, y]) => [x * zoneFactor, y * zoneFactor]) })
          // 布置区/设施与障碍同比例换算（GEOM-016/018）；旧量测随几何变化清除。
          zone.layoutRegions = zone.layoutRegions?.map(region => transformLayoutRegionGeometry(region, ([x, y]) => [x * zoneFactor, y * zoneFactor]))
          zone.facilities?.forEach(facility => { facility.pointsMm = facility.pointsMm.map(([x, y]) => [x * zoneFactor, y * zoneFactor]) })
          if (bounds) Object.assign(zone, { x: bounds.minX, y: bounds.minY, w: bounds.maxX - bounds.minX, h: bounds.maxY - bounds.minY, actualWidthMm: bounds.maxX - bounds.minX, actualDepthMm: bounds.maxY - bounds.minY })
          zone.mmPerSourceUnit = nextScale
          zone.reviewUnit = 'mm'
          zone.pixelToMeter = 0.001
          zone.confirmed = false
          zone.confirmedAt = undefined
          invalidateSpaceReview(zone)
          invalidateCanvasZoneLayout(canvas, zone.id)
        })
      }, { clearIds: clearIds.filter(id => draftChanges.has(id)), reviewAll: changes.length > 0 })
    },

    /** 确认排版前的具体阻塞原因（越界/压占通道/目标人数等）；null 表示可确认。 */
    layoutConfirmProblem(zoneId: string): string | null {
      const items = this.objects.filter((o): o is FurnitureObject => o.kind === 'furniture' && o.zoneId === zoneId)
      const zone = this.zones.find(zone => zone.id === zoneId)
      if (!zone) return '空间不存在'
      const zoneBlocker = this.zoneLayoutBlocker(zoneId)
      if (zoneBlocker) return zoneBlocker
      if (!items.length) return '当前空间还没有已放置家具'
      const mixed = zone.layoutPreferences?.mixed
      const problem = confirmedLayoutProblem(zone, items) || (mixed ? mixedPlacementProblem(zone, items, mixed.spacing) : null)
      if (problem) return problem
      if (mixed) {
        const preferences = zone.layoutPreferences!
        if (preferences.objective === 'fixed-quantity') {
          const count = mixedOfficeUnits(items)
          return count < (preferences.fixedQuantity || 0) ? `目标 ${preferences.fixedQuantity} 套，当前仅 ${count} 套` : null
        }
        const count = mixedOfficeSeats(items)
        return preferences.objective !== 'max-capacity' && count < preferences.targetSeats ? `目标 ${preferences.targetSeats} 人，当前仅 ${count} 个办公工位` : null
      }
      const target = zone.layoutPreferences?.targetSeats || 0
      const seats = confirmedArrangementSeatCount(items)
      if (target && seats < target) return `目标 ${target} 人，当前仅 ${seats} 座，请增加工位或调整目标人数`
      return null
    },

    layoutReviewWarning(zoneId: string): string | null {
      const zone = this.zones.find(item => item.id === zoneId)
      return zone ? confirmedLayoutWarning(zone, this.furnitureForZone(zoneId)) : null
    },

    confirmLayout(zoneId: string) {
      if (!canEditFloor(this.workspaceId)) return false
      if (this.zoneLockedProblem(zoneId, '确认排版')) return false
      if (this.layoutConfirmProblem(zoneId)) return false
      this.objectUpdate(() => {
        for (const o of this.objects) {
          if (o.kind === 'furniture' && o.zoneId === zoneId) {
            ;(o as FurnitureObject).layoutConfirmed = true
          }
        }
      })
      return true
    },

    unconfirmLayout(zoneId: string) {
      if (!canEditFloor(this.workspaceId)) return
      if (this.zoneLockedProblem(zoneId, '取消确认排版')) return
      // Skip the undo snapshot when nothing would change; otherwise clearing a layout needs two undos (the second entry is a redundant post-clear state).
      if (!this.objects.some(o => o.kind === 'furniture' && o.zoneId === zoneId && (o as FurnitureObject).layoutConfirmed)) return
      this.objectUpdate(() => {
        for (const o of this.objects) {
          if (o.kind === 'furniture' && o.zoneId === zoneId) {
            ;(o as FurnitureObject).layoutConfirmed = false
          }
        }
      })
    },

    setFloorPlan(floorPlan: FloorPlanAnalysisResponse | null) {
      this.floorPlan = floorPlan
      this.floorPlanError = null
    },

    async loadFloorPlan(analysisId: string) {
      this.floorPlanLoading = true
      this.floorPlanError = null
      try {
        const api = useFloorPlanApi()
        const res = await api.getFloorPlan(analysisId)
        return res
      } catch (e: any) {
        this.floorPlanError = e.message || '加载户型图失败'
        console.warn('加载户型图失败', e)
      } finally {
        this.floorPlanLoading = false
      }
    },

    async confirmFloorPlanRooms(analysisId: string, request: import('~/types/floorPlan').FloorPlanConfirmRequest) {
      this.floorPlanLoading = true
      try {
        const api = useFloorPlanApi()
        const res = await api.confirmFloorPlanRooms(analysisId, request)
        this.floorPlan = res
      } catch (e: any) {
        this.floorPlanError = e.message || '确认空间失败'
        throw e
      } finally {
        this.floorPlanLoading = false
      }
    },

    clearFloorPlan() {
      this.floorPlan = null
      this.floorPlanError = null
    },

    importFloorPlanToZones(snapshot?: FloorPlanAnalysisResponse) {
      const source = snapshot || this.floorPlan
      if (!source || recognitionRunning(source) || source.status === 'failed' || !source.rooms?.length) return
      const drawing = this.files[0]
      if (tracePlanForFile(drawing)) return
      const plan = { ...source, sourceDrawingId: source.sourceDrawingId
        || (drawing?.analysisId === source.analysisId ? drawing.drawingId : undefined)
        || (this.floorPlan?.analysisId === source.analysisId ? this.floorPlan.sourceDrawingId : undefined) }
      const replacingDrawing = !!this.floorPlan && this.floorPlan.analysisId !== plan.analysisId && (
        !!plan.sourceDrawingId && plan.sourceDrawingId !== this.floorPlan.sourceDrawingId
        || !!plan.sourceName && !!this.floorPlan.sourceName && plan.sourceName !== this.floorPlan.sourceName)
      // Restore source metadata after loading the saved canvas, without replacing its design geometry.
      const existing = this.zones.filter(zone => zone.sourceAnalysisId === plan.analysisId)
      if (existing.length) {
        const sourceRevision = plan.analysisRevision || 1
        const previous = this.floorPlan?.analysisId === plan.analysisId ? this.floorPlan : null
        const matchingRevision = existing.every(zone => (zone.sourceAnalysisRevision ?? previous?.analysisRevision ?? 1) === sourceRevision)
        if (matchingRevision) {
          if (drawing && !drawing.analysisId && drawing.drawingId && drawing.drawingId === plan.sourceDrawingId) {
            drawing.analysisId = plan.analysisId
          }
          if (drawing?.analysisId === plan.analysisId) drawing.appliedAnalysisId = plan.analysisId
          this.setFloorPlan(plan)
          this.saveLocal()
        } else this.floorPlanError = '来源识别版本已变化，已保留当前编辑；请核对新版本后重新导入，不自动替换底图'
        return
      }
      const calibrationDrawingId = plan.inputMode !== 'manual' && drawing && drawingMatchesPlan(drawing, plan)
        ? currentCalibrationDrawingId(drawing, plan)
        : undefined
      const newZones = preserveManualFunctionalZones(recognizedZones(plan, calibrationDrawingId), this.zones, plan, this.floorPlan)
      this.objectUpdate(() => {
        this.floorPlan = plan
        this.floorPlanError = null
        if (drawing && !drawing.analysisId && drawing.drawingId && drawing.drawingId === plan.sourceDrawingId) {
          drawing.analysisId = plan.analysisId
        }
        if (drawing?.analysisId === plan.analysisId) drawing.appliedAnalysisId = plan.analysisId
        this.objects = replacingDrawing ? [] : this.objects.filter((o) => o.kind !== 'zone')
        this.objects.forEach(object => { if (object.kind === 'furniture') object.layoutConfirmed = false })
        this.objects.push(...newZones)
        this.spaceTemplate = null
        this.spaceTemplateDirty = true
        this.activeZoneId = null
        this.canvasMode = 'overview'
        this.designZoneId = null
        this.blank = false
      })
    },


    async addToCart(productId: string) {
      const product = this.products.find((p) => p.id === productId) || SAMPLE_PRODUCTS.find((p) => p.id === productId)
      if (!product) return
      const zone = this.activeZone
      const existing = this.cart.find((c) => c.productId === productId && c.zoneId === (zone?.id || null))
      if (existing) {
        existing.qty++
        if (this.apiReady) {
          try {
            await useOfficeApi().updateCartItemQty(existing.id, existing.qty, this.workspaceId)
          } catch (e) {
            console.warn('更新购物车失败', e)
          }
        }
      } else {
        const item: CartItem = {
          id: uid('line'),
          productId,
          zoneId: zone?.id || null,
          zoneName: zone?.name || '未分区',
          qty: 1,
        }
        if (this.apiReady) {
          try {
            const saved = await useOfficeApi().addCartItem(item, this.workspaceId)
            item.id = saved.id
          } catch (e) {
            console.warn('添加购物车失败', e)
          }
        }
        this.cart.push(item)
      }
      this.saveLocal()
    },

    addComboToCart(comboId: string) {
      const allCombos = this.combos.length ? this.combos : SAMPLE_COMBOS
      const combo = allCombos.find((c) => c.id === comboId)
      if (!combo) return
      const zone = this.activeZone
      for (const item of combo.items) {
        const product = this.products.find((p) => p.id === item.productId) || SAMPLE_PRODUCTS.find((p) => p.id === item.productId)
        if (!product) continue
        for (let i = 0; i < item.qty; i++) {
          const cartItem: CartItem = {
            id: uid('line'),
            productId: item.productId,
            zoneId: zone?.id || null,
            zoneName: zone?.name || '未分区',
            qty: 1,
            comboId,
          }
          if (this.apiReady) {
            try {
              useOfficeApi().addCartItem(cartItem, this.workspaceId).then((saved) => { cartItem.id = saved.id }).catch(() => {})
            } catch (e) {
              console.warn('添加购物车失败', e)
            }
          }
          this.cart.push(cartItem)
        }
      }
      this.saveLocal()
    },

    async setCartQuantity(lineIds: string[], quantity: number) {
      const { workspaceId, schemeToken } = this
      const { storageScope } = useAuth()
      const scope = storageScope.value
      const isCurrent = () => this.workspaceId === workspaceId && this.schemeToken === schemeToken
        && storageScope.value === scope
      await enqueueCartMutation(async () => {
        if (!isCurrent() || !canEditFloor(workspaceId)) throw new Error('当前楼层或编辑权限已变化，请刷新后重试')
        if (!this.apiReady) throw new Error('楼层服务暂不可用，请稍后重试')

        const ids = new Set(lineIds.map(currentCartLineId))
        const lines = this.cart.filter(line => ids.has(currentCartLineId(line.id)))
        if (!lines.length || lines.length !== ids.size) throw new Error('商品清单已变化，请刷新后重试')
        const currentQuantity = lines.reduce((sum, line) => sum + line.qty, 0)
        const changes: Array<{ lineId: string, qty: number }> = []
        if (quantity > currentQuantity) {
          changes.push({ lineId: lines[0]!.id, qty: lines[0]!.qty + quantity - currentQuantity })
        } else {
          // 同规格可能合并显示多条清单行。先扣后加入的行，保留最早的已有引用。
          let remaining = currentQuantity - quantity
          for (const line of [...lines].reverse()) {
            if (!remaining) break
            const reduction = Math.min(line.qty, remaining)
            changes.push({ lineId: line.id, qty: line.qty - reduction })
            remaining -= reduction
          }
        }

        const api = useOfficeApi()
        const saved = new Map<string, CartItem | null>()
        try {
          for (const { lineId, qty } of changes) {
            if (!isCurrent()) throw new Error('当前楼层或房间方案已变化，请刷新后重试')
            const serverId = currentCartLineId(lineId)
            if (qty === 0) {
              await api.deleteCartItem(serverId, workspaceId, schemeToken)
              saved.set(serverId, null)
            } else {
              const updated = await api.updateCartItemQty(serverId, qty, workspaceId, schemeToken)
              if (!updated) throw new Error('商品清单已变化，请刷新后重试')
              saved.set(serverId, updated)
            }
          }
        } finally {
          if (isCurrent() && saved.size) {
            this.cart = this.cart.flatMap(line => {
              const id = currentCartLineId(line.id)
              if (!saved.has(id)) return [line]
              const updated = saved.get(id)
              return updated ? [updated] : []
            })
            this.saveLocal()
          }
        }
      })
    },

    saveCustomModule(input: OfficeModuleInput, id?: string): CustomOfficeModule | string {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const problem = moduleInputProblem(input)
      if (problem) return problem
      if (id && !this.customModules.some(module => module.id === id)) return '此自定义模块已移除，请重新新增'
      if (this.customModules.some(module => module.id !== id && module.name === input.name.trim())) return '已有同名自定义模块，请使用不同名称'
      const module = customModuleDefinition(id || uid('UMOD'), input)
      if (!module) return '模块资料无效'
      this.customModules = [...this.customModules.filter(item => item.id !== module.id), module]
      this.furniturePlacement = null
      this.saveLocal()
      return module
    },

    removeCustomModule(id: string) {
      if (!canEditFloor(this.workspaceId)) return false
      if (!this.customModules.some(module => module.id === id)) return false
      this.customModules = this.customModules.filter(module => module.id !== id)
      this.furniturePlacement = null
      this.saveLocal()
      return true
    },

    restoreCustomModule(module: CustomOfficeModule) {
      if (!canEditFloor(this.workspaceId)) return false
      const restored = customModuleDefinition(module.id, module)
      if (!restored || this.customModules.some(item => item.id === restored.id || item.name === restored.name)) return false
      this.customModules.push(restored)
      this.saveLocal()
      return true
    },

    copyZoneChannel(zoneId: string, channelId: string): boolean {
      if (!canEditFloor(this.workspaceId)) return false
      const zone = this.zones.find(zone => zone.id === zoneId)
      const source = zone?.layoutPreferences?.channels?.find(channel => channel.id === channelId)
      if (!zone || !source || this.canvasMode !== 'design' || this.designZoneId !== zoneId || !this.canEnterZoneLayout(zoneId)) return false
      this.furnitureClipboard = null
      this.channelClipboard = { zoneId, sourceId: source.id, channel: { ...source } }
      this.channelPlacement = null
      return true
    },

    beginChannelPlacement(zoneId: string): boolean {
      if (!canEditFloor(this.workspaceId)) return false
      const copied = this.channelClipboard
      if (!copied || copied.zoneId !== zoneId || this.canvasMode !== 'design' || this.designZoneId !== zoneId || !this.canEnterZoneLayout(zoneId)) return false
      this.cancelFurniturePlacement()
      this.obstaclePlacement = null
      this.channelPlacement = { zoneId, sourceId: copied.sourceId, channel: { ...copied.channel } }
      return true
    },

    cancelChannelPlacement() { this.channelPlacement = null },

    copyZoneObstacle(zoneId: string, obstacleId: string): boolean {
      if (!canEditFloor(this.workspaceId)) return false
      const zone = this.zones.find(zone => zone.id === zoneId)
      const source = zone?.obstacles?.find(obstacle => obstacle.obstacleId === obstacleId)
      if (!zone || !source || source.kind !== 'COLUMN' || zone.locked || this.canvasMode !== 'design' || this.designZoneId !== zoneId || !this.canEnterZoneLayout(zoneId)) return false
      this.obstacleClipboard = { zoneId, sourceId: source.obstacleId, obstacle: JSON.parse(JSON.stringify(source)) as SpatialObstacle }
      this.obstaclePlacement = null
      return true
    },

    beginObstaclePlacement(zoneId: string): boolean {
      if (!canEditFloor(this.workspaceId)) return false
      const copied = this.obstacleClipboard
      if (!copied || copied.zoneId !== zoneId || this.canvasMode !== 'design' || this.designZoneId !== zoneId || !this.canEnterZoneLayout(zoneId)) return false
      const zone = this.zones.find(item => item.id === zoneId)
      if (!zone || zone.locked) return false
      this.cancelFurniturePlacement()
      this.cancelChannelPlacement()
      this.obstaclePlacement = { zoneId, sourceId: copied.sourceId, obstacle: JSON.parse(JSON.stringify(copied.obstacle)) as SpatialObstacle }
      return true
    },

    cancelObstaclePlacement() { this.obstaclePlacement = null },

    beginFurniturePlacement(zoneId: string, templateId: string, widthMm: number, depthMm: number, spacing: OfficeLayoutSpacing = OFFICE_LAYOUT_SPACING): boolean {
      if (!canEditFloor(this.workspaceId)) return false
      if (this.zoneLockedProblem(zoneId, '添加家具')) return false
      if (!this.canEnterZoneLayout(zoneId) || this.canvasMode !== 'design' || this.designZoneId !== zoneId) return false
      if (![widthMm, depthMm].every(value => Number.isFinite(value) && value >= 10) || !Object.values(spacing).every(value => Number.isFinite(value) && value >= 0)) return false
      const template = this.customModules.find(module => module.id === templateId) || furnitureById.get(templateId)
      if (!template) return false
      if (!this.templateGeometryBlocker && !this.spaceTemplateCurrent && !this.enterDesign(zoneId)) return false
      this.channelPlacement = null
      this.obstaclePlacement = null
      this.furniturePlacement = { zoneId, template: { ...template }, widthMm, depthMm, rotation: 0, spacing: { ...spacing } }
      return true
    },

    cancelFurniturePlacement() { this.furniturePlacement = null },

    rotateFurniturePlacement() {
      if (this.furniturePlacement) this.furniturePlacement.rotation = ((this.furniturePlacement.rotation + 90) % 360) as 0 | 90 | 180 | 270
    },

    placeFurnitureAt(xMm: number, yMm: number): string | null {
      if (!canEditFloor(this.workspaceId)) return '当前为只读查看模式'
      const draft = this.furniturePlacement
      const zone = this.zones.find(zone => zone.id === draft?.zoneId)
      if (!draft || !zone || this.designZoneId !== zone.id || this.canvasMode !== 'design' || !this.canEnterZoneLayout(zone.id)) return '请重新选择当前空间的模块'
      if (zone.locked) return '已锁定，请先解锁后再添加家具'
      if (!this.templateGeometryBlocker && !this.spaceTemplateCurrent) return '空间已修改，请重新开始添加'
      const candidate = manualOfficeFurniture(draft, xMm, yMm)
      const problem = officePlacementHardProblem(zone, candidate, this.furnitureForZone(zone.id), draft.spacing)
      if (problem) return problem
      const item = identifyManualFurniture(candidate)
      if (this.spaceTemplate?.templateId) {
        item.spaceTemplateId = this.spaceTemplate.templateId
        item.templateSpaceId = zone.id
      }
      const planKey = this.productFurniturePlanKey(zone.id)
      const radialLocks = new Set(readFurnitureProductLocks(useAuth().storageScope.value, this.workspaceId)[planKey] || [])
      const plan = planManualFurniturePlacement(this.furnitureForZone(zone.id), item, uid, radialLocks)
      const updatesById = new Map(plan.updates.map(entry => [entry.id, entry]))
      const placed = plan.additions.find(entry => entry.id === item.id)
        || plan.updates.find(entry => entry.furnitureTemplateId.startsWith('desk-pair') || entry.furnitureTemplateId.startsWith('desk-l-pair')) || item
      this.objectUpdate(() => {
        this.furnitureForZone(zone.id).forEach(furniture => {
          const next = updatesById.get(furniture.id)
          if (next) Object.assign(furniture, next)
          furniture.layoutConfirmed = false
        })
        this.lastManualFurnitureEdit = { zoneId: zone.id, at: Date.now() }
        this.objects.push(...plan.additions)
      })
      const placeWarning = officePlacementSoftWarning(zone, placed, draft.spacing)
      return placeWarning ? `已放置；提示：${placeWarning}，确认排版时会被拦截` : null
    },

    clearFurniture(zoneId: string) {
      if (!canEditFloor(this.workspaceId)) return
      if (this.zoneLockedProblem(zoneId, '清空家具')) return
      const locked = furnitureLockedProblem(this.furnitureForZone(zoneId), '清空家具')
      if (locked) {
        useNotify().notify({ type: 'warning', scopeId: 'canvas-board', message: locked })
        return
      }
      this.cancelFurniturePlacement()
      const cleared = this.furnitureForZone(zoneId)
      if (cleared.length) this.lastManualFurnitureEdit = { zoneId, at: Date.now() }
      const { nextCart, toDelete, toUpdate } = planCartLineReduction(this.cart, cleared)
      const workspaceId = this.workspaceId
      this.objectUpdate(() => {
        this.objects = this.objects.filter((o) => !(o.kind === 'furniture' && o.zoneId === zoneId))
        this.cart = nextCart
      })
      if (this.apiReady) syncCartLineReductions(toDelete, toUpdate, workspaceId, this.schemeToken)
    },

    updateZoneChannels(zoneId: string, channels: LayoutChannel[], fromReview = false) {
      if (!canEditFloor(this.workspaceId) || this.canvasCartBusy || this.annotationsLockedForZone(zoneId)) return false
      const zone = this.zones.find(zone => zone.id === zoneId)
      if (!zone || zone.locked) return false
      if (fromReview) {
        if (this.canvasMode !== 'overview' || zone.reviewUnit !== 'mm' || zoneLayoutProblem(zone)) return false
      } else if (this.canvasMode !== 'design' || this.designZoneId !== zoneId || !this.canEnterZoneLayout(zoneId)) return false
      // 通道（含净距）钳制在空间包围盒内，不允许拖出或输入到空间外。
      const clamped = clampChannelsToZone(zone, channels)
      this.objectUpdate(() => {
        zone.layoutPreferences = { ...zone.layoutPreferences, channels: JSON.parse(JSON.stringify(clamped)) }
        this.furnitureForZone(zoneId).forEach(item => { item.layoutConfirmed = false })
      })
      return true
    },

    applyLayoutProposal(zoneId: string, proposal: LayoutProposal, preferences: LayoutPreferences) {
      if (!canEditFloor(this.workspaceId)) return false
      const zone = this.zones.find(zone => zone.id === zoneId)
      if (!zone || this.canvasMode !== 'design' || this.designZoneId !== zoneId || !this.canEnterZoneLayout(zoneId)) return false
      if (zone.locked) return false
      const existing = this.furnitureForZone(zoneId)
      const replacingLocked = existing.filter(item => item.locked && proposal.replaceIds.includes(item.id))
      if (furnitureLockedProblem(replacingLocked, '替换排版家具')) {
        useNotify().notify({ type: 'warning', scopeId: 'canvas-board', message: '已锁定，请先解锁后再替换排版家具' })
        return false
      }
      if (proposal.sourceKey !== layoutSourceKey(zone, existing) || proposal.problem || !proposal.furniture.length) return false
      const chosenFurniture = proposal.furniture
      if (new Set(chosenFurniture.map(item => item.id)).size !== chosenFurniture.length) return false
      const retained = existing.filter(item => !proposal.replaceIds.includes(item.id))
      // 预览被手动调整后就是最终设计稿；只校验，不重新求解或重排。
      const finalFurniture = [...retained, ...chosenFurniture]
      if (confirmedLayoutProblem(zone, finalFurniture) || (preferences.mixed && mixedPlacementProblem(zone, finalFurniture, preferences.mixed.spacing))) return false
      this.cancelFurniturePlacement()
      if (!this.templateGeometryBlocker && !this.spaceTemplateCurrent && !this.enterDesign(zoneId)) return false
      this.objectUpdate(() => {
        const removedProducts = new Map<string, number>()
        for (const item of existing) if (proposal.replaceIds.includes(item.id) && item.productId) removedProducts.set(item.productId, (removedProducts.get(item.productId) || 0) + 1)
        this.objects = this.objects.filter(object => !proposal.replaceIds.includes(object.id))
        const usedIds = new Set(this.objects.map(object => object.id))
        const idFactory = (prefix: string) => {
          let id = uid(prefix)
          while (usedIds.has(id)) id = uid(prefix)
          usedIds.add(id)
          return id
        }
        for (const furniture of rekeyAppliedProposalFurniture(chosenFurniture, idFactory)) {
          this.objects.push({ ...furniture, ...(this.spaceTemplate?.templateId ? { spaceTemplateId: this.spaceTemplate.templateId, templateSpaceId: zoneId } : {}) })
        }
        zone.layoutPreferences = JSON.parse(JSON.stringify(preferences))
        this.furnitureForZone(zoneId).forEach(item => { item.layoutConfirmed = false })
        this.cart = this.cart.flatMap(item => {
          const removed = item.zoneId === zoneId ? removedProducts.get(item.productId) || 0 : 0
          if (!removed) return [item]
          const deduction = Math.min(item.qty, removed)
          removedProducts.set(item.productId, removed - deduction)
          return item.qty > deduction ? [{ ...item, qty: item.qty - deduction }] : []
        })
      })
      return true
    },

    layoutFurnitureTemplate(
      zoneId: string,
      templateId: string,
      widthMm: number,
      depthMm: number,
      arrangement: OfficeLayoutMode,
      spacing?: OfficeLayoutSpacing,
      meta?: OfficeLayoutSettingsMeta,
    ) {
      if (!this.canEnterZoneLayout(zoneId)) return false
      const zone = this.zones.find(zone => zone.id === zoneId)
      const template = this.customModules.find(module => module.id === templateId) || furnitureById.get(templateId)
      if (!zone || !template) return false
      if (zone.locked) return false
      if (furnitureLockedProblem(this.furnitureForZone(zoneId), '重新生成排版')) {
        useNotify().notify({ type: 'warning', scopeId: 'canvas-board', message: '已锁定，请先解锁后再重新生成排版' })
        return false
      }
      const placed = createTemplateFurniture(zone, template, widthMm, depthMm, arrangement, spacing, meta, zone.layoutPreferences?.seatClearanceMm)
      if (!placed.length) return false
      this.cancelFurniturePlacement()
      if (!this.templateGeometryBlocker && !this.spaceTemplateCurrent && !this.enterDesign(zoneId)) return false
      if (this.spaceTemplate?.templateId) placed.forEach(item => { item.spaceTemplateId = this.spaceTemplate!.templateId; item.templateSpaceId = zoneId })
      this.objectUpdate(() => {
        this.objects = this.objects.filter(object => !(object.kind === 'furniture' && object.zoneId === zoneId))
        this.objects.push(...placed)
      })
      return true
    },

    layoutFurniture(zoneId: string, productId: string, unitW: number, unitD: number, arrangement: string) {
      if (!this.canEnterZoneLayout(zoneId)) return
      const zone = this.zones.find((z) => z.id === zoneId)
      const product = this.products.find((p) => p.id === productId) || SAMPLE_PRODUCTS.find((p) => p.id === productId)
      if (!zone || !product) return
      if (zone.locked) return
      if (furnitureLockedProblem(this.furnitureForZone(zoneId), '重新生成排版')) {
        useNotify().notify({ type: 'warning', scopeId: 'canvas-board', message: '已锁定，请先解锁后再重新生成排版' })
        return
      }
      if (!this.templateGeometryBlocker && !this.spaceTemplateCurrent && !this.enterDesign(zoneId)) return
      const placed = createFurnitureObjects(zone, product.id, product.name, unitW, unitD, arrangement as any)
      if (this.spaceTemplate?.templateId) placed.forEach(item => { item.spaceTemplateId = this.spaceTemplate!.templateId; item.templateSpaceId = zoneId })
      this.objectUpdate(() => {
        this.objects = this.objects.filter((o) => !(o.kind === 'furniture' && o.zoneId === zoneId))
        for (const f of placed) {
          f.layoutConfirmed = false
        }
        this.objects.push(...placed)
      })
    },
  },
})
