<script setup lang="ts">
import type { NotifyDisplayPlacement } from '~/composables/useNotify'

const props = withDefaults(defineProps<{ scopeIds: string[]; placement?: NotifyDisplayPlacement }>(), { placement: 'top' })
const { items, dismiss, pause, resume } = useNotify()
const visibleItems = computed(() => items.value.filter(item => props.scopeIds.includes(item.scopeId) && item.placement === props.placement))
// 悬停暂停会移除活动 timer；宿主卸载时必须按自身消息清理，不能让旧提示在返回页面后永久恢复。
onBeforeUnmount(() => {
  for (const item of visibleItems.value) dismiss(item.id)
})
</script>

<template>
  <div v-if="visibleItems.length" class="notify-host" :class="`notify-host--${placement}`" aria-label="操作结果提示">
    <div
      v-for="item in visibleItems"
      :key="item.id"
      class="notify-toast"
      :class="[item.className, `notify-${item.type}`]"
      :data-testid="item.testid || 'notify-toast'"
      :data-type="item.type"
      :data-scope="item.scopeId"
      :role="item.type === 'error' ? 'alert' : 'status'"
      @pointerenter="pause(item.id)"
      @pointerleave="resume(item.id)"
    >
      <span class="notify-message">{{ item.message }}</span>
      <button type="button" class="notify-close" title="仅关闭这条结果提示，不退出当前操作" aria-label="关闭结果提示" @click="dismiss(item.id)">×</button>
    </div>
  </div>
</template>

<style scoped>
.notify-host {
  display: grid;
  flex: none;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--color-line);
  background: #fff;
}
.notify-host--canvas-center {
  position: absolute;
  z-index: 6;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(760px, calc(100% - 32px));
  max-height: calc(100% - 32px);
  overflow-y: auto;
  padding: 0;
  border-bottom: 0;
  background: transparent;
}
.notify-toast {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--notify-border);
  border-left: 4px solid var(--notify-accent);
  border-radius: 4px !important;
  background: var(--notify-bg);
  color: var(--notify-text);
  font-size: 13px;
  line-height: 1.55;
}
.notify-success {
  --notify-accent: #36845a;
  --notify-border: #cfe7d6;
  --notify-bg: #f0f9f2;
  --notify-text: #24573d;
}
.notify-error {
  --notify-accent: #c83e3e;
  --notify-border: #f1c7c7;
  --notify-bg: #fff1f1;
  --notify-text: #8f2525;
  font-size: 15px;
  font-weight: 600;
}
.notify-warning {
  --notify-accent: #b7791f;
  --notify-border: #eed9ad;
  --notify-bg: #fff8e8;
  --notify-text: #75500f;
}
.notify-info {
  --notify-accent: #397d96;
  --notify-border: #cbdde8;
  --notify-bg: #f0f6fb;
  --notify-text: #2f5c70;
}
.notify-message {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: normal;
}
.notify-close {
  flex: none;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  margin: -2px -4px -2px 0;
  border: 0;
  background: transparent;
  color: currentColor;
  opacity: 0.65;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.notify-close:hover { opacity: 1; }
</style>
