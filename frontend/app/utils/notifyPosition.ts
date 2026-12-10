import type { NotifyAnchor } from '../composables/useNotify'

export interface NotifyPlacement {
  left: number
  top: number
  placement: 'top' | 'bottom'
  /** 箭头相对 toast 左缘的偏移，跟随真实锚点 x */
  arrowOffset: number
}

const TOAST_WIDTH = 320
const TOAST_HEIGHT = 44
const GAP = 8
const EDGE = 8

interface AnchorPoint {
  x: number
  /** 元素锚为 rect.bottom，其余为锚点 y */
  y: number
  /** 元素锚翻转时需要的 rect.top */
  rectTop: number
  fromElement: boolean
}

export function anchorPoint(
  anchor: NotifyAnchor,
  reviewRect: { left: number; top: number; width: number; height: number } | null,
  viewportWidth: number,
  viewportHeight: number,
): AnchorPoint {
  if (anchor === 'review-bottom') {
    // 复刻 SpaceReview 原 toast 位置：画布容器内 bottom:115px 居中
    if (reviewRect) {
      const x = reviewRect.left + reviewRect.width / 2
      const y = reviewRect.top + reviewRect.height - 115
      return { x, y, rectTop: y, fromElement: false }
    }
    return { x: viewportWidth / 2, y: viewportHeight - 115, rectTop: viewportHeight - 115, fromElement: false }
  }
  if (anchor === 'top-center' || anchor == null) {
    return { x: viewportWidth / 2, y: 120, rectTop: 120, fromElement: false }
  }
  if (typeof (anchor as HTMLElement).getBoundingClientRect === 'function') {
    const rect = (anchor as HTMLElement).getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.bottom, rectTop: rect.top, fromElement: true }
  }
  if (typeof (anchor as MouseEvent).clientX === 'number') {
    return { x: (anchor as MouseEvent).clientX, y: (anchor as MouseEvent).clientY, rectTop: (anchor as MouseEvent).clientY, fromElement: false }
  }
  const point = anchor as { x: number; y: number }
  return { x: point.x, y: point.y, rectTop: point.y, fromElement: false }
}

export function notifyPlacement(
  anchor: NotifyAnchor,
  reviewRect: { left: number; top: number; width: number; height: number } | null,
  viewportWidth: number,
  viewportHeight: number,
  /** 实测 toast 宽度（挂载后由组件回填）；缺省按最大宽预留 */
  measuredWidth?: number,
): NotifyPlacement {
  const point = anchorPoint(anchor, reviewRect, viewportWidth, viewportHeight)
  const width = Math.min(measuredWidth || TOAST_WIDTH, viewportWidth - EDGE * 2)
  // fixed 定位、创建时计算一次，不跟踪锚点元素（toast 存活 ≤6s，可接受）
  let placement: 'top' | 'bottom' = 'bottom'
  let top = point.y + GAP
  if (top + TOAST_HEIGHT > viewportHeight - EDGE) {
    placement = 'top'
    top = point.rectTop - GAP - TOAST_HEIGHT
  }
  top = Math.max(EDGE, Math.min(top, viewportHeight - TOAST_HEIGHT - EDGE))
  const left = Math.max(EDGE, Math.min(point.x - width / 2, viewportWidth - width - EDGE))
  const arrowOffset = Math.max(12, Math.min(point.x - left, width - 12))
  return { left, top, placement, arrowOffset }
}
