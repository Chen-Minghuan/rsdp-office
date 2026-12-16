import type { SpaceStructure, SpaceStructureDraft, SpaceStructureFloor, SpaceStructureSpace, WorkspaceFloor } from '~/types/workspace'
import type { ZoneObject } from '~/types/office'
import { spaceCategoryColor, type SpaceColorPair } from './spatial/spaceColors.ts'

export const SPACE_STRUCTURE_PALETTE = [
  '#FACC15', '#22C55E', '#3B82F6', '#EC4899', '#F97316', '#8B5CF6',
  '#14B8A6', '#EF4444', '#6366F1', '#84CC16', '#06B6D4', '#D946EF',
]
export const NEUTRAL_SPACE_COLOR = '#C4C4C4'

export interface DraftSpace {
  key: string
  spaceId: string | null
  name: string
  canvasZoneId?: string | null
}

export interface DraftZone {
  key: string
  zoneId: string | null
  name: string
  color: string
  spaces: DraftSpace[]
}

export interface DraftFloor {
  key: string
  floorId: string | null
  floorName: string
  zones: DraftZone[]
  ungroupedSpaces: DraftSpace[]
}

export interface DraftStructure {
  floors: DraftFloor[]
}

let keySequence = 0

export function nextDraftKey(prefix: string) {
  keySequence += 1
  return `${prefix}-${keySequence}`
}

function normalizeName(value: string | null | undefined) {
  return (value || '').trim().toLowerCase()
}

export function nextZoneColor(floorZones: Array<{ color: string }>) {
  const used = new Set(floorZones.map(zone => zone.color.toUpperCase()))
  const paletteColor = SPACE_STRUCTURE_PALETTE.find(color => !used.has(color))
  if (paletteColor) return paletteColor
  const index = floorZones.length
  for (let attempt = 0; attempt < 1000; attempt++) {
    const hue = ((index * 137.508 + attempt * 47) % 360) / 360
    const saturation = Math.min(0.62 + (attempt % 2) * 0.08, 1)
    const value = Math.min(0.78 + (attempt % 3) * 0.07, 1)
    const color = hsvToHex(hue, saturation, value)
    if (!used.has(color)) return color
  }
  throw new Error('无法分配唯一的功能分区颜色')
}

function hsvToHex(hue: number, saturation: number, value: number) {
  const sector = Math.floor(hue * 6)
  const fraction = hue * 6 - sector
  const p = value * (1 - saturation)
  const q = value * (1 - fraction * saturation)
  const t = value * (1 - (1 - fraction) * saturation)
  const [red, green, blue] = [
    [value, t, p], [q, value, p], [p, value, t],
    [p, q, value], [t, p, value], [value, p, q],
  ][sector % 6]!
  const channel = (input: number) => Math.round(input * 255).toString(16).padStart(2, '0')
  return `#${channel(red)}${channel(green)}${channel(blue)}`.toUpperCase()
}

export function toDraftStructure(structure: SpaceStructure | null | undefined, fallbackFloors: WorkspaceFloor[] = []): DraftStructure {
  if (structure && Array.isArray(structure.floors) && structure.floors.length) {
    return {
      floors: structure.floors.map(floor => ({
        key: nextDraftKey('floor'),
        floorId: floor.floorId ?? null,
        floorName: floor.floorName || '',
        zones: (floor.zones ?? []).map(zone => ({
          key: nextDraftKey('zone'),
          zoneId: zone.zoneId ?? null,
          name: zone.name || '',
          color: zone.color || SPACE_STRUCTURE_PALETTE[0]!,
          spaces: (zone.spaces ?? []).map(space => ({
            key: nextDraftKey('space'),
            spaceId: space.spaceId ?? null,
            name: space.name || '',
            canvasZoneId: space.canvasZoneId ?? null,
          })),
        })),
        ungroupedSpaces: (floor.ungroupedSpaces ?? []).map(space => ({
          key: nextDraftKey('space'),
          spaceId: space.spaceId ?? null,
          name: space.name || '',
          canvasZoneId: space.canvasZoneId ?? null,
        })),
      })),
    }
  }
  return {
    floors: fallbackFloors.map(floor => ({
      key: nextDraftKey('floor'),
      floorId: floor.floorId,
      floorName: floor.floorName,
      zones: [],
      ungroupedSpaces: [],
    })),
  }
}

