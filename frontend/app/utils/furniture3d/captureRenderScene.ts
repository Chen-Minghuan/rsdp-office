import * as THREE from 'three'
import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { RenderDecoration, RenderSceneReference } from '~/types/renderPreview'
import { channelRects } from '~/utils/layoutChannels'
import { obstacleRing } from '~/utils/spatial/obstacles'
import { buildWhiteModelScene, type WhiteModelScene } from '~/utils/whiteModel'
import { buildWhiteModelFloor, buildWhiteModelFurniture, buildWhiteModelVolume, buildWhiteModelWall } from './sceneGeometry'
import { buildWindowModel } from './windowModel'
import { buildDoorModel } from './doorModel'
import { disposeObjectTree } from './modelLoader'
import { planRoomDecor, roomDecorThemes } from './roomDecorPlan'
import { buildRoomDecorMeshes } from './roomDecorMeshes'
import type { CameraViewSnapshot } from './cameraView'
import { captureInstanceProjection } from './captureInstanceProjection'

const WIDTH = 1536
const HEIGHT = 1024
const MARGIN = 80
const PNG_PREFIX = 'data:image/png;base64,'
const MAX_DATA_URL_LENGTH = PNG_PREFIX.length + Math.ceil(2 * 1024 * 1024 / 3) * 4
const DESK_REFERENCE_COLORS = [[0xe0c194,0xc7a779,0xefd4ac],[0x536478,0x687d94,0x405266],[0x775644,0x88614d,0x624434]]

export function captureRenderScene(zone: ZoneObject, furniture: FurnitureObject[], decoration?: RenderDecoration, outlineDesks = false): RenderSceneReference | null {
  return renderCapture(zone, furniture, decoration, outlineDesks, undefined)
}

/** 按已保存 3D 机位（缺省回退默认机位）渲染透视图；不传装修风格时用于白模视角预览。 */
export function captureCameraViewReference(zone: ZoneObject, furniture: FurnitureObject[], cameraView: CameraViewSnapshot | null, decoration?: RenderDecoration, projectInstances = false): RenderSceneReference | null {
  return renderCapture(zone, furniture, decoration, false, cameraView, projectInstances)
}

/** decor-products 专用：按已保存 3D 机位（缺省回退默认机位）渲染装修底图，并输出同机位标签像素锚点。 */
export function captureRenderSceneFromCamera(zone: ZoneObject, furniture: FurnitureObject[], decoration: RenderDecoration, cameraView: CameraViewSnapshot | null, projectInstances = false): RenderSceneReference | null {
  return captureCameraViewReference(zone, furniture, cameraView, decoration, projectInstances)
}

