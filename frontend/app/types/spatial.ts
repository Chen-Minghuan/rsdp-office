export type CoordinateSystem = 'SOURCE_PAGE' | 'WORLD_MM'

export interface Point {
  x: number
  y: number
}

export interface RingPoint extends Array<number> {}

export interface SpatialGeometry {
  type: 'POLYGON'
  coordinateSystem: CoordinateSystem
  outer: Array<[number, number]>
  outerVertexIds: string[]
  holes: Array<Array<[number, number]>>
  holeVertexIds: string[][]
}

export interface RectangleFrame {
  angleDeg: number
  cornerVertexIds: {
    u0v0: string
    u1v0: string
    u1v1: string
    u0v1: string
  }
}

export interface SpatialBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface Derived {
  boundaryAreaM2: number | null
  areaM2: number | null
  rectangleDimensions: { widthMm: number; depthMm: number } | null
  boundsMm: SpatialBounds | null
}

export interface SpaceConfirmation {
  status: 'UNCONFIRMED' | 'CONFIRMED' | 'EXCLUDED'
  confirmationId: string | null
  confirmedRevision: number | null
  confirmedGeometryRevision: number | null
  calibrationRevision: number | null
}

export interface SpatialSpace {
  spaceId: string
  kind: 'ROOM' | 'FUNCTION_ZONE'
  parentSpaceId: string | null
  name: string
  category: string
  /** 展示分类（显示名与色块）；缺省回退 category。不参与排版语义与模板签名。 */
  displayCategory?: string
  /** 自定义展示分类的持久化基色。 */
  displayCategoryColor?: string
  displayCategoryGeneration?: string
  includedInDesign: boolean
  exclusionReason: string | null
  boundaryBasis: 'INNER_WALL_FACE' | 'FUNCTIONAL_DIVISION' | 'UNRESOLVED'
  designGeometry: SpatialGeometry
  rectangleFrame: RectangleFrame | null
  origin: 'VISION' | 'CAD' | 'MANUAL' | 'AGENT'
  evidenceKind: 'REAL_SERVICE' | 'ESTIMATED' | 'DEMO' | 'MANUAL'
  sourceRef: {
    assetId: string
    pageId: string
    runId: string
    sourceSceneId: string
    sourceRoomId: string
  } | null
  confidence: number | null
  geometryRevision: number
  requirementRevision: number
  metadataRevision: number
  derived: Derived
  confirmation: SpaceConfirmation
}

export interface CalibrationSnapshot {
  revision: number
  status: 'UNKNOWN' | 'ESTIMATED' | 'CONFIRMED'
  sourceToWorld: number[] | null
}

export interface Underlay {
  underlayId: string
  sourcePageId: string
  assetId: string
  widthPx: number
  heightPx: number
  imagePixelToWorld: number[] | null
  transformRevision: number
}

export interface SpatialSceneSnapshot {
  schemaVersion: string
  sceneId: string
  projectId: string
  revision: number
  scopeRevision: number
  geometryPolicyVersion: string
  sourcePageId: string
  sourceSceneId: string | null
  failedRunId: string | null
  workingCoordinateSystem: CoordinateSystem
  calibration: CalibrationSnapshot
  underlays: Underlay[]
  spaces: SpatialSpace[]
  walls: any[]
  openings: any[]
  obstacles: any[]
  annotations: any[]
  boundaryRelations: any[]
  issueDispositions: any[]
  layerAvailability: {
    walls: 'AVAILABLE' | 'PARTIAL' | 'UNKNOWN' | 'NOT_APPLICABLE'
    openings: 'AVAILABLE' | 'PARTIAL' | 'UNKNOWN' | 'NOT_APPLICABLE'
    obstacles: 'AVAILABLE' | 'PARTIAL' | 'UNKNOWN' | 'NOT_APPLICABLE'
  }
  qualityIssues: any[]
  tombstones: any[]
  confirmedSceneId: string | null
}

export type SpatialObstacleKind = 'COLUMN' | 'SHAFT' | 'NO_PLACEMENT' | 'DOOR_OPENING' | 'DOOR_CLEARANCE' | 'DOUBLE_DOOR' | 'SLIDING_DOOR' | 'WINDOW' | 'OTHER'

/**
 * 正向家具布置区（GEOM-016）：独立于空间轮廓与障碍物（obstacles）的可选对象。
 * polygonMm 为世界毫米、Y 向上，与 SpatialObstacle.geometry.outer 同一约定；
 * 渲染/画布交互时按 zone.reviewUnit 取反 Y（同 obstacleRing）。
 * 同空间最多一个 isPrimary=true；泡泡图仅作可视化，不限制家具可排范围。
 */
