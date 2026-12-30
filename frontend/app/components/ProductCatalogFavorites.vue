<script setup lang="ts">
import type { ImportedProduct } from '~/types/imported-products'
import type { ProductBundle } from '~/types/productScheme'
import type { FavoriteFolder, FavoriteTagItemType } from '~/types/favorites'
import { catalogProductPath } from '~/utils/catalogProductReference'

type FavoriteSection = 'personal' | 'project'
type FavoriteType = 'all' | 'product' | 'combo' | 'case' | 'space'
interface FavoriteEntry {
  key: string
  type: Exclude<FavoriteType, 'all'>
  name: string
  meta: string
  imageUrl?: string | null
  count?: number
  tags: string[]
  folderIds: string[]
  product?: ImportedProduct
  bundle?: ProductBundle
}
interface FavoriteGroup {
  id: string
  name: string
  defaultFolder: boolean
  items: FavoriteEntry[]
}

const props = withDefaults(defineProps<{
  section: FavoriteSection
  projectId?: string
  projectName: string
  bundles?: ProductBundle[]
  reloadToken?: number
  center?: boolean
}>(), { projectId: '', bundles: () => [], reloadToken: 0, center: false })

const emit = defineEmits<{
  select: [section: FavoriteSection]
  openCenter: []
  close: []
  changed: []
}>()

const { isDataEntry, sessionGeneration } = useAuth()
const api = useOfficeApi()
const groups = ref<FavoriteGroup[]>([])
const folders = ref<FavoriteFolder[]>([])
const loading = ref(false)
const error = ref('')
const actionError = ref('')
const search = ref('')
const typeFilter = ref<FavoriteType>('all')
const tagFilter = ref('all')
const batch = ref(false)
const selectedKeys = ref<Set<string>>(new Set())
const busy = ref(false)
const creating = ref(false)
const showCreate = ref(false)
const newFolderName = ref('')
const dragKey = ref('')
const moveDialog = ref<HTMLDialogElement | null>(null)
const moveTarget = ref('')
const moveKeys = ref<string[]>([])
const removeDialog = ref<HTMLDialogElement | null>(null)
const removeKeys = ref<string[]>([])
const comboPreviewDialog = ref<HTMLDialogElement | null>(null)
const comboPreview = ref<ProductBundle | null>(null)
const centerGroup = ref('all')
const centerTagsExpanded = ref(true)
const railTagsExpanded = ref(true)
const centerSelectedRow = ref('')
const tagDialog = ref<HTMLDialogElement | null>(null)
const tagEntry = ref<FavoriteEntry | null>(null)
const tagText = ref('')
const tagSaving = ref(false)
const tagError = ref('')
const favoriteDialog = ref<{
  open: (product: ImportedProduct, section?: FavoriteSection, projectId?: string) => Promise<void>
  openBundle: (bundle: ProductBundle, section?: FavoriteSection, projectId?: string) => Promise<void>
} | null>(null)
let loadRequest = 0
let loadedScope = ''

const typeOptions: { value: FavoriteType, label: string }[] = [
  { value: 'all', label: '全部' }, { value: 'product', label: '产品' }, { value: 'combo', label: '组合' },
  { value: 'case', label: '案例' }, { value: 'space', label: '空间' },
]
const scopeKey = computed(() => `${sessionGeneration.value}:${props.section}:${props.projectId}`)
const personal = computed(() => props.section === 'personal')
const defaultFolderId = computed(() => folders.value.find(folder => folder.defaultFolder)?.folderId || folders.value[0]?.folderId || '')
const filteredGroups = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  return groups.value.map(group => ({
    ...group,
    items: group.items.filter(item => {
      if (typeFilter.value !== 'all' && item.type !== typeFilter.value) return false
      if (personal.value && tagFilter.value !== 'all' && !entryTags(item).includes(tagFilter.value)) return false
      return !keyword || [item.name, item.meta, ...entryTags(item)].join(' ').toLowerCase().includes(keyword)
    }),
  })).filter(group => !keyword || group.items.length > 0)
})
const railEntries = computed(() => {
  const unique = new Map<string, FavoriteEntry>()
  for (const group of filteredGroups.value) for (const entry of group.items) {
    if (!unique.has(entry.key)) unique.set(entry.key, entry)
  }
  return [...unique.values()]
})
function entryTags(entry: FavoriteEntry) {
  if (!personal.value) return entry.tags
  const values = new Set(entry.tags)
  for (const group of groups.value) {
    if (group.items.some(item => item.key === entry.key)) values.add(group.name)
  }
  return [...values]
}

const tagOptions = computed(() => {
  const values = new Set<string>()
  for (const group of groups.value) for (const entry of group.items) for (const tag of entryTags(entry)) values.add(tag)
  return [...values].sort((left, right) => left.localeCompare(right, 'zh-CN'))
})
const centerRows = computed(() => filteredGroups.value
  .filter(group => centerGroup.value === 'all' || group.id === centerGroup.value)
  .flatMap(group => group.items.map(entry => ({ rowKey: `${group.id}:${entry.key}`, group, entry }))))
const centerSelected = computed(() => centerRows.value.find(row => row.rowKey === centerSelectedRow.value) || null)
const centerEntryCount = computed(() => groups.value.reduce((sum, group) => sum + group.items.length, 0))
const centerTypeCount = computed(() => (type: FavoriteEntry['type']) => {
  const keys = new Set<string>()
  for (const group of groups.value) for (const entry of group.items) if (entry.type === type) keys.add(entry.key)
  return keys.size
})
const selectedEntries = computed(() => {
  const unique = new Map<string, FavoriteEntry>()
  for (const group of groups.value) for (const item of group.items) {
    if (selectedKeys.value.has(item.key)) unique.set(item.key, item)
  }
  return [...unique.values()]
})
const selectedCount = computed(() => selectedEntries.value.length)
const emptyText = computed(() => {
  if (search.value.trim()) return '没有匹配的收藏，换个关键词试试'
  if (typeFilter.value === 'case') return '暂无案例收藏'
  if (typeFilter.value === 'space') return '暂无空间收藏'
  if (personal.value && tagFilter.value !== 'all') return '该标签下暂无收藏'
  return personal.value ? '暂无收藏，可在商品或组合卡片上加入' : '暂无项目收藏，可到商品库加入'
})

function productEntry(product: ImportedProduct, folderId = ''): FavoriteEntry {
  return {
    key: `product:${product.rspuId}`, type: 'product', name: product.productName || product.rspuId,
    meta: product.rspuCode || product.externalCode || product.rspuId, imageUrl: product.primaryImageUrl,
    tags: [], folderIds: folderId ? [folderId] : [], product,
  }
}

function bundleEntry(bundle: ProductBundle, folderIds: string[]): FavoriteEntry {
  return {
    key: `combo:${bundle.bundleId}`, type: 'combo', name: bundle.name,
    meta: `${bundle.items.reduce((sum, item) => sum + item.quantity, 0)} 件家具`,
    imageUrl: bundle.items[0]?.imageUrl, count: bundle.items.reduce((sum, item) => sum + item.quantity, 0),
    tags: [], folderIds, bundle,
  }
}

