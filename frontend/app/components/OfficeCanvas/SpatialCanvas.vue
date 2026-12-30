<script setup lang="ts">
import type { SpatialFacility, SpatialFacilityKind, SpatialGeometry, SpatialObstacleKind, SpatialSceneSnapshot, SpatialSpace } from '~/types/spatial'
import FacilityGlyph from './FacilityGlyph.vue'
import type { ZoneObject } from '~/types/office'
import type { CameraTransform } from '~/utils/spatial/camera'
import { fromScreen, toScreen } from '~/utils/spatial/camera'
import { withApiBase } from '~/utils/apiBase'
import { polygonCentroid, polygonBounds } from '~/utils/spatial/geometry'
import { measureAxis, measureText } from '~/utils/spatial/reviewMeasure'
import type { AxisGuides, ContourOperation } from '~/utils/spatial/contourTransform'
import { obstacleLabel, windowLinePoints } from '~/utils/spatial/obstacles'
import { layoutRegionColor, layoutRegionsForZone } from '~/utils/spatial/layoutRegions'
import { FACILITY_POINT_MARKER_MM, facilitiesForZone } from '~/utils/spatial/facilities'
import { channelRects } from '~/utils/layoutChannels'
import { useCanvasSpacePan } from '~/composables/useCanvasSpacePan'
import { SPACE_ERROR_COLOR, spaceCategoryColor, type SpaceColorPair } from '~/utils/spatial/spaceColors'
import { clipMarquee, marqueeRect, polygonIntersectsMarquee } from '~/utils/spatial/marqueeSelection'

const props = withDefaults(defineProps<{
  scene: SpatialSceneSnapshot | null
  camera: CameraTransform
  selectedSpaceId?: string | null
  selectedSpaceIds?: string[]
  selectedVertexId?: string | null
  selectedObstacleId?: string | null
  obstacleDraft?: SpatialGeometry | null
  obstacleDraftKind?: SpatialObstacleKind
  pointerInSourceCoordinates?: boolean
  fallbackImageUrl?: string
  showUnderlay?: boolean
  showOutline?: boolean
  showDimensions?: boolean
  underlayOpacity?: number
  tool?: string
  calibrationPoints?: Array<{ x: number; y: number }>
  measureActive?: boolean
  measurePoints?: Array<{ x: number; y: number }>
  measureHover?: { x: number; y: number } | null
  originalGeometries?: SpatialGeometry[]
  tracePoints?: Array<{ x: number; y: number }>
  traceHoverActive?: boolean
  traceHover?: { x: number; y: number } | null
  draftRings?: Array<Array<{ x: number; y: number }>>
  interactionActive?: boolean
  axisGuides?: AxisGuides | null
  scaleModifierActive?: boolean
  contourOriginal?: Array<[number, number]> | null
  obstacleEditing?: boolean
  problemSpaceIds?: string[]
  annotationZones?: ZoneObject[]
  annotationDraft?: { shape: 'rect' | 'ellipse' | 'line' | 'poly'; points: Array<{ x: number; y: number }>; color: string } | null
  annotationHoverActive?: boolean
  cursorOverride?: 'move' | 'grabbing' | null
  spaceColors?: Map<string, SpaceColorPair>
  traceColor?: SpaceColorPair | null
  canRotate?: boolean
}>(), { showUnderlay: true, showOutline: true, showDimensions: true, underlayOpacity: 0.65, tool: 'select', obstacleEditing: true, problemSpaceIds: () => [], selectedSpaceIds: () => [], annotationZones: () => [], annotationDraft: null, annotationHoverActive: false, cursorOverride: null, canRotate: true })

const emit = defineEmits<{
  (e: 'selectSpace', id: string): void
  (e: 'marqueeSelect', ids: string[]): void
  (e: 'spaceContextMenu', payload: { spaceId: string; clientX: number; clientY: number }): void
  (e: 'spaceLabel', spaceId: string): void
  (e: 'selectObstacle', id: string | null): void
  (e: 'obstacleTransformStart', id: string, handle: string, point: { x: number; y: number }): void
  (e: 'selectVertex', spaceId: string, vertexId: string, modifiers: { uniformScale: boolean }): void
  (e: 'editDimension', spaceId: string, edgeVertexIds: [string, string], screen: { x: number; y: number }): void
  (e: 'blankPointerDown'): void
  (e: 'insertVertex', spaceId: string, edgeIndex: number): void
  (e: 'transformStart', spaceId: string, operation: ContourOperation, point: { x: number; y: number }): void
  (e: 'rotateStart', spaceId: string, point: { x: number; y: number }): void
  (e: 'pointerCancel'): void
  (e: 'pointerLeave'): void
  (e: 'pointerDown', p: { x: number; y: number }): void
  (e: 'pointerMove', p: { x: number; y: number }): void
  (e: 'pointerUp', p: { x: number; y: number }): void
  (e: 'zoomAt', factor: number, anchor: { x: number; y: number }): void
  (e: 'updateCamera', camera: CameraTransform): void
  (e: 'panChange', active: boolean): void
  (e: 'viewport', size: { width: number; height: number }): void
}>()

const svgRef = ref<SVGSVGElement | null>(null)
const { spacePanHeld, onCanvasEnter, onCanvasLeave, holdSpace, takeSpacePan, clearSpacePan } = useCanvasSpacePan()
const drag = ref<{
  pointerId: number
  screen: { x: number; y: number }
  camera: CameraTransform
  pan: boolean
  temporaryPan: boolean
  spacePan: boolean
  marquee?: { start: { x: number; y: number }; current: { x: number; y: number }; moved: boolean }
} | null>(null)
const MARQUEE_DRAG_THRESHOLD_PX = 4
let observer: ResizeObserver | null = null
const coordinateSystem = computed(() => props.scene?.workingCoordinateSystem ?? 'SOURCE_PAGE')
const selected = computed(() => props.scene?.spaces.find(space => space.spaceId === props.selectedSpaceId))
const multiSelectedSpaceIds = computed(() => new Set(props.selectedSpaceIds || []))
const isSelectedSpace = (spaceId: string) => props.selectedSpaceId === spaceId || multiSelectedSpaceIds.value.has(spaceId)
const marqueeBox = computed(() => {
  const marquee = drag.value?.marquee
  if (!marquee?.moved) return null
  const bounds = visibleMarquee(marquee.start, marquee.current)
  if (!bounds) return null
  return {
    x: bounds.minX,
    y: bounds.minY,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY,
  }
})
const problemSpaceIdSet = computed(() => new Set(props.problemSpaceIds || []))
const isProblemSpace = (spaceId: string) => problemSpaceIdSet.value.has(spaceId)
const spaceColorsFor = (space: SpatialSpace) => props.spaceColors?.get(space.spaceId) || spaceCategoryColor(space.displayCategory || space.category, space.displayCategoryColor)
const spaceFill = (space: SpatialSpace) => isProblemSpace(space.spaceId) ? SPACE_ERROR_COLOR.fill : spaceColorsFor(space).fill
const spaceFillOpacity = (space: SpatialSpace) => {
  const selectedMatch = isSelectedSpace(space.spaceId)
  if (isProblemSpace(space.spaceId)) return selectedMatch ? 0.34 : 0.24
  return selectedMatch ? 0.42 : 0.28
}
const spaceStroke = (space: SpatialSpace) => {
  if (isProblemSpace(space.spaceId)) return isSelectedSpace(space.spaceId) ? SPACE_ERROR_COLOR.selectedStroke : SPACE_ERROR_COLOR.stroke
  return spaceColorsFor(space).stroke
}
const traceStroke = computed(() => props.traceColor?.stroke || 'var(--color-accent)')
const traceFill = computed(() => props.traceColor?.fill || 'var(--color-accent)')
const traceFillOpacity = computed(() => props.traceColor ? 0.24 : 0.16)
const spaceStrokeWidth = (space: SpatialSpace) => isSelectedSpace(space.spaceId) ? 3.5 : isProblemSpace(space.spaceId) ? 2 : 1.5
const spaceStrokeDasharray = (space: SpatialSpace) => {
  if (isProblemSpace(space.spaceId) || isSelectedSpace(space.spaceId) || space.confirmation?.status === 'CONFIRMED') return undefined
  return '5 4'
}
// Keep the active contour editor above every room fill so overlapping rooms cannot steal its handles.
const editingSpace = computed(() => selected.value && props.showOutline && !props.pointerInSourceCoordinates && props.tool === 'edit' ? selected.value : null)

