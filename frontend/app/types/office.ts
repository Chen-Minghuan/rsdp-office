import type { CustomOfficeModule } from './officeModule'
import type { OfficeLayoutMode, OfficeLayoutSpacing } from '~/utils/officeAutoLayout'
import type { OfficeLayoutSettingsMeta } from './officeArrangement'

export type ZoneType =
  | 'OPEN_OFFICE'
  | 'MEETING_ROOM'
  | 'EXECUTIVE_OFFICE'
  | 'RECEPTION'
  | 'COLLABORATION'
  | 'TRAINING_ROOM'
  | 'PHONE_BOOTH'
  | 'PANTRY'
  | 'PRINT_AREA'
  | 'STORAGE'
  | 'SERVER_ROOM'
  | 'CORRIDOR'
  | 'BATHROOM'
  | 'OTHER'

/** 设计复核确认（SPACE_REVIEW）；凭据由服务端签发，普通保存不能伪造。 */
export interface SpaceReviewConfirmation {
  status: 'UNCONFIRMED' | 'CONFIRMED' | 'STALE'
  confirmSource?: 'MANUAL' | 'SYSTEM_AUTO'
  confirmedCanvasRevision?: number
  confirmedByUserId?: string
  confirmedAt?: string
}

export interface CustomerCommentTextBlock {
  type: 'text'
  text: string
}

export interface CustomerCommentProductBlock {
  type: 'product'
  mentionId: string
  productId: string
  productName: string
}

export type CustomerCommentBlock = CustomerCommentTextBlock | CustomerCommentProductBlock

export interface CustomerComment {
  version: 1
  blocks: CustomerCommentBlock[]
}

export interface ZoneObject {
  id: string
  kind: 'zone'
  x: number
  y: number
  w: number
  h: number
  name: string
  zoneType: ZoneType
  seats: number
  note: string
  customerComment?: CustomerComment
  tone: ToneKey
  calibratedWidth?: number
  calibratedHeight?: number
  pixelToMeter?: number
  /** 文档空间 ID；手画保存时用于明确绑定，不参与名称匹配。 */
  structureSpaceId?: string
  /** 防误编辑锁：允许查看、进入和作为复制源，阻止空间及家具修改。 */
  locked?: boolean
  /** 识别来源多边形（毫米坐标），存在时优先渲染真实轮廓。 */
  polygon?: Array<[number, number]>
  /** 来源：recognition / user_annotation。 */
  source?: 'recognition' | 'user_annotation'
  /** 几何来源：cad_geometry / ai_vision / manual_geometry。 */
  geometrySource?: 'cad_geometry' | 'ai_vision' | 'manual_geometry'
  /** 设计复核确认状态；与排版确认、客户方案确认相互独立。 */
  reviewConfirmation?: SpaceReviewConfirmation
  /** 空间是否已确认（纳入方案）。 */
  confirmed?: boolean
  /** 确认时间戳。 */
  confirmedAt?: number
  /** 实际宽度（毫米），用于尺寸双向编辑。 */
  actualWidthMm?: number
  /** 实际进深（毫米），用于尺寸双向编辑。 */
  actualDepthMm?: number
  /** 展示分类（SPACE-001）：决定显示名与色块；缺省时由 zoneType 反推，不写库。 */
  displayCategory?: string
  /** 自定义展示分类的基色：创建时分配一次并持久化，整层同分类同色。 */
  displayCategoryColor?: string
  displayCategoryGeneration?: string
  /** 用户手动选过功能分区：后续自动识别不覆盖。 */
  displayCategoryManual?: boolean
  /** 净高度（毫米），由设计师填写；缺省使用默认示意高度，不属于识别结果。 */
  clearHeightMm?: number
  /** Geometry basis of polygon/x/y/w/h. Old px drafts stay uncalibrated. */
  reviewUnit?: 'mm' | 'source'
  /** 稳定底图归属：该空间的坐标校准随哪一张底图变化；缺失表示独立几何。 */
  calibrationDrawingId?: string
  sourceAnalysisId?: string
  sourceAnalysisRevision?: number
  sourceImageSha256?: string
  contourCorrection?: { sourceAnalysisId: string; sourceAnalysisRevision: number; canvasRevision: number }
  spaceTemplateId?: string
  templateSpaceId?: string
  /** CAD source bounds are Y-up; stored design rings use Y-down. */
  sourceYAxis?: 'up' | 'down'
  sourcePolygon?: Array<[number, number]>
  /** Original page units to canonical millimetres; shared by the page. */
  mmPerSourceUnit?: number
  evidenceKind?: 'DEMO' | 'REAL_SERVICE' | 'MANUAL' | 'ESTIMATED'
  obstacles?: import('./spatial').SpatialObstacle[]
  /** 正向家具布置区（GEOM-016）；缺省=无布置区，维持全房间可排布。 */
  layoutRegions?: import('./spatial').LayoutRegion[]
  /** 设施/点位标注（GEOM-018）；提示用途，不参与硬校验与净面积。 */
  facilities?: import('./spatial').SpatialFacility[]
  /** 空间层高（毫米），仅作空间附属属性记录。 */
  ceilingHeightMm?: number
  layoutPreferences?: import('./layoutPlanning').LayoutPreferences
  /** 兼容曾保存的连线标注。当前测距读数仅在页面内保留。 */
  measureLinks?: import('~/utils/objectMeasurements').MeasureLinkObject[]
}

