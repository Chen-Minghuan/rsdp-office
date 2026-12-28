import assert from 'node:assert/strict'
import {
  NEUTRAL_SPACE_COLOR,
  countStructureSpaces,
  customFunctionalZoneNamesFromParsed,
  groupSpacesByFunctionalZone,
  mergeParsedDraft,
  parsedFunctionalZone,
  sidebarSpacesForFloor,
  spaceStructureColors,
  toDraftStructure,
  toSpaceStructurePayload,
  validateDraftStructure,
} from '../app/utils/spaceStructureDraft.ts'
import { spaceCategoryColor } from '../app/utils/spatial/spaceColors.ts'

const OTHER_COLOR = spaceCategoryColor('FUNC:OTHER')
const OFFICE_COLOR = spaceCategoryColor('FUNC:OFFICE')
const MEETING_COLOR = spaceCategoryColor('FUNC:MEETING')

const structure = {
  floors: [
    {
      floorId: 'OFLR-1',
      floorName: '1F',
      sortOrder: 0,
      zones: [{ zoneId: 'OSZ-1', name: '会议区', color: '#FACC15', sortOrder: 0,
        spaces: [{ spaceId: 'OSP-1', name: '会议室', sortOrder: 0, canvasZoneId: 'CZ-1', functionalZone: 'FUNC:MEETING' }] }],
      ungroupedSpaces: [{ spaceId: 'OSP-2', name: '储物间', sortOrder: 1, canvasZoneId: null }],
    },
  ],
}
const draft = toDraftStructure(structure)
assert.equal(draft.floors.length, 1)
assert.deepEqual(draft.floors[0].spaces.map(space => [space.name, space.functionalZone]), [
  ['会议室', 'FUNC:MEETING'],
  ['储物间', 'FUNC:OTHER'],
], '旧功能分区空间拍平到楼层空间列表；缺失功能分区默认其他区')

// 同名保留：不重复添加，已有节点 id/功能分区保持不变；新名字新增
const merged = mergeParsedDraft(draft, {
  floors: [
    {
      floorName: '1F',
      zones: [
        { name: '会议区', color: '#000000', spaces: ['会议室', '大会议室'] },
        { name: '办公区', color: '#22C55E', spaces: ['前台'] },
      ],
      ungroupedSpaces: ['储物间', '打印区'],
    },
    { floorName: '2F', zones: [{ name: '办公区', color: '#3B82F6', spaces: ['开放办公区'] }], ungroupedSpaces: [] },
  ],
})
assert.equal(merged.floors.length, 2, '解析出新楼层时追加')
assert.equal(merged.floors[0].spaces.length, 5, '同名空间保留，新空间追加')
assert.equal(merged.floors[0].spaces[0].spaceId, 'OSP-1')
assert.equal(merged.floors[0].spaces.find(space => space.name === '大会议室').functionalZone, 'FUNC:MEETING', '解析分区名命中内置功能分区时沿用')
assert.equal(merged.floors[0].spaces.find(space => space.name === '前台').functionalZone, 'FUNC:OFFICE')
assert.equal(merged.floors[0].spaces.find(space => space.name === '打印区').functionalZone, 'FUNC:OTHER', '未命中内置分区的新空间默认其他区')
assert.equal(merged.floors[1].spaces[0].name, '开放办公区')

// 楼层别名：1F 与 一楼 等写法视为同一楼层，保留原楼层 ID/空间，并用解析名称替换旧名称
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
assert.equal(aliasMerged.floors[0].spaces[0].spaceId, 'OSP-1', '合并楼层保留原空间 ID')
assert.deepEqual(aliasMerged.floors[0].spaces.map(space => space.name), ['会议室', '储物间', '新空间', '打印区'])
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
  assert.equal(result.floors[0].spaces[0].name, '开放办公区')
}
assert.equal(draft.floors.length, 1, '合并不得修改原草稿')

