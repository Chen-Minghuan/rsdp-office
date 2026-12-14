<script setup lang="ts">
const props = withDefaults(defineProps<{
  regionId: string
  shape: 'rect' | 'ellipse'
  color: string
  above?: boolean
}>(), { above: false })

const emit = defineEmits<{
  addFurniture: []
  toggle: []
  color: [value: string]
  delete: []
}>()
const paletteOpen = defineModel<boolean>('paletteOpen', { required: true })
const colorButton = ref<HTMLButtonElement | null>(null)

const colors = [
  ['#589153', '布置绿'], ['#1F2937', '深灰'], ['#6B7280', '灰色'], ['#9CA3AF', '浅灰'], ['#FFFFFF', '白色'],
  ['#7F1D1D', '深红'], ['#DC2626', '红色'], ['#F97316', '橙色'], ['#FACC15', '黄色'], ['#FDE68A', '浅黄'],
  ['#166534', '深绿'], ['#22C55E', '绿色'], ['#84CC16', '黄绿'], ['#14B8A6', '青色'], ['#06B6D4', '亮青'],
  ['#2563EB', '蓝色'], ['#1E3A8A', '深蓝'], ['#7C3AED', '紫色'], ['#D946EF', '品红'], ['#F9A8D4', '粉色'],
] as const

watch(() => props.regionId, () => { paletteOpen.value = false })

function closeOnBlur(event: FocusEvent) {
  const group = event.currentTarget as HTMLElement
  if (paletteOpen.value && !(event.relatedTarget instanceof Node && group.contains(event.relatedTarget))) paletteOpen.value = false
}

function closeOnEscape(event: KeyboardEvent) {
  if (!paletteOpen.value) return
  event.stopPropagation()
  paletteOpen.value = false
  colorButton.value?.focus()
}
</script>

<template>
  <div
    class="absolute z-30 h-9 w-[148px]"
    data-testid="region-toolbar"
    role="toolbar"
    aria-label="泡泡图快捷操作"
    @pointerdown.stop
    @focusout="closeOnBlur"
    @keydown.esc="closeOnEscape"
  >
    <div class="flex h-9 items-center gap-1 border border-line bg-white/95 p-1 text-[#5b5751]">
      <button
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        data-testid="region-add-furniture"
        aria-label="添加家具"
        title="添加家具"
        @click="emit('addFurniture')"
      >
        <AppIcon name="plus" size="4" />
      </button>
      <button
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        data-testid="region-toggle-shape"
        :aria-label="shape === 'rect' ? '切换为椭圆形' : '切换为矩形'"
        :title="shape === 'rect' ? '切换为椭圆形' : '切换为矩形'"
        @click="emit('toggle')"
      >
        <svg viewBox="0 0 20 20" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <ellipse v-if="shape === 'rect'" cx="10" cy="10" rx="7" ry="5" />
          <rect v-else x="3" y="5" width="14" height="10" />
        </svg>
      </button>
      <button
        ref="colorButton"
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center hover:bg-accent-tint"
        :class="{ 'bg-accent-tint': paletteOpen }"
        data-testid="region-color-trigger"
        aria-label="修改泡泡图颜色"
        title="修改泡泡图颜色"
        aria-controls="region-color-palette"
        :aria-expanded="paletteOpen"
        @click="paletteOpen = !paletteOpen"
      >
        <span class="block h-4 w-4 border border-black/20" :style="{ backgroundColor: color }" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="flex h-7 w-7 flex-none items-center justify-center text-[#6b625b] hover:bg-red-50 hover:text-red-600"
        data-testid="region-toolbar-delete"
        aria-label="删除泡泡图"
        title="删除泡泡图"
        @click="emit('delete')"
      >
        <AppIcon name="close" size="4" />
      </button>
    </div>

    <div
      v-if="paletteOpen"
      id="region-color-palette"
      data-testid="region-color-palette"
      class="absolute left-[-92px] flex w-[300px] items-center gap-2 border border-line bg-white p-2"
      :class="above ? 'bottom-full mb-1' : 'top-full mt-1'"
    >
      <div
        class="h-14 w-14 flex-none border border-black/25"
        data-testid="region-current-color"
        :style="{ backgroundColor: color }"
        :title="'当前颜色 ' + color"
        aria-label="当前泡泡图颜色"
      />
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
          :aria-label="'选择颜色 ' + name"
          :aria-pressed="color === value"
          :title="name + ' ' + value"
          @click="emit('color', value)"
        />
      </div>
    </div>
  </div>
</template>
