import type { ZoneObject, ZoneType } from '~/types/office'
import { standardZoneType, ZONE_TYPE_LABELS } from '../zoneTypes.ts'
import { SPACE_CATEGORY_COLORS, nextUniqueSpaceColor, spaceCategoryColor, type SpaceColorPair } from './spaceColors.ts'

/** 携带功能分区所需的最小房间字段；颜色随分类一起持久化。 */
export type SpaceCategoryRef = Pick<ZoneObject, 'zoneType' | 'displayCategory' | 'displayCategoryColor'>

/** 自定义功能分区使用「CUSTOM:名称」编码：名称即稳定标识，跨设备取色结果一致。 */
export const CUSTOM_DISPLAY_CATEGORY_PREFIX = 'CUSTOM:'
export const ADD_DISPLAY_CATEGORY = 'new'
export const MAX_DISPLAY_CATEGORY_NAME_LENGTH = 40
export const DEFAULT_CLEAR_HEIGHT_MM = 2800

export interface ProjectSpaceCategory {
  name: string
  generation?: string | null
  available: boolean
  color?: string | null
}

export interface SpaceDisplayCategoryOption {
  value: string
  label: string
  /** 自定义功能分区的持久化基色；内置功能分区为空，走内置配色表。 */
  color?: string
}

type StoredSpaceCategory = Pick<ZoneObject, 'displayCategory' | 'displayCategoryColor' | 'displayCategoryGeneration'> & {
  spaceCategory?: string | null
  spaceCategoryGeneration?: string | null
}

/** 内置功能分区固定五类；编码独立于标准用途，不写回或改写标准用途。 */
export const SPACE_DISPLAY_CATEGORIES: SpaceDisplayCategoryOption[] = [
  { value: 'FUNC:OFFICE', label: '办公区' },
  { value: 'FUNC:MEETING', label: '会议区' },
  { value: 'FUNC:RECEPTION', label: '接待区' },
  { value: 'FUNC:LOGISTICS', label: '后勤区' },
  { value: 'FUNC:OTHER', label: '其他区' },
]

export const DEFAULT_FUNCTIONAL_ZONE = 'FUNC:OTHER'
export const BUILTIN_FUNCTIONAL_ZONE_NAMES = SPACE_DISPLAY_CATEGORIES.map(option => option.label)
const BUILTIN_FUNCTIONAL_ZONE_ORDER = ['FUNC:OFFICE', 'FUNC:MEETING', 'FUNC:RECEPTION', 'FUNC:LOGISTICS']

/** 功能分区展示顺序：内置四类在前，自定义随后，历史值再后，其他区固定最后。 */
export function functionalZoneOrder(value?: string | null): number {
  const code = (value || '').trim() || DEFAULT_FUNCTIONAL_ZONE
  if (code === DEFAULT_FUNCTIONAL_ZONE) return 1000
  const index = BUILTIN_FUNCTIONAL_ZONE_ORDER.indexOf(code)
  if (index >= 0) return index
  return isCustomDisplayCategory(code) ? 100 : 200
}

/** 旧 9 类展示分类的兼容文案；不参与新功能分区选择，后续按映射表迁移。 */
const LEGACY_DISPLAY_CATEGORY_LABELS: Record<string, string> = {
  EXECUTIVE_OFFICE: '主管办公',
  OPEN_OFFICE: '职员工位',
  MEETING_ROOM: '会议',
  COLLABORATION: '洽谈休闲',
  RECEPTION: '接待前台',
  PANTRY: '茶水',
  STORAGE: '储物',
  BATHROOM: '卫生洁具',
  SERVER_ROOM: '设备机柜',
}

export function isCustomDisplayCategory(value?: string | null): boolean {
  return !!value && value.startsWith(CUSTOM_DISPLAY_CATEGORY_PREFIX)
}

export function isBuiltinFunctionalZone(value?: string | null): boolean {
  return !!value && SPACE_DISPLAY_CATEGORIES.some(option => option.value === value)
}

export function customDisplayCategory(name: string): string {
  return CUSTOM_DISPLAY_CATEGORY_PREFIX + name.trim()
}

export function storedDisplayCategory(space: StoredSpaceCategory) {
  const { displayCategory, displayCategoryColor, displayCategoryGeneration } = space
  const legacyName = typeof space.spaceCategory === 'string' ? space.spaceCategory.trim() : ''
  if (!displayCategory?.trim() && legacyName && Array.from(legacyName).length <= MAX_DISPLAY_CATEGORY_NAME_LENGTH
    && !/[\u0000-\u001f\u007f-\u009f]/u.test(legacyName)) {
    return {
      displayCategory: customDisplayCategory(legacyName), displayCategoryColor,
      displayCategoryGeneration: space.spaceCategoryGeneration || undefined,
    }
  }
  return { displayCategory, displayCategoryColor, displayCategoryGeneration }
}

export function normalizeLegacyDisplayCategory(space: StoredSpaceCategory) {
  if (!('spaceCategory' in space) && !('spaceCategoryGeneration' in space)) return
  Object.assign(space, storedDisplayCategory(space))
  delete space.spaceCategory
  delete space.spaceCategoryGeneration
}

export function displayCategoryLabel(value?: string | null): string {
  if (!value) return '未设置分类'
  if (isCustomDisplayCategory(value)) return value.slice(CUSTOM_DISPLAY_CATEGORY_PREFIX.length) || '自定义分类'
  const builtin = SPACE_DISPLAY_CATEGORIES.find(option => option.value === value)
  if (builtin) return builtin.label
  const legacy = LEGACY_DISPLAY_CATEGORY_LABELS[value]
  if (legacy) return legacy
  const type = standardZoneType(value)
  return type ? ZONE_TYPE_LABELS[type] : value
}