// 文档解析出的功能分区按 AI 结果自动创建自定义功能分区，名称正好是内置五类时沿用内置分区
const parsedByDocZones = mergeParsedDraft(toDraftStructure(null, []), {
  floors: [{
    floorName: '1F',
    zones: [
      { name: '办公区（核心工作区）', color: null, spaces: ['开放办公区（员工工位 / 卡位）', '财务室'] },
      { name: '会议与协作区', color: null, spaces: ['大会议室（20–40 人）'] },
      { name: '接待与展示区', color: null, spaces: ['前台 / 接待台'] },
      { name: '后勤区', color: null, spaces: ['档案室 / 资料室'] },
      { name: '专项功能区（按行业选配）', color: null, spaces: ['实验室 / 测试区'] },
    ],
    ungroupedSpaces: ['储物间'],
  }],
})
assert.deepEqual(parsedByDocZones.floors[0].spaces.map(space => [space.name, space.functionalZone]), [
  ['开放办公区（员工工位 / 卡位）', 'CUSTOM:办公区（核心工作区）'],
  ['财务室', 'CUSTOM:办公区（核心工作区）'],
  ['大会议室（20–40 人）', 'CUSTOM:会议与协作区'],
  ['前台 / 接待台', 'CUSTOM:接待与展示区'],
  ['档案室 / 资料室', 'FUNC:LOGISTICS'],
  ['实验室 / 测试区', 'CUSTOM:专项功能区（按行业选配）'],
  ['储物间', 'FUNC:OTHER'],
], 'AI 解析出的功能分区按原名称建自定义分区，内置五类同名沿用内置，未分区空间归其他区')
assert.deepEqual(groupSpacesByFunctionalZone(parsedByDocZones.floors[0].spaces).map(group => [group.functionalZone, group.spaces.map(space => space.name)]), [
  ['FUNC:LOGISTICS', ['档案室 / 资料室']],
  ['CUSTOM:办公区（核心工作区）', ['开放办公区（员工工位 / 卡位）', '财务室']],
  ['CUSTOM:会议与协作区', ['大会议室（20–40 人）']],
  ['CUSTOM:接待与展示区', ['前台 / 接待台']],
  ['CUSTOM:专项功能区（按行业选配）', ['实验室 / 测试区']],
  ['FUNC:OTHER', ['储物间']],
], '解析空间按 AI 功能分区归组，其他区保持最后')
assert.equal(parsedByDocZones.floors[0].spaceMode, 'DOCUMENT_MANUAL', '文档解析楼层标记为文档手画模式')
assert.deepEqual(groupSpacesByFunctionalZone(parsedByDocZones.floors[0].spaces, [], { customFirst: true })
  .map(group => [group.functionalZone, group.spaces.map(space => space.name)]), [
  ['CUSTOM:办公区（核心工作区）', ['开放办公区（员工工位 / 卡位）', '财务室']],
  ['CUSTOM:会议与协作区', ['大会议室（20–40 人）']],
  ['CUSTOM:接待与展示区', ['前台 / 接待台']],
  ['CUSTOM:专项功能区（按行业选配）', ['实验室 / 测试区']],
  ['FUNC:LOGISTICS', ['档案室 / 资料室']],
  ['FUNC:OTHER', ['储物间']],
], '文档解析楼层自定义功能分区排在默认五类前面，其他区保持最后')
assert.deepEqual(customFunctionalZoneNamesFromParsed({
  floors: [{
    floorName: '1F',
    zones: [
      { name: '办公区（核心工作区）', color: null, spaces: [] },
      { name: '会议与协作区', color: null, spaces: [] },
      { name: '会议区', color: null, spaces: [] },
      { name: '办公区（核心工作区）', color: null, spaces: [] },
    ],
    ungroupedSpaces: [],
  }],
}), ['办公区（核心工作区）', '会议与协作区'], '解析出的自定义功能分区去重用于自动创建')
assert.equal(parsedFunctionalZone('超'.repeat(45)).length, 'CUSTOM:'.length + 40, '过长分区名截断到 40 字')

// 校验：重名/空名/非法功能分区
const invalid = toDraftStructure(structure)
invalid.floors[0].spaces.push({ key: 'dup', spaceId: null, name: ' 会议室 ', functionalZone: 'FUNC:OTHER' })
assert.equal(validateDraftStructure(invalid), '空间名称不能重复')
assert.equal(validateDraftStructure({ floors: [] }), '至少保留一个楼层')
assert.equal(validateDraftStructure({ floors: [{ key: 'f', floorId: null, floorName: ' ', spaces: [] }] }), '楼层名称不能为空')
assert.equal(validateDraftStructure({ floors: [{ key: 'f', floorId: null, floorName: '1F', spaces: [{ key: 's', spaceId: null, name: '空间', functionalZone: '非法分类' }] }] }), '功能分区无效，请重新选择')

