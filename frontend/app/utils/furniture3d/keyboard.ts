export interface FurnitureKeyboardInput {
  key: string
  shiftKey?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

/** 当前视角向右在画布毫米平面的单位方向；W 对应远离相机的地面方向。 */
function groundKeyboardDirection(event: FurnitureKeyboardInput, viewRight: { x: number; y: number }): { x: number; y: number } | null {
  if (event.ctrlKey || event.metaKey) return null
  const length = Math.hypot(viewRight.x, viewRight.y)
  if (!Number.isFinite(length) || length < 1e-6) return null
  const x = viewRight.x / length, y = viewRight.y / length
  // Shift 组合键的 event.key 为大写字母，统一小写后匹配 WASD。
  switch (event.key.toLowerCase()) {
    case 'd': return { x, y }
    case 'a': return { x: -x, y: -y }
    case 'w': return { x: -y, y: x }
    case 's': return { x: y, y: -x }
    default: return null
  }
}

export function furnitureKeyboardDelta(event: FurnitureKeyboardInput, viewRight: { x: number; y: number }): { dx: number; dy: number } | null {
  const direction = groundKeyboardDirection(event, viewRight)
  if (!direction) return null
  const step = event.altKey ? 1 : event.shiftKey ? 100 : 10
  return { dx: direction.x * step || 0, dy: direction.y * step || 0 }
}

/** 视角导航使用更大的毫米步长；与家具微调共用方向，但只改变相机，不写设计数据。 */
export function cameraKeyboardDelta(event: FurnitureKeyboardInput, viewRight: { x: number; y: number }): { dx: number; dy: number } | null {
  const direction = groundKeyboardDirection(event, viewRight)
  if (!direction) return null
  const step = event.altKey ? 10 : event.shiftKey ? 500 : 100
  return { dx: direction.x * step || 0, dy: direction.y * step || 0 }
}
