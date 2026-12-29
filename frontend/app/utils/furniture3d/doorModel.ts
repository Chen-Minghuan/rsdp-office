import * as THREE from 'three'
import type { WhiteModelDoor } from '~/utils/whiteModel'

/** 门框落地、门扇按类型建模（单开门 / 双开门含子母门 / 推拉门）。局部 X 从铰链/起点沿门洞，Z 为穿墙方向。 */
export function buildDoorModel(door: WhiteModelDoor): THREE.Group {
  const group = new THREE.Group()
  const { widthMm: width, heightMm: height, opensTo, doorType = 'single' } = door
  const frame = Math.min(55, width / 8, height / 8), depth = door.wallThicknessMm + 24
  const trim = new THREE.MeshStandardMaterial({ color: 0xe5dfd3, roughness: 0.6 })
  const wood = new THREE.MeshStandardMaterial({ color: 0xbb8d5c, roughness: 0.48 })
  const panel = new THREE.MeshStandardMaterial({ color: 0xcda77b, roughness: 0.55 })
  const metal = new THREE.MeshStandardMaterial({ color: 0x8d9498, metalness: 0.85, roughness: 0.25 })
  const glass = new THREE.MeshStandardMaterial({ color: 0xd4e8f0, transparent: true, opacity: 0.42, roughness: 0.12, metalness: 0.08 })
  const add = (parent: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, part: string) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.doorPart = part
    parent.add(mesh)
    return mesh
  }
  for (const x of [frame / 2, width - frame / 2]) add(group, frame, height, depth, x, height / 2, 0, trim, 'frame')
  add(group, width - 2 * frame, frame, depth, width / 2, height - frame / 2, 0, trim, 'frame')
  // 门套压边在墙两面，底部不加横框，门洞直接通到地面。
  const trimHeight = Math.min(height + 13, door.wallHeightMm)
  const headerTrimHeight = Math.min(frame + 13, trimHeight)
  const headerTrimCenter = Math.min(height - frame / 2, trimHeight - headerTrimHeight / 2)
  for (const z of [-depth / 2, depth / 2]) {
    for (const x of [frame / 2, width - frame / 2]) add(group, frame + 26, trimHeight, 12, x, trimHeight / 2, z, trim, 'trim')
    add(group, width + 26, headerTrimHeight, 12, width / 2, headerTrimCenter, z, trim, 'trim')
  }

  const leafInset = Math.min(6, height / 8)
  const usableWidth = width - 2 * frame - 6
  const leafHeight = height - frame - leafInset * 2
  const thickness = 42

  const addSwingLeaf = (hingeX: number, leafWidth: number, hingeSide: 'left' | 'right') => {
    const dir = hingeSide === 'left' ? 1 : -1
    const leaf = new THREE.Group()
    leaf.position.set(hingeX, leafInset, opensTo * (thickness / 2 + 2))
    leaf.rotation.y = (hingeSide === 'left' ? -1 : 1) * opensTo * Math.PI / 2
    leaf.userData.doorPart = 'leaf'
    group.add(leaf)
    add(leaf, leafWidth, leafHeight, thickness, dir * leafWidth / 2, leafHeight / 2, 0, wood, 'slab')
    for (const sign of [-1, 1]) {
      for (const [y, h] of [[leafHeight * 0.29, leafHeight * 0.4], [leafHeight * 0.76, leafHeight * 0.36]]) {
        add(leaf, leafWidth * 0.76, h!, 5, dir * leafWidth / 2, y!, sign * (thickness / 2 + 1), panel, 'panel')
      }
      const handleX = dir * leafWidth * 0.86, handleY = Math.min(1000, leafHeight * 0.52)
      const lockHeight = Math.min(150, leafHeight * 0.3)
      const handleHeight = Math.min(16, leafHeight * 0.08)
      const gripY = handleY + Math.min(28, leafHeight * 0.1)
      add(leaf, 30, lockHeight, 8, handleX, handleY, sign * (thickness / 2 + 6), metal, 'lock')
      add(leaf, 16, handleHeight, 38, handleX, gripY, sign * (thickness / 2 + 20), metal, 'handle')
      add(leaf, Math.min(110, leafWidth * 0.2), handleHeight, 16, handleX - dir * Math.min(45, leafWidth * 0.08), gripY, sign * (thickness / 2 + 39), metal, 'handle')
    }
    for (const fraction of [0.15, 0.5, 0.85]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, Math.min(100, height * 0.3), 12), metal)
      hinge.position.set(hingeX, height * fraction, opensTo * (thickness / 2 + 2))
      hinge.castShadow = true
      hinge.userData.doorPart = 'hinge'
      group.add(hinge)
    }
  }

  if (doorType === 'double') {
    const specified = door.leftLeafRatio ?? 0.5
    const ratio = Number.isFinite(specified) && specified > 0 && specified < 1 ? specified : 0.5
    const leftWidth = (usableWidth - 4) * ratio
    const rightWidth = (usableWidth - 4) * (1 - ratio)
    addSwingLeaf(frame + 3, leftWidth, 'left')
    addSwingLeaf(width - frame - 3, rightWidth, 'right')
  } else if (doorType === 'sliding') {
    // 顶部与底部双滑轨
    add(group, usableWidth + 6, 18, Math.min(depth - 12, 84), width / 2, height - frame - 9, 0, metal, 'track')
    add(group, usableWidth + 6, 8, Math.min(depth - 12, 84), width / 2, 4, 0, metal, 'track')
    const panelWidth = Math.max(30, usableWidth * 0.54)
    const panelHeight = Math.max(40, height - frame - 26)
    const stile = Math.min(60, panelWidth * 0.16)
    const rail = Math.min(90, panelHeight * 0.08)
    const trackOffset = Math.min(24, (depth - 36) / 4)
    const panels: Array<{ cx: number; z: number; handleSide: 1 | -1 }> = [
      { cx: frame + 3 + panelWidth / 2, z: -trackOffset, handleSide: 1 },
      { cx: width - frame - 3 - panelWidth / 2, z: trackOffset, handleSide: -1 },
    ]
    for (const p of panels) {
      const pGroup = new THREE.Group()
      pGroup.position.set(p.cx, 8 + panelHeight / 2, p.z)
      pGroup.userData.doorPart = 'sliding-leaf'
      group.add(pGroup)
      // 左右竖框与上下横框 + 中间透明玻璃
      add(pGroup, stile, panelHeight, 34, -panelWidth / 2 + stile / 2, 0, 0, wood, 'stile')
      add(pGroup, stile, panelHeight, 34, panelWidth / 2 - stile / 2, 0, 0, wood, 'stile')
      add(pGroup, Math.max(10, panelWidth - stile * 2), rail, 34, 0, panelHeight / 2 - rail / 2, 0, wood, 'rail')
      add(pGroup, Math.max(10, panelWidth - stile * 2), rail, 34, 0, -panelHeight / 2 + rail / 2, 0, wood, 'rail')
      const pane = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(10, panelWidth - stile * 2), Math.max(10, panelHeight - rail * 2), 10),
        glass,
      )
      pane.userData.doorPart = 'glass'
      pGroup.add(pane)
      // 双侧拉手
      const hx = p.handleSide * (panelWidth / 2 - stile / 2)
      const hy = Math.min(0, -panelHeight * 0.02)
      for (const sign of [-1, 1]) {
        add(pGroup, 14, Math.min(260, panelHeight * 0.2), 14, hx, hy, sign * 24, metal, 'handle')
      }
    }
  } else {
    addSwingLeaf(frame + 3, usableWidth, 'left')
  }

  group.position.set(door.a[0], 0, -door.a[1])
  group.rotation.y = Math.atan2(door.b[1] - door.a[1], door.b[0] - door.a[0])
  group.userData = { id: door.id, source: 'obstacle', label: `${door.label} · 高 ${height} mm（示意）`, doorModel: true }
  return group
}
