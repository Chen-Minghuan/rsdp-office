import type { ModuleProductCandidate, ModuleRecommendation } from '~/types/moduleRecommendation'
import type { ModuleProductSelectionContext } from '~/utils/moduleProductSelection'
import { applyModuleProductSelection } from '~/utils/moduleProductSelection'

export interface ModuleProductBindingInput {
  floorId: () => string
  zoneId: () => string
  targetIds: () => string[]
  rspuId: () => string
  variantId: () => string
  productName?: () => string
}

const STALE_MESSAGE = '楼层或方案已变化，本次选品结果未写入当前楼层，请重新进入选品。'

/**
 * 商品详情页的「选择该商品」：先向服务端核验当前房间与目标模块，
 * 再按规格匹配候选并写回画布，复用产品选型的模块选品接口与写回逻辑。
 * 发起时固定楼层、修订号和方案 token，迟到响应不得写进切层后的画布。
 */
export function useModuleProductBinding(input: ModuleProductBindingInput) {
  const store = useOfficeStore()
  const api = useOfficeApi()
  const saveRecommendationDraft = useRecommendationDraft()

  const loading = ref(false)
  const applying = ref(false)
  const error = ref('')
  const recommendation = ref<ModuleRecommendation | null>(null)
  const context = ref<ModuleProductSelectionContext | null>(null)

  function targetItemsFor(zoneId: string, ids: string[]) {
    const idSet = new Set(ids)
    return zoneId ? store.furnitureForZone(zoneId).filter(item => idSet.has(item.id)) : []
  }
  function layoutReadyFor(zoneId: string, ids: string[]) {
    const items = targetItemsFor(zoneId, ids)
    return ids.length > 0 && items.length === ids.length && items.every(item => item.layoutConfirmed)
  }

  const targetItems = computed(() => targetItemsFor(input.zoneId(), input.targetIds()))
  const layoutReady = computed(() => layoutReadyFor(input.zoneId(), input.targetIds()))

  function failureMessage(failure: unknown) {
    const data = (failure as { data?: { message?: string } } | null)?.data
    return data?.message || (failure instanceof Error ? failure.message : '请求失败，请重试')
  }

  /** 发起选品时固定楼层和方案版本，后续请求与写回都只认这份上下文。 */
  function captureContext(): ModuleProductSelectionContext {
    const floorId = input.floorId()
    const zoneId = input.zoneId()
    const targetIds = [...input.targetIds()]
    if (!floorId) throw new Error('未找到选品所在楼层，请重新进入选品')
    if (!zoneId || !targetIds.length) throw new Error('未选择要填入的家具位置')
    if (!store.initialized || store.workspaceId !== floorId) throw new Error('当前楼层已切换，请回到原楼层重新选品')
    if (!layoutReadyFor(zoneId, targetIds)) throw new Error('当前空间排版尚未确认，请先回到产品选型确认排版。')
    return { floorId, zoneId, targetIds, canvasRevision: store.canvasRevision, schemeToken: store.schemeToken }
  }

  function contextMatches(expected: ModuleProductSelectionContext) {
    return store.workspaceId === expected.floorId
      && store.canvasRevision === expected.canvasRevision
      && store.schemeToken === expected.schemeToken
  }

  function invalidate() {
    error.value = STALE_MESSAGE
    recommendation.value = null
    context.value = null
  }

  async function prepare() {
    if (loading.value) return recommendation.value
    loading.value = true
    error.value = ''
    recommendation.value = null
    try {
      const expected = captureContext()
      context.value = expected
      await saveRecommendationDraft(expected.floorId)
      if (!contextMatches(expected)) {
        invalidate()
        return null
      }
      const response = await api.recommendModule({
        zoneId: expected.zoneId,
        moduleId: expected.targetIds[0]!,
        canvasRevision: expected.canvasRevision,
        allowRotation: true,
      }, expected.floorId)
      if (!contextMatches(expected)) {
        invalidate()
        return null
      }
      if (!response || response.canvasRevision !== expected.canvasRevision || response.zoneId !== expected.zoneId || !Array.isArray(response.candidates)) {
        throw new Error('商品推荐接口尚未就绪，请启动最新后端')
      }
      recommendation.value = response
      return response
    } catch (failure) {
      error.value = failureMessage(failure)
      recommendation.value = null
      context.value = null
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
    const current = context.value
    if (!current || !recommendation.value || applying.value) return false
    if (candidate.product.price <= 0) {
      error.value = '该规格待报价，暂不可选择'
      return false
    }
    if (!contextMatches(current) || recommendation.value.canvasRevision !== current.canvasRevision) {
      invalidate()
      return false
    }
    applying.value = true
    error.value = ''
    try {
      const response = await api.selectModuleProduct({
        zoneId: current.zoneId,
        moduleId: current.targetIds[0]!,
        canvasRevision: current.canvasRevision,
        allowRotation: true,
        productId: candidate.product.id,
        applyToSameModules: current.targetIds.length > 1,
        targetIds: current.targetIds,
      }, { floorId: current.floorId, schemeToken: current.schemeToken })
      if (!contextMatches(current)) {
        invalidate()
        return false
      }
      if (!response?.canvas || !Array.isArray(response.cartItems)) throw new Error('保存结果无效，请重新读取')
      if (!applyModuleProductSelection(store, response, current)) {
        invalidate()
        return false
      }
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
