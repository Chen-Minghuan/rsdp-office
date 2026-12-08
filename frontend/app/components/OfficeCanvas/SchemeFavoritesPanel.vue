<script setup lang="ts">
import type { ImportedProduct } from '~/types/imported-products'
import type { FavoriteFolder } from '~/types/favorites'
import type { SchemeFurnitureTarget } from '~/types/productScheme'

const section = defineModel<'project' | 'personal'>('section', { required: true })
const props = withDefaults(defineProps<{
  target: SchemeFurnitureTarget | null
  canApplySingle: boolean
  applying: boolean
  applyingId?: string | null
}>(), { target: null, canApplySingle: false, applying: false, applyingId: null })
const emit = defineEmits<{
  apply: [product: ImportedProduct, variantId?: string]
}>()
const api = useOfficeApi()
const workspace = useWorkspaceStore()
const folders = ref<FavoriteFolder[]>([])
const selectedFolderId = ref('')
const allFavoriteCount = ref(0)
const items = ref<ImportedProduct[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const selectedProjectId = ref(workspace.currentProjectId)
const search = ref('')
const folderMenuOpen = ref(false)
const folderPicker = ref<HTMLElement | null>(null)
const folderTrigger = ref<HTMLButtonElement | null>(null)
const favoriteDialog = ref<{ open: (product: ImportedProduct, section?: 'project' | 'personal', projectId?: string) => void } | null>(null)
const removingProduct = ref<ImportedProduct | null>(null)
const removing = ref(false)
const removeError = ref<string | null>(null)
const removeDialog = ref<HTMLDialogElement | null>(null)
let itemsRequest = 0
let folderRequest = 0
let countRequest = 0

const selectedFolder = computed(() => folders.value.find(folder => folder.folderId === selectedFolderId.value) || null)
const selectedFolderName = computed(() => selectedFolderId.value ? selectedFolder.value?.name || '收藏夹' : '全部收藏')
const selectedFolderCount = computed(() => selectedFolderId.value ? selectedFolder.value?.itemCount || 0 : allFavoriteCount.value)
const selectedProject = computed(() => workspace.projects.find(project => project.projectId === selectedProjectId.value) || null)
const filteredItems = computed(() => {
  const query = search.value.trim().toLowerCase()
  if (!query) return items.value
  return items.value.filter(product => [product.productName, product.rspuCode, product.externalCode]
    .some(value => value?.toLowerCase().includes(query)))
})
const listTitle = computed(() => section.value === 'personal'
  ? selectedFolder.value?.name || '全部收藏'
  : '收藏商品')
const emptyText = computed(() => section.value === 'project'
  ? '该项目还没有收藏的商品'
  : selectedFolderId.value ? '该收藏夹还没有商品' : '还没有收藏的商品')
const centerRoute = computed(() => ({ path: '/favorites', query: section.value === 'project' ? { tab: 'project' } : {} }))
const targetHint = computed(() => {
  if (!props.target) return '可直接点击商品的应用按钮，再选择匹配家具；也可先选择家具。'
  const count = props.target.waitingIds.length
  if (props.target.ids.length > 1) return count
    ? `当前为同款家具组，默认补 ${count} 件待选家具，已选商品不覆盖`
    : '当前家具组均已选品，单件应用会先确认替换范围'
  return count ? '该家具待选品，可直接应用收藏商品' : '该家具已有商品，单件应用时会先确认替换'
})

  async function loadFolders() {  const request = ++folderRequest
  try {
    const result = await api.loadFavoriteFolders()
    if (request === folderRequest) folders.value = result
  } catch {
    if (request === folderRequest) folders.value = []
  }
}

async function loadAllFavoriteCount() {
  const request = ++countRequest
  try {
    const result = await api.loadFavoriteProductIds()
    if (request === countRequest) allFavoriteCount.value = result.length
  } catch {
    if (request === countRequest) allFavoriteCount.value = 0
  }
}

async function loadItems() {
  const request = ++itemsRequest
  loading.value = true
  error.value = null
  try {
    const result = section.value === 'personal'
      ? await api.loadFavoriteItems(selectedFolderId.value || undefined)
      : selectedProjectId.value ? await api.loadProjectFavoriteItems(selectedProjectId.value) : []
    if (request === itemsRequest) items.value = result
  } catch (failure) {
    if (request === itemsRequest) error.value = failure instanceof Error ? failure.message : '收藏商品加载失败'
  } finally {
    if (request === itemsRequest) loading.value = false
  }
}

function selectFolder(folderId: string) {
  selectedFolderId.value = folderId
  folderMenuOpen.value = false
}

function closeFolderMenuOnOutside(event: PointerEvent) {
  if (!folderPicker.value?.contains(event.target as Node)) folderMenuOpen.value = false
}

function closeFolderMenuOnEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !folderMenuOpen.value) return
  folderMenuOpen.value = false
  folderTrigger.value?.focus()
}

