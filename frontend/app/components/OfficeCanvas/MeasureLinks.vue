<script setup lang="ts">
import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { LayoutExclusion } from '~/types/layoutPlanning'
import type { LayoutRegion, SpatialFacility } from '~/types/spatial'
import { collectMeasureTargets, linkAnnotationLabels, type MeasurementChannelEntry, type MeasurementLabel, type MeasureKind, type MeasureLinkObject } from '~/utils/objectMeasurements'
import { rotateCanvasVector } from '~/utils/officeCanvasView'

const props = defineProps<{
  zone: ZoneObject
  furniture: FurnitureObject[]
  facilities: SpatialFacility[]
  obstacles: LayoutExclusion[]
  regions: LayoutRegion[]
  channels: MeasurementChannelEntry[]
  links: MeasureLinkObject[]
  /** 第一端点已确定、第二端点未点击时：立即画坐标点，并显示到悬停位置的预览读数。 */
  pending?: { kind: MeasureKind; id: string; point?: [number, number] } | null
  hover?: [number, number] | null
  removable?: boolean
  zoom: number
  viewRotation: number
  world: { width: number; height: number }
}>()

const emit = defineEmits<{ remove: [id: string] }>()

const COLOR = '#0f766e'
const ZERO_COLOR = '#b74032'
const unit = computed(() => 1 / Math.max(0.00001, props.zoom))

const targets = computed(() => collectMeasureTargets({
  zone: props.zone,
  furniture: props.furniture,
  facilities: props.facilities,
  obstacles: props.obstacles,
  regions: props.regions,
  channels: props.channels,
}))

const labels = computed(() => linkAnnotationLabels(props.links, targets.value))

function colorOf(label: MeasurementLabel) {
  return label.distanceMm < 0.5 ? ZERO_COLOR : COLOR
}

function geometry(label: MeasurementLabel, index: number) {
  const [x1, y1] = label.from
  const [x2, y2] = label.to
  const dx = x2 - x1, dy = y2 - y1
  const length = Math.hypot(dx, dy)
  if (length < 1e-6) return { zero: true, x: x1, y: y1 - 9 * unit.value, x1, y1, x2, y2 }
  const nx = -dy / length, ny = dx / length
  const offset = (index % 2 === 0 ? 1 : -1) * 11 * unit.value
  const tick = 3 * unit.value
  return { zero: false, x: (x1 + x2) / 2 + nx * offset, y: (y1 + y2) / 2 + ny * offset, x1, y1, x2, y2, tick }
}

const pendingPoint = computed(() => props.pending?.kind === 'point' ? props.pending.point || null : null)
/** 预览也走正式标注计算：对象↔悬停点求最短净距，点↔点保留宽深/斜距与吸轴结果。 */
const previewLabel = computed<MeasurementLabel | null>(() => {
  const pending = props.pending
  const hover = props.hover
  if (!pending || !hover) return null
  if (pending.point && pending.point[0] === hover[0] && pending.point[1] === hover[1]) return null
  return linkAnnotationLabels([{
    id: 'measure-preview',
    fromKind: pending.kind,
    fromId: pending.id,
    fromPoint: pending.point,
    toKind: 'point',
    toId: '',
    toPoint: hover,
  }], targets.value)[0] || null
})
const previewGeometry = computed(() => previewLabel.value ? geometry(previewLabel.value, 0) : null)
/** 两点标尺的屏幕水平/垂直投影；视图旋转时先换算到屏幕方向，吸附轴与预览线保持一致。 */
const previewGuides = computed(() => {
  const start = props.pending?.kind === 'point' ? props.pending.point : undefined
  const end = props.hover
  if (!start || !end || !previewLabel.value) return null
  const rotatedStart = rotateCanvasVector({ x: start[0], y: start[1] }, props.viewRotation)
  const rotatedEnd = rotateCanvasVector({ x: end[0], y: end[1] }, props.viewRotation)
  const corner = rotateCanvasVector({ x: rotatedEnd.x, y: rotatedStart.y }, -props.viewRotation)
  const dx = rotatedEnd.x - rotatedStart.x, dy = rotatedEnd.y - rotatedStart.y
  const axis = Math.abs(dy) < 1e-6 && Math.abs(dx) >= 1e-6 ? 'horizontal' as const
    : Math.abs(dx) < 1e-6 && Math.abs(dy) >= 1e-6 ? 'vertical' as const : null
  return {
    start,
    corner: [corner.x, corner.y] as [number, number],
    end,
    axis,
    horizontal: Math.abs(dx) >= 1e-6,
    vertical: Math.abs(dy) >= 1e-6,
  }
})
</script>

