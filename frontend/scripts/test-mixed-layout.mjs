import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

async function moduleUrl(path, dependencies = {}) {
  let source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'))
  for (const [alias, url] of Object.entries(dependencies)) source = source.replaceAll(`'${alias}'`, `'${url}'`)
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
}
const zoneTypes = await moduleUrl('../app/utils/zoneTypes.ts')
const boundsUrl = await moduleUrl('../app/utils/floorPlan.ts', { './zoneTypes': zoneTypes })
const geometryUrl = await moduleUrl('../app/utils/spatial/geometry.ts')
const canvasViewUrl = await moduleUrl('../app/utils/officeCanvasView.ts', { '~/utils/floorPlan': boundsUrl })
const channelsUrl = await moduleUrl('../app/utils/layoutChannels.ts', { '~/utils/officeCanvasView': canvasViewUrl, '~/utils/spatial/geometry': geometryUrl })
const manualGeometryUrl = await moduleUrl('../app/utils/manualLayoutGeometry.ts')
const meetingCatalogUrl = await moduleUrl('../app/utils/meetingFurnitureCatalog.ts')
const ringUrl = await moduleUrl('../app/utils/meetingRingTable.ts')
const meetingLayoutUrl = await moduleUrl('../app/utils/meetingReferenceLayout.ts', { './meetingRingTable': ringUrl, './meetingFurnitureCatalog': meetingCatalogUrl })
const manualUrl = await moduleUrl('../app/utils/manualFurniture.ts', { '~/utils/manualLayoutGeometry': manualGeometryUrl, './meetingFurnitureCatalog': meetingCatalogUrl })
const uuidUrl = await moduleUrl('../app/utils/uuid.ts')
const obstaclesUrl = await moduleUrl('../app/utils/spatial/obstacles.ts', { './geometry': geometryUrl, '~/utils/uuid': uuidUrl })
const spaceColorsUrl = await moduleUrl('../app/utils/spatial/spaceColors.ts')
const spaceCategoriesUrl = await moduleUrl('../app/utils/spatial/spaceCategories.ts', { './spaceColors.ts': spaceColorsUrl, '../zoneTypes.ts': zoneTypes })
const drawingContextUrl = await moduleUrl('../app/utils/drawingContext.ts')
const reviewUrl = await moduleUrl('../app/utils/spatial/review.ts', { '~/utils/spatial/geometry': geometryUrl, './obstacles': obstaclesUrl, './spaceCategories': spaceCategoriesUrl, '~/utils/drawingContext': drawingContextUrl })
const fireClearanceUrl = await moduleUrl('../app/utils/spatial/fireClearance.ts')
const facilitiesUrl = await moduleUrl('../app/utils/spatial/facilities.ts', { './review': reviewUrl, './fireClearance': fireClearanceUrl })
const constraintsUrl = await moduleUrl('../app/utils/layoutConstraints.ts', { './spatial/review': reviewUrl })
const lPairGeometryUrl = await moduleUrl('../app/utils/lPairDeskGeometry.ts')
const workstationSeatingUrl = await moduleUrl('../app/utils/furniture3d/workstationSeating.ts', {
  '~/utils/manualFurniture': manualUrl, '../lPairDeskGeometry': lPairGeometryUrl,
})
const footprintUrl = await moduleUrl('../app/utils/furnitureFootprint.ts', {
  '~/utils/manualFurniture': manualUrl,
  '~/utils/layoutConstraints': constraintsUrl,
  './spatial/review': reviewUrl,
  '~/utils/furniture3d/workstationSeating': workstationSeatingUrl,
  './lPairDeskGeometry': lPairGeometryUrl,
  './yDeskGeometry': await moduleUrl('../app/utils/yDeskGeometry.ts'),
})
const regionsUrl = await moduleUrl('../app/utils/spatial/layoutRegions.ts', { 'polygon-clipping': new URL('../node_modules/polygon-clipping/dist/polygon-clipping.esm.js', import.meta.url).href, './review': reviewUrl })
const autoUrl = await moduleUrl('../app/utils/officeAutoLayout.ts', { '~/utils/floorPlan': boundsUrl, '~/utils/layoutChannels': channelsUrl, '~/utils/spatial/fireClearance': fireClearanceUrl })
const helpersUrl = await moduleUrl('../app/utils/helpers.ts')
const collisionUrl = await moduleUrl('../app/utils/meetingFurnitureCollision.ts', {
  './layoutConstraints': constraintsUrl, './meetingRingTable': ringUrl, './furnitureFootprint': footprintUrl,
})
const { furnitureIntersects } = await import(collisionUrl)
const manualPlacementUrl = await moduleUrl('../app/utils/officeManualPlacement.ts', {
  '~/utils/officeAutoLayout': autoUrl, '~/utils/manualFurniture': manualUrl, '~/utils/helpers': helpersUrl,
  './spatial/obstacles': obstaclesUrl, './spatial/layoutRegions': regionsUrl, './layoutConstraints': constraintsUrl,
  './layoutChannels': channelsUrl, './spatial/fireClearance': fireClearanceUrl,
  './meetingFurnitureCollision': collisionUrl, './meetingRingTable': ringUrl, './furnitureFootprint': footprintUrl,
})
const { officeFurnitureFootprintWithinRoom, officePlacementHardProblem } = await import(manualPlacementUrl)
const scoringUrl = await moduleUrl('../app/utils/layoutScoring.ts', { './spatial/layoutRegions': regionsUrl, './spatial/obstacles': obstaclesUrl })
const { planMixedLayout, referenceLayoutSnapshot, referenceFurniture, referenceLegendHints, mixedOfficeSeats, mixedOfficeUnits, mixedPlacementProblem, rotateReferenceSelection, deleteReferenceSelection, resizeReferenceSelection, replaceReferenceSelection, mirrorReferenceSelection, duplicateReferenceSelection } = await import(await moduleUrl('../app/utils/mixedLayout.ts', {
  './manualFurniture': manualUrl,
  './meetingReferenceLayout': meetingLayoutUrl,
  './furnitureFootprint': footprintUrl,
  './officeCanvasView': canvasViewUrl,
  './officeAutoLayout': autoUrl,
  './spatial/obstacles': obstaclesUrl,
  './layoutConstraints': constraintsUrl,
  './layoutChannels': channelsUrl,
  './spatial/geometry': geometryUrl,
  './spatial/layoutRegions': regionsUrl,
  './spatial/facilities': facilitiesUrl,
  './spatial/fireClearance': fireClearanceUrl,
  './officeManualPlacement': manualPlacementUrl,
  './layoutScoring': scoringUrl,
}))
const spacing = { wallMm: 0, aisleMm: 900, gapMm: 300 }
const zone = { id: 'MIXED', kind: 'zone', name: '组合空间', x: 0, y: 0, w: 12000, h: 8000, reviewUnit: 'mm', polygon: [[0,0],[12000,0],[12000,8000],[0,8000]] }
const yDesk = { id: 'Y', kind: 'furniture', zoneId: zone.id, furnitureTemplateId: 'desk-y-desk-only', x: 4800, y: 3100, w: 2312, h: 2010, rotation: 0 }
const mixedY = { ...yDesk, mixedBundleId: 'mixed:workstation:0' }
assert.equal(mixedOfficeSeats([yDesk]), 3)
assert.equal(mixedOfficeSeats([mixedY, { ...mixedY, layoutRole: 'seat' }]), 3, '组合附属座椅不计入办公工位')
assert.equal(mixedOfficeUnits([mixedY, yDesk]), 1, '固定套数只计组合内家具件数')
const withRetainedY = planMixedLayout(zone, [yDesk], ['workstation', 'sofa'], spacing, 3)
assert.equal(withRetainedY.shortfall, 0)
assert.ok(withRetainedY.furniture.every(item => item.furnitureTemplateId !== 'desk-straight'), '保留的三人位 Y 桌已满足目标，无需再补桌')
for (const template of ['table-conference-round', 'table-dining-round', 'coffee-round']) {
  const table = { furnitureTemplateId: template, x: 2000, y: 2000, w: 1000, h: 1000, rotation: 0 }
  const chair = { furnitureTemplateId: 'chair-office', x: 2900, y: 2900, w: 200, h: 200, rotation: 0 }
  assert.equal(furnitureIntersects(table, chair), false, template + ' 外接框空角')
  assert.equal(furnitureIntersects(table, { ...chair, x: 2675, y: 2675 }), true, template + ' 实际占地重叠')
}
const obliqueStock = referenceFurniture({
  templateId: 'desk-straight', categoryId: 'workstation', group: '1', x: 0.3, y: 0.2, width: 0.2, depth: 0.3,
  rotation: 30, confidence: 'high', localWidthMm: 1600, localDepthMm: 700,
}, { x: 0, y: 0, w: 6000, h: 4000 }, 'Z-STOCK', 'F-STOCK')
assert.deepEqual([obliqueStock.w, obliqueStock.h, obliqueStock.rotation], [1600, 700, 30])
const combined = planMixedLayout(zone, [], ['workstation', 'sofa'], spacing)
assert.equal(combined.furniture.length, 4, '办公桌椅与沙发茶几只生成各自一套，不追求排满')
assert.deepEqual(combined.furniture.map(item => item.furnitureTemplateId).sort(), ['chair-office', 'coffee-round', 'desk-straight', 'sofa-double'].sort())
assert.equal(combined.problem, null)
assert.ok(combined.candidates.length >= 2, '组合求解提供多个整体候选')
assert.notDeepEqual(combined.candidates[0].furniture, combined.candidates[1].furniture, '候选应具有不同整体排布')
for (const candidate of combined.candidates) {
  assert.ok(candidate.metrics.utilization > 0 && candidate.metrics.utilization <= 1)
  for (const item of candidate.furniture) {
    assert.ok(item.x >= 0 && item.y >= 0 && item.x + item.w <= zone.w && item.y + item.h <= zone.h, '组合家具必须在空间内')
  }
}
const outOfRegionZone = { ...zone, layoutRegions: [{ regionId: 'RG-OUT', spaceId: zone.id, name: '独立泡泡图', polygonMm: [[20000,-20000],[21000,-20000],[21000,-21000],[20000,-21000]], enabled: true, visible: true, isPrimary: true }] }
const outOfRegionPlan = planMixedLayout(outOfRegionZone, [], ['workstation'], spacing, 1)
assert.equal(outOfRegionPlan.problem, null, '泡泡图与房间无交集也不阻断组合排版')
assert.ok(outOfRegionPlan.furniture.length > 0)
assert.equal(mixedPlacementProblem(outOfRegionZone, outOfRegionPlan.furniture, spacing), null, '组合家具只受真实房间及既有障碍约束')
const targeted = planMixedLayout(zone, [], ['workstation', 'tea'], spacing, 3)
assert.equal(targeted.furniture.length, 9, '三组办公桌椅加一套茶桌茶椅共 9 件')
assert.equal(targeted.furniture.filter(item => item.furnitureTemplateId === 'desk-straight').length, 3)
assert.equal(targeted.furniture.filter(item => item.furnitureTemplateId === 'table-tea-rect').length, 1)
assert.equal(targeted.seats, 5)
const meetingScene = planMixedLayout(zone, [], ['meeting'], spacing)
assert.equal(meetingScene.furniture.length, 9, 'L06 会议场景桌居中并生成 8 席')
const meetingChairs = meetingScene.furniture.filter(item => item.layoutRole === 'seat')
assert.ok(new Set(meetingChairs.map(item => item.y)).size >= 3, '会议椅围绕桌子多侧布置，而非单行排列')
assert.ok(meetingChairs.some(item => item.rotation === 90) && meetingChairs.some(item => item.rotation === 270), '短边座椅具有相向朝向')
const meetingTable = meetingScene.furniture.find(item => item.furnitureTemplateId === 'table-conference-rect')
const meetingCenterX = meetingTable.x + meetingTable.w / 2
assert.ok(Math.abs(meetingCenterX - 6000) < 0.001 && Math.abs(meetingTable.y + meetingTable.h / 2 - 4000) < 0.001, '会议区整体居中而非挤在角落')
for (const rotation of [0, 180]) {
  const row = meetingChairs.filter(item => item.rotation === rotation)
  const rowCenter = (Math.min(...row.map(item => item.x)) + Math.max(...row.map(item => item.x + item.w))) / 2
  assert.equal(row.length, 3, '长边两侧各有三把椅子')
  assert.ok(Math.abs(rowCenter - meetingCenterX) < 0.001, '上下排椅子必须相对桌面居中，不能偏向一端')
  assert.ok(row.every(item => item.x >= meetingTable.x && item.x + item.w <= meetingTable.x + meetingTable.w), '长边椅子不得排出桌面覆盖范围')
}
const meetingWithEntry = planMixedLayout(zone, [], ['meeting', 'entry'], spacing)
const entryPositions = meetingWithEntry.candidates.map(candidate => {
  const cabinet = candidate.furniture.find(item => item.furnitureTemplateId === 'cabinet-entry')
  return { x: cabinet.x, y: cabinet.y }
})
assert.ok(new Set(entryPositions.map(position => `${position.x}:${position.y}`)).size > 1, '沿墙收纳提供不同位置，同时保持会议区居中')
const loungeScene = planMixedLayout(zone, [], ['lounge'], spacing)
assert.equal(loungeScene.furniture.length, 4, '会客场景由沙发、茶几和两把椅子组成')
const loungeTable = loungeScene.furniture.find(item => item.furnitureTemplateId === 'coffee-rect')
const loungeChairs = loungeScene.furniture.filter(item => item.layoutRole === 'seat')
assert.ok(loungeChairs.every(item => item.y > loungeTable.y), '会客座椅与沙发形成面对面交流区')
assert.equal(loungeScene.furniture.find(item => item.furnitureTemplateId === 'sofa-triple').rotation, 180)
const blocked = { ...zone, obstacles: [{ obstacleId: 'BLOCK', kind: 'NO_PLACEMENT', spaceId: zone.id, geometry: { outer: zone.polygon.map(([x, y]) => [x, -y]) } }] }
const rejected = planMixedLayout(blocked, [], ['workstation', 'meeting'], spacing)
assert.equal(rejected.furniture.length, 0, '全空间禁放时不得生成组合')
assert.ok(rejected.problem)
const { zoneLayoutExclusions, doorClearanceObstacle } = await import(obstaclesUrl)
const { rotatedFurnitureFootprint: officeFurnitureFootprint, rectOverlapsBlocker } = await import(constraintsUrl)
const { layoutRectInsideRing } = await import(autoUrl)
const diagonalRoom = {
  ...zone,
  polygon: [[-750, -400], [750, -400], [750, 400], [-750, 400]].map(([x, y]) =>
    [2000 + (x - y) * Math.SQRT1_2, 2000 + (x + y) * Math.SQRT1_2]),
}
const rotatedDesk = { ...combined.furniture.find(item => item.furnitureTemplateId === 'desk-straight'),
  x: 1400, y: 1700, w: 1200, h: 600, rotation: 45 }