export interface LayoutRegion {
  regionId: string
  spaceId: string
  name: string
  polygonMm: Array<[number, number]>
  /** 编辑语义：rect=矩形；roundedRect=默认圆角矩形；circle=正圆；polygon=自由顶点。ellipse 仅兼容旧数据。 */
  shape?: 'rect' | 'roundedRect' | 'circle' | 'ellipse' | 'polygon'
  /** 标准形状的四点控制框（WORLD_MM）：用于四角缩放和形状切换；实际显示轮廓始终是 polygonMm。 */
  boundsMm?: Array<[number, number]>
  /** 旧椭圆控制框，仅用于兼容读取和显式形状转换；新数据使用 boundsMm。 */
  ellipseBoundsMm?: Array<[number, number]>
  /** 二维画布填充色（#RRGGBB）；缺省使用布置区绿色，不参与几何计算。 */
  color?: string
  /** 二维填充不透明度（0–1）；缺省沿用主区 0.16、非主区 0.07。 */
  fillOpacity?: number
  /** 二维画布边框色（#RRGGBB）；缺省回退填充色。 */
  borderColor?: string
  /** 二维边框不透明度（0–1）；缺省 1。 */
  borderOpacity?: number
  /** 普通状态边框线型；缺省虚线，选中时临时实线高亮但不改写本字段。 */
  borderStyle?: 'solid' | 'dashed'
  /** 屏幕像素描边粗细（1–12）；不随画布缩放改变物理宽度。 */
  borderWidth?: number
  /** 主布置区只用于高亮/聚焦展示，不影响其他区域或家具布局。 */
  isPrimary: boolean
  /** 显隐只影响是否渲染，不改变泡泡图几何。 */
  visible: boolean
  /** 启用状态只影响高亮/虚线显示，不参与家具位置校验。 */
  enabled: boolean
  /** 每条边的距墙量测结果（只读展示；edgeIndex 对应 polygonMm 的边序号，由量测函数刷新，不用于几何内缩）。 */
  wallOffsetsMm?: Array<{ edgeIndex: number; distanceMm: number }>
}

export type SpatialFacilityKind =
  | 'FIRE_FACILITY'
  | 'ELECTRICAL_BOX'
  | 'SKIRTING'
  | 'POWER_OUTLET'
  | 'DATA_OUTLET'
  | 'LIGHTING_POINT'
  | 'PLUMBING'
  | 'ACCESS_PANEL'

/**
 * 设施/点位标注（GEOM-018）：与障碍物分开建模——
 * 点位型（POWER_OUTLET/DATA_OUTLET）：与电箱一致的小矩形占地标记（shape=polygon，边长限 50–600mm，仅画布标记）；
 * 线型（SKIRTING，shape=polyline）；占用型（FIRE_FACILITY/ELECTRICAL_BOX，shape=polygon）。
 * 统一语义：标注与提示用途，不参与排版硬阻断、不扣净面积（excludesFloorArea 恒为 false 的语义等价物）；
 * 占用型的操作净空 clearanceMm 必须来自人工标注，缺省只提示；需要实际禁放时应另建 NO_PLACEMENT 障碍。
 * pointsMm 为世界毫米、Y 向上（同障碍物约定）：polyline=≥2 点；polygon=≥3 点单外环；
 * shape='point' 仅为旧版单点点位数据保留，读取时由 sanitizeFacilities 迁移为矩形，画布不再新建。
 */
export interface SpatialFacility {
  facilityId: string
  kind: SpatialFacilityKind
  subKind?: 'floor' | 'wall'
  spaceId: string
  name?: string
  shape: 'point' | 'polyline' | 'polygon'
  pointsMm: Array<[number, number]>
  /** 点位/占用型的占地尺寸（渲染与净空提示用；不用于扣减面积）。 */
  sizeMm?: { widthMm: number; depthMm: number }
  rotationDeg?: number
  /** 人工标注的操作净空毫米（仅占用型）；缺省仅提示不阻断，不得虚构消防规范数值。 */
  clearanceMm?: number
  /**
   * 消防净空经人工确认后才对受限家具（非座椅类家具）生效，手动放置、自动排版与后端确认共用。
   * 缺失/false 的存量净空按历史提示型标注处理：仅提示不阻断；无可信正数尺寸时明确标记为未设置。
   */
  clearanceConfirmed?: boolean
  /** 显隐只影响渲染。 */
  visible: boolean
  source?: 'MANUAL' | 'CAD_GEOMETRY' | 'AI_VISION'
  note?: string
}

export interface SpatialObstacle {
  obstacleId: string
  kind: SpatialObstacleKind
  spaceId: string | null
  /** 可选用户命名（如迁移自旧排版预留区的名称）；缺省按 kind 显示。 */
  label?: string
  geometry: SpatialGeometry
  excludesFloorArea: boolean
  source?: 'MANUAL' | 'CAD_GEOMETRY' | 'AI_VISION'
}

export interface DraftRequest {
  schemaVersion: string
  baseRevision: number
  clientChangeId: string
  workingCoordinateSystem: CoordinateSystem
  calibrationRevision: number
  spaces: Partial<SpatialSpace>[]
  walls: any[]
  openings: any[]
  obstacles: any[]
  annotations: any[]
  boundaryRelations: any[]
  issueDispositions: any[]
  deletions: Array<{ layer: string; objectId: string; reason: string }>
}

export interface MutationData {
  clientChangeId: string
  sceneId: string
  previousRevision: number
  revision: number
  affectedSpaceIds: string[]
  invalidatedSpaceIds: string[]
  confirmationIds: string[]
  confirmedSceneId: string | null
  scene: SpatialSceneSnapshot
}

export interface ApiResult<T> {
  code: number
  message: string
  data: T
}
