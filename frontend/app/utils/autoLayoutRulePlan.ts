import type { FurnitureObject, ZoneObject } from '~/types/office'
import type { LayoutPreferences, LayoutProposal } from '~/types/layoutPlanning'
import type { AutoLayoutSpaceRule, RuleArrangementMapping, RuleComboOption, RuleOrientation, RuleSpecOption, RuleUnitOption, RuleWallMode } from './autoLayoutRules'
import { ruleArrangementMapping, ruleLayoutOptionsForUnit } from './autoLayoutRules'
import { OFFICE_LAYOUT_SPACING, officeLayoutSpacingVariants, type OfficeLayoutSpacing } from './officeAutoLayout'
import { defaultLayoutPreferences } from './layoutPlanning'
import { officeArrangementPreset, productStyleForTemplate } from './officeArrangementPresets'
import { furnitureById } from './manualFurniture'
import { planRuleLayoutProposal } from './autoLayoutRuleEngine'

export type RuleTierId = 'compact' | 'standard' | 'comfort'

/** 与图二一致：按紧凑、标准、舒适展示；间距值沿用 officeAutoLayout 的三档预设。 */
export const RULE_LAYOUT_TIERS: ReadonlyArray<{ id: RuleTierId; label: string; desc: string }> = [
  { id: 'compact', label: '紧凑', desc: '空间利用优先' },
  { id: 'standard', label: '标准', desc: '效率与舒适均衡' },
  { id: 'comfort', label: '舒适', desc: '活动空间优先' },
]

export interface RulePlanInput {
  unit: RuleUnitOption | null
  spec: RuleSpecOption | null
  arrangementLabel: string
  layoutLabel: string
  comboLabel: string
  capacityMode: 'MAX' | 'CUSTOM'
  capacityValue: number
  orientation?: RuleOrientation
  wallMode?: RuleWallMode
}

export interface RuleTierPlan {
  tier: RuleTierId
  label: string
  desc: string
  proposal: LayoutProposal | null
  problem: string | null
  available: boolean
}

export interface RulePlanResult {
  tiers: RuleTierPlan[]
  preferences: LayoutPreferences
  spacing: OfficeLayoutSpacing
  problem: string | null
}

export function ruleComboOption(rule: AutoLayoutSpaceRule, label: string): RuleComboOption | null {
  return rule.combos.find(combo => combo.label === label) || null
}

/**
 * 把规则面板选择转换成布局偏好。
 * 求解目标：MAX = max-capacity（尽量多排），填写人数 = target-seats（目标人数）。
 */
export function rulePlanPreferences(zone: ZoneObject, rule: AutoLayoutSpaceRule, input: Pick<RulePlanInput, 'comboLabel' | 'capacityMode' | 'capacityValue'>, mapping?: RuleArrangementMapping | null): LayoutPreferences {
  const combo = ruleComboOption(rule, input.comboLabel)
  const preferences: LayoutPreferences = {
    ...defaultLayoutPreferences(),
    strategy: 'template',
    includeChairs: combo?.includeChairs ?? true,
    resizeMeetingTable: false,
    seatClearanceMm: zone.layoutPreferences?.seatClearanceMm ?? 400,
    objective: input.capacityMode === 'MAX' ? 'max-capacity' : 'target-seats',
    targetSeats: input.capacityMode === 'CUSTOM' ? input.capacityValue : 0,
    channels: JSON.parse(JSON.stringify(zone.layoutPreferences?.channels || [])),
  }
  if (mapping?.trainingArrangement) preferences.meetingTrainingArrangement = mapping.trainingArrangement
  return preferences
}

export function rulePlanProblem(rule: AutoLayoutSpaceRule, unit: RuleUnitOption | null, spec: RuleSpecOption | null, mapping: RuleArrangementMapping | null, layoutLabel: string, combo: RuleComboOption | null, capacityMode: 'MAX' | 'CUSTOM', capacityValue: number): string | null {
  if (!unit) return '当前空间类型暂无匹配的单元体'
  if (!unit.enabled) return unit.disabledReason || '该单元体暂未接入'
  if (!spec) return '请选择有效的规格'
  if (!mapping) return '请选择当前单元体支持的排版方式'
  const layoutOption = ruleLayoutOptionsForUnit(rule, unit).find(option => option.label === layoutLabel)
  if (!layoutOption?.enabled) return '请选择当前单元体支持的布局方式'
  if (!combo?.enabled) return '请选择可用的家具组合'
  if (capacityMode === 'CUSTOM' && (!Number.isInteger(capacityValue) || capacityValue < 1 || capacityValue > 500)) return '请输入 1—500 的整数人数'
  return null
}

