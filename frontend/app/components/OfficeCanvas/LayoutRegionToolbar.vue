<script setup lang="ts">
type RegionShape = 'rect' | 'roundedRect' | 'circle' | 'polygon' | 'ellipse'
type StandardShape = 'rect' | 'roundedRect' | 'circle'
type Panel = 'shape' | 'fill' | 'border' | null

const props = withDefaults(defineProps<{
  regionId: string
  shape: RegionShape
  color: string
  fillOpacity: number
  borderColor: string
  borderOpacity: number
  borderStyle: 'solid' | 'dashed'
  borderWidth: number
  above?: boolean
  panelMaxHeight?: number
}>(), { above: false, panelMaxHeight: 420 })

const emit = defineEmits<{
  shape: [value: StandardShape | 'polygon']
  color: [value: string]
  fillOpacity: [value: number]
  fillOpacityCommit: [value: number]
  borderColor: [value: string]
  borderOpacity: [value: number]
  borderOpacityCommit: [value: number]
  borderStyle: [value: 'solid' | 'dashed']
  borderWidth: [value: number]
  borderWidthCommit: [value: number]
}>()
const panel = defineModel<Panel>('panel', { required: true })
const panelStyle = computed(() => ({ maxHeight: `${props.panelMaxHeight}px` }))
const shapeButton = ref<HTMLButtonElement | null>(null)
const colorButton = ref<HTMLButtonElement | null>(null)
const borderButton = ref<HTMLButtonElement | null>(null)

const colors = [
  ['#000000', '黑色'], ['#FFFFFF', '白色'],
  ['#FF0000', '红色'], ['#FF7F00', '橙色'], ['#FFFF00', '黄色'],
  ['#008000', '绿色'], ['#00FFFF', '青色'], ['#0000FF', '蓝色'], ['#800080', '紫色'],
] as const
const shapes: Array<{ key: StandardShape | 'polygon'; label: string }> = [
  { key: 'rect', label: '矩形' }, { key: 'roundedRect', label: '圆角矩形' },
  { key: 'circle', label: '圆形' }, { key: 'polygon', label: '多边形' },
]

watch(() => props.regionId, () => { panel.value = null })
function toggle(next: Exclude<Panel, null>) {
  panel.value = panel.value === next ? null : next
}
function chooseShape(shape: StandardShape | 'polygon') {
  emit('shape', shape)
  panel.value = null
}
function closeOnBlur(event: FocusEvent) {
  const group = event.currentTarget as HTMLElement
  if (panel.value && !(event.relatedTarget instanceof Node && group.contains(event.relatedTarget))) panel.value = null
}
function closeOnEscape(event: KeyboardEvent) {
  if (!panel.value) return
  const previous = panel.value
  event.stopPropagation()
  event.preventDefault()
  panel.value = null
  ;(previous === 'shape' ? shapeButton : previous === 'fill' ? colorButton : borderButton).value?.focus()
}
function eventNumber(event: Event) {
  return Number((event.target as HTMLInputElement).value)
}
function previewStyle(event: Event, key: 'fillOpacity' | 'borderOpacity' | 'borderWidth') {
  const value = eventNumber(event)
  emit(key, key === 'borderWidth' ? value : value / 100)
}
function commitStyle(event: Event, key: 'fillOpacity' | 'borderOpacity' | 'borderWidth') {
  const value = eventNumber(event)
  const commit = key === 'fillOpacity' ? 'fillOpacityCommit' : key === 'borderOpacity' ? 'borderOpacityCommit' : 'borderWidthCommit'
  emit(commit, key === 'borderWidth' ? value : value / 100)
}
</script>

