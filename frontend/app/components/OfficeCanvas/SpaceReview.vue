<script setup lang="ts">
import SpatialCanvas from './SpatialCanvas.vue'
import RoomActionMenu from './RoomActionMenu.vue'
import ReviewRoomList from './ReviewRoomList.vue'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { productSchemeRoute, projectOverviewRoute } from '~/utils/projectBenchRoutes'
import SpaceTemplateDialog from './SpaceTemplateDialog.vue'
import GeometryContentGuardDialog from './GeometryContentGuardDialog.vue'
import {
  geometryForZone, resolveReviewDrawingBasis, reviewScene, reviewSceneBounds, ringProblem,
  zoneCalibrationScale, zoneFollowsCalibrationDrawing, zoneGeometryProblem, zoneLayoutProblem,
  zoneMeasurements, zoneOverlapNames, zoneReviewMessage, zoneRing,
} from '~/utils/spatial/review'
import { drawingMatchesPlan } from '~/utils/drawingContext'
import { formatConfirmAllReviewMessage } from '~/utils/spaceReviewMessage'
import { fitCameraToBoundsBySystem, toScreen } from '~/utils/spatial/camera'
import { CANVAS_ZOOM_MIN_PERCENT, CANVAS_ZOOM_MAX_PERCENT } from '~/utils/officeCanvasView'
import type { SpaceToolbarToolState } from '~/types/spaceToolbar'
import type { AnnotationPopoverKind } from './SpaceAnnotationPopovers.vue'
import type { CameraTransform } from '~/utils/spatial/camera'
import type { FloorPlanDrawingBounds } from '~/types/floorPlan'
import type { ZoneObject } from '~/types/office'
import type { LayoutRegion } from '~/types/layoutPlanning'
import type { SpatialFacility, SpatialFacilityKind, SpatialObstacleKind } from '~/types/spatial'
import { MIN_VALID_EDGE_LENGTH_MM, snapPointToAxisGuides, transformContour, scalePolygonContourUniform, scaleRectangleContourUniform, scaleRectangleContourFree, scalePolygonContourFree, resizeEdgeFromVertex } from '~/utils/spatial/contourTransform'
import type { AxisGuides, ContourOperation, ContourPoint } from '~/utils/spatial/contourTransform'
import { polygonBounds, polygonCentroid, rotateRing, ringBoundsCenter, sketchShapePolygon } from '~/utils/spatial/geometry'
import { measureText, snapAxisPoint } from '~/utils/spatial/reviewMeasure'
import { doorClearanceObstacle, doubleDoorOnWall, lineOnZoneWall, obstacleLabel, rectangleObstacle, slidingDoorOnWall, windowOnWall } from '~/utils/spatial/obstacles'
import { constrainSquareEnd, ellipseRingFromBounds, layoutRegionDraftProblem, layoutRegionsForZone, nextLayoutRegionName } from '~/utils/spatial/layoutRegions'
import { useAnnotationPolygonSketch } from '~/composables/useAnnotationPolygonSketch'
import { facilityLabel, fixedFacilityRingMm, isFixedIconFacility, snapPointToNearestZoneWall } from '~/utils/spatial/facilities'
import { uid } from '~/utils/helpers'
import { spaceCategoryColor } from '~/utils/spatial/spaceColors'
import {
  ADD_DISPLAY_CATEGORY, DEFAULT_FUNCTIONAL_ZONE, MAX_DISPLAY_CATEGORY_NAME_LENGTH, SPACE_DISPLAY_CATEGORIES,
  allocateCustomCategoryColor, assignedDisplayCategory, clearDisplayCategory, clearHeightOrDefault,
  customDisplayCategory, displayCategoryLabel, displayCategoryOptions,
  isCustomDisplayCategory, savedCustomCategoryColor, validateFunctionalZoneName,
} from '~/utils/spatial/spaceCategories'
import type { ProjectSpaceCategory } from '~/utils/spatial/spaceCategories'
import { spaceStructureColors } from '~/utils/spaceStructureDraft'
import type { SketchShapeKind } from '~/utils/spatial/geometry'
import type { NotifyDisplayPlacement, NotifyType } from '~/composables/useNotify'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { detectTranslation, zoneHasContent } from '~/utils/spatial/zoneTranslation'
import { hasStructuralContent, zoneStructuralContent } from '~/utils/spatial/zoneContent'
import type { GeometryGuardDecision, GeometryGuardRow, GeometryGuardVariant } from '~/utils/spatial/zoneContent'
import { intersectRings, planColumnCutouts, unionRings } from '~/utils/spatial/boolean'
import { planSplitGeometry } from '~/utils/spatial/splitReassign'

const CONTOUR_DRAG_THRESHOLD_PX = 3
const notifyService = useNotify()
const props = defineProps<{ localUnderlayUrl?: string }>()
const usingLocalUnderlay = computed(() => !!props.localUnderlayUrl)

/** 右侧空间列表可拖拽调宽：上限为当前页面横向宽度的一半。 */
const columnsRef = ref<HTMLElement | null>(null)
const roomsRef = ref<HTMLElement | null>(null)
const asideWidth = ref<number | null>(null)
const resizingAside = ref(false)
const ASIDE_MIN_WIDTH = 200
let asideResizeStart: { pointerId: number; startX: number; startWidth: number } | null = null
function asideWidthLimit() {
  return Math.max(ASIDE_MIN_WIDTH, Math.floor(window.innerWidth / 2))
}
function clampAsideWidth(width: number) {
  return Math.min(asideWidthLimit(), Math.max(ASIDE_MIN_WIDTH, Math.round(width)))
}
const columnsStyle = computed(() => asideWidth.value ? { '--review-aside-width': `${asideWidth.value}px` } : undefined)
function startAsideResize(event: PointerEvent) {
  if (event.button !== 0 || !roomsRef.value) return
  event.preventDefault()
  asideResizeStart = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startWidth: roomsRef.value.getBoundingClientRect().width,
  }
  resizingAside.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}
function moveAsideResize(event: PointerEvent) {
  if (!asideResizeStart || event.pointerId !== asideResizeStart.pointerId) return
  asideWidth.value = clampAsideWidth(asideResizeStart.startWidth + asideResizeStart.startX - event.clientX)
}
function endAsideResize(event: PointerEvent) {
  if (!asideResizeStart || event.pointerId !== asideResizeStart.pointerId) return
  asideResizeStart = null
  resizingAside.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  const target = event.currentTarget as HTMLElement
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId)
}
function onAsideResizerKeydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 48 : 16
  const current = asideWidth.value ?? roomsRef.value?.getBoundingClientRect().width ?? 0
  if (event.key === 'ArrowLeft') asideWidth.value = clampAsideWidth(current + step)
  else if (event.key === 'ArrowRight') asideWidth.value = clampAsideWidth(current - step)
  else return
  event.preventDefault()
}
function clampAsideOnWindowResize() {
  if (asideWidth.value) asideWidth.value = clampAsideWidth(asideWidth.value)
}

const store = useOfficeStore(), router = useRouter(), route = useRoute()
const workspace = useWorkspaceStore()
const auth = useAuth()
const { storageScope } = auth
const structureFloor = computed(() => workspace.spaceStructureProjectId === workspace.currentProjectId
  ? workspace.spaceStructure?.floors.find(floor => floor.floorId === workspace.currentFloorId) || null
  : null)
const structureColors = computed(() => spaceStructureColors(structureFloor.value, store.zones))
const selectedId = ref<string | null>(store.activeZoneId)
/** 画布框选得到的空间集合，独立于右栏列表的批量勾选与当前单选。 */
const marqueeSelectedIds = ref<string[]>([])
const spatialCanvas = ref<{ cancelMarquee: () => boolean } | null>(null)
function clearMarqueeSelection() {
  marqueeSelectedIds.value = []
}
const focusedZoneId = ref<string | null>(null)
const tool = ref('select'), temporaryPanning = ref(false)
const subtractMode = ref<'columns' | 'zones'>('columns')
const columnCutting = computed(() => tool.value === 'subtract' && subtractMode.value === 'columns')
/** GEOM-014 合并/剔除两步点选：第一项为保留/被裁剪空间。 */
const booleanPicks = ref<string[]>([])
const showUnderlay = ref(true), showOutline = ref(true), showDimensions = ref(true), showOriginal = ref(false)
watch(showOutline, visible => { if (!visible) clearMarqueeSelection() })
const underlayOpacity = ref(0.75)
const layerMenuOpen = ref(false)
const camera = ref<CameraTransform>({ zoom: 1, panX: 0, panY: 0 })
const viewport = ref({ width: 0, height: 0 }), fittedZoom = ref(1)
const pixelBounds = ref<FloorPlanDrawingBounds | null>(null)
const calibrating = ref(false), calibrationPoints = ref<Array<{ x: number; y: number }>>([])
/** 底图测距状态提前声明：pointCollecting 在 setup 早期即被 watch 求值，不能引用后置状态。 */
const measuring = ref(false)
const measurePoints = ref<Array<{ x: number; y: number }>>([])
const measureHover = ref<{ x: number; y: number } | null>(null)
const measureError = ref('')
const measureResume = ref(false)
let measureErrorTimer: ReturnType<typeof setTimeout> | null = null
const calibrationLength = ref(1200), calibrationInput = ref<HTMLInputElement | null>(null)
const drag = ref<{ zoneId: string; index: number; polygon: Array<[number, number]>; initial?: Array<[number, number]>; start?: ContourPoint; operation?: ContourOperation; inserted?: boolean; cornerScale?: boolean; uniformScale?: boolean; scaleInvalid?: boolean; rotation?: { center: ContourPoint; startAngle: number; angle: number } } | null>(null)
const selectedVertex = ref<{ zoneId: string; index: number } | null>(null)
const dimensionEditing = ref<{ zoneId: string; edgeVertexIds: [string, string]; vertexId: string; initialLength: number; screen: { x: number; y: number } } | null>(null)
const dimensionInputValue = ref('')
const dimensionInputRef = ref<HTMLInputElement | null>(null)
const axisGuides = ref<AxisGuides | null>(null)
// Stays false while the camera is only auto-fitted; manual pan/zoom disables resize refit.
const cameraTouched = ref(false)
const shiftPressed = ref(false)
const altPressed = ref(false)
const scalePointer = ref<ContourPoint | null>(null)
const rotatePointer = ref<ContourPoint | null>(null)
watch(selectedId, () => {
  selectedVertex.value = null
  closeDimensionEdit()
  axisGuides.value = null
  if (drag.value?.rotation) cancelRotationDrag()
}, { flush: 'sync' })

function cancelRotationDrag() {
  drag.value = null
  rotatePointer.value = null
}
const tracing = ref<{ zoneId: string; points: Array<{ x: number; y: number }> } | null>(null)
const sketching = ref<{ points: Array<{ x: number; y: number }> } | null>(null)
const labelEditing = ref(false)
/** 面板始终按打开时的空间保存，编辑期间切换选中不串数据。 */
const labelZoneId = ref<string | null>(null)
const labelName = ref(''), labelCategory = ref<string>('OPEN_OFFICE')
const labelWidth = ref<number | null>(null), labelDepth = ref<number | null>(null)
const labelHeight = ref<number | null>(null)
const labelNameOpen = ref(false), labelCategoryOpen = ref(false)
/** 只有用户真正输入时才按关键字过滤；聚焦/展开候选时显示全部已有名称。 */
const labelNameFilter = ref('')
const labelCustomAdding = ref(false), labelCustomName = ref('')
/** 自定义分类的持久化基色；新建时用功能分区同款算法分配一次。 */
const labelCategoryColor = ref<string | null>(null)
const sketchShape = ref<SketchShapeKind | 'poly'>('rect')
const sketchAngle = ref(0)
const sketchDrag = ref<{ start: { x: number; y: number }; current: { x: number; y: number } } | null>(null)
const sketchTargetSpaceId = ref<string | null>(null)
const sketchTarget = computed(() => {
  const spaceId = sketchTargetSpaceId.value
  if (!spaceId) return null
  const floor = structureFloor.value
  if (!floor || floor.spaceMode !== 'DOCUMENT_MANUAL') return null
  for (const zone of floor.zones) {
    const space = zone.spaces.find(space => space.spaceId === spaceId && !space.canvasZoneId)
    if (space) return { spaceId, name: space.name, functionalZone: space.functionalZone || DEFAULT_FUNCTIONAL_ZONE }
  }
  const space = floor.ungroupedSpaces.find(space => space.spaceId === spaceId && !space.canvasZoneId)
  return space ? { spaceId, name: space.name, functionalZone: space.functionalZone || DEFAULT_FUNCTIONAL_ZONE } : null
})
const sketchTargetColor = computed(() => {
  const target = sketchTarget.value
  return target ? structureColors.value.bySpaceId.get(target.spaceId) || null : null
})
type ReviewPoint = { x: number; y: number }
/** 整体拖动有内容空间时，空间内容在松手提交时才随轮廓移动；拖动期间空间列表不显示临时相交/越界警告，松手后再按提交后的几何检查。 */
const suppressListWarnings = computed(() => {
  const current = drag.value
  if (!current || current.operation !== 'move') return false
  const zone = store.zones.find(item => item.id === current.zoneId)
  return !!zone && zoneHasContent(zone, store.objects)
})
const columnDrafts = ref<Array<Array<ReviewPoint>>>([])
const columnDraftRedo = ref<Array<Array<ReviewPoint>>>([])
const columnPoints = ref<ReviewPoint[]>([])
const columnPointRedo = ref<ReviewPoint[]>([])
const pointHover = ref<ReviewPoint | null>(null)
/** 与 hxy/canvas-selection-clearances 一致：预览和落点共用屏幕 8px 的水平/垂直吸轴。 */
function snapChainPoint(points: ReviewPoint[], point: ReviewPoint) {
  const start = points.at(-1)
  return start ? snapAxisPoint(start, point, 8 / camera.value.zoom).point : point
}
const entryMode = computed(() => route.query.entry as 'blank' | 'trace' | undefined)
const traceGuideDismissed = ref(false)

// GEOM-013：排版面板「返回空间核对标注」携带 zoneId 跳回，直接选中并聚焦该空间。
watch(() => store.reviewFocusZoneId, id => {
  if (!id) return
  store.reviewFocusZoneId = null
  if (!store.zones.some(zone => zone.id === id)) return
  selectedId.value = id
  focusSelectedSpace()
}, { immediate: true })

const zones = computed(() => store.zones.map(zone => {
  if (drag.value?.zoneId === zone.id) return { ...zone, polygon: drag.value.polygon }
  return zone
}))
const scene = computed(() => reviewScene(zones.value, usingLocalUnderlay.value ? null : store.floorPlan, pixelBounds.value,
  store.files[0] ?? null))
const selected = computed(() => zones.value.find(zone => zone.id === selectedId.value) || null)
const selectedSpace = computed(() => scene.value.spaces.find(space => space.spaceId === selectedId.value) || null)
/** 空间核对展示空间轮廓与各空间标注（建筑、泡泡、设施、通道）。 */
const sceneForView = computed(() => ({
  ...scene.value,
  spaces: focusedZoneId.value ? scene.value.spaces.filter(space => space.spaceId === focusedZoneId.value) : scene.value.spaces,
  obstacles: focusedZoneId.value ? scene.value.obstacles.filter(obstacle => obstacle.spaceId === focusedZoneId.value) : scene.value.obstacles,
}))
/** 端点先取整再旋转，保持模块形状的直角；角度在屏幕上顺时针为正（毫米场景 Y 向上，符号取反）。 */
function sketchSnap(v: number) {
  return (calibrated.value || !store.floorPlan) ? Math.round(v / 100) * 100 : Math.round(v * 100) / 100
}
function sketchShapeRing(start: { x: number; y: number }, current: { x: number; y: number }) {
  const sceneAngle = calibrated.value ? -sketchAngle.value : sketchAngle.value
  return sketchShapePolygon(sketchShape.value as SketchShapeKind,
    { x: sketchSnap(start.x), y: sketchSnap(start.y) },
    { x: sketchSnap(current.x), y: sketchSnap(current.y) }, sceneAngle)
}
const sketchPreview = computed(() => {
  if (sketchDrag.value) {
    const ring = sketchShapeRing(sketchDrag.value.start, sketchDrag.value.current)
    return ring ? ring.map(([x, y]) => ({ x, y })) : sketching.value?.points
  }
  return sketching.value?.points
})
const traceColor = computed(() => {
  if (sketching.value) return sketchTargetColor.value
  if (tracing.value) return structureColors.value.byCanvasZoneId.get(tracing.value.zoneId) || null
  return null
})
const calibrated = computed(() => scene.value.workingCoordinateSystem === 'WORLD_MM')
const openSketchPopover = ref(false)
const toolbarRoot = ref<HTMLElement | null>(null)
const openAnnotationPopover = ref<AnnotationPopoverKind | null>(null)
const annotationDrag = ref<{ zoneId: string; start: { x: number; y: number }; current: { x: number; y: number } } | null>(null)
const {
  points: annotationPolyPoints,
  cursor: annotationPolyCursor,
  reset: resetAnnotationPolyPoints,
  undoPoint: undoAnnotationPolyPoint,
  pointerDown: annotationPolyPointerDown,
  pointerMove: annotationPolyPointerMove,
  pointerUp: annotationPolyPointerUp,
  pointerLeave: annotationPolyPointerLeave,
} = useAnnotationPolygonSketch({
  active: computed(() => tool.value === 'region-poly'),
  zoom: computed(() => camera.value.zoom),
  boundaryProblem: candidate => {
    const zone = selected.value
    return zone ? layoutRegionDraftProblem(zone, candidate.map(point => [point.x, point.y])) : null
  },
  onProblem: message => notify(message, { type: 'error' }),
})
const isAnnotationTool = computed(() => tool.value.startsWith('constraints-') || tool.value.startsWith('region-') || tool.value.startsWith('facility-'))
const activeConstraintKind = computed<SpatialObstacleKind>(() => tool.value.startsWith('constraints-') ? tool.value.slice('constraints-'.length) as SpatialObstacleKind : 'NO_PLACEMENT')
const activeFacilityKind = computed<SpatialFacilityKind>(() => {
  if (!tool.value.startsWith('facility-')) return 'POWER_OUTLET'
  return tool.value.slice('facility-'.length).split(':')[0] as SpatialFacilityKind
})
const activeFacilitySubKind = computed<'floor' | 'wall' | undefined>(() => {
  if (!tool.value.startsWith('facility-')) return undefined
  const sub = tool.value.slice('facility-'.length).split(':')[1]
  return sub === 'floor' || sub === 'wall' ? sub : undefined
})
const annotationFacilityColors: Record<SpatialFacilityKind, string> = {
  FIRE_FACILITY: '#e5534b',
  ELECTRICAL_BOX: '#d97706',
  SKIRTING: '#7c3aed',
  POWER_OUTLET: '#2563eb',
  DATA_OUTLET: '#0891b2',
  LIGHTING_POINT: '#eab308',
  PLUMBING: '#0284c7',
  ACCESS_PANEL: '#64748b',
}
const obstacleDraftPreview = computed(() => {
  if (!annotationDrag.value || !tool.value.startsWith('constraints-')) return null
  const { zoneId, start, current } = annotationDrag.value
  const zone = zones.value.find(item => item.id === zoneId)
  if (!zone) return null
  const kind = activeConstraintKind.value
  const startW = { x: start.x, y: start.y }
  const endW = { x: current.x, y: current.y }
  const obstacle = kind === 'WINDOW' ? windowOnWall(zone, startW, endW) : kind === 'DOOR_CLEARANCE' ? doorClearanceObstacle(zone.id, startW, endW) : kind === 'DOUBLE_DOOR' ? doubleDoorOnWall(zone, startW, endW) : kind === 'SLIDING_DOOR' ? slidingDoorOnWall(zone, startW, endW) : rectangleObstacle(zone.id, kind, startW, endW)
  return obstacle?.geometry ?? null
})
const annotationDraftPreview = computed(() => {
  if (tool.value === 'region-poly' && annotationPolyPoints.value.length) {
    return { shape: 'poly' as const, points: annotationPolyPoints.value, color: '#589153' }
  }
  if (!annotationDrag.value || (!tool.value.startsWith('region-') && !tool.value.startsWith('facility-'))) return null
  const { start, current } = annotationDrag.value
  if (tool.value === 'region-rect') return { shape: 'rect' as const, points: [start, current], color: '#589153' }
  if (tool.value === 'region-ellipse') {
    const end = constrainSquareEnd(start, current, shiftPressed.value)
    return { shape: 'ellipse' as const, points: [start, end], color: '#589153' }
  }
  if (tool.value.startsWith('facility-')) {
    const kind = activeFacilityKind.value
    return { shape: (kind === 'SKIRTING' ? 'line' : 'rect') as 'line' | 'rect', points: [start, current], color: annotationFacilityColors[kind] }
  }
  return null
})
const annotationBarHint = computed(() => {
  if (tool.value === 'region-poly') return `已选 ${annotationPolyPoints.value.length} 点`
  if (tool.value.startsWith('constraints-')) return `在「${selected.value?.name || '当前空间'}」底图上拖出「${obstacleLabel(activeConstraintKind.value)}」，Esc 取消。`
  if (tool.value.startsWith('facility-')) {
    const kind = activeFacilityKind.value
    const label = facilityLabel(kind, activeFacilitySubKind.value)
    if (kind === 'SKIRTING') return `沿「${selected.value?.name || '当前空间'}」墙边拖出踢脚线，自动贴墙，Esc 取消。`
    if (isFixedIconFacility(kind)) return `在「${selected.value?.name || '当前空间'}」内点击放置「${label}」，Esc 取消。`
    return `在「${selected.value?.name || '当前空间'}」内拖出「${label}」标记，Esc 取消。`
  }
  return ''
})
watch(selectedId, () => {
  openSketchPopover.value = false
  openAnnotationPopover.value = null
  annotationDrag.value = null
  resetAnnotationPolyPoints()
  if (isAnnotationTool.value) tool.value = 'select'
})
function toggleSketchPopover() {
  if (readOnly.value || calibrating.value) return
  openAnnotationPopover.value = null
  openSketchPopover.value = !openSketchPopover.value
}
function startSketchWithShape(shape: 'rect' | 'poly') {
  openSketchPopover.value = false
  sketchShape.value = shape
  sketchAngle.value = 0
  startSketch()
}
function cancelAnnotationTool() {
  annotationDrag.value = null
  resetAnnotationPolyPoints()
  openAnnotationPopover.value = null
  if (isAnnotationTool.value) tool.value = 'select'
}
function toggleAnnotationPopover(kind: AnnotationPopoverKind) {
  if (readOnly.value || calibrating.value) return
  openSketchPopover.value = false
  if (!selected.value) { notify('请先选择一个空间后再进行标注', { type: 'warning' }); return }
  if (selected.value.locked) { notify('已锁定，请先解锁后再进行标注', { type: 'warning' }); return }
  if (!calibrated.value) { notify('请先完成尺寸校准后再进行标注', { type: 'warning' }); return }
  openAnnotationPopover.value = openAnnotationPopover.value === kind ? null : kind
}
function startAnnotationConstraint(kind: 'COLUMN' | 'DOOR_OPENING' | 'DOOR_CLEARANCE' | 'DOUBLE_DOOR' | 'SLIDING_DOOR' | 'WINDOW' | 'NO_PLACEMENT') {
  if (readOnly.value || !selected.value || !calibrated.value) return
  cancelCalibration(); cancelTrace(); if (sketching.value) cancelSketch()
  drag.value = null; annotationDrag.value = null; resetAnnotationPolyPoints()
  openSketchPopover.value = false
  openAnnotationPopover.value = null
  tool.value = 'constraints-' + kind
}
function startAnnotationRegion(shape: 'rect' | 'ellipse' | 'poly') {
  if (readOnly.value || !selected.value || !calibrated.value) return
  cancelCalibration(); cancelTrace(); if (sketching.value) cancelSketch()
  drag.value = null; annotationDrag.value = null; resetAnnotationPolyPoints()
  openSketchPopover.value = false
  openAnnotationPopover.value = null
  tool.value = 'region-' + shape
}
const showCeilingHeightDialog = ref(false)
function openCeilingHeight() {
  if (readOnly.value || !selected.value || selected.value.locked) return
  openAnnotationPopover.value = null
  showCeilingHeightDialog.value = true
}
function startAnnotationFacility(kind: SpatialFacilityKind, subKind?: 'floor' | 'wall') {
  if (readOnly.value || !selected.value || !calibrated.value) return
  cancelCalibration(); cancelTrace(); if (sketching.value) cancelSketch()
  drag.value = null; annotationDrag.value = null; resetAnnotationPolyPoints()
  openSketchPopover.value = false
  openAnnotationPopover.value = null
  tool.value = subKind ? `facility-${kind}:${subKind}` : `facility-${kind}`
}
function commitAnnotationPolyRegion() {
  const zone = selected.value
  const pts = annotationPolyPoints.value
  if (!zone || tool.value !== 'region-poly') { cancelAnnotationTool(); return }
  if (pts.length < 3) { notify('多边形泡泡图至少需要 3 个点', { type: 'warning' }); return }
  const region: LayoutRegion = {
    regionId: uid('rg'),
    spaceId: zone.id,
    name: nextLayoutRegionName(layoutRegionsForZone(zone)),
    polygonMm: pts.map(p => [p.x, p.y]),
    shape: 'polygon',
    isPrimary: !layoutRegionsForZone(zone).length,
    visible: true,
    enabled: true,
  }
  const problem = store.saveZoneLayoutRegion(zone.id, region)
  if (problem) { notify(problem, { type: 'error' }); return }
  cancelAnnotationTool()
  notify('泡泡图已保存，可在进入房间后调整详情', { type: 'success' })
}
/** 画布采点期间（逐点描、重描、校准、测距、合并拆分剔除、标注绘制）收起浮层，避免遮挡画布点击。 */
const isBooleanTool = computed(() => tool.value === 'merge' || tool.value === 'split' || tool.value === 'subtract')
const pointCollecting = computed(() => measuring.value || !!tracing.value || !!sketching.value || calibrating.value || isBooleanTool.value || isAnnotationTool.value)
// 轮廓拖动保留开始时的草稿，提交或取消后方可操作历史。
const readOnly = computed(() => !!workspace.currentProject?.auditView)
const canBatchEdit = computed(() => !readOnly.value && (!authEnabled || auth.user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, auth.user.value?.userId).includes('EDIT')))
const historyBlocked = computed(() => store.canvasCartBusy || readOnly.value || !!geometryGuard.value || !!drag.value || !!tracing.value || !!sketching.value)
const undoDisabled = computed(() => historyBlocked.value || (columnCutting.value ? !columnPoints.value.length && !columnDrafts.value.length && !store.undoStack.length : !store.undoStack.length))
const redoDisabled = computed(() => historyBlocked.value || (columnCutting.value ? !columnPointRedo.value.length && !columnDraftRedo.value.length && !store.redoStack.length : !store.redoStack.length))
watch(readOnly, value => {
  if (!value) return
  cancelCalibration()
  cancelTrace()
  cancelSketch()
  cancelBoolean()
  cancelInteraction()
  resetAnnotationPolyPoints()
  tool.value = 'select'
})
watch(pointCollecting, collecting => {
  if (collecting) {
    layerMenuOpen.value = false
    clearMarqueeSelection()
  }
})
// 顶部只保留校准步骤；长度输入跟随两点中点，避免遮挡其他画布区域。
const calibrationInputAnchor = computed(() => {
  if (!calibrating.value || calibrationPoints.value.length !== 2 || !viewport.value.width || !viewport.value.height) return null
  const [a, b] = calibrationPoints.value
  const screen = toScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, scene.value.workingCoordinateSystem, camera.value)
  return {
    x: Math.max(130, Math.min(screen.x, Math.max(130, viewport.value.width - 130))),
    y: Math.max(8, Math.min(screen.y, Math.max(8, viewport.value.height - 120))),
  }
})
const labelTargetSpace = computed(() => scene.value.spaces.find(space => space.spaceId === labelZoneId.value) || null)
/** 仅已校准的矩形空间允许数值缩放；异形轮廓不能用外接矩形代替真实形状。 */
const labelDimensionEditable = computed(() => !!labelTargetSpace.value?.rectangleFrame && calibrated.value && !readOnly.value)
const labelDimensionHint = computed(() => {
  if (!calibrated.value) return '实际尺寸待校准：完成两点校准后可按毫米编辑开间与进深'
  if (!labelTargetSpace.value?.rectangleFrame) return '异形空间：开间与进深为包围盒参考值，请通过「编辑轮廓」调整真实形状'
  return ''
})
const labelNameSuggestions = computed(() => {
  const keyword = labelNameFilter.value.trim()
  const names = new Set<string>()
  for (const zone of store.zones) {
    const name = zone.name?.trim()
    if (name && (!keyword || name.includes(keyword))) names.add(name)
  }
  return [...names].slice(0, 8)
})
const categoryApi = useWorkspaceApi()
const categoryRules = ref(new Map<string, ProjectSpaceCategory>())
const categoryManager = ref<HTMLDialogElement | null>(null)
const addCategoryDialog = ref<HTMLDialogElement | null>(null)
const addCategoryInput = ref<HTMLInputElement | null>(null)
const addCategoryName = ref('')
const addCategoryError = ref('')
const addCategoryBusy = ref(false)
const addCategoryTargetZoneId = ref('')
const categoryToRemove = ref('')
const categoryError = ref('')
const categoryLoading = ref(false), archivingCategory = ref(false), savingCategory = ref(false)
const pendingCategoryName = ref('')
const categoryContext = computed(() => JSON.stringify([workspace.currentProjectId, auth.sessionGeneration.value]))
let categoryRequest = 0

