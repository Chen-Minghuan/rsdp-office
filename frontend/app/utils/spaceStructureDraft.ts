import type { FloorSpaceMode, SpaceStructure, SpaceStructureDraft, SpaceStructureFloor, SpaceStructureSpace, WorkspaceFloor } from '~/types/workspace'
import type { ZoneObject } from '~/types/office'
import { nextUniqueSpaceColor, SPACE_COLOR_PALETTE, spaceCategoryColor, type SpaceColorPair } from './spatial/spaceColors.ts'
import { DEFAULT_FUNCTIONAL_ZONE, MAX_DISPLAY_CATEGORY_NAME_LENGTH, SPACE_DISPLAY_CATEGORIES, customDisplayCategory, displayCategoryLabel, functionalZoneOrder, isBuiltinFunctionalZone, isCustomDisplayCategory, zoneSpaceColor } from './spatial/spaceCategories.ts'

export const SPACE_STRUCTURE_PALETTE = SPACE_COLOR_PALETTE
export const NEUTRAL_SPACE_COLOR = '#C4C4C4'

export interface DraftSpace {
  key: string
  spaceId: string | null
  name: string
  canvasZoneId?: string | null
  functionalZone: string
}

export interface DraftFloor {
  key: string
  floorId: string | null
  floorName: string
  spaceMode?: FloorSpaceMode
  spaces: DraftSpace[]
}

export interface DraftStructure {
  floors: DraftFloor[]
  pendingFunctionalZones?: string[]
}

export interface DraftFunctionalZoneGroup {
  functionalZone: string
  spaces: DraftSpace[]
}

/** 图三树形分组：按空间功能分区归组；extraFunctionalZones 用于展示尚无空间的新增自定义功能分区，顺序与全案清单一致。 */
export function groupSpacesByFunctionalZone(
  spaces: DraftSpace[],
  extraFunctionalZones: readonly string[] = [],
  options: { customFirst?: boolean } = {},
): DraftFunctionalZoneGroup[] {
  const groups = new Map<string, DraftSpace[]>()
  for (const extra of extraFunctionalZones) {
    const functionalZone = normalizeFunctionalZone(extra)
    if (!groups.has(functionalZone)) groups.set(functionalZone, [])
  }
  for (const space of spaces) {
    const functionalZone = normalizeFunctionalZone(space.functionalZone)
    const existing = groups.get(functionalZone)
    if (existing) existing.push(space)
    else groups.set(functionalZone, [space])
  }
  return [...groups.entries()]
    .map(([functionalZone, grouped]) => ({ functionalZone, spaces: grouped }))
    .sort((left, right) => functionalZoneOrder(left.functionalZone, options) - functionalZoneOrder(right.functionalZone, options)
      || displayCategoryLabel(left.functionalZone).localeCompare(displayCategoryLabel(right.functionalZone), 'zh-CN'))
}

let keySequence = 0

export function nextDraftKey(prefix: string) {
  keySequence += 1
  return `${prefix}-${keySequence}`
}

function normalizeName(value: string | null | undefined) {
  return (value || '').trim().toLowerCase()
}

export function normalizeFunctionalZone(value: string | null | undefined): string {
  const raw = (value || '').trim()
  if (!raw) return DEFAULT_FUNCTIONAL_ZONE
  const byLabel = SPACE_DISPLAY_CATEGORIES.find(option => option.label === raw)
  if (byLabel) return byLabel.value
  if (isBuiltinFunctionalZone(raw) || isCustomDisplayCategory(raw)) return raw
  return raw
}

const FLOOR_CHINESE_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}

function chineseFloorNumber(value: string): number | null {
  if (!value) return null
  if (value === '十') return 10
  const tenIndex = value.indexOf('十')
  if (tenIndex >= 0) {
    if (value.indexOf('十', tenIndex + 1) >= 0) return null
    const tensText = value.slice(0, tenIndex)
    const onesText = value.slice(tenIndex + 1)
    if (tensText.length > 1 || onesText.length > 1) return null
    const tens = tensText ? FLOOR_CHINESE_DIGITS[tensText] : 1
    const ones = onesText ? FLOOR_CHINESE_DIGITS[onesText] : 0
    if (tens === undefined || ones === undefined || tens <= 0) return null
    return tens * 10 + ones
  }
  return value.length === 1 ? FLOOR_CHINESE_DIGITS[value] ?? null : null
}

