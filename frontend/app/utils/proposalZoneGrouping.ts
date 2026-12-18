import { orderProposalGroupsByContent, type ProposalPriorityGroup } from './proposalGroupNavigation.ts'

export const PROPOSAL_UNZONED_GROUP_ID = 'unzoned'
export const PROPOSAL_UNZONED_GROUP_NAME = '未分区'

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

export function orderProposalZoneGroupsByContent<T extends ProposalPriorityGroup>(
  groups: ReadonlyArray<T>,
  unzonedGroupId = PROPOSAL_UNZONED_GROUP_ID,
): T[] {
  const ordered = orderProposalGroupsByContent([...groups])
  const unzoned = ordered.filter(group => group.id === unzonedGroupId)
  return [...ordered.filter(group => group.id !== unzonedGroupId), ...unzoned]
}
