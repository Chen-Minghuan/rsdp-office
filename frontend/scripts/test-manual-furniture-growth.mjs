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

const { furnitureCatalogTemplates, furnitureById, furnitureTemplateShowsSeat } = await import(await load(new URL('../app/utils/manualFurniture.ts', import.meta.url)))
const { yDeskGeometry } = await import(await load(new URL('../app/utils/yDeskGeometry.ts', import.meta.url)))
const { manualFurnitureGrowthHandles, planManualFurnitureGrowth } = await import(await load(new URL('../app/utils/manualFurnitureGrowth.ts', import.meta.url)))
const { attachManualFurniturePlacement, canSetManualFurnitureMain, mirrorManualFurnitureItems, prepareManualFurnitureCopies, reconcileManualFurnitureMove, rekeyManualFurnitureCopies, normalizeManualFurnitureGroups, rotateManualFurnitureItems, withManualFurnitureMain } = await import(await load(new URL('../app/utils/manualFurnitureGroup.ts', import.meta.url)))
const { furnitureIntersects } = await import(await load(new URL('../app/utils/meetingFurnitureCollision.ts', import.meta.url)))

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

assert.deepEqual(furnitureCatalogTemplates.filter(template => template.category === '职员桌' && !furnitureTemplateShowsSeat(template)).map(template => template.name),
  ['职员直线桌', '弧形职员L桌', '职员 L 桌', '职员 Y 桌'])
assert.ok(furnitureById.has('desk-screen-straight-desk-only'), '旧屏风卡位实例仍可解析')
assert.equal(furnitureById.get('desk-y').seatCount, 3)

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
assert.equal(result.plan.additions.length, 1)
assert.equal(result.plan.additions[0].rotation, 180)
assert.equal(result.plan.additions[0].mirrorX, true, '直线桌上下对桌沿拼缝镜像，不再只做中心旋转')
assert.equal(result.plan.additions[0].mirrorY, undefined)
assertPointNear(panelPoint(result.plan.additions[0]),
  reflectedPoint(panelPoint(result.items[0]), worldPoint(result.items[0], 0, 0), worldPoint(result.items[0], result.items[0].w, 0)),
  '直线桌柜脚关于上侧拼缝对称')
assert.equal(result.plan.additions[0].y, 3400)
assert.ok(result.items.every(item => item.manualDeskRole === 'main'), '上下对桌不能共用侧接桌腿，两件都是独立主桌')
items = result.items
assert.deepEqual(manualFurnitureGrowthHandles(items).map(entry => entry.key).sort(), ['A:row-left', 'A:row-right'])
const mixedSelectionPair = items.map((item, index) => index === 0 ? {
  ...item, productId: 'P', productSelection: { product: { id: 'P' }, cartLineId: 'LINE', sourceCanvasRevision: 1 },
} : item)
const mixedSelectionHandles = manualFurnitureGrowthHandles(mixedSelectionPair)
assert.ok(!mixedSelectionHandles.some(handle => handle.sourceId === 'A'), '对桌中已选品桌件不显示手柄')
assert.ok(mixedSelectionHandles.some(handle => handle.sourceId !== 'A'), '对桌中未选品桌件仍可继续扩展')
result = grow(items, 'A:row-right', 3)
assert.equal(result.plan.additions.length, 6, '对桌填 3 新增三组六张')
assert.equal(new Set(result.plan.additions.map(item => item.manualUnitId)).size, 3)
assert.equal(result.items.filter(item => item.manualDeskRole === 'main').length, 2, '两排侧接链各保留一张主桌')
assert.equal(result.items.length, 8)
assert.equal(result.items.filter(item => item.manualDeskRole === 'continuation').length, 6)
const matrixHandles = manualFurnitureGrowthHandles(result.items)
const terminalUnitIndex = Math.max(...result.items.map(item => item.manualUnitIndex ?? 0))
const terminalPrimary = result.items.find(item => item.manualUnitIndex === terminalUnitIndex && item.manualPartIndex === 0)
assert.deepEqual(matrixHandles.filter(entry => entry.kind === 'row-left' || entry.kind === 'row-right').map(entry => entry.key).sort(),
  ['A:row-left', `${terminalPrimary.id}:row-right`].sort(), '对桌矩阵只显示真实开放的左右两端，中间不显示无效加号')

