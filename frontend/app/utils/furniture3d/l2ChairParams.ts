/** L2 椅类受控参数：按形态族约束座面、靠背、扶手、支撑与材质分区。 */

export type L2ChairStyle = 'task' | 'lounge' | 'nordic' | 'round-arm' | 'cantilever' | 'side-chair'
export type L2ChairFrameStyle = 'lounge' | 'task' | 'standard'
export type L2ChairLeg = 'four' | 'five-star' | 'panel'

export interface L2ChairParams {
  family: 'chair'
  chairStyle: L2ChairStyle
  seatShape: 'rect' | 'round' | 'saddle' | 'tapered'
  seatHeightMm: number
  seatDepthMm: number
  seatThicknessMm: number
  seatCornerMm: number
  seatCushion: 'none' | 'thin' | 'thick'
  backStyle: 'panel' | 'slat' | 'ring' | 'open' | 'split'
  backTopStyle: 'flat' | 'arch' | 'curved'
  backHeightMm: number
  backThicknessMm: number
  backAngleDeg: number
  backCurveMm: number
  backSlatCount: number
  armrest: boolean
  armStyle: 'integrated' | 'separate' | 'none' | 'ring' | 'curved'
  armWidthMm: number
  armHeightMm: number
  armCurveMm: number
  armConnection: 'seat' | 'back' | 'leg'
  leg: L2ChairLeg
  legStyle: 'straight' | 'tapered' | 'splayed' | 'cantilever' | 'five-star' | 'panel'
  legRadiusMm: number
  legTaperRatio: number
  legSplayDeg: number
  legCurveMm: number
  stretcherStyle: 'none' | 'side' | 'cross' | 'ring'
  caster: boolean
  frameStyle: L2ChairFrameStyle
  frameMaterial: 'wood' | 'metal' | 'mixed'
  seatMaterial: 'wood' | 'fabric' | 'leather'
  backMaterial: 'wood' | 'fabric' | 'leather' | 'open'
  materialKey?: string
}

type ChairOverall = { widthMm: number; depthMm: number; heightMm: number; materialKey?: string }
const numberOr = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const enumOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback

const styleDefaults: Record<L2ChairStyle, Partial<L2ChairParams>> = {
  task: { frameStyle: 'task', leg: 'five-star', legStyle: 'five-star', armStyle: 'separate', backStyle: 'panel', frameMaterial: 'metal', seatMaterial: 'fabric', backMaterial: 'fabric' },
  lounge: { frameStyle: 'lounge', leg: 'four', legStyle: 'tapered', armStyle: 'integrated', backStyle: 'panel', frameMaterial: 'wood', seatMaterial: 'fabric', backMaterial: 'fabric' },
  nordic: { frameStyle: 'lounge', leg: 'four', legStyle: 'splayed', armStyle: 'integrated', backStyle: 'panel', backTopStyle: 'curved', frameMaterial: 'wood', seatMaterial: 'wood', backMaterial: 'wood', seatCushion: 'thin' },
  'round-arm': { frameStyle: 'standard', leg: 'four', legStyle: 'straight', armStyle: 'ring', backStyle: 'ring', backTopStyle: 'arch', frameMaterial: 'wood', seatMaterial: 'wood', backMaterial: 'open', seatCushion: 'none', stretcherStyle: 'side' },
  cantilever: { frameStyle: 'standard', leg: 'four', legStyle: 'cantilever', armStyle: 'curved', backStyle: 'panel', frameMaterial: 'metal', seatMaterial: 'fabric', backMaterial: 'fabric' },
  'side-chair': { frameStyle: 'standard', leg: 'four', legStyle: 'tapered', armStyle: 'none', armrest: false, backStyle: 'panel', frameMaterial: 'wood', seatMaterial: 'wood', backMaterial: 'wood' },
}

