<script setup lang="ts">
import type { ImportedProduct } from '~/types/imported-products'
import { PRODUCT_BUNDLE_LIMIT, PRODUCT_BUNDLE_LIMIT_MESSAGE, type ProductBundle } from '~/types/productScheme'
import { createUuid } from '~/utils/uuid'

export interface ProductActionRef {
  rspuId: string
  variantId?: string
  productName: string
  primaryImageUrl?: string | null
}

const props = defineProps<{
  productRef: ProductActionRef
}>()

const api = useOfficeApi()
const workspace = useWorkspaceStore()
const { isDataEntry, sessionGeneration } = useAuth()

const projectGroupPicker = ref<{ open: (source: HTMLElement) => Promise<void>, close: (restoreFocus?: boolean) => void } | null>(null)
const personalGroupPicker = ref<{ open: (source: HTMLElement) => Promise<void>, close: (restoreFocus?: boolean) => void } | null>(null)
const favoriteDialog = ref<{ open: (product: ImportedProduct, section?: 'personal' | 'project', projectId?: string) => Promise<void> } | null>(null)

const personalFavorited = ref(false)
const personalStatus = ref<'loading' | 'ready' | 'error'>('loading')
const projectFavorited = ref(false)
const personalSaving = ref(false)
const projectSaving = ref(false)
const statusMessage = ref('')
const errorMessage = ref('')

// Combo popover state
const comboOpen = ref(false)
const comboAnchor = ref<HTMLElement | null>(null)
const comboPanel = ref<HTMLElement | null>(null)
const comboPosition = ref({ left: 8, top: 8 })
const bundles = ref<ProductBundle[]>([])
const bundlesLoading = ref(false)
const bundlesLoaded = ref(false)
const bundlesError = ref('')
const comboSaving = ref(false)
const showCreateForm = ref(false)
const newComboName = ref('')

let favRequest = 0
let projFavRequest = 0
let bundleRequest = 0

const asImportedProduct = computed<ImportedProduct>(() => ({
  rspuId: props.productRef.rspuId,
  productName: props.productRef.productName,
  primaryImageUrl: props.productRef.primaryImageUrl || '',
} as ImportedProduct))

const comboStyle = computed(() => ({
  left: `${comboPosition.value.left}px`,
  top: `${comboPosition.value.top}px`,
}))
const bundleLimitReached = computed(() => bundles.value.length >= PRODUCT_BUNDLE_LIMIT)
const canCreateBundle = computed(() => bundlesLoaded.value && !bundlesLoading.value && !bundleLimitReached.value)

function clearMessages() {
  statusMessage.value = ''
  errorMessage.value = ''
}

async function loadFavoriteStatus() {
  const id = props.productRef.rspuId
  if (!id) return
  const generation = sessionGeneration.value
  const req = ++favRequest
  personalStatus.value = 'loading'
  try {
    const ids = await api.loadFavoriteProductIds()
    if (req === favRequest && generation === sessionGeneration.value) {
      personalFavorited.value = ids.includes(id)
      personalStatus.value = 'ready'
    }
  } catch {
    if (req === favRequest && generation === sessionGeneration.value) personalStatus.value = 'error'
  }
}

async function loadProjectFavoriteStatus() {
  const id = props.productRef.rspuId
  const projectId = workspace.currentProjectId
  if (isDataEntry.value || !id || !projectId) {
    projectFavorited.value = false
    return
  }
  const generation = sessionGeneration.value
  const req = ++projFavRequest
  try {
    const ids = await api.loadProjectFavoriteProductIds(projectId)
    if (req === projFavRequest && generation === sessionGeneration.value) {
      projectFavorited.value = ids.includes(id)
    }
  } catch { /* Keep previous state on transient failure. */ }
}

function onClickProjectFavorite(event: MouseEvent) {
  clearMessages()
  if (projectFavorited.value) {
    void favoriteDialog.value?.open(asImportedProduct.value, 'project')
    return
  }
  const el = event.currentTarget as HTMLElement | null
  if (el) void projectGroupPicker.value?.open(el)
}

function onClickPersonalFavorite(event: MouseEvent) {
  clearMessages()
  if (personalStatus.value === 'error') {
    void loadFavoriteStatus()
    return
  }
  if (personalStatus.value !== 'ready') return
  if (personalFavorited.value) {
    void favoriteDialog.value?.open(asImportedProduct.value, 'personal')
    return
  }
  const el = event.currentTarget as HTMLElement | null
  if (el) void personalGroupPicker.value?.open(el)
}

