<script setup lang="ts">
import type { SpaceToolbarPointerTool, SpaceToolbarPrimary, SpaceToolbarToolState } from '~/types/spaceToolbar'
import CanvasSettingsMenu from './CanvasSettingsMenu.vue'
import CanvasHelpMenu from './CanvasHelpMenu.vue'

/**
 * 空间核对页与房间排版页共用的顶部工具栏。
 * 两个页面的按钮完全一致，只是各自把不可用的按钮置灰；状态由 `tools` 传入。
 */
const props = withDefaults(defineProps<{
  primary: SpaceToolbarPrimary
  tools: Record<string, SpaceToolbarToolState>
  pointerTools: SpaceToolbarPointerTool[]
  zoomPercent: number
  inert?: boolean
  hideHistory?: boolean
  historyBlocked?: boolean
  undoDisabled?: boolean
  redoDisabled?: boolean
  hideSettings?: boolean
  annotationLock?: { locked: boolean; disabled?: boolean }
  batchDeleteCount?: number
  batchDeleteDisabled?: boolean
  clearSpaces?: { disabled?: boolean; hint?: string }
}>(), {})

const emit = defineEmits<{
  primary: []
  undo: []
  redo: []
  batchDelete: []
  zoomIn: []
  zoomOut: []
  zoomPercent: [percent: number]
  fit: []
  fitAll: []
  mirror: [axis: 'x' | 'y']
  annotationLockToggle: []
  clearSpaces: []
}>()

const settingsOpen = defineModel<boolean>('settingsOpen', { default: false })
const showDimensions = defineModel<boolean>('showDimensions', { required: true })
const showOutline = defineModel<boolean>('showOutline', { required: true })
const showUnderlay = defineModel<boolean>('showUnderlay', { required: true })
const underlayOpacity = defineModel<number>('underlayOpacity', { required: true })

const showToolbarLabels = useState<boolean>('space-toolbar-show-labels', () => true)
const exactMarquee = useState<boolean>('space-canvas-exact-marquee', () => false)
const dismissedToolHint = ref<string | null>(null)
const showBatchDelete = computed(() => (props.batchDeleteCount || 0) >= 2)

const defs: Record<string, { label: string; icon: string }> = {
  calibration: { label: '尺寸校准', icon: 'calibrate' },
  sketch: { label: '新建房间', icon: 'newRoom' },
  edit: { label: '编辑轮廓', icon: 'editContour' },
  merge: { label: '合并空间', icon: 'mergeSpace' },
  split: { label: '拆分空间', icon: 'splitSpace' },
  subtract: { label: '剔除区域', icon: 'subtractSpace' },
  regions: { label: '泡泡标注', icon: 'bubbleMark' },
  constraints: { label: '建筑标注', icon: 'archMark' },
  facilities: { label: '设施标注', icon: 'facilityMark' },
  channels: { label: '通道标注', icon: 'channelMark' },
  rotate: { label: '旋转', icon: 'rotate90' },
  brush: { label: '笔刷', icon: 'brush' },
}
const groups = [
  ['calibration'],
  ['sketch', 'edit', 'merge', 'split', 'subtract'],
  ['regions', 'constraints', 'facilities', 'channels'],
  ['mirror', 'rotate', 'brush'],
]
// 镜像/旋转/笔刷始终占位（未提供状态时置灰）；其余工具未提供状态则不显示。
const alwaysShown = new Set(['mirror', 'rotate', 'brush'])
const visibleGroups = computed(() => groups
  .map(keys => keys.filter(key => !props.tools[key]?.hidden && (alwaysShown.has(key) || props.tools[key])))
  .filter(keys => keys.length))

function state(key: string): SpaceToolbarToolState {
  return props.tools[key] ?? { disabled: true, hint: key === 'brush' ? '功能开发中' : '' }
}
</script>