export interface NoteObject {
  /** 单空间设计中的附属内容；无归属的内容仅在总览展示。 */
  zoneId?: string
  id: string
  kind: 'note'
  x: number
  y: number
  text: string
}

export interface ArrowObject {
  /** 单空间设计中的附属内容；无归属的内容仅在总览展示。 */
  zoneId?: string
  id: string
  kind: 'arrow'
  x: number
  y: number
  x2: number
  y2: number
}

export interface ReferenceObject {
  /** 单空间设计中的附属内容；无归属的内容仅在总览展示。 */
  zoneId?: string
  id: string
  kind: 'reference'
  x: number
  y: number
  caption: string
  image?: string
}

export interface FurnitureObject {
  /** Only an explicitly generated group may be replaced by replanning. */
  layoutGroupId?: string
  layoutClusterId?: string
  layoutRole?: 'primary' | 'seat'
  /** Manual workstation growth is independent of replaceable automatic layout groups. */
  manualGroupId?: string
  manualUnitId?: string
  manualUnitIndex?: number
  manualUnitKind?: 'single' | 'pair'
  manualPartIndex?: number
  manualParentId?: string
  manualParentAnchorId?: string
  manualDeskRole?: 'main' | 'continuation'
  manualChainOrder?: number
  manualFlowAngle?: number
  manualFlowStepMm?: number
  /** 共享家具模板目录的图例；与实际商品引用分开。 */
  furnitureTemplateId?: string
  /** Immutable definition for a custom instance, independent of local catalog edits. */
  moduleSnapshot?: CustomOfficeModule
  layoutSettings?: { mode: OfficeLayoutMode; spacing: OfficeLayoutSpacing } & OfficeLayoutSettingsMeta
  mixedBundleId?: string
  layoutReference?: { analysisId: string; revision: number; evidence: 'ESTIMATED' | 'MANUAL'; adjusted?: boolean }
  wingWidthMm?: number
  heightMm?: number
  spaceTemplateId?: string
  templateSpaceId?: string
  id: string
  kind: 'furniture'
  x: number
  y: number
  w: number
  h: number
  rotation: number
  /** Reflect the drawn glyph within the same physical footprint. */
  mirrorX?: boolean
  mirrorY?: boolean
  productId: string
  zoneId: string
  label?: string
  /** 单件家具防误编辑锁：可选中查看，阻止拖动、删除、批量变换和样式粘贴，可撤销并随画布保存。 */
  locked?: boolean
  /** 该家具是否属于已确认的排版。 */
  productSelection?: import('./moduleRecommendation').ModuleProductCandidate & { cartLineId: string; sourceCanvasRevision: number }
  layoutConfirmed?: boolean
}

export interface ProductComboItem {
  productId: string
  qty: number
  optional?: boolean
}

export interface ProductCombo {
  id: string
  name: string
  desc: string
  style?: string
  kind: 'workstation' | 'meeting' | 'reception' | 'executive' | 'collaboration'
  uses: ZoneType[]
  items: ProductComboItem[]
  price: number
}

export type OfficeObject = ZoneObject | NoteObject | ArrowObject | ReferenceObject | FurnitureObject

export type ToneKey = 'blue' | 'green' | 'yellow' | 'purple' | 'pink'

export type CanvasMode = 'overview' | 'design'

export interface DrawingTrace {
  version: 1
  id: string
  previewUrl: string
  previewBounds: import('~/types/floorPlan').FloorPlanDrawingBounds
  sourceYAxis: 'up' | 'down'
  mmPerSourceUnit?: number
}

/** 底图像素与毫米之间的已确认比例；绑定具体上传，换图后不会被沿用。 */
export interface DrawingCalibration {
  version: 1
  drawingId: string
  mmPerSourceUnit: number
}

