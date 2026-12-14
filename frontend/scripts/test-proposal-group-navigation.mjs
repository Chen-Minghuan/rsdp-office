import assert from 'node:assert/strict'
import {
  normalizeProposalGroupLayout,
  normalizeProposalSelection,
  firstProposalContentSelection,
  orderProposalGroupsByContent,
  rememberProposalGroupSelection,
  rememberProposalSpaceSelection,
  resolveProposalEntrySelection,
} from '../app/utils/proposalGroupNavigation.ts'

const groups = [
  { id: 'g1', spaces: [{ zoneId: 'a' }, { zoneId: 'b' }] },
  { id: 'g2', spaces: [{ zoneId: 'c' }] },
]

assert.deepEqual(normalizeProposalSelection(groups, null), { groupId: 'g1', spaceId: 'a' },
  '没有历史选择时应选第一个分组和第一个空间')
assert.deepEqual(normalizeProposalSelection(groups, { groupId: 'g2', spaceByGroup: { g2: 'c' } }), { groupId: 'g2', spaceId: 'c' },
  '有效历史选择必须保留')
assert.deepEqual(normalizeProposalSelection(groups, { groupId: 'g1', spaceByGroup: { g2: 'c' } }), { groupId: 'g1', spaceId: 'a' },
  '当前分组没有空间记忆时回退到该分组第一个空间')
assert.deepEqual(normalizeProposalSelection(groups, { groupId: 'missing', spaceByGroup: { g1: 'b' } }), { groupId: 'g1', spaceId: 'a' },
  '分组失效时回退到第一个分组')
assert.equal(normalizeProposalSelection([], { groupId: 'g1', spaceByGroup: { g1: 'a' } }), null, '没有分组时不得生成选择')
assert.equal(normalizeProposalSelection([{ id: 'empty', spaces: [] }], null), null, '分组没有空间时不得生成选择')

const first = rememberProposalGroupSelection({}, 'F1', 'g2', 'c')
assert.deepEqual(first, { F1: { groupId: 'g2', spaceByGroup: { g2: 'c' } } })
const second = rememberProposalSpaceSelection(first, 'F1', 'g1', 'a')
assert.deepEqual(second, { F1: { groupId: 'g1', spaceByGroup: { g1: 'a', g2: 'c' } } },
  '切换分组时必须保留其他分组上次选中的空间')
const third = rememberProposalSpaceSelection(second, 'F1', 'g2', 'c')
const fourth = rememberProposalGroupSelection(third, 'F1', 'g2', 'c')
assert.deepEqual(fourth, { F1: { groupId: 'g2', spaceByGroup: { g1: 'a', g2: 'c' } } },
  '切回分组时恢复该分组上次空间')
const otherFloor = rememberProposalGroupSelection(fourth, 'F2', 'g1', 'b')
assert.deepEqual(otherFloor, {
  F1: { groupId: 'g2', spaceByGroup: { g1: 'a', g2: 'c' } },
  F2: { groupId: 'g1', spaceByGroup: { g1: 'b' } },
}, '不同楼层的选择必须分别保存')
assert.deepEqual(fourth, { F1: { groupId: 'g2', spaceByGroup: { g1: 'a', g2: 'c' } } }, '更新选择不得修改旧映射')
assert.deepEqual(normalizeProposalSelection(groups, fourth.F1), { groupId: 'g2', spaceId: 'c' })

const contentGroups = [
  { id: 'g1', spaces: [{ zoneId: 'a', hasContent: false }, { zoneId: 'b', hasContent: true }, { zoneId: 'c', hasContent: false }] },
  { id: 'g2', spaces: [{ zoneId: 'd', hasContent: true }] },
  { id: 'g3', spaces: [{ zoneId: 'e', hasContent: false }] },
]
const ordered = orderProposalGroupsByContent(contentGroups)
assert.deepEqual(ordered.map(group => group.id), ['g1', 'g2', 'g3'], '含内容分组应稳定前置')
assert.deepEqual(ordered[0].spaces.map(space => space.zoneId), ['b', 'a', 'c'], '组内有内容空间应稳定前置')
assert.deepEqual(firstProposalContentSelection(ordered), { groupId: 'g1', spaceId: 'b' })
assert.deepEqual(orderProposalGroupsByContent([
  { id: 'x', spaces: [{ zoneId: 'x1', hasContent: true }] },
  { id: 'y', spaces: [{ zoneId: 'y1', hasContent: true }] },
]).map(group => group.id), ['x', 'y'], '全部有内容时保持原分组顺序')

