import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
const cache = new Map()
async function load(path) {
  if (cache.has(path.href)) return cache.get(path.href)
  let source = stripTypeScriptTypes(await readFile(path, 'utf8'))
  const imports = [...source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)]
  for (const match of imports) {
    const spec = match[1]
    if (spec === 'polygon-clipping') {
      source = source.replaceAll(`'${spec}'`, `'${new URL('../node_modules/polygon-clipping/dist/polygon-clipping.esm.js', import.meta.url).href}'`)
      continue
    }
    if (!spec.startsWith('.') && !spec.startsWith('~/')) continue
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'), spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}
const { clipRectToRingRects } = await import(await load(new URL('../app/utils/spatial/geometry.ts', import.meta.url)))
const { channelRects, axisSegments, clampChannelsToZone, validateChannels, channelTravelSpan, channelTravelDeltaRange, shiftChannelTravel, clampChannelTravelEndpoint, channelPlacementAt, duplicateChannelPlacement } = await import(await load(new URL('../app/utils/layoutChannels.ts', import.meta.url)))
const { doorClearanceObstacle } = await import(await load(new URL('../app/utils/spatial/obstacles.ts', import.meta.url)))
const { channelEgressHints, MIN_PASSAGE_MM } = await import(await load(new URL('../app/utils/channelEgress.ts', import.meta.url)))

const rect = (x, y, w, h) => ({ x, y, w, h })
// 矩形空间：裁剪输出与输入逐值一致（回归基线）。
const room = [[0, 0], [6000, 0], [6000, 4000], [0, 4000]]
assert.deepEqual(clipRectToRingRects(rect(1000, 0, 900, 4000), room), [rect(1000, 0, 900, 4000)], 'rect room keeps band identical')
// U 形（顶部中间缺角 x∈[2500,4500], y∈[0,2000]）。
const uRing = [[0, 0], [2500, 0], [2500, 2000], [4500, 2000], [4500, 0], [7000, 0], [7000, 5000], [0, 5000]]
assert.deepEqual(clipRectToRingRects(rect(3000, 0, 900, 5000), uRing), [rect(3000, 2000, 900, 3000)], 'vertical band over notch starts below notch')
assert.deepEqual(clipRectToRingRects(rect(0, 500, 7000, 900), uRing), [rect(0, 500, 2500, 900), rect(4500, 500, 2500, 900)], 'horizontal band across notch splits into two segments')
// L 形（右下缺角 x>3000, y>1000）。
const lRing = [[0, 0], [6000, 0], [6000, 1000], [3000, 1000], [3000, 4000], [0, 4000]]
assert.deepEqual(clipRectToRingRects(rect(4000, 0, 900, 4000), lRing), [rect(4000, 0, 900, 1000)], 'L notch truncates band to top arm')
assert.deepEqual(clipRectToRingRects(rect(1000, 0, 900, 4000), lRing), [rect(1000, 0, 900, 4000)], 'band inside solid leg stays full depth')
// 完全落在多边形外 / 无效输入。
assert.deepEqual(clipRectToRingRects(rect(4000, 1500, 900, 2000), lRing), [], 'band fully in missing corner yields nothing')
assert.deepEqual(clipRectToRingRects(rect(0, 0, 0, 100), room), [], 'degenerate rect')
assert.deepEqual(clipRectToRingRects(rect(0, 0, 100, 100), [[0, 0], [1, 1]]), [], 'degenerate ring')

// channelRects：矩形空间与旧行为一致（含净距包围盒钳制）。
const rectZone = { id: 'Z', reviewUnit: 'mm', polygon: room, x: 0, y: 0, w: 6000, h: 4000 }
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900 }]), [rect(1000, 0, 900, 4000)])
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 100, widthMm: 900, clearanceMm: 300 }]), [rect(0, 0, 1300, 4000)], 'clearance clipped by bbox')
// 凹形空间：一条通道输出多段 / 截断。
const uZone = { id: 'Z', reviewUnit: 'mm', polygon: uRing, x: 0, y: 0, w: 7000, h: 5000 }
assert.deepEqual(channelRects(uZone, [{ id: 'c', orientation: 'vertical', offsetMm: 3000, widthMm: 900 }]), [rect(3000, 2000, 900, 3000)], 'channel clipped by notch')
assert.deepEqual(channelRects(uZone, [{ id: 'c', orientation: 'horizontal', offsetMm: 500, widthMm: 900 }]), [rect(0, 500, 2500, 900), rect(4500, 500, 2500, 900)], 'horizontal channel splits at notch')
// fromSecondRow 先于多边形裁剪应用。
assert.deepEqual(channelRects(uZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, fromSecondRow: true }], 1200), [rect(1000, 1200, 900, 3800)], 'fromSecondRow shifts start before clipping')
// 无多边形数据退化为包围盒单矩形。
const legacyZone = { id: 'Z', reviewUnit: 'mm', x: 0, y: 0, w: 6000, h: 4000 }
assert.deepEqual(channelRects(legacyZone, [{ id: 'c', orientation: 'horizontal', offsetMm: 1500, widthMm: 900 }]), [rect(0, 1500, 6000, 900)], 'no polygon falls back to bbox band')