const projectCategories = computed(() => {
  const available = new Map<string, ProjectSpaceCategory>()
  for (const rule of categoryRules.value.values()) {
    if (rule.available) available.set(rule.name, rule)
  }
  for (const zone of store.zones) {
    if (!isCustomDisplayCategory(zone.displayCategory)) continue
    const name = displayCategoryLabel(zone.displayCategory)
    if (!categoryRules.value.has(name) && !available.has(name)) {
      available.set(name, { name, generation: zone.displayCategoryGeneration, available: true, color: zone.displayCategoryColor })
    }
  }
  return [...available.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
})

function discardArchivedCategories() {
  let changed = false
  for (const zone of store.zones) {
    if (!isCustomDisplayCategory(zone.displayCategory)) continue
    const rule = categoryRules.value.get(displayCategoryLabel(zone.displayCategory))
    if (!rule || (rule.available && (rule.generation ?? undefined) === zone.displayCategoryGeneration)) continue
    clearDisplayCategory(zone)
    changed = true
  }
  if (changed) {
    store.spaceTemplateDirty = true
    store.saveLocal()
  }
}

async function loadProjectCategories() {
  const projectId = workspace.currentProjectId
  if (!projectId || !import.meta.client) return
  const request = ++categoryRequest
  const context = categoryContext.value
  categoryLoading.value = true
  try {
    const rules = await categoryApi.listSpaceCategories(projectId)
    if (request !== categoryRequest || context !== categoryContext.value) return
    categoryRules.value = new Map(rules.map(rule => [rule.name, rule]))
    categoryError.value = ''
    discardArchivedCategories()
  } catch (error) {
    if (request === categoryRequest) categoryError.value = error instanceof Error ? error.message : '分类列表加载失败'
  } finally {
    if (request === categoryRequest) categoryLoading.value = false
  }
}

watch(categoryContext, () => {
  categoryRequest++
  categoryRules.value = new Map()
  categoryError.value = ''
  categoryLoading.value = false
  categoryManager.value?.close()
  void loadProjectCategories()
}, { immediate: true })
watch(() => [store.workspaceId, store.canvasRevision], discardArchivedCategories)
watch(projectCategories, categories => {
  if (!categories.some(item => item.name === categoryToRemove.value)) categoryToRemove.value = categories[0]?.name || ''
}, { immediate: true })

function openCategoryManager() {
  if (!canBatchEdit.value) return
  categoryError.value = ''
  categoryToRemove.value = projectCategories.value[0]?.name || ''
  categoryManager.value?.showModal()
  void loadProjectCategories()
}

function applyProjectCategoryRule(rule: ProjectSpaceCategory) {
  categoryRequest++
  categoryLoading.value = false
  categoryRules.value.set(rule.name, rule)
  discardArchivedCategories()
}

async function archiveCategory() {
  const projectId = workspace.currentProjectId
  const name = categoryToRemove.value
  if (!projectId || !name || archivingCategory.value || categoryLoading.value || !canBatchEdit.value) return
  const context = categoryContext.value
  archivingCategory.value = true
  categoryError.value = ''
  try {
    const rule = await categoryApi.archiveSpaceCategory(projectId, name)
    if (context !== categoryContext.value) return
    applyProjectCategoryRule(rule)
    if (labelCategory.value === customDisplayCategory(name)) chooseLabelCategory(DEFAULT_FUNCTIONAL_ZONE)
    categoryManager.value?.close()
    notify(`已删除功能分区「${name}」，相关空间已回到「其他区」`, { type: 'success' })
  } catch (error) {
    if (context === categoryContext.value) categoryError.value = error instanceof Error ? error.message : '删除功能分区失败'
  } finally {
    archivingCategory.value = false
  }
}

const labelCategoryOptions = computed(() => displayCategoryOptions(projectCategories.value, labelCategory.value))

function displayCategoryPatch(value: string, color?: string | null): Partial<ZoneObject> {
  const projectCategory = projectCategories.value.find(rule => customDisplayCategory(rule.name) === value)
  return {
    displayCategory: value,
    displayCategoryColor: isCustomDisplayCategory(value) ? color || projectCategory?.color || allocateCustomCategoryColor(store.zones) : undefined,
    displayCategoryGeneration: projectCategory?.generation ?? undefined,
  }
}
function labelSwatchStyle(value: string) {
  const base = isCustomDisplayCategory(value)
    ? (value === labelCategory.value ? labelCategoryColor.value : null) || savedCustomCategoryColor(value, store.zones)
      || projectCategories.value.find(rule => customDisplayCategory(rule.name) === value)?.color || null
    : null
  const colors = spaceCategoryColor(value, base)
  return { background: colors.fill, borderColor: colors.stroke }
}
const labelEditAnchor = computed(() => {
  if (!labelEditing.value || !labelTargetSpace.value) return null
  const center = polygonCentroid(labelTargetSpace.value.designGeometry)
  if (!center) return null
  const screen = toScreen(center, scene.value.workingCoordinateSystem, camera.value)
  // 面板较原标签浮层更大：按面板半宽/高度钳制，避免贴近画布边缘时被裁切。
  return {
    x: Math.max(170, Math.min(screen.x, Math.max(170, viewport.value.width - 170))),
    y: Math.max(8, Math.min(screen.y, Math.max(8, viewport.value.height - 380))),
  }
})
const advancingLayout = ref(false)
const confirmingAll = ref(false)
const confirmingReviewId = ref<string | null>(null)
const overlapEnterDialog = ref<{ zoneId: string; zoneName: string; overlapNames: string[] } | null>(null)
const clearAllSpacesOpen = ref(false)
const clearAllSpacesBusy = ref(false)
const clearAllSpacesError = ref('')
const clearAllSpacesCancelButton = ref<HTMLButtonElement | null>(null)
interface GeometryGuardPending {
  title: string
  description: string
  rows: GeometryGuardRow[]
  confirmLabel: string
  variant: GeometryGuardVariant
  resolve: (decisions: Record<string, GeometryGuardDecision> | null) => void
}
const geometryGuard = ref<GeometryGuardPending | null>(null)
let reviewContextVersion = 0
watch([() => router.currentRoute.value.fullPath, () => workspace.currentFloorId, () => store.workspaceId, () => store.schemeToken, storageScope, readOnly, canBatchEdit], () => {
  reviewContextVersion++
  cancelGeometryGuard()
  if (drag.value?.rotation) cancelRotationDrag()
  advancingLayout.value = false
  confirmingAll.value = false
  confirmingReviewId.value = null
  overlapEnterDialog.value = null
  clearAllSpacesOpen.value = false
  clearAllSpacesBusy.value = false
  clearAllSpacesError.value = ''
  roomActionMenu.value = null
  spatialCanvas.value?.cancelMarquee()
  clearMarqueeSelection()
  notifyService.dismissScope('space-review')
}, { flush: 'sync' })
onBeforeUnmount(() => {
  reviewContextVersion++
  cancelGeometryGuard()
  window.removeEventListener('keydown', onClearAllSpacesKeydown, true)
  notifyService.dismissScope('space-review')
})

function cancelGeometryGuard() {
  const pending = geometryGuard.value
  if (!pending) return
  geometryGuard.value = null
  pending.resolve(null)
}
function resolveGeometryGuard(decisions: Record<string, GeometryGuardDecision>) {
  const pending = geometryGuard.value
  if (!pending) return
  geometryGuard.value = null
  pending.resolve(decisions)
}
function requestGeometryGuard(title: string, description: string, rows: GeometryGuardRow[], confirmLabel = '清空', variant: GeometryGuardVariant = 'per-row'): Promise<Record<string, GeometryGuardDecision> | null> {
  if (!rows.length && variant !== 'confirm') return Promise.resolve({})
  cancelGeometryGuard()
  return new Promise(resolve => {
    geometryGuard.value = { title, description, rows, confirmLabel, variant, resolve }
  })
}
function zoneGuardRow(zone: ZoneObject, note?: string): GeometryGuardRow | null {
  const content = zoneStructuralContent(zone, store.objects, store.cart)
  return hasStructuralContent(content) ? { zoneId: zone.id, zoneName: zone.name, content, note } : null
}
function guardDecisionsBy(decisions: Record<string, GeometryGuardDecision>, decision: GeometryGuardDecision) {
  return Object.entries(decisions).filter(([, value]) => value === decision).map(([id]) => id)
}

function submittedReviewProblems() {
  const submittedZones = store.zones
  return submittedZones.flatMap(zone => {
    const reason = zoneLayoutProblem(zone, submittedZones)
    return reason ? [{ spaceId: zone.id, spaceName: zone.name, reason }] : []
  })
}

function advanceGeometrySnapshot() {
  // Waiting for background review can update the confirmation and revision without editing any space.
  return JSON.stringify(store.zones.map(({ reviewConfirmation, confirmed, confirmedAt, ...geometry }) => geometry))
}

const enterRoomBlocker = computed(() => selectedId.value ? enterRoomBlockerFor(selectedId.value) : '请先在画布或右侧列表中选择一个空间')
function enterRoomBlockerFor(zoneId: string) {
  return interactionBlocker.value || withCalibrationHint(store.zoneLayoutBlocker(zoneId))
}
const roomActionMenu = ref<{ zoneId: string; x: number; y: number } | null>(null)
const roomActionZone = computed(() => store.zones.find(zone => zone.id === roomActionMenu.value?.zoneId) || null)
function onSpaceContextMenu(payload: { spaceId: string; clientX: number; clientY: number }) {
  if (!store.zones.some(zone => zone.id === payload.spaceId)) return
  clearMarqueeSelection()
  selectedId.value = payload.spaceId
  labelEditing.value = false
  roomActionMenu.value = { zoneId: payload.spaceId, x: payload.clientX, y: payload.clientY }
}
async function onRoomAction(action: 'enter' | 'edit' | 'copy' | 'paste' | 'lock' | 'placeholder') {
  const zoneId = roomActionMenu.value?.zoneId
  const zone = roomActionZone.value
  roomActionMenu.value = null
  if (!zoneId || !zone) return
  if ((action === 'edit' || action === 'paste') && zone.locked) {
    notify('已锁定，请先解锁', { type: 'warning' })
    return
  }
  if (action === 'enter') { await onEnterRoomById(zoneId); return }
  if (action === 'edit') {
    if (readOnly.value) { notify('当前为只读查看模式', { type: 'warning' }); return }
    selectedId.value = zoneId
    cancelMeasure()
    cancelCalibration()
    tool.value = 'edit'
    return
  }
  if (action === 'copy') {
    const problem = store.copyRoomLayout(zoneId)
    notify(problem || `已复制「${zone.name}」的整组家具、相对排版和已有选品；右键目标房间即可粘贴`, { type: problem ? 'warning' : 'success' })
    return
  }
  if (action === 'paste') {
    const previousRoute = router.currentRoute.value.fullPath
    const problem = store.beginRoomLayoutPaste(zoneId)
    if (problem) { notify(problem, { type: 'warning' }); return }
    await onEnterRoomById(zoneId)
    if (router.currentRoute.value.fullPath === previousRoute && !overlapEnterDialog.value) store.cancelRoomLayoutPaste()
    return
  }
  if (action === 'lock') {
    const problem = store.setZoneLocked(zoneId, !zone.locked)
    notify(problem || `${zone.locked ? '已解锁' : '已锁定'}「${zone.name}」，可撤销`, { type: problem ? 'warning' : 'success' })
    return
  }
  notify('暂未开放', { type: 'info' })
}

async function proceedEnterRoom(zoneId: string) {
  if (!zoneId || advancingLayout.value || confirmingAll.value || confirmingReviewId.value) return
  if (enterRoomBlockerFor(zoneId)) { notify(enterRoomBlockerFor(zoneId)!, { type: 'warning' }); return }
  if (readOnly.value) {
    const entryBlocker = store.zoneEntryBlocker(zoneId)
    if (entryBlocker) { notify(withCalibrationHint(entryBlocker) || entryBlocker, { type: 'warning' }); return }
    await router.push(productSchemeRoute(workspace.currentFloorId, zoneId, route.query))
    return
  }

  const context = reviewContextVersion
  const geometry = advanceGeometrySnapshot()
  advancingLayout.value = true
  try {
    await store.waitForFloorSync(store.workspaceId)
    if (context !== reviewContextVersion) return
    const currentBlocker = enterRoomBlockerFor(zoneId)
    if (currentBlocker) { notify(currentBlocker, { type: 'warning' }); return }
    if (advanceGeometrySnapshot() !== geometry) { notify('画布已有后续编辑，请重新点击进入房间'); return }
    const targetZone = store.zones.find(zone => zone.id === zoneId)
    if (!targetZone) { notify('空间不存在或已被删除', { type: 'warning' }); return }
    if (targetZone.reviewConfirmation?.status !== 'CONFIRMED' || zoneLayoutProblem(targetZone)) {
      const confirmed = await store.confirmSpaceReview(zoneId, 'SYSTEM_AUTO')
      if (context !== reviewContextVersion) return
      if (!confirmed) { notify('画布已有后续编辑，请重新点击进入房间'); return }
    }
    if (store.zoneEntryBlocker(zoneId)) {
      notify(withCalibrationHint(store.zoneEntryBlocker(zoneId)) || '当前空间暂不可进入房间', { type: 'warning' })
      return
    }
    await router.push(productSchemeRoute(workspace.currentFloorId, zoneId, route.query))
  } catch (cause) {
    if (context === reviewContextVersion) notifyReviewFailure(cause instanceof Error ? cause.message : '进入房间核验失败，请稍后重试')
  } finally {
    if (context === reviewContextVersion) advancingLayout.value = false
  }
}

async function onEnterRoom() {
  if (selectedId.value) await onEnterRoomById(selectedId.value)
}

async function onEnterRoomById(zoneId: string) {
  if (!zoneId || advancingLayout.value || confirmingAll.value || confirmingReviewId.value) return
  const blocker = enterRoomBlockerFor(zoneId)
  if (blocker) { notify(blocker, { type: 'warning' }); return }
  const overlapNames = overlapNamesByZone.value.get(zoneId) || []
  if (overlapNames.length) {
    const zone = zones.value.find(item => item.id === zoneId)
    overlapEnterDialog.value = { zoneId, zoneName: zone?.name || '当前空间', overlapNames }
    return
  }
  await proceedEnterRoom(zoneId)
}

async function confirmEnterOverlappingRoom() {
  const pending = overlapEnterDialog.value
  overlapEnterDialog.value = null
  if (pending) await proceedEnterRoom(pending.zoneId)
}

function closeOverlapEnterDialog() {
  overlapEnterDialog.value = null
  store.cancelRoomLayoutPaste()
}
function onEnterProductCanvas() {
  const floorId = workspace.currentFloorId
  router.push({ path: '/product-canvas', query: floorId ? { floorId } : {} })
}

async function onAdvanceLayout() {
  if (advancingLayout.value || confirmingAll.value || confirmingReviewId.value) return
  if (advanceBlocker.value) { notify(advanceBlocker.value, { type: 'warning' }); return }
  if (readOnly.value) { advance(); return }

  const context = reviewContextVersion
  const geometry = advanceGeometrySnapshot()
  advancingLayout.value = true
  try {
    await store.waitForFloorSync(store.workspaceId)
    if (context !== reviewContextVersion) return
    if (advanceBlocker.value) { notify(advanceBlocker.value, { type: 'warning' }); return }
    if (advanceGeometrySnapshot() !== geometry) { notify('画布已有后续编辑，请重新点击进入排版'); return }
    if (store.pendingReviewZones.length > 0) {
      const localProblems = submittedReviewProblems()
      const result = await store.confirmAllSpaceReviews('SYSTEM_AUTO')
      if (context !== reviewContextVersion) return
      if (!result) { notify('画布已有后续编辑，请重新点击进入排版'); return }
      if (result.canvasChanged || result.failed.length || store.layoutEntryBlocker) {
        showReviewSummary(result, localProblems)
        return
      }
    }
    if (advanceBlocker.value) { notify(advanceBlocker.value, { type: 'warning' }); return }
    advance()
  } catch (cause) {
    if (context === reviewContextVersion) notifyReviewFailure(cause instanceof Error ? cause.message : '自动复核失败，请稍后重试')
  } finally {
    if (context === reviewContextVersion) advancingLayout.value = false
  }
}
/** 页脚按钮的交互阻塞（校准/描边中）。 */
const interactionBlocker = computed(() => {
  if (calibrating.value) return '正在两点校准：在底图上选两个端点并输入实际长度后即可继续'
  if (columnCutting.value) return '请先完成或取消区域剔除'
  if (measuring.value) return '请先退出测距'
  if (tracing.value || sketching.value) return '请先保存或取消当前描边/画区'
  if (isAnnotationTool.value) return '请先完成或取消当前标注'
  if (drag.value || isBooleanTool.value) return '请先完成当前轮廓编辑'
  return null
})
/** 未校准优先指向尺寸校准。 */
function withCalibrationHint(blocker: string | null) {
  return blocker?.includes('待校准') ? blocker + '，请先用工具条「尺寸校准」确认图纸尺寸比例' : blocker
}
const advanceBlocker = computed(() => interactionBlocker.value || withCalibrationHint(readOnly.value ? store.layoutEntryBlocker : store.layoutBlocker))
const completedReviewCount = computed(() => Math.max(0, zones.value.length - store.pendingReviewZones.length))
const geometryProblems = computed(() => new Map(zones.value.map(zone => [zone.id, zoneGeometryProblem(zone)])))
const overlapNamesByZone = computed(() => new Map(zones.value.map(zone => [zone.id, zoneOverlapNames(zone, zones.value)])))
const problemSpaceIds = computed(() => zones.value.filter(zone => !!geometryProblems.value.get(zone.id) || !!(overlapNamesByZone.value.get(zone.id)?.length)).map(zone => zone.id))
function reviewSource(zone: ZoneObject) {
  return zone.reviewConfirmation?.status === 'CONFIRMED' ? zone.reviewConfirmation.confirmSource || 'MANUAL' : null
}
const reviewActionBlocked = computed(() => store.canvasCartBusy || !!confirmingReviewId.value || confirmingAll.value || advancingLayout.value || !!interactionBlocker.value)
const toolbarBatchDeleteCount = computed(() => showOutline.value && !readOnly.value && canBatchEdit.value && marqueeSelectedIds.value.length >= 2 ? marqueeSelectedIds.value.length : 0)
const toolbarBatchDeleteDisabled = computed(() => reviewActionBlocked.value || !canBatchEdit.value)
async function confirmReview(zone: ZoneObject) {
  if (readOnly.value || reviewActionBlocked.value) return
  const context = reviewContextVersion
  confirmingReviewId.value = zone.id
  try {
    const applied = await store.confirmSpaceReview(zone.id)
    if (context !== reviewContextVersion) return
    if (applied) notify(`已确认「${zone.name}」空间复核`, { type: 'success' })
    else notify('画布已有后续编辑，请重新复核', { type: 'warning' })
  } catch (cause) {
    if (context === reviewContextVersion) notifyReviewFailure(cause instanceof Error ? cause.message : '复核确认失败，请稍后重试')
  } finally {
    if (context === reviewContextVersion) confirmingReviewId.value = null
  }
}
async function confirmAllReviews() {
  if (readOnly.value || reviewActionBlocked.value) return
  const context = reviewContextVersion
  confirmingAll.value = true
  try {
    // 使用与送审相同的已提交轮廓，排除画布预览及请求期间的新编辑。
    const localProblems = submittedReviewProblems()
    const result = await store.confirmAllSpaceReviews('MANUAL')
    if (context !== reviewContextVersion) return
    if (!result) { notify('画布已有后续编辑，请重新复核', { type: 'warning' }); return }
    showReviewSummary(result, localProblems)
  } catch (cause) {
    if (context === reviewContextVersion) notifyReviewFailure(cause instanceof Error ? cause.message : '一键复核失败，请稍后重试')
  } finally {
    if (context === reviewContextVersion) confirmingAll.value = false
  }
}
function notifyReviewFailure(message: string) {
  notify(message, { type: 'error', duration: 12000, placement: 'canvas-center' })
}

function showReviewSummary(
  result: NonNullable<Awaited<ReturnType<typeof store.confirmAllSpaceReviews>>>,
  localProblems: ReturnType<typeof submittedReviewProblems>,
) {
  const summary = formatConfirmAllReviewMessage(result, localProblems)
  if (result.canvasChanged) {
    notify(`送审版本：${summary}；画布已有后续编辑，请重新复核`, { type: 'warning' })
  } else if (result.failed.length || localProblems.length) {
    notifyReviewFailure(summary)
  } else {
    notify(summary, { type: 'success' })
  }
}

function renameRoom(zoneId: string, name: string) {
  if (readOnly.value) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (zone?.locked) { notify('已锁定，请先解锁后再重命名', { type: 'warning' }); return }
  if (!zone || !name || name === zone.name) return
  store.updateObject(zone.id, { name } as Partial<ZoneObject>)
  notify(`已重命名为「${name}」`, { type: 'success' })
}
async function renameRooms(items: Array<{ zoneId: string; name: string }>) {
  if (readOnly.value || reviewActionBlocked.value) return false
  const context = batchSelectionContext.value
  const { renamed, skippedLocked, problem } = await store.renameZones(items)
  if (context !== batchSelectionContext.value) return false
  if (problem) { notifyReviewFailure(problem); return false }
  if (renamed && skippedLocked) notify(`已批量重命名 ${renamed} 个空间，跳过 ${skippedLocked} 个锁定空间`, { type: 'warning' })
  else if (renamed) notify(`已批量重命名 ${renamed} 个空间`, { type: 'success' })
  else if (skippedLocked) notify('已锁定，请先解锁后再重命名空间', { type: 'warning' })
  return renamed > 0
}
const batchSelectionContext = computed(() => JSON.stringify([route.fullPath, workspace.currentFloorId, store.workspaceId, storageScope.value]))
const pendingCount = computed(() => store.pendingReviewZones.length)
const manualReviewCount = computed(() => store.zones.filter(zone => reviewSource(zone) !== 'MANUAL'
  || zone.reviewUnit !== 'mm' || geometryProblems.value.get(zone.id)).length)
const imageUrl = computed(() => props.localUnderlayUrl || sameOriginAssetUrl(store.floorPlan?.previewUrl || store.floorPlan?.referenceImageUrl || store.floorPlan?.imageUrl || ''))
const isExample = computed(() => store.zones.some(zone => zone.evidenceKind === 'DEMO'))


const imageReady = computed(() => !!imageUrl.value && scene.value.underlays.length > 0)
const showTraceGuide = computed(() => !readOnly.value && entryMode.value === 'trace' && !traceGuideDismissed.value && !!imageUrl.value)
const originalGeometries = computed(() => !showOriginal.value ? [] : store.zones.filter(zone => zone.sourcePolygon?.length).map(zone => geometryForZone({
  ...zone, polygon: zone.sourcePolygon!.map(([x, y]) => [x * (zone.reviewUnit === 'mm' ? zone.mmPerSourceUnit || 1 : 1), y * (zone.reviewUnit === 'mm' ? zone.mmPerSourceUnit || 1 : 1)]),
})))
const scaleWidth = computed(() => 2000 * camera.value.zoom)
const zoomPercent = computed(() => Math.round(camera.value.zoom / fittedZoom.value * 100))
const scaleDragHint = computed(() => {
  const draft = drag.value
  if ((!draft?.cornerScale && !draft?.uniformScale) || !draft.initial || !scalePointer.value || !calibrated.value) return null
  const initial = draft.initial, current = draft.polygon
  if (initial.length < 3 || current.length !== initial.length) return null
  const rectangle = initial.length === 4 && !!scene.value.spaces.find(space => space.spaceId === draft.zoneId)?.rectangleFrame
  const length = (ring: Array<[number, number]>, index: number) => Math.hypot(ring[(index + 1) % ring.length]![0] - ring[index]![0], ring[(index + 1) % ring.length]![1] - ring[index]![1])
  const bounds = (ring: Array<[number, number]>) => {
    const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
    return { width: Math.max(...xs) - Math.min(...xs), depth: Math.max(...ys) - Math.min(...ys) }
  }
  const initialBounds = bounds(initial), currentBounds = bounds(current)
  if (!(initialBounds.width > 0) || !(initialBounds.depth > 0)) return null
  const percent = Math.round(currentBounds.width / initialBounds.width * 100)
  const width = rectangle ? length(current, 0) : currentBounds.width
  const depth = rectangle ? length(current, 1) : currentBounds.depth
  const screen = toScreen(scalePointer.value, scene.value.workingCoordinateSystem, camera.value)
  const isUniform = !!draft.uniformScale
  return {
    text: `${isUniform ? `等比缩放 ${percent}%` : '缩放'} · ${Math.round(width).toLocaleString()} × ${Math.round(depth).toLocaleString()} mm`,
    style: {
      left: Math.max(8, Math.min(screen.x + 16, Math.max(8, viewport.value.width - 270))) + 'px',
      top: Math.max(8, Math.min(screen.y + 16, Math.max(8, viewport.value.height - 58))) + 'px',
    },
  }
})
const scaleOriginalRing = computed(() => (drag.value?.cornerScale || drag.value?.uniformScale) && scalePointer.value ? drag.value.initial || null : null)
const dimensionEditStyle = computed(() => {
  const editing = dimensionEditing.value
  if (!editing) return {}
  return {
    left: Math.max(8, Math.min(editing.screen.x - 75, Math.max(8, viewport.value.width - 220))) + 'px',
    top: Math.max(8, Math.min(editing.screen.y + 14, Math.max(8, viewport.value.height - 64))) + 'px',
  }
})

/** 拖拽旋转时跟随指针的角度气泡（飞书式）。 */
const rotateDragHint = computed(() => {
  const draft = drag.value
  if (!draft?.rotation || !rotatePointer.value) return null
  const screen = toScreen(rotatePointer.value, scene.value.workingCoordinateSystem, camera.value)
  const angle = Math.round(draft.rotation.angle * 100) / 100
  return {
    text: `${angle}°${shiftPressed.value ? ' · 15° 步进' : ''}`,
    style: {
      left: Math.max(8, Math.min(screen.x + 16, Math.max(8, viewport.value.width - 120))) + 'px',
      top: Math.max(8, Math.min(screen.y + 16, Math.max(8, viewport.value.height - 40))) + 'px',
    },
  }
})

watch(tool, (value, previous) => {
  if (value !== 'select') clearMarqueeSelection()
  if (value === 'edit' && selected.value?.locked) {
    tool.value = 'select'
    notify('已锁定，请先解锁后再编辑轮廓', { type: 'warning' })
    return
  }
  closeLabelEdit()
  pointHover.value = null
  booleanPicks.value = []
  if (previous === 'subtract' && value !== 'subtract') {
    columnPoints.value = []
    columnPointRedo.value = []
    columnDrafts.value = []
    columnDraftRedo.value = []
  }
  if (value !== 'edit') { selectedVertex.value = null; closeDimensionEdit(); axisGuides.value = null }
})
watch(selectedId, id => {
  closeLabelEdit()
  if (id && store.activeZoneId !== id) store.setActiveZone(id)
})
watch(() => store.activeZoneId, id => {
  if (id && id !== selectedId.value && store.zones.some(zone => zone.id === id)) selectSpace(id)
})
watch(() => store.zones.map(zone => `${zone.id}:${!!zone.locked}`).join(','), () => {
  if (!store.zones.some(zone => zone.id === selectedId.value)) selectedId.value = store.zones.find(zone => zone.id === store.activeZoneId)?.id || store.zones[0]?.id || null
  if (marqueeSelectedIds.value.length) {
    const validIds = new Set(store.zones.filter(zone => !zone.locked).map(zone => zone.id))
    const retained = marqueeSelectedIds.value.filter(id => validIds.has(id))
    if (retained.length !== marqueeSelectedIds.value.length) marqueeSelectedIds.value = retained
  }
  if (focusedZoneId.value && !store.zones.some(zone => zone.id === focusedZoneId.value)) focusedZoneId.value = null
  if (tracing.value && !store.zones.some(zone => zone.id === tracing.value?.zoneId)) cancelTrace()
}, { immediate: true })
watch(() => store.floorPlan?.analysisId, () => {
  cancelTrace()
  cancelCalibration()
  nextTick(fit)
}, { immediate: true })
watch(imageUrl, (url) => {
  pixelBounds.value = null
  if (!url) return
  const image = new Image()
  image.onload = () => {
    if (url !== imageUrl.value) return
    // Pixel fallback is only safe for an explicitly pixel-based source, or a local uploaded image without a plan.
    const unit = store.floorPlan?.unitResolution as { canonicalUnit?: string } | null
    if (usingLocalUnderlay.value || unit?.canonicalUnit === 'px') pixelBounds.value = { minX: 0, minY: 0, maxX: image.naturalWidth, maxY: image.naturalHeight }
    nextTick(fit)
  }
  image.src = url
}, { immediate: true })

/** auto：初始/重识别时的默认适配；selected：把选中的房间适配到屏幕；all：显示整张画布全貌。 */
function fit(target: 'auto' | 'selected' | 'all' = 'auto') {
  if (!viewport.value.width || !viewport.value.height) return
  const useSelected = target === 'selected' || (target === 'auto' && !!focusedZoneId.value)
  const selectedBounds = useSelected && selectedSpace.value ? polygonBounds(selectedSpace.value.designGeometry) : null
  const padding = selectedBounds ? Math.max(600, Math.max(selectedBounds.maxX - selectedBounds.minX, selectedBounds.maxY - selectedBounds.minY) * 0.12) : 0
  const blankManual = !store.floorPlan && !zones.value.length && !scene.value.underlays.length
  const bounds = selectedBounds ? { minX: selectedBounds.minX - padding, minY: selectedBounds.minY - padding, maxX: selectedBounds.maxX + padding, maxY: selectedBounds.maxY + padding } : blankManual ? { minX: 0, minY: 0, maxX: 12000, maxY: 8000 } : reviewSceneBounds(scene.value)
  camera.value = fitCameraToBoundsBySystem(bounds, viewport.value.width, viewport.value.height, scene.value.workingCoordinateSystem, viewport.value.width > 800 ? 72 : 50)
  fittedZoom.value = camera.value.zoom
  cameraTouched.value = false
}
function onCameraUpdate(value: CameraTransform) {
  cameraTouched.value = true
  closeLabelEdit()
  camera.value = value
}
function onViewport(size: { width: number; height: number }) {
  const previous = viewport.value
  viewport.value = size
  if (!previous.width || !previous.height) fit()
  // The first fit may have run on a tiny/transient viewport; recover once the canvas grows,
  // but never override a camera the user already panned or zoomed.
  else if (!cameraTouched.value && !drag.value && size.width * size.height > previous.width * previous.height * 1.4) fit()
  else camera.value = { ...camera.value, panX: camera.value.panX + (size.width - previous.width) / 2, panY: camera.value.panY + (size.height - previous.height) / 2 }
}
function zoom(factor: number, anchor = { x: viewport.value.width / 2, y: viewport.value.height / 2 }) {
  if (drag.value) return
  closeLabelEdit()
  cameraTouched.value = true
  // 缩放范围与共享滑块统一：适屏倍率的 10%–500%（PR #41 评审）
  const next = Math.max(Math.max(0.00001, fittedZoom.value * CANVAS_ZOOM_MIN_PERCENT / 100), Math.min(fittedZoom.value * CANVAS_ZOOM_MAX_PERCENT / 100, camera.value.zoom * factor))
  const ratio = next / camera.value.zoom
  camera.value = { zoom: next, panX: anchor.x - (anchor.x - camera.value.panX) * ratio, panY: anchor.y - (anchor.y - camera.value.panY) * ratio }
}
function setZoomPercent(percent: number) {
  if (!fittedZoom.value) return
  if (Number.isFinite(percent)) zoom(fittedZoom.value * percent / 100 / camera.value.zoom)
}
function selectSpace(id: string) {
  if (tracing.value || columnCutting.value || isAnnotationTool.value) return
  if (isBooleanTool.value) { pickBooleanZone(id); return }
  clearMarqueeSelection()
  openAnnotationPopover.value = null
  selectedId.value = id
}
/** 画布拖框松手：只接受仍存在且未锁定的空间。 */
function onMarqueeSelect(ids: string[]) {
  if (!showOutline.value || tracing.value || columnCutting.value) return
  const enclosed = new Set(ids)
  const selected = store.zones.filter(zone => !zone.locked && enclosed.has(zone.id)).map(zone => zone.id)
  const skipped = store.zones.filter(zone => zone.locked && enclosed.has(zone.id)).length
  marqueeSelectedIds.value = selected
  closeLabelEdit()
  selectedId.value = selected.length === 1 ? selected[0]! : null
  if (skipped && !readOnly.value) notify(`框选已跳过 ${skipped} 个锁定空间`, { type: 'warning' })
}
/** 合并/拆分/剔除：两次点选两个空间后调用 store 布尔动作，失败给出具体原因且不改动数据。 */
function startBoolean(mode: 'merge' | 'split' | 'subtract') {
  if (readOnly.value || (tool.value === mode && !columnCutting.value)) return
  notifyService.dismissScope('space-review')
  cancelCalibration()
  cancelMeasure()
  cancelTrace()
  if (sketching.value) cancelSketch()
  drag.value = null
  booleanPicks.value = []
  columnPoints.value = []
  columnPointRedo.value = []
  columnDrafts.value = []
  columnDraftRedo.value = []
  if (mode === 'subtract') subtractMode.value = 'zones'
  tool.value = mode
}
function cancelBoolean() {
  pointHover.value = null
  booleanPicks.value = []
  columnPoints.value = []
  columnPointRedo.value = []
  columnDrafts.value = []
  columnDraftRedo.value = []
  if (isBooleanTool.value) tool.value = 'select'
}
function exitEditMode() {
  drag.value = null
  scalePointer.value = null
  rotatePointer.value = null
  selectedVertex.value = null
  axisGuides.value = null
  if (tool.value === 'edit') tool.value = 'select'
}

function startColumnCutout() {
  if (readOnly.value || columnCutting.value) return
  cancelMeasure()
  notifyService.dismissScope('space-review')
  cancelCalibration()
  cancelTrace()
  if (sketching.value) cancelSketch()
  drag.value = null
  booleanPicks.value = []
  subtractMode.value = 'columns'
  tool.value = 'subtract'
  columnDrafts.value = []
  columnDraftRedo.value = []
  columnPoints.value = []
  columnPointRedo.value = []
  focusedZoneId.value = null
  showUnderlay.value = true
  cameraTouched.value = false
  nextTick(fit)
}
function cancelColumnCutout() {
  pointHover.value = null
  columnPoints.value = []
  columnPointRedo.value = []
  columnDrafts.value = []
  columnDraftRedo.value = []
  if (columnCutting.value) tool.value = 'select'
}
function finishColumnDraft() {
  if (columnPoints.value.length < 3) { notify('当前柱形至少需要三个顶点，请继续点击连线'); return false }
  const polygon = columnPoints.value.map((point): [number, number] => [point.x, calibrated.value ? -point.y : point.y])
  const problem = ringProblem(polygon)
  if (problem) { notify('柱形未闭合：' + problem); return false }
  columnDrafts.value.push(columnPoints.value.map(point => ({ ...point })))
  columnPoints.value = []
  pointHover.value = null
  columnPointRedo.value = []
  columnDraftRedo.value = []
  return true
}
function addColumnPoint(point: ReviewPoint) {
  const first = columnPoints.value[0]
  if (first && columnPoints.value.length >= 3 && Math.hypot(point.x - first.x, point.y - first.y) * camera.value.zoom < 8) {
    finishColumnDraft()
    return
  }
  const previous = columnPoints.value.at(-1)
  const next = snapChainPoint(columnPoints.value, point)
  if (previous && Math.hypot(next.x - previous.x, next.y - previous.y) * camera.value.zoom < 3) return
  columnPoints.value.push({ ...next })
  columnPointRedo.value = []
  columnDraftRedo.value = []
}
function undoColumnDraft() {
  pointHover.value = null
  const point = columnPoints.value.pop()
  if (point) { columnPointRedo.value.push(point); return }
  const last = columnDrafts.value.pop()
  if (last) columnDraftRedo.value.push(last)
}
function redoColumnDraft() {
  pointHover.value = null
  const draft = columnDraftRedo.value.pop()
  if (draft) { columnDrafts.value.push(draft); return }
  const point = columnPointRedo.value.pop()
  if (point) columnPoints.value.push(point)
}
async function applyColumnCutout() {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value) return
  if (columnPoints.value.length && !finishColumnDraft()) return
  if (!columnDrafts.value.length) return
  const columns = columnDrafts.value.map(ring => ring.map((point): [number, number] => [point.x, calibrated.value ? -point.y : point.y]))
  const plan = planColumnCutouts(store.zones, columns)
  if ('problem' in plan) { notify('剔除未应用：' + plan.problem); return }
  const affected = plan.changes
    .map(change => store.zones.find(zone => zone.id === change.zoneId))
    .filter((zone): zone is ZoneObject => !!zone)
  const rows = affected
    .map(zone => zoneGuardRow(zone))
    .filter((row): row is GeometryGuardRow => !!row)
  const context = reviewContextVersion
  const decisions = await requestGeometryGuard(
    '柱形剔除会改变空间面积',
    '以下空间位于柱形剔除范围内且已有结构类对象。请为每个空间选择「撤销」（保持原轮廓与对象）或「清空」（应用剔除并清空该空间的结构类对象）；未列出的空间将自动完成剔除。',
    rows,
  )
  if (context !== reviewContextVersion) return
  if (decisions === null) { notify('已取消本次柱形剔除，空间与对象保持不变'); return }
  const excluded = guardDecisionsBy(decisions, 'undo')
  const clearIds = guardDecisionsBy(decisions, 'clear')
  const result = await store.cutColumnsFromZones(columns, excluded, clearIds)
  if ('problem' in result) { notify('剔除未应用：' + result.problem, { type: 'error' }); return }
  const zoneCount = result.zoneIds.length
  const undoCount = excluded.length
  cancelColumnCutout()
  if (zoneCount || undoCount) {
    const suffix = [
      undoCount ? `已保留 ${undoCount} 个空间原轮廓与对象` : '',
      clearIds.length ? `已清空 ${clearIds.length} 个空间的结构类对象` : '',
    ].filter(Boolean).join('，')
    notify(zoneCount
      ? `已从 ${zoneCount} 个空间剔除相交区域${suffix ? '；' + suffix : ''}，可撤销或恢复`
      : `已撤销 ${undoCount} 个空间的柱形剔除，原轮廓与对象保持不变`)
  }
}
function booleanZoneName(id: string) {
  return store.zones.find(zone => zone.id === id)?.name || ''
}
async function pickBooleanZone(id: string) {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value) return
  const first = booleanPicks.value[0]
  if (!first) {
    booleanPicks.value = [id]
    selectedId.value = id
    return
  }
  const mode = tool.value as 'merge' | 'split' | 'subtract'
  const firstName = booleanZoneName(first)
  if (first === id) {
    const message = mode === 'merge'
      ? `「${firstName}」已经是保留空间。请点击另一个要并入它的空间。`
      : mode === 'split'
        ? `已选中「${firstName}」，请点击另一个与它重叠的空间进行拆分。`
        : `已选中「${firstName}」，请点击另一个与它重叠的空间取交集。`
    notify(message, { type: 'warning' })
    return
  }
  const secondName = booleanZoneName(id)
  const context = reviewContextVersion
  if (mode === 'merge') {
    const keep = store.zones.find(zone => zone.id === first)
    const drop = store.zones.find(zone => zone.id === id)
    if (!keep || !drop) { booleanPicks.value = []; return }
    if (keep.reviewUnit !== drop.reviewUnit) {
      booleanPicks.value = []
      notify('无法合并：两个空间的单位基准不一致，请先完成尺寸校准', { type: 'error' })
      return
    }
    // 先校验两个空间是否相连且可并成单一轮廓，再检查是否有家具等内容；不相连时不弹出内容弹窗。
    const merged = unionRings(zoneRing(keep), zoneRing(drop))
    if ('problem' in merged) {
      booleanPicks.value = []
      notify('无法合并：' + merged.problem, { type: 'error' })
      return
    }
    const rows = [keep, drop]
      .map(zone => zoneGuardRow(zone))
      .filter((row): row is GeometryGuardRow => !!row)
    const decisions = await requestGeometryGuard(
      '合并空间将清空两个空间的内容',
      `合并后仅保留「${firstName}」，「${secondName}」将被删除。以下仅列出有待清空内容的空间；点击「清空」将清空这些空间内的家具、商品、购物车、障碍、泡泡区、通道和设施并完成合并，批注、箭头和参考图保留；点击「撤销」则两个空间保持不变。`,
      rows,
      '清空',
      'merge',
    )
    if (context !== reviewContextVersion) return
    if (decisions === null) { booleanPicks.value = []; notify('已取消本次合并，空间与对象保持不变'); return }
    const clearRequested = rows.length > 0 && Object.values(decisions).some(decision => decision === 'clear')
    if (rows.length && !clearRequested) { booleanPicks.value = []; notify('已撤销本次合并，空间与对象保持不变'); return }
    const problem = await store.mergeZones(first, id, clearRequested ? [first, id] : [])
    booleanPicks.value = []
    if (problem) { notify('无法合并：' + problem, { type: 'error' }); return }
    tool.value = 'select'
    selectedId.value = first
    const clearedMessage = clearRequested
      ? '两个空间的家具、商品、购物车、障碍、泡泡区、通道和设施已清空'
      : '两个空间没有需要清空的结构内容'
    notify(`已将「${secondName}」并入「${firstName}」，「${secondName}」已删除；${clearedMessage}，批注、箭头和参考图已保留；复核与排版需重新确认，可撤销`, { type: 'success' })
    return
  }
  if (mode === 'subtract') {
    const rooms = [first, id].map(zoneId => store.zones.find(zone => zone.id === zoneId))
    const [a, b] = rooms
    if (!a || !b) { booleanPicks.value = []; return }
    const blocked = store.zoneLockedProblem(a.id, '剔除空间') || store.zoneLockedProblem(b.id, '剔除空间')
    const intersection = intersectRings(zoneRing(a), zoneRing(b))
    const problem = blocked || (a.reviewUnit !== b.reviewUnit ? '两个空间的单位基准不一致，请先完成尺寸校准' : null)
      || ('problem' in intersection ? intersection.problem : null)
    if (problem) { booleanPicks.value = []; notify('无法剔除：' + problem, { type: 'error' }); return }
    const rows = [a, b].map(zone => ({ zoneId: zone.id, zoneName: zone.name, content: zoneStructuralContent(zone, store.objects, store.cart) }))
    const decisions = await requestGeometryGuard(
      '只保留两空间的交集',
      '原两个空间及所属家具、标注和选品将删除，交集会另存为新空间。操作完成后可撤销。',
      rows, '保留交集', 'merge',
    )
    if (context !== reviewContextVersion) return
    if (!decisions || !Object.values(decisions).includes('clear')) { booleanPicks.value = []; return }
  }
  if (mode === 'split') {
    let clearIds: string[] = []
    let refreshed = false
    while (true) {
      const splitFirst = store.zones.find(zone => zone.id === first)
      const splitSecond = store.zones.find(zone => zone.id === id)
      if (!splitFirst || !splitSecond) { booleanPicks.value = []; notify('待拆分的空间已变化，请重新选择', { type: 'warning' }); return }
      const lockedProblem = store.zoneLockedProblem(splitFirst.id, '拆分空间') || store.zoneLockedProblem(splitSecond.id, '拆分空间')
      if (lockedProblem) { booleanPicks.value = []; notify('无法拆分：' + lockedProblem, { type: 'error' }); return }
      const geometry = planSplitGeometry(splitFirst, splitSecond)
      if ('problem' in geometry) { booleanPicks.value = []; notify('无法拆分：' + geometry.problem, { type: 'error' }); return }
      const rows = [splitFirst, splitSecond].map(zone => zoneGuardRow(zone)).filter((row): row is GeometryGuardRow => !!row)
      if (!rows.length && !refreshed) break
      const revision = store.canvasRevision
      const objects = store.objects
      const cart = store.cart
      const description = rows.length
        ? '点击「清空」将清空以下空间的结构类内容并完成拆分，批注、箭头和参考图保留。'
        : '两个空间当前没有需要清空的结构内容。请确认是否继续拆分。'
      const decisions = await requestGeometryGuard(
        rows.length ? '拆分空间将清空空间内容' : '确认拆分空间',
        refreshed ? '画布内容已更新，请核对最新明细。' + description : description,
        rows,
        rows.length ? '清空' : '继续拆分',
        'confirm',
      )
      if (context !== reviewContextVersion) return
      if (decisions === null) { booleanPicks.value = []; notify('已取消本次拆分，空间与对象保持不变'); return }
      if (store.canvasRevision !== revision || store.objects !== objects || store.cart !== cart) {
        refreshed = true
        continue
      }
      clearIds = rows.map(row => row.zoneId)
      break
    }
    const splitProblem = await store.splitZones(first, id, clearIds)
    booleanPicks.value = []
    if (splitProblem) { notify('无法拆分：' + splitProblem, { type: 'error' }); return }
    tool.value = 'select'
    selectedId.value = store.activeZoneId || store.zones[0]?.id || null
    const clearedSuffix = clearIds.length ? '；已清空空间内的家具、商品、购物车、障碍、泡泡区、通道和设施' : ''
    notify(`已拆分「${firstName}」与「${secondName}」的重叠部分${clearedSuffix}，可撤销`, { type: 'success' })
    return
  }
  const problem = await store.subtractZone(first, id)
  booleanPicks.value = []
  if (problem) {
    notify('无法剔除：' + problem, { type: 'error' })
    return
  }
  tool.value = 'select'
  selectedId.value = store.activeZoneId || store.zones[0]?.id || null
  notify(`已保留「${firstName}」与「${secondName}」的相交区域并生成新空间，原两个空间已删除，可撤销`, { type: 'success' })
}
function focusSelectedSpace() {
  if (!selectedId.value) return
  clearMarqueeSelection()
  focusedZoneId.value = focusedZoneId.value ? null : selectedId.value
  tool.value = 'select'
  cameraTouched.value = false
  nextTick(fit)
}
function showEverySpace() {
  focusedZoneId.value = null
  tool.value = 'select'
  cameraTouched.value = false
  nextTick(fit)
}
function undoEdit() {
  if (historyBlocked.value) return

  if (columnCutting.value && (columnPoints.value.length || columnDrafts.value.length)) { undoColumnDraft(); return }
  columnDraftRedo.value = []
  drag.value = null
  selectedVertex.value = null
  axisGuides.value = null
  store.undo()
}
function redoEdit() {
  if (historyBlocked.value) return

  if (columnCutting.value && (columnPointRedo.value.length || columnDraftRedo.value.length)) { redoColumnDraft(); return }
  drag.value = null
  selectedVertex.value = null
  axisGuides.value = null
  store.redo()
}
async function deleteSpace(zoneId: string) {
  if (readOnly.value || tracing.value || calibrating.value || measuring.value || drag.value) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (zone?.locked) { notify('已锁定，请先解锁后再删除', { type: 'warning' }); return }
  if (!zone || !await store.deleteZone(zone.id)) return
  marqueeSelectedIds.value = marqueeSelectedIds.value.filter(id => id !== zone.id)
  if (selectedVertex.value?.zoneId === zoneId) selectedVertex.value = null
  if (selectedId.value === zone.id) selectedId.value = store.zones[0]?.id || null
  if (focusedZoneId.value === zone.id) focusedZoneId.value = null
  notify(`已删除「${zone.name}」，可点击“撤销”恢复`, { type: 'success' })
}
async function deleteCheckedSpaces(zoneIds: string[]) {
  if (!canBatchEdit.value || reviewActionBlocked.value) return
  const requested = new Set(zoneIds)
  const targets = store.zones.filter(zone => requested.has(zone.id))
  if (!targets.length) return
  const deletedIds = new Set(targets.map(zone => zone.id))
  if (!await store.deleteZones([...deletedIds])) return
  marqueeSelectedIds.value = marqueeSelectedIds.value.filter(id => !deletedIds.has(id))
  if (selectedVertex.value && deletedIds.has(selectedVertex.value.zoneId)) selectedVertex.value = null
  if (selectedId.value && deletedIds.has(selectedId.value)) selectedId.value = store.zones[0]?.id || null
  if (focusedZoneId.value && deletedIds.has(focusedZoneId.value)) focusedZoneId.value = null
  notify(`已删除 ${targets.length} 个空间，可点击“撤销”恢复`, { type: 'success' })
}
function deleteMarqueeSelectedSpaces() {
  if (!toolbarBatchDeleteCount.value || reviewActionBlocked.value) return
  void deleteCheckedSpaces([...marqueeSelectedIds.value])
}
const clearSpacesButtonDisabled = computed(() => !canBatchEdit.value || !zones.value.length || reviewActionBlocked.value)
const clearSpacesButtonHint = computed(() => {
  if (!zones.value.length) return '当前楼层暂无空间可清除'
  if (reviewActionBlocked.value) return '画布正在操作或保存中，请稍后重试'
  return '清除当前楼层全部空间及其内容和关联购物车选品'
})
const lockedClearZones = computed(() => zones.value.filter(zone => zone.locked))
const clearAllSpacesItems = computed(() => zones.value.map(zone => ({
  id: zone.id,
  name: zone.name?.trim() || '未命名空间',
  locked: Boolean(zone.locked),
  furnitureCount: store.furnitureForZone(zone.id).length,
})))
const canConfirmClearAllSpaces = computed(() => clearAllSpacesOpen.value && !clearAllSpacesBusy.value
  && !lockedClearZones.value.length && !clearSpacesButtonDisabled.value)
