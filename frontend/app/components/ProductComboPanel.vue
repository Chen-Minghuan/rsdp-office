<script setup lang="ts">
import { PRODUCT_BUNDLE_LIMIT, PRODUCT_BUNDLE_LIMIT_MESSAGE } from '~/types/productScheme'
import type { BundleDisplayItem, ProductBundle, ProductBundleFavoriteScope, ProductBundleRender } from '~/types/productScheme'
import type { ImportedProduct } from '~/types/imported-products'
import type { RenderModelOption } from '~/types/renderPreview'
import { localProductId } from '~/utils/catalogProductReference'
import { catalogProductPath } from '~/utils/catalogProductReference'
import { localReferencePrice } from '~/utils/localReferencePrice'
import { createUuid } from '~/utils/uuid'

const props = defineProps<{ products: ImportedProduct[] }>()
const emit = defineEmits<{ favoritesChange: [bundles: ProductBundle[]] }>()
const available = defineModel<boolean>('available', { default: false })

const api = useOfficeApi()
const { sessionGeneration } = useAuth()
const workspace = useWorkspaceStore()
const bundles = ref<ProductBundle[]>([])
const panelError = ref('')
const notice = ref('')
const loading = ref(true)
const savingIds = ref<Set<string>>(new Set())
const favoriteSavingIds = ref<Set<string>>(new Set())
const copyingIds = ref<Set<string>>(new Set())
const collapsedIds = ref<Set<string>>(new Set())
const bundleRenders = ref<Record<string, ProductBundleRender>>({})
const renderDialog = ref<HTMLDialogElement | null>(null)
const renderBundle = ref<ProductBundle | null>(null)
const renderSaving = ref(false)
const renderError = ref('')
const renderModels = ref<RenderModelOption[]>([])
const renderModelsLoading = ref(false)
const renderModelsError = ref('')
const renderForm = ref({
  model: '',
  prompt: '',
  style: 'modern' as ProductBundleRender['style'],
  angle: 'perspective' as ProductBundleRender['angle'],
  lighting: 'daylight' as ProductBundleRender['lighting'],
})
const renderRequests = new Map<string, number>()
let renderModelsRequest = 0
let renderPollTimer: ReturnType<typeof setTimeout> | undefined
let bundlesRequest = 0

async function loadBundles() {
  // 请求序号防同页竞态，sessionGeneration 防旧账号响应写入新账号。
  const request = ++bundlesRequest
  const generation = sessionGeneration.value
  try {
    const result = await api.loadProductBundles()
    if (request !== bundlesRequest || generation !== sessionGeneration.value) return
    bundles.value = result.map(bundle => ({
      ...bundle,
      personalFavorite: !!bundle.personalFavorite,
      projectFavoriteIds: Array.isArray(bundle.projectFavoriteIds) ? bundle.projectFavoriteIds : [],
    }))
    emit('favoritesChange', bundles.value)
    loadBundleRenders(bundles.value)
    available.value = true
    panelError.value = ''
  } catch (error) {
    if (request !== bundlesRequest || generation !== sessionGeneration.value) return
    available.value = false
    panelError.value = error instanceof Error ? error.message : '组合加载失败'
  } finally {
    if (request === bundlesRequest && generation === sessionGeneration.value) loading.value = false
  }
}

onMounted(loadBundles)

function isCollapsed(bundleId: string) {
  return collapsedIds.value.has(bundleId)
}

function toggleCollapsed(bundleId: string) {
  const next = new Set(collapsedIds.value)
  if (next.has(bundleId)) next.delete(bundleId)
  else next.add(bundleId)
  collapsedIds.value = next
}

function isSaving(bundleId: string) {
  return savingIds.value.has(bundleId) || copyingIds.value.has(bundleId)
}

function isFavoriteSaving(bundleId: string, scope: ProductBundleFavoriteScope) {
  return favoriteSavingIds.value.has(`${scope}:${bundleId}`)
}

function bundleQuantity(bundle: ProductBundle) {
  return bundle.items.reduce((sum, item) => sum + item.quantity, 0)
}

function bundleTotal(bundle: ProductBundle) {
  return bundle.items.reduce((sum, item) => sum + (item.unitPrice ?? 0) * item.quantity, 0)
}

function bundleHasMissingPrice(bundle: ProductBundle) {
  return bundle.items.some(item => item.available === false || !item.name || item.unitPrice == null)
}

function bundleTotalLabel(bundle: ProductBundle) {
  if (!bundle.items.length) return localReferencePrice(0)
  const total = localReferencePrice(bundleTotal(bundle))
  return bundleHasMissingPrice(bundle) ? `${total} + 待补` : total
}

function emptyRender(bundle: ProductBundle): ProductBundleRender {
  return {
    renderId: '', bundleId: bundle.bundleId, bundleRevision: bundle.revision, status: 'EMPTY', clientChangeId: '',
    prompt: '', style: 'modern', angle: 'perspective', lighting: 'daylight', imageUrl: null,
    errorMessage: null, stale: false, updatedAt: null,
  }
}

function renderFor(bundleId: string) {
  return bundleRenders.value[bundleId]
}

function renderActive(render?: ProductBundleRender) {
  return !!render && ['PREPARING', 'SUBMITTING', 'PENDING', 'RUNNING', 'POLLING', 'DOWNLOAD_PENDING', 'DOWNLOADING'].includes(render.status)
}

function renderStatus(render?: ProductBundleRender) {
  if (!render || render.status === 'EMPTY') return 'AI 效果图'
  if (render.status === 'DOWNLOAD_PENDING' || render.status === 'DOWNLOADING') return '正在保存图片'
  if (renderActive(render)) return '生成中'
  if (render.status === 'FAILED') return '生成失败'
  if (render.stale) return '待更新'
  return render.status === 'SUCCEEDED' ? 'AI 效果图' : 'AI 效果图'
}

async function loadRender(bundleId: string, background = false) {
  const request = (renderRequests.get(bundleId) ?? 0) + 1
  const generation = sessionGeneration.value
  renderRequests.set(bundleId, request)
  try {
    const result = await api.loadProductBundleRender(bundleId)
    if (renderRequests.get(bundleId) !== request || generation !== sessionGeneration.value) return
    bundleRenders.value = { ...bundleRenders.value, [bundleId]: result }
    if (renderBundle.value?.bundleId === bundleId) renderError.value = ''
  } catch (error) {
    if (generation === sessionGeneration.value && !background && renderBundle.value?.bundleId === bundleId) {
      renderError.value = error instanceof Error ? error.message : '效果图记录读取失败'
    }
  } finally {
    if (renderRequests.get(bundleId) === request && generation === sessionGeneration.value) scheduleRenderPolling()
  }
}

function scheduleRenderPolling() {
  if (renderPollTimer) clearTimeout(renderPollTimer)
  renderPollTimer = undefined
  const activeIds = Object.values(bundleRenders.value).filter(render => renderActive(render)).map(render => render.bundleId)
  if (!activeIds.length) return
  renderPollTimer = setTimeout(() => {
    renderPollTimer = undefined
    void Promise.all(activeIds.map(bundleId => loadRender(bundleId, true)))
  }, 2000)
}

function loadBundleRenders(items: ProductBundle[]) {
  const existing = new Set(items.map(bundle => bundle.bundleId))
  bundleRenders.value = Object.fromEntries(Object.entries(bundleRenders.value).filter(([id]) => existing.has(id)))
  for (const bundle of items) void loadRender(bundle.bundleId, true)
}

async function loadRenderModels() {
  const request = ++renderModelsRequest
  const generation = sessionGeneration.value
  renderModelsLoading.value = true
  renderModelsError.value = ''
  try {
    const result = await api.loadProductBundleRenderModels()
    if (request !== renderModelsRequest || generation !== sessionGeneration.value) return
    renderModels.value = result.options ?? []
  } catch (error) {
    if (request === renderModelsRequest && generation === sessionGeneration.value) {
      renderModelsError.value = error instanceof Error ? error.message : '生图模型读取失败'
    }
  } finally {
    if (request === renderModelsRequest && generation === sessionGeneration.value) renderModelsLoading.value = false
  }
}