/** 飞书式旋转：选择模式下单选空间时，在包围盒右下角常驻双向弧形箭头手柄，四角提供旋转热区。 */
const rotateSelection = computed(() => {
  const space = selected.value
  if (!props.canRotate || !space || props.tool !== 'select' || !props.showOutline || props.pointerInSourceCoordinates || props.interactionActive) return null
  if ((props.selectedSpaceIds?.length ?? 0) > 1) return null
  const ring = space.designGeometry.outer
  if (ring.length < 3) return null
  const pts = ring.map(([x, y]) => pointToSvg({ x, y }))
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  if (![...xs, ...ys].every(Number.isFinite)) return null
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  return {
    spaceId: space.spaceId,
    corners: [
      { key: 'nw', x: minX, y: minY, dx: -1, dy: -1 },
      { key: 'ne', x: maxX, y: minY, dx: 1, dy: -1 },
      { key: 'se', x: maxX, y: maxY, dx: 1, dy: 1 },
      { key: 'sw', x: minX, y: maxY, dx: -1, dy: 1 },
    ],
  }
})
const ROTATE_HANDLE_OFFSET = 18
const rotateCursor = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'><g fill='none' stroke='%237c3aed' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'><path d='M5 11a7 7 0 0 1 12-4.5'/><path d='M17 3v4h-4'/><path d='M19 13a7 7 0 0 1-12 4.5'/><path d='M7 21v-4h4'/></g></svg>") 12 12, crosshair`
const hoveredVertex = ref<{ spaceId: string; vertexId: string } | null>(null)
const vertexTooltip = computed(() => {
  const hovered = hoveredVertex.value
  const space = editingSpace.value
  if (!hovered || !space || hovered.spaceId !== space.spaceId || props.interactionActive) return null
  const index = space.designGeometry.outerVertexIds.indexOf(hovered.vertexId)
  const point = space.designGeometry.outer[index]
  if (!point) return null
  const screen = pointToSvg({ x: point[0], y: point[1] })
  const width = 220, height = 66
  const viewportWidth = svgRef.value?.clientWidth || screen.x + width + 22
  const viewportHeight = svgRef.value?.clientHeight || screen.y + height + 22
  return {
    x: Math.max(8, Math.min(screen.x + 14, Math.max(8, viewportWidth - width - 8))),
    y: Math.max(8, Math.min(screen.y + 14, Math.max(8, viewportHeight - height - 8))),
    width,
    height,
  }
})
function showVertexTooltip(spaceId: string, vertexId: string) {
  hoveredVertex.value = { spaceId, vertexId }
}
function hideVertexTooltip(spaceId: string, vertexId: string) {
  if (hoveredVertex.value?.spaceId === spaceId && hoveredVertex.value.vertexId === vertexId) hoveredVertex.value = null
}
const selectedObstacle = computed(() => props.scene?.obstacles.find(obstacle => obstacle.obstacleId === props.selectedObstacleId))
const obstacleHandles = computed(() => {
  const obstacle = selectedObstacle.value
  if (!obstacle || !props.obstacleEditing || props.tool !== 'select' || props.pointerInSourceCoordinates || props.interactionActive) return []
  if (obstacle.kind === 'DOOR_CLEARANCE') return [{ handle: 'radius', point: obstacle.geometry.outer[Math.floor(obstacle.geometry.outer.length / 2)] }]
  return obstacle.geometry.outer.slice(0, 4).map((point, index) => ({ handle: String(index), point }))
})
const selectedVertexIndex = computed(() => {
  const space = editingSpace.value
  if (!space || !props.selectedVertexId) return -1
  return space.designGeometry.outerVertexIds.indexOf(props.selectedVertexId)
})
const dimensions = computed(() => {
  const space = selected.value
  if (!space || !props.showDimensions || space.designGeometry.coordinateSystem !== 'WORLD_MM') return []
  const ring = space.designGeometry.outer
  const center = labelPosition(space)
  if (!center) return []
  const activeEdit = editingSpace.value?.spaceId === space.spaceId
  const vIdx = activeEdit ? selectedVertexIndex.value : -1
  const incidentEdges = vIdx >= 0 ? new Set([(vIdx - 1 + ring.length) % ring.length, vIdx]) : null
  return ring.map((a, i) => {
    const isIncident = !!incidentEdges?.has(i)
    if (space.rectangleFrame) {
      if (incidentEdges ? !isIncident : (i !== 0 && i !== ring.length - 1)) return null
    }
    const b = ring[(i + 1) % ring.length]
    const start = pointToSvg({ x: a[0], y: a[1] }), end = pointToSvg({ x: b[0], y: b[1] })
    const dx = end.x - start.x, dy = end.y - start.y, screenLength = Math.hypot(dx, dy)
    if (screenLength < (isIncident ? 20 : 40)) return null
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
    let nx = -dy / screenLength, ny = dx / screenLength
    if (nx * (midpoint.x - center.x) + ny * (midpoint.y - center.y) < 0) { nx = -nx; ny = -ny }
    const offset = 31
    const lengthMm = Math.hypot(b[0] - a[0], b[1] - a[1])
    const edgeVertexIds: [string, string] = [
      space.designGeometry.outerVertexIds[i]!,
      space.designGeometry.outerVertexIds[(i + 1) % ring.length]!,
    ]
    return {
      edgeIndex: i,
      edgeVertexIds,
      lengthMm,
      editable: isIncident && !props.interactionActive,
      start,
      end,
      a: { x: start.x + nx * offset, y: start.y + ny * offset },
      b: { x: end.x + nx * offset, y: end.y + ny * offset },
      label: { x: midpoint.x + nx * offset, y: midpoint.y + ny * offset },
      value: Math.round(lengthMm).toLocaleString(),
      vertical: Math.abs(dy) > Math.abs(dx),
    }
  }).filter(Boolean)
})

function pointToSvg(p: { x: number; y: number }) {
  return toScreen(p, coordinateSystem.value, props.camera)
}
function svgToPoint(p: { x: number; y: number }) {
  return fromScreen(p, coordinateSystem.value, props.camera)
}
/** 逐点重描/柱形共用：上一点到当前吸轴悬停点的实时轨迹与水平/垂直投影。 */
const tracePreview = computed(() => {
  const start = props.traceHoverActive ? props.tracePoints?.at(-1) : null
  const end = props.traceHover
  if (!start || !end) return null
  const a = pointToSvg(start), b = pointToSvg(end)
  const dx = b.x - a.x, dy = b.y - a.y
  if (Math.hypot(dx, dy) < 1e-6) return null
  return {
    a, b,
    corner: { x: b.x, y: a.y },
    axis: measureAxis(start, end),
    horizontal: Math.abs(dx) >= 1e-6,
    vertical: Math.abs(dy) >= 1e-6,
  }
})

