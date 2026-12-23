import type { ZoneType } from '~/types/office'
import type { OfficeArrangementPresetId } from '~/types/officeArrangement'
import type { TrainingArrangement } from './meetingReferenceLayout'

/**
 * 自动排版规则表到项目排版能力的声明式映射。
 * 首版仅映射现有引擎能力；补齐项通过规则排版引擎实现，仍保留禁用标记以兼容后续扩展。
 */
export type RuleIconKey =
  | 'straight' | 'l-desk' | 'y-desk'
  | 'mgr-straight' | 'mgr-l' | 'mgr-side'
  | 'meeting-full' | 'meeting-module'
  | 'train-single' | 'train-double' | 'train-trapezoid'
  | 'sofa-single' | 'sofa-double' | 'sofa-triple' | 'sofa-module'
  | 'round' | 'square' | 'long' | 'high'

export interface RuleSpecOption {
  label: string
  moduleId: string
  widthMm: number
  depthMm: number
}

export interface RuleArrangementMapping {
  presetId: OfficeArrangementPresetId
  trainingArrangement?: TrainingArrangement
  /** 规则表“布局方式”中与当前排版方式配套的选项（用于培训室这类两轴共用同一引擎参数的场景）。 */
  layout?: string
}

export interface RuleUnitOption {
  id: string
  name: string
  icon: RuleIconKey
  widthMm: number
  depthMm: number
  enabled: boolean
  disabledReason?: string
  specs: RuleSpecOption[]
  /** 规则表“排版方式”标签到现有排版参数的映射；缺少说明当前版本不适用或暂未接入。 */
  arrangements: Record<string, RuleArrangementMapping>
}

export interface RuleLayoutOption {
  label: string
  enabled: boolean
}

export interface RuleComboOption {
  label: string
  enabled: boolean
  includeChairs?: boolean
}

export type RuleOrientation = 'auto' | 'horizontal' | 'vertical'
export type RuleWallMode = 'both' | 'first' | 'second'
export type RuleWallSide = 'top' | 'right' | 'bottom' | 'left'

export const RULE_ORIENTATION_OPTIONS: ReadonlyArray<{ value: RuleOrientation; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'horizontal', label: '横排' },
  { value: 'vertical', label: '纵排' },
]

export function ruleWallOptionsForOrientation(orientation: RuleOrientation, spaceKey?: string): ReadonlyArray<{ value: RuleWallMode; label: string }> {
  if (spaceKey === 'staff') {
    if (orientation === 'horizontal') {
      return [
        { value: 'both', label: '都靠墙' },
        { value: 'first', label: '左靠墙' },
        { value: 'second', label: '右靠墙' },
      ]
    }
    return [
      { value: 'both', label: '都靠墙' },
      { value: 'first', label: '上靠墙' },
      { value: 'second', label: '下靠墙' },
    ]
  }
  if (orientation === 'horizontal') {
    return [
      { value: 'both', label: '都靠墙' },
      { value: 'first', label: '上靠墙' },
      { value: 'second', label: '下靠墙' },
    ]
  }
  return [
    { value: 'both', label: '都靠墙' },
    { value: 'first', label: '左靠墙' },
    { value: 'second', label: '右靠墙' },
  ]
}

export function ruleWallSidesForOrientation(orientation: RuleOrientation, wallMode: RuleWallMode = 'both', spaceKey?: string): RuleWallSide[] {
  if (spaceKey === 'staff') {
    if (orientation === 'horizontal') {
      if (wallMode === 'first') return ['left']
      if (wallMode === 'second') return ['right']
      return ['left', 'right']
    }
    if (wallMode === 'first') return ['top']
    if (wallMode === 'second') return ['bottom']
    return ['top', 'bottom']
  }
  if (orientation === 'horizontal') {
    if (wallMode === 'first') return ['top']
    if (wallMode === 'second') return ['bottom']
    return ['top', 'bottom']
  }
  if (wallMode === 'first') return ['left']
  if (wallMode === 'second') return ['right']
  return ['left', 'right']
}

export interface AutoLayoutSpaceRule {
  key: string
  label: string
  zoneTypes: ZoneType[]
  capacityLabel: string
  dualCapacity?: boolean
  arrangementOrder: string[]
  layouts: RuleLayoutOption[]
  combos: RuleComboOption[]
  defaultComboLabel: string
  units: RuleUnitOption[]
}

