<script setup lang="ts">
import { uid } from '~/utils/helpers'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { TONES } from '~/utils/sample'
import type { OfficeObject, ZoneObject, FurnitureObject } from '~/types/office'
import type { FloorPlanAnalysisResponse, FloorPlanDrawingBounds } from '~/types/floorPlan'
import { normalizePolygon, roomsBounds } from '~/utils/floorPlan'
import { layoutFurnitureName, manualOfficeFurniture, officePlacementHardProblem, officeFurnitureMoveProblem, officeFurnitureFootprint, officeFurnitureFootprintWithinRoom, OFFICE_MODULE_DRAG_TYPE } from '~/utils/officeManualPlacement'
import { furnitureOverlapPairs } from '~/utils/meetingFurnitureCollision'
import { snapFurnitureEdges, FURNITURE_SNAP_TOLERANCE_MM } from '~/utils/furnitureSnap'
import { officeFurnitureTemplateId, officeFurnitureShowsSeat } from '~/utils/officeFurniture'
import { chairActivityRect } from '~/utils/layoutPlanning'
import { deleteReferenceSelection, mixedPlacementProblem, referenceFurniture, rotateReferenceSelection } from '~/utils/mixedLayout'
import { catalogSelectionSlots, hasSelectedProduct, slotItemBadge } from '~/utils/catalogSelection'
import { layoutRectInsideRing } from '~/utils/officeAutoLayout'
import { canvasDrawingRect, canvasObjectsForView, canvasZoneBounds, fitCanvasZone, canvasPointerWorld, canvasWorldToScreen, canvasMirrorAxisForView, rotateCanvasVector, rectMatchesMarquee, CANVAS_ZOOM_MIN_PERCENT, CANVAS_ZOOM_MAX_PERCENT } from '~/utils/officeCanvasView'
import { MIN_DOOR_OPENING_LENGTH_MM, DEFAULT_SLIDING_DOOR_CLEARANCE_MM, MIN_SLIDING_DOOR_CLEARANCE_MM, MIN_DOUBLE_DOOR_LEAF_MM, validDoorOpeningLength, rectangleObstacle, moveObstacle, moveDoorOnWall, reshapeObstacle, obstacleExclusion, obstacleLabel, snapObstacleToZone, snapLineToZoneWall, windowLinePoints, windowOnWall, doorOpeningOnWall, doorOnWall, doubleDoorParts, doubleDoorOnWall, moveDoubleDoorOnWall, resizeDoubleDoor, flipDoubleDoorSide, swapDoubleDoorLeaves, slidingDoorParts, slidingDoorOnWall, moveSlidingDoorOnWall, resizeSlidingDoor, flipSlidingDoorSide, resizeDoorClearance, rotateDoorClearance, mirrorDoorClearance, duplicateObstacle, resizeWindowOnWall, lineOnZoneWall, wallObstacleDistances, moveWallObstacleByDistance } from '~/utils/spatial/obstacles'
import { exactWallClearanceMove, type OfficeClearanceDimension, type WallClearanceSide } from '~/utils/officeDimensionAnnotations'
import { snapAxisPoint } from '~/utils/spatial/reviewMeasure'
import type { SpatialObstacle, SpatialObstacleKind, LayoutRegion, SpatialFacility, SpatialFacilityKind } from '~/types/spatial'
import type { SchemeProductTarget } from '~/types/productScheme'
import { constrainSquareEnd, ellipseRingFromBounds, layoutRegionRing, layoutRegionControlRing, layoutRegionWorldRing, layoutRegionsForZone, layoutRegionDraftProblem, layoutRegionProblem, layoutRegionEdgeMeasurements, moveLayoutRegion, moveLayoutRegionVertex, resizeLayoutRegionRect, resizeLayoutRegionShape, resizeLayoutRegionShapeEdge, resizeLayoutRegionEllipse, toggleLayoutRegionShape, changeLayoutRegionShape, replaceLayoutRegionPolygon, layoutRegionColor, layoutRegionFillOpacity, layoutRegionBorderColor, layoutRegionBorderOpacity, layoutRegionBorderStyle, layoutRegionBorderWidth, nextLayoutRegionName, setPrimaryLayoutRegion, removeLayoutRegion } from '~/utils/spatial/layoutRegions'
import { FIRE_FACILITY_DEFAULT_CLEARANCE_MM, facilityCanvasPoints, facilityFootprintRing, facilityClearanceRing, facilityLabel, facilityShape, facilitiesForZone, isOutletKind, scaleOutletRectMm, resizeFacilityRectMm, isFixedIconFacility, fixedFacilityRingMm, facilityWallGuideInfo, pointWallGuides, snapPointToNearestZoneWall, facilityLayoutHints, fireClearanceState, fireClearanceStatusText, isConfirmedFireClearance } from '~/utils/spatial/facilities'
import { fireClearanceBindingSignature } from '~/utils/spatial/fireClearance'
import { planFurnitureArrayPreview, furnitureArrayOptionsProblem, type FurnitureArrayOptions } from '~/utils/furnitureArray'
import type { LayoutChannel, LayoutExclusion, LayoutPreview, LayoutReferenceEditing, LayoutReferenceMark } from '~/types/layoutPlanning'
import type { LayoutBlocker } from '~/utils/layoutConstraints'
import { channelRects, channelOffsetRange, channelTravelSpan, channelTravelDeltaRange, shiftChannelTravel, clampChannelTravelEndpoint, channelPlacementAt, duplicateChannelPlacement, CHANNEL_WIDTH_HINT_MM } from '~/utils/layoutChannels'
import { useCanvasSpacePan } from '~/composables/useCanvasSpacePan'
import { useAnnotationPolygonSketch } from '~/composables/useAnnotationPolygonSketch'
import type { NotifyType } from '~/composables/useNotify'
import LayoutRegionToolbar from './LayoutRegionToolbar.vue'
import FacilityGlyph from './FacilityGlyph.vue'
import type { MeasurementChannelEntry, MeasureKind, MeasureLinkObject } from '~/utils/objectMeasurements'
import { parseWallEdgeId, pointToSegmentDistanceMm, wallEdgeId } from '~/utils/objectMeasurements'
import { zoneRing, zoneLayoutProblem } from '~/utils/spatial/review'
import { assignAutoLayoutDeskGroups } from '~/utils/autoLayoutDeskGroups'
import { cloneReferenceEditing } from '~/utils/layoutReference'
import { canSetManualFurnitureMain, manualFurnitureGroupIds, manualFurnitureWholeGroupSelected } from '~/utils/manualFurnitureGroup'
import { combineProductGroups, expandProductGroupSelection, normalizeProductGroups, productGroupForSelection, productGroupIdsFor as findProductGroupIds, readFurnitureProductGroups, ungroupProductGroups, writeFurnitureProductGroups, type FurnitureProductGroup, type FurnitureProductGroupMap } from '~/utils/furnitureProductGroups'
import { rotateFurnitureItemsWithProductGroups, rotateProductGroupItems } from '~/utils/furnitureProductTransforms'
import { allProductLocked, anyProductLocked, lockProductIds, normalizeProductLocks, readFurnitureProductLocks, unlockProductIds, writeFurnitureProductLocks, type FurnitureProductLockMap } from '~/utils/furnitureProductLocks'
import { manualFurnitureGrowthHandles, manualFurnitureHasCombinationOptions, type ManualGrowthCombination, type ManualGrowthHandle, type ManualGrowthType } from '~/utils/manualFurnitureGrowth'
import { furnitureLockedProblem } from '~/utils/furnitureLock'

const notifyService = useNotify()
const canvasNotifyScope = 'canvas-board'
const furnitureDeletion = shallowRef<{ ids: string[]; notificationId: string } | null>(null)
function report(message: string | null, type: NotifyType) {
  if (message) notifyService.notify({ message, type, scopeId: canvasNotifyScope })
}

const store = useOfficeStore()
const recognitionGuard = useRecognitionGuard()
const props = defineProps<{
  showDimensions: boolean
  floorPlanImageUrl: string
  showUnderlay: boolean
  underlayOpacity: number
  showOutline: boolean
  showOriginal: boolean
  furnitureMenuEnabled?: boolean
  updatingScheme?: boolean
  readOnly?: boolean
  sizeRotationPreview?: { id: string; angle: number } | null
  productMatchActive?: boolean
  productMatchTargets?: SchemeProductTarget[]
  productMatchSelectedIds?: string[]
}>()
const emit = defineEmits<{
  editFurniture: [id: string, fromGroup: boolean]
  editSize: [id: string, anchor?: HTMLElement]
  editReferenceSize: [index: number, anchor?: HTMLElement]
  panChange: [active: boolean]
  dragChange: [active: boolean]
  productMatchCancel: []
  roomLayoutPasteConfirm: []
  roomLayoutPasteCancel: []
  replaceFurniture: [id: string]
  viewport: [viewport: { width: number; height: number }]
}>()
const productMatchById = computed(() => new Map((props.productMatchTargets || []).map(item => [item.moduleId, item])))
function productMatchState(id: string) {
  if (!props.productMatchActive) return ''
  const target = productMatchById.value.get(id)
  if (props.productMatchSelectedIds?.includes(id)) return target?.compatible ? 'selected' : 'unavailable'
  if (props.productMatchSelectedIds?.length) return 'muted'
  return target?.compatible && target.waiting ? 'match' : 'muted'
}
const layoutPreview = defineModel<LayoutPreview | null>('layoutPreview', { default: null })
const activePreview = computed(() => layoutPreview.value?.zoneId === store.designZoneId ? layoutPreview.value : null)
const referenceEditing = defineModel<LayoutReferenceEditing | null>('referenceEditing', { default: null })
const activeReference = computed(() => referenceEditing.value?.zoneId === store.designZoneId ? referenceEditing.value : null)
/** 测距期间挂起参考编辑，但保留一份只读快照；退出后恢复，避免识别家具突然消失。 */
const suspendedReference = ref<LayoutReferenceEditing | null>(null)
const viewRotation = defineModel<number>('viewRotation', { default: 0 })
const exactMarquee = useState<boolean>('space-canvas-exact-marquee', () => false)
const tool = defineModel<string>('tool', { default: 'select' })
const selectedId = defineModel<string | null>('selectedId')
const mode = defineModel<'overview' | 'design'>('mode', { default: 'overview' })
const snapEnabled = defineModel<boolean>('snapEnabled', { default: true })

const DEFAULT_W = 1540
const DEFAULT_H = 960
const WORLD_PADDING = 240

const canvasWindow = ref<HTMLDivElement | null>(null)
const canvasHeight = ref(0)
const viewportSize = ref({ width: 0, height: 0 })
const board = ref<HTMLDivElement | null>(null)
const drawPreview = ref<HTMLDivElement | null>(null)
const { spacePanHeld, onCanvasEnter, onCanvasLeave, holdSpace, takeSpacePan, releaseSpace, clearSpacePan } = useCanvasSpacePan()

const visibleObjects = computed(() => canvasObjectsForView(store.objects, mode.value, store.designZoneId))
const worldBounds = computed(() => {
  if (mode.value === 'design' && designZone.value) {
    const b = canvasZoneBounds(designZone.value)
    return { minX: b.minX - WORLD_PADDING, minY: b.minY - WORLD_PADDING, maxX: b.maxX + WORLD_PADDING, maxY: b.maxY + WORLD_PADDING, width: b.maxX - b.minX + WORLD_PADDING * 2, height: b.maxY - b.minY + WORLD_PADDING * 2 }
  }
  let minX = 0
  let minY = 0
  let maxX = DEFAULT_W
  let maxY = DEFAULT_H
  for (const o of visibleObjects.value) {
    let w = 0
    let h = 0
    if (o.kind === 'zone' || o.kind === 'furniture' || o.kind === 'reference') {
      w = (o as any).w || 0
      h = (o as any).h || 0
    } else if (o.kind === 'arrow') {
      w = Math.abs((o as any).x2 - o.x)
      h = Math.abs((o as any).y2 - o.y)
    }
    minX = Math.min(minX, o.x - WORLD_PADDING)
    minY = Math.min(minY, o.y - WORLD_PADDING)
    maxX = Math.max(maxX, o.x + w + WORLD_PADDING)
    maxY = Math.max(maxY, o.y + h + WORLD_PADDING)
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
})

const liveOperationProblem = computed(() => {
  if (drag.value?.mode === 'constraint' && constraintEditProblem.value) return constraintEditProblem.value
  if (obstaclePlacing.value) return obstaclePlacementProblem.value
  if (channelPlacing.value) return channelPlacementProblem.value
  if (placing.value) return placementProblem.value
  if (drag.value?.mode === 'furniture' || drag.value?.mode === 'preview-furniture') return moveProblem.value
  return ''
})

const operationStatus = computed(() => {
  if (rotateProblem.value) return rotateProblem.value
  const liveProblem = liveOperationProblem.value
  if (liveProblem && !notifyService.items.value.some(item => item.scopeId === canvasNotifyScope && item.message === liveProblem)) return liveProblem
  if (obstaclePlacing.value) return '点击画布连续放置柱体 · Esc 或右键结束'
  if (channelPlacing.value) return '点击画布连续放置通道 · Esc 或右键取消'
  if (placing.value) return '点击空间内逐件放置 · 空格旋转 · Esc 或右键结束'
  if (referenceReadonly.value) return '识别家具已保留为只读测距参考 · Esc 退出测距并恢复参考摆位'
  if (activeReference.value && tool.value === 'select') return (activeReference.value.placement ? '点击画布放置家具 · 空格旋转 · Esc 或右键取消' : '点击选中参考家具 · 拖动调整位置 · 空格旋转 · Delete 删除')
  if (activePreview.value?.roomLayoutPaste && tool.value === 'select') return store.canvasCartBusy
    ? '正在保存家具与选品…'
    : '拖动任意预览家具移动整组 · 右键确认粘贴 · Esc 取消 · 确认允许越界或重叠，但不等于确认排版'
  if (activePreview.value && tool.value === 'select') return '预览家具可直接拖动调整，应用时按调整后的位置生成 · 空白处框选已排版家具'
  if (isConstraintTool.value) return constraintKind.value === 'WINDOW' ? '沿墙拖出窗线，自动贴墙；拖动端点调整长度，Esc 取消' : constraintKind.value === 'DOOR_OPENING' ? '沿墙拖出门洞；选中后只调整整体长度，Esc 取消' : constraintKind.value === 'DOUBLE_DOOR' ? '沿墙拖出双开门，默认等宽可改子母门，Esc 取消' : constraintKind.value === 'SLIDING_DOOR' ? '沿墙拖出推拉门，自动生成门前净空禁放区，Esc 取消' : constraintKind.value === 'DOOR_CLEARANCE' ? '从门扇铰链角拖向开启区域，Esc 取消' : '在当前空间底图上拖出矩形标注，Esc 取消'
  if (tool.value === 'region-rect' || tool.value === 'region-ellipse') return ''
  if (['region-roundedRect', 'region-circle'].includes(tool.value)) return `在当前空间内拖出${tool.value === 'region-roundedRect' ? '圆角矩形' : '正圆'}泡泡图，Esc 取消`
  if (tool.value === 'region-poly') return regionPolygonRedrawId.value
    ? `正在重新绘制当前泡泡图 · 已取 ${sketchPoints.value.length} 点 · Enter/双击完成替换 · Esc 恢复原图`
    : sketchPoints.value.length ? `已选 ${sketchPoints.value.length} 点 · Enter/双击完成` : '逐点绘制泡泡图，Enter 或双击完成，Esc 取消'
  if (isFacilityTool.value) {
    const kind = facilityToolKind.value
    const label = facilityLabel(kind, facilityToolSubKind.value)
    if (kind === 'SKIRTING') return `沿墙拖出${label}，自动贴墙，Esc 取消`
    if (isFixedIconFacility(kind)) return `点击画布放置${label}，Esc 取消`
    return `拖出${label}占地矩形，Esc 取消`
  }
  const map: Record<string, string> = {
    pan: '按住并拖动画布，也可以使用滚轮缩放',
    zone: '在画布上按住并拖出矩形功能区',
    arrow: '在画布上拖拽，绘制指向箭头',
    reference: '点击画布放置参考素材，再编辑其说明',
  }
  return map[tool.value] || ''
})
const operationFeedback = computed(() => ({
  text: operationStatus.value,
  rotationFailed: !!rotateProblem.value,
  warning: !!rotateProblem.value || Boolean(liveOperationProblem.value && operationStatus.value === liveOperationProblem.value),
}))

const zones = computed(() => store.objects.filter((o) => o.kind === 'zone') as ZoneObject[])
const visibleZones = computed(() => visibleObjects.value.filter((o) => o.kind === 'zone') as ZoneObject[])
const arrows = computed(() => visibleObjects.value.filter((o) => o.kind === 'arrow'))
const designZone = computed(() => zones.value.find((z) => z.id === store.designZoneId) || null)
const designObstacles = computed(() => designZone.value?.obstacles?.map(obstacle => obstacleExclusion(designZone.value!, obstacle)).filter((area): area is LayoutExclusion => !!area) || [])
const constraintKind = computed<SpatialObstacleKind>(() => tool.value.startsWith('constraints-') ? tool.value.slice('constraints-'.length) as SpatialObstacleKind : 'NO_PLACEMENT')
const isConstraintTool = computed(() => tool.value.startsWith('constraints'))
const selectedConstraintIds = ref<string[]>([])
const selectedConstraintId = computed(() => selectedConstraintIds.value.at(-1) ?? null)
const constraintEditPreview = ref<SpatialObstacle | null>(null)
const constraintEditProblem = ref('')
const displayedDesignObstacles = computed(() => designObstacles.value.map(area => {
  if (constraintEditPreview.value?.obstacleId !== area.id || !designZone.value) return area
  return obstacleExclusion(designZone.value, constraintEditPreview.value) || area
}))
const selectedConstraint = computed(() => designZone.value?.obstacles?.find(obstacle => obstacle.obstacleId === selectedConstraintId.value) || null)
const selectedDoorClearance = computed(() => selectedConstraint.value?.kind === 'DOOR_CLEARANCE' ? selectedConstraint.value : null)
const selectedConstraintArea = computed(() => displayedDesignObstacles.value.find(area => area.id === selectedConstraintId.value) || null)

// GEOM-016 布置区 / GEOM-018 设施标注：工具状态与画布数据
const isRegionTool = computed(() => ['region-rect', 'region-ellipse', 'region-roundedRect', 'region-circle', 'region-poly'].includes(tool.value))
const isFacilityTool = computed(() => tool.value.startsWith('facility-'))
const facilityToolKind = computed<SpatialFacilityKind>(() => {
  if (!isFacilityTool.value) return 'POWER_OUTLET'
  return tool.value.slice('facility-'.length).split(':')[0] as SpatialFacilityKind
})
const facilityToolSubKind = computed<'floor' | 'wall' | undefined>(() => {
  if (!isFacilityTool.value) return undefined
  const sub = tool.value.slice('facility-'.length).split(':')[1]
  return sub === 'floor' || sub === 'wall' ? sub : undefined
})
/** 逐点绘制工具：多边形布置区（踢脚线已改为复用窗的沿墙拖绘）。 */
const sketchActive = computed(() => tool.value === 'region-poly')
const selectedRegionIds = ref<string[]>([])
const selectedRegionId = computed(() => selectedRegionIds.value.at(-1) ?? null)
const regionEditPreview = ref<LayoutRegion | null>(null)
/** 标准形状 → 多边形：逐点重绘期间仅隐藏原图，完成才替换，取消立即恢复。 */
const regionPolygonRedrawId = ref<string | null>(null)
const regionStylePreview = ref<{ regionId: string; patch: Partial<LayoutRegion> } | null>(null)
const regionPanel = ref<'shape' | 'fill' | 'border' | null>(null)
const selectedFacilityIds = ref<string[]>([])
const selectedFacilityId = computed(() => selectedFacilityIds.value.at(-1) ?? null)
const facilityEditPreview = ref<SpatialFacility | null>(null)
const {
  points: sketchPoints,
  cursor: sketchCursor,
  reset: resetSketch,
  undoPoint: undoSketchPoint,
  pointerDown: sketchPointerDown,
  pointerMove: sketchPointerMove,
  pointerUp: sketchPointerUp,
  pointerLeave: sketchPointerLeave,
} = useAnnotationPolygonSketch({
  active: computed(() => sketchActive.value && !annotationLocked.value),
  zoom: () => store.zoom,
  boundaryProblem: candidate => {
    const zone = designZone.value
    if (!zone) return null
    const ring = candidate.map((point): [number, number] => [point.x, point.y])
    return layoutRegionDraftProblem(zone, layoutRegionWorldRing(zone, ring))
  },
  onProblem: message => report(message, 'error'),
})

const designRegions = computed(() => designZone.value ? layoutRegionsForZone(designZone.value) : [])
const hiddenRegions = computed(() => designRegions.value.filter(region => !region.visible))
const displayedRegions = computed(() => designRegions.value.filter(region => region.regionId !== regionPolygonRedrawId.value).map(region => {
  const geometry = regionEditPreview.value?.regionId === region.regionId ? regionEditPreview.value : region
  return regionStylePreview.value?.regionId === region.regionId ? { ...geometry, ...regionStylePreview.value.patch } : geometry
}))
const selectedRegion = computed(() => displayedRegions.value.find(region => region.regionId === selectedRegionId.value) || null)
watch(selectedRegionId, () => { regionPanel.value = null; regionStylePreview.value = null })
watch(regionPanel, value => { if (!value) regionStylePreview.value = null })
watch([mode, tool], ([nextMode]) => {
  if (nextMode !== 'design' && regionPolygonRedrawId.value) cancelRegionPolygonRedraw()
  regionPanel.value = null
  regionStylePreview.value = null
})
/** 空间几何变化后越界/畸形的区域保留并标记「需人工修复」，不静默裁切（B1.6）。 */
const regionProblems = computed(() => {
  const map = new Map<string, string>()
  if (designZone.value) {
    for (const region of designRegions.value) {
      const problem = layoutRegionProblem(designZone.value, region)
      if (problem) map.set(region.regionId, problem)
    }
  }
  return map
})
function regionCanvasRing(region: LayoutRegion): Array<[number, number]> {
  return designZone.value ? layoutRegionRing(designZone.value, region) : []
}
function regionControlCanvasRing(region: LayoutRegion): Array<[number, number]> {
  return designZone.value ? layoutRegionControlRing(designZone.value, region) : []
}
function regionHasStandardControls(region: LayoutRegion) {
  return region.shape === 'rect' || region.shape === 'roundedRect' || region.shape === 'circle'
}
function regionControlEdges(region: LayoutRegion) {
  const ring = regionControlCanvasRing(region)
  return ring.length === 4 ? ring.map((a, index) => ({ index, a, b: ring[(index + 1) % 4]! })) : []
}
function regionResizeCursor(a: [number, number], b: [number, number]) {
  const start = canvasWorldToScreen({ x: a[0], y: a[1] }, viewportSize.value, worldBounds.value, store, viewRotation.value)
  const end = canvasWorldToScreen({ x: b[0], y: b[1] }, viewportSize.value, worldBounds.value, store, viewRotation.value)
  const angle = (Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI + 360) % 180
  if (angle < 22.5 || angle >= 157.5) return 'ew-resize'
  if (angle < 67.5) return 'nwse-resize'
  if (angle < 112.5) return 'ns-resize'
  return 'nesw-resize'
}
function regionEdgeCursor(region: LayoutRegion, index: number) {
  const ring = regionControlCanvasRing(region)
  const a = ring[index], b = ring[(index + 1) % ring.length]
  if (!a || !b) return 'move'
  const tangent = regionResizeCursor(a, b)
  return tangent === 'ew-resize' ? 'ns-resize' : tangent === 'ns-resize' ? 'ew-resize' : tangent === 'nwse-resize' ? 'nesw-resize' : 'nwse-resize'
}
function regionVertexCursor(region: LayoutRegion, index: number) {
  if (!regionHasStandardControls(region) && region.shape !== 'ellipse') return 'move'
  const ring = regionControlCanvasRing(region)
  const point = ring[index], anchor = ring[(index + 2) % 4]
  return point && anchor ? regionResizeCursor(anchor, point) : 'move'
}
function regionEdgeHint(region: LayoutRegion) {
  return region.shape === 'circle' ? '拖动：等比调整直径' : '拖动：单轴调整尺寸'
}
function regionVertexHint(region: LayoutRegion) {
  if (region.shape === 'circle') return '拖动：等比调整直径'
  return regionHasStandardControls(region) || region.shape === 'ellipse' ? '拖动：调整宽度和深度' : '拖动：微调顶点位置'
}
function ringCenter(ring: Array<[number, number]>): { x: number; y: number } {
  if (!ring.length) return { x: 0, y: 0 }
  return { x: ring.reduce((sum, point) => sum + point[0], 0) / ring.length, y: ring.reduce((sum, point) => sum + point[1], 0) / ring.length }
}

const designFacilities = computed(() => designZone.value ? facilitiesForZone(designZone.value) : [])
const displayedFacilities = computed(() => designFacilities.value.map(facility => facilityEditPreview.value?.facilityId === facility.facilityId ? facilityEditPreview.value : facility))
const selectedFacility = computed(() => displayedFacilities.value.find(facility => facility.facilityId === selectedFacilityId.value) || null)
/** 统一左下角属性卡互斥优先级：建筑标注 > 设施标注 > 通道编辑 > 泡泡图面板。 */
const activePropertyCard = computed<'constraint' | 'facility' | 'channel' | 'region' | null>(() => {
  if (mode.value !== 'design') return null
  if (selectedConstraintArea.value) return 'constraint'
  if (selectedFacility.value) return 'facility'
  if (selectedChannel.value && channelEditorActive.value && designZoneBounds.value) return 'channel'
  if (selectedRegion.value) return 'region'
  return null
})
function facilityPoints(facility: SpatialFacility): Array<[number, number]> {
  return designZone.value ? facilityCanvasPoints(designZone.value, facility) : []
}
function facilityRing(facility: SpatialFacility): Array<[number, number]> | null {
  return designZone.value ? facilityFootprintRing(designZone.value, facility) : null
}
function facilityClearance(facility: SpatialFacility): Array<[number, number]> | null {
  return designZone.value ? facilityClearanceRing(designZone.value, facility) : null
}
function facilityIconBox(facility: SpatialFacility) {
  const ring = facilityRing(facility)
  if (!ring?.length) return null
  const xs = ring.map(pt => pt[0]), ys = ring.map(pt => pt[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
  const size = Math.min((maxX - minX) * 0.66, (maxY - minY) * 0.66, 260)
  if (size * store.zoom < 7) return null
  const color = facility.kind === 'FIRE_FACILITY' || isOutletKind(facility.kind)
    ? '#ffffff'
    : facility.kind === 'LIGHTING_POINT'
      ? '#a16207'
      : FACILITY_COLORS[facility.kind]
  return { x: cx - size / 2, y: cy - size / 2, cx, cy, size, color }
}
const hoveredFireFacilityId = ref<string | null>(null)
function isFireFacilityRangeVisible(facility: SpatialFacility) {
  if (facility.kind !== 'FIRE_FACILITY') return true
  return selectedFacilityId.value === facility.facilityId
    || hoveredFireFacilityId.value === facility.facilityId
    || drag.value?.mode === 'furniture'
}
const isFloorOutletPlacementTool = computed(() =>
  tool.value === 'facility-POWER_OUTLET' || tool.value === 'facility-POWER_OUTLET:floor',
)
const facilityHoverPoint = ref<{ x: number; y: number } | null>(null)
watch(tool, () => { facilityHoverPoint.value = null })
const selectedOutletWallGuideInfo = computed(() => {
  if (!designZone.value || !selectedFacility.value
    || selectedFacility.value.kind !== 'POWER_OUTLET'
    || selectedFacility.value.subKind === 'wall') {
    return { guides: [], note: undefined as string | undefined }
  }
  return facilityWallGuideInfo(designZone.value, selectedFacility.value)
})
const activeOutletWallGuides = computed(() => {
  if (!designZone.value) return []
  if (isFloorOutletPlacementTool.value && facilityHoverPoint.value) {
    return pointWallGuides(designZone.value, facilityHoverPoint.value.x, facilityHoverPoint.value.y).guides
  }
  return selectedOutletWallGuideInfo.value.guides
})
const selectedOutletWallGuideNote = computed(() => {
  if (!designZone.value) return undefined
  if (isFloorOutletPlacementTool.value && facilityHoverPoint.value) {
    return pointWallGuides(designZone.value, facilityHoverPoint.value.x, facilityHoverPoint.value.y).note
  }
  return selectedOutletWallGuideInfo.value.note
})
const FACILITY_COLORS: Record<SpatialFacilityKind, string> = {
  FIRE_FACILITY: '#e5534b',
  ELECTRICAL_BOX: '#d97706',
  SKIRTING: '#8b5a2b',
  POWER_OUTLET: '#2563eb',
  DATA_OUTLET: '#0891b2',
  LIGHTING_POINT: '#eab308',
  PLUMBING: '#0284c7',
  ACCESS_PANEL: '#64748b',
}
const sketchColor = computed(() => tool.value === 'region-poly' ? '#589153' : FACILITY_COLORS[facilityToolKind.value])
/** 画布 → 世界毫米的 Y 换算（与 obstacleRing 同一约定）。 */
const yFactor = computed(() => designZone.value?.reviewUnit === 'mm' ? -1 : 1)
const constraintCreateArea = computed<LayoutExclusion | null>(() => {
  const current = drag.value
  if (current?.mode !== 'constraints' || !['DOOR_CLEARANCE', 'DOUBLE_DOOR', 'SLIDING_DOOR', 'DOOR_OPENING', 'WINDOW'].includes(constraintKind.value) || !designZone.value || current.lastX === undefined || current.lastY === undefined) return null
  const start = { x: current.x || 0, y: -(current.y || 0) }, end = { x: current.lastX, y: -current.lastY }
  const obstacle = constraintKind.value === 'WINDOW' ? windowOnWall(designZone.value, start, end, 'WINDOW_DRAFT') : constraintKind.value === 'DOOR_OPENING' ? doorOpeningOnWall(designZone.value, start, end, 'DOOR_OPENING_DRAFT') : constraintKind.value === 'DOUBLE_DOOR' ? doubleDoorOnWall(designZone.value, start, end, 0.5, 'DOUBLE_DOOR_DRAFT') : constraintKind.value === 'SLIDING_DOOR' ? slidingDoorOnWall(designZone.value, start, end, DEFAULT_SLIDING_DOOR_CLEARANCE_MM, 'SLIDING_DOOR_DRAFT') : doorOnWall(designZone.value, start, end, 'DOOR_DRAFT')
  return obstacle ? obstacleExclusion(designZone.value, obstacle) : null
})
function isEditableConstraint(area: LayoutExclusion) {
  return designZone.value?.obstacles?.some(obstacle => obstacle.obstacleId === area.id) || false
}
/** 踢脚线拖绘预览：与画窗共用沿墙有限墙段投影，过短拖动不生成预览。 */
const skirtingCreateLine = computed<Array<[number, number]> | null>(() => {
  const current = drag.value
  if (current?.mode !== 'facility-line' || !designZone.value || current.lastX === undefined || current.lastY === undefined) return null
  const line = lineOnZoneWall(designZone.value, { x: current.x || 0, y: (current.y || 0) * yFactor.value }, { x: current.lastX, y: current.lastY * yFactor.value })
  return line ? [[line[0][0], line[0][1] * yFactor.value], [line[1][0], line[1][1] * yFactor.value]] : null
})
/** 通道条带：渲染和拖动预览基于多边形裁剪后的分段矩形（凹形空间一条通道可能多段）；标签与拖柄挂在最大分段上。 */
const designChannels = computed(() => {
  const zone = designZone.value
  if (!zone) return [] as Array<{ channel: LayoutChannel; rect: LayoutBlocker; primary: boolean; key: string }>
  return (zone.layoutPreferences?.channels || []).flatMap(channel => {
    const segments = channelRects(zone, [channel])
    if (!segments.length) return [] as Array<{ channel: LayoutChannel; rect: LayoutBlocker; primary: boolean; key: string }>
    const largest = segments.reduce((best, rect) => rect.w * rect.h > best.w * best.h ? rect : best, segments[0])
    return segments.map((rect, index) => ({ channel, rect, primary: rect === largest, key: `${channel.id}:${index}` }))
  })
})
/** 间距标注只读取当前可见通道条带（含净距与裁剪分段）。 */
const measureChannels = computed<MeasurementChannelEntry[]>(() => designChannels.value.map(entry => ({ id: entry.channel.id, orientation: entry.channel.orientation, rect: entry.rect })))
function channelBounds(entry: { channel: LayoutChannel; rect: LayoutBlocker }) {
  const d = drag.value
  const vertical = entry.channel.orientation === 'vertical'
  let { x, y, w, h } = entry.rect
  if (d?.mode === 'channel' && d.channelId === entry.channel.id) {
    // 位置拖动预览：垂直分量平移位置，走向分量平移起止窗口（裁剪分段仅整体平移，松手后按真实几何重算）
    if (vertical) { x += d.dx || 0; y += d.dt || 0 }
    else { y += d.dx || 0; x += d.dt || 0 }
  } else if (d?.mode === 'channel-travel' && d.channelId === entry.channel.id) {
    // 走向端点拖柄预览：min 端位置与长度联动（远端固定），max 端只改长度
    const dx = d.dx || 0
    if (vertical) { if (d.edge === 'max') h += dx; else { y += dx; h -= dx } }
    else { if (d.edge === 'max') w += dx; else { x += dx; w -= dx } }
  } else if (d?.mode === 'channel-width' && d.channelId === entry.channel.id) {
    // 宽度拖柄预览：净距不变，禁放带边缘随宽度等量伸缩
    const dx = d.dx || 0
    if (vertical) { if (d.edge === 'max') w += dx; else { x += dx; w -= dx } }
    else { if (d.edge === 'max') h += dx; else { y += dx; h -= dx } }
  }
  return { x, y, w, h }
}
function channelStyle(entry: { channel: LayoutChannel; rect: LayoutBlocker }) {
  const { x, y, w, h } = channelBounds(entry)
  const selected = selectedChannelId.value === entry.channel.id
  const measureHit = measurementHighlighted('channel', entry.channel.id)
  return {
    left: x + 'px',
    top: y + 'px',
    width: Math.max(1, w) + 'px',
    height: Math.max(1, h) + 'px',
    background: selected
      ? 'repeating-linear-gradient(45deg, rgba(48,111,203,0.22) 0 12px, rgba(48,111,203,0.06) 12px 24px)'
      : 'repeating-linear-gradient(45deg, rgba(48,111,203,0.10) 0 12px, rgba(48,111,203,0.02) 12px 24px)',
    border: measureHit ? `${3 / store.zoom}px solid #16a34a` : `${(selected ? 2.5 : 1.5) / store.zoom}px ${selected ? 'solid' : 'dashed'} var(--color-accent)`,
  }
}
/** 条带光标：设了端点留断的有限通道两轴都可拖（位置 + 走向平移）用 move；贯通通道走向无可动空间，保持垂直走向的 resize 光标。 */
function channelCursor(channel: LayoutChannel) {
  if (props.readOnly) return 'cursor-pointer'
  const canTravel = Number.isFinite(channel.startMm) || Number.isFinite(channel.endMm)
  if (canTravel) return 'cursor-move'
  return channel.orientation === 'vertical' ? 'cursor-ew-resize' : 'cursor-ns-resize'
}
/** 选中的通道（design 模式点选条带）；编辑走 store.updateZoneChannels 同一入口。 */
const selectedChannel = computed(() => {
  const zone = designZone.value
  if (!zone || !selectedChannelId.value) return null
  return (zone.layoutPreferences?.channels || []).find(channel => channel.id === selectedChannelId.value) || null
})
watch([designZone, designChannels], () => {
  if (selectedChannelId.value && !selectedChannel.value) selectedChannelIds.value = []
})
function copySelectedChannel() {
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  if (zone && selectedChannel.value && store.copyZoneChannel(zone.id, selectedChannel.value.id)) store.beginChannelPlacement(zone.id)
}
function updateSelectedChannel(patch: Partial<LayoutChannel>) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  if (!zone || !selectedChannelId.value) return
  const id = selectedChannelId.value
  store.updateZoneChannels(zone.id, (zone.layoutPreferences?.channels || []).map(channel => channel.id === id ? { ...channel, ...patch } : channel))
}
function removeSelectedChannel() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  if (!zone || !selectedChannelId.value) return
  const id = selectedChannelId.value
  store.updateZoneChannels(zone.id, (zone.layoutPreferences?.channels || []).filter(channel => channel.id !== id))
  selectedChannelIds.value = []
}
/** 选中通道位置输入的相对基准（与排版面板「距左/距上」一致）。 */
const designZoneBounds = computed(() => designZone.value ? canvasZoneBounds(designZone.value) : null)
/** 选中通道浮动编辑卡的屏幕位置：跟随通道条带（含位置/宽度拖动预览），优先放条带右侧（横向条带放下侧），空间不足换边，并钳制在画布窗口内。 */
const channelEditorStyle = computed(() => {
  const channel = selectedChannel.value
  const v = canvasWindow.value
  if (!channel || !v) return {}
  const entry = designChannels.value.find(item => item.channel.id === channel.id && item.primary) || designChannels.value.find(item => item.channel.id === channel.id)
  if (!entry) return {}
  const { x, y, w, h } = channelBounds(entry)
  const p0 = canvasWorldToScreen({ x, y }, viewportSize.value, worldBounds.value, store, viewRotation.value)
  const p1 = canvasWorldToScreen({ x: x + w, y: y + h }, viewportSize.value, worldBounds.value, store, viewRotation.value)
  const band = { minX: Math.min(p0.x, p1.x), maxX: Math.max(p0.x, p1.x), minY: Math.min(p0.y, p1.y), maxY: Math.max(p0.y, p1.y) }
  const cardW = 264, cardH = 260, gap = 12
  let left: number, top: number
  if (band.maxY - band.minY >= band.maxX - band.minX) {
    const rightSpace = v.clientWidth - 8 - (band.maxX + gap)
    const leftSpace = band.minX - gap - 8
    left = rightSpace >= cardW ? band.maxX + gap : leftSpace >= cardW ? band.minX - gap - cardW : rightSpace >= leftSpace ? v.clientWidth - 8 - cardW : 8
    top = band.minY
  } else {
    const belowSpace = v.clientHeight - 8 - (band.maxY + gap)
    const aboveSpace = band.minY - gap - 8
    top = belowSpace >= cardH ? band.maxY + gap : aboveSpace >= cardH ? band.minY - gap - cardH : belowSpace >= aboveSpace ? v.clientHeight - 8 - cardH : 8
    left = band.minX
  }
  left = Math.max(8, Math.min(left, Math.max(8, v.clientWidth - cardW - 8)))
  // 顶部有悬浮提示条（z-20），编辑卡最小 top 让其避开，避免「复制并放置」被遮挡；小画布时退化为贴底钳制。
  const maxTop = Math.max(8, v.clientHeight - cardH - 8)
  top = Math.max(Math.min(96, maxTop), Math.min(top, maxTop))
  return { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }
})
/** 泡泡图快捷工具栏：标准形状按控制框、多边形按实际轮廓定位，不假设四个顶点。 */
const regionToolbarLayout = computed(() => {
  const region = selectedRegion.value, viewport = canvasWindow.value
  if (!region || !viewport || mode.value !== 'design' || tool.value !== 'select' || !region.visible) return null
  const ring = regionCanvasRing(region)
  if (ring.length < 3) return null
  const projected = ring.map(([x, y]) => canvasWorldToScreen({ x, y }, viewportSize.value, worldBounds.value, store, viewRotation.value))
  const minX = Math.min(...projected.map(point => point.x)), maxX = Math.max(...projected.map(point => point.x))
  const minY = Math.min(...projected.map(point => point.y)), maxY = Math.max(...projected.map(point => point.y))
  const toolbarW = 112, toolbarH = 36, gap = 6
  const panelWidth = regionPanel.value === 'shape' ? 172 : regionPanel.value ? 300 : toolbarW
  const panelOffset = regionPanel.value === 'fill' || regionPanel.value === 'border' ? -92 : 0
  const panelMaxHeight = Math.max(120, viewport.clientHeight - toolbarH - 32)
  // 窄屏不缩小文字；超高样式面板改为内部滚动，定位仍预留工具栏、间距和画布边距。
  const naturalExtra = regionPanel.value === 'shape' ? 64 : regionPanel.value === 'border' ? 296 : regionPanel.value === 'fill' ? 196 : 0
  const paletteExtra = regionPanel.value ? Math.min(naturalExtra, panelMaxHeight + 12) : 0
  const required = toolbarH + paletteExtra
  const belowSpace = viewport.clientHeight - 8 - (maxY + gap)
  const aboveSpace = minY - gap - 8
  const above = belowSpace < required && aboveSpace > belowSpace
  let top = above ? minY - gap - toolbarH : maxY + gap
  const minTop = above ? 8 + paletteExtra : 8
  const maxTop = above ? viewport.clientHeight - 8 - toolbarH : viewport.clientHeight - 8 - required
  top = Math.max(minTop, Math.min(top, Math.max(minTop, maxTop)))
  let left = (minX + maxX) / 2 - toolbarW / 2
  const minLeft = 8 - panelOffset
  const maxLeft = viewport.clientWidth - 8 - panelWidth - panelOffset
  left = Math.max(minLeft, Math.min(left, Math.max(minLeft, maxLeft)))
  return { above, panelMaxHeight, style: { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` } }
})
/** 门扇快捷操作跟随对象右下角；空间不足时移到左侧/上方并钳制在视口内。 */
const constraintToolbarLayout = computed(() => {
  const area = selectedConstraintArea.value, viewport = canvasWindow.value
  if (!selectedDoorClearance.value || !area || !viewport || mode.value !== 'design' || tool.value !== 'select' || drag.value || obstaclePlacing.value) return null
  const projected = (area.polygon || []).map(([x, y]) => canvasWorldToScreen({ x, y }, viewportSize.value, worldBounds.value, store, viewRotation.value))
  if (!projected.length) return null
  const minX = Math.min(...projected.map(point => point.x)), maxX = Math.max(...projected.map(point => point.x))
  const minY = Math.min(...projected.map(point => point.y)), maxY = Math.max(...projected.map(point => point.y))
  const width = 104, height = 36, gap = 6
  const left = maxX + gap + width <= viewport.clientWidth - 8 ? maxX + gap : minX - gap - width
  const top = maxY + gap + height <= viewport.clientHeight - 8 ? maxY + gap : minY - gap - height
  return { style: {
    left: Math.round(Math.max(8, Math.min(left, viewport.clientWidth - width - 8))) + 'px',
    top: Math.round(Math.max(8, Math.min(top, viewport.clientHeight - height - 8))) + 'px',
  } }
})
function obstaclePoints(area: LayoutExclusion) {
  const polygon = area.polygon || [[area.x, area.y], [area.x + area.w, area.y], [area.x + area.w, area.y + area.h], [area.x, area.y + area.h]]
  return polygon.map(([x, y]) => `${x - area.x},${y - area.y}`).join(' ')
}
function obstacleKindForArea(area: LayoutExclusion): SpatialObstacleKind | null {
  if (area.id === 'WINDOW_DRAFT') return 'WINDOW'
  if (area.id === 'DOOR_OPENING_DRAFT') return 'DOOR_OPENING'
  if (area.id === 'DOUBLE_DOOR_DRAFT') return 'DOUBLE_DOOR'
  if (area.id === 'SLIDING_DOOR_DRAFT') return 'SLIDING_DOOR'
  if (area.id === 'DOOR_DRAFT') return 'DOOR_CLEARANCE'
  return designZone.value?.obstacles?.find(item => item.obstacleId === area.id)?.kind || null
}
function isDoubleDoorArea(area: LayoutExclusion) {
  return obstacleKindForArea(area) === 'DOUBLE_DOOR'
}
function doubleDoorGlyph(area: LayoutExclusion) {
  const pts = area.polygon
  if (!pts || pts.length < 6) return null
  const h1 = pts[0]!, t1 = pts[1]!, t2 = pts[pts.length - 2]!, h2 = pts[pts.length - 1]!
  return {
    leafL: { x1: h1[0] - area.x, y1: h1[1] - area.y, x2: t1[0] - area.x, y2: t1[1] - area.y },
    leafR: { x1: h2[0] - area.x, y1: h2[1] - area.y, x2: t2[0] - area.x, y2: t2[1] - area.y },
  }
}
function isWindowArea(area: LayoutExclusion) {
  return obstacleKindForArea(area) === 'WINDOW'
}
function isDoorOpeningArea(area: LayoutExclusion) {
  return obstacleKindForArea(area) === 'DOOR_OPENING'
}
function isSlidingDoorArea(area: LayoutExclusion) {
  return obstacleKindForArea(area) === 'SLIDING_DOOR'
}
function slidingDoorGlyph(area: LayoutExclusion) {
  const pts = area.polygon
  if (!pts || pts.length !== 4) return null
  const [p0, p1, p2, p3] = pts as [[number, number], [number, number], [number, number], [number, number]]
  const nx = p3[0] - p0[0], ny = p3[1] - p0[1]
  const nLen = Math.hypot(nx, ny) || 1
  const ux = nx / nLen, uy = ny / nLen
  const offset = 3.5 / store.zoom
  const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const m = mid(p0, p1)
  const overlapX = (p1[0] - p0[0]) * 0.08, overlapY = (p1[1] - p0[1]) * 0.08
  return {
    track: { x1: p0[0] - area.x, y1: p0[1] - area.y, x2: p1[0] - area.x, y2: p1[1] - area.y },
    leafA: {
      x1: p0[0] - area.x + ux * offset * 0.4,
      y1: p0[1] - area.y + uy * offset * 0.4,
      x2: m[0] + overlapX - area.x + ux * offset * 0.4,
      y2: m[1] + overlapY - area.y + uy * offset * 0.4,
    },
    leafB: {
      x1: m[0] - overlapX - area.x + ux * offset * 1.6,
      y1: m[1] - overlapY - area.y + uy * offset * 1.6,
      x2: p1[0] - area.x + ux * offset * 1.6,
      y2: p1[1] - area.y + uy * offset * 1.6,
    },
    frontCenter: [((p2[0] + p3[0]) / 2), ((p2[1] + p3[1]) / 2)] as [number, number],
  }
}
function isLineConstraintArea(area: LayoutExclusion) {
  return isWindowArea(area) || isDoorOpeningArea(area)
}
function constraintColor(area: LayoutExclusion) {
  const kind = obstacleKindForArea(area)
  return kind === 'DOOR_CLEARANCE' || kind === 'DOUBLE_DOOR' ? '#2586a0' : kind === 'SLIDING_DOOR' ? '#0f766e' : kind === 'WINDOW' ? '#4a7fbf' : kind === 'DOOR_OPENING' ? '#596252' : kind === 'NO_PLACEMENT' ? '#b07b38' : '#b44f45'
}
function windowAreaLine(area: LayoutExclusion) {
  return windowLinePoints({ geometry: { outer: area.polygon || [] } })
}
function windowAreaLength(area: LayoutExclusion) {
  const line = windowAreaLine(area)
  return line.length === 2 ? Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]) : 0
}
function obstacleLabelCenter(area: LayoutExclusion): { x: number; y: number } {
  const pts = area.polygon
  if (!pts || pts.length < 3) return { x: area.w / 2, y: area.h / 2 }
  let twiceArea = 0
  let cx = 0
  let cy = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x0, y0] = pts[j]!
    const [x1, y1] = pts[i]!
    const cross = x0 * y1 - x1 * y0
    twiceArea += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  if (Math.abs(twiceArea) < 1e-6) return { x: area.w / 2, y: area.h / 2 }
  return { x: cx / (3 * twiceArea) - area.x, y: cy / (3 * twiceArea) - area.y }
}
function constraintHandles(area: LayoutExclusion) {
  const polygon = area.polygon || []
  const kind = designZone.value?.obstacles?.find(obstacle => obstacle.obstacleId === area.id)?.kind
  if (kind === 'WINDOW') return windowAreaLine(area).map((point, index) => ({ handle: 'end-' + index, point }))
  if (kind === 'DOOR_OPENING' || kind === 'DOUBLE_DOOR') return []
  if (kind === 'SLIDING_DOOR') {
    const glyph = slidingDoorGlyph(area)
    return glyph ? [{ handle: 'depth', point: glyph.frontCenter }] : []
  }
  if (kind === 'DOOR_CLEARANCE') {
    const point = polygon[Math.floor(polygon.length / 2)]
    return point ? [{ handle: 'radius', point }] : []
  }
  return polygon.slice(0, 4).map((point, index) => ({ handle: String(index), point }))
}
const furniture = computed(() => {
  if (mode.value !== 'design') return []
  return visibleObjects.value.filter((o) => o.kind === 'furniture') as FurnitureObject[]
})
const dimensionFurniture = computed(() => {
  const pending = activePreview.value
  const items = drag.value?.mode !== 'furniture' && pending?.furniture.length ? [...furniture.value.filter(item => !pending.replaceIds.includes(item.id)), ...pending.furniture] : furniture.value
  return items.map(item => {
    if (drag.value?.mode === 'furniture' && drag.value.ids?.includes(item.id)) return rotatePreviewItem({ ...item, x: item.x + (drag.value.dx || 0), y: item.y + (drag.value.dy || 0) })
    if (drag.value?.mode === 'preview-furniture' && (pending?.roomLayoutPaste || drag.value.ids?.includes(item.id) || drag.value.id === item.id)) return { ...item, x: item.x + (drag.value.dx || 0), y: item.y + (drag.value.dy || 0) }
    return rotatePreviewItem(item)
  })
})
const collisionFurniture = computed(() => [...displayedFurniture.value, ...(activePreview.value?.furniture.map(previewDragItem) || [])])
const overlaps = computed(() => activeReference.value ? [] : furnitureOverlapPairs(collisionFurniture.value))
const overlappingIds = computed(() => new Set(overlaps.value.flatMap(pair => pair.map(item => item.id))))
const focusedOverlap = ref<[string, string] | null>(null)
const focusedOverlapIds = computed(() => {
  const focus = focusedOverlap.value
  return new Set(focus && overlaps.value.some(([a, b]) => a.id === focus[0] && b.id === focus[1]) ? focus : [])
})
const layoutFurnitureNumbers = computed(() => new Map(collisionFurniture.value.map((item, index) => [item.id, index + 1])))

function overlapOutline(id: string) {
  if (!overlappingIds.value.has(id)) return undefined
  const focused = focusedOverlapIds.value.has(id)
  return `${(focused ? 3 : 2) / store.zoom}px ${focused ? 'solid' : 'dashed'} #b74032`
}

function locateOverlap([first, second]: [FurnitureObject, FurnitureObject]) {
  focusedOverlap.value = [first.id, second.id]
  const [a, b] = [officeFurnitureFootprint(first), officeFurnitureFootprint(second)]
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  fitZone({ x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }, 420)
}
watch(() => store.designZoneId, () => { focusedOverlap.value = null })

// While a pending proposal preview is shown, hide the auto-group pieces it will
// replace: the canvas shows the post-apply state instead of stacking the new
// plan on top of the old one. Nothing is deleted until the user applies.
const displayedFurniture = computed(() => {
  const pending = activePreview.value
  if (drag.value?.mode === 'furniture' || !pending?.furniture.length) return furniture.value
  return furniture.value.filter(item => !pending.replaceIds.includes(item.id))
})

const placementPointer = ref<{ x: number; y: number } | null>(null)
const placing = computed(() => mode.value === 'design' && store.furniturePlacement?.zoneId === store.designZoneId && !!store.furniturePlacement)
const obstaclePlacing = computed(() => mode.value === 'design' && store.obstaclePlacement?.zoneId === store.designZoneId && !!store.obstaclePlacement)
const obstaclePlacementLastId = ref<string | null>(null)
const obstaclePlacementPreview = computed<SpatialObstacle | null>(() => {
  const zone = designZone.value, draft = store.obstaclePlacement, pointer = placementPointer.value
  if (!obstaclePlacing.value || !zone || !draft || !pointer) return null
  const source = obstacleExclusion(zone, draft.obstacle)
  if (!source) return null
  const moved = moveObstacle(draft.obstacle, pointer.x - source.x - source.w / 2, -(pointer.y - source.y - source.h / 2))
  return snapEnabled.value ? snapObstacleToZone(zone, moved, Math.min(8 / store.zoom, 20)).obstacle : moved
})
const obstaclePlacementArea = computed(() => {
  const zone = designZone.value, obstacle = obstaclePlacementPreview.value
  return zone && obstacle ? obstacleExclusion(zone, obstacle) : null
})
const obstaclePlacementProblem = computed(() => {
  const zone = designZone.value, obstacle = obstaclePlacementPreview.value
  if (!obstaclePlacing.value || !placementPointer.value) return ''
  if (!zone || !obstacle) return '柱体位置无效'
  return zoneLayoutProblem({ ...zone, obstacles: [...(zone.obstacles || []), obstacle] }) || ''
})
watch(() => store.obstaclePlacement, (draft, previous) => {
  placementPointer.value = null
  if (draft) {
    obstaclePlacementLastId.value = null
    referenceEditing.value = null
    tool.value = 'select'; selectedId.value = null; selectedFurnitureIds.value = []; selectedPreviewIds.value = []; selectedChannelIds.value = []
    selectedConstraintIds.value = []; selectedRegionIds.value = []; selectedFacilityIds.value = []
    canvasWindow.value?.focus({ preventScroll: true })
  } else if (previous) {
    const obstacles = designZone.value?.obstacles || []
    const selectedIdAfterPlacement = obstaclePlacementLastId.value || previous.sourceId
    selectedConstraintIds.value = obstacles.some(obstacle => obstacle.obstacleId === selectedIdAfterPlacement) ? [selectedIdAfterPlacement] : []
    obstaclePlacementLastId.value = null
  }
})
const channelPlacing = computed(() => mode.value === 'design' && store.channelPlacement?.zoneId === store.designZoneId && !!store.channelPlacement)
const channelPlacementLastId = ref<string | null>(null)
let channelCopyMayOpenContextMenu = false
const channelPlacementPreview = computed(() => channelPlacing.value && placementPointer.value && designZone.value
  ? channelPlacementAt(designZone.value, store.channelPlacement!.channel, placementPointer.value) : null)
const channelPlacementEntries = computed(() => {
  const zone = designZone.value, channel = channelPlacementPreview.value
  if (!zone || !channel) return [] as Array<{ channel: LayoutChannel; rect: LayoutBlocker; primary: boolean; key: string }>
  const segments = channelRects(zone, [channel])
  const largest = segments.length ? segments.reduce((best, rect) => rect.w * rect.h > best.w * best.h ? rect : best, segments[0]) : null
  return segments.map((rect, index) => ({ channel, rect, primary: rect === largest, key: 'channel-placement:' + index }))
})
const channelPlacementProblem = computed(() => {
  if (!channelPlacing.value || !placementPointer.value || !designZone.value) return ''
  const candidate = channelPlacementPreview.value
  if (!candidate) return '通道宽度与净距超出当前空间，无法放置'
  if (!channelPlacementEntries.value.length) return '请在当前空间内放置通道'
  if (duplicateChannelPlacement(designZone.value, designZone.value.layoutPreferences?.channels || [], candidate)) return '该位置已有相同通道'
  return ''
})
function channelPlacementStyle(entry: { channel: LayoutChannel; rect: LayoutBlocker }) {
  const invalid = !!channelPlacementProblem.value
  return {
    ...channelStyle(entry),
    background: invalid
      ? 'repeating-linear-gradient(45deg, rgba(196,92,76,0.20) 0 12px, rgba(196,92,76,0.06) 12px 24px)'
      : 'repeating-linear-gradient(45deg, rgba(48,111,203,0.22) 0 12px, rgba(48,111,203,0.07) 12px 24px)',
    border: (2 / store.zoom) + 'px dashed ' + (invalid ? '#c45c4c' : 'var(--color-accent)'),
  }
}
watch(() => store.channelPlacement, (draft, previous) => {
  placementPointer.value = null

  if (draft) {
    channelPlacementLastId.value = null
    referenceEditing.value = null
    tool.value = 'select'; selectedId.value = null; selectedFurnitureIds.value = []; selectedPreviewIds.value = []; selectedChannelIds.value = []
    canvasWindow.value?.focus({ preventScroll: true })
  } else if (previous) {
    const channels = designZone.value?.layoutPreferences?.channels || []
    const selectedIdAfterPlacement = channelPlacementLastId.value || previous.sourceId
    const restoreEditor = tool.value === 'select' && channels.some(channel => channel.id === selectedIdAfterPlacement)
    selectedChannelIds.value = restoreEditor ? [selectedIdAfterPlacement] : []
    channelEditorActive.value = restoreEditor
    channelPlacementLastId.value = null
  }
})
const placementPreview = computed(() => placing.value && placementPointer.value
  ? manualOfficeFurniture(store.furniturePlacement!, placementPointer.value.x, placementPointer.value.y) : null)
// Manual arranging snaps to walls and other modules within the tolerance.
const placementSnap = computed(() => {
  return placementPreview.value ? snapFurniturePosition(placementPreview.value, furniture.value) : { item: null, guides: { x: null, y: null } }
})
const placementShown = computed(() => placementSnap.value.item)
const activeSnapGuides = computed(() => placing.value ? placementSnap.value.guides : dragSnapGuides.value)
const placementProblem = computed(() => placementPreview.value && designZone.value
  ? officePlacementHardProblem(designZone.value, placementShown.value!, furniture.value, store.furniturePlacement!.spacing) : null)
const visiblePlacement = computed(() => placementShown.value)
const visiblePlacementInvalid = computed(() => !!placementProblem.value)
watch(() => store.furniturePlacement, draft => {
  placementPointer.value = null

  if (draft) {
    tool.value = 'select'; selectedId.value = null; selectedFurnitureIds.value = []; selectedChannelIds.value = []
    selectedRegionIds.value = []
    regionEditPreview.value = null
    canvasWindow.value?.focus({ preventScroll: true })
  }
})
watch(tool, value => {
  if (value !== 'region-poly' && regionPolygonRedrawId.value) {
    const restoreId = regionPolygonRedrawId.value
    regionPolygonRedrawId.value = null
    resetSketch()
    if (value === 'select') selectedRegionIds.value = [restoreId]
  }
  selectedFurnitureIds.value = []
  selectedChannelIds.value = []
  if (value !== 'select') {
    selectedConstraintIds.value = []
    selectedRegionIds.value = []
    selectedFacilityIds.value = []
    resetSketch()
  }
  constraintEditPreview.value = null
  constraintEditProblem.value = ''
  regionEditPreview.value = null
  facilityEditPreview.value = null
  if (!['select', 'pan'].includes(value)) {
    store.cancelFurniturePlacement()
    store.cancelChannelPlacement()
  }
})

// 识别图层：底图 + 多边形
const floorPlan = computed<FloorPlanAnalysisResponse | null>(() => store.floorPlan)
const floorPlanRooms = computed(() => floorPlan.value?.rooms || [])
const canonicalPlan = computed(() => zones.value.length > 0 && zones.value.every(zone => zone.reviewUnit === 'mm'))
const alignedImageStyle = computed(() => {
  if (!canonicalPlan.value) return { left: '230px', top: '170px', width: '1090px', height: '640px' }
  const bounds = floorPlan.value?.previewBounds || floorPlan.value?.drawingBounds
  if (!bounds) return { display: 'none' }
  const rect = canvasDrawingRect(bounds, zones.value[0]?.mmPerSourceUnit || 1, zones.value[0]?.sourceYAxis)
  return rect ? { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' } : { display: 'none' }
})
const floorPlanBounds = computed<FloorPlanDrawingBounds | null>(() => {
  const plan = floorPlan.value
  if (plan?.drawingBounds) return plan.drawingBounds
  if (plan?.previewBounds) return plan.previewBounds
  const rooms = floorPlanRooms.value.map((r) => ({ polygon: normalizePolygon(r.polygon) }))
  const b = roomsBounds(rooms)
  if (!b) return null
  return { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY }
})

const SVG_W = 1090
const SVG_H = 640

function mmToSvg(mmX: number, mmY: number): { x: number; y: number } | null {
  const b = floorPlanBounds.value
  if (!b) return null
  const width = Math.max(1, b.maxX - b.minX)
  const height = Math.max(1, b.maxY - b.minY)
  return {
    x: ((mmX - b.minX) / width) * SVG_W,
    y: ((mmY - b.minY) / height) * SVG_H,
  }
}

function polygonSvgPoints(polygon: Array<[number, number]> | undefined): string {
  if (!polygon || polygon.length === 0) return ''
  const points = polygon.map(([x, y]) => {
    const p = mmToSvg(x, y)
    return p ? `${p.x},${p.y}` : ''
  }).filter(Boolean)
  return points.join(' ')
}

function zonePolygonPoints(zone: ZoneObject): string {
  if (zone.polygon && zone.polygon.length > 0) {
    return polygonSvgPoints(zone.polygon)
  }
  return `${zone.x},${zone.y} ${zone.x + zone.w},${zone.y} ${zone.x + zone.w},${zone.y + zone.h} ${zone.x},${zone.y + zone.h}`
}

// 覆盖层随视图投影，平移由外层一次应用。
const overlayCamera = computed(() => ({ zoom: store.zoom, panX: 0, panY: 0 }))
function projectOverlayPoint(x: number, y: number) {
  return canvasWorldToScreen({ x, y }, viewportSize.value, worldBounds.value, overlayCamera.value, viewRotation.value)
}

type CanvasLabel = {
  id: string
  x: number
  y: number
  text: string
  color: string
  size: number
  align?: 'start' | 'middle'
  weight?: 600
  testId?: string
  obstacleId?: string
  offset?: { x: number; y: number }
}

const canvasLabels = computed(() => {
  if (mode.value !== 'design' || !designZone.value) return []
  const labels: CanvasLabel[] = []
  for (const region of displayedRegions.value) {
    if (!region.visible) continue
    const center = ringCenter(regionCanvasRing(region))
    labels.push({
      id: 'region-' + region.regionId, testId: 'region-label-' + region.regionId, ...center, color: region.enabled ? layoutRegionColor(region) : '#8a9089', size: 11,
      text: region.name,
    })
  }
  for (const facility of displayedFacilities.value) {
    if (!facility.visible) continue
    const anchor = facilityLabelAnchor(facility)
    if (!anchor) continue
    labels.push({
      id: 'facility-' + facility.facilityId, testId: 'facility-label-' + facility.facilityId,
      x: anchor[0], y: anchor[1], offset: { x: 0, y: -12 },
      text: facility.name || facilityLabel(facility.kind, facility.subKind), color: FACILITY_COLORS[facility.kind], size: 10,
    })
  }
  for (const entry of designChannels.value) {
    if (!entry.primary) continue
    const { channel } = entry, { x, y, w } = channelBounds(entry)
    const clearance = channel.clearanceMm ? `+2×${channel.clearanceMm}` : ''
    const fromSecondRow = channel.fromSecondRow && channel.orientation === 'vertical' ? ' · 二排起' : ''
    labels.push({
      id: 'channel-' + entry.key, x: x + Math.max(1, w) / 2, y, offset: { x: 0, y: 14 },
      text: `通道 ${channel.widthMm}${clearance}${fromSecondRow}`, color: 'var(--color-accent)', size: 11, weight: 600,
    })
  }
  return labels.map(label => {
    const anchor = projectOverlayPoint(label.x, label.y)
    const offset = label.offset ? rotateCanvasVector(label.offset, viewRotation.value) : { x: 0, y: 0 }
    return { ...label, x: anchor.x + offset.x, y: anchor.y + offset.y }
  })
})

function placeBoard() {
  if (!board.value) return
  board.value.style.transform = `translate(calc(-50% + ${store.panX}px), calc(-50% + ${store.panY}px)) rotate(${viewRotation.value}deg) scale(${store.zoom})`
}

const fittedZoom = ref(1)
const zoomPercent = computed(() => Math.round(store.zoom / Math.max(0.00001, fittedZoom.value) * 100))

function clampZoom(next: number) {
  // 缩放范围与共享滑块统一：适屏倍率的 10%–500%。
  const min = Math.max(0.00001, fittedZoom.value * CANVAS_ZOOM_MIN_PERCENT / 100)
  return Math.max(min, Math.min(fittedZoom.value * CANVAS_ZOOM_MAX_PERCENT / 100, next))
}
function setZoom(next: number) {
  cancelWheelZoom()
  const zoom = clampZoom(next)
  const ratio = zoom / Math.max(0.00001, store.zoom)
  store.panX *= ratio
  store.panY *= ratio
  store.zoom = zoom
  placeBoard()
}

function zoomBy(factor: number) {
  setZoom(store.zoom * factor)
}

function setZoomPercent(percent: number) {
  if (Number.isFinite(percent)) setZoom(fittedZoom.value * percent / 100)
}

function fitBoard() {
  cancelWheelZoom()
  if (mode.value === 'design' && designZone.value) {
    fitZone(designZone.value)
    return
  }
  fitAllBoard()
}

/** 显示整张画布全貌；不受是否已进入房间影响。 */
function fitAllBoard() {
  cancelWheelZoom()
  const v = canvasWindow.value
  if (!v || !v.clientWidth || !v.clientHeight) return
  const b = worldBounds.value
  store.zoom = Math.min(0.84, (v.clientWidth - 30) / b.width, (v.clientHeight - 30) / b.height)
  fittedZoom.value = store.zoom
  store.panX = 0
  store.panY = 0
  placeBoard()
}

function fitZone(z: Parameters<typeof fitCanvasZone>[0], padding = 80) {
  const v = canvasWindow.value
  if (!v || !v.clientWidth || !v.clientHeight) return
  cancelWheelZoom()
  const camera = fitCanvasZone(z, worldBounds.value, Math.max(80, v.clientWidth - 110), Math.max(80, v.clientHeight - 110), padding, viewRotation.value)
  store.zoom = camera.zoom
  fittedZoom.value = camera.zoom
  store.panX = camera.panX
  store.panY = camera.panY
  placeBoard()
}

function point(e: MouseEvent) {
  const rect = canvasWindow.value!.getBoundingClientRect()
  const world = canvasPointerWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top }, { width: rect.width, height: rect.height }, worldBounds.value, store, viewRotation.value)
  return { x: Math.round(world.x), y: Math.round(world.y) }
}

function rotateView(degrees: number) {
  if (drag.value || mode.value !== 'design') return
  viewRotation.value = ((viewRotation.value + degrees) % 360 + 360) % 360
  placementPointer.value = null
  nextTick(fitBoard)
}

interface DragState {
  mode: 'pan' | 'move' | 'furniture' | 'preview-furniture' | 'marquee' | 'zone' | 'arrow' | 'channel' | 'channel-width' | 'channel-travel' | 'constraints' | 'constraint' | 'region-draw' | 'region' | 'region-vertex' | 'region-edge' | 'facility-draw' | 'facility-line' | 'facility' | 'facility-vertex' | 'facility-clearance'
  pointerId?: number
  cx?: number
  cy?: number
  px?: number
  py?: number
  id?: string
  ox?: number
  oy?: number
  ow?: number
  moved?: boolean
  x?: number
  y?: number
  lastX?: number
  lastY?: number
  ids?: string[]
  dx?: number
  dy?: number
  /** 通道条带拖动的走向分量（沿通道轴向，毫米）：垂直分量改位置，走向分量平移起止窗口（LAYOUT-040）。 */
  dt?: number
  channelId?: string
  orientation?: 'vertical' | 'horizontal'
  edge?: 'min' | 'max'
  constraintHandle?: string
  vertexIndex?: number
  edgeIndex?: number
  referenceMark?: LayoutReferenceMark
  /** 已选整组上的第二次点击：只有未拖动时才切为单件编辑。 */
  singleEditId?: string
}

const drag = ref<DragState | null>(null)
/** 非“拖动”工具下由中键或空格触发的临时平移，通知工具栏同步高亮（与空间核对页 pan-change 语义一致）。 */
const temporaryPanning = computed(() => tool.value !== 'pan' && drag.value?.mode === 'pan')
watch(temporaryPanning, active => emit('panChange', active))
/** 拖动对象（纯平移除外）期间撤销/恢复会替换拖动中的对象引用，通知工具栏禁用历史操作。 */
const objectDragging = computed(() => !!drag.value && drag.value.mode !== 'pan')
watch(objectDragging, active => emit('dragChange', active))
const selectedFurniture = computed(() => furniture.value.find(item => item.id === selectedId.value) || null)
const selectedFurnitureIds = defineModel<string[]>('selectedFurnitureIds', { default: () => [] })
const selectedPreviewIds = ref<string[]>([])
watch(activePreview, preview => {
  if (!preview || !preview.manuallyAdjusted) {
    selectedPreviewIds.value = []
    return
  }
  const valid = new Set(preview.furniture.map(item => item.id))
  selectedPreviewIds.value = selectedPreviewIds.value.filter(id => valid.has(id))
})
const annotationLocked = defineModel<boolean>('annotationLocked', { default: false })
const regionEditBlocked = computed(() => props.readOnly || annotationLocked.value)
const selectedChannelIds = ref<string[]>([])
const selectedChannelId = computed(() => selectedChannelIds.value.at(-1) ?? null)
const channelEditorActive = ref(false)
/** 锁定标注时拦截四类标注的选中/拖动/删除等交互；返回 true 表示已拦截并提示。 */
function annotationInteractionBlocked(): boolean {
  if (!annotationLocked.value) return false
  report('已锁定标注，请先开锁', 'warning')
  return true
}
// 锁定标注时清空当前标注选中与编辑预览，避免残留选中项仍可删除/编辑。
watch(annotationLocked, locked => {
  if (!locked) return
  selectedChannelIds.value = []
  selectedConstraintIds.value = []
  constraintEditPreview.value = null
  selectedRegionIds.value = []
  regionEditPreview.value = null
  selectedFacilityIds.value = []
  facilityEditPreview.value = null
  resetSketch()
  if (regionPolygonRedrawId.value) {
    regionPolygonRedrawId.value = null
    if (tool.value === 'region-poly') tool.value = 'select'
  }
})
/** 一次性测距：端点自动识别——点对象为对象端点，点底图空白为坐标点；完成后再点开始新一次，Esc 或再点工具按钮退出。 */
const measureLinkActive = defineModel<boolean>('measureLinkActive', { default: false })
const linkPending = ref<{ kind: MeasureKind; id: string; point?: [number, number] } | null>(null)
const measureHover = ref<[number, number] | null>(null)
const measuredPair = ref<MeasureLinkObject[]>([])
const visibleReference = computed(() => activeReference.value || (measureLinkActive.value && suspendedReference.value?.zoneId === store.designZoneId ? suspendedReference.value : null))
const referenceReadonly = computed(() => !!visibleReference.value && !activeReference.value)
function measurementHighlighted(kind: MeasureKind, id: string): boolean {
  if (!measureLinkActive.value) return false
  if (linkPending.value?.kind === kind && linkPending.value.id === id) return true
  const pair = measuredPair.value[0]
  return !!pair && (pair.fromKind === kind && pair.fromId === id || pair.toKind === kind && pair.toId === id)
}
/** 量底图吸轴：两个坐标点之间接近屏幕水平/垂直时吸附；视图旋转后以屏幕方向为准。 */
function snapMeasurePoint(start: [number, number], next: { x: number; y: number }): [number, number] {
  const delta = rotateCanvasVector({ x: next.x - start[0], y: next.y - start[1] }, viewRotation.value)
  const snapped = snapAxisPoint({ x: 0, y: 0 }, delta, 8 / store.zoom).point
  const back = rotateCanvasVector(snapped, -viewRotation.value)
  return [start[0] + back.x, start[1] + back.y]
}
function pinMeasureEndpoint(kind: MeasureKind, id: string, endpoint: [number, number] | undefined, e: PointerEvent) {
  e.preventDefault()
  measureHover.value = null
  // 已有读数时再点不清空退出，而是把这次点击作为新一次测量的起点。
  if (measuredPair.value.length) { measuredPair.value = []; linkPending.value = null }
  if (!linkPending.value) {
    linkPending.value = { kind, id, point: endpoint }
    return
  }
  const pending = linkPending.value
  if (pending.kind === kind && pending.id === id && kind !== 'point') return
  linkPending.value = null
  measuredPair.value = [{ id: 'current-measurement', fromKind: pending.kind, fromId: pending.id, toKind: kind, toId: id, fromPoint: pending.point, toPoint: endpoint }]
}
function pinMeasureLink(kind: MeasureKind, id: string, e: PointerEvent) {
  pinMeasureEndpoint(kind, id, undefined, e)
}
/** 底图空白取点：两端都是坐标点时第二点对第一点吸轴，量桌椅宽深不用手对齐。 */
function pinMeasureCanvasPoint(e: PointerEvent) {
  const p = point(e)
  const start = linkPending.value?.kind === 'point' ? linkPending.value.point : undefined
  pinMeasureEndpoint('point', '', start ? snapMeasurePoint(start, p) : [p.x, p.y], e)
}
/** 测距墙边吸附：点击点距最近墙边 ≤16 屏幕像素则登记该墙边为端点，返回是否命中。通道/布置区让位给墙，家具/设施/建筑标注仍优先。 */
function pinMeasureWallNear(e: PointerEvent): boolean {
  const zone = designZone.value
  if (!zone) return false
  const ring = zoneRing(zone)
  if (ring.length < 2) return false
  const p = point(e)
  // point(e) 与 zone.polygon 同属画布渲染坐标系，直接比较，不做 y 轴翻转。
  const canvasPoint: [number, number] = [p.x, p.y]
  let edgeIndex = -1
  let best = Infinity
  for (let index = 0; index < ring.length; index++) {
    const distance = pointToSegmentDistanceMm(canvasPoint, ring[index]!, ring[(index + 1) % ring.length]!)
    if (distance < best) { best = distance; edgeIndex = index }
  }
  if (edgeIndex < 0 || best > 16 / store.zoom) return false
  pinMeasureLink('wall', wallEdgeId(zone.id, edgeIndex), e)
  return true
}

/** 测距高亮的墙边（待定端点 + 已测端点），贴合墙线画绿色描边。 */
const measuredWallEdges = computed<Array<{ id: string; a: [number, number]; b: [number, number] }>>(() => {
  const zone = designZone.value
  if (!zone || !measureLinkActive.value) return []
  const ring = zoneRing(zone)
  const refs: Array<{ kind: MeasureKind; id: string }> = []
  if (linkPending.value) refs.push(linkPending.value)
  const pair = measuredPair.value[0]
  if (pair) refs.push({ kind: pair.fromKind, id: pair.fromId }, { kind: pair.toKind, id: pair.toId })
  const edges: Array<{ id: string; a: [number, number]; b: [number, number] }> = []
  for (const ref of refs) {
    if (ref.kind !== 'wall') continue
    const parsed = parseWallEdgeId(ref.id)
    if (!parsed || parsed.zoneId !== zone.id) continue
    const a = ring[parsed.edgeIndex]
    const b = ring[(parsed.edgeIndex + 1) % ring.length]
    if (a && b) edges.push({ id: ref.id, a, b })
  }
  return edges
})

function clearMeasurement() {
  linkPending.value = null
  measureHover.value = null
  measuredPair.value = []
}
watch(measureLinkActive, active => {
  clearMeasurement()
  if (!active) {
    const suspended = suspendedReference.value
    suspendedReference.value = null
    // 若用户在测距中主动重新打开参考摆位，保留新状态，不用旧快照覆盖。
    if (suspended && !referenceEditing.value && suspended.zoneId === store.designZoneId) referenceEditing.value = suspended
    return
  }
  suspendedReference.value = activeReference.value ? cloneReferenceEditing(activeReference.value) : null
  referenceEditing.value = null
  store.cancelFurniturePlacement()
  store.cancelChannelPlacement()
  selectedChannelIds.value = []
  selectedConstraintIds.value = []
  constraintEditPreview.value = null
  selectedRegionIds.value = []
  regionEditPreview.value = null
  selectedFacilityIds.value = []
  facilityEditPreview.value = null
  selectedFurnitureIds.value = []
  selectedId.value = null
})
watch(() => store.designZoneId, clearMeasurement)

const selectedFurnitureItems = computed(() => furniture.value.filter(item => selectedFurnitureIds.value.includes(item.id)))
const selectedFurnitureLocked = computed(() => selectedFurnitureItems.value.length > 0 && selectedFurnitureItems.value.every(item => item.locked))
const selectedWholeManualGroup = computed(() => manualFurnitureWholeGroupSelected(selectedFurnitureIds.value, furniture.value))
const canSetManualMain = computed(() => !props.readOnly && selectedFurnitureItems.value.length === 1
  && canSetManualFurnitureMain(furniture.value, selectedFurnitureItems.value[0]!.id))

const arrayPanelOpen = ref(false)
const arrayColumns = ref(2)
const arrayRows = ref(2)
const arrayGapX = ref(0)
const arrayGapY = ref(800)
const arrayOptions = computed<FurnitureArrayOptions>(() => ({
  columns: Number(arrayColumns.value), rows: Number(arrayRows.value),
  gapXMm: Number(arrayGapX.value), gapYMm: Number(arrayGapY.value),
}))
const arrayOptionProblem = computed(() => furnitureArrayOptionsProblem(arrayOptions.value))
const arrayPreviewItems = computed(() => arrayPanelOpen.value && selectedFurnitureItems.value.length && !arrayOptionProblem.value
  ? planFurnitureArrayPreview(selectedFurnitureItems.value, arrayOptions.value) : [])
function toggleArrayPanel() {
  arrayPanelOpen.value = !arrayPanelOpen.value
}
function applyArrayPreview() {
  if (props.readOnly || !arrayPanelOpen.value || !selectedFurnitureItems.value.length || !store.designZoneId) return
  const zoneId = store.designZoneId
  const before = new Set(store.objects.map(object => object.id))
  const result = store.arrayFurnitureGroup([...selectedFurnitureIds.value], zoneId, { ...arrayOptions.value })
  if (result && !result.startsWith('已阵列')) { report(result, 'error'); return }
  const copiedIds = store.furnitureForZone(zoneId).filter(item => !before.has(item.id)).map(item => item.id)
  if (copiedIds.length) {
    selectedFurnitureIds.value = copiedIds
    selectedId.value = copiedIds.length === 1 ? copiedIds[0]! : null
  }
  report(result || `已阵列 ${copiedIds.length} 件副本，可撤销`, 'success')
  arrayPanelOpen.value = false
}
watch([mode, () => store.designZoneId], () => { arrayPanelOpen.value = false })

const growthEditor = ref<{
  handle: ManualGrowthHandle
  count: number
  combination: ManualGrowthCombination
  combinations: ManualGrowthCombination[]
  growthType: ManualGrowthType
  growthTypes: ManualGrowthType[]
  x: number
  y: number
} | null>(null)
const growthBusy = ref(false)
let growthOperation = 0
const growthHandles = computed(() => {
  if (props.readOnly || props.productMatchActive || mode.value !== 'design' || tool.value !== 'select'
    || placing.value || channelPlacing.value || obstaclePlacing.value || activeReference.value || activePreview.value || drag.value || growthBusy.value
    || rotatePreview.value != null || props.sizeRotationPreview != null) return []
  const selected = new Set(selectedFurnitureIds.value)
  if (!selected.size) return []
  const selectedUnits = new Set(selectedFurnitureItems.value.filter(item => !hasSelectedProduct(item)).map(item => item.manualUnitId).filter(Boolean))
  return manualFurnitureGrowthHandles(furniture.value).filter(handle => {
    const source = furniture.value.find(item => item.id === handle.sourceId)
    if (!source || source.locked) return false
    if (selected.has(handle.sourceId)) return true
    return !!source.manualUnitId && selectedUnits.has(source.manualUnitId)
  }).map(handle => {
    const screen = projectOverlayPoint(handle.x, handle.y)
    const source = furniture.value.find(item => item.id === handle.sourceId)
    const origin = source ? projectOverlayPoint(source.x + source.w / 2, source.y + source.h / 2) : screen
    const dx = screen.x - origin.x, dy = screen.y - origin.y
    const length = Math.hypot(dx, dy) || 1
    // 固定 24px 手柄不能盖住低缩放家具；沿扩展方向移到轮廓外再留 6px 空隙。
    return { ...handle, screen: { x: screen.x + dx / length * 18, y: screen.y + dy / length * 18 } }
  })
})
const growthEditorStyle = computed(() => {
  const editor = growthEditor.value
  if (!editor) return {}
  return {
    left: Math.max(8, Math.min(editor.x + 14, viewportSize.value.width - 238)) + 'px',
    top: Math.max(8, Math.min(editor.y + 14, viewportSize.value.height - 220)) + 'px',
  }
})
function closeGrowthEditor() {
  growthEditor.value = null
}
function cancelManualGrowth() {
  growthOperation++
  growthBusy.value = false
  closeGrowthEditor()
}
function openGrowthEditor(handle: ManualGrowthHandle, event: MouseEvent) {
  if (growthBusy.value) return
  commitRotateSelection()
  const screen = projectOverlayPoint(handle.x, handle.y)
  const combinations = handle.combinations || []
  const growthTypes = handle.growthTypes || []
  growthEditor.value = {
    handle: { ...handle }, count: 1,
    combination: combinations.includes('mirror') ? 'mirror' : combinations[0] || 'mirror',
    combinations,
    growthType: growthTypes.includes('straight') ? 'straight' : growthTypes[0] || 'straight',
    growthTypes,
    x: screen.x, y: screen.y,
  }
  event.preventDefault()
}
function activateGrowthHandle(handle: ManualGrowthHandle, event: MouseEvent) {
  const source = furniture.value.find(item => item.id === handle.sourceId)
  if (source && manualFurnitureHasCombinationOptions(source) || handle.growthTypes?.length) openGrowthEditor(handle, event)
  else void growFromHandle(handle, 1)
}
async function growFromHandle(handle: ManualGrowthHandle, count: number, combination: ManualGrowthCombination = 'mirror', growthType: ManualGrowthType = 'straight') {
  const zoneId = store.designZoneId
  if (!zoneId || growthBusy.value || props.readOnly || !Number.isInteger(count) || count < 1 || count > (handle.maxCount || 50)) return
  const token = ++growthOperation
  const context = recognitionGuard.contextKey.value
  const selection = JSON.stringify(selectedFurnitureIds.value)
  const handleKey = JSON.stringify([handle.key, handle.sourceId, handle.anchorId, handle.kind, handle.unitKind, handle.armIndex])
  growthBusy.value = true
  try {
    if (!await recognitionGuard.gateFurnitureEdit(zoneId)) return
    const currentHandle = manualFurnitureGrowthHandles(furniture.value).find(entry => entry.key === handle.key)
    if (token !== growthOperation || !canvasWindow.value || recognitionGuard.contextKey.value !== context
      || store.designZoneId !== zoneId || JSON.stringify(selectedFurnitureIds.value) !== selection
      || !currentHandle || JSON.stringify([currentHandle.key, currentHandle.sourceId, currentHandle.anchorId, currentHandle.kind, currentHandle.unitKind, currentHandle.armIndex]) !== handleKey) return
    const result = store.growManualFurniture(currentHandle, count, combination, growthType)
    const succeeded = !result || result.startsWith('已新增') || result.startsWith('已合并为对桌')
    report(result, result?.startsWith('已新增') || result?.startsWith('已合并为对桌') ? 'warning' : 'error')
    if (succeeded) {
      closeGrowthEditor()
      const ids = manualFurnitureGroupIds(furniture.value, currentHandle.sourceId)
      selectedFurnitureIds.value = ids
      selectedId.value = ids.length === 1 ? ids[0]! : null
    }
  } finally {
    if (token === growthOperation) growthBusy.value = false
  }
}
function submitGrowthEditor() {
  const editor = growthEditor.value
  if (editor) void growFromHandle(editor.handle, Number(editor.count), editor.combination, editor.growthType)
}
function setSelectedManualMain() {
  const item = selectedFurnitureItems.value[0]
  if (item && store.setManualFurnitureMain(item.id)) report('已设为主桌', 'success')
}
watch([mode, () => store.workspaceId, () => store.designZoneId], cancelManualGrowth)
const moveProblem = ref('')
/** 任意角度旋转：输入即渲染层预览；Enter 或焦点离开输入框（点击画布/切换选中/其他操作）自动落库；仅 Esc 放弃。 */
const rotateAngle = ref<number | ''>(45)
const rotatePreview = ref<{ ids: string[]; scope: string } | null>(null)
const { storageScope } = useAuth()
const furniturePlan = computed(() => store.designZoneId ? store.productFurniturePlanKey(store.designZoneId) : '')
const productGroups = ref<FurnitureProductGroupMap>({})
function reloadProductGroups() {
  productGroups.value = readFurnitureProductGroups(storageScope.value, store.workspaceId)
}
watch([storageScope, () => store.workspaceId], reloadProductGroups, { immediate: true })
const zoneProductGroups = computed(() => normalizeProductGroups(
  furniturePlan.value ? productGroups.value[furniturePlan.value] : undefined,
  furniture.value.map(item => item.id),
))
const selectedProductGroup = computed(() => productGroupForSelection(zoneProductGroups.value, selectedFurnitureIds.value))
function expandWithProductGroups(ids: string[]) {
  return expandProductGroupSelection(zoneProductGroups.value, ids)
}
function saveZoneProductGroups(groups: FurnitureProductGroup[]) {
  const plan = furniturePlan.value
  if (!plan) return
  // 失效家具记录只在读取时按当前家具过滤；写入保留原记录，撤销恢复家具后仍可继续使用。
  const next = { ...readFurnitureProductGroups(storageScope.value, store.workspaceId), [plan]: normalizeProductGroups(groups) }
  productGroups.value = next
  writeFurnitureProductGroups(storageScope.value, store.workspaceId, next)
}
function rawZoneProductGroups() {
  return furniturePlan.value
    ? normalizeProductGroups(readFurnitureProductGroups(storageScope.value, store.workspaceId)[furniturePlan.value]) : []
}
function combineSelectedFurniture() {
  if (props.readOnly || !store.designZoneId) return
  if (selectedFurnitureIds.value.length < 2 || selectedProductGroup.value) return
  saveZoneProductGroups(combineProductGroups(rawZoneProductGroups(), selectedFurnitureIds.value))
}
function ungroupSelectedFurniture() {
  if (props.readOnly || !store.designZoneId) return
  if (!selectedProductGroup.value) return
  const targetId = menuTargetId.value && selectedFurnitureIds.value.includes(menuTargetId.value)
    ? menuTargetId.value
    : selectedFurnitureIds.value[0]
  saveZoneProductGroups(ungroupProductGroups(rawZoneProductGroups(), selectedFurnitureIds.value))
  // 解除组合后立即收窄为当前家具，避免残留整组选中导致继续联动拖动/变换。
  if (targetId) {
    selectedFurnitureIds.value = [targetId]
    selectedId.value = targetId
  }
}
const productLocks = ref<FurnitureProductLockMap>({})
function reloadProductLocks() {
  productLocks.value = readFurnitureProductLocks(storageScope.value, store.workspaceId)
}
watch([storageScope, () => store.workspaceId], reloadProductLocks, { immediate: true })
const zoneLockedIds = computed(() => normalizeProductLocks(
  furniturePlan.value ? productLocks.value[furniturePlan.value] : undefined,
  furniture.value.map(item => item.id),
))
const selectedAllLocked = computed(() => allProductLocked(zoneLockedIds.value, selectedFurnitureIds.value))
function saveZoneProductLocks(ids: string[]) {
  const plan = furniturePlan.value
  if (!plan) return
  // 失效家具记录只在读取时按当前家具过滤；写入保留原记录，撤销恢复家具后仍可恢复锁定。
  const next = { ...readFurnitureProductLocks(storageScope.value, store.workspaceId), [plan]: normalizeProductLocks(ids) }
  productLocks.value = next
  writeFurnitureProductLocks(storageScope.value, store.workspaceId, next)
}
function rawZoneLockedIds() {
  return furniturePlan.value
    ? normalizeProductLocks(readFurnitureProductLocks(storageScope.value, store.workspaceId)[furniturePlan.value]) : []
}
function lockSelectedFurniture() {
  if (props.readOnly || !store.designZoneId || !selectedFurnitureIds.value.length) return
  saveZoneProductLocks(lockProductIds(rawZoneLockedIds(), selectedFurnitureIds.value))
}
function unlockSelectedFurniture() {
  if (props.readOnly || !store.designZoneId || !selectedFurnitureIds.value.length) return
  saveZoneProductLocks(unlockProductIds(rawZoneLockedIds(), selectedFurnitureIds.value))
}
const lockedMoveMessage = '已上锁，请先解锁后再移动家具'
function dragLockedProblem(ids: string[] | undefined) {
  return ids && anyProductLocked(rawZoneLockedIds(), ids) ? lockedMoveMessage : ''
}
function refreshFurnitureBrowserState() {
  reloadProductGroups()
  reloadProductLocks()
}
const rotateScope = computed(() => JSON.stringify([storageScope.value, store.workspaceId, store.designZoneId, store.schemeToken]))
watch(rotateScope, () => {
  cancelManualGrowth()
  discardRotatePreview()
  notifyService.dismissScope(canvasNotifyScope)
  furnitureDeletion.value = null
}, { flush: 'sync' })
watch(selectedFurnitureIds, ids => {
  // 底部家具栏可直接改选；清除旧泡泡图选中，避免工具栏残留及 Delete 误删区域。
  if (ids.length) {
    selectedRegionIds.value = []
    regionEditPreview.value = null
  }
  arrayPanelOpen.value = false
  commitRotateSelection()
})
const rotatePreviewAngle = computed(() => rotatePreview.value?.scope === rotateScope.value && rotatePreview.value.ids.length && typeof rotateAngle.value === 'number' && Number.isFinite(rotateAngle.value) && rotateAngle.value ? rotateAngle.value : null)
function productGroupRotatePreview(ids: string[], angle: number | null) {
  if (angle == null || !Number.isFinite(angle) || !angle || !zoneProductGroups.value.length) return new Map<string, FurnitureObject>()
  const expanded = new Set(expandWithProductGroups(ids))
  return rotateProductGroupItems(furniture.value.filter(item => expanded.has(item.id)), zoneProductGroups.value, angle)
}
const sizeGroupRotatePreview = computed(() => {
  const preview = props.sizeRotationPreview
  return preview && Number.isFinite(preview.angle) ? productGroupRotatePreview([preview.id], preview.angle) : new Map<string, FurnitureObject>()
})
const angleRotatePreview = computed(() => {
  const angle = rotatePreviewAngle.value
  if (angle == null || !selectedFurnitureItems.value.length) return new Map<string, FurnitureObject>()
  return new Map(rotateFurnitureItemsWithProductGroups(selectedFurnitureItems.value, furniture.value, zoneProductGroups.value, angle).map(item => [item.id, item]))
})
function rotatePreviewItem(item: FurnitureObject) {
  const sizePreview = props.sizeRotationPreview
  if (sizePreview && Number.isFinite(sizePreview.angle)) {
    const groupPreview = sizeGroupRotatePreview.value.get(item.id)
    if (groupPreview) return groupPreview
    if (sizePreview.id === item.id) {
      return { ...item, rotation: ((item.rotation + sizePreview.angle) % 360 + 360) % 360 }
    }
  }
  const anglePreview = angleRotatePreview.value.get(item.id)
  if (anglePreview) return anglePreview
  return rotatePreviewAngle.value !== null && rotatePreview.value?.ids.includes(item.id)
    ? { ...item, rotation: ((item.rotation + rotatePreviewAngle.value) % 360 + 360) % 360 }
    : item
}
/** 旋转校验失败原因（越界/重叠等），显示在画布提示栏。 */
const rotateProblem = ref('')
function onRotateAngleInput() {
  rotateProblem.value = ''
  const locked = furnitureLockedProblem(selectedFurnitureItems.value, '旋转家具')
  if (locked) { rotateProblem.value = locked; report(locked, 'warning'); return }
  if (growthEditor.value) cancelManualGrowth()
  if (!rotatePreview.value) rotatePreview.value = { ids: [...selectedFurnitureIds.value], scope: rotateScope.value }
}
function discardRotatePreview() {
  if (rotatePreview.value) rotateAngle.value = ''
  rotatePreview.value = null
  rotateProblem.value = ''
}
/** 有待应用的预览时按输入角度落库（快照输入时的选中集）；校验失败保留选中并在画布提示栏显示原因。Enter 提交成功时取消选中，让用户看到应用后的成品状态。 */
function commitRotateSelection(deselect = false) {
  if (props.readOnly) return
  const draft = rotatePreview.value
  if (!draft?.ids.length) return
  rotatePreview.value = null
  if (draft.scope !== rotateScope.value || mode.value !== 'design' || !store.designZoneId) {
    rotateAngle.value = ''
    return
  }
  const result = store.rotateFurnitureGroup(draft.ids, store.designZoneId, Number(rotateAngle.value))
  if (result && !result.startsWith('已旋转')) {
    rotateAngle.value = ''
    rotateProblem.value = result
    return
  }
  rotateProblem.value = ''
  report(result, 'warning')
  if (deselect) {
    selectedFurnitureIds.value = []
    selectedId.value = null
  }
}
watch(() => activeReference.value?.zoneId, () => {
  if (drag.value?.mode === 'furniture') drag.value = null
  dragSnapGuides.value = { x: null, y: null }
  placementPointer.value = null

  if (activeReference.value) {
    selectedFurnitureIds.value = []
    selectedId.value = null
  }
})
const referenceFurnitureItems = computed(() => {
  const state = visibleReference.value
  if (!state?.crop) return []
  return state.marks.flatMap((mark, index) => {
    const item = referenceFurniture(mark, state.crop!, state.zoneId, 'reference-' + index)
    return item ? [{ item, index, mark }] : []
  })
})
const measurementFurniture = computed(() => [...dimensionFurniture.value, ...referenceFurnitureItems.value.map(entry => entry.item)])
const selectedReference = computed(() => referenceFurnitureItems.value.find(entry => entry.index === activeReference.value?.selected)?.item)
const editableFurniture = computed(() => activeReference.value ? referenceFurnitureItems.value.map(entry => entry.item) : furniture.value)
function dragFurnitureItem(item: FurnitureObject) {
  const d = drag.value
  const moved = d?.mode === 'furniture' && d.ids?.includes(item.id) ? { ...item, x: item.x + (d.dx || 0), y: item.y + (d.dy || 0) } : item
  return rotatePreviewItem(moved)
}
/** 参考草稿与正式画布使用同一占地几何以标出冲突；拖动过程按实时位置更新双方描边。 */
const displayedReferenceFurniture = computed(() => referenceFurnitureItems.value.map(entry => dragFurnitureItem(entry.item)))
const referenceOverlappingIds = computed(() => new Set(furnitureOverlapPairs(displayedReferenceFurniture.value).flatMap(pair => pair.map(item => item.id))))
const referenceOutsideIds = computed(() => {
  const ring = designZone.value?.polygon || []
  if (ring.length < 3) return new Set<string>()
  return new Set(displayedReferenceFurniture.value.filter(item => !officeFurnitureFootprintWithinRoom(item, ring)).map(item => item.id))
})
function referenceOutline(id: string) {
  return referenceOverlappingIds.value.has(id) || referenceOutsideIds.value.has(id)
    ? `${2 / store.zoom}px dashed #b74032`
    : undefined
}
/** 组号沿用底部选品槽位；逐件选品状态并入同一中心角标，避免单件勾与组号重叠。 */
const furnitureStatusBadges = computed(() => {
  if (mode.value !== 'design' || activeReference.value || !store.designZoneId) return []
  const badges = new Map<string, { badge: string; selected: boolean }>()
  for (const slot of catalogSelectionSlots(store.furnitureForZone(store.designZoneId))) {
    const grouped = slot.items.length >= 2
    for (const item of slot.items) {
      const selected = hasSelectedProduct(item)
      const badge = grouped ? slotItemBadge(slot, item.id) : ''
      if (!badge && !selected) continue
      badges.set(item.id, { badge, selected })
    }
  }
  return displayedFurniture.value.flatMap(item => {
    const state = badges.get(item.id)
    const role = item.manualDeskRole === 'main' ? '主桌' : item.manualDeskRole === 'continuation' ? '续桌' : ''
    if (!state && !role) return []
    return [{
      item,
      badge: [state?.badge, role].filter(Boolean).join(' · '),
      selected: state?.selected || false,
      role,
      preview: false,
    }]
  })
})
/** 预览态主续角标独立叠加；旧 replaceIds 家具仍由 displayedFurniture 过滤，避免重复。 */
const previewDeskRoleBadges = computed(() => {
  if (mode.value !== 'design' || activeReference.value || !activePreview.value) return []
  return activePreview.value.furniture.flatMap((item) => {
    const role = item.manualDeskRole === 'main' ? '主桌' : item.manualDeskRole === 'continuation' ? '续桌' : ''
    if (!role) return []
    return [{ item, badge: role, selected: false, role, preview: true }]
  })
})
const displayedStatusBadges = computed(() => [...furnitureStatusBadges.value, ...previewDeskRoleBadges.value])
function furnitureStatusBadgeStyle(entry: { item: FurnitureObject; badge: string; preview?: boolean }) {
  const item = entry.preview ? previewDragItem(entry.item) : dragFurnitureItem(entry.item)
  const screen = projectOverlayPoint(item.x + item.w / 2, item.y + item.h / 2)
  return {
    left: screen.x + 'px',
    top: screen.y + 'px',
    width: entry.badge ? undefined : '18px',
    height: '18px',
    minWidth: '18px',
    padding: entry.badge ? '0 2px' : '0',
    fontSize: entry.badge ? '10px' : '12px',
    whiteSpace: 'nowrap',
    transform: 'translate(-50%, -50%)',
  }
}
/** 锁标识使用固定屏幕像素，避免随画布缩放变得不可见；跟随家具实际占地右上角。 */
const furnitureLockBadges = computed(() => {
  if (mode.value !== 'design') return []
  return displayedFurniture.value.filter(item => item.locked).map(item => {
    const footprint = officeFurnitureFootprint(dragFurnitureItem(item))
    const screen = projectOverlayPoint(footprint.x + footprint.w, footprint.y)
    return { item, style: { left: screen.x + 'px', top: screen.y + 'px', transform: 'translate(-35%, -65%)' } }
  })
})
const dragSnapGuides = ref<{ x: number | null; y: number | null }>({ x: null, y: null })
watch(selectedId, id => {
  // 侧栏或右键等其他入口改选对象时，同样取消旧泡泡图选中。
  if (id) {
    selectedRegionIds.value = []
    regionEditPreview.value = null
  }
  if (id && furniture.value.some(item => item.id === id) && !selectedFurnitureIds.value.includes(id)) {
    selectedFurnitureIds.value = expandWithProductGroups([id])
  }
})
// 恢复被删除的家具时立即撤下提示，重新删除同一件家具仍会产生新结果。
watch(() => furnitureDeletion.value && store.objects.some(item => furnitureDeletion.value?.ids.includes(item.id)), restored => {
  if (!restored || !furnitureDeletion.value) return
  notifyService.dismiss(furnitureDeletion.value.notificationId)
  furnitureDeletion.value = null
})

function reportFurnitureDeletion(ids: string[]) {
  const notificationId = notifyService.notify({
    message: '已删除模块，可点击工具栏撤销恢复',
    type: 'success',
    scopeId: canvasNotifyScope,
  })
  furnitureDeletion.value = { ids, notificationId }
}

function deleteSelection() {
  if (props.readOnly) return
  if (activeReference.value) { deleteReferenceSelection(activeReference.value); return }
  if (mode.value === 'design' && selectedFurnitureIds.value.length && store.designZoneId) {
    const ids = [...selectedFurnitureIds.value]
    const locked = furnitureLockedProblem(selectedFurnitureItems.value, '删除家具')
    if (locked) { report(locked, 'warning'); return }
    if (store.deleteFurnitureGroup(ids, store.designZoneId)) {
      reportFurnitureDeletion(ids)
      selectedFurnitureIds.value = []
      selectedId.value = null
    }
    return
  }
  const object = visibleObjects.value.find(item => item.id === selectedId.value)
  if (!object || (mode.value === 'design' && object.kind === 'zone')) return
  if (store.deleteObject(object.id)) {
    if (object.kind === 'furniture') reportFurnitureDeletion([object.id])
    selectedId.value = null
    selectedFurnitureIds.value = []
  }
}

function rotateSelection() {
  if (props.readOnly) return
  if (activeReference.value) { rotateReferenceSelection(activeReference.value); return }
  if (selectedDoorClearance.value) { rotateSelectedConstraintDoor(); return }
  if (mode.value !== 'design' || !store.designZoneId || !selectedFurnitureIds.value.length) return
  rotateProblem.value = ''
  const result = store.rotateFurnitureGroup(selectedFurnitureIds.value, store.designZoneId)
  report(result, result?.startsWith('已旋转') ? 'warning' : 'error')
}

function mirrorSelection(axis: 'x' | 'y' = 'x') {
  if (props.readOnly || mode.value !== 'design' || !store.designZoneId || !selectedFurnitureIds.value.length) return
  report(store.mirrorFurnitureGroup(selectedFurnitureIds.value, store.designZoneId, canvasMirrorAxisForView(axis, viewRotation.value)), 'error')
}

function selectCopiedFurniture(before: Set<string>) {
  if (!store.designZoneId) return
  const ids = store.furnitureForZone(store.designZoneId).filter(item => !before.has(item.id)).map(item => item.id)
  if (!ids.length) return
  selectedFurnitureIds.value = ids
  selectedId.value = ids.length === 1 ? ids[0]! : null
}

async function duplicateSelection() {
  if (props.readOnly || mode.value !== 'design' || !store.designZoneId || !selectedFurnitureIds.value.length) return
  const before = new Set(store.objects.map(item => item.id))
  const zoneId = store.designZoneId, floorId = store.workspaceId
  const account = useAuth().storageScope.value
  const result = await store.duplicateFurnitureGroup(selectedFurnitureIds.value, zoneId)
  if (store.workspaceId !== floorId || store.designZoneId !== zoneId || useAuth().storageScope.value !== account) return
  report(result, result?.startsWith('已复制') ? 'warning' : 'error')
  if (!result || result.startsWith('已复制')) selectCopiedFurniture(before)
}

function toggleSelectedFurnitureLock() {
  if (props.readOnly || mode.value !== 'design' || activeReference.value || !selectedFurnitureIds.value.length) return
  const items = selectedFurnitureItems.value
  const nextLocked = !items.every(item => item.locked)
  const result = store.setFurnitureLocked(items.map(item => item.id), nextLocked)
  if (result) report(result, 'error')
  else report(nextLocked ? '已锁定所选家具，可撤销；锁定后可选中查看但不可拖动或删除' : '已解锁所选家具，可撤销', 'success')
}

function copySelectedFurnitureStyle() {
  if (props.readOnly || mode.value !== 'design' || activeReference.value) return
  if (selectedFurnitureIds.value.length !== 1) { report('请选择一件家具复制样式', 'warning'); return }
  const result = store.copyFurnitureStyle(selectedFurnitureIds.value[0]!)
  report(result || '已复制样式，选中目标家具后按 Ctrl+Alt+V 粘贴', result ? 'error' : 'success')
}

function pasteSelectedFurnitureStyle() {
  if (props.readOnly || mode.value !== 'design' || !store.designZoneId || activeReference.value) return
  if (!selectedFurnitureIds.value.length) { report('请先选择要粘贴样式的家具', 'warning'); return }
  const result = store.pasteFurnitureStyle(selectedFurnitureIds.value, store.designZoneId)
  if (result === '样式相同，无需更新') { report(result, 'info'); return }
  report(result || '已粘贴样式，可撤销；仅更新款式/尺寸等样式字段', result ? 'error' : 'success')
}

const facilityClipboard = ref<SpatialFacility | null>(null)
const lastCopiedKind = ref<'furniture' | 'facility' | null>(null)

function copySelection() {
  if (props.readOnly || mode.value !== 'design' || !store.designZoneId || !selectedFurnitureIds.value.length) return
  if (store.copyFurnitureSelection(selectedFurnitureIds.value, store.designZoneId)) {
    lastCopiedKind.value = 'furniture'
    notifyService.dismissScope(canvasNotifyScope)
  }
}

function copySelectedFacility() {
  if (props.readOnly || mode.value !== 'design' || !selectedFacility.value) return
  facilityClipboard.value = JSON.parse(JSON.stringify(selectedFacility.value)) as SpatialFacility
  lastCopiedKind.value = 'facility'
  report(`已复制${facilityLabel(selectedFacility.value.kind, selectedFacility.value.subKind)}，按 Ctrl+V 粘贴`, 'success')
}

function pasteFacility() {
  if (props.readOnly || mode.value !== 'design' || !designZone.value || !facilityClipboard.value) return
  const zone = designZone.value
  const src = facilityClipboard.value
  const offsets: Array<[number, number]> = [[200, -200], [-200, 200], [200, 200], [0, 0]]
  for (const [dx, dy] of offsets) {
    const rawPoints = src.pointsMm.map(([x, y]): [number, number] => [x + dx, y + dy])
    const snappedPoints = src.kind === 'SKIRTING' && rawPoints.length === 2
      ? snapLineToZoneWall(zone, rawPoints[0]!, rawPoints[1]!, Infinity) || rawPoints
      : rawPoints
    const candidate: SpatialFacility = {
      ...JSON.parse(JSON.stringify(src)) as SpatialFacility,
      facilityId: uid('fa'),
      spaceId: zone.id,
      pointsMm: snappedPoints,
    }
    const problem = store.saveZoneFacility(zone.id, candidate)
    if (!problem) {
      selectedFacilityIds.value = [candidate.facilityId]
      facilityClipboard.value = JSON.parse(JSON.stringify(candidate)) as SpatialFacility
      lastCopiedKind.value = 'facility'
      report(`已粘贴${facilityLabel(candidate.kind, candidate.subKind)}，可拖动或缩放调整`, 'success')
      return
    }
  }
  report('当前空间内暂无合适位置粘贴该标注', 'warning')
}

function canPasteFurniture() {
  return !props.readOnly && !props.updatingScheme && !props.productMatchActive && mode.value === 'design'
    && !placing.value && !channelPlacing.value && !obstaclePlacing.value && !drag.value && !activeReference.value
}

async function pasteSelection() {
  const zoneId = store.designZoneId, clipboard = store.furnitureClipboard
  if (!zoneId || !clipboard || !canPasteFurniture()) return
  const problem = store.furnitureClipboardPasteProblem(zoneId)
  if (problem) {
    report(problem, 'error')
    return
  }
  const context = recognitionGuard.contextKey.value
  if (!await recognitionGuard.gateFurnitureEdit(zoneId)) return
  if (!canvasWindow.value || !canPasteFurniture() || recognitionGuard.contextKey.value !== context
    || store.furnitureClipboard !== clipboard) return
  const before = new Set(store.objects.map(item => item.id))
  const floorId = store.workspaceId, account = useAuth().storageScope.value
  const result = await store.pasteFurnitureClipboard(zoneId)
  if (store.workspaceId !== floorId || store.designZoneId !== zoneId || useAuth().storageScope.value !== account) return
  report(result, result?.startsWith('已粘贴') ? 'warning' : 'error')
  if (!result || result.startsWith('已粘贴')) selectCopiedFurniture(before)
}

function chooseTool(t: string) {
  if (mode.value === 'design' && ['zone', 'arrow'].includes(t)) return
  tool.value = t
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedChannelIds.value = []
  moveProblem.value = ''
}

let wheelRafId: number | null = null
let pendingWheelZoom: number | null = null

function cancelWheelZoom() {
  if (wheelRafId !== null) cancelAnimationFrame(wheelRafId)
  wheelRafId = null
  pendingWheelZoom = null
}

function onWheel(e: WheelEvent) {
  if (!e.deltaY) return
  const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09
  pendingWheelZoom = clampZoom((pendingWheelZoom ?? store.zoom) * factor)
  if (wheelRafId !== null) return
  wheelRafId = requestAnimationFrame(() => {
    const zoom = pendingWheelZoom
    wheelRafId = null
    pendingWheelZoom = null
    if (zoom !== null && zoom !== store.zoom) setZoom(zoom)
  })
}

function onChannelPointerDown(channel: LayoutChannel, e: PointerEvent) {
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value) return
  if (annotationInteractionBlocked()) return
  if (measureLinkActive.value) { if (pinMeasureWallNear(e)) return; pinMeasureLink('channel', channel.id, e); return }
  // Shift+左键 = 加选/取消通道，用于多对象两两测距；不进入拖动。
  if (e.shiftKey) {
    const togglingOff = selectedChannelIds.value.includes(channel.id)
    selectedChannelIds.value = togglingOff ? selectedChannelIds.value.filter(id => id !== channel.id) : [...selectedChannelIds.value, channel.id]
    channelEditorActive.value = false
    e.preventDefault()
    return
  }
  // Ctrl/Cmd+左键点条带 = 复制并立即连续放置（浮动编辑卡可能被顶部提示遮挡时的可靠入口）。
  if (!props.readOnly && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    const zone = designZone.value
    if (zone && store.copyZoneChannel(zone.id, channel.id)) {
      channelCopyMayOpenContextMenu = store.beginChannelPlacement(zone.id) && e.ctrlKey
    }
    return
  }
  // 点选条带即选中通道（与家具/对象选中互斥），拖动提交后选中保持。
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedRegionIds.value = []
  selectedFacilityIds.value = []
  selectedConstraintIds.value = []
  constraintEditPreview.value = null
  selectedChannelIds.value = [channel.id]
  channelEditorActive.value = true
  if (props.readOnly) return
  const p = point(e)
  drag.value = { mode: 'channel', channelId: channel.id, orientation: channel.orientation, cx: p.x, cy: p.y, ox: channel.offsetMm, dx: 0 }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

/** 宽度拖柄：拖 max 边只改宽度；拖 min 边同时改位置与宽度（远端固定）。净距不变，钳制使禁放带不出包围盒。 */
function onChannelEdgePointerDown(channel: LayoutChannel, edge: 'min' | 'max', e: PointerEvent) {
  if (props.readOnly) return
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value) return
  if (annotationInteractionBlocked()) return
  const p = point(e)
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedChannelIds.value = [channel.id]
  drag.value = { mode: 'channel-width', channelId: channel.id, orientation: channel.orientation, edge, cx: p.x, cy: p.y, ox: channel.offsetMm, ow: channel.widthMm, dx: 0 }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

/** 走向端点拖柄（LAYOUT-040）：min=走向起点、max=终点；ox 记录按下时该端的有效值（缺省端取包围盒边界），拖动经 clampChannelTravelEndpoint 钳制，拖回边界恢复贯通。 */
function onChannelTravelPointerDown(channel: LayoutChannel, edge: 'min' | 'max', e: PointerEvent) {
  if (props.readOnly) return
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value || !designZone.value) return
  if (annotationInteractionBlocked()) return
  const span = channelTravelSpan(designZone.value, channel)
  if (!span) return
  const p = point(e)
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedChannelIds.value = [channel.id]
  const origin = edge === 'min'
    ? (Number.isFinite(channel.startMm) ? channel.startMm! : span.axisMin)
    : (Number.isFinite(channel.endMm) ? channel.endMm! : span.axisMax)
  drag.value = { mode: 'channel-travel', channelId: channel.id, orientation: channel.orientation, edge, cx: p.x, cy: p.y, ox: origin, dx: 0 }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

function onConstraintPointerDown(area: LayoutExclusion, handle: string, e: PointerEvent) {
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value) return
  if (annotationInteractionBlocked()) return
  if (measureLinkActive.value) { pinMeasureLink('obstacle', area.id, e); return }
  if (!isEditableConstraint(area)) return
  const obstacle = designZone.value?.obstacles?.find(item => item.obstacleId === area.id)
  if (!obstacle) return
  // Shift+左键 = 加选/取消建筑标注，用于多对象两两测距；不进入拖动。
  if (e.shiftKey) {
    const togglingOff = selectedConstraintIds.value.includes(area.id)
    selectedConstraintIds.value = togglingOff ? selectedConstraintIds.value.filter(id => id !== area.id) : [...selectedConstraintIds.value, area.id]
      constraintEditPreview.value = null
    e.preventDefault()
    return
  }
  const p = point(e)
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedChannelIds.value = []
  selectedRegionIds.value = []
  selectedFacilityIds.value = []
  selectedConstraintIds.value = [area.id]
  if (obstacle.kind === 'DOOR_OPENING' && handle === 'move') {
    constraintEditPreview.value = null
    e.preventDefault()
    return
  }
  constraintEditPreview.value = JSON.parse(JSON.stringify(obstacle)) as SpatialObstacle
  constraintEditProblem.value = ''
  drag.value = { mode: 'constraint', id: area.id, constraintHandle: handle, cx: p.x, cy: p.y, px: e.clientX, py: e.clientY, moved: false }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

const selectedWallObstacleInfo = computed(() => {
  if (mode.value !== 'design' || !designZone.value || !selectedConstraint.value || drag.value) return null
  if (!['DOOR_CLEARANCE', 'DOUBLE_DOOR', 'SLIDING_DOOR', 'DOOR_OPENING', 'WINDOW'].includes(selectedConstraint.value.kind)) return null
  return wallObstacleDistances(designZone.value, selectedConstraint.value)
})

const wallObstacleScreen = computed(() => {
  const info = selectedWallObstacleInfo.value
  if (!info) return null
  const toScreen = (pt: [number, number]) => canvasWorldToScreen(
    { x: pt[0], y: pt[1] },
    viewportSize.value,
    worldBounds.value,
    { zoom: store.zoom, panX: 0, panY: 0 },
    viewRotation.value,
  )
  const wStart = toScreen(info.wallStartCanvas)
  const sStart = toScreen(info.segStartCanvas)
  const sEnd = toScreen(info.segEndCanvas)
  const wEnd = toScreen(info.wallEndCanvas)
  const nRaw = rotateCanvasVector({ x: info.wallNormalCanvas[0], y: info.wallNormalCanvas[1] }, viewRotation.value)
  const nLen = Math.hypot(nRaw.x, nRaw.y) || 1
  const nx = nRaw.x / nLen
  const ny = nRaw.y / nLen
  const offsetPx = 22
  const shift = (p: { x: number; y: number }) => ({ x: p.x + nx * offsetPx, y: p.y + ny * offsetPx })
  const tick = (p: { x: number; y: number }) => ({ x1: p.x - nx * 4, y1: p.y - ny * 4, x2: p.x + nx * 4, y2: p.y + ny * 4 })
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const a0 = shift(wStart), a1 = shift(sStart), a2 = shift(sEnd), a3 = shift(wEnd)
  return {
    info,
    line: { x1: a0.x, y1: a0.y, x2: a3.x, y2: a3.y },
    ticks: [tick(a0), tick(a1), tick(a2), tick(a3)],
    startMid: mid(a0, a1),
    widthMid: mid(a1, a2),
    endMid: mid(a2, a3),
    startLenPx: Math.hypot(a1.x - a0.x, a1.y - a0.y),
    endLenPx: Math.hypot(a3.x - a2.x, a3.y - a2.y),
  }
})

type WallObstacleEditTarget = 'start' | 'end' | 'width'
const wallObstacleEditTarget = ref<WallObstacleEditTarget | null>(null)
const wallObstacleEditValue = ref('')
const wallObstacleInputRef = ref<HTMLInputElement | HTMLInputElement[] | null>(null)
let wallObstacleEditClosed = false

function openWallObstacleEditor(target: WallObstacleEditTarget) {
  if (props.readOnly || annotationLocked.value) return
  const info = selectedWallObstacleInfo.value
  if (!info) return
  wallObstacleEditClosed = false
  wallObstacleEditTarget.value = target
  const current = target === 'start' ? info.startDistanceMm : target === 'end' ? info.endDistanceMm : info.widthMm
  wallObstacleEditValue.value = String(Math.round(current))
  nextTick(() => {
    const el = Array.isArray(wallObstacleInputRef.value) ? wallObstacleInputRef.value[0] : wallObstacleInputRef.value
    el?.focus()
    el?.select()
  })
}

function cancelWallObstacleEditor() {
  wallObstacleEditClosed = true
  wallObstacleEditTarget.value = null
}

function commitWallObstacleDistance(side: 'start' | 'end', rawValue: number) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle) return
  if (!Number.isFinite(rawValue) || rawValue < 0) {
    report('请输入有效的非负离墙距离（mm）', 'error')
    return
  }
  const currentInfo = wallObstacleDistances(zone, obstacle)
  const currentDist = currentInfo ? (side === 'start' ? currentInfo.startDistanceMm : currentInfo.endDistanceMm) : null
  if (currentDist !== null && Math.abs(currentDist - rawValue) < 0.001) return
  const next = moveWallObstacleByDistance(zone, obstacle, side, rawValue)
  if (!next) {
    report('离墙距离超出所在墙段范围或与其他构件冲突', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '离墙距离已更新，可撤销', problem ? 'error' : 'success')
}

function submitWallObstacleEditor() {
  if (wallObstacleEditClosed || !wallObstacleEditTarget.value) return
  wallObstacleEditClosed = true
  const target = wallObstacleEditTarget.value
  const raw = String(wallObstacleEditValue.value ?? '').trim()
  const value = Number(raw)
  wallObstacleEditTarget.value = null
  if (raw === '' || !Number.isFinite(value)) return
  if (target === 'start' || target === 'end') {
    commitWallObstacleDistance(target, value)
    return
  }
  const obstacle = selectedConstraint.value
  if (!obstacle) return
  if (obstacle.kind === 'DOUBLE_DOOR') {
    resizeSelectedDoubleDoorTotal(value)
    return
  }
  if (obstacle.kind === 'SLIDING_DOOR') {
    resizeSelectedSlidingDoor('width', value)
    return
  }
  const key = obstacle.kind === 'DOOR_CLEARANCE' ? 'radius' : 'length'
  resizeSelectedConstraint(key, { target: { valueAsNumber: value, value: String(value) } } as unknown as Event)
}

function resizeSelectedDoubleDoorTotal(totalWidthMm: number) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle || obstacle.kind !== 'DOUBLE_DOOR') return
  const parts = doubleDoorParts(obstacle)
  if (!parts || !Number.isFinite(totalWidthMm) || totalWidthMm < MIN_DOUBLE_DOOR_LEAF_MM * 2) {
    report(`双开门总宽度不能小于 ${MIN_DOUBLE_DOOR_LEAF_MM * 2} mm`, 'error')
    return
  }
  const ratio = parts.leftWidthMm / Math.max(1, parts.leftWidthMm + parts.rightWidthMm)
  const left = Math.max(MIN_DOUBLE_DOOR_LEAF_MM, Math.min(totalWidthMm - MIN_DOUBLE_DOOR_LEAF_MM, Math.round(totalWidthMm * ratio)))
  const right = Math.round(totalWidthMm - left)
  const next = resizeDoubleDoor(zone, obstacle, left, right)
  if (!next) {
    report('双开门宽度超出所在墙段或与其他构件冲突', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '双开门宽度已更新，可撤销', problem ? 'error' : 'success')
}

function resizeSelectedDoubleDoorLeaf(side: 'left' | 'right', rawValue: number) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle || obstacle.kind !== 'DOUBLE_DOOR') return
  const parts = doubleDoorParts(obstacle)
  if (!parts) return
  const left = side === 'left' ? rawValue : parts.leftWidthMm
  const right = side === 'right' ? rawValue : parts.rightWidthMm
  const next = resizeDoubleDoor(zone, obstacle, left, right)
  if (!next) {
    report(`单扇宽度不能小于 ${MIN_DOUBLE_DOOR_LEAF_MM} mm 或超出所在墙段`, 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '双开门扇宽已更新，可撤销', problem ? 'error' : 'success')
}

function equalizeSelectedDoubleDoor() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle || obstacle.kind !== 'DOUBLE_DOOR') return
  const parts = doubleDoorParts(obstacle)
  if (!parts) return
  const half = Math.max(MIN_DOUBLE_DOOR_LEAF_MM, Math.round(parts.totalWidthMm / 2))
  const next = resizeDoubleDoor(zone, obstacle, half, half)
  if (!next) {
    report('无法改为等宽，请检查墙段或冲突', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '已设为等宽双开门，可撤销', problem ? 'error' : 'success')
}

function swapSelectedDoubleDoorLeaves() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle || obstacle.kind !== 'DOUBLE_DOOR') return
  const next = swapDoubleDoorLeaves(zone, obstacle)
  if (!next) {
    report('互换后与墙面或窗冲突', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '已互换左右扇宽，可撤销', problem ? 'error' : 'success')
}

function flipSelectedDoubleDoorSide() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle || obstacle.kind !== 'DOUBLE_DOOR') return
  const next = flipDoubleDoorSide(zone, obstacle)
  if (!next) {
    report('切换开向后与墙面或窗冲突', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '已切换双开门开向，可撤销', problem ? 'error' : 'success')
}

function resizeSelectedSlidingDoor(field: 'width' | 'depth', rawValue: number) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle || obstacle.kind !== 'SLIDING_DOOR') return
  const parts = slidingDoorParts(obstacle)
  if (!parts) return
  const widthMm = field === 'width' ? rawValue : parts.widthMm
  const depthMm = field === 'depth' ? rawValue : parts.depthMm
  const next = resizeSlidingDoor(zone, obstacle, widthMm, depthMm)
  if (!next) {
    report(field === 'depth' ? `门前净空深度不能小于 ${MIN_SLIDING_DOOR_CLEARANCE_MM} mm 或超出空间范围` : '推拉门宽度无效或超出所在墙段范围', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '推拉门尺寸已更新，可撤销', problem ? 'error' : 'success')
}

function flipSelectedSlidingDoorSide() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, obstacle = selectedConstraint.value
  if (!zone || !obstacle || obstacle.kind !== 'SLIDING_DOOR') return
  const next = flipSlidingDoorSide(zone, obstacle)
  if (!next) {
    report('切换净空侧后与墙面或窗冲突', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, next)
  report(problem || '已切换推拉门净空侧，可撤销', problem ? 'error' : 'success')
}

watch([selectedConstraintId, () => store.designZoneId, () => props.readOnly, annotationLocked], () => {
  cancelWallObstacleEditor()
})

function removeSelectedConstraint() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  if (!designZone.value || !selectedConstraintId.value) return
  const label = obstacleLabel(selectedConstraint.value?.kind || 'NO_PLACEMENT')
  if (store.removeZoneObstacle(designZone.value.id, selectedConstraintId.value)) { report(`已删除${label}，可撤销`, 'success') }
  selectedConstraintIds.value = []
  constraintEditPreview.value = null
}

function resizeSelectedConstraint(key: 'width' | 'depth' | 'radius' | 'length', event: Event) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const area = selectedConstraintArea.value, obstacle = selectedConstraint.value
  const input = event.target as HTMLInputElement
  const value = input.valueAsNumber
  if (!area || !obstacle) return
  if (obstacle.kind === 'DOOR_OPENING' && key === 'length' && !validDoorOpeningLength(value)) {
    input.value = String(Math.round(windowAreaLength(area)))
    report(`门洞长度不能小于 ${MIN_DOOR_OPENING_LENGTH_MM} mm`, 'error')
    return
  }
  if (!Number.isFinite(value) || value < 1) return
  let next: SpatialObstacle | null = null
  if ((obstacle.kind === 'WINDOW' || obstacle.kind === 'DOOR_OPENING') && designZone.value) {
    if (key !== 'length') return
    next = resizeWindowOnWall(designZone.value, obstacle, value)
  } else if (obstacle.kind === 'DOOR_CLEARANCE') {
    if (key !== 'radius') return
    next = resizeDoorClearance(obstacle, value)
  } else {
    const width = key === 'width' ? value : area.w, depth = key === 'depth' ? value : area.h
    const center = { x: area.x + area.w / 2, y: area.y + area.h / 2 }
    next = rectangleObstacle(obstacle.spaceId!, obstacle.kind, { x: center.x - width / 2, y: -center.y - depth / 2 }, { x: center.x + width / 2, y: -center.y + depth / 2 }, obstacle.obstacleId)
  }
  if (!next) { report(obstacle.kind === 'WINDOW' || obstacle.kind === 'DOOR_OPENING' ? '开口长度无效或超过所在墙段长度' : '标注尺寸无效', 'error'); return }
  const snapped = designZone.value && (obstacle.kind === 'WINDOW' || obstacle.kind === 'DOOR_OPENING' || obstacle.kind === 'DOOR_CLEARANCE')
    ? snapObstacleToZone(designZone.value, next, Infinity).obstacle
    : designZone.value && snapEnabled.value ? snapObstacleToZone(designZone.value, next, Math.min(8 / store.zoom, 20)).obstacle : next
  const problem = store.saveZoneObstacle(obstacle.spaceId!, snapped)
  report(problem || '标注尺寸已更新，可撤销', problem ? 'error' : 'success')
}

function rotateSelectedConstraintDoor() {
  transformSelectedConstraintDoor('rotate')
}

function mirrorSelectedConstraintDoor(axis: 'x' | 'y') {
  transformSelectedConstraintDoor(axis === 'x' ? 'mirror-x' : 'mirror-y')
}

function transformSelectedConstraintDoor(operation: 'rotate' | 'mirror-x' | 'mirror-y') {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const obstacle = selectedConstraint.value, zone = designZone.value
  if (!zone || !obstacle || obstacle.kind !== 'DOOR_CLEARANCE' || drag.value) return
  const mirrorAxis = operation === 'mirror-x' ? 'x' : 'y'
  const transformed = operation === 'rotate' ? rotateDoorClearance(obstacle)
    : mirrorDoorClearance(obstacle, canvasMirrorAxisForView(mirrorAxis, viewRotation.value))
  if (!transformed) { report('开启方向无效', 'error'); return }
  // 纯函数先生成候选几何；贴墙或保存失败时不得改写当前选中门。
  const placement = snapObstacleToZone(zone, transformed, Infinity, { preserveDoorRadius: true })
  if (!placement.snapped) {
    report(operation === 'rotate' ? '门洞旋转后无法按原尺寸贴墙，已保留原几何'
      : operation === 'mirror-x' ? '门水平镜像后无法按原尺寸贴墙，已保留原几何' : '门垂直镜像后无法按原尺寸贴墙，已保留原几何', 'error')
    return
  }
  const problem = store.saveZoneObstacle(zone.id, placement.obstacle)
  report(problem || (operation === 'rotate' ? '门洞已旋转 90°，可撤销'
    : operation === 'mirror-x' ? '门已水平镜像，可撤销' : '门已垂直镜像，可撤销'), problem ? 'error' : 'success')
}

function stepSelectedDoorSize(delta: number) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const area = selectedConstraintArea.value, obstacle = selectedConstraint.value, zone = designZone.value
  if (!area || !zone || !obstacle || obstacle.kind !== 'DOOR_CLEARANCE') return
  const nextRadius = Math.max(100, Math.round(Math.max(area.w, area.h) + delta))
  const resized = resizeDoorClearance(obstacle, nextRadius)
  if (!resized) return
  const snapped = snapObstacleToZone(zone, resized, Infinity).obstacle
  const problem = store.saveZoneObstacle(zone.id, snapped)
  report(problem || '门尺寸已更新，可撤销', problem ? 'error' : 'success')
}

/** GEOM-016：拖出矩形生成布置区/占用型设施的画布环（标准化角点顺序）。 */
function rectCanvasRing(a: { x: number; y: number }, b: { x: number; y: number }): Array<[number, number]> {
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y)
  return [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
}

function regionDrawEndpoint(a: { x: number; y: number }, b: { x: number; y: number }, shiftKey = false) {
  if (tool.value === 'region-ellipse') return constrainSquareEnd(a, b, shiftKey)
  if (tool.value !== 'region-circle') return b
  const size = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
  return { x: a.x + (b.x >= a.x ? 1 : -1) * size, y: a.y + (b.y >= a.y ? 1 : -1) * size }
}

/** GEOM-016 新建泡泡图：标准形状保存实际点集与四点控制框，多边形保存逐点轮廓。 */
function commitNewLayoutRegion(ring: Array<[number, number]>, shape: 'rect' | 'ellipse' | 'roundedRect' | 'circle' | 'polygon'): boolean {
  const zone = designZone.value
  if (!zone) return false
  const worldRing = layoutRegionWorldRing(zone, ring)
  let polygonMm = worldRing
  let ellipseBoundsMm: Array<[number, number]> | undefined
  if (shape === 'ellipse') {
    const sampled = ellipseRingFromBounds(worldRing)
    if (!sampled) { report('请拖出清晰的圆形范围', 'warning'); return false }
    polygonMm = sampled
    ellipseBoundsMm = worldRing
  }
  const base: LayoutRegion = {
    regionId: uid('rg'),
    spaceId: zone.id,
    name: nextLayoutRegionName(designRegions.value),
    polygonMm,
    shape: shape === 'ellipse' ? 'ellipse' : shape === 'polygon' ? 'polygon' : 'rect',
    ellipseBoundsMm,
    boundsMm: shape === 'polygon' || shape === 'ellipse' ? undefined : polygonMm.map(([x, y]): [number, number] => [x, y]),
    borderStyle: 'dashed',
    isPrimary: !designRegions.value.length,
    visible: true,
    enabled: true,
  }
  const region = shape === 'roundedRect' || shape === 'circle' ? changeLayoutRegionShape(base, shape) : base
  if (!region) { report('无法生成该泡泡图，请重新拖出有效范围', 'warning'); return false }
  const problem = store.saveZoneLayoutRegion(zone.id, region)
  if (problem) { report(problem, 'error'); return false }
  selectedRegionIds.value = [region.regionId]
  tool.value = 'select'
  report(region.isPrimary ? '泡泡图已保存（当前唯一区域，自动设为主泡泡图）' : '泡泡图已保存，可拖动或编辑顶点', 'success')
  return true
}

/** GEOM-018 新建占用型设施（拖绘矩形占地）。 */
function commitNewPolygonFacility(ring: Array<[number, number]>) {
  const zone = designZone.value
  if (!zone) return
  const kind = facilityToolKind.value
  const facility: SpatialFacility = {
    facilityId: uid('fa'),
    kind,
    spaceId: zone.id,
    shape: 'polygon',
    pointsMm: layoutRegionWorldRing(zone, ring),
    visible: true,
    source: 'MANUAL',
  }
  const problem = store.saveZoneFacility(zone.id, facility)
  if (problem) { report(problem, 'error'); return }
  selectedFacilityIds.value = [facility.facilityId]
  tool.value = 'select'
  report(facilityLabel(kind) + '已保存，可拖动调整', 'success')
}

/** 逐点绘制结束（Enter 或双击）：多边形布置区 ≥3 点。 */
function finishSketch() {
  const zone = designZone.value
  const points = sketchPoints.value.map((point): [number, number] => [point.x, point.y])
  if (!zone || !sketchActive.value) { resetSketch(); return }
  if (points.length < 3) { report('多边形泡泡图至少需要 3 个点', 'warning'); return }
  const redrawId = regionPolygonRedrawId.value
  if (redrawId) {
    const original = designRegions.value.find(region => region.regionId === redrawId)
    if (!original) { report('原泡泡图已不存在，未保存本次重绘', 'error'); return }
    const replacement = replaceLayoutRegionPolygon(original, layoutRegionWorldRing(zone, points))
    if (!replacement) { report('重绘轮廓无效，按 Backspace 撤回最后一点，或按 Esc 恢复原图', 'warning'); return }
    const problem = store.saveZoneLayoutRegion(zone.id, replacement)
    if (problem) { report(problem + '，按 Backspace 撤回最后一点，或按 Esc 恢复原图', 'error'); return }
    regionPolygonRedrawId.value = null
    resetSketch()
    selectedRegionIds.value = [redrawId]
    tool.value = 'select'
    report('已重新绘制为多边形泡泡图', 'success')
    return
  }
  if (commitNewLayoutRegion(points, 'polygon')) resetSketch()
}

/** 画布与列表共用的布置区选中初始化；列表入口只选中，不启动拖动。 */
function selectRegion(region: LayoutRegion) {
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedChannelIds.value = []
  selectedConstraintIds.value = []
  constraintEditPreview.value = null
  selectedFacilityIds.value = []
  facilityEditPreview.value = null
  selectedRegionIds.value = [region.regionId]
  regionEditPreview.value = JSON.parse(JSON.stringify(region)) as LayoutRegion
}
function selectRegionFromList(region: LayoutRegion) {
  drag.value = null
  selectRegion(region)
  // 列表只定位选中，不保留拖动副本；显隐/启停等修改始终读取最新 store 几何。
  regionEditPreview.value = null
}

/** 布置区选中 + 拖动（body 移动）；与家具/通道/建筑标注选中互斥。 */
function onRegionPointerDown(region: LayoutRegion, e: PointerEvent) {
  // 逐点绘制时泡泡图不拦截取点，事件继续到画布；其他工具沿用原选中/拖拽分派。
  if (sketchActive.value) return
  e.stopPropagation()
  // 放置家具时把点击交还画布提交，不能让泡泡图的 stop 吞掉新增操作。
  if (placing.value) { onPointerDown(e); return }
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value) return
  if (annotationInteractionBlocked()) return
  if (measureLinkActive.value) { if (pinMeasureWallNear(e)) return; pinMeasureLink('region', region.regionId, e); return }
  // Shift+左键 = 加选/取消布置区，用于多对象两两测距；不进入拖动。
  if (e.shiftKey) {
    const togglingOff = selectedRegionIds.value.includes(region.regionId)
    selectedRegionIds.value = togglingOff ? selectedRegionIds.value.filter(id => id !== region.regionId) : [...selectedRegionIds.value, region.regionId]
    regionEditPreview.value = null
    e.preventDefault()
    return
  }
  const p = point(e)
  selectRegion(region)
  if (props.readOnly) return
  drag.value = { mode: 'region', id: region.regionId, cx: p.x, cy: p.y }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

function onRegionVertexPointerDown(region: LayoutRegion, vertexIndex: number, e: PointerEvent) {
  if (props.readOnly || e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value) return
  if (annotationInteractionBlocked()) return
  const p = point(e)
  selectedRegionIds.value = [region.regionId]
  regionEditPreview.value = JSON.parse(JSON.stringify(region)) as LayoutRegion
  drag.value = { mode: 'region-vertex', id: region.regionId, vertexIndex, cx: p.x, cy: p.y }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

function onRegionEdgePointerDown(region: LayoutRegion, edgeIndex: number, e: PointerEvent) {
  if (props.readOnly || e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value || !regionHasStandardControls(region)) return
  if (annotationInteractionBlocked()) return
  const p = point(e)
  selectedRegionIds.value = [region.regionId]
  regionEditPreview.value = JSON.parse(JSON.stringify(region)) as LayoutRegion
  drag.value = { mode: 'region-edge', id: region.regionId, edgeIndex, cx: p.x, cy: p.y }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

/** 布置区列表操作（改名/设主/启用/显隐/删除）：走 store 统一入口与失效规则。 */
function patchRegion(regionId: string, patch: Partial<LayoutRegion>) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  if (!zone) return
  report(store.updateZoneLayoutRegions(zone.id, designRegions.value.map(region => region.regionId === regionId ? { ...region, ...patch } : region)) || '', 'error')
}

function changeSelectedRegionShape(shape: 'rect' | 'roundedRect' | 'circle' | 'polygon') {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value, region = selectedRegion.value
  if (!zone || !region) { regionPanel.value = null; return }
  if (shape === 'polygon') {
    regionPanel.value = null
    if (region.shape !== 'polygon') redrawSelectedRegionPolygon(region.regionId)
    return
  }
  if (region.shape === shape) { regionPanel.value = null; return }
  const changed = changeLayoutRegionShape(region, shape)
  if (!changed) { report('当前轮廓无法转换为该形状', 'warning'); return }
  const problem = store.saveZoneLayoutRegion(zone.id, changed)
  const names = { rect: '矩形', roundedRect: '圆角矩形', circle: '正圆' }
  report(problem || `已切换为${names[shape]}泡泡图`, problem ? 'error' : 'success')
  if (!problem) regionPanel.value = null
}

function redrawSelectedRegionPolygon(regionId: string) {
  if (props.readOnly) return
  regionPolygonRedrawId.value = regionId
  regionPanel.value = null
  regionEditPreview.value = null
  resetSketch()
  tool.value = 'region-poly'
  canvasWindow.value?.focus({ preventScroll: true })
}

function cancelRegionPolygonRedraw() {
  const restoreId = regionPolygonRedrawId.value
  if (!restoreId) return
  regionPolygonRedrawId.value = null
  resetSketch()
  tool.value = 'select'
  selectedRegionIds.value = [restoreId]
  canvasWindow.value?.focus({ preventScroll: true })
}

function cancelPolygonSketch() {
  if (regionPolygonRedrawId.value) { cancelRegionPolygonRedraw(); return }
  resetSketch()
  if (tool.value === 'region-poly') tool.value = 'select'
  canvasWindow.value?.focus({ preventScroll: true })
}

function updateSelectedRegionColor(color: string) {
  if (selectedRegion.value) patchRegion(selectedRegion.value.regionId, { color })
}
function updateSelectedRegionBorderColor(borderColor: string) {
  if (selectedRegion.value) patchRegion(selectedRegion.value.regionId, { borderColor })
}
function updateSelectedRegionBorderStyle(borderStyle: 'solid' | 'dashed') {
  if (selectedRegion.value) patchRegion(selectedRegion.value.regionId, { borderStyle })
}
function previewSelectedRegionStyle(patch: Partial<LayoutRegion>) {
  if (regionEditBlocked.value || !selectedRegionId.value) return
  regionStylePreview.value = { regionId: selectedRegionId.value, patch: { ...regionStylePreview.value?.patch, ...patch } }
}
function commitSelectedRegionStyle(patch: Partial<LayoutRegion>) {
  if (!selectedRegionId.value) return
  regionStylePreview.value = null
  patchRegion(selectedRegionId.value, patch)
}

function setPrimaryRegion(regionId: string) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  if (!zone) return
  report(store.updateZoneLayoutRegions(zone.id, setPrimaryLayoutRegion(designRegions.value, regionId)) || '', 'error')
}

function removeRegion(regionId: string) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  if (!zone) return
  const problem = store.updateZoneLayoutRegions(zone.id, removeLayoutRegion(designRegions.value, regionId))
  report(problem || '已删除泡泡图，可撤销', problem ? 'error' : 'success')
  if (!problem && selectedRegionId.value === regionId) {
    selectedRegionIds.value = []
    regionEditPreview.value = null
  }
}

function removeSelectedRegion() {
  if (props.readOnly) return
  if (selectedRegionId.value) removeRegion(selectedRegionId.value)
}

/** 设施选中 + 拖动（整体移动）。 */
function onFacilityPointerDown(facility: SpatialFacility, e: PointerEvent) {
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value) return
  if (annotationInteractionBlocked()) return
  if (measureLinkActive.value) { pinMeasureLink('facility', facility.facilityId, e); return }
  // Shift+左键 = 加选/取消设施，用于多对象两两测距；不进入拖动。
  if (e.shiftKey) {
    // 同类设施仍可加选；其他类型的旧编辑目标必须退出，Delete 只作用于当前设施。
    selectedId.value = null
    selectedFurnitureIds.value = []
    selectedChannelIds.value = []
    selectedConstraintIds.value = []
    constraintEditPreview.value = null
    selectedRegionIds.value = []
    regionEditPreview.value = null
    const togglingOff = selectedFacilityIds.value.includes(facility.facilityId)
    selectedFacilityIds.value = togglingOff ? selectedFacilityIds.value.filter(id => id !== facility.facilityId) : [...selectedFacilityIds.value, facility.facilityId]
      facilityEditPreview.value = null
    e.preventDefault()
    return
  }
  const p = point(e)
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedChannelIds.value = []
  selectedConstraintIds.value = []
  selectedRegionIds.value = []
  selectedFacilityIds.value = [facility.facilityId]
  facilityEditPreview.value = JSON.parse(JSON.stringify(facility)) as SpatialFacility
  drag.value = { mode: 'facility', id: facility.facilityId, cx: p.x, cy: p.y }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

function onFacilityVertexPointerDown(facility: SpatialFacility, vertexIndex: number, e: PointerEvent) {
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || obstaclePlacing.value || !canvasWindow.value) return
  if (annotationInteractionBlocked()) return
  const p = point(e)
  selectedFacilityIds.value = [facility.facilityId]
  facilityEditPreview.value = JSON.parse(JSON.stringify(facility)) as SpatialFacility
  drag.value = { mode: 'facility-vertex', id: facility.facilityId, vertexIndex, cx: p.x, cy: p.y }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

function onFacilityClearancePointerDown(facility: SpatialFacility, vertexIndex: number, e: PointerEvent) {
  if (props.readOnly || e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || placing.value || channelPlacing.value || !canvasWindow.value) return
  const p = point(e)
  selectedFacilityIds.value = [facility.facilityId]
  facilityEditPreview.value = JSON.parse(JSON.stringify(facility)) as SpatialFacility
  drag.value = { mode: 'facility-clearance', id: facility.facilityId, vertexIndex, cx: p.x, cy: p.y }
  canvasWindow.value.setPointerCapture(e.pointerId)
  e.preventDefault()
}

/** 名称标注锚点：电源/弱电取色块顶边中点（标注悬在顶边上方，任意大小都不被色块吞掉）；其余设施保持首点（左上角）。 */
function facilityLabelAnchor(facility: SpatialFacility): [number, number] | null {
  const ring = facilityRing(facility)
  if (isOutletKind(facility.kind) && ring) {
    const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
    return [(Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...ys)]
  }
  return facilityPoints(facility)[0] || null
}

/** 设施编辑卡更新（名称/净空/显隐/备注）：校验通过才落库，失败仅提示。 */
function patchFacility(patch: Partial<SpatialFacility>) {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  const facility = designFacilities.value.find(item => item.facilityId === selectedFacilityId.value)
  if (!zone || !facility) return
  const problem = store.saveZoneFacility(zone.id, { ...facility, ...patch })
  report(problem || '设施标注已更新，可撤销', problem ? 'error' : 'success')
}

function commitFurnitureTranslation(ids: string[], dx: number, dy: number, exact = false) {
  const lockedMessage = dragLockedProblem(ids)
  if (lockedMessage) {
    report(lockedMessage, 'warning')
    return
  }
  const result = store.moveFurnitureGroup(ids, store.designZoneId, dx, dy, { exact })
  const remainingIds = new Set(store.objects.map(object => object.id))
  selectedFurnitureIds.value = selectedFurnitureIds.value.filter(id => remainingIds.has(id))
  if (selectedId.value && !remainingIds.has(selectedId.value)) selectedId.value = null
  report(result, result?.startsWith('已移动') ? 'warning' : 'error')
  if (!result && designZone.value) {
    const movedTargets = furniture.value
      .filter(item => ids.includes(item.id))
      .map(item => {
        const r = officeFurnitureFootprint(item)
        return { id: item.id, label: item.name, role: item.layoutRole, ring: [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]] as Array<[number, number]> }
      })
    const fireHint = facilityLayoutHints(designZone.value, movedTargets).find(hint => hint.kind === 'FIRE_FACILITY')
    if (fireHint) report(fireHint.message, 'warning')
  }
}

function commitSelectedWallClearance(payload: { side: WallClearanceSide; targetMm: number; clearance: OfficeClearanceDimension }) {
  if (props.readOnly || !store.designZoneId || !designZone.value || activePreview.value || !selectedFurnitureIds.value.length) return
  if (store.zoneLockedProblem(store.designZoneId, '移动家具')) {
    report('已锁定，请先解锁后再移动家具', 'warning')
    return
  }
  const targetIds = expandWithProductGroups(selectedFurnitureIds.value)
  const targets = furniture.value.filter(item => targetIds.includes(item.id))
  const delta = exactWallClearanceMove(designZone.value, targets, payload.side, payload.targetMm)
  if (!delta) {
    report('当前轮廓无法保持此离墙距离，请调整输入值', 'error')
    return
  }
  if (Math.abs(delta.dx) < 0.001 && Math.abs(delta.dy) < 0.001) return
  commitFurnitureTranslation(targetIds, delta.dx, delta.dy, true)
}

function removeSelectedFacility() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  if (!zone || !selectedFacilityId.value) return
  const problem = store.removeZoneFacility(zone.id, selectedFacilityId.value)
  report(problem || '已删除设施标注，可撤销', problem ? 'error' : 'success')
  if (problem) return
  selectedFacilityIds.value = []
  facilityEditPreview.value = null
}

const selectedFacilitySize = computed(() => {
  const facility = selectedFacility.value
  if (!facility || facility.kind === 'FIRE_FACILITY' || facility.shape !== 'polygon' || facility.pointsMm.length < 3) return null
  const xs = facility.pointsMm.map(p => p[0])
  const ys = facility.pointsMm.map(p => p[1])
  return { width: Math.round(Math.max(...xs) - Math.min(...xs)), depth: Math.round(Math.max(...ys) - Math.min(...ys)) }
})

function facilityClearanceValue(facility: SpatialFacility): number | '' {
  return Number.isFinite(facility.clearanceMm) && facility.clearanceMm! > 0
    ? Math.round(facility.clearanceMm!)
    : ''
}

function facilityClearanceLabel(facility: SpatialFacility): string {
  if (!designZone.value) return ''
  const ring = facilityClearanceRing(designZone.value, facility)
  if (!ring?.length) return ''
  const xs = ring.map(pt => pt[0]), ys = ring.map(pt => pt[1])
  const w = Math.round(Math.max(...xs) - Math.min(...xs))
  const d = Math.round(Math.max(...ys) - Math.min(...ys))
  const state = fireClearanceState(facility)
  if (state === 'confirmed') return `已确认禁放净空 ${Math.round(facility.clearanceMm!)} mm（${w}×${d}）`
  if (state === 'legacy-hint') return `历史提示净空 ${Math.round(facility.clearanceMm!)} mm（仅提示，${w}×${d}）`
  return `参考范围 ${FIRE_FACILITY_DEFAULT_CLEARANCE_MM} mm（未确认，${w}×${d}）`
}

function resizeFireClearance(event: Event) {
  if (props.readOnly) return
  const zone = designZone.value
  const facility = designFacilities.value.find(item => item.facilityId === selectedFacilityId.value)
  if (!zone || !facility || facility.kind !== 'FIRE_FACILITY') return
  const raw = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(raw) || raw < 50) return
  const clearanceMm = Math.max(50, Math.round(raw))
  const next = { ...facility, clearanceMm, clearanceConfirmed: true }
  const bindingChanged = fireClearanceBindingSignature(zone, facility) !== fireClearanceBindingSignature(zone, next)
  const problem = store.saveZoneFacility(zone.id, next)
  report(problem || (bindingChanged ? `消防净空已确认/调整为 ${clearanceMm} mm，受影响排版已标记为待复核` : `消防净空范围已调整为 ${clearanceMm} mm，可撤销`), problem ? 'error' : 'success')
}

function confirmFireClearance() {
  if (props.readOnly) return
  if (annotationInteractionBlocked()) return
  const zone = designZone.value
  const facility = designFacilities.value.find(item => item.facilityId === selectedFacilityId.value)
  if (!zone || !facility || facility.kind !== 'FIRE_FACILITY') return
  if (!Number.isFinite(facility.clearanceMm) || (facility.clearanceMm as number) <= 0) {
    report('请先填写有效的净空尺寸', 'error')
    return
  }
  const next = { ...facility, clearanceConfirmed: true }
  const problem = store.saveZoneFacility(zone.id, next)
  report(problem || `消防净空 ${Math.round(facility.clearanceMm!)} mm 已确认，范围内禁止摆放大型不便移动家具；受影响排版已标记为待复核`, problem ? 'error' : 'success')
}

function resizeSelectedFacility(axis: 'width' | 'depth', event: Event) {
  if (props.readOnly) return
  const zone = designZone.value
  const facility = designFacilities.value.find(item => item.facilityId === selectedFacilityId.value)
  if (!zone || !facility || facility.shape !== 'polygon' || facility.pointsMm.length < 3) return
  const raw = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(raw) || raw < 50) return
  const target = Math.max(50, Math.round(raw))
  const xs = facility.pointsMm.map(p => p[0])
  const ys = facility.pointsMm.map(p => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const curW = Math.max(1, Math.max(...xs) - Math.min(...xs))
  const curD = Math.max(1, Math.max(...ys) - Math.min(...ys))
  const sx = axis === 'width' ? target / curW : 1
  const sy = axis === 'depth' ? target / curD : 1
  const nextPoints = facility.pointsMm.map(([x, y]): [number, number] => [cx + (x - cx) * sx, cy + (y - cy) * sy])
  const problem = store.saveZoneFacility(zone.id, { ...facility, pointsMm: nextPoints })
  report(problem || '设施尺寸已更新，可撤销', problem ? 'error' : 'success')
}

function clampChannelWidthDelta(d: DragState, rawDx: number): number {
  const zone = designZone.value
  if (!zone) return rawDx
  const b = canvasZoneBounds(zone)
  const channel = (zone.layoutPreferences?.channels || []).find(item => item.id === d.channelId)
  if (!channel) return rawDx
  const clearance = Number.isFinite(channel.clearanceMm) && channel.clearanceMm! > 0 ? channel.clearanceMm! : 0
  const min = d.orientation === 'vertical' ? b.minX : b.minY
  const max = d.orientation === 'vertical' ? b.maxX : b.maxY
  const ox = d.ox || 0, ow = d.ow || 1
  // min 边：offset+dx ≥ min+clearance 且宽度 ow-dx ≥ 1；max 边：宽度 ow+dx ≥ 1 且 offset+width+clearance ≤ max
  return d.edge === 'max'
    ? Math.min(Math.max(rawDx, 1 - ow), max - clearance - ox - ow)
    : Math.min(Math.max(rawDx, min + clearance - ox), ow - 1)
}

/** 组合预览未应用前即可拖动预览家具：支持多选整组拖动，拖动过程只改显示，松手一次性写回预览模型。 */
function onPreviewPointerDown(item: FurnitureObject, e: PointerEvent) {
  if (e.button !== 0 || mode.value !== 'design' || tool.value !== 'select' || !activePreview.value || !canvasWindow.value) return
  if (activePreview.value.roomLayoutPaste && store.canvasCartBusy) { e.preventDefault(); return }
  if (measureLinkActive.value) { pinMeasureLink('furniture', item.id, e); return }
  selectedChannelIds.value = []
  selectedConstraintIds.value = []
  constraintEditPreview.value = null
  selectedRegionIds.value = []
  regionEditPreview.value = null
  selectedFacilityIds.value = []
  facilityEditPreview.value = null
  e.preventDefault()
  const p = point(e)
  selectedFurnitureIds.value = []
  selectedId.value = null
  moveProblem.value = ''
  if (!activePreview.value.roomLayoutPaste && (e.shiftKey || e.ctrlKey || e.metaKey)) {
    selectedPreviewIds.value = selectedPreviewIds.value.includes(item.id)
      ? selectedPreviewIds.value.filter(id => id !== item.id)
      : [...selectedPreviewIds.value, item.id]
    return
  }
  const groupIds = !activePreview.value.roomLayoutPaste && selectedPreviewIds.value.includes(item.id) && selectedPreviewIds.value.length > 1
    ? [...selectedPreviewIds.value]
    : [item.id]
  if (!activePreview.value.roomLayoutPaste) selectedPreviewIds.value = groupIds
  drag.value = { mode: 'preview-furniture', id: item.id, ids: groupIds, cx: p.x, cy: p.y, dx: 0, dy: 0 }
  canvasWindow.value.setPointerCapture(e.pointerId)
}

function previewDragItem(item: FurnitureObject): FurnitureObject {
  const d = drag.value
  return d?.mode === 'preview-furniture' && (activePreview.value?.roomLayoutPaste || d.ids?.includes(item.id) || d.id === item.id) ? { ...item, x: item.x + (d.dx || 0), y: item.y + (d.dy || 0) } : item
}

function referenceCenterInRoom(p: { x: number; y: number }) {
  return layoutRectInsideRing({ x: p.x - 0.5, y: p.y - 0.5, w: 1, h: 1 }, designZone.value?.polygon || [])
}

function onReferencePointerDown(index: number, e: PointerEvent) {
  const entry = referenceFurnitureItems.value[index]
  if (measureLinkActive.value) {
    if (e.button !== 0 || tool.value !== 'select' || !entry) return
    pinMeasureLink('furniture', entry.item.id, e)
    return
  }
  const state = activeReference.value
  const mark = state?.marks[index]
  if (tool.value === 'pan') { onPointerDown(e); return }
  if (e.button !== 0 || !mark || !canvasWindow.value || !state) return
  e.preventDefault()
  canvasWindow.value.focus({ preventScroll: true })
  state.selected = index

  beginFurnitureDrag(e, point(e), ['reference-' + index], { referenceMark: mark })
}

function beginFurnitureDrag(e: PointerEvent, p: { x: number; y: number }, ids: string[], target: { id: string; singleEditId?: string } | { referenceMark: LayoutReferenceMark }) {
  canvasWindow.value?.focus({ preventScroll: true })
  drag.value = { mode: 'furniture', cx: p.x, cy: p.y, ids, dx: 0, dy: 0, ...target }
  try { canvasWindow.value?.setPointerCapture(e.pointerId) } catch {}
  moveProblem.value = ''
}

const menuTargetId = ref<string | null>(null)
const menuAvailable = computed(() => props.furnitureMenuEnabled && tool.value === 'select' && !props.updatingScheme
  && !props.productMatchActive && !activePreview.value && !activeReference.value && !measureLinkActive.value
  && !placing.value && !channelPlacing.value && !obstaclePlacing.value && !store.canvasCartBusy)
const menuAnchor = computed(() => {
  if (!menuTargetId.value) return null
  const item = furniture.value.find(item => item.id === menuTargetId.value)
  if (!item) return null
  const center = canvasWorldToScreen({ x: item.x + item.w / 2, y: item.y + item.h / 2 }, viewportSize.value, worldBounds.value, store, viewRotation.value)
  const angle = ((item.rotation || 0) + viewRotation.value) * Math.PI / 180
  const halfWidth = (item.w * Math.abs(Math.cos(angle)) + item.h * Math.abs(Math.sin(angle))) * store.zoom / 2
  return { left: center.x - halfWidth, right: center.x + halfWidth, centerY: center.y }
})
let hold: { timer: ReturnType<typeof setTimeout>; pointerId: number; x: number; y: number } | null = null
function cancelHold() {
  if (hold) clearTimeout(hold.timer)
  hold = null
}
function dismissFurnitureMenu() {
  if (hold && drag.value?.mode === 'furniture') drag.value = null
  cancelHold()
  menuTargetId.value = null
}
function onRadialReplace() {
  const id = menuTargetId.value
  dismissFurnitureMenu()
  if (id) emit('replaceFurniture', id)
}
function startFurnitureHold(event: PointerEvent, id: string) {
  if (!menuAvailable.value || event.pointerType !== 'mouse' || event.buttons !== 1) return
  const { pointerId, clientX: x, clientY: y } = event
  if (props.readOnly) canvasWindow.value?.setPointerCapture(pointerId)
  const timer = setTimeout(() => {
    hold = null
    if (!menuAvailable.value || !selectedFurnitureIds.value.includes(id)) return
    if (drag.value?.mode === 'furniture') drag.value = null
    menuTargetId.value = id
  }, 1000)
  hold = { timer, pointerId, x, y }
}
watch([menuAvailable, () => store.workspaceId, () => store.designZoneId, () => store.schemeToken], dismissFurnitureMenu)
watch(selectedFurnitureIds, ids => {
  if (menuTargetId.value && !ids.includes(menuTargetId.value)) dismissFurnitureMenu()
})

function snapFurniturePosition(item: FurnitureObject, others: FurnitureObject[]) {
  if (!snapEnabled.value || !designZone.value) return { item, guides: { x: null, y: null } }
  const rect = officeFurnitureFootprint(item)
  const snapped = snapFurnitureEdges(rect, designZone.value, others.map(officeFurnitureFootprint), FURNITURE_SNAP_TOLERANCE_MM)
  return { item: { ...item, x: item.x + snapped.x - rect.x, y: item.y + snapped.y - rect.y }, guides: { x: snapped.guideX, y: snapped.guideY } }
}

function furnitureDragDelta(d: DragState, p: { x: number; y: number }) {
  const dx = p.x - (d.cx || 0), dy = p.y - (d.cy || 0)
  const item = editableFurniture.value.find(item => item.id === d.ids?.[0])
  if (!item || (!dx && !dy)) return { dx, dy, guides: { x: null, y: null } }
  const others = editableFurniture.value.filter(item => !d.ids?.includes(item.id))
  const snapped = snapFurniturePosition({ ...item, x: item.x + dx, y: item.y + dy }, activeReference.value ? [...others, ...furniture.value] : others)
  return { dx: snapped.item.x - item.x, dy: snapped.item.y - item.y, guides: snapped.guides }
}

function placeCurrentObstacle(p: { x: number; y: number }) {
  if (props.readOnly) return
  placementPointer.value = p
  const zone = designZone.value, draft = store.obstaclePlacement
  if (!zone || !draft || !obstaclePlacing.value) return
  const preview = obstaclePlacementPreview.value
  const problem = obstaclePlacementProblem.value
  if (!preview || problem) {
    report(problem || '柱体位置无效', 'error')
    return
  }
  const item = duplicateObstacle(preview)
  const saveProblem = store.saveZoneObstacle(zone.id, item)
  if (saveProblem) {
    report(saveProblem, 'error')
    return
  }
  obstaclePlacementLastId.value = item.obstacleId
  report('已复制柱体，可继续点击放置 · Esc 或右键结束', 'success')
}

function placeCurrentChannel(p: { x: number; y: number }) {
  if (props.readOnly) return
  placementPointer.value = p
  const zone = designZone.value, draft = store.channelPlacement
  if (!zone || !draft || !channelPlacing.value) return
  const candidate = channelPlacementAt(zone, draft.channel, p)
  if (!candidate) {
    report('通道宽度与净距超出当前空间，无法放置', 'error')
    return
  }
  if (!channelRects(zone, [candidate]).length) {
    report('请在当前空间内放置通道', 'error')
    return
  }
  const channels = zone.layoutPreferences?.channels || []
  if (duplicateChannelPlacement(zone, channels, candidate)) {
    report('该位置已有相同通道，请移动后再放置', 'error')
    return
  }
  const item = { ...candidate, id: uid('ch') }
  if (!store.updateZoneChannels(zone.id, [...channels, item])) {
    report('当前空间不可编辑，请重新粘贴通道', 'error')
    return
  }
  channelPlacementLastId.value = item.id
  report('已添加通道，可继续放置 · Esc 或右键取消', 'success')
}

function placeCurrentFurniture(p: { x: number; y: number }) {
  if (props.readOnly) return
  placementPointer.value = p
  const placed = placementSnap.value.item
  const problem = store.placeFurnitureAt(placed ? placed.x + placed.w / 2 : p.x, placed ? placed.y + placed.h / 2 : p.y)
  report(problem || `已添加 ${store.furniturePlacement?.template.name || '家具'}，可继续放置`, problem ? 'error' : 'success')
}

function onModuleDragOver(e: DragEvent) {
  if (props.readOnly || !placing.value || !canvasWindow.value || !e.dataTransfer?.types.includes(OFFICE_MODULE_DRAG_TYPE)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
  placementPointer.value = point(e)

}

function onModuleDrop(e: DragEvent) {
  if (props.readOnly || !placing.value || !canvasWindow.value || !e.dataTransfer?.types.includes(OFFICE_MODULE_DRAG_TYPE)) return
  e.preventDefault()
  placeCurrentFurniture(point(e))
}

function onCanvasPointerDownCapture(event: PointerEvent) {
  if ((event.target as Element).closest('.furniture-wheel')) return
  channelCopyMayOpenContextMenu = false
  const viewport = canvasWindow.value
  if (!viewport || drag.value || (event.button !== 0 && event.button !== 1)) return
  const control = (event.target as Element).closest('button, a, input, textarea, select, [contenteditable], [role="button"]')
  if (control && !control.matches('[data-reference-index]')) return
  if (event.pointerType === 'mouse') viewport.focus({ preventScroll: true })
  const spacePan = tool.value === 'select' && takeSpacePan(event)
  if (event.button === 0 && obstaclePlacing.value && tool.value !== 'pan' && !spacePan) {
    event.preventDefault()
    event.stopPropagation()
    placeCurrentObstacle(point(event))
    return
  }
  if (event.button === 0 && channelPlacing.value && tool.value !== 'pan' && !spacePan) {
    event.preventDefault()
    event.stopPropagation()
    placeCurrentChannel(point(event))
    return
  }
  if (event.button !== 1 && tool.value !== 'pan' && !spacePan) return

  // 平移先于家具、预览及标注的按下处理，保留它们的选择和编辑状态。
  event.preventDefault()
  event.stopPropagation()
  drag.value = { mode: 'pan', pointerId: event.pointerId, cx: event.clientX, cy: event.clientY, px: store.panX, py: store.panY }
  viewport.setPointerCapture(event.pointerId)
}

function finishViewportPan(pointerId?: number) {
  const current = drag.value
  if (current?.mode !== 'pan' || (pointerId !== undefined && current.pointerId !== pointerId)) return
  drag.value = null
  const viewport = canvasWindow.value
  if (current.pointerId !== undefined && viewport?.hasPointerCapture(current.pointerId)) viewport.releasePointerCapture(current.pointerId)
}

function onReferenceContextMenu(index: number, event: MouseEvent) {
  const state = activeReference.value
  if (mode.value !== 'design' || !state?.marks[index]) return
  state.selected = index
  state.placement = null

  emit('editReferenceSize', index, event.currentTarget as HTMLElement | undefined)
}

function onFurnitureContextMenu(f: FurnitureObject, event: MouseEvent) {
  if (activePreview.value?.roomLayoutPaste) {
    event.stopPropagation()
    emit('roomLayoutPasteConfirm')
    return
  }
  if (props.readOnly) return
  if (channelPlacing.value || obstaclePlacing.value) {
    event.stopPropagation()
    if (channelPlacing.value) store.cancelChannelPlacement()
    else store.cancelObstaclePlacement()
    return
  }
  if (mode.value !== 'design') return
  selectedFurnitureIds.value = expandWithProductGroups([f.id])
  selectedId.value = f.id
  emit('editSize', f.id, event.currentTarget as HTMLElement | undefined)
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || !canvasWindow.value) return
  cancelManualGrowth()
  commitRotateSelection()
  if (tool.value === 'pan' || drag.value?.mode === 'pan') return
  const target = e.target as HTMLElement
  const hit = target.closest('.board-element') as HTMLElement | null
  const p = point(e)

  if (!props.readOnly && !annotationLocked.value && obstaclePlacing.value) {
    e.preventDefault()
    placeCurrentObstacle(p)
    return
  }

  if (!props.readOnly && !annotationLocked.value && channelPlacing.value) {
    e.preventDefault()
    placeCurrentChannel(p)
    return
  }

  if (!props.readOnly && activeReference.value) {
    e.preventDefault()
    canvasWindow.value.focus({ preventScroll: true })

    activeReference.value.selected = null
    return
  }

  if (!props.readOnly && placing.value) {
    e.preventDefault()
    placeCurrentFurniture(p)
    return
  }

  if (!props.readOnly && !annotationLocked.value && isConstraintTool.value && designZone.value) {
    selectedConstraintIds.value = []
    constraintEditPreview.value = null

    drag.value = { mode: 'constraints', x: p.x, y: p.y }
    canvasWindow.value.setPointerCapture(e.pointerId)
    if (drawPreview.value) { drawPreview.value.style.display = 'block'; updatePreview(p, p) }
    e.preventDefault()
    return
  }

  if (!props.readOnly && !annotationLocked.value && isFacilityTool.value && isFixedIconFacility(facilityToolKind.value) && designZone.value) {
    const zone = designZone.value
    const kind = facilityToolKind.value
    const subKind = facilityToolSubKind.value
    const canvasCenter = kind === 'POWER_OUTLET' && subKind === 'wall' ? snapPointToNearestZoneWall(zone, p) : p
    const centerMm = { x: canvasCenter.x, y: canvasCenter.y * yFactor.value }
    const facility: SpatialFacility = {
      facilityId: uid('fa'),
      kind,
      subKind: kind === 'POWER_OUTLET' ? (subKind || 'floor') : undefined,
      spaceId: zone.id,
      shape: 'polygon',
      pointsMm: fixedFacilityRingMm(centerMm, kind),
      visible: true,
      source: 'MANUAL',
    }
    const problem = store.saveZoneFacility(zone.id, facility)
    if (problem) { report(problem, 'error'); return }
    selectedFacilityIds.value = [facility.facilityId]
    tool.value = 'select'
    report(facilityLabel(kind, facility.subKind) + '已放置，可拖动调整位置', 'success')
    e.preventDefault()
    return
  }

  // GEOM-016 标准形状/椭圆泡泡图 / GEOM-018 占用型设施：拖绘控制框。
  if (!props.readOnly && !annotationLocked.value && (['region-rect', 'region-ellipse', 'region-roundedRect', 'region-circle'].includes(tool.value) || (isFacilityTool.value && facilityShape(facilityToolKind.value) === 'polygon')) && designZone.value) {
    drag.value = { mode: tool.value.startsWith('region-') ? 'region-draw' : 'facility-draw', x: p.x, y: p.y }
    canvasWindow.value.setPointerCapture(e.pointerId)
    if (drawPreview.value) {
      if (tool.value === 'region-ellipse') drawPreview.value.style.setProperty('border-radius', '50%', 'important')
      else drawPreview.value.style.removeProperty('border-radius')
      drawPreview.value.style.display = 'block'
      updatePreview(p, p)
    }
    e.preventDefault()
    return
  }

  // GEOM-016 多边形布置区：共用空间核对页的最近边加点与草稿顶点拖拽。
  if (!props.readOnly && !annotationLocked.value && sketchActive.value && designZone.value) {
    if (sketchPointerDown(p) === 'vertex') canvasWindow.value.setPointerCapture(e.pointerId)
    e.preventDefault()
    return
  }

  // GEOM-018 踢脚线：复用画窗的沿墙拖绘，起点选最近墙、终点投影到同一有限墙段，松开即保存。
  if (!props.readOnly && !annotationLocked.value && isFacilityTool.value && facilityShape(facilityToolKind.value) === 'polyline' && designZone.value) {

    drag.value = { mode: 'facility-line', x: p.x, y: p.y }
    canvasWindow.value.setPointerCapture(e.pointerId)
    e.preventDefault()
    return
  }

  if (tool.value === 'select') {
    const additive = e.shiftKey || e.ctrlKey || e.metaKey
    if (measureLinkActive.value && !hit) {
      // 空白=底图坐标点（近墙仍优先测墙），不再用于退出测距；退出走 Esc 或再点工具按钮。
      if (!pinMeasureWallNear(e)) pinMeasureCanvasPoint(e)
      e.preventDefault()
      return
    }
    if (!additive) {
      selectedChannelIds.value = []
      selectedConstraintIds.value = []
      constraintEditPreview.value = null
      selectedRegionIds.value = []
      regionEditPreview.value = null
      selectedFacilityIds.value = []
      facilityEditPreview.value = null
    }
    if (hit) {
      const id = hit.dataset.id!
      const o = store.objects.find((x) => x.id === id)!
      if (measureLinkActive.value) {
        if (o.kind === 'furniture') pinMeasureLink('furniture', id, e)
        else if (o.kind === 'zone') { if (!pinMeasureWallNear(e)) pinMeasureCanvasPoint(e) }
        return
      }
      if (o.kind === 'furniture' && mode.value === 'design') {
        if (props.productMatchActive) {
          selectedFurnitureIds.value = [id]
          selectedId.value = id
          return
        }
        if (additive) {
          const productGroupIds = findProductGroupIds(zoneProductGroups.value, id)
          const memberIds = productGroupIds.length > 1 ? productGroupIds : [id]
          const togglingOff = selectedFurnitureIds.value.includes(id)
          const next = togglingOff
            ? selectedFurnitureIds.value.filter(item => !memberIds.includes(item))
            : [...new Set([...selectedFurnitureIds.value, ...memberIds])]
          selectedFurnitureIds.value = next
          selectedId.value = next.length === 1 ? next[0]! : null
          return
        }
        const productGroupIds = findProductGroupIds(zoneProductGroups.value, id)
        const groupIds = manualFurnitureGroupIds(furniture.value, id)
        const wholeGroupSelected = productGroupIds.length <= 1 && groupIds.length > 1 && manualFurnitureWholeGroupSelected(selectedFurnitureIds.value, furniture.value)
          && groupIds.every(groupId => selectedFurnitureIds.value.includes(groupId))
        const editingSingle = selectedFurnitureIds.value.length === 1 && selectedFurnitureIds.value[0] === id
        const selectedSubset = selectedFurnitureIds.value.length > 1 && selectedFurnitureIds.value.includes(id) && !wholeGroupSelected
        const ids = productGroupIds.length > 1
          ? (productGroupIds.every(groupId => selectedFurnitureIds.value.includes(groupId)) ? [...selectedFurnitureIds.value] : productGroupIds)
          : editingSingle ? [id] : selectedSubset ? [...selectedFurnitureIds.value]
            : groupIds.length > 1 ? groupIds : selectedFurnitureIds.value.includes(id) ? [...selectedFurnitureIds.value] : [id]
        selectedFurnitureIds.value = ids
        selectedId.value = ids.length === 1 ? id : null
        if (!props.readOnly) {
          const locked = furnitureLockedProblem(furniture.value.filter(item => ids.includes(item.id)), '移动家具')
          if (locked) report(locked, 'warning')
          else beginFurnitureDrag(e, p, ids, { id, ...(wholeGroupSelected ? { singleEditId: id } : {}) })
        }
        startFurnitureHold(e, id)
        return
      }
      if (!additive) selectedFurnitureIds.value = []
      moveProblem.value = ''
      selectedId.value = id
      // Confirmed space geometry is edited in the review stage, not while placing furniture.
      if (o.kind === 'zone' && canonicalPlan.value) {
        selectedId.value = null
        if (mode.value !== 'design') return
      } else if (!props.readOnly) {
        store.snapshotUndo()
        drag.value = { mode: 'move', id, cx: p.x, cy: p.y, ox: o.x, oy: o.y, moved: false }
        canvasWindow.value.setPointerCapture(e.pointerId)
        return
      }
    }
    selectedId.value = null
    moveProblem.value = ''
    if (!additive) selectedFurnitureIds.value = []
    if (props.productMatchActive) return
    if (mode.value === 'design') {
      e.preventDefault()
      drag.value = { mode: 'marquee', x: p.x, y: p.y, lastX: p.x, lastY: p.y, moved: false }
      canvasWindow.value.setPointerCapture(e.pointerId)
      if (drawPreview.value) { drawPreview.value.style.display = 'block'; updatePreview(p, p) }
    }
    return
  }

  if (tool.value === 'reference') {
    store.addObject({ id: uid('r'), kind: 'reference', zoneId: mode.value === 'design' ? store.designZoneId || undefined : undefined, x: p.x, y: p.y, caption: '办公风格参考' })
    selectedId.value = store.objects[store.objects.length - 1].id
    tool.value = 'select'
    return
  }

  if (tool.value === 'zone' || tool.value === 'arrow') {
    e.preventDefault()
    drag.value = { mode: tool.value, x: p.x, y: p.y, lastX: p.x, lastY: p.y }
    canvasWindow.value.setPointerCapture(e.pointerId)
    if (tool.value === 'zone' && drawPreview.value) {
      drawPreview.value.style.display = 'block'
      updatePreview(p, p)
    }
  }
}

function updatePreview(a: { x: number; y: number }, b: { x: number; y: number }) {
  if (!drawPreview.value) return
  drawPreview.value.style.left = Math.min(a.x, b.x) + 'px'
  drawPreview.value.style.top = Math.min(a.y, b.y) + 'px'
  drawPreview.value.style.width = Math.abs(a.x - b.x) + 'px'
  drawPreview.value.style.height = Math.abs(a.y - b.y) + 'px'
}

function onPointerMove(e: PointerEvent) {
  if (!canvasWindow.value) return
  if (hold?.pointerId === e.pointerId) {
    if (e.buttons === 1 && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 4) return
    cancelHold()
  }
  const d = drag.value
  if (d?.mode === 'pan') {
    if (d.pointerId !== e.pointerId) return
    store.panX = (d.px || 0) + (e.clientX - (d.cx || 0))
    store.panY = (d.py || 0) + (e.clientY - (d.cy || 0))
    placeBoard()
    return
  }
  if (sketchPointerMove(point(e))) return
  if (obstaclePlacing.value) { placementPointer.value = point(e) }
  if (channelPlacing.value) { placementPointer.value = point(e) }
  if (placing.value) { placementPointer.value = point(e) }
  const pendingMeasure = linkPending.value
  if (measureLinkActive.value && pendingMeasure && !d) {
    const hover = point(e)
    // 两点标尺的预览与第二点点击共用吸轴，对象端点则实时算到悬停点的最短距离。
    measureHover.value = pendingMeasure.kind === 'point' && pendingMeasure.point
      ? snapMeasurePoint(pendingMeasure.point, hover)
      : [hover.x, hover.y]
  }
  if (isFloorOutletPlacementTool.value && !d && designZone.value) {
    const hover = point(e)
    facilityHoverPoint.value = { x: hover.x, y: hover.y }
  } else if (!isFloorOutletPlacementTool.value && facilityHoverPoint.value) {
    facilityHoverPoint.value = null
  }
  if (!d) return
  if (designZone.value?.locked && d.mode !== 'marquee' && d.mode !== 'pan') {
    const lockedMessage = '已锁定，请先解锁后再修改房间或家具'
    if (moveProblem.value !== lockedMessage) report(lockedMessage, 'warning')
    moveProblem.value = lockedMessage
    return
  }
  if (d.mode === 'furniture' && d.ids?.length && designZone.value) {
    const lockedMessage = dragLockedProblem(d.ids)
    if (lockedMessage) {
      d.dx = 0
      d.dy = 0
      dragSnapGuides.value = { x: null, y: null }
      if (moveProblem.value !== lockedMessage) report(lockedMessage, 'warning')
      moveProblem.value = lockedMessage
      return
    }
    const delta = furnitureDragDelta(d, point(e))
    d.dx = delta.dx
    d.dy = delta.dy
    dragSnapGuides.value = delta.guides
    if (!d.referenceMark) {
      const candidates = furniture.value.filter(item => d.ids?.includes(item.id)).map(dragFurnitureItem)
      moveProblem.value = officeFurnitureMoveProblem(designZone.value, candidates, furniture.value) || ''
    }
  } else if (d.mode === 'preview-furniture' && d.id && activePreview.value && designZone.value) {
    const p = point(e)
    d.dx = p.x - (d.cx || 0)
    d.dy = p.y - (d.cy || 0)
    const previewAll = activePreview.value.furniture
    if (activePreview.value.roomLayoutPaste) {
      // 房间方案作为刚性整组平移：不吸附、不旋转、不缩放，也不以越界/重叠阻止确认。
      dragSnapGuides.value = { x: null, y: null }
      moveProblem.value = ''
      return
    }
    const movingIds = new Set(d.ids?.length ? d.ids : [d.id])
    const anchor = previewAll.find(item => item.id === d.id)
    if (anchor && snapEnabled.value) {
      const fp = officeFurnitureFootprint(anchor)
      const others = [
        ...displayedFurniture.value.map(officeFurnitureFootprint),
        ...previewAll.filter(item => !movingIds.has(item.id)).map(officeFurnitureFootprint),
      ]
      const snapped = snapFurnitureEdges({ x: fp.x + d.dx, y: fp.y + d.dy, w: fp.w, h: fp.h }, designZone.value, others, FURNITURE_SNAP_TOLERANCE_MM)
      d.dx = snapped.x - fp.x
      d.dy = snapped.y - fp.y
      dragSnapGuides.value = { x: snapped.guideX, y: snapped.guideY }
    } else dragSnapGuides.value = { x: null, y: null }
    const candidates = previewAll.map(item => movingIds.has(item.id) ? { ...item, x: item.x + d.dx!, y: item.y + d.dy! } : item)
    const spacing = activePreview.value.mixedSpacing
    moveProblem.value = officeFurnitureMoveProblem(designZone.value, candidates, [...displayedFurniture.value, ...previewAll])
      || (spacing ? mixedPlacementProblem(designZone.value, [...displayedFurniture.value, ...candidates], spacing) : null) || ''
  } else if (d.mode === 'channel' && d.channelId) {
    const p = point(e)
    let dx = d.orientation === 'vertical' ? p.x - (d.cx || 0) : p.y - (d.cy || 0)
    // 预览即钳制：通道（含净距）不允许拖出空间包围盒，松手提交同一值。
    const zone = designZone.value
    const channel = (zone?.layoutPreferences?.channels || []).find(channel => channel.id === d.channelId)
    const range = channel && zone ? channelOffsetRange(zone, channel) : null
    if (range) dx = Math.min(Math.max(dx, range.lo - (d.ox || 0)), range.hi - (d.ox || 0))
    // 走向分量（LAYOUT-040）：有限通道沿轴平移起止窗口；贯通通道区间钳制为 0，即走向不响应。
    const rawDt = d.orientation === 'vertical' ? p.y - (d.cy || 0) : p.x - (d.cx || 0)
    const travelRange = channel && zone ? channelTravelDeltaRange(zone, channel) : null
    d.dt = travelRange ? Math.min(Math.max(rawDt, travelRange.min), travelRange.max) : 0
    // 吸附（与家具同一 50mm 阈值与开关）：禁放带边缘/中线对齐墙边、家具边缘与其他通道边缘。
    if (zone && channel && snapEnabled.value) {
      const b = canvasZoneBounds(zone)
      const clearance = Number.isFinite(channel.clearanceMm) && channel.clearanceMm! > 0 ? channel.clearanceMm! : 0
      const vertical = d.orientation === 'vertical'
      const band = vertical
        ? { x: (d.ox || 0) + dx - clearance, y: b.minY, w: channel.widthMm + clearance * 2, h: b.maxY - b.minY }
        : { x: b.minX, y: (d.ox || 0) + dx - clearance, w: b.maxX - b.minX, h: channel.widthMm + clearance * 2 }
      const others = [
        ...furniture.value.map(item => officeFurnitureFootprint(item)),
        ...(zone.layoutPreferences?.channels || [])
          .filter(other => other.id !== d.channelId)
          .flatMap(other => channelRects(zone, [other])),
      ]
      const snapped = snapFurnitureEdges(band, zone, others, FURNITURE_SNAP_TOLERANCE_MM)
      let snappedDx = dx + (vertical ? snapped.x - band.x : snapped.y - band.y)
      if (range) snappedDx = Math.min(Math.max(snappedDx, range.lo - (d.ox || 0)), range.hi - (d.ox || 0))
      d.dx = snappedDx
      dragSnapGuides.value = vertical ? { x: snapped.guideX, y: null } : { x: null, y: snapped.guideY }
    } else {
      d.dx = dx
      dragSnapGuides.value = { x: null, y: null }
    }
  } else if (d.mode === 'channel-width' && d.channelId) {
    const p = point(e)
    const rawDx = d.orientation === 'vertical' ? p.x - (d.cx || 0) : p.y - (d.cy || 0)
    d.dx = clampChannelWidthDelta(d, rawDx)
  } else if (d.mode === 'channel-travel' && d.channelId && designZone.value) {
    // 走向端点拖柄：预览即钳制（不越包围盒、与另一端保持 1mm），松手按同一函数提交。
    const p = point(e)
    const channel = (designZone.value.layoutPreferences?.channels || []).find(channel => channel.id === d.channelId)
    const span = channel ? channelTravelSpan(designZone.value, channel) : null
    if (!channel || !span) return
    const rawDt = d.orientation === 'vertical' ? p.y - (d.cy || 0) : p.x - (d.cx || 0)
    const clamped = clampChannelTravelEndpoint(designZone.value, channel, d.edge || 'min', (d.ox || 0) + rawDt)
    const effective = clamped ?? (d.edge === 'min' ? span.axisMin : span.axisMax)
    d.dx = effective - (d.ox || 0)
  } else if (d.mode === 'constraints') {
    const p = point(e)
    d.lastX = p.x
    d.lastY = p.y
    if (['DOOR_CLEARANCE', 'DOUBLE_DOOR', 'SLIDING_DOOR', 'DOOR_OPENING', 'WINDOW'].includes(constraintKind.value) && drawPreview.value) drawPreview.value.style.display = 'none'
    else updatePreview(d, p)
  } else if (d.mode === 'constraint' && d.id && designZone.value) {
    if (!d.moved && Math.hypot(e.clientX - (d.px || 0), e.clientY - (d.py || 0)) < 3) return
    d.moved = true
    const original = designZone.value.obstacles?.find(obstacle => obstacle.obstacleId === d.id)
    if (!original) return
    const p = point(e)
    constraintEditProblem.value = ''
    if (original.kind === 'DOOR_OPENING' && d.constraintHandle === 'move') {
      const moved = moveObstacle(original, p.x - (d.cx || 0), -(p.y - (d.cy || 0)))
      const snapped = snapObstacleToZone(designZone.value, moved, Infinity)
      constraintEditPreview.value = snapped.obstacle
      constraintEditProblem.value = snapped.snapped ? '' : '门洞需保持在可容纳其长度的墙段上'
    } else if (original.kind === 'WINDOW' && d.constraintHandle !== 'move') {
      const line = windowLinePoints(original), anchor = line[d.constraintHandle === 'end-0' ? 1 : 0]
      const next = anchor ? windowOnWall(designZone.value, { x: anchor[0], y: anchor[1] }, { x: p.x, y: -p.y }, original.obstacleId) : null
      constraintEditPreview.value = next ? { ...original, geometry: next.geometry, excludesFloorArea: false } : null
    } else if (original.kind === 'DOUBLE_DOOR' && d.constraintHandle === 'move') {
      const moved = moveDoubleDoorOnWall(designZone.value, original, p.x - (d.cx || 0), -(p.y - (d.cy || 0)))
      constraintEditPreview.value = moved || original
      constraintEditProblem.value = moved ? '' : '双开门无法贴附目标墙段，请调整位置'
    } else if (original.kind === 'SLIDING_DOOR') {
      const parts = slidingDoorParts(original)
      const worldY = -p.y
      const depth = parts ? (p.x - parts.wallStart[0]) * parts.nx + (worldY - parts.wallStart[1]) * parts.ny : 0
      const moved = d.constraintHandle === 'move'
        ? moveSlidingDoorOnWall(designZone.value, original, p.x - (d.cx || 0), -(p.y - (d.cy || 0)))
        : parts ? resizeSlidingDoor(designZone.value, original, parts.widthMm, Math.round(depth)) : null
      constraintEditPreview.value = moved || original
      constraintEditProblem.value = moved ? '' : '推拉门或净空超出可用范围，请调整位置或尺寸'
    } else if (original.kind === 'DOOR_CLEARANCE' && d.constraintHandle === 'move') {
      const moved = moveDoorOnWall(designZone.value, original, p.x - (d.cx || 0), -(p.y - (d.cy || 0)))
      constraintEditPreview.value = moved || original
      constraintEditProblem.value = moved ? '' : '门洞无法贴附目标墙段，请调整位置或开启方向'
    } else {
      constraintEditPreview.value = d.constraintHandle === 'move'
        ? moveObstacle(original, p.x - (d.cx || 0), -(p.y - (d.cy || 0)))
        : reshapeObstacle(original, d.constraintHandle || '', { x: p.x, y: -p.y })
    }
    if ((original.kind === 'WINDOW' || original.kind === 'DOOR_OPENING' || (original.kind === 'DOOR_CLEARANCE' && d.constraintHandle !== 'move')) && constraintEditPreview.value) {
      const snapped = snapObstacleToZone(designZone.value, constraintEditPreview.value, Infinity)
      if (!snapped.snapped) constraintEditProblem.value = original.kind === 'DOOR_OPENING' ? '门洞需保持在可容纳其长度的墙段上' : original.kind === 'DOOR_CLEARANCE' ? '门扇尺寸或开启方向与当前墙段不匹配' : '窗长度超过所在墙段'
      constraintEditPreview.value = snapped.snapped ? snapped.obstacle : original
    }
  } else if (d.mode === 'region-draw') {
    const end = regionDrawEndpoint({ x: d.x || 0, y: d.y || 0 }, point(e), e.shiftKey)
    d.lastX = end.x
    d.lastY = end.y
    updatePreview(d, end)
  } else if (d.mode === 'facility-draw') {
    updatePreview(d, point(e))
  } else if (d.mode === 'facility-line') {
    const p = point(e)
    d.lastX = p.x
    d.lastY = p.y
  } else if ((d.mode === 'region' || d.mode === 'region-vertex' || d.mode === 'region-edge') && d.id && designZone.value) {
    const original = designRegions.value.find(region => region.regionId === d.id)
    if (!original) return
    const p = point(e)
    if (d.mode === 'region-edge') {
      const resized = resizeLayoutRegionShapeEdge(original, d.edgeIndex || 0, [d.cx || 0, (d.cy || 0) * yFactor.value], [p.x, p.y * yFactor.value])
      if (resized) regionEditPreview.value = resized
      return
    }
    if (d.mode === 'region-vertex' && ['rect', 'roundedRect', 'circle', 'ellipse'].includes(original.shape || '')) {
      // 标准形状从控制框重建；正圆等比，旧椭圆仍按原控制框采样。
      const target: [number, number] = [p.x, p.y * yFactor.value]
      const resized = original.shape === 'ellipse'
        ? resizeLayoutRegionEllipse(original, d.vertexIndex || 0, target)
        : resizeLayoutRegionShape(original, d.vertexIndex || 0, target)
      if (resized) regionEditPreview.value = resized
      return
    }
    regionEditPreview.value = d.mode === 'region'
      ? moveLayoutRegion(original, p.x - (d.cx || 0), (p.y - (d.cy || 0)) * yFactor.value)
      : moveLayoutRegionVertex(original, d.vertexIndex || 0, p.x, p.y * yFactor.value)
  } else if ((d.mode === 'facility' || d.mode === 'facility-vertex') && d.id && designZone.value) {
    const original = designFacilities.value.find(facility => facility.facilityId === d.id)
    if (!original) return
    const p = point(e)
    if (d.mode === 'facility' && original.kind === 'POWER_OUTLET' && original.subKind === 'wall') {
      const origRing = facilityRing(original)
      if (origRing?.length) {
        const cx = origRing.reduce((s, pt) => s + pt[0], 0) / origRing.length
        const cy = origRing.reduce((s, pt) => s + pt[1], 0) / origRing.length
        const snapped = snapPointToNearestZoneWall(designZone.value, { x: cx + p.x - (d.cx || 0), y: cy + p.y - (d.cy || 0) })
        const dxMm = snapped.x - cx
        const dyMm = (snapped.y - cy) * yFactor.value
        facilityEditPreview.value = {
          ...original,
          pointsMm: original.pointsMm.map(([x, y]): [number, number] => [x + dxMm, y + dyMm]),
        }
        return
      }
    }
    if (d.mode === 'facility' && original.kind === 'SKIRTING' && original.pointsMm.length === 2) {
      const dxMm = p.x - (d.cx || 0)
      const dyMm = (p.y - (d.cy || 0)) * yFactor.value
      const a: [number, number] = [original.pointsMm[0]![0] + dxMm, original.pointsMm[0]![1] + dyMm]
      const b: [number, number] = [original.pointsMm[1]![0] + dxMm, original.pointsMm[1]![1] + dyMm]
      const snapped = snapLineToZoneWall(designZone.value, a, b, Infinity)
      facilityEditPreview.value = snapped ? { ...original, pointsMm: snapped } : original
      return
    }
    if (d.mode === 'facility-vertex' && original.kind === 'SKIRTING' && original.pointsMm.length === 2) {
      const anchor = original.pointsMm[(d.vertexIndex || 0) === 0 ? 1 : 0]
      const line = anchor ? lineOnZoneWall(designZone.value, { x: anchor[0], y: anchor[1] }, { x: p.x, y: p.y * yFactor.value }) : null
      facilityEditPreview.value = line ? { ...original, pointsMm: line } : original
      return
    }
    if (d.mode === 'facility-vertex' && isOutletKind(original.kind)) {
      // 弱电：角点拖动为等比缩放（锚定对角，边长钳制 50–600mm）。
      const scaled = scaleOutletRectMm(original.pointsMm, d.vertexIndex || 0, [p.x, p.y * yFactor.value])
      if (scaled) facilityEditPreview.value = { ...original, pointsMm: scaled }
      return
    }
    if (d.mode === 'facility-vertex' && original.shape === 'polygon' && original.pointsMm.length === 4) {
      const resized = resizeFacilityRectMm(original.pointsMm, d.vertexIndex || 0, [p.x, p.y * yFactor.value])
      if (resized) { facilityEditPreview.value = { ...original, pointsMm: resized }; return }
    }
    facilityEditPreview.value = d.mode === 'facility'
      ? { ...original, pointsMm: original.pointsMm.map(([x, y]): [number, number] => [x + p.x - (d.cx || 0), y + (p.y - (d.cy || 0)) * yFactor.value]) }
      : { ...original, pointsMm: original.pointsMm.map(([x, y], index): [number, number] => index === d.vertexIndex ? [p.x, p.y * yFactor.value] : [x, y]) }
  } else if (d.mode === 'facility-clearance' && d.id && designZone.value) {
    const original = designFacilities.value.find(facility => facility.facilityId === d.id)
    const footprint = original ? facilityRing(original) : null
    if (!original || !footprint?.length) return
    const p = point(e)
    const xs = footprint.map(pt => pt[0]), ys = footprint.map(pt => pt[1])
    const minX = Math.min(...xs), maxX = Math.max(...xs)
    const minY = Math.min(...ys), maxY = Math.max(...ys)
    const dxOut = Math.max(minX - p.x, p.x - maxX, 0)
    const dyOut = Math.max(minY - p.y, p.y - maxY, 0)
    const clearanceMm = Math.max(50, Math.round(Math.max(dxOut, dyOut) / 10) * 10)
    facilityEditPreview.value = { ...original, clearanceMm, clearanceConfirmed: true }
  } else if (d.mode === 'marquee') {
    const p = point(e)
    d.lastX = p.x
    d.lastY = p.y
    d.moved = Math.abs(p.x - (d.x || 0)) + Math.abs(p.y - (d.y || 0)) > 8
    updatePreview(d as { x: number; y: number }, p)
  } else if (d.mode === 'move' && d.id) {
    const p = point(e)
    const o = store.objects.find((x) => x.id === d.id)
    if (!o) return
    const nx = (d.ox || 0) + p.x - (d.cx || 0)
    const ny = (d.oy || 0) + p.y - (d.cy || 0)
    if (Math.abs(nx - o.x) > 1 || Math.abs(ny - o.y) > 1) {
      if (!d.moved) d.moved = true
      const el = document.querySelector(`.board-element[data-id="${d.id}"]`) as HTMLElement
      if (el) {
        el.style.left = nx + 'px'
        el.style.top = ny + 'px'
      }
      if (o.kind === 'arrow') {
        ;(o as any).x2 = (o as any).x2 + nx - o.x
        ;(o as any).y2 = (o as any).y2 + ny - o.y
      }
      o.x = nx
      o.y = ny
    }
  } else if (d.mode === 'zone') {
    updatePreview(d, point(e))
  } else if (d.mode === 'arrow') {
    d.lastX = point(e).x
    d.lastY = point(e).y
  }
}

function onPointerUp(e: PointerEvent) {
  cancelHold()
  if (drag.value?.mode === 'pan') {
    finishViewportPan(e.pointerId)
    return
  }
  dragSnapGuides.value = { x: null, y: null }
  if (sketchActive.value) { sketchPointerUp(); return }
  if (!drag.value || !drawPreview.value) {
    drag.value = null
    return
  }
  const d = drag.value
  drag.value = null

  if (d.mode === 'zone') {
    drawPreview.value.style.display = 'none'
    const p = point(e)
    const x = Math.min(p.x, d.x || 0)
    const y = Math.min(p.y, d.y || 0)
    const w = Math.abs(p.x - (d.x || 0))
    const h = Math.abs(p.y - (d.y || 0))
    if (w > 45 && h > 35) {
      const toneKeys = Object.keys(TONES) as Array<keyof typeof TONES>
      const tone = toneKeys[zones.value.length % toneKeys.length]
      store.addObject({
        id: uid('z'),
        kind: 'zone',
        x,
        y,
        w,
        h,
        name: '新办公区域',
        zoneType: 'OPEN_OFFICE',
        seats: 0,
        note: '',
        tone,
        calibrationDrawingId: store.files[0]?.drawingId,
      })
      selectedId.value = store.objects[store.objects.length - 1].id
      tool.value = 'select'
    }
  } else if (d.mode === 'constraints' && designZone.value) {
    drawPreview.value.style.display = 'none'
    const p = point(e)
    const start = { x: d.x || 0, y: -(d.y || 0) }, end = { x: p.x, y: -p.y }
    const raw = constraintKind.value === 'WINDOW' ? windowOnWall(designZone.value, start, end) : constraintKind.value === 'DOOR_OPENING' ? doorOpeningOnWall(designZone.value, start, end) : constraintKind.value === 'DOUBLE_DOOR' ? doubleDoorOnWall(designZone.value, start, end) : constraintKind.value === 'SLIDING_DOOR' ? slidingDoorOnWall(designZone.value, start, end) : constraintKind.value === 'DOOR_CLEARANCE' ? doorOnWall(designZone.value, start, end) : rectangleObstacle(designZone.value.id, constraintKind.value, start, end)
    if (!raw) {
      const message = constraintKind.value === 'DOOR_OPENING' ? `请沿墙拖出至少 ${MIN_DOOR_OPENING_LENGTH_MM} mm 的门洞`
        : constraintKind.value === 'DOUBLE_DOOR' ? `请沿墙拖出至少 ${MIN_DOUBLE_DOOR_LEAF_MM * 2} mm 的双开门`
        : constraintKind.value === 'SLIDING_DOOR' ? `请沿墙拖出至少 ${MIN_DOOR_OPENING_LENGTH_MM} mm 的推拉门`
        : constraintKind.value === 'WINDOW' ? '请沿墙拖出有长度的开口线'
          : constraintKind.value === 'DOOR_CLEARANCE' ? '请从铰链角拖出清晰的开启区域' : '请拖出清晰的矩形区域'
      report(message, 'warning')
      return
    }
    const obstacle = snapEnabled.value ? snapObstacleToZone(designZone.value, raw, Math.min(8 / store.zoom, 20)).obstacle : raw
    const problem = store.saveZoneObstacle(designZone.value.id, obstacle)
    if (problem) { report(problem, 'error'); return }
    selectedConstraintIds.value = [obstacle.obstacleId]
    tool.value = 'select'
    report(obstacleLabel(obstacle.kind) + '已保存，可继续拖动或调整尺寸', 'success')
  } else if (d.mode === 'facility-line' && designZone.value) {
    const zone = designZone.value
    const p = point(e)
    const kind = facilityToolKind.value
    const line = lineOnZoneWall(zone, { x: d.x || 0, y: (d.y || 0) * yFactor.value }, { x: p.x, y: p.y * yFactor.value })
    if (!line) { report('请沿墙拖出有长度的' + facilityLabel(kind), 'warning'); return }
    const facility: SpatialFacility = {
      facilityId: uid('fa'),
      kind,
      spaceId: zone.id,
      shape: 'polyline',
      pointsMm: line,
      visible: true,
      source: 'MANUAL',
    }
    const problem = store.saveZoneFacility(zone.id, facility)
    if (problem) { report(problem, 'error'); return }
    selectedFacilityIds.value = [facility.facilityId]
    tool.value = 'select'
    report(facilityLabel(kind) + '已保存，可拖动或编辑端点', 'success')
  } else if (d.mode === 'constraint' && d.id && designZone.value) {
    const next = constraintEditPreview.value
    const editProblem = constraintEditProblem.value
    constraintEditPreview.value = null
    constraintEditProblem.value = ''
    if (editProblem) { report(editProblem, 'error'); return }
    if (!next || !d.moved) return
    const original = designZone.value.obstacles?.find(obstacle => obstacle.obstacleId === d.id)
    if (JSON.stringify(original?.geometry) === JSON.stringify(next.geometry)) return
    const wallSnapped = next.kind === 'WINDOW' || next.kind === 'DOOR_OPENING' || (next.kind === 'DOOR_CLEARANCE' && d.constraintHandle !== 'move')
    const snapped = wallSnapped ? snapObstacleToZone(designZone.value, next, Infinity).obstacle : (next.kind === 'DOOR_CLEARANCE' || next.kind === 'DOUBLE_DOOR' || next.kind === 'SLIDING_DOOR') ? next : snapEnabled.value ? snapObstacleToZone(designZone.value, next, Math.min(8 / store.zoom, 20)).obstacle : next
    const problem = store.saveZoneObstacle(designZone.value.id, snapped)
    report(problem || obstacleLabel(snapped.kind) + '已更新，可撤销', problem ? 'error' : 'success')
  } else if (d.mode === 'region-draw' && designZone.value) {
    drawPreview.value.style.display = 'none'
    drawPreview.value.style.removeProperty('border-radius')
    const start = { x: d.x || 0, y: d.y || 0 }
    const p = regionDrawEndpoint(start, point(e), e.shiftKey)
    const w = Math.abs(p.x - start.x), h = Math.abs(p.y - start.y)
    if (w > 50 && h > 50) {
      const shape = tool.value === 'region-ellipse'
        ? 'ellipse'
        : tool.value === 'region-roundedRect'
          ? 'roundedRect'
          : tool.value === 'region-circle'
            ? 'circle'
            : 'rect'
      commitNewLayoutRegion(rectCanvasRing(start, p), shape)
    } else { report('请拖出清晰的泡泡图范围', 'warning') }
  } else if (d.mode === 'facility-draw' && designZone.value) {
    drawPreview.value.style.display = 'none'
    const p = point(e)
    const w = Math.abs(p.x - (d.x || 0)), h = Math.abs(p.y - (d.y || 0))
    if (w > 50 && h > 50) commitNewPolygonFacility(rectCanvasRing({ x: d.x || 0, y: d.y || 0 }, p))
    else commitNewPolygonFacility(rectCanvasRing({ x: (d.x || 0) - 120, y: (d.y || 0) - 90 }, { x: (d.x || 0) + 120, y: (d.y || 0) + 90 }))
  } else if ((d.mode === 'region' || d.mode === 'region-vertex' || d.mode === 'region-edge') && d.id && designZone.value) {
    // 移动/边/顶点编辑只提交一次：完整校验（含须在空间净轮廓内），失败仅提示并回退显示。
    const next = regionEditPreview.value
    regionEditPreview.value = null
    if (!next) return
    const original = designRegions.value.find(region => region.regionId === d.id)
    if (JSON.stringify(original?.polygonMm) === JSON.stringify(next.polygonMm)) return
    const problem = store.saveZoneLayoutRegion(designZone.value.id, next)
    report(problem || '泡泡图已更新，可撤销', problem ? 'error' : 'success')
    if (problem) selectedRegionIds.value = [d.id]
  } else if ((d.mode === 'facility' || d.mode === 'facility-vertex' || d.mode === 'facility-clearance') && d.id && designZone.value) {
    const next = facilityEditPreview.value
    facilityEditPreview.value = null
    if (!next) return
    const snappedRaw = next.kind === 'SKIRTING' && next.pointsMm.length === 2
      ? { ...next, pointsMm: snapLineToZoneWall(designZone.value, next.pointsMm[0]!, next.pointsMm[1]!, Infinity) || next.pointsMm }
      : next
    const snappedNext = d.mode === 'facility-clearance' ? { ...snappedRaw, clearanceConfirmed: true } : snappedRaw
    const original = designFacilities.value.find(facility => facility.facilityId === d.id)
    if (d.mode === 'facility-clearance' && original?.clearanceMm === snappedNext.clearanceMm) return
    if (d.mode !== 'facility-clearance' && JSON.stringify(original?.pointsMm) === JSON.stringify(snappedNext.pointsMm)) return
    const bindingChanged = fireClearanceBindingSignature(designZone.value, original) !== fireClearanceBindingSignature(designZone.value, snappedNext)
    const problem = store.saveZoneFacility(designZone.value.id, snappedNext)
    report(problem || (bindingChanged
      ? `消防净空已调整，受影响排版已标记为待复核${d.mode === 'facility-clearance' ? `（${Math.round(snappedNext.clearanceMm || 0)} mm）` : ''}`
      : facilityLabel(snappedNext.kind, snappedNext.subKind) + '已更新，可撤销'), problem ? 'error' : 'success')
    if (problem) selectedFacilityIds.value = [d.id]
  } else if (d.mode === 'marquee') {
    drawPreview.value.style.display = 'none'
    const additive = e.shiftKey || e.ctrlKey || e.metaKey
    if (activePreview.value && !activePreview.value.roomLayoutPaste) {
      if (d.moved) {
        const left = Math.min(d.x!, d.lastX!), right = Math.max(d.x!, d.lastX!)
        const top = Math.min(d.y!, d.lastY!), bottom = Math.max(d.y!, d.lastY!)
        const ids = activePreview.value.furniture.filter(item => {
          const rect = officeFurnitureFootprint(item)
          return rectMatchesMarquee(rect, { left, right, top, bottom }, exactMarquee.value)
        }).map(item => item.id)
        selectedPreviewIds.value = additive ? [...new Set([...selectedPreviewIds.value, ...ids])] : ids
        selectedFurnitureIds.value = []
        selectedId.value = null
      } else if (!additive) {
        selectedPreviewIds.value = []
      }
    } else if (d.moved) {
      const left = Math.min(d.x!, d.lastX!), right = Math.max(d.x!, d.lastX!)
      const top = Math.min(d.y!, d.lastY!), bottom = Math.max(d.y!, d.lastY!)
      const ids = furniture.value.filter(item => {
        const rect = officeFurnitureFootprint(item)
        return rectMatchesMarquee(rect, { left, right, top, bottom }, exactMarquee.value)
      }).map(item => item.id)
      const merged = additive ? [...new Set([...selectedFurnitureIds.value, ...ids])] : ids
      selectedFurnitureIds.value = expandWithProductGroups(merged)
      selectedId.value = selectedFurnitureIds.value.length === 1 ? selectedFurnitureIds.value[0]! : null
    }
  } else if (d.mode === 'furniture' && d.ids?.length && store.designZoneId) {
    const p = point(e)
    const { dx, dy } = furnitureDragDelta(d, p)
    const clicking = d.id && p.x === d.cx && p.y === d.cy
    if (clicking && d.singleEditId) {
      selectedFurnitureIds.value = [d.singleEditId]
      selectedId.value = d.singleEditId
    }
    if (clicking && d.id) emit('editFurniture', d.id, d.ids.length > 1 && !d.singleEditId)
    if (dx || dy) {
      if (d.referenceMark) {
        const state = activeReference.value, mark = d.referenceMark
        if (state?.crop && state.marks.includes(mark)) {
          const crop = state.crop
          const x = mark.x + dx / crop.w, y = mark.y + dy / crop.h
          if (referenceCenterInRoom({ x: crop.x + (x + mark.width / 2) * crop.w, y: crop.y + (y + mark.depth / 2) * crop.h })) {
            Object.assign(mark, { x, y, confidence: 'manual' })
          } else { report('请将家具留在当前房间内', 'error') }
        }
      } else {
        commitFurnitureTranslation(d.ids, dx, dy)
      }
    }
  } else if (d.mode === 'preview-furniture' && d.id && activePreview.value) {
    // 预览拖动不触碰已排版家具，只把调整后的位置写回预览模型；非整房粘贴时重算职员桌主续分组。
    const dx = d.dx || 0, dy = d.dy || 0
    if (dx || dy) {
      const preview = activePreview.value
      const movingIds = new Set(d.ids?.length ? d.ids : [d.id])
      const movedFurniture = preview.furniture.map(item => (preview.roomLayoutPaste || movingIds.has(item.id)) ? {
        ...item, x: Math.round(item.x + dx), y: Math.round(item.y + dy),
        ...(item.layoutReference ? { layoutReference: { ...item.layoutReference, adjusted: true } } : {}),
      } : item)
      layoutPreview.value = {
        ...preview,
        manuallyAdjusted: true,
        furniture: preview.roomLayoutPaste ? movedFurniture : assignAutoLayoutDeskGroups(movedFurniture),
      }
    }
  } else if (d.mode === 'channel' && d.channelId && store.designZoneId) {
    // 松手一次性提交（走 store 的失效与撤销路径）：垂直分量改位置，走向分量平移起止窗口（LAYOUT-040）。
    const zone = designZone.value
    const channel = (zone?.layoutPreferences?.channels || []).find(channel => channel.id === d.channelId)
    if (zone && channel && (d.dx || d.dt)) {
      const patch: Partial<LayoutChannel> = {}
      if (d.dx) patch.offsetMm = Math.round((d.ox || 0) + d.dx)
      if (d.dt) Object.assign(patch, shiftChannelTravel(zone, channel, d.dt) || {})
      const channels = (zone.layoutPreferences?.channels || []).map(item => item.id === d.channelId ? { ...item, ...patch } : item)
      store.updateZoneChannels(store.designZoneId, channels)
    }
  } else if (d.mode === 'channel-travel' && d.channelId && store.designZoneId) {
    // 走向端点拖柄：min 端改 startMm、max 端改 endMm；拖到边界恢复该端贯通（undefined）。
    const zone = designZone.value
    const channel = (zone?.layoutPreferences?.channels || []).find(channel => channel.id === d.channelId)
    if (zone && channel && d.dx) {
      const value = clampChannelTravelEndpoint(zone, channel, d.edge || 'min', (d.ox || 0) + d.dx)
      const patch: Partial<LayoutChannel> = d.edge === 'max' ? { endMm: value } : { startMm: value }
      const channels = (zone.layoutPreferences?.channels || []).map(item => item.id === d.channelId ? { ...item, ...patch } : item)
      store.updateZoneChannels(store.designZoneId, channels)
    }
  } else if (d.mode === 'channel-width' && d.channelId && store.designZoneId) {
    // 宽度拖柄：max 边只改宽度；min 边位置与宽度联动（远端固定）。
    if (d.dx) {
      const dx = Math.round(d.dx)
      const channels = (designZone.value?.layoutPreferences?.channels || []).map(channel => channel.id === d.channelId
        ? (d.edge === 'max'
          ? { ...channel, widthMm: Math.max(1, Math.round((d.ow || 1) + dx)) }
          : { ...channel, offsetMm: Math.round((d.ox || 0) + dx), widthMm: Math.max(1, Math.round((d.ow || 1) - dx)) })
        : channel)
      store.updateZoneChannels(store.designZoneId, channels)
    }
  } else if (d.mode === 'arrow') {
    const p = point(e)
    if (Math.abs(p.x - (d.x || 0)) + Math.abs(p.y - (d.y || 0)) > 30) {
      store.addObject({ id: uid('a'), kind: 'arrow', x: d.x || 0, y: d.y || 0, x2: p.x, y2: p.y })
      tool.value = 'select'
    }
  } else if (d.mode === 'move' && d.id && d.moved) {
    const o = store.objects.find((x) => x.id === d.id)
    if (o) {
      store.moveObject(d.id, o.x, o.y)
    }
  }
}

function onPointerCancel(event: PointerEvent) {
  cancelHold()
  if (drag.value?.mode === 'pan') {
    finishViewportPan(event.pointerId)
    return
  }
  dragSnapGuides.value = { x: null, y: null }
  sketchPointerUp()
  const d = drag.value
  if (d?.mode === 'move' && d.id) {
    const object = store.objects.find(item => item.id === d.id)
    if (object && d.ox !== undefined && d.oy !== undefined) {
      if (object.kind === 'arrow') {
        object.x2 += d.ox - object.x
        object.y2 += d.oy - object.y
      }
      object.x = d.ox
      object.y = d.oy
    }
  }
  if (drawPreview.value) drawPreview.value.style.display = 'none'
  constraintEditPreview.value = null
  constraintEditProblem.value = ''
  regionEditPreview.value = null
  facilityEditPreview.value = null
  drag.value = null
  moveProblem.value = ''
}

function stopPlacing() {
  if (obstaclePlacing.value) store.cancelObstaclePlacement()
  else if (channelPlacing.value) store.cancelChannelPlacement()
  else store.cancelFurniturePlacement()
}

function onCanvasContextMenu(e: MouseEvent) {
  if (activePreview.value?.roomLayoutPaste) {
    e.preventDefault()
    emit('roomLayoutPasteConfirm')
    return
  }
  // macOS 可能为启动复制的同一次 Ctrl+左键派发右键菜单事件。
  if (channelCopyMayOpenContextMenu && e.ctrlKey) {
    channelCopyMayOpenContextMenu = false
    e.preventDefault()
    return
  }
  if (!placing.value && !channelPlacing.value && !obstaclePlacing.value) return
  e.preventDefault()
  stopPlacing()
}

function rotatePlacement() {
  store.rotateFurniturePlacement()
}

function onCanvasSpaceDown(event: KeyboardEvent) {
  if (props.updatingScheme || event.target !== canvasWindow.value) return
  const placementActive = placing.value
  holdSpace(event, tool.value === 'select' && !drag.value
    && !document.querySelector('[aria-modal="true"]'), placementActive)
}

function onCanvasSpaceUp() {
  if (document.querySelector('[aria-modal="true"]')) { releaseSpace(); return }
  if (!releaseSpace() || drag.value || tool.value !== 'select') return
  if (placing.value) rotatePlacement()
  else if (selectedFurnitureIds.value.length || selectedReference.value) rotateSelection()
  else if (selectedConstraint.value?.kind === 'DOOR_CLEARANCE') rotateSelectedConstraintDoor()
}

function onCanvasPointerLeave() {
  onCanvasLeave()
  sketchPointerLeave()
  placementPointer.value = null
  facilityHoverPoint.value = null
  measureHover.value = null
}

function onWindowBlur() {
  dismissFurnitureMenu()
  clearSpacePan()
  finishViewportPan()
  sketchPointerUp()
}

function onPolygonHistoryShortcut(e: KeyboardEvent) {
  if (!sketchActive.value || annotationLocked.value || !e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'z') return
  if (e.defaultPrevented || store.canvasCartBusy || props.updatingScheme || props.readOnly || document.querySelector('[aria-modal="true"], dialog:modal')) return
  const target = e.target instanceof HTMLElement ? e.target : null
  if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="spinbutton"]')) return
  // 工具栏在 window 冒泡阶段执行全局撤销；草稿 Ctrl+Z 须先拦截，只撤回上一个点。
  e.preventDefault()
  e.stopImmediatePropagation()
  if (!e.repeat) undoSketchPoint()
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && (menuTargetId.value || hold)) {
    e.preventDefault()
    dismissFurnitureMenu()
    return
  }
  // 弹层打开时画布不处理按键，避免监听器注册顺序影响 Esc 行为。
  if (store.canvasCartBusy || props.updatingScheme || document.querySelector('[aria-modal="true"]')) return
  const active = document.activeElement as HTMLElement
  const typing = active && (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) || active.isContentEditable)
  if (growthEditor.value || growthBusy.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      cancelManualGrowth()
    } else if (!typing) {
      if (['Delete', 'Backspace'].includes(e.key)) e.preventDefault()
      return
    }
    return
  }
  if (e.key === 'Escape' && activePreview.value?.roomLayoutPaste) {
    e.preventDefault()
    emit('roomLayoutPasteCancel')
    return
  }
  if (e.key === 'Escape' && props.productMatchActive) {
    e.preventDefault()
    emit('productMatchCancel')
    return
  }
  if (obstaclePlacing.value && e.key === 'Escape') {
    e.preventDefault()
    store.cancelObstaclePlacement()
    return
  }
  if (channelPlacing.value && e.key === 'Escape') {
    e.preventDefault()
    store.cancelChannelPlacement()
    return
  }
  if (activeReference.value && e.key === 'Escape') {
    referenceEditing.value = null
    return
  }
  if (measureLinkActive.value && e.key === 'Escape') {
    e.preventDefault()
    measureLinkActive.value = false
    return
  }
  if (e.key === 'Escape') {
    if (regionPanel.value) { regionPanel.value = null; e.preventDefault(); return }
    store.cancelFurniturePlacement()
    discardRotatePreview()
    if (sketchActive.value) { cancelPolygonSketch(); e.preventDefault(); return }
    selectedPreviewIds.value = []
    selectedId.value = null
    selectedFurnitureIds.value = []
    selectedChannelIds.value = []
    selectedConstraintIds.value = []
    constraintEditPreview.value = null
    selectedRegionIds.value = []
    regionEditPreview.value = null
    selectedFacilityIds.value = []
    facilityEditPreview.value = null
    if (isConstraintTool.value || isRegionTool.value || isFacilityTool.value) tool.value = 'select'
    moveProblem.value = ''
    return
  }
  if (typing) return
  if (props.readOnly) {
    if (['Delete', 'Backspace'].includes(e.key)) e.preventDefault()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.altKey && designZone.value) {
    const code = e.code
    if (['KeyL', 'KeyC', 'KeyV'].includes(code) && selectedFurnitureIds.value.length
      && !placing.value && !channelPlacing.value && !obstaclePlacing.value && !drag.value && !activeReference.value) {
      e.preventDefault()
      if (code === 'KeyL') toggleSelectedFurnitureLock()
      else if (code === 'KeyC') copySelectedFurnitureStyle()
      else pasteSelectedFurnitureStyle()
      return
    }
  }
  if (sketchActive.value && e.key === 'Backspace') {
    e.preventDefault()
    if (!e.repeat) undoSketchPoint()
    return
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && designZone.value) {
    const key = e.code === 'KeyC' ? 'c' : e.code === 'KeyV' ? 'v' : e.key.toLowerCase()
    if (key === 'c' && (e.defaultPrevented || document.getSelection()?.isCollapsed === false)) return
    if (key === 'c' && !annotationLocked.value && selectedConstraint.value?.kind === 'COLUMN' && !placing.value && !channelPlacing.value && !obstaclePlacing.value && !drag.value && !activeReference.value) {
      e.preventDefault()
      if (store.copyZoneObstacle(designZone.value.id, selectedConstraint.value.obstacleId) && store.beginObstaclePlacement(designZone.value.id)) {
        notifyService.dismissScope(canvasNotifyScope)
      }
      return
    }
    if (key === 'c' && selectedFurnitureIds.value.length && !placing.value && !drag.value && !activeReference.value) {
      e.preventDefault()
      copySelection()
      return
    }
    if (key === 'c' && selectedFacility.value && !placing.value && !drag.value && !activeReference.value) {
      if (e.defaultPrevented || document.getSelection()?.isCollapsed === false) return
      e.preventDefault()
      copySelectedFacility()
      return
    }
    if (key === 'v' && facilityClipboard.value && (lastCopiedKind.value === 'facility' || !store.furnitureClipboard) && !placing.value && !channelPlacing.value && !drag.value && !activeReference.value) {
      if (e.defaultPrevented) return
      e.preventDefault()
      pasteFacility()
      return
    }
    if (key === 'v' && store.furnitureClipboard && canPasteFurniture()) {
      if (e.defaultPrevented) return
      e.preventDefault()
      void pasteSelection()
      return
    }
    if (key === 'v' && !annotationLocked.value && !activeReference.value && !channelPlacing.value && store.channelClipboard?.zoneId === designZone.value.id && store.beginChannelPlacement(designZone.value.id)) {
      e.preventDefault()
      return
    }
  }
  if (activeReference.value && (drag.value || e.ctrlKey || e.metaKey || e.altKey)) return
  const placementActive = placing.value
  if ((e.code === 'Space' || e.key === ' ') && active !== canvasWindow.value && !e.defaultPrevented
    && !drag.value && !e.ctrlKey && !e.metaKey && !e.altKey
    && !active?.closest('button, a, [role="button"]')
    && (placementActive || mode.value === 'design' && (selectedFurnitureIds.value.length || selectedReference.value || selectedConstraint.value?.kind === 'DOOR_CLEARANCE'))) {
    e.preventDefault()
    if (!e.repeat) {
      if (placementActive) rotatePlacement()
      else if (selectedConstraint.value?.kind === 'DOOR_CLEARANCE') rotateSelectedConstraintDoor()
      else rotateSelection()
    }
    return
  }
  if (e.key === 'Enter' && sketchPoints.value.length) { e.preventDefault(); finishSketch(); return }
  if (placing.value || obstaclePlacing.value) return
  if (e.key === 'Enter' && !annotationLocked.value && selectedRegionId.value && !sketchActive.value && !drag.value && !e.repeat
    && !active?.closest('button, a, [role="button"]')) {
    e.preventDefault()
    removeSelectedRegion()
    return
  }
  if (!drag.value && ['Delete', 'Backspace'].includes(e.key) && (selectedReference.value || selectedId.value || selectedFurnitureIds.value.length || selectedChannelId.value || selectedConstraintId.value || selectedRegionId.value || selectedFacilityId.value)) {
    e.preventDefault()
    if (annotationLocked.value && (selectedChannelId.value || selectedConstraintId.value || selectedRegionId.value || selectedFacilityId.value)) {
      report('已锁定标注，请先开锁', 'warning')
      return
    }
    if (activeReference.value) deleteSelection()
    else if (selectedConstraintId.value) removeSelectedConstraint()
    else if (selectedChannelId.value) removeSelectedChannel()
    else if (selectedRegionId.value) removeSelectedRegion()
    else if (selectedFacilityId.value) removeSelectedFacility()
    else deleteSelection()
    return
  }
  const shortcuts: Record<string, string> = { v: 'select', h: 'pan', r: 'zone', a: 'arrow' }
  const t = shortcuts[e.key.toLowerCase()]
  if (t) chooseTool(t)
}

function reportViewport() {
  const viewport = canvasWindow.value
  if (!viewport) return
  viewportSize.value = { width: viewport.clientWidth, height: viewport.clientHeight }
  emit('viewport', { width: viewport.clientWidth, height: viewport.clientHeight })
}
let resizeObserver: ResizeObserver | undefined
onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    reportViewport()
    if (mode.value === 'design') fitBoard()
  })
  if (canvasWindow.value) resizeObserver.observe(canvasWindow.value)
  window.addEventListener('keydown', onPolygonHistoryShortcut, true)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('storage', refreshFurnitureBrowserState)
  nextTick(() => {
    reportViewport()
    fitBoard()
  })
})
onUnmounted(() => {
  cancelHold()
  cancelManualGrowth()
  cancelWheelZoom()
  store.cancelFurniturePlacement()
  store.cancelChannelPlacement()
  store.cancelObstaclePlacement()
  resizeObserver?.disconnect()
  window.removeEventListener('keydown', onPolygonHistoryShortcut, true)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('storage', refreshFurnitureBrowserState)
})

watch([() => store.zoom, () => store.panX, () => store.panY, viewRotation], placeBoard)

watch(() => store.objects.length, () => {
  nextTick(placeBoard)
})

// A server save can replace the zone object even when its geometry is unchanged.
watch([mode, () => store.workspaceId, () => {
  const zone = designZone.value
  return zone ? JSON.stringify([zone.id, zone.x, zone.y, zone.w, zone.h, zone.polygon]) : null
}], () => {
  clearSpacePan()
  finishViewportPan()
  if (store.furniturePlacement && store.furniturePlacement.zoneId !== store.designZoneId) store.cancelFurniturePlacement()
  if (store.channelPlacement && store.channelPlacement.zoneId !== store.designZoneId) store.cancelChannelPlacement()
  if (store.obstaclePlacement && store.obstaclePlacement.zoneId !== store.designZoneId) store.cancelObstaclePlacement()
  selectedId.value = null
  selectedFurnitureIds.value = []
  selectedConstraintIds.value = []
  constraintEditPreview.value = null
  selectedRegionIds.value = []
  regionPolygonRedrawId.value = null
  regionEditPreview.value = null
  selectedFacilityIds.value = []
  facilityEditPreview.value = null
  resetSketch()
  moveProblem.value = ''
  nextTick(() => fitBoard())
}, { immediate: true })

/** 只有画布内容或画布空白处的双击可以结束逐点绘制。 */
function onDoubleClick(event: MouseEvent) {
  const target = event.target
  if (target !== canvasWindow.value && !(target instanceof Element && board.value?.contains(target))) return
  if (sketchActive.value && sketchPoints.value.length) finishSketch()
}

const canRotateSelection = computed(() => !props.readOnly && !placing.value && (selectedFurnitureItems.value.length > 0 || !!selectedReference.value || !!selectedDoorClearance.value))
const canMirrorSelection = computed(() => !props.readOnly && !placing.value && selectedFurnitureItems.value.length > 0 && !selectedReference.value)

defineExpose({ fitBoard, fitAllBoard, rotateView, zoomBy, setZoomPercent, zoomPercent, operationFeedback, rotateSelection, mirrorSelection, canRotateSelection, canMirrorSelection })

function objectStyle(o: OfficeObject) {
  const base: Record<string, string> = { position: 'absolute', left: o.x + 'px', top: o.y + 'px' }
  return base
}

function zoneStyle(o: ZoneObject) {
  const t = TONES[o.tone] || TONES.blue
  return {
    position: 'absolute',
    left: o.x + 'px',
    top: o.y + 'px',
    width: o.w + 'px',
    height: o.h + 'px',
    borderRadius: '8px',
    border: `2px solid ${t.stroke}`,
    backgroundColor: t.fill,
  }
}

function furnitureStyle(o: FurnitureObject) {
  return {
    position: 'absolute',
    left: o.x + 'px',
    top: o.y + 'px',
    width: o.w + 'px',
    height: o.h + 'px',
    transform: o.rotation || o.mirrorX || o.mirrorY ? `${o.rotation ? `rotate(${o.rotation}deg) ` : ''}${o.mirrorX ? 'scaleX(-1) ' : ''}${o.mirrorY ? 'scaleY(-1)' : ''}` : undefined,
  }
}

function furnitureProduct(o: FurnitureObject) {
  return store.products.find((p) => p.id === o.productId) || o.productSelection?.product
}
</script>

<template>
  <div
    ref="canvasWindow"
    tabindex="-1"
    data-testid="office-design-canvas"
    class="relative min-h-0 flex-1 overflow-hidden bg-[#7B8088FF] touch-none select-none"
    :class="drag?.mode === 'pan' || sketchCursor === 'grabbing' ? 'cursor-grabbing' : tool === 'pan' || spacePanHeld ? 'cursor-grab' : sketchCursor === 'move' ? 'cursor-move' : tool === 'region-poly' ? 'cursor-pointer' : 'cursor-crosshair'"
    style="background-image: radial-gradient(var(--workspace-grid-dot) 1px, transparent 1px); background-size: 18px 18px; contain: layout paint style; isolation: isolate;"
    @wheel.prevent="onWheel"
    @pointerdown.capture="onCanvasPointerDownCapture"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @dragover="onModuleDragOver"
    @drop="onModuleDrop"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @lostpointercapture="cancelHold(); finishViewportPan($event.pointerId)"
    @contextmenu="onCanvasContextMenu"
    @pointerenter="onCanvasEnter"
    @pointerleave="onCanvasPointerLeave"
    @keydown.space="onCanvasSpaceDown"
    @keyup.space="onCanvasSpaceUp"
    @blur="clearSpacePan"
    @dblclick="onDoubleClick"
  >
    <OfficeCanvasFurnitureRadialMenu v-if="menuAnchor" :anchor="menuAnchor" :viewport="viewportSize" :grouped="!!selectedProductGroup" :locked="selectedAllLocked" @close="dismissFurnitureMenu" @replace="onRadialReplace" @combine="combineSelectedFurniture" @ungroup="ungroupSelectedFurniture" @lock="lockSelectedFurniture" @unlock="unlockSelectedFurniture" />
    <div v-if="sketchActive" class="contour-edit-bar absolute inset-x-0 top-0 z-30 shadow-sm" data-testid="annotation-bar" @pointerdown.stop @dblclick.stop>
      <span>{{ regionPolygonRedrawId ? `正在重新绘制当前泡泡图 · 已选 ${sketchPoints.length} 点` : `已选 ${sketchPoints.length} 点` }}</span>
      <button type="button" data-testid="annotation-poly-undo" :disabled="!sketchPoints.length" @click="undoSketchPoint">退回一点</button>
      <button type="button" data-testid="annotation-poly-save" :disabled="sketchPoints.length < 3" @click="finishSketch">完成</button>
      <div class="review-tool-exit">
        <small>按 Esc 或</small>
        <button type="button" class="review-cancel-x" title="取消当前标注" aria-label="取消当前标注" data-testid="cancel-annotation" @click="cancelPolygonSketch">×</button>
      </div>
    </div>
    <div v-if="activePropertyCard === 'constraint' && selectedConstraintArea" class="absolute bottom-12 left-3 z-20 max-h-[calc(100%-96px)] max-w-[calc(100%-24px)] select-text overflow-y-auto border border-line bg-white/95 text-[11px] text-[#5b5751]" :class="selectedConstraint?.kind === 'DOOR_CLEARANCE' ? 'w-64 rounded-md px-3 py-2.5 shadow-sm' : 'w-56 p-2.5'" data-testid="design-constraint-editor" @pointerdown.stop>
      <template v-if="selectedConstraint?.kind === 'DOOR_CLEARANCE'">
        <div class="flex items-center justify-end">
          <button type="button" class="text-xs leading-none text-muted hover:text-[#333]" aria-label="关闭门编辑" @click="selectedConstraintIds = []">×</button>
        </div>
        <div class="mt-1 flex items-center gap-2">
          <span class="flex-none text-xs text-muted">尺寸</span>
          <input :value="Math.round(Math.max(selectedConstraintArea.w, selectedConstraintArea.h))" aria-label="门尺寸（毫米）" type="number" min="1" step="50" class="w-24 rounded border border-line bg-white px-2 py-1 text-sm text-[#333]" @change="resizeSelectedConstraint('radius', $event)">
          <div class="flex flex-col leading-none">
            <button type="button" class="px-0.5 text-[10px] text-[#5b5751] hover:text-accent-ink" aria-label="增大门尺寸" @click="stepSelectedDoorSize(50)">▲</button>
            <button type="button" class="px-0.5 text-[10px] text-[#5b5751] hover:text-accent-ink" aria-label="减小门尺寸" @click="stepSelectedDoorSize(-50)">▼</button>
          </div>
          <span class="text-xs text-muted">mm</span>
          <div class="ml-auto flex items-center gap-1">
            <button type="button" class="rounded p-1 text-[#5b5751] hover:bg-accent-tint hover:text-accent-ink" title="水平镜像" aria-label="水平镜像门" @click="mirrorSelectedConstraintDoor('x')">
              <OfficeCanvasSpaceToolbarIcon name="mirrorH" :size="16" />
            </button>
            <button type="button" class="rounded p-1 text-[#5b5751] hover:bg-accent-tint hover:text-accent-ink" title="垂直镜像" aria-label="垂直镜像门" @click="mirrorSelectedConstraintDoor('y')">
              <OfficeCanvasSpaceToolbarIcon name="mirrorV" :size="16" />
            </button>
          </div>
        </div>
        <div v-if="selectedWallObstacleInfo" class="mt-2 grid grid-cols-2 gap-2" data-testid="constraint-wall-distances">
          <label class="text-[10px] text-muted">距墙端 1 (mm)<input :value="Math.round(selectedWallObstacleInfo.startDistanceMm)" data-testid="constraint-wall-dist-start-input" aria-label="距墙端1距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="commitWallObstacleDistance('start', ($event.target as HTMLInputElement).valueAsNumber)"></label>
          <label class="text-[10px] text-muted">距墙端 2 (mm)<input :value="Math.round(selectedWallObstacleInfo.endDistanceMm)" data-testid="constraint-wall-dist-end-input" aria-label="距墙端2距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="commitWallObstacleDistance('end', ($event.target as HTMLInputElement).valueAsNumber)"></label>
        </div>
        <div class="mt-2 flex items-center justify-between text-[10px] text-muted">
          <span>空格旋转 · 拖弧线缩放</span>
          <button v-if="!props.readOnly" type="button" class="text-[#a65e4c] hover:underline" aria-label="删除门" @click="removeSelectedConstraint">删除</button>
        </div>
      </template>
      <template v-else-if="selectedConstraint?.kind === 'DOUBLE_DOOR'">
        <div class="mb-2 flex items-center justify-between">
          <strong>双开门</strong>
          <button v-if="!props.readOnly" type="button" class="text-[#a65e4c] hover:underline" aria-label="删除双开门" @click="removeSelectedConstraint">删除</button>
        </div>
        <label class="block text-[10px] text-muted">总门宽 mm
          <input :value="selectedWallObstacleInfo ? Math.round(selectedWallObstacleInfo.widthMm) : 0" data-testid="double-door-total-width-input" aria-label="双开门总宽度（毫米）" type="number" :min="MIN_DOUBLE_DOOR_LEAF_MM * 2" step="50" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="resizeSelectedDoubleDoorTotal(($event.target as HTMLInputElement).valueAsNumber)">
        </label>
        <div class="mt-1.5 grid grid-cols-2 gap-2">
          <label class="text-[10px] text-muted">左扇宽 mm<input :value="Math.round(doubleDoorParts(selectedConstraint)?.leftWidthMm || 0)" data-testid="double-door-left-width-input" aria-label="双开门左扇宽度（毫米）" type="number" :min="MIN_DOUBLE_DOOR_LEAF_MM" step="50" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="resizeSelectedDoubleDoorLeaf('left', ($event.target as HTMLInputElement).valueAsNumber)"></label>
          <label class="text-[10px] text-muted">右扇宽 mm<input :value="Math.round(doubleDoorParts(selectedConstraint)?.rightWidthMm || 0)" data-testid="double-door-right-width-input" aria-label="双开门右扇宽度（毫米）" type="number" :min="MIN_DOUBLE_DOOR_LEAF_MM" step="50" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="resizeSelectedDoubleDoorLeaf('right', ($event.target as HTMLInputElement).valueAsNumber)"></label>
        </div>
        <div v-if="selectedWallObstacleInfo" class="mt-2 grid grid-cols-2 gap-2" data-testid="constraint-wall-distances">
          <label class="text-[10px] text-muted">距墙端 1 (mm)<input :value="Math.round(selectedWallObstacleInfo.startDistanceMm)" data-testid="constraint-wall-dist-start-input" aria-label="距墙端1距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="commitWallObstacleDistance('start', ($event.target as HTMLInputElement).valueAsNumber)"></label>
          <label class="text-[10px] text-muted">距墙端 2 (mm)<input :value="Math.round(selectedWallObstacleInfo.endDistanceMm)" data-testid="constraint-wall-dist-end-input" aria-label="距墙端2距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="commitWallObstacleDistance('end', ($event.target as HTMLInputElement).valueAsNumber)"></label>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
          <button v-if="!props.readOnly" type="button" data-testid="double-door-flip-side" class="rounded border border-line bg-white px-1.5 py-0.5 text-[#2586a0] hover:bg-[#f0f9ff]" @click="flipSelectedDoubleDoorSide">切换开向</button>
          <button v-if="!props.readOnly" type="button" data-testid="double-door-swap-leaves" class="rounded border border-line bg-white px-1.5 py-0.5 text-[#2586a0] hover:bg-[#f0f9ff]" @click="swapSelectedDoubleDoorLeaves">左右互换</button>
          <button v-if="!props.readOnly" type="button" data-testid="double-door-equalize" class="rounded border border-line bg-white px-1.5 py-0.5 text-[#2586a0] hover:bg-[#f0f9ff]" @click="equalizeSelectedDoubleDoor">等宽</button>
        </div>
      </template>
      <template v-else-if="selectedConstraint?.kind === 'SLIDING_DOOR'">
        <div class="mb-2 flex items-center justify-between">
          <strong>推拉门</strong>
          <button v-if="!props.readOnly" type="button" class="text-[#a65e4c] hover:underline" aria-label="删除推拉门" @click="removeSelectedConstraint">删除</button>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <label class="text-[10px] text-muted">门宽 mm<input :value="selectedWallObstacleInfo ? Math.round(selectedWallObstacleInfo.widthMm) : 0" data-testid="sliding-door-width-input" aria-label="推拉门宽度（毫米）" type="number" :min="MIN_DOOR_OPENING_LENGTH_MM" step="50" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="resizeSelectedSlidingDoor('width', ($event.target as HTMLInputElement).valueAsNumber)"></label>
          <label class="text-[10px] text-muted">净空深度 mm<input :value="Math.round(slidingDoorParts(selectedConstraint)?.depthMm || DEFAULT_SLIDING_DOOR_CLEARANCE_MM)" data-testid="sliding-door-depth-input" aria-label="推拉门净空深度（毫米）" type="number" :min="MIN_SLIDING_DOOR_CLEARANCE_MM" step="50" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="resizeSelectedSlidingDoor('depth', ($event.target as HTMLInputElement).valueAsNumber)"></label>
        </div>
        <div v-if="selectedWallObstacleInfo" class="mt-2 grid grid-cols-2 gap-2" data-testid="constraint-wall-distances">
          <label class="text-[10px] text-muted">距墙端 1 (mm)<input :value="Math.round(selectedWallObstacleInfo.startDistanceMm)" data-testid="constraint-wall-dist-start-input" aria-label="距墙端1距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="commitWallObstacleDistance('start', ($event.target as HTMLInputElement).valueAsNumber)"></label>
          <label class="text-[10px] text-muted">距墙端 2 (mm)<input :value="Math.round(selectedWallObstacleInfo.endDistanceMm)" data-testid="constraint-wall-dist-end-input" aria-label="距墙端2距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full rounded border border-line bg-white px-1.5 py-0.5 text-xs text-[#333]" @keydown.stop @change="commitWallObstacleDistance('end', ($event.target as HTMLInputElement).valueAsNumber)"></label>
        </div>
        <div class="mt-2 flex items-center justify-between text-[10px]">
          <button v-if="!props.readOnly" type="button" data-testid="sliding-door-flip-side" class="rounded border border-line bg-white px-2 py-0.5 text-[#0f766e] hover:bg-[#f0fdfa]" @click="flipSelectedSlidingDoorSide">切换净空侧</button>
          <span class="text-muted">门前禁放</span>
        </div>
      </template>
      <template v-else>
        <div class="mb-2 flex items-center justify-between"><strong>{{ obstacleLabel(selectedConstraint?.kind || 'NO_PLACEMENT') }}</strong><button v-if="!props.readOnly" class="text-[#a65e4c]" :aria-label="'删除' + obstacleLabel(selectedConstraint?.kind || 'NO_PLACEMENT')" @click="removeSelectedConstraint">删除</button></div>
        <label v-if="selectedConstraint?.kind === 'WINDOW' || selectedConstraint?.kind === 'DOOR_OPENING'" class="block text-[10px] text-muted">长度 mm<input :value="Math.round(windowAreaLength(selectedConstraintArea))" :aria-label="selectedConstraint.kind === 'WINDOW' ? '窗长度（毫米）' : '门洞长度（毫米）'" type="number" :min="selectedConstraint.kind === 'DOOR_OPENING' ? MIN_DOOR_OPENING_LENGTH_MM : 1" :step="selectedConstraint.kind === 'DOOR_OPENING' ? 'any' : 50" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="resizeSelectedConstraint('length', $event)"></label>
        <div v-else class="grid grid-cols-2 gap-2">
          <label class="text-[10px] text-muted">宽度 mm<input :value="Math.round(selectedConstraintArea.w)" aria-label="标注宽度（毫米）" type="number" min="1" step="50" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="resizeSelectedConstraint('width', $event)"></label>
          <label class="text-[10px] text-muted">深度 mm<input :value="Math.round(selectedConstraintArea.h)" aria-label="标注深度（毫米）" type="number" min="1" step="50" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="resizeSelectedConstraint('depth', $event)"></label>
        </div>
        <div v-if="(selectedConstraint?.kind === 'WINDOW' || selectedConstraint?.kind === 'DOOR_OPENING') && selectedWallObstacleInfo" class="mt-2 grid grid-cols-2 gap-2" data-testid="constraint-wall-distances">
          <label class="text-[10px] text-muted">距墙端 1 (mm)<input :value="Math.round(selectedWallObstacleInfo.startDistanceMm)" data-testid="constraint-wall-dist-start-input" aria-label="距墙端1距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full border border-line bg-white px-1.5 py-0.5" @keydown.stop @change="commitWallObstacleDistance('start', ($event.target as HTMLInputElement).valueAsNumber)"></label>
          <label class="text-[10px] text-muted">距墙端 2 (mm)<input :value="Math.round(selectedWallObstacleInfo.endDistanceMm)" data-testid="constraint-wall-dist-end-input" aria-label="距墙端2距离（毫米）" type="number" min="0" step="10" class="mt-0.5 w-full border border-line bg-white px-1.5 py-0.5" @keydown.stop @change="commitWallObstacleDistance('end', ($event.target as HTMLInputElement).valueAsNumber)"></label>
        </div>
        <div class="mt-1.5 flex items-center justify-between text-[10px] text-muted">
          <span v-if="selectedConstraint?.kind === 'WINDOW'" class="text-muted">沿墙吸附 · 拖动两端调整长度</span>
          <span v-else-if="selectedConstraint?.kind === 'DOOR_OPENING'" class="text-muted">沿墙移动 · 仅调整整体长度</span>
          <label v-if="['COLUMN', 'SHAFT'].includes(selectedConstraint?.kind || '')"><input v-model="snapEnabled" type="checkbox" aria-label="建筑标注贴墙吸附"> 贴墙吸附</label>
        </div>
        <p class="mt-1.5 text-[9px] text-muted">{{ selectedConstraint?.kind === 'DOOR_OPENING' ? '拖动沿墙移动，数值调整整体长度，Delete 删除。' : '拖动移动，拖角点或弧线手柄调整，Delete 删除。' }}</p>
      </template>
    </div>
    <!-- GEOM-018 设施编辑卡：提示型标注，不阻断排版、不扣净面积 -->
    <div v-if="activePropertyCard === 'facility' && selectedFacility" class="absolute bottom-12 left-3 z-20 max-h-[calc(100%-96px)] w-60 max-w-[calc(100%-24px)] select-text overflow-y-auto border border-line bg-white/95 p-2.5 text-[11px] text-[#5b5751]" data-testid="facility-editor" @pointerdown.stop>
      <div class="mb-2 flex items-center justify-between">
        <strong>{{ facilityLabel(selectedFacility.kind, selectedFacility.subKind) }}</strong>
        <button v-if="!props.readOnly" class="text-[#a65e4c]" data-testid="facility-delete" :aria-label="'删除' + facilityLabel(selectedFacility.kind, selectedFacility.subKind)" @click="removeSelectedFacility">删除</button>
      </div>
      <label class="block text-[10px] text-muted">名称<input :value="selectedFacility.name || ''" data-testid="facility-name" aria-label="设施名称" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="patchFacility({ name: ($event.target as HTMLInputElement).value || undefined })"></label>
      <label class="mt-1.5 block text-[10px] text-muted">备注<input :value="selectedFacility.note || ''" data-testid="facility-note" aria-label="设施备注" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="patchFacility({ note: ($event.target as HTMLInputElement).value || undefined })"></label>
      <div v-if="selectedFacility.kind === 'FIRE_FACILITY'" class="mt-1.5">
        <label class="text-[10px] text-muted">消防净空 mm（填写即确认）<input :value="facilityClearanceValue(selectedFacility)" data-testid="facility-clearance" aria-label="消防净空范围（毫米）" type="number" min="50" step="50" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="resizeFireClearance($event)"></label>
        <p class="mt-1 text-[9px] leading-relaxed" :class="fireClearanceState(selectedFacility) === 'confirmed' ? 'text-red-700' : 'text-amber-700'" data-testid="fire-clearance-status">{{ fireClearanceStatusText(selectedFacility) }}</p>
        <button v-if="!props.readOnly && !isConfirmedFireClearance(selectedFacility) && Number(selectedFacility.clearanceMm) > 0" type="button" class="mt-1 rounded border border-line px-2 py-0.5 text-[10px] text-[#5b5751] hover:bg-accent-tint hover:text-accent-ink" data-testid="fire-clearance-confirm" @click="confirmFireClearance">确认该净空</button>
      </div>
      <div v-if="selectedFacilitySize" class="mt-1.5 grid grid-cols-2 gap-2">
        <label class="text-[10px] text-muted">宽度 mm<input :value="selectedFacilitySize.width" aria-label="设施宽度（毫米）" type="number" min="50" step="20" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="resizeSelectedFacility('width', $event)"></label>
        <label class="text-[10px] text-muted">深度 mm<input :value="selectedFacilitySize.depth" aria-label="设施深度（毫米）" type="number" min="50" step="20" class="mt-1 w-full border border-line bg-white px-1.5 py-1" @change="resizeSelectedFacility('depth', $event)"></label>
      </div>
      <p v-if="selectedFacility.kind === 'POWER_OUTLET' && selectedFacility.subKind !== 'wall' && selectedOutletWallGuideNote" data-testid="outlet-wall-guide-note" class="mt-1.5 text-[10px] text-amber-700">{{ selectedOutletWallGuideNote }}</p>
      <label class="mt-1.5 flex items-center gap-1 text-[10px]"><input :checked="selectedFacility.visible" type="checkbox" data-testid="facility-toggle-visible" aria-label="显示设施标注" @change="patchFacility({ visible: ($event.target as HTMLInputElement).checked })"> 显示</label>
      <p class="mt-1.5 text-[9px] leading-relaxed text-muted">设施不扣净面积；消防净空确认后对大型不便移动家具生效（手动放置、自动排版、确认校验一致），历史标注和无可信尺寸仅提示；拖动移动，拖角点缩放，Ctrl+C/V 复制粘贴，Delete 删除。</p>
    </div>
    <div v-if="mode === 'design' && (measureLinkActive || designZone?.ceilingHeightMm)" class="absolute right-3 bottom-12 z-10 rounded-lg border border-[#e8dfd5] bg-white/90 px-2 py-1 text-[10px] text-[#786b5d] pointer-events-none">
      <div v-if="designZone?.ceilingHeightMm" data-testid="ceiling-height-badge" class="font-medium text-[#5b5751]">层高 {{ designZone.ceilingHeightMm }} mm</div>
      <template v-if="measureLinkActive">{{ measuredPair.length ? '再次点击开始新一次测量，Esc 退出测距' : linkPending ? '点击第二个物体或底图位置' : '点击第一个物体、墙边或底图位置' }}</template>
    </div>
    <!-- 候选方案浮层锚点（2026-11-02 用户定稿）：排版面板的候选卡经 Teleport 落到画布右下角，随选随预览 -->
    <div v-if="mode === 'design'" id="layout-candidate-dock" data-testid="layout-candidate-dock" class="pointer-events-none absolute bottom-24 right-3 z-20 flex max-h-[50vh] w-64 flex-col gap-1.5 overflow-y-auto"></div>
    <!-- 门扇选中快捷操作：对象旁直接旋转/镜像，空格与旋转按钮共用同一提交。 -->
    <div v-if="selectedDoorClearance && constraintToolbarLayout" class="absolute z-30 flex h-9 items-center gap-1 border border-line bg-white/95 p-1 text-[#5b5751] shadow-sm" :style="constraintToolbarLayout.style" data-testid="constraint-toolbar" role="toolbar" aria-label="门扇快捷操作" @pointerdown.stop>
      <button type="button" class="grid h-7 w-7 place-items-center hover:bg-accent-tint" data-testid="constraint-rotate" aria-label="旋转门扇" title="旋转 90°（空格）" :disabled="props.readOnly" @click="rotateSelectedConstraintDoor"><OfficeCanvasSpaceToolbarIcon name="rotate90" :size="22" /></button>
      <button type="button" class="grid h-7 w-7 place-items-center hover:bg-accent-tint" data-testid="constraint-mirror-horizontal" aria-label="水平镜像门" title="水平镜像" :disabled="props.readOnly" @click="mirrorSelectedConstraintDoor('x')"><OfficeCanvasSpaceToolbarIcon name="mirrorH" :size="22" /></button>
      <button type="button" class="grid h-7 w-7 place-items-center hover:bg-accent-tint" data-testid="constraint-mirror-vertical" aria-label="垂直镜像门" title="垂直镜像" :disabled="props.readOnly" @click="mirrorSelectedConstraintDoor('y')"><OfficeCanvasSpaceToolbarIcon name="mirrorV" :size="22" /></button>
    </div>
    <!-- GEOM-016 泡泡图快捷工具栏：屏幕坐标跟随轮廓，不随画布缩放。 -->
    <LayoutRegionToolbar
      v-if="selectedRegion && regionToolbarLayout && !regionEditBlocked"
      :region-id="selectedRegion.regionId"
      :shape="selectedRegion.shape || 'polygon'"
      :color="layoutRegionColor(selectedRegion)"
      :fill-opacity="layoutRegionFillOpacity(selectedRegion)"
      :border-color="layoutRegionBorderColor(selectedRegion)"
      :border-opacity="layoutRegionBorderOpacity(selectedRegion)"
      :border-style="layoutRegionBorderStyle(selectedRegion)"
      :border-width="layoutRegionBorderWidth(selectedRegion)"
      :above="regionToolbarLayout.above"
      :panel-max-height="regionToolbarLayout.panelMaxHeight"
      :style="regionToolbarLayout.style"
      v-model:panel="regionPanel"
      @shape="changeSelectedRegionShape"
      @color="updateSelectedRegionColor"
      @fill-opacity="previewSelectedRegionStyle({ fillOpacity: $event })"
      @fill-opacity-commit="commitSelectedRegionStyle({ fillOpacity: $event })"
      @border-color="updateSelectedRegionBorderColor"
      @border-opacity="previewSelectedRegionStyle({ borderOpacity: $event })"
      @border-opacity-commit="commitSelectedRegionStyle({ borderOpacity: $event })"
      @border-style="updateSelectedRegionBorderStyle"
      @border-width="previewSelectedRegionStyle({ borderWidth: $event })"
      @border-width-commit="commitSelectedRegionStyle({ borderWidth: $event })"
    />
    <!-- 选中通道浮动编辑卡：屏幕坐标系，不随画布缩放；编辑走 updateZoneChannels 同一入口 -->
    <div
      v-if="activePropertyCard === 'channel' && selectedChannel && channelEditorActive && designZoneBounds"
      data-testid="channel-editor"
      class="absolute bottom-12 left-3 z-20 w-64 max-w-[calc(100%-24px)] max-h-[min(60vh,calc(100%-96px))] select-text overflow-y-auto rounded-xl border border-line bg-white/95 shadow-panel px-3 py-2.5 text-[11px] text-[#5b5751]"
      @pointerdown.stop
    >
      <div class="flex items-center justify-between font-semibold">
        <span>{{ selectedChannel.orientation === 'vertical' ? '纵向通道' : '横向通道' }}</span>
        <div v-if="!props.readOnly" class="flex gap-2">
          <button class="font-normal text-[#5d7f4c] underline" data-testid="copy-selected-channel" aria-label="复制并放置选中通道" title="复制并立即在画布连续放置" @click="copySelectedChannel">复制并放置</button>
          <button class="font-normal text-bronze underline" aria-label="移除选中通道" @click="removeSelectedChannel">移除</button>
        </div>
      </div>
      <fieldset :disabled="props.readOnly" class="grid min-w-0 grid-cols-2 gap-1.5 mt-2">
        <label>宽度 mm<input :value="selectedChannel.widthMm" type="number" min="1" step="100" aria-label="通道属性宽度（毫米）" class="w-full border border-line px-1" @change="updateSelectedChannel({ widthMm: Math.max(1, Number(($event.target as HTMLInputElement).value) || selectedChannel!.widthMm) })"></label>
        <label>两侧净距 mm<input :value="selectedChannel.clearanceMm || 0" type="number" min="0" step="50" aria-label="通道属性净距（毫米）" class="w-full border border-line px-1" @change="updateSelectedChannel({ clearanceMm: Math.max(0, Number(($event.target as HTMLInputElement).value) || 0) })"></label>
        <label class="col-span-2">位置 mm（{{ selectedChannel.orientation === 'vertical' ? '距左' : '距上' }}）<input :value="Math.round(selectedChannel.offsetMm - (selectedChannel.orientation === 'vertical' ? designZoneBounds.minX : designZoneBounds.minY))" type="number" step="100" aria-label="通道属性位置（毫米）" class="w-full border border-line px-1" @change="updateSelectedChannel({ offsetMm: Number(($event.target as HTMLInputElement).value) + (selectedChannel!.orientation === 'vertical' ? designZoneBounds!.minX : designZoneBounds!.minY) })"></label>
        <label :title="'沿走向相对' + (selectedChannel.orientation === 'vertical' ? '上侧' : '左侧') + '，留空=贯通'">起点 mm（空=贯通）<input :value="selectedChannel.startMm === undefined ? '' : Math.round(selectedChannel.startMm - (selectedChannel.orientation === 'vertical' ? designZoneBounds.minY : designZoneBounds.minX))" type="number" step="100" aria-label="通道属性起点（毫米）" class="w-full border border-line px-1" @change="updateSelectedChannel({ startMm: ($event.target as HTMLInputElement).value === '' ? undefined : Number(($event.target as HTMLInputElement).value) + (selectedChannel!.orientation === 'vertical' ? designZoneBounds!.minY : designZoneBounds!.minX) })"></label>
        <label :title="'沿走向相对' + (selectedChannel.orientation === 'vertical' ? '上侧' : '左侧') + '，留空=贯通'">终点 mm（空=贯通）<input :value="selectedChannel.endMm === undefined ? '' : Math.round(selectedChannel.endMm - (selectedChannel.orientation === 'vertical' ? designZoneBounds.minY : designZoneBounds.minX))" type="number" step="100" aria-label="通道属性终点（毫米）" class="w-full border border-line px-1" @change="updateSelectedChannel({ endMm: ($event.target as HTMLInputElement).value === '' ? undefined : Number(($event.target as HTMLInputElement).value) + (selectedChannel!.orientation === 'vertical' ? designZoneBounds!.minY : designZoneBounds!.minX) })"></label>
        <label v-if="selectedChannel.orientation === 'vertical'" class="col-span-2"><input :checked="!!selectedChannel.fromSecondRow" type="checkbox" aria-label="通道属性首排不断开" @change="updateSelectedChannel({ fromSecondRow: ($event.target as HTMLInputElement).checked })"> 仅从二排起（首排桌列不断开）</label>
      </fieldset>
      <p v-if="selectedChannel.widthMm < CHANNEL_WIDTH_HINT_MM" data-testid="channel-editor-width-hint" class="mt-1 text-[10px] text-amber-600">宽度低于 {{ CHANNEL_WIDTH_HINT_MM }}mm 通行提示阈值（策略提示，非规范强制）</p>
      <p v-if="!props.readOnly" class="mt-1 text-[10px] text-muted">起点/终点沿走向相对{{ selectedChannel.orientation === 'vertical' ? '上侧' : '左侧' }} · Ctrl/Cmd+左键点条带复制并放置 · Delete 移除 · Esc 取消选中 · 两端紫色手柄调起止（拖到边界恢复贯通）</p>
    </div>
    <div
      ref="board"
      data-testid="office-scene-board"
      :data-view-rotation="viewRotation"
      class="absolute left-1/2 top-1/2"
      :style="{
        width: `${worldBounds.width}px`,
        height: `${worldBounds.height}px`,
        transformOrigin: 'center center',
      }"
    >
      <div class="absolute inset-0" :style="{ transform: `translate(${-worldBounds.minX}px, ${-worldBounds.minY}px)` }">
      <!-- 空间内部填充：位于户型底图下方，不遮挡底图 -->
      <svg v-if="canonicalPlan && showOutline" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="design-zone-fill">
        <polygon v-for="zone in visibleZones" :key="zone.id" :points="zone.polygon?.map(point => point.join(',')).join(' ')" fill="#E0E1E3FF" />
      </svg>
      <!-- Floor plan SVG -->
      <div
        v-if="mode !== 'design' || (showUnderlay && floorPlanImageUrl)"
        class="absolute pointer-events-none overflow-hidden"
        :style="{ ...alignedImageStyle, opacity: mode === 'design' ? underlayOpacity : store.blank ? 0.05 : 0.75 }"
        :data-testid="mode === 'design' ? 'design-underlay' : undefined"
      >
        <img
          v-if="floorPlanImageUrl"
          :src="floorPlanImageUrl"
          draggable="false"
          class="absolute inset-0 w-full h-full object-fill"
          alt="户型底图"
        >
        <svg
          v-else
          width="1090"
          height="640"
          viewBox="0 0 1090 640"
        >
          <rect width="1090" height="640" fill="#fffdf9" />
          <g fill="none" stroke="#47505a" stroke-width="7">
            <path d="M24 19 H1066 V621 H24 Z" />
            <path d="M735 19 V290 M24 402 H735 M504 402 V621 M735 290 H1066 M895 290 V621" />
          </g>
          <g fill="none" stroke="#767b7a" stroke-width="2">
            <path d="M42 20 V42 M150 20 V42 M320 20 V42 M495 20 V42 M690 20 V42 M850 20 V42 M1020 20 V42" />
            <path d="M735 75 h18 M735 150 h18 M735 225 h18 M895 350 h-18 M895 450 h-18" />
            <path d="M270 402 V380 M430 402 V380 M650 402 V380" />
          </g>
          <g stroke="#a4aeb0" stroke-width="3">
            <path d="M50 16 H185 M310 16 H460 M750 16 H865 M925 16 H1045" stroke="#78b7d4" />
            <path d="M24 150 V292 M1066 410 V540" stroke="#78b7d4" />
          </g>
          <text x="63" y="599" fill="#8f8b82" font-size="16">模拟办公图纸 · 非真实识别</text>
        </svg>

        <!-- 识别多边形叠加层 -->
        <svg
          v-if="!canonicalPlan && (floorPlanRooms.length > 0 || zones.some(z => z.polygon))"
          class="absolute inset-0 w-full h-full pointer-events-none"
          :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
        >
          <g v-for="room in floorPlanRooms" :key="`fp-${room.roomId}`">
            <polygon
              :points="polygonSvgPoints(normalizePolygon(room.polygon))"
              fill="rgba(76, 118, 182, 0.12)"
              stroke="#4c76b6"
              stroke-width="2"
            />
            <text
              v-if="room.labelPoint"
              :x="mmToSvg(room.labelPoint.x, room.labelPoint.y)?.x"
              :y="mmToSvg(room.labelPoint.x, room.labelPoint.y)?.y"
              fill="#33434b"
              font-size="14"
              font-weight="bold"
            >{{ room.label || '未命名空间' }}</text>
          </g>
          <g v-for="zone in zones.filter(z => z.polygon)" :key="`zone-poly-${zone.id}`">
            <polygon
              :points="zonePolygonPoints(zone)"
              fill="rgba(76, 118, 182, 0.08)"
              stroke="#306fcb"
              stroke-width="2"
              stroke-dasharray="6 4"
            />
          </g>
        </svg>
      </div>

      <svg v-if="canonicalPlan && showOutline" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible">
        <g v-for="zone in visibleZones" :key="zone.id">
          <polygon :points="zone.polygon?.map(point => point.join(',')).join(' ')" :data-id="zone.id"
            class="board-element pointer-events-auto cursor-pointer" fill="transparent" stroke="#749c86" :stroke-width="1.5 / store.zoom" @pointerdown.stop="onPointerDown" />
        </g>
      </svg>
      <svg v-if="canonicalPlan && showOriginal" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="original-recognition">
        <polygon v-for="zone in visibleZones.filter(zone => zone.sourcePolygon?.length)" :key="zone.id" :points="zone.sourcePolygon!.map(point => point.join(',')).join(' ')" fill="none" stroke="#8d8a80" :stroke-width="1.5 / store.zoom" stroke-dasharray="3 4" />
      </svg>

      <!-- Arrows -->
      <svg :width="worldBounds.width" :height="worldBounds.height" :viewBox="`0 0 ${worldBounds.width} ${worldBounds.height}`" class="absolute inset-0 pointer-events-none">
        <defs>
          <marker id="arrowHead" markerWidth="12" markerHeight="12" refX="8" refY="4" orient="auto">
            <path d="M0 0 L8 4 L0 8" stroke="#b36a43" fill="none" stroke-width="2" />
          </marker>
        </defs>
        <line
          v-for="a in arrows"
          :key="a.id"
          :x1="a.x"
          :y1="a.y"
          :x2="(a as any).x2"
          :y2="(a as any).y2"
          stroke="#b36a43"
          stroke-width="4"
          stroke-linecap="round"
          marker-end="url(#arrowHead)"
        />
      </svg>

      <!-- Objects -->
      <div class="absolute inset-0 pointer-events-none">
        <template v-for="o in visibleObjects" :key="o.id">
          <!-- Zone -->
          <div
            v-if="o.kind === 'zone' && !canonicalPlan"
            :data-id="o.id"
            class="board-element pointer-events-auto flex items-center justify-center text-center p-1.5 cursor-move select-none overflow-hidden transition-opacity"
            :class="[
              selectedId === o.id ? 'border-[3px] border-dashed border-[#306fcb] shadow-[0_0_0_4px_rgba(76,118,182,0.13)]' : 'hover:saturate-110 border-2 border-transparent',
            ]"
            :style="zoneStyle(o as any)"
            @pointerdown.stop="onPointerDown"
          >
            <div>
              <div class="text-xl font-bold text-[#33434b] whitespace-nowrap">{{ (o as any).name }}</div>
              <div class="mt-1 text-[15px] text-[#56636e]">{{ (o as any).seats ? '约 ' + (o as any).seats + ' 个位置' : '功能区域' }}</div>
            </div>
          </div>

          <!-- Reference -->
          <div
            v-else-if="o.kind === 'reference'"
            :data-id="o.id"
            class="board-element pointer-events-auto w-[188px] h-[168px] shadow-xl bg-white border-[8px] border-white cursor-move transition-opacity"
            style="transform: rotate(3deg);"
            :class="[
              selectedId === o.id ? 'outline outline-4 outline-accent' : '',
            ]"
            :style="objectStyle(o)"
            @pointerdown.stop="onPointerDown"
          >
            <div class="h-[119px] overflow-hidden bg-gradient-to-br from-[#ddd0be] to-[#faf5ed] relative">
              <img v-if="(o as any).image" :src="sameOriginAssetUrl((o as any).image)" class="w-full h-full object-cover">
              <div v-else class="absolute inset-0 grid place-items-center text-[#927f6d] text-sm">▤<br>办公风格参考</div>
            </div>
            <div class="text-[13px] text-center text-[#6b6056] pt-1 truncate">{{ (o as any).caption || '办公参考图' }}</div>
          </div>
        </template>

        <div v-if="constraintCreateArea" class="absolute pointer-events-none" :data-testid="isWindowArea(constraintCreateArea) ? 'window-line-draft' : isDoorOpeningArea(constraintCreateArea) ? 'door-opening-draft' : 'door-clearance-draft'" :style="{ left: constraintCreateArea.x + 'px', top: constraintCreateArea.y + 'px', width: constraintCreateArea.w + 'px', height: constraintCreateArea.h + 'px' }">
          <svg :viewBox="`0 0 ${constraintCreateArea.w} ${constraintCreateArea.h}`" width="100%" height="100%" style="overflow: visible">
            <line v-if="isLineConstraintArea(constraintCreateArea)" :x1="windowAreaLine(constraintCreateArea)[0][0] - constraintCreateArea.x" :y1="windowAreaLine(constraintCreateArea)[0][1] - constraintCreateArea.y" :x2="windowAreaLine(constraintCreateArea)[1][0] - constraintCreateArea.x" :y2="windowAreaLine(constraintCreateArea)[1][1] - constraintCreateArea.y" :stroke="constraintColor(constraintCreateArea)" :stroke-width="3 / store.zoom" />
            <polygon v-else :points="obstaclePoints(constraintCreateArea)" fill="#2586a022" stroke="#2586a0" :stroke-width="2 / store.zoom" stroke-dasharray="6 3" />
          </svg>
        </div>
        <div v-if="mode === 'design' && displayedDesignObstacles.length" class="absolute inset-0 pointer-events-none" data-testid="design-obstacles">
          <div
            v-for="area in displayedDesignObstacles"
            :key="area.id"
            :data-obstacle-id="area.id"
            :data-testid="isEditableConstraint(area) ? 'design-constraint' : undefined"
            :class="measureLinkActive ? 'pointer-events-auto cursor-crosshair' : isEditableConstraint(area) ? (isDoorOpeningArea(area) ? 'pointer-events-auto cursor-pointer' : 'pointer-events-auto cursor-move') : ''"
            :style="{ position: 'absolute', left: area.x + 'px', top: area.y + 'px', width: area.w + 'px', height: area.h + 'px' }"
            @pointerdown.stop="onConstraintPointerDown(area, 'move', $event)"
          >
            <svg :viewBox="`0 0 ${area.w} ${area.h}`" width="100%" height="100%" style="overflow: visible">
              <template v-if="isLineConstraintArea(area)">
                <line :x1="windowAreaLine(area)[0][0] - area.x" :y1="windowAreaLine(area)[0][1] - area.y" :x2="windowAreaLine(area)[1][0] - area.x" :y2="windowAreaLine(area)[1][1] - area.y" stroke="transparent" :stroke-width="14 / store.zoom" style="pointer-events: stroke" />
                <line :data-testid="isWindowArea(area) ? 'window-line' : 'door-opening-line'" :x1="windowAreaLine(area)[0][0] - area.x" :y1="windowAreaLine(area)[0][1] - area.y" :x2="windowAreaLine(area)[1][0] - area.x" :y2="windowAreaLine(area)[1][1] - area.y" :stroke="measurementHighlighted('obstacle', area.id) ? '#16a34a' : constraintColor(area)" :stroke-width="(selectedConstraintId === area.id || measurementHighlighted('obstacle', area.id) ? 4 : 3) / store.zoom" style="pointer-events: none" />
                <text :data-testid="isWindowArea(area) ? 'window-label' : 'door-opening-label'" :x="(windowAreaLine(area)[0][0] + windowAreaLine(area)[1][0]) / 2 - area.x" :y="(windowAreaLine(area)[0][1] + windowAreaLine(area)[1][1]) / 2 - area.y - 6 / store.zoom" :font-size="11 / store.zoom" :fill="constraintColor(area)" font-weight="600" text-anchor="middle" style="pointer-events: none">{{ area.label }}</text>
                <title>{{ area.label }} · {{ Math.round(windowAreaLength(area)) }} mm</title>
              </template>
              <polygon v-else :points="obstaclePoints(area)" :fill="constraintColor(area) + '22'" :stroke="measurementHighlighted('obstacle', area.id) ? '#16a34a' : constraintColor(area)" :stroke-width="(selectedConstraintId === area.id || measurementHighlighted('obstacle', area.id) ? 3 : 2) / store.zoom" :stroke-dasharray="measurementHighlighted('obstacle', area.id) ? undefined : '6 3'" />
              <template v-if="isDoubleDoorArea(area) && doubleDoorGlyph(area)">
                <line data-testid="double-door-leaf-left" :x1="doubleDoorGlyph(area)!.leafL.x1" :y1="doubleDoorGlyph(area)!.leafL.y1" :x2="doubleDoorGlyph(area)!.leafL.x2" :y2="doubleDoorGlyph(area)!.leafL.y2" :stroke="constraintColor(area)" :stroke-width="2.5 / store.zoom" style="pointer-events: none" />
                <line data-testid="double-door-leaf-right" :x1="doubleDoorGlyph(area)!.leafR.x1" :y1="doubleDoorGlyph(area)!.leafR.y1" :x2="doubleDoorGlyph(area)!.leafR.x2" :y2="doubleDoorGlyph(area)!.leafR.y2" :stroke="constraintColor(area)" :stroke-width="2.5 / store.zoom" style="pointer-events: none" />
              </template>
              <template v-if="isSlidingDoorArea(area) && slidingDoorGlyph(area)">
                <line :x1="slidingDoorGlyph(area)!.track.x1" :y1="slidingDoorGlyph(area)!.track.y1" :x2="slidingDoorGlyph(area)!.track.x2" :y2="slidingDoorGlyph(area)!.track.y2" :stroke="constraintColor(area)" :stroke-width="1.5 / store.zoom" style="pointer-events: none" />
                <line data-testid="sliding-door-leaf-a" :x1="slidingDoorGlyph(area)!.leafA.x1" :y1="slidingDoorGlyph(area)!.leafA.y1" :x2="slidingDoorGlyph(area)!.leafA.x2" :y2="slidingDoorGlyph(area)!.leafA.y2" :stroke="constraintColor(area)" :stroke-width="3.2 / store.zoom" style="pointer-events: none" />
                <line data-testid="sliding-door-leaf-b" :x1="slidingDoorGlyph(area)!.leafB.x1" :y1="slidingDoorGlyph(area)!.leafB.y1" :x2="slidingDoorGlyph(area)!.leafB.x2" :y2="slidingDoorGlyph(area)!.leafB.y2" :stroke="constraintColor(area)" :stroke-width="3.2 / store.zoom" style="pointer-events: none" />
              </template>
              <text v-if="!isLineConstraintArea(area)" :x="obstacleLabelCenter(area).x" :y="obstacleLabelCenter(area).y" text-anchor="middle" dominant-baseline="central" :fill="constraintColor(area)" :font-size="11 / store.zoom" font-weight="600" style="pointer-events: none">{{ area.label }}</text>
              <template v-if="selectedConstraintId === area.id && isEditableConstraint(area)">
                <rect
                  v-for="handle in constraintHandles(area)"
                  :key="handle.handle"
                  :data-testid="'constraint-handle-' + handle.handle"
                  :x="handle.point[0] - area.x - 5 / store.zoom"
                  :y="handle.point[1] - area.y - 5 / store.zoom"
                  :width="10 / store.zoom"
                  :height="10 / store.zoom"
                  fill="#fff"
                  stroke="#b44f45"
                  :stroke-width="2 / store.zoom"
                  class="pointer-events-auto cursor-nwse-resize"
                  @pointerdown.stop="onConstraintPointerDown(area, handle.handle, $event)"
                />
              </template>
            </svg>
          </div>
        </div>

        <!-- GEOM-016 泡泡图：独立填充/边框；选中临时实线，不改写保存线型。 -->
        <svg v-if="mode === 'design' && designZone && displayedRegions.some(region => region.visible)" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="layout-regions">
          <g v-for="region in displayedRegions.filter(region => region.visible)" :key="region.regionId">
            <polygon
              :points="regionCanvasRing(region).map(pt => pt.join(',')).join(' ')"
              :data-region-id="region.regionId"
              :data-shape="region.shape || 'polygon'"
              :data-border-style="layoutRegionBorderStyle(region)"
              :data-border-width="layoutRegionBorderWidth(region)"
              :data-rendered-border-style="selectedRegionId === region.regionId ? 'solid' : layoutRegionBorderStyle(region)"
              :fill="layoutRegionColor(region)"
              :fill-opacity="layoutRegionFillOpacity(region)"
              :stroke="measurementHighlighted('region', region.regionId) ? '#16a34a' : region.enabled ? layoutRegionBorderColor(region) : '#9aa39a'"
              :stroke-opacity="measurementHighlighted('region', region.regionId) ? 1 : layoutRegionBorderOpacity(region)"
              :stroke-width="(selectedRegionId === region.regionId ? Math.max(3, layoutRegionBorderWidth(region) + 1) : measurementHighlighted('region', region.regionId) ? Math.max(3, layoutRegionBorderWidth(region)) : layoutRegionBorderWidth(region)) / store.zoom"
              :stroke-dasharray="selectedRegionId !== region.regionId && !measurementHighlighted('region', region.regionId) && layoutRegionBorderStyle(region) === 'dashed' ? `${layoutRegionBorderWidth(region) * 3 / store.zoom} ${layoutRegionBorderWidth(region) * 2 / store.zoom}` : undefined"
              :class="sketchActive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-auto cursor-move'"
              pointer-events="all"
              @pointerdown="onRegionPointerDown(region, $event)"
            />
            <template v-if="!regionEditBlocked && selectedRegionId === region.regionId && regionHasStandardControls(region)">
              <line
                v-for="edge in regionControlEdges(region)"
                :key="'edge-' + edge.index"
                :data-testid="'region-edge-' + edge.index"
                :x1="edge.a[0]"
                :y1="edge.a[1]"
                :x2="edge.b[0]"
                :y2="edge.b[1]"
                stroke="transparent"
                :stroke-width="Math.max(12, layoutRegionBorderWidth(region) + 8) / store.zoom"
                :style="{ cursor: regionEdgeCursor(region, edge.index), pointerEvents: 'stroke' }"
                class="pointer-events-auto"
                @pointerdown.stop="onRegionEdgePointerDown(region, edge.index, $event)"
              ><title>{{ regionEdgeHint(region) }}</title></line>
            </template>
            <template v-if="!regionEditBlocked && selectedRegionId === region.regionId">
              <circle
                v-for="(pt, index) in regionControlCanvasRing(region)"
                :key="'vertex-' + index"
                :data-testid="'region-vertex-' + index"
                :cx="pt[0]"
                :cy="pt[1]"
                :r="5 / store.zoom"
                fill="#fff"
                stroke="#589153"
                :stroke-width="2 / store.zoom"
                :style="{ cursor: regionVertexCursor(region, index) }"
                class="pointer-events-auto"
                @pointerdown.stop="onRegionVertexPointerDown(region, index, $event)"
              ><title>{{ regionVertexHint(region) }}</title></circle>
            </template>
          </g>
        </svg>

        <!-- GEOM-018 设施/点位图层：点型标记、线型踢脚线、占用型占地 + 人工净空（点线外扩） -->
        <svg v-if="mode === 'design' && designZone && displayedFacilities.some(facility => facility.visible)" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="spatial-facilities">
          <g v-for="facility in displayedFacilities.filter(facility => facility.visible)" :key="facility.facilityId">
            <template v-if="facility.shape === 'polygon' && facilityRing(facility)">
              <polygon v-if="facilityClearance(facility) && isFireFacilityRangeVisible(facility)" :points="facilityClearance(facility)!.map(pt => pt.join(',')).join(' ')" :data-fire-clearance-state="facility.kind === 'FIRE_FACILITY' ? fireClearanceState(facility) : undefined" fill="#e5534b" :fill-opacity="facility.kind === 'FIRE_FACILITY' && fireClearanceState(facility) === 'confirmed' ? 0.14 : 0.08" :stroke="FACILITY_COLORS[facility.kind]" :stroke-width="1.5 / store.zoom" :stroke-dasharray="`${4 / store.zoom} ${4 / store.zoom}`" class="pointer-events-none" />
              <polygon
                :points="facilityRing(facility)!.map(pt => pt.join(',')).join(' ')"
                :data-facility-id="facility.facilityId"
                :fill="facility.kind === 'FIRE_FACILITY' ? '#e5534b' : isOutletKind(facility.kind) ? FACILITY_COLORS[facility.kind] : FACILITY_COLORS[facility.kind] + '22'"
                :fill-opacity="facility.kind === 'FIRE_FACILITY' ? 0.9 : 1"
                :stroke="measurementHighlighted('facility', facility.facilityId) ? '#16a34a' : facility.kind === 'FIRE_FACILITY' || isOutletKind(facility.kind) ? (selectedFacilityId === facility.facilityId ? '#1f2937' : '#fff') : FACILITY_COLORS[facility.kind]"
                :stroke-width="(selectedFacilityId === facility.facilityId || measurementHighlighted('facility', facility.facilityId) ? 3 : 1.5) / store.zoom"
                :stroke-linejoin="facility.kind === 'FIRE_FACILITY' ? 'round' : undefined"
                :stroke-dasharray="facility.kind === 'FIRE_FACILITY' || isOutletKind(facility.kind) ? undefined : `${6 / store.zoom} ${3 / store.zoom}`"
                class="pointer-events-auto cursor-move"
                @pointerenter="facility.kind === 'FIRE_FACILITY' && (hoveredFireFacilityId = facility.facilityId)"
                @pointerleave="facility.kind === 'FIRE_FACILITY' && hoveredFireFacilityId === facility.facilityId && (hoveredFireFacilityId = null)"
                @pointerdown.stop="onFacilityPointerDown(facility, $event)"
              />
              <FacilityGlyph
                v-if="facilityIconBox(facility)"
                :kind="facility.kind"
                :sub-kind="facility.subKind"
                :x="facilityIconBox(facility)!.x"
                :y="facilityIconBox(facility)!.y"
                :size="facilityIconBox(facility)!.size"
                :color="facilityIconBox(facility)!.color"
                :transform="viewRotation ? `rotate(${-viewRotation} ${facilityIconBox(facility)!.cx} ${facilityIconBox(facility)!.cy})` : undefined"
              />
            </template>
            <template v-else-if="facility.shape === 'polyline'">
              <polyline :points="facilityPoints(facility).map(pt => pt.join(',')).join(' ')" fill="none" stroke="transparent" :stroke-width="14 / store.zoom" class="pointer-events-auto cursor-move" :data-facility-id="facility.facilityId" @pointerdown.stop="onFacilityPointerDown(facility, $event)" />
              <polyline :points="facilityPoints(facility).map(pt => pt.join(',')).join(' ')" fill="none" :stroke="measurementHighlighted('facility', facility.facilityId) ? '#16a34a' : FACILITY_COLORS[facility.kind]" :stroke-width="(selectedFacilityId === facility.facilityId || measurementHighlighted('facility', facility.facilityId) ? 8 : 5) / store.zoom" stroke-linecap="round" class="pointer-events-none" />
            </template>
            <template v-else-if="facilityRing(facility)">
              <polygon
                :points="facilityRing(facility)!.map(pt => pt.join(',')).join(' ')"
                :data-facility-id="facility.facilityId"
                :fill="FACILITY_COLORS[facility.kind]"
                :stroke="measurementHighlighted('facility', facility.facilityId) ? '#16a34a' : selectedFacilityId === facility.facilityId ? '#1f2937' : '#fff'"
                :stroke-width="(measurementHighlighted('facility', facility.facilityId) ? 3 : 1.5) / store.zoom"
                class="pointer-events-auto cursor-move"
                @pointerdown.stop="onFacilityPointerDown(facility, $event)"
              />
              <FacilityGlyph
                v-if="facilityIconBox(facility)"
                :kind="facility.kind"
                :sub-kind="facility.subKind"
                :x="facilityIconBox(facility)!.x"
                :y="facilityIconBox(facility)!.y"
                :size="facilityIconBox(facility)!.size"
                :color="facilityIconBox(facility)!.color"
                :transform="viewRotation ? `rotate(${-viewRotation} ${facilityIconBox(facility)!.cx} ${facilityIconBox(facility)!.cy})` : undefined"
              />
            </template>
            <template v-if="selectedFacilityId === facility.facilityId && facility.kind === 'FIRE_FACILITY' && facilityClearance(facility) && !props.readOnly">
              <circle
                v-for="(pt, index) in facilityClearance(facility)!"
                :key="'fcv-' + index"
                :data-testid="'facility-clearance-vertex-' + index"
                :cx="pt[0]"
                :cy="pt[1]"
                :r="5 / store.zoom"
                fill="#fff"
                stroke="#e5534b"
                :stroke-width="2 / store.zoom"
                class="pointer-events-auto cursor-nwse-resize"
                @pointerdown.stop="onFacilityClearancePointerDown(facility, index, $event)"
              />
              <text
                :x="(facilityClearance(facility)![0]![0] + facilityClearance(facility)![1]![0]) / 2"
                :y="Math.min(...facilityClearance(facility)!.map(p => p[1])) - 6 / store.zoom"
                text-anchor="middle"
                fill="#b91c1c"
                :font-size="10 / store.zoom"
                font-weight="600"
                class="pointer-events-none"
              >{{ facilityClearanceLabel(facility) }}</text>
            </template>
            <template v-if="selectedFacilityId === facility.facilityId && facility.shape !== 'point' && facility.kind !== 'FIRE_FACILITY'">
              <circle
                v-for="(pt, index) in facilityPoints(facility)"
                :key="'fv-' + index"
                :data-testid="'facility-vertex-' + index"
                :cx="pt[0]"
                :cy="pt[1]"
                :r="5 / store.zoom"
                fill="#fff"
                :stroke="FACILITY_COLORS[facility.kind]"
                :stroke-width="2 / store.zoom"
                class="pointer-events-auto cursor-nwse-resize"
                @pointerdown.stop="onFacilityVertexPointerDown(facility, index, $event)"
              />
            </template>
          </g>
        </svg>
        <svg v-if="mode === 'design' && designZone && activeOutletWallGuides.length" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="outlet-wall-guides">
          <template v-for="(guide, gIdx) in activeOutletWallGuides" :key="'owg-' + gIdx">
            <line :x1="guide.x1" :y1="guide.y1" :x2="guide.x2" :y2="guide.y2" stroke="#2563eb" :stroke-width="1.4 / store.zoom" :stroke-dasharray="`${4 / store.zoom} ${3 / store.zoom}`" />
            <text
              :x="(guide.x1 + guide.x2) / 2"
              :y="(guide.y1 + guide.y2) / 2 - 4 / store.zoom"
              :transform="viewRotation ? `rotate(${-viewRotation} ${(guide.x1 + guide.x2) / 2} ${(guide.y1 + guide.y2) / 2 - 4 / store.zoom})` : undefined"
              text-anchor="middle"
              fill="#1d4ed8"
              :font-size="10 / store.zoom"
              font-weight="600"
            >{{ guide.distanceMm }} mm</text>
          </template>
        </svg>

        <div v-if="mode === 'design' && designChannels.length" class="absolute inset-0 pointer-events-none" data-testid="layout-channels">
          <div
            v-for="entry in designChannels"
            :key="entry.key"
            :data-channel-id="entry.channel.id"
            class="pointer-events-auto absolute select-none"
            :class="channelCursor(entry.channel)"
            :title="`通道 ${entry.channel.widthMm} mm${entry.channel.clearanceMm ? ` + 两侧净距 ${entry.channel.clearanceMm} mm` : ''}${entry.channel.fromSecondRow && entry.channel.orientation === 'vertical' ? ' · 仅从二排起' : ''}${props.readOnly ? '' : ` · 拖动调整位置${Number.isFinite(entry.channel.startMm) || Number.isFinite(entry.channel.endMm) ? '（含沿走向平移）' : ''}，选中后拖两侧手柄改宽度、拖两端手柄改起止 · Ctrl/Cmd+左键复制并放置`}`"
            :style="channelStyle(entry)"
            @pointerdown.stop="onChannelPointerDown(entry.channel, $event)"
          >
            <!-- 选中后显示宽度拖柄（恒定屏幕尺寸，挂在最大分段上） -->
            <template v-if="!props.readOnly && entry.primary && channelEditorActive && selectedChannelId === entry.channel.id">
              <div
                v-for="edge in (['min', 'max'] as const)"
                :key="edge"
                :data-testid="`channel-width-handle-${edge}`"
                :class="entry.channel.orientation === 'vertical' ? 'cursor-ew-resize' : 'cursor-ns-resize'"
                class="absolute"
                :style="entry.channel.orientation === 'vertical'
                  ? { [edge === 'min' ? 'left' : 'right']: '0', top: '0', bottom: '0', width: 10 / store.zoom + 'px', transform: `translateX(${edge === 'min' ? -50 : 50}%)` }
                  : { [edge === 'min' ? 'top' : 'bottom']: '0', left: '0', right: '0', height: 10 / store.zoom + 'px', transform: `translateY(${edge === 'min' ? -50 : 50}%)` }"
                @pointerdown.stop="onChannelEdgePointerDown(entry.channel, edge, $event)"
              >
                <div
                  class="absolute rounded-full bg-accent"
                  :style="entry.channel.orientation === 'vertical'
                    ? { left: '50%', top: '50%', width: 4 / store.zoom + 'px', height: 36 / store.zoom + 'px', transform: 'translate(-50%, -50%)' }
                    : { top: '50%', left: '50%', height: 4 / store.zoom + 'px', width: 36 / store.zoom + 'px', transform: 'translate(-50%, -50%)' }"
                ></div>
              </div>
              <!-- 走向端点手柄（LAYOUT-040）：拖 min/max 端改起点/终点，拖回边界恢复贯通；紫色与宽度手柄区分 -->
              <div
                v-for="edge in (['min', 'max'] as const)"
                :key="'travel-' + edge"
                :data-testid="`channel-travel-handle-${edge}`"
                :class="entry.channel.orientation === 'vertical' ? 'cursor-ns-resize' : 'cursor-ew-resize'"
                class="absolute"
                :style="entry.channel.orientation === 'vertical'
                  ? { [edge === 'min' ? 'top' : 'bottom']: '0', left: '0', right: '0', height: 10 / store.zoom + 'px', transform: `translateY(${edge === 'min' ? -50 : 50}%)` }
                  : { [edge === 'min' ? 'left' : 'right']: '0', top: '0', bottom: '0', width: 10 / store.zoom + 'px', transform: `translateX(${edge === 'min' ? -50 : 50}%)` }"
                :title="`拖动向${edge === 'min' ? '起' : '终'}点，拖到边界恢复贯通`"
                @pointerdown.stop="onChannelTravelPointerDown(entry.channel, edge, $event)"
              >
                <div
                  class="absolute rounded-full bg-[#7a5af5]"
                  :style="entry.channel.orientation === 'vertical'
                    ? { left: '50%', top: '50%', height: 4 / store.zoom + 'px', width: 24 / store.zoom + 'px', transform: 'translate(-50%, -50%)' }
                    : { left: '50%', top: '50%', width: 4 / store.zoom + 'px', height: 24 / store.zoom + 'px', transform: 'translate(-50%, -50%)' }"
                ></div>
              </div>
            </template>
          </div>
        </div>
        <div v-if="obstaclePlacing && obstaclePlacementArea" class="absolute pointer-events-none" data-testid="obstacle-placement-preview" :style="{ left: obstaclePlacementArea.x + 'px', top: obstaclePlacementArea.y + 'px', width: obstaclePlacementArea.w + 'px', height: obstaclePlacementArea.h + 'px' }">
          <svg :viewBox="`0 0 ${obstaclePlacementArea.w} ${obstaclePlacementArea.h}`" width="100%" height="100%" style="overflow: visible">
            <polygon :points="obstaclePoints(obstaclePlacementArea)" :fill="obstaclePlacementProblem ? '#c45c4c33' : '#b44f4522'" :stroke="obstaclePlacementProblem ? '#c45c4c' : '#b44f45'" :stroke-width="2 / store.zoom" stroke-dasharray="6 3" />
          </svg>
        </div>
        <div v-if="channelPlacing && channelPlacementPreview && channelPlacementEntries.length" class="absolute inset-0 pointer-events-none" data-testid="channel-placement-preview">
          <div
            v-for="entry in channelPlacementEntries"
            :key="entry.key"
            class="absolute select-none opacity-80"
            :style="channelPlacementStyle(entry)"
          ></div>
        </div>

        <!-- 阵列预览：与提交共用同一纯函数偏移公式，预览与提交结果一致。 -->
        <div v-if="arrayPreviewItems.length" class="pointer-events-none absolute inset-0" data-testid="array-preview-layer">
          <div v-for="item in arrayPreviewItems" :key="'array-preview-' + item.id" class="absolute border-2 border-dashed border-accent bg-accent/10" :style="furnitureStyle(item)" data-testid="array-preview" :data-array-preview-id="item.id" />
        </div>

        <!-- Furniture -->
        <div
          v-for="f in displayedFurniture"
          :key="f.id"
          :data-id="f.id"
          :data-locked="f.locked ? 'true' : undefined"
          :data-product-match="productMatchState(f.id) || undefined"
          :data-overlap="overlappingIds.has(f.id) || undefined"
          :data-overlap-focused="focusedOverlapIds.has(f.id) || undefined"
          class="board-element pointer-events-auto absolute select-none"
          :title="`${f.label || furnitureProduct(f)?.name || '家具'} · ${Math.round(f.w)} × ${Math.round(f.h)} mm${f.locked ? ' · 已锁定' : ''}${productMatchState(f.id) === 'unavailable' ? ' · ' + productMatchById.get(f.id)?.reason : ''}`"
          :class="[
            productMatchActive ? 'cursor-pointer' : f.locked ? 'cursor-pointer' : 'cursor-move',
            (selectedFurnitureIds.includes(f.id) && !productMatchActive) || measurementHighlighted('furniture', f.id) ? 'z-10' : '',
            productMatchState(f.id) === 'match' || productMatchState(f.id) === 'selected' ? 'ring-[3px] ring-[#36836b] bg-[#eef7f2]/40 z-10' : '',
            productMatchState(f.id) === 'unavailable' ? 'ring-[3px] ring-[#9a642c] bg-[#fbf5ec]/50 z-10' : '',
            productMatchActive ? productMatchState(f.id) === 'muted' ? 'opacity-30' : 'opacity-100' : mode === 'overview' ? 'opacity-50' : 'opacity-100',
          ]"
          :style="{ ...furnitureStyle(dragFurnitureItem(f)), outline: overlapOutline(f.id) || (drag?.mode === 'furniture' && drag.ids?.includes(f.id) && moveProblem ? `${2 / store.zoom}px dashed #c45c4c` : undefined) }"
          @pointerdown.stop="onPointerDown"
          @contextmenu.prevent="onFurnitureContextMenu(f, $event)"
        >
          <OfficeCanvasFurniturePreview v-if="officeFurnitureTemplateId(f, furnitureProduct(f))"
            :template-id="officeFurnitureTemplateId(f, furnitureProduct(f))!" :width-mm="f.w" :depth-mm="f.h"
            :wing-width-mm="f.wingWidthMm" :show-seat="officeFurnitureShowsSeat(f)"
            :selected="selectedFurnitureIds.includes(f.id) || measurementHighlighted('furniture', f.id)" :product-selected="hasSelectedProduct(f)" :highlight-color="measurementHighlighted('furniture', f.id) ? '#16a34a' : undefined" :stroke-scale="1 / store.zoom" />
          <div v-else class="h-full w-full border flex items-center justify-center text-[10px]"
            :class="[hasSelectedProduct(f) ? 'bg-accent-tint' : 'bg-white/90', measurementHighlighted('furniture', f.id) ? 'border-green-600' : selectedFurnitureIds.includes(f.id) && !productMatchActive ? 'border-[#306fcb]' : 'border-[#78736d]']">{{ f.label || furnitureProduct(f)?.name || '家具' }}</div>
        </div>
      </div>

      <div v-if="mode === 'design' && activePreview" class="absolute inset-0 pointer-events-none" data-testid="layout-plan-preview">
        <template v-for="item in activePreview.furniture" :key="'activity-' + item.id">
          <div v-if="chairActivityRect(previewDragItem(item), activePreview.seatClearanceMm)" :style="{ position: 'absolute', left: chairActivityRect(previewDragItem(item), activePreview.seatClearanceMm)?.x + 'px', top: chairActivityRect(previewDragItem(item), activePreview.seatClearanceMm)?.y + 'px', width: chairActivityRect(previewDragItem(item), activePreview.seatClearanceMm)?.w + 'px', height: chairActivityRect(previewDragItem(item), activePreview.seatClearanceMm)?.h + 'px', border: `${1 / store.zoom}px dotted var(--color-accent)`, opacity: 0.35 }" />
        </template>
        <div v-for="item in activePreview.furniture" :key="item.id" :data-preview-id="item.id"
          :data-preview-selected="selectedPreviewIds.includes(item.id) || undefined"
          :data-overlap="overlappingIds.has(item.id) || undefined" :data-overlap-focused="focusedOverlapIds.has(item.id) || undefined" class="absolute"
          :class="[measurementHighlighted('furniture', item.id) ? 'opacity-100' : selectedPreviewIds.includes(item.id) ? 'opacity-85' : 'opacity-50', tool === 'select' ? 'pointer-events-auto cursor-move' : 'pointer-events-none']"
          :style="{ ...furnitureStyle(previewDragItem(item)), outline: measurementHighlighted('furniture', item.id) ? undefined : overlapOutline(item.id) || `${(selectedPreviewIds.includes(item.id) ? 2 : 1.5) / store.zoom}px ${selectedPreviewIds.includes(item.id) ? 'solid' : 'dashed'} ${drag?.mode === 'preview-furniture' && (drag.ids?.includes(item.id) || drag.id === item.id) && moveProblem ? '#c45c4c' : 'var(--color-accent)'}` }"
          @pointerdown.stop="onPreviewPointerDown(item, $event)">
          <OfficeCanvasFurniturePreview :template-id="officeFurnitureTemplateId(item)!" :width-mm="item.w" :depth-mm="item.h" :wing-width-mm="item.wingWidthMm" :selected="measurementHighlighted('furniture', item.id)" :highlight-color="measurementHighlighted('furniture', item.id) ? '#16a34a' : undefined" :stroke-scale="1 / store.zoom" :show-seat="officeFurnitureShowsSeat(item)" />
        </div>
      </div>

      <div v-if="visibleReference" class="absolute inset-0 pointer-events-none" data-testid="reference-canvas-layer" :data-reference-readonly="referenceReadonly ? 'true' : undefined">
        <div v-if="activeReference" class="absolute inset-0 pointer-events-auto" :class="activeReference.placement ? 'cursor-crosshair' : tool === 'pan' ? 'cursor-grab' : 'cursor-default'" @pointerdown.stop="onPointerDown" />
        <button v-for="{ item, index, mark } in referenceFurnitureItems" :key="item.id" type="button"
          :data-reference-index="index" :data-reference-confidence="mark.confidence" :aria-label="item.label"
          :data-reference-overlap="referenceOverlappingIds.has(item.id) || undefined"
          :data-reference-outside="referenceOutsideIds.has(item.id) || undefined"
          :aria-pressed="activeReference?.selected === index"
          class="pointer-events-auto border-0 p-0" :class="[activeReference?.selected === index ? 'bg-green-100/70' : mark.confidence === 'low' ? 'bg-amber-100/70 opacity-80' : 'bg-transparent', referenceReadonly ? 'cursor-crosshair' : 'cursor-move']"
          :style="{ ...furnitureStyle(dragFurnitureItem(item)), outline: referenceOutline(item.id) }" @pointerdown.stop="onReferencePointerDown(index, $event)"
          @contextmenu.prevent.stop="!referenceReadonly && onReferenceContextMenu(index, $event)"
          @click="activeReference && $event.detail === 0 && !activeReference.placement && (activeReference.selected = index)">
          <OfficeCanvasFurniturePreview :template-id="item.furnitureTemplateId!" :width-mm="item.w" :depth-mm="item.h" :stroke-scale="1 / store.zoom" :show-seat="false" :selected="activeReference?.selected === index || measurementHighlighted('furniture', item.id)" :highlight-color="measurementHighlighted('furniture', item.id) ? '#16a34a' : undefined" />
        </button>
      </div>

      <!-- 测距墙边高亮：点中的墙边贴合墙线画绿色描边 -->
      <svg v-if="mode === 'design' && designZone && measuredWallEdges.length" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="measure-wall-highlight">
        <line v-for="edge in measuredWallEdges" :key="edge.id" :x1="edge.a[0]" :y1="edge.a[1]" :x2="edge.b[0]" :y2="edge.b[1]" stroke="#16a34a" :stroke-width="4 / store.zoom" stroke-linecap="round" />
      </svg>
      <OfficeCanvasMeasureLinks v-if="mode === 'design' && designZone && (measuredPair.length || linkPending)"
        :zone="designZone" :furniture="measurementFurniture" :facilities="displayedFacilities" :obstacles="displayedDesignObstacles"
        :regions="displayedRegions" :channels="measureChannels" :links="measuredPair" :pending="linkPending" :hover="measureHover" :removable="false"
        :zoom="store.zoom" :view-rotation="viewRotation" :world="worldBounds" />

      <div v-if="visiblePlacement" :data-testid="referencePlacement ? 'reference-placement-preview' : 'furniture-placement-preview'" class="absolute pointer-events-none opacity-60"
        :data-valid="!visiblePlacementInvalid" :style="{ ...furnitureStyle(visiblePlacement), outline: referencePlacement && !visiblePlacementInvalid ? undefined : `${2 / store.zoom}px dashed ${visiblePlacementInvalid ? '#c45c4c' : 'var(--color-accent)'}` }">
        <OfficeCanvasFurniturePreview :template-id="officeFurnitureTemplateId(visiblePlacement)!" :width-mm="visiblePlacement.w" :depth-mm="visiblePlacement.h" :stroke-scale="1 / store.zoom" :show-seat="referencePlacement ? false : undefined" />
      </div>
      <template v-if="mode === 'design'">
        <div v-if="activeSnapGuides.x !== null" data-testid="snap-guide-x" class="absolute pointer-events-none" :style="{ left: activeSnapGuides.x + 'px', top: worldBounds.minY + 'px', height: (worldBounds.maxY - worldBounds.minY) + 'px', width: '0px', borderLeft: `${1.5 / store.zoom}px dashed var(--color-accent)`, opacity: 0.7 }" />
        <div v-if="activeSnapGuides.y !== null" data-testid="snap-guide-y" class="absolute pointer-events-none" :style="{ top: activeSnapGuides.y + 'px', left: worldBounds.minX + 'px', width: (worldBounds.maxX - worldBounds.minX) + 'px', height: '0px', borderTop: `${1.5 / store.zoom}px dashed var(--color-accent)`, opacity: 0.7 }" />
      </template>
      <!-- 逐点绘制预览（GEOM-016 多边形布置区） -->
      <svg v-if="sketchPoints.length" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="sketch-preview">
        <polygon v-if="sketchPoints.length >= 3" :points="sketchPoints.map(pt => `${pt.x},${pt.y}`).join(' ')" :fill="sketchColor" fill-opacity="0.18" :stroke="sketchColor" :stroke-width="2 / store.zoom" :stroke-dasharray="`${5 / store.zoom} ${3 / store.zoom}`" />
        <polyline v-else :points="sketchPoints.map(pt => `${pt.x},${pt.y}`).join(' ')" fill="none" :stroke="sketchColor" :stroke-width="2 / store.zoom" :stroke-dasharray="`${5 / store.zoom} ${3 / store.zoom}`" />
        <circle v-for="(pt, index) in sketchPoints" :key="index" :cx="pt.x" :cy="pt.y" :r="4 / store.zoom" fill="#fff" :stroke="sketchColor" :stroke-width="2 / store.zoom" />
      </svg>
      <!-- 踢脚线沿墙拖绘预览（GEOM-018，与画窗共用贴墙投影） -->
      <svg v-if="skirtingCreateLine" :width="worldBounds.width" :height="worldBounds.height" class="absolute inset-0 pointer-events-none overflow-visible" data-testid="skirting-draft">
        <line :x1="skirtingCreateLine[0][0]" :y1="skirtingCreateLine[0][1]" :x2="skirtingCreateLine[1][0]" :y2="skirtingCreateLine[1][1]" :stroke="sketchColor" :stroke-width="5 / store.zoom" stroke-linecap="round" />
      </svg>
      <!-- Draw preview -->
      <div
        ref="drawPreview"
        class="absolute border-2 border-dashed border-accent bg-accent/15 pointer-events-none hidden"
      />
      </div>
    </div>

    <!-- 固定屏幕字号，绘制范围限制在画布窗口内。 -->
    <svg v-if="canvasLabels.length" class="pointer-events-none absolute inset-0 z-[5] h-full w-full overflow-hidden" data-testid="canvas-annotation-labels">
      <g :transform="`translate(${store.panX} ${store.panY})`">
        <text
          v-for="label in canvasLabels"
          :key="label.id"
          :data-testid="label.testId"
          :data-obstacle-label-id="label.obstacleId"
          :x="label.x"
          :y="label.y"
          :transform="viewRotation ? `rotate(${viewRotation} ${label.x} ${label.y})` : undefined"
          :fill="label.color"
          :font-size="label.size"
          :font-weight="label.weight"
          :text-anchor="label.align || 'middle'"
        >{{ label.text }}</text>
      </g>
    </svg>
    <OfficeCanvasLayoutDimensions
      v-if="mode === 'design' && designZone && props.showDimensions"
      :zone="designZone"
      :items="dimensionFurniture"
      :selected-ids="selectedFurnitureIds"
      :zoom="store.zoom"
      :view-rotation="viewRotation"
      :world="worldBounds"
      :viewport="viewportSize"
      :pan-x="store.panX"
      :pan-y="store.panY"
      :editable="!props.readOnly && !activePreview && selectedFurnitureIds.length > 0 && !store.zoneLockedProblem(designZone.id, '移动家具')"
      @commit-wall-clearance="commitSelectedWallClearance"
    />
    <div v-if="wallObstacleScreen" class="pointer-events-none absolute inset-0 z-[9] select-none overflow-hidden" data-testid="wall-obstacle-dimensions">
      <svg :width="Math.max(1, viewportSize.width)" :height="Math.max(1, viewportSize.height)" class="pointer-events-none absolute inset-0 h-full w-full overflow-hidden">
        <g :transform="`translate(${store.panX} ${store.panY})`" fill="none" stroke="#334155" stroke-width="1.2">
          <line :x1="wallObstacleScreen.line.x1" :y1="wallObstacleScreen.line.y1" :x2="wallObstacleScreen.line.x2" :y2="wallObstacleScreen.line.y2" />
          <line v-for="(t, i) in wallObstacleScreen.ticks" :key="i" :x1="t.x1" :y1="t.y1" :x2="t.x2" :y2="t.y2" />
        </g>
      </svg>
      <template v-for="seg in ([
        { key: 'start' as const, testid: 'wall-obstacle-dist-start', value: Math.round(wallObstacleScreen.info.startDistanceMm), pos: wallObstacleScreen.startMid, show: wallObstacleScreen.startLenPx >= 12 || wallObstacleScreen.info.startDistanceMm > 0 },
        { key: 'width' as const, testid: 'wall-obstacle-width', value: Math.round(wallObstacleScreen.info.widthMm), pos: wallObstacleScreen.widthMid, show: true },
        { key: 'end' as const, testid: 'wall-obstacle-dist-end', value: Math.round(wallObstacleScreen.info.endDistanceMm), pos: wallObstacleScreen.endMid, show: wallObstacleScreen.endLenPx >= 12 || wallObstacleScreen.info.endDistanceMm > 0 },
      ])" :key="seg.key">
        <div
          v-if="seg.show"
          class="pointer-events-auto absolute"
          :style="{ left: (seg.pos.x + store.panX) + 'px', top: (seg.pos.y + store.panY) + 'px', transform: 'translate(-50%, -50%)' }"
          @pointerdown.stop
          @click.stop
        >
          <input
            v-if="wallObstacleEditTarget === seg.key"
            ref="wallObstacleInputRef"
            v-model="wallObstacleEditValue"
            data-testid="wall-obstacle-inline-input"
            type="number"
            min="0"
            step="10"
            class="w-16 rounded border border-[#2586a0] bg-white px-1 py-0.5 text-center text-[11px] font-medium text-[#0f172a] shadow-md outline-none"
            @pointerdown.stop
            @keydown.stop
            @keydown.enter.prevent="submitWallObstacleEditor"
            @keydown.esc.prevent="cancelWallObstacleEditor"
            @blur="submitWallObstacleEditor"
          >
          <button
            v-else
            type="button"
            :data-testid="seg.testid"
            class="rounded border bg-white/95 px-1.5 py-0.5 text-[11px] font-medium leading-none shadow-sm transition-colors"
            :class="[
              seg.key === 'width' ? 'border-[#2586a0]/60 text-[#0f172a]' : 'border-[#cbd5e1] text-[#334155]',
              !props.readOnly && !annotationLocked ? 'cursor-pointer hover:border-[#2586a0] hover:text-[#2586a0]' : 'cursor-default',
            ]"
            :title="seg.key === 'width' ? '点击输入构件宽度（mm）' : '点击输入离墙距离（mm）'"
            @click="openWallObstacleEditor(seg.key)"
          >{{ seg.value }}</button>
        </div>
      </template>
    </div>
    <div v-if="displayedStatusBadges.length" class="pointer-events-none absolute inset-0 z-[8]" data-testid="furniture-status-badges">
      <div class="absolute inset-0" :style="{ transform: `translate(${store.panX}px, ${store.panY}px)` }">
        <span v-for="entry in displayedStatusBadges" :key="(entry.preview ? 'preview-status-badge-' : 'status-badge-') + entry.item.id"
          class="absolute flex items-center justify-center rounded-full leading-none font-semibold"
          :class="[
            entry.preview ? 'border border-dashed border-violet-400 bg-violet-50/85 text-violet-700'
              : entry.selected ? 'bg-accent text-white' : 'bg-white/90 text-[#78736d] inset-ring-1 inset-ring-[#d6d3d1]',
            entry.badge && entry.selected ? 'flex-col' : '',
          ]"
          :style="furnitureStatusBadgeStyle(entry)" :data-furniture-id="entry.item.id"
          :data-testid="entry.preview ? 'preview-desk-role-badge-' + entry.item.id : (entry.badge ? 'furniture-group-badge-' + entry.item.id : 'furniture-selection-badge-' + entry.item.id)"
          :title="entry.preview ? '预览 · ' + entry.role : [entry.role, entry.selected ? '已选品' : '未选品'].filter(Boolean).join(' · ')">
          <span v-if="entry.badge && entry.selected" class="text-[0.8em]">{{ '✓ ' }}</span>
          <span>{{ entry.badge || '✓' }}</span>
        </span>
      </div>
    </div>

    <div v-if="furnitureLockBadges.length" class="pointer-events-none absolute inset-0 z-[9]" data-testid="furniture-lock-badges">
      <div class="absolute inset-0" :style="{ transform: `translate(${store.panX}px, ${store.panY}px)` }">
        <span v-for="entry in furnitureLockBadges" :key="'lock-badge-' + entry.item.id"
          class="absolute grid h-5 w-5 place-items-center rounded-full border border-[#b7791f] bg-[#fff4d6] text-[#8a5a0a] shadow-sm"
          :style="entry.style" :data-furniture-id="entry.item.id" data-testid="furniture-lock-badge"
          title="已锁定，点击选中查看；解锁后才能拖动或编辑">
          <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2.2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /><circle cx="12" cy="14.5" r="1.4" fill="currentColor" /></svg>
        </span>
      </div>
    </div>
    <div v-if="growthHandles.length" class="pointer-events-none absolute inset-0 z-[12]" data-testid="manual-growth-handles">
      <div class="absolute inset-0" :style="{ transform: `translate(${store.panX}px, ${store.panY}px)` }">
        <button v-for="handle in growthHandles" :key="handle.key" type="button"
          class="pointer-events-auto absolute flex h-6 w-6 items-center justify-center rounded-full border border-white bg-accent text-base font-bold leading-none text-white shadow-panel hover:scale-110"
          :style="{ left: handle.screen.x + 'px', top: handle.screen.y + 'px', transform: 'translate(-50%, -50%)' }"
          data-testid="manual-growth-handle" :data-growth-key="handle.key"
          :aria-label="'扩展家具 ' + handle.key"
          @pointerdown.stop @click.stop="activateGrowthHandle(handle, $event)" @contextmenu.prevent.stop="openGrowthEditor(handle, $event)">+</button>
      </div>
    </div>
    <form v-if="growthEditor" class="absolute z-[24] w-56 rounded-lg border border-line bg-white p-3 text-xs shadow-panel"
      :style="growthEditorStyle" data-testid="manual-growth-editor" @pointerdown.stop @contextmenu.stop @wheel.stop @submit.prevent="submitGrowthEditor" @keydown.esc.stop.prevent="cancelManualGrowth">
      <div v-if="!growthEditor.combinations.length && !growthEditor.growthTypes.length" class="font-semibold text-[#4f493f]">批量扩展</div>
      <fieldset v-if="growthEditor.growthTypes.length" class="mt-2" aria-label="添加桌型">
        <div class="grid grid-cols-2 gap-1 rounded bg-accent-tint p-1">
          <label class="cursor-pointer rounded px-2 py-1 text-center has-checked:bg-accent has-checked:font-semibold has-checked:text-white"
            :class="{ 'cursor-not-allowed opacity-40': !growthEditor.growthTypes.includes('straight') }">
            <input v-model="growthEditor.growthType" class="sr-only" type="radio" value="straight" data-testid="manual-growth-straight"
              :disabled="!growthEditor.growthTypes.includes('straight')">
            职员直线对桌
          </label>
          <label class="cursor-pointer rounded px-2 py-1 text-center has-checked:bg-accent has-checked:font-semibold has-checked:text-white"
            :class="{ 'cursor-not-allowed opacity-40': !growthEditor.growthTypes.includes('y') }">
            <input v-model="growthEditor.growthType" class="sr-only" type="radio" value="y" data-testid="manual-growth-y"
              :disabled="!growthEditor.growthTypes.includes('y')">
            Y 型桌
          </label>
        </div>
      </fieldset>
      <fieldset v-if="growthEditor.combinations.length" class="mt-2" aria-label="组合方式">
        <div class="grid grid-cols-2 gap-1 rounded bg-accent-tint p-1">
          <label class="cursor-pointer rounded px-2 py-1 text-center has-checked:bg-accent has-checked:font-semibold has-checked:text-white"
            :class="{ 'cursor-not-allowed opacity-40': !growthEditor.combinations.includes('mirror') }">
            <input v-model="growthEditor.combination" class="sr-only" type="radio" value="mirror" data-testid="manual-growth-mirror"
              :disabled="!growthEditor.combinations.includes('mirror')">
            镜像组合
          </label>
          <label class="cursor-pointer rounded px-2 py-1 text-center has-checked:bg-accent has-checked:font-semibold has-checked:text-white"
            :class="{ 'cursor-not-allowed opacity-40': !growthEditor.combinations.includes('same') }">
            <input v-model="growthEditor.combination" class="sr-only" type="radio" value="same" data-testid="manual-growth-same"
              :disabled="!growthEditor.combinations.includes('same')">
            同向组合
          </label>
        </div>
      </fieldset>
      <div class="mt-3 flex items-center gap-2">
        <label class="flex min-w-0 flex-1 items-center gap-2">数量
          <input v-model.number="growthEditor.count" autofocus type="number" min="1" :max="growthEditor.handle.maxCount || 50" step="1"
            class="min-w-0 flex-1 rounded border border-line px-2 py-1" data-testid="manual-growth-count" aria-label="新增数量"
            @keydown.esc.stop.prevent="cancelManualGrowth">
        </label>
        <button type="button" class="shrink-0 rounded px-2 py-1 hover:bg-[#f3efe9]" :disabled="growthBusy" @click="cancelManualGrowth">取消</button>
        <button type="submit" class="shrink-0 rounded bg-accent px-3 py-1 font-semibold text-white disabled:opacity-50" :disabled="growthBusy" data-testid="manual-growth-submit">{{ growthBusy ? '等待确认…' : '新增' }}</button>
      </div>
    </form>

    <div class="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col gap-1.5">
      <div v-if="placing || channelPlacing || obstaclePlacing || selectedFurnitureItems.length || selectedReference" class="flex flex-wrap items-start gap-1.5">
        <div v-if="placing" class="pointer-events-auto ml-auto flex min-w-0 max-w-full items-center gap-2 rounded-md border border-line bg-white px-2 py-1.5 text-xs" @pointerdown.stop>
          <span class="min-w-0 truncate px-1" aria-live="polite">正在放置 {{ store.furniturePlacement?.template.name }}</span>
          <button type="button" class="shrink-0 rounded px-2 py-1 hover:bg-[#f3efe9]" title="空格旋转" @click="rotatePlacement">旋转 90°</button>
          <button type="button" data-testid="canvas-stop-placement" class="shrink-0 rounded bg-[#e9f8df] px-2 py-1 font-semibold text-[#38682d]" @click="stopPlacing">结束放置 <kbd class="ml-0.5 font-sans text-[10px]">Esc</kbd></button>
        </div>
        <div v-if="obstaclePlacing" class="pointer-events-auto ml-auto flex min-w-0 max-w-full items-center gap-2 rounded-md border border-line bg-white px-2 py-1.5 text-xs" data-testid="obstacle-placement-controls" @pointerdown.stop>
          <span class="min-w-0 truncate px-1" aria-live="polite">正在连续复制柱体</span>
          <button type="button" data-testid="obstacle-stop-placement" class="shrink-0 rounded bg-[#e9f8df] px-2 py-1 font-semibold text-[#38682d]" @click="stopPlacing">结束复制 <kbd class="ml-0.5 font-sans text-[10px]">Esc</kbd></button>
        </div>
        <div v-if="channelPlacing" class="pointer-events-auto ml-auto flex min-w-0 max-w-full items-center gap-2 rounded-md border border-line bg-white px-2 py-1.5 text-xs" data-testid="channel-placement-controls" @pointerdown.stop>
          <span class="min-w-0 truncate px-1" aria-live="polite">正在放置{{ store.channelPlacement?.channel.orientation === 'vertical' ? '纵向' : '横向' }}通道</span>
          <button type="button" data-testid="channel-stop-placement" class="shrink-0 rounded bg-[#e9f8df] px-2 py-1 font-semibold text-[#38682d]" @click="stopPlacing">结束放置 <kbd class="ml-0.5 font-sans text-[10px]">Esc</kbd></button>
        </div>
        <div v-if="(selectedFurnitureItems.length || selectedReference) && !placing" class="pointer-events-auto ml-auto flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line bg-white/95 px-2 py-1.5 shadow-sm" @pointerdown.stop>
          <span class="max-w-28 truncate text-xs">{{ selectedReference?.label || (selectedFurnitureItems.length === 1 ? (selectedFurniture?.label || '已选家具模块') : `已选 ${selectedFurnitureItems.length} 件模块`) }}<span v-if="selectedFurnitureLocked && !selectedReference" class="ml-1 text-[10px] text-[#8a6418]">已锁定</span></span>
          <template v-if="!props.readOnly">
            <form v-if="!selectedReference" class="flex flex-none select-text items-center gap-1 text-xs text-[#5b5751]" data-testid="rotate-angle-form" title="输入相对当前方向的旋转角度，即时预览；Enter 应用并取消选中，移开焦点自动应用，Esc 放弃" @submit.prevent="commitRotateSelection(true)" @pointerdown.stop>
              旋转<input v-model.number="rotateAngle" type="number" min="-360" max="360" step="5" aria-label="家具旋转角度（度，顺时针为正）" class="w-14 rounded border border-line px-1 py-0.5 text-xs" @input="onRotateAngleInput" @keydown.enter.prevent="commitRotateSelection(true)" @keydown.esc.prevent="discardRotatePreview" @blur="commitRotateSelection()"><span>°</span>
            </form>
            <button v-if="canSetManualMain" type="button" class="flex-none rounded-lg px-2 py-1 text-xs text-[#4a7a46] hover:bg-[#f3efe9]" data-testid="set-manual-main" @click.stop="setSelectedManualMain">设为主桌</button>
            <button v-if="!selectedReference" type="button" class="flex-none rounded-lg px-2 py-1 text-xs text-[#5b5751] hover:bg-[#f3efe9] disabled:cursor-not-allowed disabled:opacity-40" :title="selectedFurnitureLocked ? '解锁所选家具（Ctrl+Alt+L）' : '锁定所选家具（Ctrl+Alt+L）'" data-testid="toggle-furniture-lock" :disabled="store.canvasCartBusy" @click.stop="toggleSelectedFurnitureLock">{{ selectedFurnitureLocked ? '解锁' : '锁定' }}</button>
            <button v-if="!selectedReference" type="button" class="flex-none rounded-lg px-2 py-1 text-xs text-[#5b5751] hover:bg-[#f3efe9] disabled:cursor-not-allowed disabled:opacity-40" title="复制单件家具的样式（Ctrl+Alt+C）" data-testid="copy-furniture-style" :disabled="selectedFurnitureItems.length !== 1" @click.stop="copySelectedFurnitureStyle">复制样式</button>
            <button v-if="!selectedReference" type="button" class="flex-none rounded-lg px-2 py-1 text-xs text-[#5b5751] hover:bg-[#f3efe9] disabled:cursor-not-allowed disabled:opacity-40" title="粘贴已复制的样式（Ctrl+Alt+V）" data-testid="paste-furniture-style" :disabled="!store.furnitureStyleClipboard || store.canvasCartBusy" @click.stop="pasteSelectedFurnitureStyle">粘贴样式</button>
            <button v-if="!selectedReference" class="flex-none rounded-lg px-2 py-1 text-xs text-[#5b5751] hover:bg-[#f3efe9]" title="复制选中模块；也可 Ctrl/Cmd+C 后 Ctrl/Cmd+V" data-testid="duplicate-selection" @click.stop="duplicateSelection">复制</button>
            <div v-if="!selectedReference && selectedFurnitureItems.length" class="relative flex-none">
              <button type="button" class="rounded-lg px-2 py-1 text-xs text-[#5b5751] hover:bg-[#f3efe9] disabled:opacity-40" :class="{ 'bg-accent-tint text-accent-ink': arrayPanelOpen }" data-testid="array-toggle" :aria-expanded="arrayPanelOpen" :disabled="!!designZone?.locked" @click.stop="toggleArrayPanel()">阵列</button>
              <div v-if="arrayPanelOpen" class="absolute right-0 top-full z-30 mt-1 w-56 border border-line bg-white p-2.5 text-[11px] text-[#5b5751] shadow-panel select-text" data-testid="array-panel" @pointerdown.stop @click.stop>
                <div class="font-semibold text-[#4f493f]">阵列（按选中整体复制）</div>
                <fieldset class="mt-1 grid grid-cols-2 gap-1.5" :disabled="props.readOnly || !!designZone?.locked">
                  <label class="text-[10px] text-muted">列数<input v-model.number="arrayColumns" type="number" min="1" max="20" step="1" data-testid="array-columns" aria-label="阵列列数" class="mt-0.5 w-full border border-line px-1 py-0.5"></label>
                  <label class="text-[10px] text-muted">行数<input v-model.number="arrayRows" type="number" min="1" max="20" step="1" data-testid="array-rows" aria-label="阵列行数" class="mt-0.5 w-full border border-line px-1 py-0.5"></label>
                  <label class="text-[10px] text-muted">横向间距 mm<input v-model.number="arrayGapX" type="number" min="0" step="50" data-testid="array-gap-x" aria-label="阵列横向间距（毫米）" class="mt-0.5 w-full border border-line px-1 py-0.5"></label>
                  <label class="text-[10px] text-muted">纵向间距 mm<input v-model.number="arrayGapY" type="number" min="0" step="50" data-testid="array-gap-y" aria-label="阵列纵向间距（毫米）" class="mt-0.5 w-full border border-line px-1 py-0.5"></label>
                </fieldset>
                <p v-if="arrayOptionProblem" class="mt-1 text-[10px] text-amber-700" data-testid="array-option-problem">{{ arrayOptionProblem }}</p>
                <button type="button" class="mt-1 w-full bg-accent px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-40" data-testid="apply-array-preview" :disabled="!!arrayOptionProblem || props.readOnly || !!designZone?.locked" @click="applyArrayPreview()">应用阵列</button>
              </div>
            </div>
            <button class="flex-none rounded-lg px-2 py-1 text-xs text-red-600 hover:bg-red-50" title="Delete / Backspace" @click.stop="deleteSelection">删除选中模块</button>
          </template>
        </div>
      </div>
      <div class="flex items-start gap-1.5">
        <div class="flex min-w-0 flex-1 flex-wrap items-start gap-1.5">
          <details v-if="overlaps.length" open class="pointer-events-auto max-w-[min(340px,100%)] rounded-lg border border-red-200 bg-red-50/95 p-2.5 text-xs text-red-900 shadow-sm"
            data-testid="canvas-furniture-overlaps" @pointerdown.stop @wheel.stop>
            <summary class="cursor-pointer font-semibold">{{ overlaps.length }} 对家具占地重叠</summary>
            <ul class="mt-1.5 max-h-36 space-y-1 overflow-y-auto">
              <li v-for="pair in overlaps.slice(0, 12)" :key="pair[0].id + ':' + pair[1].id">
                <button type="button" class="flex w-full items-start justify-between gap-2 rounded px-1.5 py-1 text-left hover:bg-red-100" @click="locateOverlap(pair)"
                  :aria-pressed="pair.every(item => focusedOverlapIds.has(item.id))">
                  <span class="min-w-0 break-words">{{ layoutFurnitureName(pair[0]) }} #{{ layoutFurnitureNumbers.get(pair[0].id) }} 与 {{ layoutFurnitureName(pair[1]) }} #{{ layoutFurnitureNumbers.get(pair[1].id) }}</span>
                  <span class="shrink-0 underline">定位</span>
                </button>
              </li>
            </ul>
            <p v-if="overlaps.length > 12" class="mt-1 text-[10px]">先显示前 12 对，调整后自动更新。</p>
          </details>
        </div>
      </div>
    </div>
    <!-- 隐藏泡泡图后允许关闭面板；没有选中项时保留恢复入口，避免无法再次显示。 -->
    <button
      v-if="mode === 'design' && !activePropertyCard && hiddenRegions.length"
      type="button"
      class="absolute bottom-12 left-3 z-20 max-w-[calc(100%-24px)] rounded-lg border border-line bg-white/95 px-2.5 py-2 text-[11px] text-[#4f493f] shadow-panel hover:bg-accent-tint"
      data-testid="layout-region-hidden-toggle"
      @pointerdown.stop
      @click="hiddenRegions[0] && selectRegionFromList(hiddenRegions[0])"
    >显示隐藏的泡泡图（{{ hiddenRegions.length }}）</button>
    <!-- 仅在选中泡泡图时显示管理面板；建筑/设施/通道编辑卡优先，避免浮层互相遮挡。 -->
    <div v-if="activePropertyCard === 'region' && selectedRegion" class="pointer-events-none absolute bottom-12 left-3 z-20 flex max-h-[calc(100%-96px)] max-w-[calc(100%-24px)]">
      <div class="pointer-events-auto max-h-full w-64 max-w-full select-text overflow-y-auto rounded-xl border border-line bg-white/95 p-2.5 text-[11px] text-[#5b5751] shadow-panel" data-testid="layout-region-panel" @pointerdown.stop>
        <div class="flex items-center justify-between text-xs font-semibold text-[#4f493f]">
          <span>泡泡图 · {{ designRegions.length }}</span>
          <div class="flex items-center gap-2">
            <span v-if="annotationLocked" class="text-[9px] font-normal text-muted">标注已锁定</span>
            <span v-if="designRegions.some(region => region.enabled)" class="text-[9px] font-normal text-[#4a7a46]">已启用 {{ designRegions.filter(region => region.enabled).length }} 个</span>
            <button class="font-normal text-muted hover:text-[#4f493f]" data-testid="layout-region-panel-close" aria-label="关闭泡泡图面板" @click="selectedRegionIds = []; regionEditPreview = null"><AppIcon name="close" size="3.5" /></button>
          </div>
        </div>
        <div v-for="region in displayedRegions" :key="region.regionId" :data-region-id="region.regionId" class="mt-2 cursor-pointer border p-2" :class="selectedRegionId === region.regionId ? 'border-[#589153]' : 'border-line'" @click="selectRegionFromList(region)">
          <div class="flex items-center gap-1.5">
            <input
              :value="region.name"
              data-testid="region-name-input"
              aria-label="泡泡图名称"
              :disabled="regionEditBlocked"
              class="w-full border border-line bg-white px-1 py-0.5 text-[11px] disabled:opacity-70"
              @change="patchRegion(region.regionId, { name: ($event.target as HTMLInputElement).value })"
              @pointerdown.stop
            >
            <span v-if="region.isPrimary" class="flex-none rounded bg-[#e6f0e3] px-1 py-0.5 text-[9px] text-[#4a7a46]" data-testid="region-primary-badge">主</span>
            <span v-if="regionProblems.get(region.regionId)" class="flex-none rounded bg-[#f7e4e0] px-1 py-0.5 text-[9px] text-[#a6483d]" data-testid="region-needs-repair" :title="regionProblems.get(region.regionId)">需修复</span>
          </div>
          <fieldset v-if="!props.readOnly" :disabled="regionEditBlocked" class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-0 p-0 text-[10px] disabled:opacity-60">
            <button v-if="!region.isPrimary" class="text-[#5d7f4c] underline" data-testid="region-set-primary" :aria-label="'设为主泡泡图' + region.name" @click="setPrimaryRegion(region.regionId)">设为主泡泡图</button>
            <label class="flex items-center gap-0.5"><input :checked="region.enabled" type="checkbox" data-testid="region-toggle-enabled" aria-label="启用泡泡图" @change="patchRegion(region.regionId, { enabled: ($event.target as HTMLInputElement).checked })">启用</label>
            <label class="flex items-center gap-0.5"><input :checked="region.visible" type="checkbox" data-testid="region-toggle-visible" aria-label="显示泡泡图" @change="patchRegion(region.regionId, { visible: ($event.target as HTMLInputElement).checked })">显示</label>
            <button class="text-[#a65e4c]" data-testid="region-delete" :aria-label="'删除泡泡图' + region.name" @click="removeRegion(region.regionId)">删除</button>
          </fieldset>
        </div>
      </div>
    </div>
    <OfficeCanvasRecognitionGateDialog />
  </div>
</template>
