<script setup lang="ts">
import type { LayoutChannel } from '~/types/layoutPlanning'
import type { ZoneObject } from '~/types/office'
import type { SpatialFacilityKind } from '~/types/spatial'
import { channelOffsetRange, DEFAULT_CHANNEL_WIDTH_MM } from '~/utils/layoutChannels'
import { canvasZoneBounds } from '~/utils/officeCanvasView'
import { uid } from '~/utils/helpers'

export type AnnotationPopoverKind = 'constraints' | 'regions' | 'facilities' | 'channels'

const store = useOfficeStore()
const { notify } = useNotify()
const props = withDefaults(defineProps<{
  openPopover: AnnotationPopoverKind | null
  zone: ZoneObject | null
  readOnly?: boolean
  review?: boolean
}>(), {
  readOnly: false,
  review: false,
})

const emit = defineEmits<{
  close: []
  startConstraint: [kind: 'COLUMN' | 'DOOR_OPENING' | 'DOOR_CLEARANCE' | 'DOUBLE_DOOR' | 'SLIDING_DOOR' | 'WINDOW' | 'NO_PLACEMENT']
  startRegion: [shape: 'rect' | 'ellipse' | 'roundedRect' | 'circle' | 'poly']
  startFacility: [kind: SpatialFacilityKind, subKind?: 'floor' | 'wall']
  openCeilingHeight: []
}>()

const outletSubmenuOpen = ref(false)
let outletCloseTimer: ReturnType<typeof setTimeout> | null = null
function openOutletSubmenu() {
  if (outletCloseTimer) { clearTimeout(outletCloseTimer); outletCloseTimer = null }
  outletSubmenuOpen.value = true
}
function scheduleCloseOutletSubmenu() {
  if (outletCloseTimer) clearTimeout(outletCloseTimer)
  outletCloseTimer = setTimeout(() => {
    outletSubmenuOpen.value = false
    outletCloseTimer = null
  }, 120)
}
const doorSubmenuOpen = ref(false)
let doorCloseTimer: ReturnType<typeof setTimeout> | null = null
function openDoorSubmenu() {
  if (doorCloseTimer) { clearTimeout(doorCloseTimer); doorCloseTimer = null }
  doorSubmenuOpen.value = true
}
function scheduleCloseDoorSubmenu() {
  if (doorCloseTimer) clearTimeout(doorCloseTimer)
  doorCloseTimer = setTimeout(() => {
    doorSubmenuOpen.value = false
    doorCloseTimer = null
  }, 120)
}
onBeforeUnmount(() => {
  if (outletCloseTimer) { clearTimeout(outletCloseTimer); outletCloseTimer = null }
  if (doorCloseTimer) { clearTimeout(doorCloseTimer); doorCloseTimer = null }
})
watch(() => props.openPopover, () => {
  if (outletCloseTimer) { clearTimeout(outletCloseTimer); outletCloseTimer = null }
  if (doorCloseTimer) { clearTimeout(doorCloseTimer); doorCloseTimer = null }
  outletSubmenuOpen.value = false
  doorSubmenuOpen.value = false
})

const channels = computed<LayoutChannel[]>(() => props.zone?.layoutPreferences?.channels || [])
const zoneBounds = computed(() => props.zone ? canvasZoneBounds(props.zone) : { minX: 0, minY: 0, maxX: 0, maxY: 0 })

const expandedChannelId = ref<string | null>(null)
const canPasteChannel = computed(() => !!props.zone && store.channelClipboard?.zoneId === props.zone.id)

function saveChannels(next: LayoutChannel[]) {
  return !props.readOnly && !!props.zone && store.updateZoneChannels(props.zone.id, next, props.review)
}