const sizeSpecs = (moduleId: string, sizes: Array<[number, number]>, names?: Record<string, string>): RuleSpecOption[] =>
  sizes.map(([widthMm, depthMm]) => ({ label: names?.[`${widthMm}x${depthMm}`] || `${widthMm} × ${depthMm} mm`, moduleId, widthMm, depthMm }))

const staffArrangements = (includeY?: boolean): Record<string, RuleArrangementMapping> => ({
  单排: { presetId: 'straight-desk-row' },
  对坐: { presetId: 'straight-desk-face-to-face' },
  背靠背: { presetId: 'generic-back-to-back' },
  ...(includeY ? { Y字: { presetId: 'straight-desk-row' } } : {}),
  错位: { presetId: 'generic-staggered' },
})

const staffLArrangements = (): Record<string, RuleArrangementMapping> => ({
  单排: { presetId: 'l-desk-row' },
  对坐: { presetId: 'l-desk-face-to-face' },
  背靠背: { presetId: 'generic-back-to-back' },
  错位: { presetId: 'generic-staggered' },
})

export const AUTO_LAYOUT_SPACE_RULES: AutoLayoutSpaceRule[] = [
  {
    key: 'staff',
    label: '职员空间',
    zoneTypes: ['OPEN_OFFICE'],
    capacityLabel: '工位数',
    arrangementOrder: ['单排', '对坐', '背靠背', 'Y字', '错位'],
    layouts: [
      { label: '桌岛', enabled: true },
      { label: '靠墙', enabled: true },
      { label: '混合', enabled: true },
    ],
    combos: [
      { label: '不配置（仅主体家具）', enabled: true, includeChairs: false },
      { label: '工位+椅', enabled: true, includeChairs: true },
      { label: '工位+柜体', enabled: true, includeChairs: false },
      { label: '工位+椅+柜体', enabled: true, includeChairs: true },
    ],
    defaultComboLabel: '工位+椅',
    units: [
      {
        id: 'straight', name: '一字桌', icon: 'straight', widthMm: 1400, depthMm: 700, enabled: true,
        specs: sizeSpecs('desk-straight-desk-only', [[1400, 700], [1200, 600], [1400, 600], [1600, 700]]),
        arrangements: staffArrangements(),
      },
      {
        id: 'l-desk', name: 'L型桌', icon: 'l-desk', widthMm: 1400, depthMm: 1400, enabled: true,
        specs: sizeSpecs('desk-l-desk-only', [[1400, 1400], [1600, 1400], [1200, 1200]]),
        arrangements: staffLArrangements(),
      },
      {
        id: 'y-desk', name: 'Y型桌', icon: 'y-desk', widthMm: 2312, depthMm: 2010, enabled: true,
        specs: sizeSpecs('desk-y-desk-only', [[2312, 2010]]),
        arrangements: staffArrangements(true),
      },
    ],
  },
  {
    key: 'executive',
    label: '经理办公室',
    zoneTypes: ['EXECUTIVE_OFFICE'],
    capacityLabel: '办公席位 / 接待人数',
    dualCapacity: true,
    arrangementOrder: ['单席', '双席并排', '双席对坐'],
    layouts: [
      { label: '居中', enabled: true },
      { label: '靠墙', enabled: true },
      { label: '功能分区', enabled: true },
    ],
    combos: [
      { label: '不配置（仅主管桌）', enabled: true },
      { label: '主管桌+储物柜', enabled: true },
      { label: '主管桌+沙发', enabled: true },
      { label: '主管桌+储物柜+沙发', enabled: true },
    ],
    defaultComboLabel: '不配置（仅主管桌）',
    units: [
      {
        id: 'mgr-straight', name: '一字主管桌', icon: 'mgr-straight', widthMm: 1600, depthMm: 800, enabled: true,
        specs: sizeSpecs('desk-manager-desk-only', [[1600, 800], [1400, 600], [1400, 700], [1600, 750]]),
        arrangements: {
          单席: { presetId: 'general-center' },
          双席并排: { presetId: 'general-auto' },
          双席对坐: { presetId: 'generic-face-to-face' },
        },
      },
      {
        id: 'mgr-l', name: 'L型主管桌', icon: 'mgr-l', widthMm: 1800, depthMm: 1600, enabled: true,
        specs: sizeSpecs('desk-manager-l-desk-only', [[1800, 1600], [1600, 1400], [2000, 1600], [2200, 1600]]),
        arrangements: {
          单席: { presetId: 'general-center' },
          双席并排: { presetId: 'general-auto' },
          双席对坐: { presetId: 'generic-face-to-face' },
        },
      },
      {
        id: 'mgr-side', name: '带副柜主管桌', icon: 'mgr-side', widthMm: 1800, depthMm: 1400, enabled: true,
        specs: sizeSpecs('desk-manager-side-desk-only', [[1800, 1400], [2000, 1500]]),
        arrangements: {
          单席: { presetId: 'general-center' },
          双席并排: { presetId: 'general-auto' },
          双席对坐: { presetId: 'generic-face-to-face' },
        },
      },
    ],
  },
  {
    key: 'meeting',
    label: '会议室',
    zoneTypes: ['MEETING_ROOM'],
    capacityLabel: '会议人数',
    arrangementOrder: ['单桌', '拼接', 'U型', 'O型', '岛式'],
    layouts: [
      { label: '居中', enabled: true },
      { label: '围合', enabled: true },
      { label: '分区', enabled: true },
    ],
    combos: [
      { label: '不配置（仅会议桌）', enabled: true, includeChairs: false },
      { label: '会议桌+椅', enabled: true, includeChairs: true },
      { label: '会议桌+椅+旁听席', enabled: true, includeChairs: true },
    ],
    defaultComboLabel: '会议桌+椅',
    units: [
      {
        id: 'meeting-full', name: '完整会议桌', icon: 'meeting-full', widthMm: 2400, depthMm: 1100, enabled: true,
        specs: [
          { label: '八席矩形会议桌 · 2400 × 1100 mm', moduleId: 'table-conference-rect', widthMm: 2400, depthMm: 1100 },
          { label: '四席矩形会议桌 · 1400 × 800 mm', moduleId: 'table-conference-four', widthMm: 1400, depthMm: 800 },
          { label: '十四席长会议桌 · 4200 × 1400 mm', moduleId: 'table-conference-long', widthMm: 4200, depthMm: 1400 },
          { label: '2600 × 1200 mm', moduleId: 'table-conference-rect', widthMm: 2600, depthMm: 1200 },
        ],
        arrangements: {
          单桌: { presetId: 'meeting-center' },
          拼接: { presetId: 'meeting-center' },
          'U型': { presetId: 'meeting-center' },
          'O型': { presetId: 'meeting-center' },
          岛式: { presetId: 'meeting-center' },
        },
      },
      {
        id: 'meeting-module', name: '模块会议桌', icon: 'meeting-module', widthMm: 1600, depthMm: 800, enabled: true,
        specs: sizeSpecs('table-meeting-training', [[1600, 800], [1400, 750], [1800, 900], [2400, 800]]),
        arrangements: {
          单桌: { presetId: 'meeting-center' },
          拼接: { presetId: 'meeting-center' },
          'U型': { presetId: 'meeting-center' },
          'O型': { presetId: 'meeting-center' },
          岛式: { presetId: 'meeting-center' },
        },
      },
    ],
  },
  {
    key: 'training',
    label: '培训室',
    zoneTypes: ['TRAINING_ROOM'],
    capacityLabel: '培训人数',
    arrangementOrder: ['单向', 'U型', '岛式', '鱼骨式'],
    layouts: [
      { label: '矩阵', enabled: true },
      { label: '围合', enabled: true },
      { label: '分组', enabled: true },
    ],
    combos: [
      { label: '不配置（仅培训桌）', enabled: true, includeChairs: false },
      { label: '培训桌+培训椅', enabled: true, includeChairs: true },
      { label: '培训桌+培训椅+讲台', enabled: true, includeChairs: true },
    ],
    defaultComboLabel: '培训桌+培训椅',
    units: [
      {
        id: 'train-single', name: '单人培训桌', icon: 'train-single', widthMm: 700, depthMm: 600, enabled: true,
        specs: sizeSpecs('table-meeting-training-single', [[700, 600], [800, 600]]),
        arrangements: {
          单向: { presetId: 'meeting-center', trainingArrangement: 'classroom', layout: '矩阵' },
          'U型': { presetId: 'meeting-center', trainingArrangement: 'u', layout: '围合' },
          岛式: { presetId: 'meeting-center', trainingArrangement: 'islands', layout: '分组' },
          鱼骨式: { presetId: 'meeting-center', layout: '矩阵' },
        },
      },
      {
        id: 'train-double', name: '双人培训桌', icon: 'train-double', widthMm: 1400, depthMm: 600, enabled: true,
        specs: sizeSpecs('table-meeting-training', [[1400, 600], [1600, 600]]),
        arrangements: {
          单向: { presetId: 'meeting-center', trainingArrangement: 'classroom', layout: '矩阵' },
          'U型': { presetId: 'meeting-center', trainingArrangement: 'u', layout: '围合' },
          岛式: { presetId: 'meeting-center', trainingArrangement: 'islands', layout: '分组' },
          鱼骨式: { presetId: 'meeting-center', layout: '矩阵' },
        },
      },
      {
        id: 'train-trapezoid', name: '梯形培训桌', icon: 'train-trapezoid', widthMm: 1100, depthMm: 600, enabled: true,
        specs: sizeSpecs('table-meeting-training-trapezoid', [[1100, 600], [1200, 600]]),
        arrangements: {
          单向: { presetId: 'meeting-center', trainingArrangement: 'classroom', layout: '矩阵' },
          'U型': { presetId: 'meeting-center', trainingArrangement: 'u', layout: '围合' },
          岛式: { presetId: 'meeting-center', trainingArrangement: 'islands', layout: '分组' },
          鱼骨式: { presetId: 'meeting-center', layout: '矩阵' },
        },
      },
    ],
  },
  {
    key: 'reception',
    label: '接待空间',
    zoneTypes: ['RECEPTION'],
    capacityLabel: '接待人数',
    arrangementOrder: ['一字型', 'L型', 'U型', '对坐'],
    layouts: [
      { label: '靠墙', enabled: true },
      { label: '居中', enabled: true },
      { label: '混合', enabled: true },
    ],
    combos: [
      { label: '不配置（仅沙发）', enabled: true, includeChairs: false },
      { label: '沙发+茶几', enabled: true, includeChairs: false },
      { label: '沙发+休闲椅', enabled: true, includeChairs: false },
      { label: '沙发+茶几+休闲椅', enabled: true, includeChairs: false },
    ],
    defaultComboLabel: '不配置（仅沙发）',
    units: [
      {
        id: 'sofa-single', name: '单人沙发', icon: 'sofa-single', widthMm: 780, depthMm: 760, enabled: true,
        specs: [
          { label: '单人接待沙发 · 780 × 760 mm', moduleId: 'sofa-meeting-single', widthMm: 780, depthMm: 760 },
          { label: '900 × 760 mm', moduleId: 'sofa-meeting-single', widthMm: 900, depthMm: 760 },
        ],
        arrangements: receptionArrangements(),
      },
      {
        id: 'sofa-double', name: '双人沙发', icon: 'sofa-double', widthMm: 1600, depthMm: 850, enabled: true,
        specs: [{ label: '1600 × 850 mm', moduleId: 'sofa-double', widthMm: 1600, depthMm: 850 }, { label: '1800 × 800 mm', moduleId: 'sofa-double', widthMm: 1800, depthMm: 800 }],
        arrangements: receptionArrangements(),
      },
      {
        id: 'sofa-triple', name: '三人沙发', icon: 'sofa-triple', widthMm: 2100, depthMm: 850, enabled: true,
        specs: [{ label: '2100 × 850 mm', moduleId: 'sofa-triple', widthMm: 2100, depthMm: 850 }, { label: '2400 × 900 mm', moduleId: 'sofa-triple', widthMm: 2400, depthMm: 900 }],
        arrangements: receptionArrangements(),
      },
      {
        id: 'sofa-module', name: '模块沙发', icon: 'sofa-module', widthMm: 1440, depthMm: 800, enabled: true,
        specs: [{ label: '1440 × 800 mm', moduleId: 'sofa-meeting-double', widthMm: 1440, depthMm: 800 }, { label: '2880 × 800 mm', moduleId: 'sofa-meeting-double', widthMm: 2880, depthMm: 800 }],
        arrangements: receptionArrangements(),
      },
    ],
  },
  {
    key: 'negotiation',
    label: '洽谈空间',
    zoneTypes: ['COLLABORATION'],
    capacityLabel: '洽谈人数',
    arrangementOrder: ['对坐', '围坐', '单组', '多组'],
    layouts: [
      { label: '居中', enabled: true },
      { label: '靠墙', enabled: true },
      { label: '分散', enabled: true },
    ],
    combos: [
      { label: '不配置（仅洽谈桌）', enabled: true, includeChairs: false },
      { label: '洽谈桌+椅', enabled: true, includeChairs: true },
      { label: '洽谈桌+椅+边柜', enabled: true, includeChairs: true },
    ],
    defaultComboLabel: '洽谈桌+椅',
    units: [
      {
        id: 'round', name: '圆桌', icon: 'round', widthMm: 900, depthMm: 900, enabled: true,
        specs: [
          { label: '四人洽谈圆桌 · 900 × 900 mm', moduleId: 'table-meeting-round', widthMm: 900, depthMm: 900 },
          { label: '750 × 750 mm', moduleId: 'table-meeting-round', widthMm: 750, depthMm: 750 },
        ],
        arrangements: negotiationArrangements(),
      },
      {
        id: 'square', name: '方桌', icon: 'square', widthMm: 900, depthMm: 900, enabled: true,
        specs: sizeSpecs('table-meeting-square', [[900, 900], [800, 800]]),
        arrangements: negotiationArrangements(),
      },
      {
        id: 'long', name: '长桌', icon: 'long', widthMm: 1400, depthMm: 800, enabled: true,
        specs: sizeSpecs('table-conference-four', [[1400, 800], [1800, 800], [1200, 600]]),
        arrangements: negotiationArrangements(),
      },
      {
        id: 'high', name: '高桌', icon: 'high', widthMm: 1800, depthMm: 900, enabled: true,
        specs: [
          { label: '独立围站高桌 · 1800 × 900 mm', moduleId: 'table-meeting-standing', widthMm: 1800, depthMm: 900 },
          { label: '贴墙窄高桌 · 1200 × 500 mm', moduleId: 'table-meeting-wall-high', widthMm: 1200, depthMm: 500 },
          { label: '直线吧台高桌 · 2400 × 600 mm', moduleId: 'table-meeting-bar-high', widthMm: 2400, depthMm: 600 },
        ],
        arrangements: negotiationArrangements(),
      },
    ],
  },
]

