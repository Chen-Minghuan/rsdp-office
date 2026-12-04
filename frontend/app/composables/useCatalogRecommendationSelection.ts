import type { ModuleRecommendation } from '~/types/moduleRecommendation'

/**
 * 在选品上下文中，详情页共享「当前目标家具」的框式推荐结果，
 * 让「选择该商品」只针对推荐链路里验证过的规格生效。
 */
export function useCatalogRecommendationSelection() {
  const route = useRoute()
  const active = computed(() => route.query.selectFor === '1')

  const { targetIds, activeSlot, ready: selectionReady, ensureCanvas } = useCatalogSelection()
  const store = useOfficeStore()
  const api = useOfficeApi()
  const saveRecommendationDraft = useRecommendationDraft()

  const recommendation = ref<ModuleRecommendation | null>(null)
  const loading = ref(false)
  const error = ref('')
  let sequence = 0

  const moduleId = computed(() => targetIds.value[0] || '')

  watch([active, selectionReady, activeSlot, moduleId], async ([isActive, isReady, slot]) => {
    if (!import.meta.client) return
    if (!isActive) {
      sequence++
      recommendation.value = null
      error.value = ''
      return
    }
    if (!isReady) {
      await ensureCanvas()
      return
    }
    if (!slot) return
    const ticket = ++sequence
    const currentModuleId = moduleId.value
    const floorId = store.workspaceId
    const revision = store.canvasRevision
    loading.value = true
    error.value = ''
    recommendation.value = null
    try {
      await saveRecommendationDraft(floorId)
      if (ticket !== sequence) return
      const result = await api.recommendModule({
        zoneId: slot.items[0]!.zoneId,
        moduleId: currentModuleId,
        canvasRevision: revision,
        allowRotation: true,
      }, floorId)
      if (ticket !== sequence) return
      recommendation.value = result
    } catch (failure) {
      if (ticket !== sequence) return
      error.value = (failure as { data?: { message?: string }; message?: string })?.data?.message
        || (failure instanceof Error ? failure.message : '加载适配推荐失败')
    } finally {
      if (ticket === sequence) loading.value = false
    }
  }, { immediate: true })

  return {
    active,
    moduleId,
    recommendation,
    loading,
    error,
  }
}