export function normalizeL2ChairParams(raw: Partial<L2ChairParams> | undefined, overall: ChairOverall): { params: L2ChairParams; problems: string[] } {
  const problems: string[] = []
  const { widthMm: width, depthMm: depth, heightMm: height } = overall
  if (width < 250 || depth < 250 || height < 400) problems.push('椅类总体尺寸过小，无法生成可辨认结构')
  const legacyStyle = raw?.frameStyle === 'task' || raw?.leg === 'five-star' ? 'task' : raw?.frameStyle === 'standard' ? 'side-chair' : 'lounge'
  const chairStyle = enumOr(raw?.chairStyle, ['task', 'lounge', 'nordic', 'round-arm', 'cantilever', 'side-chair'] as const, legacyStyle)
  const defaults = styleDefaults[chairStyle]
  const value = <K extends keyof L2ChairParams>(key: K, fallback: L2ChairParams[K]) => raw?.[key] ?? defaults[key] ?? fallback
  const armrest = chairStyle === 'side-chair' ? false : value('armrest', true)
  const seatHeightMm = clamp(numberOr(raw?.seatHeightMm, Math.min(460, height * 0.55)), 220, Math.min(620, height - 180))
  const backHeightMm = clamp(numberOr(raw?.backHeightMm, height - seatHeightMm), 100, height - seatHeightMm)
  const legStyle = value('legStyle', 'tapered')
  const armStyle = armrest ? value('armStyle', 'separate') : 'none'
  return {
    params: {
      family: 'chair', chairStyle,
      seatShape: value('seatShape', 'rect'),
      seatHeightMm: Math.round(seatHeightMm),
      seatDepthMm: Math.round(clamp(numberOr(raw?.seatDepthMm, depth * 0.75), 220, Math.min(750, depth))),
      seatThicknessMm: Math.round(clamp(numberOr(raw?.seatThicknessMm, 70), 15, Math.min(160, seatHeightMm * 0.35))),
      seatCornerMm: Math.round(clamp(numberOr(raw?.seatCornerMm, 50), 0, Math.min(130, width * 0.18))),
      seatCushion: value('seatCushion', 'thin'),
      backStyle: value('backStyle', 'panel'),
      backTopStyle: value('backTopStyle', 'flat'),
      backHeightMm: Math.round(backHeightMm),
      backThicknessMm: Math.round(clamp(numberOr(raw?.backThicknessMm, 65), 12, Math.min(150, depth * 0.3))),
      backAngleDeg: clamp(numberOr(raw?.backAngleDeg, chairStyle === 'lounge' ? -9 : 0), -18, 8),
      backCurveMm: Math.round(clamp(numberOr(raw?.backCurveMm, 45), 0, Math.min(120, depth * 0.2))),
      backSlatCount: Math.round(clamp(numberOr(raw?.backSlatCount, 3), 1, 8)),
      armrest,
      armStyle,
      armWidthMm: Math.round(armrest ? clamp(numberOr(raw?.armWidthMm, 60), 15, Math.min(130, width * 0.22)) : 0),
      armHeightMm: Math.round(clamp(numberOr(raw?.armHeightMm, 230), 120, Math.min(300, backHeightMm * 0.65))),
      armCurveMm: Math.round(clamp(numberOr(raw?.armCurveMm, 50), 0, 200)),
      armConnection: value('armConnection', chairStyle === 'round-arm' ? 'back' : 'seat'),
      leg: value('leg', 'four'), legStyle,
      legRadiusMm: Math.round(clamp(numberOr(raw?.legRadiusMm, 18), 8, 45)),
      legTaperRatio: clamp(numberOr(raw?.legTaperRatio, 0.65), 0.3, 1),
      legSplayDeg: clamp(numberOr(raw?.legSplayDeg, legStyle === 'splayed' ? 8 : 3), 0, 20),
      legCurveMm: Math.round(clamp(numberOr(raw?.legCurveMm, legStyle === 'cantilever' ? 60 : 0), 0, 160)),
      stretcherStyle: value('stretcherStyle', 'none'),
      caster: raw?.caster === true || chairStyle === 'task',
      frameStyle: value('frameStyle', 'standard'),
      frameMaterial: value('frameMaterial', 'wood'),
      seatMaterial: value('seatMaterial', 'fabric'),
      backMaterial: value('backMaterial', 'fabric'),
      ...(overall.materialKey ? { materialKey: overall.materialKey } : {}),
    },
    problems,
  }
}
