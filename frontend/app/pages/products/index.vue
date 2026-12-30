<script setup lang="ts">
import type { CatalogBrowseFacets, CatalogBrowseRow, CatalogProductFilters, ImportedProduct } from '~/types/imported-products'
import type { ProductBundle } from '~/types/productScheme'
import { catalogSelectionKeyword, matchCatalogCategoryOption, type CatalogSelectionSlot } from '~/utils/catalogSelection'
import { groupSelectionCandidates, formatScore } from '~/utils/catalogRecommendationSelection'
import { cloneProductFilters, countProductFilters, emptyProductFilters, FILTER_KEYS } from '~/utils/productFilter'
import { localProductId } from '~/utils/catalogProductReference'
import { localCatalogProduct } from '~/utils/localCatalogProduct'
import { CATALOG_AUTO_PAGE_SIZE, CATALOG_PAGE_SIZE_OPTIONS, catalogPageSizeSelectValue, computeCatalogAutoPageSize } from '~/utils/catalogPageSize'

const api = useOfficeApi()
const workspace = useWorkspaceStore()
const { storageScope, sessionGeneration } = useAuth()
const serverProducts = ref<CatalogBrowseRow[]>([])
const resultTotal = ref(0)
const catalogTotal = ref(0)
const catalogFacets = ref<CatalogBrowseFacets | null>(null)
const facets = computed(() => catalogFacets.value?.advanced ?? null)
const appliedFilters = ref<CatalogProductFilters>(emptyProductFilters())
const filtersOpen = ref(false)
const advancedOpen = ref(false)
const advancedSaving = ref(false)
const advancedError = ref('')
let advancedApplyRequest = 0
const localCategoryLabels = shallowRef(new Map<string, string>())
const localTotal = ref(0)
const canManageLocal = ref(false)
const sharedUnavailable = ref(false)
let localCategoriesRequested = false
const collectionItems = ref<ImportedProduct[]>([])
const loadingCollectionItems = ref(false)
const failedCollectionItems = ref(false)
const facetLoading = ref(false)
const facetError = ref('')
let facetRequest = 0
let loadingFacetKey: string | null = null
let loadedFacetKey: string | null = null
let listRequest = 0

const isLoading = ref(true)
const listError = ref<string | null>(null)
const actionError = ref<string | null>(null)
const actionMessage = ref<string | null>(null)
const search = ref('')
const submittedSearch = ref('')
const descriptionMode = ref(false)
const description = ref('')
type CatalogSmartSearchState = { searchId: string, label: string, keywordOnly: boolean, scope: 'shared' | 'local' }
const smartSource = ref<'shared' | 'local'>('shared')
const smartSearch = ref<CatalogSmartSearchState | null>(null)
const smartPending = ref(false)
const smartError = ref('')
const referenceInput = ref<HTMLInputElement | null>(null)
const searchId = computed(() => smartSearch.value?.searchId ?? '')
const effectiveKeyword = computed(() => searchId.value ? '' : submittedSearch.value)
const {
  items: suggestionItems,
  open: suggestionsOpen,
  activeIndex: suggestionIndex,
  schedule: scheduleSuggestions,
  close: closeSuggestions,
  reset: resetSuggestions,
  move: moveSuggestion,
  current: currentSuggestion,
} = useCatalogSearchSuggestions('catalog')
let smartRequest = 0
const category = ref('')
const color = ref('')
const currentPage = ref(1)
const pageSize = ref(20)
type CatalogPageSizeMode = 'auto' | 'manual'
const pageSizeMode = ref<CatalogPageSizeMode>('auto')
const pageInput = ref(1)
const pageSizeOptions = CATALOG_PAGE_SIZE_OPTIONS
const pageSizeSelectValue = computed(() => catalogPageSizeSelectValue(pageSizeMode.value === 'auto', pageSize.value))
const productGridHost = ref<HTMLElement | null>(null)
const catalogSplit = ref<HTMLElement | null>(null)
const catalogViewportHeight = ref(680)
let autoPageSizeObserver: ResizeObserver | null = null
let measuredAutoLayout = ''
interface CatalogListCache {
  selectionQuery: string
  search: string
  submittedSearch: string
  category: string
  color: string
  appliedFilters: CatalogProductFilters
  currentPage: number
  pageSize: number
  pageSizeMode: CatalogPageSizeMode
  measuredAutoLayout: string
  serverProducts: CatalogBrowseRow[]
  resultTotal: number
  catalogTotal: number
  localTotal: number
  canManageLocal: boolean
  sharedUnavailable: boolean
  catalogFacets: CatalogBrowseFacets | null
  catalogFacetKey: string | null
  catalogStatus: { workspaceEnabled: boolean, dealer: boolean, effectiveVisible: boolean } | null
  catalogStatusReady: boolean
  smartSource: 'shared' | 'local'
  smartSearch: CatalogSmartSearchState | null
}
const listCache = useState<Record<string, CatalogListCache | null>>('office-catalog-list-cache', () => ({}))
const selectionCache = useState<Record<string, CatalogListCache | null>>('office-catalog-selection-cache', () => ({}))
let restoringCatalog = false
let resettingCatalogFilters = 0
let syncingSelectionSearch = 0

function activeCache() {
  return selectionActive.value ? selectionCache.value : listCache.value
}

function activeCacheKey() {
  if (!selectionActive.value) return storageScope.value
  return [storageScope.value, selectionFloorId.value, selectionZoneId.value, selectionTargetIds.value.join(',')].join('\u0000')
}

function currentSelectionQuery() {
  return selectionActive.value ? JSON.stringify([catalogMode.value, catalogCategory.value, selectionSearch.value]) : ''
}

function saveCatalogCache(cache: ReturnType<typeof activeCache>, key: string, selectionQuery: string) {
  const facetKey = currentFacetKey()
  const currentFacets = loadedFacetKey === facetKey ? catalogFacets.value : null
  const cachedFacets = cache[key]?.catalogFacetKey === facetKey ? cache[key]?.catalogFacets : null
  const facetsForKey = currentFacets ?? cachedFacets ?? null
  cache[key] = {
    ...cache[key],
    selectionQuery,
    search: search.value,
    submittedSearch: submittedSearch.value,
    category: category.value,
    color: color.value,
    appliedFilters: cloneProductFilters(appliedFilters.value),
    currentPage: currentPage.value,
    pageSize: pageSize.value,
    pageSizeMode: pageSizeMode.value,
    measuredAutoLayout,
    serverProducts: serverProducts.value,
    resultTotal: resultTotal.value,
    catalogTotal: catalogTotal.value,
    localTotal: localTotal.value,
    canManageLocal: canManageLocal.value,
    sharedUnavailable: sharedUnavailable.value,
    catalogFacets: facetsForKey,
    catalogFacetKey: facetsForKey ? facetKey : null,
    catalogStatus: catalogStatus.value ?? cache[key]?.catalogStatus ?? null,
    catalogStatusReady: catalogStatusReady.value,
    smartSource: smartSource.value,
    smartSearch: smartSearch.value ? { ...smartSearch.value } : null,
  }
}

function restoreCatalogCache() {
  const cached = activeCache()[activeCacheKey()]
  if (!cached || cached.selectionQuery !== currentSelectionQuery()) return false
  restoringCatalog = true
  search.value = cached.search
  submittedSearch.value = cached.submittedSearch
  // 选品模式的分类由 URL（槽位品类）驱动，不从缓存恢复，避免与当前位置品类冲突。
  if (!selectionActive.value) category.value = cached.category
  color.value = cached.color
  appliedFilters.value = cloneProductFilters(cached.appliedFilters)
  pageSizeMode.value = cached.pageSizeMode ?? 'auto'
  measuredAutoLayout = cached.measuredAutoLayout ?? ''
  pageSize.value = cached.pageSize
  currentPage.value = cached.currentPage
  pageInput.value = cached.currentPage
  serverProducts.value = cached.serverProducts
  resultTotal.value = cached.resultTotal
  catalogTotal.value = cached.catalogTotal
  localTotal.value = cached.localTotal
  canManageLocal.value = cached.canManageLocal
  sharedUnavailable.value = cached.sharedUnavailable
  const restoreFacets = cached.catalogFacetKey && cached.catalogFacetKey === currentFacetKey()
  catalogFacets.value = restoreFacets ? cached.catalogFacets : null
  loadedFacetKey = restoreFacets ? cached.catalogFacetKey : null
  catalogStatus.value = cached.catalogStatus
  catalogStatusReady.value = cached.catalogStatusReady
  smartSource.value = cached.smartSource ?? 'shared'
  smartSearch.value = cached.smartSearch ? { ...cached.smartSearch } : null
  smartPending.value = false
  smartError.value = ''
  isLoading.value = false
  // 恢复时保留上次的“公共库不可用”提示，不能把错误态显示成空结果。
  listError.value = cached.sharedUnavailable && !cached.localTotal ? '公共库暂时无法加载' : null
  nextTick(() => { restoringCatalog = false })
  return true
}
const removingFavoriteProduct = ref<ImportedProduct | null>(null)
const removingFavorite = ref(false)
const removeFavoriteError = ref<string | null>(null)
const removeFavoriteDialog = ref<HTMLDialogElement | null>(null)
const favoriteProductIds = ref<Set<string>>(new Set())
const projectFavoriteProductIds = ref<Set<string>>(new Set())
const favoriteStatusError = ref<string | null>(null)
const projectFavoriteStatusError = ref<string | null>(null)
const favoriteLoading = ref(true)
const projectFavoriteLoading = ref(false)
const bundlesAvailable = ref(false)
const collectionWidth = ref(280)
const collectionId = useId()
const collectionPanel = ref<HTMLElement | null>(null)
const selectedCollection = ref<'project' | 'personal'>()
const collectionCenterOpen = ref(false)
const favoriteDialog = ref<{ open: (product: ImportedProduct, section?: 'project' | 'personal') => Promise<void> } | null>(null)
const bundlePanel = ref<{
  addProduct: (product: ImportedProduct) => Promise<void>
  revealBundle: (bundleId: string) => void
  reloadBundles: () => Promise<void>
} | null>(null)
const personalGroupPicker = ref<{ open: (anchor: HTMLElement) => Promise<void>, close: () => void } | null>(null)
const personalPickerProduct = ref<ImportedProduct | null>(null)
const personalPickerSaving = ref(false)
const projectGroupPicker = ref<{ open: (anchor: HTMLElement) => Promise<void>, close: () => void } | null>(null)
const projectPickerProduct = ref<ImportedProduct | null>(null)
const projectPickerSaving = ref(false)
const comboFavoriteBundles = ref<ProductBundle[]>([])
const filterPanel = ref<HTMLElement | null>(null)
const filterWidth = ref(220)
const MIN_CATALOG_MAIN_WIDTH = 320

