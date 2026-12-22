import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

// 纯数据测试：功能分区五类、默认其他区、自定义校验、配色稳定性与净高度回退。
async function moduleUrl(path, dependencies = {}) {
  let source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'))
  for (const [alias, url] of Object.entries(dependencies)) source = source.replaceAll(`'${alias}'`, `'${url}'`)
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
}
const zoneTypes = await moduleUrl('../app/utils/zoneTypes.ts')
const colorsUrl = await moduleUrl('../app/utils/spatial/spaceColors.ts')
const categories = await import(await moduleUrl('../app/utils/spatial/spaceCategories.ts', { './spaceColors.ts': colorsUrl, '../zoneTypes.ts': zoneTypes }))
const colors = await import(colorsUrl)
const {
  BUILTIN_FUNCTIONAL_ZONE_NAMES, DEFAULT_FUNCTIONAL_ZONE, SPACE_DISPLAY_CATEGORIES, functionalZoneOrder,
  assignedDisplayCategory, displayCategoryLabel, displayCategoryOptions, customDisplayCategory,
  zoneDisplayCategory, zoneTypeForDisplayCategory, clearHeightOrDefault, validateFunctionalZoneName,
  zoneSpaceColor, savedCustomCategoryColor, allocateCustomCategoryColor, normalizeLegacyDisplayCategory,
} = categories
const { spaceCategoryColor, colorPairFromBase, SPACE_CATEGORY_COLORS } = colors

assert.equal(SPACE_DISPLAY_CATEGORIES.length, 5, '功能分区固定内置 5 项')
assert.deepEqual(SPACE_DISPLAY_CATEGORIES.map(option => option.label),
  ['办公区', '会议区', '接待区', '后勤区', '其他区'])
assert.deepEqual([...BUILTIN_FUNCTIONAL_ZONE_NAMES], ['办公区', '会议区', '接待区', '后勤区', '其他区'])
assert.equal(DEFAULT_FUNCTIONAL_ZONE, SPACE_DISPLAY_CATEGORIES.at(-1).value, '默认归其他区')

// 未设置 displayCategory 的房间统一回退其他区，不再沿用旧 9 类
const legacy = { zoneType: 'MEETING_ROOM' }
assert.equal(zoneDisplayCategory(legacy), DEFAULT_FUNCTIONAL_ZONE)
assert.equal(assignedDisplayCategory(legacy), DEFAULT_FUNCTIONAL_ZONE)
assert.equal(zoneDisplayCategory({ zoneType: 'OPEN_OFFICE', displayCategory: 'FUNC:OFFICE' }), 'FUNC:OFFICE')
assert.equal(legacy.displayCategory, undefined, '读取回退不修改原对象')

// 旧草稿 spaceCategory 字段仍投影为 CUSTOM:name
const legacyDraft = { zoneType: 'MEETING_ROOM', spaceCategory: ' 员工 ', spaceCategoryGeneration: 'legacy-generation' }
normalizeLegacyDisplayCategory(legacyDraft)
assert.equal(legacyDraft.displayCategory, 'CUSTOM:员工')
assert.equal(legacyDraft.displayCategoryGeneration, 'legacy-generation')
assert.equal(legacyDraft.zoneType, 'MEETING_ROOM')
assert.equal('spaceCategory' in legacyDraft, false)
const editedDraft = { ...legacyDraft, displayCategory: 'FUNC:MEETING', spaceCategory: '员工', spaceCategoryGeneration: 'old' }
normalizeLegacyDisplayCategory(editedDraft)
assert.equal(editedDraft.displayCategory, 'FUNC:MEETING', '已保存的功能分区优先')

// 文案：新五类、自定义、旧数据只读回退
for (const option of SPACE_DISPLAY_CATEGORIES) assert.equal(displayCategoryLabel(option.value), option.label)
assert.equal(displayCategoryLabel('MEETING_ROOM'), '会议', '旧 9 类值保留兼容文案，等待后续映射')
assert.equal(displayCategoryLabel('TRAINING_ROOM'), '培训室', '历史标准用途保留既有文案')
assert.equal(displayCategoryLabel(customDisplayCategory(' 贵宾接待 ')), '贵宾接待', '自定义功能分区名去首尾空白')
assert.equal(displayCategoryLabel(null), '未设置分类')

