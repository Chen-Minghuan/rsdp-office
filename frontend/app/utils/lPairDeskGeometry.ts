/** L 型对桌的未旋转台面，所有尺寸均为毫米。 */
export function lPairDeskGeometry(width: number, depth: number, wingWidthMm = 550) {
  const horizontal = width > depth
  const halfDepth = depth / 2
  const wing = horizontal ? Math.min(wingWidthMm, width / 4, halfDepth) : Math.min(wingWidthMm, width / 2, depth / 4)
  const desktopDepth = Math.min((horizontal ? depth : halfDepth) * 0.48, 650)
  let blocks: Array<{ x: number, y: number, w: number, h: number }>
  if (!(wing > 0 && desktopDepth > 0)) {
    blocks = [{ x: 0, y: 0, w: width, h: depth }]
  } else if (horizontal) {
    blocks = [{ x: 0, y: 0, w: width, h: desktopDepth },
      { x: width / 2 - wing, y: desktopDepth, w: wing * 2, h: depth - desktopDepth }]
  } else {
    blocks = [{ x: 0, y: 0, w: wing, h: depth },
      { x: wing, y: halfDepth - desktopDepth, w: width - wing, h: desktopDepth * 2 }]
  }
  return { horizontal, wing, desktopDepth, blocks }
}
