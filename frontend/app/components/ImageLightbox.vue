<script setup lang="ts">
const props = defineProps<{ src: string; alt?: string }>()
const emit = defineEmits<{ close: [] }>()
const closeButton = ref<HTMLButtonElement | null>(null)
let returnFocus: HTMLElement | null = null

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab') {
    // 弹层只有关闭按钮可聚焦，Tab 不应把焦点移到背后的页面。
    event.preventDefault()
    closeButton.value?.focus()
    return
  }
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopImmediatePropagation()
  emit('close')
}

onMounted(() => {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  window.addEventListener('keydown', onKeydown)
  nextTick(() => closeButton.value?.focus())
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
})
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 sm:p-8" role="dialog"
      aria-modal="true" :aria-label="`${props.alt || '图片'}放大预览`" @click.self="emit('close')">
      <button ref="closeButton" type="button" aria-label="关闭图片预览"
        class="absolute right-3 top-3 z-10 rounded-full bg-black/60 p-2 text-white hover:bg-black/80"
        @click="emit('close')"><AppIcon name="close" size="5" /></button>
      <img :src="src" :alt="alt || ''"
        class="block max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] object-contain sm:max-h-[calc(100dvh-4rem)] sm:max-w-[calc(100vw-4rem)]">
    </div>
  </Teleport>
</template>
