/** L2 会议/洽谈桌与茶几/边几参数：桌形、支撑和台面厚度受控。 */

export type L2TableShape = 'rect' | 'round' | 'oval' | 'boat'
export type L2TableSupport = 'four' | 'panel' | 'pedestal'

export interface L2TableParams {
  family: 'conference-table' | 'coffee-table'
  shape: L2TableShape
  topThicknessMm: number
  support: L2TableSupport
  legInsetMm: number
  materialKey?: string
}

type TableOverall = { widthMm: number; depthMm: number; heightMm: number; materialKey?: string }

const numberOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const enumOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback

export function normalizeL2TableParams(raw: Partial<L2TableParams> | undefined, family: L2TableParams['family'], overall: TableOverall): { params: L2TableParams; problems: string[] } {
  const problems: string[] = []
  const { widthMm: width, depthMm: depth, heightMm: height } = overall
  if (width < 300 || depth < 300 || height < 240) problems.push('桌类总体尺寸过小，无法生成可辨认结构')
  if (height > 1400) problems.push('桌类总高超出可生成范围（≤1400mm）')
  const shape = enumOr(raw?.shape, ['rect', 'round', 'oval', 'boat'] as const, family === 'conference-table' ? 'rect' : 'round')
  const support = enumOr(raw?.support, ['four', 'panel', 'pedestal'] as const, shape === 'rect' ? 'four' : 'pedestal')
  const topThicknessMm = clamp(numberOr(raw?.topThicknessMm, Math.min(40, height * 0.06)), 15, Math.min(80, height * 0.18))
  const legInsetMm = clamp(numberOr(raw?.legInsetMm, Math.min(90, Math.min(width, depth) * 0.1)), 30, Math.min(width, depth) * 0.2)
  return {
    params: {
      family, shape, topThicknessMm: Math.round(topThicknessMm), support,
      legInsetMm: Math.round(legInsetMm),
      ...(overall.materialKey ? { materialKey: overall.materialKey } : {}),
    },
    problems,
  }
}