function catalogTracksGap() {
  if (!catalogSplit.value) return 0
  return (parseFloat(getComputedStyle(catalogSplit.value).columnGap) || 0) * 2
}
function filterWidthLimit() {
  if (!catalogSplit.value) return 400
  return Math.min(400, catalogSplit.value.clientWidth - catalogTracksGap() - collectionWidth.value - MIN_CATALOG_MAIN_WIDTH)
}
function collectionWidthLimit() {
  if (!catalogSplit.value) return 480
  return Math.min(480, catalogSplit.value.clientWidth - catalogTracksGap() - filterWidth.value - MIN_CATALOG_MAIN_WIDTH)
}
const {
  canResize: canResizeFilter,
  resizing: resizingFilter,
  minWidth: filterMinWidth,
  maxWidth: filterMaxWidth,
  startResize: startFilterResize,
  moveResize: moveFilterResize,
  endResize: endFilterResize,
  onResizeKeydown: onFilterResizeKeydown,
} = useHorizontalPanelResize({
  side: 'left',
  width: filterWidth,
  panel: filterPanel,
  minWidth: () => advancedOpen.value ? 320 : 180,
  maxWidth: filterWidthLimit,
})
const {
  canResize: canResizeCollection,
  resizing: resizingCollection,
  minWidth: collectionMinWidth,
  maxWidth: collectionMaxWidth,
  startResize: startCollectionWidthResize,
  moveResize: moveCollectionWidthResize,
  endResize: endCollectionWidthResize,
  onResizeKeydown: onCollectionWidthResizeKeydown,
} = useHorizontalPanelResize({
  side: 'right',
  width: collectionWidth,
  panel: collectionPanel,
  minWidth: 280,
  maxWidth: collectionWidthLimit,
})
const {
  requested: selectionRequested,
  active: selectionActive,
  floorId: selectionFloorId,
  zoneId: selectionZoneId,
  targetIds: selectionTargetIds,
  catalogMode,
  category: catalogCategory,
  ready: selectionReady,
  loadError: selectionLoadError,
  slots: selectionSlots,
  activeSlot: selectionActiveSlot,
  search: selectionSearch,
  ensureCanvas: ensureSelectionCanvas,
  productLinkQuery,
  setBrowseFilters,
  selectSlot: selectSelectionSlot,
  backToScheme,
} = useCatalogSelection()

const restoreBrowseCategory = selectionActive.value && catalogMode.value === 'browse'
if (restoreBrowseCategory && /^(local|shared):/.test(catalogCategory.value)) category.value = catalogCategory.value
onMounted(() => { if (selectionActive.value) void ensureSelectionCanvas() })
watch([selectionActive, selectionFloorId], ([active]) => { if (active) void ensureSelectionCanvas() })
const selectionUnavailable = computed(() => selectionRequested.value
  && (!selectionActive.value || !!selectionLoadError.value || (selectionReady.value && !selectionActiveSlot.value)))
const recommendationView = computed(() => selectionActive.value && catalogMode.value === 'recommendation' && !selectionUnavailable.value)

function addToBundle(product: ImportedProduct) {
  void bundlePanel.value?.addProduct(product)
  revealCollection()
}
let favoriteIdsRequest = 0
let favoriteStateVersion = 0
let projectFavoriteIdsRequest = 0
let projectFavoriteStateVersion = 0
/** 公共库工作区级开关状态（仅经销商主号可切换；成员无个人开关，完全跟随主号设置） */
const catalogStatus = ref<{ workspaceEnabled: boolean; dealer: boolean; effectiveVisible: boolean } | null>(null)
const catalogStatusReady = ref(false)
const localOnly = computed(() => catalogStatus.value?.effectiveVisible === false)
const smartScope = computed(() => localOnly.value ? 'local' : smartSource.value)
const savingCatalogStatus = ref(false)
let statusRequest = 0
let refreshStatusRequest = 0
const statsAvailable = computed(() => !isLoading.value && !listError.value)
const advancedCount = computed(() => countProductFilters(appliedFilters.value))
const activeFilterChips = computed(() => FILTER_KEYS.flatMap(key => {
  const options = facets.value?.groups?.[key] ?? []
  return appliedFilters.value[key].map(code => {
    const option = options.find(item => item.code === String(code))
    return { key: key as string, code: String(code), label: option?.label ?? String(code) }
  })
}))
const categories = computed(() => [
  ...(catalogFacets.value?.localCategories ?? []).map(code => ({ value: 'local:' + code, label: localCategoryLabel(code) })),
  ...(catalogFacets.value?.sharedCategories ?? []).map(label => ({ value: 'shared:' + label, label })),
].sort((a, b) => a.label.localeCompare(b.label, 'zh-CN')))
const colors = computed(() => [...(catalogFacets.value?.colors ?? [])].sort((a, b) => a.localeCompare(b, 'zh-CN')))

/** 选品上下文：复用框式推荐 `module-recommendations`，按 RSPU 聚合。 */
const selectionRecommendation = ref<import('~/types/moduleRecommendation').ModuleRecommendation | null>(null)
const selectionLoading = ref(false)
const selectionError = ref('')
let selectionRequest = 0
const selectionGroups = computed(() => groupSelectionCandidates(selectionRecommendation.value))

/** 推荐结果按真实规格展示，提交浏览条件时退出推荐。 */
const selectionRecommendationMode = ref(false)

async function loadSelectionRecommendations(slot: CatalogSelectionSlot, moduleId = selectionTargetIds.value[0]) {
  const ticket = ++selectionRequest
  const floorId = selectionFloorId.value
  const zoneId = slot.items[0]?.zoneId
  if (!floorId || !moduleId || !zoneId) return
  selectionRecommendationMode.value = true
  selectionLoading.value = true
  selectionError.value = ''
  selectionRecommendation.value = null
  try {
    const revision = await loadRecommendationRevision(floorId)
    if (ticket !== selectionRequest) return
    const result = await api.recommendModule({
      zoneId,
      moduleId,
      canvasRevision: revision,
      allowRotation: true,
    }, floorId)
    if (ticket !== selectionRequest) return
    selectionRecommendation.value = result
  } catch (failure) {
    if (ticket !== selectionRequest) return
    selectionError.value = (failure as { data?: { message?: string }; message?: string })?.data?.message
      || (failure instanceof Error ? failure.message : '加载适配推荐失败')
  } finally {
    if (ticket === selectionRequest) selectionLoading.value = false
  }
}

const loadRecommendationRevision = useRecommendationDraft({ reuseSaved: true })
const selectionKeyFor = (slot: CatalogSelectionSlot, ids: string[]) => JSON.stringify([selectionFloorId.value, selectionZoneId.value, slot.key, ids])
const selectionSlotKey = computed(() => selectionActiveSlot.value ? selectionKeyFor(selectionActiveSlot.value, selectionTargetIds.value) : '')
watch([selectionSlotKey, selectionReady, localOnly, recommendationView], ([key, ready, , recommend]) => {
  if (!key || !ready || !recommend) {
    exitRecommendationMode()
    return
  }
  if (selectionActiveSlot.value) void loadSelectionRecommendations(selectionActiveSlot.value)
}, { immediate: true })

function handleSelectionSlot(slot: CatalogSelectionSlot) {
  color.value = ''
  clearSmartSearch()
  appliedFilters.value = emptyProductFilters()
  void selectSelectionSlot(slot)
}

const catalogCardLinkQuery = computed(() => selectionActive.value && !selectionUnavailable.value && selectionReady.value && selectionActiveSlot.value
  ? productLinkQuery(undefined, { mode: selectionRecommendationMode.value ? 'recommendation' : 'browse', category: category.value, search: submittedSearch.value })
  : undefined)

/** 用户主动改动浏览条件时退出推荐视图，回到普通商品库，并作废任何在途的推荐请求。 */
function exitRecommendationMode() {
  selectionRequest++
  selectionLoading.value = false
  selectionError.value = ''
  selectionRecommendation.value = null
  selectionRecommendationMode.value = false
}

// 兼容以 category 表达布局桌型的旧选品链接。
const legacyKeyword = computed(() => catalogSelectionKeyword(catalogCategory.value))
const requestedCategory = computed(() => legacyKeyword.value ? '' : catalogCategory.value)
const requestedKeyword = computed(() => selectionSearch.value || legacyKeyword.value)
const requestedOption = computed(() => matchCatalogCategoryOption(requestedCategory.value, categories.value))
const selectionCategoryFallback = computed(() => selectionActive.value && requestedCategory.value
  && catalogMode.value === 'browse' && catalogFacets.value && !requestedOption.value ? selectionActiveSlot.value?.label || requestedCategory.value : '')

// 分类字典可以晚于列表加载。重新解析分类时保留用户正在输入的关键词。
watch([selectionActive, requestedCategory, requestedOption], ([active, name, option], previous) => {
  if (!active && !previous?.[0]) return
  category.value = active ? option?.value || (name.startsWith('local:') || name.startsWith('shared:') ? name : '') : ''
}, { immediate: true })
watch([selectionActive, requestedKeyword, () => selectionTargetIds.value.join(',')], ([active, keyword], previous) => {
  if (!active && !previous?.[0]) return
  search.value = active ? keyword : ''
  submittedSearch.value = search.value
  resetSuggestions()
  clearSmartSearch()
}, { immediate: true })

function submitBrowseFilters() {
  exitRecommendationMode()
  syncBrowseFilters()
}

function syncBrowseFilters() {
  if (selectionActive.value) void setBrowseFilters(category.value, submittedSearch.value)
}


const filtersApplied = computed(() => !!(submittedSearch.value || category.value || color.value || smartSearch.value) || countProductFilters(appliedFilters.value) > 0)
const visibleFilterCount = computed(() => countProductFilters(appliedFilters.value)
  + (category.value ? 1 : 0) + (color.value ? 1 : 0) + (submittedSearch.value ? 1 : 0) + (smartSearch.value ? 1 : 0))

function clearSmartSearch() {
  smartRequest++
  smartSearch.value = null
  smartPending.value = false
  smartError.value = ''
}

function toggleDescriptionMode() {
  descriptionMode.value = !descriptionMode.value
  clearSmartSearch()
  resetSuggestions()
}

function exitSmartSearch() {
  descriptionMode.value = false
  clearSmartSearch()
}

async function startSmartSearch(source: string | File) {
  if (smartPending.value) return
  const id = ++smartRequest
  const scope = smartScope.value
  smartPending.value = true
  smartError.value = ''
  try {
    const result = await api.startCatalogSmartSearch(source, scope)
    if (id !== smartRequest || smartScope.value !== scope) return
    const wasRecommendation = selectionRecommendationMode.value
    exitRecommendationMode()
    syncBrowseFilters()
    smartSearch.value = { ...result, label: typeof source === 'string' ? source : source.name, scope }
    if (wasRecommendation && !result.searchId) {
      void loadProducts()
      void loadFacets()
    }
  } catch (error) {
    if (id === smartRequest) smartError.value = error instanceof Error ? error.message : '智能搜款暂时不可用'
  } finally {
    if (id === smartRequest) smartPending.value = false
  }
}

function submitDescription() {
  if (descriptionMode.value && description.value.trim()) void startSmartSearch(description.value.trim())
}

async function submitKeyword() {
  if (selectionActive.value && syncingSelectionSearch > 0) return
  const wasRecommendation = selectionRecommendationMode.value
  exitRecommendationMode()
  resetSuggestions()
  const value = search.value.trim()
  const refresh = wasRecommendation || (submittedSearch.value === value && currentPage.value === 1)
  if (selectionActive.value) {
    if (!wasRecommendation && selectionSearch.value === value && submittedSearch.value === value && currentPage.value === 1) return
    // URL 是选品搜索的单一事实来源；路由 watcher 刷新完成前都暂停自动加载，只保留这里的显式请求。
    const generation = sessionGeneration.value
    const cacheKey = activeCacheKey()
    syncingSelectionSearch++
    try {
      submittedSearch.value = value
      currentPage.value = 1
      pageInput.value = 1
      await setBrowseFilters(category.value, value)
      await nextTick()
      if (generation !== sessionGeneration.value || cacheKey !== activeCacheKey()) return
      void loadProducts()
      void loadFacets()
      await nextTick()
    } finally {
      syncingSelectionSearch--
    }
    return
  }
  submittedSearch.value = value
  currentPage.value = 1
  pageInput.value = 1
  if (refresh) {
    void loadProducts()
    void loadFacets()
  }
}

