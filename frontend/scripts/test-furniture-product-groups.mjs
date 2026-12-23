import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import {
  combineProductGroups,
  expandProductGroupSelection,
  furnitureProductGroupsStorageKey,
  normalizeProductGroupMap,
  normalizeProductGroups,
  productGroupForSelection,
  productGroupIdsFor,
  ungroupProductGroups,
} from '../app/utils/furnitureProductGroups.ts'

assert.equal(furnitureProductGroupsStorageKey('', ''), 'rsdp-office-furniture-product-groups:local:default')
assert.equal(furnitureProductGroupsStorageKey('user-1', 'ws-1'), 'rsdp-office-furniture-product-groups:user-1:ws-1')

// 单件组合不生效
assert.deepEqual(combineProductGroups([], ['A']), [])
assert.deepEqual(combineProductGroups([['A', 'B']], ['C']), [['A', 'B']])

// 多件组合 + 整组扩展 + 精确匹配
const grouped = combineProductGroups([], ['A', 'B'])
assert.deepEqual(grouped, [['A', 'B']])
assert.deepEqual(productGroupIdsFor(grouped, 'A'), ['A', 'B'])
assert.deepEqual(productGroupIdsFor(grouped, 'C'), [])
assert.deepEqual(expandProductGroupSelection(grouped, ['B']), ['B', 'A'])
assert.deepEqual(expandProductGroupSelection(grouped, ['B', 'C']), ['B', 'C', 'A'])
assert.deepEqual(productGroupForSelection(grouped, ['B', 'A']), ['A', 'B'])
assert.equal(productGroupForSelection(grouped, ['A']), null)
assert.equal(productGroupForSelection(grouped, ['A', 'B', 'C']), null)

// 多选向已有组合添加成员：旧组合被更大的新组合取代，仍只有一组
assert.deepEqual(combineProductGroups(grouped, ['A', 'B', 'C']), [['A', 'B', 'C']])

// 跨组合合并：本次选中成员从旧组合移出，旧组合不足 2 件则解散，保证一件家具只在一个组合
const twoGroups = [['A', 'B'], ['C', 'D']]
assert.deepEqual(combineProductGroups(twoGroups, ['A', 'B', 'C', 'D']), [['A', 'B', 'C', 'D']])
assert.deepEqual(combineProductGroups(twoGroups, ['A', 'C']), [['A', 'C']])
assert.deepEqual(combineProductGroups([['A', 'B', 'E'], ['C', 'D']], ['A', 'B', 'C']), [['A', 'B', 'C']])

// 解除组合释放全部成员
assert.deepEqual(ungroupProductGroups(grouped, ['A']), [])
assert.deepEqual(ungroupProductGroups([['A', 'B'], ['C', 'D']], ['B']), [['C', 'D']])
assert.deepEqual(ungroupProductGroups([['A', 'B'], ['C', 'D']], ['A', 'C']), [])

// 未触及组合中的失效成员在保存时保留，读取时才按当前家具过滤
assert.deepEqual(combineProductGroups([['A', 'B'], ['C', 'D']], ['C', 'D']), [['A', 'B'], ['C', 'D']])
assert.deepEqual(normalizeProductGroups([['A', 'B'], ['C', 'D']], ['A', 'C', 'D']), [['C', 'D']])

// 归一化：去重、丢弃不足 2 件/不存在项，并保证一件家具只属于一个组合
assert.deepEqual(normalizeProductGroups([
  ['A', 'A', 'B'],
  ['B', 'C'],
  ['D'],
  ['E', 'MISSING'],
  'bad',
], ['A', 'B', 'C', 'D', 'E']), [['A', 'B']])
assert.deepEqual(normalizeProductGroupMap({
  version: 1,
  zones: {
    ROOM: [['A', 'B'], ['C']],
    OTHER: 'bad',
  },
}), { ROOM: [['A', 'B']] })
assert.deepEqual(normalizeProductGroupMap({ ROOM: [['A', 'B']] }), { ROOM: [['A', 'B']] })
assert.deepEqual(normalizeProductGroupMap(null), {})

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
const { rotateFurnitureItemsWithProductGroups, mirrorFurnitureItemsWithProductGroups, rotateProductGroupItems } =
  await import(await load(new URL('../app/utils/furnitureProductTransforms.ts', import.meta.url)))
const { rotateManualFurnitureItems } = await import(await load(new URL('../app/utils/manualFurnitureGroup.ts', import.meta.url)))

const item = (id, x, y, extra = {}) => ({ id, kind: 'furniture', zoneId: 'ROOM', productId: '', x, y, w: 1000, h: 600, rotation: 0, label: id, ...extra })
const near = (actual, expected, message) => {
  assert.ok(Math.abs(actual - expected) < 0.01, `${message}：实际 ${actual}，预期 ${expected}`)
}
const byId = items => Object.fromEntries(items.map(entry => [entry.id, entry]))
const centerDistance = items => {
  const [first, second] = items
  return Math.hypot((first.x + first.w / 2) - (second.x + second.w / 2), (first.y + first.h / 2) - (second.y + second.h / 2))
}