function floorAlias(value: string | null | undefined): string | null {
  if (!value) return null
  let text = value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '')
  if (!text) return null
  if (text === '首层' || text === '首楼') return 'F1'
  const englishBasement = text.match(/^b(\d+)(?:层|楼)?$/)
  if (englishBasement) return `B${Number(englishBasement[1])}`
  const englishFloor = text.match(/^f(\d+)(?:层|楼)?$/)
  if (englishFloor) return `F${Number(englishFloor[1])}`
  let basement = false
  const basementPrefix = text.match(/^(?:地下|负)(.+)$/)
  if (basementPrefix) {
    basement = true
    text = basementPrefix[1]!
  }
  text = text.replace(/^第/, '').replace(/(?:层|楼|f|floor)$/, '')
  const number = /^\d+$/.test(text) ? Number(text) : chineseFloorNumber(text)
  if (number === null || !Number.isInteger(number) || number <= 0) return null
  return `${basement ? 'B' : 'F'}${number}`
}

export function nextZoneColor(floorZones: Array<{ color: string }>) {
  return nextUniqueSpaceColor(floorZones.map(zone => zone.color), floorZones.length)
}

function flattenFloorSpaces(floor: SpaceStructureFloor): SpaceStructureSpace[] {
  return [...(floor.zones ?? []).flatMap(zone => zone.spaces ?? []), ...(floor.ungroupedSpaces ?? [])]
}

function draftSpace(space: SpaceStructureSpace): DraftSpace {
  return {
    key: nextDraftKey('space'),
    spaceId: space.spaceId ?? null,
    name: space.name || '',
    canvasZoneId: space.canvasZoneId ?? null,
    functionalZone: normalizeFunctionalZone(space.functionalZone),
  }
}

export function toDraftStructure(structure: SpaceStructure | null | undefined, fallbackFloors: WorkspaceFloor[] = []): DraftStructure {
  if (structure && Array.isArray(structure.floors) && structure.floors.length) {
    return {
      floors: structure.floors.map(floor => ({
        key: nextDraftKey('floor'),
        floorId: floor.floorId ?? null,
        floorName: floor.floorName || '',
        spaceMode: floor.spaceMode,
        spaces: flattenFloorSpaces(floor).map(draftSpace),
      })),
    }
  }
  return {
    floors: fallbackFloors.map(floor => ({
      key: nextDraftKey('floor'),
      floorId: floor.floorId,
      floorName: floor.floorName,
      spaceMode: floor.spaceMode,
      spaces: [],
    })),
  }
}

function cleanParsedZoneName(zoneName: string) {
  const name = zoneName.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim()
  if (!name) return ''
  return Array.from(name).slice(0, MAX_DISPLAY_CATEGORY_NAME_LENGTH).join('').trim()
}

/** 文档 AI 解析出的功能分区：名称正好是内置五类时沿用内置编码，其余按原名称自动建成自定义功能分区。 */
export function parsedFunctionalZone(zoneName: string): string {
  const name = cleanParsedZoneName(zoneName)
  if (!name) return DEFAULT_FUNCTIONAL_ZONE
  const builtin = SPACE_DISPLAY_CATEGORIES.find(option => option.label === name || option.value === name)
  if (builtin) return builtin.value
  return customDisplayCategory(name)
}

/** 文档解析结果中需要新建的项目级自定义功能分区名称（去重）。 */
export function customFunctionalZoneNamesFromParsed(parsed: SpaceStructureDraft | null | undefined): string[] {
  const names = new Set<string>()
  for (const floor of parsed?.floors ?? []) {
    for (const zone of floor.zones ?? []) {
      const code = parsedFunctionalZone(zone.name || '')
      if (isCustomDisplayCategory(code)) names.add(displayCategoryLabel(code))
    }
  }
  return [...names]
}

