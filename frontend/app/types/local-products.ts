export interface LocalProductVariant {
  id?: string
  name: string
  widthMm: number | null
  depthMm: number | null
  heightMm: number | null
  sizeText?: string
  color?: string
  material?: string
  /** 兼容既有商品目录的售价字段。 */
  referencePrice?: number | null
  /** 仅数据录入员维护商品时可读写。 */
  factoryPrice?: number | null
  /** 仅更新已有规格时使用。省略价格保留原值，主动清空须显式标记。 */
  clearReferencePrice?: boolean
  clearFactoryPrice?: boolean
}

export interface LocalProductImage {
  id?: string
  mediaType: string
  content?: string
}

export interface LocalProductInput {
  id?: string
  revision?: number
  name: string
  categoryCode: string
  factoryCode?: string
  factoryModel: string
  productLevel?: string | null
  variants: LocalProductVariant[]
  images: LocalProductImage[]
}

export type LocalProductSummary = Pick<LocalProductInput, 'name' | 'categoryCode' | 'factoryModel' | 'productLevel'> & {
  id: string
  revision: number
  factoryCode: string
  shelfStatus: 'on' | 'off'
}

export type LocalProductCatalogItem = LocalProductSummary & {
  primaryImageId?: string | null
  minReferencePrice?: number | null
  multipleVariants?: boolean
}

export interface LocalProductDetail {
  product: LocalProductSummary
  variants: LocalProductVariant[]
  images: LocalProductImage[]
  canWrite: boolean
}

export interface LocalProductCapacity {
  used: number
  limit: number
}

export interface LocalProductShelfItem {
  id: string
  revision: number
}

export interface LocalProductShelfResultItem {
  id: string
  shelfStatus: 'on' | 'off'
  revision: number
}

export interface LocalProductShelfResult {
  batchId: string
  shelfStatus: 'on' | 'off'
  products: LocalProductShelfResultItem[]
}

export interface LocalProductPage {
  canWrite: boolean
  products: LocalProductCatalogItem[]
  hasMore: boolean
  onCount: number
  offCount: number
}

export interface LocalProductImportRecord {
  id: string
  fileName: string
  fileBytes: number
  actorName: string
  createdAt: string
  batchCount: number
  productCount: number
}

export interface LocalProductImportDetail {
  record: LocalProductImportRecord
  products: { id: string, name: string, revision: number }[]
}

export interface AdminLocalProductImportDetail extends LocalProductImportDetail {
  deliveries: { batchId: string, state: string, reviewId?: string | null }[]
}

export interface LocalProductWorkbookIssue {
  row: number
  message: string
  sheet?: string | null
  column?: string | null
}

export interface WorkbookVariantEvidence {
  description: string
  descriptionCell?: { sheet: string, row: number, column: string } | null
  factoryPriceCell?: { sheet: string, row: number, column: string } | null
  referencePriceCell?: { sheet: string, row: number, column: string } | null
  materialSource?: 'COLUMN' | 'DESCRIPTION' | null
  materialText?: string | null
  imageKeys?: string[]
  specificationCell?: { sheet: string, row: number, column: string } | null
}

export interface WorkbookMaterialSuggestion {
  material: string
  basis: 'SOURCE_TEXT' | 'IMAGE_TEXT' | 'IMAGE_ESTIMATE' | 'UNKNOWN'
  reason: string
  requiresReview?: boolean
}

export interface SupplierWorkbookPreview {
  products: {
    product: LocalProductInput
    sources: { sheet: string, row: number, column: string }[]
    images: { key: string, selected: boolean }[]
    sourceCategory?: string | null
    variantEvidence?: WorkbookVariantEvidence[]
  }[]
  images: Record<string, LocalProductImage>
}

export interface LocalProductWorkbookPreview {
  existingModels?: string[]
  products: LocalProductInput[]
  errors: LocalProductWorkbookIssue[]
  supplier?: SupplierWorkbookPreview | null
  mappingSheets?: WorkbookMappingSheet[]
  previewId?: string | null
  imageSizes?: Record<string, number>
}

export interface WorkbookImportProgress {
  number: number
  total: number
}

export type WorkbookField = 'MODEL' | 'NAME' | 'PICTURE' | 'SIZE' | 'WIDTH_MM' | 'DEPTH_MM' | 'HEIGHT_MM' | 'COLOR' | 'MATERIAL' | 'CATEGORY' | 'DESCRIPTION' | 'REFERENCE_PRICE' | 'FACTORY_PRICE'
export type WorkbookFieldColumns = Partial<Record<WorkbookField, number>>

export interface WorkbookMappingSheet {
  index: number
  name: string
  headers: { row: number, columns: { index: number, label: string }[] }[]
}

export interface WorkbookMappingSelection {
  sheetIndex: number
  headerRow: number
  columns: WorkbookFieldColumns
}

export interface WorkbookCategoryItem {
  name: string
  size?: string
  material?: string
}