function openClearAllSpacesDialog() {
  if (clearSpacesButtonDisabled.value) return
  clearAllSpacesError.value = ''
  clearAllSpacesOpen.value = true
  void nextTick(() => clearAllSpacesCancelButton.value?.focus())
}
function closeClearAllSpacesDialog() {
  if (clearAllSpacesBusy.value) return
  clearAllSpacesOpen.value = false
  clearAllSpacesError.value = ''
}
function onClearAllSpacesKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !clearAllSpacesOpen.value || clearAllSpacesBusy.value) return
  event.preventDefault()
  event.stopPropagation()
  closeClearAllSpacesDialog()
}
async function confirmClearAllSpaces() {
  if (!canConfirmClearAllSpaces.value) return
  const context = reviewContextVersion
  const zoneIds = zones.value.map(zone => zone.id)
  clearAllSpacesBusy.value = true
  clearAllSpacesError.value = ''
  try {
    const deleted = await store.deleteZones(zoneIds)
    if (context !== reviewContextVersion) return
    if (!deleted) {
      clearAllSpacesError.value = lockedClearZones.value.length
        ? '存在已锁定空间，请先解锁后再清除'
        : (store.syncError || '清除空间失败，请稍后重试')
      return
    }
    selectedId.value = null
    selectedVertex.value = null
    focusedZoneId.value = null
    clearMarqueeSelection()
    closeLabelEdit()
    clearAllSpacesOpen.value = false
    notify(`已清除全部 ${zoneIds.length} 个空间及其内容和关联选品，可通过“撤销”恢复`, { type: 'success' })
  } finally {
    if (context === reviewContextVersion) clearAllSpacesBusy.value = false
  }
}
function deleteSelectedSpace() {
  if (selectedId.value) deleteSpace(selectedId.value)
}
function notify(value: string, opts?: { type?: NotifyType; duration?: number; placement?: NotifyDisplayPlacement }) {
  notifyService.notify({
    message: value,
    type: opts?.type ?? 'info',
    duration: opts?.duration,
    placement: opts?.placement,
    scopeId: 'space-review',
    className: 'review-toast',
  })
}
function changeReviewDisplayCategory(event: Event) {
  const input = event.target as HTMLSelectElement
  const zone = selected.value
  if (!zone || !canBatchEdit.value || zone.locked || store.canvasCartBusy) return
  if (input.value === ADD_DISPLAY_CATEGORY) {
    input.value = assignedDisplayCategory(zone)
    openAddCategoryDialog(zone)
    return
  }
  store.updateObject(zone.id, { ...displayCategoryPatch(input.value), displayCategoryManual: true })
}
function openAddCategoryDialog(zone: ZoneObject) {
  addCategoryTargetZoneId.value = zone.id
  addCategoryName.value = ''
  addCategoryError.value = ''
  void loadProjectCategories()
  void nextTick(() => {
    addCategoryDialog.value?.showModal()
    addCategoryInput.value?.focus()
  })
}
function resetAddCategoryDialog() {
  if (addCategoryBusy.value) return
  addCategoryName.value = ''
  addCategoryError.value = ''
  addCategoryTargetZoneId.value = ''
}
async function submitAddCategory() {
  if (addCategoryBusy.value) return
  const validation = validateFunctionalZoneName(addCategoryName.value, projectCategories.value.map(rule => rule.name))
  if (validation) { addCategoryError.value = validation; return }
  const projectId = workspace.currentProjectId
  if (!projectId) { addCategoryError.value = '请先选择项目'; return }
  const name = addCategoryName.value.trim()
  const context = categoryContext.value
  addCategoryBusy.value = true
  addCategoryError.value = ''
  try {
    const rule = await categoryApi.activateSpaceCategory(projectId, name)
    if (context !== categoryContext.value) return
    applyProjectCategoryRule(rule)
    const target = store.zones.find(zone => zone.id === addCategoryTargetZoneId.value)
    if (target && canBatchEdit.value && !target.locked && !store.canvasCartBusy) {
      store.updateObject(target.id, {
        displayCategory: customDisplayCategory(rule.name),
        displayCategoryColor: rule.color || allocateCustomCategoryColor(store.zones),
        displayCategoryGeneration: rule.generation ?? undefined,
        displayCategoryManual: true,
      })
    }
    addCategoryBusy.value = false
    addCategoryDialog.value?.close()
    notify(`已新增功能分区「${rule.name}」`, { type: 'success' })
  } catch (error) {
    addCategoryError.value = error instanceof Error ? error.message : '新增功能分区失败'
  } finally {
    addCategoryBusy.value = false
  }
}
function startCalibration() {
  if (readOnly.value) return
  cancelSketch()
  cancelMeasure()
  cancelTrace()
  cancelBoolean()
  drag.value = null
  tool.value = 'select'
  calibrating.value = true
  calibrationPoints.value = []
  showUnderlay.value = true
}
function cancelCalibration() {
  calibrating.value = false
  calibrationPoints.value = []
  measureResume.value = false
}
async function applyCalibration(length: number) {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value) return
  if (calibrationPoints.value.length !== 2) return
  const [a, b] = calibrationPoints.value
  const distance = Math.hypot(a.x - b.x, a.y - b.y)
  if (!Number.isFinite(distance) || !Number.isFinite(length) || distance <= 0 || length <= 0) {
    notify('参考点不能重合，实际长度必须大于零', { type: 'error' })
    return
  }
  // 只有当前底图关联且本次会实际改变几何的空间需要内容拦截；其他底图或独立空间保持原样。
  const drawing = store.files[0]
  const matchedPlan = drawing && store.floorPlan && drawingMatchesPlan(drawing, store.floorPlan) ? store.floorPlan : null
  const basis = resolveReviewDrawingBasis(drawing, matchedPlan)
  const nextScale = basis.mmPerSourceUnit * (length / distance)
  const calibrationTargets = store.zones.filter(zone => zoneCalibrationScale(
    zone, basis, nextScale, zoneFollowsCalibrationDrawing(zone, drawing, matchedPlan),
  ).geometryChanged)
  const rows = calibrationTargets
    .map(zone => zoneGuardRow(zone))
    .filter((row): row is GeometryGuardRow => !!row)
  const context = reviewContextVersion
  const decisions = await requestGeometryGuard(
    '尺寸校准会改变空间面积',
    '尺寸校准将按新比例调整当前底图关联的空间，其他底图或未关联空间保留原尺寸。以下空间已有结构类对象，请为每个空间选择「撤销」（保持原几何与对象不变）或「清空」（应用校准并清空该空间的结构类对象）。',
    rows,
  )
  if (context !== reviewContextVersion) return
  if (decisions === null) { notify('已取消尺寸校准，空间与对象保持不变'); return }
  const excluded = guardDecisionsBy(decisions, 'undo')
  const clearIds = guardDecisionsBy(decisions, 'clear')
  if (excluded.length && store.zones.some(zone => excluded.includes(zone.id) && zone.reviewUnit !== 'mm')) {
    notify('首次校准必须统一应用到全部空间，不能仅撤销部分空间；请改选「清空」或取消本次操作', { type: 'error' })
    return
  }
  const problem = await store.calibrateReviewPage(distance, length, excluded, clearIds)
  if (problem) { notify('校准未应用：' + problem, { type: 'error' }); return }
  const resumeMeasure = measureResume.value
  cancelCalibration()
  fit()
  const suffix = [
    excluded.length ? `已保留 ${excluded.length} 个空间原尺寸与对象` : '',
    clearIds.length ? `已清空 ${clearIds.length} 个空间的结构类对象` : '',
  ].filter(Boolean).join('，')
  if (!resumeMeasure && entryMode.value === 'trace' && store.zones.length) {
    startSketch()
    notify(`比例已校准，现在可直接沿底图框选或逐点描摹房间${suffix ? '；' + suffix : ''}`, { type: 'success' })
  } else if (!store.zones.length) {
    notify('底图比例已校准，现在可沿底图描摹房间', { type: 'success' })
  } else {
    notify(`图纸比例已更新，可直接进入家具排版${suffix ? '；' + suffix : ''}`, { type: 'success' })
  }
  if (resumeMeasure) startMeasure()
}
watch(() => calibrating.value && calibrationPoints.value.length === 2, ready => {
  if (ready) nextTick(() => calibrationInput.value?.focus())
})
function applyCalibrationInput() {
  if (!Number.isFinite(calibrationLength.value) || calibrationLength.value <= 0) return
  applyCalibration(Number(calibrationLength.value))
}

