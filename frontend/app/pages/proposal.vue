<script setup lang="ts">
import { authEnabled, useAuth } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { money } from '~/utils/helpers'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { localProductId } from '~/utils/catalogProductReference'
import { PRODUCTS } from '~/utils/sample'
import type { CartItem, CustomerComment, CustomerCommentProductBlock, FurnitureObject, Product, ProjectQuotationLatest, ProjectQuotationRecord, ZoneObject } from '~/types/office'
import type { RenderPreview } from '~/types/renderPreview'
import type { ProposalConfirmation, RoomSchemeSlots, RoomSchemeState, SchemeSlot, SchemeSlotFurniture } from '~/types/productScheme'
import { proposalFurnitureSelectionRoute } from '~/utils/proposalFurnitureGate'
import { buildProposalCsvTable, formatDemoProposalCsv } from '~/utils/proposalCsv'
import type { ProposalCsvTable } from '~/utils/proposalCsv'
import {
  normalizeProposalSelection,
  rememberProposalGroupSelection,
  rememberProposalSpaceSelection,
  resolveProposalEntrySelection,
  type ProposalSelectionByFloor,
  type ProposalSpaceSearchEntry,
} from '~/utils/proposalGroupNavigation'
import { productSchemeRoute } from '~/utils/projectBenchRoutes'
import { zoneLayoutProblem } from '~/utils/spatial/review'
import { customerCommentMentionNumber, hasCustomerComment, normalizeCustomerComment } from '~/utils/proposalCustomerComment'
import { proposalSpaceCategory } from '~/utils/proposalSpaceCategory'
import { buildProposalZoneGrouping, orderProposalZoneGroupsByContent, PROPOSAL_UNZONED_GROUP_ID, PROPOSAL_UNZONED_GROUP_NAME } from '~/utils/proposalZoneGrouping'
import { isSchemeSlot, schemeSlotFurniture, schemeStateSlots } from '~/utils/schemeSlots'


type ProposalModule = {
  key: string
  label: string
  product: Product | null
  catalogVerified?: boolean
  qty: number
  furniture: FurnitureObject | null
  cartItems: CartItem[]
}

type ProposalSpace = {
  zoneId: string
  name: string
  category: string
  status: '已确认' | '待确认'
  note: string
  customerComment: CustomerComment
  zone: ZoneObject | null
  modules: ProposalModule[]
  layoutObjects: FurnitureObject[]
  total: number
  preview: boolean
}

type ProposalGroup = {
  id: string
  floorLabel: string
  name: string
  spaces: ProposalSpace[]
}

type Detail =
  | { kind: 'requirement'; space: ProposalSpace }
  | { kind: 'layout'; space: ProposalSpace }
  | { kind: 'products'; space: ProposalSpace }
  | { kind: 'render'; space: ProposalSpace }
  | { kind: 'module'; space: ProposalSpace; module: ProposalModule }
  | { kind: 'comment'; space: ProposalSpace }

type PrecheckIssue = {
  key: string
  kindLabel: string
  zoneName: string
  description: string
  route: { path: string; query: Record<string, string | undefined> }
}

const store = useOfficeStore()
const workspace = useWorkspaceStore()
const { user, storageScope } = useAuth()
const route = useRoute()
const router = useRouter()
const detailSelection = ref<Detail | null>(null)
const quantityInput = ref<number | string>('')
const quantitySaving = ref(false)
const quantityError = ref('')
const commentDraft = ref<CustomerComment>({ version: 1, blocks: [] })
const commentEditor = ref<{ readValue: () => CustomerComment, focusMention: (mentionId: string) => void } | null>(null)
const commentDetailVersion = ref(0)
const savingCommentDetail = ref<number | null>(null)
const commentSaving = computed(() => savingCommentDetail.value !== null)
const currentCommentSaving = computed(() => savingCommentDetail.value === commentDetailVersion.value)
const commentError = ref('')
const referenceProductSelection = ref<{ space: ProposalSpace, module: ProposalModule, mentionId: string } | null>(null)
// 效果图详情页签：3D 交互、AI 效果图与 2D 布局。
const renderTab = ref<'model' | 'ai' | 'layout'>('ai')
const demoConfirmed = ref(false)
const savedConfirmation = ref<ProposalConfirmation | null>(null)
// 最近确认报价的楼层商品小计是历史快照，不代表当前方案的最终报价。
const latestQuotation = ref<ProjectQuotationRecord | null>(null)
// 最近一条报价记录（任意状态）：楼层小计隐藏时仍可展示报价版本与时间。
const latestQuotationAny = ref<ProjectQuotationLatest | null>(null)
const checkingCatalog = ref(false)
const catalogApi = useOfficeApi()
const notice = ref('')
const noticeAction = ref<{ label: string; route: { path: string; query: Record<string, string> } } | null>(null)
const roomDetailIdPrefix = useId()
const confirmedSpaceIds = ref<Record<string, boolean>>({})
const renderReads = createRoomReads<RenderPreview[]>()
const renderJobs = renderReads.values
const renderPreviewErrors = renderReads.errors
// 每个空间（zone）的 Plan A/B/C 方案状态，切换语义与 canvas 产品方案视图一致。
const schemeReads = createRoomReads<RoomSchemeState>()
const schemeStates = schemeReads.values
const schemeStateErrors = schemeReads.errors
const schemeBusyId = ref<string | null>(null)
// 已创建多种方案的空间需要各方案的家具摘要，用于待确认方案横幅对比。
const slotReads = createRoomReads<RoomSchemeSlots>()
const schemeSlots = slotReads.values
const schemeSlotErrors = slotReads.errors

const previewMode = computed(() => route.query.preview === '1')
const currentProjectStructure = computed(() => {
  const projectId = workspace.currentProjectId
  const structure = workspace.spaceStructure
  if (!projectId || workspace.spaceStructureProjectId !== projectId || !structure) return null
  return Array.isArray(structure.floors) && (!structure.projectId || structure.projectId === projectId) ? structure : null
})
const groupStructureReady = computed(() => previewMode.value || (!!currentProjectStructure.value && !workspace.spaceStructureLoading))
const groupConfirmationReady = computed(() => groupStructureReady.value && (previewMode.value
  || (!workspace.switching && store.initialized && store.workspaceId === workspace.currentFloorId)))
const currentStructureFloor = computed(() => {
  const structure = currentProjectStructure.value
  if (!structure?.floors.length) return null
  return structure.floors.find(floor => floor.floorId && floor.floorId === workspace.currentFloorId)
    || structure.floors.find(floor => floor.floorName === workspace.currentFloorName)
    || null
})
watch([() => workspace.currentProjectId, previewMode], ([projectId, preview]) => {
  if (!preview && projectId) void workspace.loadSpaceStructure(projectId)
}, { immediate: true })

function retryGroupStructure() {
  const projectId = workspace.currentProjectId
  if (projectId && !previewMode.value && !workspace.spaceStructureLoading) void workspace.loadSpaceStructure(projectId, true)
}

useProjectPriceStream(previewMode)
const selectionIssues = computed(() => previewMode.value ? [] : store.proposalFurnitureCartMismatches)
// 方案确认前置条件：空间复核确认（服务端签发）与排版确认（逐家具 layoutConfirmed）。
// 排版只统计有家具的空间，无家具空间不算阻塞（对齐后端确认语义）。
const pendingReviewZones = computed(() => previewMode.value ? [] : store.pendingReviewZones)
const layoutPendingZones = computed(() => {
  if (previewMode.value) return []
  return store.zones.filter((zone) => {
    const items = store.furnitureForZone(zone.id)
    return items.length > 0 && !items.every((item) => item.layoutConfirmed)
  })
})
const confirmed = computed(() => previewMode.value ? demoConfirmed.value
  : !!savedConfirmation.value?.current && savedConfirmation.value.canvasRevision === store.canvasRevision)
const cartSignature = computed(() => JSON.stringify(store.cart.map(item => [item.id, item.zoneId, item.productId, item.qty])))
let confirmationRead = 0
watch([previewMode, () => store.initialized, () => store.workspaceId, () => store.canvasRevision, () => store.schemeToken, cartSignature], async ([preview, ready, floorId]) => {
  const read = ++confirmationRead
  savedConfirmation.value = null
  demoConfirmed.value = false
  if (preview || !ready || !floorId || !store.apiReady) return
  try {
    const result = await catalogApi.loadProposalConfirmation(floorId)
    if (read === confirmationRead) savedConfirmation.value = result
  } catch { /* Confirmation remains unknown and can be requested again. */ }
}, { immediate: true })
// 加载项目最新已确认报价与最近一条报价记录；无记录或读取失败时不展示历史金额。
let quotationRead = 0
watch([previewMode, () => store.initialized, () => store.workspaceId, () => workspace.currentProjectId], async ([preview, ready, floorId, projectId]) => {
  const read = ++quotationRead
  latestQuotation.value = null
  latestQuotationAny.value = null
  if (preview || !ready || !floorId || !projectId || !store.apiReady) return
  // 任意状态最近记录接口失败不影响已确认报价的加载
  const [confirmed, anyRecord] = await Promise.allSettled([
    catalogApi.latestProjectQuotation(projectId),
    catalogApi.latestProjectQuotationRecord(projectId),
  ])
  if (read !== quotationRead) return
  latestQuotation.value = confirmed.status === 'fulfilled' ? confirmed.value : null
  latestQuotationAny.value = anyRecord.status === 'fulfilled' ? anyRecord.value : null
}, { immediate: true })
const projectPermissions = computed(() => projectPermissionsFor(workspace.currentProject, user.value?.userId))
const canEdit = computed(() => !workspace.currentProject?.auditView
  && (previewMode.value || !authEnabled || user.value?.role === 'DEALER' || projectPermissions.value.includes('EDIT')))
const canExport = computed(() => !workspace.currentProject?.auditView
  && (!authEnabled || user.value?.role === 'DEALER' || projectPermissions.value.includes('EXPORT_PROJECT')))
const overviewRoute = computed(() => ({ path: '/canvas', query: { floorId: workspace.currentFloorId } }))
const products = computed(() => previewMode.value ? (store.products.length ? store.products : PRODUCTS) : store.products)
const productsById = computed(() => new Map(products.value.map(product => [product.id, product])))
const cartVariants = computed(() => new Set(store.cart.map(item => item.productId)))
const missingSharedSelections = computed(() => {
  const snapshots = new Map<string, Product>()
  for (const object of store.objects) {
    if (object.kind !== 'furniture' || !object.productId || productsById.value.has(object.productId)
      || !cartVariants.value.has(object.productId)) continue
    const snapshot = object.productSelection?.product
    if (snapshot?.id === object.productId && snapshot.rspuId && !localProductId(snapshot.rspuId)) {
      snapshots.set(snapshot.id, snapshot)
    }
  }
  return snapshots
})
const missingSharedSignature = computed(() => JSON.stringify([...missingSharedSelections.value].map(([id, product]) => [id, product.rspuId])))
const verifiedSelections = shallowRef(new Map<string, Product>())
watch([previewMode, () => store.workspaceId, () => store.initialized, () => store.catalogStatus, missingSharedSignature],
  async ([preview, floor, ready, status], _, onCleanup) => {
    let current = true
    onCleanup(() => { current = false })
    verifiedSelections.value = new Map()
    if (preview || !floor || !ready || status !== 'ready') return

    const byRspu = new Map<string, Product[]>()
    for (const snapshot of missingSharedSelections.value.values()) {
      const rspuId = snapshot.rspuId!
      const group = byRspu.get(rspuId) || []
      group.push(snapshot)
      byRspu.set(rspuId, group)
    }
    // 只补查清单引用的款式，同一款式的多个规格合并到一次请求。
    const entries = [...byRspu.entries()]
    const batchSize = 6
    for (let offset = 0; current && offset < entries.length; offset += batchSize) {
      const results = await Promise.allSettled(entries.slice(offset, offset + batchSize).map(async ([rspuId, snapshots]) => {
        const detail = await catalogApi.getProduct(rspuId)
        if (!detail || detail.rspuId !== rspuId || detail.status !== 'active') return []
        return snapshots.flatMap(snapshot => {
          const variant = detail.variants.find(row => row.variantId === snapshot.id && row.status === 'active')
          if (!variant) return []
          // 项目核价暂不可用时只补名称与图片。商品库售价不能替代项目价或厂家价。
          const managed = authEnabled && (user.value?.workspaceType === 'DEALER' || user.value?.factorySales)
          const price = managed || snapshot.projectPriced ? 0 : variant.retailPrice ?? detail.retailPrice ?? 0
          return [{ ...snapshot, name: detail.productName || snapshot.name, desc: detail.description || '',
            variant: variant.displayName || snapshot.variant, price: price > 0 ? price : 0,
            imageUrl: detail.primaryImageUrl || snapshot.imageUrl }]
        })
      }))
      if (!current) return
      const verified = new Map(verifiedSelections.value)
      for (const result of results) {
        if (result.status === 'fulfilled') result.value.forEach(product => verified.set(product.id, product))
      }
      verifiedSelections.value = verified
    }
  }, { immediate: true })
const assetBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8082'

function assetUrl(url: string | undefined) {
  if (!url) return ''
  if (/^https?:/i.test(url)) return sameOriginAssetUrl(url)
  if (/^(?:data:|blob:)/i.test(url)) return url
  return url.startsWith('/') ? `${assetBaseUrl}${url}` : url
}

function productImageUrl(product: Product | null) {
  return assetUrl(product?.imageUrl)
}

function findProduct(id: string) {
  return productsById.value.get(id) || null
}

function moduleTotal(module: ProposalModule) {
  return (module.product?.price || 0) * module.qty
}

function referenceAmount(total: number, hasProducts: boolean) {
  if (hasProducts && !previewMode.value && total <= 0) {
    if (store.catalogStatus === 'error') return '暂不可用'
    return store.catalogStatus === 'ready' ? '待核价' : '加载中…'
  }
  return money(total)
}

function moduleProductDescription(module: ProposalModule) {
  if (previewMode.value || module.catalogVerified) return module.product?.desc || ''
  if (module.product) return '选型时保存的商品资料，当前目录待核验。'
  return module.cartItems.length ? '已选规格的商品资料暂不可用。' : '当前模块尚未绑定商品。'
}