async function load(removedKeys?: ReadonlySet<string>) {
  const request = ++loadRequest
  const scope = scopeKey.value
  const generation = sessionGeneration.value
  if (loadedScope !== scope) {
    loadedScope = scope
    groups.value = []
    selectedKeys.value = new Set()
    centerSelectedRow.value = ''
    centerGroup.value = 'all'
  }
  loading.value = true
  error.value = ''
  const current = () => request === loadRequest && scope === scopeKey.value && generation === sessionGeneration.value
  try {
    if (personal.value) {
      const [folderRows, tagRows] = await Promise.all([api.loadFavoriteFolders(), api.loadFavoriteTags()])
      const productRows = await Promise.all(folderRows.map(folder => api.loadFavoriteItems(folder.folderId)))
      const favoriteBundles = props.bundles.filter(bundle => bundle.personalFavorite && !removedKeys?.has(bundleEntry(bundle, []).key))
      const bundleFolderRows = await Promise.all(favoriteBundles.map(bundle => api.loadProductBundleFavoriteFolders(bundle.bundleId)))
      if (!current()) return
      folders.value = folderRows
      const itemTags = new Map<string, string[]>()
      for (const row of tagRows) itemTags.set(favoriteTagKey(row.itemType, row.itemId), row.tags || [])
      const tagsFor = (itemType: FavoriteTagItemType, itemId: string) => itemTags.get(favoriteTagKey(itemType, itemId)) || []
      const nextGroups: FavoriteGroup[] = folderRows.map((folder, index) => ({
        id: folder.folderId, name: folder.name, defaultFolder: folder.defaultFolder,
        items: productRows[index]!.map(product => {
          const entry = productEntry(product, folder.folderId)
          entry.tags = tagsFor('PRODUCT', product.rspuId)
          return entry
        }),
      }))
      favoriteBundles.forEach((bundle, index) => {
        const explicit = bundleFolderRows[index] || []
        const assigned = explicit.length ? explicit : [defaultFolderId.value].filter(Boolean)
        for (const group of nextGroups) if (assigned.includes(group.id)) {
          const entry = bundleEntry(bundle, assigned)
          entry.tags = tagsFor('BUNDLE', bundle.bundleId)
          group.items.push(entry)
        }
      })
      groups.value = nextGroups
    } else {
      folders.value = []
      if (!props.projectId) {
        groups.value = []
        return
      }
      const products = await api.loadProjectFavoriteItems(props.projectId)
      if (!current()) return
      const entries = products.map(product => productEntry(product))
      for (const bundle of props.bundles.filter(item => item.projectFavoriteIds?.includes(props.projectId) && !removedKeys?.has(bundleEntry(item, []).key))) {
        entries.push(bundleEntry(bundle, []))
      }
      groups.value = [{ id: `project:${props.projectId}`, name: props.projectName || '当前项目', defaultFolder: false, items: entries }]
    }
  } catch (cause) {
    if (current()) error.value = cause instanceof Error ? cause.message : '收藏读取失败'
  } finally {
    if (current()) loading.value = false
  }
}

function switchSection(section: FavoriteSection) {
  if (section === props.section || busy.value || creating.value || tagSaving.value) return
  batch.value = false
  selectedKeys.value = new Set()
  search.value = ''
  typeFilter.value = 'all'
  tagFilter.value = 'all'
  centerGroup.value = 'all'
  centerSelectedRow.value = ''
  emit('select', section)
}

function toggleBatch() {
  batch.value = !batch.value
  selectedKeys.value = new Set()
  actionError.value = ''
}

function toggleSelected(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}

function openEntry(entry: FavoriteEntry, event?: Event) {
  if (batch.value) {
    event?.preventDefault()
    toggleSelected(entry.key)
    return
  }
  if (entry.bundle) {
    event?.preventDefault()
    comboPreview.value = entry.bundle
    comboPreviewDialog.value?.showModal()
  }
}

async function createGroup() {
  const name = newFolderName.value.trim()
  if (!name || creating.value) return
  const generation = sessionGeneration.value
  creating.value = true
  actionError.value = ''
  try {
    await api.createFavoriteFolder(name)
    if (generation !== sessionGeneration.value) return
    newFolderName.value = ''
    showCreate.value = false
    await load()
    if (generation !== sessionGeneration.value) return
    emit('changed')
  } catch (cause) {
    if (generation === sessionGeneration.value) actionError.value = cause instanceof Error ? cause.message : '新建分组失败'
  } finally {
    if (generation === sessionGeneration.value) creating.value = false
  }
}

function favoriteTagKey(itemType: FavoriteTagItemType, itemId: string) {
  return `${itemType}:${itemId}`
}

function openEntryTags(entry: FavoriteEntry) {
  if (!personal.value) return
  tagEntry.value = entry
  tagText.value = entry.tags.join('、')
  tagError.value = ''
  tagDialog.value?.showModal()
}

async function saveEntryTags() {
  const entry = tagEntry.value
  if (!entry || tagSaving.value) return
  const itemType: FavoriteTagItemType = entry.product ? 'PRODUCT' : 'BUNDLE'
  const itemId = entry.product?.rspuId || entry.bundle?.bundleId
  if (!itemId) return
  const values = [...new Set(tagText.value.split(/[、,，]/).map(value => value.trim()).filter(Boolean))]
  if (values.length > 20 || values.some(value => value.length > 30)) {
    tagError.value = '每个收藏最多20个标签，单个标签不超过30个字符'
    return
  }
  const generation = sessionGeneration.value
  const scope = scopeKey.value
  tagSaving.value = true
  tagError.value = ''
  try {
    const result = await api.saveFavoriteTags(itemType, itemId, values)
    if (generation !== sessionGeneration.value || scope !== scopeKey.value) return
    for (const group of groups.value) for (const item of group.items) {
      if (item.key === entry.key) item.tags = result.tags
    }
    tagDialog.value?.close()
    tagEntry.value = null
  } catch (cause) {
    if (generation === sessionGeneration.value && scope === scopeKey.value) {
      tagError.value = cause instanceof Error ? cause.message : '标签保存失败'
    }
  } finally {
    if (generation === sessionGeneration.value && scope === scopeKey.value) tagSaving.value = false
  }
}

function entriesForKeys(keys: string[]) {
  const wanted = new Set(keys)
  const unique = new Map<string, FavoriteEntry>()
  for (const group of groups.value) for (const entry of group.items) if (wanted.has(entry.key)) unique.set(entry.key, entry)
  return [...unique.values()]
}

function openMove(keys: string[]) {
  if (!personal.value || !keys.length) return
  moveKeys.value = keys
  moveTarget.value = defaultFolderId.value
  actionError.value = ''
  moveDialog.value?.showModal()
}

function openAdjust(entry: FavoriteEntry) {
  if (entry.product) void favoriteDialog.value?.open(entry.product, props.section, props.projectId || undefined)
  else if (entry.bundle) void favoriteDialog.value?.openBundle(entry.bundle, props.section, props.projectId || undefined)
}