// 新增功能分区名称校验：不能为空/过长/和五类重名/和已有自定义重名
assert.ok(validateFunctionalZoneName('', []))
assert.ok(validateFunctionalZoneName('   ', []))
assert.ok(validateFunctionalZoneName('超'.repeat(41), []))
assert.ok(validateFunctionalZoneName('其他区', []).includes('换个名字'))
assert.ok(validateFunctionalZoneName('办公区', []).includes('换个名字'))
assert.equal(validateFunctionalZoneName(' 展陈区 ', ['展陈区']).includes('已存在'), true)
assert.equal(validateFunctionalZoneName(' 贵宾接待 ', ['展陈区']), null)

// 自定义功能区不改变房间标准用途
assert.equal(zoneTypeForDisplayCategory('FUNC:MEETING', 'OPEN_OFFICE'), 'OPEN_OFFICE')
assert.equal(zoneTypeForDisplayCategory(customDisplayCategory('贵宾接待'), 'MEETING_ROOM'), 'MEETING_ROOM', '自定义功能分区保留房间标准用途')
assert.equal(zoneTypeForDisplayCategory('MEETING_ROOM', 'OPEN_OFFICE'), 'OPEN_OFFICE', '功能分区不再写回标准用途')

// 候选：固定 5 项 + 项目可用自定义 + 当前历史值
const projectCategories = [
  { name: '贵宾接待', available: true, color: '#FACC15' },
  { name: '已删除', available: false },
]
const options = displayCategoryOptions(projectCategories, 'MEETING_ROOM')
assert.equal(options.length, 7, '内置 5 项 + 可用自定义 1 项 + 当前历史值 1 项')
assert.ok(options.some(option => option.value === customDisplayCategory('贵宾接待')))
assert.ok(!options.some(option => option.value === customDisplayCategory('已删除')))
assert.equal(options.at(-1).label, '会议')
assert.equal(displayCategoryOptions(projectCategories).length, 6, '无历史分类时不额外追加')
const customFirstOptions = displayCategoryOptions(projectCategories, 'MEETING_ROOM', { customFirst: true })
assert.deepEqual(customFirstOptions.map(option => option.value), [
  customDisplayCategory('贵宾接待'), 'FUNC:OFFICE', 'FUNC:MEETING', 'FUNC:RECEPTION', 'FUNC:LOGISTICS', 'FUNC:OTHER', 'MEETING_ROOM',
], '文档解析楼层自定义功能分区排在默认五类前面')
assert.ok(functionalZoneOrder('CUSTOM:贵宾接待', { customFirst: true }) < functionalZoneOrder('FUNC:OFFICE', { customFirst: true }), '自定义分区排序优先于默认功能分区')
assert.ok(functionalZoneOrder('FUNC:OFFICE', { customFirst: true }) < functionalZoneOrder('FUNC:OTHER', { customFirst: true }), '其他区仍保持最后')

// 配色：内置 5 项互不相同；自定义分类复用功能分区的唯一色分配，并随分类持久化
const builtinFills = new Set(SPACE_DISPLAY_CATEGORIES.map(option => spaceCategoryColor(option.value).fill))
assert.equal(builtinFills.size, 5, '内置功能分区一类一色')

const customZone = { zoneType: 'OTHER', displayCategory: 'CUSTOM:贵宾接待', displayCategoryColor: '#FACC15' }
assert.deepEqual(zoneSpaceColor(customZone), colorPairFromBase('#FACC15'), '自定义功能分区使用持久化基色派生填充与描边')
assert.equal(savedCustomCategoryColor('CUSTOM:贵宾接待', [customZone]), '#FACC15', '同分类其它房间读取同一基色')
assert.equal(displayCategoryOptions([{ name: '贵宾接待', available: true, color: '#FACC15' }]).find(option => option.value === 'CUSTOM:贵宾接待').color, '#FACC15', '下拉候选携带分类颜色')
assert.notEqual(allocateCustomCategoryColor([customZone]), '#FACC15', '新分类不与既有自定义分类撞色')

