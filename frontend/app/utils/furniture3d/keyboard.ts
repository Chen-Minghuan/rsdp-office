export interface FurnitureKeyboardInput {
  key: string
  shiftKey?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

export interface KeyboardPlaneVector {
  x: number
  y: number
}

/** 视角平移步长：随相机到观察点距离缩放，避免近处太跳、远处太慢。 */
export const CAMERA_KEY_PAN_RATIO = 0.03
export const CAMERA_KEY_MIN_STEP_MM = 30

/**
 * 当前视角右向量在画布水平面的投影 → 前/后/左/右方向。
 * 画布 y 向下；右向量逆时针旋转 90° 得到远离相机的屏幕上方方向。
 */
function keyboardDirection(event: FurnitureKeyboardInput, viewRight: KeyboardPlaneVector, arrows: boolean): KeyboardPlaneVector | null {
  if (event.ctrlKey || event.metaKey) return null
  const length = Math.hypot(viewRight.x, viewRight.y)
  if (!Number.isFinite(length) || length < 1e-6) return null
  const right = { x: viewRight.x / length || 0, y: viewRight.y / length || 0 }
  const forward = { x: 0 - right.y, y: right.x }
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  switch (key) {
    case 'd': return right
    case 'a': return { x: 0 - right.x, y: 0 - right.y }
    case 'w': return forward
    case 's': return { x: 0 - forward.x, y: 0 - forward.y }
    case 'ArrowRight': return arrows ? right : null
    case 'ArrowLeft': return arrows ? { x: 0 - right.x, y: 0 - right.y } : null
    case 'ArrowUp': return arrows ? forward : null
    case 'ArrowDown': return arrows ? { x: 0 - forward.x, y: 0 - forward.y } : null
    default: return null
  }
}

/** 方向键与 WASD 移动选中家具：默认 10mm，Shift 100mm，Alt 1mm。 */
export function furnitureKeyboardDelta(event: FurnitureKeyboardInput, viewRight: KeyboardPlaneVector): { dx: number; dy: number } | null {
  const direction = keyboardDirection(event, viewRight, true)
  if (!direction) return null
  const step = event.altKey ? 1 : event.shiftKey ? 100 : 10
  return { dx: direction.x * step, dy: direction.y * step }
}

/** WASD 平移视角：步长按相机到观察点距离缩放；方向键不参与，按住由连发连续移动。 */
export function cameraKeyboardDelta(event: FurnitureKeyboardInput, viewRight: KeyboardPlaneVector, distanceMm: number): { dx: number; dy: number } | null {
  if (!Number.isFinite(distanceMm) || distanceMm <= 0) return null
  const direction = keyboardDirection(event, viewRight, false)
  if (!direction) return null
  const step = Math.max(CAMERA_KEY_MIN_STEP_MM, distanceMm * CAMERA_KEY_PAN_RATIO)
  return { dx: direction.x * step, dy: direction.y * step }
}