function openRender(bundle: ProductBundle) {
  renderBundle.value = bundle
  renderError.value = ''
  renderModelsError.value = ''
  renderModels.value = []
  const current = renderFor(bundle.bundleId)
  renderForm.value = {
    model: '',
    prompt: current?.prompt ?? '',
    style: current?.style ?? 'modern',
    angle: current?.angle ?? 'perspective',
    lighting: current?.lighting ?? 'daylight',
  }
  renderDialog.value?.showModal()
  void loadRenderModels()
  if (!current) void loadRender(bundle.bundleId)
}

const currentRender = computed(() => renderBundle.value ? renderFor(renderBundle.value.bundleId) : undefined)
const currentRenderBundle = computed(() => renderBundle.value
  ? bundles.value.find(bundle => bundle.bundleId === renderBundle.value?.bundleId) ?? renderBundle.value : null)

async function confirmRender() {
  const bundle = currentRenderBundle.value
  if (!bundle || renderSaving.value || renderActive(currentRender.value) || !bundle.items.length) return
  if (!renderForm.value.model) {
    renderError.value = '请先选择生图模型'
    return
  }
  const generation = sessionGeneration.value
  await saveChains.get(bundle.bundleId)
  if (generation !== sessionGeneration.value) return
  const current = latestBundle(bundle)
  renderSaving.value = true
  renderError.value = ''
  try {
    const result = await api.saveProductBundleRender(current.bundleId, {
      clientChangeId: createUuid(), bundleRevision: current.revision, ...renderForm.value,
    })
    if (generation !== sessionGeneration.value) return
    bundleRenders.value = { ...bundleRenders.value, [current.bundleId]: result }
    if (result.status === 'FAILED') renderError.value = result.errorMessage || '生成失败'
    scheduleRenderPolling()
  } catch (error) {
    if (generation === sessionGeneration.value) renderError.value = error instanceof Error ? error.message : '效果图生成失败'
  } finally {
    if (generation === sessionGeneration.value) renderSaving.value = false
  }
}

async function clearRender() {
  const bundle = currentRenderBundle.value
  if (!bundle || renderSaving.value || renderActive(currentRender.value)) return
  const generation = sessionGeneration.value
  renderSaving.value = true
  renderError.value = ''
  try {
    const result = await api.clearProductBundleRender(bundle.bundleId)
    if (generation !== sessionGeneration.value) return
    bundleRenders.value = { ...bundleRenders.value, [bundle.bundleId]: result }
  } catch (error) {
    if (generation === sessionGeneration.value) renderError.value = error instanceof Error ? error.message : '清除效果图失败'
  } finally {
    if (generation === sessionGeneration.value) renderSaving.value = false
  }
}

onBeforeUnmount(() => {
  bundlesRequest++
  renderModelsRequest++
  saveChains.clear()
  if (renderPollTimer) clearTimeout(renderPollTimer)
  renderRequests.forEach((value, key) => renderRequests.set(key, value + 1))
})

function isProjectFavorite(bundle: ProductBundle) {
  return !!workspace.currentProjectId && !!bundle.projectFavoriteIds?.includes(workspace.currentProjectId)
}

function bundleItemsKey(bundle: ProductBundle) {
  return JSON.stringify(bundle.items.map(item => [item.rspuId, item.variantId, item.quantity]))
}

function replaceBundle(result: ProductBundle) {
  const normalized = {
    ...result,
    personalFavorite: !!result.personalFavorite,
    projectFavoriteIds: Array.isArray(result.projectFavoriteIds) ? result.projectFavoriteIds : [],
  }
  const exists = bundles.value.some(row => row.bundleId === result.bundleId)
  const previous = bundles.value.find(row => row.bundleId === result.bundleId)
  bundles.value = exists
    ? bundles.value.map(row => row.bundleId === result.bundleId ? normalized : row)
    : [normalized, ...bundles.value]
  if (!previous || bundleItemsKey(previous) !== bundleItemsKey(normalized)) {
    const render = bundleRenders.value[normalized.bundleId]
    bundleRenders.value = {
      ...bundleRenders.value,
      [normalized.bundleId]: render ? { ...render, stale: true } : emptyRender(normalized),
    }
  }
  emit('favoritesChange', bundles.value)
}

// 同一组合的保存按顺序排队，执行时读取最新 revision 与条目，不再静默丢弃第二次保存。
const saveChains = new Map<string, Promise<unknown>>()

function enqueueSave(bundleId: string, task: () => Promise<ProductBundle | null>) {
  const generation = sessionGeneration.value
  const previous = saveChains.get(bundleId) || Promise.resolve()
  savingIds.value = new Set(savingIds.value).add(bundleId)
  const runTask = () => generation === sessionGeneration.value ? task() : Promise.resolve(null)
  const run = previous.then(runTask, runTask)
  saveChains.set(bundleId, run)
  return run.finally(() => {
    if (generation === sessionGeneration.value && saveChains.get(bundleId) === run) {
      saveChains.delete(bundleId)
      const next = new Set(savingIds.value)
      next.delete(bundleId)
      savingIds.value = next
    }
  })
}

function latestBundle(bundle: ProductBundle) {
  return bundles.value.find(row => row.bundleId === bundle.bundleId) || bundle
}

// 保存成功一律用服务端返回的最新 revision 更新本地，不再整表回拉，避免慢回拉覆盖新名称/新组合。
async function persist(bundle: ProductBundle, name: string, items: BundleDisplayItem[]) {
  const generation = sessionGeneration.value
  panelError.value = ''
  try {
    const result = await api.saveProductBundle(bundle.bundleId, {
      name,
      revision: bundle.revision,
      items: items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity })),
    })
    if (generation !== sessionGeneration.value) return null
    // 在队列任务内部就更新本地，保证下一次排队保存读到最新 revision。
    replaceBundle(result)
    return result
  } catch (error) {
    if (generation === sessionGeneration.value) panelError.value = error instanceof Error ? error.message : '保存组合失败'
    return null
  }
}

async function setFavorite(bundle: ProductBundle, scope: ProductBundleFavoriteScope, selected: boolean, projectId = '') {
  const key = `${scope}:${bundle.bundleId}`
  if (favoriteSavingIds.value.has(key)) return false
  const generation = sessionGeneration.value
  favoriteSavingIds.value = new Set(favoriteSavingIds.value).add(key)
  panelError.value = ''
  notice.value = ''
  try {
    await saveChains.get(bundle.bundleId)
    if (generation !== sessionGeneration.value) return false
    const result = await api.saveProductBundleFavorite(bundle.bundleId, { scope, projectId: projectId || undefined, selected })
    if (generation !== sessionGeneration.value) return false
    const current = bundles.value.find(row => row.bundleId === bundle.bundleId)
    if (!current) return false
    const next = { ...current, projectFavoriteIds: [...(current.projectFavoriteIds ?? [])] }
    if (scope === 'PERSONAL') next.personalFavorite = result.selected
    else {
      const ids = new Set(next.projectFavoriteIds)
      if (result.selected) ids.add(result.projectId)
      else ids.delete(result.projectId)
      next.projectFavoriteIds = [...ids]
    }
    replaceBundle(next)
    notice.value = scope === 'PERSONAL'
      ? (selected ? '已加入个人收藏' : '已取消个人收藏')
      : (selected ? '已加入项目收藏' : '已取消项目收藏')
    return true
  } catch (error) {
    if (generation === sessionGeneration.value) panelError.value = error instanceof Error ? error.message : '组合收藏保存失败'
    return false
  } finally {
    if (generation === sessionGeneration.value) {
      const next = new Set(favoriteSavingIds.value)
      next.delete(key)
      favoriteSavingIds.value = next
    }
  }
}

