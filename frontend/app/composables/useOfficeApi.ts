import type { CanvasStructureChange, CanvasStructureRestore } from '~/types/workspace'
import type { ModuleRecommendation, ModuleRecommendationRequest, ModuleProductSelection, ModuleStyleRecommendationRequest } from '~/types/moduleRecommendation'
import type { LayoutReferenceLegendHint, LayoutReferenceMark, LayoutReferenceSpaceContext } from '~/types/layoutPlanning'
import type { OfficeObject, CartItem, CustomerComment, Product, ProjectFile, ProjectQuotationPreview, QuotationPricingMode, ProjectQuotationRecord, ProjectQuotationLatest, ProjectQuotationMatch, ConfirmQuotationRequest } from '~/types/office'
import type { CatalogBrowseFacets, CatalogBrowsePage, CatalogCapabilities, CatalogProductFilters, CatalogProductPage, ImportedProduct, ProductDetail } from '~/types/imported-products'
import { FILTER_KEYS } from '~/utils/productFilter'
import { localProductId } from '~/utils/catalogProductReference'
import type { ProposalCsvTable } from '~/utils/proposalCsv'
import type { FavoriteFolder, FavoriteItemTags, FavoriteTagItemType, ProjectFavoriteState } from '~/types/favorites'
import type { WorkspaceType } from '~/utils/workspaceType'
import type { RenderModelOptions } from '~/types/renderPreview'
import type { BundleItem, ProductBundle, ProductBundleFavoriteScope, ProductBundleFavoriteState, ProductBundleRender, ProposalConfirmation, RoomProductPreview, RoomSchemeResult, RoomSchemeSlots, RoomSchemeState, SchemeProductTargetPreview, SchemeSlot, SchemeVersion } from '~/types/productScheme'
import type { ProductCanvasContext } from '~/types/productCanvas'
import type {
  LocalProductInput, LocalProductCatalogItem, LocalProductDetail, LocalProductWorkbookPreview,
  AdminLocalProductImportDetail, LocalProductImportDetail, LocalProductImportRecord,
  LocalProductCapacity, LocalProductPage, LocalProductShelfItem, LocalProductShelfResult,
  WorkbookCategoryItem, WorkbookFieldColumns, WorkbookMappingSelection, WorkbookMaterialSuggestion,
} from '~/types/local-products'

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8082'

interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

interface CanvasDto {
  canvasId: number
  canvasVersion: string
  projectId: string
  revision: number
  schemeToken?: string | null
  mode: 'overview' | 'design'
  designZoneId: string | null
  objects: OfficeObject[]
  files: ProjectFile[]
  blank: boolean
}

type CartDto = Omit<CartItem, 'id'> & { lineId: string }

function cartItem({ lineId, ...row }: CartDto): CartItem {
  return { id: lineId, ...row }
}

interface SpaceReviewConfirmItem {
  spaceId: string
  canvasRevision: number
  status: 'UNCONFIRMED' | 'CONFIRMED' | 'STALE'
  confirmSource?: 'MANUAL' | 'SYSTEM_AUTO'
  confirmedCanvasRevision?: number
  confirmedByUserId?: string
  confirmedAt?: string
}

interface AdminUserItem {
  userId: string
  username: string
  displayName: string
  role: string
  workspaceId?: string | null
  status: string
  lastLoginAt: string | null
  createdAt: string | null
}

interface AdminSalesperson {
  userId: string
  username: string
  displayName: string
  workspaceId: string | null
  status: string
  dealerWorkspaceIds: string[]
}

interface WorkspaceItem {
  workspaceId: string
  name: string
  workspaceType: WorkspaceType
  ownerUserId: string
  ownerUsername: string
  ownerDisplayName: string
  ownerStatus: string
  dealerSlotNo?: number
  userCount: number
  projectCount: number
  createdAt: string | null
}

export interface WorkspaceUserItem {
  userId: string
  username: string
  displayName: string
  role: string
  source: string | null
  status: string
  productEntryEnabled: boolean
  createdAt: string | null
}

/** 公共库（主项目全库商品）工作区级开关状态。 */
interface SharedCatalogStatus {
  /** 工作区级开关（仅经销商主号可切换，成员跟随） */
  workspaceEnabled: boolean
  /** 当前用户是否经销商主号（可切换工作区级开关） */
  dealer: boolean
  /** 综合可见性（= 工作区级开关） */
  effectiveVisible: boolean
}

interface ProductDto {
  id: string
  name: string
  desc: string
  variant: string
  price: number
  projectPriced?: boolean
  kind: Product['kind']
  uses: string[]
  widthCm: number | null
  depthCm: number | null
  imageUrl?: string
  rspuId?: string
  variantId?: string
  widthMm?: number
  depthMm?: number
  heightMm?: number
  colorPrimaryName?: string
}

function apiUrl(path: string) {
  return `${API_BASE}${path}`
}

async function reconcileUnauthorized(auth: ReturnType<typeof useAuth>, router: ReturnType<typeof useRouter>, isCurrent: () => boolean) {
  if (!isCurrent() || router.currentRoute.value.name === 'login') return
  const verification = await auth.checkSession()
  const route = router.currentRoute.value
  if (!verification.confirmed || !verification.isCurrent() || !isCurrent() || route.name === 'login') return
  const { user } = verification
  const changed = auth.updateSession(user)
  if (user) {
    if (changed) window.location.reload()
    return
  }
  const login = router.resolve({ path: '/login', query: { reason: 'session-expired', redirect: route.fullPath } })
  window.location.replace(login.href)
}