function addChannel(orientation: LayoutChannel['orientation']) {
  if (props.readOnly || !props.zone) return
  store.cancelChannelPlacement()
  const center = orientation === 'vertical' ? (zoneBounds.value.minX + zoneBounds.value.maxX) / 2 : (zoneBounds.value.minY + zoneBounds.value.maxY) / 2
  const channel: LayoutChannel = { id: uid('ch'), orientation, offsetMm: Math.round(center - DEFAULT_CHANNEL_WIDTH_MM / 2), widthMm: DEFAULT_CHANNEL_WIDTH_MM }
  if (!channelOffsetRange(props.zone, channel)) {
    notify({ message: '当前空间宽度不足以添加通道', type: 'warning', scopeId: 'canvas-annotation' })
    return
  }
  if (!saveChannels([...channels.value, channel])) {
    notify({ message: '当前空间无法添加通道', type: 'warning', scopeId: 'canvas-annotation' })
    return
  }
  notify({ message: orientation === 'vertical' ? '已添加纵向通道' : '已添加横向通道', type: 'success', scopeId: 'canvas-annotation' })
  if (props.review) emit('close')
  else expandedChannelId.value = channel.id
}
function copyChannel(id: string) {
  if (props.readOnly || !props.zone) return
  if (store.copyZoneChannel(props.zone.id, id) && store.beginChannelPlacement(props.zone.id)) emit('close')
}
function pasteChannel() {
  if (props.readOnly) return
  if (props.zone && store.beginChannelPlacement(props.zone.id)) emit('close')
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

</script>

<template>
  <template v-if="zone">
    <div v-if="openPopover === 'constraints'" class="toolbar-constraint-popover" data-testid="constraint-popover" @click.stop>
      <div class="toolbar-constraint-group">建筑构件</div>
      <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-COLUMN" @click="emit('startConstraint', 'COLUMN')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" /></svg>
        <span>柱体</span>
      </button>
      <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-DOOR_OPENING" @click="emit('startConstraint', 'DOOR_OPENING')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 5h16M5 8h14M6 8v12h3v-6a3 3 0 0 1 6 0v6h3V8" />
        </svg>
        <span>门洞</span>
      </button>
      <div class="toolbar-submenu-anchor" @mouseenter="openDoorSubmenu" @mouseleave="scheduleCloseDoorSubmenu">
        <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-DOOR" @click="doorSubmenuOpen = !doorSubmenuOpen">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="6" y="3" width="10" height="18" rx="1.5" />
            <path d="M10 9h9v3h-9zM10 15h2" />
          </svg>
          <span class="flex-1">门</span>
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
        </button>
        <div v-if="doorSubmenuOpen" class="toolbar-submenu-popover" data-testid="door-submenu">
          <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-DOOR_CLEARANCE" @click="doorSubmenuOpen = false; emit('startConstraint', 'DOOR_CLEARANCE')">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 20V5M5 5a14 14 0 0 1 14 14M5 20h14" />
            </svg>
            <span>单开门</span>
          </button>
          <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-DOUBLE_DOOR" @click="doorSubmenuOpen = false; emit('startConstraint', 'DOUBLE_DOOR')">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 19h18M3 19V10M21 19V10M3 10a9 9 0 0 1 9 9M21 10a9 9 0 0 0-9 9" />
            </svg>
            <span>双开门</span>
          </button>
          <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-SLIDING_DOOR" @click="doorSubmenuOpen = false; emit('startConstraint', 'SLIDING_DOOR')">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 6h18M3 18h18" />
              <rect x="4" y="8" width="9" height="4" rx="0.5" />
              <rect x="11" y="12" width="9" height="4" rx="0.5" />
            </svg>
            <span>推拉门</span>
          </button>
        </div>
      </div>
      <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-WINDOW" @click="emit('startConstraint', 'WINDOW')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 6l16-2v16l-16-2V6Z" />
          <path d="M12 5v14M4 12h16" />
        </svg>
        <span>窗</span>
      </button>
      <div class="toolbar-constraint-group mt-1">空间区域</div>
      <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-NO_PLACEMENT" @click="emit('startConstraint', 'NO_PLACEMENT')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M7.5 7.5l9 9" />
        </svg>
        <span>禁放区</span>
      </button>
    </div>
    <div v-else-if="openPopover === 'regions'" class="toolbar-shape-popover" data-testid="region-popover" @click.stop>
      <button type="button" class="toolbar-shape-btn" data-testid="region-tool-rect" title="矩形" aria-label="矩形泡泡标注" @click="emit('startRegion', 'rect')">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="1" /></svg>
      </button>
      <button type="button" class="toolbar-shape-btn" data-testid="region-tool-ellipse" title="圆（按住 Shift 锁定正圆）" aria-label="圆形泡泡标注" @click="emit('startRegion', 'ellipse')">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8" /></svg>
      </button>
      <button v-if="!review" type="button" class="toolbar-shape-btn" data-testid="region-tool-roundedRect" title="圆角矩形" aria-label="圆角矩形" @click="emit('startRegion', 'roundedRect')">
        <svg viewBox="0 0 20 20" class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="5" width="14" height="10" rx="3" /></svg>
      </button>
      <button v-if="!review" type="button" class="toolbar-shape-btn" data-testid="region-tool-circle" title="圆形" aria-label="圆形" @click="emit('startRegion', 'circle')">
        <svg viewBox="0 0 20 20" class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="10" cy="10" r="6" /></svg>
      </button>
      <button type="button" class="toolbar-shape-btn" data-testid="region-tool-poly" title="描点画图" aria-label="描点画图泡泡标注" @click="emit('startRegion', 'poly')">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16h5V7h7v8h6" /></svg>
      </button>
    </div>
    <div v-else-if="openPopover === 'facilities'" class="toolbar-constraint-popover w-[166px]" data-testid="facility-popover" @click.stop>
      <div class="toolbar-constraint-group">设备/点位标注</div>
      <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-FIRE_FACILITY" @click="emit('startFacility', 'FIRE_FACILITY')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="7" y="7" width="6" height="13" rx="2" />
          <path d="M10 7V4M8 4h4M13 6l5 12h-3" />
        </svg>
        <span>消防设备</span>
      </button>
      <div class="toolbar-submenu-anchor" @mouseenter="openOutletSubmenu" @mouseleave="scheduleCloseOutletSubmenu">
        <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-POWER_OUTLET" @click="outletSubmenuOpen = !outletSubmenuOpen">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M9.5 10.5v1.5M14.5 10.5v1.5M12 14v1.5" />
          </svg>
          <span class="flex-1">电源插座</span>
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
        </button>
        <div v-if="outletSubmenuOpen" class="toolbar-submenu-popover" data-testid="outlet-submenu">
          <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-POWER_OUTLET-floor" @click="outletSubmenuOpen = false; emit('startFacility', 'POWER_OUTLET', 'floor')">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
              <path d="M5 12a7 7 0 0 1 14 0v5H5v-5Z" />
              <path d="M10 10.5v1.5M14 10.5v1.5M12 13.5v1.5" />
            </svg>
            <span>地插</span>
          </button>
          <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-POWER_OUTLET-wall" @click="outletSubmenuOpen = false; emit('startFacility', 'POWER_OUTLET', 'wall')">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
              <rect x="6" y="7" width="12" height="12" rx="2" />
              <path d="M9 7V4M15 7V4M10 12v2M14 12v2" />
            </svg>
            <span>墙插</span>
          </button>
        </div>
      </div>
      <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-LIGHTING_POINT" @click="emit('startFacility', 'LIGHTING_POINT')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 18h6M10 21h4M8.5 14a5 5 0 1 1 7 0c-.8.7-1.2 1.5-1.3 2.5h-4.4c-.1-1-.5-1.8-1.3-2.5Z" />
        </svg>
        <span>灯具点位</span>
      </button>
      <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-ELECTRICAL_BOX" @click="emit('startFacility', 'ELECTRICAL_BOX')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <rect x="3.5" y="7" width="17" height="10" rx="2" />
          <path d="M7.5 12h4M15.5 12h1" />
        </svg>
        <span>强电弱电</span>
      </button>
      <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-PLUMBING" @click="emit('startFacility', 'PLUMBING')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 4s6 6.8 6 10.8a6 6 0 1 1-12 0C6 10.8 12 4 12 4Z" />
          <path d="M9.5 15.5a3 3 0 0 0 3 2.3" />
        </svg>
        <span>给水排水</span>
      </button>
      <div class="toolbar-constraint-group mt-1">空间附属</div>
      <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-CEILING_HEIGHT" @click="emit('openCeilingHeight')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <path d="M7 4v16M7 8h4M7 12h3M7 16h4M15 4v16M15 4l-2 2.5M15 20l-2-2.5" />
        </svg>
        <span>层高</span>
      </button>
      <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-SKIRTING" @click="emit('startFacility', 'SKIRTING')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 5v11l5 4h11" />
          <path d="M9 5v11" stroke-dasharray="2.5 2.5" />
        </svg>
        <span>踢脚线</span>
      </button>
      <button type="button" class="toolbar-constraint-item" data-testid="facility-tool-ACCESS_PANEL" @click="emit('startFacility', 'ACCESS_PANEL')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <path d="M5 9V5h4M15 5h4v4M19 15v4h-4M9 19H5v-4" />
          <circle cx="15.5" cy="8.5" r="1.5" />
        </svg>
        <span>检修口</span>
      </button>
      <div class="toolbar-constraint-footer">拖出标注，ESC取消</div>
    </div>
    <div v-else-if="openPopover === 'channels'" class="toolbar-shape-popover" :class="{ 'toolbar-channel-details': !review && channels.length }" data-testid="channel-popover" @click.stop>
      <button type="button" class="toolbar-channel-btn" data-testid="add-channel-vertical" aria-label="纵向通道" @click="addChannel('vertical')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="10" y="3" width="4" height="18" /></svg>
        <span>纵向通道</span>
      </button>
      <button type="button" class="toolbar-channel-btn" data-testid="add-channel-horizontal" aria-label="横向通道" @click="addChannel('horizontal')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="10" width="18" height="4" /></svg>
        <span>横向通道</span>
      </button>
      <div v-if="!review && channels.length" class="w-full max-h-[50vh] min-h-0 overflow-y-auto" data-testid="channel-list">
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
      <button v-if="!review && (channels.length || canPasteChannel)" type="button" class="toolbar-channel-btn w-full" data-testid="paste-channel" :disabled="!canPasteChannel" @click="pasteChannel">再次粘贴</button>
    </div>
  </template>
</template>
