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
  const active = computed(() => queryText('selectFor') === '1' && !!zoneId.value && targetIds.value.length > 0)

  const ready = ref(false)
  const loadError = ref('')
  let pending: Promise<boolean> | null = null

  const slots = computed(() => zoneId.value && store.workspaceId === floorId.value
    ? catalogSelectionSlots(store.furnitureForZone(zoneId.value), store.products)
    : [])
  const activeSlot = computed(() => slots.value.find(slot => sameSlotTargets(slot, targetIds.value)) || null)

  async function ensureCanvas(): Promise<boolean> {
    if (!import.meta.client) return false
    if (!active.value || !floorId.value) return false
    if (store.initialized && store.workspaceId === floorId.value) {
      ready.value = true
      loadError.value = ''
      return true
    }
    if (pending) return pending
    pending = (async () => {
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
        const floor = workspace.projects.flatMap(project => project.floors).find(item => item.floorId === floorId.value)
        if (!floor) throw new Error('未找到选品对应楼层，请从产品选型重新进入')
        if (workspace.currentFloorId !== floor.floorId) workspace.selectFloorContext(floor.floorId)
        if (!(store.initialized && store.workspaceId === floor.floorId)) await store.activateFloor(floor.floorId)
        ready.value = store.initialized && store.workspaceId === floor.floorId
        if (!ready.value) throw new Error('选品清单加载失败，请从产品选型重新进入')
        loadError.value = ''
        return true
      } catch (failure) {
        ready.value = false
        loadError.value = failure instanceof Error ? failure.message : '选品清单加载失败'
        return false
      } finally {
        pending = null
      }
    })()
    return pending
  }

  function slotQuery(slot: CatalogSelectionSlot) {
    return catalogSelectionQuery(slot, { floorId: floorId.value, zoneId: zoneId.value })
  }

  function selectSlot(slot: CatalogSelectionSlot) {
    const query = { ...route.query, ...slotQuery(slot) }
    // 点击槽位切换品类时清空旧关键词，与普通商品库“清空条件”保持一致。
    delete query.search
    return router.replace({ path: route.path, query })
  }

  function productLinkQuery(targetIdsOverride?: string[]) {
    const ids = targetIdsOverride?.length ? targetIdsOverride : targetIds.value
    const query: Record<string, string> = {
      selectFor: '1',
      zoneId: zoneId.value,
      targetIds: ids.join(','),
    }
    if (floorId.value) query.floorId = floorId.value
    if (category.value) query.category = category.value
    if (search.value) query.search = search.value
    return query
  }

  /** 分类筛选以 URL 为准；清空时移除参数，避免详情页返回后恢复旧分类。 */
  function setCategoryFilter(value: string) {
    const query = { ...route.query }
    if (value) query.category = value
    else delete query.category
    return router.replace({ path: route.path, query })
  }

  /** 搜索关键词以 URL 为准，详情页返回后仍可恢复，与分类筛选同机制。 */
  function setSearchFilter(value: string) {
    const query = { ...route.query }
    if (value) query.search = value
    else delete query.search
    return router.replace({ path: route.path, query })
  }

  /** 一次替换同时写分类与关键词，避免连续 replace 相互覆盖。 */
  function setSelectionFilters(categoryValue: string, searchValue: string) {
    const query = { ...route.query }
    if (categoryValue) query.category = categoryValue
    else delete query.category
    if (searchValue) query.search = searchValue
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
    search,
    active,
    ready,
    loadError,
    slots,
    activeSlot,
    ensureCanvas,
    selectSlot,
    productLinkQuery,
    setCategoryFilter,
    setSearchFilter,
    setSelectionFilters,
    backToScheme,
  }
}
