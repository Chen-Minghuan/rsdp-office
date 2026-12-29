import * as THREE from 'three'
import type { RenderInstanceProjection } from '~/types/renderPreview'

export function visibleInstanceBoxes(pixels: Uint8Array, width: number, height: number, ids: string[]): RenderInstanceProjection[] {
  const bounds = ids.map(() => ({ left: width, top: height, right: 0, bottom: 0 }))
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const code = pixels[offset]! | pixels[offset + 1]! << 8 | pixels[offset + 2]! << 16
    const box = bounds[code - 1]
    if (!box) continue
    const column = (offset / 4) % width
    const row = height - 1 - Math.floor(offset / 4 / width)
    box.left = Math.min(box.left, column)
    box.top = Math.min(box.top, row)
    box.right = Math.max(box.right, column + 1)
    box.bottom = Math.max(box.bottom, row + 1)
  }
  return ids.map((furnitureId, index) => {
    const box = bounds[index]!
    if (!box.right) return { furnitureId, visibility: 'NOT_VISIBLE' }
    return { furnitureId, visibility: 'VISIBLE', bbox1000: [
      Math.floor(box.left * 1000 / width), Math.floor(box.top * 1000 / height),
      Math.ceil(box.right * 1000 / width), Math.ceil(box.bottom * 1000 / height),
    ] }
  })
}

export function captureInstanceProjection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
  instances: Map<string, THREE.Object3D>, width: number, height: number) {
  const ids = [...instances.keys()]
  const codes = new Map<THREE.Object3D, number>()
  ids.forEach((id, index) => instances.get(id)!.traverse(object => codes.set(object, index + 1)))
  const target = new THREE.WebGLRenderTarget(width, height, { samples: 0, colorSpace: THREE.NoColorSpace })
  const previous = renderer.getRenderTarget()
  const background = scene.background
  const originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
  const hidden: THREE.Object3D[] = []
  const masks = new Map<string, THREE.MeshBasicMaterial>()
  try {
    scene.background = new THREE.Color(0)
    scene.traverseVisible(object => {
      if (object instanceof THREE.Line || object instanceof THREE.Sprite || object instanceof THREE.Points) {
        hidden.push(object)
        object.visible = false
      }
      if (!(object instanceof THREE.Mesh)) return
      const code = codes.get(object) ?? 0
      const mask = (material: THREE.Material) => {
        const visible = material.visible && !(material.transparent && !material.depthWrite)
        const key = `${code}:${material.side}:${visible}`
        let value = masks.get(key)
        if (!value) {
          const color = new THREE.Color((code & 255) / 255, ((code >> 8) & 255) / 255, ((code >> 16) & 255) / 255)
          value = new THREE.MeshBasicMaterial({ color, side: material.side, visible, toneMapped: false, blending: THREE.NoBlending })
          masks.set(key, value)
        }
        return value
      }
      originals.set(object, object.material)
      object.material = Array.isArray(object.material) ? object.material.map(mask) : mask(object.material)
    })
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    const pixels = new Uint8Array(width * height * 4)
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
    return visibleInstanceBoxes(pixels, width, height, ids)
  } finally {
    renderer.setRenderTarget(previous)
    scene.background = background
    originals.forEach((material, mesh) => { mesh.material = material })
    hidden.forEach(object => { object.visible = true })
    masks.forEach(material => material.dispose())
    target.dispose()
  }
}
