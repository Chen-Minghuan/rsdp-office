import assert from 'node:assert/strict'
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

console.log('Furniture product groups passed: combine, add, merge, ungroup, normalize')