<template>
  <div class="review-toolbar" :class="{ 'hide-labels': !showToolbarLabels }">
    <button
      type="button"
      class="review-enter-room"
      :data-testid="primary.testId"
      :disabled="primary.disabled"
      :aria-disabled="primary.ariaDisabled ?? primary.disabled"
      :aria-label="primary.label"
      :title="primary.title || (!showToolbarLabels ? primary.label : undefined)"
      @click="emit('primary')"
    >
      <span class="review-tool-label" :aria-hidden="!showToolbarLabels || undefined">{{ primary.label }}</span>
      <OfficeCanvasSpaceToolbarIcon :name="primary.icon" :size="22" />
    </button><i></i>
    <div class="review-tools" :inert="inert">
      <template v-for="(keys, index) in visibleGroups" :key="keys[0]">
        <i v-if="index > 0"></i>
        <template v-for="key in keys" :key="key">
          <div v-if="key === 'mirror'" class="review-tool review-tool-mirror" :class="{ 'is-disabled': state('mirror').disabled }" :title="state('mirror').hint || (!showToolbarLabels ? '镜像' : undefined)">
            <span class="review-tool-label" :aria-hidden="!showToolbarLabels || undefined">镜像</span>
            <div class="review-mirror-icons">
              <button type="button" data-testid="mirror-selection" :disabled="state('mirror').disabled" aria-label="水平镜像" @click="emit('mirror', 'x')"><OfficeCanvasSpaceToolbarIcon name="mirrorH" :size="20" /></button>
              <button type="button" data-testid="mirror-y-selection" :disabled="state('mirror').disabled" aria-label="垂直镜像" @click="emit('mirror', 'y')"><OfficeCanvasSpaceToolbarIcon name="mirrorV" :size="20" /></button>
            </div>
          </div>
          <div v-else class="review-tool" @mouseenter="dismissedToolHint = null">
            <button type="button" :class="{ active: state(key).active }" :disabled="state(key).disabled" :data-testid="state(key).testId"
              :aria-label="defs[key]!.label" :title="!showToolbarLabels && !state(key).hint ? defs[key]!.label : undefined"
              :aria-expanded="state(key).expanded" :aria-describedby="state(key).hint ? 'review-' + key + '-shortcut' : undefined"
              @focus="dismissedToolHint = null" @keydown.esc="dismissedToolHint = key" @click="state(key).activate?.()">
              <span class="review-tool-label" :aria-hidden="!showToolbarLabels || undefined">{{ defs[key]!.label }}</span>
              <OfficeCanvasSpaceToolbarIcon :name="defs[key]!.icon" :size="22" />
            </button>
            <slot :name="'popover-' + key" />
            <span v-if="state(key).hint && !state(key).expanded" v-show="dismissedToolHint !== key" :id="'review-' + key + '-shortcut'" class="review-tool-shortcut" role="tooltip">{{ state(key).hint }}</span>
          </div>
        </template>
        <div v-if="annotationLock && keys.includes('channels')" class="review-tool" @mouseenter="dismissedToolHint = null">
          <button type="button" class="review-annotation-lock" :class="{ active: annotationLock.locked }" :disabled="annotationLock.disabled" :aria-pressed="annotationLock.locked" :aria-label="annotationLock.locked ? '开锁标注' : '锁定标注'" :title="annotationLock.locked ? '已锁定标注，仅可操作家具；点击开锁' : '锁定标注，只操作家具有关的内容'" data-testid="annotation-lock-toggle" @click="emit('annotationLockToggle')">
            <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="5" y="10" width="14" height="10" rx="2" />
              <path v-if="annotationLock.locked" d="M8 10V7a4 4 0 0 1 8 0v3" />
              <path v-else d="M8 10V7a4 4 0 0 1 7.5-2" />
            </svg>
          </button>
        </div>
      </template>
    </div>
    <div class="review-zoom">
      <div v-if="!hideHistory" class="review-history" :inert="historyBlocked">
        <button v-if="showBatchDelete" type="button" class="review-history-delete" data-testid="toolbar-batch-delete-spaces"
          :disabled="batchDeleteDisabled" :aria-label="`批量删除选中的 ${batchDeleteCount} 个空间`"
          :title="`删除框选的 ${batchDeleteCount} 个空间，可一次撤销恢复`" @click="emit('batchDelete')">
          <AppIcon name="trash" size="5" /><span>批量删除 ({{ batchDeleteCount }})</span>
        </button>
        <button type="button" :disabled="undoDisabled" aria-label="撤销" title="Ctrl+Z 撤销" @click="emit('undo')"><AppIcon name="undo" size="5" /></button>
        <button type="button" :disabled="redoDisabled" aria-label="恢复" title="Ctrl+Y 恢复" @click="emit('redo')"><AppIcon name="redo" size="5" /></button>
      </div>
      <i></i>
      <div class="review-tools" :inert="inert">
        <div v-for="item in pointerTools" :key="item.key" class="review-tool" @mouseenter="dismissedToolHint = null">
          <button type="button" :class="{ active: item.active }" :data-testid="item.testId" :aria-pressed="item.pressed" :aria-label="item.label" :aria-describedby="item.hint ? 'review-' + item.key + '-shortcut' : undefined"
            @focus="dismissedToolHint = null" @keydown.esc="dismissedToolHint = item.key" @click="item.activate()">
            <AppIcon :name="item.icon" size="5" :title="item.label" />
          </button>
          <span v-if="item.hint" v-show="dismissedToolHint !== item.key" :id="'review-' + item.key + '-shortcut'" class="review-tool-shortcut" role="tooltip">{{ item.hint }}</span>
        </div>
      </div>
      <slot name="extras" />
      <div class="review-zoom-controls">
        <i></i>
        <OfficeCanvasZoomControl :percent="zoomPercent" show-fit-all @zoom-out="emit('zoomOut')" @zoom-in="emit('zoomIn')"
          @update:percent="emit('zoomPercent', $event)" @fit="emit('fit')" @fit-all="emit('fitAll')" />
      </div>
      <CanvasSettingsMenu v-if="!hideSettings" v-model:open="settingsOpen" id-prefix="review-underlay" class="ml-1.5" :min-opacity-percent="10"
        v-model:show-underlay="showUnderlay" v-model:underlay-opacity="underlayOpacity" v-model:show-outline="showOutline" v-model:show-dimensions="showDimensions" v-model:show-toolbar-labels="showToolbarLabels" v-model:exact-marquee="exactMarquee" />
      <CanvasHelpMenu class="ml-1.5" />
      <template v-if="clearSpaces">
        <i></i>
        <button type="button" class="review-clear-spaces" data-testid="toolbar-clear-all-spaces"
          :disabled="clearSpaces.disabled" :inert="inert || undefined" aria-label="一键清除空间"
          :title="clearSpaces.hint || (!showToolbarLabels ? '一键清除空间' : '清除当前楼层全部空间及其内容和关联购物车选品')"
          @click="emit('clearSpaces')">
          <AppIcon name="trash" size="5" /><span class="review-tool-label">一键清除空间</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style src="~/assets/css/space-review.css"></style>