// 产品组合绕共同包围盒中心刚体旋转；组外选中项保持原地仅旋转朝向
const groupItems = [item('A', 0, 0), item('B', 2000, 1000)]
const outsider = item('C', 5000, 3000)
const rotated = byId(rotateFurnitureItemsWithProductGroups([...groupItems, outsider], [...groupItems, outsider], [['A', 'B']], 90))
near(rotated.A.x, 1500, '旋转后 A.x')
near(rotated.A.y, -500, '旋转后 A.y')
near(rotated.B.x, 500, '旋转后 B.x')
near(rotated.B.y, 1500, '旋转后 B.y')
assert.equal(rotated.A.rotation, 90)
assert.equal(rotated.B.rotation, 90)
near(centerDistance([rotated.A, rotated.B]), centerDistance(groupItems), '旋转保持组内中心距离')
assert.deepEqual({ x: rotated.C.x, y: rotated.C.y, rotation: rotated.C.rotation }, { x: 5000, y: 3000, rotation: 90 }, '组外家具原地旋转')

// 产品组合沿共同包围盒中轴镜像：x 轴翻 X，y 轴翻 Y
const mirroredX = byId(mirrorFurnitureItemsWithProductGroups([...groupItems, outsider], [...groupItems, outsider], [['A', 'B']], 'x'))
near(mirroredX.A.x, 2000, '水平镜像后 A.x')
near(mirroredX.A.y, 0, '水平镜像后 A.y')
near(mirroredX.B.x, 0, '水平镜像后 B.x')
near(mirroredX.B.y, 1000, '水平镜像后 B.y')
assert.equal(mirroredX.A.mirrorX, true)
assert.equal(mirroredX.B.mirrorX, true)
near(centerDistance([mirroredX.A, mirroredX.B]), centerDistance(groupItems), '水平镜像保持组内中心距离')
assert.deepEqual({ x: mirroredX.C.x, y: mirroredX.C.y, mirrorX: mirroredX.C.mirrorX }, { x: 5000, y: 3000, mirrorX: true }, '组外家具原地镜像')

const mirroredY = byId(mirrorFurnitureItemsWithProductGroups([...groupItems, outsider], [...groupItems, outsider], [['A', 'B']], 'y'))
near(mirroredY.A.x, 0, '垂直镜像后 A.x')
near(mirroredY.A.y, 1000, '垂直镜像后 A.y')
near(mirroredY.B.x, 2000, '垂直镜像后 B.x')
near(mirroredY.B.y, 0, '垂直镜像后 B.y')
assert.equal(mirroredY.A.mirrorY, true)
assert.equal(mirroredY.B.mirrorY, true)
assert.equal(mirroredY.C.mirrorY, true)
assert.equal(mirroredY.C.x, 5000)

// 预览辅助只返回命中组合的成员
const preview = rotateProductGroupItems([...groupItems, outsider], [['A', 'B']], 90)
assert.deepEqual([...preview.keys()].sort(), ['A', 'B'])
assert.equal(preview.get('C'), undefined)

// 手动组：部分选中仍逐件原地旋转，完整选中才按共同中心刚体旋转（保持原有语义）
const manualAll = [
  item('G1', 0, 0, { manualGroupId: 'G' }),
  item('G2', 1000, 0, { manualGroupId: 'G' }),
  item('G3', 2000, 0, { manualGroupId: 'G' }),
  item('G4', 3000, 0, { manualGroupId: 'G' }),
]
const partialManual = byId(rotateFurnitureItemsWithProductGroups(manualAll.slice(0, 2), manualAll, [], 90))
assert.deepEqual({ x: partialManual.G1.x, y: partialManual.G1.y }, { x: 0, y: 0 }, '手动组部分选中不刚体旋转')
assert.deepEqual({ x: partialManual.G2.x, y: partialManual.G2.y }, { x: 1000, y: 0 })
assert.equal(partialManual.G1.rotation, 90)
assert.equal(partialManual.G2.rotation, 90)
const wholeManualExpected = byId(rotateManualFurnitureItems(manualAll, 90))
const wholeManualActual = byId(rotateFurnitureItemsWithProductGroups(manualAll, manualAll, [], 90))
for (const id of ['G1', 'G2', 'G3', 'G4']) {
  near(wholeManualActual[id].x, wholeManualExpected[id].x, `完整手动组 ${id}.x`)
  near(wholeManualActual[id].y, wholeManualExpected[id].y, `完整手动组 ${id}.y`)
  assert.equal(wholeManualActual[id].rotation, wholeManualExpected[id].rotation)
}

console.log('Furniture product groups passed: combine, add, merge, ungroup, normalize, rigid rotate/mirror, manual group fallback')
