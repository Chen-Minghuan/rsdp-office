export type BatchRenameKind = 'prefix' | 'suffix'
export const MAX_SPACE_NAME_LENGTH = 200

export interface ZoneRenameItem {
  zoneId: string
  name: string
}

export interface RenameTarget {
  id: string
  kind: string
  name?: string
  locked?: boolean
}

/** 只对已勾选空间生成前缀/后缀名称；前后空格不参与组成，空输入不产生重命名项。 */
export function composeBatchRenameItems(
  zones: Array<{ id: string; name: string }>,
  checkedIds: Iterable<string>,
  kind: BatchRenameKind,
  value: string,
): ZoneRenameItem[] {
  const affix = value.trim()
  if (!affix) return []
  const checked = new Set(checkedIds)
  return zones
    .filter(zone => checked.has(zone.id))
    .map(zone => ({
      zoneId: zone.id,
      name: kind === 'prefix' ? `${affix}-${zone.name}` : `${zone.name}-${affix}`,
    }))
}

/** 规划批量改名：忽略空名、非空间对象和未变化项，锁定空间跳过并计数以便提示。 */
export function planZoneRenames(objects: RenameTarget[], items: ZoneRenameItem[]) {
  const updates = new Map<string, string>()
  const lockedIds = new Set<string>()
  for (const item of items) {
    const name = item.name?.trim()
    if (!name) continue
    const target = objects.find(object => object.id === item.zoneId)
    if (target?.kind !== 'zone') continue
    if (target.name === name) continue
    if (target.locked) { lockedIds.add(target.id); continue }
    updates.set(item.zoneId, name)
  }
  const tooLong = [...updates.values()].some(name => Array.from(name).length > MAX_SPACE_NAME_LENGTH)
  return { updates, skippedLocked: lockedIds.size, problem: tooLong ? `完整空间名称不能超过 ${MAX_SPACE_NAME_LENGTH} 个字符，请缩短前缀或后缀` : null }
}
