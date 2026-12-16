<script setup lang="ts">
import type { SpatialFacilityKind } from '~/types/spatial'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import type { SpaceToolbarPointerTool, SpaceToolbarToolState } from '~/types/spaceToolbar'
import type { AnnotationPopoverKind } from './SpaceAnnotationPopovers.vue'

const store = useOfficeStore()
const workspace = useWorkspaceStore()
const props = defineProps<{ viewRotation?: number; previewInFooter?: boolean; zoomPercent?: number; temporaryPanning?: boolean; canvasHeight?: number; objectDragging?: boolean; hasDrawingUnderlay: boolean; readOnly?: boolean; canMirror?: boolean; canRotate?: boolean }>()
const showDimensions = defineModel<boolean>('showDimensions', { default: true })
const measureLinkActive = defineModel<boolean>('measureLinkActive', { default: false })
const snapEnabled = defineModel<boolean>('snapEnabled', { default: true })
const tool = defineModel<string>('tool', { default: 'select' })
const mode = defineModel<'overview' | 'design'>('mode', { default: 'overview' })
const showUnderlay = defineModel<boolean>('showUnderlay', { required: true })
const underlayOpacity = defineModel<number>('underlayOpacity', { required: true })
const showOutline = defineModel<boolean>('showOutline', { required: true })
const showOriginal = defineModel<boolean>('showOriginal', { required: true })

const overviewTools = [
  { key: 'select', icon: 'pencil', label: '选择' },
  { key: 'pan', icon: 'hand', label: '拖动' },
  { key: 'zone', icon: 'zone', label: '区域' },
  { key: 'arrow', icon: 'arrow', label: '箭头' },
  { key: 'reference', icon: 'reference', label: '参考图' },
]

const designToolKeys: string[] = []
const annotationKeys = ['regions', 'constraints', 'facilities', 'channels'] as const
const annotationTestIds: Record<string, string> = { regions: 'toolbar-regions', constraints: 'toolbar-constraints', facilities: 'toolbar-facilities', channels: 'toolbar-channels' }

const tools = computed(() => mode.value !== 'design' ? overviewTools : designToolKeys.map(key => ({ key })))
const emit = defineEmits<{
  undo: []
  redo: []
  zoomIn: []
  zoomOut: []
  zoomPercent: [percent: number]
  fit: []
  fitAll: []
  render: []
  whiteModel: []
  rotate: [degrees: number]
  exitRoom: []
  mirror: [axis: 'x' | 'y']
  rotateFurniture: []
}>()
const rootElement = ref<HTMLElement | null>(null)
/** 拖动对象期间历史快照与拖动中的引用不一致；按钮与 Ctrl+Z/Ctrl+Y 共用此禁用条件。 */
const historyBlocked = computed(() => store.canvasCartBusy || !!props.objectDragging || !!props.readOnly)

/** 撤销/恢复快捷键：与工具栏按钮同条件；对应历史为空（按钮禁用）时不响应。 */
function onHistoryShortcut(event: KeyboardEvent) {
  if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  const key = event.key.toLowerCase()
  if (key !== 'z' && key !== 'y') return
  if (event.defaultPrevented) return
  const target = event.target instanceof HTMLElement ? event.target : null
  if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="spinbutton"]')) return
  // 弹层打开时不操作底层画布；3D 白模弹层无 aria-modal，单独守卫。
  if (document.querySelector('[aria-modal="true"], dialog:modal, [data-testid="white-model-preview"]')) return
  // 方案保存等忙碌态用 inert 禁用工具栏按钮，窗口级快捷键也要同样停用。
  if (rootElement.value?.closest('[inert]')) return
  // 拖动中不响应撤销/恢复，与按钮禁用保持一致；不拦截事件本身。
  if (historyBlocked.value) return
  if (key === 'z') {
    if (!store.undoStack.length) return
    event.preventDefault()
    emit('undo')
  } else {
    if (!store.redoStack.length) return
    event.preventDefault()
    emit('redo')
  }
}
/** 点击工具栏外（画布等）时关闭的弹层；参考图弹层有自己的交互，不在此列。 */
const canvasDismissedPopovers = new Set<ToolbarPopover>(['constraints', 'regions', 'facilities', 'channels'])
/** 画布对 pointerdown 有 stopPropagation，需用 capture 阶段才能收到；工具栏内部的点击不关闭。 */
function closePopoverOnOutsidePointerDown(event: PointerEvent) {
  if (!openPopover.value || !canvasDismissedPopovers.has(openPopover.value)) return
  if (event.target instanceof Node && rootElement.value?.contains(event.target)) return
  openPopover.value = null
}
onMounted(() => {
  window.addEventListener('keydown', onHistoryShortcut)
  document.addEventListener('pointerdown', closePopoverOnOutsidePointerDown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onHistoryShortcut)
  document.removeEventListener('pointerdown', closePopoverOnOutsidePointerDown, true)
})