function togglePersonalFavorite(bundle: ProductBundle, anchor: HTMLElement) {
  if (bundle.personalFavorite) {
    void setFavorite(bundle, 'PERSONAL', false)
    return
  }
  personalPickerBundle.value = bundle
  void personalGroupPicker.value?.open(anchor)
}

const personalGroupPicker = ref<{ open: (anchor: HTMLElement) => Promise<void>, close: () => void } | null>(null)
const personalPickerBundle = ref<ProductBundle | null>(null)

async function saveBundleToPersonalGroup(folderId: string) {
  const bundle = personalPickerBundle.value
  if (!bundle || isFavoriteSaving(bundle.bundleId, 'PERSONAL')) return
  const generation = sessionGeneration.value
  const key = `PERSONAL:${bundle.bundleId}`
  favoriteSavingIds.value = new Set(favoriteSavingIds.value).add(key)
  panelError.value = ''
  try {
    await saveChains.get(bundle.bundleId)
    if (generation !== sessionGeneration.value || !bundles.value.some(row => row.bundleId === bundle.bundleId)) return
    await api.saveProductBundleFavoriteFolders(bundle.bundleId, [folderId])
    if (generation !== sessionGeneration.value) return
    const current = latestBundle(bundle)
    replaceBundle({ ...current, personalFavorite: true })
    personalGroupPicker.value?.close()
    personalPickerBundle.value = null
    notice.value = '已加入个人收藏，可在右侧收藏夹中添加标签'
  } catch (error) {
    if (generation === sessionGeneration.value) panelError.value = error instanceof Error ? error.message : '加入个人收藏失败'
  } finally {
    if (generation === sessionGeneration.value) {
      const next = new Set(favoriteSavingIds.value)
      next.delete(key)
      favoriteSavingIds.value = next
    }
  }
}

const projectGroupPicker = ref<{ open: (anchor: HTMLElement) => Promise<void>, close: () => void } | null>(null)
const projectPickerBundle = ref<ProductBundle | null>(null)

function openProjectFavorite(bundle: ProductBundle, anchor: HTMLElement) {
  if (isProjectFavorite(bundle)) {
    void setFavorite(bundle, 'PROJECT', false, workspace.currentProjectId)
    return
  }
  projectPickerBundle.value = bundle
  void projectGroupPicker.value?.open(anchor)
}

async function saveBundleToProject(projectId: string) {
  const bundle = projectPickerBundle.value
  if (!bundle) return
  if (await setFavorite(bundle, 'PROJECT', true, projectId)) {
    projectGroupPicker.value?.close()
    projectPickerBundle.value = null
  }
}

async function duplicateBundle(bundle: ProductBundle) {
  if (bundles.value.length >= PRODUCT_BUNDLE_LIMIT) {
    panelError.value = PRODUCT_BUNDLE_LIMIT_MESSAGE
    return
  }
  if (copyingIds.value.has(bundle.bundleId)) return
  const generation = sessionGeneration.value
  copyingIds.value = new Set(copyingIds.value).add(bundle.bundleId)
  panelError.value = ''
  notice.value = ''
  try {
    await saveChains.get(bundle.bundleId)
    if (generation !== sessionGeneration.value) return
    const source = latestBundle(bundle)
    const suffix = ' 副本'
    const copy = await persist({ bundleId: createUuid(), name: '', revision: 0, items: [] },
      `${source.name.slice(0, 100 - suffix.length)}${suffix}`, source.items)
    if (!copy) return
    // 本次操作把副本放在源组合后；服务默认仍按最近更新排序。
    const withoutCopy = bundles.value.filter(row => row.bundleId !== copy.bundleId)
    const sourceIndex = withoutCopy.findIndex(row => row.bundleId === source.bundleId)
    withoutCopy.splice(sourceIndex + 1, 0, copy)
    bundles.value = withoutCopy
    emit('favoritesChange', bundles.value)
    notice.value = '已复制组合，副本不继承收藏状态'
  } finally {
    if (generation === sessionGeneration.value) {
      const next = new Set(copyingIds.value)
      next.delete(bundle.bundleId)
      copyingIds.value = next
    }
  }
}

const manageDialog = ref<HTMLDialogElement | null>(null)
const manageSearch = ref('')
const managedBundles = computed(() => {
  const keyword = manageSearch.value.trim().toLowerCase()
  return keyword ? bundles.value.filter(bundle => bundle.name.toLowerCase().includes(keyword)) : bundles.value
})

function openManage() {
  manageSearch.value = ''
  manageDialog.value?.showModal()
}

function revealBundle(bundleId: string) {
  collapsedIds.value = new Set([...collapsedIds.value].filter(id => id !== bundleId))
  nextTick(() => {
    const card = document.querySelector(`[data-bundle-id="${CSS.escape(bundleId)}"]`)
    card?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  })
}

// 命名弹窗：创建与重命名共用
const nameDialog = ref<HTMLDialogElement | null>(null)
const nameInput = ref('')
const nameError = ref('')
const nameSaving = ref(false)
const editingBundle = ref<ProductBundle | null>(null)
const pendingProduct = ref<ImportedProduct | null>(null)

function openNameDialog(bundle: ProductBundle | null) {
  if (!bundle && bundles.value.length >= PRODUCT_BUNDLE_LIMIT) {
    panelError.value = PRODUCT_BUNDLE_LIMIT_MESSAGE
    return
  }
  editingBundle.value = bundle
  nameInput.value = bundle?.name ?? ''
  nameError.value = ''
  nameDialog.value?.showModal()
}

async function confirmName() {
  if (nameSaving.value) return
  if (!editingBundle.value && bundles.value.length >= PRODUCT_BUNDLE_LIMIT) {
    nameError.value = PRODUCT_BUNDLE_LIMIT_MESSAGE
    return
  }
  const generation = sessionGeneration.value
  nameSaving.value = true
  nameError.value = ''
  try {
    if (editingBundle.value) {
      const editing = editingBundle.value
      const result = await enqueueSave(editing.bundleId,
        () => persist(latestBundle(editing), nameInput.value.trim(), latestBundle(editing).items))
      if (generation !== sessionGeneration.value) return
      if (result) {
        replaceBundle(result)
        nameDialog.value?.close()
      } else {
        nameError.value = panelError.value
      }
    } else {
      const created = await persist(
        { bundleId: createUuid(), name: '', revision: 0, items: [] }, nameInput.value.trim(), [])
      if (generation !== sessionGeneration.value) return
      if (created) {
        replaceBundle(created)
        nameDialog.value?.close()
        if (pendingProduct.value) {
          const product = pendingProduct.value
          pendingProduct.value = null
          openPicker(created, product)
        }
      } else {
        nameError.value = panelError.value
      }
    }
  } finally {
    if (generation === sessionGeneration.value) nameSaving.value = false
  }
}

// 删除确认
const deleteDialog = ref<HTMLDialogElement | null>(null)
const deletingBundle = ref<ProductBundle | null>(null)
const deleting = ref(false)
const deleteError = ref('')

function askDelete(bundle: ProductBundle) {
  deletingBundle.value = bundle
  deleteError.value = ''
  deleteDialog.value?.showModal()
}

async function confirmDelete() {
  const bundle = deletingBundle.value
  if (!bundle || deleting.value) return
  const generation = sessionGeneration.value
  deleting.value = true
  deleteError.value = ''
  try {
    await api.deleteProductBundle(bundle.bundleId, bundle.revision)
    if (generation !== sessionGeneration.value) return
    bundles.value = bundles.value.filter(row => row.bundleId !== bundle.bundleId)
    const remainingRenders = { ...bundleRenders.value }
    delete remainingRenders[bundle.bundleId]
    bundleRenders.value = remainingRenders
    scheduleRenderPolling()
    emit('favoritesChange', bundles.value)
    deleteDialog.value?.close()
    deletingBundle.value = null
  } catch (error) {
    if (generation === sessionGeneration.value) deleteError.value = error instanceof Error ? error.message : '删除失败'
  } finally {
    if (generation === sessionGeneration.value) deleting.value = false
  }
}

