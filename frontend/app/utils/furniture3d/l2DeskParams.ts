/**
 * L2 桌类（desk）受控参数：只做归一化与硬边界，不依赖 Blender / 渲染。
 * 大模型只允许在这些字段上给建议，越界值一律 clamp 或回退。
 */

export type L2DeskShape = 'straight' | 'L'
export type L2DeskLeg = 'metal' | 'wood' | 'panel' | 'plinth' | 'caster' | 'hidden'
export type L2DeskScreen = 'none' | 'front' | 'side' | 'L'
export type L2DeskDrawers = 'none' | 'single' | 'double' | 'pedestal'
export type L2DeskWingSide = 'left' | 'right'

export interface L2DeskParams {
  family: 'desk'
  shape: L2DeskShape
  topThicknessMm: number
  /** 主台面进深；L 型侧翼占用剩余总进深。 */
  desktopDepthMm: number
  leg: L2DeskLeg
  legInsetMm: number
  screen: L2DeskScreen
  screenHeightMm: number
  drawers: L2DeskDrawers
  pedestalWidthMm: number
  modestyPanel: boolean
  wingWidthMm: number
  wingDepthMm: number
  wingSide: L2DeskWingSide
  materialKey?: string
}

type DeskOverall = { widthMm: number; depthMm: number; heightMm: number; materialKey?: string }

const numberOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const enumOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback

/** 桌类参数归一化：桌面高度取总体高度，其余部件必须落在总体 w/d/h 内。 */
export function normalizeL2DeskParams(raw: Partial<L2DeskParams> | undefined, overall: DeskOverall): { params: L2DeskParams; problems: string[]; corrections: string[] } {
  const problems: string[] = []
  const corrections: string[] = []
  const width = overall.widthMm, depth = overall.depthMm, height = overall.heightMm
  if (height < 500 || height > 1400) problems.push('总高超出桌类可生成范围（500-1400mm）')
  if (depth < 400) problems.push('进深过小，无法生成可辨认桌子 L2')

  const minDesktopDepth = 450
  const minWingDepth = 180
  let shape = enumOr(raw?.shape, ['straight', 'L'] as const, 'straight')
  if (shape === 'L' && depth < minDesktopDepth + minWingDepth) {
    corrections.push(`总进深 ${Math.round(depth)}mm 不足以生成 L 型，已按直桌处理`)
    shape = 'straight'
  }
  const topThicknessMm = clamp(numberOr(raw?.topThicknessMm, Math.min(30, height * 0.04)), 18, Math.min(80, height * 0.15))
  const leg = enumOr(raw?.leg, ['metal', 'wood', 'panel', 'plinth', 'caster', 'hidden'] as const, 'metal')
  // 腿有半径，内缩为 0 会让腿伸出总体宽深，至少留 30mm。
  const legInsetMm = clamp(numberOr(raw?.legInsetMm, Math.min(60, width * 0.05)), 30, Math.min(150, width * 0.12))
  const screen = enumOr(raw?.screen, ['none', 'front', 'side', 'L'] as const, 'none')
  const screenHeightMm = screen === 'none' ? 0 : clamp(numberOr(raw?.screenHeightMm, 350), 100, 600)
  const drawers = enumOr(raw?.drawers, ['none', 'single', 'double', 'pedestal'] as const, 'none')
  const pedestalWidthMm = drawers === 'none' ? 0 : clamp(numberOr(raw?.pedestalWidthMm, Math.min(420, width * 0.32)), 300, Math.min(600, width * 0.5))
  // 主台面与侧翼共用总进深，避免生成过窄的假办公桌。
  const requestedWingDepth = numberOr(raw?.wingDepthMm, Math.min(600, depth * 0.4))
  const requestedDesktopDepth = numberOr(raw?.desktopDepthMm, depth - requestedWingDepth)
  const desktopMin = Math.min(minDesktopDepth, Math.max(200, depth - minWingDepth))
  const desktopMax = Math.max(desktopMin, Math.min(800, depth - minWingDepth))
  const desktopDepthMm = shape === 'L' ? clamp(requestedDesktopDepth, desktopMin, desktopMax) : depth
  const wingDepthMm = shape === 'L' ? Math.max(0, depth - desktopDepthMm) : 0
  const wingWidthMin = Math.max(200, Math.min(600, width * 0.45))
  const wingWidthMax = Math.min(1800, Math.max(wingWidthMin, width - 400), Math.max(wingWidthMin, width * 0.9))
  const wingWidthMm = shape === 'L' ? clamp(numberOr(raw?.wingWidthMm, Math.min(1200, width * 0.6)), wingWidthMin, wingWidthMax) : 0
  if (drawers !== 'none' && pedestalWidthMm + legInsetMm * 2 > width) problems.push('抽屉柜宽度超出桌面')

  const params: L2DeskParams = {
    family: 'desk',
    shape,
    topThicknessMm: Math.round(topThicknessMm),
    desktopDepthMm: Math.round(desktopDepthMm),
    leg,
    legInsetMm: Math.round(legInsetMm),
    screen,
    screenHeightMm: Math.round(screenHeightMm),
    drawers,
    pedestalWidthMm: Math.round(pedestalWidthMm),
    modestyPanel: raw?.modestyPanel === true,
    wingWidthMm: Math.round(wingWidthMm),
    wingDepthMm: Math.round(wingDepthMm),
    wingSide: enumOr(raw?.wingSide, ['left', 'right'] as const, 'right'),
    ...(overall.materialKey ? { materialKey: overall.materialKey } : {}),
  }
  return { params, problems, corrections }
}
