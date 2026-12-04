import type { ModuleProductSelectionContext } from '~/utils/moduleProductSelection'
import { applyModuleProductSelection } from '~/utils/moduleProductSelection'

interface ModuleProductBindingTarget {
  floorId: string
  zoneId: string
  targetIds: string[]
  rspuId?: string
  variantId: string
}

const staleMessage = '楼层或方案已变化，本次选品结果未写入当前楼层，请重新进入选品。'

export function useModuleProductBinding() {
  const store = useOfficeStore()
  const workspace = useWorkspaceStore()
  const api = useOfficeApi()
  const saveRecommendationDraft = useRecommendationDraft()
  const error = ref('')

  function contextMatches(expected: ModuleProductSelectionContext) {
    return workspace.currentFloorId === expected.floorId
      && store.workspaceId === expected.floorId
      && store.canvasRevision === expected.canvasRevision
      && store.schemeToken === expected.schemeToken
  }

  async function bind({ floorId, zoneId, targetIds, rspuId, variantId }: ModuleProductBindingTarget) {
    error.value = ''
    try {
      const expected: ModuleProductSelectionContext = {
        floorId, canvasRevision: store.canvasRevision, schemeToken: store.schemeToken,
      }
      if (!store.initialized || !contextMatches(expected)) throw new Error(staleMessage)

      const moduleId = targetIds[0]
      const itemIds = new Set(store.furnitureForZone(zoneId).map(item => item.id))
      if (!moduleId || !targetIds.every(id => itemIds.has(id))) {
        throw new Error('当前家具位置已变化，请从产品选型重新进入')
      }
      if (!store.layoutConfirmedForZone(zoneId)) throw new Error('当前空间排版尚未确认，请先回到产品选型确认排版。')

      await saveRecommendationDraft(floorId)
      if (!contextMatches(expected)) throw new Error(staleMessage)

      // 模块选品接口在同一事务内核验选定规格、权限、尺寸和方案版本，再写回画布。
      const response = await api.selectModuleProduct({
        zoneId, moduleId, canvasRevision: expected.canvasRevision, allowRotation: true,
        rspuId, productId: variantId, applyToSameModules: targetIds.length > 1, targetIds,
      }, expected)
      if (!contextMatches(expected)) throw new Error(staleMessage)
      if (response?.canvas?.projectId !== floorId || !Array.isArray(response.cartItems)) {
        throw new Error('保存结果无效，请重新读取')
      }
      if (!applyModuleProductSelection(store, response, expected)) throw new Error(staleMessage)
      return true
    } catch (failure) {
      const response = (failure as { data?: { message?: string } } | null)?.data
      error.value = response?.message || (failure instanceof Error ? failure.message : '请求失败，请重试')
      return false
    }
  }

  return { bind, error }
}
