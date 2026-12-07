<script setup lang="ts">
import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { LayoutExclusion } from '~/types/layoutPlanning'
import type { LayoutRegion, SpatialFacility } from '~/types/spatial'
import { selectionMeasurements, type MeasurementChannelEntry, type MeasurementLabel, type MeasureKind } from '~/utils/objectMeasurements'

const props = defineProps<{
  zone: ZoneObject
  furniture: FurnitureObject[]
  facilities: SpatialFacility[]
  obstacles: LayoutExclusion[]
  regions: LayoutRegion[]
  channels: MeasurementChannelEntry[]
  selectedFurnitureIds: string[]
  selectedFacilityId: string | null
  selectedConstraintId: string | null
  selectedRegionId: string | null
  selectedChannelId: string | null
  zoom: number
  viewRotation: number
  world: { width: number; height: number }
}>()

const COLORS: Record<MeasureKind, string> = {
  furniture: '#795a41',
  facility: '#6b7280',
  obstacle: '#b44f45',
  region: '#4a7a46',
  channel: '#306fcb',
}
const ZERO_COLOR = '#b74032'

const unit = computed(() => 1 / Math.max(0.00001, props.zoom))
const labels = computed<MeasurementLabel[]>(() => selectionMeasurements({
  zone: props.zone,
  furniture: props.furniture,
  facilities: props.facilities,
  obstacles: props.obstacles,
  regions: props.regions,
  channels: props.channels,
  selection: {
    furnitureIds: props.selectedFurnitureIds,
    facilityId: props.selectedFacilityId,
    obstacleId: props.selectedConstraintId,
    regionId: props.selectedRegionId,
    channelId: props.selectedChannelId,
  },
}))

function colorOf(label: MeasurementLabel) {
  return label.distanceMm < 0.5 ? ZERO_COLOR : COLORS[label.kind]
}

/** 标注线与文字锚点：零距离只放文字；其余在边到边最短线上，文字沿法线偏 11px（按序号左右交替）。 */
const rendered = computed(() => labels.value.map((label, index) => ({ label, geometry: geometry(label, index) })))

function geometry(label: MeasurementLabel, index: number) {
  const [x1, y1] = label.from
  const [x2, y2] = label.to
  const dx = x2 - x1, dy = y2 - y1
  const length = Math.hypot(dx, dy)
  if (length < 1e-6) {
    return { zero: true, x: x1, y: y1 - 9 * unit.value, x1, y1, x2, y2, ticks: [] as Array<{ x1: number; y1: number; x2: number; y2: number }> }
  }
  const nx = -dy / length, ny = dx / length
  const offset = (index % 2 === 0 ? 1 : -1) * 11 * unit.value
  const tick = 3 * unit.value
  return {
    zero: false,
    x: (x1 + x2) / 2 + nx * offset,
    y: (y1 + y2) / 2 + ny * offset,
    x1, y1, x2, y2,
    ticks: [
      { x1: x1 - nx * tick, y1: y1 - ny * tick, x2: x1 + nx * tick, y2: y1 + ny * tick },
      { x1: x2 - nx * tick, y1: y2 - ny * tick, x2: x2 + nx * tick, y2: y2 + ny * tick },
    ],
  }
}
</script>

<template>
  <svg :width="world.width" :height="world.height" :viewBox="`0 0 ${world.width} ${world.height}`" class="absolute inset-0 pointer-events-none overflow-visible" aria-label="选中对象间距标注" data-testid="canvas-measurements">
    <g
      v-for="entry in rendered"
      :key="entry.label.id"
      :data-measure-id="entry.label.id"
      :data-measure-kind="entry.label.kind"
      :data-measure-label="entry.label.label"
      :data-measure-mm="Math.round(entry.label.distanceMm)"
    >
      <title>{{ entry.label.label }} {{ Math.round(entry.label.distanceMm).toLocaleString('zh-CN') }} mm</title>
      <g v-if="!entry.geometry.zero" fill="none" :stroke="colorOf(entry.label)" :stroke-width="unit * 1.2" stroke-linecap="round">
        <line :x1="entry.geometry.x1" :y1="entry.geometry.y1" :x2="entry.geometry.x2" :y2="entry.geometry.y2" />
        <line v-for="(tick, tickIndex) in entry.geometry.ticks" :key="tickIndex" :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2" />
      </g>
      <circle v-else :cx="entry.geometry.x" :cy="entry.geometry.y" :r="1.6 * unit" :fill="ZERO_COLOR" />
      <text
        :x="entry.geometry.x"
        :y="entry.geometry.y"
        :transform="`rotate(${-viewRotation} ${entry.geometry.x} ${entry.geometry.y})`"
        :fill="colorOf(entry.label)"
        :font-size="10 * unit"
        font-family="Arial, 'Microsoft YaHei', sans-serif"
        text-anchor="middle"
        dominant-baseline="middle"
        paint-order="stroke"
        stroke="#fffdf9"
        :stroke-width="4 * unit"
        stroke-linejoin="round"
      >{{ entry.label.text }}</text>
    </g>
  </svg>
</template>