async function saveToProject(projectId: string) {
  if (projectSaving.value) return
  const generation = sessionGeneration.value
  projectSaving.value = true
  clearMessages()
  try {
    await api.saveProjectFavorite(projectId, props.productRef.rspuId, true)
    if (generation !== sessionGeneration.value) return
    if (projectId === workspace.currentProjectId) projectFavorited.value = true
    projectGroupPicker.value?.close()
    statusMessage.value = '已加入项目收藏'
  } catch (cause) {
    if (generation === sessionGeneration.value) {
      errorMessage.value = cause instanceof Error ? cause.message : '加入项目收藏失败'
    }
  } finally {
    if (generation === sessionGeneration.value) projectSaving.value = false
  }
}

async function saveToPersonalGroup(folderId: string) {
  if (personalSaving.value) return
  const generation = sessionGeneration.value
  personalSaving.value = true
  clearMessages()
  try {
    await api.appendProductFavoriteFolder(props.productRef.rspuId, folderId)
    if (generation !== sessionGeneration.value) return
    personalFavorited.value = true
    personalGroupPicker.value?.close()
    statusMessage.value = '已加入个人收藏'
  } catch (cause) {
    if (generation === sessionGeneration.value) {
      errorMessage.value = cause instanceof Error ? cause.message : '加入个人收藏失败'
    }
  } finally {
    if (generation === sessionGeneration.value) personalSaving.value = false
  }
}

function onFavoriteSaved(payload: { rspuId: string, folderIds: string[] }) {
  if (payload.rspuId !== props.productRef.rspuId) return
  personalFavorited.value = payload.folderIds.length > 0
  statusMessage.value = personalFavorited.value ? '已更新个人收藏' : '已取消个人收藏'
}

function onProjectFavoriteSaved(payload: { rspuId: string, projectId: string, selected: boolean }) {
  if (payload.rspuId !== props.productRef.rspuId) return
  if (payload.projectId === workspace.currentProjectId) projectFavorited.value = payload.selected
  statusMessage.value = payload.selected ? '已更新项目收藏' : '已取消项目收藏'
}

function positionComboPopover(source: HTMLElement) {
  const rect = source.getBoundingClientRect()
  const width = 264
  const height = Math.min(340, comboPanel.value?.offsetHeight || 280)
  comboPosition.value = {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - height - 8)),
  }
}

async function loadBundles() {
  const req = ++bundleRequest
  const generation = sessionGeneration.value
  bundlesLoading.value = true
  bundlesLoaded.value = false
  bundlesError.value = ''
  try {
    const rows = await api.loadProductBundles()
    if (req === bundleRequest && generation === sessionGeneration.value) {
      bundles.value = rows
      bundlesLoaded.value = true
    }
  } catch (cause) {
    if (req === bundleRequest && generation === sessionGeneration.value) {
      bundlesError.value = cause instanceof Error ? cause.message : '组合加载失败'
    }
  } finally {
    if (req === bundleRequest) bundlesLoading.value = false
  }
}

async function toggleComboMenu(event: MouseEvent) {
  clearMessages()
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  if (comboOpen.value) {
    comboOpen.value = false
    return
  }
  comboAnchor.value = el
  showCreateForm.value = false
  newComboName.value = `${props.productRef.productName}组合`
  positionComboPopover(el)
  comboOpen.value = true
  await loadBundles()
  await nextTick()
  positionComboPopover(el)
}

async function addToExistingBundle(bundle: ProductBundle) {
  if (comboSaving.value) return
  if (bundle.items.length >= 5) {
    bundlesError.value = '该组合已达到 5 件上限'
    return
  }
  const variantId = props.productRef.variantId || ''
  if (bundle.items.some(item => item.rspuId === props.productRef.rspuId && (item.variantId || '') === variantId)) {
    bundlesError.value = '该商品已在组合中'
    return
  }
  const generation = sessionGeneration.value
  comboSaving.value = true
  bundlesError.value = ''
  try {
    const updated = await api.saveProductBundle(bundle.bundleId, {
      name: bundle.name,
      revision: bundle.revision,
      items: [
        ...bundle.items.map(({ rspuId, variantId: vId, quantity }) => ({ rspuId, variantId: vId, quantity })),
        { rspuId: props.productRef.rspuId, variantId, quantity: 1 },
      ],
    })
    if (generation !== sessionGeneration.value) return
    bundles.value = bundles.value.map(item => item.bundleId === updated.bundleId ? updated : item)
    comboOpen.value = false
    statusMessage.value = `已加入组合「${updated.name}」`
  } catch (cause) {
    if (generation === sessionGeneration.value) {
      bundlesError.value = cause instanceof Error ? cause.message : '加入组合失败'
    }
  } finally {
    if (generation === sessionGeneration.value) comboSaving.value = false
  }
}

