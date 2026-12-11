import { computed, reactive } from 'vue'

export type NotifyType = 'success' | 'error' | 'warning' | 'info'
export type NotifyDisplayPlacement = 'top' | 'canvas-center'

export type NotifyAnchor =
  | PointerEvent
  | MouseEvent
  | HTMLElement
  | { x: number; y: number }
  | 'top-center'
  | 'review-bottom'
  | undefined

export interface NotifyOptions {
  message: string
  type?: NotifyType
  anchor?: NotifyAnchor
  /** 毫秒；0 = 不自动消失。缺省按 type 分级 */
  duration?: number
  /** 同 scope 的新提示替换旧提示 */
  scopeId?: string
  /** 默认进入页面顶部结果栏；复核失败可单独放到画布中央 */
  placement?: NotifyDisplayPlacement
  /** 透传到 toast 元素，供 e2e 定位 */
  testid?: string
  /** 透传额外 class，供既有 e2e 选择器兼容 */
  className?: string
}

export interface NotifyItem {
  id: string
  message: string
  type: NotifyType
  anchor: NotifyAnchor
  duration: number
  scopeId: string
  placement: NotifyDisplayPlacement
  testid?: string
  className?: string
}

const DEFAULT_DURATION: Record<NotifyType, number> = {
  success: 4000,
  info: 5000,
  warning: 8000,
  error: 10000,
}

const MAX_VISIBLE = 2

interface NotifyState {
  items: NotifyItem[]
  /** 'review-bottom' 锚点由 SpaceReview 注册画布容器矩形，供定位换算 */
  reviewRect: { left: number; top: number; width: number; height: number } | null
  /** 已永久关闭的画布引导（按文案记忆） */
  dismissedGuidance: string[]
}

const state = reactive<NotifyState>({ items: [], reviewRect: null, dismissedGuidance: [] })
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const remaining = new Map<string, number>()
const startedAt = new Map<string, number>()
let seq = 0
let guidanceLoaded = false

const GUIDANCE_KEY = 'canvas-guidance-dismissed'

function loadGuidance() {
  if (guidanceLoaded) return
  guidanceLoaded = true
  try {
    const raw = localStorage.getItem(GUIDANCE_KEY)
    if (raw) state.dismissedGuidance = JSON.parse(raw)
  } catch { /* 忽略损坏数据 */ }
}

export function useNotify() {
  function dismiss(id: string) {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
    remaining.delete(id)
    startedAt.delete(id)
    const index = state.items.findIndex(item => item.id === id)
    if (index >= 0) state.items.splice(index, 1)
  }

  function notify(opts: NotifyOptions): string {
    const type = opts.type ?? 'info'
    const id = `notify-${++seq}`
    const duration = opts.duration ?? DEFAULT_DURATION[type]
    const item: NotifyItem = {
      id,
      message: opts.message,
      type,
      anchor: opts.anchor,
      duration,
      scopeId: opts.scopeId ?? '',
      placement: opts.placement ?? 'top',
      testid: opts.testid,
      className: opts.className,
    }
    if (item.scopeId) {
      const existing = state.items.find(entry => entry.scopeId === item.scopeId)
      if (existing) dismiss(existing.id)
    }
    state.items.push(item)
    while (state.items.length > MAX_VISIBLE) dismiss(state.items[0].id)
    if (duration > 0) {
      remaining.set(id, duration)
      startedAt.set(id, Date.now())
      timers.set(id, setTimeout(() => dismiss(id), duration))
    }
    return id
  }

  function dismissScope(scopeId: string) {
    for (const item of [...state.items]) {
      if (item.scopeId === scopeId) dismiss(item.id)
    }
  }

  function pause(id: string) {
    const timer = timers.get(id)
    if (!timer) return
    clearTimeout(timer)
    timers.delete(id)
    const left = (remaining.get(id) ?? 0) - (Date.now() - (startedAt.get(id) ?? Date.now()))
    remaining.set(id, Math.max(left, 400))
  }

  function resume(id: string) {
    if (timers.has(id) || !remaining.has(id)) return
    const left = remaining.get(id) ?? 0
    startedAt.set(id, Date.now())
    timers.set(id, setTimeout(() => dismiss(id), left))
  }

  function registerReviewRect(rect: NotifyState['reviewRect']) {
    state.reviewRect = rect
  }

  function dismissGuidance(text: string) {
    loadGuidance()
    if (state.dismissedGuidance.includes(text)) return
    state.dismissedGuidance.push(text)
    try { localStorage.setItem(GUIDANCE_KEY, JSON.stringify(state.dismissedGuidance)) } catch { /* 存储不可用时仅本会话生效 */ }
  }

  function isGuidanceDismissed(text: string): boolean {
    loadGuidance()
    return state.dismissedGuidance.includes(text)
  }

  return {
    items: computed(() => [...state.items]),
    reviewRect: computed(() => state.reviewRect),
    notify,
    dismiss,
    dismissScope,
    pause,
    resume,
    registerReviewRect,
    dismissGuidance,
    isGuidanceDismissed,
  }
}