export function mergeParsedDraft(current: DraftStructure, parsed: SpaceStructureDraft | null | undefined): DraftStructure {
  const floors: DraftFloor[] = current.floors.map(floor => ({
    ...floor,
    zones: floor.zones.map(zone => ({ ...zone, spaces: zone.spaces.map(space => ({ ...space })) })),
    ungroupedSpaces: floor.ungroupedSpaces.map(space => ({ ...space })),
  }))
  for (const parsedFloor of parsed?.floors ?? []) {
    const floorName = (parsedFloor.floorName || '').trim()
    if (!floorName) continue
    let floor = floors.find(item => normalizeName(item.floorName) === normalizeName(floorName))
    if (!floor) {
      floor = { key: nextDraftKey('floor'), floorId: null, floorName, zones: [], ungroupedSpaces: [] }
      floors.push(floor)
    }
    const existingNames = new Set<string>()
    for (const zone of floor.zones) {
      for (const space of zone.spaces) existingNames.add(normalizeName(space.name))
    }
    for (const space of floor.ungroupedSpaces) existingNames.add(normalizeName(space.name))

    for (const parsedZone of parsedFloor.zones ?? []) {
      const zoneName = (parsedZone.name || '').trim()
      const parsedNames = (parsedZone.spaces ?? []).map(name => (name || '').trim()).filter(Boolean)
      if (!zoneName && !parsedNames.length) continue
      const newNames: string[] = []
      for (const name of parsedNames) {
        const key = normalizeName(name)
        if (existingNames.has(key)) continue
        existingNames.add(key)
        newNames.push(name)
      }
      if (!newNames.length) continue
      let zone = floor.zones.find(item => normalizeName(item.name) === normalizeName(zoneName))
      if (!zone) {
        zone = {
          key: nextDraftKey('zone'),
          zoneId: null,
          name: zoneName || '未命名功能分区',
          color: parsedZone.color || nextZoneColor(floor.zones),
          spaces: [],
        }
        floor.zones.push(zone)
      }
      for (const name of newNames) {
        zone.spaces.push({ key: nextDraftKey('space'), spaceId: null, name, canvasZoneId: null })
      }
    }

    const ungroupedNames: string[] = []
    for (const raw of parsedFloor.ungroupedSpaces ?? []) {
      const name = (raw || '').trim()
      if (!name) continue
      const key = normalizeName(name)
      if (existingNames.has(key)) continue
      existingNames.add(key)
      ungroupedNames.push(name)
    }
    for (const name of ungroupedNames) {
      floor.ungroupedSpaces.push({ key: nextDraftKey('space'), spaceId: null, name, canvasZoneId: null })
    }
  }
  return { floors }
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

    const zoneNames = new Set<string>()
    const spaceNames = new Set<string>()
    for (const zone of floor.zones) {
      const zoneName = zone.name.trim()
      if (!zoneName) return '功能分区名称不能为空'
      if (zoneName.length > 200) return '功能分区名称不能超过 200 个字符'
      const zoneKey = normalizeName(zoneName)
      if (zoneNames.has(zoneKey)) return '功能分区名称不能重复'
      zoneNames.add(zoneKey)
      for (const space of zone.spaces) {
        const error = checkSpaceName(space.name, spaceNames)
        if (error) return error
      }
    }
    for (const space of floor.ungroupedSpaces) {
      const error = checkSpaceName(space.name, spaceNames)
      if (error) return error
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

interface StructureIdCarrier {
  floors: Array<{
    floorId: string | null
    zones: Array<{ zoneId: string | null, spaces: Array<{ spaceId: string | null }> }>
    ungroupedSpaces: Array<{ spaceId: string | null }>
  }>
}

function collectStructureIds(structure: StructureIdCarrier) {
  const floorIds = new Set<string>()
  const zoneIds = new Set<string>()
  const spaceIds = new Set<string>()
  for (const floor of structure.floors ?? []) {
    if (floor.floorId) floorIds.add(floor.floorId)
    for (const zone of floor.zones ?? []) {
      if (zone.zoneId) zoneIds.add(zone.zoneId)
      for (const space of zone.spaces ?? []) if (space.spaceId) spaceIds.add(space.spaceId)
    }
    for (const space of floor.ungroupedSpaces ?? []) if (space.spaceId) spaceIds.add(space.spaceId)
  }
  return { floorIds, zoneIds, spaceIds }
}

function removedIds(before: Set<string>, after: Set<string>) {
  return [...before].filter(id => !after.has(id))
}

export function toSpaceStructurePayload(structure: DraftStructure, projectId?: string, options: SpaceStructureSaveOptions = {}): SpaceStructure {
  const payload: SpaceStructure = {
    projectId,
    floors: structure.floors.map((floor, floorIndex) => ({
      floorId: floor.floorId,
      floorName: floor.floorName.trim(),
      sortOrder: floorIndex,
      zones: floor.zones.map((zone, zoneIndex) => ({
        zoneId: zone.zoneId,
        name: zone.name.trim(),
        color: zone.color,
        sortOrder: zoneIndex,
        spaces: zone.spaces.map((space, spaceIndex) => ({
          spaceId: space.spaceId,
          name: space.name.trim(),
          sortOrder: spaceIndex,
        })),
      })),
      ungroupedSpaces: floor.ungroupedSpaces.map((space, spaceIndex) => ({
        spaceId: space.spaceId,
        name: space.name.trim(),
        sortOrder: spaceIndex,
      })),
    })),
  }
  if (options.revision !== undefined) payload.revision = options.revision
  if (options.original) {
    const before = collectStructureIds(options.original)
    const after = collectStructureIds(structure)
    payload.deletedFloorIds = removedIds(before.floorIds, after.floorIds)
    payload.deletedZoneIds = removedIds(before.zoneIds, after.zoneIds)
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

export type CanvasZoneColorRef = Pick<ZoneObject, 'id' | 'zoneType' | 'structureSpaceId'>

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
  const manualFloor = floor.spaceMode === 'DOCUMENT_MANUAL'
  const canvasZoneById = new Map(canvasZones.map(zone => [zone.id, zone]))
  const canvasZoneBySpaceId = new Map<string, CanvasZoneColorRef>()
  for (const canvasZone of canvasZones) {
    if (canvasZone.structureSpaceId) canvasZoneBySpaceId.set(canvasZone.structureSpaceId, canvasZone)
  }
  const neutral: SpaceColorPair = { fill: NEUTRAL_SPACE_COLOR, stroke: NEUTRAL_SPACE_COLOR }
  const bind = (space: SpaceStructureSpace, colors: SpaceColorPair) => {
    bySpaceId.set(space.spaceId, colors)
    const canvasZoneId = space.canvasZoneId || canvasZoneBySpaceId.get(space.spaceId)?.id
    if (canvasZoneId && canvasZoneById.has(canvasZoneId)) byCanvasZoneId.set(canvasZoneId, colors)
  }
  for (const zone of floor.zones ?? []) {
    const color = zone.color || NEUTRAL_SPACE_COLOR
    const colors: SpaceColorPair = { fill: color, stroke: color }
    for (const space of zone.spaces ?? []) bind(space, colors)
  }
  for (const space of floor.ungroupedSpaces ?? []) {
    const canvasZone = canvasZoneBySpaceId.get(space.spaceId)
      || (space.canvasZoneId ? canvasZoneById.get(space.canvasZoneId) : undefined)
    const colors = !manualFloor && canvasZone ? spaceCategoryColor(canvasZone.zoneType) : neutral
    bind(space, colors)
  }
  return { bySpaceId, byCanvasZoneId }
}

export function sidebarSpacesForFloor(
  floor: SpaceStructureFloor | null | undefined,
  canvasZones: CanvasZoneColorRef[] = [],
): SidebarSpaceItem[] {
  if (!floor) return []
  const manualFloor = floor.spaceMode === 'DOCUMENT_MANUAL'
  const colors = spaceStructureColors(floor, canvasZones).bySpaceId
  const fallback: SpaceColorPair = { fill: NEUTRAL_SPACE_COLOR, stroke: NEUTRAL_SPACE_COLOR }
  const items: SidebarSpaceItem[] = []
  for (const zone of floor.zones ?? []) {
    for (const space of zone.spaces ?? []) {
      const pair = colors.get(space.spaceId) || fallback
      items.push(sidebarItem(space, pair.fill, pair.stroke, manualFloor))
    }
  }
  for (const space of floor.ungroupedSpaces ?? []) {
    const pair = colors.get(space.spaceId) || fallback
    items.push(sidebarItem(space, pair.fill, pair.stroke, manualFloor))
  }
  return items
}

function sidebarItem(space: SpaceStructureSpace, color: string, strokeColor: string, manualFloor: boolean): SidebarSpaceItem {
  const canvasZoneId = space.canvasZoneId || null
  return {
    id: canvasZoneId || `planned:${space.spaceId}`,
    spaceId: space.spaceId ?? null,
    name: space.name,
    color,
    strokeColor,
    bound: Boolean(canvasZoneId),
    pendingManual: manualFloor && !canvasZoneId,
  }
}

export function countStructureSpaces(structure: SpaceStructure | null | undefined) {
  let total = 0
  for (const floor of structure?.floors ?? []) {
    for (const zone of floor.zones ?? []) total += (zone.spaces ?? []).length
    total += (floor.ungroupedSpaces ?? []).length
  }
  return total
}
