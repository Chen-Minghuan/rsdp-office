import type { LocalProductCatalogItem } from './local-products'

export interface CatalogCapabilities {
  managed: boolean
}

export interface ImportedProduct {
  sourceChannel?: string | null
  ownerFactoryCode?: string | null
  sourceFactoryName?: string | null
  rspuId: string
  rspuCode: string | null
  externalCode: string | null
  productName: string | null
  productLevel?: string | null
  categoryPath?: string[] | null
  colorPrimaryName?: string | null
  primaryImageUrl: string | null
  retailPrice: number | null
  minReferencePrice?: number | null
  multipleVariants?: boolean
  status: string | null
}

export interface ProductImportIssue {
  rowIndex: number
  externalCode: string | null
  rspuId: string | null
  reason: string
}

export interface CleansingIssue {
  rowIndex: number
  field: string
  original: string
  cleaned: string
  message: string
}

export interface DataCleansingReport {
  cleanedRows: number
  issuesFound: number
  issues: CleansingIssue[]
}

export interface ProductImportResult {
  totalRows: number
  successCount: number
  failedCount: number
  skippedCount: number
  embeddedImageCount?: number
  imagePreviews?: string[]
  failures: ProductImportIssue[]
  warnings: ProductImportIssue[]
  cleansingReport: DataCleansingReport
}

export interface ProductImportRecord {
  id: string
  fileName: string
  createdAt: string
  updateIfExists: boolean
  result: ProductImportResult | null
  error: string | null
}

export interface ProductVariant {
  retailPrice?: number | null
  variantId: string
  displayName: string
  sizeCode: string | null
  sizeText: string | null
  dimensions: string | null
  dimensionsText?: string | null
  widthMm?: number | null
  productLevel?: string | null
  packageCount: number | null
  packageVolumeCbm: number | null
  grossWeight: number | null
  colorCode: string | null
  colorText: string | null
  materialCode: string | null
  materialText: string | null
  status: string
  createdAt: string | null
  updatedAt: string | null
}

export interface ProductImage {
  imageId: string
  variantId: string | null
  imageType: string
  storageUrl: string
  primary: boolean
  fileSize: number | null
  width: number | null
  height: number | null
  format: string | null
  createdAt: string | null
}

export interface ProductDetail {
  sourceChannel?: string | null
  ownerFactoryCode?: string | null
  sourceFactoryName?: string | null
  rspuId: string
  rspuCode: string | null
  externalCode: string | null
  productName: string | null
  productLevel?: string | null
  categoryPath?: string[] | null
  sceneTags?: string[] | null
  styleCodes?: string[] | null
  warrantyYears?: number | null
  colorPrimaryName: string | null
  materialTags?: string[]
  description: string | null
  retailPrice: number | null
  primaryImageUrl: string | null
  detailImageUrls: string | null
  status: string | null
  createdAt: string | null
  updatedAt: string | null
  deletedAt: string | null
  variants: ProductVariant[]
  images: ProductImage[]
}
export interface CatalogProductFilters {
  levels: string[]
  spaceTypes: string[]
  productTypes: string[]
  materials: string[]
  colors: string[]
  // 功能特点字典：CABLE_HOLE 带穿线孔、UPHOLSTERED_SEAT 软包坐卧、NAP 可午休、TABLE_TOP 桌几台面、
  // LEISURE 休闲放松、MODULAR 模块组合、TUCK_UNDER_DESK 可推入桌底、FOLDABLE 可折叠伸缩、SPACE_SAVING 省空间
  features: string[]
  widthRanges: string[]
  legTypes: string[]
  storageTypes: string[]
}

export interface CatalogFacetOption {
  code: string
  label: string
  count: number
  disabled: boolean
}

export type CatalogFacetGroups = Record<keyof CatalogProductFilters, CatalogFacetOption[]>

export interface CatalogFacets {
  groups: CatalogFacetGroups
}

export interface CatalogProductPage {
  rows: ImportedProduct[]
  total: number
  catalogTotal: number
  activeTotal: number
  page: number
  size: number
  facets: CatalogFacets
}

export type CatalogBrowseRow = { local: LocalProductCatalogItem, shared: null } | { local: null, shared: ImportedProduct }

export interface CatalogBrowsePage {
  rows: CatalogBrowseRow[]
  total: number
  catalogTotal: number
  localTotal: number
  canManageLocal: boolean
  sharedUnavailable: boolean
}

export interface CatalogBrowseFacets {
  localCategories: string[]
  sharedCategories: string[]
  colors: string[]
  sharedUnavailable: boolean
  advanced?: CatalogFacets
}
