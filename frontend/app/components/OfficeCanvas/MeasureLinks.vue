<script setup lang="ts">
import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { LayoutExclusion } from '~/types/layoutPlanning'
import type { LayoutRegion, SpatialFacility } from '~/types/spatial'
import { collectMeasureTargets, linkAnnotationLabels, type MeasurementChannelEntry, type MeasurementLabel, type MeasureLinkObject } from '~/utils/objectMeasurements'

const props = defineProps<{
  zone: ZoneObject
  furniture: FurnitureObject[]
  facilities: SpatialFacility[]
  obstacles: LayoutExclusion[]
  regions: LayoutRegion[]
  channels: MeasurementChannelEntry[]
  links: MeasureLinkObject[]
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
</script>

<template>
  <svg :width="world.width" :height="world.height" :viewBox="`0 0 ${world.width} ${world.height}`" class="absolute inset-0 overflow-visible pointer-events-none" aria-label="连线标注" data-testid="canvas-measure-links">
    <g v-for="(entry, index) in labels" :key="entry.id" :data-link-id="entry.id" :data-link-mm="Math.round(entry.distanceMm)">
      <title>{{ entry.text }}{{ props.removable === false ? '' : ' · 点击端点叉号移除' }}</title>
      <g v-if="!geometry(entry, index).zero" fill="none" :stroke="colorOf(entry)" :stroke-width="unit * 1.4" stroke-linecap="round">
        <line :x1="geometry(entry, index).x1" :y1="geometry(entry, index).y1" :x2="geometry(entry, index).x2" :y2="geometry(entry, index).y2" stroke-dasharray="5 3" />
      </g>
      <circle v-else :cx="geometry(entry, index).x" :cy="geometry(entry, index).y" :r="1.6 * unit" :fill="ZERO_COLOR" />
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
  </svg>
</template>