<template>
  <div
    class="absolute z-30 h-9 w-auto"
    data-testid="region-toolbar"
    role="toolbar"
    aria-label="泡泡图快捷操作"
    @pointerdown.stop
    @focusout="closeOnBlur"
    @keydown.esc="closeOnEscape"
  >
    <div class="flex h-9 items-center gap-1 border border-line bg-white/95 p-1 text-[#5b5751]">
      <button
        ref="shapeButton"
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        :class="{ 'bg-accent-tint': panel === 'shape' }"
        data-testid="region-shape-trigger"
        aria-label="选择泡泡图形状"
        title="选择形状"
        aria-controls="region-shape-panel"
        :aria-expanded="panel === 'shape'"
        @click="toggle('shape')"
      >
        <svg viewBox="0 0 20 20" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect v-if="shape === 'rect'" x="3" y="5" width="14" height="10" />
          <rect v-else-if="shape === 'roundedRect'" x="3" y="5" width="14" height="10" rx="3" />
          <circle v-else-if="shape === 'circle' || shape === 'ellipse'" cx="10" cy="10" r="6" />
          <path v-else d="M2 16H6V4H12V11H18" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button
        ref="colorButton"
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        :class="{ 'bg-accent-tint': panel === 'fill' }"
        data-testid="region-color-trigger"
        aria-label="修改泡泡图填充颜色"
        title="填充颜色与不透明度"
        aria-controls="region-color-palette"
        :aria-expanded="panel === 'fill'"
        @click="toggle('fill')"
      >
        <span class="block h-4 w-4 border border-black/20" :style="{ backgroundColor: color, opacity: Math.max(0.2, fillOpacity) }" aria-hidden="true" />
      </button>
      <button
        ref="borderButton"
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        :class="{ 'bg-accent-tint': panel === 'border' }"
        data-testid="region-border-trigger"
        aria-label="修改泡泡图边框"
        title="边框颜色、线型、粗细与不透明度"
        aria-controls="region-border-panel"
        :aria-expanded="panel === 'border'"
        @click="toggle('border')"
      >
        <svg viewBox="0 0 20 20" class="h-4 w-4" fill="none" :opacity="borderOpacity" aria-hidden="true">
          <rect x="3" y="5" width="14" height="10" :stroke="borderColor" :stroke-width="Math.min(3, borderWidth)" :stroke-dasharray="borderStyle === 'dashed' ? '3 2' : undefined" />
        </svg>
      </button>
    </div>

    <div v-if="panel === 'shape'" id="region-shape-panel" data-testid="region-shape-panel" class="absolute left-0 grid w-[172px] grid-cols-4 gap-1 overflow-y-auto border border-line bg-white p-2 shadow-panel" :class="above ? 'bottom-full mb-1' : 'top-full mt-1'" :style="panelStyle" aria-label="切换泡泡图形状">
      <button
        v-for="item in shapes"
        :key="item.key"
        type="button"
        class="flex h-9 items-center justify-center hover:bg-accent-tint"
        :class="{ 'bg-accent-tint text-accent-ink': item.key === shape }"
        :data-testid="'region-shape-' + item.key"
        :aria-label="item.label"
        :title="item.label"
        :aria-pressed="item.key === shape"
        @click="chooseShape(item.key)"
      >
        <svg viewBox="0 0 20 20" class="h-5 w-5 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect v-if="item.key === 'rect'" x="3" y="5" width="14" height="10" />
          <rect v-else-if="item.key === 'roundedRect'" x="3" y="5" width="14" height="10" rx="3" />
          <circle v-else-if="item.key === 'circle'" cx="10" cy="10" r="6" />
          <path v-else d="M2 16H6V4H12V11H18" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>

    <section
      v-if="panel === 'fill'"
      id="region-color-palette"
      data-testid="region-color-palette"
      class="absolute left-[-92px] w-[300px] overflow-y-auto border border-line bg-white p-3 text-[#4f493f] shadow-panel"
      :class="above ? 'bottom-full mb-1' : 'top-full mt-1'"
      :style="panelStyle"
      aria-label="填充样式"
    >
      <div class="mb-2 flex items-center justify-between text-[11px] font-semibold"><span>填充颜色</span><span class="font-mono text-[10px] font-normal text-muted">{{ color }}</span></div>
      <div class="flex items-start gap-3">
        <div class="h-14 w-14 flex-none border border-black/25" data-testid="region-current-color" :style="{ backgroundColor: color, opacity: Math.max(0.2, fillOpacity) }" :title="'当前填充色 ' + color" aria-label="当前泡泡图填充颜色" />
        <div class="grid flex-1 grid-cols-9 gap-1">
          <button
            v-for="[value, name] in colors"
            :key="value"
            type="button"
            class="h-[18px] w-[18px] border border-black/20 outline-offset-1 hover:outline hover:outline-1 hover:outline-[#1f2937]"
            :class="{ 'outline outline-2 outline-[#1f2937]': color === value }"
            :style="{ backgroundColor: value }"
            :data-color="value"
            data-testid="region-color-option"
            :aria-label="'选择填充颜色 ' + name"
            :aria-pressed="color === value"
            :title="name + ' ' + value"
            @click="emit('color', value)"
          />
        </div>
      </div>
      <div class="mt-3 flex items-center justify-between text-[11px]"><label for="region-fill-opacity">填充不透明度</label><output for="region-fill-opacity" class="text-muted">{{ Math.round(fillOpacity * 100) }}%</output></div>
      <input id="region-fill-opacity" data-testid="region-fill-opacity" type="range" min="0" max="100" step="1" :value="Math.round(fillOpacity * 100)" class="mt-1.5 w-full accent-[#2563eb]" aria-label="填充不透明度" @input="previewStyle($event, 'fillOpacity')" @change="commitStyle($event, 'fillOpacity')">
    </section>

    <section v-if="panel === 'border'" id="region-border-panel" data-testid="region-border-panel" class="absolute left-[-92px] w-[300px] overflow-y-auto border border-line bg-white p-3 text-[#4f493f] shadow-panel" :class="above ? 'bottom-full mb-1' : 'top-full mt-1'" :style="panelStyle" aria-label="边框样式">
      <div class="mb-1.5 text-[11px] font-semibold">边框样式</div>
      <div class="grid grid-cols-2 gap-1">
        <button type="button" class="flex items-center justify-center border px-2 py-1.5 text-[11px]" :class="borderStyle === 'solid' ? 'border-accent bg-accent-tint' : 'border-line'" data-testid="region-border-style-solid" :aria-pressed="borderStyle === 'solid'" @click="emit('borderStyle', 'solid')"><span class="mr-2 inline-block h-0 w-8 border-t" :style="{ borderColor, borderTopWidth: borderWidth + 'px' }" />实线</button>
        <button type="button" class="flex items-center justify-center border px-2 py-1.5 text-[11px]" :class="borderStyle === 'dashed' ? 'border-accent bg-accent-tint' : 'border-line'" data-testid="region-border-style-dashed" :aria-pressed="borderStyle === 'dashed'" @click="emit('borderStyle', 'dashed')"><span class="mr-2 inline-block h-0 w-8 border-t border-dashed" :style="{ borderColor, borderTopWidth: Math.min(4, borderWidth) + 'px' }" />虚线</button>
      </div>
      <div class="mt-3 flex items-center justify-between text-[11px]"><label for="region-border-width">描边粗细</label><output for="region-border-width" class="text-muted">{{ borderWidth }} px</output></div>
      <input id="region-border-width" data-testid="region-border-width" type="range" min="1" max="12" step="1" :value="borderWidth" class="mt-1.5 w-full accent-[#2563eb]" aria-label="描边粗细" @input="previewStyle($event, 'borderWidth')" @change="commitStyle($event, 'borderWidth')">
      <div class="mb-2 mt-3 flex items-center justify-between text-[11px] font-semibold"><span>边框颜色</span><span class="font-mono text-[10px] font-normal text-muted">{{ borderColor }}</span></div>
      <div class="flex items-start gap-3">
        <div class="h-10 w-10 flex-none border border-black/25" :style="{ borderColor, backgroundColor: borderColor, opacity: Math.max(0.2, borderOpacity) }" :title="'当前边框色 ' + borderColor" aria-label="当前泡泡图边框颜色" />
        <div class="grid flex-1 grid-cols-9 gap-1">
          <button
            v-for="[value, name] in colors"
            :key="value"
            type="button"
            class="h-[18px] w-[18px] border border-black/20 outline-offset-1 hover:outline hover:outline-1 hover:outline-[#1f2937]"
            :class="{ 'outline outline-2 outline-[#1f2937]': borderColor === value }"
            :style="{ backgroundColor: value }"
            :data-color="value"
            data-testid="region-border-color-option"
            :aria-label="'选择边框颜色 ' + name"
            :aria-pressed="borderColor === value"
            :title="name + ' ' + value"
            @click="emit('borderColor', value)"
          />
        </div>
      </div>
      <div class="mt-3 flex items-center justify-between text-[11px]"><label for="region-border-opacity">线条不透明度</label><output for="region-border-opacity" class="text-muted">{{ Math.round(borderOpacity * 100) }}%</output></div>
      <input id="region-border-opacity" data-testid="region-border-opacity" type="range" min="0" max="100" step="1" :value="Math.round(borderOpacity * 100)" class="mt-1.5 w-full accent-[#2563eb]" aria-label="线条不透明度" @input="previewStyle($event, 'borderOpacity')" @change="commitStyle($event, 'borderOpacity')">
    </section>
  </div>
</template>