// 超过 12 色板后继续分配唯一颜色，且不与内置分类描边撞色
const builtinStrokes = SPACE_DISPLAY_CATEGORIES.map(option => spaceCategoryColor(option.value).stroke)
const allocated = new Set()
let pool = []
for (let index = 0; index < 15; index++) {
  const color = allocateCustomCategoryColor(pool)
  assert.ok(!allocated.has(color), `第 ${index + 1} 个自定义分类颜色重复`)
  assert.ok(!builtinStrokes.includes(color), '自定义分类不与内置分类撞色')
  allocated.add(color)
  pool = [...pool, { zoneType: 'OTHER', displayCategory: `CUSTOM:C${index}`, displayCategoryColor: color }]
}
assert.equal(allocated.size, 15)

// 早期草稿只有编码、未存基色：仍给出确定颜色，不报错
assert.ok(spaceCategoryColor('CUSTOM:旧草稿').fill, '未存基色的旧草稿有兼容配色')
assert.ok(Object.hasOwn(SPACE_CATEGORY_COLORS, 'FUNC:OTHER'))

// 净高度回退
assert.equal(clearHeightOrDefault({}), 2800)
assert.equal(clearHeightOrDefault({ clearHeightMm: 3200 }), 3200)
assert.equal(clearHeightOrDefault({ clearHeightMm: 0 }), 2800)
assert.equal(clearHeightOrDefault({ clearHeightMm: Number.NaN }), 2800)

console.log('PASS: 功能分区五类/默认其他区/新增校验/配色稳定性/净高度回退')

const { preserveManualFunctionalZones } = await import(await moduleUrl('../app/utils/spatial/recognitionFunctionalZones.ts'))
const north = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]]
const south = [[0, 5000], [4000, 5000], [4000, 8000], [0, 8000]]
const source = { analysisId: 'next-analysis', imageSha256: 'same-image' }
const previousSource = { ...source, analysisId: 'previous-analysis' }
const identifiedRoom = (id, sourcePolygon) => ({ id, name: '会议室', sourcePolygon, displayCategory: 'FUNC:MEETING' })
const manualRoom = {
  ...identifiedRoom('old-north', north), sourceAnalysisId: 'previous-analysis', sourceImageSha256: 'same-image',
  displayCategory: 'CUSTOM:展陈区', displayCategoryGeneration: 'current-generation', displayCategoryManual: true,
}
const northReversed = [north[2], north[1], north[0], north[3], north[2]]
const nextRooms = [identifiedRoom('new-south', south), identifiedRoom('new-north', northReversed)]
const [nextSouth, nextNorth] = preserveManualFunctionalZones(nextRooms, [manualRoom], source, previousSource)
assert.equal(nextSouth, nextRooms[0], '同名的不同位置空间沿用自己的识别结果')
assert.equal(nextNorth.displayCategory, 'CUSTOM:展陈区', '同一图纸原始轮廓唯一匹配可继承')
assert.equal(nextNorth.displayCategoryGeneration, 'current-generation')
assert.deepEqual(preserveManualFunctionalZones(nextRooms, [manualRoom, {
  ...manualRoom, id: 'another-old-north', displayCategoryManual: false,
}], source, previousSource), nextRooms, '旧轮廓不唯一时保留识别结果')
const duplicateNew = [...nextRooms, identifiedRoom('other-new-north', north)]
assert.deepEqual(preserveManualFunctionalZones(duplicateNew, [manualRoom], source, previousSource), duplicateNew, '新轮廓不唯一时保留识别结果')
const stableId = [identifiedRoom('old-north', south)]
assert.equal(preserveManualFunctionalZones(stableId, [manualRoom], previousSource, null)[0].displayCategoryManual, true, '同一识别可按唯一稳定 ID 继承')
assert.deepEqual(preserveManualFunctionalZones(stableId, [manualRoom], source, previousSource), stableId, '新识别复用旧 ID 时仍需匹配原始轮廓')
assert.deepEqual(preserveManualFunctionalZones(nextRooms, [manualRoom], { ...source, unitResolution: { pageNumber: 2 } }, previousSource),
  nextRooms, '同一 PDF 的不同页不继承手动分区')
assert.deepEqual(preserveManualFunctionalZones(nextRooms, [{ ...manualRoom, sourceYAxis: 'up' }], source, previousSource),
  nextRooms, '原始轮廓坐标方向不同不继承手动分区')
assert.deepEqual(preserveManualFunctionalZones(stableId, [manualRoom], { ...previousSource, imageSha256: 'another-image' }, null), stableId,
  '不同图纸中相同 ID 不继承')
