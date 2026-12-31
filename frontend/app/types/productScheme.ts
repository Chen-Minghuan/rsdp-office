import type { OfficeObject, CartItem } from './office'

export const PRODUCT_BUNDLE_LIMIT = 10
export const PRODUCT_BUNDLE_LIMIT_MESSAGE = `最多创建${PRODUCT_BUNDLE_LIMIT}个组合`

export type SchemeSlot = 'A' | 'B' | 'C'
export interface RoomSchemeState {
  activeSlot: SchemeSlot
  alternativeSaved: boolean
  /** 已确认使用的方案槽；null 表示尚未确认。确认期间切换被后端拒绝。 */
  confirmedSlot: SchemeSlot | null
  /** 已创建的方案槽（按 A/B/C 顺序）；旧接口未返回时前端按 alternativeSaved 兼容推断。 */
  slots?: SchemeSlot[]
}

/** 方案对比用的家具摘要（与后端 OfficeSchemeDtos.SlotFurniture 对齐）。 */
export interface SchemeSlotFurniture {
  id: string
  label: string | null
  productName: string | null
  /** 画布毫米尺寸。 */
  w: number
  h: number
}

/** active 为当前激活槽（画布）家具，inactive 为旧版单一非激活槽家具；bySlot 包含所有已创建槽。 */
export interface RoomSchemeSlots {
  activeSlot: SchemeSlot
  active: SchemeSlotFurniture[]
  inactive: SchemeSlotFurniture[]
  bySlot?: Partial<Record<SchemeSlot, SchemeSlotFurniture[]>>
}

export interface SchemeVersion {
  revision: number
  schemeToken: string | null
}

export interface RoomSchemeResult {
  canvas: SchemeVersion & { projectId: string; objects: OfficeObject[] }
  cart: CartItem[]
  scheme: RoomSchemeState | null
}

export interface SchemeVariantOption {
  variantId: string
  displayName: string
}

export interface SchemeFurnitureTarget {
  ids: string[]
  waitingIds: string[]
  label: string
}

export interface RoomProductPreview {
  zoneId: string
  revision: number
  items: BundleItem[]
  assignments: Array<{
    moduleId: string
    moduleLabel: string
    rspuId: string
    variantId: string
    productName: string | null
    variantName: string | null
  }>
  excluded: Array<{ rspuId: string; variantId: string; quantity: number; reason: string }>
}

export interface SchemeProductTarget {
  moduleId: string
  moduleLabel: string
  widthMm: number | null
  depthMm: number | null
  targetCategory: string | null
  waiting: boolean
  compatible: boolean
  reason: string
  minWidthMm: number | null
  maxWidthMm: number | null
  minDepthMm: number | null
  maxDepthMm: number | null
  groupKey: string
}

export interface SchemeProductTargetPreview {
  zoneId: string
  revision: number
  rspuId: string
  variantId: string
  productName: string | null
  variantName: string | null
  productWidthMm: number | null
  productDepthMm: number | null
  targets: SchemeProductTarget[]
}

export interface SchemeProductMatch {
  rspuId: string
  productName: string
  imageUrl: string | null
  variants: SchemeVariantOption[]
  variantId: string
  preview: SchemeProductTargetPreview
  selectedIds: string[]
  allTargets: boolean
  variantRecovery: boolean
}

export type SchemeApplicationDialog =
  | { kind: 'batch-preview'; title: string; source: 'combo'; preview: RoomProductPreview; schemeToken: string | null }

export interface BundleItem {
  rspuId: string
  variantId: string
  quantity: number
}

export interface BundleDisplayItem extends BundleItem {
  available?: boolean
  name: string | null
  variant: string | null
  imageUrl?: string | null
  unitPrice?: number | null
}

export interface ProductBundle {
  bundleId: string
  name: string
  revision: number
  items: BundleDisplayItem[]
  personalFavorite?: boolean
  projectFavoriteIds?: string[]
}

export type ProductBundleFavoriteScope = 'PERSONAL' | 'PROJECT'

export interface ProductBundleFavoriteState {
  bundleId: string
  scope: ProductBundleFavoriteScope
  projectId: string
  selected: boolean
}

export type ProductBundleRenderStatus = 'EMPTY' | 'PREPARING' | 'SUBMITTING' | 'PENDING' | 'RUNNING' | 'POLLING' | 'DOWNLOAD_PENDING' | 'DOWNLOADING' | 'SUCCEEDED' | 'FAILED'

export interface ProductBundleRender {
  renderId: string
  bundleId: string
  bundleRevision: number
  status: ProductBundleRenderStatus
  clientChangeId: string
  prompt: string
  style: 'modern' | 'natural' | 'premium'
  angle: 'perspective' | 'wide' | 'detail'
  lighting: 'daylight' | 'warm' | 'soft'
  imageUrl: string | null
  errorMessage: string | null
  stale: boolean
  updatedAt: string | null
}

export interface ProposalConfirmation {
  confirmationId: string
  canvasRevision: number
  confirmedAt: string
  current: boolean
}