/** 底图测距：与尺寸校准共用采点链路，量底图上桌椅等图案的实际尺寸；只读展示，不写入空间数据。 */
const measureNeedsCalibration = computed(() => !calibrated.value)
/** 操作条三态复用编辑轮廓的工具栏下位置：未校准引导 / 操作提示 / 失误时就地替换为错误文案。 */
const measureHint = computed(() => {
  if (measureError.value) return measureError.value
  if (measurePoints.value.length >= 2) return '再次点击底图开始新一次测量，Esc 退出'
  if (measurePoints.value.length === 1) return '点击终点：接近水平/垂直时自动吸轴，Esc 退出'
  return '点击底图上的起点（如桌椅边角），Esc 退出'
})
const measureReadout = computed(() => measurePoints.value.length === 2 ? measureText(measurePoints.value[0]!, measurePoints.value[1]!) : null)
const measureLabelAnchor = computed(() => {
  if (measurePoints.value.length !== 2) return null
  const [a, b] = measurePoints.value
  const screen = toScreen({ x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }, scene.value.workingCoordinateSystem, camera.value)
  return {
    x: Math.max(90, Math.min(screen.x, Math.max(90, viewport.value.width - 90))),
    y: Math.max(70, Math.min(screen.y, Math.max(70, viewport.value.height - 40))),
  }
})
function flagMeasureError(text: string) {
  measureError.value = text
  if (measureErrorTimer) clearTimeout(measureErrorTimer)
  measureErrorTimer = setTimeout(() => { measureError.value = '' }, 2600)
}
function startMeasure() {
  measureResume.value = false
  cancelCalibration()
  cancelBoolean()
  tool.value = 'select'
  measuring.value = true
  measurePoints.value = []
  measureHover.value = null
  measureError.value = ''
  showUnderlay.value = true
}
function cancelMeasure() {
  measuring.value = false
  measurePoints.value = []
  measureHover.value = null
  measureError.value = ''
  if (measureErrorTimer) { clearTimeout(measureErrorTimer); measureErrorTimer = null }
}
/** 未校准的引导入口：先去尺寸校准，成功后自动回到测距。 */
function startCalibrationForMeasure() {
  if (readOnly.value) return
  startCalibration()
  measureResume.value = true
}