// 复制放置：保留全部规则字段，以指针为中心移动；有限通道保留沿走向长度。
const copySource = { id: 'source', orientation: 'vertical', offsetMm: 1000, widthMm: 900, clearanceMm: 100, startMm: 500, endMm: 2500, fromSecondRow: true }
assert.deepEqual(channelPlacementAt(rectZone, copySource, { x: 3000, y: 2000 }), {
  ...copySource, offsetMm: 2550, startMm: 1000, endMm: 3000,
})
assert.deepEqual(channelPlacementAt(rectZone, copySource, { x: -500, y: -500 }), {
  ...copySource, offsetMm: 100, startMm: undefined, endMm: 2000,
}, '复制预览在左上将禁放带与有限走向钳制到边界')
assert.deepEqual(channelPlacementAt(rectZone, copySource, { x: 99999, y: 99999 }), {
  ...copySource, offsetMm: 5000, startMm: 2000, endMm: undefined,
}, '复制预览在右下钳制到边界')
assert.deepEqual(channelPlacementAt(rectZone, { id: 'h', orientation: 'horizontal', offsetMm: 500, widthMm: 900 }, { x: 100, y: 2000 }), {
  id: 'h', orientation: 'horizontal', offsetMm: 1550, widthMm: 900,
}, '贯通的横向通道保持贯通')
assert.equal(channelPlacementAt(rectZone, { ...copySource, widthMm: 7000 }, { x: 3000, y: 2000 }), null, '禁放带无法容纳时拒绝预览')
assert.equal(channelPlacementAt(rectZone, copySource, { x: Number.NaN, y: 2000 }), null, '非有限坐标拒绝预览')
assert.equal(duplicateChannelPlacement(rectZone, [copySource], { ...copySource, id: 'new-id' }), true, 'ID 不影响完全重合判断')
assert.equal(duplicateChannelPlacement(rectZone, [{ ...copySource, clearanceMm: 0 }], { ...copySource, clearanceMm: undefined }), true, '净距缺省与 0 等价')
assert.equal(duplicateChannelPlacement(rectZone, [copySource], { ...copySource, offsetMm: 1001 }), false, '位置变化后可再次放置')
// 显式端点填到房间两端与留空贯通等价：查重前统一换算为实际起止位置（PR #55 评审）。
const explicitFullSpan = { ...copySource, startMm: 0, endMm: 4000 }
assert.equal(duplicateChannelPlacement(rectZone, [explicitFullSpan], { ...copySource, startMm: undefined, endMm: undefined, id: 'new-id' }), true, '显式边界端点与留空端点判定为同一通道')
assert.equal(duplicateChannelPlacement(rectZone, [{ ...copySource, startMm: 0 }], { ...copySource, startMm: undefined, id: 'new-id' }), true, '单端显式边界与留空等价')
assert.equal(duplicateChannelPlacement(rectZone, [explicitFullSpan], { ...copySource, startMm: undefined, endMm: 2000, id: 'new-id' }), false, '实际起止不同不判重复')

