import type { FurnitureObject, ZoneObject } from './office'

export interface RenderPreviewSnapshot {
  zone: Partial<ZoneObject>
  furniture: Array<Partial<FurnitureObject>>
}

export interface RenderSceneReference {
  png: string
  frame: { originX: number; originY: number; scale: number }
  /** 图1 中各家具标签锚点的像素坐标（1536×1024），供后端按 F 编号绘制同机位编号图。 */
  labelPoints?: Array<{ furnitureId: string; x: number; y: number }>
  instanceProjections?: RenderInstanceProjection[]
}

export type RenderImageBox = [number, number, number, number]
interface RenderModelRoute {
  gatewayHost?: string
  requestedModel?: string
  protocol?: string
}
export type RenderInstanceProjection = { furnitureId: string } & (
  { visibility: 'VISIBLE'; bbox1000: RenderImageBox } | { visibility: 'NOT_VISIBLE' }
)

export interface RenderProductHotspots {
  version: 'product-hotspots-v1' | 'product-hotspots-v2'
  batchId?: string
  coordinateSystem: 'IMAGE_1000'
  status: 'PENDING' | 'READY' | 'PARTIAL' | 'UNAVAILABLE'
  totalCount: number
  locatedCount: number
  candidateCount?: number
  unlocatedCount?: number
  rawBoxCount?: number
  validBoxCount?: number
  recoveredCount?: number
  reasonCounts?: Record<string, number>
  requests?: Array<RenderModelRoute & {
    source: 'VISION_FULL' | 'VISION_REGION'
    modelId?: string
    protocol?: string
    requestedModel?: string
    model?: string
    providerRequestId?: string
    targetCount?: number
    maxTokens?: number
    reasoningEffort?: string
    elapsedMs?: number
    httpStatus?: number
    finishReason?: string
    promptTokens?: number
    completionTokens?: number
    reasoningTokens?: number
    returnedCount?: number
    rawBoxCount?: number
    validBoxCount?: number
    cropPixels?: RenderImageBox
    imageSize?: [number, number]
    targets?: string[]
    reason?: string
  }>
  reason?: string
  items: Array<{
    furnitureId: string
    furnitureReferenceId: string
    productReferenceId: string
    productId: string
    projectedBbox1000?: RenderImageBox
    resultBbox1000?: RenderImageBox
    status: 'PENDING' | 'LOCATED' | 'CANDIDATE' | 'UNLOCATED'
    source?: 'VISION_VERIFIED' | 'VISION_FULL' | 'VISION_REGION'
    identityStatus?: 'CONFIRMED' | 'UNCERTAIN'
    projectionStatus?: 'MATCH' | 'DEVIATION' | 'UNAVAILABLE'
    iou?: number
    centerOffset?: number
    areaRatio?: number
    reason?: string
  }>
}

export interface RenderDecoration {
  theme: 'slate' | 'oak'
  plant: boolean
  wallAccent: boolean
  linearLights: boolean
}

export interface RenderPreviewRequest {
  clientChangeId: string
  zoneId: string
  canvasRevision: number
  confirmationId?: string
  model: string
  expectedSnapshot: RenderPreviewSnapshot
  style?: string
  view: 'AUTO' | 'ISOMETRIC' | 'INTERIOR'
  instructions: string
  sceneReference?: RenderSceneReference
  expectedDecorationRegions?: Array<Array<[number, number]>>
  preserveLayout?: boolean
  decoration?: RenderDecoration
  promptMode?: 'TECHNICAL_V10' | 'CONCISE_V11'
  referenceMode?: 'GUIDE_PLAN_PRODUCT' | 'GUIDE_PRODUCT'
  promptExtend?: boolean
  seed?: number
  sampleIndex?: number
}

export interface RenderModelOptions {
  models: string[]
  options?: RenderModelOption[]
}

export interface RenderModelOption {
  id: string
  label: string
  format: string
  alternateFormat?: string | null
  capabilities: {
    fixedScene: boolean
    decoration: boolean
    decorProducts: boolean
    decorOrientationPlan?: boolean
    preserveLayout: boolean
    instanceAudit: boolean
    promptExtend: 'DIRECT' | 'AUTOMATIC' | 'NONE'
    seed: boolean
    background: boolean
    maxReferences: number
  }
}

