const CANVAS_HINTS_HIDDEN_KEY = 'rsdp-office:canvas-hints-hidden'

/** 画布操作提醒的全局显隐偏好；Toolbar 与 Board 通过 useState 即时同步。 */
export function useCanvasHintsVisibility() {
  const hidden = useState<boolean>('canvas-hints-hidden', () => false)
  const initialized = useState<boolean>('canvas-hints-visibility-initialized', () => false)

  function init() {
    if (initialized.value || !import.meta.client) return
    initialized.value = true
    try {
      hidden.value = localStorage.getItem(CANVAS_HINTS_HIDDEN_KEY) !== null
    } catch {}
  }

  function setHidden(value: boolean) {
    hidden.value = value
    if (!import.meta.client) return
    try {
      if (value) localStorage.setItem(CANVAS_HINTS_HIDDEN_KEY, '1')
      else localStorage.removeItem(CANVAS_HINTS_HIDDEN_KEY)
    } catch {}
  }

  function toggleHidden() {
    setHidden(!hidden.value)
  }

  onMounted(init)
  return { hidden, setHidden, toggleHidden }
}