async function moveEntries(keys: string[], target: string) {
  const entries = entriesForKeys(keys)
  if (!entries.length || !target || busy.value) return false
  const generation = sessionGeneration.value
  const scope = scopeKey.value
  busy.value = true
  actionError.value = ''
  try {
    for (const entry of entries) {
      if (generation !== sessionGeneration.value || scope !== scopeKey.value) return false
      if (entry.product) await api.saveProductFavoriteFolders(entry.product.rspuId, [target])
      else if (entry.bundle) await api.saveProductBundleFavoriteFolders(entry.bundle.bundleId, [target])
    }
    if (generation !== sessionGeneration.value || scope !== scopeKey.value) return false
    moveDialog.value?.close()
    selectedKeys.value = new Set()
    await load()
    if (generation !== sessionGeneration.value || scope !== scopeKey.value) return false
    emit('changed')
    return true
  } catch (cause) {
    if (generation !== sessionGeneration.value || scope !== scopeKey.value) return false
    actionError.value = `${cause instanceof Error ? cause.message : '移动收藏失败'}；已完成的移动会保留，列表已刷新`
    await load()
    return false
  } finally {
    if (generation === sessionGeneration.value && scope === scopeKey.value) busy.value = false
  }
}

function askRemove(keys: string[]) {
  if (!keys.length) return
  removeKeys.value = keys
  actionError.value = ''
  removeDialog.value?.showModal()
}

async function confirmRemove() {
  const entries = entriesForKeys(removeKeys.value)
  const projectId = props.projectId
  const wasPersonal = personal.value
  if (!entries.length || busy.value || (!wasPersonal && !projectId)) return
  const generation = sessionGeneration.value
  const scope = scopeKey.value
  busy.value = true
  actionError.value = ''
  const completed = new Set<string>()
  try {
    for (const entry of entries) {
      if (generation !== sessionGeneration.value || scope !== scopeKey.value) return
      if (entry.product) {
        if (wasPersonal) await api.saveProductFavoriteFolders(entry.product.rspuId, [])
        else await api.saveProjectFavorite(projectId, entry.product.rspuId, false)
      } else if (entry.bundle) {
        await api.saveProductBundleFavorite(entry.bundle.bundleId, {
          scope: wasPersonal ? 'PERSONAL' : 'PROJECT', projectId: wasPersonal ? undefined : projectId, selected: false,
        })
      }
      completed.add(entry.key)
    }
    if (generation !== sessionGeneration.value || scope !== scopeKey.value) return
    removeDialog.value?.close()
    selectedKeys.value = new Set()
    await load(completed)
    if (generation !== sessionGeneration.value || scope !== scopeKey.value) return
    emit('changed')
  } catch (cause) {
    if (generation !== sessionGeneration.value || scope !== scopeKey.value) return
    actionError.value = `${cause instanceof Error ? cause.message : '取消收藏失败'}；已完成的操作会保留，列表已刷新`
    groups.value = groups.value.map(group => ({ ...group, items: group.items.filter(item => !completed.has(item.key)) }))
    selectedKeys.value = new Set([...selectedKeys.value].filter(key => !completed.has(key)))
    removeKeys.value = removeKeys.value.filter(key => !completed.has(key))
    await load(completed)
    if (generation === sessionGeneration.value && scope === scopeKey.value && completed.size) emit('changed')
  } finally {
    if (generation === sessionGeneration.value && scope === scopeKey.value) busy.value = false
  }
}

