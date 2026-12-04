/** L2 前台/吧台受控参数：直线或 L 形，台面、前立面和踢脚分离。 */

export interface L2CounterParams {
  family: 'counter'
  shape: 'straight' | 'L'
  topThicknessMm: number
  fasciaHeightMm: number
  kickHeightMm: number
  wingWidthMm: number
  wingSide: 'left' | 'right'
  materialKey?: string
}

type CounterOverall = { widthMm: number; depthMm: number; heightMm: number; materialKey?: string }

const numberOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const enumOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback

export function normalizeL2CounterParams(raw: Partial<L2CounterParams> | undefined, overall: CounterOverall): { params: L2CounterParams; problems: string[] } {
  const problems: string[] = []
  const { widthMm: width, depthMm: depth, heightMm: height } = overall
  if (width < 600 || depth < 350 || height < 600) problems.push('前台/吧台总体尺寸过小，无法生成可辨认结构')
  const shape = enumOr(raw?.shape, ['straight', 'L'] as const, 'straight')
  if (shape === 'L' && depth < 900) problems.push('L 形前台进深不足，需至少 900mm')
  const topThicknessMm = clamp(numberOr(raw?.topThicknessMm, 60), 25, Math.min(140, height * 0.18))
  const fasciaHeightMm = clamp(numberOr(raw?.fasciaHeightMm, height * 0.3), 60, Math.min(500, height * 0.5))
  const kickHeightMm = clamp(numberOr(raw?.kickHeightMm, 100), 0, Math.min(250, height * 0.3))
  const wingWidthMm = shape === 'L' ? clamp(numberOr(raw?.wingWidthMm, 550), 250, Math.min(1000, width * 0.5)) : 0
  return {
    params: {
      family: 'counter', shape,
      topThicknessMm: Math.round(topThicknessMm), fasciaHeightMm: Math.round(fasciaHeightMm),
      kickHeightMm: Math.round(kickHeightMm), wingWidthMm: Math.round(wingWidthMm),
      wingSide: enumOr(raw?.wingSide, ['left', 'right'] as const, 'right'),
      ...(overall.materialKey ? { materialKey: overall.materialKey } : {}),
    },
    problems,
  }
}