/** 临时平移（中键/空格）期间高亮“拖动”，并抑制原工具高亮，与空间核对页一致。 */
function toolActive(key: string) {
  if (key === 'pan') return tool.value === 'pan' || !!props.temporaryPanning
  return tool.value === key && !props.temporaryPanning
}
watch(tools, () => {
  // Reset tool if not available in current mode
  if (!tools.value.some(t => t.key === tool.value)) {
    tool.value = 'select'
  }
})
type ToolbarPopover = 'floorReferences' | 'constraints' | 'regions' | 'facilities' | 'channels' | 'layers'
const openPopover = ref<ToolbarPopover | null>(null)
const layersOpen = computed({
  get: () => openPopover.value === 'layers',
  set: (open: boolean) => {
    if (open) openPopover.value = 'layers'
    else if (openPopover.value === 'layers') openPopover.value = null
  },
})
const selectionHelpDismissed = ref(false)
/** 楼层参考图列表：数据来自项目总览页上传的楼层参考图，随工作区缓存联动。 */
const floorReferenceImages = computed(() => workspace.currentFloor?.referenceImages ?? [])
const floorReferenceMaxHeight = computed(() => {
  const height = props.canvasHeight || 0
  return Number.isFinite(height) && height > 0 ? `${Math.floor(height)}px` : undefined
})
/** 弹出层互斥：同一时间只展开一个工具面板。 */
function togglePopover(which: ToolbarPopover) {
  openPopover.value = openPopover.value === which ? null : which
}
watch(() => props.hasDrawingUnderlay, available => {
  if (!available && openPopover.value === 'layers') openPopover.value = null
})
function startConstraint(kind: 'COLUMN' | 'DOOR_CLEARANCE' | 'WINDOW' | 'NO_PLACEMENT') {
  if (props.readOnly) return
  tool.value = 'constraints-' + kind
  openPopover.value = null
}
const measureHintVisible = ref(false)
let measureHintTimer: ReturnType<typeof setTimeout> | undefined
function showMeasureHint() {
  measureHintVisible.value = true
  if (measureHintTimer) clearTimeout(measureHintTimer)
  measureHintTimer = setTimeout(() => {
    measureHintVisible.value = false
    measureHintTimer = undefined
  }, 3000)
}
function toggleMeasureLink() {
  measureLinkActive.value = !measureLinkActive.value
  if (measureLinkActive.value) { showUnderlay.value = true; tool.value = 'select' }
  showMeasureHint()
}
onBeforeUnmount(() => {
  if (measureHintTimer) clearTimeout(measureHintTimer)
})
/** GEOM-016 布置区绘制入口：矩形/椭圆拖绘或逐点多边形，绘制提交走 store.saveZoneLayoutRegion。 */
function startRegionTool(shape: 'rect' | 'ellipse' | 'poly') {
  if (props.readOnly) return
  tool.value = 'region-' + shape
  openPopover.value = null
}
/** GEOM-018 设施标注入口：点型单击、线型逐点、占用型拖绘矩形。 */
function startFacilityTool(kind: SpatialFacilityKind) {
  if (props.readOnly) return
  tool.value = 'facility-' + kind
  openPopover.value = null
}
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
watch(() => store.designZoneId, () => { openPopover.value = null })
watch(() => store.channelPlacement, draft => {
  if (!draft) return
  openPopover.value = null
})

/** 房间排版页的按钮状态：与空间核对页共用同一个工具栏，仅按页面能力置灰。 */
const designToolStates = computed<Record<string, SpaceToolbarToolState>>(() => {
  const exitHint = '退出房间后可用'
  const states: Record<string, SpaceToolbarToolState> = {
    calibration: { disabled: true, hint: exitHint },
    sketch: { disabled: true, hint: exitHint },
    edit: { disabled: true, hint: exitHint },
    merge: { disabled: true, hint: exitHint },
    split: { disabled: true, hint: exitHint },
    subtract: { disabled: true, hint: exitHint },
    brush: { disabled: true, hint: '功能开发中' },
  }
  if (props.readOnly) {
    states.mirror = { hidden: true }
    states.rotate = { hidden: true }
    return states
  }
  for (const key of annotationKeys) {
    states[key] = { active: openPopover.value === key, expanded: openPopover.value === key, testId: annotationTestIds[key], activate: () => togglePopover(key) }
  }
  states.mirror = { disabled: !props.canMirror, hint: props.canMirror ? '' : '请先选中家具' }
  states.rotate = { disabled: !props.canRotate, hint: props.canRotate ? '旋转 90°（空格）' : '请先选中家具', testId: 'rotate-selection', activate: () => emit('rotateFurniture') }
  return states
})
const designPointerTools = computed<SpaceToolbarPointerTool[]>(() => [
  { key: 'select', icon: 'cursor', label: '选择', active: toolActive('select'), hint: '单击选择家具，按住 Shift、Ctrl 或 ⌘ 可多选。在空白处拖出选框，拖动任一已选家具可一起移动。', activate: () => { tool.value = 'select' } },
  { key: 'pan', icon: 'hand', label: '拖动', active: toolActive('pan'), hint: '先点击画布，再按住空格用左键拖动，也可用中键拖动', activate: () => { tool.value = 'pan' } },
])
</script>