function pointerDown(point: { x: number; y: number }) {
  pointHover.value = null
  openSketchPopover.value = false
  openAnnotationPopover.value = null
  closeDimensionEdit()
  if (drag.value && !drag.value.operation && drag.value.index >= 0 && !drag.value.start) {
    drag.value.start = { x: point.x, y: (drag.value.cornerScale || drag.value.uniformScale) && calibrated.value ? -point.y : point.y }
  }
  closeLabelEdit()
  if (measuring.value) {
    // 未校准只有源像素比例未知，采点给不出真实尺寸：保留引导，不收集点。
    if (measureNeedsCalibration.value) return
    if (measurePoints.value.length >= 2) measurePoints.value = []
    const start = measurePoints.value[0]
    const next = start ? snapAxisPoint(start, point, 8 / camera.value.zoom).point : point
    if (start && Math.hypot(next.x - start.x, next.y - start.y) * camera.value.zoom < 3) {
      flagMeasureError('两点过近，无法测量，请重新点击终点')
      return
    }
    measurePoints.value = [...measurePoints.value, next]
    measureHover.value = null
    return
  }
  if (columnCutting.value) {
    addColumnPoint(point)
    return
  }
  if (isAnnotationTool.value && selected.value) {
    if (tool.value === 'region-poly') {
      annotationPolyPointerDown(point)
    } else if (tool.value.startsWith('facility-') && isFixedIconFacility(activeFacilityKind.value)) {
      const zone = selected.value
      const kind = activeFacilityKind.value
      const subKind = activeFacilitySubKind.value
      let centerMm = { x: point.x, y: point.y }
      if (kind === 'POWER_OUTLET' && subKind === 'wall') {
        const snapped = snapPointToNearestZoneWall(zone, { x: point.x, y: calibrated.value ? -point.y : point.y })
        centerMm = { x: snapped.x, y: calibrated.value ? -snapped.y : snapped.y }
      }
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
      if (problem) { notify(problem, { type: 'error' }); return }
      cancelAnnotationTool()
      notify(facilityLabel(kind, facility.subKind) + '已保存，可在进入房间后拖动调整', { type: 'success' })
    } else {
      annotationDrag.value = { zoneId: selected.value.id, start: point, current: point }
    }
    return
  }
  if (sketching.value && sketchShape.value !== 'poly') {
    sketchDrag.value = { start: point, current: point }
    return
  }
  if (tracing.value || sketching.value) {
    const points = (tracing.value || sketching.value)!.points
    const next = tracing.value ? snapChainPoint(points, point) : point
    const previous = points.at(-1)
    if (!previous || Math.hypot(next.x - previous.x, next.y - previous.y) * camera.value.zoom > 3) points.push(next)
    return
  }
  if (calibrating.value && calibrationPoints.value.length < 2) calibrationPoints.value.push(point)
}
function blankPointerDown() {
  clearMarqueeSelection()
  if (tool.value === 'edit' && !tracing.value && !drag.value) exitEditMode()
}
function startTrace() {
  if (readOnly.value || !selected.value) return
  if (selected.value.locked) { notify('已锁定，请先解锁后再重描轮廓', { type: 'warning' }); return }
  selectedVertex.value = null
  axisGuides.value = null
  notifyService.dismissScope('space-review')
  cancelCalibration()
  cancelMeasure()
  drag.value = null
  pointHover.value = null
  tool.value = 'trace'
  showUnderlay.value = true
  tracing.value = { zoneId: selected.value.id, points: [] }
}
/** 按手柄绑定的空间和中心旋转，柱和门洞随轮廓同步更新。 */
async function rotateSpace(zoneId: string, angle: number, center: ContourPoint) {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value || !Number.isFinite(angle) || !angle) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (!zone?.polygon?.length) return
  if (zone.locked) { notify('已锁定，请先解锁后再旋转空间', { type: 'warning' }); return }
  const rotated = rotateRing(zoneRing(zone), angle, center)
  if (!rotated) { notify('旋转未应用：轮廓退化，无法旋转', { type: 'error' }); return }
  const problem = ringProblem(rotated)
  if (problem) { notify('旋转未应用：' + problem, { type: 'error' }); return }
  const row = zoneGuardRow(zone)
  const context = reviewContextVersion
  const decisions = await requestGeometryGuard(
    '旋转空间会改变空间边框与面积',
    '旋转将改变该空间的边框方向与尺寸标注位置。请选择撤销（保持原轮廓与对象不变）或清空（应用旋转并清空该空间的结构类对象）。',
    row ? [row] : [],
  )
  if (context !== reviewContextVersion) return
  if (decisions === null) { notify('已取消本次旋转，空间与对象保持不变'); return }
  const decision = decisions[zone.id]
  if (decision === 'undo') { notify('已撤销本次旋转，空间与对象保持不变'); return }
  const result = await store.rotateZone(zone.id, angle, decision === 'clear' ? [zone.id] : [], center)
  if (result) { notify('旋转未应用：' + result, { type: 'error' }); return }
  notify(`已绕中心顺时针旋转 ${Math.round(angle * 100) / 100}°，尺寸标注随轮廓更新${decision === 'clear' ? '；已清空该空间的结构类对象' : ''}；可撤销`, { type: 'success' })
}

function cancelTrace() {
  tracing.value = null
  pointHover.value = null
  if (tool.value === 'trace') tool.value = 'edit'
}
async function applyTrace() {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value) return
  const draft = tracing.value
  if (!draft) return
  const polygon: Array<[number, number]> = draft.points.map(point => [point.x, calibrated.value ? -point.y : point.y])
  // Clicking the starting point to close is optional; the stored ring never repeats it.
  if (polygon.length > 3 && Math.hypot(polygon[0][0] - polygon.at(-1)![0], polygon[0][1] - polygon.at(-1)![1]) * camera.value.zoom < 8) polygon.pop()
  const problem = ringProblem(polygon)
  if (problem) { notify(problem + '，请调整描点后再保存', { type: 'error' }); return }
  const zone = store.zones.find(item => item.id === draft.zoneId)
  const row = zone ? zoneGuardRow(zone) : null
  const context = reviewContextVersion
  const decisions = await requestGeometryGuard(
    '重描轮廓会改变空间边框与面积',
    '重描将替换该空间轮廓并重新计算面积。请选择撤销（保持原轮廓与对象不变）或清空（应用新轮廓并清空该空间的结构类对象）。',
    row ? [row] : [],
  )
  if (context !== reviewContextVersion) return
  if (decisions === null) { notify('已取消本次轮廓重描，空间与对象保持不变'); return }
  const decision = zone ? decisions[zone.id] : undefined
  if (decision === 'undo') { notify('已撤销本次轮廓重描，空间与对象保持不变'); return }
  const saveProblem = await store.updateZonePolygon(draft.zoneId, polygon, decision === 'clear' ? [draft.zoneId] : [])
  if (saveProblem) { notify('轮廓未保存：' + saveProblem, { type: 'error' }); return }
  cancelTrace()
  notify(`已保存沿墙轮廓，尺寸和面积同步更新${decision === 'clear' ? '；已清空该空间的结构类对象' : ''}；可撤销`, { type: 'success' })
}
function startSketch() {
  if (readOnly.value) return
  openSketchPopover.value = false
  openAnnotationPopover.value = null
  if (workspace.currentFloor?.spaceMode === 'DOCUMENT_MANUAL' && !sketchTarget.value) {
    notify('请从左侧空间树选择要手画的文档空间', { type: 'error' })
    return
  }
  selectedVertex.value = null
  axisGuides.value = null
  notifyService.dismissScope('space-review')
  cancelCalibration()
  cancelMeasure()
  cancelTrace()
  drag.value = null
  tool.value = 'draw-space'
  sketching.value = { points: [] }
}
watch(() => route.query.drawSpaceId, value => {
  sketchTargetSpaceId.value = typeof value === 'string' ? value : null
}, { immediate: true })
watch(sketchTarget, target => {
  if (target && !sketching.value) startSketch()
}, { immediate: true })
function cancelSketch() {
  sketching.value = null
  sketchDrag.value = null
  if (tool.value === 'draw-space') tool.value = 'select'
}
/** 形状模块/逐点描共用的落库：毫米场景自动取整到 100mm，源单位保留两位小数。 */
function saveSketchRing(raw: Array<[number, number]>, snapMm: boolean) {
  if (readOnly.value) return
  const asMm = calibrated.value
  const snap = (v: number) => asMm && snapMm ? Math.round(v / 100) * 100 : Math.round(v * 100) / 100
  let ring = raw.map(([px, py]): [number, number] => [snap(px), snap(calibrated.value ? -py : py)])
  ring = ring.filter((point, index) => index === 0 || Math.hypot(point[0] - ring[index - 1]![0], point[1] - ring[index - 1]![1]) > 0.01)
  if (ring.length > 3 && Math.hypot(ring[0]![0] - ring.at(-1)![0], ring[0]![1] - ring.at(-1)![1]) < 0.01) ring.pop()
  const problem = ringProblem(ring)
  if (problem) { notify(problem + '，请调整后再保存', { type: 'error' }); return }
  const target = sketchTarget.value
  const category = target?.functionalZone || DEFAULT_FUNCTIONAL_ZONE
  if (target && isCustomDisplayCategory(category)) {
    if (categoryLoading.value || categoryError.value) {
      notify('请等待功能分区加载后再保存空间', { type: 'warning' })
      if (!categoryLoading.value) void loadProjectCategories()
      return
    }
    if (categoryRules.value.get(displayCategoryLabel(category))?.available === false) {
      notify('该功能分区已停用，请刷新空间结构后再绘制', { type: 'warning' })
      return
    }
  }
  const zone = store.addDrawnZone(ring, asMm, target ? {
    structureSpaceId: target.spaceId, name: target.name, category: displayCategoryPatch(category),
  } : undefined)
  if (!zone) { notify('空间未保存，请重新绘制', { type: 'error' }); return }
  if (target) {
    sketchTargetSpaceId.value = null
    if (route.query.drawSpaceId) router.replace({ query: { ...route.query, drawSpaceId: undefined } })
  }
  cancelSketch()
  selectedId.value = zone.id
  if (store.zones.length === 1) nextTick(fit)
  notify(asMm ? `已创建「${zone.name}」（毫米），可在右侧改名、编辑轮廓与尺寸；可撤销` : `已按底图源单位创建「${zone.name}」，两点校准后获得毫米尺寸；可撤销`, { type: 'success' })
}
function applySketch() {
  if (readOnly.value) return
  const draft = sketching.value
  if (!draft) return
  const points = draft.points
  if (points.length > 3 && Math.hypot(points[0]!.x - points.at(-1)!.x, points[0]!.y - points.at(-1)!.y) * camera.value.zoom < 8) points.pop()
  saveSketchRing(points.map((point): [number, number] => [point.x, point.y]), false)
}
/** 显式编辑轮廓时点名称标签：打开「房间设置」面板，就地改名称、分类、尺寸与净高度；普通选择模式保持只读。 */
function onSpaceLabel(zoneId: string) {
  if (readOnly.value || tool.value !== 'edit' || tracing.value || sketching.value || calibrating.value || drag.value) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (!zone) return
  if (zone.locked) { notify('已锁定，请先解锁后再修改空间属性', { type: 'warning' }); return }
  openRoomSettings(zone)
}