function renderCapture(zone: ZoneObject, furniture: FurnitureObject[], decoration: RenderDecoration | undefined, outlineDesks: boolean, cameraView: CameraViewSnapshot | null | undefined, projectInstances = false): RenderSceneReference | null {
  const perspectiveMode = cameraView !== undefined
  const data = buildWhiteModelScene(zone, [...furniture].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const scene = new THREE.Scene()
  const root = new THREE.Group()
  scene.add(root)
  let renderer: THREE.WebGLRenderer | undefined
  let finishes: ReturnType<typeof buildRoomDecorMeshes> | undefined
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setSize(WIDTH, HEIGHT, false)
    scene.background = new THREE.Color(0xffffff)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd7d4cb, 2))
    const light = new THREE.DirectionalLight(decoration ? roomDecorThemes[decoration.theme].light : 0xffffff, 1.5)
    light.position.set(-1, 2, 1)
    scene.add(light)

    const material = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: .9 })
    const winding = THREE.ShapeUtils.area(data.floor.map(([x,y]) => new THREE.Vector2(x,y)))
    const foregroundWalls = data.walls.map(({ a, b }) => winding * ((b[1] - a[1]) - (b[0] - a[0])) > 0)
    const perspective = perspectiveMode ? perspectiveCamera(data, cameraView) : null
    const nearWalls = perspective ? perspectiveNearWalls(data, perspective.position) : foregroundWalls
    if (decoration) {
      const doorClearances = (zone.obstacles ?? []).filter(item => item.kind === 'DOOR_CLEARANCE').map(item => obstacleRing(zone, item))
      const aisles = channelRects(zone, zone.layoutPreferences?.channels ?? []).map<Array<[number, number]>>(
        ({ polygon, x, y, w, h }) => polygon ?? [[x, y], [x + w, y], [x + w, y + h], [x, y + h]])
      const plan = planRoomDecor(data, furniture, decoration.theme, [...doorClearances, ...aisles], index => !foregroundWalls[index])
      finishes = buildRoomDecorMeshes({ ...plan, panel: decoration.wallAccent ? plan.panel : null,
        plant: decoration.plant ? plan.plant : null, lights: decoration.linearLights ? plan.lights : [] })
    }
    root.add(buildWhiteModelFloor(data, finishes ? [finishes.floor, finishes.floorEdge] : [material(0xebe7de), material(0xc8c3b7)]))
    for (const [index, wall] of data.walls.entries()) {
      const dx = wall.b[0] - wall.a[0], dy = wall.b[1] - wall.a[1]
      if (Math.hypot(dx,dy) < 1) continue
      const near = nearWalls[index]
      const surface = near ? material(0xa9bdc1) : finishes?.wall ?? material(0xd6d8d3)
      if (near) { surface.transparent = true; surface.opacity = .20; surface.depthWrite = false }
      const mesh = buildWhiteModelWall(wall, surface)
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0x849497 })))
      root.add(mesh)
    }
    for (const window of data.windows) root.add(buildWindowModel(window))
    for (const door of data.doors) root.add(buildDoorModel(door))
    const items = new Map(furniture.map(item => [item.id, item]))
    const instances = new Map<string, THREE.Object3D>()
    const productGroups = new Map<string, number>()
    const colorCounts = new Map<string, number>()
    let volumeMaterial: THREE.Material | undefined
    for (const volume of data.volumes) {
      if (volume.tone === 'doorClearance' || volume.tone === 'noPlacement') continue
      const item = items.get(volume.id)
      let desktopColor: number | undefined
      if (outlineDesks && item) {
        const group = item.productId || ''
        if (!productGroups.has(group)) productGroups.set(group, productGroups.size)
        const palette = DESK_REFERENCE_COLORS[productGroups.get(group)! % DESK_REFERENCE_COLORS.length]!
        const position = colorCounts.get(group) ?? 0
        desktopColor = palette[position % palette.length]
        colorCounts.set(group, position + 1)
      }
      const model = volume.source === 'furniture' ? buildWhiteModelFurniture(item, volume, data, false, outlineDesks, desktopColor) : null
      const object = model ?? buildWhiteModelVolume(volume, volumeMaterial ??= material(0xd1d4cf))
      root.add(object)
      if (projectInstances && volume.source === 'furniture') instances.set(volume.id, object)
    }
    // Companion seating in the editor is decorative. Use only saved furniture instances for AI.
    const center = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3())
    root.position.copy(center).negate()
    root.updateMatrixWorld(true)
    const orthoCamera = frameCamera(root)
    const origin = center.clone().negate().project(orthoCamera)
    const elevated = new THREE.Vector3(-center.x, 1000 - center.y, -center.z).project(orthoCamera)
    const frame = { originX: (origin.x + 1) * WIDTH / 2, originY: (1 - origin.y) * HEIGHT / 2,
      scale: (elevated.y - origin.y) * HEIGHT / 2000 }
    // Props share the room coordinates and must not move the comparison camera.
    if (finishes) {
      root.add(finishes.decor)
      root.updateMatrixWorld(true)
    }
    if (perspective) {
      // localStorage 保存的是未平移的世界坐标机位，渲染前恢复 root 原点。
      root.position.set(0, 0, 0)
      root.updateMatrixWorld(true)
      perspective.updateMatrixWorld(true)
      renderer.render(scene, perspective)
      const labelPoints = data.volumes.filter(volume => volume.source === 'furniture').map(volume => {
        const point = new THREE.Vector3(volume.cx, volume.baseMm + volume.heightMm, -volume.cy).project(perspective)
        return { furnitureId: volume.id, x: (point.x + 1) * WIDTH / 2, y: (1 - point.y) * HEIGHT / 2 }
      }).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y))
      const png = renderer.domElement.toDataURL('image/png')
      if (png.length > MAX_DATA_URL_LENGTH || !png.startsWith(PNG_PREFIX)) return null
      const instanceProjections = projectInstances ? captureInstanceProjection(renderer, scene, perspective, instances, WIDTH, HEIGHT) : undefined
      return { png, frame, labelPoints, instanceProjections }
    }
    renderer.render(scene, orthoCamera)
    const png = renderer.domElement.toDataURL('image/png')
    if (png.length > MAX_DATA_URL_LENGTH || !png.startsWith(PNG_PREFIX)) return null
    return { png, frame }
  } finally {
    disposeObjectTree(root, finishes ? new Set([finishes.wall]) : undefined)
    finishes?.wall.dispose()
    finishes?.texture?.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss()
  }
}