// 变体解析：与 ProductBundlePanel 同一套规则，本地商品与主库商品分别取规格。
async function loadVariantOptions(product: ImportedProduct) {
  const productId = localProductId(product.rspuId)
  if (productId) {
    const detail = await api.getLocalProduct(productId)
    return detail.variants.flatMap(variant => variant.id ? [{ variantId: variant.id, displayName: variant.name }] : [])
  }
  const detail = await api.getProduct(product.rspuId)
  return detail.variants.filter(variant => variant.status === 'active')
}

function mergeItems(bundle: ProductBundle, additions: BundleDisplayItem[]) {
  const items = bundle.items.map(item => ({ ...item }))
  for (const addition of additions) {
    const existing = items.find(item => item.rspuId === addition.rspuId && item.variantId === addition.variantId)
    if (existing) existing.quantity += addition.quantity
    else items.push(addition)
  }
  return items
}

async function onDrop(bundle: ProductBundle, event: DragEvent) {
  const rspuId = event.dataTransfer?.getData('application/x-rsdp-product')
  if (!rspuId) return
  const product = props.products.find(row => row.rspuId === rspuId)
  if (!product || product.status !== 'active') return
  await addProductsToBundle(bundle, [{ product }])
}

async function addProductsToBundle(bundle: ProductBundle, selections: { product: ImportedProduct, variantId?: string }[]) {
  const generation = sessionGeneration.value
  panelError.value = ''
  const additions: BundleDisplayItem[] = []
  for (const selection of selections) {
    const product = selection.product
    try {
      const options = await loadVariantOptions(product)
      if (generation !== sessionGeneration.value) return
      if (!options.length) {
        panelError.value = `「${product.productName || product.rspuId}」暂无可加入的规格`
        return
      }
      const variantId = selection.variantId || options[0]!.variantId
      const variant = options.find(option => option.variantId === variantId) || options[0]!
      additions.push({
        rspuId: product.rspuId, variantId: variant.variantId, quantity: 1,
        name: product.productName || product.rspuId, variant: variant.displayName, imageUrl: product.primaryImageUrl,
      })
    } catch (error) {
      if (generation === sessionGeneration.value) panelError.value = error instanceof Error ? error.message : '读取商品规格失败'
      return
    }
  }
  if (generation !== sessionGeneration.value) return
  const result = await enqueueSave(bundle.bundleId, async () => {
    const current = latestBundle(bundle)
    const items = mergeItems(current, additions)
    if (items.length > 5) {
      panelError.value = '每个组合最多5个商品'
      return null
    }
    return persist(current, current.name, items)
  })
  if (result) replaceBundle(result)
}

async function removeItem(bundle: ProductBundle, target: BundleDisplayItem) {
  const result = await enqueueSave(bundle.bundleId, async () => {
    const current = latestBundle(bundle)
    const items = current.items.filter(item => item.rspuId !== target.rspuId || item.variantId !== target.variantId)
    return persist(current, current.name, items)
  })
  if (result) replaceBundle(result)
}

// 选品弹窗
const pickerDialog = ref<HTMLDialogElement | null>(null)
const pickerBundle = ref<ProductBundle | null>(null)
const pickerSelection = ref<Map<string, ImportedProduct>>(new Map())
const pickerSearch = ref('')
const pickerError = ref('')
const pickerSaving = ref(false)
const pickerProducts = ref<ImportedProduct[]>([])
const pickerLoading = ref(false)
let pickerRequest = 0
let pickerSearchTimer: ReturnType<typeof setTimeout> | undefined

const pickerExistingIds = computed(() => new Set(pickerBundle.value?.items.map(item => item.rspuId) ?? []))
const pickerVariants = ref<Record<string, { variantId: string, displayName: string }[]>>({})
const pickerVariantIds = ref<Record<string, string>>({})

async function ensureVariantOptions(product: ImportedProduct) {
  if (pickerVariants.value[product.rspuId]) return
  const generation = sessionGeneration.value
  try {
    const options = await loadVariantOptions(product)
    if (generation !== sessionGeneration.value) return
    pickerVariants.value = { ...pickerVariants.value, [product.rspuId]: options }
    if (options.length) pickerVariantIds.value = { ...pickerVariantIds.value, [product.rspuId]: options[0]!.variantId }
  } catch {
    if (generation === sessionGeneration.value) pickerVariants.value = { ...pickerVariants.value, [product.rspuId]: [] }
  }
}

async function loadPickerProducts() {
  const request = ++pickerRequest
  const generation = sessionGeneration.value
  pickerLoading.value = true
  try {
    const result = await api.loadImportedProductPage({
      page: 1, size: 100, search: pickerSearch.value.trim(), status: '', managed: false,
    })
    if (request === pickerRequest && generation === sessionGeneration.value) pickerProducts.value = result?.rows ?? []
  } catch {
    if (request === pickerRequest && generation === sessionGeneration.value) pickerProducts.value = []
  } finally {
    if (request === pickerRequest && generation === sessionGeneration.value) pickerLoading.value = false
  }
}

const pickerDisplayProducts = computed(() => {
  const rows = [...pickerProducts.value]
  for (const product of pickerSelection.value.values()) {
    if (!rows.some(row => row.rspuId === product.rspuId)) rows.push(product)
  }
  return rows
})

const pickerDisplayProductsEmpty = computed(() => !pickerDisplayProducts.value.length)

watch(pickerSearch, () => {
  if (!pickerDialog.value?.open) return
  clearTimeout(pickerSearchTimer)
  pickerSearchTimer = setTimeout(() => void loadPickerProducts(), 200)
})

onBeforeUnmount(() => {
  pickerRequest++
  clearTimeout(pickerSearchTimer)
})

function openPicker(bundle: ProductBundle, preselect?: ImportedProduct) {
  pickerBundle.value = bundle
  pickerSelection.value = preselect ? new Map([[preselect.rspuId, preselect]]) : new Map()
  pickerSearch.value = ''
  pickerError.value = ''
  pickerDialog.value?.showModal()
  if (preselect) void ensureVariantOptions(preselect)
  void loadPickerProducts()
}

function togglePickerProduct(product: ImportedProduct) {
  const next = new Map(pickerSelection.value)
  if (next.has(product.rspuId)) next.delete(product.rspuId)
  else {
    next.set(product.rspuId, product)
    void ensureVariantOptions(product)
  }
  pickerSelection.value = next
}

async function confirmPicker() {
  const bundle = pickerBundle.value
  if (!bundle || pickerSaving.value || !pickerSelection.value.size) return
  const generation = sessionGeneration.value
  pickerSaving.value = true
  pickerError.value = ''
  await addProductsToBundle(bundle, [...pickerSelection.value.values()]
    .map(product => ({ product, variantId: pickerVariantIds.value[product.rspuId] })))
  if (generation !== sessionGeneration.value) return
  pickerSaving.value = false
  if (!panelError.value) pickerDialog.value?.close()
  else pickerError.value = panelError.value
}

// 商品卡片「加入组合」入口：无组合时先引导创建，否则向第一个组合选品。
async function addProduct(product: ImportedProduct) {
  if (!available.value || product.status !== 'active') return
  if (!bundles.value.length) {
    pendingProduct.value = product
    openNameDialog(null)
    return
  }
  openPicker(bundles.value[0]!, product)
}