// 保存负载：保留已有 id，新节点为 null，空间携带功能分区；旧楼层分区行不主动删除
const payload = toSpaceStructurePayload({
  floors: [{
    key: 'f1', floorId: 'OFLR-1', floorName: ' 1F ',
    spaces: [
      { key: 's1', spaceId: 'OSP-1', name: ' 会议室 ', functionalZone: 'FUNC:MEETING' },
      { key: 's2', spaceId: null, name: ' 大会议室 ', functionalZone: 'FUNC:OTHER' },
      { key: 's3', spaceId: 'OSP-2', name: ' 储物间 ', functionalZone: 'FUNC:LOGISTICS' },
    ],
  }],
}, 'OPRJ-1')
assert.equal(payload.projectId, 'OPRJ-1')
assert.equal(payload.floors[0].floorName, '1F')
assert.deepEqual(payload.floors[0].zones, [])
assert.equal(payload.floors[0].ungroupedSpaces[1].spaceId, null)
assert.equal(payload.floors[0].ungroupedSpaces[1].functionalZone, 'FUNC:OTHER')
assert.equal(payload.floors[0].ungroupedSpaces[2].name, '储物间')

const originalStructure = {
  projectId: 'OPRJ-1', revision: 4,
  floors: [
    { floorId: 'OFLR-1', floorName: '1F', zones: [{ zoneId: 'OSZ-1', name: '会议区', color: '#FACC15', spaces: [
      { spaceId: 'OSP-1', name: '会议室', functionalZone: 'FUNC:MEETING' }, { spaceId: 'OSP-2', name: '大会议室', functionalZone: 'FUNC:MEETING' },
    ] }], ungroupedSpaces: [{ spaceId: 'OSP-3', name: '储物间', functionalZone: 'FUNC:LOGISTICS' }] },
    { floorId: 'OFLR-2', floorName: '2F', zones: [{ zoneId: 'OSZ-2', name: '办公区', color: '#3B82F6', spaces: [
      { spaceId: 'OSP-4', name: '开放办公区', functionalZone: 'FUNC:OFFICE' },
    ] }], ungroupedSpaces: [] },
  ],
}
const loadedDraft = toDraftStructure(originalStructure)
const unchangedPayload = toSpaceStructurePayload(loadedDraft, 'OPRJ-1', { revision: 4, original: originalStructure })
assert.equal(unchangedPayload.revision, 4)
assert.deepEqual(unchangedPayload.deletedFloorIds, [])
assert.deepEqual(unchangedPayload.deletedZoneIds, [], '旧楼层分区数据暂不删除，等待映射迁移')
assert.deepEqual(unchangedPayload.deletedSpaceIds, [])
assert.deepEqual(unchangedPayload.floors[0].zones.map(zone => [zone.zoneId, zone.spaces.map(space => space.spaceId)]),
  [['OSZ-1', ['OSP-1', 'OSP-2']]], '扁平编辑保留旧分区 ID 和全部空间绑定')
assert.deepEqual(unchangedPayload.floors[0].ungroupedSpaces.map(space => space.spaceId), ['OSP-3'])
const renameOnlyDraft = toDraftStructure(originalStructure)
renameOnlyDraft.floors[0].spaces[0].name = '洽谈室'
const renameOnlyPayload = toSpaceStructurePayload(renameOnlyDraft, 'OPRJ-1', { original: originalStructure })
assert.deepEqual(renameOnlyPayload.floors[0].zones[0].spaces[0], { spaceId: 'OSP-1', name: '洽谈室', sortOrder: 0 },
  '仅改名时不以默认功能分区覆盖旧资料')
assert.deepEqual(toSpaceStructurePayload(parsedByDocZones).newFunctionalZoneNames,
  parsedByDocZones.pendingFunctionalZones, 'AI 解析的分类只随空间结构一起提交')