assert.deepEqual(resolveProposalEntrySelection(ordered, { groupId: 'g2', spaceByGroup: { g2: 'd' } }),
  { groupId: 'g2', spaceId: 'd' }, '上次选中的是有内容空间时保留')
assert.deepEqual(resolveProposalEntrySelection(ordered, { groupId: 'g1', spaceByGroup: { g1: 'a' } }),
  { groupId: 'g1', spaceId: 'b' }, '上次选中的不是有内容空间时切到第一个有内容空间')
assert.deepEqual(resolveProposalEntrySelection(ordered, null), { groupId: 'g1', spaceId: 'b' },
  '没有历史选择时默认第一个有内容空间')

const noContentGroups = [
  { id: 'n1', spaces: [{ zoneId: 'n1a', hasContent: false }] },
  { id: 'n2', spaces: [{ zoneId: 'n2a', hasContent: false }] },
]
assert.deepEqual(resolveProposalEntrySelection(noContentGroups, { groupId: 'n2', spaceByGroup: { n2: 'n2a' } }),
  { groupId: 'n2', spaceId: 'n2a' }, '没有任何有内容空间时保留原来的选择')
assert.deepEqual(resolveProposalEntrySelection(noContentGroups, null), { groupId: 'n1', spaceId: 'n1a' },
  '没有任何有内容空间时回退原默认')
assert.equal(firstProposalContentSelection(noContentGroups), null)

assert.equal(normalizeProposalGroupLayout('sidebar'), 'sidebar')
assert.equal(normalizeProposalGroupLayout('tabs'), 'tabs')
assert.equal(normalizeProposalGroupLayout('dropdown'), 'dropdown')
assert.equal(normalizeProposalGroupLayout('unknown'), 'sidebar', '非法布局值回退到侧栏')
assert.equal(normalizeProposalGroupLayout(null), 'sidebar', '没有保存值时默认侧栏')

const { filterProposalSpaceSearch } = await import('../app/utils/proposalGroupNavigation.ts')
assert.equal(typeof filterProposalSpaceSearch, 'function', '应提供空间名称模糊搜索函数')
const searchEntries = [
  { floorId: 'F2', floorName: '2F', floorOrder: 2, spaceOrder: 1, zoneId: 'F2-TEA', name: '茶水间' },
  { floorId: 'F1', floorName: '1F', floorOrder: 1, spaceOrder: 3, zoneId: 'F1-WASH', name: '洗手间' },
  { floorId: 'F4', floorName: '4F', floorOrder: 4, spaceOrder: 1, zoneId: 'F4-WASH', name: '洗手间' },
  { floorId: 'F1', floorName: '1F', floorOrder: 1, spaceOrder: 2, zoneId: 'F1-TEA', name: '茶水间' },
  { floorId: 'F3', floorName: '3F', floorOrder: 3, spaceOrder: 1, zoneId: 'F3-WASH', name: '洗手间' },
  { floorId: 'F2', floorName: '2F', floorOrder: 2, spaceOrder: 4, zoneId: 'F2-WASH', name: '洗手间' },
  { floorId: 'F1', floorName: '1F', floorOrder: 1, spaceOrder: 5, zoneId: 'F1-MEET', name: '会议室' },
]
assert.deepEqual(filterProposalSpaceSearch(searchEntries, '洗').map(entry => `${entry.floorName}:${entry.name}`),
  ['1F:洗手间', '2F:洗手间', '3F:洗手间', '4F:洗手间'], '模糊搜索应覆盖所有楼层并按楼层升序')
assert.deepEqual(filterProposalSpaceSearch(searchEntries, '茶').map(entry => `${entry.floorName}:${entry.name}`),
  ['1F:茶水间', '2F:茶水间'], '输入名称片段应匹配茶水间')
assert.deepEqual(filterProposalSpaceSearch(searchEntries, ' 茶水 ').map(entry => entry.zoneId),
  ['F1-TEA', 'F2-TEA'], '连续名称匹配应忽略关键词首尾空格')
assert.deepEqual(filterProposalSpaceSearch(searchEntries, '   '), [], '空关键词不应返回搜索结果')
assert.deepEqual(filterProposalSpaceSearch(searchEntries, '不存在'), [], '无匹配空间时应返回空列表')

console.log('Proposal group navigation passed: selection, layout validation and cross-floor space search')
