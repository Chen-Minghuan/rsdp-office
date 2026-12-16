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
  startConstraint: [kind: 'COLUMN' | 'DOOR_CLEARANCE' | 'WINDOW' | 'NO_PLACEMENT']
  startRegion: [shape: 'rect' | 'ellipse' | 'poly']
  startFacility: [kind: SpatialFacilityKind]
}>()

const facilityTools: Array<{ kind: SpatialFacilityKind; label: string; hint: string }> = [
  { kind: 'FIRE_FACILITY', label: '消防设施', hint: '拖出占地矩形' },
  { kind: 'ELECTRICAL_BOX', label: '电箱', hint: '拖出占地矩形' },
  { kind: 'SKIRTING', label: '踢脚线', hint: '沿墙拖出踢脚线，自动贴墙' },
  { kind: 'POWER_OUTLET', label: '电源', hint: '拖出标记色块' },
  { kind: 'DATA_OUTLET', label: '弱电', hint: '拖出标记色块' },
]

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
    <div v-if="openPopover === 'constraints'" class="absolute left-1/2 -translate-x-1/2 top-[calc(100%+4px)] z-[35] w-40 border border-line bg-white p-2 text-[11px] text-[#5f5b56] shadow-sm" data-testid="constraint-popover" @click.stop>
      <strong class="block px-1 pb-1.5 text-xs text-[#4f493f]">建筑标注</strong>
      <button type="button" class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-COLUMN" @click="emit('startConstraint', 'COLUMN')">标柱</button>
      <button type="button" class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-DOOR_CLEARANCE" @click="emit('startConstraint', 'DOOR_CLEARANCE')">门洞净空</button>
      <button type="button" class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-WINDOW" @click="emit('startConstraint', 'WINDOW')">窗</button>
      <button type="button" class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" data-testid="constraint-tool-NO_PLACEMENT" @click="emit('startConstraint', 'NO_PLACEMENT')">禁放区</button>
      <p class="px-2 pt-1 text-[9px] leading-relaxed text-muted">在当前空间底图上拖出标注，Esc 取消。</p>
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
    <div v-else-if="openPopover === 'facilities'" class="absolute left-1/2 -translate-x-1/2 top-[calc(100%+4px)] z-[35] w-72 border border-line bg-white p-2 text-[11px] text-[#5f5b56] shadow-sm" data-testid="facility-popover" @click.stop>
      <strong class="block px-1 pb-1.5 text-xs text-[#4f493f]">设施 / 点位标注</strong>
      <button v-for="item in facilityTools" :key="item.kind" type="button" class="w-full px-2 py-1.5 text-left hover:bg-accent-tint" :data-testid="'facility-tool-' + item.kind" @click="emit('startFacility', item.kind)">
        {{ item.label }}<span class="text-[10px] text-muted">（{{ item.hint }}）</span>
      </button>
      <p class="px-2 pt-1 text-[9px] leading-relaxed text-muted">设施只提示不阻断排版、不扣净面积；需要实际禁放请用建筑标注的禁放区。</p>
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
