<script setup lang="ts">
import type { FurnitureObject, ZoneObject } from '~/types/office'
import { formatDimensionMm, officeDimensionBounds, officeLayoutClearances, officeFurnitureFootprintBounds } from '~/utils/officeDimensionAnnotations'
import { rotateCanvasVector } from '~/utils/officeCanvasView'

const props = defineProps<{
  zone: ZoneObject
  items: FurnitureObject[]
  selectedIds: string[]
  zoom: number
  viewRotation: number
  world: { minX: number; minY: number; width: number; height: number }
  viewport: { width: number; height: number }
  panX: number
  panY: number
}>()
const bounds = computed(() => officeDimensionBounds(props.zone))
const references = computed(() => officeLayoutClearances(props.zone, props.items))
const unit = computed(() => 1 / Math.max(0.00001, props.zoom))
const selected = computed(() => props.items.filter(item => props.selectedIds.includes(item.id)))
const showTextLabels = computed(() => Math.max(bounds.value.width, bounds.value.height) * props.zoom >= 140)

function toScreen(wx: number, wy: number) {
  const center = { x: props.world.minX + props.world.width / 2, y: props.world.minY + props.world.height / 2 }
  const local = rotateCanvasVector({ x: wx - center.x, y: wy - center.y }, props.viewRotation)
  return {
    x: local.x * props.zoom + props.viewport.width / 2 + props.panX,
    y: local.y * props.zoom + props.viewport.height / 2 + props.panY,
  }
}

function screenReadableAngle(p1: { x: number; y: number }, p2: { x: number; y: number }) {
  const deg = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI
  return deg > 90 || deg <= -90 ? deg + 180 : deg
}

function screenTicks(p1: { x: number; y: number }, p2: { x: number; y: number }, halfLen = 3) {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const len = Math.hypot(dx, dy) || 1
  const nx = (-dy / len) * halfLen
  const ny = (dx / len) * halfLen
  return [p1, p2].map(p => ({ x1: p.x - nx, y1: p.y - ny, x2: p.x + nx, y2: p.y + ny }))
}

const spaceDimensions = computed(() => {
  const { minX, minY, maxX, maxY, width, height } = bounds.value
  const left = minX - unit.value * 46
  const top = minY - unit.value * 46
  const horizontalIsLonger = width >= height
  return [
    { axis: 'x', x1: minX, y1: top, x2: maxX, y2: top, labelX: (minX + maxX) / 2, labelY: top, label: horizontalIsLonger ? '外接长' : '外接宽', mm: width },
    { axis: 'y', x1: left, y1: minY, x2: left, y2: maxY, labelX: left, labelY: (minY + maxY) / 2, label: horizontalIsLonger ? '外接宽' : '外接长', mm: height },
  ].map(d => {
    const p1 = toScreen(d.x1, d.y1)
    const p2 = toScreen(d.x2, d.y2)
    const labelPos = toScreen(d.labelX, d.labelY)
    return {
      ...d,
      p1,
      p2,
      labelPos,
      ticks: screenTicks(p1, p2),
      angle: screenReadableAngle(p1, p2),
    }
  })
})

function labelPoint(d: ReturnType<typeof officeLayoutClearances>[number]) {
  const x = (d.x1 + d.x2) / 2, y = (d.y1 + d.y2) / 2
  if (d.kind === 'wall') {
    if (d.id === 'left' || d.id === 'right') return { x: d.x2 + (d.id === 'left' ? -20 : 20) * unit.value, y }
    return { x, y: d.y2 + (d.id === 'top' ? -20 : 20) * unit.value }
  }
  return { x: x + (d.axis === 'y' ? 15 : 0) * unit.value, y: y - (d.axis === 'x' ? 12 : 0) * unit.value }
}

const screenReferences = computed(() => references.value.map(d => {
  const p1 = toScreen(d.x1, d.y1)
  const p2 = toScreen(d.x2, d.y2)
  const lp = labelPoint(d)
  const labelPos = toScreen(lp.x, lp.y)
  const angle = d.kind === 'wall' ? screenReadableAngle(p1, p2) + 90 : 0
  return {
    ...d,
    p1,
    p2,
    labelPos,
    ticks: screenTicks(p1, p2),
    angle: angle > 90 || angle <= -90 ? angle - 180 : angle,
  }
}))

const screenSelected = computed(() => selected.value.map(item => {
  const b = officeFurnitureFootprintBounds(item)
  return {
    id: item.id,
    w: item.w,
    h: item.h,
    center: toScreen(b.x + b.w / 2, b.y + b.h / 2),
  }
}))
</script>

<template>
  <svg
    :width="Math.max(1, viewport.width)"
    :height="Math.max(1, viewport.height)"
    class="pointer-events-none absolute inset-0 z-[6] h-full w-full overflow-hidden select-none"
    aria-label="排版尺寸标注"
  >
    <g v-for="d in spaceDimensions" :key="d.axis">
      <g fill="none" stroke="#9a7657" stroke-width="1.2">
        <line :x1="d.p1.x" :y1="d.p1.y" :x2="d.p2.x" :y2="d.p2.y" />
        <line v-for="(tick, idx) in d.ticks" :key="idx" :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2" />
      </g>
      <text
        v-if="showTextLabels"
        :x="d.labelPos.x"
        :y="d.labelPos.y"
        :transform="`rotate(${d.angle} ${d.labelPos.x} ${d.labelPos.y})`"
        fill="#795a41"
        font-size="11"
        font-family="Arial, 'Microsoft YaHei', sans-serif"
        text-anchor="middle"
        dominant-baseline="middle"
        paint-order="stroke"
        stroke="#fffdf9"
        stroke-width="4"
        stroke-linejoin="round"
      >{{ d.label }} {{ formatDimensionMm(d.mm) }}</text>
    </g>
    <g v-for="d in screenReferences" :key="d.id" :data-clearance-kind="d.kind" :data-clearance-id="d.id" :data-clearance-mm="Math.round(d.distanceMm)">
      <title>{{ d.label }} {{ formatDimensionMm(d.distanceMm) }}</title>
      <g fill="none" :stroke="d.kind === 'wall' ? '#387b67' : '#956d47'" stroke-width="1.2">
        <line :x1="d.p1.x" :y1="d.p1.y" :x2="d.p2.x" :y2="d.p2.y" />
        <line v-for="(tick, idx) in d.ticks" :key="idx" :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2" />
      </g>
      <text
        v-if="showTextLabels"
        :x="d.labelPos.x"
        :y="d.labelPos.y"
        :transform="`rotate(${d.angle} ${d.labelPos.x} ${d.labelPos.y})`"
        :fill="d.kind === 'wall' ? '#286954' : '#795a41'"
        font-size="10"
        font-family="Arial, 'Microsoft YaHei', sans-serif"
        text-anchor="middle"
        dominant-baseline="middle"
        paint-order="stroke"
        stroke="#fffdf9"
        stroke-width="4"
        stroke-linejoin="round"
      >{{ d.kind === 'wall' ? d.label + ' ' : '' }}{{ formatDimensionMm(d.distanceMm) }}</text>
    </g>
    <g v-if="showTextLabels" fill="#4f4a45" font-size="11" text-anchor="middle" paint-order="stroke" stroke="#fffdf9" stroke-width="4">
      <text v-for="item in screenSelected" :key="item.id" :x="item.center.x" :y="item.center.y">{{ Math.round(item.w) }} × {{ Math.round(item.h) }} mm</text>
    </g>
  </svg>
</template>
