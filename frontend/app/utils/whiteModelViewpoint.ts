export type WhiteModelPhotoView = 'overview' | 'eye'

export type WhiteModelViewpoint = {
  /** Three.js 场景坐标，仅用于恢复观察位置，不参与设计几何。 */
  position: [number, number, number]
  target: [number, number, number]
  zoom: number
  photoView: WhiteModelPhotoView
}

type WhiteModelViewpointMap = Record<string, WhiteModelViewpoint>

const STORAGE_PREFIX = 'rsdp-office-white-model-viewpoints'
const STORAGE_VERSION = 1
const MIN_CAMERA_DISTANCE = 1

export function whiteModelViewpointStorageKey(storageScope: string, workspaceId: string) {
  return `${STORAGE_PREFIX}:${storageScope || 'local'}:${workspaceId || 'default'}`
}

function normalizeVector(raw: unknown): [number, number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null
  const values = raw.map(Number)
  if (values.some(value => !Number.isFinite(value))) return null
  return values as [number, number, number]
}

export function normalizeWhiteModelViewpoint(raw: unknown): WhiteModelViewpoint | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const source = raw as Record<string, unknown>
  const position = normalizeVector(source.position)
  const target = normalizeVector(source.target)
  if (!position || !target) return null
  const dx = position[0] - target[0]
  const dy = position[1] - target[1]
  const dz = position[2] - target[2]
  if (Math.hypot(dx, dy, dz) < MIN_CAMERA_DISTANCE) return null
  const zoom = typeof source.zoom === 'number' && Number.isFinite(source.zoom) && source.zoom > 0 && source.zoom <= 1000
    ? source.zoom
    : 1
  return {
    position,
    target,
    zoom,
    photoView: source.photoView === 'eye' ? 'eye' : 'overview',
  }
}

function normalizeViewpointMap(raw: unknown): WhiteModelViewpointMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const source = 'zones' in raw && raw.zones && typeof raw.zones === 'object' && !Array.isArray(raw.zones)
    ? (raw as { zones: unknown }).zones as Record<string, unknown>
    : raw as Record<string, unknown>
  const result: WhiteModelViewpointMap = {}
  for (const [zoneId, value] of Object.entries(source)) {
    if (!zoneId) continue
    const viewpoint = normalizeWhiteModelViewpoint(value)
    if (viewpoint) result[zoneId] = viewpoint
  }
  return result
}

function readMap(storageScope: string, workspaceId: string): WhiteModelViewpointMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(whiteModelViewpointStorageKey(storageScope, workspaceId))
    if (!raw) return {}
    return normalizeViewpointMap(JSON.parse(raw))
  } catch {
    return {}
  }
}

function writeMap(storageScope: string, workspaceId: string, zones: WhiteModelViewpointMap) {
  if (typeof window === 'undefined') return false
  try {
    const key = whiteModelViewpointStorageKey(storageScope, workspaceId)
    if (Object.keys(zones).length) {
      window.localStorage.setItem(key, JSON.stringify({ version: STORAGE_VERSION, zones }))
    } else {
      window.localStorage.removeItem(key)
    }
    return true
  } catch {
    return false
  }
}

export function readWhiteModelViewpoint(storageScope: string, workspaceId: string, zoneId: string) {
  if (!zoneId) return null
  return readMap(storageScope, workspaceId)[zoneId] || null
}

export function writeWhiteModelViewpoint(storageScope: string, workspaceId: string, zoneId: string, raw: unknown) {
  if (!zoneId) return false
  const viewpoint = normalizeWhiteModelViewpoint(raw)
  if (!viewpoint) return false
  const zones = readMap(storageScope, workspaceId)
  zones[zoneId] = viewpoint
  return writeMap(storageScope, workspaceId, zones)
}

export function clearWhiteModelViewpoint(storageScope: string, workspaceId: string, zoneId: string) {
  if (!zoneId) return false
  const zones = readMap(storageScope, workspaceId)
  if (!(zoneId in zones)) return true
  delete zones[zoneId]
  return writeMap(storageScope, workspaceId, zones)
}