export function mergeParsedDraft(current: DraftStructure, parsed: SpaceStructureDraft | null | undefined): DraftStructure {
  const floors: DraftFloor[] = current.floors.map(floor => ({
    ...floor,
    spaces: floor.spaces.map(space => ({ ...space })),
  }))
  for (const parsedFloor of parsed?.floors ?? []) {
    const floorName = (parsedFloor.floorName || '').trim()
    if (!floorName) continue
    let floor = floors.find(item => normalizeName(item.floorName) === normalizeName(floorName))
    if (!floor) {
      const alias = floorAlias(floorName)
      if (alias) {
        const aliasFloor = floors.find(item => floorAlias(item.floorName) === alias)
        if (aliasFloor) {
          floor = aliasFloor
          floor.floorName = floorName
        }
      }
    }
    if (!floor) {
      floor = { key: nextDraftKey('floor'), floorId: null, floorName, spaceMode: 'DOCUMENT_MANUAL', spaces: [] }
      floors.push(floor)
    }
    floor.spaceMode = 'DOCUMENT_MANUAL'
    const existingNames = new Set(floor.spaces.map(space => normalizeName(space.name)))
    const append = (name: string, functionalZone: string) => {
      const trimmed = (name || '').trim()
      if (!trimmed) return
      const key = normalizeName(trimmed)
      if (existingNames.has(key)) return
      existingNames.add(key)
      floor!.spaces.push({ key: nextDraftKey('space'), spaceId: null, name: trimmed, canvasZoneId: null, functionalZone })
    }
    for (const parsedZone of parsedFloor.zones ?? []) {
      const zone = parsedFunctionalZone(parsedZone.name || '')
      for (const name of parsedZone.spaces ?? []) append(name, zone)
    }
    for (const raw of parsedFloor.ungroupedSpaces ?? []) append(raw, DEFAULT_FUNCTIONAL_ZONE)
  }
  const pendingFunctionalZones = [...new Set([
    ...(current.pendingFunctionalZones ?? []), ...customFunctionalZoneNamesFromParsed(parsed),
  ])]
  return { floors, pendingFunctionalZones }
}

function checkFunctionalZone(value: string) {
  const normalized = normalizeFunctionalZone(value)
  if (isBuiltinFunctionalZone(normalized) || isCustomDisplayCategory(normalized)) return null
  return '功能分区无效，请重新选择'
}

export function validateDraftStructure(structure: DraftStructure): string | null {
  if (!structure.floors.length) return '至少保留一个楼层'
  const floorNames = new Set<string>()
  for (const floor of structure.floors) {
    const floorName = floor.floorName.trim()
    if (!floorName) return '楼层名称不能为空'
    if (floorName.length > 200) return '楼层名称不能超过 200 个字符'
    const floorKey = normalizeName(floorName)
    if (floorNames.has(floorKey)) return '楼层名称不能重复'
    floorNames.add(floorKey)

    const spaceNames = new Set<string>()
    for (const space of floor.spaces) {
      const error = checkSpaceName(space.name, spaceNames)
      if (error) return error
      const categoryError = checkFunctionalZone(space.functionalZone)
      if (categoryError) return categoryError
    }
  }
  return null
}

function checkSpaceName(name: string, seen: Set<string>) {
  const trimmed = name.trim()
  if (!trimmed) return '空间名称不能为空'
  if (trimmed.length > 200) return '空间名称不能超过 200 个字符'
  const key = normalizeName(trimmed)
  if (seen.has(key)) return '空间名称不能重复'
  seen.add(key)
  return null
}

export interface SpaceStructureSaveOptions {
  revision?: number
  original?: SpaceStructure | null
}

function collectStructureIds(structure: { floors?: Array<{ floorId?: string | null, spaces?: Array<{ spaceId?: string | null }> }> } | SpaceStructure | null | undefined) {
  const floorIds = new Set<string>()
  const spaceIds = new Set<string>()
  for (const floor of structure?.floors ?? []) {
    if (floor.floorId) floorIds.add(floor.floorId)
    for (const space of floor.spaces ?? []) if (space.spaceId) spaceIds.add(space.spaceId)
  }
  return { floorIds, spaceIds }
}

function removedIds(before: Set<string>, after: Set<string>) {
  return [...before].filter(id => !after.has(id))
}

