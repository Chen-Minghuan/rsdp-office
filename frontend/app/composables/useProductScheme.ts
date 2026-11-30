import type { BundleItem, ProductBundle, ProposalConfirmation, RoomSchemeState, SchemeSlot } from '~/types/productScheme'
import type { RenderPreview } from '~/types/renderPreview'
import type { ImportedProduct } from '~/types/imported-products'
import type { FavoriteSelectionScope } from '~/types/favorites'
import { localCatalogProduct } from '~/utils/localCatalogProduct'
import { productBundleError } from '~/utils/productBundleError'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'

export function useProductScheme(active: Ref<boolean>) {
  const store = useOfficeStore()
  const workspace = useWorkspaceStore()
  const { user } = useAuth()
  const api = useOfficeApi()
  const state = ref<RoomSchemeState | null>(null)
  const busy = ref(false)
  const message = ref('')
  const error = ref('')
  const source = ref<'project' | 'favorites' | 'style'>('project')
  const step = ref<'layout' | 'select'>('layout')
  const favoriteSection = ref<'project' | 'personal'>('project')
  const favoriteIds = ref<string[]>()
  const favoriteFilter = ref(false)
  // 当前查看的项目收藏/收藏夹；筛选推荐必须沿用该范围，而不是回退到当前项目或全部个人收藏
  const favoriteScope = ref<FavoriteSelectionScope | null>(null)
  const sourceError = ref('')
  const bundles = ref<ProductBundle[]>([])
  const bundleId = ref('')
  const products = ref<ImportedProduct[]>([])
  const clipboard = ref<BundleItem[]>([])
  const confirmation = ref<ProposalConfirmation | null>(null)
  const renders = ref<RenderPreview[]>([])
  const room = computed(() => store.zones.find(zone => zone.id === store.designZoneId))
  const canEdit = computed(() => !authEnabled || user.value?.role === 'DEALER'
    || projectPermissionsFor(workspace.currentProject, user.value?.userId).includes('EDIT'))
  const ready = computed(() => canEdit.value && store.apiReady && !!room.value && room.value.evidenceKind !== 'DEMO' && store.layoutConfirmedForZone(room.value.id))
  const furniture = computed(() => store.furnitureForZone(room.value?.id || ''))
  const selectedCount = computed(() => furniture.value.filter(item => item.productSelection && item.productId).length)
  const canClear = computed(() => !!room.value && (furniture.value.some(item => item.productId || item.productSelection)
    || store.cart.some(item => item.zoneId === room.value?.id)))
  const canApply = computed(() => ready.value && selectedCount.value < furniture.value.length)
  const currentConfirmation = computed(() => confirmation.value?.current && confirmation.value.canvasRevision === store.canvasRevision
    ? confirmation.value.confirmationId : undefined)
  const feedback = (failure: unknown) => failure instanceof Error ? failure.message : '操作失败，请重试'
  let renderRead = 0

  async function refreshRenders() {
    const read = ++renderRead, floorId = store.workspaceId, zoneId = store.designZoneId
    if (!active.value || !floorId || !zoneId) return
    try {
      const data = await useRenderPreviewApi(floorId).list(zoneId)
      if (read !== renderRead) return
      renders.value = Array.isArray(data)
        ? data.filter(item => item.purpose === 'CONFIRMED_SCHEME' && item.status === 'SUCCEEDED' && !!item.imageUrl).slice(0, 2)
        : []
    } catch {
      if (read === renderRead) renders.value = []
    }
  }

  watch([active, () => store.workspaceId, () => store.designZoneId, () => store.canvasRevision, () => store.schemeToken],
    ([open, floorId, zoneId], _, onCleanup) => {
      let current = true
      onCleanup(() => { current = false })
      if (!open || !floorId || !zoneId || !store.apiReady) {
        renderRead++
        return
      }
      void api.loadRoomScheme(floorId, zoneId).then(data => {
        if (current) state.value = data?.activeSlot ? data : null
      }).catch(() => { if (current) state.value = null })
      void api.loadProposalConfirmation(floorId).then(data => {
        if (current) confirmation.value = data
      }).catch(() => { if (current) confirmation.value = null })
      void refreshRenders()
    }, { immediate: true })

  watch([() => store.workspaceId, () => store.designZoneId, active], () => {
    state.value = null
    confirmation.value = null
    renders.value = []
    error.value = ''
    message.value = ''
  })

  watch([active, source, favoriteSection, favoriteFilter, favoriteScope, () => workspace.currentProjectId], async ([open, currentSource, section, filter, scope, projectId], _, onCleanup) => {
    let current = true
    onCleanup(() => { current = false })
    const needsFavorites = currentSource === 'favorites' || (currentSource === 'style' && filter)
    favoriteIds.value = needsFavorites ? [] : undefined
    sourceError.value = ''
    if (!open || !needsFavorites) return
    try {
      // 收藏筛选使用用户当前查看的范围：项目看被查看的项目，个人看被查看的收藏夹
      const viewedSection = scope?.section || section
      const viewedProjectId = scope?.section === 'project' ? scope.projectId : projectId
      const data = viewedSection === 'personal'
        ? scope?.folderId ? (await api.loadFavoriteItems(scope.folderId)).map(item => item.rspuId)
          : await api.loadFavoriteProductIds()
        : viewedProjectId ? await api.loadProjectFavoriteProductIds(viewedProjectId) : []
      if (current) favoriteIds.value = data || []
    } catch (failure) {
      if (current) sourceError.value = feedback(failure)
    }
  }, { immediate: true })

  // 组合列表读取的版本令牌：本地保存/删除是最新事实，作废尚在途的读取结果
  let bundleRead = 0
  async function refreshBundles() {
    const read = ++bundleRead
    try {
      const data = await api.loadProductBundles()
      if (read === bundleRead) bundles.value = data || []
    } catch (failure) {
      if (read === bundleRead) error.value = productBundleError(failure, '暂时无法读取商品组合。', '当前服务暂未提供商品组合。')
    }
  }

  function upsertBundle(bundle: ProductBundle) {
    bundleRead++
    bundles.value = [bundle, ...bundles.value.filter(item => item.bundleId !== bundle.bundleId)]
  }

  function removeBundle(bundleId: string) {
    bundleRead++
    bundles.value = bundles.value.filter(item => item.bundleId !== bundleId)
  }

  // 方案页组合面板的商品来源：读取真实商品目录（本地商品 + 共享商品），而不是空列表。
  const catalogPageSize = 24
  let catalogRead = 0
  async function refreshCatalogProducts() {
    const read = ++catalogRead
    try {
      const page = await api.browseProductCatalog({ page: 1, size: catalogPageSize, search: '', status: 'active', category: '', color: '' })
      if (read !== catalogRead) return
      products.value = page.rows.flatMap(row => {
        if (row.local) return [localCatalogProduct(row.local, [row.local.categoryCode], api.localProductImagePath)]
        return row.shared ? [row.shared] : []
      })
    } catch {
      if (read === catalogRead) products.value = []
    }
  }

  watch(active, open => {
    if (!open) return
    void refreshBundles()
    void refreshCatalogProducts()
  }, { immediate: true })

  async function change(action: 'activate' | 'clear-selection' | 'apply-products',
    options: { targetSlot?: SchemeSlot; automatic?: boolean; items?: BundleItem[] } = {}) {
    const floorId = store.workspaceId, zoneId = store.designZoneId
    if (!canEdit.value || !floorId || !zoneId || !store.apiReady || busy.value) return false
    if (action === 'activate' && state.value?.activeSlot === options.targetSlot) return false
    // 首次激活 B 槽即创建 Plan B（后端以当前 Plan A 内容为起点），提示文案区分创建与切换
    const creatingPlanB = action === 'activate' && options.targetSlot === 'B' && !state.value?.alternativeSaved
    busy.value = true
    error.value = ''
    message.value = ''
    try {
      const version = await store.flushSchemeCanvas(floorId)
      if (zoneId !== store.designZoneId) return false
      const result = await api.changeRoomScheme(floorId, action, { ...version, zoneId, ...options })
      if (store.workspaceId !== floorId) return false
      store.applyRoomScheme(result, floorId)
      confirmation.value = null
      if (zoneId !== store.designZoneId) return false
      if (result.scheme) state.value = result.scheme
      message.value = creatingPlanB ? '已创建 Plan B，内容与 Plan A 一致'
        : action === 'activate' ? `已切换至 Plan ${result.scheme?.activeSlot}`
        : action === 'clear-selection' ? '已清空当前房间选品'
          : `已更新当前房间选品，剩余 ${furniture.value.length - selectedCount.value} 件家具待选`
      return true
    } catch (failure) {
      if (store.workspaceId === floorId && store.designZoneId === zoneId) error.value = feedback(failure)
      return false
    } finally {
      busy.value = false
    }
  }

  function copy() {
    const items = new Map<string, BundleItem>()
    for (const item of furniture.value) {
      const product = item.productSelection?.product
      if (!product?.rspuId || !product.id) continue
      const key = JSON.stringify([product.rspuId, product.id])
      const current = items.get(key)
      if (current) current.quantity++
      else items.set(key, { rspuId: product.rspuId, variantId: product.id, quantity: 1 })
    }
    clipboard.value = [...items.values()]
    error.value = ''
    message.value = `已复制 ${clipboard.value.reduce((sum, item) => sum + item.quantity, 0)} 件商品`
  }

  function applyBundle() {
    const bundle = bundles.value.find(item => item.bundleId === bundleId.value)
    if (bundle?.items.length) void change('apply-products', { items: bundle.items })
  }

  return { state, busy, error, message, source, step, favoriteSection, favoriteIds, favoriteFilter, favoriteScope, sourceError, bundles, bundleId, products, clipboard,
    room, furniture, selectedCount, canEdit, canApply, canClear, currentConfirmation, renders, refreshRenders, refreshBundles, upsertBundle, removeBundle, change, copy, applyBundle }
}