export function assignedDisplayCategory(zone: ZoneObject): string {
  return zone.displayCategory || DEFAULT_FUNCTIONAL_ZONE
}

export function clearDisplayCategory(zone: ZoneObject) {
  delete zone.displayCategory
  delete zone.displayCategoryColor
  delete zone.displayCategoryGeneration
}

/** 功能分区读取回退：未设置或旧草稿没有该字段时统一归「其他区」，不落库、不改复核状态。 */
export function zoneDisplayCategory(zone: Pick<ZoneObject, 'zoneType' | 'displayCategory'>): string {
  return zone.displayCategory || DEFAULT_FUNCTIONAL_ZONE
}

/** 房间配色统一入口：内置功能分区查表，自定义分类使用创建时持久化的基色。 */
export function zoneSpaceColor(zone: SpaceCategoryRef): SpaceColorPair {
  return spaceCategoryColor(zoneDisplayCategory(zone), zone.displayCategoryColor)
}

/** 已存在的自定义分类沿用其已保存颜色，保证整层同分类同色。 */
export function savedCustomCategoryColor(value: string, zones: SpaceCategoryRef[]): string | undefined {
  return zones.find(zone => zoneDisplayCategory(zone) === value && zone.displayCategoryColor)?.displayCategoryColor
}

/** 新建自定义分类：复用功能分区的唯一色分配算法，结果随分类一起保存。 */
export function allocateCustomCategoryColor(zones: SpaceCategoryRef[]): string {
  const used = [
    ...Object.values(SPACE_CATEGORY_COLORS).map(pair => pair.stroke),
    ...zones.map(zone => zone.displayCategoryColor).filter((color): color is string => !!color),
  ]
  return nextUniqueSpaceColor(used, zones.length)
}

/** 功能分区仅是展示分类，不写回室内的标准用途；排版与推荐继续读取标准用途。 */
export function zoneTypeForDisplayCategory(_value: string, current: ZoneType): ZoneType {
  return current
}

export function validateFunctionalZoneName(raw: string, existingCustomNames: readonly string[] = []): string | null {
  const name = raw.trim()
  if (!name) return '请输入功能分区名称'
  if (Array.from(name).length > MAX_DISPLAY_CATEGORY_NAME_LENGTH) return `功能分区名称最多 ${MAX_DISPLAY_CATEGORY_NAME_LENGTH} 个字符`
  if (BUILTIN_FUNCTIONAL_ZONE_NAMES.includes(name)) return `功能分区名称「${name}」与内置分类重名，请换个名字`
  const key = name.toLocaleLowerCase()
  if (existingCustomNames.some(existing => existing.trim().toLocaleLowerCase() === key)) return `功能分区名称「${name}」已存在，请换个名字`
  return null
}

/**
 * 下拉候选：固定 5 项内置功能分区 + 项目可用的自定义功能分区，
 * 再追加当前历史值（兼容旧 9 类/旧自定义数据，后续映射迁移前不丢显示）。
 */
export function displayCategoryOptions(
  projectCategories: ReadonlyArray<ProjectSpaceCategory> = [],
  current?: string,
): SpaceDisplayCategoryOption[] {
  const options = SPACE_DISPLAY_CATEGORIES.map(option => ({ ...option }))
  const seen = new Set(options.map(option => option.value))
  const append = (value: string, color?: string | null) => {
    if (!value || seen.has(value)) return
    seen.add(value)
    options.push({ value, label: displayCategoryLabel(value), ...(color ? { color } : {}) })
  }
  for (const rule of projectCategories) {
    if (!rule?.available || !rule.name?.trim()) continue
    append(customDisplayCategory(rule.name), rule.color)
  }
  if (current) append(current)
  return options
}

export function clearHeightOrDefault(zone: Pick<ZoneObject, 'clearHeightMm'>): number {
  const value = zone.clearHeightMm
  return Number.isFinite(value) && (value as number) > 0 ? value as number : DEFAULT_CLEAR_HEIGHT_MM
}

/** 已识别的新稿只继承同一来源的唯一空间，房名不能作为身份。 */
export function preserveManualFunctionalZones(incoming: ZoneObject[], existing: ZoneObject[], sameDrawing: boolean): ZoneObject[] {
  const sourceKey = (zone: ZoneObject) => zone.sourceAnalysisId ? JSON.stringify([zone.sourceAnalysisId, zone.id]) : null
  const contourKey = (zone: ZoneObject) => sameDrawing && zone.sourcePolygon?.length
    ? JSON.stringify([zone.sourceYAxis, zone.sourcePolygon]) : null
  const indexUnique = (zones: ZoneObject[], key: (zone: ZoneObject) => string | null) => {
    const unique = new Map<string, ZoneObject | null>()
    for (const zone of zones) {
      const identity = key(zone)
      if (identity) unique.set(identity, unique.has(identity) ? null : zone)
    }
    return unique
  }
  const existingBySource = indexUnique(existing, sourceKey)
  const incomingBySource = indexUnique(incoming, sourceKey)
  const existingByContour = indexUnique(existing, contourKey)
  const incomingByContour = indexUnique(incoming, contourKey)
  for (const zone of incoming) {
    const source = sourceKey(zone)
    const contour = contourKey(zone)
    const stable = source && incomingBySource.get(source) === zone ? existingBySource.get(source) : null
    const previous = stable ?? (contour && incomingByContour.get(contour) === zone ? existingByContour.get(contour) : null)
    if (!previous?.displayCategoryManual || !previous.displayCategory) continue
    zone.displayCategory = previous.displayCategory
    zone.displayCategoryColor = previous.displayCategoryColor
    zone.displayCategoryGeneration = previous.displayCategoryGeneration
    zone.displayCategoryManual = true
  }
  return incoming
}
