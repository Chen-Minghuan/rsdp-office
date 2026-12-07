import type { Product, OfficeObject, ProjectFile } from './office'

export interface ModuleRecommendationRequest {
  zoneId: string
  moduleId: string
  canvasRevision: number
  allowRotation: boolean
  schemeToken?: string | null
  rspuId?: string
  productId?: string
  applyToSameModules?: boolean
  targetIds?: string[]
}
export type ModuleSeatStyle = 'MESH_BACK' | 'MOLDED_SHELL' | 'UPHOLSTERED'

export interface ModuleStyleRecommendationRequest {
  layout: ModuleRecommendationRequest
  seatStyle?: ModuleSeatStyle
  description: string
}

export interface ModuleProductCandidate {
  product: Product
  tier: 'CLOSE' | 'RELAXED' | 'SMALL'
  fitRatio: number
  relevanceScore?: number
  matchReason?: string
  preferenceMatch?: string
  rotationDeg: number
  remainingWidthMm: number
  remainingDepthMm: number
}
export interface ModuleRecommendation {
  moduleId: string
  zoneId: string
  canvasRevision: number
  widthMm: number
  depthMm: number
  targetCategory?: string | null
  sameModuleCount: number
  missingDimensions: number
  eligibleVariantCount: number
  seatStyleAvailable?: boolean
  styleRanking?: {
    applied: boolean
    preferenceMatched: boolean
    textRanked: boolean
    imageRanked: boolean
    textUnavailable: boolean
    imageUnavailable: boolean
  }
  candidates: ModuleProductCandidate[]
}
export interface ModuleProductSelection {
  canvas: {
    projectId: string
    objects: OfficeObject[]
    files: ProjectFile[]
    revision: number
  }
  cartItems: Array<{ lineId: string; projectId: string; zoneId: string; zoneName: string; productId: string; qty: number }>
  match: ModuleProductCandidate
}