async function createBundleWithProduct() {
  const name = newComboName.value.trim()
  if (!name || comboSaving.value || !canCreateBundle.value) return
  const generation = sessionGeneration.value
  comboSaving.value = true
  bundlesError.value = ''
  try {
    const created = await api.saveProductBundle(createUuid(), {
      name,
      revision: 0,
      items: [{ rspuId: props.productRef.rspuId, variantId: props.productRef.variantId || '', quantity: 1 }],
    })
    if (generation !== sessionGeneration.value) return
    bundles.value = [created, ...bundles.value]
    comboOpen.value = false
    showCreateForm.value = false
    statusMessage.value = `已创建组合「${created.name}」`
  } catch (cause) {
    if (generation === sessionGeneration.value) {
      bundlesError.value = cause instanceof Error ? cause.message : '创建组合失败'
    }
  } finally {
    if (generation === sessionGeneration.value) comboSaving.value = false
  }
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!comboOpen.value) return
  const target = event.target
  if (!(target instanceof Node) || comboPanel.value?.contains(target) || comboAnchor.value?.contains(target)) return
  comboOpen.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (!comboOpen.value || event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  comboOpen.value = false
  comboAnchor.value?.focus()
}

function onViewportChange() {
  if (comboOpen.value && comboAnchor.value?.isConnected) positionComboPopover(comboAnchor.value)
  else comboOpen.value = false
}