export function toSpaceStructurePayload(structure: DraftStructure, projectId?: string, options: SpaceStructureSaveOptions = {}): SpaceStructure {
  const payload: SpaceStructure = {
    projectId,
    floors: structure.floors.map((floor, floorIndex) => {
      const originalFloor = floor.floorId ? options.original?.floors.find(item => item.floorId === floor.floorId) : undefined
      const originalSpaces = new Map((originalFloor ? flattenFloorSpaces(originalFloor) : [])
        .map(space => [space.spaceId, space]))
      const legacyZoneIds = new Map<string, string>()
      const zones = (originalFloor?.zones ?? []).filter(zone => zone.zoneId).map(zone => {
        for (const space of zone.spaces) {
          if (space.spaceId) legacyZoneIds.set(space.spaceId, zone.zoneId!)
        }
        return { ...zone, spaces: [] as SpaceStructureSpace[] }
      })
      const zonesById = new Map(zones.map(zone => [zone.zoneId, zone]))
      const ungroupedSpaces: SpaceStructureSpace[] = []
      floor.spaces.forEach((space, sortOrder) => {
        const original = space.spaceId ? originalSpaces.get(space.spaceId) : undefined
        const functionalZone = normalizeFunctionalZone(space.functionalZone)
        const next: SpaceStructureSpace = { spaceId: space.spaceId, name: space.name.trim(), sortOrder }
        if (!original || functionalZone !== normalizeFunctionalZone(original.functionalZone)) next.functionalZone = functionalZone
        const legacyZone = space.spaceId ? zonesById.get(legacyZoneIds.get(space.spaceId) ?? '') : undefined
        const target = legacyZone?.spaces ?? ungroupedSpaces
        target.push(next)
      })
      return { floorId: floor.floorId, floorName: floor.floorName.trim(), sortOrder: floorIndex, zones, ungroupedSpaces }
    }),
  }
  if (structure.pendingFunctionalZones?.length) payload.newFunctionalZoneNames = structure.pendingFunctionalZones
  if (options.revision !== undefined) payload.revision = options.revision
  if (options.original) {
    const originalFloors = options.original.floors?.map(floor => ({
      floorId: floor.floorId,
      spaces: flattenFloorSpaces(floor).map(space => ({ spaceId: space.spaceId })),
    }))
    const before = collectStructureIds({ floors: originalFloors })
    const after = collectStructureIds({ floors: structure.floors.map(floor => ({ floorId: floor.floorId, spaces: floor.spaces })) })
    payload.deletedFloorIds = removedIds(before.floorIds, after.floorIds)
    payload.deletedZoneIds = []
    payload.deletedSpaceIds = removedIds(before.spaceIds, after.spaceIds)
  }
  return payload
}

export interface SidebarSpaceItem {
  id: string
  spaceId: string | null
  name: string
  color: string
  strokeColor: string
  bound: boolean
  pendingManual: boolean
}

export type CanvasZoneColorRef = Pick<ZoneObject, 'id' | 'zoneType' | 'displayCategory' | 'displayCategoryColor' | 'structureSpaceId'>

export interface SpaceStructureColorIndex {
  bySpaceId: Map<string, SpaceColorPair>
  byCanvasZoneId: Map<string, SpaceColorPair>
}

export function spaceStructureColors(
  floor: SpaceStructureFloor | null | undefined,
  canvasZones: CanvasZoneColorRef[] = [],
): SpaceStructureColorIndex {
  const bySpaceId = new Map<string, SpaceColorPair>()
  const byCanvasZoneId = new Map<string, SpaceColorPair>()
  if (!floor) return { bySpaceId, byCanvasZoneId }
  const canvasZoneById = new Map(canvasZones.map(zone => [zone.id, zone]))
  const canvasZoneBySpaceId = new Map<string, CanvasZoneColorRef>()
  for (const canvasZone of canvasZones) {
    if (canvasZone.structureSpaceId) canvasZoneBySpaceId.set(canvasZone.structureSpaceId, canvasZone)
  }
  const bind = (space: SpaceStructureSpace, colors: SpaceColorPair) => {
    if (space.spaceId) bySpaceId.set(space.spaceId, colors)
    const canvasZoneId = space.canvasZoneId || (space.spaceId ? canvasZoneBySpaceId.get(space.spaceId)?.id : undefined)
    if (canvasZoneId && canvasZoneById.has(canvasZoneId)) byCanvasZoneId.set(canvasZoneId, colors)
  }
  const spaceObjects = [...(floor.zones ?? []).flatMap(zone => zone.spaces ?? []), ...(floor.ungroupedSpaces ?? [])]
  for (const space of spaceObjects) {
    const canvasZone = (space.canvasZoneId ? canvasZoneById.get(space.canvasZoneId) : undefined)
      || (space.spaceId ? canvasZoneBySpaceId.get(space.spaceId) : undefined)
    const category = normalizeFunctionalZone(space.functionalZone || canvasZone?.displayCategory)
    const colors = canvasZone ? zoneSpaceColor(canvasZone) : spaceCategoryColor(category)
    bind(space, colors)
  }
  return { bySpaceId, byCanvasZoneId }
}

