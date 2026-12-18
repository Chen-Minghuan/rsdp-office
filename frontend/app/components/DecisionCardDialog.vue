<script setup lang="ts">
import {
  DECISION_ROOMS, DECISION_STYLES, budgetQualityConflict, budgetRangeWan, decisionAnswerFromState,
  decisionStepError, defaultDecisionAnswer, initialDecisionState,
  type DecisionAnswer, type DecisionCategory, type DecisionProfile,
} from '~/utils/decisionCard'

const props = withDefaults(defineProps<{
  projectName: string
  areaSqm?: number | null
  floorCount?: number | null
  spaceCount?: number | null
  hasReferenceImages: boolean
  steps: DecisionCategory[]
  contextAnswers?: DecisionProfile
  saving?: boolean
  saveError?: string
}>(), {
  areaSqm: null,
  floorCount: null,
  spaceCount: null,
  contextAnswers: () => ({}),
  saving: false,
  saveError: '',
})

const emit = defineEmits<{ complete: [payload: { answers: DecisionProfile }]; close: [] }>()

const state = reactive(initialDecisionState())
applyPrefill(props.contextAnswers)
const activeCategory = ref<DecisionCategory>(props.steps[0] || 'delivery')
const activeStep = computed<DecisionCategory>(() => activeCategory.value)
const currentIndex = computed(() => props.steps.indexOf(activeCategory.value))
const isRevisionView = computed(() => currentIndex.value < 0)
const progressLabel = computed(() => currentIndex.value >= 0
  ? `第 ${currentIndex.value + 1} / ${props.steps.length} 题`
  : `修订项 · 共 ${props.steps.length} 题`)
const isLast = computed(() => isRevisionView.value || currentIndex.value >= props.steps.length - 1)
const validationAttempted = ref(false)
const activeValidationError = computed(() => decisionStepError(activeStep.value, (state as Record<string, any>)[activeStep.value]))
function selectBrief(category: DecisionCategory) {
  if (props.saving) return
  validationAttempted.value = false
  activeCategory.value = category
}

const areaLabel = computed(() => {
  if (props.areaSqm == null || !Number.isFinite(Number(props.areaSqm)) || Number(props.areaSqm) <= 0) return ''
  return `${Number(props.areaSqm).toLocaleString('zh-CN', { maximumFractionDigits: 1 })}㎡`
})
const spaceSummary = computed(() => {
  if (props.floorCount == null) return ''
  if (props.spaceCount == null) return `${props.floorCount} 层`
  return `${props.floorCount} 层 · ${props.spaceCount} 个空间`
})

const area = computed(() => (props.areaSqm && props.areaSqm > 0 ? props.areaSqm : null))
const effectiveQualityMode = computed(() => {
  if (props.steps.includes('quality')) return state.quality.mode
  return props.contextAnswers?.quality?.value?.mode ?? null
})
const conflictVisible = computed(() => budgetQualityConflict(
  effectiveQualityMode.value, state.budget.tier, state.budget.customWan, area.value,
))
watch(conflictVisible, (visible) => {
  if (visible && !state.budget.conflictResolution) state.budget.conflictResolution = 'CAP_BUDGET'
  else if (!visible && state.budget.conflictResolution) state.budget.conflictResolution = null
}, { immediate: true })

const budgetTags = computed(() => {
  const a = area.value
  if (!a) return null
  return {
    le500: `约 ${Math.round(a * 500 / 10000)} 万以内`,
    standard: `约 ${Math.round(a * 500 / 10000)} ~ ${Math.round(a * 900 / 10000)} 万`,
    business: `约 ${Math.round(a * 900 / 10000)} ~ ${Math.round(a * 1500 / 10000)} 万`,
    flagship: `约 ${Math.round(a * 1500 / 10000)} 万+`,
  }
})

function applyPrefill(profile?: DecisionProfile) {
  if (!profile) return
  for (const category of ['delivery', 'quality', 'budget', 'layout', 'style', 'redlines'] as DecisionCategory[]) {
    const value = profile[category]?.value
    if (value) applyCategoryValue(category, value)
  }
}

function applyCategoryValue(category: DecisionCategory, value: Record<string, any>) {
  if (category === 'delivery' && value.tier) {
    state.delivery.tier = value.tier
    state.delivery.urgentSplitMode = value.urgentSplitMode || (value.tier === 'LE_10' ? 'WORKSTATION_ONLY_10' : null)
    state.delivery.urgentZones = Array.isArray(value.urgentZones) && value.urgentZones.length ? [...value.urgentZones] : ['open_office']
    state.delivery.progressStage = value.progressStage || (value.tier === 'UNKNOWN' ? 'SKIP' : null)
  } else if (category === 'quality' && value.mode) {
    state.quality.mode = value.mode
    state.quality.highZones = Array.isArray(value.highZones) && value.highZones.length ? [...value.highZones] : ['reception', 'executive', 'boardroom']
    state.quality.upgradeToS = !!value.upgradeToS
  } else if (category === 'budget' && value.tier) {
    state.budget.tier = value.tier
    state.budget.customWan = value.customWan == null ? '' : String(value.customWan)
    state.budget.conflictResolution = value.conflictResolution || null
  } else if (category === 'layout' && value.pattern) {
    state.layout.pattern = value.pattern
    state.layout.targetSeats = value.targetSeats == null ? '' : String(value.targetSeats)
    state.layout.compactPref = value.compactPref || (String(value.targetSeats || '').trim() ? 'EXACT_SEATS' : 'COMFORT_AISLE')
    state.layout.ySameFactory = value.ySameFactory || 'STRICT_SAME'
  } else if (category === 'style' && value.tone) {
    state.style.tone = value.tone
  } else if (category === 'redlines' && value && typeof value === 'object') {
    state.redlines.bidding = !!value.bidding
    state.redlines.biddingTags = Array.isArray(value.biddingTags) && value.biddingTags.length ? [...value.biddingTags] : ['TEN_RING_E0']
    state.redlines.noLacquer = !!value.noLacquer
    state.redlines.elevatorLimit = !!value.elevatorLimit
    state.redlines.elevatorDepth = value.elevatorDepth || 'KNOCKDOWN_FIRST'
    state.redlines.catalogLimit = !!value.catalogLimit
    state.redlines.catalogScope = value.catalogScope || 'PRIVATE_PLUS_PUBLIC'
    state.redlines.noneExplicit = !!value.noneExplicit
  }
}

