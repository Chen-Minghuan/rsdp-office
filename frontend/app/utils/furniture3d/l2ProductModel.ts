import type { FurnitureModelAsset } from './modelRegistry'

/**
 * L2 商品示意模型受控入口（纯数据层）。
 * 大模型只允许输出受控参数；本模块负责输入门槛、参数归一化、结构/材质键拆分与 QC 状态门。
 * 真正的 Blender 生成器必须消费 normalize 后的 params，禁止执行 LLM 自由几何代码。
 */

export const L2_SCHEMA_VERSION = 'l2-product-v2'

export interface L2GenerationInput {
  productId: string
  variantId?: string
  category: string
  widthMm: number
  depthMm: number
  heightMm: number
  /** 必须有单品干净图；场景图/多产品图/图标不得进入 L2 自动生成。 */
  hasCleanProductImage: boolean
  /** 三视图/多视图可选增强；没有时只允许低置信参数并由 QC/人工收口。 */
  hasMultiView?: boolean
  materialKey?: string
}

export function l2InputProblem(input: L2GenerationInput): string | null {
  if (!input?.productId) return 'L2 商品模型必须绑定 productId'
  if (!input.category) return 'L2 商品模型缺少类别'
  if (![input.widthMm, input.depthMm, input.heightMm].every(value => Number.isFinite(value) && value > 0)) return 'L2 商品模型需要准确 w/d/h'
  if (!input.hasCleanProductImage) return '缺少单品干净图，不生成 L2 商品示意模型'
  return null
}

export type L2Curve = 'straight' | 'arc' | 'wave' | 'round'
export type L2Armrest = 'none' | 'low' | 'high' | 'wide' | 'integrated'
export type L2Leg = 'metal' | 'wood' | 'plinth' | 'caster' | 'hidden'

export interface L2SofaParams {
  family: 'sofa'
  seatHeightMm: number
  seatDepthMm: number
  backHeightMm: number
  backAngleDeg: number
  backThicknessMm: number
  armrest: L2Armrest
  armWidthMm: number
  leg: L2Leg
  sections: number
  chaiseDirection: 'left' | 'right' | null
  curve: L2Curve
  materialKey?: string
}

const numberOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const enumOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback
const intOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback

/** 沙发 L2 参数归一化：所有字段被 clamp 到总体 w/d/h 与类别硬边界内，LLM 不能越界。 */
export function normalizeL2SofaParams(raw: Partial<L2SofaParams> | undefined, overall: Pick<L2GenerationInput, 'widthMm' | 'depthMm' | 'heightMm' | 'materialKey'>): { params: L2SofaParams; problems: string[] } {
  const problems: string[] = []
  const width = overall.widthMm, depth = overall.depthMm, height = overall.heightMm
  if (height < 420) problems.push('总高过低，无法生成可辨认沙发 L2')
  if (depth < 420) problems.push('座深方向过小，无法生成可辨认沙发 L2')
  if (raw?.chaiseDirection) problems.push('贵妃沙发尚未实现，请使用独立类别和轮廓后再生成')
  if ((raw?.curve as string) === 'L-shape') problems.push('L 型沙发尚未实现，不能回退成直沙发')
  const seatHeightMm = clamp(numberOr(raw?.seatHeightMm, Math.min(height * 0.45, 460)), 260, Math.min(560, height * 0.72))
  const seatDepthMm = clamp(numberOr(raw?.seatDepthMm, Math.min(depth * 0.62, 620)), 320, Math.min(900, depth))
  const backHeightMm = clamp(numberOr(raw?.backHeightMm, Math.max(120, height - seatHeightMm)), 0, Math.max(0, height - seatHeightMm))
  const backThicknessMm = clamp(numberOr(raw?.backThicknessMm, Math.min(150, depth * 0.22)), 50, Math.min(260, depth * 0.45))
  const armrest = enumOr(raw?.armrest, ['none', 'low', 'high', 'wide', 'integrated'] as const, 'low')
  const armWidthMm = armrest === 'none' ? 0 : clamp(numberOr(raw?.armWidthMm, Math.min(150, width * 0.12)), 60, Math.min(260, width * 0.24))
  const sections = clamp(intOr(raw?.sections, Math.max(1, Math.round((width - armWidthMm * 2) / 650))), 1, 8)
  if (seatHeightMm + backHeightMm > height * 1.03) problems.push('座高与靠背高超出总体高度')
  const params: L2SofaParams = {
    family: 'sofa',
    seatHeightMm: Math.round(seatHeightMm),
    seatDepthMm: Math.round(seatDepthMm),
    backHeightMm: Math.round(backHeightMm),
    backAngleDeg: clamp(numberOr(raw?.backAngleDeg, -6), -22, 22),
    backThicknessMm: Math.round(backThicknessMm),
    armrest,
    armWidthMm: Math.round(armWidthMm),
    leg: enumOr(raw?.leg, ['metal', 'wood', 'plinth', 'caster', 'hidden'] as const, 'metal'),
    sections,
    chaiseDirection: null,
    curve: enumOr(raw?.curve, ['straight', 'arc', 'wave', 'round'] as const, 'straight'),
    ...(overall.materialKey ? { materialKey: overall.materialKey } : {}),
  }
  return { params, problems }
}

