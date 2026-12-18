<script setup lang="ts">
import type { LayoutChannel } from '~/types/layoutPlanning'
import type { ZoneObject } from '~/types/office'
import type { SpatialFacilityKind } from '~/types/spatial'
import { DEFAULT_CHANNEL_WIDTH_MM } from '~/utils/layoutChannels'
import { canvasZoneBounds } from '~/utils/officeCanvasView'
import { uid } from '~/utils/helpers'

export type AnnotationPopoverKind = 'constraints' | 'regions' | 'facilities' | 'channels'

const store = useOfficeStore()
const { notify } = useNotify()
const props = withDefaults(defineProps<{
  openPopover: AnnotationPopoverKind | null
  zone: ZoneObject | null
  readOnly?: boolean
  allowChannelPlacement?: boolean
}>(), {
  readOnly: false,
  allowChannelPlacement: true,
})

const emit = defineEmits<{
  close: []
  startConstraint: [kind: 'COLUMN' | 'DOOR_OPENING' | 'DOOR_CLEARANCE' | 'WINDOW' | 'NO_PLACEMENT']
  startRegion: [shape: 'rect' | 'ellipse' | 'poly']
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
onBeforeUnmount(() => {
  if (outletCloseTimer) { clearTimeout(outletCloseTimer); outletCloseTimer = null }
})
watch(() => props.openPopover, () => {
  if (outletCloseTimer) { clearTimeout(outletCloseTimer); outletCloseTimer = null }
  outletSubmenuOpen.value = false
})

const channels = computed<LayoutChannel[]>(() => props.zone?.layoutPreferences?.channels || [])
const zoneBounds = computed(() => props.zone ? canvasZoneBounds(props.zone) : { minX: 0, minY: 0, maxX: 0, maxY: 0 })

function addChannel(orientation: LayoutChannel['orientation']) {
  if (props.readOnly || !props.zone) return
  store.cancelChannelPlacement()
  const center = orientation === 'vertical' ? (zoneBounds.value.minX + zoneBounds.value.maxX) / 2 : (zoneBounds.value.minY + zoneBounds.value.maxY) / 2
  const channel: LayoutChannel = { id: uid('ch'), orientation, offsetMm: Math.round(center - DEFAULT_CHANNEL_WIDTH_MM / 2), widthMm: DEFAULT_CHANNEL_WIDTH_MM }
  store.updateZoneChannels(props.zone.id, [...channels.value, channel])
  notify(orientation === 'vertical' ? '已添加纵向通道' : '已添加横向通道', { type: 'success' })
  emit('close')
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
      <button type="button" class="toolbar-constraint-item" data-testid="constraint-tool-DOOR_CLEARANCE" @click="emit('startConstraint', 'DOOR_CLEARANCE')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="6" y="3" width="10" height="18" rx="1.5" />
          <path d="M10 9h9v3h-9zM10 15h2" />
        </svg>
        <span>门</span>
      </button>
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
    <div v-else-if="openPopover === 'channels'" class="toolbar-shape-popover" data-testid="channel-popover" @click.stop>
      <button type="button" class="toolbar-channel-btn" data-testid="add-channel-vertical" aria-label="纵向通道" @click="addChannel('vertical')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="10" y="3" width="4" height="18" /></svg>
        <span>纵向通道</span>
      </button>
      <button type="button" class="toolbar-channel-btn" data-testid="add-channel-horizontal" aria-label="横向通道" @click="addChannel('horizontal')">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="10" width="18" height="4" /></svg>
        <span>横向通道</span>
      </button>
    </div>
  </template>
</template>