/** 与 WhiteModelPreview 相同（fov=45, near=10, far=200000）的透视相机：优先保存机位，缺失时用默认取景。 */
export function perspectiveCameraPose(data: Pick<WhiteModelScene, 'bounds'>, snapshot: CameraViewSnapshot | null) {
  if (snapshot) return { position: new THREE.Vector3(...snapshot.position), target: new THREE.Vector3(...snapshot.target) }
  const cx = (data.bounds.minX + data.bounds.maxX) / 2
  const cy = (data.bounds.minY + data.bounds.maxY) / 2
  const span = Math.max(data.bounds.maxX - data.bounds.minX, data.bounds.maxY - data.bounds.minY, 2000)
  return { position: new THREE.Vector3(cx + span * 0.55, span * 1.5, -cy + span * 0.75), target: new THREE.Vector3(cx, 0, -cy) }
}

function perspectiveCamera(data: WhiteModelScene, snapshot: CameraViewSnapshot | null) {
  const pose = perspectiveCameraPose(data, snapshot)
  const camera = new THREE.PerspectiveCamera(45, WIDTH / HEIGHT, 10, 200000)
  camera.position.copy(pose.position)
  camera.lookAt(pose.target)
  return camera
}

function perspectiveNearWalls(data: WhiteModelScene, cameraPosition: THREE.Vector3) {
  const roomCenterX = (data.bounds.minX + data.bounds.maxX) / 2
  const roomCenterY = (data.bounds.minY + data.bounds.maxY) / 2
  const camX = cameraPosition.x, camY = -cameraPosition.z
  return data.walls.map(({ a, b }) => {
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
    return (camX - mx) * (roomCenterX - mx) + (camY - my) * (roomCenterY - my) < 0
  })
}

function frameCamera(root: THREE.Group) {
  const { min, max } = new THREE.Box3().setFromObject(root)
  const distance = max.distanceTo(min) * 2
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, distance * 3)
  camera.position.set(1, 1, -1).setLength(distance)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
  const frame = new THREE.Box2()
  for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z]) {
    const view = new THREE.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse)
    frame.expandByPoint(new THREE.Vector2(view.x, view.y))
  }
  const center = frame.getCenter(new THREE.Vector2()), size = frame.getSize(new THREE.Vector2())
  const unitsPerPixel = Math.max(size.x / (WIDTH - 2 * MARGIN), size.y / (HEIGHT - 2 * MARGIN))
  camera.left = center.x - WIDTH * unitsPerPixel / 2
  camera.right = center.x + WIDTH * unitsPerPixel / 2
  camera.bottom = center.y - HEIGHT * unitsPerPixel / 2
  camera.top = center.y + HEIGHT * unitsPerPixel / 2
  camera.updateProjectionMatrix()
  return camera
}
