<script setup lang="ts">
import type { AdminLocalProductImportDetail, LocalProductCatalogItem, LocalProductImportRecord } from '~/types/local-products'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { localReferencePrice } from '~/utils/localReferencePrice'

const api = useOfficeApi()
const route = useRoute()
const { user } = useAuth()
const workspaces = ref<Awaited<ReturnType<typeof api.listAdminWorkspaces>>>([])
const workspaceLoading = ref(true)
const workspaceError = ref('')
const workspaceId = computed(() => {
  const requested = route.query.workspaceId
  return workspaces.value.find(workspace => workspace.workspaceId === requested)?.workspaceId
    ?? workspaces.value[0]?.workspaceId ?? ''
})
const view = computed(() => route.query.view === 'imports' ? 'imports' : 'products')
const importId = computed(() => view.value === 'imports' && typeof route.query.importId === 'string' ? route.query.importId : '')
const search = ref('')
const submittedSearch = ref('')
const products = ref<LocalProductCatalogItem[]>([])
const records = ref<LocalProductImportRecord[]>([])
const hasMore = ref(false)
const page = ref(1)
const loading = ref(false)
const error = ref('')
const importDetail = ref<AdminLocalProductImportDetail>()
const importLoading = ref(false)
const importError = ref('')
let listRequest = 0
let importRequest = 0

const formatter = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
const deliveryLabels: Record<string, string> = {
  NOT_SUBMITTED: '未提交 RSDP', PENDING: '待发送', SENDING: '发送中', FAILED: '发送失败', DELIVERED: 'RSDP 已接收',
}

function managementRoute(workspace: string, tab: string, id = '') {
  return { path: '/products/admin', query: { workspaceId: workspace, view: tab, importId: id || undefined } }
}

function productRoute(id: string) {
  const { query } = managementRoute(workspaceId.value, view.value, importId.value)
  return { path: `/products/admin/${encodeURIComponent(id)}`, query }
}

async function loadWorkspaces() {
  workspaceLoading.value = true
  workspaceError.value = ''
  try {
    if (user.value?.role !== 'ADMIN') throw new Error('只有系统管理员可以跨工作区查看商品')
    workspaces.value = await api.listAdminWorkspaces()
  } catch (cause) {
    workspaceError.value = cause instanceof Error ? cause.message : '工作区暂时无法读取'
  } finally {
    workspaceLoading.value = false
  }
}

async function loadPage(next = 1) {
  const request = ++listRequest
  const workspace = workspaceId.value
  if (!workspace) return
  loading.value = true
  error.value = ''
  try {
    const isImports = view.value === 'imports'
    const result = isImports
      ? await api.listAdminLocalProductImports(workspace, next, submittedSearch.value)
      : await api.listAdminLocalProducts(workspace, next, submittedSearch.value)
    if (request !== listRequest) return
    products.value = 'products' in result ? result.products : []
    records.value = 'records' in result ? result.records : []
    hasMore.value = result.hasMore
    page.value = next
  } catch (cause) {
    if (request === listRequest) error.value = cause instanceof Error ? cause.message : '列表暂时无法读取'
  } finally {
    if (request === listRequest) loading.value = false
  }
}

async function loadImport() {
  const request = ++importRequest
  importDetail.value = undefined
  importError.value = ''
  importLoading.value = false
  const workspace = workspaceId.value
  const id = importId.value
  if (!workspace || !id) return
  importLoading.value = true
  try {
    const result = await api.getAdminLocalProductImport(workspace, id)
    if (request === importRequest) importDetail.value = result
  } catch (cause) {
    if (request === importRequest) importError.value = cause instanceof Error ? cause.message : '批次商品暂时无法读取'
  } finally {
    if (request === importRequest) importLoading.value = false
  }
}

watch([workspaceId, view], () => {
  search.value = ''
  submittedSearch.value = ''
  page.value = 1
  products.value = []
  records.value = []
  hasMore.value = false
  void loadPage()
})
watch([workspaceId, importId], loadImport)
onMounted(loadWorkspaces)
onBeforeUnmount(() => { listRequest++; importRequest++ })
</script>

