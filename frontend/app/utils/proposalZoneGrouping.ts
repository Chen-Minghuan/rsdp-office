import { orderProposalGroupsByContent, type ProposalPriorityGroup } from './proposalGroupNavigation.ts'
import { DEFAULT_FUNCTIONAL_ZONE, displayCategoryLabel, functionalZoneOrder } from './spatial/spaceCategories.ts'

export const PROPOSAL_UNZONED_GROUP_ID = 'unzoned'
export const PROPOSAL_UNZONED_GROUP_NAME = '未分区'
export const PROPOSAL_FUNCTIONAL_GROUP_PREFIX = 'functional:'

export interface ProposalZoneStructureSpace {
  spaceId?: string | null
  name?: string
  canvasZoneId?: string | null
}

export interface ProposalZoneStructureZone {
  zoneId?: string | null
  name?: string
  spaces?: ReadonlyArray<ProposalZoneStructureSpace>
}

export interface ProposalZoneStructureFloor {
  floorId?: string | null
  zones?: ReadonlyArray<ProposalZoneStructureZone>
  ungroupedSpaces?: ReadonlyArray<ProposalZoneStructureSpace>
}

export interface ProposalCanvasZoneRef {
  id: string
  structureSpaceId?: string | null
}

export interface ProposalZoneGroupInfo {
  id: string
  name: string
  canvasZoneIds: string[]
}

export interface ProposalZoneGrouping {
  groups: ProposalZoneGroupInfo[]
  groupIdByCanvasZoneId: Map<string, string>
  unzonedCanvasZoneIds: string[]
}

export function buildProposalZoneGrouping(
  floorStructure: ProposalZoneStructureFloor | null | undefined,
  canvasZones: ReadonlyArray<ProposalCanvasZoneRef>,
): ProposalZoneGrouping {
  const zones = [...(floorStructure?.zones ?? [])]
  const zoneIdByZone = new Map<ProposalZoneStructureZone, string>()
  const zoneByCanvasZoneId = new Map<string, ProposalZoneStructureZone>()
  const zoneBySpaceId = new Map<string, ProposalZoneStructureZone>()

  zones.forEach((zone, index) => {
    zoneIdByZone.set(zone, `zone:${zone.zoneId ?? `index-${index}`}`)
    for (const space of zone.spaces ?? []) {
      if (space.canvasZoneId) zoneByCanvasZoneId.set(space.canvasZoneId, zone)
      if (space.spaceId) zoneBySpaceId.set(space.spaceId, zone)
    }
  })

  const canvasZoneIdsByZone = new Map<ProposalZoneStructureZone, string[]>()
  const groupIdByCanvasZoneId = new Map<string, string>()
  const unzonedCanvasZoneIds: string[] = []
  for (const canvasZone of canvasZones) {
    const zone = zoneByCanvasZoneId.get(canvasZone.id)
      || (canvasZone.structureSpaceId ? zoneBySpaceId.get(canvasZone.structureSpaceId) : undefined)
    if (!zone) {
      unzonedCanvasZoneIds.push(canvasZone.id)
      continue
    }
    groupIdByCanvasZoneId.set(canvasZone.id, zoneIdByZone.get(zone)!)
    const ids = canvasZoneIdsByZone.get(zone) || []
    if (!ids.includes(canvasZone.id)) ids.push(canvasZone.id)
    canvasZoneIdsByZone.set(zone, ids)
  }

  const groups: ProposalZoneGroupInfo[] = []
  for (const zone of zones) {
    const canvasZoneIds = canvasZoneIdsByZone.get(zone)
    if (!canvasZoneIds?.length) continue
    groups.push({
      id: zoneIdByZone.get(zone)!,
      name: (zone.name || '').trim() || '未命名功能分区',
      canvasZoneIds,
    })
  }
  return { groups, groupIdByCanvasZoneId, unzonedCanvasZoneIds }
}

export interface ProposalFunctionalZoneRef {
  id: string
  displayCategory?: string | null
}

function functionalZoneForGrouping(zone: ProposalFunctionalZoneRef): string {
  const raw = (zone.displayCategory || '').trim()
  return raw || DEFAULT_FUNCTIONAL_ZONE
}

/** 全案清单按空间自身功能分区分组：内置四类在前、自定义居中、其他区最后，空分组不显示。 */
export function buildFunctionalZoneGrouping(canvasZones: ReadonlyArray<ProposalFunctionalZoneRef>, options: { customFirst?: boolean } = {}): ProposalZoneGrouping {
  const order: string[] = []
  const byCategory = new Map<string, string[]>()
  for (const zone of canvasZones) {
    const category = functionalZoneForGrouping(zone)
    if (!byCategory.has(category)) {
      order.push(category)
      byCategory.set(category, [])
    }
    byCategory.get(category)!.push(zone.id)
  }
  order.sort((left, right) => functionalZoneOrder(left, options) - functionalZoneOrder(right, options)
    || displayCategoryLabel(left).localeCompare(displayCategoryLabel(right), 'zh-CN'))
  const groups: ProposalZoneGroupInfo[] = []
  const groupIdByCanvasZoneId = new Map<string, string>()
  for (const category of order) {
    const canvasZoneIds = byCategory.get(category) || []
    if (!canvasZoneIds.length) continue
    const id = PROPOSAL_FUNCTIONAL_GROUP_PREFIX + category
    groups.push({ id, name: displayCategoryLabel(category), canvasZoneIds })
    for (const zoneId of canvasZoneIds) groupIdByCanvasZoneId.set(zoneId, id)
  }
  return { groups, groupIdByCanvasZoneId, unzonedCanvasZoneIds: [] }
}

export function orderProposalZoneGroupsByContent<T extends ProposalPriorityGroup>(
  groups: ReadonlyArray<T>,
  unzonedGroupId = PROPOSAL_UNZONED_GROUP_ID,
): T[] {
  const ordered = orderProposalGroupsByContent([...groups])
  const unzoned = ordered.filter(group => group.id === unzonedGroupId)
  return [...ordered.filter(group => group.id !== unzonedGroupId), ...unzoned]
}
