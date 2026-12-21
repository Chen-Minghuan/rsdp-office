import type { ZoneObject, ZoneType } from '~/types/office'
import { standardZoneType, ZONE_TYPE_LABELS } from '../zoneTypes.ts'
import { SPACE_CATEGORY_COLORS, nextUniqueSpaceColor, spaceCategoryColor, type SpaceColorPair } from './spaceColors.ts'

/** 携带展示分类所需的最小房间字段；颜色随分类一起持久化。 */
export type SpaceCategoryRef = Pick<ZoneObject, 'zoneType' | 'displayCategory' | 'displayCategoryColor'>

/** 自定义展示分类使用「CUSTOM:名称」编码：名称即稳定标识，跨设备取色结果一致。 */
export const CUSTOM_DISPLAY_CATEGORY_PREFIX = 'CUSTOM:'
export const ORIGINAL_DISPLAY_CATEGORY = 'original'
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
  /** 自定义分类的持久化基色；内置分类为空，走内置配色表。 */
  color?: string
}

type StoredSpaceCategory = Pick<ZoneObject, 'displayCategory' | 'displayCategoryColor' | 'displayCategoryGeneration'> & {
  spaceCategory?: string | null
  spaceCategoryGeneration?: string | null
}

/**
 * 内置展示分类（SPACE-SETTINGS）。编码复用标准用途，保存时同步写回 zoneType；
 * 排版与推荐仍只读 zoneType，展示分类只决定显示名与色块。
 */
export const SPACE_DISPLAY_CATEGORIES: SpaceDisplayCategoryOption[] = [
  { value: 'EXECUTIVE_OFFICE', label: '主管办公' },
  { value: 'OPEN_OFFICE', label: '职员工位' },
  { value: 'MEETING_ROOM', label: '会议' },
  { value: 'COLLABORATION', label: '洽谈休闲' },
  { value: 'RECEPTION', label: '接待前台' },
  { value: 'PANTRY', label: '茶水' },
  { value: 'STORAGE', label: '储物' },
  { value: 'BATHROOM', label: '卫生洁具' },
  { value: 'SERVER_ROOM', label: '设备机柜' },
]

export function isCustomDisplayCategory(value?: string | null): boolean {
  return !!value && value.startsWith(CUSTOM_DISPLAY_CATEGORY_PREFIX)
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
  const type = standardZoneType(value)
  return type ? ZONE_TYPE_LABELS[type] : value
}

export function assignedDisplayCategory(zone: ZoneObject): string {
  return zone.displayCategory || ORIGINAL_DISPLAY_CATEGORY
}

export function clearDisplayCategory(zone: ZoneObject) {
  delete zone.displayCategory
  delete zone.displayCategoryColor
  delete zone.displayCategoryGeneration
}

/** 展示分类读取回退：旧草稿没有该字段时由标准用途反推，只读推导，不落库、不改复核状态。 */
export function zoneDisplayCategory(zone: Pick<ZoneObject, 'zoneType' | 'displayCategory'>): string {
  return zone.displayCategory || zone.zoneType || 'OTHER'
}

/** 房间配色统一入口：内置分类查表，自定义分类使用创建时持久化的基色。 */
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

/** 内置分类可以更新标准用途，自定义分类保留房间原有的排版语义。 */
export function zoneTypeForDisplayCategory(value: string, current: ZoneType): ZoneType {
  if (isCustomDisplayCategory(value)) return current
  return standardZoneType(value) ?? current
}

/**
 * 下拉候选：9 项内置 + 当前楼层已使用的自定义分类。
 * 历史标准用途（如培训室）不在内置 9 项时保留为当前可选项，避免旧空间显示空白或被静默改值。
 */
export function displayCategoryOptions(zones: SpaceCategoryRef[], current?: string): SpaceDisplayCategoryOption[] {
  const options: SpaceDisplayCategoryOption[] = SPACE_DISPLAY_CATEGORIES.map(option => ({ ...option }))
  const seen = new Set(options.map(option => option.value))
  const append = (value: string, color?: string) => {
    if (!value || seen.has(value)) return
    seen.add(value)
    options.push({ value, label: displayCategoryLabel(value), ...(color ? { color } : {}) })
  }
  for (const zone of zones) {
    const value = zoneDisplayCategory(zone)
    if (isCustomDisplayCategory(value)) append(value, zone.displayCategoryColor)
  }
  if (current) append(current, savedCustomCategoryColor(current, zones))
  return options
}

export function clearHeightOrDefault(zone: Pick<ZoneObject, 'clearHeightMm'>): number {
  const value = zone.clearHeightMm
  return Number.isFinite(value) && (value as number) > 0 ? value as number : DEFAULT_CLEAR_HEIGHT_MM
}
