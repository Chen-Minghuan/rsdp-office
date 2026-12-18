import assert from 'node:assert/strict'
import {
  NEUTRAL_SPACE_COLOR,
  countStructureSpaces,
  mergeParsedDraft,
  sidebarSpacesForFloor,
  nextZoneColor,
  spaceStructureColors,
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

// 楼层别名：1F 与 一楼 等写法视为同一楼层，保留原楼层 ID/分区/空间，并用解析名称替换旧名称
const aliasMerged = mergeParsedDraft(toDraftStructure(structure), {
  floors: [
    {
      floorName: '一楼',
      zones: [{ name: '会议区', color: '#000000', spaces: ['会议室', '新空间'] }],
      ungroupedSpaces: ['储物间', '打印区'],
    },
    { floorName: '二楼', zones: [{ name: '办公区', color: '#3B82F6', spaces: ['开放办公区'] }], ungroupedSpaces: [] },
  ],
})
assert.equal(aliasMerged.floors.length, 2, '别名相同的楼层应合并，只有真正新楼层才追加')
assert.equal(aliasMerged.floors[0].floorId, 'OFLR-1')
assert.equal(aliasMerged.floors[0].floorName, '一楼', '合并后用解析出的楼层名替换旧名')
assert.equal(aliasMerged.floors[0].zones[0].zoneId, 'OSZ-1', '合并楼层保留原分区 ID')
assert.deepEqual(aliasMerged.floors[0].zones[0].spaces.map(space => space.name), ['会议室', '新空间'])
assert.deepEqual(aliasMerged.floors[0].ungroupedSpaces.map(space => space.name), ['储物间', '打印区'])
assert.equal(aliasMerged.floors[1].floorName, '二楼')

for (const [existingName, parsedName] of [
  ['1F', '一层'], ['1F', '1楼'], ['1F', '第一层'], ['2F', '二层'], ['3F', '三楼'], ['B1', '地下一层'], ['1F', '1F'],
]) {
  const base = toDraftStructure({
    floors: [{ floorId: 'F-' + existingName, floorName: existingName, sortOrder: 0, zones: [], ungroupedSpaces: [] }],
  })
  const result = mergeParsedDraft(base, {
    floors: [{ floorName: parsedName, zones: [{ name: '办公区', color: '#22C55E', spaces: ['开放办公区'] }], ungroupedSpaces: [] }],
  })
  assert.equal(result.floors.length, 1, `${existingName} 与 ${parsedName} 应视为同一楼层`)
  assert.equal(result.floors[0].floorId, 'F-' + existingName, `${existingName} 与 ${parsedName} 合并应保留原楼层`)
  assert.equal(result.floors[0].floorName, parsedName, `${existingName} 合并后使用解析楼层名 ${parsedName}`)
  assert.equal(result.floors[0].zones[0].spaces[0].name, '开放办公区')
}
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

// 保存负载：携带结构版本，只有原结构中存在且草稿已删除的节点才进入显式删除列表
const originalStructure = {
  projectId: 'OPRJ-1', revision: 4,
  floors: [
    { floorId: 'OFLR-1', floorName: '1F', zones: [{ zoneId: 'OSZ-1', name: '会议区', color: '#FACC15', spaces: [
      { spaceId: 'OSP-1', name: '会议室' }, { spaceId: 'OSP-2', name: '大会议室' },
    ] }], ungroupedSpaces: [{ spaceId: 'OSP-3', name: '储物间' }] },
    { floorId: 'OFLR-2', floorName: '2F', zones: [{ zoneId: 'OSZ-2', name: '办公区', color: '#3B82F6', spaces: [
      { spaceId: 'OSP-4', name: '开放办公区' },
    ] }], ungroupedSpaces: [] },
  ],
}
const loadedDraft = toDraftStructure(originalStructure)
const unchangedPayload = toSpaceStructurePayload(loadedDraft, 'OPRJ-1', { revision: 4, original: originalStructure })
assert.equal(unchangedPayload.revision, 4)
assert.deepEqual(unchangedPayload.deletedFloorIds, [])
assert.deepEqual(unchangedPayload.deletedZoneIds, [])
assert.deepEqual(unchangedPayload.deletedSpaceIds, [])
const editedDraft = {
  floors: [{
    ...loadedDraft.floors[0],
    zones: [{ ...loadedDraft.floors[0].zones[0], spaces: loadedDraft.floors[0].zones[0].spaces.filter(space => space.spaceId !== 'OSP-2') }],
    ungroupedSpaces: [],
  }],
}
const editedPayload = toSpaceStructurePayload(editedDraft, 'OPRJ-1', { revision: 4, original: originalStructure })
assert.deepEqual(editedPayload.deletedFloorIds, ['OFLR-2'])
assert.deepEqual(editedPayload.deletedZoneIds, ['OSZ-2'])
assert.deepEqual([...editedPayload.deletedSpaceIds].sort(), ['OSP-2', 'OSP-3', 'OSP-4'])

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

// 画布/右栏颜色索引：有功能分区颜色的空间按 structureSpaceId 或 canvasZoneId 映射同一个颜色
const unboundManualFloor = {
  floorId: 'OFLR-U', floorName: '1F', spaceMode: 'DOCUMENT_MANUAL',
  zones: [{ zoneId: 'OSZ-U', name: '接待会议区', color: '#22C55E', spaces: [{ spaceId: 'OSP-U', name: '培训室', canvasZoneId: null }] }],
  ungroupedSpaces: [],
}
const unboundColors = spaceStructureColors(unboundManualFloor, [
  { id: 'CZ-NEW', zoneType: 'OPEN_OFFICE', structureSpaceId: 'OSP-U' },
])
assert.deepEqual(unboundColors.bySpaceId.get('OSP-U'), { fill: '#22C55E', stroke: '#22C55E' }, '未画空间按功能分区色提供绘制颜色')
assert.deepEqual(unboundColors.byCanvasZoneId.get('CZ-NEW'), { fill: '#22C55E', stroke: '#22C55E' }, '画布空间按 structureSpaceId 对应空间树颜色')
const boundManualFloor = {
  ...unboundManualFloor,
  ungroupedSpaces: [{ spaceId: 'OSP-MU', name: '画布新名称', canvasZoneId: 'CZ-SYNC' }],
}
const boundManualColors = spaceStructureColors(boundManualFloor, [{ id: 'CZ-SYNC', zoneType: 'MEETING_ROOM' }])
assert.deepEqual(boundManualColors.byCanvasZoneId.get('CZ-SYNC'), { fill: NEUTRAL_SPACE_COLOR, stroke: NEUTRAL_SPACE_COLOR }, '文档手画未分区空间画布与树同为灰色')
const recognizedStructureColors = spaceStructureColors({ ...recognizedFloor, spaceMode: 'DRAWING_RECOGNITION' }, [{ id: 'CZ-9', zoneType: 'MEETING_ROOM' }])
assert.deepEqual(recognizedStructureColors.byCanvasZoneId.get('CZ-9'), { fill: '#bce9c9', stroke: '#459661' }, '无功能分区颜色的识别空间沿用空间用途配色')
assert.equal(spaceStructureColors(null, [{ id: 'CZ-1', zoneType: 'OPEN_OFFICE' }]).byCanvasZoneId.size, 0)

const manyZones = []
for (let index = 0; index < 13; index++) {
  manyZones.push({ color: nextZoneColor(manyZones) })
}
assert.equal(new Set(manyZones.map(zone => zone.color)).size, 13, '超过内置色板后仍自动分配不同颜色')

console.log('space structure draft tests passed')
