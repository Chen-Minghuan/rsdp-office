import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue'
import { insertPointIntoNearestPolygonEdge } from '~/utils/spatial/layoutRegions'
import { ringProblem } from '~/utils/spatial/review'

export interface AnnotationPolygonPoint {
  x: number
  y: number
}

/** 屏幕像素交互阈值（按当前 zoom 换算），只用于命中/拖动/去重，不是几何容差或行业标准。 */
export const ANNOTATION_POLY_POINT_HIT_PX = 8
export const ANNOTATION_POLY_POINT_DRAG_THRESHOLD_PX = 3
export const ANNOTATION_POLY_DUPLICATE_POINT_PX = 3

/** 两个画布共用的多边形泡泡图草稿：最近边加点、顶点拖拽、合法性校验与精确撤点。 */
export function useAnnotationPolygonSketch(options: {
  active: MaybeRefOrGetter<boolean>
  zoom: MaybeRefOrGetter<number>
  /** 加点和拖动共用的房间边界校验。 */
  boundaryProblem?: (candidate: AnnotationPolygonPoint[]) => string | null
  onProblem?: (message: string) => void
}) {
  const points = ref<AnnotationPolygonPoint[]>([])
  // 记录每次点击实际放入环中的点引用；插入中间边后仍能精确撤回最近一次点击。
  const addedPoints = ref<AnnotationPolygonPoint[]>([])
  const dragIndex = ref<number | null>(null)
  const dragStart = ref<AnnotationPolygonPoint | null>(null)
  const dragOrigin = ref<AnnotationPolygonPoint | null>(null)
  const hoverIndex = ref<number | null>(null)
  // 同一次拖动停留在非法位置时只提示一次原因，移动回合法位置后重新允许提示。
  let dragProblemNotified = false

  function pixelsPerUnit() {
    const zoom = Number(toValue(options.zoom))
    return Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  }

  function distancePx(a: AnnotationPolygonPoint, b: AnnotationPolygonPoint) {
    return Math.hypot(a.x - b.x, a.y - b.y) * pixelsPerUnit()
  }

  function withinPx(a: AnnotationPolygonPoint, b: AnnotationPolygonPoint, limitPx: number) {
    return distancePx(a, b) <= limitPx
  }

  function ringProblemOf(candidate: AnnotationPolygonPoint[]): string | null {
    return candidate.length < 3 ? null : ringProblem(candidate.map(point => [point.x, point.y]))
  }

  function pointIndexAt(point: AnnotationPolygonPoint): number | null {
    if (!toValue(options.active)) return null
    let hit: number | null = null
    let nearest = ANNOTATION_POLY_POINT_HIT_PX / pixelsPerUnit()
    points.value.forEach((existing, index) => {
      const distance = Math.hypot(point.x - existing.x, point.y - existing.y)
      if (distance <= nearest) { hit = index; nearest = distance }
    })
    return hit
  }

  const cursor = computed<'move' | 'grabbing' | null>(() => {
    if (!toValue(options.active)) return null
    if (dragIndex.value != null) return 'grabbing'
    return hoverIndex.value != null ? 'move' : null
  })

  function clearDrag() {
    dragIndex.value = null
    dragStart.value = null
    dragOrigin.value = null
    dragProblemNotified = false
  }

  function reset() {
    points.value = []
    addedPoints.value = []
    clearDrag()
    hoverIndex.value = null
  }

  function addPoint(point: AnnotationPolygonPoint): boolean {
    const current = points.value
    if (current.some(existing => withinPx(point, existing, ANNOTATION_POLY_DUPLICATE_POINT_PX))) return false
    const next = current.length >= 3 ? insertPointIntoNearestPolygonEdge(current, point).points : [...current, point]
    const problem = ringProblemOf(next) || (next.length >= 3 ? options.boundaryProblem?.(next) : null)
    if (problem) {
      options.onProblem?.(problem)
      return false
    }
    points.value = next
    addedPoints.value = [...addedPoints.value, point]
    return true
  }

  function undoPoint() {
    // 顶点索引将在撤点后变化，先结束本次拖动和悬停。
    pointerUp()
    const last = addedPoints.value.at(-1)
    if (last) {
      addedPoints.value = addedPoints.value.slice(0, -1)
      const index = points.value.indexOf(last)
      if (index >= 0) {
        points.value = points.value.filter((_, i) => i !== index)
        return
      }
    }
    points.value = points.value.slice(0, -1)
  }

  function pointerDown(point: AnnotationPolygonPoint): 'vertex' | 'point' | null {
    if (!toValue(options.active)) return null
    const hit = pointIndexAt(point)
    if (hit != null) {
      dragIndex.value = hit
      dragStart.value = { x: point.x, y: point.y }
      dragOrigin.value = { ...points.value[hit]! }
      dragProblemNotified = false
      hoverIndex.value = hit
      return 'vertex'
    }
    return addPoint(point) ? 'point' : null
  }

  function pointerMove(point: AnnotationPolygonPoint): boolean {
    if (!toValue(options.active)) return false
    if (dragIndex.value != null) {
      const index = dragIndex.value
      const moved = points.value[index]
      const start = dragStart.value
      if (moved && (!start || distancePx(point, start) >= ANNOTATION_POLY_POINT_DRAG_THRESHOLD_PX)) {
        dragStart.value = null
        const candidate = points.value.map((item, i) => i === index ? { ...item, x: point.x, y: point.y } : item)
        // 自交/退化保持上一个有效位置并提示原因；越出空间则撤回整次拖动并恢复按下时的点位。
        const ringError = ringProblemOf(candidate)
        if (ringError) {
          if (!dragProblemNotified) {
            dragProblemNotified = true
            options.onProblem?.(ringError)
          }
        } else {
          const problem = options.boundaryProblem?.(candidate)
          if (problem) {
            const origin = dragOrigin.value
            if (origin) { moved.x = origin.x; moved.y = origin.y }
            clearDrag()
            hoverIndex.value = null
            options.onProblem?.(problem)
          } else {
            moved.x = point.x
            moved.y = point.y
            dragProblemNotified = false
          }
        }
      }
      hoverIndex.value = dragIndex.value
      return true
    }
    hoverIndex.value = pointIndexAt(point)
    return true
  }

  function pointerUp() {
    clearDrag()
    hoverIndex.value = null
  }

  function pointerLeave() {
    hoverIndex.value = null
  }

  return {
    points,
    dragIndex,
    hoverIndex,
    cursor,
    pointIndexAt,
    addPoint,
    undoPoint,
    reset,
    pointerDown,
    pointerMove,
    pointerUp,
    pointerLeave,
  }
}