function openRoomSettings(zone: ZoneObject) {
  const zoneId = zone.id
  selectedId.value = zoneId
  labelZoneId.value = zoneId
  labelName.value = zone.name
  labelCategory.value = assignedDisplayCategory(zone)
  labelCategoryColor.value = zone.displayCategoryColor || null
  const metrics = zoneMeasurements(zone)
  // 未校准时尺寸是源单位，不作为毫米填入；异形空间填充包围盒参考值（只读展示）。
  labelWidth.value = calibrated.value && metrics.width != null ? Math.round(metrics.width) : null
  labelDepth.value = calibrated.value && metrics.depth != null ? Math.round(metrics.depth) : null
  labelHeight.value = clearHeightOrDefault(zone)
  labelNameOpen.value = false
  labelNameFilter.value = ''
  labelCategoryOpen.value = false
  labelCustomAdding.value = false
  labelCustomName.value = ''
  pendingCategoryName.value = ''
  labelEditing.value = true
  void loadProjectCategories()
}
function closeLabelEdit() {
  labelEditing.value = false
  labelZoneId.value = null
  labelCategoryColor.value = null
  labelNameOpen.value = false
  labelNameFilter.value = ''
  labelCategoryOpen.value = false
  labelCustomAdding.value = false
  labelCustomName.value = ''
  pendingCategoryName.value = ''
}
function chooseLabelName(name: string) {
  labelName.value = name
  labelNameFilter.value = ''
  labelNameOpen.value = false
}
function chooseLabelCategory(value: string) {
  labelCategory.value = value
  labelCategoryColor.value = savedCustomCategoryColor(value, store.zones) || null
  pendingCategoryName.value = ''
  labelCategoryOpen.value = false
  labelCustomAdding.value = false
  labelCustomName.value = ''
}
function confirmCustomCategory() {
  const validation = validateFunctionalZoneName(labelCustomName.value, projectCategories.value.map(rule => rule.name))
  if (validation) { notify(validation, { type: 'warning' }); return }
  const name = labelCustomName.value.trim()
  labelCategory.value = customDisplayCategory(name)
  labelCategoryColor.value = allocateCustomCategoryColor(store.zones)
  pendingCategoryName.value = name
  labelCustomName.value = ''
  labelCustomAdding.value = false
  labelCategoryOpen.value = false
}
function labelPanelPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement | null
  if (!target?.closest('.label-name-combo')) labelNameOpen.value = false
  if (!target?.closest('.label-category-select')) labelCategoryOpen.value = false
}
function stepLabelDimension(field: 'width' | 'depth' | 'height', delta: number) {
  if (!labelDimensionEditable.value && field !== 'height') return
  if (readOnly.value) return
  const current = field === 'width' ? labelWidth.value : field === 'depth' ? labelDepth.value : labelHeight.value
  const base = Number.isFinite(current) && (current as number) > 0 ? current as number : 0
  const next = Math.round((base + delta) * 100) / 100
  if (!Number.isFinite(next) || next <= 0) { notify('数值需为大于 0 的毫米数', { type: 'warning' }); return }
  if (field === 'width') labelWidth.value = next
  else if (field === 'depth') labelDepth.value = next
  else labelHeight.value = next
}
async function applyLabelEdit() {
  if (!canBatchEdit.value || store.canvasCartBusy || geometryGuard.value || savingCategory.value) return
  const zoneId = labelZoneId.value
  const zone = zoneId ? store.zones.find(item => item.id === zoneId) : undefined
  if (!zone) { closeLabelEdit(); return }
  if (zone.locked) { closeLabelEdit(); notify('已锁定，请先解锁', { type: 'warning' }); return }
  const name = labelName.value.trim()
  if (!name) { notify('房间名称不能为空', { type: 'warning' }); return }

  // 尺寸与净高度统一校验后再写入，避免部分生效。
  if (labelDimensionEditable.value) {
    if (labelWidth.value == null || labelDepth.value == null || !Number.isFinite(labelWidth.value) || !Number.isFinite(labelDepth.value)
      || labelWidth.value <= 0 || labelDepth.value <= 0) {
      notify('开间与进深需为大于 0 的毫米数', { type: 'warning' }); return
    }
  }
  if (labelHeight.value == null || !Number.isFinite(labelHeight.value) || labelHeight.value <= 0) {
    notify('净高度需为大于 0 的毫米数', { type: 'warning' }); return
  }

  const metrics = zoneMeasurements(zone)
  const width = labelWidth.value, depth = labelDepth.value
  const needsResize = !!(selectedSpace.value?.rectangleFrame && calibrated.value && width && depth && width > 0 && depth > 0
    && (Math.round(metrics.width || 0) !== width || Math.round(metrics.depth || 0) !== depth))

  let decision: GeometryGuardDecision | undefined
  if (needsResize) {
    const row = zoneGuardRow(zone)
    const context = reviewContextVersion
    const decisions = await requestGeometryGuard(
      '修改空间尺寸会改变空间面积',
      '修改宽深将调整该空间边框与面积。请选择撤销（保持原尺寸与对象不变）或清空（应用新尺寸并清空该空间的结构类对象）。',
      row ? [row] : [],
    )
    if (context !== reviewContextVersion) { closeLabelEdit(); return }
    if (decisions === null) { notify('已取消本次空间尺寸修改，空间与对象保持不变'); return }
    decision = decisions[zoneId]
    if (decision === 'undo') {
      closeLabelEdit()
      notify('已撤销本次空间尺寸修改，空间与对象保持不变')
      return
    }
  }

  const category = labelCategory.value
  if (pendingCategoryName.value) {
    const projectId = workspace.currentProjectId
    if (!projectId) return
    const context = categoryContext.value
    const reviewContext = reviewContextVersion
    savingCategory.value = true
    try {
      const rule = await categoryApi.activateSpaceCategory(projectId, pendingCategoryName.value)
      if (context !== categoryContext.value) return
      applyProjectCategoryRule(rule)
      if (reviewContext !== reviewContextVersion || labelZoneId.value !== zoneId || labelCategory.value !== category) return
      pendingCategoryName.value = ''
    } catch (error) {
      if (context === categoryContext.value) notify(error instanceof Error ? error.message : '功能分区未保存', { type: 'error' })
      return
    } finally {
      savingCategory.value = false
    }
  }
  const current = store.zones.find(item => item.id === zoneId)
  if (!current) { closeLabelEdit(); return }
  if (current.locked || store.canvasCartBusy || !canBatchEdit.value) return
  const attributes: Partial<ZoneObject> = {}
  if (name !== current.name) attributes.name = name
  if (assignedDisplayCategory(current) !== category) {
    if (isCustomDisplayCategory(category) && categoryRules.value.get(displayCategoryLabel(category))?.available === false) {
      notify('此功能分区已删除，请重新选择', { type: 'warning' })
      return
    }
    Object.assign(attributes, displayCategoryPatch(category, labelCategoryColor.value), { displayCategoryManual: true })
  }
  if (labelHeight.value !== clearHeightOrDefault(current)) attributes.clearHeightMm = labelHeight.value

  if (needsResize) {
    const resizeProblem = await store.resizeZoneByMm(zoneId, width!, depth!, decision === 'clear' ? [zoneId] : [], attributes)
    if (resizeProblem) { notify('空间尺寸未修改：' + resizeProblem, { type: 'error' }); return }
  } else if (Object.keys(attributes).length) {
    store.updateObject(zoneId, attributes)
  }
  closeLabelEdit()
  notify(`空间属性已更新，尺寸与面积同步联动${decision === 'clear' ? '；已清空该空间的结构类对象' : ''}`, { type: 'success' })
}
async function deleteSelectedVertex() {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value) return
  const selection = selectedVertex.value
  if (!selection || drag.value) return
  const zone = store.zones.find(item => item.id === selection.zoneId)
  if (!zone?.polygon || selection.index < 0 || selection.index >= zone.polygon.length) { selectedVertex.value = null; return }
  if (zone.polygon.length <= 3) { notify('空间至少保留三个顶点'); return }
  const polygon = zone.polygon.map(([x, y]): [number, number] => [x, y])
  polygon.splice(selection.index, 1)
  const problem = ringProblem(polygon)
  if (problem) { notify('顶点未删除：' + problem); return }
  const row = zoneGuardRow(zone)
  const context = reviewContextVersion
  const decisions = await requestGeometryGuard(
    '删除顶点会改变空间边框与面积',
    '删除顶点将改变该空间轮廓与面积。请选择撤销（保持原轮廓与对象不变）或清空（应用新轮廓并清空该空间的结构类对象）。',
    row ? [row] : [],
  )
  if (context !== reviewContextVersion) return
  if (decisions === null) { notify('已取消本次顶点删除，空间与对象保持不变'); return }
  const decision = decisions[zone.id]
  if (decision === 'undo') { notify('已撤销本次顶点删除，空间与对象保持不变'); return }
  const saveProblem = await store.updateZonePolygon(zone.id, polygon, decision === 'clear' ? [zone.id] : [])
  if (saveProblem) { notify('顶点未删除：' + saveProblem, { type: 'error' }); return }
  selectedVertex.value = null
  notify(`已删除顶点${decision === 'clear' ? '并清空该空间的结构类对象' : ''}，可撤销`)
}
function insertVertex(zoneId: string, index: number) {
  if (readOnly.value) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (zone?.locked) { notify('已锁定，请先解锁后再编辑轮廓', { type: 'warning' }); return }
  if (!zone?.polygon || tracing.value || calibrating.value) return
  const polygon = zone.polygon.map(([x, y]): [number, number] => [x, y])
  const a = polygon[index], b = polygon[(index + 1) % polygon.length]
  polygon.splice(index + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
  selectedVertex.value = { zoneId, index: index + 1 }
  axisGuides.value = null
  drag.value = { zoneId, index: index + 1, polygon, inserted: true }
}
function closeDimensionEdit() {
  dimensionEditing.value = null
  dimensionInputValue.value = ''
}
function openDimensionEdit(zoneId: string, edgeVertexIds: [string, string], screen: { x: number; y: number }) {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value || tool.value !== 'edit') return
  const selection = selectedVertex.value
  if (!selection || selection.zoneId !== zoneId) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (!zone?.polygon || zone.locked) return
  const geometry = geometryForZone(zone)
  const vertexId = geometry.outerVertexIds[selection.index]
  if (!vertexId || (vertexId !== edgeVertexIds[0] && vertexId !== edgeVertexIds[1])) return
  const aIndex = geometry.outerVertexIds.indexOf(edgeVertexIds[0])
  const bIndex = geometry.outerVertexIds.indexOf(edgeVertexIds[1])
  if (aIndex < 0 || bIndex < 0) return
  const a = zone.polygon[aIndex]!, b = zone.polygon[bIndex]!
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (!(len > 0)) return
  dimensionEditing.value = { zoneId, edgeVertexIds, vertexId, initialLength: len, screen }
  dimensionInputValue.value = String(Math.round(len))
  nextTick(() => {
    dimensionInputRef.value?.focus()
    dimensionInputRef.value?.select()
  })
}
async function applyDimensionEdit() {
  const editing = dimensionEditing.value
  if (!editing) return
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value) { closeDimensionEdit(); return }
  const val = Number(dimensionInputValue.value)
  if (!Number.isFinite(val) || !(val > MIN_VALID_EDGE_LENGTH_MM)) {
    notify(`请输入大于 ${MIN_VALID_EDGE_LENGTH_MM} mm 的有效边长数值`, { type: 'warning' })
    return
  }
  const zone = store.zones.find(item => item.id === editing.zoneId)
  if (!zone?.polygon || zone.locked) { closeDimensionEdit(); return }
  if (Math.abs(val - editing.initialLength) < 0.5) {
    closeDimensionEdit()
    return
  }
  const geometry = geometryForZone(zone)
  const space = scene.value.spaces.find(item => item.spaceId === zone.id)
  const nextPolygon = resizeEdgeFromVertex(
    zone.polygon,
    geometry.outerVertexIds,
    editing.edgeVertexIds,
    editing.vertexId,
    val,
    space?.rectangleFrame ?? null,
  )
  if (!nextPolygon) { notify('边长数值无效，无法更新轮廓', { type: 'error' }); return }
  const problem = ringProblem(nextPolygon)
  if (problem) { notify('轮廓未更新：' + problem, { type: 'error' }); return }
  const row = zoneGuardRow(zone)
  const context = reviewContextVersion
  closeDimensionEdit()
  const decisions = await requestGeometryGuard(
    '修改边长会改变空间边框与面积',
    '按输入边长调整将改变该空间轮廓与面积。请选择撤销（保持原轮廓与对象不变）或清空（应用新轮廓并清空该空间的结构类对象）。',
    row ? [row] : [],
  )
  if (context !== reviewContextVersion) return
  if (decisions === null) { notify('已取消本次边长修改，空间与对象保持不变'); return }
  const decision = decisions[zone.id]
  if (decision === 'undo') { notify('已撤销本次边长修改，空间与对象保持不变'); return }
  const saveProblem = await store.updateZonePolygon(zone.id, nextPolygon, decision === 'clear' ? [zone.id] : [])
  if (saveProblem) { notify('边长未保存：' + saveProblem, { type: 'error' }); return }
  const updatedZone = store.zones.find(item => item.id === editing.zoneId)
  const nextVertexIndex = updatedZone ? geometryForZone(updatedZone).outerVertexIds.indexOf(editing.vertexId) : -1
  selectedVertex.value = nextVertexIndex >= 0 ? { zoneId: editing.zoneId, index: nextVertexIndex } : null
  notify(`边长已更新为 ${Math.round(val).toLocaleString()} mm${decision === 'clear' ? '；已清空该空间的结构类对象' : ''}`, { type: 'success' })
}
function traceKey(event: KeyboardEvent) {
  if (store.canvasCartBusy) return
  shiftPressed.value = event.shiftKey
  altPressed.value = event.altKey
  // 模板等弹层打开时不响应画布快捷键，避免在弹层内撤销或删除底层空间。
  if (event.defaultPrevented || document.querySelector('[aria-modal="true"], dialog:modal')) return
  if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z') {
    const target = event.target instanceof HTMLElement ? event.target : null
    if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="spinbutton"]')) return
    if (tool.value === 'region-poly') {
      event.preventDefault()
      if (!event.repeat) undoAnnotationPolyPoint()
      return
    }
    if (undoDisabled.value) return
    event.preventDefault()
    undoEdit()
    return
  }
  if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'y') {
    const target = event.target instanceof HTMLElement ? event.target : null
    if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="spinbutton"]')) return
    if (redoDisabled.value) return
    event.preventDefault()
    redoEdit()
    return
  }
  if (event.key === 'Escape' && measuring.value) { event.preventDefault(); cancelMeasure(); return }
  if (event.key === 'Escape' && openSketchPopover.value) { event.preventDefault(); openSketchPopover.value = false; return }
  if (event.key === 'Escape' && openAnnotationPopover.value) { event.preventDefault(); openAnnotationPopover.value = null; return }
  if (event.key === 'Escape' && isAnnotationTool.value) { event.preventDefault(); cancelAnnotationTool(); return }
  if (event.key === 'Enter' && tool.value === 'region-poly' && annotationPolyPoints.value.length >= 3) {
    const target = event.target as HTMLElement | null
    if (!target?.closest('input, textarea, select, [contenteditable]')) { event.preventDefault(); commitAnnotationPolyRegion(); return }
  }
  if (event.key === 'Escape' && tracing.value) { event.preventDefault(); cancelTrace(); return }
  if (event.key === 'Escape' && sketching.value) { event.preventDefault(); cancelSketch(); return }
  if (event.key === 'Escape' && columnCutting.value) {
    event.preventDefault()
    if (columnPoints.value.length) { columnPoints.value = []; columnPointRedo.value = [] }
    else cancelColumnCutout()
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && !event.repeat && columnCutting.value) {
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    event.preventDefault()
    undoColumnDraft()
    return
  }
  if (event.key === 'Enter' && columnCutting.value && columnPoints.value.length) {
    const target = event.target as HTMLElement | null
    if (!target?.closest('input, textarea, select, [contenteditable]')) { event.preventDefault(); finishColumnDraft() }
    return
  }
  // 逐点描 ≥3 点可按 Enter 保存（输入框聚焦时不拦截）
  if (event.key === 'Enter' && sketching.value && sketchShape.value === 'poly' && sketching.value.points.length >= 3) {
    const target = event.target as HTMLElement | null
    if (!target?.closest('input, textarea, select, [contenteditable]')) { event.preventDefault(); applySketch() }
  }
  if (event.key === 'Escape' && labelEditing.value) { event.preventDefault(); event.stopPropagation(); closeLabelEdit(); return }
  if (event.key === 'Escape' && drag.value) {
    event.preventDefault()
    const isRotate = !!drag.value.rotation
    drag.value = null
    scalePointer.value = null
    rotatePointer.value = null
    selectedVertex.value = null
    axisGuides.value = null
    notify(isRotate ? '已取消本次旋转' : '已取消本次轮廓调整')
    return
  }
  if (event.key === 'Escape' && calibrating.value) { event.preventDefault(); cancelCalibration(); return }
  if (event.key === 'Escape' && isBooleanTool.value) { event.preventDefault(); cancelBoolean(); return }
  if (event.key === 'Escape' && dimensionEditing.value) { event.preventDefault(); event.stopPropagation(); closeDimensionEdit(); return }
  if (event.key === 'Escape' && tool.value === 'edit') { event.preventDefault(); exitEditMode(); return }
  if (event.key === 'Escape' && (spatialCanvas.value?.cancelMarquee() || marqueeSelectedIds.value.length)) {
    event.preventDefault()
    clearMarqueeSelection()
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && measuring.value && !event.repeat) {
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    event.preventDefault()
    flagMeasureError('测距中不能删除空间，Esc 退出测距后可删除')
    return
  }
  if (!readOnly.value && (event.key === 'Delete' || event.key === 'Backspace') && !event.repeat && !tracing.value && !sketching.value && !calibrating.value && !drag.value && (selectedId.value || selectedVertex.value)) {
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    event.preventDefault()
    if (tool.value === 'edit') {
      if (selectedVertex.value) deleteSelectedVertex()
      else notify('请先选中要删除的顶点；删除空间请退出编辑轮廓模式')
    } else deleteSelectedSpace()
  }
}
function keyUp(event: KeyboardEvent) { shiftPressed.value = event.shiftKey; altPressed.value = event.altKey }
function cancelInteraction() { drag.value = null; selectedVertex.value = null; closeDimensionEdit(); axisGuides.value = null; sketchDrag.value = null; pointHover.value = null; closeLabelEdit(); shiftPressed.value = false; altPressed.value = false; scalePointer.value = null; rotatePointer.value = null; temporaryPanning.value = false; annotationPolyPointerUp() }
function startTransform(zoneId: string, operation: ContourOperation, point: ContourPoint) {
  if (readOnly.value || calibrating.value || tracing.value || sketching.value) return
  selectedVertex.value = null
  axisGuides.value = null
  const zone = store.zones.find(item => item.id === zoneId)
  if (zone?.locked) { notify('已锁定，请先解锁后再编辑轮廓', { type: 'warning' }); return }
  if (!zone?.polygon) return
  const polygon = zone.polygon.map(([x, y]): [number, number] => [x, y])
  drag.value = { zoneId, index: -1, polygon, initial: polygon, operation, start: { x: point.x, y: calibrated.value ? -point.y : point.y } }
}
/** 飞书式拖拽旋转：以包围盒中心为固定点，默认自由角度，Shift 按 15° 步进；预览只写 drag，松手才落库。 */
function startRotate(zoneId: string, point: ContourPoint) {
  if (readOnly.value || store.canvasCartBusy || geometryGuard.value || calibrating.value || measuring.value || tracing.value || sketching.value) return
  selectedVertex.value = null
  axisGuides.value = null
  const zone = store.zones.find(item => item.id === zoneId)
  if (zone?.locked) { notify('已锁定，请先解锁后再旋转空间', { type: 'warning' }); return }
  if (!zone?.polygon?.length) return
  const center = ringBoundsCenter(zone.polygon)
  if (!center) return
  const polygon = zone.polygon.map(([x, y]): [number, number] => [x, y])
  const start = { x: point.x, y: calibrated.value ? -point.y : point.y }
  const startAngle = Math.atan2(start.y - center.y, start.x - center.x)
  drag.value = { zoneId, index: -1, polygon, initial: polygon, start, rotation: { center, startAngle, angle: 0 } }
}
function selectVertex(zoneId: string, vertexId: string, modifiers?: { uniformScale?: boolean }) {
  if (readOnly.value || calibrating.value || tool.value === 'pan') return
  const zone = store.zones.find(item => item.id === zoneId)
  if (zone?.locked) { notify('已锁定，请先解锁后再编辑轮廓', { type: 'warning' }); return }
  if (!zone?.polygon) return
  const index = geometryForZone(zone).outerVertexIds.indexOf(vertexId)
  if (index >= 0) {
    closeDimensionEdit()
    selectedVertex.value = { zoneId, index }
    axisGuides.value = null
    const polygon = zone.polygon.map(([x, y]): [number, number] => [x, y])
    drag.value = { zoneId, index, polygon, initial: polygon.map(([x, y]): [number, number] => [x, y]), cornerScale: true, uniformScale: !!modifiers?.uniformScale }
    scalePointer.value = null
  }
}
function pointerMove(point: { x: number; y: number }) {
  axisGuides.value = null
  if (tracing.value || columnCutting.value) {
    const points = tracing.value?.points || columnPoints.value
    pointHover.value = points.length ? snapChainPoint(points, point) : null
    return
  }
  pointHover.value = null
  if (measuring.value) {
    const start = measurePoints.value[0]
    measureHover.value = start && measurePoints.value.length === 1 && !measureNeedsCalibration.value
      ? snapAxisPoint(start, point, 8 / camera.value.zoom).point : null
    return
  }
  if (annotationDrag.value) { annotationDrag.value.current = point; return }
  if (sketchDrag.value) { sketchDrag.value.current = point; return }
  if (annotationPolyPointerMove(point)) return
  if (!drag.value) return
  const draft = drag.value
  if (draft.rotation && draft.start && draft.initial) {
    const current = { x: point.x, y: calibrated.value ? -point.y : point.y }
    if (Math.hypot(current.x - draft.start.x, current.y - draft.start.y) * camera.value.zoom < CONTOUR_DRAG_THRESHOLD_PX) {
      draft.rotation.angle = 0
      draft.polygon = draft.initial
      rotatePointer.value = null
      return
    }
    rotatePointer.value = point
    const center = draft.rotation.center
    let deg = (Math.atan2(current.y - center.y, current.x - center.x) - draft.rotation.startAngle) * 180 / Math.PI
    // 规范化到 (-180, 180]，存储环 Y 向下时正角即屏幕顺时针。
    deg = ((deg + 180) % 360 + 360) % 360 - 180
    if (shiftPressed.value) deg = Math.round(deg / 15) * 15
    draft.rotation.angle = deg
    draft.polygon = deg ? (rotateRing(draft.initial, deg, center) ?? draft.initial) : draft.initial.map(([x, y]): [number, number] => [x, y])
    return
  }
  if (!draft.cornerScale && !draft.uniformScale && !draft.operation && draft.index >= 0 && draft.start) {
    const distance = Math.hypot(point.x - draft.start.x, point.y - draft.start.y) * camera.value.zoom
    if (distance < CONTOUR_DRAG_THRESHOLD_PX) {
      if (!draft.inserted) {
        const original = store.zones.find(zone => zone.id === draft.zoneId)?.polygon?.[draft.index]
        if (original) draft.polygon[draft.index] = [original[0], original[1]]
      }
      return
    }
  }
  let current = { x: point.x, y: calibrated.value ? -point.y : point.y }
  if ((draft.cornerScale || draft.uniformScale) && draft.start && draft.initial) {
    // start 与 current 同属轮廓坐标，先判定位移，避免点击或拖回时重建原轮廓。
    if (Math.hypot(current.x - draft.start.x, current.y - draft.start.y) * camera.value.zoom < CONTOUR_DRAG_THRESHOLD_PX) {
      draft.polygon = draft.initial
      draft.scaleInvalid = false
      scalePointer.value = null
      return
    }
    scalePointer.value = { ...point }
    const rectangle = scene.value.spaces.find(space => space.spaceId === draft.zoneId)?.rectangleFrame
    const isUniform = !!draft.uniformScale
    const scaled = rectangle && draft.initial.length === 4
      ? (isUniform ? scaleRectangleContourUniform : scaleRectangleContourFree)(draft.initial, draft.index, draft.start, current)
      : (isUniform ? scalePolygonContourUniform : scalePolygonContourFree)(draft.initial, draft.index, draft.start, current)
    if (scaled) { draft.polygon = scaled; draft.scaleInvalid = false }
    else draft.scaleInvalid = true
  } else if (draft.operation && draft.start && draft.initial) {
    if (Math.hypot(current.x - draft.start.x, current.y - draft.start.y) * camera.value.zoom < CONTOUR_DRAG_THRESHOLD_PX) {
      draft.polygon = draft.initial.map(([x, y]) => [x, y])
    } else draft.polygon = transformContour(draft.initial, draft.operation, draft.start, current, shiftPressed.value)
  } else {
    const toPointerPoint = ([x, y]: [number, number]) => ({ x, y: calibrated.value ? -y : y })
    const anchors = draft.polygon.filter((_, index) => index !== draft.index).map(toPointerPoint)
    const original = store.zones.find(zone => zone.id === draft.zoneId)?.polygon?.[draft.index]
    if (original) anchors.push(toPointerPoint(original))
    const snapped = snapPointToAxisGuides(point, anchors, 8 / camera.value.zoom)
    current = { x: snapped.point.x, y: calibrated.value ? -snapped.point.y : snapped.point.y }
    axisGuides.value = snapped.guides.x !== null || snapped.guides.y !== null ? snapped.guides : null
    draft.polygon[draft.index] = [current.x, current.y]
  }
}
function pointerLeave() {
  pointHover.value = null
  measureHover.value = null
  annotationPolyPointerLeave()
}
async function pointerUp() {
  scalePointer.value = null
  axisGuides.value = null
  annotationPolyPointerUp()
  if (annotationDrag.value) {
    const draft = annotationDrag.value
    annotationDrag.value = null
    const zone = store.zones.find(item => item.id === draft.zoneId)
    if (!zone) { cancelAnnotationTool(); return }
    const startW = { x: draft.start.x, y: draft.start.y }
    const endW = { x: draft.current.x, y: draft.current.y }
    if (Math.hypot(draft.current.x - draft.start.x, draft.current.y - draft.start.y) * camera.value.zoom < 6) {
      notify('请拖出清晰范围后松开', { type: 'warning' })
      return
    }
    if (tool.value.startsWith('constraints-')) {
      const kind = activeConstraintKind.value
      const obstacle = kind === 'WINDOW' ? windowOnWall(zone, startW, endW) : kind === 'DOOR_CLEARANCE' ? doorClearanceObstacle(zone.id, startW, endW) : kind === 'DOUBLE_DOOR' ? doubleDoorOnWall(zone, startW, endW) : kind === 'SLIDING_DOOR' ? slidingDoorOnWall(zone, startW, endW) : rectangleObstacle(zone.id, kind, startW, endW)
      if (!obstacle) { notify(kind === 'WINDOW' ? '请沿选中空间的墙边拖出窗' : '标注尺寸无效，请重新拖绘', { type: 'warning' }); return }
      const problem = store.saveZoneObstacle(zone.id, obstacle)
      if (problem) { notify(problem, { type: 'error' }); return }
      cancelAnnotationTool()
      notify(obstacleLabel(kind) + '已保存', { type: 'success' })
    } else if (tool.value === 'region-rect') {
      const minX = Math.min(startW.x, endW.x), maxX = Math.max(startW.x, endW.x)
      const minY = Math.min(startW.y, endW.y), maxY = Math.max(startW.y, endW.y)
      const region: LayoutRegion = {
        regionId: uid('rg'),
        spaceId: zone.id,
        name: nextLayoutRegionName(layoutRegionsForZone(zone)),
        polygonMm: [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]],
        shape: 'rect',
        isPrimary: !layoutRegionsForZone(zone).length,
        visible: true,
        enabled: true,
      }
      const problem = store.saveZoneLayoutRegion(zone.id, region)
      if (problem) { notify(problem, { type: 'error' }); return }
      cancelAnnotationTool()
      notify('泡泡图已保存', { type: 'success' })
    } else if (tool.value === 'region-ellipse') {
      const constrained = constrainSquareEnd(startW, endW, shiftPressed.value)
      const minX = Math.min(startW.x, constrained.x), maxX = Math.max(startW.x, constrained.x)
      const minY = Math.min(startW.y, constrained.y), maxY = Math.max(startW.y, constrained.y)
      const boundsMm: Array<[number, number]> = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
      const polygonMm = ellipseRingFromBounds(boundsMm)
      if (!polygonMm) { notify('请拖出清晰的圆形范围', { type: 'warning' }); return }
      const region: LayoutRegion = {
        regionId: uid('rg'),
        spaceId: zone.id,
        name: nextLayoutRegionName(layoutRegionsForZone(zone)),
        polygonMm,
        shape: 'ellipse',
        ellipseBoundsMm: boundsMm,
        isPrimary: !layoutRegionsForZone(zone).length,
        visible: true,
        enabled: true,
      }
      const problem = store.saveZoneLayoutRegion(zone.id, region)
      if (problem) { notify(problem, { type: 'error' }); return }
      cancelAnnotationTool()
      notify('泡泡图已保存', { type: 'success' })
    } else if (tool.value.startsWith('facility-')) {
      const kind = activeFacilityKind.value
      let pointsMm: Array<[number, number]> | null = null
      if (kind === 'SKIRTING') {
        const line = lineOnZoneWall(zone, startW, endW)
        if (!line) { notify('请沿选中空间的墙边拖出踢脚线', { type: 'warning' }); return }
        pointsMm = line
      } else {
        const minX = Math.min(startW.x, endW.x), maxX = Math.max(startW.x, endW.x)
        const minY = Math.min(startW.y, endW.y), maxY = Math.max(startW.y, endW.y)
        pointsMm = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
      }
      const facility: SpatialFacility = {
        facilityId: uid('fa'),
        kind,
        spaceId: zone.id,
        shape: kind === 'SKIRTING' ? 'polyline' : 'polygon',
        pointsMm,
        visible: true,
        source: 'MANUAL',
      }
      const problem = store.saveZoneFacility(zone.id, facility)
      if (problem) { notify(problem, { type: 'error' }); return }
      cancelAnnotationTool()
      notify(facilityLabel(kind) + '已保存', { type: 'success' })
    }
    return
  }
  if (sketchDrag.value) {
    const draft = sketchDrag.value
    sketchDrag.value = null
    const ring = sketchShapeRing(draft.start, draft.current)
    const tooSmall = Math.abs(draft.current.x - draft.start.x) * camera.value.zoom < 6 || Math.abs(draft.current.y - draft.start.y) * camera.value.zoom < 6
    if (!ring || tooSmall) { notify('请拖出清晰的空间范围', { type: 'warning' }); return }
    saveSketchRing(ring, false)
    return
  }
  const draft = drag.value
  if (!draft) return
  if (draft.rotation) {
    const { angle, center } = draft.rotation
    cancelRotationDrag()
    if (selectedId.value === draft.zoneId && angle) await rotateSpace(draft.zoneId, angle, center)
    return
  }
  const zone = store.zones.find(item => item.id === draft.zoneId)
  const before = zone?.polygon
  if ((draft.cornerScale || draft.uniformScale) && draft.scaleInvalid) {
    // 零缩放、翻转或非法指针终点：放弃本次手势，不保存最后一个有效预览。
    drag.value = null
    return
  }
  if (!zone || !before || JSON.stringify(before) === JSON.stringify(draft.polygon)) {
    drag.value = null
    return
  }
  const polygon = draft.polygon.map(([x, y]): [number, number] => [x, y])
  drag.value = null
  const problem = ringProblem(polygon)
  if (problem) { notify(problem + '，已恢复拖动前轮廓', { type: 'error' }); return }
  // 纯整体平移沿用归属内容随空间移动，不触发清空拦截。
  if (detectTranslation(before, polygon)) {
    const saveProblem = await store.updateZonePolygon(draft.zoneId, polygon)
    if (saveProblem) notify('空间未移动：' + saveProblem, { type: 'error' })
    return
  }
  if (geometryGuard.value) return
  const row = zoneGuardRow(zone)
  const context = reviewContextVersion
  const decisions = await requestGeometryGuard(
    '调整轮廓会改变空间边框与面积',
    '',
    row ? [row] : [],
  )
  if (context !== reviewContextVersion) return
  if (decisions === null) { notify('已取消本次轮廓调整，空间与对象保持不变'); return }
  const decision = decisions[zone.id]
  if (decision === 'undo') { notify('已撤销本次轮廓调整，空间与对象保持不变'); return }
  const saveProblem = await store.updateZonePolygon(draft.zoneId, polygon, decision === 'clear' ? [draft.zoneId] : [])
  if (saveProblem) { notify('轮廓未保存：' + saveProblem, { type: 'error' }); return }
  if (decision === 'clear') notify('轮廓已更新；已清空该空间的结构类对象，可撤销', { type: 'success' })
}
function advance() {
  if (tracing.value || sketching.value) return
  if (store.layoutEntryBlocker) return
  const zone = store.zones.find(item => item.id === selectedId.value) || store.zones[0]
  if (zone) router.push(productSchemeRoute(workspace.currentFloorId, zone.id, route.query))
}