assert.equal(layoutRectInsideRing(officeFurnitureFootprint(rotatedDesk), diagonalRoom.polygon), false, '斜向桌的外包框探出墙外')
assert.ok(officeFurnitureFootprintWithinRoom(rotatedDesk, diagonalRoom.polygon), '真实占地在斜墙内时草稿不标红')
assert.equal(officePlacementHardProblem(diagonalRoom, rotatedDesk, [], spacing), null, '应用接受同一斜向占地')
const outsideDesk = { ...rotatedDesk, x: rotatedDesk.x + 200 }
assert.equal(officeFurnitureFootprintWithinRoom(outsideDesk, diagonalRoom.polygon), null, '真实占地越界时草稿标红')
assert.equal(officePlacementHardProblem(diagonalRoom, outsideDesk, [], spacing), '此位置超出空间边界', '应用拒绝同一越界占地')
const door = doorClearanceObstacle(zone.id, { x: 11000, y: -7000 }, { x: 12000, y: -6000 })
const doorZone = { ...zone, obstacles: [door] }
const doorCandidates = planMixedLayout(doorZone, [], ['meeting', 'entry'], spacing).candidates
for (const candidate of doorCandidates) {
  const cabinet = candidate.furniture.find(item => item.furnitureTemplateId === 'cabinet-entry')
  assert.equal(rectOverlapsBlocker(officeFurnitureFootprint(cabinet), zoneLayoutExclusions(doorZone)[0]), false, '玄关柜不得压占门洞净空')
}
const channelBlocked = { ...zone, layoutPreferences: { channels: [{ id: 'CH-ALL', orientation: 'vertical', offsetMm: 0, widthMm: 12000 }] } }
assert.equal(planMixedLayout(channelBlocked, [], ['workstation', 'sofa'], spacing).furniture.length, 0, '组合候选不得压占通道')

