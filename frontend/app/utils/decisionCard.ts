export type DecisionCategory = 'delivery' | 'quality' | 'budget' | 'layout' | 'style' | 'redlines'
export type DecisionSource = 'ai' | 'confirmed' | 'default'

export interface DecisionAnswer {
  value: Record<string, any>
  source: DecisionSource
}

export type DecisionProfile = Partial<Record<DecisionCategory, DecisionAnswer>>

export const DECISION_ROOMS = [
  { id: 'reception', name: '前台 / 接待大厅' },
  { id: 'executive', name: '总裁 / 高管办公室' },
  { id: 'boardroom', name: '大会议室 / 董事会议室' },
  { id: 'meeting_s', name: '小会议室 / 洽谈室' },
  { id: 'open_office', name: '开放办公区' },
  { id: 'pantry', name: '茶水休闲区' },
] as const

export const DECISION_STYLES = [
  { code: 'MODERN_MINIMAL', key: 'A', title: '现代极简 / 科技互联网风', sub: '细钢脚 / 悬浮架、浅灰白与莫兰迪、轻快利落', swatches: ['#F1F5F9', '#CBD5E1', '#475569', '#7C3AED'] },
  { code: 'BUSINESS_STEADY', key: 'B', title: '稳重商务 / 金融政企风', sub: '胡桃木皮 / 深色沉稳、厚重班台与真皮质感', swatches: ['#5C3A21', '#3B2F2F', '#D6D3D1', '#1E293B'] },
  { code: 'WARM_CREATIVE', key: 'C', title: '温暖人文 / 创意设计风', sub: '实木斜腿暖木色、柔和布艺与局部撞色', swatches: ['#D4A373', '#FAEDCD', '#52796F', '#E07A5F'] },
  { code: 'LUXURY_FLAGSHIP', key: 'D', title: '轻奢高端 / 总部旗舰风', sub: '岩板 + 拉丝金属 + 头层皮、S/A 级高定套系', swatches: ['#1C1917', '#A8A29E', '#B48A5A', '#F5F5F4'] },
] as const

export function activeQuestionIds(hasReferenceImages: boolean): DecisionCategory[] {
  return ['delivery', 'quality', 'budget', 'layout', hasReferenceImages ? 'redlines' : 'style']
}

export function hasDecisionAnswer(profile: DecisionProfile | null | undefined, category: DecisionCategory) {
  const answer = profile?.[category]
  return !!answer && !!answer.value && Object.keys(answer.value).length > 0
}

export function pendingQuestionIds(profile: DecisionProfile | null | undefined, hasReferenceImages: boolean) {
  return activeQuestionIds(hasReferenceImages).filter(category => !hasDecisionAnswer(profile, category))
}

/** 5 题始终全部出现：先排项目需求里没有答案的题，再排已有答案（待预填）的题。 */
export function orderedQuestionIds(profile: DecisionProfile | null | undefined, hasReferenceImages: boolean) {
  const active = activeQuestionIds(hasReferenceImages)
  const unanswered = active.filter(category => !hasDecisionAnswer(profile, category))
  const answered = active.filter(category => hasDecisionAnswer(profile, category))
  return [...unanswered, ...answered]
}

export function initialDecisionState() {
  return {
    delivery: { tier: null as string | null, urgentSplitMode: null as string | null, urgentZones: ['open_office'], progressStage: null as string | null },
    quality: { mode: null as string | null, highZones: ['reception', 'executive', 'boardroom'], upgradeToS: false },
    budget: { tier: null as string | null, customWan: '', conflictResolution: null as string | null },
    layout: { pattern: null as string | null, targetSeats: '', compactPref: 'COMFORT_AISLE', ySameFactory: 'STRICT_SAME' },
    style: { tone: null as string | null },
    redlines: {
      bidding: false, biddingTags: ['TEN_RING_E0'], noLacquer: false, elevatorLimit: false,
      elevatorDepth: 'KNOCKDOWN_FIRST', catalogLimit: false, catalogScope: 'PRIVATE_PLUS_PUBLIC', noneExplicit: false,
    },
  }
}

export function defaultDecisionAnswer(category: DecisionCategory): DecisionAnswer {
  if (category === 'delivery') return { value: { tier: 'UNKNOWN', progressStage: 'SKIP' }, source: 'default' }
  if (category === 'quality') return { value: { mode: 'UNKNOWN' }, source: 'default' }
  if (category === 'budget') return { value: { tier: 'UNKNOWN' }, source: 'default' }
  if (category === 'layout') return { value: { pattern: 'UNKNOWN' }, source: 'default' }
  if (category === 'style') return { value: { tone: 'UNKNOWN' }, source: 'default' }
  return {
    value: {
      bidding: false, biddingTags: ['TEN_RING_E0'], noLacquer: false, elevatorLimit: false,
      elevatorDepth: 'KNOCKDOWN_FIRST', catalogLimit: false, catalogScope: 'PRIVATE_PLUS_PUBLIC', noneExplicit: true,
    },
    source: 'default',
  }
}

