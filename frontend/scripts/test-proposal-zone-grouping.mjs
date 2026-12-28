import assert from 'node:assert/strict'
import {
  buildFunctionalZoneGrouping,
  buildProposalZoneGrouping,
  orderProposalZoneGroupsByContent,
  PROPOSAL_FUNCTIONAL_GROUP_PREFIX,
  PROPOSAL_UNZONED_GROUP_ID,
} from '../app/utils/proposalZoneGrouping.ts'

const structureFloor = {
  floorId: 'F1',
  zones: [
    {
      zoneId: 'Z-OFFICE',
      name: '办公区',
      spaces: [
        { spaceId: 'S1', name: '总经一办', canvasZoneId: 'CZ1' },
        { spaceId: 'S2', name: '总经二办', canvasZoneId: 'CZ2' },
      ],
    },
    {
      zoneId: 'Z-LEISURE',
      name: '休闲区',
      spaces: [
        { spaceId: 'S3', name: '茶馆', canvasZoneId: 'CZ3' },
        { spaceId: 'S4', name: '洽谈室', canvasZoneId: null },
        { spaceId: 'S5', name: '沙发座谈', canvasZoneId: 'CZ5' },
      ],
    },
    {
      zoneId: 'Z-EMPTY',
      name: '杂物间',
      spaces: [{ spaceId: 'S6', name: '储物间', canvasZoneId: null }],
    },
    {
      zoneId: 'Z-PUBLIC',
      name: '公共区',
      spaces: [{ spaceId: 'S7', name: '过道', canvasZoneId: 'CZ7' }],
    },
  ],
  ungroupedSpaces: [{ spaceId: 'S8', name: '储物角', canvasZoneId: 'CZ-U' }],
}
const canvasZones = [
  { id: 'CZ1' },
  { id: 'CZ2' },
  { id: 'CZ3' },
  { id: 'CZ4', structureSpaceId: 'S4' },
  { id: 'CZ5' },
  { id: 'CZ7' },
  { id: 'CZ-U', structureSpaceId: 'S8' },
  { id: 'CZ-MANUAL' },
]

const grouping = buildProposalZoneGrouping(structureFloor, canvasZones)
assert.deepEqual(grouping.groups, [
  { id: 'zone:Z-OFFICE', name: '办公区', canvasZoneIds: ['CZ1', 'CZ2'] },
  { id: 'zone:Z-LEISURE', name: '休闲区', canvasZoneIds: ['CZ3', 'CZ4', 'CZ5'] },
  { id: 'zone:Z-PUBLIC', name: '公共区', canvasZoneIds: ['CZ7'] },
], '功能分区按空间结构树顺序生成，空分区不显示，支持 canvasZoneId 与 structureSpaceId 两种绑定')
assert.equal(grouping.groupIdByCanvasZoneId.get('CZ2'), 'zone:Z-OFFICE')
assert.equal(grouping.groupIdByCanvasZoneId.get('CZ4'), 'zone:Z-LEISURE', '结构空间未写 canvasZoneId 时可通过画布 structureSpaceId 绑定')
assert.equal(grouping.groupIdByCanvasZoneId.has('CZ-U'), false, '结构树未分区空间不进入功能分区')
assert.deepEqual(grouping.unzonedCanvasZoneIds, ['CZ-U', 'CZ-MANUAL'], '未绑定功能分区的画布空间归入未分区')

const noStructure = buildProposalZoneGrouping(null, canvasZones)
assert.deepEqual(noStructure.groups, [])
assert.equal(noStructure.groupIdByCanvasZoneId.size, 0)
assert.deepEqual(noStructure.unzonedCanvasZoneIds, canvasZones.map(zone => zone.id), '没有空间结构时全部空间归入未分区')