// --- LAYOUT-036 组合布局求解目标三入口与可解释评分 ---
// 固定套数：恰好 3 套工位 + 其他模块各一套
const fixed3 = planMixedLayout(zone, [], ['workstation', 'sofa'], spacing, 0, { objective: 'fixed-quantity', fixedQuantity: 3 })
assert.equal(fixed3.furniture.filter(item => item.furnitureTemplateId === 'desk-straight').length, 3, '固定套数恰好 3 套工位')
assert.equal(fixed3.shortfall, 0)
// 固定套数超容量：报告缺口与原因
const fixedOver = planMixedLayout(zone, [], ['workstation'], spacing, 0, { objective: 'fixed-quantity', fixedQuantity: 490 })
assert.ok(fixedOver.shortfall > 0, '超出容量报告缺口')
// 最大容量：超过目标 4 的套数，附非核准容量提示
const maxCapMixed = planMixedLayout(zone, [], ['workstation'], spacing, 0, { objective: 'max-capacity' })
assert.ok(maxCapMixed.furniture.filter(item => item.furnitureTemplateId === 'desk-straight').length > 4, '最大容量排满工位')
assert.ok(maxCapMixed.warnings.some(w => /非施工或法规核准容量/.test(w)), '最大容量附非核准容量提示')
// 旧行为不漂移：无 objective 时与之前一致（工位 1 套）
const legacyMixed = planMixedLayout(zone, [], ['workstation', 'sofa'], spacing)
assert.equal(legacyMixed.furniture.filter(item => item.furnitureTemplateId === 'desk-straight').length, 1, '缺省仍是一套')
// 可解释评分与拓扑差异：候选附 scoreDetail/topologyKey，balanced 按总分降序
for (const candidate of maxCapMixed.candidates) {
  assert.ok(candidate.scoreDetail && candidate.topologyKey, '组合候选附可解释评分与拓扑签名')
}
const balancedMixed = planMixedLayout(zone, [], ['workstation', 'meeting', 'entry'], spacing, 0, { objective: 'max-capacity', scoreMode: 'balanced' })
assert.ok(balancedMixed.candidates.every(candidate => candidate.scoreDetail && candidate.officeSeats > 0), '综合排序仍以需求、通行和净空为先，保留评分依据')
// 失败建议：全通道封死时附 problemAdvice
const blockedAdvice = planMixedLayout(channelBlocked, [], ['workstation', 'sofa'], spacing)
assert.ok(blockedAdvice.problem && blockedAdvice.problemAdvice?.length >= 2, '组合失败附调整建议')
const executive = { ...zone, zoneType: 'EXECUTIVE_OFFICE', name: '副总办公室', w: 4361, h: 5049, polygon: [[0,0],[4361,0],[4361,5049],[0,5049]] }
const strategyPlan = planMixedLayout(executive, [], ['workstation', 'entry'], spacing, 1)
assert.equal(strategyPlan.officeSeats, 1)
assert.equal(strategyPlan.guestSeats, 0)
assert.equal(strategyPlan.seats, 1)
assert.equal(strategyPlan.passageMm, null)
assert.ok(strategyPlan.candidates.every(candidate => candidate.furniture.some(item => ['desk-manager', 'desk-executive'].includes(item.furnitureTemplateId))))
assert.ok(strategyPlan.candidates.some(candidate => candidate.furniture.some(item => item.furnitureTemplateId === 'desk-manager')))
assert.equal(strategyPlan.furniture.length, 3)
assert.equal(new Set(strategyPlan.candidates.map(candidate => candidate.topologyKey)).size, strategyPlan.candidates.length)
for (const candidate of strategyPlan.candidates) assert.equal(mixedPlacementProblem(executive, candidate.furniture, spacing), null)
const wideGapPlan = planMixedLayout(executive, [], ['workstation', 'entry'], { ...spacing, aisleMm: 2000 }, 1)
assert.notDeepEqual(wideGapPlan.furniture.map(item => [item.x, item.y]), strategyPlan.furniture.map(item => [item.x, item.y]), '组合净距参与求解')
assert.equal(mixedPlacementProblem(executive, wideGapPlan.furniture, { ...spacing, aisleMm: 2000 }), null)
const closePair = wideGapPlan.furniture.map(item => item.furnitureTemplateId === 'cabinet-entry' ? { ...item, x: wideGapPlan.furniture[0].x, y: wideGapPlan.furniture[0].y } : item)
assert.ok(mixedPlacementProblem(executive, closePair, spacing))
assert.ok(mixedPlacementProblem(executive, [...closePair].reverse(), spacing), '组间净距与插入顺序无关')