// 与报价页 amount(grandTotal) 一致的金额格式
function amount(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—'
  return `¥${Number(n).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// 与报价页 quotes.vue 一致的两位小数取整
function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function dimensionText(product: Product | null) {
  if (!product) return '待补充'
  const width = product.widthMm ?? (product.widthCm ? product.widthCm * 10 : null)
  const depth = product.depthMm ?? (product.depthCm ? product.depthCm * 10 : null)
  return width && depth ? `${width} × ${depth} mm` : '待补充'
}

function areaText(zone: ZoneObject | null, preview = false) {
  if (preview) return '36 m²'
  if (!zone) return '待补充'
  if (zone.reviewUnit !== 'mm') return '待校准'
  if (zone.polygon && zone.polygon.length >= 3) {
    const area = Math.abs(zone.polygon.reduce((sum, [x, y], index, points) => {
      const [nextX, nextY] = points[(index + 1) % points.length]
      return sum + x * nextY - nextX * y
    }, 0)) / 2 / 1_000_000
    if (Number.isFinite(area) && area > 0) return `${area.toFixed(1)} m²`
  }
  const width = zone.actualWidthMm || zone.w
  const depth = zone.actualDepthMm || zone.h
  return `${((width * depth) / 1_000_000).toFixed(1)} m²`
}

function statusFor(zone: ZoneObject | null, preview = false): ProposalSpace['status'] {
  return preview || zone?.confirmed ? '已确认' : '待确认'
}

function floorLabel() {
  return previewMode.value ? '1楼' : workspace.currentFloorName
}

function categoryFor(zone: ZoneObject | null, name: string) {
  return proposalSpaceCategory(zone, name)
}

function createModule(key: string, label: string, product: Product | null, qty: number, furniture: FurnitureObject | null = null, cartItem: CartItem | null = null): ProposalModule {
  return { key, label, product, qty, furniture, cartItems: cartItem ? [cartItem] : [] }
}

function buildPreviewSpaces(): ProposalSpace[] {
  const chair = findProduct('SAMPLE-OF-02')
  return [
    { zoneId: 'preview-president', name: '总裁办公室', category: '办公空间', status: '已确认', note: '靠窗位置，保留访客洽谈区；整体采用浅木色与暖白色。', customerComment: { version: 1, blocks: [] }, zone: null, preview: true, modules: [createModule('preview-president-desk', '经理办公桌', findProduct('SAMPLE-OF-06'), 1), createModule('preview-president-chair', '人体工学办公椅', chair, 1), createModule('preview-president-cabinet', '移动文件柜', findProduct('SAMPLE-OF-07'), 1)], layoutObjects: [], total: 5520 },
    { zoneId: 'preview-open', name: '开放办公区', category: '办公空间', status: '已确认', note: '保留连续中央通道，靠窗布置工位，入口侧预留打印和收纳位置。', customerComment: { version: 1, blocks: [] }, zone: null, preview: true, modules: [createModule('preview-open-desk', '四人工位组合', findProduct('SAMPLE-OF-01'), 4), createModule('preview-open-chair', '人体工学办公椅', chair, 16), createModule('preview-open-cabinet', '移动文件柜', findProduct('SAMPLE-OF-07'), 4)], layoutObjects: [], total: 28880 },
    { zoneId: 'preview-meeting-1', name: '会议室1', category: '会议空间', status: '已确认', note: '中型会议室，满足日常会议和视频会议，保留墙面显示屏位置。', customerComment: { version: 1, blocks: [] }, zone: null, preview: true, modules: [createModule('preview-meeting-1-table', '会议桌', findProduct('SAMPLE-OF-03'), 1), createModule('preview-meeting-1-chair', '会议椅', findProduct('SAMPLE-OF-04'), 8)], layoutObjects: [], total: 14440 },
    { zoneId: 'preview-meeting-2', name: '会议室2', category: '会议空间', status: '待确认', note: '小型讨论空间，建议使用灵活移动桌椅，方便临时拆分。', customerComment: { version: 1, blocks: [] }, zone: null, preview: true, modules: [createModule('preview-meeting-2-table', '会议桌', findProduct('SAMPLE-OF-03'), 1), createModule('preview-meeting-2-chair', '会议椅', findProduct('SAMPLE-OF-04'), 6)], layoutObjects: [], total: 12900 },
    { zoneId: 'preview-reception', name: '前台接待区', category: '公共空间', status: '待确认', note: '入口区域需要体现品牌形象，并保留访客等候和导视位置。', customerComment: { version: 1, blocks: [] }, zone: null, preview: true, modules: [createModule('preview-reception-sofa', '商务接待沙发', findProduct('SAMPLE-OF-05'), 1), createModule('preview-reception-table', '茶几', findProduct('SAMPLE-OF-08'), 1)], layoutObjects: [], total: 6000 },
  ].map(space => confirmedSpaceIds.value[space.zoneId] ? { ...space, status: '已确认' as const } : space)
}

const spaces = computed<ProposalSpace[]>(() => {
  if (previewMode.value) return buildPreviewSpaces()
  const map = new Map<string, ProposalSpace>()
  for (const zone of store.zones) {
    map.set(zone.id, { zoneId: zone.id, name: zone.name, category: categoryFor(zone, zone.name), status: confirmedSpaceIds.value[zone.id] ? '已确认' : statusFor(zone), note: zone.note || '暂无补充说明，点击查看空间需求。', customerComment: normalizeCustomerComment(zone.customerComment), zone, modules: [], layoutObjects: store.furnitureForZone(zone.id), total: 0, preview: false })
  }
  for (const item of store.cart) {
    const key = item.zoneId || `cart-${item.zoneName || '未分区'}`
    const group = map.get(key) || { zoneId: key, name: item.zoneName || '未分区商品', category: '办公空间', status: '待确认' as const, note: '这些商品还没有绑定到已识别空间。', customerComment: { version: 1, blocks: [] }, zone: null, modules: [], layoutObjects: [], total: 0, preview: false }
    const furniture = group.layoutObjects.find(entry => entry.productId === item.productId
      && entry.productSelection?.product?.id === item.productId) || null
    const snapshot = furniture?.productSelection?.product
    const current = findProduct(item.productId) || verifiedSelections.value.get(item.productId)
    const product = current || (snapshot ? { ...snapshot, price: 0 } : null)
    const existing = group.modules.find(module => module.key === item.productId)
    if (existing) {
      existing.qty += item.qty
      existing.cartItems.push(item)
      group.total += (product?.price || 0) * item.qty
    } else {
      const module = createModule(item.productId, product?.name || item.productId, product, item.qty, furniture, item)
      module.catalogVerified = Boolean(current)
      group.modules.push(module)
      group.total += moduleTotal(module)
    }
    map.set(key, group)
  }
  return Array.from(map.values()).filter(space => space.modules.length || space.zone)
})

const selectedDetail = computed<Detail | null>(() => {
  const detail = detailSelection.value
  if (!detail) return null
  const space = spaces.value.find(item => item.zoneId === detail.space.zoneId)
  if (!space) return null
  if (detail.kind !== 'module') return { ...detail, space }
  const module = space.modules.find(item => item.key === detail.module.key)
  return module ? { ...detail, space, module } : null
})

const selectedReferenceProduct = computed(() => {
  const selection = referenceProductSelection.value
  if (!selection) return null
  const space = spaces.value.find(item => item.zoneId === selection.space.zoneId)
  const module = space?.modules.find(item => item.key === selection.module.key)
  return space && module ? { space, module, mentionId: selection.mentionId } : null
})

const commentProducts = computed(() => {
  if (selectedDetail.value?.kind !== 'comment') return []
  return selectedDetail.value.space.modules.map(module => ({
    productId: module.key, productName: module.label, variant: module.product?.variant || '', qty: module.qty,
    imageUrl: productImageUrl(module.product),
  }))
})

function latestRender(space: ProposalSpace) {
  const jobs = renderJobs.value[space.zoneId] || []
  return jobs.find(job => job.status === 'SUCCEEDED' && job.imageUrl) || jobs[0] || null
}

function renderStatus(job: RenderPreview | null) {
  if (!job) return '尚未生成'
  if (job.status === 'SUCCEEDED') return '已生成'
  if (job.status === 'FAILED') return '生成失败'
  return '生成中'
}

function renderJobsFor(space: ProposalSpace) {
  return (renderJobs.value[space.zoneId] || []).slice(0, 3)
}

function rotateTransform(item: { rotation: number; x: number; y: number; w: number; h: number }) {
  return `rotate(${item.rotation} ${item.x + item.w / 2} ${item.y + item.h / 2})`
}

function createRoomReads<T>() {
  return {
    values: shallowRef<Record<string, T>>({}),
    errors: shallowRef<Record<string, string>>({}),
    requests: new Map<string, symbol>(),
  }
}

const proposalRooms = computed(() => spaces.value.filter(space => space.zone !== null))
const roomIds = computed(() => proposalRooms.value.map(space => space.zoneId))

async function loadRoomRecords<T>(reads: ReturnType<typeof createRoomReads<T>>, ids: string[],
  read: (floorId: string, zoneId: string) => Promise<T>, failure: string, refreshId?: string) {
  const floorId = store.workspaceId
  if (previewMode.value || workspace.switching || !store.initialized || !store.apiReady || !floorId
    || workspace.currentFloorId !== floorId) return
  const requestedIds = refreshId === undefined
    ? ids.filter(id => !Object.hasOwn(reads.values.value, id) && !Object.hasOwn(reads.errors.value, id) && !reads.requests.has(id))
    : ids.filter(id => id === refreshId)
  await Promise.all(requestedIds.map(async (id) => {
    // 单个房间完成后立即更新。更换楼层或重新读取该房间后，旧响应失效。
    const request = Symbol()
    reads.requests.set(id, request)
    if (refreshId !== undefined) {
      const values = { ...reads.values.value }
      const errors = { ...reads.errors.value }
      delete values[id]
      delete errors[id]
      reads.values.value = values
      reads.errors.value = errors
    }
    const current = () => reads.requests.get(id) === request && workspace.currentFloorId === floorId
    try {
      const value = await read(floorId, id)
      if (current()) reads.values.value = { ...reads.values.value, [id]: value }
    } catch (e) {
      if (current()) reads.errors.value = { ...reads.errors.value, [id]: e instanceof Error && e.message ? e.message : failure }
    } finally {
      if (reads.requests.get(id) === request) reads.requests.delete(id)
    }
  }))
}

function loadRenderPreviews(zoneId?: string) {
  return loadRoomRecords(renderReads, roomIds.value, async (floorId, id) => {
    const jobs = await useRenderPreviewApi(floorId).list(id)
    const rank = (job: RenderPreview) => job.purpose === 'CONFIRMED_SCHEME' && !job.decoration && !job.stale ? 0 : job.stale ? 2 : 1
    return (jobs || []).slice().sort((left, right) => rank(left) - rank(right))
  }, '效果图记录读取失败', zoneId)
}

function retryRenderPreviews(zoneId: string) {
  void loadRenderPreviews(zoneId)
}

function loadSchemeStates(zoneId?: string) {
  return loadRoomRecords(schemeReads, roomIds.value, async (floorId, id) => {
    const state = await catalogApi.loadRoomScheme(floorId, id)
    if (!state || !isSchemeSlot(state.activeSlot) || typeof state.alternativeSaved !== 'boolean'
      || (state.confirmedSlot != null && !isSchemeSlot(state.confirmedSlot))
      || (state.slots != null && (!Array.isArray(state.slots) || state.slots.some(slot => !isSchemeSlot(slot))))) {
      throw new Error('方案状态读取失败')
    }
    return state
  }, '方案状态读取失败', zoneId)
}

function retrySchemeState(zoneId: string) {
  void loadSchemeStates(zoneId)
}

// 已创建多种方案的空间才需要对比各方案的家具；确认/取消不改变家具内容，切换方案后需重新加载。
function isSchemeSlots(value: unknown): value is RoomSchemeSlots {
  if (!value || typeof value !== 'object') return false
  const slots = value as Partial<RoomSchemeSlots>
  if (!isSchemeSlot(slots.activeSlot) || !Array.isArray(slots.active) || !Array.isArray(slots.inactive)) return false
  if (slots.bySlot == null) return true
  if (typeof slots.bySlot !== 'object') return false
  return Object.entries(slots.bySlot).every(([slot, items]) => isSchemeSlot(slot) && Array.isArray(items))
}

function loadSchemeSlots(zoneId?: string) {
  const ids = roomIds.value.filter(id => schemeStates.value[id]?.alternativeSaved)
  return loadRoomRecords(slotReads, ids, async (floorId, id) => {
    const slots = await catalogApi.loadRoomSchemeSlots(floorId, id)
    if (!isSchemeSlots(slots)) throw new Error('方案家具读取失败')
    return slots
  }, '方案家具读取失败', zoneId)
}

function retrySchemeSlots(zoneId: string) {
  void loadSchemeSlots(zoneId)
}
watch(schemeStates, () => { void loadSchemeSlots() })

// 已创建多种方案但尚未确认使用哪个方案的空间：阻塞楼层方案确认。
const unconfirmedSchemeZones = computed(() => proposalRooms.value.filter((space) => {
  const state = schemeStates.value[space.zoneId]
  return !!state?.alternativeSaved && !state.confirmedSlot
}))
const schemeStateErrorZones = computed(() => proposalRooms.value.filter(space => Object.hasOwn(schemeStateErrors.value, space.zoneId)))
const schemeStatePending = computed(() => !previewMode.value && (workspace.switching || !store.initialized
  || (store.apiReady && roomIds.value.some(id => !Object.hasOwn(schemeStates.value, id) && !Object.hasOwn(schemeStateErrors.value, id)))))
const schemeStateUnavailable = computed(() => !previewMode.value
  && (!store.apiReady || !store.workspaceId || workspace.currentFloorId !== store.workspaceId))
const confirmationBlocked = computed(() => schemeStatePending.value || schemeStateUnavailable.value || Boolean(schemeBusyId.value))

function schemeLocked(space: ProposalSpace) {
  return !!schemeStates.value[space.zoneId]?.confirmedSlot
}

function spaceSchemeSlots(space: ProposalSpace) {
  return schemeStateSlots(schemeStates.value[space.zoneId])
}

function schemePlanLabel(space: ProposalSpace) {
  return spaceSchemeSlots(space).map(slot => `Plan ${slot}`).join('、')
}

function slotFurnitureFor(space: ProposalSpace, slot: SchemeSlot): SchemeSlotFurniture[] | null {
  return schemeSlotFurniture(schemeSlots.value[space.zoneId], slot)
}

function furnitureSummary(items: SchemeSlotFurniture[]) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const name = item.productName || item.label || '未命名家具'
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count }))
}

async function confirmSchemeChoice(space: ProposalSpace) {
  if (previewMode.value || !space.zone || !canEdit.value || schemeBusyId.value || !store.apiReady) return
  const floorId = store.workspaceId
  const state = schemeStates.value[space.zoneId]
  if (!floorId || !state?.alternativeSaved || state.confirmedSlot) return
  schemeBusyId.value = space.zoneId
  try {
    const result = await catalogApi.changeRoomSchemeChoice(floorId, 'confirm-choice', { zoneId: space.zoneId, targetSlot: state.activeSlot, revision: store.canvasRevision, schemeToken: store.schemeToken })
    if (store.workspaceId !== floorId) return
    savedConfirmation.value = null
    schemeStates.value = { ...schemeStates.value, [space.zoneId]: result }
    setNotice(`${space.name} 已确认使用 Plan ${result.confirmedSlot}`)
  } catch (e) {
    if (store.workspaceId === floorId) setNotice(e instanceof Error ? e.message : '方案确认失败，请稍后重试')
  } finally {
    schemeBusyId.value = null
  }
}

async function cancelSchemeChoice(space: ProposalSpace) {
  if (previewMode.value || !space.zone || !canEdit.value || schemeBusyId.value || !store.apiReady) return
  const floorId = store.workspaceId
  if (!floorId || !schemeStates.value[space.zoneId]?.confirmedSlot) return
  schemeBusyId.value = space.zoneId
  try {
    const result = await catalogApi.changeRoomSchemeChoice(floorId, 'cancel-choice', { zoneId: space.zoneId, targetSlot: schemeStates.value[space.zoneId]!.activeSlot, revision: store.canvasRevision, schemeToken: store.schemeToken })
    if (store.workspaceId !== floorId) return
    savedConfirmation.value = null
    schemeStates.value = { ...schemeStates.value, [space.zoneId]: result }
    setNotice(`${space.name} 已取消方案确认，可重新切换`)
  } catch (e) {
    if (store.workspaceId === floorId) setNotice(e instanceof Error ? e.message : '取消失败，请稍后重试')
  } finally {
    schemeBusyId.value = null
  }
}

async function switchSpaceScheme(space: ProposalSpace, targetSlot: SchemeSlot) {
  if (previewMode.value || !space.zone || !canEdit.value || schemeBusyId.value || !store.apiReady) return
  const floorId = store.workspaceId
  if (!floorId) return
  if (schemeStates.value[space.zoneId]?.activeSlot === targetSlot) return
  const locked = store.zoneLockedProblem(space.zoneId, '切换方案')
  if (locked) { setNotice(locked); return }
  // 已确认方案选择的空间被后端拒绝切换，UI 同步拦截
  if (schemeStates.value[space.zoneId]?.confirmedSlot) return
  schemeBusyId.value = space.zoneId
  try {
    const version = await store.flushSchemeCanvas(floorId)
    const result = await catalogApi.changeRoomScheme(floorId, 'activate', { ...version, zoneId: space.zoneId, targetSlot })
    if (store.workspaceId !== floorId) return
    store.applyRoomScheme(result, floorId)
    if (result.scheme) schemeStates.value = { ...schemeStates.value, [space.zoneId]: result.scheme }
    void loadRenderPreviews(space.zoneId)
    void loadSchemeSlots(space.zoneId)
    setNotice(`${space.name} 已切换至 Plan ${result.scheme?.activeSlot ?? targetSlot}`)
  } catch (e) {
    if (store.workspaceId === floorId) setNotice(e instanceof Error ? e.message : '方案切换失败，请稍后重试')
  } finally {
    schemeBusyId.value = null
  }
}

watch(() => store.workspaceId, () => {
  commentDetailVersion.value++
  commentError.value = ''
  referenceProductSelection.value = null
  schemeBusyId.value = null
  confirmedSpaceIds.value = {}
  detailSelection.value = null
})
const roomReads = [renderReads, schemeReads, slotReads]
watch([() => store.workspaceId, () => workspace.currentFloorId, previewMode], () => {
  for (const reads of roomReads) {
    reads.requests.clear()
    reads.values.value = {}
    reads.errors.value = {}
  }
}, { flush: 'sync' })
onScopeDispose(() => {
  for (const reads of roomReads) reads.requests.clear()
})
watch([() => store.initialized, () => store.apiReady, () => store.workspaceId, () => workspace.currentFloorId,
  () => workspace.switching, previewMode, () => JSON.stringify(roomIds.value)], () => {
  void loadRenderPreviews()
  void loadSchemeStates()
  void loadSchemeSlots()
}, { immediate: true })

const groups = computed<ProposalGroup[]>(() => {
  const floor = floorLabel()
  if (previewMode.value) {
    const map = new Map<string, ProposalGroup>()
    for (const space of spaces.value) {
      const id = `${floor}-${space.category}`
      const existing = map.get(id)
      if (existing) existing.spaces.push(space)
      else map.set(id, { id, floorLabel: floor, name: `${floor}${space.category}`, spaces: [space] })
    }
    return Array.from(map.values())
  }
  const grouping = buildProposalZoneGrouping(
    currentStructureFloor.value,
    store.zones.map(zone => ({ id: zone.id, structureSpaceId: zone.structureSpaceId })),
  )
  const zonedGroups = new Map(grouping.groups.map(group => [group.id, { id: group.id, floorLabel: floor, name: group.name, spaces: [] as ProposalSpace[] }]))
  const unzonedGroup: ProposalGroup = { id: PROPOSAL_UNZONED_GROUP_ID, floorLabel: floor, name: PROPOSAL_UNZONED_GROUP_NAME, spaces: [] }
  for (const space of spaces.value) {
    const groupId = grouping.groupIdByCanvasZoneId.get(space.zoneId)
    const group = (groupId && zonedGroups.get(groupId)) || unzonedGroup
    group.spaces.push(space)
  }
  const result = [...zonedGroups.values()].filter(group => group.spaces.length > 0)
  if (unzonedGroup.spaces.length) result.push(unzonedGroup)
  return result
})

function isContentSpace(space: ProposalSpace) {
  if (!space.zone) return false
  const furniture = store.furnitureForZone(space.zoneId)
  return furniture.length > 0 && furniture.every(item => item.layoutConfirmed === true && Boolean(item.productId))
}

const priorityGroups = computed(() => groups.value.map(group => ({
  ...group,
  spaces: group.spaces.map(space => ({ ...space, hasContent: isContentSpace(space) })),
})))
const orderedPriorityGroups = computed(() => orderProposalZoneGroupsByContent(priorityGroups.value))

const proposalSelections = useState<ProposalSelectionByFloor>('proposal-group-selection', () => ({}))
const activeSelection = computed(() => normalizeProposalSelection(groups.value, proposalSelections.value[workspace.currentFloorId]))
const activeGroupId = computed(() => activeSelection.value?.groupId ?? null)
const activeSpaceId = computed(() => activeSelection.value?.spaceId ?? null)
const activeGroup = computed(() => groups.value.find(group => group.id === activeGroupId.value) ?? null)
const activeSpace = computed(() => activeGroup.value?.spaces.find(space => space.zoneId === activeSpaceId.value) ?? null)
const expandedGroupsByFloor = useState<Record<string, string[]>>('proposal-expanded-groups', () => ({}))
const expandedGroupIds = computed(() => {
  const validIds = groups.value.map(group => group.id)
  const stored = expandedGroupsByFloor.value[workspace.currentFloorId]
  if (stored !== undefined) return new Set(stored.filter(id => validIds.includes(id)))
  const initial = activeGroupId.value && validIds.includes(activeGroupId.value) ? activeGroupId.value : validIds[0]
  return new Set(initial ? [initial] : [])
})
const expandedGroupIdList = computed(() => [...expandedGroupIds.value])
const floorOptions = computed(() => [...(workspace.currentProject?.floors || [])]
  .sort((left, right) => left.sortOrder - right.sortOrder)
  .map(floor => ({ floorId: floor.floorId, floorName: floor.floorName })))
const navGroups = computed(() => orderedPriorityGroups.value.map(group => ({
  id: group.id,
  name: group.name,
  floorLabel: group.floorLabel,
  areaText: groupArea(group),
  amountText: referenceAmount(groupTotal(group), groupModules(group) > 0),
  moduleCount: groupModules(group),
  spaceCount: group.spaces.length,
  confirmed: group.spaces.every(space => space.status === '已确认'),
  spaces: group.spaces.map(space => ({
    zoneId: space.zoneId,
    name: space.name,
    areaText: areaText(space.zone, space.preview),
    amountText: referenceAmount(space.total, space.modules.length > 0),
    moduleCount: space.modules.reduce((sum, module) => sum + module.qty, 0),
    status: space.status,
  })),
})))

function writeExpandedGroups(groupIds: Set<string>) {
  expandedGroupsByFloor.value = { ...expandedGroupsByFloor.value, [workspace.currentFloorId]: [...groupIds] }
}

function scrollGroupIntoView(groupId: string) {
  void nextTick(() => {
    const group = document.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(groupId)}"]`)
    const list = group?.closest<HTMLElement>('[data-testid="proposal-group-list"]')
    if (!group || !list) return
    const listRect = list.getBoundingClientRect()
    const groupRect = group.getBoundingClientRect()
    if (groupRect.top < listRect.top || groupRect.bottom > listRect.bottom) {
      list.scrollTop = Math.max(0, groupRect.top - listRect.top + list.scrollTop - 4)
    }
  })
}