export function sidebarSpacesForFloor(
  floor: SpaceStructureFloor | null | undefined,
  canvasZones: CanvasZoneColorRef[] = [],
): SidebarSpaceItem[] {
  if (!floor) return []
  const colors = spaceStructureColors(floor, canvasZones).bySpaceId
  const fallback: SpaceColorPair = spaceCategoryColor(DEFAULT_FUNCTIONAL_ZONE)
  const items: SidebarSpaceItem[] = []
  const ordered = flattenFloorSpaces(floor)
    .map((space, index) => ({ space, index }))
    .sort((left, right) => {
      const leftOrder = left.space.sortOrder
      const rightOrder = right.space.sortOrder
      if (leftOrder == null && rightOrder == null) return left.index - right.index
      if (leftOrder == null) return 1
      if (rightOrder == null) return -1
      return leftOrder - rightOrder || left.index - right.index
    })
  for (const { space } of ordered) {
    const pair = (space.spaceId ? colors.get(space.spaceId) : undefined) || fallback
    items.push(sidebarItem(space, pair.fill, pair.stroke))
  }
  return items
}

export function moveSpaceId(
  order: readonly string[],
  movingSpaceId: string,
  targetSpaceId: string,
  placement: 'before' | 'after',
): string[] {
  const next = [...order]
  if (movingSpaceId === targetSpaceId) return next
  const fromIndex = next.indexOf(movingSpaceId)
  const targetIndex = next.indexOf(targetSpaceId)
  if (fromIndex < 0 || targetIndex < 0) return next
  next.splice(fromIndex, 1)
  const nextTargetIndex = next.indexOf(targetSpaceId)
  next.splice(nextTargetIndex + (placement === 'after' ? 1 : 0), 0, movingSpaceId)
  return next
}

export function withFloorSpaceOrder(
  structure: SpaceStructure,
  floorId: string,
  spaceIds: readonly string[],
): SpaceStructure {
  const positions = new Map(spaceIds.map((spaceId, index) => [spaceId, index]))
  const remap = (space: SpaceStructureSpace): SpaceStructureSpace => {
    const position = space.spaceId ? positions.get(space.spaceId) : undefined
    return position === undefined ? space : { ...space, sortOrder: position }
  }
  return {
    ...structure,
    floors: structure.floors.map(floor => floor.floorId !== floorId ? floor : {
      ...floor,
      zones: floor.zones.map(zone => ({ ...zone, spaces: zone.spaces.map(remap) })),
      ungroupedSpaces: floor.ungroupedSpaces.map(remap),
    }),
  }
}

export function orderZonesByStructureFloor<T extends { id: string }>(
  zones: readonly T[],
  floor: SpaceStructureFloor | null | undefined,
): T[] {
  if (!floor) return [...zones]
  const ranks = new Map<string, number>()
  for (const item of sidebarSpacesForFloor(floor)) {
    if (item.bound && !ranks.has(item.id)) ranks.set(item.id, ranks.size)
  }
  return zones
    .map((zone, index) => ({ zone, index, rank: ranks.get(zone.id) ?? Number.MAX_SAFE_INTEGER }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(entry => entry.zone)
}

function sidebarItem(space: SpaceStructureSpace, color: string, strokeColor: string): SidebarSpaceItem {
  const canvasZoneId = space.canvasZoneId || null
  return {
    id: canvasZoneId || `planned:${space.spaceId}`,
    spaceId: space.spaceId ?? null,
    name: space.name,
    color,
    strokeColor,
    bound: Boolean(canvasZoneId),
    pendingManual: !canvasZoneId,
  }
}

export function countStructureSpaces(structure: SpaceStructure | null | undefined) {
  let total = 0
  for (const floor of structure?.floors ?? []) total += flattenFloorSpaces(floor).length
  return total
}