const frontPair = grow([desk('F')], 'F:pair-front')
assert.equal(frontPair.plan.additions[0].y, 4600, '下方向对桌与原桌 0mm 贴合')
assert.equal(frontPair.plan.additions[0].rotation, 180)
assert.equal(frontPair.plan.additions[0].mirrorX, true)
const angledSource = { ...desk('ANGLED'), rotation: 37, mirrorX: true, mirrorY: true }
const angledPair = grow([angledSource], 'ANGLED:pair-front')
const angledChild = angledPair.plan.additions[0]
assertPointNear(panelPoint(angledChild), reflectedPoint(panelPoint(angledSource),
  worldPoint(angledSource, 0, angledSource.h), worldPoint(angledSource, angledSource.w, angledSource.h)),
'已有旋转和镜像的直线桌仍严格关于实际拼缝对称')
assert.deepEqual(manualFurnitureGrowthHandles(frontPair.items).map(entry => entry.key).sort(), ['F:row-left', 'F:row-right'])

let matrixFromSingles = grow([desk('MATRIX-1')], 'MATRIX-1:row-right', 2).items
const matrixLowerIds = matrixFromSingles.map(item => item.id)
for (const sourceId of matrixLowerIds) {
  matrixFromSingles = grow(matrixFromSingles, `${sourceId}:pair-back`).items
}
const matrixUpper = matrixFromSingles.filter(item => item.y < 4000)
const matrixLower = matrixFromSingles.filter(item => item.y >= 4000)
assert.equal(matrixUpper.length, 3)
assert.equal(matrixUpper.filter(item => item.manualDeskRole === 'main').length, 1,
  '逐张向上形成对桌矩阵时，上排左右贴边后也只能保留一个主桌')
assert.equal(matrixUpper.filter(item => item.manualDeskRole === 'continuation').length, 2)
assert.equal(matrixLower.filter(item => item.manualDeskRole === 'main').length, 1)
assert.equal(matrixLower.filter(item => item.manualDeskRole === 'continuation').length, 2)

const rowAndPair = grow([desk('R')], 'R:row-right', 2)
const lastRowItem = rowAndPair.plan.additions.at(-1)
const withPair = grow(rowAndPair.items, `${lastRowItem.id}:pair-back`)
assert.equal(withPair.items.find(item => item.id === 'R').manualDeskRole, 'main')
assert.equal(withPair.items.find(item => item.id === lastRowItem.id).manualDeskRole, 'continuation')
assert.equal(withPair.plan.additions[0].manualDeskRole, 'main', '排尾新增的对桌独立保留桌腿，应为主桌')
assert.ok(manualFurnitureGrowthHandles(withPair.items).some(entry => entry.key === 'R:row-left'), '图五首件仍可从左端扩展')
assert.ok(manualFurnitureGrowthHandles(withPair.items).some(entry => entry.key === 'R:pair-back'), '图五首件仍可向上扩展')
const reassigned = withManualFurnitureMain(withPair.items, lastRowItem.id)
assert.equal(reassigned.find(item => item.id === lastRowItem.id).manualDeskRole, 'main')
assert.equal(reassigned.find(item => item.id === 'R').manualDeskRole, 'continuation', '更换主桌只影响同一侧接链')
assert.equal(reassigned.find(item => item.id === withPair.plan.additions[0].id).manualDeskRole, 'main', '对桌独立主桌不受改标影响')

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
assert.equal(new Set(manualPairPlacement.map(item => item.manualGroupId)).size, 1, '目录上下贴边放置自动识别为同组对桌')
assert.ok(manualPairPlacement.every(item => item.manualGroupId && item.manualUnitId))
assert.equal(new Set(manualPairPlacement.map(item => item.manualUnitId)).size, 1)
assert.ok(manualPairPlacement.every(item => item.manualUnitKind === 'pair'))
assert.deepEqual(manualPairPlacement.map(item => item.manualPartIndex), [0, 1])
assert.equal(manualPairPlacement[1].manualParentAnchorId, 'pair-front')
assert.ok(manualPairPlacement.every(item => item.manualDeskRole === 'main'), '手动对桌仍各自保留主桌')
assert.ok(!manualFurnitureGrowthHandles(manualPairPlacement).some(entry => entry.kind === 'pair-back' || entry.kind === 'pair-front'),
  '已识别对桌后不再重复添加同方向对桌')