const editedDraft = {
  floors: [{
    ...loadedDraft.floors[0],
    spaces: loadedDraft.floors[0].spaces.filter(space => space.spaceId !== 'OSP-2'),
  }],
}
const editedPayload = toSpaceStructurePayload(editedDraft, 'OPRJ-1', { revision: 4, original: originalStructure })
assert.deepEqual(editedPayload.deletedFloorIds, ['OFLR-2'])
assert.deepEqual(editedPayload.deletedZoneIds, [])
assert.deepEqual([...editedPayload.deletedSpaceIds].sort(), ['OSP-2', 'OSP-4'])

// 左侧树：颜色跟功能分区/画布空间功能分区；未设置归其他区
const sidebar = sidebarSpacesForFloor(structure.floors[0])
assert.deepEqual(sidebar.map(item => [item.id, item.name, item.color, item.bound]), [
  ['CZ-1', '会议室', MEETING_COLOR.fill, true],
  ['planned:OSP-2', '储物间', OTHER_COLOR.fill, false],
])
const sidebarWithCanvas = sidebarSpacesForFloor(structure.floors[0], [
  { id: 'CZ-1', zoneType: 'MEETING_ROOM', displayCategory: 'FUNC:MEETING' },
])
assert.equal(sidebarWithCanvas[0].color, MEETING_COLOR.fill, '画布空间功能分区颜色优先用于侧栏')
assert.equal(countStructureSpaces(structure), 2)
assert.equal(countStructureSpaces(null), 0)

const recognizedFloor = {
  floorId: 'OFLR-9', floorName: '9F', zones: [],
  ungroupedSpaces: [{ spaceId: 'OSP-9', name: '会议室', canvasZoneId: 'CZ-9' }],
}
const recognizedItems = sidebarSpacesForFloor(recognizedFloor, [{ id: 'CZ-9', zoneType: 'MEETING_ROOM' }])
assert.deepEqual([recognizedItems[0].color, recognizedItems[0].strokeColor], [OTHER_COLOR.fill, OTHER_COLOR.stroke], '未设置功能分区的已识别空间默认其他区')
const unboundItems = sidebarSpacesForFloor(recognizedFloor, [])
assert.deepEqual([unboundItems[0].color, unboundItems[0].strokeColor], [OTHER_COLOR.fill, OTHER_COLOR.stroke])

const manualFloor = {
  floorId: 'OFLR-M', floorName: '1F', spaceMode: 'DOCUMENT_MANUAL',
  zones: [{ zoneId: 'OSZ-M', name: '会议区', color: '#FACC15', spaces: [{ spaceId: 'OSP-M', name: '洽谈室', canvasZoneId: null, functionalZone: 'FUNC:MEETING' }] }],
  ungroupedSpaces: [],
}
const manualItems = sidebarSpacesForFloor(manualFloor, [])
assert.equal(manualItems[0].pendingManual, true, '文档手画未绑定空间标记为未画')
assert.equal(manualItems[0].color, MEETING_COLOR.fill, '未画空间按所属功能分区显示色块')
const manualDrawnFloor = {
  ...manualFloor,
  zones: [{ ...manualFloor.zones[0], spaces: [{ ...manualFloor.zones[0].spaces[0], canvasZoneId: 'CZ-M' }] }],
}
assert.equal(sidebarSpacesForFloor(manualDrawnFloor, [])[0].pendingManual, false, '手画绑定后不再标记为未画')
const recognizedPlannedFloor = {
  floorId: 'OFLR-RP', floorName: '1F', spaceMode: 'DRAWING_RECOGNITION',
  zones: [],
  ungroupedSpaces: [{ spaceId: 'OSP-RP', name: '待画空间', canvasZoneId: null, functionalZone: 'FUNC:OFFICE' }],
}
assert.equal(sidebarSpacesForFloor(recognizedPlannedFloor, [])[0].pendingManual, true, '图纸识别楼层新增的待画空间也标记为未画')

