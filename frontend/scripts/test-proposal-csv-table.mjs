import assert from 'node:assert/strict'
import { buildProposalCsvTable } from '../app/utils/proposalCsv.ts'

const line = (zoneKey, zoneName, productId, qty, price, name = '商品', variant = '规格') => ({
  zoneKey, zoneName, productId, qty, price, name, variant,
})

const sample = buildProposalCsvTable([
  line('OPEN', '开放办公区', 'DESK', 1, 979, '单人位职员台', '1200x600x750'),
  line('OPEN', '开放办公区', 'DESK', 1, 979, '单人位职员台', '1200x600x750'),
  line('BAR', '吧区', 'CHAIR', 1, 1005, '吧椅', '49x47x100H'),
  line('BAR', '吧区', 'CHAIR', 1, 1005, '吧椅', '49x47x100H'),
  line('BAR', '吧区', 'CHAIR', 1, 1005, '吧椅', '49x47x100H'),
  line('BAR', '吧区', 'CHAIR', 1, 1005, '吧椅', '49x47x100H'),
  line('BAR', '吧区', 'DESK', 1, 979, '单人位职员台', '1200x600x750'),
])

assert.equal(sample.groups.length, 2, '应按空间分组')
assert.deepEqual(sample.groups.map(group => group.zoneName), ['开放办公区', '吧区'])
assert.equal(sample.groups[0].rows.length, 1, '同空间同规格应合并为一行')
assert.equal(sample.groups[0].rows[0].qty, 2, '合并数量应累加')
assert.equal(sample.groups[0].rows[0].subtotal, 1958)
assert.equal(sample.groups[0].subtotal, 1958, '空间合计应为该空间商品小计之和')
assert.equal(sample.groups[1].rows.length, 2, '同空间不同规格不得合并')
assert.deepEqual(sample.groups[1].rows.map(row => [row.productId, row.qty, row.subtotal]), [
  ['CHAIR', 4, 4020],
  ['DESK', 1, 979],
])
assert.equal(sample.groups[1].subtotal, 4999, '吧区合计应为两个规格小计之和')
assert.equal(sample.total, 6957, '商品合计应等于各空间合计之和')

const sameNameDifferentVariant = buildProposalCsvTable([
  line('Z1', '空间一', 'VARIANT-A', 1, 10, '同名商品', '同规格'),
  line('Z1', '空间一', 'VARIANT-B', 2, 10, '同名商品', '同规格'),
])
assert.equal(sameNameDifferentVariant.groups[0].rows.length, 2, '不同商品规格 ID 不得按展示文字合并')
assert.equal(sameNameDifferentVariant.total, 30)

const missingPrice = buildProposalCsvTable([
  line('Z1', '空间一', 'P1', 2, null, '无价商品', '规格'),
  line('Z1', '空间一', 'P2', 1, 50, '有价商品', '规格'),
])
assert.equal(missingPrice.groups[0].rows[0].price, null)
assert.equal(missingPrice.groups[0].rows[0].subtotal, null, '缺价商品不得生成小计')
assert.equal(missingPrice.groups[0].subtotal, 50, '空间合计只累加有价商品')
assert.equal(missingPrice.total, 50, '商品合计只累加有价商品')

const zeroPrice = buildProposalCsvTable([
  line('Z1', '空间一', 'P1', 1, 0, '零价商品', '规格'),
])
assert.equal(zeroPrice.groups[0].rows[0].price, null, '零价按未核价处理，不得显示为有效参考单价')
assert.equal(zeroPrice.total, 0)

console.log('Proposal CSV table passed: merge, space subtotal, missing price and variant isolation')