<template>
  <div ref="rootElement" :class="mode === 'design' ? 'relative flex-none bg-white' : 'relative flex min-h-14 flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-white px-3.5 py-2'">
    <OfficeCanvasSpaceToolbar
      v-if="mode === 'design'"
      v-model:settings-open="layersOpen" v-model:show-dimensions="showDimensions" v-model:show-outline="showOutline"
      v-model:show-underlay="showUnderlay" v-model:underlay-opacity="underlayOpacity"
      :primary="{ label: '退出房间', icon: 'exitRoom', testId: 'exit-room', title: '退出房间，返回全层空间视图' }"
      :tools="designToolStates" :pointer-tools="designPointerTools" :zoom-percent="props.zoomPercent ?? Math.round(store.zoom * 100)"
      :history-blocked="historyBlocked" :undo-disabled="!store.undoStack.length || historyBlocked" :redo-disabled="!store.redoStack.length || historyBlocked"
      @primary="emit('exitRoom')" @undo="emit('undo')" @redo="emit('redo')" @zoom-out="emit('zoomOut')" @zoom-in="emit('zoomIn')"
      @zoom-percent="emit('zoomPercent', $event)" @fit="emit('fit')" @fit-all="emit('fitAll')" @mirror="emit('mirror', $event)"
    >
      <template #popover-regions>
        <OfficeCanvasSpaceAnnotationPopovers v-if="openPopover === 'regions'" open-popover="regions" :zone="zone" :read-only="props.readOnly" @close="openPopover = null" @start-region="startRegionTool" />
      </template>
      <template #popover-constraints>
        <OfficeCanvasSpaceAnnotationPopovers v-if="openPopover === 'constraints'" open-popover="constraints" :zone="zone" :read-only="props.readOnly" @close="openPopover = null" @start-constraint="startConstraint" />
      </template>
      <template #popover-facilities>
        <OfficeCanvasSpaceAnnotationPopovers v-if="openPopover === 'facilities'" open-popover="facilities" :zone="zone" :read-only="props.readOnly" @close="openPopover = null" @start-facility="startFacilityTool" />
      </template>
      <template #popover-channels>
        <OfficeCanvasSpaceAnnotationPopovers v-if="openPopover === 'channels'" open-popover="channels" :zone="zone" :read-only="props.readOnly" @close="openPopover = null" />
      </template>
      <template #extras>
        <button type="button" class="flex flex-none flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] leading-[1.2] transition"
          :class="openPopover === 'floorReferences' ? 'bg-accent-tint text-accent-ink font-semibold' : 'text-[rgb(100,106,115)] hover:bg-accent-tint'"
          data-testid="toolbar-floor-references" :aria-expanded="openPopover === 'floorReferences'" aria-label="当前楼层参考图列表"
          @click="togglePopover('floorReferences')">
          <span>参考图</span>
          <AppIcon name="reference" size="5" />
        </button>
        <button class="mx-0.5 px-2 py-1.5 rounded-md text-[11px] border border-line" :class="{ 'bg-accent-tint text-accent-ink': showDimensions }"
          :aria-pressed="showDimensions" aria-label="尺寸标注" @click="showDimensions = !showDimensions">尺寸</button>
        <div class="relative">
          <button class="px-2 py-1.5 rounded-none text-[11px] border border-line" :class="{ 'bg-accent-tint text-accent-ink': measureLinkActive }"
            :aria-pressed="measureLinkActive" :aria-describedby="measureHintVisible ? 'measure-toolbar-hint' : undefined" aria-label="测距" @click="toggleMeasureLink">测距</button>
          <p v-if="measureHintVisible" id="measure-toolbar-hint" role="tooltip" data-testid="measure-toolbar-hint"
            class="pointer-events-none absolute right-0 top-full z-40 mt-1 w-72 border border-line bg-white px-2.5 py-2 text-[11px] leading-relaxed text-muted shadow-sm">
            点两个物体测最短净距，或点底图两点量尺寸；移动时显示轨迹与横纵辅助线，靠近轴线自动吸附；Esc 退出
          </p>
        </div>
        <button v-if="!props.previewInFooter" class="mx-0.5 px-2 py-1.5 rounded-md text-[11px] border border-line" :aria-pressed="snapEnabled" aria-label="家具吸附" title="拖动/放置家具时吸附到墙面和其他模块（50mm）" @click="snapEnabled = !snapEnabled">吸附</button>
        <button class="mx-0.5 px-2 py-1.5 rounded-md text-[11px] border border-line" aria-label="旋转场景视图" title="顺时针旋转视图 90°，不改变排版" @click="emit('rotate', 90)">↻ {{ props.viewRotation || 0 }}°</button>
        <button v-if="props.viewRotation" class="mx-0.5 px-2 py-1.5 rounded-md text-[11px] border border-line" aria-label="复位场景视图" @click="emit('rotate', -props.viewRotation)">复位</button>
        <template v-if="!props.previewInFooter">
          <button type="button" class="flex flex-none flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] leading-[1.2] text-[rgb(100,106,115)] hover:bg-accent-tint" @click="emit('whiteModel')"><span>3D 白模</span><AppIcon name="cube" size="5" /></button>
          <button type="button" class="flex flex-none flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] leading-[1.2] text-[rgb(100,106,115)] hover:bg-accent-tint" @click="emit('render')"><span>AI 效果图</span><AppIcon name="reference" size="5" /></button>
        </template>
      </template>
    </OfficeCanvasSpaceToolbar>
    <template v-else>
      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-1">
        <button v-for="t in tools" :key="t.key" type="button"
          :class="['flex flex-col items-center gap-[5px] px-2 py-[7px] min-w-[48px] text-[10px] leading-[1.2] transition', toolActive(t.key) ? 'rounded-t-md bg-accent-tint text-accent-ink font-semibold border-b-2 border-accent' : 'rounded-md text-[rgb(100,106,115)] hover:bg-accent-tint']"
          @click="tool = t.key">
          <span>{{ (t as { label: string }).label }}</span>
          <AppIcon :name="(t as { icon: string }).icon" size="5" />
        </button>
      </div>
      <div class="ml-auto flex flex-wrap items-center gap-1 text-sm">
        <button class="flex flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] text-[rgb(100,106,115)] hover:bg-accent-tint disabled:opacity-40 disabled:hover:bg-transparent" aria-label="撤销" title="Ctrl+Z 撤销" :disabled="!store.undoStack.length || historyBlocked" @click="emit('undo')"><AppIcon name="undo" size="5" /></button>
        <button class="flex flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] text-[rgb(100,106,115)] hover:bg-accent-tint disabled:opacity-40 disabled:hover:bg-transparent" aria-label="恢复" title="Ctrl+Y 恢复" :disabled="!store.redoStack.length || historyBlocked" @click="emit('redo')"><AppIcon name="redo" size="5" /></button>
        <button type="button" class="flex flex-none flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] leading-[1.2] transition"
          :class="openPopover === 'floorReferences' ? 'bg-accent-tint text-accent-ink font-semibold' : 'text-[rgb(100,106,115)] hover:bg-accent-tint'"
          data-testid="toolbar-floor-references" :aria-expanded="openPopover === 'floorReferences'" aria-label="当前楼层参考图列表" @click="togglePopover('floorReferences')">
          <span>参考图</span><AppIcon name="reference" size="5" />
        </button>
        <OfficeCanvasZoomControl :percent="props.zoomPercent ?? Math.round(store.zoom * 100)" @zoom-out="emit('zoomOut')" @zoom-in="emit('zoomIn')" @update:percent="emit('zoomPercent', $event)" @fit="emit('fit')" />
      </div>
    </template>
    <div v-if="openPopover === 'floorReferences'" class="absolute right-2 top-full z-30 flex max-h-72 w-64 flex-col overflow-hidden border border-line bg-white p-2 text-[11px] text-[#5f5b56]" :style="{ maxHeight: floorReferenceMaxHeight }" data-testid="floor-reference-popover" @click.stop>
      <strong class="block flex-none px-1 pb-1.5 text-xs text-[#4f493f]">楼层参考图 · {{ floorReferenceImages.length }}</strong>
      <div v-if="floorReferenceImages.length" class="grid min-h-0 grid-cols-1 gap-2 overflow-y-auto" data-testid="floor-reference-list">
        <a v-for="image in floorReferenceImages" :key="image.url" :href="sameOriginAssetUrl(image.url)" target="_blank" rel="noopener noreferrer" class="grid gap-1 hover:underline">
          <div class="relative aspect-[1.4] w-full border border-line bg-bg">
            <ProductImagePreview :src="image.url" :alt="image.name || '楼层参考图'" size="small" />
          </div>
          <span class="truncate">{{ image.name || '参考图' }}</span>
        </a>
      </div>
      <p v-else class="px-1 py-2 text-muted">当前楼层暂无参考图，可在项目总览页上传。</p>
    </div>
  </div>
</template>