function expandGroup(groupId: string) {
  contentPriorityApplied.value = true
  if (expandedGroupIds.value.has(groupId)) return
  const next = new Set(expandedGroupIds.value)
  next.add(groupId)
  writeExpandedGroups(next)
  scrollGroupIntoView(groupId)
}

function selectGroup(groupId: string) {
  contentPriorityApplied.value = true
  const group = orderedPriorityGroups.value.find(item => item.id === groupId)
  if (!group?.spaces.length) return
  const willExpand = !expandedGroupIds.value.has(groupId)
  const nextExpanded = new Set(expandedGroupIds.value)
  if (willExpand) nextExpanded.add(groupId)
  else nextExpanded.delete(groupId)
  writeExpandedGroups(nextExpanded)
  if (willExpand) scrollGroupIntoView(groupId)
  if (groupId === activeGroupId.value) return
  const floorId = workspace.currentFloorId
  const remembered = proposalSelections.value[floorId]?.spaceByGroup?.[groupId]
  const fallback = group.spaces.some(space => space.zoneId === remembered) ? remembered : group.spaces[0].zoneId
  proposalSelections.value = rememberProposalGroupSelection(proposalSelections.value, floorId, groupId, fallback)
}

function selectSpace(groupId: string, spaceId: string) {
  contentPriorityApplied.value = true
  expandGroup(groupId)
  proposalSelections.value = rememberProposalSpaceSelection(proposalSelections.value, workspace.currentFloorId, groupId, spaceId)
}

const spaceSearchEntries = ref<ProposalSpaceSearchEntry[]>([])
const spaceSearchLoading = ref(false)
const spaceSearchError = ref('')
const proposalSearchOpen = useState('proposal-space-search-open', () => false)
let spaceSearchLoadedKey = ''
let spaceSearchLoadVersion = 0
const spaceSearchIndexKey = computed(() => {
  const project = workspace.currentProject
  const structure = project && workspace.spaceStructureProjectId === project.projectId ? workspace.spaceStructure : null
  return project && !previewMode.value
    ? JSON.stringify([storageScope.value, project.projectId,
      project.floors.map(floor => [floor.floorId, floor.floorName, floor.sortOrder]),
      structure ? (structure.revision ?? 0) : null])
    : ''
})
watch(spaceSearchIndexKey, () => {
  spaceSearchLoadVersion++
  spaceSearchLoadedKey = ''
  spaceSearchEntries.value = []
  spaceSearchError.value = ''
  spaceSearchLoading.value = false
}, { flush: 'sync' })

async function loadSpaceSearchIndex() {
  const project = workspace.currentProject
  const indexKey = spaceSearchIndexKey.value
  if (!project || !indexKey || spaceSearchLoading.value || spaceSearchLoadedKey === indexKey) return
  const floors = [...project.floors].sort((left, right) => left.sortOrder - right.sortOrder)
  const structureFloors = workspace.spaceStructureProjectId === project.projectId ? workspace.spaceStructure?.floors ?? [] : []
  const loadVersion = ++spaceSearchLoadVersion
  spaceSearchLoading.value = true
  spaceSearchError.value = ''
  try {
    const entries = await Promise.all(floors.map(async floor => {
      const objects = floor.floorId === workspace.currentFloorId && store.workspaceId === floor.floorId
        ? store.zones
        : (await catalogApi.loadCanvas(floor.floorId))?.objects || []
      const zones = objects.filter((object): object is ZoneObject => object.kind === 'zone')
      const floorStructure = structureFloors.find(item => item.floorId && item.floorId === floor.floorId)
        || structureFloors.find(item => item.floorName === floor.floorName)
      const grouping = buildProposalZoneGrouping(floorStructure, zones)
      const groupNameById = new Map(grouping.groups.map(group => [group.id, group.name]))
      return zones.map((zone, spaceOrder) => {
        const groupId = grouping.groupIdByCanvasZoneId.get(zone.id)
        return {
          floorId: floor.floorId,
          floorName: floor.floorName,
          floorOrder: floor.sortOrder,
          spaceOrder,
          zoneId: zone.id,
          name: zone.name,
          groupName: (groupId && groupNameById.get(groupId)) || PROPOSAL_UNZONED_GROUP_NAME,
        }
      })
    }))
    if (loadVersion !== spaceSearchLoadVersion) return
    spaceSearchEntries.value = entries.flat()
    spaceSearchLoadedKey = indexKey
  } catch {
    if (loadVersion !== spaceSearchLoadVersion) return
    spaceSearchEntries.value = []
    spaceSearchError.value = '空间搜索暂时不可用，请重试'
  } finally {
    if (loadVersion === spaceSearchLoadVersion) spaceSearchLoading.value = false
  }
}
watch([proposalSearchOpen, () => store.initialized, spaceSearchIndexKey],
  ([open, ready]) => {
    if (open && ready && !previewMode.value) void loadSpaceSearchIndex()
  }, { immediate: true })

async function selectSearchResult(entry: ProposalSpaceSearchEntry) {
  if (workspace.currentFloorId !== entry.floorId || store.workspaceId !== entry.floorId) {
    await workspace.activateFloor(entry.floorId)
  }
  if (workspace.currentFloorId !== entry.floorId || store.workspaceId !== entry.floorId || !store.initialized) return
  await nextTick()
  const group = orderedPriorityGroups.value.find(item => item.spaces.some(space => space.zoneId === entry.zoneId))
  if (group) selectSpace(group.id, entry.zoneId)
}

async function selectFloor(floorId: string) {
  if (workspace.switching || floorId === workspace.currentFloorId) return
  await workspace.activateFloor(floorId)
}

const contentPriorityApplied = ref(false)
watch([() => store.initialized, () => workspace.currentFloorId, () => groups.value.length], () => {
  if (contentPriorityApplied.value || !store.initialized || !groups.value.length) return
  contentPriorityApplied.value = true
  const floorId = workspace.currentFloorId
  const selection = resolveProposalEntrySelection(orderedPriorityGroups.value, proposalSelections.value[floorId])
  if (!selection) return
  proposalSelections.value = rememberProposalSpaceSelection(proposalSelections.value, floorId, selection.groupId, selection.spaceId)
  const expanded = expandedGroupsByFloor.value[floorId]
  if (expanded === undefined) {
    writeExpandedGroups(new Set([selection.groupId]))
  } else if (!expanded.includes(selection.groupId)) {
    writeExpandedGroups(new Set([...expanded, selection.groupId]))
  }
}, { immediate: true })

const totalModules = computed(() => spaces.value.reduce((sum, space) => sum + space.modules.reduce((subtotal, module) => subtotal + module.qty, 0), 0))
const pendingPriceModules = computed(() => spaces.value.reduce((sum, space) =>
  sum + space.modules.reduce((count, module) => count + ((module.product?.price || 0) <= 0 ? module.qty : 0), 0), 0))