function receptionArrangements(): Record<string, RuleArrangementMapping> {
  return {
    一字型: { presetId: 'meeting-center' },
    'L型': { presetId: 'meeting-center' },
    'U型': { presetId: 'meeting-center' },
    对坐: { presetId: 'meeting-center' },
  }
}

function negotiationArrangements(): Record<string, RuleArrangementMapping> {
  return {
    对坐: { presetId: 'meeting-center' },
    围坐: { presetId: 'meeting-center' },
    单组: { presetId: 'meeting-center' },
    多组: { presetId: 'meeting-center' },
  }
}

export function autoLayoutRuleForZoneType(zoneType: ZoneType | undefined | null): AutoLayoutSpaceRule | null {
  if (!zoneType) return null
  return AUTO_LAYOUT_SPACE_RULES.find(rule => rule.zoneTypes.includes(zoneType)) || null
}

export function autoLayoutRuleByKey(key: string | null | undefined): AutoLayoutSpaceRule | null {
  return AUTO_LAYOUT_SPACE_RULES.find(rule => rule.key === key) || null
}

export function ruleUnitHasLinkedLayout(unit: RuleUnitOption | null | undefined): boolean {
  return !!unit && Object.values(unit.arrangements).some(mapping => !!mapping.layout)
}

/** 当前单元体可用的排版方式；没有映射的规则项返回 null，由界面禁用并标注“暂未接入”。 */
export function ruleArrangementMapping(unit: RuleUnitOption | null | undefined, label: string): RuleArrangementMapping | null {
  if (!unit?.enabled) return null
  return unit.arrangements[label] || null
}

/** 布局方式选项：培训室等联动场景只开放与当前单元体排版方式配套的布局。 */
export function ruleLayoutOptionsForUnit(rule: AutoLayoutSpaceRule, unit: RuleUnitOption | null | undefined): Array<{ label: string; enabled: boolean }> {
  if (ruleUnitHasLinkedLayout(unit)) {
    return rule.layouts.map(layout => ({
      label: layout.label,
      enabled: !!unit && Object.values(unit!.arrangements).some(mapping => mapping.layout === layout.label),
    }))
  }
  return rule.layouts
}

export function ruleDefaultLayoutForUnit(rule: AutoLayoutSpaceRule, unit: RuleUnitOption | null | undefined, arrangementLabel: string): string {
  const mapping = ruleArrangementMapping(unit, arrangementLabel)
  if (mapping?.layout) return mapping.layout
  const options = ruleLayoutOptionsForUnit(rule, unit)
  return options.find(option => option.enabled)?.label || options[0]?.label || ''
}
