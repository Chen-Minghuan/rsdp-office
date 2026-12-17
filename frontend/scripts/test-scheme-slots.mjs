import assert from 'node:assert/strict'
import { nextSchemeSlot, schemeSlotFurniture, schemeStateSlots } from '../app/utils/schemeSlots.ts'

const furniture = id => ({ id, label: id, productName: null, w: 1200, h: 600 })

// 新接口按 A/B/C 稳定排序，始终保留当前激活槽，并按顺序给出下一个可创建槽。
assert.deepEqual(schemeStateSlots(null), ['A'])
assert.deepEqual(schemeStateSlots({ activeSlot: 'A', alternativeSaved: false, slots: ['A'] }), ['A'])
assert.deepEqual(schemeStateSlots({ activeSlot: 'B', alternativeSaved: true, slots: ['B', 'A'] }), ['A', 'B'])
assert.deepEqual(schemeStateSlots({ activeSlot: 'C', alternativeSaved: true, slots: ['C', 'A', 'B'] }), ['A', 'B', 'C'])
assert.deepEqual(schemeStateSlots({ activeSlot: 'C', alternativeSaved: true, slots: ['C', 'A', 'C', 'D'] }), ['A', 'C'])
assert.equal(nextSchemeSlot(['A']), 'B')
assert.equal(nextSchemeSlot(['A', 'B']), 'C')
assert.equal(nextSchemeSlot(['A', 'B', 'C']), null)

// 旧接口没有 slots 时继续按 alternativeSaved 恢复 A/B。
assert.deepEqual(schemeStateSlots({ activeSlot: 'A', alternativeSaved: false }), ['A'])
assert.deepEqual(schemeStateSlots({ activeSlot: 'A', alternativeSaved: true }), ['A', 'B'])
assert.deepEqual(schemeStateSlots({ activeSlot: 'B', alternativeSaved: true }), ['A', 'B'])

// 三槽摘要使用 bySlot；旧 active/inactive 响应在两种激活方向下均正确映射。
const bySlot = { A: [furniture('A1')], B: [furniture('B1')], C: [furniture('C1')] }
for (const slot of ['A', 'B', 'C']) {
  assert.deepEqual(schemeSlotFurniture({ activeSlot: 'C', active: bySlot.C, inactive: [], bySlot }, slot), bySlot[slot])
}
const activeA = { activeSlot: 'A', active: bySlot.A, inactive: bySlot.B }
assert.deepEqual(schemeSlotFurniture(activeA, 'A'), bySlot.A)
assert.deepEqual(schemeSlotFurniture(activeA, 'B'), bySlot.B)
assert.equal(schemeSlotFurniture(activeA, 'C'), null)
const activeB = { activeSlot: 'B', active: bySlot.B, inactive: bySlot.A }
assert.deepEqual(schemeSlotFurniture(activeB, 'A'), bySlot.A)
assert.deepEqual(schemeSlotFurniture(activeB, 'B'), bySlot.B)
assert.equal(schemeSlotFurniture(activeB, 'C'), null)

console.log('Scheme slot helpers passed: A/B/C ordering, creation cap, legacy state and furniture summaries.')
