export type WhiteModelCameraView = {
  position: [number, number, number]
  target: [number, number, number]
}

const STORAGE_PREFIX = 'rsdp-office-white-model-view'
const STORAGE_VERSION = 1

export function whiteModelViewStorageKey(storageScope: string, floorId: string, zoneId: string) {
  return `${STORAGE_PREFIX}:${storageScope || 'local'}:${floorId || 'default'}:${zoneId || 'default'}`
}

function validTriple(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3
    && value.every(item => typeof item === 'number' && Number.isFinite(item))
}

/** 校验持久化视角：仅接受当前版本、有限三轴坐标，且相机位置与观察目标不能重合。 */
export function normalizeWhiteModelView(raw: unknown): WhiteModelCameraView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (record.version !== STORAGE_VERSION) return null
  if (!validTriple(record.position) || !validTriple(record.target)) return null
  const position: [number, number, number] = [record.position[0], record.position[1], record.position[2]]
  const target: [number, number, number] = [record.target[0], record.target[1], record.target[2]]
  const distanceSq = position.reduce((sum, value, index) => sum + (value - target[index]!) ** 2, 0)
  if (!(distanceSq > 1e-6)) return null
  return { position, target }
}

export function readWhiteModelCameraView(storageScope: string, floorId: string, zoneId: string): WhiteModelCameraView | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(whiteModelViewStorageKey(storageScope, floorId, zoneId))
    if (!raw) return null
    return normalizeWhiteModelView(JSON.parse(raw))
  } catch {
    return null
  }
}

export function writeWhiteModelCameraView(storageScope: string, floorId: string, zoneId: string, view: WhiteModelCameraView): boolean {
  if (typeof window === 'undefined') return false
  const normalized = normalizeWhiteModelView({ version: STORAGE_VERSION, ...view })
  if (!normalized) return false
  try {
    window.localStorage.setItem(
      whiteModelViewStorageKey(storageScope, floorId, zoneId),
      JSON.stringify({ version: STORAGE_VERSION, ...normalized }),
    )
    return true
  } catch {
    return false
  }
}

export function clearWhiteModelCameraView(storageScope: string, floorId: string, zoneId: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.removeItem(whiteModelViewStorageKey(storageScope, floorId, zoneId))
    return true
  } catch {
    return false
  }
}