const make = (templateId, categoryId, group, x, y, width, depth, confidence = 'high', rotation = 0) => ({ templateId, categoryId, group, x, y, width, depth, confidence, rotation })
const reference = { analysisId: 'drawing', revision: 2, crop: { x: 0, y: 0, w: executive.w, h: executive.h }, includeOtherCategories: false, marks: [
  make('desk-manager', 'workstation', 'office', .12, .28, .28, .11),
  make('chair-office', 'workstation', 'office', .18, .14, .12, .10, 'manual', 180),
  make('cabinet-high', 'entry', 'storage', .9, .52, .08, .24, 'high', 90),
  make('chair-lounge', 'lounge', 'social', .65, .17, .13, .10, 'low'),
] }
const fromDrawing = referenceLayoutSnapshot(executive, [], ['workstation', 'entry'], reference)
assert.equal(fromDrawing.label, '参考原图')
assert.equal(fromDrawing.seats, 1)
assert.equal(fromDrawing.problem, null)
assert.equal(fromDrawing.furniture.filter(item => item.layoutReference).length, 3)
assert.equal(fromDrawing.furniture.find(item => item.furnitureTemplateId === 'chair-office').layoutReference.evidence, 'MANUAL')
const cabinet = fromDrawing.furniture.find(item => item.furnitureTemplateId === 'cabinet-high')
assert.equal(cabinet.rotation, 90)
assert.ok(Math.abs(officeFurnitureFootprint(cabinet).w - .08 * executive.w) < .001)
assert.ok(Math.abs(officeFurnitureFootprint(cabinet).x - .9 * executive.w) < .001, '直接应用保留识别位置')
assert.equal(mixedPlacementProblem(executive, fromDrawing.furniture, { wallMm: 0, aisleMm: 0, gapMm: 0 }), null)
assert.match(referenceLayoutSnapshot(executive, [], [], reference).problem, /没有可应用/)
const pending = referenceLayoutSnapshot(executive, [], [], { ...reference, includeOtherCategories: true })
assert.match(pending.problem, /还有 1 件家具待确认/)
assert.equal(pending.furniture.length, 0, '低可信家具不能自动部分提交')
// 草稿中的应用必须跨全部功能；low 只有经用户显式确认转为 manual 后才可提交，证据不伪造成 high。
const confirmedReference = {
  ...reference, includeOtherCategories: true,
  marks: reference.marks.map(mark => mark.confidence === 'low' ? { ...mark, confidence: 'manual' } : mark),
}
const confirmed = referenceLayoutSnapshot(executive, [], ['workstation'], confirmedReference)
assert.equal(confirmed.problem, null)
assert.equal(confirmed.furniture.length, 4)
assert.ok(confirmed.furniture.some(item => item.furnitureTemplateId === 'cabinet-high'), '未选择的 entry 功能也可随原图识别应用')
assert.equal(confirmed.furniture.find(item => item.furnitureTemplateId === 'chair-lounge').layoutReference.evidence, 'MANUAL')
assert.ok(confirmed.furniture.filter(item => item.furnitureTemplateId !== 'chair-office' && item.furnitureTemplateId !== 'chair-lounge').every(item => item.layoutReference?.evidence === 'ESTIMATED'), '未编辑识别项保留估计证据')