<template>
  <div class="mx-auto w-full max-w-[1280px] space-y-5 p-4 sm:p-6">
    <header class="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">商品管理</h1>
        <p class="mt-1 text-sm text-muted">按工作区查看 Office 本地商品和导入批次。</p>
      </div>
      <NuxtLink to="/products" class="border border-line px-3 py-2 text-sm font-semibold text-accent-ink hover:bg-accent-tint">查看公共商品库</NuxtLink>
    </header>

    <p v-if="workspaceLoading" role="status" class="text-sm text-muted">正在读取工作区…</p>
    <p v-else-if="workspaceError" role="alert" class="text-sm text-red-700">
      {{ workspaceError }} <button class="underline" type="button" @click="loadWorkspaces">重试</button>
    </p>
    <p v-else-if="!workspaceId" class="text-sm text-muted">暂无工作区。</p>
    <template v-else>
      <div class="flex flex-wrap items-end justify-between gap-3">
        <label class="grid gap-1 text-sm font-medium">
          工作区
          <select :value="workspaceId" class="min-w-44 border border-line bg-white px-3 py-2"
            @change="navigateTo(managementRoute(($event.target as HTMLSelectElement).value, view))">
            <option v-for="workspace in workspaces" :key="workspace.workspaceId" :value="workspace.workspaceId">{{ workspace.name }}</option>
          </select>
        </label>
        <nav aria-label="商品管理栏目" class="flex gap-2 text-sm">
          <NuxtLink v-for="tab in [{ id: 'products', label: '本地商品' }, { id: 'imports', label: '导入批次' }]"
            :key="tab.id" :to="managementRoute(workspaceId, tab.id)" :aria-current="view === tab.id ? 'page' : undefined"
            class="border px-3 py-2 font-semibold" :class="view === tab.id ? 'border-accent bg-accent-tint text-accent-ink' : 'border-line text-muted'">
            {{ tab.label }}
          </NuxtLink>
        </nav>
      </div>

      <section class="border border-line bg-white" :aria-label="view === 'products' ? '本地商品列表' : '导入批次列表'">
        <form role="search" class="flex flex-wrap gap-2 border-b border-line p-3" @submit.prevent="submittedSearch = search.trim(); loadPage()">
          <input v-model="search" maxlength="120" type="search" :aria-label="view === 'products' ? '搜索商品名称或型号' : '搜索导入文件名'"
            :placeholder="view === 'products' ? '商品名称或厂内型号' : 'Excel 文件名'" class="min-w-0 flex-1 border border-line px-3 py-2 text-sm">
          <button type="submit" class="bg-accent px-4 py-2 text-sm font-semibold text-white">搜索</button>
        </form>
        <p v-if="loading" role="status" class="p-4 text-sm text-muted">正在读取…</p>
        <p v-else-if="error" role="alert" class="p-4 text-sm text-red-700">
          {{ error }} <button type="button" class="underline" @click="loadPage(page)">重试</button>
        </p>
        <ul v-else-if="view === 'products' && products.length" class="divide-y divide-line">
          <li v-for="product in products" :key="product.id">
            <NuxtLink :to="productRoute(product.id)" class="flex items-center gap-3 p-3 hover:bg-accent-tint">
              <span class="grid size-14 shrink-0 place-items-center border border-line bg-white">
                <img v-if="product.primaryImageId" loading="lazy" alt="" class="size-14 object-contain"
                  :src="sameOriginAssetUrl(api.adminLocalProductImagePath(workspaceId, product.primaryImageId))">
                <AppIcon v-else name="cube" size="5" class="text-muted" />
              </span>
              <span class="min-w-0 flex-1">
                <strong class="block break-words text-sm">{{ product.name }}</strong>
                <span class="break-words text-xs text-muted">{{ product.factoryModel }} · {{ product.categoryCode }}</span>
              </span>
              <span v-if="product.minReferencePrice != null" class="text-sm tabular-nums text-muted">
                {{ localReferencePrice(product.minReferencePrice, product.multipleVariants) }}
              </span>
            </NuxtLink>
          </li>
        </ul>
        <ul v-else-if="view === 'imports' && records.length" class="divide-y divide-line">
          <li v-for="record in records" :key="record.id" class="flex flex-wrap items-center justify-between gap-2 p-3">
            <div class="min-w-0">
              <p class="break-words text-sm font-semibold">{{ record.fileName }}</p>
              <p class="text-xs text-muted">{{ record.actorName }} · {{ formatter.format(new Date(record.createdAt)) }} · 已入库 {{ record.productCount }} 件</p>
            </div>
            <NuxtLink :to="managementRoute(workspaceId, view, record.id === importId ? '' : record.id)"
              class="border border-line px-3 py-1.5 text-sm font-semibold text-accent-ink hover:bg-accent-tint">
              {{ record.id === importId ? '收起批次' : '查看批次' }}
            </NuxtLink>
          </li>
        </ul>
        <p v-else class="p-4 text-sm text-muted">{{ submittedSearch ? '没有匹配的结果。' : view === 'products' ? '当前工作区暂无本地商品。' : '当前工作区暂无导入批次。' }}</p>
        <div v-if="!error && (page > 1 || hasMore)" class="flex items-center justify-end gap-3 border-t border-line p-3 text-sm">
          <button type="button" :disabled="loading || page <= 1" class="border border-line px-3 py-1.5 disabled:opacity-40" @click="loadPage(page - 1)">上一页</button>
          <span>第 {{ page }} 页</span>
          <button type="button" :disabled="loading || !hasMore" class="border border-line px-3 py-1.5 disabled:opacity-40" @click="loadPage(page + 1)">下一页</button>
        </div>
      </section>

      <section v-if="importId" class="space-y-3 border border-line bg-white p-4" aria-label="导入批次详情">
        <p v-if="importLoading" role="status" class="text-sm text-muted">正在读取批次详情…</p>
        <p v-else-if="importError" role="alert" class="text-sm text-red-700">
          {{ importError }} <button type="button" class="underline" @click="loadImport">重试</button>
        </p>
        <template v-else-if="importDetail">
          <h2 class="break-words text-base font-semibold">{{ importDetail.record.fileName }}</h2>
          <div class="space-y-1 text-sm">
            <h3 class="font-medium">RSDP 投递</h3>
            <p v-for="(delivery, index) in importDetail.deliveries" :key="delivery.batchId" class="break-words text-muted">
              批次 {{ index + 1 }} · {{ deliveryLabels[delivery.state] || '状态未知' }}<span v-if="delivery.reviewId"> · 审核单 {{ delivery.reviewId }}</span>
            </p>
          </div>
          <ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <li v-for="product in importDetail.products" :key="`${product.id}:${product.revision}`">
              <NuxtLink :to="productRoute(product.id)" class="block break-words border border-line px-3 py-2 text-sm font-medium text-accent-ink hover:bg-accent-tint">{{ product.name }}</NuxtLink>
            </li>
          </ul>
        </template>
      </section>
    </template>
  </div>
</template>
