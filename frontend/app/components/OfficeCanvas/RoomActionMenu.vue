<script setup lang="ts">
import SpaceToolbarIcon from './SpaceToolbarIcon.vue'

const props = withDefaults(defineProps<{
  x: number
  y: number
  locked?: boolean
  hasFurniture?: boolean
  hasClipboard?: boolean
  busy?: boolean
}>(), { locked: false, hasFurniture: false, hasClipboard: false, busy: false })

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'action', action: 'enter' | 'edit' | 'copy' | 'paste' | 'lock' | 'placeholder'): void
}>()

const width = 48
const height = 304
const style = computed(() => ({
  left: `${Math.max(8, Math.min(props.x, window.innerWidth - width - 8))}px`,
  top: `${Math.max(8, Math.min(props.y, window.innerHeight - height - 8))}px`,
}))
function choose(action: 'enter' | 'edit' | 'copy' | 'paste' | 'lock' | 'placeholder') {
  if (!props.busy) emit('action', action)
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="room-menu-layer" data-testid="room-action-menu-layer" @pointerdown.self="emit('close')" @contextmenu.prevent>
    <section class="room-action-menu" role="menu" aria-label="房间操作" :style="style" data-testid="room-action-menu" @pointerdown.stop>
      <button type="button" role="menuitem" aria-label="进入房间" title="进入房间" data-testid="room-action-enter" @click="choose('enter')">
        <SpaceToolbarIcon name="enterRoom" :size="20" />
      </button>
      <button type="button" role="menuitem" :aria-disabled="locked" aria-label="编辑轮廓" :title="locked ? '编辑轮廓（已锁定，请先解锁）' : '编辑轮廓'" data-testid="room-action-edit" @click="choose('edit')">
        <SpaceToolbarIcon name="editContour" :size="20" />
      </button>
      <div class="room-menu-separator" />
      <button type="button" role="menuitem" :aria-disabled="!hasFurniture" aria-label="复制家具方案" :title="hasFurniture ? '复制家具方案' : '复制家具方案（当前房间为空）'" data-testid="room-action-copy" @click="choose('copy')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
      </button>
      <button type="button" role="menuitem" :aria-disabled="!hasClipboard || locked" aria-label="粘贴家具方案" :title="locked ? '粘贴家具方案（已锁定，请先解锁）' : hasClipboard ? '粘贴家具方案' : '粘贴家具方案（请先复制房间方案）'" data-testid="room-action-paste" @click="choose('paste')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h6M9 3h6v4H9z" /><path d="M7 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><path d="M8 13h8M8 17h5" /></svg>
      </button>
      <button type="button" role="menuitem" :aria-label="locked ? '解锁房间' : '锁定房间'" :title="locked ? '解锁房间' : '锁定房间'" data-testid="room-action-lock" @click="choose('lock')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path v-if="locked" d="M8 10V7a4 4 0 0 1 7.5-2" /><path v-else d="M8 10V7a4 4 0 0 1 8 0v3" /><circle cx="12" cy="14.5" r="1.4" /><line x1="12" y1="16" x2="12" y2="18" /></svg>
      </button>
      <button type="button" role="menuitem" aria-disabled="true" aria-label="格式刷（暂未开放）" title="格式刷（暂未开放）" class="room-menu-placeholder" @click="choose('placeholder')">
        <SpaceToolbarIcon name="brush" :size="20" />
      </button>
      <div class="room-menu-separator" />
      <button type="button" role="menuitem" aria-disabled="true" aria-label="暂未开放" title="暂未开放" class="room-menu-more" data-testid="room-action-more" @click="choose('placeholder')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></svg>
      </button>
    </section>
  </div>
</template>

<style scoped>
.room-menu-layer { position: fixed; inset: 0; z-index: 90; }
.room-action-menu { position: fixed; width: 48px; max-height: calc(100vh - 16px); overflow-y: auto; padding: 5px; border: 1px solid #d8ddd5; border-radius: 9px; background: #fffefb; box-shadow: 0 10px 28px rgb(31 47 37 / 18%); color: #4c5550; }
.room-action-menu button { display: grid; width: 36px; height: 38px; place-items: center; padding: 0; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.room-action-menu button:hover, .room-action-menu button:focus-visible { outline: none; background: #edf3ed; color: var(--color-accent-ink); }
.room-action-menu button:focus-visible { box-shadow: inset 0 0 0 2px var(--color-accent-line); }
.room-action-menu button[aria-disabled="true"] { color: #adb1ab; }
.room-action-menu button[aria-disabled="true"]:hover { background: #f3f3ef; color: #92978f; }
.room-action-menu button > svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.room-menu-separator { width: 24px; height: 1px; margin: 2px auto; background: #edf0ea; }
.room-action-menu .room-menu-more > svg { fill: currentColor; stroke: none; }
</style>
