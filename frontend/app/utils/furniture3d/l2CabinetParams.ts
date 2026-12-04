/** L2 柜类受控参数：只描述可验证的柜体结构，不允许自由几何代码。 */

export type L2CabinetFront = 'doors' | 'drawers' | 'open' | 'mixed'
export type L2CabinetBase = 'none' | 'plinth' | 'legs'

export interface L2CabinetParams {
  family: 'cabinet'
  front: L2CabinetFront
  columns: number
  rows: number
  base: L2CabinetBase
  baseHeightMm: number
  panelThicknessMm: number
  handle: boolean
  materialKey?: string
}

type CabinetOverall = { widthMm: number; depthMm: number; heightMm: number; materialKey?: string }

const numberOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const intOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback
const enumOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback

export function normalizeL2CabinetParams(raw: Partial<L2CabinetParams> | undefined, overall: CabinetOverall): { params: L2CabinetParams; problems: string[] } {
  const problems: string[] = []
  const { widthMm: width, depthMm: depth, heightMm: height } = overall
  if (width < 240) problems.push('柜体宽度过小，无法生成可辨认柜类 L2')
  if (depth < 240) problems.push('柜体进深过小，无法生成可辨认柜类 L2')
  if (height < 240) problems.push('柜体高度过小，无法生成可辨认柜类 L2')

  const front = enumOr(raw?.front, ['doors', 'drawers', 'open', 'mixed'] as const, 'doors')
  const base = enumOr(raw?.base, ['none', 'plinth', 'legs'] as const, 'plinth')
  const columns = clamp(intOr(raw?.columns, front === 'doors' && width >= 700 ? 2 : 1), 1, 6)
  const rows = clamp(intOr(raw?.rows, front === 'drawers' ? Math.min(4, Math.max(2, Math.round(height / 300))) : front === 'open' ? Math.min(5, Math.max(1, Math.round(height / 350))) : 1), 1, 8)
  const baseHeightMm = base === 'none' ? 0 : clamp(numberOr(raw?.baseHeightMm, base === 'legs' ? 100 : 80), 30, Math.min(220, height * 0.3))
  const panelThicknessMm = clamp(numberOr(raw?.panelThicknessMm, 18), 12, Math.min(40, depth * 0.12))
  if (baseHeightMm + panelThicknessMm * 2 >= height) problems.push('柜体底座和板厚超出总高')

  return {
    params: {
      family: 'cabinet', front, columns, rows, base,
      baseHeightMm: Math.round(baseHeightMm), panelThicknessMm: Math.round(panelThicknessMm),
      handle: front === 'open' ? false : raw?.handle !== false,
      ...(overall.materialKey ? { materialKey: overall.materialKey } : {}),
    },
    problems,
  }
}