function submitSearch() {
  if (descriptionMode.value) submitDescription()
  else void submitKeyword()
}

function selectSuggestion(value: string) {
  search.value = value
  void submitKeyword()
}

function submitActiveSuggestion() {
  const value = currentSuggestion()
  if (value) selectSuggestion(value)
  else void submitKeyword()
}

function handleSearchEnter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  submitActiveSuggestion()
}

function focusSuggestions() {
  if (descriptionMode.value || advancedCount.value > 0 || !search.value.trim()) return
  scheduleSuggestions(search.value, category.value, color.value)
}

function searchByReference(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size === 0 || file.size > 10 * 1024 * 1024) {
    smartError.value = '请选择不超过 10 MB 的参考图'
    return
  }
  void startSmartSearch(file)
}

function localCategoryLabel(code: string) {
  const label = localCategoryLabels.value.get(code)
  return label ? `${label} · ${code}` : code
}

function loadLocalCategoryLabels() {
  if (localCategoriesRequested) return
  localCategoriesRequested = true
  void api.listLocalProductCategories().then(labels => {
    localCategoryLabels.value = new Map(labels.map(item => [item.dictCode, item.dictName]))
  }).catch(() => { localCategoriesRequested = false })
}

const collection = computed(() => selectedCollection.value ?? (workspace.currentProjectId ? 'project' : 'personal'))
const collectionLoading = computed(() => loadingCollectionItems.value
  || (collection.value === 'project' ? projectFavoriteLoading.value : favoriteLoading.value))
const collectionError = computed(() => failedCollectionItems.value
  || !!(collection.value === 'project' ? projectFavoriteStatusError.value : favoriteStatusError.value))
const collectionProducts = computed(() => {
  const ids = collection.value === 'project' ? projectFavoriteProductIds.value : favoriteProductIds.value
  return collectionItems.value.filter(product => ids.has(product.rspuId) && (!localOnly.value || localProductId(product.rspuId)))
})
const collectionBundles = computed(() => comboFavoriteBundles.value.filter(bundle => collection.value === 'project'
  ? !!workspace.currentProjectId && !!bundle.projectFavoriteIds?.includes(workspace.currentProjectId)
  : !!bundle.personalFavorite))
const pageCount = computed(() => Math.max(1, Math.ceil(resultTotal.value / pageSize.value)))
const pageProducts = computed<ImportedProduct[]>(() => serverProducts.value.flatMap(row => {
  if (!row.local) return !localOnly.value && row.shared ? [row.shared] : []
  return [localCatalogProduct(row.local, [localCategoryLabel(row.local.categoryCode)], api.localProductImagePath)]
}))
const pageStart = computed(() => resultTotal.value ? (currentPage.value - 1) * pageSize.value + 1 : 0)
const pageEnd = computed(() => Math.min(currentPage.value * pageSize.value, resultTotal.value))
/** 省略号页码：在首尾与当前页附近保留页号。 */
const paginationItems = computed<Array<number | 'ellipsis'>>(() => {
  const total = pageCount.value
  const current = currentPage.value
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const pages = new Set([1, total, current, current - 1, current + 1])
  const sorted = [...pages].filter(page => page >= 1 && page <= total).sort((a, b) => a - b)
  if (!sorted.length) return []
  const items: Array<number | 'ellipsis'> = [sorted[0]!]
  for (let index = 1; index < sorted.length; index++) {
    const page = sorted[index]!
    if (page - sorted[index - 1]! > 1) items.push('ellipsis')
    items.push(page)
  }
  return items
})
watch(search, (value) => {
  if (restoringCatalog) return
  if (smartSearch.value || smartPending.value) clearSmartSearch()
  if (descriptionMode.value || advancedCount.value > 0) {
    resetSuggestions()
    return
  }
  if (!value.trim()) {
    resetSuggestions()
    return
  }
  scheduleSuggestions(value, category.value, color.value)
}, { flush: 'sync' })
watch(advancedCount, () => { if (advancedCount.value > 0) resetSuggestions() })
watch(descriptionMode, value => { if (value) resetSuggestions() })
watch([category, color, localOnly, storageScope], () => closeSuggestions(), { flush: 'sync' })
watch(smartScope, () => { if (!restoringCatalog) clearSmartSearch() }, { flush: 'sync' })
watch(currentPage, value => {
  pageInput.value = value
  closeSuggestions()
})
watch([effectiveKeyword, searchId, category, color, pageSize], () => {
  if (restoringCatalog) return
  currentPage.value = 1
  pageInput.value = 1
}, { flush: 'sync' })
watch([activeCacheKey, currentSelectionQuery, effectiveKeyword, searchId, category, color, pageSize, currentPage, catalogStatusReady, localOnly, recommendationView], () => {
  // 推荐视图不加载普通列表；筛选重置和选品 URL 同步期间也不重复请求。
  if (resettingCatalogFilters > 0 || syncingSelectionSearch > 0 || selectionRecommendationMode.value || recommendationView.value) return
  void loadProducts()
  void loadFacets()
})
watch(localOnly, () => {
  if (restoringCatalog) return
  listRequest++
  if (!selectionRecommendationMode.value) isLoading.value = true
  if (localOnly.value) {
    descriptionMode.value = false
    clearSmartSearch()
    appliedFilters.value = emptyProductFilters()
  }
  invalidateFacets({ preserveCategory: !catalogStatusReady.value && category.value.startsWith('local:') })
  currentPage.value = 1
}, { flush: 'sync' })
watch(storageScope, scope => {
  // 先切断旧账号的展示与在途请求，再加载新账号上下文。
  exitRecommendationMode()
  listRequest++
  facetRequest++
  statusRequest++
  refreshStatusRequest++
  favoriteIdsRequest++
  projectFavoriteIdsRequest++
  favoriteStateVersion++
  projectFavoriteStateVersion++
  advancedApplyRequest++
  filtersOpen.value = false
  advancedOpen.value = false
  advancedSaving.value = false
  advancedError.value = ''
  favoriteProductIds.value = new Set()
  projectFavoriteProductIds.value = new Set()
  favoriteStatusError.value = null
  projectFavoriteStatusError.value = null
  favoriteLoading.value = false
  projectFavoriteLoading.value = false
  collectionItems.value = []
  loadingCollectionItems.value = false
  failedCollectionItems.value = false
  removingFavorite.value = false
  removingFavoriteProduct.value = null
  removeFavoriteError.value = ''
  removeFavoriteDialog.value?.close()
  collectionCenterOpen.value = false
  personalPickerSaving.value = false
  projectPickerSaving.value = false
  personalPickerProduct.value = null
  projectPickerProduct.value = null
  personalGroupPicker.value?.close()
  projectGroupPicker.value?.close()
  actionError.value = null
  actionMessage.value = null
  savingCatalogStatus.value = false
  serverProducts.value = []
  resultTotal.value = 0
  catalogTotal.value = 0
  localTotal.value = 0
  canManageLocal.value = false
  sharedUnavailable.value = false
  catalogStatus.value = null
  catalogFacets.value = null
  loadingFacetKey = null
  loadedFacetKey = null
  facetLoading.value = false
  facetError.value = ''
  search.value = ''
  submittedSearch.value = ''
  category.value = ''
  color.value = ''
  appliedFilters.value = emptyProductFilters()
  currentPage.value = 1
  pageInput.value = 1
  clearSmartSearch()
  descriptionMode.value = false
  description.value = ''
  listError.value = null
  isLoading.value = scope !== 'anonymous'
  catalogStatusReady.value = false
  if (scope !== 'anonymous') void loadCatalogContext()
})
function updateAutoPageSize() {
  // 筛选抽屉临时缩窄列表，打开和取消时保持原分页。
  if (pageSizeMode.value !== 'auto' || filtersOpen.value || advancedOpen.value || selectionRecommendationMode.value || !catalogStatusReady.value) return
  const grid = productGridHost.value?.querySelector<HTMLElement>('.catalog-grid')
  const firstCard = grid?.querySelector<HTMLElement>('li')
  if (!grid || !firstCard) return
  const gridBounds = grid.getBoundingClientRect()
  const scroll = productGridHost.value?.closest<HTMLElement>('.catalog-product-scroll')
  // 外框包含滚动条；垂直容量只在窗口高度变化时重算，搜索提示引起的内容高度变化不重复请求。
  const layoutWidth = scroll?.getBoundingClientRect().width ?? gridBounds.width
  const layout = `${Math.round(layoutWidth)}:${window.innerHeight}`
  if (layout === measuredAutoLayout) return
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length
  const rowGap = Number.parseFloat(getComputedStyle(grid).rowGap) || 0
  const cardHeight = firstCard.getBoundingClientRect().height
  if (!columns || !cardHeight) return
  const pagination = productGridHost.value?.closest('section')?.querySelector<HTMLElement>('[aria-label="商品分页"]')
  const footerHeight = pagination?.getBoundingClientRect().height || 56
  const gridTop = gridBounds.top
  const viewportAvailable = scroll?.clientHeight || window.innerHeight - gridTop - footerHeight - 12
  const next = computeCatalogAutoPageSize({
    columns, cardHeight, rowGap, availableHeight: viewportAvailable,
  })
  measuredAutoLayout = layout
  const cached = activeCache()[activeCacheKey()]
  if (cached && cached.selectionQuery === currentSelectionQuery()) cached.measuredAutoLayout = layout
  if (pageSize.value !== next) pageSize.value = next
}

function scheduleAutoPageSize() {
  void nextTick(() => requestAnimationFrame(updateAutoPageSize))
}

function changePageSize(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  const auto = value === CATALOG_AUTO_PAGE_SIZE
  pageSizeMode.value = auto ? 'auto' : 'manual'
  // 切换模式后条数可能相同，未发起列表请求时也要记住用户的选择。
  const cached = activeCache()[activeCacheKey()]
  if (cached && cached.selectionQuery === currentSelectionQuery()) cached.pageSizeMode = pageSizeMode.value
  if (auto) {
    measuredAutoLayout = ''
    scheduleAutoPageSize()
  } else pageSize.value = Number(value)
}

function observeAutoPageSizeTargets() {
  if (!autoPageSizeObserver) return
  autoPageSizeObserver.disconnect()
  if (productGridHost.value) autoPageSizeObserver.observe(productGridHost.value)
  if (collectionPanel.value) autoPageSizeObserver.observe(collectionPanel.value)
  scheduleAutoPageSize()
}
watch([productGridHost, collectionPanel], observeAutoPageSizeTargets)
onMounted(() => {
  window.addEventListener('resize', handleCatalogResize)
  autoPageSizeObserver = new ResizeObserver(handleCatalogResize)
  updateCatalogViewportHeight()
  observeAutoPageSizeTargets()
  scheduleAutoPageSize()
})
onBeforeUnmount(() => {
  stopCollectionResize()
  window.removeEventListener('resize', handleCatalogResize)
  autoPageSizeObserver?.disconnect()
  autoPageSizeObserver = null
  listRequest++; facetRequest++; statusRequest++; refreshStatusRequest++; smartRequest++; selectionRequest++
})