watch(sessionGeneration, () => {
  // 换号时先清空展示、弹窗和旧队列，再加载新账号；旧 Promise 由各自的代次校验丢弃。
  bundlesRequest++
  renderModelsRequest++
  pickerRequest++
  renderRequests.clear()
  saveChains.clear()
  if (renderPollTimer) clearTimeout(renderPollTimer)
  renderPollTimer = undefined
  clearTimeout(pickerSearchTimer)
  bundles.value = []
  bundleRenders.value = {}
  collapsedIds.value = new Set()
  savingIds.value = new Set()
  favoriteSavingIds.value = new Set()
  copyingIds.value = new Set()
  loading.value = true
  available.value = false
  panelError.value = ''
  notice.value = ''
  renderSaving.value = false
  renderError.value = ''
  renderModels.value = []
  renderModelsLoading.value = false
  renderModelsError.value = ''
  renderForm.value.model = ''
  renderBundle.value = null
  nameSaving.value = false
  editingBundle.value = null
  pendingProduct.value = null
  deleting.value = false
  deletingBundle.value = null
  pickerSaving.value = false
  pickerBundle.value = null
  pickerSelection.value = new Map()
  pickerProducts.value = []
  pickerVariants.value = {}
  pickerVariantIds.value = {}
  personalPickerBundle.value = null
  projectPickerBundle.value = null
  personalGroupPicker.value?.close()
  projectGroupPicker.value?.close()
  for (const dialog of [renderDialog.value, manageDialog.value, nameDialog.value, deleteDialog.value, pickerDialog.value]) dialog?.close()
  emit('favoritesChange', [])
  void loadBundles()
}, { flush: 'sync' })

defineExpose({ addProduct, revealBundle, reloadBundles: loadBundles })
</script>

