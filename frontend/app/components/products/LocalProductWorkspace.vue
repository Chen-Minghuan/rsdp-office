<script setup lang="ts">
import type { LocalProductCapacity, LocalProductCatalogItem, LocalProductImage, LocalProductInput, LocalProductVariant, WorkbookImportProgress, WorkbookMappingSelection } from '~/types/local-products'
import { withApiBase } from '~/utils/apiBase'
import { createUuid } from '~/utils/uuid'
import { splitWorkbookProducts, workbookPreviewPageSize, workbookSize } from '~/utils/localProductImport'
import { localReferencePrice } from '~/utils/localReferencePrice'
import { PRODUCT_GRADE_ORDER, parseProductLevels, serializeProductLevels, type ProductGrade } from '~/utils/productLevels'

const api = useOfficeApi()
const { storageScope, user, sessionGeneration, sessionChangePending } = useAuth()
const route = useRoute()
const router = useRouter()
const canPrice = computed(() => user.value?.role === 'DATA_ENTRY')
const rows = ref<LocalProductCatalogItem[]>([])
const canWrite = ref(false)
const editBlocked = computed(() => !canWrite.value || sessionChangePending.value)
const loading = ref(true)
const busy = ref(false)
const page = ref(1)
const hasMore = ref(false)
const search = ref('')
const submittedSearch = ref('')
interface LocalProductListCache {
  scope: string
  rows: LocalProductCatalogItem[]
  page: number
  hasMore: boolean
  search: string
  submittedSearch: string
  status: 'on' | 'off'
  onCount: number
  offCount: number
}
const listCache = useState<LocalProductListCache | null>('office-local-product-list-cache', () => null)
const status = ref<'on' | 'off'>('on')
const onCount = ref(0)
const offCount = ref(0)
const selected = ref(new Set<string>())
const shelfBusy = ref(false)
const shelfIntent = shallowRef<{ batchId: string, shelfStatus: 'on' | 'off', products: { id: string, revision: number }[] }>()
const shelfDialog = ref<HTMLDialogElement | null>(null)
const shelfError = ref('')
const pendingShelf = ref<{ target: 'on' | 'off', products: { id: string, revision: number }[], names: string[] }>()
const {
  items: suggestionItems,
  open: suggestionsOpen,
  activeIndex: suggestionIndex,
  schedule: scheduleSuggestions,
  close: closeSuggestions,
  reset: resetSuggestions,
  move: moveSuggestion,
  current: currentSuggestion,
} = useCatalogSearchSuggestions('local')
const mode = ref<'list' | 'edit' | 'excel'>('list')
const error = ref('')
const listError = ref('')
const checkingListSession = ref(false)
const listActionsPaused = computed(() => checkingListSession.value || sessionChangePending.value)
const notice = ref('')
const form = ref<LocalProductInput | null>(null)
const selectedProductLevels = computed(() => parseProductLevels(form.value?.productLevel))
function toggleProductLevel(grade: ProductGrade) {
  if (!form.value) return
  const current = selectedProductLevels.value
  const next = current.includes(grade)
    ? current.filter(item => item !== grade)
    : [...current, grade]
  form.value.productLevel = serializeProductLevels(next)
}
const categories = ref<{ dictCode: string, dictName: string }[]>([])
const preview = ref<Awaited<ReturnType<typeof api.previewLocalProductWorkbook>> | null>(null)
const workbookName = ref('')
const workbookFile = shallowRef<File | null>(null)
const templatePage = ref(1)
const templateSelection = ref(new Set<string>())
const supplierSelectedCount = ref(0)
const showWorkbookMapping = ref(false)
const importProgress = ref<WorkbookImportProgress | null>(null)
const readingWorkbook = ref(false)
const dragActive = ref(false)
const categoryLabels = computed(() => new Map(categories.value.map(item => [item.dictCode, item.dictName])))
const allOnPageSelected = computed(() => rows.value.length > 0 && rows.value.every(row => selected.value.has(row.id)))
const lastSave = shallowRef<{ body: string, id: string, workbook: boolean }>()
let listRequest = 0
let capacityRequest = 0
let accountVersion = 0
let disposed = false
let restoringSearch = false
const capacity = ref<LocalProductCapacity>()
const capacityError = ref(false)
const capacityLoading = ref(false)
const selectedTemplateProducts = computed(() => (preview.value?.products ?? [])
  .filter(product => templateSelection.value.has(product.factoryModel)))
const selectedCount = computed(() => preview.value?.supplier ? supplierSelectedCount.value : selectedTemplateProducts.value.length)
const remainingCapacity = computed(() => capacity.value ? Math.max(0, capacity.value.limit - capacity.value.used) : null)
const projectedUsed = computed(() => (capacity.value?.used ?? 0) + selectedCount.value)
const capacityExcess = computed(() => remainingCapacity.value === null ? 0 : Math.max(0, selectedCount.value - remainingCapacity.value))
const capacityBlocksImport = computed(() => capacityExcess.value > 0 && !lastSave.value?.workbook)
const capacityRate = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 })
const capacityNumber = new Intl.NumberFormat('zh-CN')

const maxWorkbookMb = 150
const maxWorkbookBytes = maxWorkbookMb * 1024 * 1024
const control = 'w-full rounded-md border border-line bg-white px-3 py-2 text-sm'
const secondary = 'rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50'
const primary = 'rounded-lg bg-bronze-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50'

onMounted(async () => {
  const version = accountVersion
  void loadCategories()
  const editId = route.query.edit
  const importing = route.query.view === 'import'
  const cached = listCache.value
  const restore = cached !== null && cached.scope === storageScope.value && cached.scope !== 'anonymous'
  if (restore) {
    rows.value = cached.rows
    page.value = cached.page
    hasMore.value = cached.hasMore
    status.value = cached.status ?? 'on'
    onCount.value = cached.onCount ?? 0
    offCount.value = cached.offCount ?? 0
    restoringSearch = true
    search.value = cached.search
    restoringSearch = false
    submittedSearch.value = cached.submittedSearch
    if (typeof editId !== 'string' && !importing) loading.value = false
  }
  // 恢复列表上下文，但编辑和导入权限必须以最新列表和详情响应为准。
  const loaded = await load(page.value, { silent: restore })
  if (version !== accountVersion || disposed) return
  if (!loaded) return
  if (typeof editId === 'string' && editId) await openProduct(editId)
  else if (importing) showExcel()
})

