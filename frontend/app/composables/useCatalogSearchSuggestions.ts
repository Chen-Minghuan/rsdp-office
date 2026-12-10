/** 商品搜索联想词：输入防抖、请求取消和键盘高亮状态。 */
export function useCatalogSearchSuggestions(scope: 'catalog' | 'local') {
  const api = useOfficeApi()
  const items = ref<string[]>([])
  const open = ref(false)
  const activeIndex = ref(-1)
  const loading = ref(false)
  let request = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancelTimer() {
    if (timer) clearTimeout(timer)
    timer = undefined
  }

  function cancel() {
    cancelTimer()
    request++
    loading.value = false
  }

  function close() {
    cancel()
    items.value = []
    open.value = false
    activeIndex.value = -1
  }

  function reset() {
    close()
  }

  function schedule(search: string, category = '', color = '') {
    close()
    timer = setTimeout(() => {
      timer = undefined
      void load(search, category, color)
    }, 180)
  }

  async function load(search: string, category = '', color = '') {
    const current = ++request
    loading.value = true
    try {
      const values = await api.browseProductSuggestions({ search, category, color, includeShared: scope === 'catalog' })
      if (current !== request) return
      items.value = values
      open.value = values.length > 0
      const query = search.trim().toLowerCase()
      activeIndex.value = scope === 'local' && query ? values.findIndex(value => value.toLowerCase().includes(query)) : -1
    } catch {
      if (current === request) {
        items.value = []
        open.value = false
      }
    } finally {
      if (current === request) loading.value = false
    }
  }

  function move(step: number) {
    if (!open.value || !items.value.length) return
    if (activeIndex.value < 0) activeIndex.value = step > 0 ? 0 : items.value.length - 1
    else activeIndex.value = (activeIndex.value + step + items.value.length) % items.value.length
  }

  function current() {
    return open.value && activeIndex.value >= 0 ? items.value[activeIndex.value] ?? null : null
  }

  onBeforeUnmount(cancel)

  return { items, open, activeIndex, loading, schedule, load, close, reset, move, current }
}
