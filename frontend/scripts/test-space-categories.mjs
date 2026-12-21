import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

// 纯数据测试：展示分类/标准用途映射、候选生成、配色稳定性与净高度回退。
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
  SPACE_DISPLAY_CATEGORIES, displayCategoryLabel, displayCategoryOptions, customDisplayCategory,
  zoneDisplayCategory, zoneTypeForDisplayCategory, clearHeightOrDefault,
  zoneSpaceColor, savedCustomCategoryColor, allocateCustomCategoryColor, normalizeLegacyDisplayCategory,
} = categories
const { spaceCategoryColor, colorPairFromBase, SPACE_CATEGORY_COLORS } = colors

assert.equal(SPACE_DISPLAY_CATEGORIES.length, 9, '内置展示分类为 9 项')
assert.deepEqual(SPACE_DISPLAY_CATEGORIES.map(option => option.label),
  ['主管办公', '职员工位', '会议', '洽谈休闲', '接待前台', '茶水', '储物', '卫生洁具', '设备机柜'])

// 旧草稿没有 displayCategory：读取时由标准用途反推，不写库
const legacy = { zoneType: 'MEETING_ROOM' }
assert.equal(zoneDisplayCategory(legacy), 'MEETING_ROOM')
assert.equal(legacy.displayCategory, undefined, '读取回退不修改原对象')
const legacyDraft = { zoneType: 'MEETING_ROOM', spaceCategory: ' 员工 ', spaceCategoryGeneration: 'legacy-generation' }
normalizeLegacyDisplayCategory(legacyDraft)
assert.equal(legacyDraft.displayCategory, 'CUSTOM:员工')
assert.equal(legacyDraft.displayCategoryGeneration, 'legacy-generation')
assert.equal(legacyDraft.zoneType, 'MEETING_ROOM')
assert.equal('spaceCategory' in legacyDraft, false)
const editedDraft = { ...legacyDraft, displayCategory: 'BATHROOM', spaceCategory: '员工', spaceCategoryGeneration: 'old' }
normalizeLegacyDisplayCategory(editedDraft)
assert.equal(editedDraft.displayCategory, 'BATHROOM', '已保存的新分类优先')
assert.equal(displayCategoryLabel('MEETING_ROOM'), '会议')
assert.equal(displayCategoryLabel('TRAINING_ROOM'), '培训室', '历史分类保留既有文案')
assert.equal(displayCategoryLabel(customDisplayCategory(' 贵宾接待 ')), '贵宾接待', '自定义分类名去首尾空白')

const { ZONE_TYPES, standardZoneType } = await import(zoneTypes)
assert.deepEqual(ZONE_TYPES.find(([value]) => value === 'BATHROOM'), ['BATHROOM', '卫生洁具'])
assert.equal(standardZoneType('BATHROOM'), 'BATHROOM')
assert.equal(standardZoneType('CUSTOM:贵宾接待'), undefined)

// 单向同步：展示分类 → 标准用途
assert.equal(zoneTypeForDisplayCategory('MEETING_ROOM', 'OPEN_OFFICE'), 'MEETING_ROOM')
assert.equal(zoneTypeForDisplayCategory('BATHROOM', 'OPEN_OFFICE'), 'BATHROOM')
assert.equal(zoneTypeForDisplayCategory(customDisplayCategory('贵宾接待'), 'MEETING_ROOM'), 'MEETING_ROOM', '自定义分类保留房间标准用途')
assert.equal(zoneTypeForDisplayCategory('NOT-A-TYPE', 'MEETING_ROOM'), 'MEETING_ROOM', '未知值保留原标准用途')

// 候选：9 项内置 + 楼层内自定义分类 + 当前历史分类
const zones = [{ zoneType: 'OPEN_OFFICE' }, { zoneType: 'OTHER', displayCategory: customDisplayCategory('贵宾接待') }]
const options = displayCategoryOptions(zones, 'TRAINING_ROOM')
assert.equal(options.length, 11, '内置 9 项 + 自定义 1 项 + 当前历史分类 1 项')
assert.ok(options.some(option => option.value === customDisplayCategory('贵宾接待')))
assert.equal(options.at(-1).label, '培训室')
assert.equal(displayCategoryOptions(zones).length, 10, '无历史分类时不额外追加')

// 配色：内置 9 项互不相同；自定义分类复用功能分区的唯一色分配，并随分类持久化
const builtinFills = new Set(SPACE_DISPLAY_CATEGORIES.map(option => spaceCategoryColor(option.value).fill))
assert.equal(builtinFills.size, 9, '内置分类一类一色')

const customZone = { zoneType: 'OTHER', displayCategory: 'CUSTOM:贵宾接待', displayCategoryColor: '#FACC15' }
assert.deepEqual(zoneSpaceColor(customZone), colorPairFromBase('#FACC15'), '自定义分类使用持久化基色派生填充与描边')
assert.equal(savedCustomCategoryColor('CUSTOM:贵宾接待', [customZone]), '#FACC15', '同分类其它房间读取同一基色')
assert.equal(displayCategoryOptions([customZone]).find(option => option.value === 'CUSTOM:贵宾接待').color, '#FACC15', '下拉候选携带分类颜色')
assert.notEqual(allocateCustomCategoryColor([customZone]), '#FACC15', '新分类不与既有自定义分类撞色')

// 超过 12 色板后继续分配唯一颜色，且不与内置分类描边撞色
const builtinStrokes = Object.values(SPACE_CATEGORY_COLORS).map(pair => pair.stroke)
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

// 净高度回退
assert.equal(clearHeightOrDefault({}), 2800)
assert.equal(clearHeightOrDefault({ clearHeightMm: 3200 }), 3200)
assert.equal(clearHeightOrDefault({ clearHeightMm: 0 }), 2800)
assert.equal(clearHeightOrDefault({ clearHeightMm: Number.NaN }), 2800)

console.log('PASS: 展示分类映射/候选/配色稳定性/净高度回退')