assert.ok(manualFurnitureGrowthHandles(manualPairPlacement).some(entry => entry.kind === 'row-right'), '手动对桌仍可从左右扩展完整单元')
const separatePlacement = attachManualFurniturePlacement([desk('SEPARATE-1')], { ...desk('SEPARATE-2'), x: 6000 }, ids)
assert.ok(separatePlacement.every(item => !item.manualGroupId), '未贴边的目录放置保持独立')
const dualBase = grow([desk('DUAL-A')], 'DUAL-A:pair-front').items
const dualBottomMain = dualBase.find(item => item.id !== 'DUAL-A')
const dualTop = attachManualFurniturePlacement(dualBase, { ...desk('DUAL-TOP'), x: 5200, y: 4000 }, ids)
const dualBoth = attachManualFurniturePlacement(dualTop, { ...desk('DUAL-BOTTOM'), x: 5200, y: 4600 }, ids)
assert.equal(dualBoth.find(item => item.id === dualBottomMain.id).manualDeskRole, 'main')
assert.equal(dualBoth.find(item => item.id === 'DUAL-BOTTOM').manualDeskRole, 'continuation',
  '同时贴到上桌和左桌时仍选择有效左右侧接，1-5 应为 1-4 的续桌')
assert.equal(dualBoth.find(item => item.id === 'DUAL-BOTTOM').manualParentId, dualBottomMain.id)

const lDesk = { ...desk('L', 'desk-l-desk-only'), w: 1400, h: 1400, wingWidthMm: 550 }
const lPair = grow([lDesk], 'L:pair-back')
assert.equal(lPair.plan.additions[0].w, 1400)
assert.equal(lPair.plan.additions[0].mirrorX, true)
const lPairContinuationHandles = manualFurnitureGrowthHandles(lPair.items).filter(entry => entry.kind === 'pair-back' || entry.kind === 'pair-front')
assert.ok(lPairContinuationHandles.some(entry => entry.sourceId === 'L'), 'L 成为对桌后仍保留原桌另一側扩展')
assert.ok(lPairContinuationHandles.some(entry => entry.sourceId === lPair.plan.additions[0].id), 'L 对桌第二件也保留继续扩展入口')
for (const member of lPair.items) {
  const rowKinds = manualFurnitureGrowthHandles(lPair.items).filter(entry => entry.sourceId === member.id
    && (entry.kind === 'row-left' || entry.kind === 'row-right')).map(entry => entry.kind).sort()
  assert.deepEqual(rowKinds, ['row-left', 'row-right'], `L 对桌每件都覆盖左右逐件复制入口：${member.id}`)
}
const lThird = grow(lPair.items, 'L:pair-front')
assert.equal(lThird.items.length, 3, 'L 对桌后可继续在实际开放方向添加')
assert.equal(lThird.plan.additions[0].manualUnitKind, 'single', '后续 L 新桌建立独立单元')
assert.equal(Math.max(...[...new Set(lThird.items.map(item => item.manualUnitId))].map(unitId => lThird.items.filter(item => item.manualUnitId === unitId).length)), 2,
  'L 后续扩展不会形成三件伪装成对桌的单元')