function openFavorite(product: ImportedProduct) {
  favoriteDialog.value?.open(product, section.value, section.value === 'project' ? selectedProjectId.value : undefined)
}

function handlePersonalSaved() {
  void loadFolders()
  void loadAllFavoriteCount()
  void loadItems()
}

function handleProjectSaved(payload: { projectId: string }) {
  if (payload.projectId === selectedProjectId.value) void loadItems()
}

function askRemove(product: ImportedProduct) {
  removeError.value = null
  removingProduct.value = product
  nextTick(() => removeDialog.value?.showModal())
}

function cancelRemove() {
  if (removing.value) return
  removeDialog.value?.close()
  removingProduct.value = null
}

async function confirmRemove() {
  const product = removingProduct.value
  if (!product || removing.value) return
  removing.value = true
  removeError.value = null
  try {
    if (section.value === 'project') {
      await api.saveProjectFavorite(selectedProjectId.value, product.rspuId, false)
      removeDialog.value?.close()
      removingProduct.value = null
      await loadItems()
    } else {
      const folderId = selectedFolderId.value
      let remaining: string[] = []
      if (folderId) {
        remaining = (await api.loadFavoriteFolders(product.rspuId))
          .filter(folder => folder.selected && folder.folderId !== folderId)
          .map(folder => folder.folderId)
      }
      await api.saveProductFavoriteFolders(product.rspuId, remaining)
      removeDialog.value?.close()
      removingProduct.value = null
      handlePersonalSaved()
    }
  } catch (failure) {
    removeError.value = failure instanceof Error ? failure.message : '取消收藏失败'
  } finally {
    removing.value = false
  }
}

watch(() => workspace.currentProjectId, projectId => {
  if (projectId) selectedProjectId.value = projectId
})
watch([section, selectedFolderId, selectedProjectId], () => {
  folderMenuOpen.value = false
  search.value = ''
  void loadItems()
}, { immediate: true })
onMounted(() => {
  document.addEventListener('pointerdown', closeFolderMenuOnOutside)
  document.addEventListener('keydown', closeFolderMenuOnEscape)
  void loadFolders()
  void loadAllFavoriteCount()
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeFolderMenuOnOutside)
  document.removeEventListener('keydown', closeFolderMenuOnEscape)
})
</script>

