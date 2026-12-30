import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'

type WidthLimit = number | (() => number)

interface HorizontalPanelResizeOptions {
  /** 左栏向右拖会增宽，右栏向左拖会增宽。 */
  side: 'left' | 'right'
  width: Ref<number>
  panel: Ref<HTMLElement | null>
  minWidth: WidthLimit
  /** 最终上限还会受当前视口一半约束。 */
  maxWidth?: WidthLimit
  /** 视口宽度大于此值才显示并启用手柄。 */
  viewportBreakpoint?: number
  enabled?: Ref<boolean>
}

/** 空间编辑与产品库共用的横向侧栏拖拽：指针捕获、键盘步进和清理规则保持一致。 */
export function useHorizontalPanelResize(options: HorizontalPanelResizeOptions) {
  const viewportWidth = ref(0)
  const resizing = ref(false)
  const breakpoint = options.viewportBreakpoint ?? 1024
  const minWidth = computed(() => Math.max(0, resolveLimit(options.minWidth)))
  const maxWidth = computed(() => {
    const viewportLimit = viewportWidth.value ? Math.floor(viewportWidth.value / 2) : minWidth.value
    const configuredLimit = options.maxWidth == null ? viewportLimit : resolveLimit(options.maxWidth)
    return Math.max(minWidth.value, Math.min(viewportLimit, Math.round(configuredLimit)))
  })
  const canResize = computed(() => viewportWidth.value > breakpoint && (options.enabled?.value ?? true))
  let resizeState: {
    pointerId: number
    handle: HTMLElement
    startX: number
    startWidth: number
    cursor: string
    userSelect: string
  } | null = null

  function resolveLimit(limit: WidthLimit) {
    return typeof limit === 'function' ? limit() : limit
  }

  function clampWidth(width: number) {
    return Math.min(maxWidth.value, Math.max(minWidth.value, Math.round(width)))
  }

  function startResize(event: PointerEvent) {
    const handle = event.currentTarget
    const panel = options.panel.value
    if (event.button !== 0 || !canResize.value || !panel || resizeState || !(handle instanceof HTMLElement)) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    resizeState = {
      pointerId: event.pointerId,
      handle,
      startX: event.clientX,
      startWidth: panel.getBoundingClientRect().width,
      cursor: document.body.style.cursor,
      userSelect: document.body.style.userSelect,
    }
    resizing.value = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  function moveResize(event: PointerEvent) {
    if (!resizeState || event.pointerId !== resizeState.pointerId) return
    const delta = event.clientX - resizeState.startX
    options.width.value = clampWidth(resizeState.startWidth + (options.side === 'left' ? delta : -delta))
  }

  function endResize(event: PointerEvent) {
    if (event.pointerId === resizeState?.pointerId) stopResize()
  }

  function stopResize() {
    const start = resizeState
    if (!start) return
    // 先清状态再释放捕获，lostpointercapture 不会重复进入清理。
    resizeState = null
    resizing.value = false
    document.body.style.cursor = start.cursor
    document.body.style.userSelect = start.userSelect
    if (start.handle.hasPointerCapture(start.pointerId)) start.handle.releasePointerCapture(start.pointerId)
  }

  function onResizeKeydown(event: KeyboardEvent) {
    if (!canResize.value) return
    const step = event.shiftKey ? 48 : 16
    const current = options.panel.value?.getBoundingClientRect().width ?? options.width.value
    let next: number
    if (event.key === 'ArrowLeft') next = current + (options.side === 'right' ? step : -step)
    else if (event.key === 'ArrowRight') next = current + (options.side === 'right' ? -step : step)
    else if (event.key === 'Home') next = minWidth.value
    else if (event.key === 'End') next = maxWidth.value
    else return
    event.preventDefault()
    options.width.value = clampWidth(next)
  }

  function onWindowResize() {
    viewportWidth.value = window.innerWidth
    options.width.value = clampWidth(options.width.value)
  }

  watch(canResize, available => {
    if (!available) stopResize()
  }, { flush: 'sync' })
  watch([minWidth, maxWidth], () => {
    options.width.value = clampWidth(options.width.value)
  })

  onMounted(() => {
    onWindowResize()
    window.addEventListener('resize', onWindowResize)
    window.addEventListener('blur', stopResize)
  })
  onBeforeUnmount(() => {
    stopResize()
    window.removeEventListener('resize', onWindowResize)
    window.removeEventListener('blur', stopResize)
  })

  return {
    canResize,
    resizing,
    minWidth,
    maxWidth,
    clampWidth,
    startResize,
    moveResize,
    endResize,
    stopResize,
    onResizeKeydown,
  }
}