const lPairDirectionBatch = grow([lDesk], 'L:pair-front', 2)
assert.equal(lPairDirectionBatch.plan.additions.length, 2, 'L 对桌方向也允许填写数量')
assert.equal(lPairDirectionBatch.plan.additions[0].manualUnitKind, 'pair')
assert.equal(lPairDirectionBatch.plan.additions[1].manualUnitKind, 'single', '批量后续件独立建单元')
const lExistingPairBatch = grow(lPair.items, 'L:pair-front', 2)
assert.equal(lExistingPairBatch.plan.additions.length, 2, '已成 L 对桌后每个方向仍可批量添加')
assert.ok(lExistingPairBatch.plan.additions.every(item => item.manualUnitKind === 'single'))
const lRow = grow(lPair.items, 'L:row-left', 2)
assert.equal(lRow.plan.additions.length, 4)
assert.deepEqual(lRow.plan.additions.map(item => !!item.mirrorX), [true, false, false, true], 'L 桌左右扩展按拼接边逐次镜像')
const lSamePair = grow([lDesk], 'L:pair-back', 1, 'same')
assert.equal(lSamePair.plan.additions[0].rotation, lDesk.rotation, 'L 同向对桌保持原旋转角')
assert.equal(lSamePair.plan.additions[0].mirrorX, lDesk.mirrorX, 'L 同向对桌不再强制镜像')
for (const rotation of [0, 90, 180, 270]) for (const mirrorX of [false, true]) {
  const id = `L-OPEN-${rotation}-${mirrorX}`
  const source = { ...lDesk, id, rotation, mirrorX }
  for (const combination of ['mirror', 'same']) {
    const paired = grow([source], `${id}:pair-back`, 1, combination).items
    const rowHandles = manualFurnitureGrowthHandles(paired).filter(entry => entry.sourceId === id
      && (entry.kind === 'row-left' || entry.kind === 'row-right')).map(entry => entry.kind).sort()
    assert.deepEqual(rowHandles, ['row-left', 'row-right'],
      `L 对桌后仍保留左右扩展：rotation=${rotation}, mirrorX=${mirrorX}, combination=${combination}`)
  }
}
const lSameRow = grow([lDesk], 'L:row-right', 2, 'same')
assert.deepEqual(lSameRow.plan.additions.map(item => item.rotation), [0, 0])
assert.deepEqual(lSameRow.plan.additions.map(item => !!item.mirrorX), [false, false], 'L 同向批量扩展全部保持原朝向')
assert.equal(lSameRow.items.filter(item => item.manualDeskRole === 'main').length, 1, '同向侧接仍只保留一个主桌')
assert.equal(lSameRow.items.filter(item => item.manualDeskRole === 'continuation').length, 2)
const lMixed = grow(lSameRow.items, `${lSameRow.plan.additions.at(-1).id}:row-right`, 1, 'mirror')
assert.equal(lMixed.plan.additions[0].mirrorX, true, '同向组合之后仍可逐次选择镜像组合')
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
assert.equal(yResult.plan.additions.length, 2, 'Y 臂左键新增一整套两张直线对桌')
assert.ok(yResult.plan.additions.every(item => item.furnitureTemplateId === 'desk-straight-desk-only'))
assert.ok(yResult.plan.additions.every(item => item.w === 1200 && item.h === 600))
const [yFirst, ySecond] = yResult.plan.additions
const yDx = ySecond.x - yFirst.x, yDy = ySecond.y - yFirst.y, yRadians = yFirst.manualFlowAngle * Math.PI / 180
assert.ok(Math.abs(yDx * Math.cos(yRadians) + yDy * Math.sin(yRadians)) < 0.01, 'Y 两张续桌沿径向中心相同，不是前后首尾排列')
assert.ok(Math.abs(-yDx * Math.sin(yRadians) + yDy * Math.cos(yRadians) - 600) < 0.01, 'Y 两张横桌沿端口上下叠放并形成径向对桌缝')
assert.equal(yFirst.rotation, (yFirst.manualFlowAngle + 360) % 360)
assert.equal(ySecond.rotation, (yFirst.manualFlowAngle + 180 + 360) % 360)
assert.equal(!!yFirst.mirrorX, false)
assert.equal(ySecond.mirrorX, true, 'Y 同组第二件沿径向拼缝镜像，不再只旋转 180°')
assertYPairReflection(yFirst, ySecond, 'Y 对桌柜脚关于径向拼缝对称')
assert.equal(new Set(yResult.plan.additions.map(item => item.manualUnitId)).size, 1)
assert.ok(yResult.plan.additions.every(item => item.manualUnitKind === 'pair'))
assert.ok(yResult.plan.additions.every(item => furnitureIntersects(item, yDesk) === false), 'Y 第 1 臂对桌不得压占 Y 桌')
assert.equal(furnitureIntersects(yResult.plan.additions[0], yResult.plan.additions[1]), false, 'Y 对桌之间允许 0mm 接触但不重叠')
assert.equal(yResult.items.find(item => item.id === 'Y').manualDeskRole, 'main')
assert.ok(yResult.plan.additions.every(item => item.manualDeskRole === 'continuation'), 'Y 臂及后续连接省桌腿，沿链路标为续桌')
assert.equal(manualFurnitureGrowthHandles(yResult.items).filter(entry => entry.kind === 'y-arm').length, 2)
for (const armIndex of [1, 2]) {
  const next = grow(yResult.items, `Y:y-arm:${armIndex}`)
  assert.equal(next.plan.additions.length, 2)
  for (const added of next.plan.additions) {
    assert.equal(furnitureIntersects(added, yDesk), false, `Y 第 ${armIndex + 1} 臂对桌不得压占 Y 桌`)
  }
  yResult = next
}
assert.equal(yResult.items.length, 7, '三个 Y 臂各独立添加两张对桌')
const firstChain = yResult.items.find(item => item.manualParentAnchorId === 'y-arm-0')
const chainTerminal = yResult.items.find(item => item.manualParentId === firstChain.id)
const chainKey = `${chainTerminal.id}:y-chain`
assert.ok(manualFurnitureGrowthHandles(yResult.items).some(entry => entry.key === chainKey))
const yExtended = grow(yResult.items, chainKey, 3)
assert.equal(yExtended.plan.additions.length, 6, 'Y 对桌末端填 3 新增六张')
assert.deepEqual(yExtended.plan.additions.map(item => item.manualChainOrder), [3, 4, 5, 6, 7, 8])
for (const order of [3, 5, 7]) {
  const first = yExtended.plan.additions.find(item => item.manualChainOrder === order)
  const second = yExtended.plan.additions.find(item => item.manualChainOrder === order + 1)
  assertYPairReflection(first, second, `Y 后续第 ${(order + 1) / 2} 组仍关于径向拼缝对称`)
}
for (const added of yExtended.plan.additions) {
  const blockers = yExtended.items.filter(item => item.id !== added.id)
  assert.equal(blockers.some(item => furnitureIntersects(added, item)), false, `Y 链路 ${added.manualChainOrder} 不得与其他家具重叠`)
}
for (const transformed of [rotateManualFurnitureItems(yResult.items, 37), mirrorManualFurnitureItems(yResult.items, 'x')]) {
  const continued = grow(transformed, chainKey, 1)
  assert.equal(continued.plan.additions.length, 2)
  assertYPairReflection(continued.plan.additions[0], continued.plan.additions[1],
    '整组旋转/镜像后继续扩展的 Y 对桌仍关于实际拼缝对称')
  for (const added of continued.plan.additions) {
    const blockers = continued.items.filter(item => item.id !== added.id)
    assert.equal(blockers.some(item => furnitureIntersects(added, item)), false, '整组旋转/镜像后的 Y 链路仍按实际桌边扩展')
  }
}

const yTwo = grow([{ ...yDesk }], 'Y:y-arm:0', 2)
assert.equal(yTwo.plan.additions.length, 4, 'Y 对桌状态填 2 新增两组四张')
const terminal = yTwo.plan.additions.at(-1)
assert.equal(terminal.manualUnitKind, 'pair')
assert.equal(grow(yTwo.items, `${terminal.id}:y-chain`, 3).plan.additions.length, 6)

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
  const updates = reconcileManualFurnitureMove(items, candidates, ids)
  return items.map(item => updates.get(item.id) || item)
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
const separatedPair = grow([desk()], 'A:pair-front').items
assert.ok(move(separatedPair, ['A'], -1800, 0).every(item => !item.manualUnitId && !item.manualGroupId))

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

console.log('manual-furniture-growth: all assertions passed')
