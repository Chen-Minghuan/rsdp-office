<script setup lang="ts">
withDefaults(defineProps<{
  idPrefix: string
  alignRight?: boolean
  minOpacityPercent?: number
  originalLabel?: string
}>(), {
  minOpacityPercent: 0,
  originalLabel: '原始识别轮廓',
})

const open = defineModel<boolean>('open', { required: true })
const showUnderlay = defineModel<boolean>('showUnderlay', { required: true })
const underlayOpacity = defineModel<number>('underlayOpacity', { required: true })
const showOutline = defineModel<boolean>('showOutline', { required: true })
const showOriginal = defineModel<boolean>('showOriginal', { required: true })
const showDimensions = defineModel<boolean | undefined>('showDimensions', { default: undefined })
const button = ref<HTMLButtonElement | null>(null)

function closeOnBlur(event: FocusEvent) {
  const group = event.currentTarget as HTMLElement
  if (open.value && !(event.relatedTarget instanceof Node && group.contains(event.relatedTarget))) {
    open.value = false
  }
}

function closeOnEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  open.value = false
  button.value?.focus()
}
</script>

<template>
  <div class="relative flex-none" @focusout="closeOnBlur" @keydown.esc="closeOnEscape">
    <button ref="button" type="button" class="flex items-center gap-1 rounded-none border border-line px-2 py-1.5 text-[11px] hover:bg-accent-tint"
      :class="{ 'bg-accent-tint text-accent-ink': open }"
      aria-label="图层与对照" :aria-controls="idPrefix + '-controls'" :aria-expanded="open"
      @click="open = !open">
      图层 <AppIcon name="chevronDown" size="3" />
    </button>
    <div v-if="open" :id="idPrefix + '-controls'" :data-testid="idPrefix + '-controls'"
      class="absolute top-full z-30 w-48 border border-line bg-white px-3 pb-1 pt-2.5 shadow-sm"
      :class="alignRight ? 'right-0' : 'left-0'">
      <strong class="block text-xs font-semibold text-ink">图层与对照</strong>
      <label class="layer-toggle my-2!">
        <span>原始图纸</span><input v-model="showUnderlay" :data-testid="idPrefix + '-toggle'" type="checkbox" role="switch" aria-label="显示原始图纸">
      </label>
      <label :for="idPrefix + '-opacity'" class="opacity-label">
        <span>底图透明度</span><span>{{ Math.round(underlayOpacity * 100) }}%</span>
      </label>
      <input :id="idPrefix + '-opacity'" :value="Math.round(underlayOpacity * 100)" :data-testid="idPrefix + '-opacity'"
        type="range" :min="minOpacityPercent" max="100" step="5" class="opacity-slider mb-3! mt-2!"
        @input="underlayOpacity = Number(($event.target as HTMLInputElement).value) / 100">
      <label class="layer-toggle my-2!"><span>设计空间轮廓</span><input v-model="showOutline" type="checkbox" role="switch"></label>
      <label v-if="showDimensions !== undefined" class="layer-toggle my-2!">
        <span>实际尺寸标注</span><input v-model="showDimensions" type="checkbox" role="switch">
      </label>
      <label class="layer-toggle my-2!"><span>{{ originalLabel }}</span><input v-model="showOriginal" type="checkbox" role="switch"></label>
    </div>
  </div>
</template>