<template>
  <section class="scheme-favorites" data-testid="scheme-favorites-panel" aria-label="收藏选品">
    <div class="scheme-favorite-tabs" role="tablist" aria-label="收藏类型">
      <button id="scheme-project-favorite-tab" type="button" role="tab" aria-controls="scheme-project-favorite-panel" :aria-selected="section === 'project'" @click="section = 'project'">项目收藏夹</button>
      <button id="scheme-personal-favorite-tab" type="button" role="tab" aria-controls="scheme-personal-favorite-panel" :aria-selected="section === 'personal'" @click="section = 'personal'">个人收藏夹</button>
    </div>

    <div class="scheme-favorite-heading" :id="section === 'project' ? 'scheme-project-favorite-panel' : undefined" :role="section === 'project' ? 'tabpanel' : undefined" :aria-labelledby="section === 'project' ? 'scheme-project-favorite-tab' : undefined">
      <h3>
        <span>{{ section === 'project' ? '项目收藏夹' : '个人收藏夹' }}</span>
        <template v-if="section === 'project'">
          <span class="scheme-project-separator">·</span>
          <span class="scheme-header-project" data-testid="scheme-current-project" :title="selectedProject?.projectName || workspace.currentProject?.name">{{ selectedProject?.projectName || workspace.currentProject?.name }}</span>
        </template>
      </h3>
      <NuxtLink :to="centerRoute">打开收藏中心</NuxtLink>
    </div>

    <div v-if="section === 'personal'" id="scheme-personal-favorite-panel" role="tabpanel" aria-labelledby="scheme-personal-favorite-tab" class="scheme-favorite-filters">
      <div ref="folderPicker" class="scheme-folder-picker">
        <button ref="folderTrigger" type="button" class="scheme-folder-trigger" data-testid="scheme-folder-trigger" aria-label="选择收藏夹" aria-controls="scheme-folder-options" :aria-expanded="folderMenuOpen" @click="folderMenuOpen = !folderMenuOpen">
          <AppIcon name="folder" size="4" />
          <span>{{ selectedFolderName }}</span>
          <small>{{ selectedFolderCount }}</small>
          <AppIcon name="chevronDown" size="3.5" class="scheme-folder-chevron" :class="{ 'is-open': folderMenuOpen }" />
        </button>
        <div v-if="folderMenuOpen" id="scheme-folder-options" class="scheme-folder-menu" data-testid="scheme-folder-menu" role="group" aria-label="收藏夹">
          <button type="button" class="scheme-folder-option" :aria-pressed="selectedFolderId === ''" @click="selectFolder('')">
            <span>全部收藏</span><small>{{ allFavoriteCount }}</small><AppIcon v-if="selectedFolderId === ''" name="check" size="3.5" class="scheme-folder-check" />
          </button>
          <button v-for="folder in folders" :key="folder.folderId" type="button" class="scheme-folder-option" :aria-pressed="selectedFolderId === folder.folderId" @click="selectFolder(folder.folderId)">
            <span>{{ folder.name }}</span><small>{{ folder.itemCount }}</small><AppIcon v-if="selectedFolderId === folder.folderId" name="check" size="3.5" class="scheme-folder-check" />
          </button>
        </div>
      </div>
    </div>

    <div class="scheme-current-furniture" data-testid="scheme-current-furniture">
      <div>当前家具：<strong>{{ target ? `${target.label} × ${target.ids.length}` : '未选择' }}</strong></div>
      <p>{{ targetHint }}</p>
                </div>

    <div class="scheme-favorite-list-heading">
      <strong>{{ listTitle }} · {{ items.length }} 件</strong>
      <input v-model="search" type="search" aria-label="搜索收藏的商品" placeholder="搜索收藏的商品">
    </div>
    <FavoritesProductGrid :items="filteredItems" :loading="loading" :error="error" :total="items.length" :searching="!!search.trim()" :empty-text="emptyText"
      show-apply inline-detail :apply-disabled="!canApplySingle" :applying="applying" :applying-id="applyingId"
      @apply="(product, variantId) => emit('apply', product, variantId)" @open="openFavorite" @remove="askRemove" @retry="loadItems" />

    <FavoriteFolderDialog ref="favoriteDialog" @saved="handlePersonalSaved" @project-saved="handleProjectSaved" />
    <dialog ref="removeDialog" class="scheme-remove-dialog" aria-label="取消收藏" @cancel="event => { if (removing) event.preventDefault() }" @close="removingProduct = null">
      <div class="scheme-remove-content">
        <h3>取消收藏</h3>
        <p v-if="section === 'project'">确定将「{{ removingProduct?.productName || '商品' }}」从项目「{{ selectedProject?.projectName }}」取消收藏吗？</p>
        <p v-else-if="selectedFolderId">确定将「{{ removingProduct?.productName || '商品' }}」从「{{ selectedFolder?.name }}」取消收藏吗？</p>
        <p v-else>确定取消收藏「{{ removingProduct?.productName || '商品' }}」吗？将从你的所有个人收藏夹中移除。</p>
        <p v-if="removeError" role="alert" class="scheme-remove-error">{{ removeError }}</p>
        <div class="scheme-remove-actions">
          <button type="button" :disabled="removing" @click="cancelRemove">取消</button>
          <button type="button" :disabled="removing" @click="confirmRemove">{{ removing ? '处理中…' : '确认取消收藏' }}</button>
        </div>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.scheme-favorites {
  display: flex;
  min-height: 0;
  height: 100%;
  flex-direction: column;
  gap: .55rem;
  overflow-y: auto;
  padding: .6rem;
  background: white;
}
.scheme-favorite-tabs {
  display: grid;
  flex: none;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .3rem;
}
.scheme-favorite-tabs button,
.scheme-favorite-filters select,
.scheme-favorite-list-heading input {
  min-width: 0;
  border: 1px solid var(--color-accent-line);
  background: white;
  color: var(--color-accent-ink);
  padding: .45rem .5rem;
  font-size: .75rem;
}
.scheme-favorite-tabs button[aria-selected=true] {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: white;
}
.scheme-favorite-heading,
.scheme-favorite-list-heading {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
}
.scheme-favorite-heading h3 {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: .3rem;
  font-size: .85rem;
  font-weight: 700;
}
.scheme-favorite-heading h3 > span:first-child {
  flex: none;
}
.scheme-favorite-heading a {
  flex: none;
  color: var(--color-accent-ink);
  font-size: .68rem;
}
.scheme-project-separator {
  color: var(--color-muted);
  font-size: .7rem;
}
.scheme-header-project {
  min-width: 0;
  overflow: hidden;
  color: var(--color-muted);
  font-size: .75rem;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.scheme-favorite-filters {
  display: grid;
  flex: none;
  gap: .4rem;
}
.scheme-favorite-filters select {
  width: 100%;
}
.scheme-folder-picker {
  position: relative;
}
.scheme-folder-trigger {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 38px;
  padding: 0 .65rem;
  border: 1px solid var(--color-accent-line);
  border-radius: 6px;
  background: #fbf9fc;
  color: var(--color-accent-ink);
  font-size: .7rem;
  font-weight: 600;
}
.scheme-folder-trigger > span {
  min-width: 0;
  margin-left: .5rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.scheme-folder-trigger small {
  flex: none;
  margin-left: auto;
  padding: .15rem .45rem;
  border-radius: 999px;
  background: var(--color-accent-tint);
  color: var(--color-accent);
  font-size: .62rem;
}
.scheme-folder-chevron {
  flex: none;
  margin-left: .45rem;
  transition: transform .15s ease;
}
.scheme-folder-chevron.is-open {
  transform: rotate(180deg);
}
.scheme-folder-menu {
  position: absolute;
  z-index: 10;
  top: calc(100% + 4px);
  right: 0;
  left: 0;
  max-height: 240px;
  overflow-y: auto;
  padding: 5px;
  border: 1px solid var(--color-accent-line);
  border-radius: 7px;
  background: white;
  box-shadow: 0 10px 26px rgb(54 32 64 / 16%);
}
.scheme-folder-option {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 31px;
  padding: .35rem .5rem;
  border: 0;
  border-radius: 4px;
  background: white;
  color: var(--color-accent-ink);
  font-size: .68rem;
  text-align: left;
}
.scheme-folder-option:hover {
  background: #f7f2f9;
}
.scheme-folder-option[aria-pressed=true] {
  background: var(--color-accent-tint);
  color: var(--color-accent);
  font-weight: 700;
}
.scheme-folder-option small {
  margin-left: auto;
  color: var(--color-muted);
  font-size: .62rem;
}
.scheme-folder-check {
  flex: none;
  margin-left: .4rem;
}
.scheme-favorite-list-heading strong {
  flex: none;
  font-size: .75rem;
}
.scheme-favorite-list-heading input {
  width: 150px;
  padding: .35rem .45rem;
  font-size: .68rem;
}
.scheme-favorites :deep(ul[aria-label="收藏商品列表"]) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .5rem;
}
.scheme-favorites :deep(ul[aria-label="收藏商品列表"] > li .p-4) {
  padding: .55rem;
}
.scheme-favorites :deep(ul[aria-label="收藏商品列表"] > li .text-lg) {
  margin-top: .5rem;
  font-size: .95rem;
}
.scheme-favorites :deep(ul[aria-label="收藏商品列表"] > li .text-sm) {
  min-height: 2rem;
  font-size: .7rem;
}
.scheme-favorites :deep(ul[aria-label="收藏商品列表"] > li) {
  min-width: 0;
}
.scheme-current-furniture {
  flex: none;
  padding: .6rem;
  border: 1px solid var(--color-accent-line);
  background: var(--color-accent-tint);
  color: var(--color-accent-ink);
  font-size: .7rem;
}
.scheme-current-furniture p {
  margin: .3rem 0 .5rem;
  color: var(--color-muted);
  font-size: .62rem;
  line-height: 1.5;
}
.scheme-current-furniture button {
  width: 100%;
  padding: .45rem .5rem;
  font-size: .7rem;
  font-weight: 600;
}
        .scheme-remove-dialog {
  margin: auto;
  width: min(420px, calc(100% - 32px));
  border: 1px solid var(--color-line);
  background: white;
  padding: 0;
}
.scheme-remove-dialog::backdrop {
  background: rgb(0 0 0 / 30%);
}
.scheme-remove-content {
  display: grid;
  gap: 1rem;
  padding: 1.25rem;
  font-size: .8rem;
}
.scheme-remove-content h3 {
  font-size: 1rem;
  font-weight: 700;
}
.scheme-remove-error {
  color: #992d39;
}
.scheme-remove-actions {
  display: flex;
  justify-content: flex-end;
  gap: .5rem;
  border-top: 1px solid var(--color-line);
  padding-top: .8rem;
}
.scheme-remove-actions button {
  border: 1px solid var(--color-line);
  background: white;
  padding: .45rem .8rem;
}
.scheme-remove-actions button:last-child {
  border-color: #b3402f;
  background: #b3402f;
  color: white;
}
.scheme-remove-actions button:disabled {
  opacity: .5;
}
</style>
