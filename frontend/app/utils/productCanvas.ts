import type { FurnitureObject } from '~/types/office'
import type { SchemeSlot } from '~/types/productScheme'
import type { ProductCanvasScheme } from '~/types/productCanvas'
import { productSchemeRoute } from './projectBenchRoutes.ts'
import { schemeStateSlots } from './schemeSlots.ts'

export type ProductCanvasBlockerCode = 'UNSAVED' | 'REVIEW_PENDING' | 'LAYOUT_PENDING'

export interface ProductCanvasBlocker {
  code: ProductCanvasBlockerCode
  message: string
}

export const PRODUCT_CANVAS_BLOCKER_MESSAGES: Record<ProductCanvasBlockerCode, string> = {
  UNSAVED: '画布尚未保存，请先保存当前编辑后再进入产品画布',
  REVIEW_PENDING: '当前空间待复核确认，请先完成空间复核',
  LAYOUT_PENDING: '当前空间待确认排版，请先完成排版并确认家具',
}

export const PRODUCT_CANVAS_READ_ONLY_MESSAGE = '当前为只读查看模式，仅可查看产品画布内容，不能进行正式选品'

export function productCanvasBlocker(input: {
  unsaved?: boolean
  reviewConfirmed?: boolean
  layoutConfirmed?: boolean
}): ProductCanvasBlocker | null {
  if (input.unsaved) return { code: 'UNSAVED', message: PRODUCT_CANVAS_BLOCKER_MESSAGES.UNSAVED }
  if (!input.reviewConfirmed) return { code: 'REVIEW_PENDING', message: PRODUCT_CANVAS_BLOCKER_MESSAGES.REVIEW_PENDING }
  if (!input.layoutConfirmed) return { code: 'LAYOUT_PENDING', message: PRODUCT_CANVAS_BLOCKER_MESSAGES.LAYOUT_PENDING }
  return null
}

export function isCanvasSyncUnsaved(state: {
  syncState?: string
  canvasRevision?: number
  savedCanvasRevision?: number
} | null | undefined) {
  if (!state) return false
  if (state.syncState === 'error') return true
  return typeof state.canvasRevision === 'number' && typeof state.savedCanvasRevision === 'number'
    && state.canvasRevision !== state.savedCanvasRevision
}

export function productCanvasEntryBlocker(input: {
  zone?: { reviewConfirmation?: { status?: string } } | null
  furniture?: ReadonlyArray<{ layoutConfirmed?: boolean }>
  unsaved?: boolean
}): ProductCanvasBlocker | null {
  const furniture = input.furniture || []
  return productCanvasBlocker({
    unsaved: input.unsaved,
    reviewConfirmed: input.zone?.reviewConfirmation?.status === 'CONFIRMED',
    layoutConfirmed: furniture.length > 0 && furniture.every(item => !!item.layoutConfirmed),
  })
}

export function productCanvasReadOnly(input: {
  authEnabled: boolean
  auditView?: boolean
  role?: string | null
  hasEditPermission?: boolean
}) {
  if (input.auditView) return true
  if (!input.authEnabled) return false
  return input.role !== 'DEALER' && !input.hasEditPermission
}

export function productCanvasRouteQuery(input: {
  projectId?: string | null
  floorId?: string | null
  zoneId?: string | null
  slot?: string | null
}) {
  const query: Record<string, string> = {}
  if (input.projectId) query.projectId = input.projectId
  if (input.floorId) query.floorId = input.floorId
  if (input.zoneId) query.zoneId = input.zoneId
  if (input.slot === 'A' || input.slot === 'B' || input.slot === 'C') query.slot = input.slot
  return query
}

export function resolveProductCanvasZoneId(
  zones: ReadonlyArray<{ id: string }>,
  requested?: unknown,
  fallback?: string | null,
) {
  const requestedId = typeof requested === 'string' ? requested : ''
  if (requestedId && zones.some(zone => zone.id === requestedId)) return requestedId
  if (fallback && zones.some(zone => zone.id === fallback)) return fallback
  return zones[0]?.id || ''
}

export function resolveProductCanvasScheme(state: {
  activeSlot?: unknown
  confirmedSlot?: unknown
  slots?: unknown
  alternativeSaved?: unknown
} | null | undefined): ProductCanvasScheme {
  const activeSlot: SchemeSlot = state && (state.activeSlot === 'A' || state.activeSlot === 'B' || state.activeSlot === 'C')
    ? state.activeSlot : 'A'
  const slots = schemeStateSlots(state as { activeSlot: SchemeSlot; alternativeSaved?: boolean; slots?: SchemeSlot[] })
  const confirmedSlot: SchemeSlot | null = state && (state.confirmedSlot === 'A' || state.confirmedSlot === 'B' || state.confirmedSlot === 'C')
    ? state.confirmedSlot : null
  return { activeSlot, confirmedSlot, confirmed: !!confirmedSlot, slots }
}

export function productCanvasReturnRoute(floorId: string | undefined, zoneId: string | undefined, canEnterDesign: boolean) {
  if (canEnterDesign && zoneId) return productSchemeRoute(floorId, zoneId)
  const query: Record<string, string> = {}
  if (floorId) query.floorId = floorId
  if (zoneId) query.zoneId = zoneId
  return { path: '/canvas', query }
}

export function productCanvasSummary(items: ReadonlyArray<{
  productId?: string | null
  productName?: string | null
  price?: number | null
}>) {
  let selectedCount = 0
  let pendingCount = 0
  let totalPrice = 0
  for (const item of items) {
    if (item.productId || item.productName) {
      selectedCount++
      totalPrice += typeof item.price === 'number' && Number.isFinite(item.price) ? item.price : 0
    } else {
      pendingCount++
    }
  }
  return { totalCount: items.length, selectedCount, pendingCount, totalPrice }
}

export function productCanvasDisplayItems(furniture: ReadonlyArray<FurnitureObject>) {
  return furniture.map(item => {
    const selected = item.productSelection?.product
    const productId = item.productId || selected?.id || ''
    const productName = selected?.name || ''
    const variantName = selected?.variant || ''
    const price = selected && typeof selected.price === 'number' && Number.isFinite(selected.price)
      ? selected.price : null
    return {
      id: item.id,
      label: item.label || '未命名家具',
      sizeText: `${Math.round(item.w)} × ${Math.round(item.h)} mm`,
      productId,
      productName,
      variantName,
      price,
      hasProduct: !!(productId || productName),
      layoutConfirmed: !!item.layoutConfirmed,
    }
  })
}