// 带小数的识别轮廓在两侧边界使用同一预览、查重与保存坐标。
const fractionalZone = { ...rectZone, polygon: [[0.4, 0.25], [6000.6, 0.25], [6000.6, 4000.75], [0.4, 4000.75]] }
const fullChannel = { id: 'fractional', orientation: 'vertical', widthMm: 900 }
for (const [pointerX, offsetMm] of [[0, 0.4], [6000, 5100.6]]) {
  const existing = { ...fullChannel, offsetMm }
  const preview = channelPlacementAt(fractionalZone, existing, { x: pointerX, y: 2000 })
  assert.equal(preview.offsetMm, offsetMm)
  assert.deepEqual(clampChannelsToZone(fractionalZone, [preview]), [preview])
  assert.equal(duplicateChannelPlacement(fractionalZone, [existing], preview), true)
}
const finiteChannel = { ...fullChannel, offsetMm: 1000, startMm: 100.25, endMm: 2200.75 }
const nearStart = channelPlacementAt(fractionalZone, finiteChannel, { x: 3000, y: 0 })
const nearEnd = channelPlacementAt(fractionalZone, finiteChannel, { x: 3000, y: 4001 })
assert.equal(nearStart.startMm, undefined)
assert.equal(nearStart.endMm - 0.25, 2100.5)
assert.equal(nearEnd.endMm, undefined)
assert.equal(4000.75 - nearEnd.startMm, 2100.5)

// axisSegments 仍按未裁剪禁放带全轴切段（LAYOUT-027 定稿语义）。
assert.deepEqual(axisSegments(0, 6000, 300, [{ offsetMm: 2500, widthMm: 900 }]), [{ start: 300, length: 2200 }, { start: 3400, length: 2300 }])
assert.deepEqual(axisSegments(0, 6000, 300, [{ offsetMm: 2500, widthMm: 900, clearanceMm: 200 }]), [{ start: 300, length: 2000 }, { start: 3600, length: 2100 }], 'clearance widens the cut')
// 端点留断（LAYOUT-028）：startMm/endMm 收窄走向范围，缺省贯通；越界自动按包围盒收敛。
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, startMm: 1500, endMm: 3000 }]), [rect(1000, 1500, 900, 1500)], 'vertical endpoints bound the span')
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'horizontal', offsetMm: 1000, widthMm: 900, startMm: 2000 }]), [rect(2000, 1000, 4000, 900)], 'horizontal start only, open end')
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, startMm: -500, endMm: 99000 }]), [rect(1000, 0, 900, 4000)], 'out-of-range endpoints clamp to bbox')
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, startMm: 3000, endMm: 3000 }]), [], 'empty span yields no band')
// 端点与二排起取交集：startMm 更靠下时保持 startMm。
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, fromSecondRow: true, startMm: 2000 }], 1200), [rect(1000, 2000, 900, 2000)], 'startMm wins when deeper than first block')
assert.deepEqual(channelRects(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, fromSecondRow: true, endMm: 3000 }], 1200), [rect(1000, 1200, 900, 1800)], 'fromSecondRow shifts start, endMm bounds the end')
// 端点与多边形裁剪叠加：先收窄再裁剪。
assert.deepEqual(channelRects(uZone, [{ id: 'c', orientation: 'vertical', offsetMm: 3000, widthMm: 900, endMm: 4500 }]), [rect(3000, 2000, 900, 2500)], 'endpoints compose with polygon clipping')
assert.equal(validateChannels(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, startMm: 3000, endMm: 2000 }]), '通道起点必须小于终点')
assert.equal(validateChannels(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, startMm: NaN }]), '通道起点必须是有效毫米数')
// clamp/validate 基本行为保持。
assert.deepEqual(clampChannelsToZone(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: -500, widthMm: 900 }])[0].offsetMm, 0)
assert.equal(validateChannels(rectZone, [{ id: 'c', orientation: 'vertical', offsetMm: 9000, widthMm: 900 }]), '纵向通道不在空间范围内，请调整位置')