<template>
  <svg :width="world.width" :height="world.height" :viewBox="`0 0 ${world.width} ${world.height}`" class="absolute inset-0 overflow-visible pointer-events-none" aria-label="连线标注" data-testid="canvas-measure-links">
    <g v-for="(entry, index) in labels" :key="entry.id" :data-link-id="entry.id" :data-link-mm="Math.round(entry.distanceMm)">
      <title>{{ entry.text }}{{ props.removable === false ? '' : ' · 点击端点叉号移除' }}</title>
      <g v-if="!geometry(entry, index).zero" fill="none" :stroke="colorOf(entry)" :stroke-width="unit * 1.4" stroke-linecap="round">
        <line :x1="geometry(entry, index).x1" :y1="geometry(entry, index).y1" :x2="geometry(entry, index).x2" :y2="geometry(entry, index).y2" stroke-dasharray="5 3" />
      </g>
      <circle v-else :cx="geometry(entry, index).x" :cy="geometry(entry, index).y" :r="1.6 * unit" :fill="ZERO_COLOR" />
      <!-- 底图坐标点端点：画圆点标记，对象端点仍用绿色描边表示 -->
      <circle v-if="entry.fromIsPoint" :cx="entry.from[0]" :cy="entry.from[1]" :r="3.5 * unit" :fill="colorOf(entry)" stroke="#fffdf9" :stroke-width="1.2 * unit" />
      <circle v-if="entry.toIsPoint" :cx="entry.to[0]" :cy="entry.to[1]" :r="3.5 * unit" :fill="colorOf(entry)" stroke="#fffdf9" :stroke-width="1.2 * unit" />
      <text
        :x="geometry(entry, index).x"
        :y="geometry(entry, index).y"
        :transform="`rotate(${-viewRotation} ${geometry(entry, index).x} ${geometry(entry, index).y})`"
        :fill="colorOf(entry)"
        :font-size="10 * unit"
        font-family="Arial, 'Microsoft YaHei', sans-serif"
        text-anchor="middle"
        dominant-baseline="middle"
        paint-order="stroke"
        stroke="#fffdf9"
        :stroke-width="4 * unit"
        stroke-linejoin="round"
      >{{ entry.text }}</text>
      <g v-if="props.removable !== false" class="pointer-events-auto cursor-pointer" :data-link-remove="entry.id" @click.stop="emit('remove', entry.id)">
        <circle :cx="geometry(entry, index).x1" :cy="geometry(entry, index).y1" :r="5 * unit" fill="#fffdf9" :stroke="colorOf(entry)" :stroke-width="unit * 1.2" />
        <path :d="`M ${geometry(entry, index).x1 - 2 * unit} ${geometry(entry, index).y1 - 2 * unit} L ${geometry(entry, index).x1 + 2 * unit} ${geometry(entry, index).y1 + 2 * unit} M ${geometry(entry, index).x1 + 2 * unit} ${geometry(entry, index).y1 - 2 * unit} L ${geometry(entry, index).x1 - 2 * unit} ${geometry(entry, index).y1 + 2 * unit}`" :stroke="colorOf(entry)" :stroke-width="unit * 1.2" stroke-linecap="round" />
      </g>
    </g>
    <g v-if="previewLabel && previewGeometry" data-testid="measure-preview" :data-preview-mm="Math.round(previewLabel.distanceMm)" opacity="0.82">
      <g v-if="previewGuides" data-testid="measure-axis-guides" :data-snap-axis="previewGuides.axis || ''" fill="none" stroke-linecap="round">
        <line v-if="previewGuides.horizontal" :x1="previewGuides.start[0]" :y1="previewGuides.start[1]" :x2="previewGuides.corner[0]" :y2="previewGuides.corner[1]"
          :stroke="previewGuides.axis === 'horizontal' ? '#16a34a' : '#94a3b8'" :stroke-width="(previewGuides.axis === 'horizontal' ? 2.4 : 1) * unit" stroke-dasharray="2 3" data-testid="measure-horizontal-guide" />
        <line v-if="previewGuides.vertical" :x1="previewGuides.corner[0]" :y1="previewGuides.corner[1]" :x2="previewGuides.end[0]" :y2="previewGuides.end[1]"
          :stroke="previewGuides.axis === 'vertical' ? '#16a34a' : '#94a3b8'" :stroke-width="(previewGuides.axis === 'vertical' ? 2.4 : 1) * unit" stroke-dasharray="2 3" data-testid="measure-vertical-guide" />
      </g>
      <line v-if="!previewGeometry.zero" :x1="previewGeometry.x1" :y1="previewGeometry.y1" :x2="previewGeometry.x2" :y2="previewGeometry.y2" fill="none" :stroke="colorOf(previewLabel)" :stroke-width="unit * 1.4" stroke-linecap="round" stroke-dasharray="3 3" />
      <circle :cx="previewLabel.to[0]" :cy="previewLabel.to[1]" :r="3.5 * unit" :fill="colorOf(previewLabel)" stroke="#fffdf9" :stroke-width="1.2 * unit" data-testid="measure-preview-point" />
      <text
        :x="previewGeometry.x"
        :y="previewGeometry.y"
        :transform="`rotate(${-viewRotation} ${previewGeometry.x} ${previewGeometry.y})`"
        :fill="colorOf(previewLabel)"
        :font-size="10 * unit"
        font-family="Arial, 'Microsoft YaHei', sans-serif"
        text-anchor="middle"
        dominant-baseline="middle"
        paint-order="stroke"
        stroke="#fffdf9"
        :stroke-width="4 * unit"
        stroke-linejoin="round"
      >{{ previewLabel.text }}</text>
    </g>
    <!-- 第一下点击立即反馈：不等待第二端点，也不先显示 0 mm 假读数。 -->
    <circle v-if="pendingPoint" :cx="pendingPoint[0]" :cy="pendingPoint[1]" :r="3.5 * unit" :fill="COLOR" stroke="#fffdf9" :stroke-width="1.2 * unit" data-testid="measure-pending-point" />
  </svg>
</template>
