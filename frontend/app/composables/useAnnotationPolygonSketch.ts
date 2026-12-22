import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue'
import { insertPointIntoNearestPolygonEdge } from '~/utils/spatial/layoutRegions'
import { ringProblem } from '~/utils/spatial/review'

export interface AnnotationPolygonPoint {
  x: number
  y: number
}

export const ANNOTATION_POLY_POINT_HIT_PX = 8
export const ANNOTATION_POLY_POINT_DRAG_THRESHOLD_PX = 3

/** 两个画布共用的多边形泡泡图草稿：最近边加点、顶点拖拽、合法性校验与精确撤点。 */
export function useAnnotationPolygonSketch(options: {
  active: MaybeRefOrGetter<boolean>
  zoom: MaybeRefOrGetter<number>
  /** 闭合草稿拖动时的额外校验；返回现有业务提示文案。 */
  dragProblem?: (candidate: AnnotationPolygonPoint[]) => string | null
  onDragProblem?: (message: string) => void
}) {
  const points = ref<AnnotationPolygonPoint[]>([])
  // 记录每次点击实际放入环中的点引用；插入中间边后仍能精确撤回最近一次点击。
  const added = ref<AnnotationPolygonPoint[]>([])
  const dragIndex = ref<number | null>(null)
  const dragStart = ref<AnnotationPolygonPoint | null>(null)
  const dragOrigin = ref<AnnotationPolygonPoint | null>(null)
  const hoverIndex = ref<number | null>(null)

  function pixelsPerUnit() {
    const zoom = Number(toValue(options.zoom))
    return Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  }

  function ringValid(candidate: AnnotationPolygonPoint[]) {
    return candidate.length < 3 || ringProblem(candidate.map(point => [point.x, point.y])) === null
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
  }

  function reset() {
    points.value = []
    added.value = []
    clearDrag()
    hoverIndex.value = null
  }

  function addPoint(point: AnnotationPolygonPoint) {
    const current = points.value
    if (current.length >= 3) {
      if (current.some(existing => Math.hypot(point.x - existing.x, point.y - existing.y) * pixelsPerUnit() <= 3)) return
      const next = insertPointIntoNearestPolygonEdge(current, point).points
      if (!ringValid(next)) return
      points.value = next
    } else {
      const previous = current.at(-1)
      if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) * pixelsPerUnit() <= 3) return
      points.value = [...current, point]
    }
    added.value = [...added.value, point]
  }

  function undoPoint() {
    const last = added.value.at(-1)
    if (last) {
      added.value = added.value.slice(0, -1)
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
      hoverIndex.value = hit
      return 'vertex'
    }
    addPoint(point)
    return 'point'
  }

  function pointerMove(point: AnnotationPolygonPoint): boolean {
    if (!toValue(options.active)) return false
    if (dragIndex.value != null) {
      const index = dragIndex.value
      const moved = points.value[index]
      const start = dragStart.value
      if (moved && (!start || Math.hypot(point.x - start.x, point.y - start.y) * pixelsPerUnit() >= ANNOTATION_POLY_POINT_DRAG_THRESHOLD_PX)) {
        dragStart.value = null
        const candidate = points.value.map((item, i) => i === index ? { ...item, x: point.x, y: point.y } : item)
        // 自交/退化保持上一个有效位置；越出空间则撤回整次拖动并恢复按下时的点位。
        if (ringValid(candidate)) {
          const problem = candidate.length >= 3 ? options.dragProblem?.(candidate) : null
          if (problem) {
            const origin = dragOrigin.value
            if (origin) { moved.x = origin.x; moved.y = origin.y }
            clearDrag()
            hoverIndex.value = null
            options.onDragProblem?.(problem)
          } else {
            moved.x = point.x
            moved.y = point.y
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
