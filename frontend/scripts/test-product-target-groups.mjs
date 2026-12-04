import assert from 'node:assert/strict'
import { groupSchemeTargets } from '../app/utils/productTargetGroups.ts'

const target = (moduleId, widthMm, depthMm, extra = {}) => ({
  moduleId,
  moduleLabel: '职员直线桌',
  widthMm,
  depthMm,
  targetCategory: '办公桌',
  waiting: true,
  ...extra,
})

const identical = groupSchemeTargets([
  target('A', 1200, 600),
  target('B', 1200, 600),
  target('C', 1200, 600),
])
assert.equal(identical.length, 1, '三个同品类同尺寸家具应合并为一组')
assert.deepEqual(identical[0].targets.map(item => item.moduleId), ['A', 'B', 'C'], '合并组必须保留全部目标 ID')
assert.equal(identical[0].label, '职员直线桌')

const differentSize = groupSchemeTargets([
  target('A', 1200, 600),
  target('B', 1200, 600),
  target('C', 1400, 700),
])
assert.equal(differentSize.length, 2, '同品类不同尺寸不得合并')
assert.deepEqual(differentSize[0].targets.map(item => item.moduleId), ['A', 'B'])
assert.deepEqual(differentSize[1].targets.map(item => item.moduleId), ['C'])

const differentCategory = groupSchemeTargets([
  target('A', 1200, 600),
  target('B', 1200, 600, { targetCategory: '会议桌' }),
])
assert.equal(differentCategory.length, 2, '不同品类即使尺寸相同也不得合并')

const mixedWaiting = groupSchemeTargets([
  target('A', 1200, 600),
  target('B', 1200, 600, { waiting: false }),
])
assert.equal(mixedWaiting.length, 2, '待选状态不同不得合并')

const unknownSizes = groupSchemeTargets([
  target('A', null, null),
  target('B', null, null),
])
assert.equal(unknownSizes.length, 2, '尺寸缺失时不做合并')

const unknownCategory = groupSchemeTargets([
  target('A', 1200, 600, { targetCategory: null }),
  target('B', 1200, 600, { targetCategory: null }),
])
assert.equal(unknownCategory.length, 2, '品类未识别时不做合并')

console.log('Product target groups passed: merge only same category, size and waiting state')