<template>
  <aside data-testid="combo-panel" class="combo-panel relative flex w-full shrink-0 flex-col border border-line bg-white" aria-label="自选组合侧边栏">
    <div class="combo-heading border-b border-line px-3 py-3">
      <h2 class="text-sm font-semibold text-[#1d1d1f]">自选组合</h2>
      <button type="button" class="combo-manage-button" :disabled="!available" @click="openManage">管理</button>
    </div>
    <div v-if="panelError" class="border-b border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{{ panelError }}</div>
    <div v-if="notice" class="border-b border-green/20 bg-green/10 px-3 py-2 text-xs text-green" role="status">{{ notice }}</div>

    <div class="combo-list min-h-0 flex-1 overflow-y-auto px-3 py-3">
      <p v-if="loading" class="text-xs text-muted" role="status">组合加载中…</p>
      <p v-else-if="!available" class="text-xs text-muted">组合服务暂不可用。<button type="button" class="font-semibold underline" @click="loadBundles">重试</button></p>
      <p v-else-if="!bundles.length" class="mb-3 text-xs text-muted">还没有组合，点击下方按钮创建。</p>
      <ul class="space-y-4">
        <li v-for="bundle in bundles" :key="bundle.bundleId" data-testid="combo-card" :data-bundle-id="bundle.bundleId"
          class="combo-card" :class="{ 'is-collapsed': isCollapsed(bundle.bundleId) }"
          @dragover.prevent @drop.prevent="onDrop(bundle, $event)">
          <div class="combo-card-head">
            <button type="button" class="combo-name" :title="`${bundle.name}（双击重命名）`" @dblclick="openNameDialog(bundle)">{{ bundle.name }}</button>
            <span class="combo-count">{{ bundle.items.length }}/5</span>
            <button type="button" class="combo-icon" :aria-label="isCollapsed(bundle.bundleId) ? '展开组合' : '收起组合'"
              :aria-expanded="!isCollapsed(bundle.bundleId)" @click="toggleCollapsed(bundle.bundleId)">
              <AppIcon name="chevronDown" size="3.5" :class="{ '-rotate-90': isCollapsed(bundle.bundleId) }" />
            </button>
          </div>
          <div v-show="!isCollapsed(bundle.bundleId)" class="combo-card-body">
            <div class="combo-thumbs">
              <div v-for="item in bundle.items.slice(0, 5)" :key="`${item.rspuId}-${item.variantId}`"
                class="combo-thumb" :title="`${item.name || item.rspuId} · ${item.variant || '默认规格'} · 数量 ×${item.quantity}`">
                <NuxtLink v-if="item.available !== false && item.name" :to="catalogProductPath(item.rspuId)" class="combo-thumb-link" :aria-label="`查看${item.name}详情`">
                  <ProductImagePreview :src="item.imageUrl" :alt="item.name || ''" size="small" />
                </NuxtLink>
                <div v-else class="combo-thumb-link">
                  <ProductImagePreview :src="item.imageUrl" alt="" size="small" />
                  <span class="combo-invalid">已失效</span>
                </div>
                <button type="button" class="combo-thumb-remove" :aria-label="`移除${item.name || item.rspuId}`"
                  :disabled="isSaving(bundle.bundleId)" @click="removeItem(bundle, item)">×</button>
              </div>
              <button v-for="slot in Math.max(0, 5 - Math.min(bundle.items.length, 5))" :key="`empty-${slot}`" type="button"
                aria-label="添加商品" class="combo-placeholder" :disabled="isSaving(bundle.bundleId)" @click="openPicker(bundle)">＋</button>
              <button type="button" class="combo-render-tile" :class="{ 'has-img': renderFor(bundle.bundleId)?.status === 'SUCCEEDED' && renderFor(bundle.bundleId)?.imageUrl }"
                :aria-label="`${bundle.name}${renderStatus(renderFor(bundle.bundleId))}设置`" @click="openRender(bundle)">
                <img v-if="renderFor(bundle.bundleId)?.status === 'SUCCEEDED' && renderFor(bundle.bundleId)?.imageUrl"
                  :src="renderFor(bundle.bundleId)?.imageUrl || ''" :alt="`${bundle.name} AI 组合效果图`">
                <span class="combo-render-badge">AI</span>
                <span v-if="renderActive(renderFor(bundle.bundleId))" class="combo-render-spinner" aria-hidden="true" />
                <AppIcon v-else-if="!renderFor(bundle.bundleId)?.imageUrl" name="reference" size="5" />
                <span class="combo-render-text">{{ renderStatus(renderFor(bundle.bundleId)) }}</span>
              </button>
            </div>
            <p class="combo-help">拖入商品或点空位＋添加；双击名称重命名；第 6 格生成 AI 效果图</p>
            <div class="combo-actions" aria-label="组合操作">
              <button type="button" class="combo-icon" :class="{ 'is-on': isProjectFavorite(bundle) }"
                :aria-pressed="isProjectFavorite(bundle)" :aria-label="isProjectFavorite(bundle) ? '取消项目收藏' : '加入项目收藏'"
                :disabled="isFavoriteSaving(bundle.bundleId, 'PROJECT')" title="项目收藏" @click="openProjectFavorite(bundle, $event.currentTarget as HTMLElement)">
                <AppIcon name="folder" size="4" />
              </button>
              <button type="button" class="combo-icon" :class="{ 'is-on': bundle.personalFavorite }"
                :aria-pressed="!!bundle.personalFavorite" :aria-label="bundle.personalFavorite ? '取消个人收藏' : '加入个人收藏'"
                :disabled="isFavoriteSaving(bundle.bundleId, 'PERSONAL')" title="个人收藏" @click="togglePersonalFavorite(bundle, $event.currentTarget as HTMLElement)">
                <AppIcon :name="bundle.personalFavorite ? 'heartSolid' : 'heart'" size="4" />
              </button>
              <button type="button" class="combo-icon" aria-label="复制组合" title="复制组合"
                :disabled="isSaving(bundle.bundleId) || bundles.length >= PRODUCT_BUNDLE_LIMIT" @click="duplicateBundle(bundle)">
                <AppIcon name="note" size="4" />
              </button>
              <button type="button" class="combo-icon combo-delete" aria-label="删除组合" title="删除组合"
                :disabled="isSaving(bundle.bundleId)" @click="askDelete(bundle)">
                <AppIcon name="trash" size="4" />
              </button>
            </div>
            <div class="combo-summary">
              <span>{{ bundleQuantity(bundle) }} 件商品</span>
              <span>合计 <strong>{{ bundleTotalLabel(bundle) }}</strong></span>
            </div>
          </div>
        </li>
      </ul>
    </div>

    <div class="combo-create-wrap border-t border-line px-3 py-3">
      <button type="button" class="w-full border border-bronze py-2 text-xs font-semibold text-bronze-dark transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="!available || bundles.length >= PRODUCT_BUNDLE_LIMIT" :title="bundles.length >= PRODUCT_BUNDLE_LIMIT ? PRODUCT_BUNDLE_LIMIT_MESSAGE : undefined"
        @click="openNameDialog(null)">＋ 创建新的组合</button>
      <p v-if="bundles.length >= PRODUCT_BUNDLE_LIMIT" class="mt-2 text-center text-xs text-muted">{{ PRODUCT_BUNDLE_LIMIT_MESSAGE }}</p>
    </div>

    <dialog ref="renderDialog" class="combo-modal combo-render-modal m-auto" aria-label="AI 组合渲染">
      <div class="combo-modal-head">
        <div><h2>AI 组合渲染</h2><p>{{ currentRenderBundle?.name }} · 根据商品参考图生成，不代表已确认的空间排版</p></div>
        <button type="button" class="combo-icon" aria-label="关闭组合渲染" @click="renderDialog?.close()"><AppIcon name="close" size="5" /></button>
      </div>
      <div class="combo-render-body">
        <section class="combo-render-settings" aria-label="渲染设置">
          <div>
            <h3>组合产品（最多 5 种）</h3>
            <ul class="combo-render-products">
              <li v-for="item in currentRenderBundle?.items" :key="`${item.rspuId}-${item.variantId}`">
                <span><ProductImagePreview :src="item.imageUrl" alt="" size="small" /></span>
                <div><strong>{{ item.name || item.rspuId }}</strong><small>{{ item.variant || '默认规格' }} · 数量 ×{{ item.quantity }}</small></div>
              </li>
            </ul>
            <p v-if="!currentRenderBundle?.items.length" class="combo-render-empty-products">请先向组合中添加商品。</p>
          </div>
          <label>生图模型
            <select v-model="renderForm.model" data-testid="combo-render-model" aria-label="组合生图模型" required
              :disabled="renderActive(currentRender) || renderModelsLoading">
              <option value="" disabled>{{ renderModelsLoading ? '正在读取模型…' : renderModels.length ? '请选择生图模型' : '暂无可用模型' }}</option>
              <option v-for="option in renderModels" :key="option.id" :value="option.id">{{ option.label || option.id }}</option>
            </select>
          </label>
          <label>提示词
            <textarea v-model="renderForm.prompt" aria-label="渲染提示词" maxlength="500" rows="4"
              :disabled="renderActive(currentRender)" placeholder="例如：现代简约办公洽谈区，胡桃木地板，午后自然光从落地窗照进来" />
          </label>
          <div class="combo-render-selects">
            <label>风格<select v-model="renderForm.style" aria-label="渲染风格" :disabled="renderActive(currentRender)">
              <option value="modern">现代简约</option><option value="natural">自然原木</option><option value="premium">现代轻奢</option>
            </select></label>
            <label>视角<select v-model="renderForm.angle" aria-label="渲染视角" :disabled="renderActive(currentRender)">
              <option value="perspective">人眼平视</option><option value="wide">广角整体</option><option value="detail">近景产品</option>
            </select></label>
            <label>光线<select v-model="renderForm.lighting" aria-label="渲染光线" :disabled="renderActive(currentRender)">
              <option value="daylight">自然日光</option><option value="warm">温暖灯光</option><option value="soft">均匀柔光</option>
            </select></label>
          </div>
        </section>
        <section class="combo-render-result" aria-label="渲染结果" :aria-busy="renderSaving || renderActive(currentRender)">
          <div class="combo-render-preview">
            <img v-if="currentRender?.status === 'SUCCEEDED' && currentRender.imageUrl" :src="currentRender.imageUrl" :alt="`${currentRenderBundle?.name || '组合'} AI 效果图`">
            <div v-else-if="renderSaving || renderActive(currentRender)" class="combo-render-wait" role="status">
              <span class="combo-render-spinner" /><strong>AI 正在生成效果图</strong><p>可关闭窗口继续选品，完成后会显示在组合第 6 格。</p>
            </div>
            <div v-else class="combo-render-placeholder"><AppIcon name="reference" size="8" /><strong>尚未生成效果图</strong><p>设置风格、视角和光线后开始渲染。</p></div>
          </div>
          <p v-if="currentRender?.stale" class="combo-render-warning" role="status">组合商品已变化，当前图片是旧版本，请重新生成。</p>
          <p v-if="renderError || renderModelsError || currentRender?.errorMessage" class="combo-render-error" role="alert">{{ renderError || renderModelsError || currentRender?.errorMessage }}</p>
          <div class="combo-render-actions">
            <button v-if="currentRender?.imageUrl" type="button" class="secondary" :disabled="renderSaving || renderActive(currentRender)" @click="clearRender">清除渲染图</button>
            <span />
            <button type="button" class="secondary" @click="renderDialog?.close()">关闭</button>
            <button type="button" class="primary" :disabled="renderSaving || renderActive(currentRender) || !currentRenderBundle?.items.length || renderModelsLoading || !renderForm.model" @click="confirmRender">
              {{ renderSaving ? '正在提交…' : renderActive(currentRender) ? '生成中…' : currentRender?.imageUrl ? '重新生成' : '开始渲染' }}
            </button>
          </div>
        </section>
      </div>
    </dialog>

    <dialog ref="manageDialog" class="combo-modal m-auto w-[min(780px,calc(100%_-_32px))]" aria-label="自由组合管理">
      <div class="combo-modal-head">
        <div><h2>自由组合管理</h2><p>共 {{ bundles.length }} 个组合，复制不会继承收藏状态</p></div>
        <button type="button" class="combo-icon" aria-label="关闭组合管理" @click="manageDialog?.close()"><AppIcon name="close" size="5" /></button>
      </div>
      <div class="combo-manage-tools">
        <input v-model="manageSearch" type="search" aria-label="搜索组合" placeholder="搜索组合名称">
        <button type="button" :disabled="bundles.length >= PRODUCT_BUNDLE_LIMIT" @click="openNameDialog(null)">＋ 新建组合</button>
      </div>
      <div class="combo-manage-list">
        <p v-if="!managedBundles.length" class="combo-manage-empty">没有匹配的组合</p>
        <article v-for="bundle in managedBundles" :key="bundle.bundleId" class="combo-manage-row">
          <div class="combo-manage-preview"><ProductImagePreview :src="bundle.items[0]?.imageUrl" alt="" size="small" /></div>
          <div class="min-w-0 flex-1">
            <button type="button" class="combo-manage-name" title="双击重命名" @dblclick="openNameDialog(bundle)">{{ bundle.name }}</button>
            <p>{{ bundleQuantity(bundle) }} 件商品 · {{ bundleTotalLabel(bundle) }}</p>
          </div>
          <div class="combo-manage-ops">
            <button type="button" @click="openNameDialog(bundle)">重命名</button>
            <button type="button" :disabled="isSaving(bundle.bundleId) || bundles.length >= PRODUCT_BUNDLE_LIMIT" @click="duplicateBundle(bundle)">复制</button>
            <button type="button" class="danger" :disabled="isSaving(bundle.bundleId)" @click="askDelete(bundle)">删除</button>
          </div>
        </article>
      </div>
    </dialog>

    <dialog ref="nameDialog" class="m-auto w-[min(400px,calc(100%_-_32px))] rounded-2xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/30"
      aria-label="命名组合" @close="editingBundle = null">
      <form class="p-6" @submit.prevent="confirmName">
        <h2 class="mb-4 text-lg font-bold">{{ editingBundle ? '重命名组合' : '创建新的组合' }}</h2>
        <input v-model="nameInput" type="text" aria-label="组合名称" maxlength="100" placeholder="给组合起个名字，例如：会议洽谈组合"
          class="w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-sm outline-bronze">
        <p v-if="nameError" class="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{{ nameError }}</p>
        <div class="mt-5 flex justify-end gap-3">
          <button type="button" class="rounded-lg border border-line px-4 py-2 text-sm disabled:opacity-50" :disabled="nameSaving" @click="nameDialog?.close()">取消</button>
          <button type="submit" class="rounded-lg bg-bronze px-4 py-2 text-sm font-semibold text-white transition hover:bg-bronze-dark disabled:opacity-50" :disabled="nameSaving">{{ nameSaving ? '保存中…' : '确认' }}</button>
        </div>
      </form>
    </dialog>

    <dialog ref="deleteDialog" class="m-auto w-[min(400px,calc(100%_-_32px))] rounded-2xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/30" aria-label="删除组合">
      <div class="p-6">
        <h2 class="mb-4 text-lg font-bold">删除组合</h2>
        <p class="text-sm leading-6">确定删除组合「<strong>{{ deletingBundle?.name }}</strong>」吗？仅解散组合，不会删除商品本身。</p>
        <p v-if="deleteError" class="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{{ deleteError }}</p>
        <div class="mt-5 flex justify-end gap-3">
          <button type="button" class="rounded-lg border border-line px-4 py-2 text-sm disabled:opacity-50" :disabled="deleting" @click="deleteDialog?.close()">取消</button>
          <button type="button" class="rounded-lg bg-[#b3402f] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#9c3627] disabled:opacity-50" :disabled="deleting" @click="confirmDelete">{{ deleting ? '删除中…' : '确认删除' }}</button>
        </div>
      </div>
    </dialog>

    <dialog ref="pickerDialog" class="m-auto w-[min(520px,calc(100%_-_32px))] rounded-2xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/30" aria-label="选择商品">
      <div class="flex max-h-[80dvh] min-h-0 flex-col p-6">
        <h2 class="mb-1 text-lg font-bold">选择商品</h2>
        <p class="mb-4 text-xs text-muted">加入「{{ pickerBundle?.name }}」，每组最多 5 个，已选 {{ pickerSelection.size }} 个</p>
        <input v-model="pickerSearch" type="search" aria-label="搜索商品" placeholder="搜索商品名称、编码"
          class="mb-3 w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-sm outline-bronze">
        <div class="min-h-0 flex-1 overflow-y-auto">
          <ul class="space-y-2">
            <li v-for="product in pickerDisplayProducts" :key="product.rspuId">
              <label class="flex cursor-pointer items-center gap-3 rounded-lg border border-line p-2.5 transition hover:border-bronze/60"
                :class="{ 'opacity-50': pickerExistingIds.has(product.rspuId) || product.status !== 'active' }">
                <input type="checkbox" class="h-4 w-4 shrink-0 accent-bronze" :aria-label="product.productName || product.rspuId"
                  :checked="pickerSelection.has(product.rspuId)"
                  :disabled="pickerExistingIds.has(product.rspuId) || product.status !== 'active'"
                  @change="togglePickerProduct(product)">
                <div class="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-line bg-white">
                  <ProductImagePreview :src="product.primaryImageUrl" alt="" size="small" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-semibold">{{ product.productName || product.rspuId }}</p>
                  <p class="text-xs text-muted">{{ product.rspuCode || product.rspuId }}</p>
                </div>
                <span v-if="pickerExistingIds.has(product.rspuId)" class="shrink-0 text-xs text-muted">已加入</span>
                <span v-else-if="product.status !== 'active'" class="shrink-0 text-xs text-muted">非在售</span>
              </label>
              <select v-if="pickerSelection.has(product.rspuId) && (pickerVariants[product.rspuId]?.length || 0) >= 1"
                v-model="pickerVariantIds[product.rspuId]" aria-label="选择商品规格"
                class="mt-1 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-xs outline-bronze" @click.stop>
                <option v-for="option in pickerVariants[product.rspuId]" :key="option.variantId" :value="option.variantId">{{ option.displayName || option.variantId }}</option>
              </select>
            </li>
          </ul>
          <p v-if="pickerLoading" class="py-6 text-center text-xs text-muted" role="status">商品加载中…</p>
          <p v-else-if="pickerDisplayProductsEmpty" class="py-6 text-center text-xs text-muted">没有匹配的商品</p>
        </div>
        <p v-if="pickerError" class="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{{ pickerError }}</p>
        <div class="mt-5 flex justify-end gap-3">
          <button type="button" class="rounded-lg border border-line px-4 py-2 text-sm disabled:opacity-50" :disabled="pickerSaving" @click="pickerDialog?.close()">取消</button>
          <button type="button" class="rounded-lg bg-bronze px-4 py-2 text-sm font-semibold text-white transition hover:bg-bronze-dark disabled:opacity-50"
            :disabled="pickerSaving || !pickerSelection.size" @click="confirmPicker">{{ pickerSaving ? '加入中…' : '确认加入' }}</button>
        </div>
      </div>
    </dialog>
    <PersonalFavoriteGroupPicker ref="personalGroupPicker"
      :busy="personalPickerBundle ? isFavoriteSaving(personalPickerBundle.bundleId, 'PERSONAL') : false"
      @select="saveBundleToPersonalGroup" />
    <PersonalFavoriteGroupPicker ref="projectGroupPicker" mode="project"
      :busy="projectPickerBundle ? isFavoriteSaving(projectPickerBundle.bundleId, 'PROJECT') : false"
      @select="saveBundleToProject" />
  </aside>
