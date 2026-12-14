import type { ModuleRecommendation } from '~/types/moduleRecommendation'

/**
 * 在选品上下文中，详情页共享「当前目标家具」的框式推荐结果，
 * 让「选择该商品」只针对推荐链路里验证过的规格生效。
 */
export function useCatalogRecommendationSelection() {
  const { active, floorId, zoneId, targetIds, activeSlot, ready: selectionReady, ensureCanvas } = useCatalogSelection()
  const store = useOfficeStore()
  const api = useOfficeApi()
  const loadRecommendationRevision = useRecommendationDraft({ reuseSaved: true })

  const recommendation = ref<ModuleRecommendation | null>(null)
  const loading = ref(false)
  const error = ref('')
  let sequence = 0

  const moduleId = computed(() => targetIds.value[0] || '')

  const selectionKey = computed(() => JSON.stringify([active.value, floorId.value, zoneId.value, moduleId.value,
    selectionReady.value, !!activeSlot.value, store.workspaceId, store.canvasRevision, store.schemeToken]))

  watch(selectionKey, async (key) => {
    if (!import.meta.client) return
    const ticket = ++sequence
    const isCurrent = () => ticket === sequence && selectionKey.value === key
    recommendation.value = null
    error.value = ''
    loading.value = false
    if (!active.value) return
    if (!selectionReady.value) {
      await ensureCanvas()
      return
    }
    if (store.workspaceId !== floorId.value || !activeSlot.value) return

    const currentFloor = floorId.value
    const currentZone = zoneId.value
    const currentModuleId = moduleId.value
    loading.value = true
    try {
      const revision = await loadRecommendationRevision(currentFloor)
      if (!isCurrent()) return
      const result = await api.recommendModule({
        zoneId: currentZone,
        moduleId: currentModuleId,
        canvasRevision: revision,
        allowRotation: true,
      }, currentFloor)
      if (isCurrent()) recommendation.value = result
    } catch (failure) {
      if (!isCurrent()) return
      error.value = (failure as { data?: { message?: string }; message?: string })?.data?.message
        || (failure instanceof Error ? failure.message : '加载适配推荐失败')
    } finally {
      if (isCurrent()) loading.value = false
    }
  }, { immediate: true })
  onScopeDispose(() => { sequence++ })

  return {
    active,
    moduleId,
    recommendation,
    loading,
    error,
  }
}