const trimmed = buildProposalZoneGrouping({
  zones: [{ zoneId: 'Z-TRIM', name: '  ', spaces: [{ spaceId: 'S-T', canvasZoneId: 'CZ-T' }] }],
}, [{ id: 'CZ-T' }])
assert.deepEqual(trimmed.groups, [{ id: 'zone:Z-TRIM', name: '未命名功能分区', canvasZoneIds: ['CZ-T'] }])

const prioritized = orderProposalZoneGroupsByContent([
  { id: PROPOSAL_UNZONED_GROUP_ID, spaces: [{ zoneId: 'u2', hasContent: false }, { zoneId: 'u1', hasContent: true }] },
  { id: 'zone:Z-OFFICE', spaces: [{ zoneId: 'o2', hasContent: false }, { zoneId: 'o1', hasContent: false }] },
  { id: 'zone:Z-LEISURE', spaces: [{ zoneId: 'l2', hasContent: false }, { zoneId: 'l1', hasContent: true }] },
])
assert.deepEqual(prioritized.map(group => group.id), ['zone:Z-LEISURE', 'zone:Z-OFFICE', PROPOSAL_UNZONED_GROUP_ID],
  '有内容的功能分区排前，未分区固定最后，即使未分区包含内容')
assert.deepEqual(prioritized[0].spaces.map(space => space.zoneId), ['l1', 'l2'], '组内有内容空间稳定前置')
assert.deepEqual(prioritized[2].spaces.map(space => space.zoneId), ['u1', 'u2'], '未分区组内也有内容空间优先')
assert.deepEqual(prioritized.map(group => group.id), ['zone:Z-LEISURE', 'zone:Z-OFFICE', PROPOSAL_UNZONED_GROUP_ID])

const functional = buildFunctionalZoneGrouping([
  { id: 'CZ1', displayCategory: 'FUNC:OTHER' },
  { id: 'CZ2' },
  { id: 'CZ3', displayCategory: 'CUSTOM:展陈区' },
  { id: 'CZ4', displayCategory: 'FUNC:OFFICE' },
  { id: 'CZ5', displayCategory: 'FUNC:LOGISTICS' },
  { id: 'CZ6', displayCategory: 'FUNC:MEETING' },
  { id: 'CZ7', displayCategory: 'FUNC:RECEPTION' },
])
assert.deepEqual(functional.groups.map(group => [group.name, group.canvasZoneIds]), [
  ['办公区', ['CZ4']],
  ['会议区', ['CZ6']],
  ['接待区', ['CZ7']],
  ['后勤区', ['CZ5']],
  ['展陈区', ['CZ3']],
  ['其他区', ['CZ1', 'CZ2']],
], '全案清单按功能分区固定顺序分组：前四类、自定义、其他区；未设置默认其他区')
assert.equal(functional.groups[0].id, PROPOSAL_FUNCTIONAL_GROUP_PREFIX + 'FUNC:OFFICE')
assert.equal(functional.groupIdByCanvasZoneId.get('CZ2'), PROPOSAL_FUNCTIONAL_GROUP_PREFIX + 'FUNC:OTHER')
assert.deepEqual(functional.unzonedCanvasZoneIds, [])

const functionalCustomFirst = buildFunctionalZoneGrouping([
  { id: 'CZ1', displayCategory: 'FUNC:OTHER' },
  { id: 'CZ2', displayCategory: 'FUNC:OFFICE' },
  { id: 'CZ3', displayCategory: 'CUSTOM:业务支持区' },
  { id: 'CZ4', displayCategory: 'CUSTOM:公共配套区' },
], { customFirst: true })
assert.deepEqual(functionalCustomFirst.groups.map(group => [group.name, group.canvasZoneIds]), [
  ['公共配套区', ['CZ4']],
  ['业务支持区', ['CZ3']],
  ['办公区', ['CZ2']],
  ['其他区', ['CZ1']],
], '文档解析楼层全案清单自定义功能分区排在默认五类前面')

console.log('Proposal zone grouping tests passed')