const totalPrice = computed(() => spaces.value.reduce((sum, space) => sum + space.total, 0))
// 当前楼层的已确认报价行：仅使用 status 为 CONFIRMED 的报价记录；无确认报价或当前楼层无报价行时为 null
const floorQuoteLines = computed(() => {
  const record = latestQuotation.value
  const floorId = store.workspaceId
  if (!record || record.status !== 'CONFIRMED' || !floorId) return null
  const lines = record.lines.filter(line => line.floorId === floorId)
  return lines.length ? lines : null
})
// 历史楼层商品小计（项目级费用不摊入楼层）。
// subtotal 为 null 的缺价行不计入金额，计入 missingCount 用于提示报价不完整
const floorQuoteTotal = computed(() => {
  const lines = floorQuoteLines.value
  if (!lines) return null
  const missingCount = lines.filter(line => line.subtotal === null).length
  const total = roundMoney(lines.reduce((sum, line) => sum + (line.subtotal ?? 0), 0))
  return { total, missingCount }
})
// 缺价行 > 0 时金额仅为已定价商品小计。
const floorQuoteIncomplete = computed(() => (floorQuoteTotal.value?.missingCount ?? 0) > 0)
// 页面当前商品（楼层级按 productId 汇总数量）：与报价行同一口径——空间有清单取清单，无清单取画布家具
const pageProductQuantities = computed(() => {
  const map = new Map<string, number>()
  for (const space of spaces.value) {
    for (const module of space.modules) {
      const productId = module.cartItems[0]?.productId || module.furniture?.productId
      if (!productId) continue
      map.set(productId, (map.get(productId) || 0) + module.qty)
    }
  }
  return map
})
// 按商品和数量比较；不校验空间或布局版本，因此匹配时也只能展示历史小计。
const quotationMatchesPage = computed(() => {
  const lines = floorQuoteLines.value
  if (!lines) return false
  const quote = new Map<string, number>()
  for (const line of lines) quote.set(line.productId, (quote.get(line.productId) || 0) + line.qty)
  const page = pageProductQuantities.value
  if (quote.size !== page.size) return false
  for (const [productId, qty] of quote) if (page.get(productId) !== qty) return false
  return true
})
// 演示数据没有真实确认报价，不生成历史报价记录。
const showFloorQuote = computed(() => !previewMode.value && floorQuoteTotal.value !== null && quotationMatchesPage.value)
// 上一次报价记录：优先当前项目 status 为 CONFIRMED 的报价，没有则取最近一条（任意状态）记录
const lastQuotation = computed<ProjectQuotationRecord | ProjectQuotationLatest | null>(() =>
  latestQuotation.value || latestQuotationAny.value)
// 时间直接展示，便于识别历史快照。
const lastQuotationTime = computed(() =>
  (lastQuotation.value?.createdAt || '').replace('T', ' '))
// 上一次报价版本号：报价记录在数据库中的 revision 字段
const lastQuotationRevision = computed(() => lastQuotation.value?.revision ?? null)
const confirmedSpaces = computed(() => spaces.value.filter(space => space.status === '已确认').length)
const pendingSpaces = computed(() => spaces.value.length - confirmedSpaces.value)
const confirmedGroups = computed(() => groups.value.filter(group => group.spaces.every(space => space.status === '已确认')).length)

function groupTotal(group: ProposalGroup) { return group.spaces.reduce((sum, space) => sum + space.total, 0) }
function groupArea(group: ProposalGroup) {
  const areas = group.spaces
    .map(space => Number.parseFloat(areaText(space.zone, space.preview)))
    .filter(Number.isFinite)
  return areas.length ? `${areas.reduce((sum, area) => sum + area, 0).toFixed(0)} m²` : '待校准'
}
function groupModules(group: ProposalGroup) { return group.spaces.reduce((sum, space) => sum + space.modules.reduce((subtotal, module) => subtotal + module.qty, 0), 0) }

function roomDetailId(space: ProposalSpace) {
  return `${roomDetailIdPrefix}-${encodeURIComponent(space.zoneId)}`
}
function openDetail(detail: Detail) {
  commentDetailVersion.value++
  detailSelection.value = detail
  referenceProductSelection.value = null
  renderTab.value = 'ai'
  quantityInput.value = detail.kind === 'module' ? detail.module.qty : ''
  quantityError.value = ''
  commentError.value = ''
  if (detail.kind === 'comment') commentDraft.value = normalizeCustomerComment(detail.space.customerComment)
}
function closeDetail() {
  commentDetailVersion.value++
  detailSelection.value = null
  referenceProductSelection.value = null
  commentError.value = ''
}

function openCommentProduct(block: CustomerCommentProductBlock) {
  if (selectedDetail.value?.kind !== 'comment') return
  const space = selectedDetail.value.space
  const module = space.modules.find(item => item.key === block.productId)
  if (!module) {
    setNotice('该商品已不在当前空间清单')
    return
  }
  quantityInput.value = module.qty
  quantityError.value = ''
  referenceProductSelection.value = { space, module, mentionId: block.mentionId }
}

async function closeReferenceProduct() {
  const mentionId = referenceProductSelection.value?.mentionId
  referenceProductSelection.value = null
  if (!mentionId) return
  await nextTick()
  commentEditor.value?.focusMention(mentionId)
}

async function saveCustomerComment() {
  const detail = selectedDetail.value
  if (!canEdit.value || previewMode.value || detail?.kind !== 'comment' || !detail.space.zone || commentSaving.value || workspace.switching) return
  const detailVersion = commentDetailVersion.value
  const floorId = store.workspaceId
  const zoneId = detail.space.zoneId
  const draft = normalizeCustomerComment(commentEditor.value?.readValue() || commentDraft.value)
  savingCommentDetail.value = detailVersion
  const isCurrentDetail = () => detailVersion === commentDetailVersion.value && floorId === workspace.currentFloorId
  commentError.value = ''
  try {
    const current = normalizeCustomerComment(detail.space.zone.customerComment)
    if (JSON.stringify(current) !== JSON.stringify(draft)) {
      await store.saveCustomerComment(floorId, zoneId, hasCustomerComment(draft) ? draft : null)
    }
    if (!isCurrentDetail()) return
    closeDetail()
    setNotice('客户批注已保存')
  } catch (cause) {
    if (isCurrentDetail()) commentError.value = cause instanceof Error ? cause.message : '保存批注失败，请重试'
  } finally {
    savingCommentDetail.value = null
  }
}

// 3D 只读查看器的显隐跟随页签；只读，不发起 AI 生图，修改必须回到设计流程
const modelViewerShow = computed({
  get: () => selectedDetail.value?.kind === 'render' && renderTab.value === 'model',
  set: (value: boolean) => { if (!value && renderTab.value === 'model') renderTab.value = 'ai' },
})
function onLocateFromProposal() {
  const detail = selectedDetail.value
  if (!detail || detail.kind !== 'render' || !detail.space.zone) return
  const zoneId = detail.space.zoneId
  closeDetail()
  router.push(productSchemeRoute(workspace.currentFloorId, zoneId, route.query))
}

function openRenderDetail(space: ProposalSpace, tab: 'model' | 'ai' = 'ai') {
  openDetail({ kind: 'render', space })
  renderTab.value = tab
}

async function saveQuantity(module: ProposalModule, quantity: number | string) {
  if (!canEdit.value || previewMode.value || !module.cartItems.length || quantitySaving.value) return
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 0 || quantity > 2_147_483_647) {
    quantityError.value = '请输入 0 至 2147483647 之间的整数'
    return
  }
  quantityInput.value = quantity
  quantityError.value = ''
  if (quantity === module.qty) return

  const selection = detailSelection.value
  quantitySaving.value = true
  try {
    await store.setCartQuantity(module.cartItems.map(item => item.id), quantity)
    if (quantity === 0 && referenceProductSelection.value?.module.key === module.key) await closeReferenceProduct()
    else if (quantity === 0 && detailSelection.value === selection) closeDetail()
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : '保存数量失败，请重试'
    if (detailSelection.value === selection) quantityError.value = message
    else setNotice(message)
  } finally {
    quantitySaving.value = false
  }
}

function setNotice(message: string, action?: { label: string; route: { path: string; query: Record<string, string> } }) {
  notice.value = message
  noticeAction.value = action ?? null
  window.setTimeout(() => { notice.value = ''; noticeAction.value = null }, action ? 9000 : 2600)
}

function onNoticeAction() {
  const action = noticeAction.value
  notice.value = ''
  noticeAction.value = null
  if (action) router.push(action.route)
}

function confirmSpace(space: ProposalSpace) {
  if (space.status === '已确认') return
  if (space.preview || !space.zone) {
    confirmedSpaceIds.value = { ...confirmedSpaceIds.value, [space.zoneId]: true }
    setNotice(`${space.name} 已确认`)
    return
  }
  if (!store.confirmZone(space.zoneId)) {
    const reason = zoneLayoutProblem(space.zone)
    setNotice(
      `${space.name} 暂不能确认${reason ? '：' + reason : '，请先处理空间校验问题'}`,
      { label: '前往空间设计处理', route: { path: '/canvas', query: { floorId: workspace.currentFloorId ?? '', zoneId: space.zoneId } } },
    )
    return
  }
  confirmedSpaceIds.value = { ...confirmedSpaceIds.value, [space.zoneId]: true }
  setNotice(`${space.name} 已确认`)
}

function confirmGroup(group: ProposalGroup) {
  if (!canEdit.value || !groupConfirmationReady.value || activeGroup.value !== group) return
  const pending = group.spaces.filter(space => space.status !== '已确认')
  if (!pending.length) return
  const failed: { space: ProposalSpace; reason: string | null }[] = []
  for (const space of pending) {
    if (space.preview || !space.zone) {
      confirmedSpaceIds.value = { ...confirmedSpaceIds.value, [space.zoneId]: true }
      continue
    }
    if (store.confirmZone(space.zoneId)) confirmedSpaceIds.value = { ...confirmedSpaceIds.value, [space.zoneId]: true }
    else failed.push({ space, reason: zoneLayoutProblem(space.zone) })
  }
  if (!failed.length) { setNotice(`${group.name} 已全部确认`); return }
  const first = failed[0]!
  const reason = first.reason || '校验未通过'
  const others = failed.slice(1).map(item => `${item.space.name}（${item.reason || '校验未通过'}）`)
  const message = `${first.space.name} 暂不能确认：${reason}${others.length ? '；' + others.join('、') : ''}`
  setNotice(message, { label: '前往空间设计处理', route: { path: '/canvas', query: { floorId: workspace.currentFloorId ?? '', zoneId: first.space.zoneId } } })
}

async function confirmProposal() {
  if (!canEdit.value || checkingCatalog.value || quantitySaving.value || confirmed.value
    || confirmationBlocked.value || precheckIssues.value.length) return
  if (previewMode.value) {
    demoConfirmed.value = true
    setNotice('已在演示中确认')
    return
  }
  const floorId = store.workspaceId
  checkingCatalog.value = true
  try {
    const version = await store.flushSchemeCanvas(floorId)
    if (store.workspaceId !== floorId || store.canvasRevision !== version.revision || store.schemeToken !== version.schemeToken
      || confirmationBlocked.value || precheckIssues.value.length) return
    const result = await catalogApi.confirmProposal(floorId, version)
    if (store.workspaceId !== floorId || store.canvasRevision !== version.revision || store.schemeToken !== version.schemeToken) return
    if (!result?.current) throw new Error('服务端未返回有效的方案确认')
    confirmationRead++
    savedConfirmation.value = result
    setNotice('楼层方案已确认，可以在产品方案页生成效果图。')
  } catch (e) {
    if (store.workspaceId === floorId) setNotice(e instanceof Error ? e.message : '方案确认失败，请稍后重试')
  } finally {
    checkingCatalog.value = false
  }
}

// 确认方案前的阻塞项：选品数量不一致、排版未确认、空间待复核，统一在一个弹窗列表中展示。
const precheckModalOpen = ref(false)

const precheckIssues = computed<PrecheckIssue[]>(() => {
  if (previewMode.value) return []
  const floorId = workspace.currentFloorId
  return [
    ...selectionIssues.value.map(issue => ({
      key: `selection-${issue.zoneId}`,
      kindLabel: '选品数量不一致',
      zoneName: issue.zoneName,
      description: `家具 ${issue.furnitureCount} 件 · 清单 ${issue.cartQuantity} 件`,
      route: proposalFurnitureSelectionRoute(floorId, issue.zoneId, store.canEnterLayout),
    })),
    ...layoutPendingZones.value.map(zone => ({
      key: `layout-${zone.id}`,
      kindLabel: '排版未确认',
      zoneName: zone.name,
      description: '空间内还有家具排版未确认',
      route: productSchemeRoute(floorId, zone.id, route.query),
    })),
    ...pendingReviewZones.value.map(zone => ({
      key: `review-${zone.id}`,
      kindLabel: '待复核确认',
      zoneName: zone.name,
      description: zoneLayoutProblem(zone) || '空间复核确认未完成',
      route: { path: '/canvas', query: { floorId, zoneId: zone.id } },
    })),
    ...unconfirmedSchemeZones.value.map(space => ({
      key: `scheme-${space.zoneId}`,
      kindLabel: '方案选择未确认',
      zoneName: space.name,
      description: `已创建 ${schemePlanLabel(space)}，尚未确认使用哪一个方案`,
      route: { path: '/proposal', query: { floorId } },
    })),
    ...schemeStateErrorZones.value.map(space => ({
      key: `scheme-error-${space.zoneId}`,
      kindLabel: '方案状态读取失败',
      zoneName: space.name,
      description: '无法确认该空间的方案状态，请重试读取方案状态',
      route: { path: '/proposal', query: { floorId } },
    })),
  ]
})

function onConfirmClick() {
  if (precheckIssues.value.length) {
    precheckModalOpen.value = true
    return
  }
  void confirmProposal()
}

