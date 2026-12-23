import * as THREE from 'three'
import type { FurnitureObject } from '~/types/office'
import { furnitureById } from '~/utils/manualFurniture'
import { WHITE_MODEL_FLOOR_THICKNESS_MM, type WhiteModelScene, type WhiteModelVolume, type WhiteModelWall } from '~/utils/whiteModel'
import { buildProceduralFurniture, furnitureSeed } from './procedural'
import { buildWallGeometry } from './wallGeometry'
import { workstationSeatGeometry } from './workstationSeating'

export function polygonShape(ring: Array<[number, number]>) {
  const shape = new THREE.Shape()
  ring.forEach(([x, y], index) => index === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y))
  shape.closePath()
  return shape
}

export function buildWhiteModelFloor(data: WhiteModelScene, materials: THREE.Material[]) {
  const geometry = new THREE.ExtrudeGeometry(polygonShape(data.floor), { depth: WHITE_MODEL_FLOOR_THICKNESS_MM, bevelEnabled: false })
  geometry.rotateX(-Math.PI / 2)
  const mesh = new THREE.Mesh(geometry, materials)
  mesh.position.y = -WHITE_MODEL_FLOOR_THICKNESS_MM
  mesh.receiveShadow = true
  return mesh
}

export function buildWhiteModelWall(wall: WhiteModelWall, material: THREE.Material) {
  const mesh = new THREE.Mesh(buildWallGeometry(wall), material)
  mesh.position.set(wall.a[0], 0, -wall.a[1])
  mesh.rotation.y = Math.atan2(wall.b[1] - wall.a[1], wall.b[0] - wall.a[0])
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

export function buildWhiteModelVolume(volume: WhiteModelVolume, material: THREE.Material) {
  if (volume.ring && volume.ring.length >= 3) {
    const geometry = new THREE.ExtrudeGeometry(polygonShape(volume.ring), { depth: volume.heightMm, bevelEnabled: false })
    geometry.rotateX(-Math.PI / 2)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = volume.baseMm
    return mesh
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(volume.w, volume.heightMm, volume.d), material)
  mesh.position.set(volume.cx, volume.baseMm + volume.heightMm / 2, -volume.cy)
  mesh.rotation.y = THREE.MathUtils.degToRad(volume.rotDeg)
  return mesh
}

export function buildWhiteModelFurniture(item: FurnitureObject | undefined, volume: WhiteModelVolume, data: WhiteModelScene, showMonitor = true, outlineDesk = false, desktopColor?: number) {
  const kind = item?.moduleSnapshot?.kind || (item?.furnitureTemplateId ? furnitureById.get(item.furnitureTemplateId)?.kind : undefined)
  if (!kind) return null
  const referenceL = item && ['l-desk', 'rounded-l-desk'].includes(kind) && data.workstationSeats.some(seat => seat.deskId === item.id)
    ? workstationSeatGeometry(item, kind) : null
  const model = buildProceduralFurniture({
    kind, templateId: item?.moduleSnapshot?.glyphTemplateId || item?.furnitureTemplateId,
    w: volume.w, d: volume.d, heightMm: volume.heightMm,
    screen: !!item?.furnitureTemplateId?.includes('screen'), mirrorX: item?.mirrorX, mirrorY: item?.mirrorY, showMonitor,
    seed: furnitureSeed(item?.id), referenceL: referenceL || undefined, wingWidthMm: item?.wingWidthMm, outlineDesk, desktopColor,
  })
  if (model) {
    model.position.set(volume.cx, volume.baseMm, -volume.cy)
    model.rotation.y = THREE.MathUtils.degToRad(volume.rotDeg)
  }
  return model
}
