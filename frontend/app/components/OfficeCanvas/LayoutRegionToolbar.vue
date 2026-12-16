<script setup lang="ts">
type RegionShape = 'rect' | 'roundedRect' | 'circle' | 'polygon' | 'ellipse'
type StandardShape = 'rect' | 'roundedRect' | 'circle'
type Panel = 'shape' | 'fill' | 'border' | null

const props = withDefaults(defineProps<{
  regionId: string
  shape: RegionShape
  color: string
  borderColor: string
  borderStyle: 'solid' | 'dashed'
  canChangeShape?: boolean
  above?: boolean
}>(), { canChangeShape: true, above: false })

const emit = defineEmits<{
  addFurniture: []
  shape: [value: StandardShape]
  drawPolygon: []
  color: [value: string]
  borderColor: [value: string]
  borderStyle: [value: 'solid' | 'dashed']
}>()
const panel = defineModel<Panel>('panel', { required: true })
const shapeButton = ref<HTMLButtonElement | null>(null)
const colorButton = ref<HTMLButtonElement | null>(null)
const borderButton = ref<HTMLButtonElement | null>(null)

const colors = [
  ['#589153', '布置绿'], ['#1F2937', '深灰'], ['#6B7280', '灰色'], ['#9CA3AF', '浅灰'], ['#FFFFFF', '白色'],
  ['#7F1D1D', '深红'], ['#DC2626', '红色'], ['#F97316', '橙色'], ['#FACC15', '黄色'], ['#FDE68A', '浅黄'],
  ['#166534', '深绿'], ['#22C55E', '绿色'], ['#84CC16', '黄绿'], ['#14B8A6', '青色'], ['#06B6D4', '亮青'],
  ['#2563EB', '蓝色'], ['#1E3A8A', '深蓝'], ['#7C3AED', '紫色'], ['#D946EF', '品红'], ['#F9A8D4', '粉色'],
] as const
const shapes: Array<{ key: StandardShape | 'polygon'; label: string }> = [
  { key: 'rect', label: '矩形' }, { key: 'roundedRect', label: '圆角矩形' },
  { key: 'circle', label: '圆形' }, { key: 'polygon', label: '多边形逐点绘制' },
]

watch(() => props.regionId, () => { panel.value = null })
function toggle(next: Exclude<Panel, null>) {
  panel.value = panel.value === next ? null : next
}
function chooseShape(shape: StandardShape | 'polygon') {
  if (shape === 'polygon') emit('drawPolygon')
  else emit('shape', shape)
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
      <button type="button" class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint" data-testid="region-add-furniture" aria-label="添加家具" title="添加家具" @click="emit('addFurniture')">
        <AppIcon name="plus" size="4" />
      </button>
      <button
        v-if="canChangeShape"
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
          <path v-else d="M3 15 7 5l6 2 4 8Z" />
        </svg>
      </button>
      <button
        ref="colorButton"
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        :class="{ 'bg-accent-tint': panel === 'fill' }"
        data-testid="region-color-trigger"
        aria-label="修改泡泡图填充颜色"
        title="填充颜色"
        aria-controls="region-color-palette"
        :aria-expanded="panel === 'fill'"
        @click="toggle('fill')"
      >
        <span class="block h-4 w-4 border border-black/20" :style="{ backgroundColor: color }" aria-hidden="true" />
      </button>
      <button
        ref="borderButton"
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        :class="{ 'bg-accent-tint': panel === 'border' }"
        data-testid="region-border-trigger"
        aria-label="修改泡泡图边框"
        title="边框颜色与线型"
        aria-controls="region-border-panel"
        :aria-expanded="panel === 'border'"
        @click="toggle('border')"
      >
        <svg viewBox="0 0 20 20" class="h-4 w-4" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="14" height="10" :stroke="borderColor" stroke-width="2" :stroke-dasharray="borderStyle === 'dashed' ? '3 2' : undefined" />
        </svg>
      </button>
    </div>

    <div v-if="panel === 'shape'" id="region-shape-panel" data-testid="region-shape-panel" class="absolute left-0 flex w-[220px] flex-col border border-line bg-white p-1" :class="above ? 'bottom-full mb-1' : 'top-full mt-1'">
      <button
        v-for="item in shapes"
        :key="item.key"
        type="button"
        class="flex items-center gap-2 px-2 py-2 text-left text-[11px] hover:bg-accent-tint"
        :class="{ 'bg-accent-tint text-accent-ink': item.key === shape }"
        :data-testid="'region-shape-' + item.key"
        :aria-pressed="item.key === shape"
        @click="chooseShape(item.key)"
      >
        <svg viewBox="0 0 20 20" class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect v-if="item.key === 'rect'" x="3" y="5" width="14" height="10" />
          <rect v-else-if="item.key === 'roundedRect'" x="3" y="5" width="14" height="10" rx="3" />
          <circle v-else-if="item.key === 'circle'" cx="10" cy="10" r="6" />
          <path v-else d="M3 15 7 5l6 2 4 8Z" />
        </svg>
        <span>{{ item.label }}</span>
      </button>
    </div>

    <div
      v-if="panel === 'fill'"
      id="region-color-palette"
      data-testid="region-color-palette"
      class="absolute left-[-92px] flex w-[300px] items-center gap-2 border border-line bg-white p-2"
      :class="above ? 'bottom-full mb-1' : 'top-full mt-1'"
    >
      <div class="h-14 w-14 flex-none border border-black/25" data-testid="region-current-color" :style="{ backgroundColor: color }" :title="'当前填充色 ' + color" aria-label="当前泡泡图填充颜色" />
      <div class="grid flex-1 grid-cols-10 gap-1">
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

    <div v-if="panel === 'border'" id="region-border-panel" data-testid="region-border-panel" class="absolute left-[-92px] w-[300px] border border-line bg-white p-2" :class="above ? 'bottom-full mb-1' : 'top-full mt-1'">
      <div class="mb-2 flex items-center gap-2 text-[11px]">
        <span class="text-muted">线型</span>
        <button type="button" class="flex flex-1 items-center justify-center border px-2 py-1" :class="borderStyle === 'solid' ? 'border-accent bg-accent-tint' : 'border-line'" data-testid="region-border-style-solid" :aria-pressed="borderStyle === 'solid'" @click="emit('borderStyle', 'solid')"><span class="mr-2 inline-block h-0 w-8 border-t" :style="{ borderColor }" />实线</button>
        <button type="button" class="flex flex-1 items-center justify-center border px-2 py-1" :class="borderStyle === 'dashed' ? 'border-accent bg-accent-tint' : 'border-line'" data-testid="region-border-style-dashed" :aria-pressed="borderStyle === 'dashed'" @click="emit('borderStyle', 'dashed')"><span class="mr-2 inline-block h-0 w-8 border-t border-dashed" :style="{ borderColor }" />虚线</button>
      </div>
      <div class="flex items-center gap-2">
        <div class="h-10 w-10 flex-none border border-black/25" :style="{ borderColor, backgroundColor: borderColor }" :title="'当前边框色 ' + borderColor" aria-label="当前泡泡图边框颜色" />
        <div class="grid flex-1 grid-cols-10 gap-1">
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
    </div>
  </div>
</template>
