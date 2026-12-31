import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

const cache = new Map()
async function load(path) {
  if (cache.has(path.href)) return cache.get(path.href)
  let source = stripTypeScriptTypes(await readFile(path, 'utf8'))
  for (const match of [...source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)]) {
    const spec = match[1]
    if (!spec.startsWith('.') && !spec.startsWith('~/')) continue
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'), spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}

const { furnitureCatalogTemplates, furnitureById, furnitureCategories, furnitureTemplateShowsSeat, groupFurnitureCatalogTemplates, manualFurnitureDisplayName, manualFurnitureSeatCount } = await import(await load(new URL('../app/utils/manualFurniture.ts', import.meta.url)))
const { yDeskGeometry } = await import(await load(new URL('../app/utils/yDeskGeometry.ts', import.meta.url)))
const { manualFurnitureGrowthHandles, planManualFurnitureGrowth } = await import(await load(new URL('../app/utils/manualFurnitureGrowth.ts', import.meta.url)))
const { attachManualFurniturePlacement, canSetManualFurnitureMain, mirrorManualFurnitureItems, prepareManualFurnitureCopies, reconcileManualFurnitureMove, rekeyManualFurnitureCopies, normalizeManualFurnitureGroups, rotateManualFurnitureItems, withManualFurnitureMain } = await import(await load(new URL('../app/utils/manualFurnitureGroup.ts', import.meta.url)))
const { furnitureIntersects } = await import(await load(new URL('../app/utils/meetingFurnitureCollision.ts', import.meta.url)))
const { catalogSelectionGroupKey, catalogSelectionSlots, catalogSelectionTemplateId } = await import(await load(new URL('../app/utils/catalogSelection.ts', import.meta.url)))

let serial = 0
const ids = prefix => `${prefix}-${++serial}`
const desk = (id = 'A', template = 'desk-straight-desk-only') => ({
  id, kind: 'furniture', zoneId: 'R', productId: '', x: 4000, y: 4000, w: 1200, h: 600,
  rotation: 0, furnitureTemplateId: template, label: '职员直线桌',
})
const apply = (items, plan) => {
  const updates = new Map(plan.updates.map(item => [item.id, item]))
  return items.map(item => updates.get(item.id) || item).concat(plan.additions)
}
const grow = (items, key, count = 1, combination = 'mirror', growthType = 'straight') => {
  const handle = manualFurnitureGrowthHandles(items).find(entry => entry.key === key)
  assert.ok(handle, `缺少手柄 ${key}；现有 ${manualFurnitureGrowthHandles(items).map(entry => entry.key).join(', ')}`)
  const plan = planManualFurnitureGrowth(items, handle, count, ids, combination, growthType)
  assert.ok(typeof plan !== 'string', plan)
  return { plan, items: apply(items, plan) }
}
const worldPoint = (item, x, y) => {
  const dx = (item.mirrorX ? item.w - x : x) - item.w / 2
  const dy = (item.mirrorY ? item.h - y : y) - item.h / 2
  const radians = item.rotation * Math.PI / 180
  return {
    x: item.x + item.w / 2 + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: item.y + item.h / 2 + dx * Math.sin(radians) + dy * Math.cos(radians),
  }
}
const reflectedPoint = (point, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
  const nx = -dy / length, ny = dx / length
  const distance = (point.x - a.x) * nx + (point.y - a.y) * ny
  return { x: point.x - 2 * distance * nx, y: point.y - 2 * distance * ny }
}
const assertPointNear = (actual, expected, message) => {
  assert.ok(Math.abs(actual.x - expected.x) < 0.01 && Math.abs(actual.y - expected.y) < 0.01,
    `${message}：实际 ${JSON.stringify(actual)}，预期 ${JSON.stringify(expected)}`)
}
const panelPoint = item => worldPoint(item, item.w - Math.min(item.w * 0.24, 340) / 2, item.h / 2)
const assertYPairReflection = (first, second, message) => {
  const radians = first.manualFlowAngle * Math.PI / 180
  const seam = { x: (first.x + second.x + first.w) / 2, y: (first.y + second.y + first.h) / 2 }
  assertPointNear(panelPoint(second), reflectedPoint(panelPoint(first), seam,
    { x: seam.x + Math.cos(radians), y: seam.y + Math.sin(radians) }), message)
}

assert.deepEqual(furnitureCatalogTemplates.filter(template => template.category === '职员桌' && !furnitureTemplateShowsSeat(template) && !template.manualCatalogHidden).map(template => template.name),
  ['职员直线桌', '职员L桌', '职员 Y 桌', '职员直线对桌', '职员L型对桌', '职员四人桌'])
const catalogGroups = groupFurnitureCatalogTemplates()
assert.deepEqual(catalogGroups.map(group => group.category), furnitureCategories, '图例分类下拉按家具分类顺序分组')
assert.equal(catalogGroups.reduce((count, group) => count + group.templates.length, 0), furnitureCatalogTemplates.length, '分类下拉不遗漏目录图例')
assert.ok(catalogGroups.every(group => group.templates.length && group.templates.every(template => template.category === group.category)))
assert.deepEqual(groupFurnitureCatalogTemplates(furnitureCatalogTemplates.filter(template => template.category === '设备辅助')).map(group => group.category),
  ['设备辅助'], '传入子集时不保留空分类')
assert.equal(furnitureById.get('desk-four-hidden').name, '职员四人桌')
assert.equal(furnitureById.get('desk-four-open').manualCatalogHidden, true, '旧不隐藏柜四人桌模板保留兼容但不重复出现在目录')
assert.equal(furnitureById.get('desk-pair').name, '职员直线对桌')
assert.equal(manualFurnitureDisplayName('四人桌（隐藏柜）', '职员桌'), '职员四人桌')
assert.equal(manualFurnitureDisplayName('四人桌（不隐藏柜）', '职员桌'), '职员四人桌')
assert.equal(manualFurnitureDisplayName('对桌', '职员桌'), '职员直线对桌')
assert.equal(furnitureById.has('desk-screen-l-desk-only'), true, '弧形 L 桌旧模板仍保留用于兼容')
assert.equal(furnitureById.get('desk-screen-l').manualCatalogHidden, true, '弧形 L 桌不再出现在手动目录')
assert.equal(furnitureById.get('sofa-double').catalogHidden, true, '双人沙发隐藏不再出现在目录，保留旧实例兼容')
assert.equal(furnitureCatalogTemplates.some(template => template.id === 'sofa-double'), false, '目录不包含双人沙发')
assert.equal(furnitureCatalogTemplates.some(template => template.id === 'sofa-triple'), true, '目录保留三人沙发')
assert.ok(furnitureById.has('desk-screen-straight-desk-only'), '旧屏风卡位实例仍可解析')
assert.equal(furnitureById.get('desk-y').seatCount, 3)
assert.equal(furnitureById.get('desk-four-hidden').widthMm, 2400)
assert.equal(furnitureById.get('desk-four-hidden').depthMm, 1200)
assert.equal(furnitureById.get('desk-four-open').widthMm, 2800)
assert.equal(furnitureById.get('desk-four-open').depthMm, 1200)
assert.equal(furnitureById.get('desk-four-hidden').seatCount, 4)
assert.equal(furnitureById.get('desk-four-open').seatCount, 4)
assert.equal(manualFurnitureSeatCount({ furnitureTemplateId: 'desk-four-hidden-desk-only' }), 4, '四人桌单桌变体仍按 4 工位计')
assert.equal(manualFurnitureSeatCount({ furnitureTemplateId: 'desk-four-open-desk-only' }), 4, '四人桌单桌变体仍按 4 工位计')
assert.equal(furnitureById.get('desk-pair').widthMm, 1200)
assert.equal(furnitureById.get('desk-pair').depthMm, 1200)
assert.equal(furnitureById.get('desk-pair').seatCount, 2)
assert.equal(manualFurnitureSeatCount({ furnitureTemplateId: 'desk-pair-desk-only' }), 2, '对桌单桌变体仍按 2 工位计')
assert.equal(furnitureById.get('desk-l-pair').widthMm, 1400)
assert.equal(furnitureById.get('desk-l-pair').depthMm, 2800)
assert.equal(furnitureById.get('desk-l-pair').seatCount, 2)
assert.equal(furnitureById.get('desk-l-pair').kind, 'pair-desk', 'L 型对桌复用对桌类型')
assert.equal(manualFurnitureSeatCount({ furnitureTemplateId: 'desk-l-pair-desk-only' }), 2, 'L 型对桌单桌变体仍按 2 工位计')
assert.equal(catalogSelectionTemplateId('desk-screen-l'), 'desk-l')
assert.equal(catalogSelectionTemplateId('desk-l-rounded'), 'desk-l')
assert.equal(catalogSelectionTemplateId('desk-screen-l-desk-only'), 'desk-l-desk-only')
const legacyArcL = { ...desk('LEGACY-ARC', 'desk-screen-l-desk-only'), w: 1400, h: 1400, label: '弧形职员L桌' }
const plainL = { ...desk('PLAIN-L', 'desk-l-desk-only'), w: 1400, h: 1400, label: '职员 L 桌' }
assert.equal(catalogSelectionGroupKey(legacyArcL), catalogSelectionGroupKey(plainL), '弧形 L 桌与职员L桌选品归为同一槽位')
const groupedLSlots = catalogSelectionSlots([legacyArcL, plainL])
assert.equal(groupedLSlots.length, 1)
assert.equal(groupedLSlots[0].label, '职员L桌')
assert.equal(groupedLSlots[0].items.length, 2)

const unselectedStaffDesks = [
  { ...desk('MIX-STRAIGHT'), layoutConfirmed: true },
  { ...desk('MIX-ARC', 'desk-screen-l-desk-only'), w: 1400, h: 1400, layoutConfirmed: true },
  { ...desk('MIX-L', 'desk-l-desk-only'), w: 1400, h: 1400, wingWidthMm: 550, layoutConfirmed: true },
  { ...desk('MIX-Y', 'desk-y-desk-only'), w: 2312, h: 2010, layoutConfirmed: true },
]
const unrelatedChair = () => ({ id: 'CHAIR', kind: 'furniture', zoneId: 'R', furnitureTemplateId: 'chair-office', productId: '', x: 100, y: 100, w: 500, h: 500, rotation: 0, layoutConfirmed: true })
for (const staffDesk of unselectedStaffDesks) {
  const handles = manualFurnitureGrowthHandles([staffDesk, unrelatedChair()])
  assert.ok(handles.some(handle => handle.sourceId === staffDesk.id), `${staffDesk.furnitureTemplateId} 未选品时即使排版已确认且房间有独立椅子，仍应显示加号`)
  const selectedDesk = { ...staffDesk, productId: 'P', productSelection: { product: { id: 'P' }, cartLineId: 'LINE', sourceCanvasRevision: 1 } }
  assert.equal(manualFurnitureGrowthHandles([selectedDesk, unrelatedChair()]).filter(handle => handle.sourceId === staffDesk.id).length, 0,
    `${staffDesk.furnitureTemplateId} 已选品后不得显示加号`)
}
const combinedStaffDesks = unselectedStaffDesks.map((item, index) => ({ ...item, x: 2000 + index * 4000, y: 3000 }))
const combinedHandles = manualFurnitureGrowthHandles([...combinedStaffDesks, unrelatedChair()])
for (const staffDesk of combinedStaffDesks) assert.ok(combinedHandles.some(handle => handle.sourceId === staffDesk.id), `混合四种未选品职员桌时保留 ${staffDesk.id} 的扩展入口`)
for (const selectedDesk of [
  { ...desk('SELECTED-ID'), productId: 'P' },
  { ...desk('SELECTED-SNAPSHOT'), productSelection: { product: { id: 'P' }, cartLineId: 'LINE', sourceCanvasRevision: 1 } },
]) {
  assert.equal(manualFurnitureGrowthHandles([selectedDesk]).length, 0, 'productId 或有效选品快照任一存在都按已选品处理')
  assert.equal(typeof planManualFurnitureGrowth([selectedDesk], { key: `${selectedDesk.id}:row-right`, sourceId: selectedDesk.id }, 1, ids), 'string', '过期手柄或直接调用也不能绕过已选品门禁')
}
const blockedDesk = desk('BLOCKED')
const blockingChair = { ...unrelatedChair(), id: 'BLOCKING-CHAIR', x: 5200, y: 4000 }
assert.ok(!manualFurnitureGrowthHandles([blockedDesk, blockingChair]).some(handle => handle.key === 'BLOCKED:row-right'), '非职员桌家具仍参与扩展位置碰撞校验')

const geometry = yDeskGeometry(2312, 2010)
assert.equal(geometry.arms.length, 3)
assert.ok(geometry.parts.length >= 10, '凹轮廓已三角剖分')
assert.ok(geometry.outline.every(([x, y]) => x >= -0.01 && x <= 2312.01 && y >= -0.01 && y <= 2010.01))
const topArmRight = geometry.outline[1]
const topArmCurveStart = geometry.outline[2]
assert.ok(Math.abs(topArmRight[0] - topArmCurveStart[0]) < 0.01 && topArmCurveStart[1] - topArmRight[1] > 200,
  'Y 桌臂先从外端保持直边，再进入内凹弧线')
assert.ok(Math.abs(geometry.arms[0].widthMm - 1200) < 15, 'Y 桌按 1200mm 固定衔接端口与 2312mm 标称外包等比例绘制')

let items = [desk()]
assert.deepEqual(manualFurnitureGrowthHandles(items).map(entry => entry.key).sort(),
  ['A:pair-back', 'A:pair-front', 'A:row-left', 'A:row-right'])
let result = grow(items, 'A:row-right', 3)
assert.equal(result.plan.additions.length, 3)
assert.deepEqual(result.plan.additions.map(item => Math.round(item.x)), [5200, 6400, 7600])
assert.deepEqual(result.plan.additions.map(item => !!item.mirrorX), [false, false, false], '直线桌连续扩展保持同向，不按拼接边左右镜像')
assert.ok(result.plan.additions.every(item => !item.productId && !item.productSelection))
assert.equal(result.items.find(item => item.id === 'A').manualDeskRole, 'main', '同排侧接首件为主桌')
assert.ok(result.plan.additions.every(item => item.manualDeskRole === 'continuation'), '同排侧接后续件共用桌腿，标为续桌')
assert.ok(manualFurnitureGrowthHandles(result.items).some(entry => entry.key === 'A:pair-back'), '左侧首件已有右连接时仍可向上对桌')
assert.ok(manualFurnitureGrowthHandles(result.items).some(entry => entry.key === 'A:pair-front'), '左侧首件已有右连接时仍可向下对桌')
assert.ok(manualFurnitureGrowthHandles(result.items).some(entry => entry.key === 'A:row-left'), '已有右连接不关闭开放的左端')

const leftRow = grow([desk('LEFT')], 'LEFT:row-left', 2).items
const leftMain = leftRow.find(item => item.manualDeskRole === 'main')
assert.equal(leftMain.x, Math.min(...leftRow.map(item => item.x)), '向左扩展默认最左端为主桌')
const leftMiddle = leftRow.find(item => item.id !== leftMain.id && item.id !== 'LEFT')
assert.equal(canSetManualFurnitureMain(leftRow, leftMiddle.id), false, '一排中间件不是主桌候选')
assert.equal(canSetManualFurnitureMain(leftRow, 'LEFT'), true, '用户可改选另一端为主桌')
const verticalRow = grow([{ ...desk('VERT'), rotation: 90 }], 'VERT:row-right', 2).items
assert.equal(verticalRow.find(item => item.manualDeskRole === 'main').id, 'VERT', '竖排默认最上端为主桌')

items = [desk()]
result = grow(items, 'A:pair-back')
assert.equal(result.plan.additions.length, 0, '直线桌上下对桌直接合并为一张对桌模块，不再新增第二件')
assert.equal(result.items.length, 1)
const mergedBack = result.items[0]
assert.equal(mergedBack.id, 'A')
assert.equal(mergedBack.furnitureTemplateId, 'desk-pair-desk-only', '合并后使用对桌模板')
assert.equal(mergedBack.label, '职员直线对桌')
assert.equal(mergedBack.w, 1200)
assert.equal(mergedBack.h, 1200, '上下对桌进深加倍')
assert.equal(mergedBack.y, 3400, '向上扩展后仍以原上边为顶边')
assert.equal(mergedBack.rotation, 0)
assert.equal(mergedBack.manualGroupId, undefined, '独立直线桌合并后是独立对桌模块，不带组角标')
assert.equal(mergedBack.manualDeskRole, undefined)
items = result.items
assert.deepEqual(manualFurnitureGrowthHandles(items).map(entry => entry.key).sort(), ['A:row-left', 'A:row-right'])
const selectedMergedPair = [{ ...mergedBack, productId: 'P', productSelection: { product: { id: 'P' }, cartLineId: 'LINE', sourceCanvasRevision: 1 } }]
assert.equal(manualFurnitureGrowthHandles(selectedMergedPair).length, 0, '已选品对桌不显示手柄')
result = grow(items, 'A:row-right', 3)
assert.equal(result.plan.additions.length, 3, '对桌填 3 新增三张对桌续桌')
assert.ok(result.plan.additions.every(item => item.furnitureTemplateId === 'desk-pair-desk-only' && item.w === 1200 && item.h === 1200))
assert.equal(new Set(result.plan.additions.map(item => item.manualUnitId)).size, 3)
assert.equal(result.items.length, 4)
assert.equal(result.items.filter(item => item.manualDeskRole === 'main').length, 1)
assert.equal(result.items.filter(item => item.manualDeskRole === 'continuation').length, 3)
const matrixHandles = manualFurnitureGrowthHandles(result.items)
const terminalUnitIndex = Math.max(...result.items.map(item => item.manualUnitIndex ?? 0))
const terminalPrimary = result.items.find(item => item.manualUnitIndex === terminalUnitIndex && item.manualPartIndex === 0)
assert.deepEqual(matrixHandles.filter(entry => entry.kind === 'row-left' || entry.kind === 'row-right').map(entry => entry.key).sort(),
  ['A:row-left', `${terminalPrimary.id}:row-right`].sort(), '对桌行只显示真实开放的左右两端，中间不显示无效加号')

const lPairModule = { ...desk('L-PAIR-MOD', 'desk-l-pair-desk-only'), w: 1400, h: 2800, wingWidthMm: 550, label: '职员L型对桌', y: 3000 }
assert.deepEqual(manualFurnitureGrowthHandles([lPairModule]).map(entry => entry.kind).sort(),
  ['pair-back', 'pair-front', 'row-left', 'row-right'], '职员L型对桌沿用职员L桌的上下左右添加规则')
assert.ok(manualFurnitureGrowthHandles([lPairModule]).every(entry => entry.combinations?.join(',') === 'mirror,same'),
  '职员L型对桌四个方向都提供镜像/同向组合')
const lPairBack = grow([lPairModule], 'L-PAIR-MOD:pair-back', 1, 'mirror')
assert.equal(lPairBack.plan.additions.length, 1)
assert.equal(lPairBack.plan.additions[0].furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(lPairBack.plan.additions[0].w, 1400)
assert.equal(lPairBack.plan.additions[0].h, 2800)
assert.equal(lPairBack.plan.additions[0].rotation, 180, '职员L型对桌镜像组合沿用L桌翻转规则')
assert.equal(lPairBack.plan.additions[0].mirrorX, true)
const lPairSame = grow([lPairModule], 'L-PAIR-MOD:pair-front', 1, 'same')
assert.equal(lPairSame.plan.additions[0].rotation, 0, '职员L型对桌同向组合同向放置')
assert.equal(lPairSame.plan.additions[0].mirrorX, undefined)
const lPairRow = grow([lPairModule], 'L-PAIR-MOD:row-right', 2)
assert.equal(lPairRow.plan.additions.length, 2)
assert.ok(lPairRow.plan.additions.every(item => item.furnitureTemplateId === 'desk-l-pair-desk-only'
  && item.w === 1400 && item.h === 2800 && item.manualUnitKind === 'single'))
assert.deepEqual(lPairRow.plan.additions.map(item => item.x), [5400, 6800], '镜像续桌沿固定方向依次外推，不叠回源桌')
assert.ok(lPairRow.items.every((item, index) => lPairRow.items.slice(index + 1).every(other => !furnitureIntersects(item, other))),
  '职员L型对桌批量左右扩展互不重叠')
assert.equal(lPairRow.items.find(item => item.id === 'L-PAIR-MOD').manualDeskRole, 'main')
assert.ok(lPairRow.items.filter(item => item.id !== 'L-PAIR-MOD').every(item => item.manualDeskRole === 'continuation'))
const lPairRowFocus = grow([lPairModule], 'L-PAIR-MOD:row-right', 1).plan.additions[0]
const lPairRowSelected = [{ ...lPairModule, productId: 'P' }, lPairRowFocus]
assert.ok(manualFurnitureGrowthHandles(lPairRowSelected).every(entry => entry.sourceId !== lPairModule.id), '已选品的职员L型对桌不提供扩展源')

const frontPair = grow([desk('F')], 'F:pair-front')
const mergedFront = frontPair.plan.updates.find(item => item.id === 'F')
assert.equal(mergedFront.y, 4000, '向下合并后保持原上边')
assert.equal(mergedFront.h, 1200)
assert.equal(mergedFront.furnitureTemplateId, 'desk-pair-desk-only')
assert.equal(frontPair.plan.additions.length, 0)
const angledSource = { ...desk('ANGLED'), rotation: 37, mirrorX: true, mirrorY: true }
const angledPair = grow([angledSource], 'ANGLED:pair-front')
const angledMerged = angledPair.plan.updates.find(item => item.id === 'ANGLED')
assert.equal(angledMerged.rotation, 37, '旋转后的直线桌合并保留朝向')
assert.equal(angledMerged.w, 1200)
assert.equal(angledMerged.h, 1200)
assert.equal(angledMerged.furnitureTemplateId, 'desk-pair-desk-only')
assert.deepEqual(manualFurnitureGrowthHandles(frontPair.items).map(entry => entry.key).sort(), ['F:row-left', 'F:row-right'])

let matrixFromSingles = grow([desk('MATRIX-1')], 'MATRIX-1:row-right', 2).items
const matrixLowerIds = matrixFromSingles.map(item => item.id)
for (const sourceId of matrixLowerIds) {
  matrixFromSingles = grow(matrixFromSingles, `${sourceId}:pair-back`).items
}
assert.equal(matrixFromSingles.length, 3, '三张同排直线桌逐张上加号后各自合并为对桌')
assert.ok(matrixFromSingles.every(item => item.furnitureTemplateId === 'desk-pair-desk-only' && item.w === 1200 && item.h === 1200 && item.y === 3400))
assert.equal(matrixFromSingles.filter(item => item.manualDeskRole === 'main').length, 1,
  '逐张向上合并成对桌后，同排侧接仍只保留一个主桌')
assert.equal(matrixFromSingles.filter(item => item.manualDeskRole === 'continuation').length, 2)

const rowAndPair = grow([desk('R')], 'R:row-right', 2)
const lastRowItem = rowAndPair.plan.additions.at(-1)
const withPair = grow(rowAndPair.items, `${lastRowItem.id}:pair-back`)
assert.equal(withPair.items.find(item => item.id === 'R').manualDeskRole, 'main')
assert.equal(withPair.items.find(item => item.id === lastRowItem.id).manualDeskRole, 'continuation')
assert.equal(withPair.items.find(item => item.id === lastRowItem.id).furnitureTemplateId, 'desk-pair-desk-only', '排尾直线桌合并为对桌')
assert.ok(manualFurnitureGrowthHandles(withPair.items).some(entry => entry.key === 'R:row-left'), '图五首件仍可从左端扩展')
assert.ok(manualFurnitureGrowthHandles(withPair.items).some(entry => entry.key === 'R:pair-back'), '图五首件仍可向上扩展')
const reassigned = withManualFurnitureMain(withPair.items, lastRowItem.id)
assert.equal(reassigned.find(item => item.id === lastRowItem.id).manualDeskRole, 'main')
assert.equal(reassigned.find(item => item.id === 'R').manualDeskRole, 'continuation', '更换主桌只影响同一侧接链')
const mergedRowPieces = reassigned.filter(item => item.furnitureTemplateId === 'desk-pair-desk-only')
assert.equal(mergedRowPieces.length, 1)
assert.equal(mergedRowPieces[0].manualDeskRole, 'main')

const rotatedGroup = rotateManualFurnitureItems(withPair.items, 90)
const beforeFirst = withPair.items[0], beforeSecond = withPair.items[1]
const afterFirst = rotatedGroup.find(item => item.id === beforeFirst.id), afterSecond = rotatedGroup.find(item => item.id === beforeSecond.id)
const beforeDx = beforeSecond.x - beforeFirst.x, beforeDy = beforeSecond.y - beforeFirst.y
assert.ok(Math.abs((afterSecond.x - afterFirst.x) + beforeDy) < 0.01)
assert.ok(Math.abs((afterSecond.y - afterFirst.y) - beforeDx) < 0.01, '整组旋转保持相对位置')
assert.ok(rotatedGroup.every(item => item.rotation === (withPair.items.find(source => source.id === item.id).rotation + 90) % 360))
const mirroredGroup = mirrorManualFurnitureItems(withPair.items, 'x')
assert.ok(Math.abs((mirroredGroup[1].x - mirroredGroup[0].x) + beforeDx) < 0.01, '整组镜像同时翻转相对位置')
assert.equal(mirroredGroup[0].rotation, 0)
assert.equal(mirroredGroup[0].mirrorX, true)

const manuallyPlaced = { ...desk('MANUAL-2'), x: 5200 }
assert.equal(furnitureIntersects(desk('MANUAL-1'), manuallyPlaced), false, '目录连续放置 0mm 侧向贴边不算重叠')
const attachedPlacement = attachManualFurniturePlacement([desk('MANUAL-1')], manuallyPlaced, ids)
assert.equal(new Set(attachedPlacement.map(item => item.manualGroupId)).size, 1, '目录连续贴边放置自动建立侧接组')
assert.equal(attachedPlacement[0].manualDeskRole, 'main')
assert.equal(attachedPlacement[1].manualDeskRole, 'continuation', '连续放置的第二张桌省下左侧桌腿')
assert.equal(attachedPlacement[1].manualParentAnchorId, 'row-right')
const manualPairPlacement = attachManualFurniturePlacement([desk('PAIR-MANUAL-1')],
  { ...desk('PAIR-MANUAL-2'), y: 4600 }, ids)
assert.equal(manualPairPlacement.length, 1, '目录上下贴边放置直接合并为一张对桌模块')
assert.equal(manualPairPlacement[0].id, 'PAIR-MANUAL-1')
assert.equal(manualPairPlacement[0].furnitureTemplateId, 'desk-pair-desk-only')
assert.equal(manualPairPlacement[0].label, '职员直线对桌')
assert.equal(manualPairPlacement[0].w, 1200)
assert.equal(manualPairPlacement[0].h, 1200)
assert.equal(manualPairPlacement[0].y, 4000, '向下合并后保持原桌上边')
assert.equal(manualPairPlacement[0].manualGroupId, undefined, '合并后的独立对桌不带组角标')
assert.ok(manualFurnitureGrowthHandles(manualPairPlacement).some(entry => entry.kind === 'row-right'), '合并后的对桌可从左右扩展')
const customPlaced = { ...desk('CUSTOM-PLACED', 'custom-raised-desk'), label: '900 mm 定制桌', y: 4600, heightMm: 900,
  moduleSnapshot: { id: 'custom-raised-desk', name: '900 mm 定制桌', glyphTemplateId: 'desk-straight-desk-only', kind: 'desk', heightMm: 900, custom: true } }
const customContact = attachManualFurniturePlacement([desk('STOCK')], customPlaced, ids)
assert.equal(customContact.length, 2, '从目录将定制桌贴边到内置桌时，两张桌都保留')
assert.equal(new Set(customContact.map(item => item.manualUnitId)).size, 1)
assert.deepEqual(customContact.find(item => item.id === customPlaced.id).moduleSnapshot, customPlaced.moduleSnapshot)
const raisedStock = { ...desk('RAISED'), heightMm: 900 }
const raisedPair = grow([raisedStock], 'RAISED:pair-back').items
assert.deepEqual(raisedPair.map(item => item.heightMm), [900, 900], '改过高度的内置桌也保留实例规格')
const selectedSourcePlacement = attachManualFurniturePlacement([{ ...desk('SELECTED-SRC'), productId: 'P' }],
  { ...desk('SELECTED-NEW'), y: 4600 }, ids)
assert.equal(selectedSourcePlacement.length, 2, '已选品直线桌贴边不合并，避免改变已绑定商品')
assert.ok(selectedSourcePlacement.every(item => item.manualUnitKind === 'pair'))
const separatePlacement = attachManualFurniturePlacement([desk('SEPARATE-1')], { ...desk('SEPARATE-2'), x: 6000 }, ids)
assert.ok(separatePlacement.every(item => !item.manualGroupId), '未贴边的目录放置保持独立')
const legacyPairItems = [
  { ...desk('DUAL-A'), y: 3400, manualGroupId: 'mg-legacy', manualUnitId: 'mu-legacy', manualUnitIndex: 0, manualUnitKind: 'pair', manualPartIndex: 0, manualDeskRole: 'main' },
  { ...desk('DUAL-BASE-BOTTOM'), y: 4000, manualGroupId: 'mg-legacy', manualUnitId: 'mu-legacy', manualUnitIndex: 0, manualUnitKind: 'pair', manualPartIndex: 1, manualParentId: 'DUAL-A', manualParentAnchorId: 'pair-front', manualDeskRole: 'main' },
]
const dualTop = attachManualFurniturePlacement(legacyPairItems, { ...desk('DUAL-TOP'), x: 5200, y: 3400 }, ids)
const dualBoth = attachManualFurniturePlacement(dualTop, { ...desk('DUAL-BOTTOM'), x: 5200, y: 4000 }, ids)
assert.equal(dualBoth.find(item => item.id === 'DUAL-BASE-BOTTOM').manualDeskRole, 'main')
assert.equal(dualBoth.find(item => item.id === 'DUAL-BOTTOM').manualDeskRole, 'continuation',
  '同时贴到上桌和左桌时仍选择有效左右侧接，1-5 应为 1-4 的续桌')
assert.equal(dualBoth.find(item => item.id === 'DUAL-BOTTOM').manualParentId, 'DUAL-BASE-BOTTOM')

const lDesk = { ...desk('L', 'desk-l-desk-only'), w: 1400, h: 1400, wingWidthMm: 550 }
const rotatedHandleItems = [{ ...desk('ROTATED-HANDLES'), rotation: 90 }]
const rotatedHandles = manualFurnitureGrowthHandles(rotatedHandleItems)
const rotatedPoint = key => rotatedHandles.find(entry => entry.key === key)
assert.deepEqual([rotatedPoint('ROTATED-HANDLES:row-left').x, rotatedPoint('ROTATED-HANDLES:row-left').y], [4600, 3700], '旋转后左侧加号跟随实际添加入口定位')
assert.deepEqual([rotatedPoint('ROTATED-HANDLES:row-right').x, rotatedPoint('ROTATED-HANDLES:row-right').y], [4600, 4900], '旋转后右侧加号跟随实际添加入口定位')
assert.deepEqual([rotatedPoint('ROTATED-HANDLES:pair-back').x, rotatedPoint('ROTATED-HANDLES:pair-back').y], [4900, 4300], '旋转后上侧加号跟随实际添加入口定位')
assert.deepEqual([rotatedPoint('ROTATED-HANDLES:pair-front').x, rotatedPoint('ROTATED-HANDLES:pair-front').y], [4300, 4300], '旋转后下侧加号跟随实际添加入口定位')
const lPair = grow([lDesk], 'L:pair-back')
assert.equal(lPair.plan.additions.length, 0, 'L桌上下镜像拼合直接合并为一张职员L型对桌')
assert.equal(lPair.items.length, 1, '合并后不再保留两张独立 L 桌')
const mergedLPair = lPair.items[0]
assert.equal(mergedLPair.id, 'L')
assert.equal(mergedLPair.furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(mergedLPair.label, '职员L型对桌')
assert.equal(mergedLPair.w, 1400)
assert.equal(mergedLPair.h, 2800)
assert.equal(mergedLPair.x, 4000)
assert.equal(mergedLPair.y, 2600, '向上合并保持原下桌上边位置')
assert.equal(mergedLPair.rotation, 0)
assert.equal(mergedLPair.mirrorX, true)
assert.equal(mergedLPair.manualGroupId, undefined, '独立L桌合并后为独立对桌模块')
assert.equal(mergedLPair.manualUnitId, undefined)
const mergedLPairHandles = manualFurnitureGrowthHandles(lPair.items)
assert.deepEqual(mergedLPairHandles.map(entry => entry.kind).sort(),
  ['pair-back', 'pair-front', 'row-left', 'row-right'], '合并后的职员L型对桌沿用L桌四向扩展')
const lFront = grow([lDesk], 'L:pair-front')
assert.equal(lFront.plan.additions.length, 1, '向下默认镜像是外侧横条轮廓，不强行改成中间横臂对桌')
assert.equal(lFront.items.length, 2)
const lDeskTop = { ...lDesk, id: 'L-TOP', y: 2600, rotation: 180, mirrorX: true }
const placedLPair = attachManualFurniturePlacement([lDesk], lDeskTop, ids)
assert.equal(placedLPair.length, 1, '上下贴边的两张L桌直接合并为职员L型对桌')
assert.equal(placedLPair[0].id, 'L')
assert.equal(placedLPair[0].furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(placedLPair[0].y, 2600)
const sameStacked = attachManualFurniturePlacement([lDesk], { ...lDesk, id: 'L-SAME-STACK', y: 2600 }, ids)
assert.equal(sameStacked.length, 2, '同向叠放 L 桌轮廓不是职员L型对桌，不合并改变占地')
const movedBack = reconcileManualFurnitureMove(
  [lDesk, { ...lDeskTop, id: 'L-MOVED', y: 900 }],
  [{ ...lDeskTop, id: 'L-MOVED', y: 2600 }],
  ids,
)
assert.deepEqual(movedBack.removedIds, ['L-MOVED'], '移动 L 桌贴回另一张 L 桌后合并为对桌')
assert.equal(movedBack.updates.get('L')?.furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(movedBack.updates.get('L')?.w, 1400)
assert.equal(movedBack.updates.get('L')?.h, 2800)
const lRowMirror = grow([lDesk], 'L:row-right', 1, 'mirror')
assert.equal(lRowMirror.plan.additions.length, 0, 'L桌左右镜像拼合直接合并为一张职员L型对桌')
assert.equal(lRowMirror.items.length, 1)
assert.equal(lRowMirror.items[0].furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(lRowMirror.items[0].label, '职员L型对桌')
assert.equal(lRowMirror.items[0].w, 2800)
assert.equal(lRowMirror.items[0].h, 1400)
assert.equal(lRowMirror.items[0].x, 4000)
assert.equal(lRowMirror.items[0].y, 4000)
assert.equal(lRowMirror.items[0].mirrorX, undefined)
assert.equal(lRowMirror.items[0].manualGroupId, undefined)
assert.deepEqual(manualFurnitureGrowthHandles(lRowMirror.items).map(entry => entry.kind).sort(),
  ['pair-back', 'pair-front', 'row-left', 'row-right'])
const lRowMirrorBatch = grow([lDesk], 'L:row-right', 3, 'mirror')
assert.equal(lRowMirrorBatch.items.length, 2, 'L 桌镜像批量填 3 后相邻成对桌合并为两张对桌模块')
assert.ok(lRowMirrorBatch.items.every(item => item.furnitureTemplateId === 'desk-l-pair-desk-only'))
assert.ok(lRowMirrorBatch.items.every(item => item.w === 2800 && item.h === 1400))
assert.deepEqual(lRowMirrorBatch.items.map(item => [item.x, item.y]), [[4000, 4000], [6800, 4000]], '两对模块依次衔接且不重叠')
assert.equal(lRowMirrorBatch.items[0].id, 'L', '首对沿用源桌 ID')
assert.equal(lRowMirrorBatch.plan.additions.length, 1)
assert.equal(new Set(lRowMirrorBatch.items.map(item => item.manualGroupId)).size, 1, '批量形成的多对模块保持同一行组')
assert.equal(lRowMirrorBatch.items.filter(item => item.manualDeskRole === 'main').length, 1)
assert.equal(lRowMirrorBatch.items.filter(item => item.manualDeskRole === 'continuation').length, 1)
assert.equal(lRowMirrorBatch.items[1].manualParentId, lRowMirrorBatch.items[0].id)
assert.ok(!furnitureIntersects(lRowMirrorBatch.items[0], lRowMirrorBatch.items[1]), '成对模块之间不重叠')
assert.ok(manualFurnitureGrowthHandles(lRowMirrorBatch.items).some(entry => entry.kind === 'row-right'), '批量合并后仍可继续行扩展')
const lRowMirrorBatch2 = grow([lDesk], 'L:row-right', 2, 'mirror')
assert.equal(lRowMirrorBatch2.items.length, 2, 'L 镜像批量填 2 合并首对并保留末尾单桌')
assert.equal(lRowMirrorBatch2.items[0].furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(lRowMirrorBatch2.items[1].furnitureTemplateId, 'desk-l-desk-only')
assert.equal(lRowMirrorBatch2.items[1].x, 6800, '剩余单桌接在对桌模块右侧')
const lRowMirrorBatch4 = grow([lDesk], 'L:row-right', 4, 'mirror')
assert.equal(lRowMirrorBatch4.items.length, 3, 'L 镜像批量填 4 合并前两对并保留末尾单桌')
assert.deepEqual(lRowMirrorBatch4.items.map(item => item.furnitureTemplateId),
  ['desk-l-pair-desk-only', 'desk-l-pair-desk-only', 'desk-l-desk-only'])
const rotatedBatchPair = rotateManualFurnitureItems(lRowMirrorBatch.items, 90)
assert.ok(rotatedBatchPair.every(item => item.furnitureTemplateId === 'desk-l-pair-desk-only'), '批量合并的对桌可整组旋转')
const mirroredBatchPair = mirrorManualFurnitureItems(lRowMirrorBatch.items, 'x')
assert.ok(mirroredBatchPair.every(item => item.furnitureTemplateId === 'desk-l-pair-desk-only' && item.mirrorX === true), '批量合并的对桌可整组镜像')
const copiedBatchPair = rekeyManualFurnitureCopies(prepareManualFurnitureCopies(lRowMirrorBatch.items, lRowMirrorBatch.items), ids)
assert.equal(copiedBatchPair.length, 2, '批量合并的对桌行可整组复制')
assert.equal(new Set(copiedBatchPair.map(item => item.manualGroupId)).size, 1)
assert.ok(copiedBatchPair.every(item => item.furnitureTemplateId === 'desk-l-pair-desk-only' && item.w === 2800 && item.h === 1400))
const lRowSame = grow([lDesk], 'L:row-right', 1, 'same')
assert.equal(lRowSame.plan.additions.length, 1, 'L桌同向并排仍是主续桌，不合并')
assert.equal(lRowSame.items.length, 2)
const placedRowLPair = attachManualFurniturePlacement([lDesk],
  { ...lDesk, id: 'L-MIRROR-R', x: lDesk.x + lDesk.w, mirrorX: true }, ids)
assert.equal(placedRowLPair.length, 1, '左右镜像贴边的两张L桌直接合并为横向职员L型对桌')
assert.equal(placedRowLPair[0].id, 'L')
assert.equal(placedRowLPair[0].furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(placedRowLPair[0].w, 2800)
assert.equal(placedRowLPair[0].h, 1400)
const movedRowBack = reconcileManualFurnitureMove(
  [lDesk, { ...lDesk, id: 'L-MIRROR-R', x: 9000, mirrorX: true }],
  [{ ...lDesk, id: 'L-MIRROR-R', x: lDesk.x + lDesk.w, mirrorX: true }],
  ids,
)
assert.deepEqual(movedRowBack.removedIds, ['L-MIRROR-R'], '移动镜像 L 桌横向贴回后合并为对桌')
assert.equal(movedRowBack.updates.get('L')?.furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(movedRowBack.updates.get('L')?.w, 2800)
assert.equal(movedRowBack.updates.get('L')?.h, 1400)
const legacyLPairItems = [
  { ...lDesk, id: 'L', manualGroupId: 'mg-l', manualUnitId: 'mu-l', manualUnitIndex: 0, manualUnitKind: 'pair', manualPartIndex: 0, manualDeskRole: 'main' },
  { ...lDesk, id: 'L-LEGACY-TOP', y: 2600, rotation: 180, mirrorX: true,
    manualGroupId: 'mg-l', manualUnitId: 'mu-l', manualUnitIndex: 0, manualUnitKind: 'pair', manualPartIndex: 1,
    manualParentId: 'L', manualParentAnchorId: 'pair-back', manualDeskRole: 'main' },
]
const lThird = grow(legacyLPairItems, 'L:pair-front')
assert.equal(lThird.items.length, 3, '旧版 L 两桌对桌单元仍可继续添加')
assert.equal(lThird.plan.additions[0].manualUnitKind, 'single', '后续 L 新桌建立独立单元')
assert.equal(Math.max(...[...new Set(lThird.items.map(item => item.manualUnitId))].map(unitId => lThird.items.filter(item => item.manualUnitId === unitId).length)), 2,
  'L 后续扩展不会形成三件伪装成对桌的单元')
const lPairDirectionBatch = grow([lDesk], 'L:pair-front', 2)
assert.equal(lPairDirectionBatch.plan.additions.length, 2, 'L 对桌方向也允许填写数量')
assert.equal(lPairDirectionBatch.plan.additions[0].manualUnitKind, 'pair')
assert.equal(lPairDirectionBatch.plan.additions[1].manualUnitKind, 'single', '批量后续件独立建单元')
const lExistingPairBatch = grow(legacyLPairItems, 'L:pair-front', 2)
assert.equal(lExistingPairBatch.plan.additions.length, 2, '旧版 L 对桌后每个方向仍可批量添加')
assert.ok(lExistingPairBatch.plan.additions.every(item => item.manualUnitKind === 'single'))
const lRow = grow(legacyLPairItems, 'L:row-left', 2)
assert.equal(lRow.plan.additions.length, 4)
assert.deepEqual(lRow.plan.additions.map(item => !!item.mirrorX), [true, false, false, true], 'L 桌左右扩展按拼接边逐次镜像')
const lSamePair = grow([lDesk], 'L:pair-back', 1, 'same')
assert.equal(lSamePair.plan.additions.length, 1, 'L 同向上下组合保持两张 L 桌')
assert.equal(lSamePair.plan.additions[0].furnitureTemplateId, 'desk-l-desk-only')
assert.equal(lSamePair.plan.additions[0].rotation, lDesk.rotation, 'L 同向对桌保持原旋转角')
assert.equal(lSamePair.plan.additions[0].mirrorX, lDesk.mirrorX, 'L 同向对桌不再强制镜像')
for (const rotation of [0, 90, 180, 270]) for (const mirrorX of [false, true]) {
  const id = `L-OPEN-${rotation}-${mirrorX}`
  const source = { ...lDesk, id, rotation, mirrorX }
  const merged = grow([source], `${id}:pair-back`, 1, 'mirror')
  assert.equal(merged.plan.additions.length, 0, `旋转镜像 L 桌上下镜像仍合并：rotation=${rotation}, mirrorX=${mirrorX}`)
  assert.equal(merged.items[0].furnitureTemplateId, 'desk-l-pair-desk-only')
  for (const combination of ['mirror', 'same']) {
    const paired = grow([source], `${id}:pair-back`, 1, combination).items
    const rowHandles = manualFurnitureGrowthHandles(paired).filter(entry => entry.sourceId === id
      && (entry.kind === 'row-left' || entry.kind === 'row-right')).map(entry => entry.kind).sort()
    assert.deepEqual(rowHandles, ['row-left', 'row-right'],
      `L 对桌后仍保留左右扩展：rotation=${rotation}, mirrorX=${mirrorX}, combination=${combination}`)
  }
}
const lRowMerge = grow([lDesk], 'L:row-right', 1, 'same')
const lRowSource = lRowMerge.items.find(item => item.id === 'L')
const lRowChildAbove = grow(lRowMerge.items, `${lRowSource.id}:pair-back`)
const lRowMerged = lRowChildAbove.items.find(item => item.id === lRowSource.id)
assert.equal(lRowChildAbove.items.filter(item => item.furnitureTemplateId === 'desk-l-pair-desk-only').length, 1,
  '同排中的 L 桌向上合并为对桌模块')
assert.equal(lRowMerged.manualGroupId, lRowMerge.items[0].manualGroupId, '行内合并保留原组')
assert.equal(lRowMerged.w, 1400)
assert.equal(lRowMerged.h, 2800)
const lSameRow = grow([lDesk], 'L:row-right', 2, 'same')
assert.deepEqual(lSameRow.plan.additions.map(item => item.rotation), [0, 0])
assert.deepEqual(lSameRow.plan.additions.map(item => !!item.mirrorX), [false, false], 'L 同向批量扩展全部保持原朝向')
assert.equal(lSameRow.items.filter(item => item.manualDeskRole === 'main').length, 1, '同向侧接仍只保留一个主桌')
assert.equal(lSameRow.items.filter(item => item.manualDeskRole === 'continuation').length, 2)
const lMixed = grow(lSameRow.items, `${lSameRow.plan.additions.at(-1).id}:row-right`, 1, 'mirror')
assert.equal(lMixed.plan.additions.length, 0, '同向行末尾切回镜像组合时直接合并为横向对桌')
const mixedPair = lMixed.items.find(item => item.id === lSameRow.plan.additions.at(-1).id)
assert.equal(mixedPair?.furnitureTemplateId, 'desk-l-pair-desk-only')
assert.equal(mixedPair?.w, 2800)
assert.equal(mixedPair?.h, 1400)
assert.equal(mixedPair?.manualGroupId, lSameRow.items[0].manualGroupId, '同向行合并保留原组')
assert.equal(lMixed.items.length, lSameRow.items.length, '合并用新对桌替换末尾 L 桌')
const straightSameRequest = grow([desk('STRAIGHT-SAME')], 'STRAIGHT-SAME:row-right', 1, 'same')
assert.equal(straightSameRequest.plan.additions[0].mirrorX, undefined, '组合方式参数不改变直线桌规则')

const yDesk = { ...desk('Y', 'desk-y-desk-only'), w: 2312, h: 2010, label: '职员 Y 桌' }
assert.deepEqual(manualFurnitureGrowthHandles([yDesk]).map(entry => entry.key), ['Y:y-arm:0', 'Y:y-arm:1', 'Y:y-arm:2'])
const yTypeSource = { ...yDesk, id: 'Y-TYPE' }
assert.deepEqual(manualFurnitureGrowthHandles([yTypeSource])[0].growthTypes, ['straight', 'y'], 'Y 臂可选择直线对桌或 Y 桌')
const yTypeResult = grow([yTypeSource], 'Y-TYPE:y-arm:0', 2, 'mirror', 'y')
assert.equal(yTypeResult.plan.additions.length, 2, 'Y 臂填 2 新增两张 Y 桌')
assert.ok(yTypeResult.plan.additions.every(item => item.furnitureTemplateId === 'desk-y-desk-only'))
for (const added of yTypeResult.plan.additions) {
  const blockers = yTypeResult.items.filter(item => item.id !== added.id)
  assert.ok(blockers.every(item => !furnitureIntersects(added, item)), '连续新增 Y 桌不得与已有家具重叠')
}
const firstYType = yTypeResult.plan.additions[0]
const firstYTypeHandles = manualFurnitureGrowthHandles(yTypeResult.items).filter(entry => entry.sourceId === firstYType.id && entry.kind === 'y-arm')
assert.ok(!firstYTypeHandles.some(entry => entry.armIndex === 0), '新 Y 与父级连接的臂不再显示加号')
assert.ok(!firstYTypeHandles.some(entry => entry.armIndex === 1), '用于接续下一张 Y 的臂也正确关闭')
assert.ok(firstYTypeHandles.some(entry => entry.armIndex === 2), '新 Y 未使用的臂继续开放')
assert.equal(yTypeResult.items.filter(item => item.manualDeskRole === 'main').length, 1, '连续 Y 组仍只保留一个主桌')
let yResult = grow([yDesk], 'Y:y-arm:0')
assert.equal(yResult.plan.additions.length, 1, 'Y 臂左键新增一张对桌模块')
assert.ok(yResult.plan.additions.every(item => item.furnitureTemplateId === 'desk-pair-desk-only'))
assert.ok(yResult.plan.additions.every(item => item.w === 1200 && item.h === 1200), 'Y 续桌使用 1200×1200 对桌尺寸')
const [yFirst] = yResult.plan.additions
assert.equal(yFirst.label, '职员直线对桌')
assert.equal(yFirst.rotation, (yFirst.manualFlowAngle + 360) % 360)
assert.equal(yFirst.manualFlowStepMm, 1200)
assert.equal(yFirst.manualChainOrder, 1)
assert.equal(yFirst.manualParentId, 'Y')
assert.equal(yFirst.manualParentAnchorId, 'y-arm-0')
assert.ok(furnitureIntersects(yFirst, yDesk) === false, 'Y 第 1 臂对桌不得压占 Y 桌')
assert.equal(yResult.items.find(item => item.id === 'Y').manualDeskRole, 'main')
assert.equal(yFirst.manualDeskRole, 'continuation', 'Y 臂续桌沿链路标为续桌')
assert.equal(yFirst.manualUnitKind, 'single')
assert.ok(manualFurnitureGrowthHandles(yResult.items).some(entry => entry.key === `${yFirst.id}:y-chain`))
assert.equal(manualFurnitureGrowthHandles(yResult.items).filter(entry => entry.kind === 'y-arm').length, 2)
for (const armIndex of [1, 2]) {
  const next = grow(yResult.items, `Y:y-arm:${armIndex}`)
  assert.equal(next.plan.additions.length, 1)
  for (const added of next.plan.additions) {
    assert.equal(added.furnitureTemplateId, 'desk-pair-desk-only')
    assert.equal(furnitureIntersects(added, yDesk), false, `Y 第 ${armIndex + 1} 臂对桌不得压占 Y 桌`)
  }
  yResult = next
}
assert.equal(yResult.items.length, 4, '三个 Y 臂各独立添加一张对桌模块')
const firstChain = yResult.items.find(item => item.manualParentAnchorId === 'y-arm-0')
const chainTerminal = firstChain
const chainKey = `${chainTerminal.id}:y-chain`
const yExtended = grow(yResult.items, chainKey, 3)
assert.equal(yExtended.plan.additions.length, 3, 'Y 对桌末端填 3 新增三张对桌模块')
assert.deepEqual(yExtended.plan.additions.map(item => item.manualChainOrder), [2, 3, 4])
assert.ok(yExtended.plan.additions.every(item => item.furnitureTemplateId === 'desk-pair-desk-only' && item.w === 1200 && item.h === 1200))
assert.equal(yExtended.plan.additions[0].manualParentId, chainTerminal.id)
assert.equal(yExtended.plan.additions[1].manualParentId, yExtended.plan.additions[0].id)
const radialAngle = chainTerminal.manualFlowAngle * Math.PI / 180
for (const [previous, current] of [[chainTerminal, yExtended.plan.additions[0]], [yExtended.plan.additions[0], yExtended.plan.additions[1]], [yExtended.plan.additions[1], yExtended.plan.additions[2]]]) {
  const dx = (current.x + current.w / 2) - (previous.x + previous.w / 2)
  const dy = (current.y + current.h / 2) - (previous.y + previous.h / 2)
  assert.ok(Math.abs(dx * Math.cos(radialAngle) + dy * Math.sin(radialAngle) - 1200) < 0.01, 'Y 链路对桌沿径向依次贴边')
  assert.ok(Math.abs(-dx * Math.sin(radialAngle) + dy * Math.cos(radialAngle)) < 0.01, 'Y 链路对桌中心保持在同一条径向线上')
}
for (const added of yExtended.plan.additions) {
  const blockers = yExtended.items.filter(item => item.id !== added.id)
  assert.equal(blockers.some(item => furnitureIntersects(added, item)), false, `Y 链路 ${added.manualChainOrder} 不得与其他家具重叠`)
}
for (const transformed of [rotateManualFurnitureItems(yResult.items, 37), mirrorManualFurnitureItems(yResult.items, 'x')]) {
  const continued = grow(transformed, chainKey, 1)
  assert.equal(continued.plan.additions.length, 1)
  assert.equal(continued.plan.additions[0].furnitureTemplateId, 'desk-pair-desk-only')
  for (const added of continued.plan.additions) {
    const blockers = continued.items.filter(item => item.id !== added.id)
    assert.equal(blockers.some(item => furnitureIntersects(added, item)), false, '整组旋转/镜像后的 Y 链路仍按实际桌边扩展')
  }
}

const yTwo = grow([{ ...yDesk }], 'Y:y-arm:0', 2)
assert.equal(yTwo.plan.additions.length, 2, 'Y 对桌状态填 2 新增两张对桌模块')
const terminal = yTwo.plan.additions.at(-1)
assert.equal(terminal.manualUnitKind, 'single')
assert.equal(terminal.manualChainOrder, 2)
assert.equal(grow(yTwo.items, `${terminal.id}:y-chain`, 3).plan.additions.length, 3)

// 旧版 Y 链路：每对是两张分开的直线桌（chainOrder 1/2 共用 pair 单元），继续加应生成新的单张对桌模块。
const legacyY = { ...desk('OLD-Y', 'desk-y-desk-only'), x: 1000, y: 1000, w: 2312, h: 2010, manualGroupId: 'mg-old-y', manualDeskRole: 'main' }
const legacyPairFirst = {
  ...desk('OLD-Y-1', 'desk-straight-desk-only'), x: 2600, y: 1700, w: 1200, h: 600,
  manualGroupId: 'mg-old-y', manualUnitId: 'mu-old', manualUnitIndex: 1, manualUnitKind: 'pair', manualPartIndex: 0,
  manualChainOrder: 1, manualFlowAngle: 0, manualFlowStepMm: 1200,
  manualParentId: 'OLD-Y', manualParentAnchorId: 'y-arm-0', manualDeskRole: 'continuation',
}
const legacyPairSecond = {
  ...desk('OLD-Y-2', 'desk-straight-desk-only'), x: 2600, y: 2300, w: 1200, h: 600, rotation: 180, mirrorX: true,
  manualGroupId: 'mg-old-y', manualUnitId: 'mu-old', manualUnitIndex: 1, manualUnitKind: 'pair', manualPartIndex: 1,
  manualChainOrder: 2, manualFlowAngle: 0, manualFlowStepMm: 1200,
  manualParentId: 'OLD-Y-1', manualParentAnchorId: 'y-chain', manualDeskRole: 'continuation',
}
const legacyYItems = [legacyY, legacyPairFirst, legacyPairSecond]
const legacyHandle = manualFurnitureGrowthHandles(legacyYItems).find(entry => entry.key === 'OLD-Y-2:y-chain')
assert.ok(legacyHandle, '旧版 Y 两张直线桌链路保留末端续桌加号')
assert.equal(legacyHandle.x, 3800, '旧链路末端加号仍在两张桌组成的对桌中心线末端')
assert.equal(legacyHandle.y, 2300)
const legacyExtended = grow(legacyYItems, 'OLD-Y-2:y-chain', 1)
assert.equal(legacyExtended.plan.additions.length, 1, '旧链路继续扩展新增一张对桌模块')
const legacyNewPair = legacyExtended.plan.additions[0]
assert.equal(legacyNewPair.furnitureTemplateId, 'desk-pair-desk-only')
assert.equal(legacyNewPair.w, 1200)
assert.equal(legacyNewPair.h, 1200)
assert.equal(legacyNewPair.x + legacyNewPair.w / 2, 4400, '旧链路新对桌中心接在对桌中心线径向 1200mm 处')
assert.equal(legacyNewPair.y + legacyNewPair.h / 2, 2300)
assert.equal(legacyNewPair.manualParentId, 'OLD-Y-2')
assert.equal(legacyNewPair.manualParentAnchorId, 'y-chain')
assert.equal(legacyNewPair.manualChainOrder, 3)
assert.equal(legacyExtended.items.find(item => item.id === 'OLD-Y').manualDeskRole, 'main')
assert.ok(legacyExtended.items.filter(item => item.id !== 'OLD-Y').every(item => item.manualDeskRole === 'continuation'))

const copies = rekeyManualFurnitureCopies(prepareManualFurnitureCopies(yExtended.items, yExtended.items), ids)
assert.equal(new Set(copies.map(item => item.manualGroupId)).size, 1)
assert.ok(copies.every(item => item.manualGroupId !== yExtended.items[0].manualGroupId))
assert.ok(copies.filter(item => item.manualParentId).every(item => copies.some(parent => parent.id === item.manualParentId)))
const copiedSource = yExtended.items.at(-1)
const [singleCopy] = rekeyManualFurnitureCopies(prepareManualFurnitureCopies([copiedSource], yExtended.items), ids)
assert.deepEqual(Object.keys(singleCopy).filter(key => key.startsWith('manual') && singleCopy[key] != null), [])
assert.ok(copiedSource.manualGroupId, '部分复制保留原桌所属组')

const move = (items, selected, dx, dy) => {
  const candidates = items.filter(item => selected.includes(item.id)).map(item => ({ ...item, x: item.x + dx, y: item.y + dy }))
  const { updates, removedIds } = reconcileManualFurnitureMove(items, candidates, ids)
  return items.filter(item => !removedIds.includes(item.id)).map(item => updates.get(item.id) || item)
}
const row = grow([desk()], 'A:row-right', 3).items
const sliding = move(row, [row.at(-1).id], 0, 100)
assert.equal(sliding.at(-1).manualParentId, row.at(-2).id, '沿原接缝滑动且仍共边时保留连接')
const split = move(row, row.slice(2).map(item => item.id), 0, 1000)
assert.equal(split[2].manualParentId, undefined, '清除跨越两组的父级连接')
assert.equal(split[3].manualParentId, split[2].id, '同移子集保留内部连接')
assert.notEqual(split[0].manualGroupId, split[2].manualGroupId)
assert.equal(split[2].manualDeskRole, 'main')
assert.equal(split[3].manualDeskRole, 'continuation')
const moveItems = [desk('MOVE-SRC'), { ...desk('MOVE-CAND'), y: 8000 }]
const movedCand = { ...moveItems[1], y: 4600 }
const movedMerge = reconcileManualFurnitureMove(moveItems, [movedCand], ids)
assert.deepEqual(movedMerge.removedIds, ['MOVE-CAND'], '拖动直线桌贴到另一张直线桌上下时合并，被移动件不再单独保留')
assert.equal(movedMerge.updates.get('MOVE-SRC').furnitureTemplateId, 'desk-pair-desk-only')
assert.equal(movedMerge.updates.get('MOVE-SRC').h, 1200)
assert.equal(movedMerge.updates.get('MOVE-SRC').y, 4000)
assert.equal(movedMerge.updates.has('MOVE-CAND'), false)
const selectedMoveItems = [{ ...desk('MOVE-PROD-SRC'), productId: 'P' }, { ...desk('MOVE-PROD-CAND'), y: 8000 }]
const selectedMovedCand = { ...selectedMoveItems[1], y: 4600 }
const selectedMoved = reconcileManualFurnitureMove(selectedMoveItems, [selectedMovedCand], ids)
assert.deepEqual(selectedMoved.removedIds, [], '已选品直线桌拖动贴边不合并')
assert.equal(selectedMoved.updates.get('MOVE-PROD-CAND').manualUnitKind, 'pair')

const separatedPair = grow([desk()], 'A:pair-front').items
assert.equal(separatedPair.length, 1)
assert.equal(separatedPair[0].furnitureTemplateId, 'desk-pair-desk-only')
assert.ok(move(separatedPair, ['A'], -1800, 0).every(item => !item.manualGroupId && !item.manualUnitId))

const linkedY = grow([yDesk], 'Y:y-arm:1', 1, 'mirror', 'y').items
const [rootY, childY] = linkedY
const linkedYHandles = manualFurnitureGrowthHandles(linkedY)
assert.ok(!linkedYHandles.some(handle => handle.key === `${childY.id}:y-arm:0`))
assert.ok(linkedYHandles.some(handle => handle.key === `${childY.id}:y-arm:1`), '子桌保留与父桌端口同编号的非连接臂')
const separatedY = move(linkedY, [childY.id], 4000, 0)
assert.ok(separatedY.every(item => !item.manualParentId && item.manualDeskRole !== 'continuation'))
assert.ok(manualFurnitureGrowthHandles(separatedY).some(handle => handle.key === `${rootY.id}:y-arm:1`), '放开旧接缝后重新显示父桌端口')

const mainId = yExtended.items[0].id
const withoutMain = normalizeManualFurnitureGroups(yExtended.items.filter(item => item.id !== mainId))
assert.ok(withoutMain.some(item => item.manualDeskRole === 'main'), '删除主桌后自动顺延')

const fourHidden = { ...desk('FOUR-H', 'desk-four-hidden-desk-only'), w: 2400, h: 1200, label: '四人桌（隐藏柜）' }
const fourOpen = { ...desk('FOUR-O', 'desk-four-open-desk-only'), w: 2800, h: 1200, label: '四人桌（不隐藏柜）' }
const pair = { ...desk('PAIR', 'desk-pair-desk-only'), w: 1200, h: 1200, label: '对桌' }
assert.deepEqual(manualFurnitureGrowthHandles([fourHidden]).map(entry => entry.key), ['FOUR-H:row-left', 'FOUR-H:row-right'], '四人桌只有左右加号')
assert.deepEqual(manualFurnitureGrowthHandles([pair]).map(entry => entry.key), ['PAIR:row-left', 'PAIR:row-right'], '对桌只有左右加号')
const fourRight = grow([fourHidden], 'FOUR-H:row-right', 2)
assert.equal(fourRight.plan.additions.length, 2)
const [fourPair1, fourPair2] = fourRight.plan.additions
assert.ok(fourRight.plan.additions.every(item => item.furnitureTemplateId === 'desk-pair-desk-only' && item.w === 1200 && item.h === 1200))
assert.equal(fourPair1.x, fourHidden.x + fourHidden.w, '四人桌右侧续桌贴边')
assert.equal(fourPair1.y, fourHidden.y)
assert.equal(fourPair1.manualParentId, 'FOUR-H')
assert.equal(fourPair1.manualParentAnchorId, 'row-right')
assert.equal(fourPair2.x, fourPair1.x + 1200, '连续续桌依次向右')
assert.equal(fourPair2.manualParentId, fourPair1.id)
const fourRightItems = fourRight.items
assert.equal(fourRightItems.find(item => item.id === 'FOUR-H').manualDeskRole, 'main', '左端四人桌为主桌')
assert.ok(fourRightItems.filter(item => item.id !== 'FOUR-H').every(item => item.manualDeskRole === 'continuation'), '续桌标记为 continuation')
assert.deepEqual(manualFurnitureGrowthHandles(fourRightItems).map(entry => entry.key).sort(),
  ['FOUR-H:row-left', `${fourPair2.id}:row-right`].sort(), '只有组两端保留加号')
const fourLeft = grow([fourHidden], 'FOUR-H:row-left')
const [leftPair] = fourLeft.plan.additions
assert.equal(leftPair.x + leftPair.w, fourHidden.x, '四人桌左侧续桌贴边')
assert.equal(leftPair.manualParentAnchorId, 'row-left')
assert.deepEqual(manualFurnitureGrowthHandles(fourLeft.items).map(entry => entry.key).sort(),
  [`${leftPair.id}:row-left`, 'FOUR-H:row-right'].sort(), '左侧续桌后左端续桌可继续加续桌')
const pairRight = grow([pair], 'PAIR:row-right', 2)
assert.equal(pairRight.plan.additions.length, 2)
assert.ok(pairRight.plan.additions.every(item => item.furnitureTemplateId === 'desk-pair-desk-only' && item.w === 1200 && item.h === 1200))
assert.deepEqual(pairRight.plan.additions.map(item => item.x), [pair.x + 1200, pair.x + 2400], '对桌自己的续桌依次向右')
assert.equal(pairRight.items.filter(item => item.manualDeskRole === 'main').length, 1)
assert.equal(pairRight.items.filter(item => item.manualDeskRole === 'continuation').length, 2)
const fourPairContinued = grow(fourRightItems, `${fourPair2.id}:row-right`)
assert.equal(fourPairContinued.plan.additions.length, 1)
assert.equal(fourPairContinued.plan.additions[0].furnitureTemplateId, 'desk-pair-desk-only')
assert.equal(fourPairContinued.plan.additions[0].x, fourPair2.x + fourPair2.w, '续桌末端继续添加续桌')
const fullFour = { ...fourOpen, id: 'FOUR-FULL', furnitureTemplateId: 'desk-four-open' }
assert.equal(grow([fullFour], 'FOUR-FULL:row-right').plan.additions[0].furnitureTemplateId, 'desk-pair', '完整模板四人桌生成完整对桌模板')
const rotatedFour = { ...fourHidden, id: 'FOUR-ROT', rotation: 90 }
const rotatedFourGrow = grow([rotatedFour], 'FOUR-ROT:row-right')
assert.equal(rotatedFourGrow.plan.additions[0].rotation, 90)
assert.equal(furnitureIntersects(rotatedFourGrow.plan.additions[0], rotatedFour), false, '旋转后右侧续桌沿实际边贴边')
assert.equal(canSetManualFurnitureMain(fourRightItems, fourPair2.id), true, '对桌续桌可作为端点改选主桌')

const fourOne = grow([fourHidden], 'FOUR-H:row-right', 1).items
const [fourMain, fourExtension] = fourOne
const pulledApart = move(fourOne, [fourExtension.id], 0, 5000)
assert.ok(pulledApart.every(item => !item.manualGroupId && !item.manualDeskRole), '拉开后续桌脱组')
const pushedBack = move(pulledApart, [fourExtension.id], 0, -5000)
const backMain = pushedBack.find(item => item.id === fourMain.id)
const backExtension = pushedBack.find(item => item.id === fourExtension.id)
assert.ok(backMain.manualGroupId && backMain.manualGroupId === backExtension.manualGroupId, '贴回后重新编入同一组')
assert.equal(backMain.manualDeskRole, 'main')
assert.equal(backExtension.manualDeskRole, 'continuation', '贴回后重新识别主桌与续桌')
assert.equal(backExtension.manualParentId, backMain.id)
assert.equal(backExtension.manualParentAnchorId, 'row-right')
const pairOwnAway = grow([{ ...pair, id: 'PAIR-A' }], 'PAIR-A:row-right', 1)
const pairAwayItems = pairOwnAway.items
assert.deepEqual(manualFurnitureGrowthHandles(pairAwayItems).map(entry => entry.key).sort(),
  ['PAIR-A:row-left', `${pairOwnAway.plan.additions[0].id}:row-right`].sort(), '对桌与其续桌两端保留加号')
const pairSeparated = move(pairAwayItems, [pairOwnAway.plan.additions[0].id], 0, -5000)
assert.ok(pairSeparated.every(item => !item.manualGroupId), '对桌续桌拉开后脱组')
const pairRejoined = move(pairSeparated, [pairOwnAway.plan.additions[0].id], 0, 5000)
assert.equal(pairRejoined.filter(item => item.manualDeskRole === 'main').length, 1, '贴回后重新识别主续')
assert.equal(pairRejoined.filter(item => item.manualDeskRole === 'continuation').length, 1)

console.log('manual-furniture-growth: all assertions passed')