function canonicalValue(value: any): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalValue).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalValue(value[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

const BRIEF_META: Array<{ id: DecisionCategory; label: string }> = [
  { id: 'delivery', label: '交期策略' },
  { id: 'quality', label: '品质配比' },
  { id: 'budget', label: '预算区间' },
  { id: 'layout', label: '布局与尺度' },
  { id: 'style', label: '风格基调' },
  { id: 'redlines', label: '合规与限制' },
]
const initialAnswers = new Map(BRIEF_META.map(({ id }) => [
  id, decisionAnswerFromState(id, state[id]),
]))
const ROOM_SHORT: Record<string, string> = {
  reception: '前台', executive: '总裁', boardroom: '大会议室', meeting_s: '小会议室', open_office: '开放办公区', pantry: '茶水间',
}
function briefDeliveryText(value: Record<string, any>, source: string) {
  if (value.tier === 'LE_10') {
    if (value.urgentSplitMode === 'WORKSTATION_ONLY_10') return '职员区≤10天(现货) / 其他20~35天'
    if (value.urgentSplitMode === 'CUSTOM_10') {
      const names = (value.urgentZones || []).map((id: string) => ROOM_SHORT[id] || id).join('、') || '未选'
      return `${names}≤10天 / 其他≤30天`
    }
    return '全空间 ≤10天（仅常备库存）'
  }
  if (value.tier === '10_30') return '10~30天（优先免漆板快反）'
  if (value.tier === '30_45') return '30~45天（常规标品+定制）'
  if (value.tier === 'GT_45') return '45天以上（全品类含高定）'
  if (value.tier === 'UNKNOWN') {
    const map: Record<string, string> = {
      PRE_WORK: '未进场（预估45天+）', IN_PROGRESS: '硬装施工中（预估30~45天）',
      FINISHING: '硬装收尾（预估10~30天）', READY: '已完工空场（预估≤10天现货）', SKIP: '待补充（默认按30~45天）',
    }
    return map[value.progressStage] || '待补充（默认按30~45天）'
  }
  return source === 'default' ? '待补充（默认按30~45天）' : '待补充（默认按30~45天）'
}
function briefQualityText(value: Record<string, any>) {
  if (value.mode === 'ALL_HIGH') return value.upgradeToS ? '全空间高标准（含 S 级重点区）' : '全空间高标准（全案 A 级）'
  if (value.mode === 'SPLIT') {
    const zones = (value.highZones || []).map((id: string) => ROOM_SHORT[id] || id)
    const more = zones.length > 3 ? `等${zones.length}区` : ''
    const hi = value.upgradeToS ? 'S/A级' : 'A级'
    return `${zones.slice(0, 3).join('、') || '核心区'}${more} ${hi}；其他 B级`
  }
  if (value.mode === 'ALL_B') return '全空间务实高性价比（全案 B级）'
  return '待补充（默认形象区A级/其他B级）'
}
function briefBudgetText(value: Record<string, any>) {
  const range = budgetRangeWan(area.value, value.tier === 'UNKNOWN' ? null : value.tier, value.customWan, effectiveQualityMode.value || 'UNKNOWN')
  if (value.tier === 'LE_500') return `经济控本 ≤500元/㎡${range ? `（约${range[1]}万内）` : ''}`
  if (value.tier === '500_900') return `标准实用 500~900元/㎡${range ? `（约${range[0]}~${range[1]}万）` : ''}`
  if (value.tier === '900_1500') return `品质商务 900~1500元/㎡${range ? `（约${range[0]}~${range[1]}万）` : ''}`
  if (value.tier === 'GT_1500') return `高端旗舰 1500元/㎡+${range ? `（约${range[0]}万+）` : ''}`
  if (value.tier === 'CUSTOM' && Number(value.customWan) > 0) {
    const per = area.value ? `（约${Math.round(Number(value.customWan) * 10000 / area.value)}元/㎡）` : ''
    return `明确预算 ${value.customWan} 万元${per}`
  }
  return range ? `待补充（按品质预估约${range[0]}~${range[1]}万）` : '待补充（按品质预估）'
}
function briefLayoutText(value: Record<string, any>) {
  if (value.pattern === 'COMPACT_120') return value.targetSeats ? `紧凑型 1.2m直排（目标≥${value.targetSeats}位）` : '高效紧凑型（1.2m对坐 + 纯钢脚）'
  if (value.pattern === 'FLAT_6PLUS1') return '扁平团队型（6+1端头主管岛 · 1.2~1.4m）'
  if (value.pattern === 'COMFORT_140') return '舒适独立型（1.4~1.6m + 落地侧柜/屏风）'
  if (value.pattern === 'CREATIVE_Y120') return value.ySameFactory === 'ALLOW_MIX' ? '创意Y型120°混排（允许撞色）' : '创意Y型120°混排（强制同厂防色差）'
  return '待补充（默认1.2~1.4m标准对坐）'
}
function briefStyleText(value: Record<string, any>) {
  const found = DECISION_STYLES.find(option => option.code === value.tone)
  return found ? found.title : '待补充（默认现代简约百搭）'
}
function briefRedlinesText(value: Record<string, any>, source: string) {
  const list: string[] = []
  if (value.bidding) list.push('政企招投标资质')
  if (value.noLacquer) list.push('禁油漆快入驻')
  if (value.elevatorLimit) list.push('货梯受限需拆装')
  if (value.catalogLimit) list.push(value.catalogScope === 'PRIVATE_ONLY' ? '仅限私有库' : '私有库优先')
  if (list.length) return list.join(' · ')
  if (value.noneExplicit) return source === 'default' ? '暂无特殊限制（默认）' : '暂无特殊限制'
  return '暂无特殊限制（默认）'
}
function buildBriefRow(category: DecisionCategory) {
  const meta = BRIEF_META.find(item => item.id === category) || BRIEF_META[0]!
  const selected = decisionAnswerFromState(category, (state as Record<string, any>)[category])
  const prefill = props.contextAnswers?.[category]
  let source: 'ai' | 'confirmed' | 'default' = 'default'
  if (selected) {
    source = prefill?.value && canonicalValue(selected.value) === canonicalValue(prefill.value)
      ? (prefill.source || 'ai') : 'confirmed'
  }
  const value = selected?.value || defaultDecisionAnswer(category).value
  let text = ''
  if (category === 'delivery') text = briefDeliveryText(value, source)
  else if (category === 'quality') text = briefQualityText(value)
  else if (category === 'budget') text = briefBudgetText(value)
  else if (category === 'layout') text = briefLayoutText(value)
  else if (category === 'style') text = briefStyleText(value)
  else text = briefRedlinesText(value, source)
  let badge: { text: string; cls: string }
  if (source === 'ai') badge = { text: 'AI已识别', cls: 'status-ai' }
  else if (source === 'confirmed') {
    if (category === 'delivery' && value.tier === 'LE_10' && value.urgentSplitMode !== 'ALL_10') badge = { text: '已分批', cls: 'status-split' }
    else if (category === 'quality' && value.mode === 'SPLIT') badge = { text: '已分区', cls: 'status-split' }
    else badge = { text: '已确认', cls: 'status-confirmed' }
  } else badge = { text: '待补充(默认)', cls: 'status-default' }
  return { id: category, label: meta.label, text, badge, muted: source === 'default' }
}
const briefRows = computed(() => {
  const order = props.steps.length ? props.steps : BRIEF_META.map(meta => meta.id)
  return order.map(buildBriefRow)
})

function selectDelivery(tier: string) {
  if (props.saving) return
  state.delivery.tier = tier
  if (tier === 'LE_10') {
    if (!state.delivery.urgentSplitMode) state.delivery.urgentSplitMode = 'WORKSTATION_ONLY_10'
    if (!state.delivery.urgentZones.length) state.delivery.urgentZones = ['open_office']
  } else if (tier === 'UNKNOWN') {
    if (!state.delivery.progressStage) state.delivery.progressStage = 'SKIP'
  }
}
function toggleUrgentZone(id: string) {
  if (props.saving) return
  const list = state.delivery.urgentZones
  if (list.includes(id)) {
    if (list.length <= 1) return
    state.delivery.urgentZones = list.filter(item => item !== id)
  } else {
    state.delivery.urgentZones = [...list, id]
  }
}
function selectQuality(mode: string) {
  if (props.saving) return
  state.quality.mode = mode
  if (mode === 'SPLIT' && !state.quality.highZones.length) {
    state.quality.highZones = ['reception', 'executive', 'boardroom']
  }
}
function toggleHighZone(id: string) {
  if (props.saving) return
  const list = state.quality.highZones
  if (list.includes(id)) {
    if (list.length <= 1) return
    state.quality.highZones = list.filter(item => item !== id)
  } else {
    state.quality.highZones = [...list, id]
  }
}
function selectBudget(tier: string) {
  if (props.saving) return
  state.budget.tier = tier
  if (tier === 'UNKNOWN') {
    state.budget.customWan = ''
    state.budget.conflictResolution = null
  } else if (tier !== 'CUSTOM') {
    state.budget.customWan = ''
  }
  if (conflictVisible.value && !state.budget.conflictResolution) state.budget.conflictResolution = 'CAP_BUDGET'
}
function inputBudget(value: string) {
  if (props.saving) return
  state.budget.tier = 'CUSTOM'
  state.budget.customWan = value
  if (conflictVisible.value && !state.budget.conflictResolution) state.budget.conflictResolution = 'CAP_BUDGET'
}
function inputBudgetEvent(event: Event) {
  inputBudget((event.target as HTMLInputElement).value)
}
function inputTargetSeats(event: Event) {
  if (props.saving) return
  state.layout.targetSeats = (event.target as HTMLInputElement).value
}
function clearTargetSeats() {
  if (props.saving) return
  state.layout.targetSeats = ''
}
function selectLayout(pattern: string) {
  if (props.saving) return
  state.layout.pattern = pattern
  if (pattern === 'COMPACT_120' && state.layout.compactPref === 'UNKNOWN') state.layout.compactPref = 'COMFORT_AISLE'
}
function selectStyle(tone: string) {
  if (props.saving) return
  state.style.tone = tone
}
function toggleRedline(key: 'bidding' | 'noLacquer' | 'elevatorLimit' | 'catalogLimit') {
  if (props.saving) return
  state.redlines.noneExplicit = false
  state.redlines[key] = !state.redlines[key]
}
function toggleNoneExplicit() {
  if (props.saving) return
  state.redlines.bidding = false
  state.redlines.noLacquer = false
  state.redlines.elevatorLimit = false
  state.redlines.catalogLimit = false
  state.redlines.noneExplicit = true
}
function toggleBiddingTag(code: string) {
  if (props.saving) return
  const list = state.redlines.biddingTags
  if (list.includes(code)) {
    if (list.length <= 1) return
    state.redlines.biddingTags = list.filter(item => item !== code)
  } else {
    state.redlines.biddingTags = [...list, code]
  }
}
function firstInvalidStep(): DecisionCategory | null {
  for (const { id } of BRIEF_META) {
    if (decisionStepError(id, (state as Record<string, any>)[id])) return id
  }
  return null
}
function buildCompleted(): DecisionProfile {
  const completed: DecisionProfile = {}
  for (const { id: category } of BRIEF_META) {
    const selected = decisionAnswerFromState(category, state[category])
    if (!selected) continue
    const initial = initialAnswers.get(category)
    if (!initial || canonicalValue(selected.value) !== canonicalValue(initial.value)) {
      completed[category] = selected
    } else {
      const prefilled = props.contextAnswers?.[category]
      if (prefilled?.source === 'ai') completed[category] = prefilled
    }
  }
  return completed
}
function nextStep() {
  if (props.saving) return
  if (decisionStepError(activeStep.value, (state as Record<string, any>)[activeStep.value])) {
    validationAttempted.value = true
    return
  }
  if (isLast.value) {
    const invalid = firstInvalidStep()
    if (invalid) {
      activeCategory.value = invalid
      validationAttempted.value = true
      return
    }
    emit('complete', { answers: buildCompleted() })
  } else {
    validationAttempted.value = false
    activeCategory.value = props.steps[currentIndex.value + 1]!
  }
}
function previousStep() {
  if (props.saving || currentIndex.value <= 0) return
  validationAttempted.value = false
  activeCategory.value = props.steps[currentIndex.value - 1]!
}
function skipOrClose() {
  if (props.saving) return
  const invalid = firstInvalidStep()
  if (invalid) {
    activeCategory.value = invalid
    validationAttempted.value = true
    return
  }
  emit('complete', { answers: buildCompleted() })
}
function closeDialog() {
  if (props.saving) return
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div class="decision-backdrop" data-testid="decision-card-backdrop">
      <div class="decision-dialog" role="dialog" aria-modal="true" aria-label="项目需求问答决策卡" data-testid="decision-card-dialog" :data-step="activeStep">
        <header class="decision-header">
          <div class="decision-header-title">
            <span class="decision-spark" aria-hidden="true">✦</span>
            <span>为了更精准匹配选品，智能体需要问您几个问题</span>
          </div>
          <div class="decision-header-right">
            <span class="decision-progress" data-testid="decision-progress">
              <span>{{ progressLabel }}</span>
              <span class="decision-dots" aria-hidden="true">
                <span v-for="(step, index) in steps" :key="step" class="decision-dot"
                  :class="{ active: index === currentIndex, done: currentIndex >= 0 && index < currentIndex }" />
              </span>
            </span>
            <button type="button" class="decision-close" aria-label="关闭" data-testid="decision-close" :disabled="saving" @click="closeDialog">×</button>
          </div>
        </header>

        <div class="decision-body" :inert="saving">
          <aside class="decision-brief" aria-label="项目需求画像">
            <div class="decision-project" data-testid="decision-project-info">
              <div class="decision-project-name">{{ projectName }}</div>
              <div class="decision-meta-tags">
                <span v-if="areaLabel" class="decision-meta-tag" data-testid="decision-project-area">{{ areaLabel }}</span>
                <span v-if="spaceSummary" class="decision-meta-tag" data-testid="decision-project-spaces">{{ spaceSummary }}</span>
                <span class="decision-meta-tag" :class="hasReferenceImages ? 'has-ref' : 'no-ref'" data-testid="decision-project-ref">
                  {{ hasReferenceImages ? '已传参考图' : '无参考图' }}
                </span>
              </div>
            </div>
            <div class="decision-brief-tip">项目需求画像（点击任意项可随时修订）</div>
            <div class="decision-brief-list">
              <button v-for="row in briefRows" :key="row.id" type="button" class="decision-brief-item"
                :class="{ active: activeCategory === row.id }" :data-testid="`decision-brief-${row.id}`" @click="selectBrief(row.id)">
                <span class="decision-brief-top">
                  <span class="decision-brief-label">{{ row.label }}</span>
                  <span class="decision-badge" :class="row.badge.cls">{{ row.badge.text }}</span>
                </span>
                <span class="decision-brief-val" :class="{ muted: row.muted }">{{ row.text }}</span>
              </button>
            </div>
          </aside>

          <div class="decision-question" data-testid="decision-question">
            <template v-if="activeStep === 'delivery'">
              <div class="decision-kicker">核心硬约束 · 交付周期</div>
              <h2 class="decision-q-title">项目的预计交货周期是多久？</h2>
              <p class="decision-q-sub">交期直接决定是否强制筛选「常备库存」标签及可选工艺范围。</p>
              <div class="decision-options">
                <button type="button" class="decision-option" :class="{ selected: state.delivery.tier === 'LE_10' }" data-testid="decision-option-delivery-LE_10" @click="selectDelivery('LE_10')">
                  <span class="decision-option-key">A</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>10 天以内</span><span class="decision-tag warn">极急单 · 仅现货/常备库存</span></span>
                    <span class="decision-option-sub">仅能匹配有“常备库存”标签的快发产品，建议确认是否可分批交付</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.delivery.tier === '10_30' }" data-testid="decision-option-delivery-10_30" @click="selectDelivery('10_30')">
                  <span class="decision-option-key">B</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>10 ~ 30 天</span></span>
                    <span class="decision-option-sub">周期较紧 · 优先免漆板常规标品及快反源头厂</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.delivery.tier === '30_45' }" data-testid="decision-option-delivery-30_45" @click="selectDelivery('30_45')">
                  <span class="decision-option-key">C</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>30 ~ 45 天</span><span class="decision-tag rec">常规主力周期</span></span>
                    <span class="decision-option-sub">标品、实木油漆及常规定制品类均可完整覆盖</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.delivery.tier === 'GT_45' }" data-testid="decision-option-delivery-GT_45" @click="selectDelivery('GT_45')">
                  <span class="decision-option-key">D</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>45 天以上</span></span>
                    <span class="decision-option-sub">周期充裕 · 支持高端实木、异形定制及 S 级选品</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.delivery.tier === 'UNKNOWN' }" data-testid="decision-option-delivery-UNKNOWN" @click="selectDelivery('UNKNOWN')">
                  <span class="decision-option-key">E</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>暂时不清楚</span></span>
                    <span class="decision-option-sub">可根据当前装修进度帮您反推，或先按默认常规周期出方案</span>
                  </span>
                </button>
              </div>

              <div v-if="state.delivery.tier === 'LE_10'" class="decision-followup risk" data-testid="decision-followup-delivery-LE_10">
                <div class="decision-callout"><span>⚠</span><span><strong>智能体提醒：</strong>10 天以内仅能筛选「常备库存」款，款式和高端品质选择会较受限。很多项目采用“核心工位先到、形象区后补”的分批策略，整体效果更好。</span></div>
                <div class="decision-followup-title">⚡ 追问：请问是全空间都必须 10 天内到货，还是可分批交付？</div>
                <div class="decision-sub-list">
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.delivery.urgentSplitMode === 'WORKSTATION_ONLY_10' }" data-testid="decision-split-WORKSTATION_ONLY_10" @click="state.delivery.urgentSplitMode = 'WORKSTATION_ONLY_10'">
                    <span><span>仅职员办公区（桌椅）10 天内先到，高管/接待/会议区可接受 20~35 天</span><span class="decision-sub-desc">系统自动拆分为双轨交期：员工区锁现货，门面与高管区保颜值</span></span>
                    <span class="decision-tag rec">推荐</span>
                  </button>
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.delivery.urgentSplitMode === 'ALL_10' }" data-testid="decision-split-ALL_10" @click="state.delivery.urgentSplitMode = 'ALL_10'">
                    <span><span>全部空间 10 天内到齐</span><span class="decision-sub-desc">全案强制过滤 rsku_supply.in_stock = true 常备库存款</span></span>
                  </button>
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.delivery.urgentSplitMode === 'CUSTOM_10' }" data-testid="decision-split-CUSTOM_10" @click="state.delivery.urgentSplitMode = 'CUSTOM_10'">
                    <span><span>自定义急用空间（点选必须 10 天内到货的房间）</span><span class="decision-sub-desc">未勾选空间默认放宽至 30 天内分批交付</span></span>
                  </button>
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.delivery.urgentSplitMode === 'DEFAULT_ALL_10' }" data-testid="decision-split-DEFAULT_ALL_10" @click="state.delivery.urgentSplitMode = 'DEFAULT_ALL_10'">
                    <span><span>暂不确定，先按全案急单看方案</span></span>
                  </button>
                </div>
                <div v-if="state.delivery.urgentSplitMode === 'CUSTOM_10'" class="decision-chip-group decision-chip-divider">
                  <button v-for="room in DECISION_ROOMS" :key="room.id" type="button" class="decision-chip" :class="{ selected: state.delivery.urgentZones.includes(room.id) }" :data-testid="`decision-urgent-room-${room.id}`" @click="toggleUrgentZone(room.id)">
                    {{ state.delivery.urgentZones.includes(room.id) ? '✓ ' : '' }}{{ room.name }}
                  </button>
                </div>
              </div>

              <div v-if="state.delivery.tier === 'UNKNOWN'" class="decision-followup" data-testid="decision-followup-delivery-UNKNOWN">
                <div class="decision-followup-title">⚡ 追问：方便选一下项目目前的装修进度吗？（帮您自动反推参考交期）</div>
                <div class="decision-sub-list">
                  <button v-for="stage in [
                    { code: 'PRE_WORK', label: '刚拿房 / 设计阶段，尚未进场', hint: '自动预估 45 天+（可输出强弱电点位）' },
                    { code: 'IN_PROGRESS', label: '硬装施工中', hint: '自动预估 30~45 天' },
                    { code: 'FINISHING', label: '硬装收尾 / 待保洁', hint: '自动预估 10~30 天' },
                    { code: 'READY', label: '已完工空场，随时可进家具', hint: '自动预估 ≤10 天现货' },
                    { code: 'SKIP', label: '也不清楚，先按常规 30~45 天默认选品', hint: '后期随时可修订' },
                  ]" :key="stage.code" type="button" class="decision-sub-opt" :class="{ selected: state.delivery.progressStage === stage.code }" :data-testid="`decision-stage-${stage.code}`" @click="state.delivery.progressStage = stage.code">
                    <span><span>{{ stage.label }}</span><span class="decision-sub-desc">{{ stage.hint }}</span></span>
                  </button>
                </div>
              </div>
            </template>

            <template v-else-if="activeStep === 'quality'">
              <div class="decision-kicker">核心硬约束 · 品质等级与空间配比</div>
              <h2 class="decision-q-title">客户对家具的品质档次预期是怎样的？</h2>
              <p class="decision-q-sub">直接路由 RSDP 源头工厂二维评级（S / A / B 级），同一空间绝不跨级乱搭。</p>
              <div class="decision-options">
                <button type="button" class="decision-option" :class="{ selected: state.quality.mode === 'ALL_HIGH' }" data-testid="decision-option-quality-ALL_HIGH" @click="selectQuality('ALL_HIGH')">
                  <span class="decision-option-key">A</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>全空间高标准（全案 A 级 / 重点区可上 S 级）</span></span>
                    <span class="decision-option-sub">注重材质工艺、人体工学与整体品牌质感，全空间高定水准</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.quality.mode === 'SPLIT' }" data-testid="decision-option-quality-SPLIT" @click="selectQuality('SPLIT')">
                  <span class="decision-option-key">B</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>形象区高配 + 常规区性价比</span><span class="decision-tag rec">办公最常用 · 推荐</span></span>
                    <span class="decision-option-sub">好钢用在刀刃上：门面/高管区用 A 级，开放办公区等用 B 级控总价</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.quality.mode === 'ALL_B' }" data-testid="decision-option-quality-ALL_B" @click="selectQuality('ALL_B')">
                  <span class="decision-option-key">C</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>全空间务实高性价比（全案 B 级）</span></span>
                    <span class="decision-option-sub">国标环保耐用，优先严控整案采购总价</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.quality.mode === 'UNKNOWN' }" data-testid="decision-option-quality-UNKNOWN" @click="selectQuality('UNKNOWN')">
                  <span class="decision-option-key">D</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>暂时不清楚</span></span>
                    <span class="decision-option-sub">默认先按「形象区 A 级 + 常规区 B 级」出初版方案，后续可一键升降档</span>
                  </span>
                </button>
              </div>
              <div v-if="state.quality.mode === 'SPLIT'" class="decision-followup" data-testid="decision-followup-quality-SPLIT">
                <div class="decision-followup-title">⚡ 追问：请确认需要提档为 A 级（或 S 级）的核心高配空间（多选）：</div>
                <div class="decision-chip-group">
                  <button v-for="room in DECISION_ROOMS" :key="room.id" type="button" class="decision-chip" :class="{ selected: state.quality.highZones.includes(room.id) }" :data-testid="`decision-high-room-${room.id}`" @click="toggleHighZone(room.id)">
                    {{ state.quality.highZones.includes(room.id) ? '✓ ' : '' }}{{ room.name }}
                  </button>
                </div>
                <div class="decision-switch-row">
                  <span>高管室 / 前台是否进一步升级至 <strong>S 级（顶奢/高定）</strong>？</span>
                  <div class="decision-toggle-pill">
                    <button type="button" :class="{ active: !state.quality.upgradeToS }" data-testid="decision-upgrade-s-0" @click="state.quality.upgradeToS = false">否（默认 A 级）</button>
                    <button type="button" :class="{ active: state.quality.upgradeToS }" data-testid="decision-upgrade-s-1" @click="state.quality.upgradeToS = true">是（升至 S 级）</button>
                  </div>
                </div>
              </div>
            </template>

            <template v-else-if="activeStep === 'budget'">
              <div class="decision-kicker">核心硬约束 · 预算范围与投入口径</div>
              <h2 class="decision-q-title">客户的家具采购预算大致在什么区间？</h2>
              <p class="decision-q-sub">系统已按当前图纸面积 <strong v-if="area">{{ area.toLocaleString('zh-CN') }}㎡</strong><template v-else>自动折算参考总价区间</template>。</p>
              <div class="decision-options">
                <button type="button" class="decision-option" :class="{ selected: state.budget.tier === 'LE_500' }" data-testid="decision-option-budget-LE_500" @click="selectBudget('LE_500')">
                  <span class="decision-option-key">A</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>经济控本型：≤ 500 元/㎡</span><span v-if="budgetTags" class="decision-tag warn">{{ budgetTags.le500 }}</span></span>
                    <span class="decision-option-sub">严控单工位与整案采购总价，优先高性价比标品</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.budget.tier === '500_900' }" data-testid="decision-option-budget-500_900" @click="selectBudget('500_900')">
                  <span class="decision-option-key">B</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>标准实用型：500 ~ 900 元/㎡</span><span v-if="budgetTags" class="decision-tag rec">{{ budgetTags.standard }}</span></span>
                    <span class="decision-option-sub">主流企业办公采购区间，兼顾品质与成本</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.budget.tier === '900_1500' }" data-testid="decision-option-budget-900_1500" @click="selectBudget('900_1500')">
                  <span class="decision-option-key">C</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>品质商务型：900 ~ 1500 元/㎡</span><span v-if="budgetTags" class="decision-tag rec">{{ budgetTags.business }}</span></span>
                    <span class="decision-option-sub">中高端企业质感，核心区可配高定与优质面料</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.budget.tier === 'GT_1500' }" data-testid="decision-option-budget-GT_1500" @click="selectBudget('GT_1500')">
                  <span class="decision-option-key">D</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>高端旗舰型：1500 元/㎡ 以上</span><span v-if="budgetTags" class="decision-tag rec">{{ budgetTags.flagship }}</span></span>
                    <span class="decision-option-sub">总部旗舰 / 顶奢高定定位，预算充裕</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.budget.tier === 'CUSTOM' || state.budget.tier === 'UNKNOWN' }" data-testid="decision-option-budget-CUSTOM" @click="selectBudget('CUSTOM')">
                  <span class="decision-option-key">E</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>填写明确预算总额 / 或暂时不清楚</span></span>
                    <span class="decision-option-sub">可输入客户给定的明确总价，或交由系统按品质分级匹配中位价</span>
                    <span v-if="state.budget.tier === 'CUSTOM' || state.budget.tier === 'UNKNOWN'" class="decision-inline-input" @click.stop>
                      <span>明确总价：</span>
                      <input type="number" min="1" :disabled="saving" class="decision-num-input" placeholder="例如 80" :value="state.budget.customWan" data-testid="decision-custom-budget-input" @input="inputBudgetEvent">
                      <span>万元</span>
                      <button type="button" class="decision-chip" :class="{ selected: state.budget.tier === 'UNKNOWN' }" data-testid="decision-budget-unknown" @click.stop="selectBudget('UNKNOWN')">暂时不清楚（按品质预估）</button>
                    </span>
                  </span>
                </button>
              </div>
              <div v-if="conflictVisible" class="decision-followup risk" data-testid="decision-followup-budget-conflict">
                <div class="decision-callout"><span>⚠</span><span><strong>预算与品质冲突提醒：</strong>当前预算口径（偏紧）与已设定的「全空间高标准（A/S级）」可能存在约 20%~30% 价格缺口，请明确取舍策略：</span></div>
                <div class="decision-followup-title">⚡ 追问：预算与品质出现冲突时，系统优先保哪一项？</div>
                <div class="decision-sub-list">
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.budget.conflictResolution === 'CAP_BUDGET' }" data-testid="decision-conflict-CAP_BUDGET" @click="state.budget.conflictResolution = 'CAP_BUDGET'">
                    <span><span>优先保总价不超标（推荐）</span><span class="decision-sub-desc">系统自动把开放办公区等常规区降档为同外观 B 级平替，力保总预算达标</span></span>
                    <span class="decision-tag rec">推荐</span>
                  </button>
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.budget.conflictResolution === 'KEEP_QUALITY' }" data-testid="decision-conflict-KEEP_QUALITY" @click="state.budget.conflictResolution = 'KEEP_QUALITY'">
                    <span><span>优先保品质和效果</span><span class="decision-sub-desc">仍按全空间 A 级推荐并展示真实造价，后续再在调价台向客户议价或砍价</span></span>
                  </button>
                </div>
              </div>
            </template>

            <template v-else-if="activeStep === 'layout'">
              <div class="decision-kicker">空间布局驱动 · 组织形态与工位尺度</div>
              <h2 class="decision-q-title">开放办公区更偏向哪种排布方式与工位尺度？</h2>
              <p class="decision-q-sub">直接命中 RSDP 空间布局范式（office_layout_pattern）与职员桌柜型/尺寸筛选。</p>
              <div class="decision-options">
                <button type="button" class="decision-option" :class="{ selected: state.layout.pattern === 'COMPACT_120' }" data-testid="decision-option-layout-COMPACT_120" @click="selectLayout('COMPACT_120')">
                  <span class="decision-option-key">A</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>高效紧凑型（多排人 · 1.2×0.6m 对坐直排 + 纯钢脚/活动柜）</span></span>
                    <span class="decision-option-sub">追求空间人效最大化，适合人数较密集的成长型团队</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.layout.pattern === 'FLAT_6PLUS1' }" data-testid="decision-option-layout-FLAT_6PLUS1" @click="selectLayout('FLAT_6PLUS1')">
                  <span class="decision-option-key">B</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>扁平团队型（1.2~1.4m 对坐 +「6+1 端头主管岛」）</span><span class="decision-tag rec">热门范式</span></span>
                    <span class="decision-option-sub">主管与团队同区协作，自动命中 6+1 端头拼桌并升级主管高背椅</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.layout.pattern === 'COMFORT_140' }" data-testid="decision-option-layout-COMFORT_140" @click="selectLayout('COMFORT_140')">
                  <span class="decision-option-key">C</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>舒适独立型（1.4~1.6m 大工位 + 落地侧柜/屏风卡位）</span></span>
                    <span class="decision-option-sub">注重个人桌面宽度、收纳储物与工位隐私感</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.layout.pattern === 'CREATIVE_Y120' }" data-testid="decision-option-layout-CREATIVE_Y120" @click="selectLayout('CREATIVE_Y120')">
                  <span class="decision-option-key">D</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>创意协作型（Y 型 120° 异形桌 + 开放洽谈区放大）</span></span>
                    <span class="decision-option-sub">打破传统行列感，适合设计/文创/新媒体或灵活办公空间</span>
                  </span>
                </button>
                <button type="button" class="decision-option" :class="{ selected: state.layout.pattern === 'UNKNOWN' }" data-testid="decision-option-layout-UNKNOWN" @click="selectLayout('UNKNOWN')">
                  <span class="decision-option-key">E</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>暂时不清楚</span></span>
                    <span class="decision-option-sub">默认按标准 1.2~1.4m 常规对坐排布，进入空间画布后随时可调</span>
                  </span>
                </button>
              </div>
              <div v-if="state.layout.pattern === 'COMPACT_120'" class="decision-followup" data-testid="decision-followup-layout-COMPACT_120">
                <div class="decision-followup-title">⚡ 追问：客户是否有明确的工位总数底线？（方便布局引擎优先排够人数）</div>
                <div class="decision-inline-input">
                  <span>目标至少排：</span>
                  <input type="number" min="1" :disabled="saving" class="decision-num-input" placeholder="如 120" :value="state.layout.targetSeats" data-testid="decision-target-seats-input" @input="inputTargetSeats">
                  <span>个工位</span>
                  <button type="button" class="decision-chip" :class="{ selected: !String(state.layout.targetSeats).trim() }" data-testid="decision-comfort-aisle" @click="clearTargetSeats">尽量多排但保过道舒适（默认）</button>
                </div>
              </div>
              <div v-if="state.layout.pattern === 'CREATIVE_Y120'" class="decision-followup" data-testid="decision-followup-layout-CREATIVE_Y120">
                <div class="decision-followup-title">⚡ 追问：Y 型桌与常规直排桌混排时，是否要求同厂同系列严格无色差？</div>
                <div class="decision-sub-list">
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.layout.ySameFactory === 'STRICT_SAME' }" data-testid="decision-ysame-STRICT_SAME" @click="state.layout.ySameFactory = 'STRICT_SAME'">
                    <span><span>必须同厂同系列（推荐）</span><span class="decision-sub-desc">触发 RSeries.factory_layout_matrix 硬过滤，仅选同时支持 Y_120 与对坐的工厂</span></span>
                    <span class="decision-tag rec">防色差</span>
                  </button>
                  <button type="button" class="decision-sub-opt" :class="{ selected: state.layout.ySameFactory === 'ALLOW_MIX' }" data-testid="decision-ysame-ALLOW_MIX" @click="state.layout.ySameFactory = 'ALLOW_MIX'">
                    <span><span>允许不同款撞色搭配</span><span class="decision-sub-desc">放宽候选池，扩大异形桌款式选择面</span></span>
                  </button>
                </div>
              </div>
            </template>

            <template v-else-if="activeStep === 'style'">
              <div class="decision-kicker">动态槽位 · 风格基调{{ hasReferenceImages ? '' : '（未检测到参考图）' }}</div>
              <h2 class="decision-q-title">{{ hasReferenceImages ? '项目整体更偏向哪种空间调性？' : '尚未上传风格参考图，项目整体更偏向哪种空间调性？' }}</h2>
              <p class="decision-q-sub">映射 RSeries 脚型家族权重与变体材料库主色盘；如无特殊要求可跳过。</p>
              <div class="decision-style-grid">
                <button v-for="option in DECISION_STYLES" :key="option.code" type="button" class="decision-option" :class="{ selected: state.style.tone === option.code }" :data-testid="`decision-option-style-${option.code}`" @click="selectStyle(option.code)">
                  <span class="decision-option-key">{{ option.key }}</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>{{ option.title }}</span></span>
                    <span class="decision-option-sub">{{ option.sub }}</span>
                    <span class="decision-swatch-bar"><span v-for="hex in option.swatches" :key="hex" class="decision-swatch" :style="{ background: hex }" /></span>
                  </span>
                </button>
              </div>
              <div class="decision-options decision-style-unknown">
                <button type="button" class="decision-option" :class="{ selected: state.style.tone === 'UNKNOWN' }" data-testid="decision-option-style-UNKNOWN" @click="selectStyle('UNKNOWN')">
                  <span class="decision-option-key">E</span>
                  <span class="decision-option-content"><span class="decision-option-main"><span>暂时不清楚（先按现代简约百搭款推荐）</span></span></span>
                </button>
              </div>
              <div class="decision-quick-redlines">
                <div class="decision-quick-label">如有“一票否决”的特殊红线可顺手勾选（与合规与限制题同步，可选）：</div>
                <div class="decision-chip-group">
                  <button type="button" class="decision-chip" :class="{ selected: state.redlines.bidding }" data-testid="decision-quick-bidding" @click="toggleRedline('bidding')">{{ state.redlines.bidding ? '✓ ' : '' }}政企招投标资质要求</button>
                  <button type="button" class="decision-chip" :class="{ selected: state.redlines.noLacquer }" data-testid="decision-quick-noLacquer" @click="toggleRedline('noLacquer')">{{ state.redlines.noLacquer ? '✓ ' : '' }}禁油漆 / 即装即住</button>
                  <button type="button" class="decision-chip" :class="{ selected: state.redlines.elevatorLimit }" data-testid="decision-quick-elevatorLimit" @click="toggleRedline('elevatorLimit')">{{ state.redlines.elevatorLimit ? '✓ ' : '' }}货梯小需大件拆装</button>
                </div>
              </div>
            </template>

            <template v-else-if="activeStep === 'redlines'">
              <div class="decision-kicker">动态槽位 · 合规与交付红线{{ hasReferenceImages ? '（已从参考图识别风格）' : '' }}</div>
              <h2 class="decision-q-title">最后确认：项目有没有以下“一票否决”的特殊限制？（可多选）</h2>
              <p class="decision-q-sub">直接写入 RSDP 选品硬过滤红线，避免辛辛苦苦排完方案后被合规或搬运卡死。</p>
              <div class="decision-options">
                <div class="decision-option" :class="{ selected: state.redlines.bidding }" role="button" tabindex="0" data-testid="decision-option-redlines-bidding" @click="toggleRedline('bidding')" @keydown.enter.prevent="toggleRedline('bidding')">
                  <span class="decision-option-key">A</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>政企 / 招投标硬性资质要求</span></span>
                    <span class="decision-option-sub">需提供环保十环、E0/ENF 检测报告、阻燃面料或招投标技术参数包</span>
                    <span v-if="state.redlines.bidding" class="decision-chip-group" @click.stop>
                      <button v-for="tag in [
                        { code: 'TEN_RING_E0', label: '十环 / E0-ENF 环保检测' },
                        { code: 'FLAME_RETARDANT', label: '阻燃面料认证' },
                        { code: 'BIFMA_EN1335', label: 'BIFMA / EN1335 认证' },
                      ]" :key="tag.code" type="button" class="decision-chip" :class="{ selected: state.redlines.biddingTags.includes(tag.code) }" :data-testid="`decision-bid-tag-${tag.code}`" @click="toggleBiddingTag(tag.code)">
                        {{ state.redlines.biddingTags.includes(tag.code) ? '✓ ' : '' }}{{ tag.label }}
                      </button>
                    </span>
                  </span>
                </div>
                <div class="decision-option" :class="{ selected: state.redlines.noLacquer }" role="button" tabindex="0" data-testid="decision-option-redlines-noLacquer" @click="toggleRedline('noLacquer')" @keydown.enter.prevent="toggleRedline('noLacquer')">
                  <span class="decision-option-key">B</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>环保快入驻（禁用油漆工艺）</span></span>
                    <span class="decision-option-sub">排除实木油漆类产品，优先免漆板 / 金属 / 网布等无异味工艺</span>
                  </span>
                </div>
                <div class="decision-option" :class="{ selected: state.redlines.elevatorLimit }" role="button" tabindex="0" data-testid="decision-option-redlines-elevatorLimit" @click="toggleRedline('elevatorLimit')" @keydown.enter.prevent="toggleRedline('elevatorLimit')">
                  <span class="decision-option-key">C</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>货梯 / 门洞尺寸受限</span></span>
                    <span class="decision-option-sub">超长会议桌、大班台优先筛选可拆装拼接结构，防止进不了电梯</span>
                    <span v-if="state.redlines.elevatorLimit" class="decision-chip-group" @click.stop>
                      <button v-for="level in [
                        { code: 'LE_1800', label: '货梯深 ≤1.8m' },
                        { code: '1800_2200', label: '货梯深 1.8~2.2m' },
                        { code: 'KNOCKDOWN_FIRST', label: '尺寸待量，拆装优先' },
                      ]" :key="level.code" type="button" class="decision-chip" :class="{ selected: state.redlines.elevatorDepth === level.code }" :data-testid="`decision-elev-${level.code}`" @click="state.redlines.elevatorDepth = level.code">
                        {{ state.redlines.elevatorDepth === level.code ? '✓ ' : '' }}{{ level.label }}
                      </button>
                    </span>
                  </span>
                </div>
                <div class="decision-option" :class="{ selected: state.redlines.catalogLimit }" role="button" tabindex="0" data-testid="decision-option-redlines-catalogLimit" @click="toggleRedline('catalogLimit')" @keydown.enter.prevent="toggleRedline('catalogLimit')">
                  <span class="decision-option-key">D</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>货源范围限制（私有库 / 公海库策略）</span></span>
                    <span class="decision-option-sub">针对已建私有库的工厂或大经销商账号，控制选品库源优先级</span>
                    <span v-if="state.redlines.catalogLimit" class="decision-chip-group" @click.stop>
                      <button type="button" class="decision-chip" :class="{ selected: state.redlines.catalogScope === 'PRIVATE_PLUS_PUBLIC' }" data-testid="decision-scope-PRIVATE_PLUS_PUBLIC" @click="state.redlines.catalogScope = 'PRIVATE_PLUS_PUBLIC'">
                        {{ state.redlines.catalogScope === 'PRIVATE_PLUS_PUBLIC' ? '✓ ' : '' }}优先本企业私有库 + 公海补齐（默认）
                      </button>
                      <button type="button" class="decision-chip" :class="{ selected: state.redlines.catalogScope === 'PRIVATE_ONLY' }" data-testid="decision-scope-PRIVATE_ONLY" @click="state.redlines.catalogScope = 'PRIVATE_ONLY'">
                        {{ state.redlines.catalogScope === 'PRIVATE_ONLY' ? '✓ ' : '' }}仅限本企业私有库
                      </button>
                    </span>
                  </span>
                </div>
                <div class="decision-option" :class="{ selected: state.redlines.noneExplicit }" role="button" tabindex="0" data-testid="decision-option-redlines-noneExplicit" @click="toggleNoneExplicit" @keydown.enter.prevent="toggleNoneExplicit">
                  <span class="decision-option-key">E</span>
                  <span class="decision-option-content">
                    <span class="decision-option-main"><span>暂无特殊限制 / 暂时不清楚（直接完成）</span></span>
                    <span class="decision-option-sub">按常规标准选品，后期发现新限制可随时在画布顶部补充</span>
                  </span>
                </div>
              </div>
            </template>
          </div>
        </div>

        <footer class="decision-footer">
          <div class="decision-footer-left">
            <button type="button" class="decision-btn-ghost" :disabled="currentIndex <= 0 || saving" data-testid="decision-prev" @click="previousStep">← 上一题</button>
            <p v-if="saveError" role="alert" class="decision-save-error" data-testid="decision-save-error">{{ saveError }}</p>
            <p v-else-if="validationAttempted && activeValidationError" role="alert" class="decision-save-error" data-testid="decision-validation-error">{{ activeValidationError }}</p>
            <span v-else class="decision-hint">支持点选「不清楚」或随时跳过，后期可修订</span>
          </div>
          <div class="decision-footer-right">
            <button type="button" class="decision-btn-skip" :disabled="saving" data-testid="decision-skip" @click="skipOrClose">{{ saving ? '保存中…' : '保存并跳过（用默认策略进入）' }}</button>
            <button type="button" class="decision-btn-primary" :disabled="saving" data-testid="decision-next" @click="nextStep">{{ isLast ? '完成并进入空间编辑 →' : '下一题 →' }}</button>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.decision-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
  padding: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.42);
  backdrop-filter: blur(4px);
}
.decision-dialog {
  width: min(1081px, calc(100vw - 40px));
  height: min(725px, calc(100vh - 40px));
  background: #FFFFFF;
  border-radius: 16px !important;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-shadow: 0 24px 64px -12px rgba(15, 23, 42, 0.22), 0 8px 24px -8px rgba(109, 40, 217, 0.12) !important;
  color: #0F172A;
}
.decision-header {
  flex-shrink: 0;
  padding: 14px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  color: #FFFFFF;
  background: linear-gradient(90deg, #5B21B6 0%, #7C3AED 100%);
}
.decision-header-title { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 700; }
.decision-spark { width: 24px; height: 24px; border-radius: 7px !important; background: rgba(255, 255, 255, 0.2); display: inline-flex; align-items: center; justify-content: center; font-size: 13px; line-height: 1; }
.decision-header-right { display: flex; align-items: center; gap: 14px; }
.decision-progress { display: inline-flex; align-items: center; gap: 8px; padding: 4px 12px; border-radius: 999px !important; background: rgba(255, 255, 255, 0.18); font-size: 12px; font-weight: 600; }
.decision-dots { display: inline-flex; align-items: center; gap: 4px; }
.decision-dot { width: 6px; height: 6px; border-radius: 50% !important; background: rgba(255, 255, 255, 0.35); transition: all 0.2s ease; }
.decision-dot.done { background: #A7F3D0; }
.decision-dot.active { width: 16px; border-radius: 999px !important; background: #FFFFFF; }
.decision-close { width: 30px; height: 30px; border: none; border-radius: 8px !important; background: rgba(255, 255, 255, 0.14); color: #FFFFFF; font-size: 18px; line-height: 1; display: flex; align-items: center; justify-content: center; cursor: pointer; }
.decision-close:hover { background: rgba(255, 255, 255, 0.28); }
.decision-close:disabled { opacity: 0.5; cursor: not-allowed; }
.decision-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 330px minmax(0, 1fr); overflow: hidden; }
.decision-body[inert] { pointer-events: none; }
.decision-brief { background: #F8FAFC; border-right: 1px solid #E2E8F0; padding: 16px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.decision-project { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px !important; padding: 12px 14px; flex-shrink: 0; }
.decision-project-name { font-size: 16px; font-weight: 800; color: #0F172A; margin-bottom: 6px; }
.decision-meta-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.decision-meta-tag { padding: 2px 8px; border-radius: 6px !important; background: #F1F5F9; color: #334155; font-size: 11.5px; line-height: 1.35; font-weight: 500; }
.decision-meta-tag.has-ref { background: #EEF2FF; color: #4F46E5; }
.decision-meta-tag.no-ref { background: #FFFBEB; color: #D97706; }
.decision-brief-tip { padding: 0 2px; color: #94A3B8; font-size: 11.5px; }
.decision-brief-list { display: flex; flex-direction: column; gap: 8px; }
.decision-brief-item { width: 100%; padding: 9px 12px; border: 1.5px solid #E2E8F0; border-radius: 10px !important; background: #FFFFFF; text-align: left; cursor: pointer; color: inherit; font: inherit; display: block; transition: all 0.16s ease; }
.decision-brief-item:hover { border-color: #8B5CF6; background: #FCFBFF; }
.decision-brief-item.active { border-color: #7C3AED; background: #F5F3FF; box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.12) !important; }
.decision-brief-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
.decision-brief-label { font-size: 12.5px; font-weight: 700; color: #334155; }
.decision-badge { font-size: 10.5px; font-weight: 600; padding: 1.5px 7px; border-radius: 999px !important; white-space: nowrap; line-height: 1.5; }
.decision-badge.status-ai { background: #EEF2FF; color: #4F46E5; }
.decision-badge.status-confirmed { background: #ECFDF5; color: #059669; }
.decision-badge.status-split { background: #EDE9FE; color: #6D28D9; }
.decision-badge.status-default { background: #FFFBEB; color: #D97706; border: 1px solid #FEF3C7; }
.decision-brief-val { display: block; font-size: 12.5px; font-weight: 500; line-height: 1.4; color: #0F172A; }
.decision-brief-val.muted { color: #94A3B8; font-weight: 400; }
.decision-question { min-width: 0; min-height: 0; padding: 24px 32px; overflow-y: auto; display: flex; flex-direction: column; }
.decision-kicker { display: inline-flex; align-items: center; width: fit-content; margin-bottom: 10px; padding: 4px 10px; border-radius: 999px !important; background: #F5F3FF; color: #6D28D9; font-size: 12px; font-weight: 600; }
.decision-q-title { margin-bottom: 6px; font-size: 21px; font-weight: 800; line-height: 1.35; color: #0F172A; }
.decision-q-sub { margin-bottom: 14px; font-size: 13px; color: #64748B; }
.decision-options { display: flex; flex-direction: column; gap: 10px; }
.decision-option { width: 100%; display: flex; align-items: flex-start; gap: 12px; padding: 12px 16px; border: 1.5px solid #E2E8F0; border-radius: 12px !important; background: #FFFFFF; text-align: left; cursor: pointer; color: inherit; font: inherit; transition: all 0.16s ease; }
.decision-option:hover { border-color: #8B5CF6; background: #FCFBFF; }
.decision-option.selected { border-color: #7C3AED; background: #F5F3FF; box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.11) !important; }
.decision-option-key { width: 26px; height: 26px; flex-shrink: 0; margin-top: 1px; border-radius: 8px !important; background: #F1F5F9; color: #334155; display: flex; align-items: center; justify-content: center; font-size: 12.5px; font-weight: 800; }
.decision-option.selected .decision-option-key { background: #7C3AED; color: #FFFFFF; }
.decision-option-content { flex: 1; min-width: 0; display: block; }
.decision-option-main { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 14.5px; font-weight: 700; line-height: 1.5; color: #0F172A; }
.decision-option-sub { display: block; margin-top: 2px; font-size: 12.5px; line-height: 1.5; color: #64748B; }
.decision-tag { padding: 1px 7px; border-radius: 999px !important; font-size: 11px; line-height: 1.5; font-weight: 700; }
.decision-tag.warn { background: #FEF3C7; color: #B45309; }
.decision-tag.rec { background: #EDE9FE; color: #6D28D9; }
.decision-followup { margin-top: 14px; padding: 16px; border: 1.5px solid #DDD6FE; border-radius: 12px !important; background: #FAF8FF; }
.decision-followup.risk { border-color: #FCD34D; background: #FFFDF5; }
.decision-callout { display: flex; align-items: flex-start; gap: 9px; margin-bottom: 12px; padding: 10px 12px; border-radius: 8px !important; background: #FEF3C7; color: #92400E; font-size: 12.5px; line-height: 1.5; font-weight: 500; }
.decision-followup-title { margin-bottom: 10px; font-size: 13.5px; font-weight: 700; color: #0F172A; }
.decision-sub-list { display: flex; flex-direction: column; gap: 8px; }
.decision-sub-opt { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 13px; border: 1.5px solid #E2E8F0; border-radius: 9px !important; background: #FFFFFF; text-align: left; cursor: pointer; font-size: 13px; color: inherit; }
.decision-sub-opt:hover { border-color: #8B5CF6; }
.decision-sub-opt.selected { border-color: #7C3AED; background: #F5F3FF; color: #6D28D9; font-weight: 600; }
.decision-sub-desc { display: block; margin-top: 2px; font-size: 11.5px; font-weight: 400; color: #64748B; }
.decision-chip-group { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.decision-chip-divider { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #FCD34D; }
.decision-chip { display: inline-flex; align-items: center; gap: 5px; padding: 6px 12px; border: 1.5px solid #E2E8F0; border-radius: 999px !important; background: #FFFFFF; color: #334155; font-size: 12.5px; font-weight: 500; cursor: pointer; }
.decision-chip:hover { border-color: #8B5CF6; }
.decision-chip.selected { border-color: #7C3AED; background: #7C3AED; color: #FFFFFF; font-weight: 600; }
.decision-switch-row { margin-top: 12px; padding-top: 10px; border-top: 1px dashed #DDD6FE; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12.5px; color: #334155; }
.decision-toggle-pill { display: inline-flex; gap: 2px; padding: 2px; border-radius: 999px !important; background: #E2E8F0; }
.decision-toggle-pill button { border: none; background: transparent; padding: 4px 10px; border-radius: 999px !important; font-size: 11.5px; font-weight: 600; color: #334155; cursor: pointer; }
.decision-toggle-pill button.active { background: #7C3AED; color: #FFFFFF; }
.decision-inline-input { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 8px; font-size: 12.5px; color: #334155; }
.decision-num-input { width: 110px; padding: 7px 10px; border: 1.5px solid #8B5CF6; border-radius: 8px !important; background: #FFFFFF; color: #0F172A; font-size: 14px; font-weight: 700; outline: none; }
.decision-num-input:focus { box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.16) !important; }
.decision-style-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.decision-style-unknown { margin-top: 10px; }
.decision-swatch-bar { display: flex; gap: 4px; margin-top: 8px; }
.decision-swatch { width: 18px; height: 18px; border-radius: 5px !important; border: 1px solid rgba(15, 23, 42, 0.12); }
.decision-quick-redlines { margin-top: 16px; padding: 12px 14px; border: 1px solid #E2E8F0; border-radius: 10px !important; background: #F1F5F9; }
.decision-quick-label { margin-bottom: 6px; font-size: 12px; font-weight: 600; color: #334155; }
.decision-footer { flex-shrink: 0; padding: 14px 24px; border-top: 1px solid #E2E8F0; background: #FFFFFF; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.decision-footer-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
.decision-footer-right { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.decision-btn-ghost { padding: 9px 16px; border: 1px solid #E2E8F0; border-radius: 10px !important; background: #FFFFFF; color: #334155; font-size: 13px; font-weight: 600; cursor: pointer; }
.decision-btn-ghost:disabled { opacity: 0.4; cursor: not-allowed; }
.decision-hint { font-size: 12px; color: #94A3B8; }
.decision-save-error { font-size: 12px; color: #B91C1C; }
.decision-btn-skip { padding: 9px 16px; border: 1px solid #EDE9FE; border-radius: 999px !important; background: #F5F3FF; color: #6D28D9; font-size: 13px; font-weight: 600; cursor: pointer; }
.decision-btn-skip:disabled { opacity: 0.6; cursor: not-allowed; }
.decision-btn-primary { padding: 9px 22px; border: none; border-radius: 999px !important; background: linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%); color: #FFFFFF; font-size: 13.5px; font-weight: 700; cursor: pointer; box-shadow: 0 4px 14px rgba(109, 40, 217, 0.28) !important; }
.decision-btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
@media (max-width: 860px) {
  .decision-body { grid-template-columns: 1fr; overflow-y: auto; }
  .decision-brief { border-right: none; border-bottom: 1px solid #E2E8F0; overflow: visible; }
  .decision-question { overflow: visible; }
}
@media (max-width: 720px) {
  .decision-header { padding: 12px 16px; }
  .decision-footer { padding: 12px 16px; flex-wrap: wrap; }
  .decision-style-grid { grid-template-columns: 1fr; }
  .decision-hint { display: none; }
  .decision-question { padding: 16px 18px; }
}
</style>
