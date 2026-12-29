export type FurnitureProductGroup = string[]
export type FurnitureProductGroupMap = Record<string, FurnitureProductGroup[]>

export function furniturePlanKey(zoneId: string, slot?: 'A' | 'B' | 'C') {
  return slot === 'B' || slot === 'C' ? `${zoneId}::plan-${slot}` : zoneId
}

const STORAGE_PREFIX = 'rsdp-office-furniture-product-groups'

export function furnitureProductGroupsStorageKey(storageScope: string, workspaceId: string) {
  return `${STORAGE_PREFIX}:${storageScope || 'local'}:${workspaceId || 'default'}`
}

/** 归一化单个楼层的组合：去重、丢弃少于 2 件或不在当前家具集合中的项，并保证一件家具只属于一个组合。 */
export function normalizeProductGroups(raw: unknown, existingIds?: Iterable<string>): FurnitureProductGroup[] {
  if (!Array.isArray(raw)) return []
  const allowed = existingIds ? new Set(existingIds) : null
  const assigned = new Set<string>()
  const groups: FurnitureProductGroup[] = []
  for (const entry of raw) {
    if (!Array.isArray(entry)) continue
    const local = new Set<string>()
    const group: string[] = []
    for (const value of entry) {
      if (typeof value !== 'string' || !value || local.has(value) || assigned.has(value)) continue
      if (allowed && !allowed.has(value)) continue
      local.add(value)
      group.push(value)
    }
    if (group.length < 2) continue
    for (const id of group) assigned.add(id)
    groups.push(group)
  }
  return groups
}

export function normalizeProductGroupMap(raw: unknown): FurnitureProductGroupMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const source = 'zones' in raw && raw.zones && typeof raw.zones === 'object' && !Array.isArray(raw.zones)
    ? (raw as { zones: unknown }).zones as Record<string, unknown>
    : raw as Record<string, unknown>
  const result: FurnitureProductGroupMap = {}
  for (const [zoneId, value] of Object.entries(source)) {
    const groups = normalizeProductGroups(value)
    if (groups.length) result[zoneId] = groups
  }
  return result
}

export function readFurnitureProductGroups(storageScope: string, workspaceId: string): FurnitureProductGroupMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(furnitureProductGroupsStorageKey(storageScope, workspaceId))
    if (!raw) return {}
    return normalizeProductGroupMap(JSON.parse(raw))
  } catch {
    return {}
  }
}

export function writeFurnitureProductGroups(storageScope: string, workspaceId: string, zones: FurnitureProductGroupMap) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      furnitureProductGroupsStorageKey(storageScope, workspaceId),
      JSON.stringify({ version: 1, zones: normalizeProductGroupMap(zones) }),
    )
  } catch {}
}

export function productGroupIdsFor(groups: FurnitureProductGroup[], id: string): FurnitureProductGroup {
  return groups.find(group => group.includes(id)) || []
}

/** 把选中集扩展到所有被触及组合的全部成员。 */
export function expandProductGroupSelection(groups: FurnitureProductGroup[], ids: string[]): string[] {
  const selected = new Set(ids)
  for (const group of groups) {
    if (!group.some(id => selected.has(id))) continue
    for (const id of group) selected.add(id)
  }
  return Array.from(selected)
}

/** 仅当选中集恰好等于某个已保存组合时返回该组合。 */
export function productGroupForSelection(groups: FurnitureProductGroup[], ids: string[]): FurnitureProductGroup | null {
  const selected = [...new Set(ids)]
  if (selected.length < 2) return null
  const set = new Set(selected)
  for (const group of groups) {
    if (group.length === selected.length && group.every(id => set.has(id))) return group
  }
  return null
}

/**
 * 把选中集组合成一个模块：单件不生效；本次选中成员会先从旧组合中移出，
 * 旧组合剩余不足 2 件则解散，再把本次选中集作为新组合追加，保证一件家具只属于一个组合。
 */
export function combineProductGroups(groups: FurnitureProductGroup[], ids: string[]): FurnitureProductGroup[] {
  const selected = [...new Set(ids)]
  if (selected.length < 2) return normalizeProductGroups(groups)
  const selectedSet = new Set(selected)
  const remaining: FurnitureProductGroup[] = []
  for (const group of groups) {
    const rest = group.filter(id => !selectedSet.has(id))
    if (rest.length >= 2) remaining.push(rest)
  }
  remaining.push(selected)
  return normalizeProductGroups(remaining)
}

/** 解除与当前选中集相交的组合，释放组合中的全部产品。 */
export function ungroupProductGroups(groups: FurnitureProductGroup[], ids: string[]): FurnitureProductGroup[] {
  const selected = new Set(ids)
  if (!selected.size) return normalizeProductGroups(groups)
  return normalizeProductGroups(groups.filter(group => !group.some(id => selected.has(id))))
}
