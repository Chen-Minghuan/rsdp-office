<script setup lang="ts">
import type { FurnitureObject, ZoneObject } from '~/types/office'
import { formatDimensionMm, officeDimensionBounds, officeLayoutClearances, officeFurnitureFootprintBounds, type OfficeClearanceDimension, type WallClearanceSide } from '~/utils/officeDimensionAnnotations'
import { canvasWorldToScreen, rotateCanvasVector } from '~/utils/officeCanvasView'

const props = withDefaults(defineProps<{
  zone: ZoneObject
  items: FurnitureObject[]
  selectedIds: string[]
  zoom: number
  viewRotation: number
  world: { minX: number; minY: number; width: number; height: number }
  viewport: { width: number; height: number }
  panX: number
  panY: number
  editable?: boolean
}>(), {
  editable: false,
})
const emit = defineEmits<{
  commitWallClearance: [payload: { side: WallClearanceSide; targetMm: number; clearance: OfficeClearanceDimension }]
}>()
const bounds = computed(() => officeDimensionBounds(props.zone))
const selected = computed(() => props.items.filter(item => props.selectedIds.includes(item.id)))
const canEditWallClearance = computed(() => props.editable && selected.value.length > 0)
const references = computed(() => {
  // 有选中家具时，四侧离墙标注聚焦到选中集合；未选中时展示整屋包络。
  const target = selected.value.length > 0 ? selected.value : props.items
  return officeLayoutClearances(props.zone, target).filter(dimension => dimension.kind === 'wall')
})
const unit = computed(() => 1 / Math.max(0.00001, props.zoom))
const showGroupLabels = computed(() => Math.max(bounds.value.width, bounds.value.height) * props.zoom >= 140)

const editingWallSide = ref<WallClearanceSide | null>(null)
const editingWallValue = ref('')
const editingWallClearance = ref<OfficeClearanceDimension | null>(null)
const wallInputRef = ref<HTMLInputElement | null>(null)
let wallEditorClosed = false

function openWallEditor(d: OfficeClearanceDimension) {
  if (!canEditWallClearance.value || d.kind !== 'wall') return
  const side = d.id as WallClearanceSide
  wallEditorClosed = false
  editingWallSide.value = side
  editingWallClearance.value = { ...d }
  editingWallValue.value = String(Math.round(d.distanceMm))
  nextTick(() => {
    wallInputRef.value?.focus()
    wallInputRef.value?.select()
  })
}

function cancelWallEditor() {
  wallEditorClosed = true
  editingWallSide.value = null
  editingWallClearance.value = null
}

function submitWallEditor() {
  if (wallEditorClosed || !editingWallSide.value || !editingWallClearance.value) return
  wallEditorClosed = true
  const side = editingWallSide.value
  const clearance = editingWallClearance.value
  const raw = String(editingWallValue.value ?? '').trim()
  const targetMm = Number(raw)
  editingWallSide.value = null
  editingWallClearance.value = null
  if (raw === '' || !Number.isFinite(targetMm) || targetMm < 0) return
  emit('commitWallClearance', { side, targetMm, clearance })
}

watch([() => props.selectedIds.join(','), () => props.zone.id, () => props.editable], () => {
  cancelWallEditor()
})

const activeWallEditorPos = computed(() => {
  if (!editingWallSide.value) return null
  const found = screenReferences.value.find(d => d.kind === 'wall' && d.id === editingWallSide.value)
  return found ? found.labelPos : null
})

function toScreen(wx: number, wy: number) {
  return canvasWorldToScreen({ x: wx, y: wy }, props.viewport, props.world, { zoom: props.zoom, panX: 0, panY: 0 }, props.viewRotation)
}

function readableAngle(angle: number) {
  const upright = ((angle % 180) + 180) % 180
  return upright > 90 ? upright - 180 : upright
}

const axisAngles = computed(() => ({
  x: readableAngle(props.viewRotation),
  y: readableAngle(props.viewRotation + 90),
}))
const tickOffsets = computed(() => ({
  x: rotateCanvasVector({ x: 0, y: 3 }, props.viewRotation),
  y: rotateCanvasVector({ x: 3, y: 0 }, props.viewRotation),
}))

function screenTicks(axis: OfficeClearanceDimension['axis'], p1: { x: number; y: number }, p2: { x: number; y: number }) {
  const { x, y } = tickOffsets.value[axis]
  const endpoints = p1.x === p2.x && p1.y === p2.y ? [p1] : [p1, p2]
  return endpoints.map(p => ({ x1: p.x - x, y1: p.y - y, x2: p.x + x, y2: p.y + y }))
}

const spaceDimensions = computed(() => {
  const { minX, minY, maxX, maxY, width, height } = bounds.value
  const left = minX - unit.value * 46
  const top = minY - unit.value * 46
  const horizontalIsLonger = width >= height
  const dimensions = [
    { axis: 'x', x1: minX, y1: top, x2: maxX, y2: top, labelX: (minX + maxX) / 2, labelY: top, label: horizontalIsLonger ? '外接长' : '外接宽', mm: width },
    { axis: 'y', x1: left, y1: minY, x2: left, y2: maxY, labelX: left, labelY: (minY + maxY) / 2, label: horizontalIsLonger ? '外接宽' : '外接长', mm: height },
  ] as const
  return dimensions.map(d => {
    const p1 = toScreen(d.x1, d.y1)
    const p2 = toScreen(d.x2, d.y2)
    const labelPos = toScreen(d.labelX, d.labelY)
    return {
      ...d,
      p1,
      p2,
      labelPos,
      ticks: screenTicks(d.axis, p1, p2),
      angle: axisAngles.value[d.axis],
    }
  })
})