watch(search, (value) => {
  if (restoringSearch) return
  if (!value.trim()) {
    resetSuggestions()
    return
  }
  scheduleSuggestions(value)
}, { flush: 'sync' })
watch([storageScope, sessionGeneration], ([scope]) => {
  accountVersion++
  listRequest++
  capacityRequest++
  listCache.value = null
  rows.value = []
  canWrite.value = false
  page.value = 1
  hasMore.value = false
  status.value = 'on'
  onCount.value = 0
  offCount.value = 0
  search.value = ''
  submittedSearch.value = ''
  selected.value = new Set()
  pendingShelf.value = undefined
  shelfIntent.value = undefined
  shelfBusy.value = false
  shelfError.value = ''
  shelfDialog.value?.close()
  form.value = null
  preview.value = null
  workbookFile.value = null
  workbookName.value = ''
  readingWorkbook.value = false
  importProgress.value = null
  capacity.value = undefined
  capacityLoading.value = false
  capacityError.value = false
  lastSave.value = undefined
  busy.value = false
  mode.value = 'list'
  error.value = ''
  notice.value = ''
  categories.value = []
  listError.value = ''
  checkingListSession.value = false
  loading.value = scope !== 'anonymous'
  if (loading.value) {
    void loadCategories()
    void load()
  }
})
onBeforeUnmount(() => { disposed = true; listRequest++; capacityRequest++; resetSuggestions() })

async function loadCategories() {
  const version = accountVersion
  try {
    const data = await api.listLocalProductCategories()
    if (!disposed && version === accountVersion) categories.value = data
  } catch {
    // 商品列表独立加载，分类字典失败时继续显示分类编码。
  }
}

function submitSearch() {
  if (listActionsPaused.value) return
  submittedSearch.value = search.value.trim()
  resetSuggestions()
  void load(1)
}

function selectSuggestion(value: string) {
  search.value = value
  submitSearch()
}

function submitActiveSuggestion() {
  const value = currentSuggestion()
  if (value) selectSuggestion(value)
  else submitSearch()
}

function handleSearchEnter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  submitActiveSuggestion()
}

function focusSuggestions() {
  if (!search.value.trim()) return
  scheduleSuggestions(search.value)
}

async function refreshCapacity() {
  const request = ++capacityRequest
  capacityLoading.value = true
  capacityError.value = false
  try {
    const current = await api.getLocalProductCapacity()
    if (request === capacityRequest) capacity.value = current
  } catch {
    if (request === capacityRequest) capacityError.value = true
  } finally {
    if (request === capacityRequest) capacityLoading.value = false
  }
}

function capacityWidth(used: number, limit: number) {
  return Math.min(100, used / limit * 100) + '%'
}

async function load(next = page.value, { silent = false } = {}): Promise<boolean> {
  const request = ++listRequest
  const scope = storageScope.value
  const generation = sessionGeneration.value
  if (disposed || scope === 'anonymous') return false
  const query = { search: submittedSearch.value, status: status.value }
  const isCurrent = () => !disposed && request === listRequest && scope === storageScope.value
    && generation === sessionGeneration.value
  const invalidateDeniedList = (message: string, checkingSession = false) => {
    if (!isCurrent()) return
    listCache.value = null
    rows.value = []
    canWrite.value = false
    hasMore.value = false
    page.value = 1
    onCount.value = 0
    offCount.value = 0
    selected.value = new Set()
    cancelShelf()
    loading.value = false
    checkingListSession.value = checkingSession
    listError.value = message
  }
  if (!silent) {
    // 新搜索、状态或页码先作废旧快照；静默回源则保留到成功响应。
    listCache.value = null
    loading.value = true
  }
  checkingListSession.value = false
  listError.value = ''
  selected.value = new Set()
  try {
    const data = await api.listLocalProducts(next, query.search, query.status,
      () => invalidateDeniedList('正在确认登录状态，请稍候。', true))
    if (!isCurrent()) return false
    if (next > 1 && !data.products.length) return await load(1, { silent })
    rows.value = data.products
    page.value = next
    hasMore.value = data.hasMore
    canWrite.value = data.canWrite
    onCount.value = data.onCount
    offCount.value = data.offCount
    listCache.value = {
      scope,
      rows: data.products,
      page: next,
      hasMore: data.hasMore,
      search: search.value,
      submittedSearch: query.search,
      status: query.status,
      onCount: data.onCount,
      offCount: data.offCount,
    }
    return true
  } catch (cause) {
    if (!isCurrent()) return false
    const failure = cause as { statusCode?: number, status?: number, code?: number, data?: { code?: number } } | null
    const codes = [failure?.statusCode, failure?.status, failure?.code, failure?.data?.code]
    const message = cause instanceof Error ? cause.message : '本地商品加载失败'
    if (checkingListSession.value || codes.includes(401)) invalidateDeniedList('登录状态暂时无法确认，请刷新重试或重新登录。')
    else if (codes.includes(403)) invalidateDeniedList(message)
    else if (!silent) listError.value = message
    return false
  } finally {
    if (isCurrent()) loading.value = false
  }
}

function switchStatus(next: 'on' | 'off') {
  if (status.value === next || shelfBusy.value || listActionsPaused.value) return
  status.value = next
  selected.value = new Set()
  void load(1)
}