export interface ProjectFile {
  /** Stable identity for this upload; replacing a same-named file creates a new identity. */
  drawingId?: string
  analysisId?: string
  appliedAnalysisId?: string
  analysisPageNumber?: number
  trace?: DrawingTrace
  reviewCalibration?: DrawingCalibration
  /** 换图后尚未替换的设计所绑定的上一张图纸。 */
  previousDesignDrawing?: Omit<ProjectFile, 'previousDesignDrawing'>
  name: string
  size: number
  type: string
  mock: boolean
}

export interface CartItem {
  id: string
  productId: string
  zoneId: string | null
  zoneName: string
  qty: number
  /** 若来自组合推荐，记录组合 ID。 */
  comboId?: string
}

export type ProductCatalogStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface Product {
  rspuId?: string
  variantId?: string
  widthMm?: number
  depthMm?: number
  heightMm?: number
  id: string
  name: string
  /** 商品级等级（S/A/B/C），推荐候选用于卡片展示；本地商品没有该字段。 */
  productLevel?: string | null
  /** RSPU 主色原文；空值表示未分类。 */
  colorPrimaryName?: string
  desc: string
  variant: string
  price: number
  projectPriced?: boolean
  kind: 'workstation' | 'chair' | 'meeting' | 'sofa' | 'desk' | 'cabinet' | 'other'
  uses: ZoneType[]
  widthCm: number
  depthCm: number
  imageUrl?: string
}

/** 项目报价口径：系数或毛利率（毛利率以小数传输，0.35 表示 35%）。 */
export type QuotationPricingMode = 'COEFFICIENT' | 'MARGIN'

export interface QuotationLine {
  requiresPriceVerification?: boolean
  productId: string
  rspuId: string | null
  productName: string
  imageUrl: string | null
  variant: string | null
  qty: number
  factoryPrice: number | null
  unitPrice: number | null
  subtotal: number | null
  /** 无法计价的原因；为空表示可计价。 */
  issue: string | null
}

export interface QuotationSpace {
  zoneId: string
  zoneName: string
  lines: QuotationLine[]
  factoryTotal: number
  dealTotal: number
}

export interface QuotationFloor {
  floorId: string
  floorName: string
  spaces: QuotationSpace[]
  factoryTotal: number
  dealTotal: number
}

export interface QuotationTotals {
  lineCount: number
  missingFactoryPriceLines: number
  factoryTotal: number
  dealTotal: number
}

export interface ProjectQuotationPreview {
  /** 按经销区及项目设置锁定系数和单价，旧版试算未返回该字段。 */
  managedPricing?: boolean
  proposalConfirmationIds?: Record<string, string>
  projectId: string
  projectName: string
  pricingMode: QuotationPricingMode
  pricingValue: number
  generatedAt: string
  floors: QuotationFloor[]
  totals: QuotationTotals
}

export interface QuotationRecordLine {
  floorId: string
  floorName: string
  zoneId: string | null
  zoneName: string
  productId: string
  rspuId: string | null
  productName: string
  variant: string | null
  imageUrl: string | null
  qty: number
  factoryPrice: number | null
  unitPrice: number | null
  subtotal: number | null
  issue: string | null
}

/** 报价附加费用：名称与金额随确认快照保存。 */
export interface QuotationFee {
  name: string
  amount: number | null
}

/** 已确认报价单：确认时的价格与名称快照，只读。 */
export interface ProjectQuotationRecord {
  quotationId: string
  projectId: string
  projectName: string
  revision: number
  status: 'CONFIRMED' | 'SUPERSEDED' | 'STALE'
  pricingMode: QuotationPricingMode
  pricingValue: number
  goodsTotal: number
  goodsGrossProfit?: number
  serviceFee: number
  logisticsFee: number
  fees: QuotationFee[]
  totalAmount: number
  lineCount: number
  missingPriceLines: number
  createdBy: string | null
  createdAt: string
  lines: QuotationRecordLine[]
}

/** 最近一条报价记录（任意状态）的摘要：用于方案确认页展示上一次报价时间。 */
export interface ProjectQuotationLatest {
  quotationId: string
  status: 'CONFIRMED' | 'SUPERSEDED' | 'STALE'
  revision: number
  createdAt: string
}

/** 当前报价草稿与最近一次已确认报价的比对结果。 */
export interface ProjectQuotationMatch {
  matched: boolean
  quotationId: string | null
  revision: number | null
  createdAt: string | null
  proposalError?: string | null
}

export interface ConfirmQuotationLine {
  floorId: string
  zoneId: string | null
  zoneName: string
  productId: string
  qty: number
  unitPrice: number | null
  expectedLocalReferencePrice?: number
  expectedDisplayPrice?: number
}

export interface ConfirmQuotationRequest {
  proposalConfirmationIds: Record<string, string>
  pricingMode: QuotationPricingMode
  pricingValue: number
  fees: QuotationFee[]
  lines: ConfirmQuotationLine[]
}
