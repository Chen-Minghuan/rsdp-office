<script setup lang="ts">
import { notifyPlacement } from '../utils/notifyPosition'

const { items, reviewRect, dismiss, pause, resume } = useNotify()

const viewport = ref({ width: 1280, height: 800 })
/** 挂载后实测 toast 宽度，用于把锚点居中到真实宽度而非最大预留宽度 */
const measured = reactive<Record<string, number>>({})
function measure(el: HTMLElement | null, id: string) {
  if (el && el.offsetWidth) measured[id] = el.offsetWidth
}
function syncViewport() {
  viewport.value = { width: window.innerWidth, height: window.innerHeight }
}
onMounted(() => {
  syncViewport()
  window.addEventListener('resize', syncViewport)
})
onBeforeUnmount(() => window.removeEventListener('resize', syncViewport))

function placementFor(item: (typeof items.value)[number]) {
  return notifyPlacement(item.anchor, reviewRect.value, viewport.value.width, viewport.value.height, measured[item.id])
}
</script>

<template>
  <Teleport to="body">
    <div class="notify-host">
      <TransitionGroup name="notify">
        <div
          v-for="item in items"
          :key="item.id"
          :ref="el => measure(el as HTMLElement | null, item.id)"
          class="notify-toast"
          :class="[item.className, `notify-${item.type}`]"
          :data-testid="item.testid || 'notify-toast'"
          :data-type="item.type"
          :data-scope="item.scopeId"
          :role="item.type === 'error' ? 'alert' : 'status'"
          :style="(() => { const p = placementFor(item); return { left: p.left + 'px', top: p.top + 'px', '--arrow-offset': p.arrowOffset + 'px' } })()"
          @pointerenter="pause(item.id)"
          @pointerleave="resume(item.id)"
        >
          <span class="notify-message">{{ item.message }}</span>
          <button type="button" class="notify-close" aria-label="关闭提示" @click="dismiss(item.id)">×</button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.notify-host {
  position: fixed;
  inset: 0;
  z-index: 96;
  pointer-events: none;
}
.notify-toast {
  position: fixed;
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 320px;
  padding: 10px 12px 10px 16px;
  background: var(--color-ink);
  color: #fff;
  font-size: 12px;
  line-height: 1.5;
  /* main.css 全局重置了 border-radius/box-shadow，此处必须 !important 才能生效 */
  border-radius: 7px !important;
  box-shadow: 0 6px 24px rgb(0 0 0 / 18%) !important;
}
.notify-toast::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  background: var(--notify-accent, var(--color-blue));
  border-radius: 7px 0 0 7px !important;
}
.notify-success { --notify-accent: var(--color-green); }
.notify-error { --notify-accent: #dc2626; }
.notify-warning { --notify-accent: var(--color-yellow-soft); }
.notify-info { --notify-accent: var(--color-blue); }
.notify-message {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.notify-close {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  background: transparent;
  border: 0;
  color: rgb(255 255 255 / 70%);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.notify-close:hover { color: #fff; }
.notify-enter-active,
.notify-leave-active {
  transition: opacity 150ms ease, transform 150ms ease;
}
.notify-enter-from,
.notify-leave-to {
  opacity: 0;
  transform: translateY(4px);
}
</style>