export function decisionAnswerFromState(category: DecisionCategory, state: Record<string, any>, source: DecisionSource = 'confirmed'): DecisionAnswer | null {
  if (category === 'delivery') {
    if (!state.tier) return null
    const value: Record<string, any> = { tier: state.tier }
    if (state.tier === 'LE_10') {
      value.urgentSplitMode = state.urgentSplitMode || 'WORKSTATION_ONLY_10'
      value.urgentZones = Array.from(new Set(state.urgentZones || []))
    } else if (state.tier === 'UNKNOWN') {
      value.progressStage = state.progressStage || 'SKIP'
    }
    return { value, source }
  }
  if (category === 'quality') {
    if (!state.mode) return null
    const value: Record<string, any> = { mode: state.mode }
    if (state.mode === 'SPLIT') {
      value.highZones = Array.from(new Set(state.highZones || []))
      value.upgradeToS = !!state.upgradeToS
    } else if (state.mode === 'ALL_HIGH') {
      value.upgradeToS = !!state.upgradeToS
    }
    return { value, source }
  }
  if (category === 'budget') {
    if (!state.tier) return null
    if (state.tier === 'CUSTOM') {
      const amount = String(state.customWan ?? '').trim()
      if (!amount || !(Number(amount) > 0)) return null
      const value: Record<string, any> = { tier: 'CUSTOM', customWan: amount }
      if (state.conflictResolution) value.conflictResolution = state.conflictResolution
      return { value, source }
    }
    const value: Record<string, any> = { tier: state.tier }
    if (state.conflictResolution) value.conflictResolution = state.conflictResolution
    return { value, source }
  }
  if (category === 'layout') {
    if (!state.pattern) return null
    const value: Record<string, any> = { pattern: state.pattern }
    if (state.pattern === 'COMPACT_120') {
      const target = String(state.targetSeats ?? '').trim()
      value.targetSeats = target
      value.compactPref = target ? 'EXACT_SEATS' : 'COMFORT_AISLE'
    } else if (state.pattern === 'CREATIVE_Y120') {
      value.ySameFactory = state.ySameFactory || 'STRICT_SAME'
    }
    return { value, source }
  }
  if (category === 'style') {
    if (!state.tone) return null
    return { value: { tone: state.tone }, source }
  }
  if (category === 'redlines') {
    const noneExplicit = !!state.noneExplicit
    const bidding = !noneExplicit && !!state.bidding
    const noLacquer = !noneExplicit && !!state.noLacquer
    const elevatorLimit = !noneExplicit && !!state.elevatorLimit
    const catalogLimit = !noneExplicit && !!state.catalogLimit
    if (!noneExplicit && !bidding && !noLacquer && !elevatorLimit && !catalogLimit) return null
    return {
      value: {
        bidding,
        biddingTags: bidding ? [...(state.biddingTags || ['TEN_RING_E0'])] : ['TEN_RING_E0'],
        noLacquer,
        elevatorLimit,
        elevatorDepth: state.elevatorDepth || 'KNOCKDOWN_FIRST',
        catalogLimit,
        catalogScope: state.catalogScope || 'PRIVATE_PLUS_PUBLIC',
        noneExplicit,
      },
      source,
    }
  }
  return null
}

export function composeDecisionSavePayload(profile: DecisionProfile | null | undefined, completed: DecisionProfile): DecisionProfile {
  const merged: DecisionProfile = {}
  for (const category of ['delivery', 'quality', 'budget', 'layout', 'style', 'redlines'] as DecisionCategory[]) {
    const existing = profile?.[category]
    if (existing?.value) merged[category] = existing
  }
  for (const category of Object.keys(completed) as DecisionCategory[]) {
    const answer = completed[category]
    if (!answer?.value) continue
    merged[category] = answer
  }
  return merged
}

export function budgetQualityConflict(qualityMode: string | null | undefined, budgetTier: string | null | undefined, customWan: string | number | null | undefined, areaSqm: number | null | undefined) {
  if (qualityMode !== 'ALL_HIGH') return false
  if (budgetTier === 'LE_500') return true
  if (budgetTier === 'CUSTOM' && customWan && areaSqm && areaSqm > 0) {
    const perSqm = (Number(customWan) * 10000) / areaSqm
    return perSqm > 0 && perSqm < 550
  }
  return false
}

export function budgetRangeWan(areaSqm: number | null | undefined, tier: string | null | undefined, customWan: string | number | null | undefined, qualityMode: string | null | undefined): [number, number] | null {
  if (tier === 'CUSTOM' && Number(customWan) > 0) {
    const value = Number(customWan)
    return [Math.round(value * 0.9), Math.round(value * 1.05)]
  }
  if (!areaSqm || areaSqm <= 0) return null
  const a = areaSqm
  if (tier === 'LE_500') return [0, Math.round(a * 500 / 10000)]
  if (tier === '500_900') return [Math.round(a * 500 / 10000), Math.round(a * 900 / 10000)]
  if (tier === '900_1500') return [Math.round(a * 900 / 10000), Math.round(a * 1500 / 10000)]
  if (tier === 'GT_1500') return [Math.round(a * 1500 / 10000), Math.round(a * 2400 / 10000)]
  if (qualityMode === 'ALL_B') return [Math.round(a * 400 / 10000), Math.round(a * 650 / 10000)]
  if (qualityMode === 'ALL_HIGH') return [Math.round(a * 950 / 10000), Math.round(a * 1500 / 10000)]
  return [Math.round(a * 550 / 10000), Math.round(a * 900 / 10000)]
}

export interface DecisionProjectStats {
  floorCount: number
  spaceCount: number
  areaSqm: number | null
}

export interface DecisionExtractResponse {
  sourceRevision: number
  cacheHit: boolean
  requirementsEmpty?: boolean
  answers: DecisionProfile
  stats: DecisionProjectStats
}

export interface DecisionSaveResponse {
  answers: DecisionProfile
  customerRequirements: string
  requirementsRevision: number
}