const unboundManualFloor = {
  floorId: 'OFLR-U', floorName: '1F', spaceMode: 'DOCUMENT_MANUAL',
  zones: [{ zoneId: 'OSZ-U', name: '接待会议区', color: '#22C55E', spaces: [{ spaceId: 'OSP-U', name: '培训室', canvasZoneId: null, functionalZone: 'FUNC:RECEPTION' }] }],
  ungroupedSpaces: [],
}
const unboundColors = spaceStructureColors(unboundManualFloor, [
  { id: 'CZ-NEW', zoneType: 'OPEN_OFFICE', structureSpaceId: 'OSP-U', displayCategory: 'FUNC:RECEPTION' },
])
const receptionColor = spaceCategoryColor('FUNC:RECEPTION')
assert.deepEqual(unboundColors.bySpaceId.get('OSP-U'), receptionColor, '未画空间按功能分区色提供绘制颜色')
assert.deepEqual(unboundColors.byCanvasZoneId.get('CZ-NEW'), receptionColor, '画布空间按 structureSpaceId 对应空间功能分区颜色')
const boundManualFloor = {
  ...unboundManualFloor,
  ungroupedSpaces: [{ spaceId: 'OSP-MU', name: '画布新名称', canvasZoneId: 'CZ-SYNC' }],
}
const boundManualColors = spaceStructureColors(boundManualFloor, [{ id: 'CZ-SYNC', zoneType: 'MEETING_ROOM' }])
assert.deepEqual(boundManualColors.byCanvasZoneId.get('CZ-SYNC'), OTHER_COLOR, '文档手画未设置功能分区空间按其他区显示')
const recognizedStructureColors = spaceStructureColors({ ...recognizedFloor, spaceMode: 'DRAWING_RECOGNITION' }, [{ id: 'CZ-9', zoneType: 'MEETING_ROOM', displayCategory: 'FUNC:OFFICE' }])
assert.deepEqual(recognizedStructureColors.byCanvasZoneId.get('CZ-9'), OFFICE_COLOR, '画布已设置功能分区时沿用该颜色')
assert.equal(spaceStructureColors(null, [{ id: 'CZ-1', zoneType: 'OPEN_OFFICE' }]).byCanvasZoneId.size, 0)
assert.equal(NEUTRAL_SPACE_COLOR, '#C4C4C4')

// 图三只读分组：按功能分区固定顺序归组，空分区不生成，未设置或中文名归一到内置分区
const grouped = groupSpacesByFunctionalZone([
  { key: 'g1', spaceId: null, name: '前台', functionalZone: 'FUNC:RECEPTION' },
  { key: 'g2', spaceId: null, name: '会议室', functionalZone: 'FUNC:MEETING' },
  { key: 'g3', spaceId: null, name: '展陈', functionalZone: 'CUSTOM:展陈区' },
  { key: 'g4', spaceId: null, name: '茶水间', functionalZone: 'FUNC:LOGISTICS' },
  { key: 'g5', spaceId: null, name: '开放办公', functionalZone: 'FUNC:OFFICE' },
  { key: 'g6', spaceId: null, name: '杂物间', functionalZone: 'FUNC:OTHER' },
  { key: 'g7', spaceId: null, name: '临时', functionalZone: '' },
  { key: 'g8', spaceId: null, name: '旧分类', functionalZone: 'MEETING_ROOM' },
  { key: 'g9', spaceId: null, name: '别名办公', functionalZone: '办公区' },
])
assert.deepEqual(grouped.map(group => [group.functionalZone, group.spaces.map(space => space.name)]), [
  ['FUNC:OFFICE', ['开放办公', '别名办公']],
  ['FUNC:MEETING', ['会议室']],
  ['FUNC:RECEPTION', ['前台']],
  ['FUNC:LOGISTICS', ['茶水间']],
  ['CUSTOM:展陈区', ['展陈']],
  ['MEETING_ROOM', ['旧分类']],
  ['FUNC:OTHER', ['杂物间', '临时']],
], '功能分区只读分组按内置四类、自定义、历史值、其他区排序，空分区不生成')
assert.deepEqual(groupSpacesByFunctionalZone([]), [], '没有空间时不生成空分组')
assert.deepEqual(groupSpacesByFunctionalZone(
  [{ key: 'e1', spaceId: null, name: '开放办公', functionalZone: 'FUNC:OFFICE' }],
  ['CUSTOM:展陈区', 'CUSTOM:展陈区'],
).map(group => [group.functionalZone, group.spaces.map(space => space.name)]), [
  ['FUNC:OFFICE', ['开放办公']],
  ['CUSTOM:展陈区', []],
], '新增的自定义功能分区即使还没有空间也要展示，且不重复')

