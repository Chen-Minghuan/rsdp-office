import * as THREE from 'three'
import type { WhiteModelWall } from '~/utils/whiteModel'

/** 相机与房间中心位于墙面两侧时，该墙属于遮挡视线的近侧墙。 */
export function isForegroundWall(
  wall: Pick<WhiteModelWall, 'a' | 'b'>,
  camera: Pick<THREE.Vector3, 'x' | 'z'>,
  roomCenter: { x: number; y: number },
): boolean {
  const midX = (wall.a[0] + wall.b[0]) / 2
  const midY = (wall.a[1] + wall.b[1]) / 2
  const nx = wall.a[1] - wall.b[1], ny = wall.b[0] - wall.a[0]
  const cameraSide = (camera.x - midX) * nx + (-camera.z - midY) * ny
  const interiorSide = (roomCenter.x - midX) * nx + (roomCenter.y - midY) * ny
  return cameraSide * interiorSide <= 0
}

export function isEyeViewOccluder(
  wall: Pick<WhiteModelWall, 'a' | 'b'>,
  camera: Pick<THREE.Vector3, 'x' | 'z'>,
  target: Pick<THREE.Vector3, 'x' | 'z'>,
): boolean {
  const ax = wall.a[0], az = -wall.a[1], bx = wall.b[0], bz = -wall.b[1]
  const vx = target.x - camera.x, vz = target.z - camera.z
  const wx = bx - ax, wz = bz - az
  const denominator = vx * wz - vz * wx
  if (Math.abs(denominator) > 0.0001) {
    const t = ((ax - camera.x) * wz - (az - camera.z) * wx) / denominator
    const u = ((ax - camera.x) * vz - (az - camera.z) * vx) / denominator
    // 目标可能落在墙面内侧的装饰板上；300mm 仅为视角容差，不改变建筑几何。
    const targetTolerance = 1 + 300 / Math.max(1, Math.hypot(vx, vz))
    if (t > 0.01 && t <= targetTolerance && u >= 0 && u <= 1) return true
  }
  const length = Math.hypot(wx, wz)
  const forwardLength = Math.hypot(vx, vz)
  if (!length || !forwardLength) return false
  const projection = Math.max(0, Math.min(1, ((camera.x - ax) * wx + (camera.z - az) * wz) / (length * length)))
  const closestX = ax + projection * wx, closestZ = az + projection * wz
  const distance = Math.hypot(camera.x - closestX, camera.z - closestZ)
  const facing = (closestX - camera.x) * vx + (closestZ - camera.z) * vz > 0
  // 600mm 仅为视角防遮挡阈值，不参与任何业务尺寸计算。
  return facing && distance <= 600
}

export function shouldMakeWallTransparent(
  wall: Pick<WhiteModelWall, 'a' | 'b'>,
  view: 'overview' | 'eye',
  camera: Pick<THREE.Vector3, 'x' | 'z'>,
  roomCenter: { x: number; y: number },
  target?: Pick<THREE.Vector3, 'x' | 'z'>,
): boolean {
  return view === 'eye' && target
    ? isEyeViewOccluder(wall, camera, target)
    : isForegroundWall(wall, camera, roomCenter)
}

/** 只调整近侧遮挡物的显示，不改变墙体几何、尺寸或业务数据。 */
export function setObjectOpacity(object: THREE.Object3D, opacity: number) {
  const factor = Math.max(0, Math.min(1, opacity))
  object.traverse(child => {
    const mesh = child as THREE.Mesh
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const material of materials) {
      if (!material.visible) continue
      const state = material.userData
      if (state.visibilityBaseOpacity === undefined) {
        state.visibilityBaseOpacity = material.opacity
        state.visibilityBaseTransparent = material.transparent
        state.visibilityBaseDepthWrite = material.depthWrite
      }
      const transparent = state.visibilityBaseTransparent || factor < 1
      const depthWrite = factor < 1 ? false : state.visibilityBaseDepthWrite
      const needsUpdate = material.transparent !== transparent || material.depthWrite !== depthWrite
      material.opacity = state.visibilityBaseOpacity * factor
      material.transparent = transparent
      material.depthWrite = depthWrite
      if (needsUpdate) material.needsUpdate = true
    }
  })
}
