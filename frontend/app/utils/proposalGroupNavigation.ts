export type ProposalGroupLayout = 'sidebar' | 'tabs' | 'dropdown'

export interface ProposalGroupSelection {
  groupId: string
  spaceId: string
}

export interface ProposalFloorSelection {
  groupId: string
  spaceByGroup: Record<string, string>
}

export interface ProposalGroupLike {
  id: string
  spaces: Array<{ zoneId: string }>
}

export interface ProposalPrioritySpace {
  zoneId: string
  hasContent: boolean
}

export interface ProposalPriorityGroup {
  id: string
  spaces: ProposalPrioritySpace[]
}

export type ProposalSelectionByFloor = Record<string, ProposalFloorSelection>

export interface ProposalSpaceSearchEntry {
  floorId: string
  floorName: string
  floorOrder: number
  spaceOrder: number
  zoneId: string
  name: string
  groupName?: string
}

export function filterProposalSpaceSearch<T extends ProposalSpaceSearchEntry>(entries: readonly T[], query: string): T[] {
  const keyword = query.trim().toLocaleLowerCase()
  if (!keyword) return []
  return entries
    .filter(entry => entry.name.toLocaleLowerCase().includes(keyword))
    .sort((left, right) => left.floorOrder - right.floorOrder || left.spaceOrder - right.spaceOrder)
}

export function orderProposalGroupsByContent<T extends ProposalPriorityGroup>(groups: T[]): T[] {
  const ordered = groups.map(group => ({
    ...group,
    spaces: [
      ...group.spaces.filter(space => space.hasContent),
      ...group.spaces.filter(space => !space.hasContent),
    ],
  }) as T)
  return [
    ...ordered.filter(group => group.spaces.some(space => space.hasContent)),
    ...ordered.filter(group => !group.spaces.some(space => space.hasContent)),
  ]
}

export function firstProposalContentSelection(groups: ProposalPriorityGroup[]): ProposalGroupSelection | null {
  for (const group of groups) {
    const space = group.spaces.find(item => item.hasContent)
    if (space) return { groupId: group.id, spaceId: space.zoneId }
  }
  return null
}

export function resolveProposalEntrySelection(
  groups: ProposalPriorityGroup[],
  stored: ProposalFloorSelection | null | undefined,
): ProposalGroupSelection | null {
  const normalized = normalizeProposalSelection(groups, stored)
  if (normalized) {
    const group = groups.find(item => item.id === normalized.groupId)
    if (group?.spaces.find(space => space.zoneId === normalized.spaceId)?.hasContent) return normalized
  }
  return firstProposalContentSelection(groups) || normalized
}

export function normalizeProposalSelection(
  groups: ProposalGroupLike[],
  stored: ProposalFloorSelection | null | undefined,
): ProposalGroupSelection | null {
  const usable = groups.filter(group => group.spaces.length > 0)
  if (!usable.length) return null
  const group = stored ? usable.find(item => item.id === stored.groupId) : undefined
  if (!group) return { groupId: usable[0].id, spaceId: usable[0].spaces[0].zoneId }
  const remembered = stored?.spaceByGroup?.[group.id]
  const spaceId = remembered && group.spaces.some(item => item.zoneId === remembered)
    ? remembered
    : group.spaces[0].zoneId
  return { groupId: group.id, spaceId }
}

export function rememberProposalGroupSelection(
  selections: ProposalSelectionByFloor,
  floorId: string,
  groupId: string,
  fallbackSpaceId: string,
): ProposalSelectionByFloor {
  const spaceByGroup = { ...(selections[floorId]?.spaceByGroup || {}) }
  if (!spaceByGroup[groupId]) spaceByGroup[groupId] = fallbackSpaceId
  return { ...selections, [floorId]: { groupId, spaceByGroup } }
}

export function rememberProposalSpaceSelection(
  selections: ProposalSelectionByFloor,
  floorId: string,
  groupId: string,
  spaceId: string,
): ProposalSelectionByFloor {
  return {
    ...selections,
    [floorId]: {
      groupId,
      spaceByGroup: { ...(selections[floorId]?.spaceByGroup || {}), [groupId]: spaceId },
    },
  }
}

export function normalizeProposalGroupLayout(value: string | null | undefined): ProposalGroupLayout {
  return value === 'tabs' || value === 'dropdown' ? value : 'sidebar'
}