function labelPoint(d: OfficeClearanceDimension) {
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
  return {
    ...d,
    p1,
    p2,
    labelPos,
    ticks: screenTicks(d.axis, p1, p2),
    angle: d.kind === 'wall' ? axisAngles.value[d.axis === 'x' ? 'y' : 'x'] : 0,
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
    <!-- 平移只更新覆盖层的整体位置，尺寸图元保持固定像素大小。 -->
    <g :transform="`translate(${panX} ${panY})`">
      <g v-for="d in spaceDimensions" :key="d.axis">
        <g fill="none" stroke="#9a7657" stroke-width="1.2">
          <line :x1="d.p1.x" :y1="d.p1.y" :x2="d.p2.x" :y2="d.p2.y" />
          <line v-for="(tick, idx) in d.ticks" :key="idx" :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2" />
        </g>
        <text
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
        <g fill="none" :stroke="d.kind === 'wall' ? (canEditWallClearance ? '#2563eb' : '#387b67') : '#956d47'" :stroke-width="d.kind === 'wall' && canEditWallClearance ? 1.5 : 1.2">
          <line :x1="d.p1.x" :y1="d.p1.y" :x2="d.p2.x" :y2="d.p2.y" />
          <line v-for="(tick, idx) in d.ticks" :key="idx" :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2" />
        </g>
        <text
          v-if="d.kind === 'wall' || showGroupLabels"
          :x="d.labelPos.x"
          :y="d.labelPos.y"
          :transform="`rotate(${d.angle} ${d.labelPos.x} ${d.labelPos.y})`"
          :fill="d.kind === 'wall' ? '#286954' : '#795a41'"
          :opacity="d.kind === 'wall' && canEditWallClearance ? 0 : 1"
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
      <!-- 尺寸文字移到家具中心角标下方，保留中心点作为锚点。 -->
      <g fill="#4f4a45" font-size="11" text-anchor="middle" paint-order="stroke" stroke="#fffdf9" stroke-width="4">
        <text v-for="item in screenSelected" :key="item.id" :x="item.center.x" :y="item.center.y" dy="22">{{ Math.round(item.w) }} × {{ Math.round(item.h) }} mm</text>
      </g>
    </g>
  </svg>
  <div v-if="canEditWallClearance" class="pointer-events-none absolute inset-0 z-[7]" data-testid="wall-clearance-pills">
    <template v-for="d in screenReferences" :key="d.id">
      <button
        v-if="d.kind === 'wall' && editingWallSide !== d.id"
        type="button"
        :data-testid="'wall-clearance-label-' + d.id"
        class="pointer-events-auto absolute flex cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-[#2563eb] bg-white px-2 py-0.5 text-[11px] leading-tight shadow-sm transition-colors hover:border-[#1d4ed8] hover:bg-[#eff6ff]"
        :style="{ left: (d.labelPos.x + panX) + 'px', top: (d.labelPos.y + panY) + 'px', transform: `translate(-50%, -50%) rotate(${d.angle}deg)` }"
        :aria-label="'修改' + d.label + '距离'"
        @pointerdown.stop
        @click.stop="openWallEditor(d)"
      >
        <span class="text-[#475569]">{{ d.label }}</span>
        <span class="font-semibold text-[#1d4ed8]">{{ formatDimensionMm(d.distanceMm) }}</span>
        <svg viewBox="0 0 16 16" class="h-3 w-3 shrink-0 text-[#2563eb]" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M11.5 2.5a1.5 1.5 0 0 1 2.12 2.12L6 12.24 3 13l.76-3L11.5 2.5Z" />
        </svg>
      </button>
    </template>
  </div>
  <div v-if="editingWallSide && activeWallEditorPos" class="pointer-events-none absolute inset-0 z-[8]" data-testid="wall-clearance-editor">
    <div
      class="pointer-events-auto absolute flex items-center gap-1 rounded border border-[#2563eb] bg-white px-1.5 py-0.5 shadow-md"
      :style="{ left: (activeWallEditorPos.x + panX) + 'px', top: (activeWallEditorPos.y + panY) + 'px', transform: 'translate(-50%, -50%)' }"
      @pointerdown.stop
      @click.stop
    >
      <input
        ref="wallInputRef"
        v-model="editingWallValue"
        data-testid="wall-clearance-input"
        type="number"
        min="0"
        step="10"
        aria-label="输入离墙距离（毫米）"
        class="w-20 border border-line bg-white px-1 py-0.5 text-center text-[11px] font-semibold text-[#1d4ed8] outline-none focus:border-[#2563eb]"
        @pointerdown.stop
        @keydown.stop
        @keydown.enter.prevent="submitWallEditor"
        @keydown.esc.prevent="cancelWallEditor"
        @blur="submitWallEditor"
      >
      <span class="text-[10px] text-muted">mm</span>
    </div>
  </div>
</template>