// 草稿旋转围绕归一化 bbox 中心交换世界宽深，并记录 manual；删除只移除选中的草稿项。
const draft = {
  zoneId: executive.id, crop: { x: 100, y: 200, w: 4000, h: 2000 }, selected: 0, placement: null,
  marks: [make('desk-manager', 'workstation', 'office', .2, .3, .2, .1, 'low'), make('cabinet-entry', 'entry', 'storage', .7, .6, .1, .2)],
}
const originalCenter = { x: draft.marks[0].x + draft.marks[0].width / 2, y: draft.marks[0].y + draft.marks[0].depth / 2 }
rotateReferenceSelection(draft)
assert.equal(draft.marks[0].confidence, 'manual')
assert.equal(draft.marks[0].rotation, 90)
assert.ok(Math.abs(draft.marks[0].width - .05) < 1e-9)
assert.ok(Math.abs(draft.marks[0].depth - .4) < 1e-9)
assert.ok(Math.abs(draft.marks[0].x + draft.marks[0].width / 2 - originalCenter.x) < 1e-9)
assert.ok(Math.abs(draft.marks[0].y + draft.marks[0].depth / 2 - originalCenter.y) < 1e-9)
assert.equal(draft.marks[1].confidence, 'high', '旋转不影响其他识别项')
deleteReferenceSelection(draft)
assert.equal(draft.marks.length, 1)
assert.equal(draft.marks[0].templateId, 'cabinet-entry')
assert.equal(draft.selected, null)
deleteReferenceSelection(draft)
assert.equal(draft.marks.length, 1, '未选中时不误删草稿')

