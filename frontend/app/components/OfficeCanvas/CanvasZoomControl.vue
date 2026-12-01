<script setup lang="ts">
import { CANVAS_ZOOM_MIN_PERCENT, CANVAS_ZOOM_MAX_PERCENT } from '~/utils/officeCanvasView'

const props = withDefaults(defineProps<{ percent: number; min?: number; max?: number; step?: number }>(), {
  min: CANVAS_ZOOM_MIN_PERCENT,
  max: CANVAS_ZOOM_MAX_PERCENT,
  step: 5,
})

const emit = defineEmits<{
  zoomOut: []
  zoomIn: []
  'update:percent': [percent: number]
  fit: []
}>()

const hintVisible = ref(false)
let hintShown = false
let hintTimer: ReturnType<typeof setTimeout> | null = null

function updatePercent(event: Event) {
  const percent = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(percent)) return
  if (!hintShown) {
    hintShown = true
    hintVisible.value = true
    hintTimer = setTimeout(() => { hintVisible.value = false }, 2600)
  }
  emit('update:percent', percent)
}

onBeforeUnmount(() => { if (hintTimer) clearTimeout(hintTimer) })
</script>

<template>
  <div class="canvas-zoom-control" data-testid="canvas-zoom-control">
    <div class="canvas-zoom-slider">
      <output role="status">{{ Math.round(props.percent) }}%</output>
      <button type="button" title="缩小" aria-label="缩小画布" @click="emit('zoomOut')">−</button>
      <input aria-label="画布缩放百分比" type="range" :min="props.min" :max="props.max" :step="props.step" :value="props.percent" @input="updatePercent">
      <button type="button" title="放大" aria-label="放大画布" @click="emit('zoomIn')">+</button>
      <div v-if="hintVisible" class="canvas-zoom-tip">可以通过 ALT + 滚轮进行调整</div>
    </div>
    <i></i>
    <button type="button" class="canvas-fit-button" aria-label="适屏" @click="emit('fit')"><AppIcon name="fitScreen" size="3.5" /> 适屏</button>
  </div>
</template>

<style scoped>
.canvas-zoom-control{display:flex;align-items:center;gap:0;flex:none;color:var(--color-muted);font-size:11px}.canvas-zoom-control>i{width:1px;height:26px;margin:0 8px;background:var(--color-line)}.canvas-zoom-slider{position:relative;display:flex;align-items:center;gap:6px;flex:none;padding:5px 8px;border:1px solid var(--color-line);border-radius:6px;background:#fffefc;box-shadow:0 2px 8px rgba(90,90,70,.05)}.canvas-zoom-slider output{min-width:42px;text-align:right;color:var(--color-muted);font-size:11px;font-variant-numeric:tabular-nums}.canvas-zoom-slider button{display:grid;place-items:center;width:24px;height:24px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--color-muted);font-size:17px;line-height:1}.canvas-zoom-slider button:hover{background:#f4f1ea;color:var(--color-accent)}.canvas-zoom-slider input{width:118px;margin:0;accent-color:var(--color-accent);cursor:pointer}.canvas-fit-button{display:flex;align-items:center;gap:4px;padding:8px;white-space:nowrap}.canvas-zoom-tip{position:absolute;left:50%;top:calc(100% + 9px);z-index:3;transform:translateX(-50%);padding:6px 9px;border-radius:5px;background:#424e47;box-shadow:0 3px 10px rgba(40,50,42,.14);color:#fff;font-size:10px;line-height:1.4;white-space:nowrap;pointer-events:none}.canvas-zoom-tip::after{content:"";position:absolute;left:50%;bottom:100%;transform:translateX(-50%);border:4px solid transparent;border-bottom-color:#424e47}@media(max-width:700px){.canvas-zoom-slider{gap:4px;padding:5px 7px}.canvas-zoom-slider input{width:80px}}
</style>