function toggleSelect(id: string) {
  if (editBlocked.value || shelfBusy.value) return
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

function selectAllOnPage() {
  if (editBlocked.value || shelfBusy.value) return
  const next = new Set(selected.value)
  if (allOnPageSelected.value) rows.value.forEach(row => next.delete(row.id))
  else rows.value.forEach(row => next.add(row.id))
  selected.value = next
}

function requestShelf(target: 'on' | 'off', products: { id: string, revision: number }[]) {
  if (!products.length || shelfBusy.value || editBlocked.value) return
  const names = products.map(product => rows.value.find(row => row.id === product.id)?.name).filter(Boolean)
  shelfError.value = ''
  pendingShelf.value = { target, products, names }
  nextTick(() => shelfDialog.value?.showModal())
}

const shelfMessage = computed(() => {
  const pending = pendingShelf.value
  if (!pending) return ''
  if (pending.target === 'off') {
    return pending.products.length === 1
      ? `确认下架商品「${pending.names[0] ?? ''}」？下架后商品库不再展示，之后仍可随时重新上架；已选方案保留，但不能确认新报价；已确认报价不受影响。`
      : `确认下架已选的 ${pending.products.length} 件商品？下架后这些商品不再展示，之后仍可随时重新上架；已选方案保留，但不能确认新报价；已确认报价不受影响。`
  }
  return pending.products.length === 1
    ? `确认上架商品「${pending.names[0] ?? ''}」？上架后商品库重新展示，之后仍可随时再次下架。`
    : `确认上架已选的 ${pending.products.length} 件商品？上架后这些商品重新展示，之后仍可随时再次下架。`
})

function cancelShelf() {
  if (shelfBusy.value) return
  pendingShelf.value = undefined
  shelfError.value = ''
  shelfDialog.value?.close()
}

async function confirmShelf() {
  const pending = pendingShelf.value
  if (!pending || shelfBusy.value || editBlocked.value) return
  const version = accountVersion
  const target = pending.target
  const products = pending.products
  const verb = target === 'off' ? '下架' : '上架'
  const intent = shelfIntent.value
  const same = intent?.shelfStatus === target
    && JSON.stringify(intent.products.map(product => product.id).sort()) === JSON.stringify(products.map(product => product.id).sort())
    && JSON.stringify(intent.products) === JSON.stringify(products)
  const batchId = same && intent ? intent.batchId : createUuid()
  shelfIntent.value = { batchId, shelfStatus: target, products }
  shelfBusy.value = true
  shelfError.value = ''
  try {
    await api.shelfLocalProducts(batchId, target, products)
    if (version !== accountVersion || disposed) return
    notice.value = `已${verb} ${products.length} 件商品`
    shelfIntent.value = undefined
    pendingShelf.value = undefined
    shelfDialog.value?.close()
    selected.value = new Set()
    await load(1)
  } catch (cause) {
    if (version === accountVersion) shelfError.value = cause instanceof Error ? cause.message : `${verb}失败`
  } finally {
    if (version === accountVersion) shelfBusy.value = false
  }
}

function singleShelf(row: LocalProductCatalogItem) {
  void requestShelf(row.shelfStatus === 'off' ? 'on' : 'off', [{ id: row.id, revision: row.revision }])
}

function batchShelf() {
  const products = rows.value.filter(row => selected.value.has(row.id))
    .map(row => ({ id: row.id, revision: row.revision }))
  void requestShelf(status.value === 'off' ? 'on' : 'off', products)
}

function tabClass(next: 'on' | 'off') {
  return status.value === next
    ? 'border-b-2 border-accent px-4 py-2 text-sm font-semibold text-ink'
    : 'border-b-2 border-transparent px-4 py-2 text-sm text-muted hover:text-ink'
}

function emptyVariant(): LocalProductVariant {
  return { name: '', widthMm: null, depthMm: null, heightMm: null }
}

function writableProduct({ factoryCode, ...product }: LocalProductInput) {
  const variants = product.variants.map(({ referencePrice, factoryPrice, clearReferencePrice, clearFactoryPrice, ...variant }) => {
    if (!canPrice.value) return variant
    return {
      ...variant, referencePrice, factoryPrice,
      ...(variant.id && referencePrice === null ? { clearReferencePrice: true } : {}),
      ...(variant.id && factoryPrice === null ? { clearFactoryPrice: true } : {}),
    }
  })
  return { ...product, variants }
}

function categoryLabel(code: string) {
  const name = categoryLabels.value.get(code)
  return name ? `${name} · ${code}` : code
}

async function openProduct(id?: string) {
  if (sessionChangePending.value) return
  if (!canWrite.value) {
    error.value = '当前账号没有商品编辑权限'
    return
  }
  const version = accountVersion
  error.value = ''
  notice.value = ''
  lastSave.value = undefined
  busy.value = true
  try {
    if (id) {
      const detail = await api.getLocalProduct(id)
      if (version !== accountVersion || disposed) return
      if (detail.canWrite !== true) {
        canWrite.value = false
        error.value = '当前账号没有商品编辑权限'
        return
      }
      form.value = { ...detail.product, productLevel: detail.product.productLevel ?? '', variants: detail.variants, images: detail.images }
    } else {
      form.value = { name: '', categoryCode: '', factoryModel: '', productLevel: '', variants: [emptyVariant()], images: [] }
    }
    mode.value = 'edit'
  } catch (cause) {
    if (version === accountVersion) error.value = cause instanceof Error ? cause.message : '商品读取失败'
  } finally {
    if (version === accountVersion) busy.value = false
  }
}

function showExcel() {
  if (editBlocked.value) return
  preview.value = null
  workbookName.value = ''
  workbookFile.value = null
  lastSave.value = undefined
  error.value = ''
  notice.value = ''
  mode.value = 'excel'
  void refreshCapacity()
}

function showList() {
  mode.value = 'list'
  form.value = null
  preview.value = null
  workbookName.value = ''
  workbookFile.value = null
  error.value = ''
  if (route.path === '/products/local' && (route.query.edit || route.query.view === 'import')) {
    void router.replace({ path: route.path })
  }
}

async function addImages(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (!form.value || !files.length || editBlocked.value) return
  const product = form.value
  if (product.images.length + files.length > 6) {
    error.value = '每个商品最多 6 张图片'
    return
  }
  busy.value = true
  error.value = ''
  try {
    for (const file of files) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
        throw new Error('单张图片须为 JPG、PNG 或 WebP，且不超过 2 MB')
      }
    }
    const images = await Promise.all(files.map(file => new Promise<LocalProductImage>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve({ mediaType: file.type, content: String(reader.result).split(',')[1] })
      reader.onerror = () => reject(new Error('图片读取失败'))
      reader.readAsDataURL(file)
    })))
    product.images.push(...images)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '图片读取失败'
  } finally {
    busy.value = false
  }
}