async function request<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>, timeout?: number, onUnauthorized?: () => void, signal?: AbortSignal): Promise<T> {
  const auth = import.meta.client && authEnabled ? useAuth() : null
  const router = auth ? useRouter() : null
  const requestUserId = auth?.user.value?.userId
  const requestGeneration = auth?.sessionGeneration.value ?? 0
  const isRead = method === 'GET' || method === 'HEAD'
  const sameAccount = () => !auth || auth.sessionGeneration.value === requestGeneration

  const requestHeaders = new Headers(headers)
  if (!(body instanceof FormData) && !requestHeaders.has('Content-Type')) requestHeaders.set('Content-Type', 'application/json')
  requestHeaders.delete('X-Office-Expected-User')
  if (requestUserId) requestHeaders.set('X-Office-Expected-User', requestUserId)

  async function dispatch(retryRead: boolean): Promise<T> {
    while (auth?.sessionChangePending.value) {
      if (!isRead) throw new Error('正在核对登录账号，请稍候重试。')
      if (!await auth.waitForSessionChange()) throw new Error('登录会话已变更，请重试。')
    }
    if (!sameAccount()) throw new Error('登录会话已变更，请重试。')
    signal?.throwIfAborted()
    const version = auth?.sessionChangeVersion.value
    const isCurrent = () => !auth || (sameAccount() && !auth.sessionChangePending.value && version === auth.sessionChangeVersion.value)
    const outcome = await $fetch<ApiResponse<T>>(apiUrl(path), {
      method: method as any,
      body: body as any,
      credentials: 'include',
      timeout,
      retry: timeout === undefined ? undefined : 0,
      headers: requestHeaders,
      signal,
    }).then(response => ({ response }), failure => ({ failure }))

    if (!isCurrent()) {
      // 核对同一账号后，仅重新发起一次读取。旧响应和写请求不重放。
      if (retryRead && sameAccount()) return dispatch(false)
      throw new Error('登录会话已变更，请重试。')
    }

    async function handleUnauthorized() {
      onUnauthorized?.()
      if (auth && router) await reconcileUnauthorized(auth, router, isCurrent)
    }

    if ('failure' in outcome) {
      const { failure } = outcome
      if (failure?.statusCode === 401 || failure?.status === 401 || failure?.data?.code === 401) await handleUnauthorized()
      if (failure?.cause?.name === 'TimeoutError' || failure?.name === 'TimeoutError') throw new Error('服务响应超时，请重试')
      throw failure
    }
    const res = outcome.response
    if (res.code === 200) return res.data
    if (res.code === 401) await handleUnauthorized()
    throw Object.assign(new Error(res.message || '请求失败'), { code: res.code })
  }
  return dispatch(isRead)
}

export function requestOfficeApi<T>(method: string, path: string, options: { body?: unknown; signal?: AbortSignal } = {}) {
  return request<T>(method, path, options.body, undefined, undefined, undefined, options.signal)
}

