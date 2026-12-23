export type FurnitureProductLockMap = Record<string, string[]>

const STORAGE_PREFIX = 'rsdp-office-furniture-product-locks'

export function furnitureProductLocksStorageKey(storageScope: string, workspaceId: string) {
  return `${STORAGE_PREFIX}:${storageScope || 'local'}:${workspaceId || 'default'}`
}

/** 归一化单个楼层的锁定家具 id：去重，可选过滤当前楼层不存在的家具。 */
export function normalizeProductLocks(raw: unknown, existingIds?: Iterable<string>): string[] {
  if (!Array.isArray(raw)) return []
  const allowed = existingIds ? new Set(existingIds) : null
  const seen = new Set<string>()
  const locks: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string' || !value || seen.has(value)) continue
    if (allowed && !allowed.has(value)) continue
    seen.add(value)
    locks.push(value)
  }
  return locks
}

export function normalizeProductLockMap(raw: unknown): FurnitureProductLockMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const source = 'zones' in raw && raw.zones && typeof raw.zones === 'object' && !Array.isArray(raw.zones)
    ? (raw as { zones: unknown }).zones as Record<string, unknown>
    : raw as Record<string, unknown>
  const result: FurnitureProductLockMap = {}
  for (const [zoneId, value] of Object.entries(source)) {
    const locks = normalizeProductLocks(value)
    if (locks.length) result[zoneId] = locks
  }
  return result
}

export function readFurnitureProductLocks(storageScope: string, workspaceId: string): FurnitureProductLockMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(furnitureProductLocksStorageKey(storageScope, workspaceId))
    if (!raw) return {}
    return normalizeProductLockMap(JSON.parse(raw))
  } catch {
    return {}
  }
}

export function writeFurnitureProductLocks(storageScope: string, workspaceId: string, zones: FurnitureProductLockMap) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      furnitureProductLocksStorageKey(storageScope, workspaceId),
      JSON.stringify({ version: 1, zones: normalizeProductLockMap(zones) }),
    )
  } catch {}
}

export function isProductLocked(locks: string[], id: string) {
  return locks.includes(id)
}

export function anyProductLocked(locks: string[], ids: string[]) {
  return ids.some(id => locks.includes(id))
}

export function allProductLocked(locks: string[], ids: string[]) {
  return ids.length > 0 && ids.every(id => locks.includes(id))
}

/** 将当前选中集（单件/多选/组合）全部加入锁定，已锁定项保持幂等。 */
export function lockProductIds(locks: string[], ids: string[]): string[] {
  const next = [...locks]
  const seen = new Set(next)
  for (const id of ids) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    next.push(id)
  }
  return next
}

export function unlockProductIds(locks: string[], ids: string[]): string[] {
  const removed = new Set(ids)
  return locks.filter(id => !removed.has(id))
}