const orderUtils = await import('../app/utils/spaceStructureDraft.ts')
assert.equal(typeof orderUtils.moveSpaceId, 'function', '应提供空间 ID 移动纯函数')
assert.equal(typeof orderUtils.withFloorSpaceOrder, 'function', '应提供结构空间 sortOrder 重排纯函数')
assert.equal(typeof orderUtils.orderZonesByStructureFloor, 'function', '应提供表格 zone 按结构顺序排列纯函数')

const interleavedFloor = {
  floorId: 'OFLR-ORDER', floorName: '1F', spaceMode: 'DRAWING_RECOGNITION',
  zones: [{ zoneId: 'G1', name: '旧分组', color: '#fff', sortOrder: 0,
    spaces: [{ spaceId: 'S-B', name: '茶水间', sortOrder: 1, canvasZoneId: 'Z-B' }] }],
  ungroupedSpaces: [
    { spaceId: 'S-A', name: '大厅', sortOrder: 0, canvasZoneId: 'Z-A' },
    { spaceId: 'S-C', name: '会议室', sortOrder: 2, canvasZoneId: 'Z-C' },
  ],
}
assert.deepEqual(sidebarSpacesForFloor(interleavedFloor).map(space => space.name), ['大厅', '茶水间', '会议室'],
  '侧栏顺序按全局 sortOrder，不受旧 zone 分组拼接影响')

const sourceIds = ['S-A', 'S-B', 'S-C', 'S-D']
assert.deepEqual(orderUtils.moveSpaceId(sourceIds, 'S-A', 'S-C', 'after'), ['S-B', 'S-C', 'S-A', 'S-D'], '向下拖到目标行之后')
assert.deepEqual(orderUtils.moveSpaceId(sourceIds, 'S-D', 'S-A', 'before'), ['S-D', 'S-A', 'S-B', 'S-C'], '向上拖到目标行之前')
assert.deepEqual(orderUtils.moveSpaceId(sourceIds, 'S-B', 'S-B', 'before'), sourceIds, '拖到自身位置不变')
assert.deepEqual(orderUtils.moveSpaceId(sourceIds, 'S-X', 'S-A', 'before'), sourceIds, '未知 ID 不改动顺序')
assert.deepEqual(sourceIds, ['S-A', 'S-B', 'S-C', 'S-D'], '移动纯函数不修改入参数组')

const baseTree = { projectId: 'OPRJ-1', revision: 5, floors: [interleavedFloor, { floorId: 'OFLR-2', floorName: '2F', zones: [], ungroupedSpaces: [] }] }
const reorderedTree = orderUtils.withFloorSpaceOrder(baseTree, 'OFLR-ORDER', ['S-C', 'S-A', 'S-B'])
assert.equal(reorderedTree.revision, 5)
assert.deepEqual(sidebarSpacesForFloor(reorderedTree.floors[0]).map(space => space.spaceId), ['S-C', 'S-A', 'S-B'])
assert.deepEqual(sidebarSpacesForFloor(interleavedFloor).map(space => space.spaceId), ['S-A', 'S-B', 'S-C'], '乐观更新不修改旧结构引用')

const canvasLikeZones = [{ id: 'Z-A' }, { id: 'Z-C' }, { id: 'Z-B' }, { id: 'Z-NEW' }]
assert.deepEqual(orderUtils.orderZonesByStructureFloor(canvasLikeZones, interleavedFloor).map(zone => zone.id),
  ['Z-A', 'Z-B', 'Z-C', 'Z-NEW'], '表格 zone 按原绑定结构顺序排列，未同步到结构的新 zone 稳定排后且不修改输入')
assert.deepEqual(orderUtils.orderZonesByStructureFloor(canvasLikeZones, reorderedTree.floors[0]).map(zone => zone.id),
  ['Z-C', 'Z-A', 'Z-B', 'Z-NEW'], '结构重排后表格 zone 同步为新顺序')
assert.deepEqual(canvasLikeZones.map(zone => zone.id), ['Z-A', 'Z-C', 'Z-B', 'Z-NEW'])
assert.deepEqual(orderUtils.orderZonesByStructureFloor(canvasLikeZones, null), canvasLikeZones)

console.log('space structure draft tests passed')
