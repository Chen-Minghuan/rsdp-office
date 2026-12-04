import * as THREE from 'three'
import type { WhiteModelVolume } from '~/utils/whiteModel'

/** 模型只作业务占地的视觉适配：宽深不越界、中心对齐，最终高度匹配业务高度。 */
export function fitModelToBusinessFootprint(model: THREE.Object3D, volume: WhiteModelVolume) {
  const ring = volume.footprint?.length ? volume.footprint : [
    [volume.cx - volume.w / 2, volume.cy - volume.d / 2], [volume.cx + volume.w / 2, volume.cy - volume.d / 2],
    [volume.cx + volume.w / 2, volume.cy + volume.d / 2], [volume.cx - volume.w / 2, volume.cy + volume.d / 2],
  ] as Array<[number, number]>
  const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const targetWidth = maxX - minX, targetDepth = maxY - minY
  if (!(targetWidth > 0) || !(targetDepth > 0)) return
  model.updateMatrixWorld(true)
  let box = new THREE.Box3().setFromObject(model)
  if (box.isEmpty()) return
  const sizeX = Math.max(0.001, box.max.x - box.min.x), sizeZ = Math.max(0.001, box.max.z - box.min.z)
  const shrink = Math.min(targetWidth / sizeX, targetDepth / sizeZ)
  if (Number.isFinite(shrink) && shrink > 0 && shrink < 0.995) {
    model.scale.multiplyScalar(shrink)
    model.updateMatrixWorld(true)
    box = new THREE.Box3().setFromObject(model)
  }
  const targetX = (minX + maxX) / 2, targetZ = -((minY + maxY) / 2)
  const actualX = (box.min.x + box.max.x) / 2, actualZ = (box.min.z + box.max.z) / 2
  const dx = targetX - actualX, dz = targetZ - actualZ
  if (Math.hypot(dx, dz) > 1) model.position.set(model.position.x + dx, model.position.y, model.position.z + dz)

  let heightReference = box.max.y - box.min.y
  let desktopTop = -Infinity
  model.updateMatrixWorld(true)
  model.traverse(object => {
    if (!object.name.startsWith('desktop')) return
    const desktopBox = new THREE.Box3().setFromObject(object)
    if (!desktopBox.isEmpty()) desktopTop = Math.max(desktopTop, desktopBox.max.y)
  })
  // 桌类业务高度指桌面高度；屏风/附件可以高于桌面，不能反向压低桌面。
  if (Number.isFinite(desktopTop) && desktopTop > 0) heightReference = desktopTop
  if (heightReference > 0 && volume.heightMm > 0) {
    model.scale.y *= volume.heightMm / heightReference
    model.updateMatrixWorld(true)
  }
}