</template>

<style scoped>
.combo-panel { color: #1d1d1f; }
.combo-heading { display: flex; flex: none; align-items: center; justify-content: space-between; gap: 8px; }
.combo-manage-button { flex: none; border: 1px solid #e8e8ed; border-radius: 6px; background: #fff; padding: 4px 10px; color: #6e6e73; font-size: 11.5px; }
.combo-manage-button:hover { border-color: #7b3fbf; background: #f7f2fc; color: #7b3fbf; }
.combo-list { scrollbar-color: #d2d2d7 transparent; scrollbar-width: thin; }
.combo-card { min-width: 0; border-top: 1px solid #e8e8ed; padding-top: 12px; }
.combo-card:first-child { border-top: 0; padding-top: 0; }
.combo-card-head { display: flex; min-width: 0; align-items: center; gap: 5px; }
.combo-name { min-width: 0; flex: 1; overflow: hidden; border: 0; background: none; padding: 2px 0; color: #1d1d1f; font-size: 13px; font-weight: 600; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
.combo-name:hover { color: #7b3fbf; }
.combo-count { flex: none; color: #86868b; font-size: 10px; }
.combo-card-body { display: grid; gap: 9px; margin-top: 8px; }
.combo-thumbs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.combo-thumb, .combo-placeholder, .combo-render-tile { position: relative; aspect-ratio: 1; min-width: 0; overflow: hidden; background: #fff; }
.combo-thumb { border: 1px solid #f0f0f2; }
.combo-thumb:hover { border-color: #7b3fbf; }
.combo-thumb-link { display: block; width: 100%; height: 100%; }
.combo-thumb-remove { position: absolute; right: 3px; top: 3px; z-index: 2; display: grid; width: 18px; height: 18px; place-items: center; border: 0; border-radius: 50%; background: rgb(255 255 255 / 88%); padding: 0; color: #6e6e73; font-size: 13px; line-height: 1; }
.combo-thumb-remove:hover { background: #fff; color: #b3402f; }
.combo-invalid { position: absolute; inset-inline: 0; bottom: 0; background: rgb(29 29 31 / 62%); padding: 2px; color: #fff; font-size: 9px; text-align: center; }
.combo-placeholder { border: 1px dashed #d2d2d7; color: #c9cdd4; font-size: 18px; }
.combo-placeholder:hover { border-color: #7b3fbf; color: #7b3fbf; }
.combo-render-tile { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; border: 1px dashed #c9a8e8; background: #f7f2fc; padding: 4px; color: #7b3fbf; }
.combo-render-tile:hover { border-color: #7b3fbf; background: #f1e8fa; }
.combo-render-tile.has-img { border-style: solid; border-color: #e8e8ed; background: #fff; }
.combo-render-tile img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.combo-render-badge { position: absolute; left: 4px; top: 4px; z-index: 1; border-radius: 4px; background: rgb(123 63 191 / 92%); padding: 2px 5px; color: #fff; font-size: 9px; line-height: 1.3; }
.combo-render-text { position: relative; z-index: 1; font-size: 10px; line-height: 1.2; }
.combo-render-tile.has-img .combo-render-text { align-self: stretch; margin: auto -4px -4px; background: rgb(29 29 31 / 68%); padding: 4px 2px; color: #fff; }
.combo-render-spinner { display: inline-block; width: 22px; height: 22px; flex: none; border: 2px solid #e5d7f2; border-top-color: #7b3fbf; border-radius: 50%; animation: combo-render-spin .8s linear infinite; }
@keyframes combo-render-spin { to { transform: rotate(360deg); } }
.combo-help { color: #86868b; font-size: 10px; line-height: 1.5; }
.combo-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
.combo-icon { display: inline-flex; width: 26px; height: 26px; flex: none; align-items: center; justify-content: center; border: 0; border-radius: 6px; background: none; padding: 0; color: #6e6e73; }
.combo-icon:hover { background: #f5f5f7; color: #7b3fbf; }
.combo-icon.is-on { background: #7b3fbf; color: #fff; }
.combo-delete:hover { background: #fdecea; color: #b3402f; }
.combo-icon:disabled, .combo-thumb-remove:disabled { cursor: not-allowed; opacity: .4; }
.combo-summary { display: flex; align-items: center; justify-content: flex-end; gap: 12px; color: #6e6e73; font-size: 11px; }
.combo-summary strong { color: #7b3fbf; font-weight: 600; }
.combo-modal { max-height: 84dvh; overflow: hidden; border: 1px solid #e8e8ed; border-radius: 16px; background: #fff; padding: 0; color: #1d1d1f; box-shadow: 0 24px 64px rgb(31 32 36 / 24%); }
.combo-modal::backdrop { background: rgb(20 21 26 / 45%); }
.combo-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 1px solid #f0f0f2; padding: 14px 18px; }
.combo-modal-head h2 { font-size: 15px; font-weight: 600; }
.combo-modal-head p { margin-top: 3px; color: #86868b; font-size: 11.5px; }
.combo-manage-tools { display: flex; gap: 10px; border-bottom: 1px solid #f0f0f2; padding: 10px 18px; }
.combo-manage-tools input { min-width: 0; flex: 1; border: 1px solid #d2d2d7; border-radius: 8px; background: #fff; padding: 8px 10px; font-size: 12.5px; outline-color: #7b3fbf; }
.combo-manage-tools button { flex: none; border: 1px solid #7b3fbf; border-radius: 8px; background: #7b3fbf; padding: 8px 12px; color: #fff; font-size: 12px; }
.combo-manage-list { max-height: calc(84dvh - 130px); overflow-y: auto; padding: 10px 14px 14px; }
.combo-manage-row { display: flex; min-width: 0; align-items: center; gap: 12px; border: 1px solid #f0f0f2; border-radius: 10px; padding: 10px 12px; }
.combo-manage-row + .combo-manage-row { margin-top: 8px; }
.combo-manage-preview { width: 42px; height: 42px; flex: none; overflow: hidden; border-radius: 4px; background: #f5f5f7; }
.combo-manage-name { display: block; max-width: 100%; overflow: hidden; border: 0; background: none; padding: 0; font-size: 13px; font-weight: 600; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
.combo-manage-row p { margin-top: 4px; color: #86868b; font-size: 11px; }
.combo-manage-ops { display: flex; flex: none; gap: 3px; }
.combo-manage-ops button { border: 0; border-radius: 6px; background: none; padding: 6px 8px; color: #6e6e73; font-size: 12px; }
.combo-manage-ops button:hover { background: #f7f2fc; color: #7b3fbf; }
.combo-manage-ops .danger:hover { background: #fdecea; color: #b3402f; }
.combo-manage-empty { padding: 40px 0; color: #86868b; font-size: 12px; text-align: center; }
.combo-render-modal { width: min(1020px, calc(100% - 32px)); height: min(640px, 84dvh); }
.combo-render-modal[open] { display: flex; flex-direction: column; }
.combo-render-body { display: grid; min-height: 0; flex: 1; grid-template-columns: minmax(280px, .8fr) minmax(0, 1.2fr); }
.combo-render-settings { display: flex; min-height: 0; flex-direction: column; gap: 20px; overflow-y: auto; border-right: 1px solid #f0f0f2; padding: 20px; }
.combo-render-settings h3 { margin-bottom: 10px; font-size: 12px; font-weight: 600; }
.combo-render-products { display: grid; gap: 8px; }
.combo-render-products li { display: flex; min-width: 0; align-items: center; gap: 10px; border: 1px solid #f0f0f2; padding: 7px; }
.combo-render-products li > span { width: 42px; height: 42px; flex: none; background: #f5f5f7; }
.combo-render-products li > div { min-width: 0; }
.combo-render-products strong, .combo-render-products small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.combo-render-products strong { font-size: 12px; }
.combo-render-products small { margin-top: 4px; color: #86868b; font-size: 10.5px; }
.combo-render-settings > label { display: grid; gap: 8px; font-size: 12px; font-weight: 600; }
.combo-render-settings textarea { resize: vertical; border: 1px solid #d2d2d7; border-radius: 8px; background: #fff; padding: 10px; font-size: 12px; font-weight: 400; line-height: 1.6; outline-color: #7b3fbf; }
.combo-render-selects { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.combo-render-selects label { display: grid; gap: 6px; color: #6e6e73; font-size: 11px; }
.combo-render-selects select { min-width: 0; border: 1px solid #d2d2d7; background: #fff; padding: 8px 5px; color: #1d1d1f; font-size: 11px; }
.combo-render-result { display: flex; min-width: 0; min-height: 0; flex-direction: column; padding: 20px; }
.combo-render-preview { display: grid; min-height: 0; flex: 1; place-items: center; overflow: hidden; border: 1px solid #f0f0f2; background: #f5f5f7; }
.combo-render-preview > img { width: 100%; height: 100%; object-fit: contain; }
.combo-render-placeholder, .combo-render-wait { display: flex; max-width: 320px; flex-direction: column; align-items: center; gap: 10px; padding: 24px; color: #7b3fbf; text-align: center; }
.combo-render-placeholder strong, .combo-render-wait strong { color: #1d1d1f; font-size: 14px; }
.combo-render-placeholder p, .combo-render-wait p { color: #86868b; font-size: 11.5px; line-height: 1.6; }
.combo-render-warning, .combo-render-error { margin-top: 10px; padding: 8px 10px; font-size: 11px; line-height: 1.5; }
.combo-render-warning { background: #fff7e6; color: #875b12; }
.combo-render-error { background: #fdecea; color: #9c3627; }
.combo-render-actions { display: flex; flex: none; align-items: center; gap: 8px; padding-top: 14px; }
.combo-render-actions span { flex: 1; }
.combo-render-actions button { border: 1px solid #7b3fbf; border-radius: 8px; padding: 8px 14px; font-size: 12px; }
.combo-render-actions .secondary { border-color: #d2d2d7; background: #fff; color: #6e6e73; }
.combo-render-actions .primary { background: #7b3fbf; color: #fff; }
.combo-render-actions button:disabled { cursor: not-allowed; opacity: .5; }
.combo-render-empty-products { border: 1px dashed #d2d2d7; padding: 18px; color: #86868b; font-size: 11px; text-align: center; }
@media (max-width: 760px) {
  .combo-render-modal { height: 90dvh; }
  .combo-render-body { display: block; overflow-y: auto; }
  .combo-render-settings { overflow: visible; border-right: 0; border-bottom: 1px solid #f0f0f2; }
  .combo-render-result { min-height: 420px; }
}
@media (max-width: 1024px) {
  .combo-thumbs { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (max-width: 680px) {
  .combo-thumbs { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .combo-manage-row { flex-wrap: wrap; }
  .combo-manage-ops { width: 100%; justify-content: flex-end; }
  .combo-manage-tools { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .combo-card :deep(svg) { transition: none; }
  .combo-render-spinner { animation: none; }
}
</style>