/** silent：恢复缓存后的后台回源，保留当前画面；普通失败不覆盖缓存，401 则立即失效。 */
async function loadProducts(options: { silent?: boolean, candidateFilters?: CatalogProductFilters } = {}) {
  if (restoringCatalog || !catalogStatusReady.value || selectionRecommendationMode.value || recommendationView.value) return
  const silent = options.silent === true
  if (silent && isLoading.value) return
  const request = ++listRequest
  const generation = sessionGeneration.value
  const cache = activeCache()
  const cacheKey = activeCacheKey()
  // 用户提交新查询后立即作废旧快照。若响应未返回就离开，
  // 下次进入不能恢复上一次的关键词、筛选或页码。
  if (!silent) delete cache[cacheKey]
  const selectionQuery = currentSelectionQuery()
  const local = localOnly.value
  const filters = options.candidateFilters ?? appliedFilters.value
  const query = {
    page: currentPage.value, size: pageSize.value, search: effectiveKeyword.value, searchId: searchId.value,
    category: category.value, color: color.value, filters,
  }
  const isCurrent = () => request === listRequest && generation === sessionGeneration.value
    && cacheKey === activeCacheKey() && selectionQuery === currentSelectionQuery() && local === localOnly.value
    && query.page === currentPage.value && query.size === pageSize.value
    && query.search === effectiveKeyword.value && query.searchId === searchId.value
    && query.category === category.value && query.color === color.value
  const isCandidate = options.candidateFilters !== undefined
  const invalidateUnauthorized = (message: string) => {
    if (!isCurrent()) return
    delete cache[cacheKey]
    serverProducts.value = []
    resultTotal.value = 0
    catalogTotal.value = 0
    localTotal.value = 0
    canManageLocal.value = false
    sharedUnavailable.value = false
    isLoading.value = false
    listError.value = message
  }
  if (!silent) {
    isLoading.value = true
    if (!isCandidate) listError.value = null
  }
  try {
    // 先失效当前列表，再等待 useOfficeApi 复核身份，避免复核期间继续展示旧商品。
    const result = await api.browseProductCatalog(query, () => {
      invalidateUnauthorized('正在确认登录状态，请稍候。')
    })
    if (!isCurrent()) return
    serverProducts.value = result.rows
    resultTotal.value = result.total
    catalogTotal.value = result.catalogTotal
    appliedFilters.value = cloneProductFilters(filters)
    advancedError.value = ''
    localTotal.value = result.localTotal
    canManageLocal.value = result.canManageLocal
    sharedUnavailable.value = result.sharedUnavailable
    if (result.localTotal) loadLocalCategoryLabels()
    if (result.sharedUnavailable && !result.localTotal) listError.value = '公共库暂时无法加载'
    else if (silent) listError.value = null
    if (currentPage.value > pageCount.value) {
      currentPage.value = pageCount.value
      return
    }
    saveCatalogCache(cache, cacheKey, selectionQuery)
  } catch (error) {
    if (!isCurrent()) return
    const failure = error as { statusCode?: number, status?: number, code?: number, data?: { code?: number, message?: string } } | null
    const code = failure?.data?.code ?? failure?.code ?? failure?.statusCode ?? failure?.status
    const message = failure?.data?.message || (error instanceof Error ? error.message : '商品列表请求失败')
    if (code === 401) {
      // 身份复核可能暂时失败（如 /auth/me 503），此时不能继续展示旧快照。
      invalidateUnauthorized('登录状态暂时无法确认，请刷新重试或重新登录。')
      return
    }
    if (query.searchId && (code === 410 || /(?:搜款|搜索)(?:会话|查询)?(?:已)?(?:失效|过期)/.test(message))) {
      delete cache[cacheKey]
      serverProducts.value = []
      clearSmartSearch()
      smartError.value = '智能搜款已过期，请重新提交描述或参考图。'
      return
    }
    if (silent) return
    if (isCandidate) advancedError.value = message
    else listError.value = message
  } finally {
    if (!silent && request === listRequest) isLoading.value = false
    if (request === listRequest) scheduleAutoPageSize()
  }
}

async function changeFilters(next: CatalogProductFilters) {
  exitRecommendationMode()
  const generation = sessionGeneration.value
  const cacheKey = activeCacheKey()
  pageInput.value = 1
  resettingCatalogFilters++
  try {
    if (currentPage.value !== 1) currentPage.value = 1
    if (selectionActive.value) await setBrowseFilters(category.value, submittedSearch.value)
    await nextTick()
  } finally {
    resettingCatalogFilters--
  }
  if (generation !== sessionGeneration.value || cacheKey !== activeCacheKey()) return
  return loadProducts({ candidateFilters: next })
}

function removeFilterChip(chip: { key: string, code: string }) {
  const next = cloneProductFilters(appliedFilters.value)
  const values = next[chip.key as keyof CatalogProductFilters] as Array<string | number>
  const index = values.findIndex(item => String(item) === chip.code)
  if (index >= 0) values.splice(index, 1)
  void changeFilters(next)
}

async function applyAdvancedFilters(candidate: CatalogProductFilters) {
  const request = ++advancedApplyRequest
  advancedSaving.value = true
  advancedError.value = ''
  try {
    await changeFilters(candidate)
  } finally {
    if (request === advancedApplyRequest) advancedSaving.value = false
  }
}

function toggleFilters() {
  filtersOpen.value = !filtersOpen.value
  if (!filtersOpen.value) scheduleAutoPageSize()
}

function openAdvancedFilters() {
  advancedError.value = ''
  advancedOpen.value = !advancedOpen.value
}

const filtersForm = ref<HTMLElement | null>(null)
const drawerTop = ref(0)

function measureDrawerTop() {
  if (window.innerWidth <= 640) {
    drawerTop.value = 0
    return
  }
  if (filtersForm.value) drawerTop.value = Math.round(filtersForm.value.getBoundingClientRect().top)
}

watch(advancedOpen, (open) => {
  if (open) {
    nextTick(measureDrawerTop)
    window.addEventListener('resize', measureDrawerTop)
  } else {
    window.removeEventListener('resize', measureDrawerTop)
    scheduleAutoPageSize()
  }
})

watch([advancedOpen, catalogStatusReady, currentFacetKey], ([open, ready]) => {
  if (open && ready) void loadFacets()
})

watch(appliedFilters, () => {
  if (advancedOpen.value) nextTick(measureDrawerTop)
})

onBeforeUnmount(() => window.removeEventListener('resize', measureDrawerTop))

function currentFacetKey() {
  return JSON.stringify([storageScope.value, localOnly.value, effectiveKeyword.value])
}

async function loadFacets(force: boolean | Event = false, silent = false) {
  if (restoringCatalog || !catalogStatusReady.value) return
  if (silent && facetLoading.value) return
  const key = currentFacetKey()
  if (force !== true && (facetLoading.value && loadingFacetKey === key
    || loadedFacetKey === key && catalogFacets.value && !catalogFacets.value.sharedUnavailable)) return
  const request = ++facetRequest
  const cache = activeCache()
  const cacheKey = activeCacheKey()
  const selectionQuery = currentSelectionQuery()
  if (!silent) {
    loadingFacetKey = key
    facetLoading.value = true
    facetError.value = ''
  }
  try {
    const facets = await api.browseProductFacets({ search: effectiveKeyword.value })
    if (request === facetRequest && key === currentFacetKey()) {
      catalogFacets.value = facets
      loadedFacetKey = key
      if (facets.sharedUnavailable) facetError.value = '公共库的分类和颜色暂时无法加载。'
      if (facets.localCategories.length) loadLocalCategoryLabels()
      const cached = cache[cacheKey]
      if (cached && cacheKey === activeCacheKey() && selectionQuery === currentSelectionQuery()) {
        // 只给已完整保存的列表补同查询 facets，不创建半截列表缓存。
        cache[cacheKey] = { ...cached, catalogFacets: facets, catalogFacetKey: key }
      }
    }
  } catch {
    if (!silent && request === facetRequest && key === currentFacetKey()) facetError.value = '分类和颜色暂时无法加载，请重试。'
  } finally {
    if (!silent && request === facetRequest) {
      facetLoading.value = false
      loadingFacetKey = null
    }
  }
}

function invalidateFacets({ preserveCategory = false } = {}) {
  facetRequest++
  loadingFacetKey = null
  loadedFacetKey = null
  catalogFacets.value = null
  facetError.value = ''
  facetLoading.value = false
  if (!preserveCategory) category.value = ''
  color.value = ''
}

function refreshCatalog() {
  if (selectionRecommendationMode.value) {
    if (selectionActiveSlot.value) void loadSelectionRecommendations(selectionActiveSlot.value)
    return
  }
  const filtersChange = category.value || color.value || currentPage.value !== 1
  invalidateFacets()
  currentPage.value = 1
  void loadFacets()
  if (!filtersChange) void loadProducts()
}

async function loadCatalogContext(preserveCategory = selectionActive.value && catalogMode.value === 'browse' && category.value === catalogCategory.value) {
  const request = ++statusRequest
  refreshStatusRequest++
  listRequest++
  catalogStatusReady.value = false
  catalogStatus.value = null
  canManageLocal.value = false
  clearSmartSearch()
  descriptionMode.value = false
  description.value = ''
  invalidateFacets({ preserveCategory })
  currentPage.value = 1
  try {
    const current = await api.getSharedCatalogStatus()
    if (request === statusRequest) catalogStatus.value = current
  } catch {
    // The browse endpoint independently checks workspace visibility.
  } finally {
    if (request === statusRequest) catalogStatusReady.value = true
  }
}

/** 缓存恢复后只刷新开关状态，不清空当前筛选、分页和智能搜款上下文。 */
async function refreshCatalogStatus() {
  const request = ++refreshStatusRequest
  try {
    const current = await api.getSharedCatalogStatus()
    if (request === refreshStatusRequest) catalogStatus.value = current
  } catch {
    // 静默回源失败时沿用缓存状态，下次正常加载会重新获取。
  }
}

/** 先展示缓存，再在后台回源，让新增商品和工作区开关变化能反映到列表。 */
function revalidateCatalog() {
  void refreshCatalogStatus()
  void loadProducts({ silent: true })
  void loadFacets(true, true)
}

async function toggleWorkspaceSharedCatalog() {
  const current = catalogStatus.value
  if (!current?.dealer || savingCatalogStatus.value) return
  const request = statusRequest
  refreshStatusRequest++

  savingCatalogStatus.value = true
  actionError.value = null
  actionMessage.value = null
  try {
    const updated = await api.setWorkspaceSharedCatalog(!current.workspaceEnabled)
    if (request !== statusRequest) return
    catalogStatus.value = updated
    actionMessage.value = updated.workspaceEnabled ? '公共库已开启，对整个工作区生效' : '公共库已关闭，对整个工作区生效'
  } catch (error) {
    if (request === statusRequest) actionError.value = error instanceof Error ? error.message : '公共库开关切换失败'
  } finally {
    savingCatalogStatus.value = false
  }
}

async function resetFilters() {
  exitRecommendationMode()
  const generation = sessionGeneration.value
  const cache = activeCache()
  const cacheKey = activeCacheKey()
  resettingCatalogFilters++
  listRequest++
  try {
    clearSmartSearch()
    description.value = ''
    search.value = ''
    submittedSearch.value = ''
    category.value = ''
    color.value = ''
    currentPage.value = 1
    pageInput.value = 1
    if (selectionActive.value) await setBrowseFilters('', '')
    await nextTick()
  } finally {
    resettingCatalogFilters--
  }
  if (generation !== sessionGeneration.value || cacheKey !== activeCacheKey()) return
  // 清空条件立即让旧缓存失效，响应前离开也不能恢复旧关键词。
  delete cache[cacheKey]
  await loadProducts({ candidateFilters: emptyProductFilters() })
  void loadFacets()
}

function goToPage(value = pageInput.value) {
  const target = Math.min(pageCount.value, Math.max(1, Math.trunc(Number(value) || 1)))
  if (target === currentPage.value) {
    pageInput.value = target
    return
  }
  currentPage.value = target
  pageInput.value = target
}

