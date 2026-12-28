import type { BundleItem, ProductBundle, ProposalConfirmation, RoomSchemeState, SchemeApplicationDialog, SchemeFurnitureTarget, SchemeProductMatch, SchemeSlot, SchemeVariantOption } from '~/types/productScheme'
import type { RenderPreview } from '~/types/renderPreview'
import { localProductId, localProductReference } from '~/utils/catalogProductReference'
import { schemeStateSlots } from '~/utils/schemeSlots'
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
  const productMatch = ref<SchemeProductMatch | null>(null)
  const productMatchContext = ref<ApplicationContext | null>(null)
  const applicationBusy = ref(false)
  const applyingRspuId = ref<string | null>(null)
  const { bundles } = storeToRefs(bundleModel)
  const bundleId = ref('')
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
  function invalidateApplications() {
    applicationEpoch++
    applicationRequest++
    if (applicationDialog.value?.kind === 'batch-preview') error.value = '预览已失效，请重新生成后再应用'
    applicationDialog.value = null
    productMatch.value = null
    productMatchContext.value = null
  }
  watch(() => JSON.stringify([active.value, store.workspaceId, store.designZoneId, store.schemeToken, store.canvasRevision]), invalidateApplications)
  watch(() => JSON.stringify([target.value?.ids, target.value?.waitingIds]), () => {
    if (productMatch.value && applicationBusy.value) {
      invalidateApplications()
      return
    }
    const match = productMatch.value, context = productMatchContext.value
    if (match && context && applicationCurrent(context) && match.preview.revision === store.canvasRevision) {
      const ids = effectiveTarget(target.value)?.ids || []
      if (!ids.length) {
        if (match.allTargets) match.selectedIds = []
        else void loadProductMatchPreview(null, true)
      } else {
        const available = new Set(match.preview.targets.map(item => item.moduleId))
        if (ids.every(id => available.has(id))) match.selectedIds = ids
        else void loadProductMatchPreview(ids, false)
      }
      return
    }
    if (applicationBusy.value || applicationDialog.value || productMatch.value) invalidateApplications()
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
        if (current) {
          state.value = data?.activeSlot ? data : null
          if (data?.activeSlot) store.roomSchemeSlots[zoneId] = data.activeSlot
        }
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

  watch(active, open => {
    if (!open) return
    void refreshBundles()
  }, { immediate: true })

  async function change(action: 'activate' | 'clear-selection' | 'apply-products',
    options: { targetSlot?: SchemeSlot; automatic?: boolean; items?: BundleItem[] } = {}) {
    const floorId = store.workspaceId, zoneId = store.designZoneId
    if (!canEdit.value || !floorId || !zoneId || !store.apiReady || busy.value) return false
    if (action === 'activate' && state.value?.activeSlot === options.targetSlot) return false
    // 首次进入尚未创建的槽位即创建该方案（后端以当前激活方案内容为起点），提示文案区分创建与切换
    const creatingSlot = action === 'activate' && options.targetSlot
      && !schemeStateSlots(state.value).includes(options.targetSlot) ? options.targetSlot : null
    const activeBefore = state.value?.activeSlot || 'A'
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
      message.value = creatingSlot ? `已创建 Plan ${creatingSlot}，内容与 Plan ${activeBefore} 一致`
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
        ? [{ variantId: localProductReference(variant.id), displayName: variant.name }] : [])
    }
    return (await api.getProduct(rspuId)).variants.filter(variant => variant.status === 'active')
  }

  async function bindVariant(context: ApplicationContext, current: SchemeFurnitureTarget, variantId: string, rspuId: string) {
    if (!applicationCurrent(context)) return false
    const targetIds = current.waitingIds.length ? current.waitingIds : current.ids
    applicationBusy.value = true
    error.value = ''
    try {
      const success = await moduleBinding.bind({ floorId: context.floorId, zoneId: context.zoneId, targetIds, variantId, rspuId })
      if (!success) {
        error.value = moduleBinding.error.value || '商品应用失败，请重试'
        return false
      }
      applicationDialog.value = null
      productMatch.value = null
      productMatchContext.value = null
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

  function targetKey(value: SchemeFurnitureTarget | null) {
    return JSON.stringify([value?.ids || [], value?.waitingIds || []])
  }
  function effectiveTarget(value: SchemeFurnitureTarget | null): SchemeFurnitureTarget | null {
    if (!value) return null
    return { ...value, ids: value.waitingIds.length ? [...value.waitingIds] : [...value.ids] }
  }

  async function applyProduct(product: { rspuId: string; productName?: string | null; name?: string | null; variantId?: string; variant?: string | null; imageUrl?: string | null; primaryImageUrl?: string | null }, options: { fromFavorites?: boolean; variantId?: string } = {}) {
    if (applicationBusy.value) return false
    const current = effectiveTarget(target.value)
    let context = captureApplication()
    if (!context) return false
    applicationBusy.value = true
    applyingRspuId.value = product.rspuId
    error.value = ''
    try {
      const variants = await loadVariantOptions(product.rspuId)
      if (!applicationCurrent(context)) return false
      if (!variants.length) {
        error.value = '此商品暂无可应用规格'
        return false
      }
      const activeVariants = variants.filter(item => item.variantId)
      const preferred = activeVariants.find(item => item.variantId === options.variantId)
      const fallback = activeVariants.find(item => item.variantId === product.variantId) || activeVariants[0]
      const variantId = preferred?.variantId || fallback?.variantId || ''
      const version = await store.flushSchemeCanvas(context.floorId)
      if (context.floorId !== store.workspaceId || context.zoneId !== store.designZoneId || targetKey(effectiveTarget(target.value)) !== targetKey(current)) return false
      context = captureApplication()
      if (!context) return false
      const targetIds = current?.ids || []
      const preview = await api.previewProductTargets(context.floorId, {
        ...version, zoneId: context.zoneId, rspuId: product.rspuId, variantId, targetIds,
      })
      if (!applicationCurrent(context) || preview.revision !== store.canvasRevision || targetKey(effectiveTarget(target.value)) !== targetKey(current)) return false
      productMatch.value = {
        rspuId: product.rspuId, productName: product.productName || product.name || preview.productName || product.rspuId,
        imageUrl: product.imageUrl || product.primaryImageUrl || null, variants, variantId,
        preview, selectedIds: targetIds, allTargets: targetIds.length === 0,
        variantRecovery: !options.fromFavorites,
      }
      productMatchContext.value = context
      return true
    } catch (failure) {
      if (!context || applicationCurrent(context)) error.value = feedback(failure)
      return false
    } finally {
      applicationBusy.value = false
      applyingRspuId.value = null
    }
  }

  async function loadProductMatchPreview(targetIds: string[] | null, allTargets: boolean, variantId?: string) {
    const match = productMatch.value
    if (!match || applicationBusy.value) return false
    const floorId = store.workspaceId, zoneId = store.designZoneId
    if (!floorId || !zoneId) return false
    const requestedVariantId = variantId || match.variantId
    const requestedIds = allTargets ? [] : targetIds || match.selectedIds
    const requestedSelection = targetKey(effectiveTarget(target.value))
    if (!allTargets && requestedSelection !== targetKey(furnitureTarget(requestedIds, match.productName))) return false
    applicationBusy.value = true
    error.value = ''
    let context: ApplicationContext | null = null
    try {
      const version = await store.flushSchemeCanvas(floorId)
      if (floorId !== store.workspaceId || zoneId !== store.designZoneId
        || targetKey(effectiveTarget(target.value)) !== requestedSelection) return false
      context = captureApplication()
      if (!context) return false
      const preview = await api.previewProductTargets(floorId, {
        ...version, zoneId, rspuId: match.rspuId, variantId: requestedVariantId, targetIds: requestedIds,
      })
      if (!applicationCurrent(context) || preview.revision !== store.canvasRevision
        || preview.variantId !== requestedVariantId || productMatch.value?.rspuId !== match.rspuId
        || targetKey(effectiveTarget(target.value)) !== requestedSelection) return false
      productMatch.value = { ...match, variantId: requestedVariantId, preview, selectedIds: requestedIds, allTargets: allTargets || requestedIds.length === 0 }
      productMatchContext.value = context
      return true
    } catch (failure) {
      if (!context || applicationCurrent(context)) error.value = feedback(failure)
      return false
    } finally {
      applicationBusy.value = false
    }
  }

  async function changeProductMatchVariant(variantId: string) {
    const match = productMatch.value
    if (!match || !match.variants.some(item => item.variantId === variantId)) return false
    return await loadProductMatchPreview(match.selectedIds.length ? match.selectedIds : null, match.selectedIds.length === 0, variantId)
  }

  function cancelProductMatch() {
    applicationEpoch++
    applicationRequest++
    productMatch.value = null
    productMatchContext.value = null
    error.value = ''
  }

  async function confirmProductMatch() {
    const match = productMatch.value, context = productMatchContext.value
    if (!match || !context || !applicationCurrent(context) || match.preview.revision !== store.canvasRevision || !match.selectedIds.length) return false
    const selected = match.preview.targets.filter(item => match.selectedIds.includes(item.moduleId))
    if (selected.length !== match.selectedIds.length || selected.some(item => !item.compatible)) return false
    const groupKeys = new Set(selected.map(item => item.groupKey).filter(Boolean))
    if (groupKeys.size > 1) {
      error.value = '所选家具不属于同一组，无法整体应用，请重新选择'
      return false
    }
    const items = selectedIdsToFurniture(match.selectedIds)
    if (!items.length) return false
    return await bindVariant(context, furnitureTarget(match.selectedIds, items[0]!.label || '未命名家具'), match.variantId, match.rspuId)
  }

  function furnitureTarget(ids: string[], label: string): SchemeFurnitureTarget {
    const items = selectedIdsToFurniture(ids)
    return {
      ids: [...ids],
      waitingIds: items.filter(item => !item.productId && !item.productSelection).map(item => item.id),
      label,
    }
  }

  function selectedIdsToFurniture(ids: string[]) {
    return ids.flatMap(id => {
      const item = furniture.value.find(furnitureItem => furnitureItem.id === id)
      return item ? [item] : []
    })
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

  return { state, busy, error, message, source, step, favoriteSection, sourceError, bundles, bundleId, clipboard,
    room, furniture, selectedCount, waitingCount, canEdit, canApply, canClear, currentConfirmation, renders, refreshRenders, refreshBundles, change, copy,
    applicationDialog, applicationBusy, applyingRspuId, productMatch, applyProduct, changeProductMatchVariant, cancelProductMatch, confirmProductMatch,
    closeApplicationDialog, applyBundle, applyPreviewedProducts }
}