export function useOfficeApi() {
  const activityVersion = useProjectActivityVersion()
  const selectedProjectId = () => useWorkspaceStore().currentFloorId || ''
  const requireProjectId = () => {
    const projectId = selectedProjectId()
    if (!projectId) throw new Error('请先创建或选择项目与楼层')
    return projectId
  }
  function schemeTokenFor(floorId: string) {
    const store = useOfficeStore()
    return store.workspaceId === floorId ? store.schemeToken : null
  }

  async function listLayoutReferenceModels() {
    const response = await $fetch<ApiResponse<{ defaultModel: string; models: string[]; source: string }>>(
      apiUrl(`/api/v1/office/floors/${requireProjectId()}/layout-reference/models`),
      { credentials: 'include' },
    )
    if (response.code !== 200) throw new Error(response.message || '获取参考图识别模型列表失败')
    return response.data
  }

  async function recognizeLayoutReference(image: Blob, analysisId: string, revision: number, hints: LayoutReferenceLegendHint[] = [], spaceContext?: LayoutReferenceSpaceContext, model?: string) {
    const form = new FormData()
    form.set('image', image, image.type === 'image/jpeg' ? 'room.jpg' : 'room.png')
    form.set('analysisId', analysisId)
    form.set('revision', String(revision))
    if (hints.length) form.set('hints', JSON.stringify(hints))
    if (spaceContext) form.set('spaceContext', JSON.stringify(spaceContext))
    if (model) form.set('model', model)
    const response = await $fetch<ApiResponse<LayoutReferenceMark[]>>(apiUrl(`/api/v1/office/floors/${requireProjectId()}/layout-reference/recognize`), {
      method: 'POST', body: form, credentials: 'include',
    })
    if (response.code !== 200) throw new Error(response.message || '原图家具识别失败')
    return response.data
  }

  async function layoutReferenceSource(analysisId: string, revision: number) {
    const projectId = requireProjectId()
    return $fetch<Blob>(apiUrl(`/api/v1/office/floors/${projectId}/layout-reference/source`), {
      query: { analysisId, revision }, credentials: 'include', responseType: 'blob', cache: 'no-store',
    })
  }

  async function loadCanvas(floorId = requireProjectId()) {
    const dto = await request<CanvasDto | null>('GET', `/api/v1/office/projects/${encodeURIComponent(floorId)}/canvas`)
    if (!dto) return null
    return {
      canvasVersion: dto.canvasVersion,
      objects: dto.objects || [],
      files: dto.files || [],
      mode: dto.mode || 'overview',
      designZoneId: dto.designZoneId || null,
      revision: dto.revision || 1,
      schemeToken: dto.schemeToken ?? null,
      blank: dto.blank || false,
    }
  }

  async function saveCanvas(payload: {
    objects: OfficeObject[]
    files: ProjectFile[]
    mode: 'overview' | 'design'
    designZoneId: string | null
    revision: number
    schemeToken?: string | null
    blank: boolean
    clearCart?: boolean
    replaceStructureSpaces?: boolean
    expectedStructureRevision?: number
    restoreStructure?: CanvasStructureRestore
    expectedCanvasRevision?: number
    expectedCanvasVersion?: string
  }, workspaceId?: string): Promise<CanvasDto | null> {
    // 调用方可能传入空字符串（尚未选择项目/楼层），此时回退到当前楼层；
    // 仍然为空则抛出明确提示，避免拼出 /projects//canvas 这类 404 地址。
    const targetProjectId = workspaceId || requireProjectId()
    const token = payload.schemeToken !== undefined ? payload.schemeToken : schemeTokenFor(targetProjectId)
    return await request<CanvasDto>('PUT', `/api/v1/office/projects/${encodeURIComponent(targetProjectId)}/canvas`, {
      projectId: targetProjectId,
      revision: payload.revision,
      ...(token ? { schemeToken: token } : {}),
      mode: payload.mode,
      designZoneId: payload.designZoneId,
      objects: payload.objects,
      files: payload.files,
      blank: payload.blank,
      ...(payload.clearCart ? { clearCart: true } : {}),
      ...(payload.expectedCanvasRevision !== undefined ? { expectedCanvasRevision: payload.expectedCanvasRevision } : {}),
    }, undefined, 15_000)
  }

  async function saveCanvasAndCart(floorId: string, canvas: Parameters<typeof saveCanvas>[0],
    previousCart: CartItem[], cart: CartItem[]) {
    const toDto = ({ id, productId, zoneId, zoneName, qty }: CartItem): CartDto => ({ lineId: id, productId, zoneId, zoneName, qty })
    const result = await request<{ canvas: CanvasDto; cart: CartDto[]; structureChange?: CanvasStructureChange }>('PUT',
      `/api/v1/office/projects/${encodeURIComponent(floorId)}/canvas/cart-transaction`, {
        canvas, previousCart: previousCart.map(toDto), cart: cart.map(toDto),
      }, undefined, 15_000)
    return { ...result, cart: result.cart.map(cartItem) }
  }

  function saveCustomerComment(floorId: string, zoneId: string, payload: {
    baseCanvasRevision: number
    schemeToken: string | null
    customerComment: CustomerComment | null
  }) {
    return request<CanvasDto>('PUT', `/api/v1/office/floors/${encodeURIComponent(floorId)}/spaces/${encodeURIComponent(zoneId)}/customer-comment`, payload, undefined, 15_000)
  }

  const schemePath = (floorId: string) => `/api/v1/office/floors/${encodeURIComponent(floorId)}/room-scheme`
  const confirmationPath = (floorId: string) => `/api/v1/office/floors/${encodeURIComponent(floorId)}/proposal-confirmation`
  const bundlesPath = '/api/v1/office/product-bundles'

  function loadRoomScheme(floorId: string, zoneId: string) {
    return request<RoomSchemeState>('GET', `${schemePath(floorId)}?zoneId=${encodeURIComponent(zoneId)}`)
  }

  function loadProductCanvas(floorId: string, zoneId: string, revision?: number) {
    const query = new URLSearchParams({ zoneId })
    if (typeof revision === 'number' && Number.isFinite(revision)) query.set('revision', String(revision))
    return request<ProductCanvasContext>('GET', `/api/v1/office/floors/${encodeURIComponent(floorId)}/product-canvas?${query.toString()}`)
  }

  async function changeRoomScheme(floorId: string, action: 'activate' | 'clear-selection' | 'apply-products',
    payload: SchemeVersion & { zoneId: string; targetSlot?: SchemeSlot; automatic?: boolean; items?: BundleItem[] }): Promise<RoomSchemeResult> {
    const result = await request<{ canvas: CanvasDto; cart: CartDto[]; scheme: RoomSchemeState | null }>('POST', `${schemePath(floorId)}/${action}`, payload)
    return { ...result, canvas: { ...result.canvas, schemeToken: result.canvas.schemeToken ?? null }, cart: result.cart.map(cartItem) }
  }

  function previewRoomProducts(floorId: string, payload: SchemeVersion & { zoneId: string; automatic: false; items: BundleItem[] }) {
    return request<RoomProductPreview>('POST', `${schemePath(floorId)}/preview-products`, payload)
  }

  function previewProductTargets(floorId: string, payload: SchemeVersion & { zoneId: string; rspuId: string; variantId: string; targetIds?: string[] }) {
    return request<SchemeProductTargetPreview>('POST', `${schemePath(floorId)}/preview-targets`, payload)
  }

  function loadRoomSchemeSlots(floorId: string, zoneId: string) {
    return request<RoomSchemeSlots>('GET', `${schemePath(floorId)}/slots?zoneId=${encodeURIComponent(zoneId)}`)
  }

  function changeRoomSchemeChoice(floorId: string, action: 'confirm-choice' | 'cancel-choice', payload: SchemeVersion & { zoneId: string; targetSlot: SchemeSlot }) {
    return request<RoomSchemeState>('POST', `${schemePath(floorId)}/${action}`, payload)
  }

  function loadProposalConfirmation(floorId: string) {
    return request<ProposalConfirmation | null>('GET', confirmationPath(floorId))
  }

  async function confirmProposal(floorId: string, version: SchemeVersion) {
    const result = await request<ProposalConfirmation>('POST', confirmationPath(floorId), { canvasRevision: version.revision, schemeToken: version.schemeToken })
    activityVersion.value++
    return result
  }

  function loadProductBundles() {
    return request<ProductBundle[]>('GET', bundlesPath)
  }

  function saveProductBundle(bundleId: string, payload: { name: string; revision: number; items: BundleItem[] }) {
    return request<ProductBundle>('PUT', `${bundlesPath}/${encodeURIComponent(bundleId)}`, payload)
  }

  function saveProductBundleFavorite(bundleId: string, payload: {
    scope: ProductBundleFavoriteScope
    projectId?: string
    selected: boolean
  }) {
    return request<ProductBundleFavoriteState>('PUT', `${bundlesPath}/${encodeURIComponent(bundleId)}/favorite`, payload)
  }

  function normalizeProductBundleRender(render: ProductBundleRender) {
    return { ...render, imageUrl: render.imageUrl ? apiUrl(render.imageUrl) : null }
  }

  function loadProductBundleRenderModels() {
    return request<RenderModelOptions>('GET', `${bundlesPath}/render-models`)
  }

  async function loadProductBundleRender(bundleId: string) {
    const render = await request<ProductBundleRender>('GET', `${bundlesPath}/${encodeURIComponent(bundleId)}/render`)
    return normalizeProductBundleRender(render)
  }

  async function saveProductBundleRender(bundleId: string, payload: {
    clientChangeId: string
    bundleRevision: number
    model: string
    prompt: string
    style: ProductBundleRender['style']
    angle: ProductBundleRender['angle']
    lighting: ProductBundleRender['lighting']
  }) {
    const render = await request<ProductBundleRender>('PUT', `${bundlesPath}/${encodeURIComponent(bundleId)}/render`, payload)
    return normalizeProductBundleRender(render)
  }

  async function clearProductBundleRender(bundleId: string) {
    const render = await request<ProductBundleRender>('DELETE', `${bundlesPath}/${encodeURIComponent(bundleId)}/render`)
    return normalizeProductBundleRender(render)
  }

  function loadProductBundleFavoriteFolders(bundleId: string) {
    return request<string[]>('GET', `${bundlesPath}/${encodeURIComponent(bundleId)}/favorite-folders`)
  }

  function saveProductBundleFavoriteFolders(bundleId: string, folderIds: string[]) {
    return request<string[]>('PUT', `${bundlesPath}/${encodeURIComponent(bundleId)}/favorite-folders`, { folderIds })
  }

  function deleteProductBundle(bundleId: string, revision: number) {
    return request<void>('DELETE', `${bundlesPath}/${encodeURIComponent(bundleId)}?revision=${revision}`)
  }

  /** 设计复核确认（SPACE_REVIEW）：服务端基于当前画布签发凭据，baseCanvasRevision 必须等于服务端当前修订。 */
  async function confirmSpaceReview(
    zoneId: string,
    baseCanvasRevision: number,
    workspaceId?: string,
    confirmSource: 'MANUAL' | 'SYSTEM_AUTO' = 'MANUAL',
  ): Promise<SpaceReviewConfirmItem> {
    const targetFloorId = workspaceId || requireProjectId()
    return await request('POST', `/api/v1/office/floors/${encodeURIComponent(targetFloorId)}/spaces/${encodeURIComponent(zoneId)}/review-confirm`, { baseCanvasRevision, confirmSource }, undefined, 15_000)
  }

  /** 一键复核：服务端对当前楼层全部空间逐签确认凭据，无法确认的空间逐个返回原因。 */
  async function confirmAllSpaceReviews(
    baseCanvasRevision: number,
    workspaceId?: string,
    confirmSource: 'MANUAL' | 'SYSTEM_AUTO' = 'MANUAL',
  ): Promise<{
    canvasRevision: number
    confirmed: SpaceReviewConfirmItem[]
    alreadyConfirmed: SpaceReviewConfirmItem[]
    failed: Array<{ spaceId: string; spaceName: string; reason: string }>
  }> {
    const targetFloorId = workspaceId || requireProjectId()
    return await request('POST', `/api/v1/office/floors/${encodeURIComponent(targetFloorId)}/spaces/review-confirm-all`, { baseCanvasRevision, confirmSource }, undefined, 15_000)
  }

  async function loadCart(floorId = requireProjectId()): Promise<CartItem[]> {
    const list = await request<CartDto[]>('GET', `/api/v1/office/projects/${encodeURIComponent(floorId)}/cart`)
    return list.map(cartItem)
  }

  function cartHeaders(floorId: string, schemeToken?: string | null): Record<string, string> {
    const token = schemeToken === undefined ? schemeTokenFor(floorId) : schemeToken
    return token ? { 'X-Office-Scheme': token } : {}
  }

  async function addCartItem(item: CartItem, workspaceId?: string, schemeToken?: string | null): Promise<CartItem> {
    const targetFloorId = workspaceId || requireProjectId()
    const c = await request<CartDto>('POST', `/api/v1/office/projects/${encodeURIComponent(targetFloorId)}/cart`, {
      lineId: item.id,
      projectId: item.projectId,
      zoneId: item.zoneId,
      zoneName: item.zoneName,
      productId: item.productId,
      qty: item.qty,
    }, cartHeaders(targetFloorId, schemeToken))
    return cartItem(c)
  }

  async function updateCartItemQty(lineId: string, qty: number, workspaceId?: string, schemeToken?: string | null): Promise<CartItem | null> {
    const targetFloorId = workspaceId || requireProjectId()
    const c = await request<CartDto | null>('PUT', `/api/v1/office/projects/${encodeURIComponent(targetFloorId)}/cart/${encodeURIComponent(lineId)}?qty=${qty}`, {}, cartHeaders(targetFloorId, schemeToken))
    return c ? cartItem(c) : null
  }

  async function deleteCartItem(lineId: string, workspaceId?: string, schemeToken?: string | null): Promise<void> {
    const targetFloorId = workspaceId || requireProjectId()
    await request<void>('DELETE', `/api/v1/office/projects/${encodeURIComponent(targetFloorId)}/cart/${encodeURIComponent(lineId)}`, undefined, cartHeaders(targetFloorId, schemeToken))
  }

  async function loadProducts(floorId: string, selectedOnly = false): Promise<Product[]> {
    const query = `floorId=${encodeURIComponent(floorId)}${selectedOnly ? '&selectedOnly=true' : ''}`
    const list = await request<ProductDto[]>('GET', `/api/v1/office/products?${query}`, undefined, undefined, 15_000)
    // 已选公共规格可能只有报价摘要。保留已核验的项目单价，缺少的尺寸不能作为排版依据。
    return list.filter(p => selectedOnly || p.projectPriced || (p.widthCm != null && p.widthCm > 0 && p.depthCm != null && p.depthCm > 0
      && (p.price > 0 || localProductId(p.rspuId || '')))).map((p) => ({
      id: p.id, rspuId: p.rspuId, variantId: p.variantId, widthMm: p.widthMm, depthMm: p.depthMm, heightMm: p.heightMm,
      colorPrimaryName: p.colorPrimaryName,
      name: p.name,
      desc: p.desc || '',
      variant: p.variant || '',
      price: p.price || 0, projectPriced: p.projectPriced,
      kind: p.kind,
      uses: p.uses || [],
      widthCm: p.widthCm ?? 0,
      depthCm: p.depthCm ?? 0,
      imageUrl: p.imageUrl,
    }))
  }

  async function recommendModule(requestBody: ModuleRecommendationRequest, floorId?: string): Promise<ModuleRecommendation> {
    const targetFloorId = floorId || requireProjectId()
    return await request('POST', `/api/v1/office/projects/${encodeURIComponent(targetFloorId)}/module-recommendations`, requestBody, undefined, 15_000)
  }

  function recommendModuleStyles(floorId: string, input: ModuleStyleRecommendationRequest, image?: File) {
    const form = new FormData()
    form.set('request', new Blob([JSON.stringify(input)], { type: 'application/json' }))
    if (image) form.set('image', image)
    return request<ModuleRecommendation>('POST', `/api/v1/office/projects/${encodeURIComponent(floorId)}/module-recommendations/style`, form, undefined, 45_000)
  }

  function getFloorReferenceImage(floorId: string, url: string) {
    return $fetch<Blob>(`${API_BASE}/api/v1/office/projects/floors/${encodeURIComponent(floorId)}/reference-image`, {
      credentials: 'include', query: { url }, responseType: 'blob', timeout: 10_000, retry: 0,
    })
  }

  function uploadProjectReferenceImage(projectId: string, file: File) {
    const form = new FormData()
    form.set('file', file)
    return request<null>('POST', `/api/v1/office/projects/${encodeURIComponent(projectId)}/reference-image`, form, undefined, 20_000)
  }

  function getProjectReferenceImage(projectId: string) {
    const auth = import.meta.client && authEnabled ? useAuth() : null
    const expectedUser = auth?.user.value?.userId
    return $fetch<Blob>(`${API_BASE}/api/v1/office/projects/${encodeURIComponent(projectId)}/reference-image`, {
      credentials: 'include', responseType: 'blob', timeout: 10_000, retry: 0,
      headers: expectedUser ? { 'X-Office-Expected-User': expectedUser } : undefined,
    })
  }

  async function selectModuleProduct(requestBody: ModuleRecommendationRequest, context?: { floorId?: string; schemeToken?: string | null }): Promise<ModuleProductSelection> {
    const floorId = context?.floorId || requireProjectId()
    // 显式传入发起时的方案 token；未传时保持旧调用方行为。
    const schemeToken = context && 'schemeToken' in context ? context.schemeToken : schemeTokenFor(floorId)
    return await request('POST', `/api/v1/office/projects/${encodeURIComponent(floorId)}/module-products`, {
      ...requestBody, ...(schemeToken ? { schemeToken } : {}),
    })
  }

  function previewProposalExport(floorId: string, confirmationId: string): Promise<ProposalCsvTable> {
    return request<ProposalCsvTable>('GET', `/api/v1/office/projects/${encodeURIComponent(floorId)}/proposal/export-preview?confirmationId=${encodeURIComponent(confirmationId)}`)
  }

  async function exportProposal(floorId: string, confirmationId: string): Promise<Blob> {
    const res = await $fetch<Blob>(apiUrl(`/api/v1/office/projects/${encodeURIComponent(floorId)}/proposal/export`), {
      method: 'POST',
      credentials: 'include',
      query: { confirmationId },
      responseType: 'blob',
    })
    if (res.type.includes('application/json')) {
      const result = JSON.parse(await res.text()) as ApiResponse<unknown>
      throw new Error(result.message || '方案导出失败')
    }
    return res
  }

  /** 项目报价试算：仅经销商主号，只读预览，服务端强制校验身份。 */
  async function previewProjectQuotation(projectId: string, mode: QuotationPricingMode, value: number): Promise<ProjectQuotationPreview> {
    const query = new URLSearchParams({ mode, value: String(value) })
    return await request<ProjectQuotationPreview>('GET', `/api/v1/office/projects/${projectId}/quotation/preview?${query.toString()}`)
  }

  /** 确认报价：落库持久化，服务端按提交明细重算金额。 */
  async function confirmProjectQuotation(projectId: string, payload: ConfirmQuotationRequest): Promise<ProjectQuotationRecord> {
    const result = await request<ProjectQuotationRecord>('POST', `/api/v1/office/projects/${projectId}/quotation/confirm`, payload)
    activityVersion.value++
    return result
  }

  /** 核对草稿是否已与最近一次确认报价完全一致；只读，不落库。 */
  async function matchProjectQuotation(projectId: string, payload: ConfirmQuotationRequest): Promise<ProjectQuotationMatch> {
    return await request<ProjectQuotationMatch>(
      'POST',
      `/api/v1/office/projects/${projectId}/quotation/confirmed-match`,
      payload,
      undefined,
      15_000,
    )
  }

  async function exportQuotation(path: string, draft?: ConfirmQuotationRequest): Promise<Blob> {
    const blob = await $fetch<Blob>(apiUrl(path), {
      ...(draft ? { method: 'POST', body: draft } : {}),
      credentials: 'include', responseType: 'blob',
    })
    if (blob.type.includes('application/json')) {
      const result = JSON.parse(await blob.text()) as ApiResponse<unknown>
      throw new Error(result.message || '报价导出失败')
    }
    return blob
  }

  function exportProjectQuotation(projectId: string, draft: ConfirmQuotationRequest): Promise<Blob> {
    return exportQuotation(`/api/v1/office/projects/${encodeURIComponent(projectId)}/quotation/export`, draft)
  }

  function exportConfirmedProjectQuotation(projectId: string, quotationId: string): Promise<Blob> {
    return exportQuotation(`/api/v1/office/projects/${encodeURIComponent(projectId)}/quotation/${encodeURIComponent(quotationId)}/export`)
  }

  function exportLatestProjectQuotation(projectId: string): Promise<Blob> {
    return exportQuotation(`/api/v1/office/projects/${encodeURIComponent(projectId)}/quotation/latest/export`)
  }

  /** 最近一次确认的报价单；没有确认记录时返回 null。 */
  async function latestProjectQuotation(projectId: string): Promise<ProjectQuotationRecord | null> {
    return await request<ProjectQuotationRecord | null>('GET', `/api/v1/office/projects/${projectId}/quotation/latest`)
  }

  /** 最近一条报价记录（任意状态）的状态与时间；没有报价记录时返回 null。 */
  async function latestProjectQuotationRecord(projectId: string): Promise<ProjectQuotationLatest | null> {
    return await request<ProjectQuotationLatest | null>('GET', `/api/v1/office/projects/${projectId}/quotation/latest-record`)
  }

  async function catalogImportHistory<T>(): Promise<T> {
    return await request<T>('GET', '/api/v1/products/import-batches')
  }

  async function catalogHistoricalStatus<T>(batchId: string): Promise<T> {
    return await request<T>('GET', `/api/v1/products/import-batches/${encodeURIComponent(batchId)}/status`)
  }

  async function loadImportedProducts(managed = false): Promise<ImportedProduct[]> {
    return await request<ImportedProduct[]>('GET', managed ? '/api/v1/products?managed=true' : '/api/v1/products')
  }

  async function loadImportedProductPage(options: { page: number; size: number; search: string; status: string; managed: boolean; filters?: CatalogProductFilters; refresh?: boolean }): Promise<CatalogProductPage> {
    const query = new URLSearchParams({ page: String(options.page), size: String(options.size) })
    if (options.search) query.set('search', options.search)
    if (options.status) query.set('status', options.status)
    if (options.managed) query.set('managed', 'true')
    if (options.refresh) query.set('refresh', 'true')
    if (options.filters) {
      for (const key of FILTER_KEYS) {
        for (const value of options.filters[key]) query.append(key, String(value))
      }
    }
    return await request<CatalogProductPage>('GET', `/api/v1/products/page?${query}`)
  }

  async function loadCatalogCapabilities(): Promise<CatalogCapabilities> {
    return await request('GET', '/api/v1/products/capabilities')
  }

  function browseProductCatalog(options: { page: number, size: number, search: string, category: string, color: string, searchId?: string, filters?: CatalogProductFilters }, onUnauthorized?: () => void) {
    const { page, size, filters, ...quickFilters } = options
    const query = new URLSearchParams({ page: String(page), size: String(size) })
    for (const [name, value] of Object.entries(quickFilters)) {
      if (value) query.set(name, value)
    }
    if (filters) for (const key of FILTER_KEYS) for (const value of filters[key]) query.append(key, String(value))
    return request<CatalogBrowsePage>('GET', `/api/v1/products/browse?${query}`, undefined, undefined, undefined, onUnauthorized)
  }

  function startCatalogSmartSearch(source: string | File, scope: 'shared' | 'local' = 'shared') {
    const form = new FormData()
    form.set('scope', scope)
    if (typeof source === 'string') form.set('description', source)
    else form.set('image', source)
    return request<{ searchId: string, keywordOnly: boolean }>('POST', '/api/v1/products/browse/search', form, undefined, 35_000)
  }

  function browseProductFacets(options?: { search?: string }) {
    const query = new URLSearchParams()
    if (options?.search) query.set('search', options.search)
    return request<CatalogBrowseFacets>('GET', `/api/v1/products/browse/facets?${query}`)
  }

  function browseProductSuggestions(options: { search: string, category?: string, color?: string, limit?: number, includeShared: boolean }) {
    const query = new URLSearchParams()
    if (options.search.trim()) query.set('search', options.search.trim())
    if (options.category) query.set('category', options.category)
    if (options.color) query.set('color', options.color)
    if (options.includeShared) query.set('includeShared', 'true')
    query.set('limit', String(options.limit ?? 8))
    return request<string[]>('GET', `/api/v1/products/browse/suggestions?${query}`)
  }

  async function loadFavoriteFolders(rspuId?: string): Promise<FavoriteFolder[]> {
    const query = rspuId ? `?rspuId=${encodeURIComponent(rspuId)}` : ''
    return await request<FavoriteFolder[]>('GET', `/api/v1/office/favorites/folders${query}`)
  }

  async function createFavoriteFolder(name: string): Promise<FavoriteFolder> {
    return await request<FavoriteFolder>('POST', '/api/v1/office/favorites/folders', { name })
  }

  async function saveProductFavoriteFolders(rspuId: string, folderIds: string[]): Promise<void> {
    await request<void>('PUT', `/api/v1/office/favorites/products/${encodeURIComponent(rspuId)}`, { folderIds })
  }

  async function appendProductFavoriteFolder(rspuId: string, folderId: string): Promise<void> {
    await request<void>('PUT', `/api/v1/office/favorites/products/${encodeURIComponent(rspuId)}`, {
      folderIds: [folderId], append: true,
    })
  }

  async function renameFavoriteFolder(folderId: string, name: string): Promise<void> {
    await request<void>('PUT', `/api/v1/office/favorites/folders/${encodeURIComponent(folderId)}`, { name })
  }

  async function reorderFavoriteFolders(folderIds: string[]): Promise<void> {
    await request<void>('PUT', '/api/v1/office/favorites/folders/order', { folderIds })
  }

  async function deleteFavoriteFolder(folderId: string): Promise<void> {
    await request<void>('DELETE', `/api/v1/office/favorites/folders/${encodeURIComponent(folderId)}`)
  }

  function loadFavoriteTags(): Promise<FavoriteItemTags[]> {
    return request<FavoriteItemTags[]>('GET', '/api/v1/office/favorites/tags')
  }

  function saveFavoriteTags(itemType: FavoriteTagItemType, itemId: string, tags: string[]): Promise<FavoriteItemTags> {
    return request<FavoriteItemTags>('PUT',
      `/api/v1/office/favorites/tags/${encodeURIComponent(itemType)}/${encodeURIComponent(itemId)}`, { tags })
  }

  async function loadFavoriteProductIds(): Promise<string[]> {
    return await request<string[]>('GET', '/api/v1/office/favorites/product-ids')
  }

  async function loadFavoriteItems(folderId?: string): Promise<ImportedProduct[]> {
    const query = folderId ? `?folderId=${encodeURIComponent(folderId)}` : ''
    return await request<ImportedProduct[]>('GET', `/api/v1/office/favorites/items${query}`)
  }

  async function loadProjectFavoriteItems(projectId: string): Promise<ImportedProduct[]> {
    return await request<ImportedProduct[]>('GET', `/api/v1/office/projects/${encodeURIComponent(projectId)}/favorites/items`)
  }

  async function loadProjectFavoriteProductIds(projectId: string): Promise<string[]> {
    return await request<string[]>('GET', `/api/v1/office/projects/${encodeURIComponent(projectId)}/favorites/product-ids`)
  }

  async function loadProjectFavorite(projectId: string, rspuId: string): Promise<ProjectFavoriteState> {
    return await request<ProjectFavoriteState>('GET', `/api/v1/office/projects/${encodeURIComponent(projectId)}/favorites/${encodeURIComponent(rspuId)}`)
  }

  async function saveProjectFavorite(projectId: string, rspuId: string, selected: boolean): Promise<ProjectFavoriteState> {
    return await request<ProjectFavoriteState>('PUT', `/api/v1/office/projects/${encodeURIComponent(projectId)}/favorites/${encodeURIComponent(rspuId)}`, { selected })
  }

  async function parseCad(file: File): Promise<unknown> {
    const formData = new FormData()
    formData.append('file', file)
    const res = await $fetch<ApiResponse<unknown>>(apiUrl('/api/v1/cad/parse'), {
      method: 'POST',
      body: formData,
      credentials: 'include',
    })
    if (res.code !== 200) {
      throw new Error(res.message || 'CAD 解析失败')
    }
    return res.data
  }

  async function uploadImages(files: File[]): Promise<string[]> {
    const formData = new FormData()
    files.forEach(f => formData.append('files', f))
    const res = await $fetch<ApiResponse<string[]>>(apiUrl('/api/v1/images/upload'), {
      method: 'POST',
      body: formData,
      credentials: 'include',
    })
    if (res.code !== 200) {
      throw new Error(res.message || '图片上传失败')
    }
    return res.data
  }

  /** 系统管理员用户管理；服务端逐接口校验 ADMIN，前端入口只是展示层。 */
  async function listAdminUsers(): Promise<AdminUserItem[]> {
    return await request<AdminUserItem[]>('GET', '/api/v1/office/admin/users')
  }

  async function updateAdminUserStatus(userId: string, status: 'active' | 'disabled'): Promise<AdminUserItem> {
    return await request<AdminUserItem>('PATCH', `/api/v1/office/admin/users/${userId}/status`, { status })
  }

  async function resetAdminUserPassword(userId: string, password: string): Promise<AdminUserItem> {
    return await request<AdminUserItem>('POST', `/api/v1/office/admin/users/${userId}/password`, { password })
  }

  /** 删除账号；仍是项目负责人的账号会被服务端拒绝。 */
  async function deleteAdminUser(userId: string): Promise<void> {
    await request<void>('DELETE', `/api/v1/office/admin/users/${userId}`)
  }

  /** 系统管理员的工作区管理；服务端逐接口校验 ADMIN。 */
  async function listAdminWorkspaces(): Promise<WorkspaceItem[]> {
    return await request<WorkspaceItem[]>('GET', '/api/v1/office/admin/workspaces')
  }

  async function createAdminWorkspace(payload: { name: string; workspaceType: WorkspaceItem['workspaceType']; ownerUsername: string; ownerDisplayName: string; ownerPassword: string }): Promise<WorkspaceItem> {
    return await request<WorkspaceItem>('POST', '/api/v1/office/admin/workspaces', payload)
  }

  async function updateAdminWorkspaceType(workspaceId: string, workspaceType: WorkspaceItem['workspaceType']): Promise<WorkspaceItem> {
    return await request<WorkspaceItem>('PATCH', `/api/v1/office/admin/workspaces/${encodeURIComponent(workspaceId)}/type`, { workspaceType })
  }

  function createAdminDataEntryUser(payload: { workspaceId: string; username: string; displayName: string; password: string }) {
    return request<WorkspaceUserItem>('POST', '/api/v1/office/admin/data-entry-users', payload)
  }

  const salespeoplePath = '/api/v1/office/admin/salespeople'
  function listAdminSalespeople() {
    return request<AdminSalesperson[]>('GET', salespeoplePath)
  }

  function createAdminSalesperson(payload: { workspaceId: string; username: string; displayName: string; password: string }) {
    return request<WorkspaceUserItem>('POST', salespeoplePath, payload)
  }

  function setSalespersonVisibility(userId: string, workspaceId: string, visible: boolean) {
    return request<void>('PUT', `${salespeoplePath}/${encodeURIComponent(userId)}/dealers/${encodeURIComponent(workspaceId)}`, { visible })
  }

  /** 经销商主号的工作区账号管理；只能操作自己拥有的工作区。 */
  async function getMyWorkspace(): Promise<WorkspaceItem> {
    return await request<WorkspaceItem>('GET', '/api/v1/office/workspace/me')
  }

  async function listWorkspaceUsers(): Promise<WorkspaceUserItem[]> {
    return await request<WorkspaceUserItem[]>('GET', '/api/v1/office/workspace/users')
  }

  function updateWorkspaceUserStatus(userId: string, status: 'active' | 'disabled') {
    return request<void>('PATCH', `/api/v1/office/workspace/users/${encodeURIComponent(userId)}/status`, { status })
  }

  function resetWorkspaceUserPassword(userId: string, password: string) {
    return request<void>('POST', `/api/v1/office/workspace/users/${encodeURIComponent(userId)}/password`, { password })
  }

  function deleteWorkspaceUser(userId: string) {
    return request<void>('DELETE', `/api/v1/office/workspace/users/${encodeURIComponent(userId)}`)
  }

  function setWorkspaceProductEntry(userId: string, enabled: boolean) {
    return request<void>('PUT', `/api/v1/office/workspace/users/${encodeURIComponent(userId)}/product-entry`, { enabled })
  }

  const localProductsPath = '/api/v1/office/local-products'
  function listLocalProducts(page: number, search = '', status: 'on' | 'off' = 'on', onUnauthorized?: () => void) {
    const query = new URLSearchParams({ page: String(page) })
    if (search) query.set('search', search)
    query.set('status', status)
    return request<LocalProductPage>('GET', `${localProductsPath}?${query}`, undefined, undefined, undefined, onUnauthorized)
  }
  const getLocalProduct = (id: string) => request<LocalProductDetail>('GET', `${localProductsPath}/${encodeURIComponent(id)}`)
  const getLocalProductCapacity = () => request<LocalProductCapacity>('GET', `${localProductsPath}/capacity`)
  function listLocalProductImports(page: number, search = '') {
    const query = new URLSearchParams({ page: String(page) })
    if (search) query.set('search', search)
    return request<{ canWrite: boolean, hasMore: boolean, records: LocalProductImportRecord[] }>(
      'GET', `${localProductsPath}/imports?${query}`)
  }
  const getLocalProductImport = (id: string) =>
    request<LocalProductImportDetail>('GET', `${localProductsPath}/imports/${encodeURIComponent(id)}`)
  const adminLocalProductsPath = '/api/v1/office/admin/local-products'
  function adminProductQuery(workspaceId: string, page = 1, search = '') {
    return new URLSearchParams({ workspaceId, page: String(page), search })
  }
  const listAdminLocalProducts = (workspaceId: string, page: number, search: string) =>
    request<{ products: LocalProductCatalogItem[], hasMore: boolean }>('GET',
      `${adminLocalProductsPath}?${adminProductQuery(workspaceId, page, search)}`)
  const listAdminLocalProductImports = (workspaceId: string, page: number, search: string) =>
    request<{ records: LocalProductImportRecord[], hasMore: boolean }>('GET',
      `${adminLocalProductsPath}/imports?${adminProductQuery(workspaceId, page, search)}`)
  const getAdminLocalProduct = (workspaceId: string, id: string) =>
    request<LocalProductDetail>('GET', `${adminLocalProductsPath}/${encodeURIComponent(id)}?${new URLSearchParams({ workspaceId })}`)
  const getAdminLocalProductImport = (workspaceId: string, id: string) =>
    request<AdminLocalProductImportDetail>('GET', `${adminLocalProductsPath}/imports/${encodeURIComponent(id)}?${new URLSearchParams({ workspaceId })}`)
  const adminLocalProductImagePath = (workspaceId: string, id: string) =>
    `${adminLocalProductsPath}/images/${encodeURIComponent(id)}?${new URLSearchParams({ workspaceId })}`
  const saveLocalProducts = (batchId: string, products: LocalProductInput[], previewId?: string | null, skipExisting = false) => request<{ id: string, name: string, revision: number }[]>(
    'POST', localProductsPath, { batchId, products, previewId, skipExisting })
  const shelfLocalProducts = (batchId: string, shelfStatus: 'on' | 'off', products: LocalProductShelfItem[]) =>
    request<LocalProductShelfResult>('PUT', `${localProductsPath}/shelf`, { batchId, shelfStatus, products })
  const deleteLocalProduct = (id: string) => request<void>('DELETE', `${localProductsPath}/${encodeURIComponent(id)}`)
  const localProductImagePath = (id: string) => `${localProductsPath}/images/${encodeURIComponent(id)}`
  const workbookPreviewImageUrl = (id: string, key: string) => apiUrl(`${localProductsPath}/excel-preview/${encodeURIComponent(id)}/images/${encodeURIComponent(key)}`)
  const localProductTemplateUrl = () => apiUrl(`${localProductsPath}/excel-template`)
  const listLocalProductCategories = () => request<{ dictCode: string, dictName: string }[]>('GET', '/api/v1/dicts/category')
  const listProductMaterials = () => request<{ dictCode: string, dictName: string }[]>('GET', '/api/v1/dicts/material')
  const listProductScenes = () => request<{ dictCode: string, dictName: string }[]>('GET', '/api/v1/dicts/scene')
  const listProductStyles = () => request<{ dictCode: string, dictName: string }[]>('GET', '/api/v1/dicts/style')

  const suggestWorkbookFields = (headers: Record<number, string>) => request<WorkbookFieldColumns>(
    'POST', `${localProductsPath}/excel-field-suggestions`, { headers })
  const suggestWorkbookCategories = (candidates: string[], products: WorkbookCategoryItem[]) => request<Record<number, string>>(
    'POST', `${localProductsPath}/excel-category-suggestions`, { candidates, products })
  const suggestWorkbookMaterials = (descriptions: string[]) => request<Record<number, string>>(
    'POST', `${localProductsPath}/excel-material-suggestions`, { descriptions })
  const suggestWorkbookProductMaterial = (product: {
    previewId?: string | null, name: string, factoryModel: string, description?: string, imageKey?: string | null,
    categoryCode?: string, variantName?: string, sizeText?: string, color?: string, materialText?: string | null,
  }) => request<WorkbookMaterialSuggestion>('POST', `${localProductsPath}/excel-product-material-suggestion`, product)

  async function previewLocalProductWorkbook(file: File, mapping?: WorkbookMappingSelection) {
    const form = new FormData()
    form.set('file', file)
    form.set('imageReferences', 'true')
    if (mapping) form.set('mapping', new Blob([JSON.stringify(mapping)], { type: 'application/json' }))
    return request<LocalProductWorkbookPreview>('POST', `${localProductsPath}/excel-preview`, form)
  }

  async function createWorkspaceUser(payload: { username: string; displayName: string; password: string; source?: 'DEALER_STAFF' }): Promise<WorkspaceUserItem> {
    return await request<WorkspaceUserItem>('POST', '/api/v1/office/workspace/users', payload)
  }

  /** 公共库（主项目全库商品）工作区级开关状态：仅主号可切换，成员跟随。 */
  async function getSharedCatalogStatus(): Promise<SharedCatalogStatus> {
    return await request<SharedCatalogStatus>('GET', '/api/v1/office/workspace/shared-catalog')
  }

  /** 工作区级公共库开关（仅经销商主号）。 */
  async function setWorkspaceSharedCatalog(enabled: boolean): Promise<SharedCatalogStatus> {
    const office = useOfficeStore()
    const { storageScope } = useAuth()
    const scope = storageScope.value
    const status = await request<SharedCatalogStatus>('PUT', '/api/v1/office/workspace/shared-catalog', { enabled })
    if (scope === storageScope.value) void office.refreshProductCatalog()
    return status
  }

  async function getProduct(rspuId: string): Promise<ProductDetail> {
    return await request<ProductDetail>('GET', `/api/v1/products/${rspuId}`)
  }

  async function localProductReplacements(rspuId: string, variantId?: string) {
    const query = variantId ? `?variantId=${encodeURIComponent(variantId)}` : ''
    return await request<{ localProductId: string, localVariantId: string | null }[]>('GET',
      `/api/v1/products/${encodeURIComponent(rspuId)}/local-replacements${query}`)
  }

  return {
    listLayoutReferenceModels,
    recognizeLayoutReference,
    layoutReferenceSource,
    get projectId() { return selectedProjectId() },
    loadCanvas,
    saveCanvas,
    saveCanvasAndCart,
    saveCustomerComment,
    loadRoomScheme,
    loadProductCanvas,
    changeRoomScheme,
    previewRoomProducts,
    previewProductTargets,
    loadRoomSchemeSlots,
    changeRoomSchemeChoice,
    loadProposalConfirmation,
    confirmProposal,
    loadProductBundles,
    loadProductBundleRenderModels,
    saveProductBundle,
    saveProductBundleFavorite,
    loadProductBundleRender,
    saveProductBundleRender,
    clearProductBundleRender,
    loadProductBundleFavoriteFolders,
    saveProductBundleFavoriteFolders,
    deleteProductBundle,
    confirmSpaceReview,
    confirmAllSpaceReviews,
    loadCart,
    addCartItem,
    updateCartItemQty,
    deleteCartItem,
    loadProducts,
    recommendModule,
    recommendModuleStyles,
    getFloorReferenceImage,
    uploadProjectReferenceImage,
    getProjectReferenceImage,
    selectModuleProduct,
    exportProposal,
    previewProposalExport,
      previewProjectQuotation,
    confirmProjectQuotation,
    matchProjectQuotation,
    exportProjectQuotation,
    exportConfirmedProjectQuotation,
    exportLatestProjectQuotation,
    latestProjectQuotation,
    latestProjectQuotationRecord,
    loadImportedProducts,
    loadImportedProductPage,
    browseProductCatalog,
    startCatalogSmartSearch,
    browseProductFacets,
    browseProductSuggestions,
    loadCatalogCapabilities,
    loadFavoriteFolders,
    createFavoriteFolder,
    saveProductFavoriteFolders,
    appendProductFavoriteFolder,
    renameFavoriteFolder,
    reorderFavoriteFolders,
    deleteFavoriteFolder,
    loadFavoriteProductIds,
    loadFavoriteItems,
    loadFavoriteTags,
    saveFavoriteTags,
    loadProjectFavoriteProductIds,
    loadProjectFavoriteItems,
    loadProjectFavorite,
    saveProjectFavorite,
    catalogImportHistory,
    catalogHistoricalStatus,
    parseCad,
    uploadImages,
    listAdminUsers,
    updateAdminUserStatus,
    resetAdminUserPassword,
    deleteAdminUser,
    listAdminWorkspaces,
    createAdminWorkspace,
    updateAdminWorkspaceType,
    listAdminSalespeople,
    createAdminSalesperson,
    createAdminDataEntryUser,
    setSalespersonVisibility,
    getMyWorkspace,
    listWorkspaceUsers,
    updateWorkspaceUserStatus,
    resetWorkspaceUserPassword,
    deleteWorkspaceUser,
    setWorkspaceProductEntry,
    listLocalProducts,
    getLocalProductCapacity,
    listLocalProductImports,
    getLocalProductImport,
    getLocalProduct,
    saveLocalProducts,
    shelfLocalProducts,
    deleteLocalProduct,
    localProductImagePath,
    listAdminLocalProducts,
    listAdminLocalProductImports,
    getAdminLocalProduct,
    getAdminLocalProductImport,
    adminLocalProductImagePath,
    workbookPreviewImageUrl,
    localProductTemplateUrl,
    listLocalProductCategories,
    listProductMaterials,
    listProductScenes,
    listProductStyles,
    previewLocalProductWorkbook,
    suggestWorkbookFields,
    suggestWorkbookCategories,
    suggestWorkbookMaterials,
    suggestWorkbookProductMaterial,
    createWorkspaceUser,
    getSharedCatalogStatus,
    setWorkspaceSharedCatalog,
    getProduct,
    localProductReplacements,
  }
}