function goToPrecheckIssue(issue: PrecheckIssue) {
  precheckModalOpen.value = false
  // 方案选择确认在本页完成：展开对应空间并滚动到方案按钮，而不是跳转页面
  if (issue.key.startsWith('scheme-')) {
    const prefix = issue.key.startsWith('scheme-error-') ? 'scheme-error-' : 'scheme-'
    const zoneId = issue.key.slice(prefix.length)
    const group = groups.value.find(item => item.spaces.some(space => space.zoneId === zoneId))
    if (group) {
      expandGroup(group.id)
      proposalSelections.value = rememberProposalSpaceSelection(proposalSelections.value, workspace.currentFloorId, group.id, zoneId)
      void nextTick(() => {
        document.querySelector(`[data-zone-id="${CSS.escape(zoneId)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      })
    }
    return
  }
  router.push(issue.route)
}

const csvSuccess = ref(false)
const csvExporting = ref(false)
const csvLines = computed(() => {
  const modulesByCartItem = new Map(spaces.value.flatMap(space => space.modules)
    .flatMap(module => module.cartItems.map(item => [item.id, module] as const)))
  return store.cart.map(cartItem => {
    const product = modulesByCartItem.get(cartItem.id)?.product || findProduct(cartItem.productId)
    return {
      zoneKey: cartItem.zoneId || cartItem.zoneName,
      zoneName: cartItem.zoneName,
      productId: cartItem.productId,
      name: product?.name ?? null,
      variant: product?.variant ?? null,
      qty: cartItem.qty,
      price: product?.price ?? null,
    }
  })
})
const csvDialog = shallowRef<{ projectName: string; table: ProposalCsvTable } | null>(null)
const csvLoading = ref(false)
const csvContext = computed(() => {
  if (!canExport.value || !confirmed.value || workspace.switching) return null
  if (previewMode.value) return { preview: true as const }
  const floorId = workspace.currentFloorId
  const confirmationId = savedConfirmation.value?.confirmationId
  if (!floorId || store.workspaceId !== floorId || !confirmationId) return null
  return { preview: false as const, floorId, confirmationId }
})
const csvContextKey = computed(() => {
  const context = csvContext.value
  if (!context) return ''
  return JSON.stringify([storageScope.value, workspace.currentFloorId, store.canvasRevision,
    context.preview ? 'preview' : context.confirmationId])
})
let csvContextVersion = 0
watch(csvContextKey, () => {
  csvContextVersion++
  csvDialog.value = null
  csvSuccess.value = false
  csvLoading.value = false
  csvExporting.value = false
}, { flush: 'sync' })
onBeforeUnmount(() => { csvContextVersion++ })

async function openCsvExport() {
  const context = csvContext.value
  if (!context || csvLoading.value || csvExporting.value) return
  const version = csvContextVersion
  const projectName = workspace.currentProjectName || '方案'
  csvLoading.value = true
  try {
    const table = context.preview
      ? buildProposalCsvTable(csvLines.value)
      : await catalogApi.previewProposalExport(context.floorId, context.confirmationId)
    if (version === csvContextVersion) csvDialog.value = { projectName, table }
  } catch (error) {
    if (version === csvContextVersion) setNotice(error instanceof Error ? error.message : '方案清单读取失败，请稍后重试')
  } finally {
    if (version === csvContextVersion) csvLoading.value = false
  }
}

async function confirmCsvExport() {
  const context = csvContext.value
  const dialog = csvDialog.value
  if (!context || !dialog || csvExporting.value) return
  const version = csvContextVersion
  const isCurrent = () => version === csvContextVersion
  csvExporting.value = true
  try {
    const blob = context.preview
      ? new Blob([formatDemoProposalCsv(dialog.table)], { type: 'text/csv;charset=utf-8' })
      : await catalogApi.exportProposal(context.floorId, context.confirmationId)
    if (!isCurrent()) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'RSDP_办公方案_演示BOM.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
    csvDialog.value = null
    csvSuccess.value = true
  } catch (error) {
    if (isCurrent()) setNotice(error instanceof Error ? error.message : '方案导出失败')
  } finally {
    if (isCurrent()) csvExporting.value = false
  }
}

function detailTitle(detail: Detail | null) {
  if (!detail) return ''
  if (detail.kind === 'requirement') return '需求描述'
  if (detail.kind === 'layout') return '排版平面效果'
  if (detail.kind === 'products') return '商品清单'
  if (detail.kind === 'render') return '效果图预览'
  if (detail.kind === 'comment') return '客户批注'
  return detail.module.label
}
</script>

<template>
  <div class="proposal-page">
    <header class="proposal-heading"><div><div class="proposal-title-line"><h1>整体方案与清单</h1><span class="proposal-file">{{ store.drawingName }}</span></div><p>按楼层、空间类别和具体空间逐级核对方案，确认后进入正式交付。</p></div><span class="heading-status" :class="{ 'is-confirmed': confirmed }"><span></span>{{ confirmed ? '已确认' : '待最终确认' }}</span></header>
    <div v-if="previewMode" class="preview-banner"><AppIcon name="info" size="3.5" /><span>界面预览数据：同一张演示户型图归入 {{ floorLabel() }}，下面按空间类别分组，不会写入项目草稿。</span></div>
    <div v-else-if="workspace.currentProject?.auditView" class="preview-banner" data-testid="proposal-audit-banner"><AppIcon name="info" size="3.5" /><span>只读查看：{{ workspace.currentProject.workspaceName || '未归属工作区' }} · 管理员巡查视图，方案确认与报价操作不可用。</span></div>

    <details v-if="selectionIssues.length" class="proposal-selection" data-testid="proposal-selection-issues">
      <summary>{{ selectionIssues.length }} 个空间待核对选品</summary>
      <ul class="proposal-selection-list">
        <li v-for="issue in selectionIssues" :key="issue.zoneId">
          <div>
            <strong>{{ issue.zoneName }}</strong>
            <div>家具 {{ issue.furnitureCount }} 件 · 清单 {{ issue.cartQuantity }} 件</div>
            <ul v-if="issue.missing.length" class="mt-1">
              <li v-for="item in issue.missing" :key="JSON.stringify([item.name, item.widthMm, item.depthMm])">
                {{ item.name }} · {{ item.widthMm.toLocaleString() }} × {{ item.depthMm.toLocaleString() }} mm · 缺 {{ item.quantity }} 件
              </li>
            </ul>
            <p v-if="issue.cartExcessQuantity">清单多出 {{ issue.cartExcessQuantity }} 件</p>
          </div>
          <NuxtLink :to="proposalFurnitureSelectionRoute(workspace.currentFloorId, issue.zoneId, store.canEnterLayout)" class="text-accent-ink font-semibold hover:underline">
            {{ store.canEnterLayout ? '去选品' : '去复核空间' }}
          </NuxtLink>
        </li>
      </ul>
    </details>

    <details v-if="pendingReviewZones.length || layoutPendingZones.length" class="proposal-selection" data-testid="proposal-precheck-issues">
      <summary>
        <template v-if="pendingReviewZones.length && layoutPendingZones.length">{{ pendingReviewZones.length }} 个空间待复核确认 · {{ layoutPendingZones.length }} 个空间排版未确认</template>
        <template v-else-if="pendingReviewZones.length">{{ pendingReviewZones.length }} 个空间待复核确认</template>
        <template v-else>{{ layoutPendingZones.length }} 个空间排版未确认</template>
      </summary>
      <ul class="proposal-selection-list">
        <li v-for="zone in pendingReviewZones" :key="`review-${zone.id}`">
          <div>
            <strong>{{ zone.name }}</strong>
            <div>{{ zoneLayoutProblem(zone) || '空间复核确认未完成，确认方案前需要先完成复核' }}</div>
          </div>
          <NuxtLink :to="{ path: '/canvas', query: { floorId: workspace.currentFloorId, zoneId: zone.id } }" class="text-accent-ink font-semibold hover:underline">去复核空间</NuxtLink>
        </li>
        <li v-for="zone in layoutPendingZones" :key="`layout-${zone.id}`">
          <div>
            <strong>{{ zone.name }}</strong>
            <div>空间内还有家具排版未确认，确认方案前需要先确认全部排版</div>
          </div>
          <NuxtLink :to="productSchemeRoute(workspace.currentFloorId, zone.id, route.query)" class="text-accent-ink font-semibold hover:underline">去排版确认</NuxtLink>
        </li>
      </ul>
    </details>

    <details v-if="unconfirmedSchemeZones.length" class="proposal-selection" data-testid="proposal-scheme-choice-issues">
      <summary>{{ unconfirmedSchemeZones.length }} 个空间待确认方案</summary>
      <ul class="proposal-selection-list">
        <li v-for="space in unconfirmedSchemeZones" :key="`scheme-${space.zoneId}`">
          <div class="scheme-choice-space">
            <strong>{{ space.name }}</strong>
            <div>已创建 {{ schemePlanLabel(space) }}，请确认使用哪个方案</div>
          </div>
          <div class="scheme-choice-plans">
            <div v-for="slot in spaceSchemeSlots(space)" :key="slot" class="scheme-choice-plan">
              <strong>Plan {{ slot }}</strong>
              <template v-if="slotFurnitureFor(space, slot)">
                <span>{{ slotFurnitureFor(space, slot)!.length }} 件家具</span>
                <ul>
                  <li v-for="entry in furnitureSummary(slotFurnitureFor(space, slot)!)" :key="entry.name">{{ entry.name }} × {{ entry.count }}</li>
                </ul>
              </template>
              <span v-else>{{ schemeSlotErrors[space.zoneId] ? '方案家具读取失败' : '方案家具加载中…' }}</span>
            </div>
          </div>
        </li>
      </ul>
    </details>

    <div v-if="!spaces.length" class="proposal-empty"><div class="proposal-empty-icon"><AppIcon name="table" size="7" /></div><h2>还没有可确认的空间方案</h2><p>请先完成空间确认、家具排版和商品选择，再进入方案确认页。</p><NuxtLink :to="overviewRoute" class="proposal-primary">返回空间总览 <AppIcon name="arrowRight" size="3.5" /></NuxtLink></div>

    <div v-else class="proposal-layout">
      <section class="proposal-main" aria-label="按空间查看清单">
        <section class="group-list">
          <div class="group-workbench">
            <ProposalGroupNavigation
              :groups="navGroups"
              :floors="floorOptions"
              :current-floor-id="workspace.currentFloorId"
              :active-group-id="activeGroupId"
              :active-space-id="activeSpaceId"
              :expanded-group-ids="expandedGroupIdList"
              :switching="workspace.switching"
              :search-entries="spaceSearchEntries"
              :search-loading="spaceSearchLoading"
              :search-error="spaceSearchError"
              @select-floor="selectFloor"
              @select-group="selectGroup"
              @select-space="selectSpace"
              @open-search="loadSpaceSearchIndex"
              @select-search-result="selectSearchResult"
            />
            <div class="group-detail-pane">
              <div v-if="activeGroup" class="active-group-summary" data-testid="proposal-active-group">
                <div><h2>{{ activeGroup.name }}</h2><p>{{ groupArea(activeGroup) }} · {{ referenceAmount(groupTotal(activeGroup), groupModules(activeGroup) > 0) }} · {{ groupModules(activeGroup) }} 件商品 · {{ activeGroup.spaces.length }} 个空间</p></div>
                <div class="active-group-actions">
                  <span class="group-status" :class="activeGroup.spaces.every(space => space.status === '已确认') ? 'is-confirmed' : 'is-pending'"><span></span>{{ activeGroup.spaces.every(space => space.status === '已确认') ? '已确认' : '待确认' }}</span>
                  <template v-if="canEdit">
                    <span v-if="!groupStructureReady" role="status" class="text-[11px] text-muted">
                      {{ workspace.spaceStructureLoading ? '正在加载空间结构…' : '空间结构加载失败，重试后可确认区域' }}
                    </span>
                    <button v-if="!groupStructureReady && !workspace.spaceStructureLoading" type="button" class="group-confirm-button" @click="retryGroupStructure">重试加载空间结构</button>
                    <button
                      type="button"
                      class="group-confirm-button"
                      :class="activeGroup.spaces.every(space => space.status === '已确认') ? 'is-confirmed' : 'is-pending'"
                      :disabled="!groupConfirmationReady || activeGroup.spaces.every(space => space.status === '已确认')"
                      @click="confirmGroup(activeGroup)"
                    ><AppIcon name="check" size="3" />{{ activeGroup.spaces.every(space => space.status === '已确认') ? '区域已确认' : '确认区域' }}</button>
                  </template>
                </div>
              </div>
              <div v-if="!activeSpace" class="group-detail-empty">当前分组还没有可展示的空间</div>
              <template v-for="space in (activeSpace ? [activeSpace] : [])" :key="space.zoneId">
                  <section :id="roomDetailId(space)" class="space-detail-board" data-testid="proposal-space-detail" :aria-label="space.name + '详情'">
                    <div class="space-detail-heading"><div><h3>{{ space.name }}</h3><p>{{ areaText(space.zone, space.preview) }} · {{ space.modules.length }} 类模块</p></div><div class="space-detail-actions"><div v-if="space.zone && !space.preview && canEdit && schemeStates[space.zoneId]?.alternativeSaved" class="proposal-scheme-versions" aria-label="房间方案" data-testid="proposal-scheme-versions"><button v-for="slot in spaceSchemeSlots(space)" :key="slot" type="button" :aria-pressed="schemeStates[space.zoneId] ? schemeStates[space.zoneId].activeSlot === slot : undefined" :disabled="schemeBusyId === space.zoneId || !store.apiReady || schemeLocked(space) || space.zone.locked" @click="switchSpaceScheme(space, slot)">Plan {{ slot }}</button><button v-if="!schemeLocked(space)" type="button" class="scheme-choice-confirm" data-testid="scheme-choice-confirm" :disabled="schemeBusyId === space.zoneId || !store.apiReady" @click="confirmSchemeChoice(space)">确认</button><button v-else type="button" class="scheme-choice-cancel" data-testid="scheme-choice-cancel" :disabled="schemeBusyId === space.zoneId || !store.apiReady" @click="cancelSchemeChoice(space)">取消</button></div><span v-if="space.zone?.locked && !space.preview && canEdit" class="space-detail-status" role="status">房间已锁定，请先解锁后切换方案</span><button v-if="space.zone && !space.preview" type="button" class="space-detail-status" data-testid="open-3d-view" @click="openRenderDetail(space, 'model')"><span></span>3D 交互效果</button><button type="button" class="space-detail-status" @click="openDetail({ kind: 'requirement', space: space })"><span></span>{{ space.status }} · 查看需求</button><button type="button" v-if="canEdit" class="space-confirm-button" :disabled="space.status === '已确认'" @click="confirmSpace(space)"><AppIcon name="check" size="3" />{{ space.status === '已确认' ? '空间已确认' : '确认空间' }}</button></div></div>
                    <div v-if="schemeStateErrors[space.zoneId]" class="proposal-state-error" data-testid="proposal-scheme-state-error" role="alert">
                      <span>方案状态读取失败，暂时无法判断已创建哪些方案。</span>
                      <button type="button" class="proposal-state-retry" data-testid="proposal-scheme-retry" @click="retrySchemeState(space.zoneId)">重试</button>
                    </div>
                    <div v-if="renderPreviewErrors[space.zoneId]" class="proposal-state-error" data-testid="proposal-render-state-error" role="alert">
                      <span>效果图记录读取失败，当前记录可能不完整。</span>
                      <button type="button" class="proposal-state-retry" data-testid="proposal-render-retry" @click="retryRenderPreviews(space.zoneId)">重试</button>
                    </div>
                    <div v-if="schemeSlotErrors[space.zoneId]" class="proposal-state-error" data-testid="proposal-scheme-slots-state-error" role="alert">
                      <span>方案家具摘要读取失败，无法可靠比较各方案。</span>
                      <button type="button" class="proposal-state-retry" data-testid="proposal-scheme-slots-retry" @click="retrySchemeSlots(space.zoneId)">重试</button>
                    </div>
                    <div class="space-modules preset-space-board">
                      <button type="button" class="preset-panel requirement-panel" @click="openDetail({ kind: 'requirement', space: space })">
                        <div class="preset-panel-title"><span>需求描述</span><AppIcon name="arrowRight" size="3" /></div>
                        <div class="requirement-copy"><strong>{{ space.name }}</strong><p>{{ space.note }}</p></div>
                        <div class="requirement-scroll"><span>需求描述框跟随滚动</span><i></i></div>
                      </button>
                      <button type="button" class="preset-panel layout-panel" @click="openDetail({ kind: 'layout', space: space })">
                        <div class="preset-panel-title"><span>排版平面效果</span><AppIcon name="arrowRight" size="3" /></div>
                        <div class="layout-thumb preset-layout-thumb"><OfficeCanvasLayoutPlanPreview :zone="space.zone" :furniture="space.layoutObjects" :products="products" /></div>
                        <div class="layout-room-label"><strong>{{ space.name }}</strong><span>× {{ space.layoutObjects.length || 0 }} 件家具</span></div>
                      </button>
                      <div class="preset-panel products-panel">
                        <div class="preset-panel-title"><span>商品清单</span><AppIcon name="arrowRight" size="3" /></div>
                        <div v-if="space.modules.length" class="product-grid">
                          <button v-for="module in space.modules" :key="module.key" type="button" class="product-tile" @click="openDetail({ kind: 'module', space: space, module })">
                            <span class="product-image-tile"><ProductImagePreview v-if="module.product?.imageUrl" :src="productImageUrl(module.product)" :alt="module.label" size="small" /><span v-else class="product-no-image">暂无图片</span></span>
                            <span class="product-tile-caption"><strong>{{ module.label }}</strong><span>× {{ module.qty }}</span></span>
                          </button>
                        </div>
                        <div v-else class="product-grid-empty">当前空间还没有选择商品</div>
                        <div class="preset-panel-foot"><span>{{ space.modules.reduce((sum, item) => sum + item.qty, 0) }} 件 · {{ referenceAmount(space.total, space.modules.length > 0) }}</span></div>
                      </div>
                      <div v-if="renderJobsFor(space).length" class="preset-panel render-panel">
                        <div class="preset-panel-title"><span>效果图</span><AppIcon name="arrowRight" size="3" /></div>
                        <div class="render-stack">
                          <button v-for="(job, index) in renderJobsFor(space)" :key="job.previewId" type="button" class="render-slot" @click="openDetail({ kind: 'render', space: space })">
                            <img v-if="job.status === 'SUCCEEDED' && job.imageUrl" :src="assetUrl(job.imageUrl)" :alt="space.name + (job.decoration ? '软装概念图' : '效果图') + (index + 1)" :title="job.decoration ? '软装概念图' : undefined">
                            <span v-else>{{ job.decoration ? '软装概念图' : '效果图' }}{{ index + 1 }}<small>{{ renderStatus(job) }}</small></span>
                          </button>
                        </div>
                        <div class="preset-panel-foot"><span>{{ renderJobsFor(space).length }} 条效果图记录</span><small>查看生成状态</small></div>
                      </div>
                      <button type="button" class="preset-panel comment-module comment-panel" @click="openDetail({ kind: 'comment', space: space })">
                        <div class="preset-panel-title"><span>客户批注</span><AppIcon name="arrowRight" size="3" /></div>
                        <div class="comment-copy"><p v-if="hasCustomerComment(space.customerComment)"><template v-for="(block, blockIndex) in space.customerComment.blocks" :key="block.type === 'product' ? block.mentionId : `text-${blockIndex}`"><span v-if="block.type === 'text'">{{ block.text }}</span><span v-else>{{ customerCommentMentionNumber(space.customerComment, block.mentionId) }}.<span class="comment-mention-preview">@{{ block.productName }}</span></span></template></p><p v-else>暂无客户批注</p></div>
                      </button>
                    </div>
                  </section>
                </template>
              </div>
            </div>
        </section>
      </section>

      <aside class="proposal-aside"><div class="aside-card sticky-card"><div class="aside-title"><AppIcon name="documentText" size="4" /><span>方案摘要</span></div><div class="aside-summary"><span>楼层 / 类别</span><strong>{{ groups.length }}</strong></div><div class="aside-summary"><span>空间确认</span><strong>{{ confirmedSpaces }} / {{ spaces.length }}</strong></div><div class="aside-summary"><span>商品总数</span><strong>{{ totalModules }} 件</strong></div><div class="aside-summary"><span>{{ pendingPriceModules && totalPrice > 0 ? "已计价参考金额" : "参考金额" }}</span><strong class="price">{{ referenceAmount(totalPrice, totalModules > 0) }}</strong></div>
          <div v-if="pendingPriceModules" class="aside-quote-hint incomplete">{{ pendingPriceModules }} 件待报价，金额未计入</div>
          <div v-if="!previewMode && totalModules && store.catalogStatus === 'error'" class="aside-quote-hint incomplete">
            <span role="status">商品目录暂时无法加载</span>
            <button type="button" class="ml-2 underline" @click="store.loadProductCatalog()">重试</button>
          </div>
          <div v-if="showFloorQuote" class="aside-summary" data-testid="floor-quote-total">
            <span>{{ floorQuoteIncomplete ? '最近确认的已报价商品小计' : '最近确认的楼层商品小计' }}</span>
            <strong class="price">{{ amount(floorQuoteTotal?.total) }}</strong>
          </div>
          <div v-if="showFloorQuote && floorQuoteIncomplete" class="aside-quote-hint incomplete">含缺价 {{ floorQuoteTotal?.missingCount }} 行（未计入），报价不完整</div>
          <div v-if="showFloorQuote" class="aside-quote-hint">历史报价快照，不含项目级费用；当前方案变更后需重新核价</div>
          <template v-if="!previewMode && lastQuotationRevision !== null">
            <div class="aside-summary" data-testid="quotation-revision"><span>{{ showFloorQuote ? '报价版本号' : '上一次报价版本号' }}</span><strong>{{ lastQuotationRevision }}</strong></div>
            <div v-if="lastQuotationTime" class="aside-quote-hint" data-testid="quotation-time">{{ showFloorQuote ? '确认时间' : '报价记录时间' }}：{{ lastQuotationTime }}</div>
          </template>
          <div class="aside-divider"></div><div class="aside-title small"><AppIcon name="check" size="4" /><span>确认状态</span></div><div class="confirm-state" :class="confirmed ? 'confirmed' : ''"><span class="state-dot"></span><div><strong>{{ confirmed ? '方案已确认' : '待最终确认' }}</strong><p v-if="canEdit && !confirmed && schemeStatePending" role="status">正在读取方案状态…</p><p v-else-if="canEdit && !confirmed && schemeStateUnavailable" role="status">楼层服务暂不可用，请稍后重试。</p><p v-else>{{ confirmed ? '可以进入效果图与正式报价阶段。' : '确认前请逐项核对空间和商品。' }}</p></div></div>
          <button v-if="canEdit" type="button" class="proposal-primary full disabled:cursor-not-allowed disabled:opacity-45" :disabled="checkingCatalog || confirmed || workspace.switching || (confirmationBlocked && !precheckIssues.length)" @click="onConfirmClick"><AppIcon name="check" size="3.5" />{{ confirmed ? '已确认方案' : '确认方案' }}</button>
          <button v-if="canExport" type="button" class="proposal-secondary full disabled:cursor-not-allowed disabled:opacity-45" :disabled="!csvContext || csvLoading || csvExporting" :title="confirmed ? undefined : '请先确认方案后再导出'" @click="openCsvExport"><AppIcon name="documentText" size="3.5" />{{ csvLoading ? '正在读取方案清单…' : '导出方案清单 CSV' }}</button><NuxtLink v-if="canEdit" :to="productSchemeRoute(workspace.currentFloorId, undefined, route.query)" class="proposal-secondary full"><AppIcon name="arrowLeft" size="3.5" />返回继续设计</NuxtLink></div></aside>
    </div>

    <div v-if="notice" class="proposal-toast" role="status">
      <span>{{ notice }}</span>
      <button v-if="noticeAction" type="button" class="proposal-toast-action" data-testid="proposal-notice-action" @click="onNoticeAction">{{ noticeAction.label }} →</button>
    </div>
    <ProposalCsvExportDialog v-if="csvDialog" :project-name="csvDialog.projectName" :groups="csvDialog.table.groups" :total="csvDialog.table.total" :exporting="csvExporting" @confirm="confirmCsvExport" @cancel="csvDialog = null" />
    <ProposalCsvSuccessDialog v-if="csvSuccess" title="导出方案清单" message="方案清单导出成功" @close="csvSuccess = false" />
    <div v-if="selectedDetail" class="detail-backdrop" @click.self="closeDetail"><aside class="detail-drawer" :class="{ 'layout-detail-dialog': selectedDetail.kind === 'layout' || selectedDetail.kind === 'render' }" role="dialog" aria-modal="true" :aria-label="detailTitle(selectedDetail)"><div class="detail-header"><div><span class="section-kicker">{{ selectedDetail.space.category }} · {{ selectedDetail.space.name }}</span><h2>{{ detailTitle(selectedDetail) }}</h2></div><button type="button" class="detail-close" aria-label="关闭详情" @click="closeDetail"><AppIcon name="close" size="5" /></button></div>
      <template v-if="selectedDetail.kind === 'requirement'"><div class="detail-hero blue"><AppIcon name="documentText" size="8" /><div><strong>空间需求说明</strong><span>{{ areaText(selectedDetail.space.zone, selectedDetail.space.preview) }} · {{ selectedDetail.space.status }}</span></div></div><dl class="detail-list"><div><dt>空间类别</dt><dd>{{ selectedDetail.space.category }}</dd></div><div><dt>空间用途</dt><dd>{{ selectedDetail.space.name }}</dd></div><div><dt>备注</dt><dd>{{ selectedDetail.space.note }}</dd></div></dl></template>
      <template v-else-if="selectedDetail.kind === 'layout'"><p class="layout-detail-hint">前一步的实际家具排版 · 按空间真实比例展示</p><div class="layout-plan-detail"><OfficeCanvasLayoutPlanPreview :zone="selectedDetail.space.zone" :furniture="selectedDetail.space.layoutObjects" :products="products" /></div><div class="detail-stat-grid"><div><span>家具件数</span><strong>{{ selectedDetail.space.layoutObjects.length }}</strong></div><div><span>空间面积</span><strong>{{ areaText(selectedDetail.space.zone, selectedDetail.space.preview) }}</strong></div></div></template>
      <template v-else-if="selectedDetail.kind === 'products'"><div class="drawer-product-list"><button v-for="module in selectedDetail.space.modules" :key="module.key" type="button" class="drawer-product" @click="openDetail({ kind: 'module', space: selectedDetail.space, module })"><span class="drawer-product-art"><ProductImagePreview v-if="module.product?.imageUrl" :src="productImageUrl(module.product)" :alt="module.label" size="small" /><span v-else class="product-no-image">无图</span></span><span class="drawer-product-copy"><strong>{{ module.label }}</strong><small>{{ module.product?.variant || '未绑定商品规格' }}</small></span><span class="drawer-product-qty">× {{ module.qty }}</span><AppIcon name="arrowRight" size="3" /></button></div><div class="drawer-total"><span>空间参考金额</span><strong>{{ referenceAmount(selectedDetail.space.total, selectedDetail.space.modules.length > 0) }}</strong></div></template>
      <template v-else-if="selectedDetail.kind === 'module'">
        <ProposalProductDetailContent
          :module="selectedDetail.module"
          :can-edit="canEdit"
          :preview="previewMode"
          :description="moduleProductDescription(selectedDetail.module)"
          :image-url="productImageUrl(selectedDetail.module.product)"
          :dimension="dimensionText(selectedDetail.module.product)"
          :unit-price="!previewMode && selectedDetail.module.catalogVerified && selectedDetail.module.product?.projectPriced
            ? referenceAmount(selectedDetail.module.product.price, true) : undefined"
          :price-label="user?.factorySales ? '出厂单价' : '项目单价'"
          :subtotal="referenceAmount(moduleTotal(selectedDetail.module), true)"
          v-model:quantity-input="quantityInput"
          :quantity-saving="quantitySaving"
          :quantity-error="quantityError"
          @save="saveQuantity(selectedDetail.module, $event)"
          @clear-error="quantityError = ''"
        />
      </template>
      <template v-else-if="selectedDetail.kind === 'render'">
        <div class="render-tabs" data-testid="proposal-render-tabs">
          <button type="button" :class="{ active: renderTab === 'model' }" data-testid="proposal-render-tab-model" @click="renderTab = 'model'">3D 交互</button>
          <button type="button" :class="{ active: renderTab === 'ai' }" data-testid="proposal-render-tab-ai" @click="renderTab = 'ai'">AI 效果图</button>
          <button type="button" :class="{ active: renderTab === 'layout' }" data-testid="proposal-render-tab-layout" @click="renderTab = 'layout'">2D 布局</button>
        </div>
        <template v-if="renderTab === 'model'">
          <div v-if="selectedDetail.space.zone && !selectedDetail.space.preview" class="proposal-3d-host" data-testid="proposal-3d-view">
            <OfficeCanvasWhiteModelPreview v-model:show="modelViewerShow" :zone-id="selectedDetail.space.zoneId" readonly inline @locate="onLocateFromProposal" />
          </div>
          <p v-else class="drawer-hint">演示或未绑定空间的条目没有真实设计几何，无法查看交互式 3D 场景。</p>
        </template>
        <template v-else-if="renderTab === 'layout'">
          <p class="layout-detail-hint">当前空间的真实排版几何 · 与无限画布同一份数据</p>
          <div class="layout-plan-detail"><OfficeCanvasLayoutPlanPreview :zone="selectedDetail.space.zone" :furniture="selectedDetail.space.layoutObjects" :products="products" /></div>
        </template>
        <template v-else>
          <div v-if="latestRender(selectedDetail.space)?.status === 'SUCCEEDED' && latestRender(selectedDetail.space)?.imageUrl" class="drawer-render drawer-render-image"><img :src="assetUrl(latestRender(selectedDetail.space)?.imageUrl)" :alt="`${selectedDetail.space.name}效果图`"><span>{{ latestRender(selectedDetail.space)?.decoration ? '软装概念图' : '真实生成结果' }} · {{ latestRender(selectedDetail.space)?.sourceType === 'whiteModelView' ? '白模视角引导' : latestRender(selectedDetail.space)?.view === 'INTERIOR' ? '室内透视' : '鸟瞰' }}</span></div>
          <div v-else class="drawer-render"><span>CONCEPT PREVIEW</span><strong>{{ renderStatus(latestRender(selectedDetail.space)) }}</strong><p>{{ latestRender(selectedDetail.space)?.errorMessage || '该空间尚未生成效果图；生成后会在这里显示真实结果，并绑定当前家具快照。' }}</p></div>
        </template>
        <button type="button" class="proposal-primary full" @click="closeDetail">返回方案确认</button>
      </template>
      <template v-else>
        <label class="comment-editor">客户批注</label>
        <ProposalCustomerCommentEditor
          :key="selectedDetail.space.zoneId"
          ref="commentEditor"
          v-model="commentDraft"
          :products="commentProducts"
          :disabled="currentCommentSaving || !canEdit || previewMode || !selectedDetail.space.zone"
          @open-product="openCommentProduct"
        />
        <p class="drawer-hint">批注会和空间一起进入方案快照，便于后续复核。</p>
        <p v-if="commentError" class="comment-save-error" role="alert">{{ commentError }}</p>
        <button v-if="canEdit && selectedDetail.space.zone && !previewMode" type="button" class="proposal-primary full" data-testid="proposal-comment-save" :disabled="commentSaving || workspace.switching" @click="saveCustomerComment">{{ currentCommentSaving ? '保存中…' : commentSaving ? '等待上一条批注保存…' : '保存批注' }}</button>
      </template>
    </aside></div>
    <div v-if="selectedReferenceProduct" class="detail-backdrop reference-product-backdrop" data-testid="proposal-reference-product-detail" @click.self="closeReferenceProduct">
      <aside class="detail-drawer" role="dialog" aria-modal="true" :aria-label="selectedReferenceProduct.module.label">
        <div class="detail-header">
          <div><span class="section-kicker">{{ selectedReferenceProduct.space.category }} · {{ selectedReferenceProduct.space.name }}</span><h2>{{ selectedReferenceProduct.module.label }}</h2></div>
          <button type="button" class="detail-close" aria-label="关闭商品详情" data-testid="proposal-reference-product-close" @click="closeReferenceProduct"><AppIcon name="close" size="5" /></button>
        </div>
        <ProposalProductDetailContent
          :module="selectedReferenceProduct.module"
          :can-edit="canEdit"
          :preview="previewMode"
          :description="moduleProductDescription(selectedReferenceProduct.module)"
          :image-url="productImageUrl(selectedReferenceProduct.module.product)"
          :dimension="dimensionText(selectedReferenceProduct.module.product)"
          :subtotal="referenceAmount(moduleTotal(selectedReferenceProduct.module), true)"
          v-model:quantity-input="quantityInput"
          :quantity-saving="quantitySaving"
          :quantity-error="quantityError"
          @save="saveQuantity(selectedReferenceProduct.module, $event)"
          @clear-error="quantityError = ''"
        />
      </aside>
    </div>
    <div v-if="precheckModalOpen" class="detail-backdrop" data-testid="proposal-precheck-modal" @click.self="precheckModalOpen = false"><aside class="detail-drawer precheck-dialog" role="dialog" aria-modal="true" aria-label="方案确认前待处理"><div class="detail-header"><div><span class="section-kicker">方案确认前待处理</span><h2>{{ precheckIssues.length }} 个空间需要先处理</h2></div><button type="button" class="detail-close" aria-label="关闭" @click="precheckModalOpen = false"><AppIcon name="close" size="5" /></button></div><p class="drawer-hint">以下空间存在待处理事项，完成后才能确认方案；点击条目跳转到对应空间。</p><ul class="precheck-issue-list"><li v-for="issue in precheckIssues" :key="issue.key"><button type="button" class="precheck-issue" @click="goToPrecheckIssue(issue)"><span class="precheck-issue-tag">{{ issue.kindLabel }}</span><span class="precheck-issue-copy"><strong>{{ issue.zoneName }}</strong><small>{{ issue.description }}</small></span><AppIcon name="arrowRight" size="3" /></button></li></ul></aside></div>
  </div>
</template>

<style scoped>
.space-row + .space-detail-board {
  margin-bottom: .5rem;
  border: 1px solid var(--color-accent-line);
  border-top: 0;
}

.group-workbench {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 14px;
  align-items: stretch;
}

.group-detail-pane {
  min-width: 0;
  padding: 14px 14px 12px;
  border: 1px solid var(--color-line);
  border-radius: 13px;
  background: #fff;
}

.active-group-summary {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding: 0 2px 12px;
  border-bottom: 1px solid var(--color-line);
}

.active-group-summary h2 {
  margin: 0;
  font-size: 19px;
  font-weight: 800;
  letter-spacing: -.02em;
}

.active-group-summary p {
  margin: 5px 0 0;
  color: #8b8390;
  font-size: 10px;
}

.active-group-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.active-group-actions .group-confirm-button {
  margin: 0;
  padding: 7px 10px;
}

.group-detail-empty {
  padding: 48px 18px;
  color: #9b9289;
  font-size: 12px;
  text-align: center;
}

.space-detail-board {
  padding: 12px 2px 2px;
}

@media (max-width: 1100px) {
  .group-workbench {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 700px) {
  .active-group-summary {
    align-items: flex-start;
    flex-direction: column;
  }

  .active-group-actions {
    justify-content: flex-start;
  }
}

.proposal-state-error{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 5px 10px;padding:9px 11px;border:1px solid #ead9ad;border-radius:8px;background:#fffaf0;color:#8a6729;font-size:10px;line-height:1.6}
.proposal-state-retry{flex:none;padding:4px 10px;border:1px solid #d9bd7b;border-radius:6px;background:#fff;color:#7b5a20;font:inherit;font-weight:700;cursor:pointer}
.proposal-state-retry:hover{background:#fbf1dc}

.proposal-selection {
  margin: 0 0 12px;
  border: 1px solid var(--color-accent-line);
  background: var(--color-accent-tint);
  color: var(--color-ink);
}

.proposal-selection summary {
  padding: 10px 14px;
  color: var(--color-accent-ink);
  font-size: .85rem;
  font-weight: 650;
}

.proposal-selection-list {
  display: grid;
  gap: 1px;
  background: var(--color-line);
  border-top: 1px solid var(--color-line);
}

.proposal-selection-list > li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: .5rem 1rem;
  padding: 10px 14px;
  background: white;
  color: var(--color-muted);
  font-size: .8rem;
  line-height: 1.5;
}

.proposal-selection-list strong {
  color: var(--color-ink);
}

.proposal-page{display:flex;flex-direction:column;gap:0;min-height:100%;color:#332f2a}.proposal-heading{display:flex;justify-content:space-between;gap:24px;align-items:flex-end;padding-left:28px;margin-top:12px}.proposal-title-line{display:flex;align-items:center;gap:9px}.proposal-heading h1{font-size:24px;font-weight:800;letter-spacing:-.04em}.proposal-heading p{font-size:12px;color:#958d84;margin-top:6px}.proposal-file{font-size:11px;color:#8d7c68;background:var(--color-accent-tint);border:1px solid var(--color-line);border-radius:6px;padding:5px 9px}.heading-status{display:flex;align-items:center;gap:7px;color:#a47745;font-size:11px;font-weight:700}.heading-status>span{width:8px;height:8px;border-radius:50%;background:#dda94a}.preview-banner{display:flex;gap:8px;align-items:center;padding:10px 13px;border:1px solid #e4d4bc;background:#fbf5ec;color:#8e704f;border-radius:10px;font-size:11px}.proposal-layout{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:0;align-items:start}.proposal-main{min-width:0;display:flex;flex-direction:column;gap:0}.proposal-overview-card,.group-list,.aside-card{background:#fff;border:1px solid var(--color-line);border-radius:16px;box-shadow:0 12px 30px rgba(82,58,35,.045)}.proposal-overview-card{padding:20px}.section-title-row,.group-list-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.section-kicker{display:block;color:#aa7d50;letter-spacing:.16em;font-size:9px;font-weight:800;margin-bottom:4px}.section-title-row h2,.group-list-heading h2{font-size:18px;font-weight:800;letter-spacing:-.02em}.section-help{font-size:11px;color:#958d84;line-height:1.7;margin-top:7px}.prototype-tag{display:flex;gap:5px;align-items:center;color:#5a8eb8;background:#edf6ff;border-radius:5px;padding:5px 8px;font-size:10px;white-space:nowrap}.overview-metrics{display:grid;grid-template-columns:1fr 1fr 1.35fr;gap:10px;margin-top:18px}.overview-metrics>div{background:#faf8f5;border-radius:11px;padding:13px 15px}.overview-metrics span,.overview-metrics small{display:block;color:#948b82;font-size:10px}.overview-metrics strong{display:block;font-size:23px;line-height:1.15;margin:8px 0 5px;letter-spacing:-.04em}.overview-metrics .accent strong{color:var(--color-accent-ink)}.group-list{padding:20px}.group-list-heading{align-items:end;margin-bottom:12px}.group-list-heading>span{font-size:11px;color:#9b9289}.group-card{border:1px solid var(--color-line);border-radius:12px;overflow:hidden;margin-top:12px;background:#fff}.group-card.collapsed{background:var(--color-bg)}.group-header{display:grid;grid-template-columns:38px auto 20px minmax(0,1fr) auto;align-items:center;gap:9px;width:100%;padding:13px 15px;text-align:left;background:var(--color-bg)}.group-header:hover{background:var(--color-accent-tint)}.floor-badge{display:grid;place-items:center;width:30px;height:30px;border-radius:6px;background:var(--color-accent);color:#fff;font-size:11px;font-weight:800}.group-name{display:inline-flex;align-items:center;min-width:100px;padding:6px 14px;border-radius:8px;background:#d7d7d7;color:#3f3b36;font-size:13px;font-weight:800}.group-chevron{color:#8f877e;font-size:11px}.group-meta{font-size:11px;color:#6d6258}.group-meta i{font-style:normal;color:#b2a79c;margin:0 5px}.group-status,.space-row-status,.space-detail-status{display:flex;align-items:center;gap:5px;font-size:10px;font-weight:800;white-space:nowrap}.group-status>span,.space-row-status>span,.space-detail-status>span{width:8px;height:8px;border-radius:50%;background:#dda94a}.is-confirmed{color:#438064}.is-confirmed>span{background:#65b38b}.is-pending{color:#a3783d}.group-body{padding:0 12px 12px}.space-rows{display:flex;flex-direction:column;gap:5px;padding:10px 0 8px;border-bottom:1px solid var(--color-line)}.space-row{display:grid;grid-template-columns:20px minmax(130px,1.4fr) .8fr .9fr .8fr auto;align-items:center;gap:10px;width:100%;padding:9px 10px;border:1px solid transparent;border-radius:8px;text-align:left;font-size:11px;color:#6e655d}.space-row:hover,.space-row.active{background:var(--color-accent-tint);border-color:var(--color-accent-line)}.space-row strong{font-size:12px;color:#403932}.space-row-chevron{color:var(--color-accent-ink)}.space-row-status{justify-self:end}.space-detail-board{padding:15px 4px 2px}.space-detail-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:15px;padding:0 5px 12px}.space-detail-heading h3{font-size:16px;font-weight:800}.space-detail-heading p{font-size:10px;color:#968c82;margin-top:4px}.space-detail-status{padding:7px 10px;border-radius:8px;border:1px solid var(--color-line);background:#fff}.space-modules{display:grid;grid-template-columns:1.05fr 1.15fr 1.15fr 1fr .9fr;gap:0;border-top:1px solid var(--color-line);border-bottom:1px solid var(--color-line)}.space-module{min-width:0;text-align:left;padding:12px 10px;border-right:1px solid var(--color-line);transition:background .16s,transform .16s}.space-module:last-child{border-right:0}.space-module:hover{background:var(--color-bg);transform:translateY(-1px)}.module-label{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;color:#5b5148}.module-label>span:nth-child(2){flex:1}.module-label>svg{color:#ad9a89}.module-icon{width:24px;height:24px;border-radius:7px;display:grid;place-items:center}.module-icon.blue{background:#e4f0fb;color:#4d83b4}.module-icon.sand{background:#f4eadc;color:#a87542}.module-icon.green{background:#e4f1e9;color:#4e8a6c}.module-icon.purple{background:#eee7f7;color:#8167ad}.module-icon.yellow{background:#fbf0ce;color:#ad8330}.space-module p{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;font-size:10px;line-height:1.65;color:#877d73;margin-top:10px;min-height:48px}.space-module small,.module-foot small{display:block;color:#ad9f93;font-size:9px;margin-top:8px}.layout-thumb{height:76px;margin-top:10px;border-radius:8px;overflow:hidden;background:#f7f2ea}.layout-thumb img{display:block;width:100%;height:100%;object-fit:contain}.layout-thumb svg{display:block;width:100%;height:100%}.layout-empty{height:100%;display:grid;place-items:center;color:#a3988d;font-size:10px}.module-foot{display:flex;justify-content:space-between;gap:5px;align-items:end;margin-top:8px;font-size:10px;color:#6d6258}.module-foot small{margin:0;white-space:nowrap}.product-strip{display:flex;gap:5px;margin-top:16px;min-height:34px;align-items:center}.product-thumb{display:grid;place-items:center;width:31px;height:31px;border-radius:7px;background:#f1e9df;color:#ae9172;overflow:hidden}.product-thumb :deep(svg){width:23px;height:23px}.product-thumb :deep(.relative){width:100%;height:100%}.product-no-image{font-size:9px;color:#a89b8e;white-space:nowrap}.product-more{font-size:10px;color:#9b8d80}.render-thumb{height:76px;margin-top:10px;border-radius:8px;background:linear-gradient(135deg,#e4d9cc,#a8866b 52%,#413d39);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;letter-spacing:.12em;text-shadow:0 1px 2px #0008;overflow:hidden}.render-thumb img{display:block;width:100%;height:100%;object-fit:cover}.render-thumb span{font-size:10px}.render-thumb b{font-size:18px;margin-top:4px}.comment-module{background:#fffbeb}.proposal-aside{min-width:0}.sticky-card{position:sticky;top:0;padding:18px;display:flex;flex-direction:column;gap:11px}.aside-title{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:800}.aside-title.small{font-size:12px}.aside-summary{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#8d8379;padding:4px 0}.aside-summary strong{font-size:12px;color:#4e4741}.aside-summary .price{font-size:18px;color:var(--color-accent-ink)}.aside-divider{height:1px;background:var(--color-line);margin:3px 0}.confirm-state{display:flex;gap:9px;padding:11px;border-radius:10px;background:#fbf5ec}.confirm-state.confirmed{background:#eef8f1}.state-dot{width:9px;height:9px;border-radius:50%;background:#dda94a;margin-top:4px;flex:none}.confirm-state.confirmed .state-dot{background:#58a87d}.confirm-state strong{font-size:11px}.confirm-state p{font-size:10px;color:#91867c;margin-top:4px;line-height:1.5}.proposal-primary,.proposal-secondary{display:flex;justify-content:center;align-items:center;gap:6px;border-radius:8px;padding:10px 12px;font-size:11px;font-weight:700;transition:background .16s,transform .16s}.proposal-primary{background:var(--color-accent);color:#fff}.proposal-primary:hover{background:var(--color-accent-ink);transform:translateY(-1px)}.proposal-secondary{border:1px solid var(--color-line);color:#72675c;background:#fff}.proposal-secondary:hover{background:var(--color-bg)}.proposal-primary.full,.proposal-secondary.full{width:100%}.proposal-empty{flex:1;min-height:430px;display:grid;place-items:center;text-align:center;background:#fff;border:1px solid var(--color-line);border-radius:16px;padding:40px}.proposal-empty-icon{width:60px;height:60px;display:grid;place-items:center;background:var(--color-accent-tint);color:var(--color-accent);border-radius:16px;margin:0 auto 14px}.proposal-empty h2{font-size:18px;font-weight:800}.proposal-empty p{font-size:12px;color:#958d84;margin:8px 0 18px}.proposal-toast{position:fixed;right:26px;bottom:26px;z-index:100;background:#382f28;color:#fff;border-radius:9px;padding:11px 15px;font-size:11px;box-shadow:0 12px 28px #0002}.detail-backdrop{position:fixed;inset:0;z-index:90;background:#2c241c55;display:flex;justify-content:flex-end}.detail-drawer{width:min(520px,94vw);height:100%;overflow:auto;background:#fff;padding:24px;box-shadow:-18px 0 45px #0002}.detail-header{display:flex;justify-content:space-between;gap:15px;margin-bottom:0px}.detail-header h2{font-size:21px;font-weight:800}.detail-close{width:32px;height:32px;display:grid;place-items:center;border-radius:8px;color:#81776c}.detail-close:hover{background:#f6f1eb}.detail-hero{display:flex;gap:12px;align-items:center;padding:16px;border-radius:12px}.detail-hero.blue{background:#edf5fc;color:#467eae}.detail-hero strong,.detail-hero span{display:block}.detail-hero strong{font-size:14px;color:#4d433b}.detail-hero span{font-size:11px;color:#8c8177;margin-top:5px}.detail-list{display:flex;flex-direction:column;margin-top:18px}.detail-list>div{display:grid;grid-template-columns:90px minmax(0,1fr);gap:10px;border-bottom:1px solid var(--color-line);padding:13px 0;font-size:12px}.detail-list dt{color:#968b81}.detail-list dd{color:#514943;line-height:1.7}.drawer-layout{background:#faf7f2;border-radius:12px;padding:10px}.drawer-layout img,.drawer-layout svg{display:block;width:100%;max-height:520px;height:auto;object-fit:contain}.detail-stat-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}.detail-stat-grid>div{background:#faf8f5;border-radius:10px;padding:13px}.detail-stat-grid span{display:block;color:#948b82;font-size:10px}.detail-stat-grid strong{display:block;font-size:18px;margin-top:7px}.drawer-product-list{display:flex;flex-direction:column;gap:8px}.drawer-product{width:100%;display:flex;align-items:center;gap:9px;padding:10px;border:1px solid var(--color-line);border-radius:10px;text-align:left}.drawer-product:hover{background:#faf7f2;border-color:#d8c4ad}.drawer-product-art{width:38px;height:38px;border-radius:8px;background:#f1e9df;display:grid;place-items:center;overflow:hidden}.drawer-product-art :deep(svg){width:27px;height:27px}.drawer-product-art :deep(.relative){width:100%;height:100%}.drawer-product-copy{flex:1;min-width:0}.drawer-product-copy strong,.drawer-product-copy small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.drawer-product-copy strong{font-size:11px}.drawer-product-copy small{font-size:10px;color:#958b82;margin-top:4px}.drawer-product-qty{font-size:11px;color:#887c70}.drawer-total{display:flex;justify-content:space-between;border-top:1px solid #ece5dc;margin-top:16px;padding-top:14px;font-size:12px}.drawer-total strong,.detail-price{color:var(--color-accent-ink);font-size:17px;font-weight:800}.detail-product-hero{display:flex;gap:13px;padding:14px;background:#faf7f2;border-radius:12px}.large-product-art{width:58px;height:58px;display:grid;place-items:center;background:#f0e5d7;border-radius:10px;overflow:hidden}.large-product-art :deep(svg){width:42px;height:42px}.large-product-art :deep(.relative){width:100%;height:100%}.detail-product-hero h3{font-size:16px;font-weight:800}.detail-product-hero p{font-size:11px;color:#8f857b;line-height:1.6;margin-top:5px}.qty-control{display:flex;align-items:center;gap:12px}.qty-control button{width:26px;height:26px;border:1px solid #e3dbd1;border-radius:6px;color:#9a704c}.drawer-render{min-height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;border-radius:14px;background:linear-gradient(135deg,#ece0d2,#a48268 55%,#363331);color:#fff;padding:30px}.drawer-render img{display:block;width:100%;max-height:430px;object-fit:contain;border-radius:10px}.drawer-render-image{gap:12px}.drawer-render span{font-size:10px;letter-spacing:.2em}.drawer-render strong{font-size:21px;margin-top:13px}.drawer-render p{max-width:280px;font-size:11px;line-height:1.7;color:#f0e6db;margin-top:10px}.comment-editor{display:flex;flex-direction:column;gap:8px;font-size:12px;font-weight:700}.comment-editor textarea{width:100%;resize:vertical;border:1px solid #e1d9cf;border-radius:9px;padding:11px;font:inherit;font-size:12px;font-weight:400;line-height:1.7}.drawer-hint{font-size:11px;color:#968c82;line-height:1.7;margin:12px 0 18px}@media(max-width:1100px){.proposal-heading{align-items:flex-start;flex-direction:column}.proposal-layout{grid-template-columns:minmax(0,1fr)}.proposal-aside{order:-1}.sticky-card{position:static}.group-header{grid-template-columns:34px auto 18px 1fr auto}.group-meta{font-size:10px}.space-modules{grid-template-columns:repeat(2,minmax(0,1fr))}.space-module:nth-child(2n){border-right:0}.space-module:nth-child(n+3){border-top:1px solid var(--color-line)}}@media(max-width:700px){.proposal-page{gap:0}.proposal-heading h1{font-size:21px}.group-header{grid-template-columns:30px 1fr 16px auto}.group-meta{grid-column:2 / -1}.space-row{grid-template-columns:18px 1fr auto}.space-row>span:nth-child(3),.space-row>span:nth-child(4),.space-row>span:nth-child(5){display:none}.space-modules{grid-template-columns:1fr}.space-module{border-right:0;border-bottom:1px solid var(--color-line)}.space-module:last-child{border-bottom:0}.space-module:nth-child(n+3){border-top:0}.detail-drawer{padding:18px}}
.qty-control .qty-input {
  width: 96px;
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid var(--color-line);
  border-radius: 4px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.qty-control .qty-input:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 1px;
}

.qty-control .qty-save {
  width: auto;
  padding: 0 8px;
}

.qty-control button:disabled {
  opacity: .5;
}

.qty-hint, .qty-error {
  margin-top: 5px;
  font-size: 11px;
}

.qty-hint { color: var(--color-muted); }
.qty-error { color: #b91c1c; }

/* Preset confirmation board: five columns matching the reference layout. */
.proposal-toast{display:flex;align-items:center;gap:14px;max-width:min(560px,calc(100vw - 52px))}
.proposal-toast>span{flex:1;min-width:0}
.proposal-toast-action{flex:none;border:1px solid #ffffff55;background:#ffffff18;color:#fff;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap}
.proposal-toast-action:hover{background:#ffffff30}
.preset-space-board{display:grid;grid-template-columns:minmax(135px,1.05fr) minmax(150px,1.1fr) minmax(245px,1.9fr) minmax(110px,.9fr);min-height:430px;border-top:1px solid var(--color-line);border-bottom:1px solid var(--color-line);overflow:hidden}.preset-space-board:has(.render-panel){grid-template-columns:minmax(135px,1.05fr) minmax(150px,1.1fr) minmax(245px,1.9fr) minmax(130px,1fr) minmax(110px,.9fr)}
.preset-panel{position:relative;display:flex;flex-direction:column;min-width:0;min-height:430px;padding:14px 12px;border:0;border-right:1px solid var(--color-line);text-align:left;font:inherit;color:inherit;overflow:hidden}
.preset-panel:last-child{border-right:0}
.preset-panel-title{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;font-weight:800;line-height:1.3}
.preset-panel-title svg{flex:none;color:currentColor;opacity:.7}
.preset-panel-foot{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin-top:auto;padding-top:12px;font-size:10px;color:#6d6258}
.preset-panel-foot small{font-size:9px;color:#ad9f93;white-space:nowrap}
.requirement-panel{background:#eef6fb;color:#2c6b93;border:1px solid #d7e8f2;border-radius:16px;cursor:pointer}
.requirement-panel:hover{background:#e3eff7}
.requirement-copy{margin-top:18px}
.requirement-copy strong{display:block;font-size:14px;line-height:1.35}
.requirement-copy p{margin-top:12px;font-size:11px;line-height:1.8;color:#5a7c92;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.requirement-scroll{position:relative;flex:1;min-height:190px;margin-top:18px;padding-top:90px;color:#8aa9bc;font-size:10px}
.requirement-scroll i{position:absolute;right:6px;top:30px;width:4px;height:56px;border-radius:999px;background:#9fcbe4}
.layout-panel,.products-panel,.render-panel{background:#fff}
.layout-panel,.comment-panel{cursor:pointer}
.preset-layout-thumb{height:150px;margin-top:12px;border-radius:8px}
.layout-room-label{display:flex;justify-content:space-between;gap:8px;margin-top:10px;font-size:10px;line-height:1.4}
.layout-room-label strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.layout-room-label span{color:#8d8379;white-space:nowrap}

.products-panel{padding-right:10px}
.product-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 8px;margin-top:12px;align-content:start}
.product-tile{display:block;min-width:0;padding:0;border:0;background:transparent;text-align:center;font:inherit;color:inherit;cursor:pointer}
.product-tile:hover .product-image-tile{outline:2px solid #d7b48f;outline-offset:1px}
.product-image-tile{display:grid;place-items:center;height:72px;border-radius:4px;background:#111;overflow:hidden}
.product-image-tile :deep(.relative){width:100%;height:100%;background:#fff}
.product-image-tile :deep(img){width:100%;height:100%;object-fit:contain}
.product-image-tile .product-no-image{color:#fff}
.product-tile-caption{display:flex;justify-content:space-between;gap:4px;margin-top:5px;font-size:9px;line-height:1.3}
.product-tile-caption strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.product-tile-caption span{white-space:nowrap;color:#6d6258}
.product-grid-empty{margin-top:14px;padding:24px 8px;text-align:center;color:#a3988d;font-size:10px;border:1px dashed #ded5ca;border-radius:8px}
.render-stack{display:flex;flex-direction:column;gap:12px;margin-top:12px}
.render-slot{height:92px;padding:0;border:0;border-radius:4px;overflow:hidden;background:#111;color:#fff;font:inherit;cursor:pointer}
.render-slot:hover{outline:2px solid #d7b48f;outline-offset:1px}
.render-slot img{display:block;width:100%;height:100%;object-fit:cover}
.render-slot span{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;font-size:10px}
.render-slot small{margin-top:5px;color:#cfcfcf;font-size:9px}
.comment-panel{background:#fdf9e7;color:#7a6420;border:1px solid #f0e6bf}
.comment-panel:hover{background:#faf2d3}
.comment-copy{flex:1;min-height:280px;margin-top:18px}
.comment-copy p{font-size:11px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere}
.comment-mention-preview{color:#7c3aed;text-decoration:underline;text-underline-offset:2px}
.comment-save-error{margin:0 0 12px;color:#b42318;font-size:11px;line-height:1.6}
.reference-product-backdrop{z-index:110}
@media(max-width:1100px){.preset-space-board{grid-template-columns:repeat(4,minmax(220px,1fr));overflow-x:auto;overflow-y:hidden}.preset-space-board:has(.render-panel){grid-template-columns:repeat(5,minmax(220px,1fr))}.preset-panel{min-height:410px}.product-grid{grid-template-columns:repeat(4,minmax(42px,1fr))}}
@media(max-width:700px){.preset-space-board,.preset-space-board:has(.render-panel){grid-template-columns:1fr;overflow:visible}.preset-panel{min-height:270px;border-right:0;border-bottom:1px solid var(--color-line)}.preset-panel:last-child{border-bottom:0}.requirement-scroll{min-height:110px}.comment-copy{min-height:120px}.preset-layout-thumb{height:180px}}
/* Confirmation controls and compact detail modal. */
.group-header-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:stretch;border-bottom:1px solid var(--color-line);background:var(--color-bg)}
.group-header-row .group-header{border:0;border-radius:0}
.group-confirm-button,.space-confirm-button{display:inline-flex;align-items:center;justify-content:center;gap:5px;border:1px solid var(--color-line);border-radius:8px;background:#fff;color:#a3783d;font-size:10px;font-weight:800;white-space:nowrap;cursor:pointer}
.group-confirm-button{align-self:center;margin:0 12px 0 4px;padding:7px 10px}
.space-detail-actions{display:flex;align-items:center;gap:7px}
.space-confirm-button{padding:7px 10px;background:var(--color-accent);border-color:var(--color-accent);color:#fff}
.group-confirm-button:not(:disabled):hover,.space-confirm-button:hover{background:var(--color-accent-ink);border-color:var(--color-accent-ink);color:#fff}
.group-confirm-button.is-confirmed,.space-confirm-button:disabled{background:#eef8f1;border-color:#cfe6d8;color:#438064;cursor:default}
.group-confirm-button:disabled{cursor:default}
.group-confirm-button.is-pending:disabled{opacity:.55}
.detail-backdrop{align-items:center;justify-content:center;padding:24px;background:rgba(44,36,28,.38);backdrop-filter:blur(2px)}
.detail-drawer{width:min(560px,calc(100vw - 48px));height:auto;max-height:calc(100dvh - 48px);overflow:auto;border-radius:18px;padding:22px;box-shadow:0 24px 70px rgba(44,36,28,.24)}
@media(max-width:700px){.group-header-row{grid-template-columns:minmax(0,1fr)}.group-confirm-button{margin:0 12px 10px;min-height:32px}.space-detail-heading{flex-direction:column}.space-detail-actions{width:100%;justify-content:flex-start;flex-wrap:wrap}.detail-backdrop{padding:12px}.detail-drawer{width:calc(100vw - 24px);max-height:calc(100dvh - 24px);padding:18px}}
/* Give product imagery more room while keeping the compact five-column board. */
.product-image-tile{height:86px}
.large-product-art{width:82px;height:82px;flex:none}
.large-product-art :deep(svg){width:58px;height:58px}
.detail-product-hero{gap:16px;padding:16px}
.layout-detail-dialog{width:min(1100px,calc(100vw - 48px))}
.layout-plan-detail{height:min(65dvh,700px);min-height:240px;border:1px solid var(--color-line);border-radius:12px;overflow:hidden}
.layout-detail-hint{font-size:12px;color:#968c82;margin-bottom:12px}
/* 效果图详情三页签：3D 交互 / AI 概念图 / 2D 布局 */
.render-tabs{display:flex;gap:6px;margin-bottom:14px;border-bottom:1px solid var(--color-line);padding-bottom:10px}
.render-tabs button{border:1px solid var(--color-line);border-radius:8px;background:#fff;color:#72675c;font-size:11px;font-weight:700;padding:7px 14px}
.render-tabs button.active{background:var(--color-accent);border-color:var(--color-accent);color:#fff}
.proposal-3d-host{height:min(62dvh,640px);min-height:360px;border:1px solid var(--color-line);border-radius:12px;overflow:hidden;margin-bottom:14px}
.heading-status.is-confirmed { color: var(--color-green); }
.heading-status.is-confirmed span { background: var(--color-green); }
/* 确认方案阻塞项弹窗：限高 + 列表内部滚动，避免空间过多撑高弹窗。 */
.precheck-dialog{width:min(520px,calc(100vw - 48px));max-height:calc(100dvh - 48px);display:flex;flex-direction:column}
.precheck-issue-list{margin-top:4px;max-height:min(52dvh,420px);overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px}
.precheck-issue{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border:1px solid var(--color-line);border-radius:10px;background:#fff;text-align:left;font:inherit;color:inherit;cursor:pointer}
.precheck-issue:hover{background:var(--color-accent-tint);border-color:var(--color-accent-line)}
.precheck-issue-tag{flex:none;font-size:10px;font-weight:800;color:#a3783d;background:#fbf5ec;border:1px solid #e4d4bc;border-radius:6px;padding:3px 7px;white-space:nowrap}
.precheck-issue-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.precheck-issue-copy strong{font-size:12px;color:#403932;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.precheck-issue-copy small{font-size:10px;color:#958d84}
/* 空间级 Plan A/B/C 方案切换：样式对齐 canvas 产品方案视图的 scheme-versions。 */
.proposal-scheme-versions{display:flex;gap:.25rem;align-items:center}
.proposal-scheme-versions button{border:1px solid var(--color-accent-line);border-radius:8px;background:#fff;color:#72675c;font-size:.72rem;font-weight:600;padding:7px 10px;cursor:pointer}
.proposal-scheme-versions button[aria-pressed=true]{background:var(--color-accent);border-color:var(--color-accent);color:#fff}
.proposal-scheme-versions button:disabled{opacity:.45;cursor:default}
/* 方案选择确认锁定后：当前选中的 Plan 保持选中样式，另一个禁用变淡 */
.proposal-scheme-versions button[aria-pressed=true]:disabled{opacity:1}
.proposal-scheme-versions .scheme-choice-confirm{background:var(--color-accent);border-color:var(--color-accent);color:#fff}
.proposal-scheme-versions .scheme-choice-confirm:disabled{opacity:.45}
.proposal-scheme-versions .scheme-choice-cancel{border-color:var(--color-line);color:#a3783d}
/* 待确认方案横幅：Plan A/B/C 家具对比 */
.scheme-choice-space{min-width:140px}
.scheme-choice-plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;flex:1;min-width:min(480px,100%)}
.scheme-choice-plan{border:1px solid var(--color-line);border-radius:8px;padding:8px 10px;background:var(--color-bg)}
.scheme-choice-plan>strong{font-size:11px;color:var(--color-accent-ink)}
.scheme-choice-plan>span{display:block;font-size:10px;color:#958d84;margin-top:2px}
.scheme-choice-plan ul{margin-top:4px;display:flex;flex-direction:column;gap:1px;font-size:10px;color:#6e655d}
/* 历史楼层小计的数据口径说明 */
.aside-quote-hint { font-size: 10px; color: #a89b8e; margin: -7px 0 0; text-align: right; }
/* 含缺价行时报价不完整，红色提示 */
.aside-quote-hint.incomplete { color: #b91c1c; }
</style>
