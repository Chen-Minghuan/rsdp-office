<script setup lang="ts">
import type { LayoutChannel } from '~/types/layoutPlanning'
import type { SpatialFacilityKind } from '~/types/spatial'
import { DEFAULT_CHANNEL_WIDTH_MM } from '~/utils/layoutChannels'
import { canvasZoneBounds } from '~/utils/officeCanvasView'
import { uid } from '~/utils/helpers'
import type { SpaceToolbarPointerTool, SpaceToolbarToolState } from '~/types/spaceToolbar'

const store = useOfficeStore()
const props = defineProps<{ viewRotation?: number; previewInFooter?: boolean; zoomPercent?: number; temporaryPanning?: boolean; canvasHeight?: number; objectDragging?: boolean; hasDrawingUnderlay: boolean; readOnly?: boolean; locked?: boolean; canMirror?: boolean; canRotate?: boolean }>()
const showDimensions = defineModel<boolean>('showDimensions', { default: true })
const measureLinkActive = defineModel<boolean>('measureLinkActive', { default: false })
const snapEnabled = defineModel<boolean>('snapEnabled', { default: true })
const tool = defineModel<string>('tool', { default: 'select' })
const annotationLocked = defineModel<boolean>('annotationLocked', { default: false })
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
const undoDisabled = computed(() => historyBlocked.value || !store.canvasHistoryAvailable('undo'))
const redoDisabled = computed(() => historyBlocked.value || !store.canvasHistoryAvailable('redo'))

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
  if (key === 'z' ? undoDisabled.value : redoDisabled.value) return
  event.preventDefault()
  if (key === 'z') emit('undo')
  else emit('redo')
}
/** 点击工具栏外（画布等）时关闭的弹层；通道与参考图弹层有自己的交互，不在此列。 */
const canvasDismissedPopovers = new Set<ToolbarPopover>(['constraints', 'regions', 'facilities'])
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
type ToolbarPopover = 'constraints' | 'regions' | 'facilities' | 'channels' | 'layers'
const openPopover = ref<ToolbarPopover | null>(null)
const layersOpen = computed({
  get: () => openPopover.value === 'layers',
  set: (open: boolean) => {
    if (open) openPopover.value = 'layers'
    else if (openPopover.value === 'layers') openPopover.value = null
  },
})
const selectionHelpDismissed = ref(false)
/** 弹出层互斥：同一时间只展开一个工具面板。 */
function togglePopover(which: ToolbarPopover) {
  openPopover.value = openPopover.value === which ? null : which
}
watch(() => props.hasDrawingUnderlay, available => {
  if (!available && openPopover.value === 'layers') openPopover.value = null
})
function startConstraint(kind: 'COLUMN' | 'DOOR_OPENING' | 'DOOR_CLEARANCE' | 'WINDOW' | 'NO_PLACEMENT') {
  if (props.readOnly) return
  store.cancelObstaclePlacement()
  store.cancelFurniturePlacement()
  store.cancelChannelPlacement()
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
  if (measureLinkActive.value) { store.cancelObstaclePlacement(); showUnderlay.value = true; tool.value = 'select' }
  showMeasureHint()
}
onBeforeUnmount(() => {
  if (measureHintTimer) clearTimeout(measureHintTimer)
})
/** GEOM-016 泡泡图绘制入口：三种标准形状拖绘，多边形沿用逐点取点。 */
function startRegionTool(shape: 'rect' | 'roundedRect' | 'circle' | 'poly') {
  if (props.readOnly) return
  store.cancelObstaclePlacement()
  tool.value = 'region-' + shape
  openPopover.value = null
}
/** GEOM-018 设施标注入口：点型单击、线型逐点、占用型拖绘矩形。 */
function startFacilityTool(kind: SpatialFacilityKind) {
  if (props.readOnly) return
  store.cancelObstaclePlacement()
  tool.value = 'facility-' + kind
  openPopover.value = null
}
const facilityTools: Array<{ kind: SpatialFacilityKind; label: string; hint: string }> = [
  { kind: 'FIRE_FACILITY', label: '消防设施', hint: '拖出占地矩形' },
  { kind: 'ELECTRICAL_BOX', label: '电箱', hint: '拖出占地矩形' },
  { kind: 'SKIRTING', label: '踢脚线', hint: '沿墙拖出踢脚线，自动贴墙' },
  { kind: 'POWER_OUTLET', label: '电源', hint: '拖出标记色块' },
  { kind: 'DATA_OUTLET', label: '弱电', hint: '拖出标记色块' },
]
const expandedChannelId = ref<string | null>(null)
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const channels = computed<LayoutChannel[]>(() => zone.value?.layoutPreferences?.channels || [])
const zoneBounds = computed(() => zone.value ? canvasZoneBounds(zone.value) : { minX: 0, minY: 0, maxX: 0, maxY: 0 })
const canPasteChannel = computed(() => !!zone.value && store.channelClipboard?.zoneId === zone.value.id)
watch(() => store.designZoneId, () => { openPopover.value = null; expandedChannelId.value = null })
watch(() => store.channelPlacement, draft => {
  if (!draft) return
  openPopover.value = null
  expandedChannelId.value = null
})
watch(channels, items => {
  if (expandedChannelId.value && !items.some(item => item.id === expandedChannelId.value)) expandedChannelId.value = null
})
function saveChannels(next: LayoutChannel[]) {
  if (props.readOnly) return
  if (zone.value) store.updateZoneChannels(zone.value.id, next)
}
function addChannel(orientation: LayoutChannel['orientation']) {
  if (props.readOnly || !zone.value) return
  store.cancelChannelPlacement()
  const center = orientation === 'vertical' ? (zoneBounds.value.minX + zoneBounds.value.maxX) / 2 : (zoneBounds.value.minY + zoneBounds.value.maxY) / 2
  const channel: LayoutChannel = { id: uid('ch'), orientation, offsetMm: Math.round(center - DEFAULT_CHANNEL_WIDTH_MM / 2), widthMm: DEFAULT_CHANNEL_WIDTH_MM }
  saveChannels([...channels.value, channel])
  expandedChannelId.value = channel.id
}
function copyChannel(id: string) {
  if (props.readOnly || !zone.value) return
  if (store.copyZoneChannel(zone.value.id, id) && store.beginChannelPlacement(zone.value.id)) openPopover.value = null
}
function pasteChannel() {
  if (props.readOnly) return
  if (zone.value && store.beginChannelPlacement(zone.value.id)) openPopover.value = null
}
function toggleChannelDetails(id: string) {
  expandedChannelId.value = expandedChannelId.value === id ? null : id
}
function updateChannel(id: string, patch: Partial<LayoutChannel>) {
  if (props.readOnly) return
  saveChannels(channels.value.map(channel => channel.id === id ? { ...channel, ...patch } : channel))
}
function removeChannel(id: string) {
  if (props.readOnly) return
  saveChannels(channels.value.filter(channel => channel.id !== id))
  if (expandedChannelId.value === id) expandedChannelId.value = null
}

