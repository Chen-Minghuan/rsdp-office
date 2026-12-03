import type { BundleItem, ProductBundle, ProposalConfirmation, RoomSchemeState, SchemeApplicationDialog, SchemeFurnitureTarget, SchemeSlot, SchemeVariantOption } from '~/types/productScheme'
import type { RenderPreview } from '~/types/renderPreview'
import type { ImportedProduct } from '~/types/imported-products'
  import { localCatalogProduct } from '~/utils/localCatalogProduct'
import { localProductId } from '~/utils/catalogProductReference'
import { storeToRefs } from 'pinia'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'

export function useProductScheme(active: Ref<boolean>, target: Ref<SchemeFurnitureTarget | null>) {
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
    const sourceError = ref('')
  const bundleModel = useProductBundlesStore()
  const moduleBinding = useModuleProductBinding()
  const applicationDialog = ref<SchemeApplicationDialog | null>(null)
  const applicationBusy = ref(false)
  const { bundles } = storeToRefs(bundleModel)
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
  const waitingCount = computed(() => furniture.value.filter(item => !item.productSelection && !item.productId).length)
  const canClear = computed(() => !!room.value && (furniture.value.some(item => item.productId || item.productSelection)
    || store.cart.some(item => item.zoneId === room.value?.id)))
  const canApply = computed(() => ready.value && selectedCount.value < furniture.value.length)
  const currentConfirmation = computed(() => confirmation.value?.current && confirmation.value.canvasRevision === store.canvasRevision
    ? confirmation.value.confirmationId : undefined)
  const feedback = (failure: unknown) => failure instanceof Error ? failure.message : '操作失败，请重试'
  let renderRead = 0
  let applicationEpoch = 0
  let applicationRequest = 0
  interface ApplicationContext {
    epoch: number
    request: number
    floorId: string
    zoneId: string
    schemeToken: string | null
  }
  function captureApplication(): ApplicationContext | null {
    const floorId = store.workspaceId, zoneId = store.designZoneId
    if (!floorId || !zoneId) return null
    return { epoch: applicationEpoch, request: ++applicationRequest, floorId, zoneId, schemeToken: store.schemeToken }
  }
  function applicationCurrent(context: ApplicationContext) {
    return context.epoch === applicationEpoch && context.request === applicationRequest && active.value
      && context.floorId === store.workspaceId && context.zoneId === store.designZoneId && context.schemeToken === store.schemeToken
  }
  watch(() => JSON.stringify([active.value, store.workspaceId, store.designZoneId, store.schemeToken, store.canvasRevision,
    target.value?.ids, target.value?.waitingIds]), () => {
    applicationEpoch++
    applicationRequest++
    if (applicationDialog.value?.kind === 'batch-preview') error.value = '预览已失效，请重新生成后再应用'
    applicationDialog.value = null
  })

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
    applicationDialog.value = null
  })

    async function refreshBundles() { await bundleModel.load() }

  // 方案页组合面板的商品来源：读取真实商品目录（本地商品 + 共享商品），而不是空列表。
  const catalogPageSize = 24
  let catalogRead = 0
  async function refreshCatalogProducts() {
    const read = ++catalogRead
    try {
      const page = await api.browseProductCatalog({ page: 1, size: catalogPageSize, search: '', category: '', color: '' })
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

  async function loadVariantOptions(rspuId: string): Promise<SchemeVariantOption[]> {
    const localId = localProductId(rspuId)
    if (localId) {
      return (await api.getLocalProduct(localId)).variants.flatMap(variant => variant.id
        ? [{ variantId: variant.id, displayName: variant.name }] : [])
    }
    return (await api.getProduct(rspuId)).variants.filter(variant => variant.status === 'active')
  }

  async function bindVariant(context: ApplicationContext, current: SchemeFurnitureTarget, variantId: string) {
    if (!applicationCurrent(context)) return false
    const targetIds = current.waitingIds.length ? current.waitingIds : current.ids
    applicationBusy.value = true
    error.value = ''
    try {
      const success = await moduleBinding.bind({ floorId: context.floorId, zoneId: context.zoneId, targetIds, variantId })
      if (!success) {
        error.value = moduleBinding.error.value || '商品应用失败，请重试'
        return false
      }
      applicationDialog.value = null
      confirmation.value = null
      message.value = `已为 ${targetIds.length} 件当前家具应用商品，并自动保存`
      return true
    } finally {
      applicationBusy.value = false
    }
  }

  function closeApplicationDialog() {
    if (!applicationBusy.value && !busy.value) applicationDialog.value = null
  }

  async function applyProduct(product: { rspuId: string; productName?: string | null; name?: string | null; variantId?: string; variant?: string | null }) {
    const current = target.value ? { ...target.value, ids: [...target.value.ids], waitingIds: [...target.value.waitingIds] } : null
    const context = captureApplication()
    if (!current || !context || applicationBusy.value) return false
    applicationBusy.value = true
    error.value = ''
    let variants: SchemeVariantOption[]
    try {
      variants = product.variantId
        ? [{ variantId: product.variantId, displayName: product.variant || product.variantId }]
        : await loadVariantOptions(product.rspuId)
    } catch (failure) {
      if (applicationCurrent(context)) error.value = feedback(failure)
      applicationBusy.value = false
      return false
    }
    if (!applicationCurrent(context)) {
      applicationBusy.value = false
      return false
    }
    applicationBusy.value = false
    if (!variants.length) {
      error.value = '此商品暂无可应用规格'
      return false
    }
    if (variants.length === 1 && current.ids.length === 1 && current.waitingIds.length === 1) {
      return await bindVariant(context, current, variants[0]!.variantId)
    }
    applicationDialog.value = {
      kind: 'single', rspuId: product.rspuId, productName: product.productName || product.name || product.rspuId,
      variants, targetLabel: current.label, targetCount: current.waitingIds.length || current.ids.length,
      replacement: current.waitingIds.length === 0,
    }
    return true
  }

  async function confirmSingleProduct(variantId: string) {
    const current = target.value ? { ...target.value, ids: [...target.value.ids], waitingIds: [...target.value.waitingIds] } : null
    const context = captureApplication()
    if (applicationDialog.value?.kind === 'single' && current && context) return await bindVariant(context, current, variantId)
    return false
  }

    async function previewBatch(title: string, items: BundleItem[]) {
    const floorId = store.workspaceId, zoneId = store.designZoneId
    if (!floorId || !zoneId || !items.length || applicationBusy.value || busy.value) return
    applicationBusy.value = true
    error.value = ''
    let context: ApplicationContext | null = null
    try {
      const version = await store.flushSchemeCanvas(floorId)
      if (floorId !== store.workspaceId || zoneId !== store.designZoneId) return
      context = captureApplication()
      if (!context) return
      const preview = await api.previewRoomProducts(floorId, { ...version, zoneId, automatic: false, items })
      if (!applicationCurrent(context) || preview.revision !== store.canvasRevision) return
      applicationDialog.value = { kind: 'batch-preview', title, source: 'combo', preview, schemeToken: context.schemeToken }
    } catch (failure) {
      if (!context || applicationCurrent(context)) error.value = feedback(failure)
    } finally {
      applicationBusy.value = false
    }
  }

    function applyBundle(bundle: ProductBundle) {
    if (!bundle.items.length || bundleModel.pendingIds.includes(bundle.bundleId)) return
    void previewBatch('应用当前组合', bundle.items)
  }

  async function applyPreviewedProducts() {
    if (applicationDialog.value?.kind !== 'batch-preview') return false
    const { preview, source, schemeToken } = applicationDialog.value
    if (!active.value || preview.zoneId !== store.designZoneId || preview.revision !== store.canvasRevision || schemeToken !== store.schemeToken) {
      applicationDialog.value = null
      error.value = '预览已失效，请重新生成后再应用'
      return false
    }
    if (!preview.items.length || (source === 'combo' && preview.excluded.length)) return false
    applicationDialog.value = null
    return await change('apply-products', { items: preview.items })
  }

  watch(() => JSON.stringify([target.value?.ids, target.value?.waitingIds]), () => {
    if (applicationDialog.value?.kind === 'single') applicationDialog.value = null
  })

  return { state, busy, error, message, source, step, favoriteSection, sourceError, bundles, bundleId, products, clipboard,
    room, furniture, selectedCount, waitingCount, canEdit, canApply, canClear, currentConfirmation, renders, refreshRenders, refreshBundles, change, copy,
    applicationDialog, applicationBusy, applyProduct, confirmSingleProduct, closeApplicationDialog, applyBundle, applyPreviewedProducts }
}
