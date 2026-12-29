import type { CatalogSelectionSlot } from '~/utils/catalogSelection'
import { catalogSelectionQuery, catalogSelectionSlots, sameSlotTargets } from '~/utils/catalogSelection'
import { productSchemeRoute } from '~/utils/projectBenchRoutes'

/**
 * 商品库选品的 URL 上下文：产品选型 → 商品库 → 商品详情共用同一组 query。
 * 画布数据按需加载当前楼层，保证刷新商品库后底部选品栏仍能显示真实槽位与已选商品。
 */
export function useCatalogSelection() {
  const route = useRoute()
  const router = useRouter()
  const store = useOfficeStore()
  const workspace = useWorkspaceStore()

  const queryText = (key: string) => typeof route.query[key] === 'string' ? String(route.query[key]) : ''
  const floorId = computed(() => queryText('floorId') || workspace.currentFloorId)
  const zoneId = computed(() => queryText('zoneId'))
  const targetIds = computed(() => queryText('targetIds').split(',').map(id => id.trim()).filter(Boolean))
  const category = computed(() => queryText('category'))
  const search = computed(() => queryText('search'))
  const catalogMode = computed(() => queryText('catalogMode') === 'browse' || category.value || search.value ? 'browse' : 'recommendation')
  const requested = computed(() => queryText('selectFor') === '1')
  const active = computed(() => requested.value && !!zoneId.value && targetIds.value.length > 0)

  const loadedFloorId = ref('')
  const ready = computed(() => !!floorId.value && loadedFloorId.value === floorId.value)
  const loadError = ref('')
  let pending: Promise<boolean> | null = null
  let pendingFloor = ''

  const slots = computed(() => zoneId.value && store.workspaceId === floorId.value
    ? catalogSelectionSlots(store.furnitureForZone(zoneId.value), store.products)
    : [])
  const activeSlot = computed(() => slots.value.find(slot => sameSlotTargets(slot, targetIds.value)) || null)

  async function ensureCanvas(): Promise<boolean> {
    if (!import.meta.client) return false
    if (!active.value) return false
    const requestedFloor = queryText('floorId')
    const isCurrent = () => active.value && queryText('floorId') === requestedFloor
    if (pending) {
      if (pendingFloor === requestedFloor) return pending
      await pending
      return isCurrent() && await ensureCanvas()
    }
    if (floorId.value && store.initialized && store.workspaceId === floorId.value && store.apiReady) {
      if (store.catalogStatus === 'idle') void store.loadProductCatalog()
      loadedFloorId.value = floorId.value
      loadError.value = ''
      return true
    }
    loadedFloorId.value = ''
    loadError.value = ''
    pendingFloor = requestedFloor
    pending = Promise.resolve().then(async () => {
      try {
        // 应用外壳可能正在初始化项目列表，等待同一轮初始化结束再定位楼层。
        if (!workspace.initialized) {
          await workspace.init()
          if (!workspace.initialized && workspace.loading) {
            await new Promise<void>(resolve => {
              const stop = watch(() => workspace.loading, loading => { if (!loading) { stop(); resolve() } })
              if (!workspace.loading) { stop(); resolve() }
            })
          }
        }
        if (!isCurrent()) return false
        const floor = workspace.projects.flatMap(project => project.floors).find(item => item.floorId === floorId.value)
        if (!floor) throw new Error('未找到选品对应楼层，请从产品选型重新进入')
        if (workspace.currentFloorId !== floor.floorId) workspace.selectFloorContext(floor.floorId)
        if (!(store.initialized && store.workspaceId === floor.floorId)) await store.activateFloor(floor.floorId)
        if (!isCurrent() || floorId.value !== floor.floorId) return false
        if (!store.initialized || store.workspaceId !== floor.floorId || !store.apiReady) {
          throw new Error('选品清单加载失败，请刷新页面或从产品选型重新进入')
        }
        loadedFloorId.value = floor.floorId
        return true
      } catch (failure) {
        if (isCurrent()) loadError.value = failure instanceof Error ? failure.message : '选品清单加载失败'
        return false
      } finally {
        pending = null
      }
    })
    return pending
  }

  function slotQuery(slot: CatalogSelectionSlot) {
    return catalogSelectionQuery(slot, { floorId: floorId.value, zoneId: zoneId.value })
  }

  function selectSlot(slot: CatalogSelectionSlot) {
    return router.replace({ path: route.path, query: { ...route.query, catalogMode: undefined, category: undefined, search: undefined, ...slotQuery(slot) } })
  }

  function productLinkQuery(targetIdsOverride?: string[], browsing = { mode: catalogMode.value, category: category.value, search: search.value }) {
    const ids = targetIdsOverride?.length ? targetIdsOverride : targetIds.value
    const query: Record<string, string> = {
      selectFor: '1',
      zoneId: zoneId.value,
      targetIds: ids.join(','),
    }
    if (floorId.value) query.floorId = floorId.value
    if (browsing.mode === 'browse') {
      query.catalogMode = 'browse'
      if (browsing.search) query.search = browsing.search
      if (browsing.category) query.category = browsing.category
    }
    return query
  }

  /** 详情返回时恢复已提交的关键词和分类。 */
  function setBrowseFilters(value: string, keyword: string, mode: 'browse' | 'recommendation' = 'browse') {
    const query = { ...route.query }
    if (mode === 'browse') query.catalogMode = 'browse'
    else delete query.catalogMode
    if (value) query.category = value
    else delete query.category
    if (keyword) query.search = keyword
    else delete query.search
    return router.replace({ path: route.path, query })
  }

  function backToScheme() {
    return router.push(productSchemeRoute(floorId.value, zoneId.value))
  }

  return {
    floorId,
    zoneId,
    targetIds,
    category,
    catalogMode,
    search,
    requested,
    active,
    ready,
    loadError,
    slots,
    activeSlot,
    ensureCanvas,
    selectSlot,
    productLinkQuery,
    setBrowseFilters,
    backToScheme,
  }
}
