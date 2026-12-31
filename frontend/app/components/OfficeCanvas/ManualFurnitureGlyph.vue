<script setup lang="ts">
import { computed } from 'vue'
import type { ManualFurnitureItem } from '~/types/manualCanvas'
import { furnitureById } from '~/utils/manualFurniture'
import { workstationSeatGeometry } from '~/utils/furniture3d/workstationSeating'
import { meetingFurnitureLinework } from '~/utils/meetingFurnitureLinework'
import { meetingRingLinework } from '~/utils/meetingRingTable'
import { tableFurnitureLinework } from '~/utils/tableFurnitureLinework'
import { lPairDeskGeometry } from '~/utils/lPairDeskGeometry'
import { yDeskGeometry } from '~/utils/yDeskGeometry'

const props = defineProps<{ item: ManualFurnitureItem; selected?: boolean; productSelected?: boolean; highlightColor?: string; invalid?: boolean; strokeScale?: number; showSeat?: boolean }>()
const template = computed(() => furnitureById.get(props.item.templateId))
const deskTemplateId = computed(() => template.value?.seatlessOf || props.item.templateId)
const w = computed(() => props.item.widthMm)
const d = computed(() => props.item.depthMm)
const referenceCode = computed(() => template.value?.reference?.code || '')
const referencePaths = computed(() => meetingFurnitureLinework[referenceCode.value])
// 开放线若填充会被 SVG 自动闭合，只有闭合主体路径复制到底层填色。
const referenceFillPaths = computed(() => referencePaths.value?.filter(path => /z/i.test(path)) || [])
const tableLinework = computed(() => tableFurnitureLinework[referenceCode.value || props.item.templateId])
const ring = computed(() => meetingRingLinework(props.item.templateId, w.value, d.value))
const wing = computed(() => Math.min(props.item.wingWidthMm ?? 550, w.value / 2, d.value / 2))
const transform = computed(() => `translate(${props.item.xMm} ${props.item.yMm}) rotate(${props.item.rotationDeg}) translate(${-w.value / 2} ${-d.value / 2})`)
const sofaSeats = computed(() => props.item.templateId === 'sofa-triple' ? 3 : props.item.templateId === 'sofa-double' ? 2 : 1)
// 环形围合卡座沙发（sofa-ring）：上下两段 ~148° 大环抱圆弧卡座，左右各留 ~32° 直切通道口，中心配圆桌。
const ringSofaBooth = computed(() => {
  if (props.item.templateId !== 'sofa-ring') return null
  const cx = w.value / 2, cy = d.value / 2
  const rxOut = w.value * 0.49, ryOut = d.value * 0.49
  const rxBack = w.value * 0.415, ryBack = d.value * 0.415
  const rxIn = w.value * 0.295, ryIn = d.value * 0.295
  const pt = (rx: number, ry: number, deg: number) => {
    const rad = deg * Math.PI / 180
    return `${(cx + rx * Math.cos(rad)).toFixed(2)} ${(cy + ry * Math.sin(rad)).toFixed(2)}`
  }
  const makeArcBand = (startDeg: number, endDeg: number) => {
    const outer = `M ${pt(rxOut, ryOut, startDeg)} A ${rxOut.toFixed(2)} ${ryOut.toFixed(2)} 0 0 1 ${pt(rxOut, ryOut, endDeg)} L ${pt(rxIn, ryIn, endDeg)} A ${rxIn.toFixed(2)} ${ryIn.toFixed(2)} 0 0 0 ${pt(rxIn, ryIn, startDeg)} Z`
    const backrest = `M ${pt(rxBack, ryBack, startDeg)} A ${rxBack.toFixed(2)} ${ryBack.toFixed(2)} 0 0 1 ${pt(rxBack, ryBack, endDeg)}`
    const dividers = [1, 2, 3].map(i => {
      const deg = startDeg + (endDeg - startDeg) * (i / 4)
      return `M ${pt(rxBack, ryBack, deg)} L ${pt(rxIn, ryIn, deg)}`
    }).join(' ')
    return { outer, backrest, dividers }
  }
  return {
    cx, cy,
    rxTbl: w.value * 0.155, ryTbl: d.value * 0.155,
    rxTblIn: w.value * 0.058, ryTblIn: d.value * 0.058,
    arcs: [makeArcBand(196, 344), makeArcBand(16, 164)],
  }
})
const isReferenceStraightDesk = computed(() => [
  'desk-straight', 'desk-screen-straight', 'desk-manager', 'desk-manager-double', 'desk-executive',
].includes(deskTemplateId.value))
const isReferenceLDesk = computed(() => [
  'desk-l', 'desk-l-rounded', 'desk-screen-l', 'desk-manager-l',
  'desk-executive-l',
].includes(deskTemplateId.value))
const rightPanel = computed(() => [
  'desk-straight', 'desk-screen-straight', 'desk-l', 'desk-manager', 'desk-manager-double',
  'desk-manager-l', 'desk-executive', 'desk-executive-l',
].includes(deskTemplateId.value))
const leftPanel = computed(() => [
  'desk-manager-double', 'desk-executive',
].includes(deskTemplateId.value))
const panelWidth = computed(() => Math.min(w.value * 0.24, 340))
const seatGeometry = computed(() => workstationSeatGeometry({ w: w.value, h: d.value, wingWidthMm: props.item.wingWidthMm, furnitureTemplateId: deskTemplateId.value }, template.value?.kind || ''))
const desktopDepth = computed(() => seatGeometry.value?.desktopDepth ?? Math.min(d.value * 0.48, 650))
const innerRadius = computed(() => Math.min(wing.value * 0.9, desktopDepth.value * 0.9))
const seatX = computed(() => seatGeometry.value?.cx ?? 0)
const seatY = computed(() => seatGeometry.value?.cy ?? 0)
const seatRx = computed(() => (seatGeometry.value?.width ?? 0) / 2)
const seatRy = computed(() => (seatGeometry.value?.depth ?? 0) / 2)
const isReferenceCabinet = computed(() => ['cabinet-low', 'cabinet-short', 'cabinet-high'].includes(props.item.templateId))
const cabinetModuleCount = computed(() => Math.max(1, Math.round(w.value / 400)))
const yDesk = computed(() => template.value?.kind === 'y-desk' ? yDeskGeometry(w.value, d.value) : null)
const yDeskPath = computed(() => {
  const points = yDesk.value?.outline || []
  return points.length ? points.map(([x, y], index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ') + ' Z' : ''
})
const centerCabinetHidden = computed(() => deskTemplateId.value === 'desk-four-hidden')
const lPairDesk = computed(() => deskTemplateId.value === 'desk-l-pair')
const lPairGeometry = computed(() => lPairDeskGeometry(w.value, d.value, props.item.wingWidthMm))
const lPairHorizontal = computed(() => lPairGeometry.value.horizontal)
const lPairHalf = computed(() => d.value / 2)
const lPairWing = computed(() => lPairGeometry.value.wing)
const lPairDesktopDepth = computed(() => lPairGeometry.value.desktopDepth)
const lPairPath = computed(() => {
  if (lPairGeometry.value.blocks.length === 1) return `M 0 0 H ${w.value} V ${d.value} H 0 Z`
  const arm = lPairDesktopDepth.value, wing = lPairWing.value
  if (lPairHorizontal.value) {
    const halfWidth = w.value / 2
    return `M 0 0 H ${w.value} V ${arm} H ${halfWidth + wing} V ${d.value} H ${halfWidth - wing} V ${arm} H 0 Z`
  }
  const half = lPairHalf.value
  return `M 0 0 H ${wing} V ${half - arm} H ${w.value} V ${half + arm} H ${wing} V ${d.value} H 0 Z`
})
const centerCabinetWidth = computed(() => Math.min(400, w.value * 0.4))
const centerCabinetX = computed(() => (w.value - centerCabinetWidth.value) / 2)
// 对桌不分隐藏柜与否，统一使用右侧柜体条 + 折线柜子符号；柜体条宽度沿用职员直线桌的柜体比例。
const pairCabinetWidth = computed(() => Math.min(w.value * 0.24, 340))
const pairCabinetX = computed(() => w.value - pairCabinetWidth.value)
// 前后对坐：四人桌左右两块 1200 台面各一前一后，对桌为单个 1200 台面一前一后。
const centerCabinetSeats = computed(() => {
  const kind = template.value?.kind
  if (kind !== 'four-desk' && kind !== 'pair-desk') return []
  if (kind === 'pair-desk' && lPairDesk.value) {
    const wing = lPairWing.value, desktopDepth = lPairDesktopDepth.value
    if (lPairHorizontal.value) {
      const half = w.value / 2
      const width = Math.min(440, (half - wing) * 0.48), depth = Math.min(440, (d.value - desktopDepth) * 0.52)
      const cx = (half - wing) * 0.42, cy = (d.value + desktopDepth) / 2
      return [
        { cx, cy, rx: width / 2, ry: depth / 2, top: false },
        { cx: w.value - cx, cy, rx: width / 2, ry: depth / 2, top: false },
      ]
    }
    const half = lPairHalf.value
    const width = Math.min(440, (w.value - wing) * 0.48), depth = Math.min(440, (half - desktopDepth) * 0.52)
    const cx = w.value - (w.value - wing) * 0.42, cy = (half - desktopDepth) / 2
    return [
      { cx, cy, rx: width / 2, ry: depth / 2, top: true },
      { cx, cy: d.value - cy, rx: width / 2, ry: depth / 2, top: false },
    ]
  }
  const centers = kind === 'pair-desk' ? [(w.value - pairCabinetWidth.value) / 2]
    : w.value >= 2800 ? [600, w.value - 600] : [w.value * 0.25, w.value * 0.75]
  const rx = kind === 'pair-desk' ? Math.min(200, (w.value - pairCabinetWidth.value) * 0.28) : Math.min(210, w.value * 0.075), ry = 195
  return centers.flatMap(cx => [
    { cx, cy: -290, rx, ry, top: true },
    { cx, cy: d.value + 290, rx, ry, top: false },
  ])
})
const ySeats = computed(() => {
  const geometry = yDesk.value
  if (!geometry) return []
  const junction = geometry.seams[0]![0]
  return geometry.arms.map((arm, index) => {
    const next = geometry.arms[(index + 1) % geometry.arms.length]!
    const dx = arm.axis[0] + next.axis[0], dy = arm.axis[1] + next.axis[1]
    const length = Math.hypot(dx, dy) || 1, radius = Math.min(w.value, d.value) * 0.34
    return { cx: junction[0] + dx / length * radius, cy: junction[1] + dy / length * radius,
      rx: Math.min(250, w.value * 0.12), ry: Math.min(220, d.value * 0.12) }
  })
})
</script>

<template>
  <g v-if="template" :transform="transform" class="manual-furniture-glyph" :class="{ selected, 'product-selected': productSelected, invalid }" :style="{ strokeWidth: (selected ? 2 : 1.3) * (strokeScale ?? 1), stroke: selected && highlightColor ? highlightColor : undefined }">
    <template v-if="ring">
      <path :d="ring.body" fill-rule="evenodd" />
      <path :d="ring.seams" fill="none" />
    </template>
    <g v-else-if="tableLinework" :data-table-detail="referenceCode || item.templateId" :transform="`scale(${w / 100} ${d / 100})`">
      <path :d="tableLinework.outline || referencePaths?.[0]" />
      <path v-if="tableLinework.support" class="table-support" :d="tableLinework.support" />
      <path class="table-feature" :d="tableLinework.feature" />
    </g>
    <g v-else-if="referencePaths" :data-reference-furniture="referenceCode" :transform="`scale(${w / 100} ${d / 100})`">
      <g v-if="productSelected" stroke="none" pointer-events="none">
        <path v-for="(path, index) in referenceFillPaths" :key="'fill-' + index" :d="path" />
      </g>
      <rect width="100" height="100" fill="transparent" stroke="none" />
      <path v-for="(path, index) in referencePaths" :key="index" :d="path" fill="none" />
    </g>
    <template v-else-if="yDesk">
      <path :d="yDeskPath" />
      <line v-for="(seam, index) in yDesk.seams" :key="'y-seam-' + index"
        :x1="seam[0][0]" :y1="seam[0][1]" :x2="seam[1][0]" :y2="seam[1][1]"
        fill="none" stroke-dasharray="70 55" />
      <g v-if="showSeat" class="layout-seat" fill="none">
        <g v-for="(seat, index) in ySeats" :key="'y-seat-' + index">
          <ellipse :cx="seat.cx" :cy="seat.cy" :rx="seat.rx" :ry="seat.ry" />
          <path :d="`M ${seat.cx - seat.rx * 0.7} ${seat.cy + seat.ry * 0.45} Q ${seat.cx} ${seat.cy + seat.ry} ${seat.cx + seat.rx * 0.7} ${seat.cy + seat.ry * 0.45}`" />
        </g>
      </g>
    </template>
    <template v-else-if="template.kind === 'pair-desk'">
      <template v-if="lPairDesk">
        <path :d="lPairPath" />
        <g fill="none" stroke-dasharray="70 55">
          <line v-if="lPairHorizontal" :x1="w / 2" y1="0" :x2="w / 2" :y2="d" />
          <line v-else x1="0" :y1="lPairHalf" :x2="w" :y2="lPairHalf" />
        </g>
        <rect v-if="lPairHorizontal" class="reference-guide" :x="w / 2 - lPairWing" y="0" :width="lPairWing * 2" :height="d" />
        <rect v-else class="reference-guide" x="0" :y="lPairHalf - lPairDesktopDepth" :width="panelWidth" :height="lPairDesktopDepth * 2" />
      </template>
      <template v-else>
        <rect x="0" y="0" :width="w" :height="d" />
        <g fill="none" stroke-dasharray="70 55">
          <line :x1="0" :y1="d / 2" :x2="pairCabinetX" :y2="d / 2" />
        </g>
        <g class="pair-desk-cabinet" fill="none">
          <line :x1="pairCabinetX" y1="0" :x2="pairCabinetX" :y2="d" />
          <line :x1="w" y1="0" :x2="pairCabinetX" :y2="d / 2" />
          <line :x1="w" :y1="d" :x2="pairCabinetX" :y2="d / 2" />
        </g>
      </template>
      <g v-if="showSeat" class="layout-seat" fill="none">
        <g v-for="(seat, index) in centerCabinetSeats" :key="'pair-seat-' + index">
          <ellipse :cx="seat.cx" :cy="seat.cy" :rx="seat.rx" :ry="seat.ry" />
          <path v-if="seat.top"
            :d="`M ${seat.cx - seat.rx * 0.7} ${seat.cy - seat.ry * 0.45} Q ${seat.cx} ${seat.cy - seat.ry} ${seat.cx + seat.rx * 0.7} ${seat.cy - seat.ry * 0.45}`" />
          <path v-else
            :d="`M ${seat.cx - seat.rx * 0.7} ${seat.cy + seat.ry * 0.45} Q ${seat.cx} ${seat.cy + seat.ry} ${seat.cx + seat.rx * 0.7} ${seat.cy + seat.ry * 0.45}`" />
        </g>
      </g>
    </template>
    <template v-else-if="template.kind === 'four-desk'">
      <rect x="0" y="0" :width="w" :height="d" />
      <g fill="none" stroke-dasharray="70 55">
        <line :x1="0" :y1="d / 2" :x2="centerCabinetX" :y2="d / 2" />
        <line :x1="centerCabinetX + centerCabinetWidth" :y1="d / 2" :x2="w" :y2="d / 2" />
      </g>
      <g :class="centerCabinetHidden ? 'four-desk-hidden-cabinet' : 'four-desk-cabinet'" fill="none">
        <line :x1="centerCabinetX" y1="0" :x2="centerCabinetX" :y2="d" />
        <line :x1="centerCabinetX + centerCabinetWidth" y1="0" :x2="centerCabinetX + centerCabinetWidth" :y2="d" />
        <line :x1="centerCabinetX + centerCabinetWidth" y1="0" :x2="centerCabinetX" :y2="d / 2" />
        <line :x1="centerCabinetX + centerCabinetWidth" :y1="d" :x2="centerCabinetX" :y2="d / 2" />
      </g>
      <g v-if="showSeat" class="layout-seat" fill="none">
        <g v-for="(seat, index) in centerCabinetSeats" :key="'row-seat-' + index">
          <ellipse :cx="seat.cx" :cy="seat.cy" :rx="seat.rx" :ry="seat.ry" />
          <path v-if="seat.top"
            :d="`M ${seat.cx - seat.rx * 0.7} ${seat.cy - seat.ry * 0.45} Q ${seat.cx} ${seat.cy - seat.ry} ${seat.cx + seat.rx * 0.7} ${seat.cy - seat.ry * 0.45}`" />
          <path v-else
            :d="`M ${seat.cx - seat.rx * 0.7} ${seat.cy + seat.ry * 0.45} Q ${seat.cx} ${seat.cy + seat.ry} ${seat.cx + seat.rx * 0.7} ${seat.cy + seat.ry * 0.45}`" />
        </g>
      </g>
    </template>
    <template v-else-if="isReferenceStraightDesk">
      <rect x="0" y="0" :width="w" :height="d" />
      <rect v-if="rightPanel" class="reference-guide" :x="w - panelWidth" y="0" :width="panelWidth" :height="d" />
      <rect v-if="leftPanel" class="reference-guide" x="0" y="0" :width="panelWidth" :height="d" />
      <g v-if="showSeat" class="layout-seat" fill="none">
        <ellipse :cx="w * 0.39" :cy="d + 290" :rx="Math.min(250, w * 0.21)" ry="220" />
        <path :d="`M ${w * 0.39 - Math.min(250, w * 0.21) * 0.7} ${d + 290 + 220 * 0.45} Q ${w * 0.39} ${d + 290 + 220} ${w * 0.39 + Math.min(250, w * 0.21) * 0.7} ${d + 290 + 220 * 0.45}`" />
      </g>
    </template>
    <template v-else-if="isReferenceLDesk">
      <path
        v-if="template.kind === 'rounded-l-desk'"
        :d="`M 0 0 H ${w} V ${d} H ${w - wing} V ${desktopDepth + innerRadius} Q ${w - wing} ${desktopDepth} ${w - wing - innerRadius} ${desktopDepth} H 0 Z`"
      />
      <path v-else :d="`M 0 0 H ${w} V ${d} H ${w - wing} V ${desktopDepth} H 0 Z`" />
      <rect v-if="rightPanel" class="reference-guide" :x="w - panelWidth" y="0" :width="panelWidth" :height="desktopDepth" />
      <rect v-if="leftPanel" class="reference-guide" x="0" y="0" :width="panelWidth" :height="desktopDepth" />
      <g v-if="showSeat" class="layout-seat" fill="none">
        <ellipse :cx="seatX" :cy="seatY" :rx="seatRx" :ry="seatRy" />
        <path :d="`M ${seatX - seatRx * 0.7} ${seatY + seatRy * 0.45} Q ${seatX} ${seatY + seatRy} ${seatX + seatRx * 0.7} ${seatY + seatRy * 0.45}`" />
      </g>
    </template>
    <template v-else-if="template.kind === 'l-desk'">
      <path :d="`M 0 0 H ${w} V ${wing} H ${wing} V ${d} H 0 Z`" />
      <line :x1="wing" :y1="wing * 0.45" :x2="w - wing * 0.3" :y2="wing * 0.45" />
    </template>
    <template v-else-if="template.kind === 'u-desk'">
      <path :d="`M 0 0 H ${w} V ${d} H ${w - wing} V ${wing} H ${wing} V ${d} H 0 Z`" />
      <line :x1="wing" :y1="wing * 0.45" :x2="w - wing" :y2="wing * 0.45" />
    </template>
    <template v-else-if="template.kind === 'chair'">
      <g :transform="`scale(${w / 100} ${d / 100})`" :data-chair-glyph="template.id">
        <template v-if="template.id === 'chair-office'">
          <path d="M 50 52 L 50 8 M 50 52 L 5 45 M 50 52 L 18 90 M 50 52 L 82 90 M 50 52 L 95 45" fill="none" />
          <rect x="22" y="21" width="56" height="54" rx="11" />
          <path d="M 23 65 Q 23 82 50 85 Q 77 82 77 65" />
          <path d="M 14 33 V 62 M 86 33 V 62" fill="none" stroke-linecap="round" />
          <circle v-for="[x, y] in [[50, 8], [5, 45], [18, 90], [82, 90], [95, 45]]" :key="x" :cx="x" :cy="y" r="3" />
        </template>
        <template v-else-if="template.id === 'chair-meeting'">
          <path d="M 23 17 H 77 L 82 70 H 18 Z" />
          <path d="M 23 70 L 19 83 M 77 70 L 81 83" fill="none" />
          <rect x="17" y="73" width="66" height="12" rx="3" />
        </template>
        <template v-else-if="template.id === 'chair-visitor'">
          <path d="M 12 71 V 24 Q 12 13 23 13 H 77 Q 88 13 88 24 V 71" fill="none" />
          <rect x="24" y="20" width="52" height="51" rx="5" />
          <path d="M 23 66 Q 50 73 77 66 V 82 Q 50 92 23 82 Z" />
        </template>
        <template v-else-if="template.id === 'chair-lounge'">
          <path d="M 7 36 Q 7 14 30 13 Q 50 21 70 13 Q 93 14 93 36 V 65 Q 93 90 68 92 H 32 Q 7 90 7 65 Z" />
          <path d="M 22 32 Q 50 24 78 32 V 62 Q 78 77 50 77 Q 22 77 22 62 Z" />
          <path d="M 10 48 L 22 44 M 90 48 L 78 44" fill="none" />
        </template>
        <template v-else-if="template.id === 'chair-bar'">
          <circle cx="50" cy="50" r="41" />
          <path d="M 20 24 L 80 76 M 80 24 L 20 76" fill="none" />
          <circle cx="50" cy="50" r="29" />
        </template>
        <template v-else-if="template.id === 'chair-executive'">
          <path d="M 50 49 L 50 5 M 50 49 L 7 52 M 50 49 L 20 94 M 50 49 L 80 94 M 50 49 L 93 52" fill="none" />
          <path d="M 20 20 Q 50 10 80 20 L 75 57 H 25 Z" />
          <path d="M 23 53 L 18 75 Q 34 87 50 81 Q 66 87 82 75 L 77 53 Z" />
          <path d="M 29 73 Q 50 65 71 73" fill="none" />
          <rect x="31" y="77" width="38" height="13" rx="6" />
          <rect x="7" y="33" width="12" height="32" rx="5" />
          <rect x="81" y="33" width="12" height="32" rx="5" />
        </template>
        <rect v-else x="15" y="15" width="70" height="70" rx="12" />
      </g>
    </template>
    <template v-else-if="template.kind === 'round-table' || template.kind === 'plant'">
      <ellipse :cx="w / 2" :cy="d / 2" :rx="w / 2" :ry="d / 2" />
      <ellipse v-if="template.kind === 'plant'" :cx="w / 2" :cy="d / 2" :rx="w * 0.22" :ry="d * 0.22" />
      <line v-if="template.kind === 'plant'" :x1="w * 0.23" :y1="d * 0.3" :x2="w * 0.77" :y2="d * 0.7" />
    </template>
    <template v-else-if="template.kind === 'oval-table'">
      <ellipse :cx="w / 2" :cy="d / 2" :rx="w / 2" :ry="d / 2" />
      <rect :x="w * 0.43" :y="d * 0.45" :width="w * 0.14" :height="d * 0.1" rx="10" />
    </template>
    <template v-else-if="item.templateId === 'sofa-curved'">
      <path :d="`M ${0.053899*w} ${0.278621*d} A ${0.927342*w} ${2.259542*d} 0 0 1 ${0.946101*w} ${0.278621*d} A ${0.103862*w} ${0.253069*d} 0 0 1 ${0.980164*w} ${0.649234*d} L ${0.900846*w} ${0.915241*d} A ${0.084388*w} ${0.205618*d} 0 0 1 ${0.791732*w} ${0.974314*d} A ${0.602773*w} ${1.468702*d} 0 0 0 ${0.208268*w} ${0.974314*d} A ${0.084388*w} ${0.205618*d} 0 0 1 ${0.099154*w} ${0.915241*d} L ${0.019836*w} ${0.649234*d} A ${0.103862*w} ${0.253069*d} 0 0 1 ${0.053899*w} ${0.278621*d} Z`" />
      <path :d="`M ${0.216889*w} ${0.341724*d} A ${0.836463*w} ${2.038107*d} 0 0 1 ${0.783111*w} ${0.341724*d} A ${0.054008*w} ${0.131596*d} 0 0 1 ${0.814269*w} ${0.518534*d} L ${0.774016*w} ${0.74153*d} A ${0.054008*w} ${0.131596*d} 0 0 1 ${0.706813*w} ${0.812822*d} A ${0.628738*w} ${1.531969*d} 0 0 0 ${0.293187*w} ${0.812822*d} A ${0.054008*w} ${0.131596*d} 0 0 1 ${0.225984*w} ${0.74153*d} L ${0.185731*w} ${0.518534*d} A ${0.054008*w} ${0.131596*d} 0 0 1 ${0.216889*w} ${0.341724*d} Z`" />
      <path :d="`M ${0.384835*w} ${0.240845*d} L ${0.413434*w} ${0.742162*d} M ${0.615165*w} ${0.240845*d} L ${0.586566*w} ${0.742162*d}`" fill="none" />
    </template>
    <template v-else-if="ringSofaBooth">
      <g v-for="(arc, index) in ringSofaBooth.arcs" :key="`ring-sofa-${index}`">
        <path :d="arc.outer" />
        <path :d="arc.backrest" fill="none" />
        <path :d="arc.dividers" fill="none" />
      </g>
      <ellipse :cx="ringSofaBooth.cx" :cy="ringSofaBooth.cy" :rx="ringSofaBooth.rxTbl" :ry="ringSofaBooth.ryTbl" />
      <ellipse :cx="ringSofaBooth.cx" :cy="ringSofaBooth.cy" :rx="ringSofaBooth.rxTblIn" :ry="ringSofaBooth.ryTblIn" fill="none" />
    </template>
    <template v-else-if="item.templateId === 'bed-double'">
      <rect x="0" y="0" :width="w" :height="d" :rx="Math.min(w, d) * 0.028" />
      <path
        :d="`M ${w * 0.032} ${d * 0.104} L ${w * 0.032} ${d * 0.962} L ${w * 0.968} ${d * 0.962} L ${w * 0.968} ${d * 0.104}`"
        fill="none" stroke-opacity="0.7"
      />
      <rect :x="w * 0.032" :y="d * 0.026" :width="w * 0.936" :height="d * 0.06" :rx="Math.min(w, d) * 0.012" />
      <rect :x="w * 0.082" :y="d * 0.114" :width="w * 0.384" :height="d * 0.168" :rx="Math.min(w, d) * 0.024" />
      <rect :x="w * 0.534" :y="d * 0.114" :width="w * 0.384" :height="d * 0.168" :rx="Math.min(w, d) * 0.024" />
      <line x1="0" :y1="d * 0.338" :x2="w" :y2="d * 0.338" />
      <line :x1="w * 0.032" :y1="d * 0.366" :x2="w * 0.968" :y2="d * 0.366" stroke-opacity="0.7" />
      <path
        :d="`M ${w * 0.032} ${d * 0.4} L ${w * 0.082} ${d * 0.366} M ${w * 0.968} ${d * 0.4} L ${w * 0.918} ${d * 0.366}`"
        fill="none"
      />
    </template>
    <template v-else-if="item.templateId === 'bed-single'">
      <rect x="0" y="0" :width="w" :height="d" :rx="Math.min(w, d) * 0.028" />
      <path
        :d="`M ${w * 0.032} ${d * 0.104} L ${w * 0.032} ${d * 0.962} L ${w * 0.968} ${d * 0.962} L ${w * 0.968} ${d * 0.104}`"
        fill="none" stroke-opacity="0.7"
      />
      <rect :x="w * 0.032" :y="d * 0.026" :width="w * 0.936" :height="d * 0.06" :rx="Math.min(w, d) * 0.012" />
      <rect :x="w * 0.22" :y="d * 0.114" :width="w * 0.56" :height="d * 0.168" :rx="Math.min(w, d) * 0.036" />
      <line x1="0" :y1="d * 0.345" :x2="w" :y2="d * 0.345" />
      <path
        :d="`M ${w * 0.032} ${d * 0.395} L ${w * 0.098} ${d * 0.345} M ${w * 0.968} ${d * 0.395} L ${w * 0.902} ${d * 0.345}`"
        fill="none"
      />
    </template>
    <template v-else-if="item.templateId === 'counter-island-bar'">
      <rect x="0" y="0" :width="w" :height="d" :rx="Math.min(w, d) / 2" />
      <rect
        :x="Math.min(w, d) * 0.07" :y="Math.min(w, d) * 0.07"
        :width="w - Math.min(w, d) * 0.14" :height="d - Math.min(w, d) * 0.14"
        :rx="Math.min(w, d) * 0.43" fill="none" stroke-opacity="0.7"
      />
      <g :transform="`translate(${w * 0.65} ${d * 0.54})`">
        <rect
          :x="-Math.min(d * 0.38, w * 0.15) - d * 0.025" :y="-Math.min(d * 0.36, w * 0.18) / 2"
          :width="Math.min(d * 0.38, w * 0.15)" :height="Math.min(d * 0.36, w * 0.18)"
          :rx="d * 0.03"
        />
        <rect
          :x="d * 0.025" :y="-Math.min(d * 0.36, w * 0.18) / 2"
          :width="Math.min(d * 0.38, w * 0.15)" :height="Math.min(d * 0.36, w * 0.18)"
          :rx="d * 0.03"
        />
        <circle cx="0" :cy="-Math.min(d * 0.36, w * 0.18) / 2 - d * 0.042" :r="d * 0.021" />
        <path
          :d="`M 0 ${-Math.min(d * 0.36, w * 0.18) / 2 - d * 0.021} V ${-Math.min(d * 0.36, w * 0.18) / 2 + d * 0.045}`"
          fill="none" stroke-linecap="round"
        />
      </g>
    </template>
    <template v-else-if="template.kind === 'sofa'">
      <rect :x="0" :y="0" :width="w" :height="d" :rx="Math.min(w, d) * 0.12" />
      <line :x1="w * 0.08" :y1="d * 0.76" :x2="w * 0.92" :y2="d * 0.76" />
      <line v-for="index in sofaSeats - 1" :key="index" :x1="w * index / sofaSeats" :y1="d * 0.12" :x2="w * index / sofaSeats" :y2="d * 0.76" />
      <line :x1="w * 0.08" :y1="d * 0.12" :x2="w * 0.08" :y2="d * 0.76" />
      <line :x1="w * 0.92" :y1="d * 0.12" :x2="w * 0.92" :y2="d * 0.76" />
    </template>
    <template v-else-if="template.kind === 'cabinet' && isReferenceCabinet">
      <rect x="0" y="0" :width="w" :height="d" />
      <line
        v-for="index in cabinetModuleCount - 1" :key="`divider-${index}`"
        :x1="w * index / cabinetModuleCount" y1="0" :x2="w * index / cabinetModuleCount" :y2="d"
      />
      <template v-for="index in cabinetModuleCount" :key="`module-${index}`">
        <path
          v-if="item.templateId === 'cabinet-low'"
          :d="`M ${w * (index - 1) / cabinetModuleCount} 0 L ${w * (index - 0.5) / cabinetModuleCount} ${d} L ${w * index / cabinetModuleCount} 0`"
        />
        <line
          v-else-if="item.templateId === 'cabinet-short'"
          :x1="w * (index - 1) / cabinetModuleCount" y1="0" :x2="w * index / cabinetModuleCount" :y2="d"
        />
        <path
          v-else
          :d="`M ${w * (index - 1) / cabinetModuleCount} 0 L ${w * index / cabinetModuleCount} ${d} M ${w * index / cabinetModuleCount} 0 L ${w * (index - 1) / cabinetModuleCount} ${d}`"
        />
      </template>
    </template>
    <template v-else>
      <rect :x="0" :y="0" :width="w" :height="d" :rx="template.kind === 'table' ? Math.min(w, d) * 0.06 : 0" />
      <template v-if="template.kind === 'desk' || template.kind === 'counter'">
        <line :x1="w * 0.05" :y1="d * 0.18" :x2="w * 0.95" :y2="d * 0.18" />
        <rect v-if="template.kind === 'desk'" :x="w * 0.43" :y="d * 0.35" :width="w * 0.14" :height="d * 0.16" rx="8" />
      </template>
      <template v-else-if="template.kind === 'cabinet'">
        <line :x1="w / 2" :y1="0" :x2="w / 2" :y2="d" />
        <line :x1="w * 0.18" :y1="d * 0.72" :x2="w * 0.31" :y2="d * 0.72" />
        <line :x1="w * 0.69" :y1="d * 0.72" :x2="w * 0.82" :y2="d * 0.72" />
      </template>
      <template v-else-if="template.kind === 'device'">
        <rect :x="w * 0.2" :y="d * 0.18" :width="w * 0.6" :height="d * 0.25" />
        <line :x1="w * 0.16" :y1="d * 0.7" :x2="w * 0.84" :y2="d * 0.7" />
      </template>
      <line v-else-if="template.kind === 'wall'" :x1="w * 0.08" :y1="d / 2" :x2="w * 0.92" :y2="d / 2" />
      <rect v-else-if="template.kind === 'table'" :x="w * 0.43" :y="d * 0.43" :width="w * 0.14" :height="d * 0.14" rx="8" />
    </template>
    <g v-if="showSeat && referenceCode === 'T15'" class="reference-guide" pointer-events="none">
      <circle v-for="(point, index) in [[w / 4, -300], [w * 3 / 4, -300], [w / 4, d + 300], [w * 3 / 4, d + 300], [-300, d / 2], [w + 300, d / 2]]" :key="index" :cx="point[0]" :cy="point[1]" :r="Math.min(230, w / 5, d / 3)" />
    </g>
  </g>
</template>

<style scoped>
.manual-furniture-glyph { fill: #fff; stroke: #78736d; stroke-width: 1.3; stroke-linejoin: round; vector-effect: non-scaling-stroke; cursor: move; }
.manual-furniture-glyph :is(rect, path, ellipse, line, circle) { vector-effect: non-scaling-stroke; }
.manual-furniture-glyph .reference-guide { fill: none; stroke-dasharray: 4 3; }
.manual-furniture-glyph .four-desk-cabinet { fill: none; }
.manual-furniture-glyph .four-desk-hidden-cabinet { fill: none; stroke-dasharray: 70 45; }
.manual-furniture-glyph .pair-desk-cabinet { fill: none; stroke-dasharray: 70 45; }
.manual-furniture-glyph .table-feature { fill: none; stroke-opacity: 0.85; stroke-linecap: round; }
.manual-furniture-glyph .table-support { fill: none; stroke-opacity: 0.6; stroke-dasharray: 3 2; }
.manual-furniture-glyph.product-selected { fill: var(--color-accent-tint); fill-opacity: 1; }
.manual-furniture-glyph.selected { stroke: #306fcb; stroke-width: 2; }
.manual-furniture-glyph.invalid { stroke: #c45c4c; }
</style>
