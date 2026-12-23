import assert from 'node:assert/strict'
import {
  allProductLocked,
  anyProductLocked,
  furnitureProductLocksStorageKey,
  isProductLocked,
  lockProductIds,
  normalizeProductLockMap,
  normalizeProductLocks,
  unlockProductIds,
} from '../app/utils/furnitureProductLocks.ts'

assert.equal(furnitureProductLocksStorageKey('', ''), 'rsdp-office-furniture-product-locks:local:default')
assert.equal(furnitureProductLocksStorageKey('user-1', 'ws-1'), 'rsdp-office-furniture-product-locks:user-1:ws-1')

// 单件锁定/解锁
assert.deepEqual(lockProductIds([], ['A']), ['A'])
assert.equal(isProductLocked(['A'], 'A'), true)
assert.equal(isProductLocked(['A'], 'B'), false)
assert.deepEqual(unlockProductIds(['A'], ['A']), [])

// 多选与组合 id 批量锁定，重复锁定保持幂等
assert.deepEqual(lockProductIds(['A'], ['A', 'B', 'C']), ['A', 'B', 'C'])
assert.deepEqual(lockProductIds([], ['A', 'B', 'A']), ['A', 'B'])
assert.deepEqual(lockProductIds(['A', 'B'], ['B', 'C']), ['A', 'B', 'C'])

// 混合选中 any/all 判断
const mixed = ['A', 'B']
assert.equal(anyProductLocked(mixed, ['B', 'C']), true)
assert.equal(anyProductLocked(mixed, ['C']), false)
assert.equal(allProductLocked(mixed, ['A', 'B']), true)
assert.equal(allProductLocked(mixed, ['A', 'C']), false)
assert.equal(allProductLocked(mixed, []), false)
assert.equal(allProductLocked([], ['A']), false)

// 解除组合中部分/全部锁定
assert.deepEqual(unlockProductIds(['A', 'B', 'C'], ['A', 'C']), ['B'])
assert.deepEqual(unlockProductIds(['A', 'B'], ['A', 'B', 'C']), [])

// 失效家具 ID 在写入时保留，读取时才按当前家具过滤
assert.deepEqual(lockProductIds(['A', 'STALE'], ['B']), ['A', 'STALE', 'B'])
assert.deepEqual(unlockProductIds(['A', 'STALE'], ['A']), ['STALE'])
assert.deepEqual(normalizeProductLocks(['A', 'STALE'], ['A']), ['A'])

// 归一化：去重、过滤不存在家具
assert.deepEqual(normalizeProductLocks(['A', 'A', 'B', 'MISSING', '', 3], ['A', 'B', 'C']), ['A', 'B'])
assert.deepEqual(normalizeProductLocks(null), [])
assert.deepEqual(normalizeProductLockMap({
  version: 1,
  zones: {
    ROOM: ['A', 'A', 'B'],
    OTHER: 'bad',
  },
}), { ROOM: ['A', 'B'] })
assert.deepEqual(normalizeProductLockMap({ ROOM: ['A'] }), { ROOM: ['A'] })
assert.deepEqual(normalizeProductLockMap(null), {})

console.log('Furniture product locks passed: lock, unlock, any/all, stale retention, normalize')
