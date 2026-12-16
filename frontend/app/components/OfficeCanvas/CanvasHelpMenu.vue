<script setup lang="ts">
// 前端占位：各入口的真实功能后续开发，当前仅展示菜单并在点击后收起。
const open = ref(false)
const button = ref<HTMLButtonElement | null>(null)
const items = [
  { key: 'shortcuts', label: '快捷键' },
  { key: 'help-center', label: '帮助中心' },
  { key: 'tutorial', label: '新手教程' },
  { key: 'feedback', label: '提交反馈' },
]
const emit = defineEmits<{ select: [key: string] }>()

function closeOnBlur(event: FocusEvent) {
  const group = event.currentTarget as HTMLElement
  if (open.value && !(event.relatedTarget instanceof Node && group.contains(event.relatedTarget))) open.value = false
}
function closeOnEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  open.value = false
  button.value?.focus()
}
function pick(key: string) {
  open.value = false
  emit('select', key)
}
</script>

<template>
  <div class="canvas-help" @focusout="closeOnBlur" @keydown.esc="closeOnEscape">
    <button ref="button" type="button" class="canvas-help-trigger" :class="{ open }" aria-label="帮助" title="帮助"
      :aria-expanded="open" data-testid="canvas-help-button" @click="open = !open">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M9.2 9.2a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1-1.4 2" /><path d="M12 17.2h.01" /></svg>
    </button>
    <div v-if="open" class="canvas-help-panel" data-testid="canvas-help-menu">
      <button v-for="item in items" :key="item.key" type="button" class="item" :data-testid="'help-' + item.key" @click="pick(item.key)">
        <svg v-if="item.key === 'shortcuts'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></svg>
        <svg v-else-if="item.key === 'help-center'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.3 9.3a2.8 2.8 0 1 1 4 2.5c-.8.4-1.3.9-1.3 1.9M12 17h.01" /></svg>
        <svg v-else-if="item.key === 'tutorial'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M10 8.5L15.5 12L10 15.5Z" fill="currentColor" /></svg>
        <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M8 9h5M8 13h3" /><path d="M18.5 3.5l2 2L14 12l-3 1 1-3Z" /></svg>
        <span>{{ item.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.canvas-help { position: relative; flex: none; }
.canvas-help-trigger { display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: transparent; color: #1a1a1a; }
.canvas-help-trigger:hover, .canvas-help-trigger.open { background: var(--color-accent-tint); }
.canvas-help-panel { position: absolute; top: calc(100% + 6px); right: 0; z-index: 40; width: 200px; padding: 6px 0; border: 1px solid var(--color-line); background: #f5f6f8; box-shadow: 0 4px 14px rgb(0 0 0 / 8%); }
.item { display: flex; align-items: center; gap: 12px; width: 100%; height: 44px; padding: 0 18px; border: 0; background: transparent; color: #1a1a1a; font-size: 15px; text-align: left; }
.item:hover { background: var(--color-accent-tint); }
</style>