// 右键尺寸弹窗的草稿操作：只改写归一化草稿，几何语义与正式家具一致。
const dialogDraft = {
  zoneId: executive.id, crop: { x: 100, y: 200, w: 4000, h: 2000 }, selected: 0, placement: null,
  marks: [make('desk-manager', 'workstation', 'office', .2, .3, .2, .1, 'low')],
}
assert.equal(resizeReferenceSelection(dialogDraft, 1000, 300), null)
let dialogItem = referenceFurniture(dialogDraft.marks[0], dialogDraft.crop, dialogDraft.zoneId, 'dialog')
assert.equal(dialogItem.w, 1000)
assert.equal(dialogItem.h, 300)
assert.ok(Math.abs(dialogItem.x - 900) < 1e-9, '未旋转改尺寸保留占地左上锚点')
assert.ok(Math.abs(dialogItem.y - 800) < 1e-9)
assert.equal(dialogDraft.marks[0].confidence, 'manual', '改尺寸解除 low 待确认状态并记录人工证据')
assert.equal(rotateReferenceSelection(dialogDraft, 90), null)
const rotatedAnchor = officeFurnitureFootprint(referenceFurniture(dialogDraft.marks[0], dialogDraft.crop, dialogDraft.zoneId, 'dialog'))
assert.equal(resizeReferenceSelection(dialogDraft, 400, 1200), null)
dialogItem = referenceFurniture(dialogDraft.marks[0], dialogDraft.crop, dialogDraft.zoneId, 'dialog')
assert.equal(dialogItem.rotation, 90)
assert.ok(Math.abs(officeFurnitureFootprint(dialogItem).x - rotatedAnchor.x) < 1e-9, '90° 改尺寸仍固定旋转后占地左边界')
assert.ok(Math.abs(officeFurnitureFootprint(dialogItem).y - rotatedAnchor.y) < 1e-9, '90° 改尺寸仍固定旋转后占地上边界')
const dialogCenter = { x: dialogItem.x + dialogItem.w / 2, y: dialogItem.y + dialogItem.h / 2 }
assert.equal(rotateReferenceSelection(dialogDraft, 30), null)
dialogItem = referenceFurniture(dialogDraft.marks[0], dialogDraft.crop, dialogDraft.zoneId, 'dialog')
assert.equal(dialogItem.rotation, 120)
assert.equal(dialogItem.w, 400, '任意角度旋转后保留本地宽度')
assert.equal(dialogItem.h, 1200, '任意角度旋转后保留本地深度')
assert.ok(Math.abs(dialogItem.x + dialogItem.w / 2 - dialogCenter.x) < 1e-9, '任意角度旋转保持中心 X')
assert.ok(Math.abs(dialogItem.y + dialogItem.h / 2 - dialogCenter.y) < 1e-9, '任意角度旋转保持中心 Y')
assert.equal(rotateReferenceSelection(dialogDraft, 0), '请输入非零旋转角度')
assert.equal(mirrorReferenceSelection(dialogDraft), null)
assert.equal(dialogDraft.marks[0].mirrorX, true)
assert.equal(replaceReferenceSelection(dialogDraft, 'sofa-double'), null)
assert.equal(dialogDraft.marks[0].templateId, 'sofa-double')
assert.equal(dialogDraft.marks[0].categoryId, 'sofa', '换图例同步可应用的功能分类')
assert.equal(dialogDraft.marks[0].mirrorX, true, '换图例保留用户镜像选择')
const originalDialogMark = { ...dialogDraft.marks[0] }
assert.equal(duplicateReferenceSelection(dialogDraft), null)
assert.equal(dialogDraft.marks.length, 2)
assert.equal(dialogDraft.selected, 0, '复制后当前编辑对象不跳转')
assert.ok(Math.abs(dialogDraft.marks[1].x - originalDialogMark.x - 200 / dialogDraft.crop.w) < 1e-9)
assert.ok(Math.abs(dialogDraft.marks[1].y - originalDialogMark.y - 200 / dialogDraft.crop.h) < 1e-9)
assert.equal(dialogDraft.marks[1].confidence, 'manual')
assert.equal(replaceReferenceSelection(dialogDraft, 'custom-local-module'), '所选参考家具或新图例无效')
const dialogApplied = referenceLayoutSnapshot(executive, [], ['workstation'], {
  analysisId: 'drawing', revision: 2, crop: dialogDraft.crop, marks: dialogDraft.marks, includeOtherCategories: true,
})
assert.equal(dialogApplied.problem, null)
assert.ok(dialogApplied.furniture.every(item => item.mirrorX), '镜像随显式应用进入正式家具')
assert.ok(dialogApplied.furniture.every(item => item.layoutReference?.evidence === 'MANUAL'))

