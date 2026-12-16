<script setup lang="ts">
import { CANVAS_ZOOM_MIN_PERCENT, CANVAS_ZOOM_MAX_PERCENT } from '~/utils/officeCanvasView'

const props = withDefaults(defineProps<{ percent: number; min?: number; max?: number; step?: number; showFitAll?: boolean }>(), {
  min: CANVAS_ZOOM_MIN_PERCENT,
  max: CANVAS_ZOOM_MAX_PERCENT,
  step: 5,
})

const emit = defineEmits<{
  zoomOut: []
  zoomIn: []
  'update:percent': [percent: number]
  fit: []
  fitAll: []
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
      <button type="button" title="缩小" aria-label="缩小画布" @click="emit('zoomOut')">−</button>
      <output role="status">{{ Math.round(props.percent) }}%</output>
      <button type="button" title="放大" aria-label="放大画布" @click="emit('zoomIn')">+</button>
      <div v-if="hintVisible" class="canvas-zoom-tip">可以通过 ALT + 滚轮进行调整</div>
    </div>
    <i></i>
    <button type="button" class="canvas-fit-button" aria-label="适屏" title="空间适应显示" @click="emit('fit')"><AppIcon name="fitScreen" size="5" /></button>
    <button v-if="props.showFitAll" type="button" class="canvas-fit-button" aria-label="显示全部空间" title="显示全部空间" data-testid="fit-all-spaces" @click="emit('fitAll')">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" /></svg>
    </button>
  </div>
</template>

<style scoped>
.canvas-zoom-control{display:flex;align-items:center;gap:0;flex:none;color:var(--color-muted);font-size:11px}.canvas-zoom-control>i{width:1px;height:26px;margin:0 8px;background:var(--color-line)}.canvas-zoom-slider{position:relative;display:flex;align-items:center;gap:10px;flex:none;padding:0 4px}.canvas-zoom-slider output{min-width:40px;text-align:center;color:rgb(100,106,115);font-size:12px;font-variant-numeric:tabular-nums}.canvas-zoom-slider button{display:grid;place-items:center;width:24px;height:24px;padding:0;border:0;border-radius:4px;background:transparent;color:rgb(100,106,115);font-size:18px;line-height:1}.canvas-zoom-slider button:hover{background:#f4f1ea;color:var(--color-accent)}.canvas-zoom-slider input{width:118px;margin:0;accent-color:var(--color-accent);cursor:pointer}.canvas-fit-button{display:flex;align-items:center;gap:4px;padding:8px;white-space:nowrap}.canvas-zoom-tip{position:absolute;left:50%;top:calc(100% + 9px);z-index:3;transform:translateX(-50%);padding:6px 9px;border-radius:5px;background:#424e47;box-shadow:0 3px 10px rgba(40,50,42,.14);color:#fff;font-size:10px;line-height:1.4;white-space:nowrap;pointer-events:none}.canvas-zoom-tip::after{content:"";position:absolute;left:50%;bottom:100%;transform:translateX(-50%);border:4px solid transparent;border-bottom-color:#424e47}@media(max-width:700px){.canvas-zoom-slider{gap:4px;padding:5px 7px}.canvas-zoom-slider input{width:80px}}
</style>
