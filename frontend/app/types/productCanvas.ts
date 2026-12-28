import type { SchemeSlot } from './productScheme'

export type ProductCanvasBlockerCode = 'UNSAVED' | 'REVIEW_PENDING' | 'LAYOUT_PENDING'

export interface ProductCanvasScheme {
  activeSlot: SchemeSlot
  confirmedSlot: SchemeSlot | null
  confirmed: boolean
  slots: SchemeSlot[]
}

export interface ProductCanvasFurnitureItem {
  id: string
  label: string
  x: number
  y: number
  w: number
  h: number
  rotation: number
  layoutConfirmed: boolean
  productId: string | null
  productName: string | null
  variantName: string | null
  price: number | null
  imageUrl: string | null
}

export interface ProductCanvasBlockerDto {
  code: ProductCanvasBlockerCode
  message: string
}

export interface ProductCanvasContext {
  projectId: string
  projectName: string
  floorId: string
  floorName: string
  zoneId: string
  zoneName: string
  revision: number | null
  schemeToken: string | null
  scheme: ProductCanvasScheme
  readOnly: boolean
  reviewConfirmed: boolean
  layoutConfirmed: boolean
  blocker: ProductCanvasBlockerDto | null
  canFormalSelect: boolean
  furniture: ProductCanvasFurnitureItem[]
}
