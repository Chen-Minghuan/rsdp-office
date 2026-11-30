import type { ModuleProductCandidate, ModuleRecommendation } from '~/types/moduleRecommendation'
import { applyModuleProductSelection } from '~/utils/moduleProductSelection'

export interface ModuleProductBindingInput {
  zoneId: () => string
  targetIds: () => string[]
  rspuId: () => string
  variantId: () => string
  productName?: () => string
}

/**
 * 商品详情页的「选择该商品」：先向服务端核验当前房间与目标模块，
 * 再按规格匹配候选并写回画布，复用产品选型的模块选品接口与写回逻辑。
 */
export function useModuleProductBinding(input: ModuleProductBindingInput) {
  const store = useOfficeStore()
  const api = useOfficeApi()
  const saveRecommendationDraft = useRecommendationDraft()

  const loading = ref(false)
  const applying = ref(false)
  const error = ref('')
  const recommendation = ref<ModuleRecommendation | null>(null)

  const targetItems = computed(() => {
    const ids = new Set(input.targetIds())
    const zoneId = input.zoneId()
    return zoneId ? store.furnitureForZone(zoneId).filter(item => ids.has(item.id)) : []
  })
  const layoutReady = computed(() => {
    const ids = input.targetIds()
    return ids.length > 0 && targetItems.value.length === ids.length && targetItems.value.every(item => item.layoutConfirmed)
  })

  function failureMessage(failure: unknown) {
    const data = (failure as { data?: { message?: string } } | null)?.data
    return data?.message || (failure instanceof Error ? failure.message : '请求失败，请重试')
  }

  async function prepare() {
    if (loading.value) return recommendation.value
    loading.value = true
    error.value = ''
    recommendation.value = null
    try {
      const zoneId = input.zoneId()
      const targetIds = input.targetIds()
      if (!zoneId || !targetIds.length) throw new Error('未选择要填入的家具位置')
      if (!layoutReady.value) throw new Error('当前空间排版尚未确认，请先回到产品选型确认排版。')
      await saveRecommendationDraft()
      const revision = store.canvasRevision
      const response = await api.recommendModule({ zoneId, moduleId: targetIds[0]!, canvasRevision: revision, allowRotation: true })
      if (!response || response.canvasRevision !== revision || response.zoneId !== zoneId || !Array.isArray(response.candidates)) {
        throw new Error('商品推荐接口尚未就绪，请启动最新后端')
      }
      recommendation.value = response
      return response
    } catch (failure) {
      error.value = failureMessage(failure)
      return null
    } finally {
      loading.value = false
    }
  }

  /** 规格优先；服务端候选未带变体标识时才回退到 RSPU / 商品名。 */
  function matchingCandidates() {
    const list = recommendation.value?.candidates ?? []
    const variantId = input.variantId()
    const rspuId = input.rspuId()
    const name = input.productName?.() || ''
    if (variantId) {
      const byVariant = list.filter(candidate => candidate.product.variantId === variantId || candidate.product.id === variantId)
      if (byVariant.length) return byVariant
      // 候选能区分变体却没有命中时，不能静默换成同 RSPU 的其他规格。
      if (list.some(candidate => !!candidate.product.variantId)) return []
    }
    return list.filter(candidate => (!!rspuId && (candidate.product.rspuId === rspuId || candidate.product.id === rspuId))
      || (!!name && candidate.product.name === name))
  }

  async function choose(candidate: ModuleProductCandidate) {
    const current = recommendation.value
    if (!current || applying.value) return false
    if (candidate.product.price <= 0) {
      error.value = '该规格待报价，暂不可选择'
      return false
    }
    if (current.canvasRevision !== store.canvasRevision) {
      error.value = '布局已变化，请重新选择商品'
      return false
    }
    applying.value = true
    error.value = ''
    try {
      const targets = input.targetIds()
      const response = await api.selectModuleProduct({
        zoneId: current.zoneId,
        moduleId: current.moduleId,
        canvasRevision: current.canvasRevision,
        allowRotation: true,
        productId: candidate.product.id,
        applyToSameModules: targets.length > 1,
        targetIds: targets,
      })
      if (!response?.canvas || !Array.isArray(response.cartItems)) throw new Error('保存结果无效，请重新读取')
      applyModuleProductSelection(store, response)
      return true
    } catch (failure) {
      error.value = failureMessage(failure)
      return false
    } finally {
      applying.value = false
    }
  }

  return { loading, applying, error, recommendation, layoutReady, targetItems, prepare, matchingCandidates, choose }
}
