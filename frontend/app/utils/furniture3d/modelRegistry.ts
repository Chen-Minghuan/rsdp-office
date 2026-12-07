/**
 * 3D 家具模型资源映射层（RENDER-004 P2）。
 * 家具布局实例 → 类别/模板 → 已选真实商品 → 已注册 GLB 模型；查不到逐级回退，最终回退白模方块。
 * 模型资源必须声明单位与原始尺寸，缩放只影响渲染，绝不回写商品业务尺寸。
 */

export type FurnitureModelStatus = 'draft' | 'pipeline_valid' | 'approved'

export interface FurnitureModelAsset {
  /** 稳定资源键（去重与缓存键）。 */
  key: string
  /** GLB 资源地址（本站相对路径或同源地址）。 */
  url: string
  /** 模型文件的原始单位。 */
  unit: 'mm' | 'm'
  /** 模型在自身单位下换算为毫米的原始外包尺寸，用于把模型规范缩放进业务占地。 */
  nativeSizeMm: { widthMm: number; depthMm: number; heightMm: number }
  /** 锚点约定：底面中心落地。 */
  anchor: 'floor-center'
  /** 结构款键：同框架不同面料/颜色共享同一几何，不重复建模。 */
  frameKey?: string
  /** 材质变体键：只记录变体身份，不在注册层复制几何。 */
  materialKey?: string
  /** pipeline_valid 自动载入并标待复核；approved 已人工复核。仅 draft 不进入默认白模。 */
  status?: FurnitureModelStatus
  visualReviewStatus?: 'unreviewed' | 'approved'
  visualReviewedBy?: string
  visualReviewedAt?: string
  /** 可选质检指标：标准视角轮廓 IoU、占地误差等；只作门禁与追溯，不参与业务几何。 */
  qc?: { silhouetteIou?: number; footprintErrorMm?: number; checkedAt?: string }
}

export interface ResolvedFurnitureModel {
  asset: FurnitureModelAsset
  matchedBy: 'product' | 'category'
  /** true=类别默认示意模型；false=真实商品模型。 */
  schematic: boolean
  /** category= L1（类别正确，不接商品外观）；product= L2（商品示意，必须 approved 且受控）。 */
  level: 'L1' | 'L2'
}

const productModels = new Map<string, FurnitureModelAsset>()
const categoryModels = new Map<string, FurnitureModelAsset>()

function assertAsset(asset: FurnitureModelAsset): FurnitureModelAsset {
  const size = asset?.nativeSizeMm
  if (!asset?.key || !asset.url || !size) throw new Error('模型资源缺少 key/url/原始尺寸')
  if (![size.widthMm, size.depthMm, size.heightMm].every(value => Number.isFinite(value) && value > 0)) {
    throw new Error(`模型资源 ${asset.key} 的原始尺寸无效`)
  }
  if (asset.unit !== 'mm' && asset.unit !== 'm') throw new Error(`模型资源 ${asset.key} 的单位无效`)
  if (asset.status && !['draft', 'pipeline_valid', 'approved'].includes(asset.status)) throw new Error(`模型资源 ${asset.key} 的审核状态无效`)
  if (asset.qc?.silhouetteIou !== undefined && !(asset.qc.silhouetteIou >= 0 && asset.qc.silhouetteIou <= 1)) throw new Error(`模型资源 ${asset.key} 的轮廓 IoU 无效`)
  if (asset.qc?.footprintErrorMm !== undefined && !(asset.qc.footprintErrorMm >= 0)) throw new Error(`模型资源 ${asset.key} 的占地误差无效`)
  return asset
}

/** 注册真实商品模型（按商品 ID）。 */
export function registerProductModel(productId: string, asset: FurnitureModelAsset) {
  if (!productId) throw new Error('商品模型必须绑定商品 ID')
  productModels.set(productId, assertAsset(asset))
}

/** 注册家具类别默认示意模型（按模板 kind，如 desk/chair/sofa）。 */
export function registerCategoryModel(kind: string, asset: FurnitureModelAsset) {
  if (!kind) throw new Error('类别模型必须绑定类别')
  categoryModels.set(kind, assertAsset(asset))
}

/** 是否已有该商品的 approved L2 资产（用于触发按需生成）。 */
export function hasProductModel(productId: string): boolean {
  return !!productId && productModels.has(productId)
}

export function removeProductModel(productId: string) {
  productModels.delete(productId)
}

export function clearFurnitureModelRegistry() {
  productModels.clear()
  categoryModels.clear()
}

/**
 * 解析家具实例的可用 L2 模型：真实商品模型优先，其次类别示意模型；都没有返回 null（调用方回退 L1/L0）。
 * 默认返回 pipeline_valid/approved；draft 需要调用方显式 includeDraft（仅用于资产预览/审核）。
 * @param templateKind 模板类别 kind（如 desk/chair），由调用方从图例目录解析，保持本模块纯数据。
 */
export function resolveFurnitureModel(
  item: { productId?: string },
  templateKind?: string,
  options?: { includeDraft?: boolean },
): ResolvedFurnitureModel | null {
  const allowed = (asset: FurnitureModelAsset) => ['approved', 'pipeline_valid'].includes(asset.status ?? 'approved') || options?.includeDraft === true
  if (item.productId && productModels.has(item.productId)) {
    const asset = productModels.get(item.productId)!
    if (allowed(asset)) return { asset, matchedBy: 'product', schematic: false, level: 'L2' }
  }
  if (templateKind && categoryModels.has(templateKind)) {
    const asset = categoryModels.get(templateKind)!
    if (allowed(asset)) return { asset, matchedBy: 'category', schematic: true, level: 'L1' }
  }
  return null
}

export interface ModelScaleResult {
  /** 应用于模型根的均匀缩放系数（毫米场景下）。 */
  scale: number
  /** 缩放后的实际外包尺寸（毫米），仅用于展示与锚点计算，不回写业务几何。 */
  fittedSizeMm: { widthMm: number; depthMm: number; heightMm: number }
}

/**
 * 计算模型缩放：等比缩小/放大到恰好嵌入业务占地（宽深取较小比例，不高过声明高度太多时仍等比）。
 * 业务尺寸永远是家具实例的 w/h，模型只是视觉近似，绝不反向修改业务尺寸。
 */
export function computeModelScale(
  asset: FurnitureModelAsset,
  target: { widthMm: number; depthMm: number },
): ModelScaleResult | null {
  const { widthMm, depthMm, heightMm } = asset.nativeSizeMm
  if (![widthMm, depthMm, heightMm].every(value => Number.isFinite(value) && value > 0)) return null
  if (![target.widthMm, target.depthMm].every(value => Number.isFinite(value) && value > 0)) return null
  const scale = Math.min(target.widthMm / widthMm, target.depthMm / depthMm)
  if (!Number.isFinite(scale) || scale <= 0) return null
  return {
    scale,
    fittedSizeMm: { widthMm: widthMm * scale, depthMm: depthMm * scale, heightMm: heightMm * scale },
  }
}