export interface RenderQualityAudit {
  status: 'PASS' | 'FAIL' | 'UNCERTAIN' | 'UNAVAILABLE'
  model?: string
  route?: RenderModelRoute
  failureCode?: 'QUEUE_FULL' | 'TIMEOUT' | 'UNAVAILABLE'
  reason?: string
  furnitureCount?: { expected: number; observed?: number; status: 'PASS' | 'FAIL' | 'UNCERTAIN' }
  layout?: { status: 'PASS' | 'FAIL' | 'UNCERTAIN'; reason?: string }
  architecture?: { status: 'PASS' | 'FAIL' | 'UNCERTAIN'; reason?: string }
  imageQuality?: { status: 'PASS' | 'FAIL' | 'UNCERTAIN'; reason?: string }
  items?: Array<{ furnitureReferenceId: string; productReferenceId?: string; status: 'PASS' | 'FAIL' | 'UNCERTAIN'; reason?: string }>
}

export type RenderPoint1000 = [number, number]
export interface RenderSpatialImageGeometry {
  groundCenter1000: RenderPoint1000
  groundPolygon1000: RenderPoint1000[]
}
export interface RenderFurnitureSpacing {
  version: 'furniture-spacing-v1'
  unit: 'mm'
  modules: Array<{ referenceId: string; furnitureId: string; nearest?: { referenceId: string; edgeGapMm: number; centerDistanceMm: number } }>
  adjacent: Array<{ from: string; to: string; axis: 'width' | 'depth'; edgeGapMm: number; touching: boolean }>
  joinedRows: string[][]
  description: string
}
export interface RenderSpatialControl {
  version: 'spatial-control-v1'
  room: { planPolygon1000: RenderPoint1000[]; guidePolygon1000: RenderPoint1000[] }
  furniture: Array<{
    F: string; furnitureId: string; P?: string; type?: string
    worldCenterMm: [number, number]; worldSizeMm: [number, number]
    worldGroundPolygon: Array<[number, number]>; rotation: number; heightMm: number
    plan: RenderSpatialImageGeometry; guide: RenderSpatialImageGeometry
  }>
  layoutSemantics?: Array<{ description: string }>
  furnitureSpacing?: RenderFurnitureSpacing
}
export interface RenderGeometryAudit {
  version: 'geometry-audit-v1'
  status: 'PASS' | 'FAIL' | 'UNCERTAIN' | 'UNAVAILABLE'
  reason?: string
  composition?: { status: string; reason?: string; singleScene?: boolean; containsReferenceBoard?: boolean; containsPlan?: boolean; containsLabels?: boolean; containsCollage?: boolean; cameraMatchesGuide?: boolean }
  room?: { status: string; reason?: string; iou?: number }
  furnitureCount?: { expected: number; observed: number; status: string }
  items?: Array<{ referenceId: string; productReferenceId?: string; detectionId?: string; status: 'PASS' | 'FAIL' | 'REVIEW' | 'UNCERTAIN'; reason?: string; centerErrorRatio?: number; groundPolygonIou?: number; confidence?: number; expectedGroundCenter1000?: RenderPoint1000; observedGroundCenter1000?: RenderPoint1000 }>
}

export interface ProductVisualProfile {
  schemaVersion: string
  productId: string
  rspuId: string
  variantId: string
  cacheKey: string
  agentModel: string
  agentPromptVersion: string
  appearancePrompt?: string
  assemblyConstraints?: string[]
  uncertainties?: string[]
  views?: Array<{
    imageId: string
    imageSha256: string
    view: string
    imageComposition?: 'SINGLE_PRODUCT' | 'PRODUCT_SET' | 'MULTIPLE_PRODUCTS' | 'MULTI_VIEW' | 'UNKNOWN'
    target?: { status: 'IDENTIFIED' | 'AMBIGUOUS' | 'NOT_FOUND' | 'UNKNOWN'; category?: string; description?: string; bbox?: number[]; confidence?: number }
    containsNonTargetProducts?: boolean
    requiresSubjectIsolation?: boolean
    originalImageSuitableForDirectGeneration?: boolean
    confidence: number
    wholeProductVisible: boolean
    suitableAsPrimary: boolean
    warnings: string[]
  }>
}

export interface RenderProductUnderstanding {
  status: 'SUCCEEDED' | 'PARTIAL' | 'UNAVAILABLE' | 'DISABLED' | 'NOT_REQUIRED'
  agentModel?: string
  agentPromptVersion?: string
  schemaVersion?: string
  cacheHits: number
  generatedCount: number
  maxNewProductsPerRender?: number
  items?: Array<{ productId: string; status: string; profileCacheKey?: string; warnings: string[] }>
}