// 通道-入口/疏散联动提示（LAYOUT-029，提示级不拦截）。门洞净空存储坐标 Y 向上（mm 空间读取时翻转）。
const egressRoom = [[0, 0], [8000, 0], [8000, 6000], [0, 6000]]
const egressZone = { id: 'Z', reviewUnit: 'mm', polygon: egressRoom, x: 0, y: 0, w: 8000, h: 6000 }
const egressChannel = [{ id: 'c', orientation: 'vertical', offsetMm: 4000, widthMm: 900 }] // 带 x[4000,4900] 全深
// 无门洞净空标注：只提示未核验。
assert.deepEqual(channelEgressHints(egressZone, egressChannel, []), ['未标注门洞净空（入口）：通道与入口的连通未核验，可在空间核对中补充标注'])
// 门在下墙（存储铰链 y=-6000 → 画布 y=6000），与通道下端头衔接：无提示。
const doorBottom = doorClearanceObstacle('Z', { x: 4400, y: -6000 }, { x: 5300, y: -5100 })
assert.deepEqual(channelEgressHints({ ...egressZone, obstacles: [doorBottom] }, egressChannel, []), [], 'channel end linked to door gives no hint')
// 门在左下角远离通道：两端都未衔接。
const doorFar = doorClearanceObstacle('Z', { x: 100, y: -6000 }, { x: 1000, y: -5100 })
assert.equal(channelEgressHints({ ...egressZone, obstacles: [doorFar] }, egressChannel, []).length, 1, 'door out of reach warns')
assert.match(channelEgressHints({ ...egressZone, obstacles: [doorFar] }, egressChannel, [])[0], /两端都未衔接/)
// 衔接走廊被家具挤占到净宽不足：走廊 x[4000,5300]×y[5100,6000]，纵向家具贯穿走廊全高。
const blocker = { id: 'F', zoneId: 'Z', x: 4600, y: 5000, w: 100, h: 1200, rotation: 0 }
const blockedHints = channelEgressHints({ ...egressZone, obstacles: [doorBottom] }, egressChannel, [blocker])
assert.equal(blockedHints.length, 1, 'corridor blocked warns')
assert.match(blockedHints[0], new RegExp(`净宽不足 ${MIN_PASSAGE_MM}mm`))
// 家具只占走廊一角、剩余净宽 ≥ 阈值：不提示。
const partial = { id: 'F', zoneId: 'Z', x: 4600, y: 5100, w: 100, h: 300, rotation: 0 }
assert.deepEqual(channelEgressHints({ ...egressZone, obstacles: [doorBottom] }, egressChannel, [partial]), [], 'partial blockage above threshold stays silent')
// 端点留断（028）：通道下端止于 y=3000，门在下墙 → 未衔接。
assert.match(channelEgressHints({ ...egressZone, obstacles: [doorBottom] }, [{ ...egressChannel[0], endMm: 3000 }], [])[0] || '', /两端都未衔接/, 'end-break channel away from door warns')
// 横向通道：门在左墙（存储铰链 (0,-3400) → 画布 (0,3400)），与左端头衔接；走廊被禁放区截断时提示。
const doorLeft = doorClearanceObstacle('Z', { x: 0, y: -3400 }, { x: 900, y: -2500 })
const hChannel = [{ id: 'h', orientation: 'horizontal', offsetMm: 3000, widthMm: 900 }]
assert.deepEqual(channelEgressHints({ ...egressZone, obstacles: [doorLeft] }, hChannel, []), [], 'horizontal channel linked to left wall door')
const legacyBlock = { ...egressZone, obstacles: [doorLeft], layoutPreferences: { exclusions: [{ id: 'E', label: '禁放', x: -100, y: 3000, w: 1100, h: 100 }] } }
assert.equal(channelEgressHints(legacyBlock, hChannel, []).length, 1, 'legacy exclusion can sever the corridor')
// 无通道时不核验。
assert.deepEqual(channelEgressHints(egressZone, [], []), [])
// 走向平移与端点拖柄（LAYOUT-040）：纵向空间 6000×4000，纵向通道走向轴为 Y。
const travelZone = rectZone
const travelChannel = { id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900, startMm: 500, endMm: 2500 }
assert.deepEqual(channelTravelSpan(travelZone, travelChannel), { axisMin: 0, axisMax: 4000 }, 'travel span follows orientation axis')
assert.deepEqual(channelTravelSpan(travelZone, { id: 'h', orientation: 'horizontal', offsetMm: 1000, widthMm: 900 }), { axisMin: 0, axisMax: 6000 }, 'horizontal span uses X axis')
assert.deepEqual(channelTravelDeltaRange(travelZone, travelChannel), { min: -500, max: 1500 }, 'delta range keeps both ends inside bbox')
assert.deepEqual(channelTravelDeltaRange(travelZone, { id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900 }), { min: 0, max: 0 }, 'full-span channel cannot travel')
assert.deepEqual(shiftChannelTravel(travelZone, travelChannel, 300), { startMm: 800, endMm: 2800 }, 'travel shifts both endpoints')
assert.deepEqual(shiftChannelTravel(travelZone, travelChannel, -9999), { startMm: undefined, endMm: 2000 }, 'travel clamped at axis start restores open start')
assert.deepEqual(shiftChannelTravel(travelZone, travelChannel, 9999), { startMm: 2000, endMm: undefined }, 'travel clamped at axis end restores open end')
assert.equal(shiftChannelTravel(travelZone, { id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900 }, 100), null, 'full-span channel travel is a no-op')
assert.equal(shiftChannelTravel(travelZone, travelChannel, 0), null, 'zero delta returns null')
assert.deepEqual(shiftChannelTravel(travelZone, { id: 'h', orientation: 'horizontal', offsetMm: 1000, widthMm: 900, endMm: 2000 }, 500), { startMm: 500, endMm: 2500 }, 'horizontal travel shifts along X')
// 端点拖柄：min 端钳制在 [axisMin, 另一端-1]，max 端钳制在 [另一端+1, axisMax]；拖到边界恢复贯通（undefined）。
assert.equal(clampChannelTravelEndpoint(travelZone, travelChannel, 'min', -100), undefined, 'min handle past axis start restores open start')
assert.equal(clampChannelTravelEndpoint(travelZone, travelChannel, 'min', 1200), 1200, 'min handle sets start')
assert.equal(clampChannelTravelEndpoint(travelZone, travelChannel, 'min', 2600), 2499, 'min handle clamped below the far end')
assert.equal(clampChannelTravelEndpoint(travelZone, travelChannel, 'max', 99999), undefined, 'max handle past axis end restores open end')
assert.equal(clampChannelTravelEndpoint(travelZone, travelChannel, 'max', 3000), 3000, 'max handle sets end')
assert.equal(clampChannelTravelEndpoint(travelZone, travelChannel, 'max', 300), 501, 'max handle clamped above the near end')
assert.equal(clampChannelTravelEndpoint(travelZone, { id: 'c', orientation: 'vertical', offsetMm: 1000, widthMm: 900 }, 'min', 800), 800, 'open channel min handle creates a start break')
console.log('PASS: rect×polygon clipping (rect identity, U/L segmentation, degenerate guards), channelRects clipping + fallback, axisSegments full-band cuts, endpoint breaks (startMm/endMm + fromSecondRow compose), travel shift + endpoint handles (LAYOUT-040), clamp/validate, egress hints (LAYOUT-029: unmarked/door-linked/corridor-blocked/end-break/horizontal)')