/** 锁定标注：锁定时四类标注不可新建/修改/移动，仅家具可操作；切换后关闭标注弹层并退出标注绘制。 */
function toggleAnnotationLock() {
  if (historyBlocked.value) return
  annotationLocked.value = !annotationLocked.value
  if (annotationLocked.value) {
    openPopover.value = null
    store.cancelObstaclePlacement()
    store.cancelChannelPlacement()
    if (tool.value.startsWith('constraints-') || tool.value.startsWith('region-') || tool.value.startsWith('facility-')) tool.value = 'select'
  }
}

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
  // 房间锁定：工具保持可见但禁用，提示先解锁（区别于巡查只读的隐藏入口）。
  if (props.locked) {
    for (const key of annotationKeys) {
      states[key] = { disabled: true, hint: '已锁定，请先解锁', testId: annotationTestIds[key] }
    }
    states.mirror = { disabled: true, hint: '已锁定，请先解锁' }
    states.rotate = { disabled: true, hint: '已锁定，请先解锁', testId: 'rotate-selection' }
    return states
  }
  for (const key of annotationKeys) {
    if (annotationLocked.value) {
      states[key] = { disabled: true, hint: '已锁定标注，请先开锁' }
    } else {
      states[key] = { active: openPopover.value === key, expanded: openPopover.value === key, testId: annotationTestIds[key], activate: () => togglePopover(key) }
    }
  }
  states.mirror = { disabled: !props.canMirror, hint: props.canMirror ? '' : '请先选中家具' }
  states.rotate = { disabled: !props.canRotate, hint: props.canRotate ? '旋转 90°（空格）' : '请先选中家具或门', testId: 'rotate-selection', activate: () => emit('rotateFurniture') }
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
      :tools="designToolStates" :pointer-tools="designPointerTools" :zoom-percent="props.zoomPercent ?? Math.round(store.zoom * 100)" :annotation-lock="{ locked: annotationLocked, disabled: historyBlocked }"
      :history-blocked="historyBlocked" :undo-disabled="undoDisabled" :redo-disabled="redoDisabled"
      @primary="emit('exitRoom')" @undo="emit('undo')" @redo="emit('redo')" @zoom-out="emit('zoomOut')" @zoom-in="emit('zoomIn')"
      @zoom-percent="emit('zoomPercent', $event)" @fit="emit('fit')" @fit-all="emit('fit')" @mirror="emit('mirror', $event)" @annotation-lock-toggle="toggleAnnotationLock"
    >
      <template #extras>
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
        <button class="flex flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] text-[rgb(100,106,115)] hover:bg-accent-tint disabled:opacity-40 disabled:hover:bg-transparent" aria-label="撤销" title="Ctrl+Z 撤销" :disabled="undoDisabled" @click="emit('undo')"><AppIcon name="undo" size="5" /></button>
        <button class="flex flex-col items-center gap-[5px] rounded-md px-2 py-[7px] text-[10px] text-[rgb(100,106,115)] hover:bg-accent-tint disabled:opacity-40 disabled:hover:bg-transparent" aria-label="恢复" title="Ctrl+Y 恢复" :disabled="redoDisabled" @click="emit('redo')"><AppIcon name="redo" size="5" /></button>
        <OfficeCanvasZoomControl :percent="props.zoomPercent ?? Math.round(store.zoom * 100)" @zoom-out="emit('zoomOut')" @zoom-in="emit('zoomIn')" @update:percent="emit('zoomPercent', $event)" @fit="emit('fit')" />
      </div>
    </template>
    <div v-if="openPopover === 'constraints' && zone" class="absolute left-48 top-full z-30 w-40 border border-line bg-white p-2 text-[11px] text-[#5f5b56]" data-testid="constraint-popover" @click.stop>
      <strong class="block px-1 pb-1.5 text-xs text-[#4f493f]">建筑标注</strong>
      <button class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-COLUMN" @click="startConstraint('COLUMN')">标柱</button>
      <button class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-DOOR_OPENING" @click="startConstraint('DOOR_OPENING')">门洞</button>
      <button class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-DOOR_CLEARANCE" @click="startConstraint('DOOR_CLEARANCE')">门洞净空</button>
      <button class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-WINDOW" @click="startConstraint('WINDOW')">窗</button>
      <button class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-NO_PLACEMENT" @click="startConstraint('NO_PLACEMENT')">禁放区</button>
      <p class="px-2 pt-1 text-[9px] leading-relaxed text-muted">在当前空间底图上拖出标注，Esc 取消。</p>
    </div>
    <div v-if="openPopover === 'regions' && zone" class="absolute left-56 top-full z-30 w-52 border border-line bg-white p-2 text-[11px] text-[#5f5b56]" data-testid="region-popover" @click.stop>
      <strong class="block px-1 pb-1.5 text-xs text-[#4f493f]">泡泡图</strong>
      <button class="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="region-tool-rect" @click="startRegionTool('rect')">
        <svg viewBox="0 0 20 20" class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="5" width="14" height="10" /></svg>矩形
      </button>
      <button class="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="region-tool-roundedRect" @click="startRegionTool('roundedRect')">
        <svg viewBox="0 0 20 20" class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="5" width="14" height="10" rx="3" /></svg>圆角矩形
      </button>
      <button class="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="region-tool-circle" @click="startRegionTool('circle')">
        <svg viewBox="0 0 20 20" class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="10" cy="10" r="6" /></svg>圆形
      </button>
      <button class="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="region-tool-poly" @click="startRegionTool('poly')">
        <svg viewBox="0 0 20 20" class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 16H6V4H12V11H18" stroke-linecap="round" stroke-linejoin="round" /></svg>多边形逐点绘制
      </button>
      <p class="px-2 pt-1 text-[9px] leading-relaxed text-muted">标准形状拖出范围，圆形始终为正圆。多边形逐点绘制，Enter 或双击结束，Esc 取消。列表与开关在画布左下角面板。</p>
    </div>
    <div v-if="openPopover === 'facilities' && zone" class="absolute left-64 top-full z-30 w-72 border border-line bg-white p-2 text-[11px] text-[#5f5b56]" data-testid="facility-popover" @click.stop>
      <strong class="block px-1 pb-1.5 text-xs text-[#4f493f]">设施 / 点位标注</strong>
      <button v-for="item in facilityTools" :key="item.kind" class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" :data-testid="'facility-tool-' + item.kind" @click="startFacilityTool(item.kind)">
        {{ item.label }}<span class="text-[10px] text-muted">（{{ item.hint }}）</span>
      </button>
      <p class="px-2 pt-1 text-[9px] leading-relaxed text-muted">设施只提示不阻断排版、不扣净面积；需要实际禁放请用建筑标注的禁放区。</p>
    </div>
    <div v-if="openPopover === 'channels' && zone" class="absolute left-60 top-full z-30 flex max-h-[70vh] w-[340px] flex-col border border-line bg-white text-[11px] text-[#5f5b56]" data-testid="channel-popover" @click.stop>
      <div class="mx-3 mt-3 mb-2 flex flex-none items-center justify-between">
        <strong class="text-xs text-[#4f493f]">通道设置 · {{ channels.length }}</strong>
        <button class="px-1 text-muted hover:text-[#4f493f]" aria-label="关闭通道设置" @click="openPopover = null"><AppIcon name="close" size="3.5" /></button>
      </div>
      <p class="mx-3 mb-2 flex-none text-[10px] leading-relaxed text-muted">点击摘要编辑参数；Ctrl+左键点通道条带或「复制并放置」后连续点击画布放置，Esc 或右键取消。</p>
      <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-2" data-testid="channel-list">
        <div v-for="channel in channels" :key="channel.id" class="mt-2 rounded-none border border-line p-2" :data-testid="'channel-' + channel.orientation">
          <div class="flex items-center gap-2 text-[10px]">
            <button type="button" class="flex min-w-0 flex-1 items-center gap-1.5 text-left" :data-testid="'channel-toggle-' + channel.id" :aria-expanded="expandedChannelId === channel.id" :aria-label="'编辑' + (channel.orientation === 'vertical' ? '纵向' : '横向') + '通道'" @click="toggleChannelDetails(channel.id)">
              <AppIcon name="chevronDown" size="3" class="flex-none transition-transform" :class="expandedChannelId === channel.id ? 'rotate-180' : ''" />
              <span class="min-w-0 flex-1 truncate"><strong>{{ channel.orientation === 'vertical' ? '纵向通道' : '横向通道' }}</strong><span class="ml-1.5 text-muted">{{ channel.widthMm }}mm · {{ channel.orientation === 'vertical' ? '距左' : '距上' }} {{ Math.round(channel.offsetMm - (channel.orientation === 'vertical' ? zoneBounds.minX : zoneBounds.minY)) }}mm</span></span>
            </button>
            <button class="flex-none font-normal text-[#5d7f4c] underline" :data-testid="'copy-channel-' + channel.id" :aria-label="'复制并放置' + (channel.orientation === 'vertical' ? '纵向' : '横向') + '通道'" title="复制并立即在画布连续放置" @click="copyChannel(channel.id)">复制并放置</button>
            <button class="flex-none font-normal text-[#8c633d] underline" :aria-label="'移除' + (channel.orientation === 'vertical' ? '纵向' : '横向') + '通道'" @click="removeChannel(channel.id)">移除</button>
          </div>
          <div v-if="expandedChannelId === channel.id" :data-testid="'channel-details-' + channel.id">
            <div class="mt-2 grid grid-cols-2 gap-1 text-[10px] text-muted">
              <label>宽度 mm<input :value="channel.widthMm" type="number" min="1" step="100" aria-label="通道宽度（毫米）" class="w-full border border-line bg-white px-1" @change="updateChannel(channel.id, { widthMm: Math.max(1, Number(($event.target as HTMLInputElement).value) || channel.widthMm) })"></label>
              <label>{{ channel.orientation === 'vertical' ? '距左' : '距上' }} mm<input :value="Math.round(channel.offsetMm - (channel.orientation === 'vertical' ? zoneBounds.minX : zoneBounds.minY))" type="number" step="100" aria-label="通道位置（毫米）" class="w-full border border-line bg-white px-1" @change="updateChannel(channel.id, { offsetMm: Number(($event.target as HTMLInputElement).value) + (channel.orientation === 'vertical' ? zoneBounds.minX : zoneBounds.minY) })"></label>
              <label :title="'沿走向相对' + (channel.orientation === 'vertical' ? '上侧' : '左侧') + '，留空=贯通'">起点 mm（空=贯通）<input :value="channel.startMm === undefined ? '' : Math.round(channel.startMm - (channel.orientation === 'vertical' ? zoneBounds.minY : zoneBounds.minX))" type="number" step="100" aria-label="通道起点（毫米）" class="w-full border border-line bg-white px-1" @change="updateChannel(channel.id, { startMm: ($event.target as HTMLInputElement).value === '' ? undefined : Number(($event.target as HTMLInputElement).value) + (channel.orientation === 'vertical' ? zoneBounds.minY : zoneBounds.minX) })"></label>
              <label :title="'沿走向相对' + (channel.orientation === 'vertical' ? '上侧' : '左侧') + '，留空=贯通'">终点 mm（空=贯通）<input :value="channel.endMm === undefined ? '' : Math.round(channel.endMm - (channel.orientation === 'vertical' ? zoneBounds.minY : zoneBounds.minX))" type="number" step="100" aria-label="通道终点（毫米）" class="w-full border border-line bg-white px-1" @change="updateChannel(channel.id, { endMm: ($event.target as HTMLInputElement).value === '' ? undefined : Number(($event.target as HTMLInputElement).value) + (channel.orientation === 'vertical' ? zoneBounds.minY : zoneBounds.minX) })"></label>
            </div>
            <label class="mt-1 block text-[10px] text-muted">两侧净距 mm<input :value="channel.clearanceMm || 0" type="number" min="0" step="50" aria-label="通道两侧净距（毫米）" class="w-full border border-line bg-white px-1" @change="updateChannel(channel.id, { clearanceMm: Math.max(0, Number(($event.target as HTMLInputElement).value) || 0) })"></label>
            <label v-if="channel.orientation === 'vertical'" class="mt-1 block text-[10px] text-muted"><input :checked="!!channel.fromSecondRow" type="checkbox" aria-label="仅从二排起" @change="updateChannel(channel.id, { fromSecondRow: ($event.target as HTMLInputElement).checked })"> 仅从二排起（首排桌列不断开）</label>
          </div>
        </div>
      </div>
      <div class="flex flex-none flex-wrap gap-3 border-t border-line bg-white p-3">
        <button class="text-[#5d7f4c] underline" data-testid="add-channel-vertical" @click="addChannel('vertical')">添加纵向通道</button>
        <button class="text-[#5d7f4c] underline" data-testid="add-channel-horizontal" @click="addChannel('horizontal')">添加横向通道</button>
        <button class="text-[#5d7f4c] underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline" data-testid="paste-channel" :disabled="!canPasteChannel" title="根据已有复制快照再次连续放置，Esc 或右键取消" @click="pasteChannel">再次粘贴</button>
      </div>
    </div>
  </div>
</template>