/** 与产品选型两点标尺一致：当前轨迹、实时读数及屏幕水平/垂直投影；端点已在 SpaceReview 中完成吸轴。 */
const measurePreview = computed(() => {
  const start = props.measurePoints?.length === 1 ? props.measurePoints[0] : null
  const end = props.measureHover
  if (!start || !end) return null
  const a = pointToSvg(start), b = pointToSvg(end)
  const dx = b.x - a.x, dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (length < 1e-6) return null
  const nx = -dy / length, ny = dx / length
  return {
    a,
    b,
    corner: { x: b.x, y: a.y },
    axis: measureAxis(start, end),
    horizontal: Math.abs(dx) >= 1e-6,
    vertical: Math.abs(dy) >= 1e-6,
    text: measureText(start, end),
    distanceMm: Math.hypot(end.x - start.x, end.y - start.y),
    label: { x: (a.x + b.x) / 2 + nx * 11, y: (a.y + b.y) / 2 + ny * 11 },
  }
})
function verticalGuideX(x: number) { return pointToSvg({ x, y: 0 }).x }
function horizontalGuideY(y: number) { return pointToSvg({ x: 0, y }).y }
function polygonPath(space: SpatialSpace): string {
  return geometryPath(space.designGeometry)
}
function geometryPath(geometry: SpatialGeometry): string {
  return [geometry.outer, ...geometry.holes].map(ring => ring.map((p, i) => {
    const screen = pointToSvg({ x: p[0], y: p[1] })
    return (i ? 'L' : 'M') + screen.x + ',' + screen.y
  }).join(' ') + 'Z').join(' ')
}
function obstacleColor(kind: SpatialObstacleKind) {
  return kind === 'DOOR_CLEARANCE' ? '#2586a0' : kind === 'NO_PLACEMENT' ? '#b07b38' : kind === 'WINDOW' ? '#4a7fbf' : kind === 'DOOR_OPENING' ? '#596252' : '#b44f45'
}
function obstacleSize(geometry: SpatialGeometry, kind?: SpatialObstacleKind) {
  if (kind === 'WINDOW' || kind === 'DOOR_OPENING') {
    const line = windowLinePoints({ geometry })
    return line.length === 2 ? Math.round(Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1])) + ' mm' : ''
  }
  const bounds = polygonBounds(geometry)
  if (!bounds) return ''
  return kind === 'DOOR_CLEARANCE' ? 'R ' + Math.round(Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)) + ' mm' : Math.round(bounds.maxX - bounds.minX) + ' × ' + Math.round(bounds.maxY - bounds.minY) + ' mm'
}
function obstacleLabelVisible(geometry: SpatialGeometry) {
  const bounds = polygonBounds(geometry)
  return !!bounds && (bounds.maxX - bounds.minX) * props.camera.zoom > 54 && (bounds.maxY - bounds.minY) * props.camera.zoom > 28
}
function edgeTransform(space: SpatialSpace, index: number) {
  const ring = space.designGeometry.outer, a = ring[index], b = ring[(index + 1) % ring.length]
  const point = pointToSvg({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 })
  return 'translate(' + point.x + ',' + point.y + ')'
}
function edgeCursor(space: SpatialSpace, index: number) {
  const ring = space.designGeometry.outer
  const a = ring[index], b = ring[(index + 1) % ring.length]
  if (!a || !b) return 'move'
  const start = pointToSvg({ x: a[0], y: a[1] }), end = pointToSvg({ x: b[0], y: b[1] })
  const dx = end.x - start.x, dy = end.y - start.y
  if (Math.hypot(dx, dy) < 1e-6) return 'move'
  let deg = Math.atan2(dx, -dy) * 180 / Math.PI
  deg = ((deg % 180) + 180) % 180
  if (deg < 22.5 || deg >= 157.5) return 'ew-resize'
  if (deg < 67.5) return 'nwse-resize'
  if (deg < 112.5) return 'ns-resize'
  return 'nesw-resize'
}
function vertexCursor(space: SpatialSpace, index: number) {
  const ring = space.designGeometry.outer
  const point = ring[index]
  if (!point) return 'nwse-resize'
  const b = pointToSvg({ x: point[0], y: point[1] })
  let a: { x: number; y: number }
  if (space.rectangleFrame && ring.length === 4) {
    const anchor = ring[(index + 2) % 4]!
    a = pointToSvg({ x: anchor[0], y: anchor[1] })
  } else {
    const corners = ring.map(([x, y]) => pointToSvg({ x, y }))
    a = {
      x: (Math.min(...corners.map(corner => corner.x)) + Math.max(...corners.map(corner => corner.x))) / 2,
      y: (Math.min(...corners.map(corner => corner.y)) + Math.max(...corners.map(corner => corner.y))) / 2,
    }
  }
  return (b.x - a.x) * (b.y - a.y) >= 0 ? 'nwse-resize' : 'nesw-resize'
}
function ringPath(ring: Array<[number, number]>) {
  return ring.map((point, index) => {
    const screen = pointToSvg({ x: point[0], y: point[1] })
    return (index ? 'L' : 'M') + screen.x + ',' + screen.y
  }).join(' ') + 'Z'
}
const isAnnotationDrawingTool = computed(() => props.tool.startsWith('constraints-') || props.tool.startsWith('region-') || props.tool.startsWith('facility-'))
const canvasCursorClass = computed(() => {
  if (drag.value?.pan) return 'cursor-grabbing'
  if (props.tool === 'pan' || spacePanHeld.value) return 'cursor-grab'
  if (props.cursorOverride === 'grabbing') return 'cursor-grabbing'
  if (props.cursorOverride === 'move') return 'cursor-move'
  return (props.pointerInSourceCoordinates || isAnnotationDrawingTool.value) ? 'cursor-crosshair' : 'cursor-default'
})
const facilityColors: Record<SpatialFacilityKind, string> = {
  FIRE_FACILITY: '#e5534b',
  ELECTRICAL_BOX: '#d97706',
  SKIRTING: '#8b5a2b',
  POWER_OUTLET: '#2563eb',
  DATA_OUTLET: '#0891b2',
  LIGHTING_POINT: '#eab308',
  PLUMBING: '#0284c7',
  ACCESS_PANEL: '#64748b',
}
function worldPointsPath(points: Array<[number, number]>, close = true): string {
  if (!points.length) return ''
  return points.map(([x, y], index) => {
    const screen = pointToSvg({ x, y })
    return (index ? 'L' : 'M') + screen.x + ',' + screen.y
  }).join(' ') + (close ? 'Z' : '')
}
function worldPointsCenter(points: Array<[number, number]>) {
  if (!points.length) return null
  const xs = points.map(point => point[0]), ys = points.map(point => point[1])
  return pointToSvg({ x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 })
}
function channelWorldRing(rect: { x: number; y: number; w: number; h: number }): Array<[number, number]> {
  const minX = rect.x, maxX = rect.x + rect.w
  const worldMinY = -(rect.y + rect.h), worldMaxY = -rect.y
  return [[minX, worldMinY], [maxX, worldMinY], [maxX, worldMaxY], [minX, worldMaxY]]
}
function facilityPointWorldRing(point: [number, number], sizeMm?: { widthMm: number; depthMm: number }): Array<[number, number]> {
  const halfW = (sizeMm?.widthMm || FACILITY_POINT_MARKER_MM) / 2
  const halfD = (sizeMm?.depthMm || FACILITY_POINT_MARKER_MM) / 2
  return [[point[0] - halfW, point[1] - halfD], [point[0] + halfW, point[1] - halfD], [point[0] + halfW, point[1] + halfD], [point[0] - halfW, point[1] + halfD]]
}
function facilityIconBox(facility: SpatialFacility) {
  if (facility.shape === 'polyline') return null
  const pts = facility.shape === 'point' && facility.pointsMm.length
    ? facilityPointWorldRing(facility.pointsMm[0]!, facility.sizeMm)
    : facility.pointsMm
  if (pts.length < 3) return null
  const screen = pts.map(([x, y]) => pointToSvg({ x, y }))
  const xs = screen.map(p => p.x), ys = screen.map(p => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const size = Math.min((maxX - minX) * 0.66, (maxY - minY) * 0.66, 22)
  if (size < 9) return null
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
  const color = facility.kind === 'FIRE_FACILITY'
    ? '#ffffff'
    : facility.kind === 'LIGHTING_POINT'
      ? '#a16207'
      : facilityColors[facility.kind]
  return { x: cx - size / 2, y: cy - size / 2, size, color }
}
function annotationDraftPath(draft: NonNullable<typeof props.annotationDraft>): string {
  const pts = draft.points
  if (!pts.length) return ''
  if (draft.shape === 'rect' && pts.length >= 2) {
    const a = pts[0]!, b = pts[1]!
    return worldPointsPath([[a.x, a.y], [b.x, a.y], [b.x, b.y], [a.x, b.y]], true)
  }
  return worldPointsPath(pts.map(point => [point.x, point.y]), draft.shape === 'poly' && pts.length >= 3)
}
const contourOriginalPath = computed(() => props.contourOriginal?.length ? ringPath(props.contourOriginal) : '')
function originalPath(geometry: SpatialGeometry) {
  return ringPath(geometry.outer)
}
function underlayTransform(): string {
  const underlay = props.scene?.underlays?.[0]
  if (!underlay) return ''
  const matrix = underlay.imagePixelToWorld ?? [1, 0, 0, 1, 0, 0]
  const project = (x: number, y: number) => pointToSvg({
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  })
  // Compose source-pixel → scene → screen; do not fit the image separately.
  const origin = project(0, 0), x = project(1, 0), y = project(0, 1)
  return 'matrix(' + [x.x - origin.x, x.y - origin.y, y.x - origin.x, y.y - origin.y, origin.x, origin.y].join(',') + ')'
}
function screenPoint(event: PointerEvent | WheelEvent) {
  const rect = svgRef.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}
const canMarquee = computed(() => props.showOutline && props.tool === 'select'
  && !props.pointerInSourceCoordinates && !props.interactionActive)

function visibleMarquee(start: { x: number; y: number }, end: { x: number; y: number }) {
  const bounds = svgRef.value!.getBoundingClientRect()
  return clipMarquee(marqueeRect(start, end), {
    minX: Math.max(0, -bounds.left),
    minY: Math.max(0, -bounds.top),
    maxX: Math.min(bounds.width, document.documentElement.clientWidth - bounds.left),
    maxY: Math.min(bounds.height, document.documentElement.clientHeight - bounds.top),
  })
}
function onSpaceDown(event: KeyboardEvent) {
  holdSpace(event, props.tool === 'select' && !props.interactionActive && !drag.value)
}
function onSpaceContextMenu(event: MouseEvent, spaceId: string) {
  cancelDrag()
  emit('spaceContextMenu', { spaceId, clientX: event.clientX, clientY: event.clientY })
}
function onPointerDown(event: PointerEvent) {
  if (!svgRef.value || drag.value || (event.button !== 0 && event.button !== 1)) return
  const spacePan = props.tool === 'select' && takeSpacePan(event)
  const temporaryPan = props.tool !== 'pan' && (event.button === 1 || spacePan)
  if (spacePan) event.stopPropagation()
  event.preventDefault()
  hoveredVertex.value = null
  if (event.pointerType === 'mouse') svgRef.value.focus({ preventScroll: true })
  const screen = screenPoint(event)
  const isPan = props.tool === 'pan' || event.button === 1 || temporaryPan
  const element = event.target as Element
  // 点击相邻尺寸标签弹出数值输入，不进入指针捕获、拖动或空白取消。
  if (!isPan && !props.pointerInSourceCoordinates && props.tool === 'edit' && editingSpace.value) {
    const dimensionEl = element.closest('[data-dimension-edge]')
    const startId = dimensionEl?.getAttribute('data-dimension-edge-start')
    const endId = dimensionEl?.getAttribute('data-dimension-edge-end')
    if (startId && endId) {
      event.stopPropagation()
      emit('editDimension', editingSpace.value.spaceId, [startId, endId], screen)
      return
    }
  }
  svgRef.value.setPointerCapture(event.pointerId)
  drag.value = { pointerId: event.pointerId, screen, camera: { ...props.camera }, pan: isPan, temporaryPan, spacePan }
  if (temporaryPan) emit('panChange', true)
  if (isPan) return
  // 飞书式旋转手柄：优先于空间移动/框选，进入拖拽旋转。
  const rotateHandle = props.canRotate && props.tool === 'select' ? element.closest('[data-rotate-handle]') : null
  if (rotateHandle) {
    const rotateSpaceId = rotateHandle.getAttribute('data-rotate-handle')
    if (rotateSpaceId) {
      emit('selectSpace', rotateSpaceId)
      emit('selectObstacle', null)
      emit('rotateStart', rotateSpaceId, svgToPoint(screen))
      return
    }
  }
  const spaceId = element.closest('[data-space-id]')?.getAttribute('data-space-id')
  const vertexId = element.getAttribute('data-vertex-id')
  const edgeIndex = element.getAttribute('data-edge-index')
  const boundaryEdge = element.getAttribute('data-boundary-edge')
  const obstacleId = props.obstacleEditing ? element.closest('[data-obstacle-id]')?.getAttribute('data-obstacle-id') : null
  const startMarquee = canMarquee.value && event.button === 0 && !obstacleId && (!spaceId || event.shiftKey)
  if (obstacleId) {
    emit('selectObstacle', obstacleId)
    if (props.tool === 'select') emit('obstacleTransformStart', obstacleId, element.getAttribute('data-obstacle-handle') || 'move', svgToPoint(screen))
  } else if (props.tool === 'select') emit('selectObstacle', null)
  if (!props.pointerInSourceCoordinates && spaceId && !obstacleId) {
    emit('selectSpace', spaceId)
    // 选择模式允许整间拖动移动，但不提供缩放；顶点与轮廓编辑仍须显式进入编辑模式。
    if (props.tool === 'select' && !startMarquee) {
      emit('transformStart', spaceId, 'move', svgToPoint(screen))
    } else if (props.tool === 'edit') {
      if (vertexId) emit('selectVertex', spaceId, vertexId, { uniformScale: event.altKey })
      else if (edgeIndex !== null) emit('insertVertex', spaceId, Number(edgeIndex))
      else if (boundaryEdge !== null) emit('transformStart', spaceId, { edge: Number(boundaryEdge) }, svgToPoint(screen))
      else emit('transformStart', spaceId, 'move', svgToPoint(screen))
    }
  }
  emit('pointerDown', svgToPoint(screen))
  if (!spaceId && !obstacleId && !props.pointerInSourceCoordinates) emit('blankPointerDown')
  if (startMarquee) {
    drag.value.marquee = { start: screen, current: screen, moved: false }
  }
}
function onPointerMove(event: PointerEvent) {
  if (!drag.value && (props.traceHoverActive || props.measureActive || props.annotationHoverActive) && svgRef.value) {
    emit('pointerMove', svgToPoint(screenPoint(event)))
    return
  }
  if (!drag.value || !svgRef.value || drag.value.pointerId !== event.pointerId) return
  const screen = screenPoint(event), start = drag.value
  if (start.spacePan) {
    event.preventDefault()
    event.stopPropagation()
  }
  if (start.pan) {
    emit('updateCamera', { ...start.camera, panX: start.camera.panX + screen.x - start.screen.x, panY: start.camera.panY + screen.y - start.screen.y })
    return
  }
  if (start.marquee) {
    start.marquee.current = screen
    if (Math.hypot(screen.x - start.marquee.start.x, screen.y - start.marquee.start.y) >= MARQUEE_DRAG_THRESHOLD_PX) start.marquee.moved = true
  }
  emit('pointerMove', svgToPoint(screen))
}
function onPointerLeave() {
  onCanvasLeave()
  emit('pointerLeave')
}
function onPointerUp(event: PointerEvent) {
  if (!svgRef.value || !drag.value || drag.value.pointerId !== event.pointerId) return
  const start = drag.value
  if (start.spacePan) {
    event.preventDefault()
    event.stopPropagation()
  }
  if (!start.pan) {
    const screen = screenPoint(event)
    const point = svgToPoint(screen)
    emit('pointerMove', point)
    emit('pointerUp', point)
    if (canMarquee.value && start.marquee?.moved) {
      const bounds = visibleMarquee(start.marquee.start, screen)
      if (bounds) {
        const rect = marqueeRect(svgToPoint({ x: bounds.minX, y: bounds.minY }), svgToPoint({ x: bounds.maxX, y: bounds.maxY }))
        const ids = (props.scene?.spaces || [])
          .filter(space => polygonIntersectsMarquee(space.designGeometry, rect))
          .map(space => space.spaceId)
        emit('marqueeSelect', ids)
      }
    }
  }
  drag.value = null
  if (start.temporaryPan) emit('panChange', false)
  if (svgRef.value.hasPointerCapture(event.pointerId)) svgRef.value.releasePointerCapture(event.pointerId)
}
function cancelDrag(pointerId?: number) {
  if (!drag.value || (pointerId !== undefined && drag.value.pointerId !== pointerId)) return
  const start = drag.value
  drag.value = null
  if (start.temporaryPan) emit('panChange', false)
  emit('pointerCancel')
  if (svgRef.value?.hasPointerCapture(start.pointerId)) svgRef.value.releasePointerCapture(start.pointerId)
}
function cancelMarquee() {
  if (!drag.value?.marquee) return false
  cancelDrag()
  return true
}
defineExpose({ cancelMarquee })
watch(canMarquee, enabled => { if (!enabled) cancelMarquee() })
function onPointerCancel(event: PointerEvent) {
  if (drag.value?.spacePan && drag.value.pointerId === event.pointerId) event.stopPropagation()
  cancelDrag(event.pointerId)
}
function onWindowBlur() {
  clearSpacePan()
  cancelDrag()
}
function onWheel(event: WheelEvent) {
  if (props.interactionActive || drag.value) return
  emit('zoomAt', Math.exp(-event.deltaY * 0.0015), screenPoint(event))
}
function labelPosition(space: SpatialSpace) {
  const center = polygonCentroid(space.designGeometry)
  if (!center) return null
  return pointToSvg(center)
}
function labelVisible(space: SpatialSpace) {
  const bounds = polygonBounds(space.designGeometry)
  return bounds && (bounds.maxX - bounds.minX) * props.camera.zoom > 48 && (bounds.maxY - bounds.minY) * props.camera.zoom > 35
}
/** 只有显式编辑轮廓时，选中空间的名称标签才可打开属性编辑。 */
function labelClickable(space: SpatialSpace) {
  return space.spaceId === props.selectedSpaceId && props.tool === 'edit' && !props.pointerInSourceCoordinates
    && !props.interactionActive && !spacePanHeld.value
}
onMounted(() => {
  observer = new ResizeObserver(entries => {
    const rect = entries[0]?.contentRect
    if (rect) emit('viewport', { width: rect.width, height: rect.height })
  })
  if (svgRef.value) observer.observe(svgRef.value)
  window.addEventListener('blur', onWindowBlur)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('blur', onWindowBlur)
})
</script>

<template>
  <svg ref="svgRef" role="img" aria-label="空间核对画布" tabindex="0" class="absolute inset-0 h-full w-full touch-none select-none"
    :class="canvasCursorClass"
    @pointerenter="onCanvasEnter" @pointerleave="onPointerLeave" @blur="clearSpacePan"
    @keydown.space="onSpaceDown" @keyup.space="clearSpacePan"
    @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp" @pointercancel="onPointerCancel" @lostpointercapture="onPointerCancel"
    @wheel.prevent="onWheel">
    <g v-if="scene">
      <g v-if="showUnderlay && scene.underlays[0]" :transform="underlayTransform()" :opacity="underlayOpacity" data-layer="underlay">
        <image v-if="fallbackImageUrl || scene.underlays[0].assetId"
          :href="scene.underlays[0].assetId ? withApiBase('/uploads/floor-plan/' + scene.underlays[0].assetId) : fallbackImageUrl"
          :width="scene.underlays[0].widthPx" :height="scene.underlays[0].heightPx" preserveAspectRatio="none" />
      </g>
      <g v-if="showOutline" data-layer="design">
        <g v-for="space in scene.spaces" :key="space.spaceId" :data-space-id="space.spaceId" :data-space-problem="isProblemSpace(space.spaceId) ? 'true' : undefined" :data-selected="isSelectedSpace(space.spaceId) ? 'true' : undefined" @contextmenu.prevent.stop="onSpaceContextMenu($event, space.spaceId)">
          <path :d="polygonPath(space)" fill-rule="evenodd"
            :fill="spaceFill(space)"
            :fill-opacity="spaceFillOpacity(space)"
            :stroke="spaceStroke(space)"
            :stroke-width="spaceStrokeWidth(space)"
            :stroke-dasharray="spaceStrokeDasharray(space)"
            :class="drag?.pan || tool === 'pan' || spacePanHeld ? undefined : tool === 'edit' ? 'cursor-move hover:fill-opacity-45' : 'cursor-pointer hover:fill-opacity-45'" />
          <g v-if="labelPosition(space) && labelVisible(space)" :class="labelClickable(space) ? 'space-label-editable cursor-pointer' : 'pointer-events-none'" :transform="'translate(' + labelPosition(space)!.x + ',' + labelPosition(space)!.y + ')'"
            @pointerdown="labelClickable(space) && $event.button === 0 && $event.stopPropagation()" @click.stop="labelClickable(space) && emit('spaceLabel', space.spaceId)">
            <title v-if="labelClickable(space)">点击修改名称与属性</title>
            <rect x="-52" y="-15" width="104" height="40" rx="4" :fill="isProblemSpace(space.spaceId) ? SPACE_ERROR_COLOR.labelBg : '#fff'" :fill-opacity="isProblemSpace(space.spaceId) ? 0.85 : 0.65" />
            <text text-anchor="middle" :fill="isProblemSpace(space.spaceId) ? SPACE_ERROR_COLOR.labelText : '#424e47'" font-size="12" font-weight="600">{{ space.name }}</text>
            <text y="18" text-anchor="middle" fill="#7c8579" font-size="10">{{ space.derived.areaM2 != null ? space.derived.areaM2.toFixed(1) + ' m²' : '尺寸待校准' }}</text>
          </g>
        </g>
      </g>
      <g v-if="coordinateSystem === 'WORLD_MM' && annotationZones?.length" data-layer="annotations" pointer-events="none">
        <template v-for="zone in annotationZones" :key="'ann-' + zone.id">
          <path v-for="(rect, cIndex) in channelRects(zone, zone.layoutPreferences?.channels || [])" :key="'ch-' + zone.id + '-' + cIndex"
            :d="worldPointsPath(channelWorldRing(rect))" fill="#3b82f6" fill-opacity="0.16" stroke="#3b82f6" stroke-width="1.5" stroke-dasharray="6 3" />
          <template v-for="region in layoutRegionsForZone(zone)" :key="'rg-' + region.regionId">
            <template v-if="region.visible !== false && region.polygonMm?.length >= 3">
              <path :d="worldPointsPath(region.polygonMm)" :fill="layoutRegionColor(region)" fill-opacity="0.16" :stroke="layoutRegionColor(region)" stroke-width="1.8" stroke-dasharray="6 3" />
              <text v-if="worldPointsCenter(region.polygonMm)" :x="worldPointsCenter(region.polygonMm)!.x" :y="worldPointsCenter(region.polygonMm)!.y" text-anchor="middle" dominant-baseline="middle" :fill="layoutRegionColor(region)" font-size="11" font-weight="600">{{ region.name }}</text>
            </template>
          </template>
          <template v-for="facility in facilitiesForZone(zone)" :key="'fa-' + facility.facilityId">
            <template v-if="facility.visible !== false">
              <path v-if="facility.shape === 'polygon' && facility.pointsMm.length >= 3" :d="worldPointsPath(facility.pointsMm)" :fill="facilityColors[facility.kind]" :fill-opacity="facility.kind === 'FIRE_FACILITY' ? 0.85 : 0.2" :stroke="facilityColors[facility.kind]" stroke-width="1.8" />
              <path v-else-if="facility.shape === 'polyline' && facility.pointsMm.length >= 2" :d="worldPointsPath(facility.pointsMm, false)" fill="none" :stroke="facilityColors[facility.kind]" stroke-width="3" stroke-linecap="round" />
              <path v-else-if="facility.shape === 'point' && facility.pointsMm.length >= 1" :d="worldPointsPath(facilityPointWorldRing(facility.pointsMm[0]!, facility.sizeMm))" :fill="facilityColors[facility.kind]" fill-opacity="0.24" :stroke="facilityColors[facility.kind]" stroke-width="1.8" />
              <FacilityGlyph
                v-if="facilityIconBox(facility)"
                :kind="facility.kind"
                :sub-kind="facility.subKind"
                :x="facilityIconBox(facility)!.x"
                :y="facilityIconBox(facility)!.y"
                :size="facilityIconBox(facility)!.size"
                :color="facilityIconBox(facility)!.color"
              />
            </template>
          </template>
        </template>
      </g>
      <g v-if="scene?.obstacles?.length" data-layer="obstacles">
        <g v-for="obstacle in scene.obstacles" :key="obstacle.obstacleId" :data-obstacle-id="obstacle.obstacleId" :class="obstacleEditing ? 'cursor-pointer' : 'pointer-events-none'">
          <path v-if="obstacle.kind === 'WINDOW' || obstacle.kind === 'DOOR_OPENING'" :d="windowLinePoints(obstacle).map(([x, y], index) => { const p = pointToSvg({ x, y }); return (index ? 'L' : 'M') + p.x + ',' + p.y }).join(' ')" fill="none" :stroke="obstacleColor(obstacle.kind)" stroke-width="3" />
          <path v-else :d="geometryPath(obstacle.geometry)" :fill="obstacleColor(obstacle.kind)" fill-opacity="0.24" :stroke="obstacleColor(obstacle.kind)" :stroke-width="selectedObstacleId === obstacle.obstacleId ? 3 : 1.8" stroke-dasharray="6 3" />
          <text v-if="obstacleLabelVisible(obstacle.geometry)" :x="pointToSvg(polygonCentroid(obstacle.geometry)!).x" :y="pointToSvg(polygonCentroid(obstacle.geometry)!).y" text-anchor="middle" dominant-baseline="middle" :fill="obstacleColor(obstacle.kind)" font-size="11" font-weight="600" pointer-events="none">{{ obstacleLabel(obstacle.kind) }} · {{ obstacleSize(obstacle.geometry, obstacle.kind) }}</text>
          <title>{{ obstacleLabel(obstacle.kind) }} · {{ obstacleSize(obstacle.geometry, obstacle.kind) }}</title>
        </g>
      </g>
      <g v-if="obstacleDraft" data-layer="obstacle-draft" pointer-events="none">
        <path :d="geometryPath(obstacleDraft)" :fill="obstacleColor(obstacleDraftKind || 'COLUMN')" fill-opacity="0.18" :stroke="obstacleColor(obstacleDraftKind || 'COLUMN')" stroke-width="2" stroke-dasharray="5 3" />
      </g>
      <g v-if="annotationDraft?.points.length" data-layer="annotation-draft" pointer-events="none">
        <ellipse v-if="annotationDraft.shape === 'ellipse' && annotationDraft.points.length >= 2"
          :cx="(pointToSvg(annotationDraft.points[0]!).x + pointToSvg(annotationDraft.points[1]!).x) / 2"
          :cy="(pointToSvg(annotationDraft.points[0]!).y + pointToSvg(annotationDraft.points[1]!).y) / 2"
          :rx="Math.abs(pointToSvg(annotationDraft.points[1]!).x - pointToSvg(annotationDraft.points[0]!).x) / 2"
          :ry="Math.abs(pointToSvg(annotationDraft.points[1]!).y - pointToSvg(annotationDraft.points[0]!).y) / 2"
          :fill="annotationDraft.color" fill-opacity="0.18" :stroke="annotationDraft.color" stroke-width="2" stroke-dasharray="5 3" />
        <path v-else :d="annotationDraftPath(annotationDraft)" :fill="annotationDraft.shape === 'line' ? 'none' : annotationDraft.color" fill-opacity="0.18" :stroke="annotationDraft.color" stroke-width="2" stroke-dasharray="5 3" />
        <template v-if="annotationDraft.shape === 'poly'">
          <circle v-for="(pt, idx) in annotationDraft.points" :key="'ann-pt-' + idx" :cx="pointToSvg(pt).x" :cy="pointToSvg(pt).y" r="4" fill="#fff" :stroke="annotationDraft.color" stroke-width="2" />
        </template>
      </g>
      <g v-if="selectedObstacle && obstacleHandles.length" data-layer="obstacle-handles">
        <rect v-for="handle in obstacleHandles" :key="handle.handle" :x="pointToSvg({ x: handle.point[0], y: handle.point[1] }).x - 5" :y="pointToSvg({ x: handle.point[0], y: handle.point[1] }).y - 5" width="10" height="10" rx="2"
          :data-obstacle-id="selectedObstacle.obstacleId" :data-obstacle-handle="handle.handle" fill="#fff" :stroke="obstacleColor(selectedObstacle.kind)" stroke-width="2" class="cursor-move"><title>{{ selectedObstacle.kind === 'DOOR_CLEARANCE' ? '拖动调整门洞半径' : '拖动调整障碍尺寸' }}</title></rect>
      </g>
      <g v-if="contourOriginalPath" data-layer="contour-scale-original" data-testid="contour-scale-original" pointer-events="none">
        <path :d="contourOriginalPath" fill="none" stroke="#8d8a80" stroke-width="1.5" stroke-dasharray="5 4" />
      </g>
      <g v-if="axisGuides && (axisGuides.x !== null || axisGuides.y !== null)" data-layer="axis-guides" pointer-events="none" stroke="var(--color-accent)" stroke-width="1" stroke-dasharray="5 4" opacity="0.6">
        <line v-if="axisGuides.x !== null" data-axis-guide="x" :x1="verticalGuideX(axisGuides.x)" :x2="verticalGuideX(axisGuides.x)" y1="-100000" y2="100000" />
        <line v-if="axisGuides.y !== null" data-axis-guide="y" :y1="horizontalGuideY(axisGuides.y)" :y2="horizontalGuideY(axisGuides.y)" x1="-100000" x2="100000" />
      </g>
      <g v-if="tracePoints?.length" data-layer="trace" pointer-events="none">
        <path :d="tracePoints.map((p, i) => { const s = pointToSvg(p); return (i ? 'L' : 'M') + s.x + ',' + s.y }).join(' ') + (tracePoints.length > 2 ? 'Z' : '')" :fill="traceFill" :fill-opacity="traceFillOpacity" :stroke="traceStroke" stroke-width="2" stroke-dasharray="6 3" />
        <circle v-for="(point, index) in tracePoints" :key="index" :cx="pointToSvg(point).x" :cy="pointToSvg(point).y" r="4" fill="#fff" :stroke="traceStroke" stroke-width="2" />
        <g v-if="tracePreview" data-testid="trace-next-preview" :data-snap-axis="tracePreview.axis || ''" fill="none" stroke-linecap="round">
          <line v-if="tracePreview.horizontal" :x1="tracePreview.a.x" :y1="tracePreview.a.y" :x2="tracePreview.corner.x" :y2="tracePreview.corner.y"
            :stroke="tracePreview.axis === 'horizontal' ? '#16a34a' : '#94a3b8'" :stroke-width="tracePreview.axis === 'horizontal' ? 2.4 : 1" stroke-dasharray="2 3" data-testid="trace-horizontal-guide" />
          <line v-if="tracePreview.vertical" :x1="tracePreview.corner.x" :y1="tracePreview.corner.y" :x2="tracePreview.b.x" :y2="tracePreview.b.y"
            :stroke="tracePreview.axis === 'vertical' ? '#16a34a' : '#94a3b8'" :stroke-width="tracePreview.axis === 'vertical' ? 2.4 : 1" stroke-dasharray="2 3" data-testid="trace-vertical-guide" />
          <line :x1="tracePreview.a.x" :y1="tracePreview.a.y" :x2="tracePreview.b.x" :y2="tracePreview.b.y" stroke="var(--color-accent)" stroke-width="1.5" stroke-dasharray="4 3" data-testid="trace-next-line" />
          <circle :cx="tracePreview.b.x" :cy="tracePreview.b.y" r="4" fill="#fff" stroke="var(--color-accent)" stroke-width="1.5" data-testid="trace-next-point" />
        </g>
      </g>
      <g v-if="draftRings?.length" data-layer="column-cutout-drafts" data-testid="column-cutout-drafts" pointer-events="none">
        <path v-for="(ring, index) in draftRings" :key="index" :d="ring.map((p, i) => { const s = pointToSvg(p); return (i ? 'L' : 'M') + s.x + ',' + s.y }).join(' ') + 'Z'" fill="var(--color-accent)" fill-opacity="0.2" stroke="var(--color-accent)" stroke-width="2" stroke-dasharray="5 3" />
      </g>
      <g v-if="originalGeometries?.length" data-layer="original" fill="none" stroke="#8d8a80" stroke-width="1.5" stroke-dasharray="3 4" pointer-events="none">
        <path v-for="(geometry, index) in originalGeometries" :key="index" :d="originalPath(geometry)" />
      </g>
      <g v-if="showOutline && showDimensions" data-layer="dimensions" class="pointer-events-none" stroke="var(--color-accent-line)" stroke-width="1">
        <g v-for="(dimension, index) in dimensions" :key="index">
          <template v-if="dimension">
            <path :d="'M' + dimension.start.x + ',' + dimension.start.y + 'L' + dimension.a.x + ',' + dimension.a.y + 'L' + dimension.b.x + ',' + dimension.b.y + 'L' + dimension.end.x + ',' + dimension.end.y" fill="none" />
            <g :transform="'translate(' + dimension.label.x + ',' + dimension.label.y + ') ' + (dimension.vertical ? 'rotate(-90)' : '')"
              :class="dimension.editable ? 'pointer-events-auto cursor-pointer' : undefined"
              :data-dimension-edge="dimension.editable ? dimension.edgeIndex : undefined"
              :data-dimension-edge-start="dimension.editable ? dimension.edgeVertexIds[0] : undefined"
              :data-dimension-edge-end="dimension.editable ? dimension.edgeVertexIds[1] : undefined"
              :data-testid="dimension.editable ? 'dimension-label-' + dimension.edgeIndex : undefined">
              <title v-if="dimension.editable">点击输入边长数值 (mm)</title>
              <rect x="-29" y="-10" width="58" height="20" rx="3"
                :fill="dimension.editable ? '#fff' : 'var(--color-accent-tint)'"
                :stroke="dimension.editable ? 'var(--color-accent)' : 'none'"
                :stroke-width="dimension.editable ? 1.4 : undefined" />
              <text y="4" text-anchor="middle" fill="var(--color-accent-ink)" stroke="none" font-size="11" :font-weight="dimension.editable ? 600 : undefined">{{ dimension.value }}</text>
            </g>
          </template>
        </g>
      </g>
      <g v-if="editingSpace" :data-space-id="editingSpace.spaceId" data-layer="contour-editor">
        <line v-for="(point, index) in editingSpace.designGeometry.outer" :key="'boundary-' + index"
          :x1="pointToSvg({ x: point[0], y: point[1] }).x" :y1="pointToSvg({ x: point[0], y: point[1] }).y"
          :x2="pointToSvg({ x: editingSpace.designGeometry.outer[(index + 1) % editingSpace.designGeometry.outer.length][0], y: editingSpace.designGeometry.outer[(index + 1) % editingSpace.designGeometry.outer.length][1] }).x"
          :y2="pointToSvg({ x: editingSpace.designGeometry.outer[(index + 1) % editingSpace.designGeometry.outer.length][0], y: editingSpace.designGeometry.outer[(index + 1) % editingSpace.designGeometry.outer.length][1] }).y"
          stroke="transparent" stroke-width="10" :data-boundary-edge="index" :style="{ cursor: edgeCursor(editingSpace, index) }" />
        <g v-for="(point, index) in editingSpace.designGeometry.outer" :key="'edge-' + index"
          :transform="edgeTransform(editingSpace, index)">
          <circle r="7" fill="#fff" stroke="var(--color-accent)" :data-edge-index="index" class="cursor-crosshair"><title>添加转折点</title></circle>
          <path d="M-3 0H3 M0-3V3" stroke="var(--color-accent)" pointer-events="none" />
        </g>
        <rect v-for="(point, index) in editingSpace.designGeometry.outer" :key="editingSpace.designGeometry.outerVertexIds[index]"
          :x="pointToSvg({ x: point[0], y: point[1] }).x - 4" :y="pointToSvg({ x: point[0], y: point[1] }).y - 4" width="8" height="8"
          :data-vertex-id="editingSpace.designGeometry.outerVertexIds[index]"
          :data-scale-corner="scaleModifierActive ? 'true' : undefined"
          :fill="selectedVertexId === editingSpace.designGeometry.outerVertexIds[index] || scaleModifierActive ? 'var(--color-accent)' : '#fff'"
          :fill-opacity="scaleModifierActive && selectedVertexId !== editingSpace.designGeometry.outerVertexIds[index] ? 0.35 : 1"
          stroke="var(--color-accent)" stroke-width="1.8" :style="{ cursor: vertexCursor(editingSpace, index) }"
          aria-label="拖动：缩放空间；Alt + 拖动：等比缩放；单击：点击相邻边长修改尺寸"
          @pointerenter="showVertexTooltip(editingSpace.spaceId, editingSpace.designGeometry.outerVertexIds[index]!)"
          @pointerleave="hideVertexTooltip(editingSpace.spaceId, editingSpace.designGeometry.outerVertexIds[index]!)" />
      </g>
      <g v-if="rotateSelection" data-layer="rotate-handles">
        <g v-for="corner in rotateSelection.corners" :key="'rotate-' + corner.key" class="rotate-corner" :class="'rotate-corner-' + corner.key"
          :data-rotate-handle="rotateSelection.spaceId" :data-rotate-corner="corner.key">
          <rect
            :x="corner.x - 13" :y="corner.y - 13" width="26" height="26"
            fill="transparent" pointer-events="all" :style="{ cursor: rotateCursor }"
            :data-testid="'rotate-handle-' + corner.key">
            <title>拖动旋转空间（按住 Shift 按 15° 步进）</title>
          </rect>
          <g class="rotate-icon" :transform="`translate(${corner.x + corner.dx * ROTATE_HANDLE_OFFSET},${corner.y + corner.dy * ROTATE_HANDLE_OFFSET})`">
            <circle r="13" fill="transparent" pointer-events="all" :style="{ cursor: rotateCursor }">
              <title>拖动旋转空间（按住 Shift 按 15° 步进）</title>
            </circle>
            <circle r="11" fill="#fff" stroke="var(--color-accent)" stroke-width="1.4" pointer-events="none" />
            <g fill="none" stroke="var(--color-accent)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" pointer-events="none">
              <path d="M-6 -1a6.5 6.5 0 0 1 10-4.2" />
              <path d="M4 -8v4H0" />
              <path d="M6 1a6.5 6.5 0 0 1-10 4.2" />
              <path d="M-4 8v-4h4" />
            </g>
          </g>
        </g>
      </g>
      <g v-if="vertexTooltip" data-testid="contour-vertex-tooltip" pointer-events="none"
        :transform="`translate(${vertexTooltip.x},${vertexTooltip.y})`">
        <rect :width="vertexTooltip.width" :height="vertexTooltip.height" rx="6" fill="#252b27" fill-opacity="0.94" />
        <text x="12" y="19" fill="#fff" font-size="12">
          <tspan x="12">拖动：缩放空间</tspan>
          <tspan x="12" dy="18">Alt + 拖动：等比缩放</tspan>
          <tspan x="12" dy="18">单击：点击相邻边长修改尺寸</tspan>
        </text>
      </g>
      <g v-if="pointerInSourceCoordinates && measurePoints?.length" data-layer="measure" data-testid="review-measure" pointer-events="none">
        <template v-if="measurePoints.length === 2">
          <line :x1="pointToSvg(measurePoints[0]).x" :y1="pointToSvg(measurePoints[0]).y" :x2="pointToSvg(measurePoints[1]).x" :y2="pointToSvg(measurePoints[1]).y" stroke="#0f766e" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="5 3" />
          <circle v-for="(point, index) in measurePoints" :key="index" :cx="pointToSvg(point).x" :cy="pointToSvg(point).y" r="3.5" fill="#0f766e" stroke="#fffdf9" stroke-width="1.2" />
        </template>
        <template v-else-if="measurePoints.length === 1">
          <g v-if="measurePreview" data-testid="review-measure-preview" :data-preview-mm="Math.round(measurePreview.distanceMm)" opacity="0.82">
            <g data-testid="review-measure-axis-guides" :data-snap-axis="measurePreview.axis || ''" fill="none" stroke-linecap="round">
              <line v-if="measurePreview.horizontal" :x1="measurePreview.a.x" :y1="measurePreview.a.y" :x2="measurePreview.corner.x" :y2="measurePreview.corner.y"
                :stroke="measurePreview.axis === 'horizontal' ? '#16a34a' : '#94a3b8'" :stroke-width="measurePreview.axis === 'horizontal' ? 2.4 : 1" stroke-dasharray="2 3" data-testid="review-measure-horizontal-guide" />
              <line v-if="measurePreview.vertical" :x1="measurePreview.corner.x" :y1="measurePreview.corner.y" :x2="measurePreview.b.x" :y2="measurePreview.b.y"
                :stroke="measurePreview.axis === 'vertical' ? '#16a34a' : '#94a3b8'" :stroke-width="measurePreview.axis === 'vertical' ? 2.4 : 1" stroke-dasharray="2 3" data-testid="review-measure-vertical-guide" />
            </g>
            <line :x1="measurePreview.a.x" :y1="measurePreview.a.y" :x2="measurePreview.b.x" :y2="measurePreview.b.y" stroke="#0f766e" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="3 3" data-testid="review-measure-preview-line" />
            <circle :cx="measurePreview.b.x" :cy="measurePreview.b.y" r="3.5" fill="#0f766e" stroke="#fffdf9" stroke-width="1.2" data-testid="review-measure-preview-point" />
            <text :x="measurePreview.label.x" :y="measurePreview.label.y" fill="#0f766e" font-size="10" font-family="Arial, 'Microsoft YaHei', sans-serif" text-anchor="middle" dominant-baseline="middle" paint-order="stroke" stroke="#fffdf9" stroke-width="4" stroke-linejoin="round" data-testid="review-measure-preview-text">{{ measurePreview.text }}</text>
          </g>
          <!-- 与产品选型一致：第一下点击立即显示起点，未移动时不显示 0mm 假读数。 -->
          <circle :cx="pointToSvg(measurePoints[0]).x" :cy="pointToSvg(measurePoints[0]).y" r="3.5" fill="#0f766e" stroke="#fffdf9" stroke-width="1.2" data-testid="review-measure-pending-point" />
        </template>
      </g>
      <g v-if="pointerInSourceCoordinates && calibrationPoints?.length">
        <circle v-for="(point, index) in calibrationPoints" :key="index" :cx="pointToSvg(point).x" :cy="pointToSvg(point).y" r="5" fill="#b18452" stroke="#fff" stroke-width="2" />
        <line v-if="calibrationPoints.length === 2" :x1="pointToSvg(calibrationPoints[0]).x" :y1="pointToSvg(calibrationPoints[0]).y" :x2="pointToSvg(calibrationPoints[1]).x" :y2="pointToSvg(calibrationPoints[1]).y" stroke="#b18452" stroke-width="2" stroke-dasharray="5 4" />
      </g>

      <g v-if="marqueeBox" data-layer="marquee" data-testid="space-marquee-box" pointer-events="none">
        <rect :x="marqueeBox.x" :y="marqueeBox.y" :width="marqueeBox.width" :height="marqueeBox.height"
          fill="var(--color-accent)" fill-opacity="0.12" stroke="var(--color-accent)" stroke-width="1.5" stroke-dasharray="5 3" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
/* 飞书式旋转：四角热区 hover 显示双向弧形箭头，右下角手柄常显。 */
.rotate-corner .rotate-icon { opacity: 0; transition: opacity .12s; }
.rotate-corner:hover .rotate-icon { opacity: 1; }
.rotate-corner-se .rotate-icon { opacity: 1; }
</style>
