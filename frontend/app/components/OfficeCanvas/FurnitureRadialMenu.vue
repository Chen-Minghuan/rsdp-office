<script setup lang="ts">
const props = defineProps<{
  anchor: { left: number; right: number; centerY: number }
  viewport: { width: number; height: number }
}>()
const emit = defineEmits<{ close: [] }>()
const menu = ref<HTMLElement | null>(null)

const sectors = [
  ['pencil'],
  ['rotate90', 'zone'],
  ['mirrorH', 'mirrorV'],
  ['close'],
  ['fitScreen', 'fit'],
  ['zoomOut', 'zoomIn'],
]

function closeOnOutsidePress(event: PointerEvent) {
  if (!menu.value?.contains(event.target as Node)) emit('close')
}
onMounted(() => document.addEventListener('pointerdown', closeOnOutsidePress, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeOnOutsidePress, true))

const diameter = 212
const gap = 14
const moved = ref<{ x: number; y: number } | null>(null)
const position = computed(() => {
  const { anchor, viewport } = props
  const right = anchor.right + gap
  const left = anchor.left - gap - diameter
  const x = moved.value?.x ?? (right + diameter > viewport.width - 6 && left >= 6 ? left : right)
  const y = moved.value?.y ?? (anchor.centerY - diameter / 2)
  return {
    x: Math.max(6, Math.min(x, viewport.width - diameter - 6)),
    y: Math.max(6, Math.min(y, viewport.height - diameter - 6)),
  }
})
let grab: { pointerId: number; dx: number; dy: number } | null = null
function startDrag(event: PointerEvent) {
  if (event.button !== 0) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  grab = { pointerId: event.pointerId, dx: event.clientX - position.value.x, dy: event.clientY - position.value.y }
}
function move(event: PointerEvent) {
  if (grab?.pointerId !== event.pointerId) return
  moved.value = { x: event.clientX - grab.dx, y: event.clientY - grab.dy }
}
function nudge(event: KeyboardEvent) {
  const { x, y } = position.value
  if (event.key === 'ArrowLeft') moved.value = { x: x - 10, y }
  else if (event.key === 'ArrowRight') moved.value = { x: x + 10, y }
  else if (event.key === 'ArrowUp') moved.value = { x, y: y - 10 }
  else if (event.key === 'ArrowDown') moved.value = { x, y: y + 10 }
  else return
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div ref="menu" class="furniture-wheel" data-testid="furniture-radial-menu" role="group" aria-label="家具圆形菜单"
    :style="{ width: `${diameter}px`, left: `${position.x}px`, top: `${position.y}px` }"
    @pointerdown.stop @pointermove.stop @pointerup.stop @pointercancel.stop @contextmenu.prevent.stop @dblclick.stop>
    <div v-for="(sector, index) in sectors" :key="index" class="sector" aria-hidden="true" :style="{ '--angle': `${index * 60}deg` }">
      <span v-for="(icon, slotIndex) in sector" :key="icon" class="placeholder-icon"
        :style="{ '--offset': `${sector.length === 1 ? 0 : slotIndex ? 15 : -15}deg` }">
        <OfficeCanvasSpaceToolbarIcon v-if="['rotate90', 'mirrorH', 'mirrorV'].includes(icon)" :name="icon" :size="24" />
        <AppIcon v-else :name="icon" :size="5" />
      </span>
    </div>
    <button class="handle" type="button" title="拖动菜单（方向键微调）" aria-label="拖动菜单"
      @pointerdown="startDrag" @pointermove="move" @lostpointercapture="grab = null" @keydown="nudge">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.furniture-wheel {
  position: absolute;
  z-index: 35;
  aspect-ratio: 1;
  border-radius: 50% !important;
  background: #6638bd;
  color: #fff;
  box-shadow: 0 0 0 2px #fff, 0 5px 16px #28134b45 !important;
  cursor: default;
}
.sector {
  position: absolute;
  inset: 0;
  transform: rotate(var(--angle));
  pointer-events: none;
}
.sector::before {
  content: '';
  position: absolute;
  left: 50%;
  height: 50%;
  width: 1px;
  background: #d7c6ff;
  transform-origin: bottom;
  transform: rotate(30deg);
}
.placeholder-icon, .handle {
  position: absolute;
  inset: 0;
  margin: auto;
  display: grid;
  place-items: center;
  color: inherit;
}
.placeholder-icon {
  width: 36px;
  height: 36px;
  transform: rotate(var(--offset)) translateY(-73px) rotate(calc(-1 * (var(--angle) + var(--offset))));
}
.handle {
  width: 76px;
  height: 76px;
  border-radius: 50% !important;
  border: 2px solid #e8ddff;
  background: #49218e;
  cursor: grab;
  touch-action: none;
}
.handle:active { cursor: grabbing; }
.handle:hover, .handle:focus-visible {
  background: #f3edff;
  color: #49218e;
}
.handle:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
</style>
