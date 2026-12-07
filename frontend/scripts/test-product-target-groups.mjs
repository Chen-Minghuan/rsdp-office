import assert from 'node:assert/strict'
import { groupSchemeTargets } from '../app/utils/productTargetGroups.ts'

const target = (moduleId, groupKey, extra = {}) => ({
  moduleId,
  moduleLabel: '职员直线桌',
  widthMm: 1200,
  depthMm: 600,
  targetCategory: '办公桌',
  waiting: true,
  groupKey,
  ...extra,
})

const identical = groupSchemeTargets([
  target('A', 'GROUP-1'),
  target('B', 'GROUP-1'),
  target('C', 'GROUP-1'),
])
assert.equal(identical.length, 1, '同分组键的家具应合并为一组')
assert.deepEqual(identical[0].targets.map(item => item.moduleId), ['A', 'B', 'C'], '合并组必须保留全部目标 ID')
assert.equal(identical[0].label, '职员直线桌')

const differentGroup = groupSchemeTargets([
  target('A', 'GROUP-1'),
  target('B', 'GROUP-1'),
  target('C', 'GROUP-2'),
])
assert.equal(differentGroup.length, 2, '不同分组键不得合并')
assert.deepEqual(differentGroup[0].targets.map(item => item.moduleId), ['A', 'B'])
assert.deepEqual(differentGroup[1].targets.map(item => item.moduleId), ['C'])

const mixedWaiting = groupSchemeTargets([
  target('A', 'GROUP-1'),
  target('B', 'GROUP-1', { waiting: false }),
])
assert.equal(mixedWaiting.length, 2, '待选状态不同不得合并')

const unknownGroup = groupSchemeTargets([
  target('A', '', { groupKey: '' }),
  target('B', '', { groupKey: '' }),
])
assert.equal(unknownGroup.length, 2, '缺少分组键时不做合并')

console.log('Product target groups passed: merge only by authoritative groupKey and waiting state')