const reviewTools = computed(() => {
  const roomAnnotationTools = [
    { key: 'regions', icon: 'bubbleMark', label: '泡泡标注', active: openAnnotationPopover.value === 'regions' || tool.value.startsWith('region-'), disabled: readOnly.value || calibrating.value, expanded: openAnnotationPopover.value === 'regions', testId: 'toolbar-regions', activate: () => toggleAnnotationPopover('regions') },
    { key: 'constraints', icon: 'archMark', label: '建筑标注', active: openAnnotationPopover.value === 'constraints' || tool.value.startsWith('constraints-'), disabled: readOnly.value || calibrating.value, expanded: openAnnotationPopover.value === 'constraints', testId: 'toolbar-constraints', hint: '标柱、门洞净空、窗、禁放区', activate: () => toggleAnnotationPopover('constraints') },
    { key: 'facilities', icon: 'facilityMark', label: '设施标注', active: openAnnotationPopover.value === 'facilities' || tool.value.startsWith('facility-'), disabled: readOnly.value || calibrating.value, expanded: openAnnotationPopover.value === 'facilities', testId: 'toolbar-facilities', hint: '消防、电箱、踢脚线、电源、弱电', activate: () => toggleAnnotationPopover('facilities') },
    { key: 'channels', icon: 'channelMark', label: '通道标注', active: openAnnotationPopover.value === 'channels', disabled: readOnly.value || calibrating.value, expanded: openAnnotationPopover.value === 'channels', testId: 'toolbar-channels', activate: () => toggleAnnotationPopover('channels') },
  ]
  if (readOnly.value) return roomAnnotationTools
  return [
    {
      key: 'calibration', icon: 'calibrate', label: '尺寸校准', active: calibrating.value && !temporaryPanning.value,
      hint: '在底图上选取两点，输入两点之间的实际距离。按 Esc 或点击 × 退出。',
      activate: startCalibration,
    },
    {
      key: 'sketch', icon: 'newRoom', label: '新建房间', active: (openSketchPopover.value || tool.value === 'draw-space') && !temporaryPanning.value,
      disabled: calibrating.value, expanded: openSketchPopover.value, testId: 'tool-sketch',
      activate: toggleSketchPopover,
    },
    {
      key: 'edit', icon: 'editContour', label: '编辑轮廓', active: tool.value === 'edit' && !temporaryPanning.value,
      hint: '拖动顶点或边线调整轮廓。使用操作栏的退出按钮或按 Esc 退出。',
      activate: () => { cancelMeasure(); tool.value = 'edit' },
    },
    {
      key: 'merge', icon: 'mergeSpace', label: '合并空间', active: tool.value === 'merge' && !temporaryPanning.value,
      disabled: calibrating.value || zones.value.length < 2, testId: 'tool-merge',
      hint: '先点击要保留的空间，再点击要并入并删除的空间。按 Esc 或点击 × 退出。',
      activate: () => startBoolean('merge'),
    },
    {
      key: 'split', icon: 'splitSpace', label: '拆分空间', active: tool.value === 'split' && !temporaryPanning.value,
      disabled: calibrating.value || zones.value.length < 2, testId: 'tool-split',
      hint: '分别点击两个重叠的空间，去掉相交部分并拆分为独立空间。按 Esc 或点击 × 退出。',
      activate: () => startBoolean('split'),
    },
    {
      key: 'subtract', icon: 'subtractSpace', label: '剔除区域', active: tool.value === 'subtract' && !temporaryPanning.value,
      disabled: calibrating.value || !zones.value.length, testId: 'tool-subtract',
      hint: '支持沿柱边描点「画柱子剔除」，或切换为「两空间取交集」。按 Esc 或点击 × 退出。',
      activate: () => startColumnCutout(),
    },
    ...roomAnnotationTools,
  ]
})

const pointerTools = computed(() => [
  {
    key: 'select', icon: 'cursor', label: '选择', active: !measuring.value && tool.value === 'select' && !temporaryPanning.value,
    hint: readOnly.value ? '点击选择空间查看尺寸与属性，滚轮缩放画布。' : '拖动房间可移动。从空白处拖动可框选，也可按住 Shift 从房间内拖动。',
    activate: () => { cancelMeasure(); tool.value = 'select' },
  },
  {
    key: 'pan', icon: 'hand', label: '拖动', active: tool.value === 'pan' || temporaryPanning.value,
    hint: '先点击画布，再按住空格用左键拖动，也可用中键拖动。',
    activate: () => { cancelMeasure(); tool.value = 'pan' },
  },
  {
    key: 'measure', icon: 'measure', label: '测距', active: measuring.value && !temporaryPanning.value,
    testId: 'tool-measure', pressed: measuring.value,
    hint: '依次点击底图两点测量实际尺寸（如桌椅宽深），第二点接近水平/垂直时自动吸轴，按 Esc 退出。',
    activate: () => measuring.value ? cancelMeasure() : startMeasure(),
  },
])

const toolStates = computed<Record<string, SpaceToolbarToolState>>(() => ({
  mirror: { disabled: true, hint: '请先进入房间后使用' },
  rotate: { disabled: true, hint: '请先进入房间后使用' },
  brush: { disabled: true, hint: '功能开发中' },
  ...Object.fromEntries(reviewTools.value.map(item => [item.key, item])),
}))

function closePopoversOnOutsidePointerDown(event: PointerEvent) {
  if (!openSketchPopover.value && !openAnnotationPopover.value) return
  if (event.target instanceof Node && toolbarRoot.value?.contains(event.target)) return
  openSketchPopover.value = false
  openAnnotationPopover.value = null
}
onMounted(() => {
  window.addEventListener('keydown', onClearAllSpacesKeydown, true)
  window.addEventListener('keydown', traceKey)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('blur', cancelInteraction)
  document.addEventListener('pointerdown', closePopoversOnOutsidePointerDown, true)
  window.addEventListener('resize', clampAsideOnWindowResize)
  nextTick(() => {
    if (readOnly.value) return
    if (entryMode.value === 'blank' && store.zones.length === 0 && !store.floorPlan) {
      startSketch()
    } else if (entryMode.value === 'trace' && imageUrl.value) {
      showUnderlay.value = true
      underlayOpacity.value = 0.6
      if (!calibrated.value) startCalibration()
      else startSketch()
    }
  })
})
onBeforeUnmount(() => {
  if (measureErrorTimer) clearTimeout(measureErrorTimer)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  window.removeEventListener('keydown', traceKey)
  window.removeEventListener('keyup', keyUp)
  window.removeEventListener('blur', cancelInteraction)
  window.removeEventListener('resize', clampAsideOnWindowResize)
  document.removeEventListener('pointerdown', closePopoversOnOutsidePointerDown, true)
})
</script>