export interface RenderPreview {
  modelOption?: RenderModelOption
  previewId: string
  zoneId: string
  zoneName: string
  canvasRevision: number
  purpose: 'CONCEPT_PREVIEW' | 'CONFIRMED_SCHEME'
  confirmationId?: string
  model: string
  style: string
  view: 'AUTO' | 'ISOMETRIC' | 'INTERIOR'
  instructions: string
  status: 'SUBMITTING' | 'PENDING' | 'RUNNING' | 'POLLING' | 'DOWNLOAD_PENDING' | 'DOWNLOADING' | 'SUCCEEDED' | 'FAILED'
  failureStage?: 'DOWNLOAD'
  generationStage?: 'QUEUED' | 'PREPARING' | 'GENERATING' | 'SAVING'
  decoration?: RenderDecoration
  snapshot: RenderPreviewSnapshot
  stale: boolean
  imageUrl?: string
  preserveLayout?: boolean
  instanceAudit?: {
    status: 'PASS' | 'FAIL' | 'UNCERTAIN' | 'UNAVAILABLE'
    expectedDesks?: number
    completeDesks?: number
    reason?: string
    items?: Array<{ referenceId: string; status: 'PASS' | 'FAIL' | 'UNCERTAIN'; reason: string }>
    observations?: Array<{ detectionId: number; kind: string; state: string; reason: string }>
  }
  layoutSafeImageUrl?: string
  layoutSafeTone?: boolean
  agentStatus?: string
  productUnderstanding?: RenderProductUnderstanding
  layoutContext?: { version: string; widthMm: number; depthMm: number; netAreaM2: number; furnitureCount: number; primaryCount: number; rowCount: number; columnCount: number; wallClearancesMm: Partial<Record<'left'|'right'|'top'|'bottom', number>>; groupGaps: Array<{axis:'x'|'y';distanceMm:number;count:number}>; reservedAreas: unknown[]; sourceDrawing: {status:string;sourceName?:string;roomLabel?:string;analysisId?:string;referenceImageUrl?:string}; openingsKnown: boolean; openings?: Array<{obstacleId:string;kind:string;wallIndex:number;widthMm:number;heightSource:string}>; unresolvedOpeningIds?: string[] }
  layoutGuideUrl?: string
  sourceType?: 'whiteModelView' | 'spaceGuide' | 'sharedThreeScene' | 'decoratedThreeScene'
  viewImageUrl?: string
  productImagesUsed?: boolean
  generationTiming?: { requestStartedAt: number; submitStartedAt?: number; submittedAt?: number; firstRunningAt?: number; lastPolledAt?: number; providerCompletedAt?: number; readyAt?: number; failedAt?: number; totalMs: number; preparationMs?: number; submitMs?: number; providerMs?: number; downloadMs?: number; guideMs?: number; collectionMs?: number; understandingMs?: number; drawingMs?: number; compilationMs?: number; queueWaitMs?: number }
  generationExperiment?: { promptMode: string; promptVersion: string; referenceMode: string; promptExtend: boolean; promptExtendMode?: string; seed?: number; sampleGroup: string; sampleIndex?: number; planHasInstanceLabels?: boolean }
  auditPending?: boolean
  qualityAuditPending?: boolean
  canRetryQualityAudit?: boolean
  locationPending?: boolean
  locationError?: string
  canRetryLocation?: boolean
  productReferences?: {
    version: string
    modelRoute?: { modelName?: string; gatewayHost?: string; format?: string }
    productHotspots?: RenderProductHotspots
    previousProductHotspots?: RenderProductHotspots
    failedLocation?: RenderProductHotspots
    furnitureBindings?: Array<{ referenceId: string; furnitureId: string; type: string; location: string; centerX: number; centerY: number; rotation: number; productId: string; productReferenceId: string }>
    items: Array<{
      referenceId: string
      productId: string
      name: string
      variant: string
      imageUrl: string
      imageSha256: string
      generationImageSha256?: string
      usedImageCount?: number
      availableImageCount?: number
      candidateImageCount?: number
      agentStatus?: string
      visualProfile?: ProductVisualProfile
      images?: Array<{viewId:string;imageUrl:string;imageSha256:string;sourceImageSha256?:string;generationImageSha256?:string;isolationMethod?:string;targetBbox?:number[];appliedCropPixels?:number[];requiresManualReview?:boolean}>
      candidateImages?: Array<{viewId:string;imageUrl:string;imageSha256:string}>
      warnings?: string[]
      furnitureNumbers: number[]
      furnitureReferenceIds?: string[]
      quantity?: number
    }>
    sheetUrls: string[]
    planGuideUrl?: string
    bindingGuideUrl?: string
    generationImages?: Array<{ role: string; url: string; sha256: string }>
    spatialControl?: RenderSpatialControl
  }
  qualityAudit?: RenderQualityAudit
  geometryAudit?: RenderGeometryAudit
  planGuideUrl?: string
  referenceUrl?: string
  errorMessage?: string
  providerTaskId?: string
  providerRequestId?: string
  createdAt: string
}