function startDrag(entry: FavoriteEntry, event: DragEvent) {
  if (!personal.value || batch.value) return
  dragKey.value = entry.key
  event.dataTransfer?.setData('application/x-rsdp-favorite', entry.key)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

function dropOnFolder(folderId: string, event: DragEvent) {
  const key = event.dataTransfer?.getData('application/x-rsdp-favorite') || dragKey.value
  if (!key || !personal.value) return
  const keys = selectedKeys.value.has(key) ? [...selectedKeys.value] : [key]
  dragKey.value = ''
  void moveEntries(keys, folderId)
}

function handleChanged() {
  void load()
  emit('changed')
}

watch(sessionGeneration, () => {
  loadRequest++
  groups.value = []
  folders.value = []
  selectedKeys.value = new Set()
  batch.value = false
  search.value = ''
  typeFilter.value = 'all'
  tagFilter.value = 'all'
  centerGroup.value = 'all'
  centerSelectedRow.value = ''
  actionError.value = ''
  error.value = ''
  busy.value = false
  creating.value = false
  showCreate.value = false
  newFolderName.value = ''
  tagSaving.value = false
  tagEntry.value = null
  moveKeys.value = []
  removeKeys.value = []
  comboPreview.value = null
  for (const dialog of [moveDialog.value, removeDialog.value, comboPreviewDialog.value, tagDialog.value]) dialog?.close()
}, { flush: 'sync' })
watch([scopeKey, () => props.reloadToken], () => { void load() })
watch(() => props.bundles.map(bundle => `${bundle.bundleId}:${bundle.personalFavorite}:${bundle.projectFavoriteIds?.join(',')}`).join('|'), () => { void load() })
watch(tagOptions, options => {
  if (tagFilter.value !== 'all' && !options.includes(tagFilter.value)) tagFilter.value = 'all'
})
watch(centerRows, rows => {
  if (centerSelectedRow.value && !rows.some(row => row.rowKey === centerSelectedRow.value)) centerSelectedRow.value = ''
})
onMounted(load)
onBeforeUnmount(() => { loadRequest++ })
</script>

<template>
  <section :class="center ? 'favorites-center-panel' : 'favorites-panel'" :aria-label="center ? '收藏中心' : '收藏夹'">
    <template v-if="center">
      <header class="fc-head"><h1>收藏中心</h1><button type="button" class="fc-close" aria-label="关闭收藏中心" @click="emit('close')">×</button></header>
      <div class="fc-body">
        <aside class="fc-side" aria-label="收藏范围、类型、标签与分组">
          <div class="fc-tabs" role="group" aria-label="收藏中心范围">
            <button v-if="!isDataEntry" type="button" :class="{ active: section === 'project' }" :aria-pressed="section === 'project'" @click="switchSection('project')">项目收藏</button>
            <button type="button" :class="{ active: section === 'personal' }" :aria-pressed="section === 'personal'" @click="switchSection('personal')">个人收藏</button>
          </div>
          <div class="fc-filter-section">
            <span class="fc-filter-label">内容类型</span>
            <div class="fc-groups" role="group" aria-label="收藏中心内容类型">
              <button v-for="option in typeOptions" :key="option.value" type="button" class="fc-group-item" :class="{ active: typeFilter === option.value }"
                :aria-pressed="typeFilter === option.value" @click="typeFilter = option.value">{{ option.label }}</button>
            </div>
          </div>
          <div v-if="personal" class="fc-filter-section">
            <button type="button" class="fc-filter-label fc-tag-toggle" data-testid="favorite-center-tags-toggle"
              :aria-expanded="centerTagsExpanded" aria-controls="favorite-center-tag-options"
              :title="centerTagsExpanded ? '收起标签' : '展开标签'" @click="centerTagsExpanded = !centerTagsExpanded">
              <span>全部标签</span>
              <svg class="fc-tag-chevron" :class="{ collapsed: !centerTagsExpanded }" aria-hidden="true" viewBox="0 0 12 12"><path d="m3 4.5 3 3 3-3" /></svg>
            </button>
            <div v-show="centerTagsExpanded" id="favorite-center-tag-options" class="fc-groups" role="group" aria-label="收藏中心标签筛选">
              <button type="button" class="fc-group-item" :class="{ active: tagFilter === 'all' }" :aria-pressed="tagFilter === 'all'" @click="tagFilter = 'all'">全部</button>
              <button v-for="tag in tagOptions" :key="tag" type="button" class="fc-group-item" :class="{ active: tagFilter === tag }"
                :aria-pressed="tagFilter === tag" :data-tag="tag" data-testid="favorite-center-tag" @click="tagFilter = tag"><span class="fc-group-name">{{ tag }}</span></button>
            </div>
          </div>
          <div class="fc-filter-section">
            <span class="fc-filter-label">收藏分组</span>
            <div class="fc-groups">
            <button type="button" class="fc-group-item" :class="{ active: centerGroup === 'all' }" @click="centerGroup = 'all'">
              <span>全部{{ personal ? '收藏' : '项目' }}</span><span class="fc-gcount">{{ centerEntryCount }}</span>
            </button>
            <button v-for="group in groups" :key="group.id" type="button" class="fc-group-item" :class="{ active: centerGroup === group.id }" @click="centerGroup = group.id">
              <span class="fc-group-name">{{ group.name }}</span><span class="fc-gcount">{{ group.items.length }}</span>
            </button>
            </div>
          </div>
          <button v-if="personal && !showCreate" type="button" class="fc-new-group" data-testid="favorite-add-group" @click="showCreate = true">＋ 新建分组</button>
          <form v-else-if="personal" class="fc-new-group-form" @submit.prevent="createGroup">
            <input v-model="newFolderName" data-testid="favorite-new-group-name" aria-label="新建分组名称" maxlength="50" placeholder="分组名称" :disabled="creating">
            <button type="submit" :disabled="creating || !newFolderName.trim()">{{ creating ? '创建中…' : '创建' }}</button>
            <button type="button" @click="showCreate = false">取消</button>
          </form>
        </aside>

        <section class="fc-main" aria-label="收藏条目">
          <div class="fc-toolbar">
            <input v-model="search" data-testid="favorite-search" type="search" aria-label="搜索收藏" placeholder="搜索名称 / 型号 / 标签">
          </div>
          <p v-if="actionError" class="favorite-action-error" role="alert">{{ actionError }}</p>
          <p v-if="error" class="favorite-load-error" role="alert">{{ error }} <button type="button" @click="load">重试</button></p>
          <div class="fc-list" data-testid="favorites-center-list">
            <p v-if="loading && !groups.length" class="favorites-empty" role="status">正在读取收藏…</p>
            <p v-else-if="!centerRows.length" class="favorites-empty">{{ emptyText }}</p>
            <article v-for="row in centerRows" :key="row.rowKey" class="fc-entry" :class="{ selected: centerSelectedRow === row.rowKey }" data-testid="favorites-center-entry" @click="centerSelectedRow = row.rowKey">
              <span class="favorite-thumb fc-entry-thumb">
                <ProductImagePreview :src="row.entry.imageUrl" alt="" size="small" :hover-preview="row.entry.type === 'product'" />
                <span v-if="row.entry.type === 'combo'" class="favorite-kind-badge">组</span>
                <span v-if="row.entry.count" class="favorite-count">{{ row.entry.count }} 件</span>
              </span>
              <div class="fc-entry-body">
                <div class="fc-entry-name">{{ row.entry.name }} <span class="favorite-type-tag">{{ typeOptions.find(option => option.value === row.entry.type)?.label }}</span></div>
                <div class="fc-entry-meta">{{ row.entry.meta }} · {{ row.group.name }}</div>
                <div class="favorite-tags"><span v-for="tag in entryTags(row.entry)" :key="tag" class="favorite-tag-chip">{{ tag }}</span></div>
              </div>
              <div class="fc-entry-ops">
                <button v-if="personal" type="button" data-testid="favorite-entry-add-tag" :aria-label="`编辑标签${row.entry.name}`" @click.stop="openEntryTags(row.entry)">＋ 标签</button>
                <button type="button" :aria-label="`编辑收藏${row.entry.name}`" @click.stop="openAdjust(row.entry)">编辑</button>
                <button type="button" class="danger" @click.stop="askRemove([row.entry.key])">移除</button>
              </div>
            </article>
          </div>
        </section>

        <aside class="fc-right" aria-label="收藏详情">
          <template v-if="centerSelected">
            <h2 class="fc-right-title">条目详情</h2>
            <div class="fc-detail-thumb"><ProductImagePreview :src="centerSelected.entry.imageUrl" :alt="centerSelected.entry.name" size="small" :hover-preview="false" /></div>
            <div class="fc-detail-name">{{ centerSelected.entry.name }}</div>
            <div class="fc-detail-row"><span>类型</span><b>{{ typeOptions.find(option => option.value === centerSelected?.entry.type)?.label }}</b></div>
            <div class="fc-detail-row"><span>信息</span><b>{{ centerSelected.entry.meta }}</b></div>
            <div class="fc-detail-row"><span>所在分组</span><b>{{ centerSelected.group.name }}</b></div>
            <div class="fc-detail-tags"><span v-for="tag in entryTags(centerSelected.entry)" :key="tag" class="favorite-tag-chip">{{ tag }}</span><span v-if="!entryTags(centerSelected.entry).length">未设置标签</span></div>
            <div class="fc-detail-actions">
              <NuxtLink v-if="centerSelected.entry.product" :to="catalogProductPath(centerSelected.entry.product.rspuId)" class="fc-detail-btn primary">查看产品介绍</NuxtLink>
              <button v-if="centerSelected.entry.bundle" type="button" class="fc-detail-btn primary" @click="openEntry(centerSelected.entry)">查看组合图片</button>
              <button type="button" class="fc-detail-btn" @click="openAdjust(centerSelected.entry)">编辑收藏</button>
              <button v-if="personal" type="button" class="fc-detail-btn" @click="openEntryTags(centerSelected.entry)">编辑标签</button>
              <button type="button" class="fc-detail-btn danger" @click="askRemove([centerSelected.entry.key])">移出收藏</button>
            </div>
          </template>
          <template v-else>
            <h2 class="fc-right-title">{{ personal ? '个人收藏概况' : '项目收藏概况' }}</h2>
            <div class="fc-detail-row"><span>范围</span><b>{{ personal ? '个人收藏' : projectName || '当前项目' }}</b></div>
            <div class="fc-detail-row"><span>分组数</span><b>{{ groups.length }} 个</b></div>
            <div class="fc-detail-row"><span>条目总数</span><b>{{ centerEntryCount }} 条</b></div>
            <div class="fc-detail-row"><span>产品</span><b>{{ centerTypeCount('product') }} 条</b></div>
            <div class="fc-detail-row"><span>组合</span><b>{{ centerTypeCount('combo') }} 条</b></div>
            <p class="fc-right-sub">点选中间任一收藏条目，可在这里查看详情并移动分组、编辑标签或移出收藏。</p>
          </template>
        </aside>
      </div>
    </template>

    <template v-else>
    <header class="favorites-head">
      <h2>收藏夹</h2>
      <button type="button" class="favorites-center" @click="emit('openCenter')">打开收藏中心</button>
    </header>
    <div v-if="!isDataEntry" class="favorites-tabs" role="group" aria-label="收藏范围">
      <button type="button" :aria-pressed="section === 'project'" @click="switchSection('project')">项目收藏</button>
      <button type="button" :aria-pressed="section === 'personal'" @click="switchSection('personal')">个人收藏</button>
    </div>
    <div class="favorite-type-bar" role="group" aria-label="收藏内容类型">
      <button v-for="option in typeOptions" :key="option.value" type="button" :class="{ active: typeFilter === option.value }"
        :aria-pressed="typeFilter === option.value" @click="typeFilter = option.value">{{ option.label }}</button>
    </div>

    <div class="favorites-content" :class="{ 'is-batch': batch }">
      <div class="favorites-tools">
        <input v-model="search" data-testid="favorite-search" type="search" aria-label="搜索收藏" placeholder="搜索收藏名称 / 型号 / 标签">
        <button type="button" data-testid="favorite-batch-toggle" :class="{ active: batch }" @click="toggleBatch">{{ batch ? '完成' : '批量' }}</button>
      </div>
      <div v-if="personal" class="favorite-tag-bar">
        <button type="button" class="favorite-tags-toggle" data-testid="favorite-tags-toggle"
          :aria-expanded="railTagsExpanded" aria-controls="favorite-rail-tag-options"
          :title="railTagsExpanded ? '收起标签' : '展开全部标签'" @click="railTagsExpanded = !railTagsExpanded">
          <span>全部标签</span>
          <svg class="fc-tag-chevron" :class="{ collapsed: !railTagsExpanded }" aria-hidden="true" viewBox="0 0 12 12"><path d="m3 4.5 3 3 3-3" /></svg>
        </button>
        <div v-show="railTagsExpanded" id="favorite-rail-tag-options" class="favorite-tag-list" role="group" aria-label="收藏标签筛选">
          <button type="button" data-testid="favorite-tag-all" :class="{ active: tagFilter === 'all' }" :aria-pressed="tagFilter === 'all'" @click="tagFilter = 'all'">全部</button>
          <button v-for="tag in tagOptions" :key="tag" type="button" data-testid="favorite-tag" :data-tag="tag"
            :class="{ active: tagFilter === tag }" :aria-pressed="tagFilter === tag" @click="tagFilter = tag">{{ tag }}</button>
        </div>
        <button v-if="!showCreate" type="button" class="favorite-new-group" data-testid="favorite-add-group" @click="showCreate = true">＋ 新建分组</button>
        <form v-else class="favorite-new-group-form" @submit.prevent="createGroup">
          <input v-model="newFolderName" data-testid="favorite-new-group-name" aria-label="新建分组名称" maxlength="50" placeholder="分组名称" :disabled="creating">
          <button type="submit" :disabled="creating || !newFolderName.trim()">{{ creating ? '创建中…' : '创建' }}</button>
          <button type="button" @click="showCreate = false">取消</button>
        </form>
      </div>
      <p v-if="actionError" class="favorite-action-error" role="alert">{{ actionError }}</p>
      <p v-if="error" class="favorite-load-error" role="alert">{{ error }} <button type="button" @click="load">重试</button></p>
      <p v-else-if="loading && !groups.length" class="favorites-empty" role="status">正在读取收藏…</p>
      <p v-else-if="section === 'project' && !projectId" class="favorites-empty">进入项目后可查看该项目的收藏。</p>
      <p v-else-if="!railEntries.length" class="favorites-empty">{{ emptyText }}</p>

      <div class="favorite-groups" data-testid="favorite-group-list">
        <section v-for="group in filteredGroups" :key="group.id" class="favorite-group" :data-group-id="group.id">
          <header class="favorite-group-head" @dragover.prevent @drop.prevent="dropOnFolder(group.id, $event)">
            <strong>{{ group.name }}</strong><span>{{ group.items.length }} 项</span>
          </header>
          <div class="favorite-group-items">
            <article v-for="entry in group.items" :key="entry.key" class="favorite-item" :class="[`is-${entry.type}`, { selected: selectedKeys.has(entry.key), dragging: dragKey === entry.key }]"
              :draggable="personal && !batch" :data-testid="entry.type === 'combo' ? 'favorite-bundle' : undefined"
              @click="batch && toggleSelected(entry.key)" @dragstart="startDrag(entry, $event)" @dragend="dragKey = ''">
              <button v-if="batch" type="button" class="favorite-check" :aria-label="`${selectedKeys.has(entry.key) ? '取消选择' : '选择'}${entry.name}`" :aria-pressed="selectedKeys.has(entry.key)" @click.stop="toggleSelected(entry.key)">✓</button>
              <component :is="entry.product ? 'NuxtLink' : 'button'" :to="entry.product ? catalogProductPath(entry.product.rspuId) : undefined" type="button"
                class="favorite-entry-main" @click="openEntry(entry, $event)">
                <span class="favorite-thumb">
                  <ProductImagePreview :src="entry.imageUrl" alt="" size="small" :hover-preview="entry.type === 'product'" />
                  <span v-if="entry.type !== 'product'" class="favorite-kind-badge">{{ entry.type === 'combo' ? '组' : entry.type === 'case' ? '案' : '空' }}</span>
                  <span v-if="entry.count" class="favorite-count">{{ entry.count }} 件</span>
                </span>
                <span class="favorite-body">
                  <span class="favorite-name" :title="entry.name">{{ entry.name }}</span>
                  <span class="favorite-meta">{{ entry.meta }}</span>
                  <span v-if="personal" class="favorite-tags">
                    <span v-for="tag in entryTags(entry)" :key="tag" class="favorite-tag-chip">{{ tag }}</span>
                  </span>
                </span>
              </component>
              <span class="favorite-type-tag" :class="`t-${entry.type}`">{{ typeOptions.find(option => option.value === entry.type)?.label }}</span>
              <button v-if="personal" type="button" class="favorite-entry-tag-edit" data-testid="favorite-entry-add-tag"
                :aria-label="`编辑标签${entry.name}`" @click.stop="openEntryTags(entry)">＋ 标签</button>
              <button type="button" class="favorite-adjust" :aria-label="`编辑收藏${entry.name}`" @click.stop="openAdjust(entry)">编辑</button>
            </article>
          </div>
        </section>
      </div>

      <div v-if="batch" class="favorite-batch-bar">
        <span>已选 {{ selectedCount }} 项</span>
        <button v-if="personal" type="button" :disabled="!selectedCount || busy" @click="openMove([...selectedKeys])">移动到分组…</button>
        <button type="button" class="danger" data-testid="favorite-batch-remove" :disabled="!selectedCount || busy" @click="askRemove([...selectedKeys])">移出收藏</button>
      </div>
    </div>
    </template>

    <dialog ref="moveDialog" class="favorite-dialog" aria-label="移动到分组">
      <form @submit.prevent="moveEntries(moveKeys, moveTarget)">
        <h2>移动到分组</h2><p>所选商品和组合将只保留在目标分组，其他个人分组中的 membership 会移除。</p>
        <select v-model="moveTarget" data-testid="favorite-move-target" aria-label="目标分组">
          <option v-for="folder in folders" :key="folder.folderId" :value="folder.folderId">{{ folder.name }}</option>
        </select>
        <p v-if="actionError" role="alert">{{ actionError }}</p>
        <div><button type="button" :disabled="busy" @click="moveDialog?.close()">取消</button><button type="submit" data-testid="favorite-move-confirm" :disabled="busy || !moveTarget">{{ busy ? '移动中…' : '确认移动' }}</button></div>
      </form>
    </dialog>
    <dialog ref="removeDialog" class="favorite-dialog" aria-label="批量取消收藏">
      <form @submit.prevent="confirmRemove">
        <h2>移出收藏</h2><p>确定将已选 {{ removeKeys.length }} 项移出{{ personal ? '个人' : '当前项目' }}收藏吗？商品本身和组合不会被删除。</p>
        <p v-if="actionError" role="alert">{{ actionError }}</p>
        <div><button type="button" :disabled="busy" @click="removeDialog?.close()">取消</button><button type="submit" class="danger" data-testid="favorite-remove-confirm" :disabled="busy">{{ busy ? '处理中…' : '确认移出' }}</button></div>
      </form>
    </dialog>
    <dialog ref="tagDialog" class="favorite-dialog" aria-label="编辑收藏标签" @close="tagEntry = null">
      <form @submit.prevent="saveEntryTags">
        <h2>编辑「{{ tagEntry?.name }}」的标签</h2>
        <p>多个标签用顿号或逗号分隔。标签只属于这个收藏条目，不是分组名称。</p>
        <input v-model="tagText" data-testid="favorite-tag-name" aria-label="收藏标签，多个用顿号或逗号分隔" maxlength="620" :disabled="tagSaving" placeholder="例如：洽谈区、木质、常用">
        <p v-if="tagError" role="alert">{{ tagError }}</p>
        <div><button type="button" :disabled="tagSaving" @click="tagDialog?.close()">取消</button><button type="submit" data-testid="favorite-tag-save" :disabled="tagSaving">{{ tagSaving ? '保存中…' : '保存标签' }}</button></div>
      </form>
    </dialog>
    <dialog ref="comboPreviewDialog" class="combo-gallery-dialog" aria-label="组合图片" @close="comboPreview = null">
      <div class="combo-gallery-head"><h2>{{ comboPreview?.name || '组合' }}图片</h2><button type="button" aria-label="关闭组合图片" @click="comboPreviewDialog?.close()">×</button></div>
      <p class="combo-gallery-count">{{ comboPreview?.items.length || 0 }} 种商品，逐件查看组合中的真实图片。</p>
      <div class="combo-gallery-grid">
        <article v-for="item in comboPreview?.items || []" :key="`${item.rspuId}-${item.variantId}`">
          <div class="combo-gallery-image"><ProductImagePreview :src="item.imageUrl" :alt="item.name || item.rspuId" size="small" /></div>
          <strong>{{ item.name || item.rspuId }}</strong><span>{{ item.variant || '默认规格' }} · 数量 ×{{ item.quantity }}</span>
          <NuxtLink v-if="item.available !== false && item.name" :to="catalogProductPath(item.rspuId)">查看详情</NuxtLink>
        </article>
      </div>
      <p v-if="!comboPreview?.items.length" class="favorites-empty">组合中还没有商品。</p>
    </dialog>
    <FavoriteFolderDialog ref="favoriteDialog" @saved="handleChanged" @project-saved="handleChanged"
      @bundle-saved="handleChanged" @bundle-project-saved="handleChanged" />
  </section>
</template>

<style scoped>
.favorites-panel { display: flex; height: 100%; min-height: 0; flex-direction: column; gap: 10px; border: 1px solid #f0f0f2; background: #fff; padding: 13px; color: #1d1d1f; }
.favorites-head { display: flex; flex: none; align-items: center; justify-content: space-between; gap: 8px; }
.favorites-head h2 { font-size: 14px; font-weight: 600; }
.favorites-center { color: #6e6e73; font-size: 11px; }
.favorites-center:hover { color: #7b3fbf; }
.favorites-tabs { display: flex; flex: none; gap: 9px; }
.favorites-tabs button { flex: 1; border: 1px solid #d2d2d7; background: #fff; padding: 7px 10px; color: #6e6e73; font-size: 12px; }
.favorites-tabs button[aria-pressed='true'] { border-color: #7b3fbf; background: #7b3fbf; color: #fff; }
.favorite-type-bar { display: flex; flex: none; flex-wrap: wrap; gap: 3px; }
.favorite-type-bar button { border: 0; border-radius: 6px; background: none; padding: 4px 7px; color: #86868b; font-size: 11px; }
.favorite-type-bar button.active { background: #f7f2fc; color: #7b3fbf; font-weight: 600; }
.favorites-content { min-height: 0; flex: 1; overflow-y: auto; scrollbar-color: #d2d2d7 transparent; scrollbar-width: thin; }
.favorites-tools { position: sticky; top: 0; z-index: 3; display: flex; align-items: center; gap: 7px; background: #fff; padding: 2px 0 6px; }
.favorites-tools input { height: 27px; min-width: 0; flex: 1; border: 1px solid #e8e8ed; background: #fff; padding: 0 7px; font-size: 10.5px; outline-color: #7b3fbf; }
.favorites-tools button { flex: none; border: 0; background: none; padding: 2px 0; color: #6e6e73; font-size: 10.5px; white-space: nowrap; }
.favorites-tools button.active { color: #7b3fbf; font-weight: 600; }
.favorite-tag-bar { display: grid; gap: 6px; margin-bottom: 9px; }
.favorite-tags-toggle { display: flex; width: 100%; align-items: center; justify-content: flex-start; gap: 4px; border: 0; background: none; padding: 0; color: #86868b; font-size: 10.5px; text-align: left; }
.favorite-tags-toggle:hover { color: #7b3fbf; }
.favorite-tag-list { display: flex; flex-wrap: wrap; gap: 5px 9px; }
.favorite-tag-list button { border: 0; background: none; padding: 0; color: #86868b; font-size: 10.5px; text-decoration: underline; text-underline-offset: 3px; }
.favorite-tag-list button.active { color: #7b3fbf; }
.favorite-new-group { justify-self: start; border: 1px dashed #d2d2d7; border-radius: 6px; background: #fff; padding: 4px 8px; color: #7b3fbf; font-size: 10.5px; }
.favorite-new-group-form { display: flex; align-items: center; gap: 5px; }
.favorite-new-group-form input { min-width: 0; height: 28px; flex: 1; border: 1px solid #d2d2d7; background: #fff; padding: 0 7px; font-size: 11px; outline-color: #7b3fbf; }
.favorite-new-group-form button { border: 0; background: #f7f2fc; padding: 5px 7px; color: #7b3fbf; font-size: 10px; }
.favorite-groups { display: grid; gap: 12px; }
.favorite-group { min-width: 0; }
.favorite-group-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid #f0f0f2; padding: 3px 1px 6px; color: #1d1d1f; }
.favorite-group-head strong { overflow: hidden; font-size: 11px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.favorite-group-head span { flex: none; color: #86868b; font-size: 9.5px; }
.favorite-group-head + .favorite-group-items { margin-top: 7px; }
.favorite-group-items { display: grid; gap: 7px; }
.favorite-item { display: flex; min-width: 0; align-items: center; gap: 6px; border: 1px solid #f0f0f2; background: #fff; padding: 7px; }
.favorite-item.is-combo { border-left: 2px solid #7b3fbf; }
.favorite-item.is-case { border-left: 2px solid #2e6e9e; }
.favorite-item.is-space { border-left: 2px solid #3e8e6e; }
.favorite-item.selected { border-color: #7b3fbf; background: #f7f2fc; }
.favorite-item.dragging { opacity: .45; }
.favorite-check { display: grid; width: 17px; height: 17px; flex: none; place-items: center; border: 1px solid #d2d2d7; border-radius: 3px; background: #fff; padding: 0; color: transparent; font-size: 10px; }
.favorite-check[aria-pressed='true'] { border-color: #7b3fbf; background: #7b3fbf; color: #fff; }
.favorite-entry-main { display: flex; min-width: 0; flex: 1; align-items: center; gap: 8px; border: 0; background: none; padding: 0; color: inherit; text-align: left; }
.favorite-thumb { position: relative; display: block; width: 48px; height: 42px; flex: none; background: #f5f5f7; }
.favorite-kind-badge { position: absolute; left: 3px; top: 3px; display: grid; width: 16px; height: 16px; place-items: center; border-radius: 4px; background: #7b3fbf; color: #fff; font-size: 9px; }
.favorite-count { position: absolute; right: 3px; bottom: 3px; border-radius: 6px; background: rgb(29 29 31 / 72%); padding: 1px 4px; color: #fff; font-size: 8px; }
.favorite-body { display: block; min-width: 0; flex: 1; }
.favorite-name, .favorite-meta { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.favorite-name { font-size: 11px; font-weight: 600; }
.favorite-meta { margin-top: 3px; color: #86868b; font-size: 9.5px; }
.favorite-tags { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 4px; }
.favorite-tag-chip { border-radius: 8px; background: #f7f2fc; padding: 1px 5px; color: #7b3fbf; font-size: 9px; }
.favorite-type-tag { flex: none; border: 1px solid #e8e8ed; border-radius: 4px; padding: 1px 4px; color: #86868b; font-size: 9px; }
.favorite-type-tag.t-combo { border-color: #7b3fbf; color: #7b3fbf; }
.favorite-adjust { flex: none; border: 0; background: none; padding: 3px 0; color: #6e6e73; font-size: 10px; }
.favorite-adjust:hover { color: #7b3fbf; }
.favorite-entry-tag-edit { flex: none; border: 0; background: none; padding: 3px 0; color: #7b3fbf; font-size: 10px; white-space: nowrap; }
.favorite-entry-tag-edit:hover { text-decoration: underline; }
.favorite-batch-bar { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; border-top: 1px solid #f0f0f2; background: #fff; padding: 8px 0 2px; color: #6e6e73; font-size: 10.5px; }
.favorite-batch-bar span { margin-right: auto; }
.favorite-batch-bar button { border: 0; background: none; padding: 2px 0; color: #7b3fbf; font-size: 10.5px; }
.favorite-batch-bar .danger { color: #b3402f; }
.favorite-batch-bar button:disabled { color: #c9cdd4; }
.favorites-empty { color: #86868b; font-size: 11px; line-height: 1.7; }
.favorite-load-error, .favorite-action-error { margin-bottom: 8px; background: #fdecea; padding: 7px; color: #9c3627; font-size: 10.5px; line-height: 1.5; }
.favorite-load-error button { border: 0; background: none; padding: 0; text-decoration: underline; }
.favorite-dialog { width: min(410px, calc(100% - 32px)); max-height: calc(100dvh - 32px); margin: auto; overflow-y: auto; border: 1px solid #e8e8ed; border-radius: 14px; background: #fff; padding: 0; color: #1d1d1f; }
.favorite-dialog::backdrop { background: rgb(20 21 26 / 45%); }
.favorite-dialog form { padding: 22px; }
.favorite-dialog h2 { font-size: 16px; font-weight: 600; }
.favorite-dialog p { margin-top: 10px; color: #6e6e73; font-size: 12px; line-height: 1.6; }
.favorite-dialog select { width: 100%; margin-top: 16px; border: 1px solid #d2d2d7; background: #fff; padding: 9px; font-size: 12px; }
.favorite-dialog form > div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.favorite-dialog form > div button { border: 1px solid #d2d2d7; background: #fff; padding: 7px 13px; font-size: 12px; }
.favorite-dialog form > div button[type='submit'] { border-color: #7b3fbf; background: #7b3fbf; color: #fff; }
.favorite-dialog form > div button.danger { border-color: #b3402f; background: #b3402f; }
.favorite-dialog input { width: 100%; margin-top: 16px; border: 1px solid #d2d2d7; background: #fff; padding: 9px; font-size: 12px; }
.favorite-dialog label { display: block; margin-top: 16px; color: #6e6e73; font-size: 12px; }
.favorite-tag-item { display: inline-flex; align-items: center; gap: 2px; }
.favorite-tag-list .favorite-tag-tool { opacity: .35; text-decoration: none; }
.favorite-tag-item:hover .favorite-tag-tool, .favorite-tag-tool:focus-visible { opacity: 1; }
.favorite-tag-list .favorite-tag-tool.danger { color: #b3402f; }
.favorite-tag-list .favorite-add-tag { color: #7b3fbf; font-size: 15px; text-decoration: none; }

/* 收藏中心：顶栏下独立三栏工作区，与右栏共用同一真实分组和收藏状态。 */
.favorites-center-panel { display: flex; height: 100%; min-height: 560px; flex-direction: column; overflow: hidden; background: #fff; color: #1d1d1f; }
.fc-head { display: flex; flex: none; align-items: center; justify-content: space-between; border-bottom: 1px solid #f0f0f2; padding: 16px 24px; }
.fc-head h1 { font-size: 16px; font-weight: 600; }
.fc-close { border: 0; background: none; padding: 0 4px; color: #6e6e73; font-size: 22px; line-height: 1; }
.fc-body { display: grid; min-height: 0; flex: 1; grid-template-columns: 220px minmax(0, 1fr) 270px; }
.fc-side { display: flex; min-height: 0; flex-direction: column; gap: 12px; overflow-y: auto; border-right: 1px solid #f0f0f2; background: #fff; padding: 16px 14px; }
.fc-tabs { display: grid; gap: 6px; }
.fc-tabs button { border: 1px solid #e8e8ed; border-radius: 8px; background: #fff; padding: 10px 12px; color: #6e6e73; font-size: 13px; text-align: left; }
.fc-tabs button.active { border-color: #7b3fbf; background: #7b3fbf; color: #fff; }
.fc-groups { display: grid; gap: 4px; }
.fc-filter-section { display: grid; gap: 5px; }
.fc-filter-label { color: #86868b; font-size: 10.5px; }
.fc-tag-toggle { display: flex; width: 100%; align-items: center; justify-content: space-between; border: 0; background: none; padding: 0 2px; text-align: left; }
.fc-tag-toggle:hover { color: #7b3fbf; }
.fc-tag-chevron { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.4; }
.fc-tag-chevron.collapsed { transform: rotate(-90deg); }
.fc-group-item { display: flex; min-width: 0; align-items: center; gap: 6px; border: 0; border-radius: 8px; background: none; padding: 9px 10px; color: #1d1d1f; font-size: 13px; text-align: left; }
.fc-group-item.active { background: #f7f2fc; color: #7b3fbf; }
.fc-group-item .fc-group-name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fc-gcount { margin-left: auto; color: #86868b; font-size: 10.5px; }
.fc-new-group { border: 1px dashed #d2d2d7; border-radius: 8px; background: #fff; padding: 9px; color: #7b3fbf; font-size: 12px; }
.fc-new-group-form { display: grid; gap: 6px; }
.fc-new-group-form input { min-width: 0; border: 1px solid #d2d2d7; padding: 8px; font-size: 12px; }
.fc-new-group-form button { border: 0; background: #f7f2fc; padding: 6px; color: #7b3fbf; font-size: 11px; }
.fc-main { display: flex; min-width: 0; min-height: 0; flex-direction: column; background: #f5f5f7; }
.fc-toolbar { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 6px; border-bottom: 1px solid #f0f0f2; background: #fff; padding: 12px 20px; }
.fc-toolbar input { width: min(250px, 100%); min-width: 140px; margin-right: auto; border: 1px solid #e8e8ed; padding: 7px 9px; font-size: 12px; outline-color: #7b3fbf; }
.fc-tags > button, .fc-tag-item > button:first-child { border: 0; border-radius: 6px; background: none; padding: 5px 7px; color: #86868b; font-size: 11px; }
.fc-toolbar button.active, .fc-tags button.active { background: #f7f2fc; color: #7b3fbf; }
.fc-tags { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 4px; border-bottom: 1px solid #f0f0f2; background: #fff; padding: 8px 20px; }
.fc-tag-item { display: inline-flex; align-items: center; border-radius: 6px; background: #f7f2fc; }
.fc-tag-item .fc-tag-edit { border: 0; background: none; padding: 2px; color: #86868b; font-size: 10px; opacity: .45; }
.fc-tag-item:hover .fc-tag-edit, .fc-tag-edit:focus-visible { opacity: 1; }
.fc-tag-item .danger { color: #b3402f; }
.fc-add-tag { color: #7b3fbf !important; font-size: 17px !important; }
.fc-list { display: flex; min-height: 0; flex: 1; flex-direction: column; gap: 10px; overflow-y: auto; padding: 16px 20px; }
.fc-entry { display: flex; min-width: 0; align-items: center; gap: 12px; border: 1px solid #f0f0f2; border-radius: 10px; background: #fff; padding: 12px; cursor: pointer; }
.fc-entry.selected { border-color: #7b3fbf; box-shadow: 0 0 0 1px #7b3fbf; }
.fc-entry-thumb { width: 64px; height: 52px; }
.fc-entry-body { min-width: 0; flex: 1; }
.fc-entry-name { font-size: 13.5px; font-weight: 600; }
.fc-entry-meta { margin-top: 3px; color: #86868b; font-size: 11px; }
.fc-entry-ops { display: flex; flex: none; gap: 4px; }
.fc-entry-ops button { border: 0; border-radius: 6px; background: none; padding: 5px 8px; color: #6e6e73; font-size: 11.5px; }
.fc-entry-ops button:hover { background: #f5f5f7; color: #7b3fbf; }
.fc-entry-ops button.danger:hover { color: #b3402f; }
.fc-right { display: flex; min-height: 0; flex-direction: column; gap: 12px; overflow-y: auto; border-left: 1px solid #f0f0f2; background: #fff; padding: 16px; }
.fc-right-title { font-size: 13px; font-weight: 600; }
.fc-right-sub, .fc-detail-tags { color: #86868b; font-size: 11.5px; line-height: 1.7; }
.fc-detail-thumb { height: 150px; flex: none; overflow: hidden; border-radius: 8px; background: #f5f5f7; }
.fc-detail-name { font-size: 14px; font-weight: 600; }
.fc-detail-row { display: flex; justify-content: space-between; gap: 10px; border-bottom: 1px solid #f5f5f7; padding: 6px 0; color: #86868b; font-size: 12px; }
.fc-detail-row b { max-width: 65%; color: #1d1d1f; font-weight: 500; text-align: right; overflow-wrap: anywhere; }
.fc-detail-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.fc-detail-actions { display: grid; gap: 6px; }
.fc-detail-btn { display: block; border: 1px solid #e8e8ed; border-radius: 8px; background: #fff; padding: 8px 10px; color: #1d1d1f; font-size: 12.5px; text-align: center; }
.fc-detail-btn.primary { border-color: #7b3fbf; background: #7b3fbf; color: #fff; }
.fc-detail-btn.danger { color: #b3402f; }

.combo-gallery-dialog { width: min(780px, calc(100% - 32px)); max-height: min(760px, calc(100dvh - 40px)); margin: auto; overflow-y: auto; border: 1px solid #e8e8ed; border-radius: 14px; background: #fff; padding: 20px; color: #1d1d1f; }
.combo-gallery-dialog::backdrop { background: rgb(20 21 26 / 45%); }
.combo-gallery-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.combo-gallery-head h2 { font-size: 17px; font-weight: 600; }
.combo-gallery-head button { border: 0; background: none; color: #6e6e73; font-size: 22px; }
.combo-gallery-count { margin-top: 5px; color: #86868b; font-size: 12px; }
.combo-gallery-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 18px; }
.combo-gallery-grid article { display: flex; min-width: 0; flex-direction: column; gap: 5px; border: 1px solid #f0f0f2; padding: 10px; }
.combo-gallery-image { aspect-ratio: 1; background: #f5f5f7; }
.combo-gallery-grid strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.combo-gallery-grid span, .combo-gallery-grid a { color: #6e6e73; font-size: 10.5px; }
.combo-gallery-grid a { color: #7b3fbf; }
@media (max-width: 1024px) {
  .favorites-panel { height: auto; }
  .favorites-content { overflow: visible; }
  .favorites-tools, .favorite-batch-bar { position: static; }
  .favorites-center-panel { height: auto; min-height: calc(100dvh - 90px); overflow: visible; }
  .fc-body { display: flex; flex-direction: column; overflow: visible; }
  .fc-side { flex: none; overflow: visible; border-right: 0; border-bottom: 1px solid #f0f0f2; padding: 12px; }
  .fc-tabs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .fc-tabs button { text-align: center; }
  .fc-groups { display: flex; flex-wrap: wrap; }
  .fc-group-item { flex: 1 1 140px; }
  .fc-main { min-height: 440px; }
  .fc-list { flex: none; overflow: visible; }
  .fc-right { flex: none; overflow: visible; border-top: 1px solid #f0f0f2; border-left: 0; }
}
@media (max-width: 680px) {
  .favorite-item { padding: 9px; }
  .favorite-name { font-size: 12px; }
  .favorites-tools input { height: 34px; }
  .fc-head { padding: 12px 14px; }
  .fc-toolbar, .fc-tags, .fc-list { padding-right: 12px; padding-left: 12px; }
  .fc-entry { flex-wrap: wrap; }
  .fc-entry-body { flex: 1 1 calc(100% - 90px); }
  .fc-entry-ops { width: 100%; justify-content: flex-end; }
  .combo-gallery-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