<template>
  <div class="space-review">
    <div v-if="store.floorPlanError" class="review-error" role="alert">{{ store.floorPlanError }}</div>
    <div v-if="readOnly" class="flex-none border-b border-bronze/40 bg-cream px-4 py-1 text-[11px] font-semibold text-bronze-dark" data-testid="space-review-audit-badge">
      只读查看：{{ workspace.currentProject?.workspaceName || '未归属工作区' }} · 管理员巡查视图，空间核对不可编辑。
    </div>
    <div ref="columnsRef" class="review-columns" :class="{ 'resizing-aside': resizingAside }" :style="columnsStyle">
      <div
        class="review-aside-resizer"
        :class="{ resizing: resizingAside }"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整右侧空间列表宽度"
        :aria-valuemin="ASIDE_MIN_WIDTH"
        :aria-valuemax="asideWidthLimit()"
        :aria-valuenow="asideWidth ?? undefined"
        tabindex="0"
        @pointerdown="startAsideResize"
        @pointermove="moveAsideResize"
        @pointerup="endAsideResize"
        @pointercancel="endAsideResize"
        @keydown="onAsideResizerKeydown"
      />
      <section class="review-canvas-panel review-panel">
        <div ref="toolbarRoot" class="relative flex-none">
          <OfficeCanvasSpaceToolbar
            v-model:settings-open="layerMenuOpen" v-model:show-dimensions="showDimensions" v-model:show-outline="showOutline"
            v-model:show-underlay="showUnderlay" v-model:underlay-opacity="underlayOpacity"
            :primary="{ label: '进入房间', icon: 'enterRoom', testId: 'enter-room', disabled: !selectedId || reviewActionBlocked, ariaDisabled: !selectedId || !!enterRoomBlocker || reviewActionBlocked, title: enterRoomBlocker || '进入选中房间的家具排版与选品' }"
            :tools="toolStates" :pointer-tools="pointerTools" :zoom-percent="zoomPercent" :inert="!!tracing || !!sketching"
            :hide-history="readOnly" :history-blocked="historyBlocked" :undo-disabled="undoDisabled" :redo-disabled="redoDisabled"
            :hide-settings="pointCollecting" :batch-delete-count="toolbarBatchDeleteCount" :batch-delete-disabled="toolbarBatchDeleteDisabled"
            :clear-spaces="{ disabled: clearSpacesButtonDisabled, hint: clearSpacesButtonHint }"
            @primary="onEnterRoom" @undo="undoEdit()" @redo="redoEdit()" @batch-delete="deleteMarqueeSelectedSpaces" @zoom-out="zoom(1 / 1.2)" @zoom-in="zoom(1.2)"
            @zoom-percent="setZoomPercent" @fit="fit('selected')" @fit-all="fit('all')" @clear-spaces="openClearAllSpacesDialog"
          >
            <template #popover-sketch>
              <div v-if="openSketchPopover" class="toolbar-shape-popover" data-testid="sketch-popover" @click.stop>
                <button type="button" class="toolbar-shape-btn" :class="{ active: sketching && sketchShape === 'rect' }" data-testid="sketch-shape-rect" title="矩形" aria-label="矩形新建房间" @click="startSketchWithShape('rect')">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="1" /></svg>
                </button>
                <button type="button" class="toolbar-shape-btn" :class="{ active: sketching && sketchShape === 'poly' }" data-testid="sketch-shape-poly" title="描点画图" aria-label="描点画图新建房间" @click="startSketchWithShape('poly')">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16h5V7h7v8h6" /></svg>
                </button>
              </div>
            </template>
            <template #popover-regions>
              <OfficeCanvasSpaceAnnotationPopovers v-if="openAnnotationPopover === 'regions'" open-popover="regions" :zone="selected" :read-only="readOnly" review @close="openAnnotationPopover = null" @start-region="startAnnotationRegion" />
            </template>
            <template #popover-constraints>
              <OfficeCanvasSpaceAnnotationPopovers v-if="openAnnotationPopover === 'constraints'" open-popover="constraints" :zone="selected" :read-only="readOnly" review @close="openAnnotationPopover = null" @start-constraint="startAnnotationConstraint" />
            </template>
            <template #popover-facilities>
              <OfficeCanvasSpaceAnnotationPopovers v-if="openAnnotationPopover === 'facilities'" open-popover="facilities" :zone="selected" :read-only="readOnly" review @close="openAnnotationPopover = null" @start-facility="startAnnotationFacility" @open-ceiling-height="openCeilingHeight" />
            </template>
            <template #popover-channels>
              <OfficeCanvasSpaceAnnotationPopovers v-if="openAnnotationPopover === 'channels'" open-popover="channels" :zone="selected" :read-only="readOnly" review @close="openAnnotationPopover = null" />
            </template>
          </OfficeCanvasSpaceToolbar>
        </div>
        <div v-if="showTraceGuide" data-testid="trace-guide-bar" class="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-accent-tint/60 px-3 py-2 text-xs">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-semibold text-accent-ink">垫图描摹引导：</span>
            <button
              type="button"
              class="rounded-md border px-2 py-0.5 font-medium transition"
              :class="!calibrated ? 'border-accent bg-accent text-white' : 'border-accent-line bg-white text-accent-ink'"
              @click="startCalibration"
            >
              {{ calibrated ? '✓ ① 已校准比例' : '① 两点校准比例' }}
            </button>
            <button
              type="button"
              class="rounded-md border px-2 py-0.5 font-medium transition"
              :class="calibrated ? 'border-accent bg-accent text-white' : 'border-line bg-white text-muted'"
              :disabled="!calibrated"
              @click="startSketch"
            >
              ② 沿底图描摹空间
            </button>
          </div>
          <div class="flex items-center gap-2 text-[11px] text-muted">
            <label class="flex items-center gap-1.5">
              底图透明度
              <input v-model.number="underlayOpacity" type="range" min="0.2" max="1" step="0.05" class="w-20 accent-[var(--accent)]">
            </label>
            <button type="button" class="rounded border border-line bg-white px-2 py-0.5 text-ink hover:bg-[#f4f2f7]" @click="showUnderlay = !showUnderlay">
              {{ showUnderlay ? '隐藏底图' : '显示底图' }}
            </button>
            <button type="button" class="px-1 text-muted hover:text-ink" aria-label="关闭描摹引导" @click="traceGuideDismissed = true">×</button>
          </div>
        </div>
        <div v-if="sketching && sketchShape === 'poly'" class="contour-edit-bar" data-testid="sketch-bar">
          <span>已选 {{ sketching.points.length }} 点</span>
          <button :disabled="!sketching.points.length" @click="sketching.points.pop()">退回一点</button>
          <button :disabled="sketching.points.length < 3" data-testid="sketch-save" @click="applySketch">完成</button>
          <div class="review-tool-exit">
            <small>按 Esc 或</small>
            <button type="button" class="review-cancel-x" title="放弃未保存的空间并退出画新空间" aria-label="放弃未保存的空间并退出画新空间" data-testid="cancel-sketch" @click="cancelSketch">×</button>
          </div>
        </div>
        <div v-if="isBooleanTool" class="contour-edit-bar" data-testid="boolean-bar">
          <div v-if="tool === 'subtract'" class="sketch-shapes">
            <button type="button" :class="{ active: columnCutting }" data-testid="subtract-mode-columns" @click="startColumnCutout">画柱子剔除</button>
            <button type="button" :class="{ active: !columnCutting }" :disabled="zones.length < 2" data-testid="subtract-mode-zones" @click="startBoolean('subtract')">两空间取交集</button>
          </div>
          <template v-if="columnCutting">
            <span data-testid="column-cutout-progress">沿柱边逐点点击并闭合（Enter 完成当前柱形），可连续画多个柱形；已完成 {{ columnDrafts.length }} 个，当前 {{ columnPoints.length }} 点</span>
            <button type="button" :disabled="!columnPoints.length && !columnDrafts.length" data-testid="column-cutout-undo-draft" @click="undoColumnDraft">撤回一点 / 柱形</button>
            <button type="button" :disabled="!columnDrafts.length && columnPoints.length < 3" data-testid="apply-column-cutout" @click="applyColumnCutout">一键剔除（{{ columnDrafts.length + (columnPoints.length >= 3 ? 1 : 0) }}）</button>
          </template>
          <span v-else-if="!booleanPicks.length">{{ tool === 'merge' ? '第 1/2 步：点击最终要保留的空间。第二个点选的空间将被并入并删除。' : tool === 'split' ? '第 1/2 步：点击第一个重叠空间；下一步点击第二个空间，去掉两者相交部分。' : '第 1/2 步：点击第一个空间；下一步点击第二个空间，只保留两者相交区域。' }}</span>
          <span v-else-if="tool === 'merge'">第 2/2 步：点击要并入「{{ booleanZoneName(booleanPicks[0]) }}」的空间。该空间将被删除，家具与标注转入「{{ booleanZoneName(booleanPicks[0]) }}」。</span>
          <span v-else-if="tool === 'split'">第 2/2 步：点击与「{{ booleanZoneName(booleanPicks[0]) }}」重叠的另一个空间，去掉相交部分。</span>
          <span v-else>第 2/2 步：点击与「{{ booleanZoneName(booleanPicks[0]) }}」重叠的另一个空间，仅保留相交区域。</span>
          <div class="review-tool-exit">
            <small>按 Esc 或</small>
            <button type="button" class="review-cancel-x" :title="tool === 'merge' ? '退出合并空间' : tool === 'split' ? '退出拆分空间' : '退出剔除区域'" :aria-label="tool === 'merge' ? '退出合并空间' : tool === 'split' ? '退出拆分空间' : '退出剔除区域'" data-testid="cancel-boolean" @click="cancelBoolean">×</button>
          </div>
        </div>
        <div v-if="tool === 'edit' || tracing" class="contour-edit-bar" data-testid="edit-bar">
          <template v-if="tracing">
            <span>正在重描「{{ selected?.name }}」：沿墙内侧逐点点击，近水平或垂直时自动吸轴，已选 {{ tracing.points.length }} 点</span>
            <button :disabled="!tracing.points.length" @click="tracing.points.pop()">退回一点</button>
            <button :disabled="tracing.points.length < 3" @click="applyTrace">保存轮廓</button>
            <button type="button" class="review-cancel-x" title="放弃未保存的轮廓并退出重描" aria-label="放弃未保存的轮廓并退出重描" @click="cancelTrace">×</button>
          </template>
          <template v-else>
            <span>拖动角点缩放（Alt 等比缩放），拖动边框调整边长；点击角点可输入边长数值；点击 ＋ 补转折点。</span>
            <button :disabled="!selectedVertex" title="也可选中顶点后按 Delete" @click="deleteSelectedVertex">删除顶点</button>
            <button :disabled="!selected" @click="startTrace">沿墙重描轮廓</button>
            <div class="review-tool-exit">
              <small>按 Esc 或</small>
              <button type="button" class="review-cancel-x" title="退出编辑轮廓" aria-label="退出编辑轮廓" data-testid="cancel-edit" @click="exitEditMode">×</button>
            </div>
          </template>
        </div>
        <div v-if="isAnnotationTool && tool !== 'region-rect' && tool !== 'region-ellipse'" class="contour-edit-bar" data-testid="annotation-bar">
          <span>{{ annotationBarHint }}</span>
          <template v-if="tool === 'region-poly'">
            <button type="button" :disabled="!annotationPolyPoints.length" @click="undoAnnotationPolyPoint">退回一点</button>
            <button type="button" :disabled="annotationPolyPoints.length < 3" data-testid="annotation-poly-save" @click="commitAnnotationPolyRegion">完成</button>
          </template>
          <div class="review-tool-exit">
            <small>按 Esc 或</small>
            <button type="button" class="review-cancel-x" title="取消当前标注" aria-label="取消当前标注" data-testid="cancel-annotation" @click="cancelAnnotationTool">×</button>
          </div>
        </div>
        <div v-if="calibrating" class="contour-edit-bar" data-testid="calibration-bar">
          <span>{{ calibrationPoints.length < 2 ? `两点校准：请依次点击已知尺寸边的两个端点（已选 ${calibrationPoints.length}/2 点）` : '两点校准：已选两个端点，请在画布中输入实际长度并应用' }}</span>
          <div class="review-tool-exit">
            <small>按 Esc 或</small>
            <button type="button" class="review-cancel-x" title="放弃未保存的校准内容并退出校准" aria-label="放弃未保存的校准内容并退出校准" data-testid="cancel-calibration" @click="cancelCalibration">×</button>
          </div>
        </div>
        <div v-if="measuring" class="contour-edit-bar measure-operation-bar" :class="{ error: !!measureError }" data-testid="measure-hint" :data-state="measureNeedsCalibration ? 'needs-calibration' : measureError ? 'error' : 'hint'" role="status">
          <template v-if="measureNeedsCalibration">
            <span>图纸尚未校准比例，测距需要真实尺寸：请先完成尺寸校准，再测量底图上的桌椅等图案</span>
            <button v-if="!readOnly" type="button" data-testid="measure-start-calibration" @click="startCalibrationForMeasure">开始尺寸校准</button>
          </template>
          <span v-else>{{ measureHint }}</span>
          <button type="button" data-testid="cancel-measure" @click="cancelMeasure">退出测距</button>
        </div>
        <div class="review-result-overlay">
          <NotifyHost class="review-result-host" :scope-ids="['space-review']" />
        </div>
        <div class="review-canvas">
          <div class="review-canvas-top">
            <div v-if="selectedSpace && !pointCollecting" class="canvas-space-props" data-testid="canvas-space-props">
              <strong :title="selectedSpace.name">{{ selectedSpace.name }}</strong>
              <label v-if="selected">功能分区
                <select :value="assignedDisplayCategory(selected)" :disabled="!canBatchEdit || selected.locked || store.canvasCartBusy"
                  aria-label="功能分区" data-testid="review-display-category" @focus="void loadProjectCategories()" @change="changeReviewDisplayCategory">
                  <optgroup label="常用分类">
                    <option v-for="option in SPACE_DISPLAY_CATEGORIES" :key="option.value" :value="option.value">{{ option.label }}</option>
                    <option v-if="selected.displayCategory && !isCustomDisplayCategory(selected.displayCategory) && !SPACE_DISPLAY_CATEGORIES.some(option => option.value === selected?.displayCategory)"
                      :value="selected.displayCategory">{{ displayCategoryLabel(selected.displayCategory) }}</option>
                  </optgroup>
                  <optgroup v-if="projectCategories.length" label="项目自定义">
                    <option v-for="entry in projectCategories" :key="entry.name" :value="customDisplayCategory(entry.name)">{{ entry.name }}</option>
                  </optgroup>
                  <option :value="ADD_DISPLAY_CATEGORY">＋ 新增分类</option>
                </select>
              </label>
              <button v-if="canBatchEdit" type="button" class="review-category-manage" @click="openCategoryManager">管理分类</button>
            </div>
          </div>
          <span v-if="isExample" class="example-label">界面示例 · 演示几何</span>
          <SpatialCanvas ref="spatialCanvas" :scene="sceneForView" :camera="camera" :selected-space-id="selectedId" :selected-space-ids="marqueeSelectedIds" :selected-vertex-id="selectedVertex?.zoneId === selectedId ? selectedId + '-V-' + selectedVertex.index : null" :tool="tool" :obstacle-editing="false" :interaction-active="!!drag" :can-rotate="!readOnly && !store.canvasCartBusy && !geometryGuard && !selected?.locked" :problem-space-ids="problemSpaceIds" :space-colors="structureColors.byCanvasZoneId" :trace-color="traceColor"
            :pointer-in-source-coordinates="calibrating || !!tracing || !!sketching || columnCutting || measuring" :measure-active="measuring" :measure-points="measurePoints" :measure-hover="measureHover" :axis-guides="axisGuides" :scale-modifier-active="tool === 'edit' && (altPressed || !!drag?.uniformScale)" :contour-original="scaleOriginalRing" :calibration-points="calibrationPoints" :trace-points="tracing?.points || sketchPreview || columnPoints" :trace-hover-active="!!tracing || columnCutting" :trace-hover="pointHover" :draft-rings="columnDrafts"
            :annotation-zones="focusedZoneId ? zones.filter(z => z.id === focusedZoneId) : zones" :annotation-draft="annotationDraftPreview" :obstacle-draft="obstacleDraftPreview" :obstacle-draft-kind="activeConstraintKind"
            :fallback-image-url="imageUrl" :show-underlay="showUnderlay" :show-outline="showOutline"
            :show-dimensions="showDimensions" :underlay-opacity="underlayOpacity" :original-geometries="originalGeometries"
            @viewport="onViewport" @update-camera="onCameraUpdate" @zoom-at="zoom" @pan-change="temporaryPanning = $event" @select-space="selectSpace" @marquee-select="onMarqueeSelect" @space-context-menu="onSpaceContextMenu" @space-label="onSpaceLabel" @select-vertex="selectVertex" @edit-dimension="openDimensionEdit" @insert-vertex="insertVertex" @transform-start="startTransform" @rotate-start="startRotate" @pointer-cancel="cancelInteraction"
            :annotation-hover-active="tool === 'region-poly'" :cursor-override="annotationPolyCursor"
            @pointer-down="pointerDown" @pointer-move="pointerMove" @pointer-up="pointerUp" @pointer-leave="pointerLeave" @blank-pointer-down="blankPointerDown" />
          <div v-if="dimensionEditing" class="absolute z-30 flex items-center gap-1.5 rounded-md border border-accent bg-white px-2 py-1.5 text-xs shadow-panel" :style="dimensionEditStyle" data-testid="dimension-edit-popover" @pointerdown.stop>
            <input ref="dimensionInputRef" v-model="dimensionInputValue" type="number" min="1" step="any" class="w-20 rounded border border-line px-1.5 py-0.5 text-xs text-ink outline-none focus:border-accent" aria-label="边长数值 (mm)" data-testid="dimension-length-input" @keydown.enter.prevent="applyDimensionEdit" @keydown.esc.prevent.stop="closeDimensionEdit">
            <span class="text-[11px] text-muted">mm</span>
            <button type="button" class="rounded bg-accent px-2 py-0.5 text-[11px] font-medium text-white" data-testid="dimension-length-confirm" @mousedown.prevent @click="applyDimensionEdit">确定</button>
            <button type="button" class="rounded border border-line px-1.5 py-0.5 text-[11px] text-muted" data-testid="dimension-length-cancel" @mousedown.prevent @click="closeDimensionEdit">×</button>
          </div>
          <div v-if="scaleDragHint" class="pointer-events-none absolute z-30 border border-line bg-white/95 px-2 py-1.5 text-[11px] text-[#4f493f] shadow-panel" :style="scaleDragHint.style" data-testid="contour-scale-hint">
            <div>{{ scaleDragHint.text }}</div>
            <div class="mt-0.5 text-[10px] text-muted">Esc 取消本次拖拽</div>
          </div>
          <div v-if="rotateDragHint" class="pointer-events-none absolute z-30 border border-line bg-white/95 px-2 py-1.5 text-[11px] font-semibold text-accent-ink shadow-panel" :style="rotateDragHint.style" data-testid="rotate-drag-hint">
            <div>{{ rotateDragHint.text }}</div>
            <div class="mt-0.5 text-[10px] font-normal text-muted">Esc 取消本次旋转</div>
          </div>
          <NotifyHost :scope-ids="['space-review']" placement="canvas-center" />
          <div v-if="!imageReady && !sketching && !usingLocalUnderlay && (store.floorPlan || !zones.length)" class="missing-source-note">
            <template v-if="!store.floorPlan">
              <strong>空白手动画布</strong>
              <p>无需图纸：点击「新建房间」逐点描出房间轮廓，单位为毫米；也可以返回项目总览上传图纸识别。</p>
              <button v-if="!readOnly" type="button" data-testid="sketch-start-overlay" @click="startSketch">开始画空间</button>
              <NuxtLink :to="projectOverviewRoute(workspace.currentFloorId)">返回项目总览 →</NuxtLink>
            </template>
            <template v-else>
              <strong>{{ imageUrl ? '底图定位信息待补充' : '当前草稿未关联可对照底图' }}</strong><p>请重新应用带原图与轮廓的识别结果；原草稿保留，可撤销编辑。</p><NuxtLink :to="projectOverviewRoute(workspace.currentFloorId)">返回项目总览 →</NuxtLink>
            </template>
          </div>
          <div v-if="measureReadout && measureLabelAnchor" class="measure-readout" data-testid="measure-readout" :style="{ left: measureLabelAnchor.x + 'px', top: measureLabelAnchor.y + 'px' }">{{ measureReadout }}</div>
          <form v-if="calibrationInputAnchor" class="calibration-inline" :style="{ left: calibrationInputAnchor.x + 'px', top: calibrationInputAnchor.y + 'px' }" data-testid="calibration-form" @submit.prevent="applyCalibrationInput">
            <label>实际长度<input ref="calibrationInput" v-model.number="calibrationLength" aria-label="校准参考长度（毫米）" type="number" min="1" step="any"><span>mm</span></label>
            <div class="calibration-inline-actions">
              <button type="submit" :disabled="!Number.isFinite(calibrationLength) || calibrationLength <= 0">应用校准</button>
              <button type="button" class="review-cancel-x" title="放弃未保存的校准内容并退出校准" aria-label="放弃未保存的校准内容并退出校准" @click="cancelCalibration">×</button>
            </div>
          </form>
          <form v-if="labelEditAnchor" class="calibration-inline label-inline" novalidate :style="{ left: labelEditAnchor.x + 'px', top: labelEditAnchor.y + 'px' }" data-testid="label-inline" @submit.prevent="applyLabelEdit" @pointerdown="labelPanelPointerDown">
            <header class="label-inline-head">
              <strong>房间设置</strong>
              <button type="button" class="review-cancel-x" title="放弃未保存的名称编辑并关闭" aria-label="放弃未保存的名称编辑并关闭" @click="closeLabelEdit">×</button>
            </header>
            <div class="label-field">
              <span class="label-field-name">房间名称</span>
              <div class="label-name-combo">
                <input v-model="labelName" role="combobox" :aria-expanded="labelNameOpen" aria-label="画布空间名称" data-testid="label-name-input" maxlength="40" autocomplete="off"
                  @focus="labelNameOpen = true" @input="labelNameOpen = true; labelNameFilter = labelName" @keydown.down.prevent="labelNameOpen = true">
                <button type="button" class="label-combo-toggle" aria-label="展开房间名称候选" data-testid="label-name-toggle" @click="labelNameOpen = !labelNameOpen">▾</button>
                <div v-if="labelNameOpen && labelNameSuggestions.length" class="label-options" data-testid="label-name-options" role="listbox">
                  <button v-for="name in labelNameSuggestions" :key="name" type="button" class="label-option" role="option" :aria-selected="name === labelName" @click="chooseLabelName(name)">{{ name }}</button>
                </div>
              </div>
            </div>
            <div class="label-field">
              <span class="label-field-name">功能分区</span>
              <div class="label-category-select">
                <button type="button" class="label-select-trigger" data-testid="label-category-trigger" aria-label="画布功能分区" :aria-expanded="labelCategoryOpen" @click="labelCategoryOpen = !labelCategoryOpen">
                  <i class="label-swatch" :style="labelSwatchStyle(labelCategory)"></i>
                  <span class="label-select-text">{{ labelCategoryOptions.find(item => item.value === labelCategory)?.label || displayCategoryLabel(labelCategory) }}</span><span class="label-caret">▾</span>
                </button>
                <div v-if="labelCategoryOpen" class="label-options" data-testid="label-category-options" role="listbox">
                  <button v-for="option in labelCategoryOptions" :key="option.value" type="button" class="label-option" role="option" :aria-selected="option.value === labelCategory" :data-testid="'label-category-option-' + option.value" @click="chooseLabelCategory(option.value)">
                    <i class="label-swatch" :style="labelSwatchStyle(option.value)"></i><span>{{ option.label }}</span>
                  </button>
                  <div class="label-custom-category">
                    <template v-if="labelCustomAdding">
                      <input v-model="labelCustomName" data-testid="label-custom-category-input" aria-label="功能分区名称" :maxlength="MAX_DISPLAY_CATEGORY_NAME_LENGTH" placeholder="新功能分区名称" @keydown.enter.prevent="confirmCustomCategory">
                      <button type="button" data-testid="label-custom-category-confirm" @click="confirmCustomCategory">确定</button>
                    </template>
                    <button v-else type="button" class="label-custom-add" data-testid="label-custom-category-add" aria-label="新增功能分区" @click="labelCustomAdding = true">+</button>
                  </div>
                </div>
              </div>
            </div>
            <div class="label-field">
              <span class="label-field-name">开间</span>
              <div class="label-number">
                <input v-model.number="labelWidth" type="number" min="1" step="10" aria-label="画布空间开间（毫米）" data-testid="label-width-input" :disabled="!labelDimensionEditable" :placeholder="calibrated ? '' : '待校准'">
                <span class="label-steppers">
                  <button type="button" data-testid="label-width-up" aria-label="开间增加 10 毫米" :disabled="!labelDimensionEditable" @pointerdown.stop @click="stepLabelDimension('width', 10)">▲</button>
                  <button type="button" data-testid="label-width-down" aria-label="开间减少 10 毫米" :disabled="!labelDimensionEditable" @pointerdown.stop @click="stepLabelDimension('width', -10)">▼</button>
                </span>
                <span class="label-unit">mm</span>
              </div>
            </div>
            <div class="label-field">
              <span class="label-field-name">进深</span>
              <div class="label-number">
                <input v-model.number="labelDepth" type="number" min="1" step="10" aria-label="画布空间进深（毫米）" data-testid="label-depth-input" :disabled="!labelDimensionEditable" :placeholder="calibrated ? '' : '待校准'">
                <span class="label-steppers">
                  <button type="button" data-testid="label-depth-up" aria-label="进深增加 10 毫米" :disabled="!labelDimensionEditable" @pointerdown.stop @click="stepLabelDimension('depth', 10)">▲</button>
                  <button type="button" data-testid="label-depth-down" aria-label="进深减少 10 毫米" :disabled="!labelDimensionEditable" @pointerdown.stop @click="stepLabelDimension('depth', -10)">▼</button>
                </span>
                <span class="label-unit">mm</span>
              </div>
            </div>
            <div class="label-field">
              <span class="label-field-name">净高度</span>
              <div class="label-number">
                <input v-model.number="labelHeight" type="number" min="1" step="10" aria-label="画布空间净高度（毫米）" data-testid="label-height-input" :disabled="readOnly">
                <span class="label-steppers">
                  <button type="button" data-testid="label-height-up" aria-label="净高度增加 10 毫米" :disabled="readOnly" @pointerdown.stop @click="stepLabelDimension('height', 10)">▲</button>
                  <button type="button" data-testid="label-height-down" aria-label="净高度减少 10 毫米" :disabled="readOnly" @pointerdown.stop @click="stepLabelDimension('height', -10)">▼</button>
                </span>
                <span class="label-unit">mm</span>
              </div>
            </div>
            <p v-if="labelDimensionHint" class="label-inline-hint">{{ labelDimensionHint }}</p>
            <div class="calibration-inline-actions label-inline-actions"><button type="submit" class="label-save" data-testid="label-save" :disabled="!labelName.trim() || savingCategory">保存</button></div>
          </form>
          <div class="review-legend"><span><i class="category-swatch"></i>空间用途分区</span><span><i class="problem"></i>需修正 / 不可用</span><span><i class="selected"></i>当前选中</span></div>
          <div class="review-scale" v-if="calibrated && scaleWidth > 20 && scaleWidth < viewport.width / 2" :style="{ width: scaleWidth + 'px' }"><span>0</span><span>2 m</span><i :style="{ width: scaleWidth + 'px' }"></i></div>
        </div>
        <footer class="review-canvas-footer">
          <div>
            <span><b>{{ zones.length }}</b> 个空间</span>
            <span class="pending-total"><b>{{ pendingCount }}</b> 待复核</span>
            <span v-if="problemSpaceIds.length" class="review-footer-warning" data-testid="review-footer-warning">空间不可用时，影响自动家具排列！</span>
          </div>
        </footer>
      </section>
      <aside ref="roomsRef" class="review-rooms review-panel">
        <ReviewRoomList :zones="zones" :selected-id="selectedId" :readonly="readOnly" :confirming-review-id="confirmingReviewId"
          :space-colors="structureColors.byCanvasZoneId" :review-action-blocked="reviewActionBlocked" :rename-blocked="!!tracing || calibrating || sketching" :suppress-warnings="suppressListWarnings"
          :delete-disabled="!!tracing || calibrating" show-sketch batch-enabled :can-batch-edit="canBatchEdit"
          :completed-count="completedReviewCount" :context-key="batchSelectionContext" :allow-single-delete="false" :show-swatches="false" :rename-many="renameRooms"
          @select="selectSpace" @confirm="confirmReview" @delete="deleteSpace" @delete-many="deleteCheckedSpaces" @rename="renameRoom" @locked="notify('已锁定，请先解锁', { type: 'warning' })" @sketch="startSketch" />
        <div class="review-room-actions">
          <button v-if="!readOnly && manualReviewCount" class="review-all-button" type="button" :disabled="reviewActionBlocked" title="确认已人工核对全层空间；无法确认的空间会列出原因" data-testid="confirm-all-review" @click="confirmAllReviews">{{ confirmingAll ? '复核确认中…' : '一键复核（' + manualReviewCount + '）' }}</button>
          <button
            v-else
            class="enter-product-canvas-button"
            type="button"
            :disabled="!zones.length"
            :title="!zones.length ? '请先识别或新建空间' : undefined"
            data-testid="enter-product-canvas"
            @click="onEnterProductCanvas"
          >
            <span class="enter-product-canvas-label">进入产品画布</span>
            <span class="enter-product-canvas-arrow" aria-hidden="true">
              <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
            </span>
          </button>
        </div>
      </aside>
    </div>
    <RoomActionMenu v-if="roomActionMenu && roomActionZone" :x="roomActionMenu.x" :y="roomActionMenu.y" :locked="roomActionZone.locked" :has-furniture="store.furnitureForZone(roomActionZone.id).length > 0" :has-clipboard="!!store.roomLayoutClipboard" :busy="advancingLayout || store.canvasCartBusy" @close="roomActionMenu = null" @action="onRoomAction" />
    <div v-if="overlapEnterDialog" class="review-overlap-backdrop" role="presentation" @click.self="closeOverlapEnterDialog" @keydown.esc.window="closeOverlapEnterDialog">
      <div class="review-overlap-dialog" role="dialog" aria-modal="true" aria-labelledby="overlap-enter-title" data-testid="overlap-enter-dialog">
        <h3 id="overlap-enter-title">检测到空间重叠</h3>
        <p class="review-overlap-desc">
          「{{ overlapEnterDialog.zoneName }}」与「{{ overlapEnterDialog.overlapNames.join('」「') }}」存在边界重叠。
          各空间画布相互隔离，互不影响各自的家具摆放，您可以直接忽略并进入家具摆放，或返回调整轮廓。
        </p>
        <div class="review-overlap-actions">
          <button type="button" class="review-overlap-cancel" data-testid="overlap-enter-cancel" @click="closeOverlapEnterDialog">返回调整</button>
          <button type="button" class="review-overlap-confirm" data-testid="overlap-enter-confirm" @click="confirmEnterOverlappingRoom">忽略并进入家具摆放</button>
        </div>
      </div>
    </div>
    <div v-if="clearAllSpacesOpen" class="clear-spaces-backdrop" role="presentation" @click.self="closeClearAllSpacesDialog">
      <section class="clear-spaces-dialog" role="dialog" aria-modal="true" aria-labelledby="clear-all-spaces-title" aria-describedby="clear-all-spaces-desc" data-testid="clear-all-spaces-dialog">
        <header class="clear-spaces-head">
          <span class="clear-spaces-head-icon" aria-hidden="true"><AppIcon name="trash" size="5" /></span>
          <div class="clear-spaces-head-text">
            <h3 id="clear-all-spaces-title">一键清除全部空间</h3>
            <p class="clear-spaces-floor-line">当前楼层：<strong data-testid="clear-all-spaces-floor">{{ workspace.currentFloorName }}</strong></p>
          </div>
          <button type="button" class="clear-spaces-close" aria-label="关闭" :disabled="clearAllSpacesBusy" @click="closeClearAllSpacesDialog">
            <AppIcon name="close" size="4" />
          </button>
        </header>
        <div class="clear-spaces-body">
          <div>
            <p class="clear-spaces-desc" data-testid="clear-all-spaces-desc">
              将删除当前楼层的全部 {{ zones.length }} 个空间，以及空间内的家具、泡泡图、设施和关联购物车选品。
            </p>
            <p class="clear-spaces-keep">
              <AppIcon name="checkCircle" size="4" />
              <span>楼层底图与参考图保留，清除后可通过「撤销」（Ctrl+Z）恢复</span>
            </p>
          </div>
          <div class="clear-spaces-list-section">
            <div class="clear-spaces-list-header">
              <span class="clear-spaces-list-title">待清除空间</span>
              <span class="clear-spaces-count-badge" data-testid="clear-all-spaces-count">{{ clearAllSpacesItems.length }} 个空间</span>
            </div>
            <ul class="clear-spaces-list" data-testid="clear-all-spaces-list">
              <li v-for="item in clearAllSpacesItems" :key="item.id" class="clear-spaces-item" data-testid="clear-all-spaces-item">
                <span class="clear-spaces-item-name">
                  <span class="clear-spaces-item-name-text">{{ item.name }}</span>
                  <span v-if="item.locked" class="clear-spaces-item-locked">已锁定</span>
                </span>
                <span class="clear-spaces-item-furniture">{{ item.furnitureCount }} 件家具</span>
              </li>
            </ul>
          </div>
          <p v-if="lockedClearZones.length" class="clear-spaces-alert is-locked" role="alert" data-testid="clear-all-spaces-locked">
            <AppIcon name="warning" size="4" />
            <span>存在已锁定空间（{{ lockedClearZones.map(zone => zone.name).join('、') }}），请先解锁后再清除。</span>
          </p>
          <p v-if="clearAllSpacesError" class="clear-spaces-alert is-error" role="alert" data-testid="clear-all-spaces-error">{{ clearAllSpacesError }}</p>
        </div>
        <footer class="clear-spaces-footer">
          <button ref="clearAllSpacesCancelButton" type="button" class="clear-spaces-btn is-cancel" data-testid="clear-all-spaces-cancel" :disabled="clearAllSpacesBusy" @click="closeClearAllSpacesDialog">取消</button>
          <button type="button" class="clear-spaces-btn is-danger" data-testid="clear-all-spaces-confirm" :disabled="!canConfirmClearAllSpaces" @click="confirmClearAllSpaces">
            {{ clearAllSpacesBusy ? '正在清除…' : '确认清除' }}
          </button>
        </footer>
      </section>
    </div>
    <dialog ref="addCategoryDialog" data-testid="add-category-dialog" aria-labelledby="add-space-category-title" class="mx-auto my-auto w-96 max-w-[90vw] rounded-lg border border-line bg-white p-5 text-ink shadow-panel backdrop:bg-black/25" @close="resetAddCategoryDialog" @cancel="event => { if (addCategoryBusy) event.preventDefault() }">
      <form class="grid gap-3" @submit.prevent="submitAddCategory">
        <h3 id="add-space-category-title" class="text-sm font-semibold">新增功能分区</h3>
        <label class="grid gap-1 text-xs">功能分区名称
          <input ref="addCategoryInput" v-model="addCategoryName" :disabled="addCategoryBusy" maxlength="40" class="rounded border border-line px-2 py-1.5" aria-label="功能分区名称" data-testid="topbar-add-category-input" placeholder="请输入功能分区名称" autocomplete="off">
        </label>
        <p v-if="addCategoryError" role="alert" class="text-xs text-red-700">{{ addCategoryError }}</p>
        <div class="flex justify-end gap-2 text-xs">
          <button type="button" class="rounded border border-line px-3 py-1.5" :disabled="addCategoryBusy" @click="addCategoryDialog?.close()">取消</button>
          <button type="submit" class="rounded bg-[#7733a2] px-3 py-1.5 text-white disabled:opacity-45" data-testid="topbar-add-category-confirm" :disabled="addCategoryBusy || !addCategoryName.trim()">{{ addCategoryBusy ? '保存中…' : '确定' }}</button>
        </div>
      </form>
    </dialog>
    <dialog ref="categoryManager" aria-labelledby="manage-space-categories-title" class="mx-auto my-auto w-96 max-w-[90vw] rounded-lg border border-line bg-white p-5 text-ink shadow-panel backdrop:bg-black/25">
      <form class="grid gap-3" @submit.prevent="archiveCategory">
        <h3 id="manage-space-categories-title" class="text-sm font-semibold">管理自定义功能分区</h3>
        <p v-if="categoryLoading" role="status" class="text-xs text-muted">正在加载功能分区…</p>
        <template v-else-if="projectCategories.length">
          <label class="grid gap-1 text-xs">要删除的功能分区
            <select v-model="categoryToRemove" class="rounded border border-line px-2 py-1.5" :disabled="archivingCategory">
              <option v-for="entry in projectCategories" :key="entry.name" :value="entry.name">{{ entry.name }}</option>
            </select>
          </label>
          <p class="text-xs text-muted">删除后，本项目使用该功能分区的房间会回到「其他区」。</p>
        </template>
        <p v-else class="text-xs text-muted">当前项目没有可删除的自定义功能分区。</p>
        <p v-if="categoryError" role="alert" class="text-xs text-red-700">{{ categoryError }}</p>
        <div class="flex justify-end gap-2 text-xs">
          <button type="button" class="rounded border border-line px-3 py-1.5" @click="categoryManager?.close()">关闭</button>
          <button type="submit" class="rounded bg-red-700 px-3 py-1.5 text-white disabled:opacity-45" :disabled="!categoryToRemove || categoryLoading || archivingCategory || !canBatchEdit">{{ archivingCategory ? '正在删除…' : '删除功能分区' }}</button>
        </div>
      </form>
    </dialog>
    <OfficeCanvasCeilingHeightDialog :open="showCeilingHeightDialog" :zone="selected" @close="showCeilingHeightDialog = false" />
    <GeometryContentGuardDialog v-if="geometryGuard" :title="geometryGuard.title" :description="geometryGuard.description" :rows="geometryGuard.rows" :confirm-label="geometryGuard.confirmLabel" :variant="geometryGuard.variant" @resolve="resolveGeometryGuard" @cancel="cancelGeometryGuard" />
  </div>
</template>
