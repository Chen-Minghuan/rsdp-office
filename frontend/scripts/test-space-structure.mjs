import assert from 'node:assert/strict'
import {
  NEUTRAL_SPACE_COLOR,
  countStructureSpaces,
  mergeParsedDraft,
  sidebarSpacesForFloor,
  nextZoneColor,
  toDraftStructure,
  toSpaceStructurePayload,
  validateDraftStructure,
} from '../app/utils/spaceStructureDraft.ts'

const structure = {
  floors: [
    {
      floorId: 'OFLR-1',
      floorName: '1F',
      sortOrder: 0,
      zones: [{ zoneId: 'OSZ-1', name: '会议区', color: '#FACC15', sortOrder: 0,
        spaces: [{ spaceId: 'OSP-1', name: '会议室', sortOrder: 0, canvasZoneId: 'CZ-1' }] }],
      ungroupedSpaces: [{ spaceId: 'OSP-2', name: '储物间', sortOrder: 1, canvasZoneId: null }],
    },
  ],
}
const draft = toDraftStructure(structure)

// 同名保留：不重复添加，已有节点 id/颜色保持不变；新名字新增
const merged = mergeParsedDraft(draft, {
  floors: [
    {
      floorName: '1F',
      zones: [
        { name: '会议区', color: '#000000', spaces: ['会议室', '大会议室'] },
        { name: '接待区', color: '#22C55E', spaces: ['前台'] },
      ],
      ungroupedSpaces: ['储物间', '打印区'],
    },
    { floorName: '2F', zones: [{ name: '办公区', color: '#3B82F6', spaces: ['开放办公区'] }], ungroupedSpaces: [] },
  ],
})
assert.equal(merged.floors.length, 2, '解析出新楼层时追加')
assert.equal(merged.floors[0].zones.length, 2, '同名分区保留，新分区追加')
assert.equal(merged.floors[0].zones[0].zoneId, 'OSZ-1')
assert.equal(merged.floors[0].zones[0].color, '#FACC15', '同名分区保留原颜色')
assert.deepEqual(merged.floors[0].zones[0].spaces.map(space => space.name), ['会议室', '大会议室'])
assert.deepEqual(merged.floors[0].zones[1].spaces.map(space => space.name), ['前台'])
assert.equal(merged.floors[0].zones[1].spaces[0].spaceId, null)
assert.deepEqual(merged.floors[0].ungroupedSpaces.map(space => space.name), ['储物间', '打印区'])
assert.equal(merged.floors[1].zones[0].spaces[0].name, '开放办公区')
assert.equal(merged.floors[1].zones[0].color, '#3B82F6')
assert.equal(draft.floors.length, 1, '合并不得修改原草稿')

// 校验：重名/空名
const invalid = mergeParsedDraft(draft, { floors: [] })
invalid.floors[0].ungroupedSpaces.push({ key: 'dup', spaceId: null, name: ' 会议室 ' })
assert.equal(validateDraftStructure(invalid), '空间名称不能重复')
assert.equal(validateDraftStructure({ floors: [] }), '至少保留一个楼层')
assert.equal(validateDraftStructure({ floors: [{ key: 'f', floorId: null, floorName: ' ', zones: [], ungroupedSpaces: [] }] }), '楼层名称不能为空')

// 保存负载：保留已有 id，新节点为 null，名称 trim
const payload = toSpaceStructurePayload({
  floors: [{
    key: 'f1', floorId: 'OFLR-1', floorName: ' 1F ',
    zones: [{ key: 'z1', zoneId: 'OSZ-1', name: ' 会议区 ', color: '#FACC15', spaces: [
      { key: 's1', spaceId: 'OSP-1', name: ' 会议室 ' },
      { key: 's2', spaceId: null, name: ' 大会议室 ' },
    ] }],
    ungroupedSpaces: [{ key: 's3', spaceId: 'OSP-2', name: ' 储物间 ' }],
  }],
}, 'OPRJ-1')
assert.equal(payload.projectId, 'OPRJ-1')
assert.equal(payload.floors[0].floorName, '1F')
assert.equal(payload.floors[0].zones[0].spaces[1].spaceId, null)
assert.equal(payload.floors[0].ungroupedSpaces[0].name, '储物间')

// 左侧树：只平铺空间，颜色跟功能分区，未分区为灰色
const sidebar = sidebarSpacesForFloor(structure.floors[0])
assert.deepEqual(sidebar.map(item => [item.id, item.name, item.color, item.bound]), [
  ['CZ-1', '会议室', '#FACC15', true],
  ['planned:OSP-2', '储物间', NEUTRAL_SPACE_COLOR, false],
])
assert.equal(countStructureSpaces(structure), 2)
assert.equal(countStructureSpaces(null), 0)

const recognizedFloor = {
  floorId: 'OFLR-9', floorName: '9F', zones: [],
  ungroupedSpaces: [{ spaceId: 'OSP-9', name: '会议室', canvasZoneId: 'CZ-9' }],
}
const recognizedItems = sidebarSpacesForFloor(recognizedFloor, [{ id: 'CZ-9', zoneType: 'MEETING_ROOM' }])
assert.deepEqual([recognizedItems[0].color, recognizedItems[0].strokeColor], ['#bce9c9', '#459661'], '未分区的已识别空间复用空间用途色板')
const unboundItems = sidebarSpacesForFloor(recognizedFloor, [])
assert.deepEqual([unboundItems[0].color, unboundItems[0].strokeColor], [NEUTRAL_SPACE_COLOR, NEUTRAL_SPACE_COLOR], '找不到画布用途时保持灰色')

const manualFloor = {
  floorId: 'OFLR-M', floorName: '1F', spaceMode: 'DOCUMENT_MANUAL',
  zones: [{ zoneId: 'OSZ-M', name: '会议区', color: '#FACC15', spaces: [{ spaceId: 'OSP-M', name: '洽谈室', canvasZoneId: null }] }],
  ungroupedSpaces: [],
}
const manualItems = sidebarSpacesForFloor(manualFloor, [])
assert.equal(manualItems[0].pendingManual, true, '文档手画未绑定空间标记为未画')
assert.equal(manualItems[0].color, '#FACC15', '未画空间仍保留功能分区色块')
const manualDrawnFloor = {
  ...manualFloor,
  zones: [{ ...manualFloor.zones[0], spaces: [{ ...manualFloor.zones[0].spaces[0], canvasZoneId: 'CZ-M' }] }],
}
assert.equal(sidebarSpacesForFloor(manualDrawnFloor, [])[0].pendingManual, false, '手画绑定后不再标记为未画')

const manyZones = []
for (let index = 0; index < 13; index++) {
  manyZones.push({ color: nextZoneColor(manyZones) })
}
assert.equal(new Set(manyZones.map(zone => zone.color)).size, 13, '超过内置色板后仍自动分配不同颜色')

console.log('space structure draft tests passed')