function stableJson(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined && typeof item !== 'function')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function hash36(text: string): string {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = ((hash * 31 + text.charCodeAt(i)) >>> 0)
  return hash.toString(36)
}

export interface L2FrameParams {
  family: string
  materialKey?: string
}

/** 结构款键：只由 family + 几何参数决定；材质变体不改变 frameKey。 */
export function l2FrameKey(params: L2FrameParams & Record<string, unknown>): string {
  const { materialKey: _material, ...geometry } = params
  return `frame-${params.family}-${hash36(stableJson(geometry))}`
}

/** 资产缓存键：商品/变体/结构/材质/schema 共同决定，避免不同变体互相覆盖。 */
export function l2AssetKey(input: Pick<L2GenerationInput, 'productId' | 'variantId'>, frameKey: string, materialKey?: string): string {
  const safe = (part: string) => part.replace(/[^a-zA-Z0-9_-]/g, '_')
  const parts = [input.productId, input.variantId || 'base', frameKey, materialKey || 'neutral', L2_SCHEMA_VERSION].map(safe)
  // Windows 路径上限 260：目录名与文件名都包含 key，真实变体 ID 很长时改用紧凑哈希键。
  if (parts.join('__').length <= 80) return parts.join('__')
  const h = (value: string) => hash36(value)
  return `p-${h(parts[0]!)}__v-${h(parts[1]!)}__${frameKey}__m-${h(parts[3]!)}__${L2_SCHEMA_VERSION}`
}

export interface L2QcReport {
  silhouetteIouTop?: number
  silhouetteIouFront?: number
  silhouetteIouSide?: number
  footprintErrorMm?: number
  bboxErrorRatio?: number
  partsPresent?: Record<string, boolean>
  manifold?: boolean
  triangles?: number
  checkedAt?: string
}

export const L2_QC_GATE = {
  silhouetteIou: 0.75,
  footprintErrorMm: 20,
  bboxErrorRatio: 0.02,
  triangles: 60000,
} as const

/** L2 数值门：只放行 pipeline_valid，不代表商品外观已经批准。 */
export function l2QcProblem(qc: L2QcReport | undefined, requiredParts: string[] = ['seat', 'back', 'support']): string | null {
  if (!qc) return 'L2 缺少质检报告'
  const iou = [qc.silhouetteIouTop, qc.silhouetteIouFront, qc.silhouetteIouSide].filter((value): value is number => Number.isFinite(value))
  if (!iou.length || Math.min(...iou) < L2_QC_GATE.silhouetteIou) return `L2 轮廓 IoU 低于 ${L2_QC_GATE.silhouetteIou}`
  if (qc.footprintErrorMm !== undefined && qc.footprintErrorMm > L2_QC_GATE.footprintErrorMm) return `L2 占地误差超过 ${L2_QC_GATE.footprintErrorMm}mm`
  if (qc.bboxErrorRatio !== undefined && qc.bboxErrorRatio > L2_QC_GATE.bboxErrorRatio) return 'L2 包围盒误差超限'
  for (const part of requiredParts) if (qc.partsPresent?.[part] === false) return `L2 缺少必备部件 ${part}`
  if (qc.manifold === false) return 'L2 网格非流形'
  if (qc.triangles !== undefined && qc.triangles > L2_QC_GATE.triangles) return 'L2 面数超过预算'
  return null
}

/** 数值门通过后自动载入为待复核示意；人工视觉批准只提升可信状态。 */
export function approveL2PipelineAsset(asset: FurnitureModelAsset, qc: L2QcReport, requiredParts?: string[]): FurnitureModelAsset {
  const problem = l2QcProblem(qc, requiredParts)
  if (problem) throw new Error(problem)
  const silhouetteIou = Math.min(...[qc.silhouetteIouTop, qc.silhouetteIouFront, qc.silhouetteIouSide].filter((value): value is number => Number.isFinite(value)))
  return {
    ...asset,
    status: 'pipeline_valid',
    visualReviewStatus: 'unreviewed',
    qc: { silhouetteIou, footprintErrorMm: qc.footprintErrorMm, checkedAt: qc.checkedAt || new Date().toISOString() },
  }
}

export function approveL2VisualAsset(asset: FurnitureModelAsset, reviewer: string): FurnitureModelAsset {
  if (asset.status !== 'pipeline_valid') throw new Error('只有管线质检通过的 L2 资产可进行视觉批准')
  const name = reviewer.trim()
  if (!name) throw new Error('视觉批准必须记录审核人')
  return { ...asset, status: 'approved', visualReviewStatus: 'approved', visualReviewedBy: name, visualReviewedAt: new Date().toISOString() }
}