async function loadFavoriteProductIds() {
  const request = ++favoriteIdsRequest
  const version = favoriteStateVersion
  favoriteLoading.value = true
  try {
    const ids = await api.loadFavoriteProductIds()
    if (request !== favoriteIdsRequest || version !== favoriteStateVersion) return
    favoriteProductIds.value = new Set(ids)
    favoriteStatusError.value = null
  } catch (error) {
    if (request === favoriteIdsRequest && version === favoriteStateVersion) {
      favoriteStatusError.value = error instanceof Error ? error.message : '收藏状态加载失败'
    }
  } finally {
    if (request === favoriteIdsRequest && version === favoriteStateVersion) favoriteLoading.value = false
  }
}

async function loadProjectFavoriteProductIds(preserveCurrent = false) {
  const request = ++projectFavoriteIdsRequest
  const version = projectFavoriteStateVersion
  const projectId = workspace.currentProjectId
  if (!preserveCurrent) projectFavoriteProductIds.value = new Set()
  projectFavoriteStatusError.value = null
  projectFavoriteLoading.value = !!projectId
  if (!projectId) return
  try {
    const ids = await api.loadProjectFavoriteProductIds(projectId)
    if (request !== projectFavoriteIdsRequest || version !== projectFavoriteStateVersion || workspace.currentProjectId !== projectId) return
    projectFavoriteProductIds.value = new Set(ids)
  } catch (error) {
    if (request === projectFavoriteIdsRequest && version === projectFavoriteStateVersion && workspace.currentProjectId === projectId) {
      projectFavoriteStatusError.value = error instanceof Error ? error.message : '项目收藏状态加载失败'
    }
  } finally {
    if (request === projectFavoriteIdsRequest && version === projectFavoriteStateVersion && workspace.currentProjectId === projectId) projectFavoriteLoading.value = false
  }
}

watch([() => workspace.currentProjectId, catalogStatusReady], () => {
  if (catalogStatusReady.value) void loadProjectFavoriteProductIds()
})
watch(catalogStatusReady, ready => {
  if (ready) void loadFavoriteProductIds()
})

function openFavorites(product: ImportedProduct, section: 'project' | 'personal' = 'personal') {
  void favoriteDialog.value?.open(product, section)
}

const collectionVersion = ref(0)
watch([collection, () => workspace.currentProjectId, storageScope, collectionVersion, catalogStatusReady, localOnly],
  async ([section, projectId], _, onCleanup) => {
    if (!catalogStatusReady.value) return
    let current = true
    onCleanup(() => { current = false })
    collectionItems.value = []
    loadingCollectionItems.value = true
    failedCollectionItems.value = false
    try {
      const rows = section === 'project' ? (projectId ? await api.loadProjectFavoriteItems(projectId) : []) : await api.loadFavoriteItems()
      if (current) collectionItems.value = rows
    } catch {
      if (current) failedCollectionItems.value = true
    } finally {
      if (current) loadingCollectionItems.value = false
    }
  }, { immediate: true })

function reloadCollection() {
  collectionVersion.value++
  if (collection.value === 'project') return loadProjectFavoriteProductIds(true)
  return loadFavoriteProductIds()
}

const comboPanelHeight = ref(280)
const comboPanelMaxHeight = ref(400)
const MIN_COLLECTION_PANEL_HEIGHT = 120
const COLLECTION_SPLITTER_HEIGHT = 10
let collectionResize: { pointerId: number, startY: number, startHeight: number, separator: HTMLElement } | null = null

function updateComboPanelBounds() {
  const height = collectionPanel.value?.clientHeight ?? 0
  comboPanelMaxHeight.value = Math.max(MIN_COLLECTION_PANEL_HEIGHT, height - MIN_COLLECTION_PANEL_HEIGHT - COLLECTION_SPLITTER_HEIGHT)
  return comboPanelMaxHeight.value
}

function setComboPanelHeight(value: number) {
  const max = updateComboPanelBounds()
  comboPanelHeight.value = Math.min(max, Math.max(MIN_COLLECTION_PANEL_HEIGHT, value))
}

function updateCatalogViewportHeight() {
  if (window.innerWidth <= 1024 || !catalogSplit.value) return
  const top = catalogSplit.value.getBoundingClientRect().top
  catalogViewportHeight.value = Math.max(320, Math.floor(window.innerHeight - top - 20))
}

function handleCatalogResize() {
  updateCatalogViewportHeight()
  if (window.innerWidth <= 1024) stopCollectionResize()
  else setComboPanelHeight(comboPanelHeight.value)
  scheduleAutoPageSize()
}

function handleCollectionChanged() {
  reloadCollection()
  void bundlePanel.value?.reloadBundles()
}

function revealCollection() {
  nextTick(() => {
    const panel = collectionPanel.value
    if (!panel) return
    if (window.innerWidth <= 1024) {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      panel.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
    }
    panel.focus({ preventScroll: true })
  })
}