/** 按紧凑/标准/舒适三档间距分别求解，产出三个可独立预览/应用的方案。 */
export function planRuleLayoutTiers(zone: ZoneObject, existing: FurnitureObject[], rule: AutoLayoutSpaceRule, input: RulePlanInput): RulePlanResult {
  const combo = ruleComboOption(rule, input.comboLabel)
  const mapping = ruleArrangementMapping(input.unit, input.arrangementLabel)
  const preferences = rulePlanPreferences(zone, rule, input, mapping)
  const baseSpacing: OfficeLayoutSpacing = { ...OFFICE_LAYOUT_SPACING }
  const problem = rulePlanProblem(rule, input.unit, input.spec, mapping, input.layoutLabel, combo, input.capacityMode, input.capacityValue)
  const empty = (message: string): RulePlanResult => ({
    tiers: RULE_LAYOUT_TIERS.map(meta => ({ tier: meta.id, label: meta.label, desc: meta.desc, proposal: null, problem: message, available: false })),
    preferences,
    spacing: baseSpacing,
    problem: message,
  })
  if (problem) return empty(problem)
  const template = furnitureById.get(input.spec!.moduleId)
  if (!template) return empty('所选规格缺少对应家具模板')
  const preset = officeArrangementPreset(mapping!.presetId)
  if (!preset) return empty('所选排版方式缺少对应排布预设')
  const spacing: OfficeLayoutSpacing = { ...OFFICE_LAYOUT_SPACING, ...(preset.defaults || {}) }
  const variants = officeLayoutSpacingVariants(spacing)
  const solveTier = (meta: { id: RuleTierId; label: string; desc: string }, preferTurned?: boolean): RuleTierPlan => {
    const variant = variants.find(item => item.tier === meta.id) || variants.find(item => item.tier === 'standard') || variants[0]
    const base = { tier: meta.id, label: meta.label, desc: meta.desc }
    if (!variant) return { ...base, proposal: null, problem: '缺少间距档位', available: false }
    let proposal: LayoutProposal | null = null
    let tierProblem: string | null = null
    try {
      proposal = planRuleLayoutProposal(zone, existing, rule, input, {
        template,
        spec: input.spec!,
        spacing: variant.spacing,
        preferences: JSON.parse(JSON.stringify(preferences)) as LayoutPreferences,
        mapping: mapping!,
        preferTurned,
      })
      tierProblem = proposal.problem || (proposal.furniture.length ? null : '当前空间没有可应用的排版结果')
    } catch (error) {
      tierProblem = error instanceof Error ? error.message : '排版求解失败'
    }
    return { ...base, proposal, problem: tierProblem, available: !tierProblem && !!proposal?.furniture.length }
  }
  // 仅在自动方向下先求解标准档以锁定三档的主朝向；用户指定横/纵排时遵循所选方向。
  const orientation = input.orientation ?? 'auto'
  const standardMeta = RULE_LAYOUT_TIERS.find(meta => meta.id === 'standard')!
  const standardTier = solveTier(standardMeta)
  let preferTurned: boolean | undefined
  if (orientation === 'auto' && rule.key === 'staff' && input.unit?.id !== 'y-desk' && standardTier.proposal) {
    const primaryDesks = standardTier.proposal.furniture.filter(item => {
      const tpl = furnitureById.get(item.furnitureTemplateId || '')
      return item.layoutRole !== 'seat' && tpl?.category === '职员桌'
    })
    const turnedCount = primaryDesks.filter(item => item.rotation % 180 === 90).length
    const alignedCount = primaryDesks.filter(item => item.rotation % 180 === 0).length
    if (turnedCount !== alignedCount) preferTurned = turnedCount > alignedCount
  }
  const tiers = RULE_LAYOUT_TIERS.map(meta => meta.id === 'standard' ? standardTier : solveTier(meta, preferTurned))
  return { tiers, preferences, spacing, problem: null }
}