watch(() => props.productRef.rspuId, () => {
  void loadFavoriteStatus()
  void loadProjectFavoriteStatus()
}, { immediate: true })
watch(() => workspace.currentProjectId, () => { void loadProjectFavoriteStatus() })
watch(sessionGeneration, () => {
  comboOpen.value = false
  bundleRequest++
  bundles.value = []
  bundlesLoaded.value = false
  comboSaving.value = false
  projectSaving.value = false
  personalSaving.value = false
  personalFavorited.value = false
  projectFavorited.value = false
  personalGroupPicker.value?.close(false)
  projectGroupPicker.value?.close(false)
  clearMessages()
  void loadFavoriteStatus()
  void loadProjectFavoriteStatus()
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})
onBeforeUnmount(() => {
  favRequest++
  projFavRequest++
  bundleRequest++
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<template>
  <div class="mt-4">
    <div class="flex flex-wrap items-center gap-2">
      <button
        v-if="!isDataEntry"
        type="button"
        class="inline-flex min-h-8 items-center gap-1.5 border px-3 py-1 text-xs font-medium transition"
        :class="projectFavorited ? 'border-accent bg-accent-tint text-accent-ink' : 'border-accent-line bg-white text-accent-ink hover:bg-accent-tint'"
        :aria-pressed="projectFavorited"
        data-testid="detail-project-favorite-btn"
        @click="onClickProjectFavorite"
      >
        <AppIcon name="folder" size="3.5" aria-hidden="true" />
        <span>{{ projectFavorited ? '已项目收藏' : '项目收藏' }}</span>
        <AppIcon name="chevronDown" size="3" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="inline-flex min-h-8 items-center gap-1.5 border px-3 py-1 text-xs font-medium transition"
        :class="personalFavorited ? 'border-accent bg-accent-tint text-accent-ink' : 'border-accent-line bg-white text-accent-ink hover:bg-accent-tint'"
        :aria-pressed="personalFavorited"
        :aria-busy="personalStatus === 'loading'"
        :disabled="personalStatus === 'loading' || personalSaving"
        data-testid="detail-personal-favorite-btn"
        @click="onClickPersonalFavorite"
      >
        <AppIcon :name="personalFavorited ? 'heartSolid' : 'heart'" size="3.5" aria-hidden="true" />
        <span>{{ personalStatus === 'loading' ? '读取收藏中…' : personalStatus === 'error' ? '重试读取收藏' : personalFavorited ? '已个人收藏' : '个人收藏' }}</span>
        <AppIcon name="chevronDown" size="3" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="inline-flex min-h-8 items-center gap-1.5 border border-line bg-white px-3 py-1 text-xs font-medium text-ink transition hover:border-accent-line hover:text-accent-ink"
        :aria-expanded="comboOpen"
        data-testid="detail-create-combo-btn"
        @click="toggleComboMenu"
      >
        <AppIcon name="merge" size="3.5" aria-hidden="true" />
        <span>创建组合</span>
        <AppIcon name="chevronDown" size="3" aria-hidden="true" />
      </button>
    </div>

    <p v-if="statusMessage" role="status" class="mt-2 text-[11px] text-accent-ink">{{ statusMessage }}</p>
    <p v-if="errorMessage" role="alert" class="mt-2 text-[11px] text-red-700">{{ errorMessage }}</p>

    <PersonalFavoriteGroupPicker ref="projectGroupPicker" mode="project" :busy="projectSaving" @select="saveToProject" />
    <PersonalFavoriteGroupPicker ref="personalGroupPicker" mode="personal" :busy="personalSaving" @select="saveToPersonalGroup" />
    <FavoriteFolderDialog ref="favoriteDialog" @saved="onFavoriteSaved" @project-saved="onProjectFavoriteSaved" />

    <Teleport to="body">
      <section
        v-if="comboOpen"
        ref="comboPanel"
        :style="comboStyle"
        class="fixed z-[1200] w-[264px] border border-line bg-white p-3 shadow-lg"
        role="dialog"
        aria-label="加入或创建组合"
        data-testid="detail-combo-popover"
      >
        <h3 class="text-xs font-bold text-ink">加入或创建组合</h3>
        <p v-if="bundlesLoading" role="status" class="mt-2 text-xs text-muted">正在读取组合…</p>
        <p v-if="bundlesError" role="alert" class="mt-2 text-[11px] text-red-700">{{ bundlesError }}</p>
        <button v-if="!bundlesLoading && !bundlesLoaded" type="button" class="mt-2 text-xs underline" @click="loadBundles">重试读取组合</button>

        <div v-if="bundlesLoaded" class="mt-2 max-h-48 space-y-1 overflow-y-auto">
          <button
            v-for="bundle in bundles"
            :key="bundle.bundleId"
            type="button"
            class="flex w-full items-center justify-between gap-2 border border-line/70 px-2.5 py-1.5 text-left text-xs transition hover:border-accent-line hover:bg-accent-tint/50 disabled:opacity-50"
            :disabled="comboSaving || bundle.items.length >= 5"
            @click="addToExistingBundle(bundle)"
          >
            <span class="min-w-0 truncate font-medium text-ink">{{ bundle.name }}</span>
            <span class="shrink-0 text-[11px] text-muted tabular-nums">{{ bundle.items.length }}/5</span>
          </button>
          <p v-if="!bundles.length" class="py-1 text-[11px] text-muted">暂无自选组合，可直接新建。</p>
        </div>

        <div class="mt-2.5 border-t border-line pt-2.5">
          <form v-if="showCreateForm" class="space-y-2" @submit.prevent="createBundleWithProduct">
            <input
              v-model="newComboName"
              type="text"
              maxlength="40"
              placeholder="输入组合名称"
              aria-label="组合名称"
              required
              class="w-full border border-line px-2.5 py-1.5 text-xs text-ink"
            >
            <div class="flex justify-end gap-1.5">
              <button type="button" class="border border-line px-2.5 py-1 text-[11px] text-muted" :disabled="comboSaving" @click="showCreateForm = false">取消</button>
              <button type="submit" class="bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-ink disabled:opacity-50" :disabled="comboSaving || !canCreateBundle || !newComboName.trim()">
                {{ comboSaving ? '保存中…' : '创建并加入' }}
              </button>
            </div>
          </form>
          <button
            v-else
            type="button"
            class="w-full border border-accent-line bg-white px-2.5 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-tint disabled:opacity-50"
            data-testid="detail-new-combo-trigger"
            :disabled="!canCreateBundle || comboSaving"
            @click="showCreateForm = true"
          >
            ＋ 创建新的组合
          </button>
          <p v-if="bundleLimitReached" class="mt-1.5 text-xs text-muted">{{ PRODUCT_BUNDLE_LIMIT_MESSAGE }}</p>
        </div>
      </section>
    </Teleport>
  </div>
</template>