function imageSrc(image: LocalProductImage) {
  return image.id ? withApiBase(api.localProductImagePath(image.id)) : `data:${image.mediaType};base64,${image.content}`
}

async function readWorkbook(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) await selectWorkbook(file)
}

function dragLeave(event: DragEvent) {
  if (!(event.relatedTarget instanceof Node) || !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) {
    dragActive.value = false
  }
}

async function dropWorkbook(event: DragEvent) {
  dragActive.value = false
  const files = event.dataTransfer?.files
  if (busy.value || editBlocked.value || !files?.length) return
  if (files.length > 1) {
    error.value = '请一次上传一份 Excel 文件'
    return
  }
  await selectWorkbook(files[0]!)
}

async function selectWorkbook(file: File) {
  if (busy.value || editBlocked.value) return
  workbookName.value = file.name
  workbookFile.value = null
  error.value = ''
  notice.value = ''
  preview.value = null
  lastSave.value = undefined
  if (!file.size || !file.name.toLowerCase().endsWith('.xlsx')) {
    error.value = '请选择有效的 .xlsx 文件'
    return
  }
  if (file.size > maxWorkbookBytes) {
    error.value = `Excel 文件不能超过 ${maxWorkbookMb} MB`
    return
  }
  workbookFile.value = file
  await previewWorkbook(file)
}

async function previewWorkbook(file: File, mapping?: WorkbookMappingSelection) {
  if (editBlocked.value) return
  const version = accountVersion
  busy.value = true
  readingWorkbook.value = true
  error.value = ''
  try {
    const result = await api.previewLocalProductWorkbook(file, mapping)
    if (version !== accountVersion || disposed) return
    const existing = new Set(result.existingModels ?? [])
    result.products = result.products.filter(product => !existing.has(product.factoryModel.trim()))
    if (result.supplier) {
      result.supplier.products = result.supplier.products.filter(item => !existing.has(item.product.factoryModel.trim()))
    }
    showWorkbookMapping.value = !result.supplier && Boolean(result.mappingSheets?.length)
    supplierSelectedCount.value = 0
    templateSelection.value = new Set(result.products.map(product => product.factoryModel))
    preview.value = result
    templatePage.value = 1
    void refreshCapacity()
  } catch (cause) {
    if (version === accountVersion) error.value = cause instanceof Error ? cause.message : 'Excel 预览失败'
  } finally {
    if (version === accountVersion) {
      readingWorkbook.value = false
      busy.value = false
    }
  }
}

async function applyWorkbookMapping(mapping: WorkbookMappingSelection) {
  if (workbookFile.value) await previewWorkbook(workbookFile.value, mapping)
}

async function save(products: LocalProductInput[]) {
  if (!products.length || busy.value || editBlocked.value) return false
  const version = accountVersion
  busy.value = true
  error.value = ''
  try {
    const inputs = products.map(writableProduct)
    const body = JSON.stringify(inputs)
    if (body !== lastSave.value?.body) lastSave.value = { body, id: createUuid(), workbook: false }
    await api.saveLocalProducts(lastSave.value.id, inputs)
    if (version !== accountVersion || disposed) return false
    notice.value = '商品已保存'
    showList()
    await load(1)
    return version === accountVersion && !disposed
  } catch (cause) {
    if (version === accountVersion) error.value = cause instanceof Error ? cause.message : '保存失败'
    return false
  } finally {
    if (version === accountVersion) busy.value = false
  }
}

async function saveWorkbook(products: LocalProductInput[], onSaved: (products: LocalProductInput[]) => void) {
  if (!preview.value || busy.value || editBlocked.value || !products.length) return false
  const { previewId, imageSizes } = preview.value
  const version = accountVersion
  busy.value = true
  error.value = ''
  notice.value = ''
  let savedCount = 0
  let skippedCount = preview.value.existingModels?.length ?? 0
  try {
    const batches = splitWorkbookProducts(products.map(writableProduct), imageSizes ?? {})
    const retrying = lastSave.value?.workbook && lastSave.value.body === JSON.stringify({ previewId, batch: batches[0] })
    await refreshCapacity()
    if (version !== accountVersion || disposed) return false
    if (!retrying && remainingCapacity.value !== null && products.length > remainingCapacity.value) {
      throw new Error(`还可录入 ${remainingCapacity.value} 件商品，请减少本次选择。`)
    }
    for (const [index, batch] of batches.entries()) {
      importProgress.value = { number: index + 1, total: batches.length }
      const body = JSON.stringify({ previewId, batch })
      if (body !== lastSave.value?.body) lastSave.value = { body, id: createUuid(), workbook: true }
      const saved = await api.saveLocalProducts(lastSave.value.id, batch, previewId, true)
      if (version !== accountVersion || disposed) return false
      savedCount += saved.length
      skippedCount += batch.length - saved.length
      lastSave.value = undefined
      onSaved(batch)
    }
    notice.value = `已导入 ${savedCount} 件商品` + (skippedCount ? `，已跳过 ${skippedCount} 件已有型号商品` : '')
    return true
  } catch (cause) {
    if (version !== accountVersion || disposed) return false
    if (cause instanceof Error && 'code' in cause && cause.code === 409) lastSave.value = undefined
    const message = cause instanceof Error ? cause.message : '导入失败'
    error.value = savedCount || skippedCount
      ? `已导入 ${savedCount} 件，已跳过 ${skippedCount} 件已有型号商品，剩余商品可继续确认。${message}` : message
    return false
  } finally {
    if (version === accountVersion && !disposed) {
      importProgress.value = null
      await Promise.all([refreshCapacity(), savedCount ? load(1) : undefined])
      if (version === accountVersion) busy.value = false
    }
  }
}

