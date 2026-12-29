export interface CameraViewSnapshot {
  /** three.js 相机位置（场景毫米单位） */
  position: [number, number, number]
  /** OrbitControls 观察目标点 */
  target: [number, number, number]
}

/** 与相机 far 平面同量级的坐标保护，避免损坏缓存把相机带到无穷远或 NaN。 */
const MAX_COORDINATE_MM = 10_000_000
/** 相机与目标点距离过小会使 OrbitControls 无法计算朝向。 */
const MIN_VIEW_DISTANCE_MM = 10

/** 按工作区与空间隔离的 localStorage 键，避免跨工作区/跨楼层同名空间串用视角。 */
export function cameraViewStorageKey(workspaceId: string, zoneId: string): string {
  return `rsdp-office:product-canvas-camera-view:${encodeURIComponent(workspaceId || 'default')}:${encodeURIComponent(zoneId)}`
}

function isVector3Tuple(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3
    && value.every(item => typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= MAX_COORDINATE_MM)
}

export function serializeCameraViewSnapshot(snapshot: CameraViewSnapshot): string {
  return JSON.stringify({ position: [...snapshot.position], target: [...snapshot.target], savedAt: new Date().toISOString() })
}

/** 只包含机位本身的稳定签名，用于判断视角截图是否对应当前相机。 */
export function cameraViewSnapshotKey(snapshot: CameraViewSnapshot): string {
  return JSON.stringify([snapshot.position, snapshot.target])
}

export function parseCameraViewSnapshot(raw: string | null | undefined): CameraViewSnapshot | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { position?: unknown; target?: unknown } | null
    if (!parsed || typeof parsed !== 'object' || !isVector3Tuple(parsed.position) || !isVector3Tuple(parsed.target)) return null
    const distance = Math.hypot(
      parsed.position[0] - parsed.target[0],
      parsed.position[1] - parsed.target[1],
      parsed.position[2] - parsed.target[2],
    )
    if (distance < MIN_VIEW_DISTANCE_MM) return null
    return { position: [...parsed.position], target: [...parsed.target] }
  } catch {
    return null
  }
}