function startCollectionResize(event: PointerEvent) {
  if (window.innerWidth <= 1024 || event.button !== 0) return
  const separator = event.currentTarget as HTMLElement
  collectionResize = { pointerId: event.pointerId, startY: event.clientY, startHeight: comboPanelHeight.value, separator }
  separator.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function resizeCollectionPanels(event: PointerEvent) {
  const current = collectionResize
  if (!current || current.pointerId !== event.pointerId) return
  setComboPanelHeight(current.startHeight + event.clientY - current.startY)
}

function stopCollectionResize(event?: PointerEvent) {
  const current = collectionResize
  if (!current || (event && current.pointerId !== event.pointerId)) return
  collectionResize = null
  if (current.separator.hasPointerCapture(current.pointerId)) current.separator.releasePointerCapture(current.pointerId)
  scheduleAutoPageSize()
}

function onCollectionSeparatorKeydown(event: KeyboardEvent) {
  let next: number | undefined
  if (event.key === 'ArrowUp') next = comboPanelHeight.value - 16
  else if (event.key === 'ArrowDown') next = comboPanelHeight.value + 16
  else if (event.key === 'Home') next = MIN_COLLECTION_PANEL_HEIGHT
  else if (event.key === 'End') next = updateComboPanelBounds()
  if (next === undefined) return
  event.preventDefault()
  setComboPanelHeight(next)
  scheduleAutoPageSize()
}

function togglePersonalFavorite(product: ImportedProduct, anchor: HTMLElement) {
  if (favoriteProductIds.value.has(product.rspuId)) askRemoveFavorite(product)
  else {
    personalPickerProduct.value = product
    void personalGroupPicker.value?.open(anchor)
  }
}

async function saveProductToPersonalGroup(folderId: string) {
  const product = personalPickerProduct.value
  if (!product || personalPickerSaving.value) return
  const generation = sessionGeneration.value
  personalPickerSaving.value = true
  actionError.value = null
  try {
    await api.saveProductFavoriteFolders(product.rspuId, [folderId])
    if (generation !== sessionGeneration.value) return
    favoriteSaved({ rspuId: product.rspuId, folderIds: [folderId] })
    personalGroupPicker.value?.close()
    personalPickerProduct.value = null
    actionMessage.value = '已加入个人收藏，可在右侧收藏夹中添加标签'
  } catch (error) {
    if (generation === sessionGeneration.value) actionError.value = error instanceof Error ? error.message : '加入个人收藏失败'
  } finally {
    if (generation === sessionGeneration.value) personalPickerSaving.value = false
  }
}

function toggleProjectFavorite(product: ImportedProduct, anchor: HTMLElement) {
  if (projectFavoriteProductIds.value.has(product.rspuId)) {
    openFavorites(product, 'project')
    return
  }
  projectPickerProduct.value = product
  void projectGroupPicker.value?.open(anchor)
}

async function saveProductToProject(projectId: string) {
  const product = projectPickerProduct.value
  if (!product || projectPickerSaving.value) return
  const generation = sessionGeneration.value
  projectPickerSaving.value = true
  actionError.value = null
  try {
    await api.saveProjectFavorite(projectId, product.rspuId, true)
    if (generation !== sessionGeneration.value) return
    projectFavoriteSaved({ rspuId: product.rspuId, projectId, selected: true })
    projectGroupPicker.value?.close()
    projectPickerProduct.value = null
    actionMessage.value = '已加入项目收藏'
  } catch (error) {
    if (generation === sessionGeneration.value) actionError.value = error instanceof Error ? error.message : '加入项目收藏失败'
  } finally {
    if (generation === sessionGeneration.value) projectPickerSaving.value = false
  }
}

function askRemoveFavorite(product: ImportedProduct) {
  removeFavoriteError.value = null
  removingFavoriteProduct.value = product
  nextTick(() => removeFavoriteDialog.value?.showModal())
}

function cancelRemoveFavorite() {
  if (removingFavorite.value) return
  removeFavoriteDialog.value?.close()
  removingFavoriteProduct.value = null
}

function adjustFavoriteFolders() {
  const product = removingFavoriteProduct.value
  if (!product || removingFavorite.value) return
  removeFavoriteDialog.value?.close()
  removingFavoriteProduct.value = null
  openFavorites(product, 'personal')
}

async function confirmRemoveFavorite() {
  const product = removingFavoriteProduct.value
  if (!product || removingFavorite.value) return
  const generation = sessionGeneration.value
  removingFavorite.value = true
  removeFavoriteError.value = null
  try {
    await api.saveProductFavoriteFolders(product.rspuId, [])
    if (generation !== sessionGeneration.value) return
    removeFavoriteDialog.value?.close()
    removingFavoriteProduct.value = null
    favoriteSaved({ rspuId: product.rspuId, folderIds: [] })
  } catch (error) {
    if (generation === sessionGeneration.value) removeFavoriteError.value = error instanceof Error ? error.message : '取消收藏失败'
  } finally {
    if (generation === sessionGeneration.value) removingFavorite.value = false
  }
}

function favoriteSaved(payload: { rspuId: string, folderIds: string[] }) {
  collectionVersion.value++
  favoriteStateVersion++
  const next = new Set(favoriteProductIds.value)
  if (payload.folderIds.length) next.add(payload.rspuId)
  else next.delete(payload.rspuId)
  favoriteProductIds.value = next
  favoriteStatusError.value = null
  void loadFavoriteProductIds()
}

function projectFavoriteSaved(payload: { rspuId: string, projectId: string, selected: boolean }) {
  collectionVersion.value++
  if (payload.projectId !== workspace.currentProjectId) return
  projectFavoriteStateVersion++
  const next = new Set(projectFavoriteProductIds.value)
  if (payload.selected) next.add(payload.rspuId)
  else next.delete(payload.rspuId)
  projectFavoriteProductIds.value = next
  projectFavoriteStatusError.value = null
  void loadProjectFavoriteProductIds(true)
}

onMounted(() => {
  if (!restoreCatalogCache()) {
    void loadCatalogContext(restoreBrowseCategory)
    return
  }
  // 等 restoringCatalog 释放后再回源，避免请求把恢复中的筛选条件当成用户操作。
  nextTick(() => { void revalidateCatalog() })
})
</script>

<template>
  <div class="products-page">
  <h1 class="sr-only">商品库</h1>
  <div class="products-page-body">
    <div v-if="localOnly || actionError || actionMessage" class="catalog-notices">
      <p v-if="localOnly" class="text-xs text-muted">公共库已关闭</p>
      <p v-if="actionError" role="alert" class="bg-red-50 px-3 py-2 text-sm text-red-700">{{ actionError }}</p>
      <p v-if="actionMessage" role="status" class="bg-green/10 px-3 py-2 text-sm text-green">{{ actionMessage }}</p>
    </div>
    <p v-if="!catalogStatusReady" role="status" class="p-3 text-sm text-muted">加载中…</p>
    <template v-else>
    <div class="catalog-utility" aria-live="polite">
      <div class="catalog-stats">
        <span>商品总数 <strong>{{ statsAvailable ? catalogTotal : '—' }}</strong></span>
        <span>本地商品 <strong>{{ statsAvailable ? localTotal : '—' }}</strong></span>
        <span v-if="favoriteStatusError" class="text-red-800">收藏状态加载失败 <button type="button" class="font-semibold underline" @click="loadFavoriteProductIds">重试</button></span>
        <span v-if="projectFavoriteStatusError" class="text-red-800">项目收藏状态加载失败 <button type="button" class="font-semibold underline" @click="loadProjectFavoriteProductIds()">重试</button></span>
      </div>
      <div class="catalog-actions">
        <button v-if="catalogStatus?.dealer" type="button" role="switch" aria-label="公共库"
          :aria-checked="catalogStatus.workspaceEnabled" :disabled="savingCatalogStatus"
          class="catalog-utility-button" @click="toggleWorkspaceSharedCatalog">
          <span>公共库</span>
          <span class="px-1.5 py-0.5 text-[11px]" :class="catalogStatus.workspaceEnabled ? 'bg-green/10 text-green' : 'bg-bg text-muted'">
            {{ savingCatalogStatus ? '保存中' : catalogStatus.workspaceEnabled ? '已开启' : '已关闭' }}
          </span>
        </button>
        <NuxtLink v-if="canManageLocal" to="/products/local" class="catalog-utility-button">管理本地商品</NuxtLink>
      </div>
    </div>
    <div class="catalog-context">
      <p v-if="selectionRecommendationMode && selectionActiveSlot" role="status" data-testid="catalog-selection-hint"
        class="border border-bronze/40 bg-bronze/5 px-3 py-2 text-xs leading-5 text-bronze">
        正在为「<strong>{{ selectionActiveSlot.label }}</strong>」按品类和尺寸适配推荐。
        <span v-if="selectionRecommendation" class="ml-2 text-muted">候选 {{ selectionGroups.length }} 个商品 · 匹配规格 {{ selectionRecommendation.candidates.length }} 条 · 目标品类 {{ selectionRecommendation.targetCategory || '未识别' }}</span>
        <button type="button" class="ml-3 font-semibold underline" data-testid="catalog-selection-exit" @click="resetFilters">退出推荐，浏览全库</button>
      </p>
      <p v-else-if="selectionReady && selectionActiveSlot" role="status" data-testid="catalog-selection-context"
        class="border border-line bg-white px-3 py-2 text-xs leading-5 text-muted">
        选品目标：「<strong class="text-ink">{{ selectionActiveSlot.label }}</strong>」。
        <button type="button" class="font-semibold underline" @click="setBrowseFilters('', '', 'recommendation')">查看适配推荐</button>
      </p>
      <p v-else-if="selectionUnavailable" role="status" data-testid="catalog-selection-unavailable"
        class="border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
        {{ selectionLoadError || '原选品位置已失效。' }} 当前可继续浏览商品。
        <NuxtLink to="/products" class="ml-3 font-semibold underline">退出选品</NuxtLink>
      </p>
      <p v-if="selectionCategoryFallback" role="status" data-testid="catalog-selection-category-fallback"
        class="border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
        没有匹配到「{{ selectionCategoryFallback }}」对应的商品品类，已显示当前可浏览的商品。可手动选择分类或搜索商品。
      </p>
      <p v-if="sharedUnavailable && !listError && !isLoading && !selectionRecommendationMode" role="status" class="text-xs text-amber-800">
        公共库暂时无法加载，当前显示本地商品。
      </p>
    </div>

    <button type="button" class="mobile-filter-toggle" aria-controls="catalog-filter-column" :aria-expanded="filtersOpen" @click="toggleFilters">
      <AppIcon name="filter" size="4" />
      <span>筛选条件</span><span v-if="visibleFilterCount" class="mobile-filter-count">{{ visibleFilterCount }}</span>
      <AppIcon name="chevronDown" size="3.5" class="ml-auto transition-transform" :class="{ 'rotate-180': filtersOpen }" />
    </button>

    <div ref="catalogSplit" class="catalog-split" :class="{ 'advanced-open': advancedOpen }" :inert="collectionCenterOpen" :style="{ '--filter-width': `${filterWidth}px`, '--collection-width': `${collectionWidth}px`, '--catalog-height': `${catalogViewportHeight}px` }">
      <aside id="catalog-filter-column" ref="filterPanel" class="catalog-filter-column" :class="{ 'is-open': filtersOpen }" aria-label="搜索与筛选">
        <form ref="filtersForm" class="catalog-filters grid items-end gap-2.5 border-b-[3px] border-accent pb-3" aria-label="商品筛选" @submit.prevent="submitSearch">
          <div class="filter-search grid min-w-0 gap-1">
            <div class="flex flex-wrap items-center justify-between gap-x-2 text-xs font-medium text-neutral-700">
              <label :for="descriptionMode ? 'catalog-description' : 'catalog-keyword'">{{ descriptionMode ? '商品描述' : '搜索商品' }}<span v-if="!descriptionMode && catalogStatus?.effectiveVisible" class="text-muted">（本地及公共库）</span></label>
              <div class="flex flex-wrap items-center gap-x-3">
                <select v-if="!localOnly && localTotal" v-model="smartSource" aria-label="搜款范围" title="选择描述搜款和参考图搜款使用的商品库" class="max-w-full text-accent-ink">
                  <option value="shared">公共库</option>
                  <option value="local">本地商品</option>
                </select>
                <button type="button" class="text-accent-ink hover:underline" @click="toggleDescriptionMode">{{ descriptionMode ? '名称或编码' : '描述搜款' }}</button>
                <button type="button" class="inline-flex items-center gap-1 text-accent-ink hover:underline disabled:opacity-50"
                  :disabled="smartPending" @click="referenceInput?.click()"><AppIcon name="photo" size="4" />参考图搜款</button>
                <input ref="referenceInput" type="file" accept="image/jpeg,image/png,image/webp" aria-label="上传搜款参考图" class="hidden" @change="searchByReference">
              </div>
            </div>
            <div class="flex min-w-0 gap-1">
              <span class="relative block min-w-0 flex-1">
                <AppIcon name="search" size="4" class="absolute left-3 top-3 text-muted" />
                <input v-if="descriptionMode" id="catalog-description" v-model="description" type="search" maxlength="120" aria-label="输入商品描述" placeholder="例如：浅木色、黑色细脚会议桌" class="w-full border border-neutral-300 bg-white py-2.5 pl-9 pr-2 text-sm">
                <input v-else id="catalog-keyword" v-model="search" type="search" maxlength="120" aria-label="搜索商品名称或编码" aria-autocomplete="list" aria-controls="catalog-suggestions" :aria-expanded="suggestionsOpen" placeholder="商品名称、编码" class="w-full border border-neutral-300 bg-white py-2.5 pl-9 pr-2 text-sm outline-none focus:border-accent" :disabled="!selectionRecommendationMode && !statsAvailable && !smartSearch"
                  @focus="focusSuggestions" @blur="closeSuggestions" @keydown.enter="handleSearchEnter"
                  @keydown.down.prevent="moveSuggestion(1)" @keydown.up.prevent="moveSuggestion(-1)" @keydown.esc="closeSuggestions">
                <CatalogSearchSuggestions v-if="!descriptionMode" :items="suggestionItems" :open="suggestionsOpen"
                  :active-index="suggestionIndex" :query="search" @select="selectSuggestion" />
              </span>
              <button type="submit" class="border border-accent bg-white px-3 text-sm font-semibold text-accent-ink hover:bg-cream disabled:opacity-50"
                :disabled="descriptionMode && (!description.trim() || smartPending)">搜索</button>
            </div>
          </div>
          <label class="grid min-w-0 gap-1 text-xs font-medium text-neutral-700">
            产品分类
            <select v-model="category" aria-label="筛选产品分类" class="min-w-0 border border-neutral-300 bg-white px-2 py-2.5 text-sm" @focus="loadFacets" @pointerenter="loadFacets" @change="submitBrowseFilters" :disabled="!selectionRecommendationMode && (!statsAvailable || !catalogTotal)">
              <option value="">全部分类</option>
              <option v-for="value in categories" :key="value.value" :value="value.value">{{ value.label }}</option>
            </select>
          </label>
          <label class="grid min-w-0 gap-1 text-xs font-medium text-neutral-700">
            商品颜色
            <select v-model="color" aria-label="筛选商品颜色" @change="submitBrowseFilters" class="min-w-0 border border-neutral-300 bg-white px-2 py-2.5 text-sm" @focus="loadFacets" @pointerenter="loadFacets" :disabled="!selectionRecommendationMode && (!statsAvailable || !catalogTotal)">
              <option value="">全部颜色</option>
              <option v-for="value in colors" :key="value" :value="value">{{ value }}</option>
            </select>
          </label>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="border border-accent bg-white px-3 py-2.5 text-sm font-semibold text-accent-ink hover:bg-cream" @click="openAdvancedFilters">全部筛选<span v-if="advancedCount" class="ml-1 rounded-full bg-accent px-1.5 text-xs font-bold text-white">{{ advancedCount }}</span></button>
            <button type="button" class="border border-neutral-300 p-2.5 text-neutral-600 hover:bg-neutral-100 disabled:opacity-50" aria-label="刷新商品列表" :disabled="selectionRecommendationMode ? selectionLoading : isLoading" @click="refreshCatalog"><AppIcon name="reset" size="4" :class="{ 'animate-spin': selectionRecommendationMode ? selectionLoading : isLoading }" /></button>
            <button v-if="filtersApplied" type="button" class="px-1 text-xs font-semibold text-accent-ink hover:underline" @click="resetFilters">清空条件</button>
          </div>
        </form>

        <p v-if="smartPending" role="status" class="py-2 text-sm text-muted">正在搜索{{ smartScope === 'local' ? '本地商品' : '公共库' }}…</p>
        <p v-if="smartError" role="alert" class="py-2 text-sm text-red-700">{{ smartError }}</p>
        <div v-if="smartSearch" class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
          <p role="status" class="min-w-0 break-all"><strong>{{ smartSearch.scope === 'local' ? '本地商品搜款' : '公共库搜款' }}：</strong>{{ smartSearch.label }}</p>
          <button type="button" class="text-xs font-semibold text-accent-ink hover:underline" @click="exitSmartSearch">退出智能搜款</button>
          <p v-if="smartSearch.keywordOnly" class="basis-full text-xs text-muted">语义搜索暂时不可用，当前显示名称和编码匹配。</p>
        </div>

        <div v-if="activeFilterChips.length" class="flex flex-wrap items-center gap-2 py-2" aria-label="已选筛选条件">
          <button v-for="chip in activeFilterChips" :key="`${chip.key}:${chip.code}`" type="button"
            class="active-filter-chip inline-flex items-center gap-1 rounded-full border border-[#d9ccea] bg-[#f4eefa] px-3 py-1 text-xs font-medium text-[#4a3170]"
            @click="removeFilterChip(chip)">{{ chip.label }}<AppIcon name="close" size="3" /></button>
          <button type="button" class="text-xs font-semibold text-accent-ink hover:underline" @click="changeFilters(emptyProductFilters())">清空全部</button>
        </div>

        <p v-if="facetError && (!advancedOpen || facets)" class="py-2 text-xs text-red-700" role="status">
          {{ facetError }} <button type="button" class="underline" @click="loadFacets">重试</button>
        </p>
      </aside>

      <div v-if="canResizeFilter" data-testid="catalog-filter-resize-handle" class="catalog-width-resize-handle catalog-filter-resize-handle"
        :class="{ 'is-resizing': resizingFilter }" role="separator" tabindex="0" aria-label="拖动调整筛选栏宽度"
        aria-controls="catalog-filter-column" aria-orientation="vertical" :aria-valuemin="filterMinWidth" :aria-valuemax="filterMaxWidth" :aria-valuenow="Math.round(filterWidth)"
        @pointerdown="startFilterResize" @pointermove="moveFilterResize" @pointerup="endFilterResize"
        @pointercancel="endFilterResize" @lostpointercapture="endFilterResize" @keydown="onFilterResizeKeydown" />

      <section class="catalog-main min-w-0" aria-label="商品列表">

        <template v-if="selectionRecommendationMode">
          <div class="catalog-product-scroll">
          <div v-if="selectionLoading" class="py-3" role="status" aria-label="正在加载适配推荐">
            <div class="sr-only">正在读取框式推荐…</div>
            <ProductCatalogGrid aria-hidden="true">
              <li v-for="card in 10" :key="card" class="min-w-0 animate-pulse border border-neutral-200">
                <div class="aspect-square bg-neutral-100" />
                <div class="space-y-2 p-3"><div class="h-4 w-3/4 bg-neutral-100" /><div class="h-3 w-1/2 bg-neutral-100" /></div>
              </li>
            </ProductCatalogGrid>
          </div>
          <div v-else-if="selectionError" role="alert" class="grid min-h-[240px] place-items-center border border-red-100 bg-red-50 p-6 text-center text-sm text-red-800">
            <div>
              <p class="font-semibold">适配推荐加载失败</p>
              <p class="mt-2 text-xs">{{ selectionError }}</p>
              <button type="button" class="mt-3 border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700" @click="selectionActiveSlot && loadSelectionRecommendations(selectionActiveSlot)">重试</button>
            </div>
          </div>
          <div v-else-if="!selectionGroups.length" class="grid min-h-[240px] place-items-center border border-line bg-white p-6 text-center text-sm text-muted">
            <div>
              <p class="font-semibold text-ink">暂无适配的商品</p>
              <p class="mt-2 text-xs">框式推荐未返回当前家具的适配规格。可回产品选型调整家具尺寸或品类后重新进入。</p>
            </div>
          </div>
          <ProductCatalogGrid v-else>
            <ProductCatalogCard v-for="group in selectionGroups" :key="group.rspuId" :product="group.product"
              :personal-favorite="favoriteProductIds.has(group.rspuId)"
              :project-favorite="projectFavoriteProductIds.has(group.rspuId)"
              :project-available="!!workspace.currentProjectId"
              :bundle-available="bundlesAvailable"
              :link-query="catalogCardLinkQuery"
              @personal="togglePersonalFavorite(group.product, $event)" @project="toggleProjectFavorite(group.product, $event)" @bundle="addToBundle(group.product)">
              <template #details>
                <div class="space-y-1 text-[11px] leading-4">
                  <p class="font-semibold text-bronze">
                    适配度 {{ formatScore(group.bestScore) }}<span v-if="group.best.matchReason" class="ml-1 text-muted">· {{ group.best.matchReason }}</span>
                  </p>
                  <p class="text-muted">{{ group.candidates.length }} 个适配规格 · {{ Math.floor(group.best.fitRatio * 100) }}% 贴合</p>
                </div>
              </template>
            </ProductCatalogCard>
          </ProductCatalogGrid>
          </div>
        </template>
        <template v-else>
        <div class="catalog-product-scroll">
        <div v-if="isLoading" class="py-3" role="status" aria-label="正在加载商品">
          <div class="sr-only">加载商品数据中…</div>
          <ProductCatalogGrid aria-hidden="true">
            <li v-for="card in 10" :key="card" class="min-w-0 animate-pulse border border-neutral-200">
              <div class="aspect-square bg-neutral-100" />
              <div class="space-y-2 p-3"><div class="h-4 w-2/3 bg-neutral-100" /><div class="h-3 w-1/2 bg-neutral-100" /></div>
            </li>
          </ProductCatalogGrid>
        </div>

        <div v-else-if="listError" class="grid min-h-[320px] place-items-center p-6" role="alert">
          <div class="w-full max-w-md text-center">
            <div class="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl bg-red-50 text-red-700"><AppIcon name="warning" size="6" /></div>
            <h2 class="mb-2 text-base font-bold">商品暂时无法加载</h2>
            <p class="mb-5 text-sm text-muted">请检查服务连接后重试，商品数量暂不可用。</p>
            <button type="button" class="inline-flex items-center gap-2 rounded-lg bg-bronze px-5 py-2.5 text-sm font-semibold text-white hover:bg-bronze-dark" @click="refreshCatalog"><AppIcon name="reset" size="4" />重新加载</button>
            <details class="mt-5 text-left text-xs text-muted"><summary class="cursor-pointer text-center">技术详情</summary><p class="mt-3 break-all rounded-lg bg-bg p-3">{{ listError }}</p></details>
          </div>
        </div>

        <div v-else-if="catalogTotal === 0" class="grid min-h-[320px] place-items-center p-6">
          <div class="text-center"><div class="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl bg-cream text-bronze"><AppIcon name="cube" size="6" /></div><h2 class="mb-2 text-base font-bold">商品库还是空的</h2><p class="text-sm text-muted">当前范围没有可读取的商品。</p></div>
        </div>

        <div v-else-if="resultTotal === 0" class="grid min-h-[280px] place-items-center p-6">
          <div class="text-center"><h2 class="mb-2 text-base font-bold">没有找到匹配的商品</h2><p class="mb-4 text-sm text-muted">{{ smartSearch ? '试试其他描述或参考图，或调整筛选条件。' : '试试其他关键词，或调整筛选条件。' }}</p><button type="button" class="rounded-lg bg-cream px-4 py-2 text-sm font-semibold text-bronze-dark" @click="resetFilters">清空筛选</button></div>
        </div>

        <div v-else ref="productGridHost">
          <ProductCatalogGrid>
            <ProductCatalogCard v-for="product in pageProducts" :key="product.rspuId" :product="product"
              :personal-favorite="favoriteProductIds.has(product.rspuId)"
              :project-favorite="projectFavoriteProductIds.has(product.rspuId)"
              :project-available="!!workspace.currentProjectId"
              :bundle-available="bundlesAvailable"
              :link-query="catalogCardLinkQuery"
              @personal="togglePersonalFavorite(product, $event)" @project="toggleProjectFavorite(product, $event)" @bundle="addToBundle(product)"
            />
          </ProductCatalogGrid>
        </div>
        </div>

        <div v-if="statsAvailable && resultTotal" class="catalog-pagination border-t border-line bg-white px-4 py-4 sm:px-5" aria-label="商品分页">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="text-xs text-muted" aria-live="polite">
              正在显示 <strong class="font-semibold text-ink">{{ pageStart }}–{{ pageEnd }}</strong> 条，共 <strong class="font-semibold text-ink">{{ resultTotal }}</strong> 件商品
            </div>

            <div class="flex min-w-0 flex-wrap items-center gap-3">
              <label class="flex items-center gap-2 text-xs text-muted">
                每页显示
                <select :value="pageSizeSelectValue" aria-label="每页显示数量" class="rounded-lg border border-line bg-white px-2.5 py-2 text-xs font-medium text-ink outline-bronze" @change="changePageSize">
                  <option :value="CATALOG_AUTO_PAGE_SIZE">{{ pageSizeMode === 'auto' ? `${pageSize} 条（自动）` : '自动' }}</option>
                  <option v-for="size in pageSizeOptions" :key="size" :value="String(size)">{{ size }} 条</option>
                </select>
              </label>

              <nav class="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto" aria-label="商品列表页码">
                <button type="button" class="inline-flex h-9 shrink-0 items-center rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-40" :disabled="currentPage === 1" aria-label="第一页" @click="goToPage(1)">首页</button>
                <button type="button" class="inline-flex h-9 shrink-0 items-center rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-40" :disabled="currentPage === 1" aria-label="上一页" @click="goToPage(currentPage - 1)">上一页</button>
                <template v-for="(item, index) in paginationItems" :key="`${item}-${index}`">
                  <span v-if="item === 'ellipsis'" class="grid h-9 w-8 shrink-0 place-items-center text-xs text-muted" aria-hidden="true">…</span>
                  <button v-else type="button" class="grid h-9 w-9 shrink-0 place-items-center rounded-lg border text-xs font-medium transition" :class="item === currentPage ? 'border-bronze bg-bronze text-white' : 'border-line bg-white text-ink hover:bg-cream'" :aria-current="item === currentPage ? 'page' : undefined" :aria-label="`第${item}页`" @click="goToPage(item)">{{ item }}</button>
                </template>
                <button type="button" class="inline-flex h-9 shrink-0 items-center rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-40" :disabled="currentPage === pageCount" aria-label="下一页" @click="goToPage(currentPage + 1)">下一页</button>
                <button type="button" class="inline-flex h-9 shrink-0 items-center rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-40" :disabled="currentPage === pageCount" aria-label="最后一页" @click="goToPage(pageCount)">末页</button>
              </nav>

              <label class="flex items-center gap-2 text-xs text-muted">
                跳至
                <input v-model.number="pageInput" type="number" min="1" :max="pageCount" class="h-9 w-16 rounded-lg border border-line bg-white px-2 text-center text-xs text-ink outline-bronze" aria-label="跳转到页码" @keyup.enter="goToPage()">
                <span>页</span>
                <button type="button" class="h-9 rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink transition hover:bg-cream" @click="goToPage()">跳转</button>
              </label>
            </div>
          </div>
        </div>
        </template>
      </section>
      <ProductAdvancedFilterDialog :open="advancedOpen" :filters="appliedFilters" :facets="facets"
        :top="drawerTop"
        :saving="advancedSaving" :error="advancedError" :loading="facetLoading && !facets" :facet-error="!facets ? facetError : ''"
        @confirm="applyAdvancedFilters" @cancel="advancedOpen = false" @retry="loadFacets" />
      <aside :id="collectionId" ref="collectionPanel" class="catalog-collections"
        :style="{ '--combo-height': `${comboPanelHeight}px` }" aria-label="产品库收藏" tabindex="-1">
        <div v-if="canResizeCollection" data-testid="combo-panel-resize-handle" class="catalog-width-resize-handle catalog-collection-resize-handle"
          :class="{ 'is-resizing': resizingCollection }" role="separator" tabindex="0" aria-label="拖动调整自选组合栏宽度"
          :aria-controls="collectionId" aria-orientation="vertical" :aria-valuemin="collectionMinWidth" :aria-valuemax="collectionMaxWidth" :aria-valuenow="Math.round(collectionWidth)"
          @pointerdown="startCollectionWidthResize" @pointermove="moveCollectionWidthResize" @pointerup="endCollectionWidthResize"
          @pointercancel="endCollectionWidthResize" @lostpointercapture="endCollectionWidthResize" @keydown="onCollectionWidthResizeKeydown" />
        <ProductComboPanel id="catalog-combo-panel" ref="bundlePanel" v-model:available="bundlesAvailable"
          :products="selectionRecommendationMode ? selectionGroups.map(group => group.product) : pageProducts" class="catalog-combo-panel"
          @favorites-change="comboFavoriteBundles = $event" />
        <div class="collection-splitter" role="separator" tabindex="0" aria-label="调整组合与收藏夹高度"
          aria-controls="catalog-combo-panel catalog-favorites-panel" aria-orientation="horizontal"
          :aria-valuemin="MIN_COLLECTION_PANEL_HEIGHT" :aria-valuemax="Math.round(comboPanelMaxHeight)" :aria-valuenow="Math.round(comboPanelHeight)"
          @pointerdown="startCollectionResize" @pointermove="resizeCollectionPanels" @pointerup="stopCollectionResize"
          @pointercancel="stopCollectionResize" @lostpointercapture="stopCollectionResize" @keydown="onCollectionSeparatorKeydown">
          <span />
        </div>
        <ProductCatalogFavorites id="catalog-favorites-panel" class="catalog-favorites-panel"
          :section="collection"
          :project-id="workspace.currentProjectId"
          :project-name="workspace.currentProject?.projectName || ''"
          :bundles="collectionBundles"
          :reload-token="collectionVersion"
          @select="selectedCollection = $event"
          @changed="handleCollectionChanged"
          @open-center="collectionCenterOpen = true"
        />
      </aside>
    </div>

    <div v-if="collectionCenterOpen" class="catalog-favorites-center-overlay">
      <ProductCatalogFavorites center
        :section="collection"
        :project-id="workspace.currentProjectId"
        :project-name="workspace.currentProject?.projectName || ''"
        :bundles="collectionBundles"
        :reload-token="collectionVersion"
        @select="selectedCollection = $event"
        @changed="handleCollectionChanged"
        @close="collectionCenterOpen = false"
      />
    </div>

    <FavoriteFolderDialog ref="favoriteDialog" @saved="favoriteSaved" @project-saved="projectFavoriteSaved" />
    <PersonalFavoriteGroupPicker ref="personalGroupPicker" :busy="personalPickerSaving" @select="saveProductToPersonalGroup" />
    <PersonalFavoriteGroupPicker ref="projectGroupPicker" mode="project" :busy="projectPickerSaving" @select="saveProductToProject" />

    <dialog ref="removeFavoriteDialog" class="m-auto w-[min(430px,calc(100%_-_32px))] rounded-2xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/30" aria-label="取消收藏" @cancel="event => { if (removingFavorite) event.preventDefault() }" @close="removingFavoriteProduct = null">
      <div class="p-6">
        <div class="mb-4 flex items-start justify-between gap-4">
          <h2 class="text-lg font-bold">取消收藏</h2>
          <button type="button" class="rounded-lg p-1.5 text-muted transition hover:bg-cream disabled:opacity-50" aria-label="关闭取消收藏确认" :disabled="removingFavorite" @click="cancelRemoveFavorite"><AppIcon name="close" size="5" /></button>
        </div>
        <div class="mb-4 flex gap-3 rounded-xl border border-red-100 bg-red-50 p-3.5">
          <AppIcon name="warning" size="5" class="mt-0.5 flex-none text-[#b3402f]" />
          <p class="text-sm leading-6">确定取消收藏「<strong>{{ removingFavoriteProduct?.productName || '商品' }}</strong>」吗？将从你的所有个人收藏夹中移除。</p>
        </div>
        <p class="mb-5 text-xs leading-5 text-muted">其他收藏夹中的收藏不受影响，可随时在商品库重新收藏。若只想换分组，可点下方「调整收藏夹」。</p>
        <div v-if="removeFavoriteError" class="mb-4 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{{ removeFavoriteError }}</div>
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <button type="button" class="rounded-lg border border-line px-5 py-2.5 text-sm disabled:opacity-50" :disabled="removingFavorite" @click="adjustFavoriteFolders">调整收藏夹</button>
          <div class="flex gap-3">
            <button type="button" class="rounded-lg border border-line px-5 py-2.5 text-sm disabled:opacity-50" :disabled="removingFavorite" @click="cancelRemoveFavorite">取消</button>
            <button type="button" class="rounded-lg bg-[#b3402f] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#9c3627] disabled:opacity-50" :disabled="removingFavorite" @click="confirmRemoveFavorite">{{ removingFavorite ? '处理中…' : '确认取消收藏' }}</button>
          </div>
        </div>
      </div>
    </dialog>

    </template>
  </div>
  <OfficeCanvasCatalogSelectionTray v-if="selectionActive" mode="catalog" class="sticky bottom-0 z-30 mt-auto"
    :slots="selectionSlots" :active-key="selectionActiveSlot?.key || null"
    :loading="!selectionReady && !selectionLoadError" :error="selectionLoadError"
    @select="handleSelectionSlot" @action="backToScheme" />
  </div>
</template>

<style scoped>
.products-page { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0; min-height: 0; background: #fff; color: #1d1d1f; }
.products-page-body { display: flex; flex: 1; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; padding: 14px 20px 20px; background: #fff; }
.catalog-notices { display: flex; flex: none; flex-wrap: wrap; gap: 8px; }
.catalog-utility { display: flex; flex: none; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 20px; color: #6e6e73; font-size: 11px; }
.catalog-stats, .catalog-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
.catalog-stats strong { margin-left: 4px; color: #1d1d1f; font-size: 13px; font-weight: 600; }
.catalog-actions { gap: 8px; }
.catalog-utility-button { display: inline-flex; min-height: 30px; align-items: center; gap: 7px; border: 1px solid #e8e8ed; background: #fff; padding: 4px 10px; color: #1d1d1f; font-size: 11.5px; font-weight: 500; }
.catalog-utility-button:hover { border-color: #7b3fbf; color: #7b3fbf; }
.catalog-utility-button:disabled { opacity: .55; }
.catalog-context { display: grid; flex: none; gap: 6px; }
.catalog-context:empty { display: none; }
.mobile-filter-toggle { display: none; }

.catalog-split { display: grid; grid-template-columns: var(--filter-width, 220px) minmax(0, 1fr) var(--collection-width, 280px); align-items: stretch; gap: 18px; height: var(--catalog-height, calc(100dvh - 150px)); min-width: 0; min-height: 0; }
.catalog-split.advanced-open .catalog-filter-column { visibility: hidden; }
.catalog-filter-column { display: flex; grid-row: 1; grid-column: 1; height: 100%; min-height: 0; min-width: 0; flex-direction: column; gap: 12px; align-self: stretch; overflow-y: auto; padding-right: 6px; scrollbar-color: #d2d2d7 transparent; scrollbar-width: thin; }
.catalog-width-resize-handle { z-index: 25; width: 12px; cursor: col-resize; touch-action: none; outline: none; }
.catalog-filter-resize-handle { position: relative; grid-row: 1; grid-column: 1; height: 100%; justify-self: end; margin-right: -6px; }
.catalog-collection-resize-handle { position: absolute; top: 0; bottom: 0; left: 0; }
.catalog-width-resize-handle::before { position: absolute; top: 50%; left: 2px; width: 3px; height: 36px; content: ''; border-radius: 2px; background: #d2d2d7; transform: translateY(-50%); transition: background-color 150ms ease, height 150ms ease; }
.catalog-width-resize-handle:hover::before,
.catalog-width-resize-handle:focus-visible::before,
.catalog-width-resize-handle.is-resizing::before { height: 56px; background: #7b3fbf; }
.catalog-width-resize-handle:focus-visible { outline: 2px solid #d9ccea; outline-offset: -2px; }
.catalog-filters { grid-template-columns: minmax(0, 1fr); }
.filter-search { grid-column: auto; }
.catalog-main { display: flex; grid-row: 1; grid-column: 2; height: 100%; min-width: 0; min-height: 0; flex-direction: column; overflow: hidden; background: #fff; container: catalog / inline-size; }
.catalog-product-scroll { min-height: 0; flex: 1; overflow-y: auto; overscroll-behavior: contain; padding-right: 5px; scrollbar-color: #c9cdd4 #fff; scrollbar-width: thin; }
.catalog-pagination { flex: none; background: #fff; }

.catalog-collections { position: relative; display: flex; grid-row: 1; grid-column: 3; height: 100%; min-height: 0; min-width: 0; flex-direction: column; align-self: stretch; overflow: hidden; outline: none; background: #fff; }
.catalog-combo-panel { height: var(--combo-height, 280px); min-height: 120px; flex: none; border-color: #f0f0f2; }
.collection-splitter { position: relative; display: flex; height: 10px; flex: none; align-items: center; justify-content: center; cursor: row-resize; touch-action: none; }
.collection-splitter::before { position: absolute; right: 0; left: 0; top: 50%; height: 1px; background: #e8e8ed; content: ''; transform: translateY(-50%); }
.collection-splitter span { position: relative; width: 48px; height: 3px; background: transparent; }
.collection-splitter:hover::before, .collection-splitter:focus-visible::before { background: #7b3fbf; }
.collection-splitter:hover span, .collection-splitter:focus-visible span { background: #c9cdd4; }
.catalog-favorites-panel { min-height: 120px; flex: 1; overflow: hidden; }
.catalog-favorites-center-overlay { position: absolute; z-index: 80; inset: 0; min-width: 0; min-height: 0; overflow: hidden; background: #fff; }

@media (min-width: 1025px) {
  .catalog-split.advanced-open :deep(.advanced-filter-dialog) {
    z-index: 20;
    grid-row: 1;
    grid-column: 1;
    width: 100%;
  }
}

@media (max-width: 1240px) and (min-width: 1025px) {
  .products-page-body { padding: 12px 14px 18px; }
  .catalog-split, .catalog-split.advanced-open { gap: 14px; }
}

@media (max-width: 1024px) {
  .products-page { height: auto; min-height: 100%; }
  .products-page-body { flex: none; min-height: 100%; padding: 12px 14px 26px; }
  .catalog-split, .catalog-split.advanced-open { display: flex; height: auto; flex: none; flex-direction: column; align-items: stretch; gap: 14px; }
  .catalog-filter-column { position: static; width: 100%; height: auto; max-height: none; flex: none; align-self: stretch; overflow: visible; padding-right: 0; }
  .catalog-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filter-search { grid-column: 1 / -1; }
  .catalog-main { width: 100%; height: auto; flex: none; overflow: visible; }
  .catalog-product-scroll { overflow: visible; padding-right: 0; }
  .catalog-collections { position: static; width: 100%; height: auto; min-height: 0; flex: none; align-self: stretch; gap: 14px; overflow: visible; }
  .catalog-combo-panel { height: auto; min-height: 0; }
  .catalog-favorites-panel { min-height: 0; overflow: visible; }
  .collection-splitter, .catalog-width-resize-handle { display: none; }
  .catalog-favorites-center-overlay { overflow: visible; }
}

@media (max-width: 680px) {
  .products-page-body { gap: 10px; padding: 10px 12px 22px; }
  .mobile-filter-toggle { display: flex; width: 100%; min-height: 42px; align-items: center; gap: 7px; border: 1px solid #e8e8ed; background: #fff; padding: 9px 12px; color: #1d1d1f; font-size: 13px; }
  .mobile-filter-count { color: #7b3fbf; font-weight: 600; }
  .catalog-filter-column { display: none; }
  .catalog-filter-column.is-open { display: flex; }
  .catalog-filters { grid-template-columns: minmax(0, 1fr); }
  .filter-search { grid-column: auto; }
  .catalog-utility { align-items: flex-start; }
  .catalog-stats { gap: 6px 14px; }
}

@media (prefers-reduced-motion: reduce) {
  .mobile-filter-toggle :deep(svg) { transition: none; }
}
</style>