async function importTemplate() {
  const current = preview.value
  if (!current) return
  if (await saveWorkbook(selectedTemplateProducts.value, saved => {
    const models = new Set(saved.map(product => product.factoryModel))
    current.products = current.products.filter(product => !models.has(product.factoryModel))
  }) && !current.products.length) showList()
}
</script>

<template>
  <main class="h-full overflow-auto">
    <div class="mx-auto space-y-4" :class="mode === 'excel' ? 'max-w-[86rem] px-3 py-3 sm:px-5' : 'max-w-6xl'">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <NuxtLink to="/products" class="text-xs text-muted hover:underline">商品库</NuxtLink>
          <h1 class="text-2xl font-bold">
            {{ mode === 'excel' ? 'Excel 商品导入' : '本地商品' }}
          </h1>
          <p v-if="user?.workspaceType === 'DEALER'" class="mt-1 text-sm text-muted">经销商工作区共用商品库，商品修改和上下架会同步生效。</p>
        </div>
        <div v-if="mode === 'list' && canWrite" class="flex gap-2">
          <button type="button" :class="secondary" :disabled="busy || editBlocked" @click="showExcel">Excel 导入</button>
          <button type="button" :class="primary" :disabled="busy || editBlocked" @click="openProduct()">新增商品</button>
        </div>
        <button v-if="mode !== 'list'" type="button" :class="secondary" :disabled="busy" @click="showList">返回列表</button>
      </div>
      <p v-if="notice" role="status" class="rounded-lg bg-green/10 px-4 py-2 text-sm text-green">{{ notice }}</p>
      <p v-if="sessionChangePending" role="status" class="text-sm text-muted">正在确认登录状态，商品编辑已暂停。</p>
      <p v-if="error" role="alert" class="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{{ error }}</p>

      <section v-if="mode === 'list'" class="min-w-0" aria-label="本地商品列表">
        <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-3">
          <form class="min-w-0 flex-1" role="search" @submit.prevent="submitSearch">
            <div class="grid max-w-md gap-1">
              <label for="local-product-search" class="text-xs font-medium text-neutral-700">搜索商品</label>
              <div class="flex min-w-0 gap-1">
                <span class="relative block min-w-0 flex-1">
                  <AppIcon name="search" size="4" class="absolute left-3 top-3 text-muted" />
                  <input id="local-product-search" v-model="search" type="search" maxlength="120" placeholder="商品名称、厂内型号、厂内编码"
                    aria-autocomplete="list" aria-controls="catalog-suggestions" :aria-expanded="suggestionsOpen" class="w-full border border-neutral-300 bg-white py-2.5 pl-9 pr-2 text-sm outline-none focus:border-accent"
                    @focus="focusSuggestions" @blur="closeSuggestions" @keydown.enter="handleSearchEnter"
                    @keydown.down.prevent="moveSuggestion(1)" @keydown.up.prevent="moveSuggestion(-1)"
                    @keydown.esc="closeSuggestions">
                  <CatalogSearchSuggestions :items="suggestionItems" :open="suggestionsOpen"
                    :active-index="suggestionIndex" :query="search" @select="selectSuggestion" @highlight="suggestionIndex = $event" />
                </span>
                <button type="submit" :disabled="listActionsPaused" class="rounded-lg bg-bronze-dark px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">搜索</button>
              </div>
            </div>
          </form>
          <nav class="flex shrink-0 items-end gap-1 self-end" aria-label="商品上下架状态">
            <button type="button" :class="tabClass('on')" :disabled="shelfBusy || listActionsPaused" @click="switchStatus('on')">
              上架（{{ onCount }}）
            </button>
            <button type="button" :class="tabClass('off')" :disabled="shelfBusy || listActionsPaused" @click="switchStatus('off')">
              已下架（{{ offCount }}）
            </button>
          </nav>
        </div>
        <div v-if="canWrite" class="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 text-sm">
          <label class="flex items-center gap-2">
            <input type="checkbox" :checked="allOnPageSelected" :disabled="shelfBusy || editBlocked || !rows.length"
              class="size-4 accent-accent" aria-label="全选当前页商品" @change="selectAllOnPage">
            <span>全选当前页</span>
          </label>
          <span class="text-muted">已选 {{ selected.size }} 件</span>
          <button type="button" :class="primary" :disabled="shelfBusy || editBlocked || !selected.size" @click="batchShelf">
            {{ status === 'off' ? '批量上架' : '批量下架' }}
          </button>
        </div>
        <p v-if="loading" role="status" class="p-5 text-sm text-muted">加载中…</p>
        <div v-else-if="listError" class="flex flex-wrap items-center gap-3 p-5 text-sm" role="alert">
          <span class="text-red-700">{{ listError }}</span>
          <button type="button" :class="secondary" :disabled="listActionsPaused" @click="load(1)">重新加载</button>
        </div>
        <p v-else-if="!rows.length" class="p-5 text-sm text-muted">
          {{ submittedSearch ? '没有找到匹配的本地商品' : status === 'off' ? '当前商品库暂无已下架商品' : '当前商品库暂无本地商品' }}
        </p>
        <ProductCatalogGrid v-else>
          <ProductCatalogTile v-for="row in rows" :key="row.id" :name="row.name"
            :image-url="row.primaryImageId ? api.localProductImagePath(row.primaryImageId) : undefined"
            :to="{ path: `/products/local/${encodeURIComponent(row.id)}` }">
            <template v-if="canWrite">
              <input type="checkbox" :checked="selected.has(row.id)" :disabled="shelfBusy || editBlocked"
                class="absolute left-2 top-2 z-10 size-5 cursor-pointer accent-accent"
                :aria-label="'选择 ' + row.name" @click.stop @change="toggleSelect(row.id)">
              <button type="button" :disabled="shelfBusy || editBlocked"
                class="absolute right-2 top-2 z-10 rounded border border-line bg-white px-2 py-1 text-xs font-medium text-ink shadow-sm disabled:opacity-50"
                @click.stop="singleShelf(row)">
                {{ row.shelfStatus === 'off' ? '上架' : '下架' }}
              </button>
            </template>
            <template #metadata>
              <span class="mt-auto pt-1 text-xs tabular-nums" :class="row.minReferencePrice == null ? 'text-muted' : 'font-semibold text-accent-ink'">
                {{ localReferencePrice(row.minReferencePrice) }}
              </span>
            </template>
          </ProductCatalogTile>
        </ProductCatalogGrid>
        <div v-if="page > 1 || hasMore" class="flex items-center gap-3 border-t border-line p-3 text-sm">
          <button type="button" :class="secondary" :disabled="loading || listActionsPaused || page <= 1" @click="load(page - 1)">上一页</button>
          <span>第 {{ page }} 页</span>
          <button type="button" :class="secondary" :disabled="loading || listActionsPaused || !hasMore" @click="load(page + 1)">下一页</button>
        </div>
      </section>

      <form v-else-if="mode === 'edit' && form" class="space-y-4 rounded-xl border border-line bg-white p-5" @submit.prevent="save([form])">
        <h2 class="text-lg font-semibold">{{ form.id ? '编辑商品' : '新增商品' }}</h2>
        <fieldset class="space-y-5" :disabled="busy || editBlocked">
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="space-y-1 text-sm"><span>商品名称</span><input v-model.trim="form.name" :class="control" required maxlength="200"></label>
            <ProductsCategoryField v-model="form.categoryCode" :categories="categories" required />
            <label class="space-y-1 text-sm"><span>厂内型号</span><input v-model.trim="form.factoryModel" :class="control" required maxlength="64"></label>
            <div class="space-y-1 text-sm">
              <span>商品等级</span>
              <div class="flex min-h-10 items-center gap-1.5" role="group" aria-label="商品等级">
                <button
                  v-for="grade in PRODUCT_GRADE_ORDER"
                  :key="grade"
                  type="button"
                  class="min-w-12 border px-3 py-1.5 text-xs font-semibold transition"
                  :class="selectedProductLevels.includes(grade) ? 'border-accent bg-accent text-white' : 'border-line bg-white text-ink hover:bg-bg'"
                  :aria-pressed="selectedProductLevels.includes(grade)"
                  @click="toggleProductLevel(grade)"
                >
                  {{ grade }}级
                </button>
              </div>
            </div>
          </div>

          <section class="space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h3 class="font-semibold">规格</h3>
              <button v-if="canWrite" type="button" :class="secondary" :disabled="form.variants.length >= 30" @click="form.variants.push(emptyVariant())">添加规格</button>
            </div>
            <p class="text-xs text-muted">{{ canPrice
              ? '商品库展示售价，项目按出厂价和生效系数计价。缺价可留空待补。'
              : '价格由数据录入员统一维护，保存其他资料会保留原价。' }}</p>
            <div v-for="(variant, index) in form.variants" :key="variant.id ?? index" class="space-y-3 rounded-lg border border-line p-3">
              <div class="grid gap-2 sm:grid-cols-4">
                <label class="space-y-1 text-sm"><span>规格名称</span><input v-model.trim="variant.name" :class="control" maxlength="128" required></label>
                <label class="space-y-1 text-sm"><span>宽（mm）</span><input v-model.number="variant.widthMm" :class="control" type="number" min="0.01" max="100000" step="0.01" required></label>
                <label class="space-y-1 text-sm"><span>深（mm）</span><input v-model.number="variant.depthMm" :class="control" type="number" min="0.01" max="100000" step="0.01" required></label>
                <label class="space-y-1 text-sm"><span>高（mm）</span><input v-model.number="variant.heightMm" :class="control" type="number" min="0.01" max="100000" step="0.01"></label>
                <label class="space-y-1 text-sm"><span>尺寸原文</span><input v-model.trim="variant.sizeText" :class="control" maxlength="64"></label>
                <label class="space-y-1 text-sm"><span>颜色</span><input v-model.trim="variant.color" :class="control" maxlength="64"></label>
                <label class="space-y-1 text-sm"><span>材质</span><input v-model.trim="variant.material" :class="control" maxlength="128"></label>
                <template v-if="canPrice">
                  <ProductsVariantPriceInput v-model="variant.factoryPrice" label="出厂价（元）" :control="control" class="text-sm" />
                  <ProductsVariantPriceInput v-model="variant.referencePrice" label="售价（元）" :control="control" class="text-sm" />
                </template>
                <div v-else class="space-y-1 text-sm">
                  <span>售价</span>
                  <p class="py-2 text-muted">{{ localReferencePrice(variant.referencePrice) }}</p>
                </div>
                <button v-if="canWrite && form.variants.length > 1" type="button" class="justify-self-end self-end px-2 py-2 text-sm text-red-700 hover:underline" @click="form.variants.splice(index, 1)">移除此规格</button>
              </div>
            </div>
          </section>

          <section class="space-y-2">
            <h3 class="font-semibold">商品图片</h3>
            <div class="flex flex-wrap gap-3">
              <figure v-for="(image, index) in form.images" :key="image.id ?? index" class="w-28 space-y-1">
                <img :src="imageSrc(image)" :alt="`商品图片 ${index + 1}`" class="h-24 w-full rounded border border-line object-contain">
                <figcaption class="flex justify-between text-xs">
                  <span v-if="index === 0">主图</span>
                  <button v-else-if="canWrite" type="button" class="text-bronze-dark" @click="form.images.unshift(image); form.images.splice(index + 1, 1)">设为主图</button>
                  <button v-if="canWrite" type="button" class="text-red-700" @click="form.images.splice(index, 1)">移除</button>
                </figcaption>
              </figure>
            </div>
            <input v-if="canWrite && form.images.length < 6" type="file" aria-label="添加商品图片" multiple accept="image/jpeg,image/png,image/webp" class="text-sm" @change="addImages">
          </section>
          <button v-if="canWrite" type="submit" :class="primary">保存</button>
        </fieldset>
      </form>

      <section v-else-if="mode === 'excel'" class="min-w-0 space-y-4">
        <p class="text-sm text-muted">{{ canPrice
          ? '可分别导入出厂价和售价。旧模板的参考价作为售价，缺价留空待补。'
          : '只能导入商品资料，表格中的价格由数据录入员另行维护。' }}</p>
        <div class="min-w-0 border border-line bg-white p-4 sm:p-5">
          <input id="local-product-workbook" class="peer sr-only" type="file" accept=".xlsx" aria-label="选择 Excel 文件" :disabled="busy || editBlocked" @change="readWorkbook">
          <label v-if="!workbookName" for="local-product-workbook"
            class="grid min-h-40 cursor-pointer place-content-center justify-items-center gap-2 border border-dashed px-5 py-6 text-center transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:cursor-not-allowed"
            :class="dragActive ? 'border-accent bg-accent-tint' : 'border-accent-line bg-bg hover:bg-accent-tint'"
            @dragenter.prevent="dragActive = !busy && !editBlocked" @dragover.prevent @dragleave="dragLeave" @drop.prevent="dropWorkbook">
            <span class="grid size-10 place-items-center border border-accent-line bg-white text-accent-ink">
              <AppIcon name="upload" size="5.5" aria-hidden="true" />
            </span>
            <span class="text-sm font-semibold text-ink">选择 Excel 文件或拖到这里</span>
            <span class="text-xs text-muted">供应商原表或 Office 模板 · .xlsx · 最多 {{ maxWorkbookMb }} MB</span>
          </label>
          <div v-else class="flex min-w-0 flex-wrap items-center gap-3 border border-line bg-bg px-3 py-2.5 sm:flex-nowrap">
            <span class="grid size-10 shrink-0 place-items-center border border-accent-line bg-accent-tint text-accent-ink">
              <AppIcon name="table" size="5" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="break-words text-sm font-semibold" role="status">{{ workbookName }}</div>
              <p v-if="readingWorkbook" class="mt-1 text-xs text-accent-ink" role="status">正在解析文件…</p>
              <p v-else-if="workbookFile" class="mt-1 text-xs text-muted">{{ workbookSize(workbookFile.size) }}</p>
            </div>
            <button v-if="workbookFile && !preview && !busy" type="button" :class="secondary" :disabled="editBlocked" @click="previewWorkbook(workbookFile)">重试预览</button>
            <label for="local-product-workbook" class="shrink-0 cursor-pointer border border-line bg-white px-3 py-2 text-sm font-medium text-ink hover:bg-accent-tint"
              :class="{ 'cursor-not-allowed opacity-50': busy || editBlocked }">更换文件</label>
          </div>
          <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs text-muted">Excel 最大 {{ maxWorkbookMb }} MB · 单张内嵌图片最多 2 MB · 导入时自动分批</p>
            <a :href="api.localProductTemplateUrl()" class="whitespace-nowrap text-sm font-medium text-accent-ink hover:underline">下载模板</a>
          </div>
        </div>

        <section class="space-y-3 border border-line bg-white px-4 py-3 sm:px-5" aria-label="本地商品录入占用率">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">本地商品录入占用率</h2>
            <button type="button" class="text-xs font-semibold text-accent-ink disabled:opacity-50"
              :disabled="capacityLoading || busy" @click="refreshCapacity">刷新额度</button>
          </div>
          <div v-if="capacity" class="space-y-2">
            <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted" aria-live="polite">
              <span>已用 <strong class="text-sm text-ink">{{ capacityNumber.format(capacity.used) }} / {{ capacityNumber.format(capacity.limit) }} 件</strong>
                · {{ capacityRate.format(capacity.used / capacity.limit) }}</span>
              <span>剩余 {{ capacityNumber.format(remainingCapacity ?? 0) }} 件</span>
              <span v-if="selectedCount && !busy" :class="capacityExcess ? 'font-semibold text-amber-800' : 'font-semibold text-accent-ink'">
                本次已选 {{ selectedCount }} 件 · 导入后预计 {{ capacityRate.format(projectedUsed / capacity.limit) }}
              </span>
            </div>
            <div class="relative h-2 overflow-hidden rounded-full bg-bg" role="progressbar" aria-label="本地商品录入占用率"
              :aria-valuemin="0" :aria-valuemax="capacity.limit" :aria-valuenow="Math.min(capacity.used, capacity.limit)">
              <div v-if="selectedCount && !busy" class="absolute inset-y-0 left-0"
                :class="capacityExcess ? 'bg-amber-300' : 'bg-accent-line'" :style="{ width: capacityWidth(projectedUsed, capacity.limit) }" />
              <div class="absolute inset-y-0 left-0 bg-accent" :style="{ width: capacityWidth(capacity.used, capacity.limit) }" />
            </div>
            <p v-if="capacityExcess && !busy" class="text-xs text-amber-800">
              {{ lastSave?.workbook ? '上一批结果待确认，可以重试。' : `超出剩余名额 ${capacityExcess} 件，请减少本次选择。` }}
            </p>
          </div>
          <p v-if="capacityError" role="status" class="text-xs text-amber-800">暂时无法读取最新额度。</p>
          <p v-else-if="!capacity" role="status" class="text-xs text-muted">正在读取工作区额度…</p>
        </section>

        <template v-if="preview">
          <div class="border border-line bg-white px-4 py-3 text-sm">
            <p>已有型号自动批量跳过，只导入新商品，保留已有商品资料。</p>
            <details v-if="preview.existingModels?.length" class="mt-2 text-amber-900">
              <summary class="cursor-pointer font-medium">已跳过 {{ preview.existingModels.length }} 件已有型号商品 · 查看型号</summary>
              <p class="mt-2 max-h-32 overflow-auto break-words">{{ preview.existingModels.join('、') }}</p>
            </details>
          </div>
          <p v-if="preview.existingModels?.length && !preview.products.length && !preview.supplier?.products.length && !preview.errors.length"
            role="status" class="border border-line bg-white px-4 py-6 text-sm text-muted">
            此文件中的商品型号均已存在，无需重复导入。
          </p>
          <details v-if="preview.errors.length" class="border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            <summary class="font-medium">{{ preview.errors.length }} 条原表提示</summary>
            <ul class="mt-2 max-h-36 space-y-1 overflow-auto">
              <li v-for="(issue, index) in preview.errors" :key="index">
                {{ issue.sheet ? issue.sheet + ' · ' + issue.column + issue.row : '第 ' + issue.row + ' 行' }} · {{ issue.message }}
              </li>
            </ul>
          </details>
          <div v-if="preview.supplier && preview.mappingSheets?.length" class="flex flex-wrap items-center gap-x-4 gap-y-2 border border-line bg-white px-4 py-2.5 text-sm">
            <span class="text-muted">用途不明确的价格列默认留空，可以直接导入商品。</span>
            <button type="button" class="font-semibold text-accent-ink hover:underline" :disabled="busy"
              :aria-expanded="showWorkbookMapping" @click="showWorkbookMapping = !showWorkbookMapping">
              {{ showWorkbookMapping ? '返回商品预览' : '选择价格列' }}
            </button>
          </div>
          <ProductsWorkbookFieldMapping v-if="showWorkbookMapping && preview.mappingSheets?.length" :sheets="preview.mappingSheets" :busy="busy || editBlocked"
            @apply="applyWorkbookMapping" @busy-change="busy = $event" />
          <ProductsSupplierWorkbookReview v-if="preview.supplier && preview.supplier.products.length" v-show="!showWorkbookMapping" :key="preview.previewId ?? workbookName"
            :preview="preview.supplier" :categories="categories" :busy="busy || editBlocked"
            :preview-id="preview.previewId" :image-sizes="preview.imageSizes ?? {}" :file-bytes="workbookFile?.size ?? 0"
            :progress="importProgress" :capacity-blocked="capacityBlocksImport" :save-batch="saveWorkbook"
            @selection-change="supplierSelectedCount = $event" @busy-change="busy = $event" />
          <section v-else-if="!preview.supplier && !showWorkbookMapping && (preview.products.length || !preview.existingModels?.length)" class="border border-line bg-white" aria-label="模板导入预览">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
              <div><h2 class="text-base font-semibold">预览商品</h2>
                <p class="mt-0.5 text-sm text-muted">可导入 {{ preview.products.length }} 件</p></div>
              <div class="flex flex-wrap items-center gap-3">
                <button v-if="preview.products.length" type="button" class="text-sm font-semibold text-accent-ink" :disabled="busy"
                  @click="templateSelection = new Set(selectedCount === preview.products.length ? [] : preview.products.map(product => product.factoryModel))">
                  {{ selectedCount === preview.products.length ? '清空选择' : '全选' }}
                </button>
                <ProductsWorkbookPreviewPager v-model="templatePage" :total="preview.products.length" />
              </div>
            </div>
            <ul v-if="preview.products.length" class="divide-y divide-line">
              <li v-for="product in preview.products.slice((templatePage - 1) * workbookPreviewPageSize, templatePage * workbookPreviewPageSize)"
                :key="product.factoryModel" class="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:px-5">
                <label class="flex min-w-0 items-start gap-2 break-words font-medium">
                  <input v-model="templateSelection" type="checkbox" :value="product.factoryModel" :disabled="busy"
                    :aria-label="'选择 ' + product.factoryModel" class="mt-1 shrink-0 accent-accent">
                  <span class="min-w-0">{{ product.name }} <span class="font-normal text-muted">· {{ product.factoryModel }}</span></span>
                </label>
                <span class="break-words text-muted">{{ categoryLabel(product.categoryCode) }}</span>
                <div class="space-y-1 text-muted">
                  <span>{{ product.variants.length }} 个规格 · {{ product.images.length }} 张图</span>
                  <details v-if="canPrice && product.variants.some(variant => variant.referencePrice != null || variant.factoryPrice != null)">
                    <summary class="cursor-pointer">规格价格</summary>
                    <div v-for="(variant, index) in product.variants" :key="index" class="text-xs">
                      {{ variant.name }} · 出厂价 {{ localReferencePrice(variant.factoryPrice) }} · 售价 {{ localReferencePrice(variant.referencePrice) }}
                    </div>
                  </details>
                </div>
              </li>
            </ul>
            <p v-else class="px-5 py-6 text-sm text-muted">没有可导入的商品。可查看原表提示后更换文件。</p>
            <div class="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-white px-4 py-3">
              <p class="text-sm text-muted">Excel {{ workbookSize(workbookFile?.size ?? 0) }} · 已选 {{ selectedCount }} 件</p>
              <button type="button" :class="primary" :disabled="busy || editBlocked || !selectedCount || capacityBlocksImport" @click="importTemplate">
                {{ importProgress ? `正在导入 ${importProgress.number}/${importProgress.total}` : '确认导入' }}
              </button>
            </div>
          </section>
        </template>
      </section>
    </div>

    <dialog ref="shelfDialog"
      class="m-auto w-[min(440px,calc(100%_-_32px))] rounded-2xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/40"
      :aria-label="pendingShelf?.target === 'off' ? '下架商品' : '上架商品'"
      @cancel="event => { if (shelfBusy) event.preventDefault() }" @close="pendingShelf = undefined">
      <div class="p-6">
        <h2 class="text-lg font-bold">{{ pendingShelf?.target === 'off' ? '下架商品' : '上架商品' }}</h2>
        <p class="mt-4 text-sm leading-6">{{ shelfMessage }}</p>
        <p v-if="shelfError" class="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{{ shelfError }}</p>
        <div class="mt-6 flex justify-end gap-3 border-t border-line pt-4">
          <button v-if="!shelfError" type="button" class="rounded-lg border border-line px-5 py-2.5 text-sm disabled:opacity-50" :disabled="shelfBusy" @click="cancelShelf">取消</button>
          <button v-if="shelfError" type="button" class="rounded-lg border border-line px-5 py-2.5 text-sm" @click="cancelShelf">知道了</button>
          <button v-if="!shelfError" type="button" class="rounded-lg bg-bronze-dark px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50" :disabled="shelfBusy || editBlocked" @click="confirmShelf">
            {{ shelfBusy ? '处理中…' : pendingShelf?.target === 'off' ? '确认下架' : '确认上架' }}
          </button>
        </div>
      </div>
    </dialog>
  </main>
</template>