// LAYOUT-054：模型方向由后端换算为 rotation 后，前端只在本地宽深与旋转后 bbox 之间换算一次。
for (const rotation of [90, 270]) {
  const item = referenceFurniture(
    make('desk-manager-l', 'workstation', 'office', .2, .3, .2, .4, 'high', rotation),
    { x: 100, y: 200, w: 4000, h: 3000 }, 'MIXED', `l-${rotation}`)
  assert.equal(item.rotation, rotation)
  assert.equal(item.w, 1200, '90/270 使用 bbox 高度作为本地宽度')
  assert.equal(item.h, 800, '90/270 使用 bbox 宽度作为本地深度')
  assert.ok(Math.abs(item.x + item.w / 2 - 1300) < .001, '旋转前后中心 X 不变')
  assert.ok(Math.abs(item.y + item.h / 2 - 1700) < .001, '旋转前后中心 Y 不变')
}

const fullHints = referenceLegendHints()
const meetingHints = referenceLegendHints(['meeting'])
assert.ok(meetingHints.length > 0 && meetingHints.length < fullHints.length, '按空间分类裁剪后图例数量应小于全量')
assert.ok(meetingHints.some(hint => hint.categoryId === 'meeting'))
assert.ok(meetingHints.some(hint => hint.categoryId === 'entry'))
assert.equal(fullHints.some(hint => hint.templateId === 'plant'), false, '参考原图摆位图例不包含绿植')
assert.equal(meetingHints.some(hint => hint.templateId === 'plant'), false)
assert.equal(meetingHints.some(hint => hint.categoryId === 'bar' || hint.categoryId === 'dining' || hint.categoryId === 'workstation'), false)
const newLegendIds = ['sofa-curved', 'sofa-ring', 'bed-double', 'bed-single', 'counter-island-bar']
for (const id of newLegendIds) {
  assert.ok(fullHints.some(hint => hint.templateId === id), `全量参考图图例应包含 ${id}`)
}
const barHints = referenceLegendHints(['bar'])
assert.ok(barHints.some(hint => hint.templateId === 'counter-island-bar'), 'bar 分类应包含异形岛式水吧台')
const loungeHints = referenceLegendHints(['lounge'])
for (const id of ['sofa-curved', 'sofa-ring', 'bed-double', 'bed-single']) {
  assert.ok(loungeHints.some(hint => hint.templateId === id), `lounge 分类应包含 ${id}`)
}
console.log('混合布局算法通过：组合搜索、房型模板、座位口径、对称净距、建筑约束及原图参考。')
