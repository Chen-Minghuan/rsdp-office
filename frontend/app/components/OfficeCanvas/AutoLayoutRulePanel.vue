<script setup lang="ts">
import type { LayoutPreview, LayoutProposal } from '~/types/layoutPlanning'
import type { AutoLayoutSpaceRule, RuleIconKey, RuleOrientation, RuleUnitOption, RuleWallMode } from '~/utils/autoLayoutRules'
import { AUTO_LAYOUT_SPACE_RULES, RULE_ORIENTATION_OPTIONS, autoLayoutRuleByKey, autoLayoutRuleForZoneType, ruleArrangementMapping, ruleDefaultLayoutForUnit, ruleLayoutOptionsForUnit, ruleUnitHasLinkedLayout, ruleWallOptionsForOrientation } from '~/utils/autoLayoutRules'
import { RULE_LAYOUT_TIERS, planRuleLayoutTiers, ruleComboOption, type RulePlanInput, type RuleTierId, type RuleTierPlan } from '~/utils/autoLayoutRulePlan'
import { officeLayoutSpacingVariants } from '~/utils/officeAutoLayout'
import { AREA_PER_SEAT_HINT_M2, zoneNetAreaMm2 } from '~/utils/layoutWarnings'

const props = defineProps<{ currentPreview?: LayoutPreview | null; readOnly?: boolean; closable?: boolean }>()
const emit = defineEmits<{ preview: [value: LayoutPreview | null]; close: [] }>()

const store = useOfficeStore()
const guard = useRecognitionGuard()
const notifications = useNotify()
const notificationScope = 'rule-layout'
function report(message: string, type: 'success' | 'error' | 'warning') {
  notifications.notify({ message, type, scopeId: notificationScope })
}

const isReadOnly = computed(() => !!props.readOnly || !store.canEditCurrentFloor)
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const currentFurniture = computed(() => zone.value ? store.furnitureForZone(zone.value.id) : [])
const recommendedSeats = computed(() => zone.value ? Math.max(0, Math.floor(zoneNetAreaMm2(zone.value) / 1_000_000 / AREA_PER_SEAT_HINT_M2)) : 0)

/* ---------------- 空间类型 ---------------- */
const detectedRule = computed(() => autoLayoutRuleForZoneType(zone.value?.zoneType))
const overrideSpaceKey = ref<string | null>(null)
const activeRule = computed<AutoLayoutSpaceRule | null>(() => autoLayoutRuleByKey(overrideSpaceKey.value) || detectedRule.value)
const units = computed(() => activeRule.value?.units || [])

/* ---------------- 面板选择状态 ---------------- */
const selectedUnitId = ref<string | null>(null)
const selectedSpecIndex = ref(0)
const selectedArrangement = ref('')
const selectedLayout = ref('')
const selectedOrientation = ref<RuleOrientation>('auto')
const selectedWallMode = ref<RuleWallMode>('both')
const selectedCombo = ref('')
const capacityMode = ref<'MAX' | 'CUSTOM'>('MAX')
const capacityValue = ref<number | string>('')
const selectedTier = ref<RuleTierId>('standard')
const previewActive = ref(true)
const applying = ref(false)
const compareOpen = ref(false)
const warningOpen = ref(false)
const actionMessage = ref('')

const selectedUnit = computed<RuleUnitOption | null>(() =>
  units.value.find(unit => unit.id === selectedUnitId.value) || units.value.find(unit => unit.enabled) || units.value[0] || null)
const specs = computed(() => selectedUnit.value?.specs || [])
const selectedSpec = computed(() => specs.value[selectedSpecIndex.value] || specs.value[0] || null)
const linkedLayout = computed(() => ruleUnitHasLinkedLayout(selectedUnit.value))
const layoutOptions = computed(() => activeRule.value ? ruleLayoutOptionsForUnit(activeRule.value, selectedUnit.value) : [])
const wallModeOptions = computed(() => ruleWallOptionsForOrientation(selectedOrientation.value, activeRule.value?.key))

function preferredArrangement(rule: AutoLayoutSpaceRule, unit: RuleUnitOption | null): string {
  if (unit?.id === 'y-desk' && ruleArrangementMapping(unit, 'Y字')) return 'Y字'
  return rule.arrangementOrder.find(label => ruleArrangementMapping(unit, label)) || rule.arrangementOrder[0] || ''
}

function resetSelections() {
  const rule = activeRule.value
  const firstUnit = rule?.units.find(unit => unit.enabled) || rule?.units[0] || null
  selectedUnitId.value = firstUnit?.id ?? null
  selectedSpecIndex.value = 0
  const firstArrangement = rule ? preferredArrangement(rule, firstUnit) : ''
  selectedArrangement.value = firstArrangement
  selectedLayout.value = rule && firstUnit ? ruleDefaultLayoutForUnit(rule, firstUnit, firstArrangement) : ''
  selectedOrientation.value = 'auto'
  selectedWallMode.value = 'both'
  selectedCombo.value = rule?.defaultComboLabel || rule?.combos.find(combo => combo.enabled)?.label || ''
  capacityMode.value = 'MAX'
  capacityValue.value = ''
  selectedTier.value = 'standard'
  previewActive.value = true
  actionMessage.value = ''
  warningOpen.value = false
}

watch(() => zone.value?.id, () => { overrideSpaceKey.value = null })
watch([() => zone.value?.id, () => activeRule.value?.key], resetSelections, { immediate: true })
watch(() => zone.value?.zoneType, () => { overrideSpaceKey.value = null })

/* ---------------- 交互 ---------------- */
function touchSelection() {
  previewActive.value = true
  actionMessage.value = ''
}

function selectUnit(unit: RuleUnitOption) {
  if (!unit.enabled || isReadOnly.value) return
  selectedUnitId.value = unit.id
  selectedSpecIndex.value = 0
  const rule = activeRule.value
  if (!rule) return
  if (!ruleArrangementMapping(unit, selectedArrangement.value)) {
    selectedArrangement.value = preferredArrangement(rule, unit)
  }
  selectedLayout.value = ruleDefaultLayoutForUnit(rule, unit, selectedArrangement.value)
  touchSelection()
}

function onSpecChange(value: string) {
  selectedSpecIndex.value = Math.max(0, Number(value) || 0)
  touchSelection()
}

function onArrangementChange(value: string) {
  if (isReadOnly.value) return
  selectedArrangement.value = value
  const rule = activeRule.value
  if (rule && selectedUnit.value) selectedLayout.value = ruleDefaultLayoutForUnit(rule, selectedUnit.value, value)
  touchSelection()
}

function onLayoutChange(value: string) {
  if (isReadOnly.value) return
  selectedLayout.value = value
  const rule = activeRule.value, unit = selectedUnit.value
  if (!rule || !unit || !linkedLayout.value) { touchSelection(); return }
  const matched = rule.arrangementOrder.find(label => unit.arrangements[label]?.layout === value)
  if (matched) selectedArrangement.value = matched
  touchSelection()
}

function onOrientationChange(value: string) {
  if (isReadOnly.value) return
  selectedOrientation.value = value as RuleOrientation
  touchSelection()
}

function onWallModeChange(value: string) {
  if (isReadOnly.value) return
  selectedWallMode.value = value as RuleWallMode
  touchSelection()
}

function onComboChange(value: string) {
  if (isReadOnly.value) return
  selectedCombo.value = value
  touchSelection()
}

function onCapacityModeChange(value: string) {
  if (isReadOnly.value) return
  capacityMode.value = value === 'CUSTOM' ? 'CUSTOM' : 'MAX'
  if (capacityMode.value === 'CUSTOM' && !(Number(capacityValue.value) >= 1)) {
    capacityValue.value = Math.max(1, recommendedSeats.value || 10)
  }
  touchSelection()
}

function onCapacityValueInput(value: string) {
  capacityValue.value = value === '' ? '' : Number(value)
  touchSelection()
}

function onSpaceChange(value: string) {
  if (isReadOnly.value) return
  overrideSpaceKey.value = value || null
  touchSelection()
}

function unitShortDims(unit: RuleUnitOption) {
  const spec = unit.id === selectedUnitId.value ? selectedSpec.value : unit.specs[0]
  return spec ? `${spec.widthMm}×${spec.depthMm}` : `${unit.widthMm}×${unit.depthMm}`
}

/* ---------------- 规划结果 ---------------- */
const planInput = computed<RulePlanInput | null>(() => {
  const unit = selectedUnit.value, spec = selectedSpec.value
  if (!activeRule.value || !unit || !spec) return null
  return {
    unit,
    spec,
    arrangementLabel: selectedArrangement.value,
    layoutLabel: selectedLayout.value,
    orientation: selectedOrientation.value,
    wallMode: selectedWallMode.value,
    comboLabel: selectedCombo.value,
    capacityMode: capacityMode.value,
    capacityValue: capacityMode.value === 'CUSTOM' ? Number(capacityValue.value) : 0,
  }
})

const selectionKey = computed(() => JSON.stringify([
  activeRule.value?.key, selectedUnitId.value, selectedSpecIndex.value, selectedArrangement.value,
  selectedLayout.value, selectedOrientation.value, selectedWallMode.value,
  selectedCombo.value, capacityMode.value, capacityValue.value,
]))
watch(selectionKey, () => { previewActive.value = true })

const planResult = computed(() => {
  const rule = activeRule.value, currentZone = zone.value, input = planInput.value
  if (!rule || !currentZone || !input) return null
  return planRuleLayoutTiers(currentZone, currentFurniture.value, rule, input)
})

const tiers = computed<RuleTierPlan[]>(() => planResult.value?.tiers || RULE_LAYOUT_TIERS.map(meta => ({
  tier: meta.id, label: meta.label, desc: meta.desc, proposal: null, problem: '当前空间暂无匹配的排版规则', available: false,
})))

watch(tiers, list => {
  if (list.some(tier => tier.tier === selectedTier.value && tier.available)) return
  const fallback = list.find(tier => tier.tier === 'standard' && tier.available) || list.find(tier => tier.available)
  if (fallback && fallback.tier !== selectedTier.value) selectedTier.value = fallback.tier
}, { immediate: true })

const activeTier = computed(() => tiers.value.find(tier => tier.tier === selectedTier.value) || null)
const activeProposal = computed<LayoutProposal | null>(() => activeTier.value?.available ? activeTier.value.proposal : null)
const livePreviewing = computed(() => previewActive.value && !isReadOnly.value)

const previewPayload = computed<LayoutPreview | null>(() => {
  const currentZone = zone.value, proposal = activeProposal.value
  if (!currentZone || !proposal || !livePreviewing.value) return null
  return {
    zoneId: currentZone.id,
    furniture: proposal.furniture,
    replaceIds: proposal.replaceIds,
    seatClearanceMm: planResult.value?.preferences.seatClearanceMm ?? 400,
  }
})
watch(previewPayload, value => emit('preview', value), { immediate: true, deep: true })
onUnmounted(() => {
  notifications.dismissScope(notificationScope)
  emit('preview', null)
})

/* ---------------- 展示辅助 ---------------- */
function tierCapacity(tier: RuleTierPlan) {
  const rule = activeRule.value, proposal = tier.proposal
  if (!rule || !proposal || !tier.available) return { main: '—', sub: '', short: false }
  if (rule.dualCapacity) return { main: `办公 ${proposal.officeSeats ?? 0} · 接待 ${proposal.guestSeats ?? 0}`, sub: '', short: false }
  if (capacityMode.value === 'MAX') return { main: `${proposal.seats}`, sub: '', short: false }
  const target = Math.max(1, Number(capacityValue.value) || 1)
  if (proposal.shortfall > 0) return { main: `${proposal.seats}`, sub: `差 ${proposal.shortfall}`, short: true }
  return { main: `${proposal.seats}`, sub: `目标 ${target}`, short: false }
}

const spacingByTier = computed(() => {
  const base = planResult.value?.spacing
  if (!base) return {} as Record<string, { wallMm: number; aisleMm: number; gapMm: number }>
  return Object.fromEntries(officeLayoutSpacingVariants(base).map(variant => [variant.tier, variant.spacing])) as Record<string, { wallMm: number; aisleMm: number; gapMm: number }>
})

const activeTierMessage = computed(() => {
  if (planResult.value?.problem) return planResult.value.problem
  if (!activeTier.value) return ''
  if (!activeTier.value.available) return activeTier.value.problem || '当前档位暂无可用方案'
  return ''
})

const warnings = computed(() => activeProposal.value?.warnings?.slice(0, 3) || [])
const statusError = computed(() => activeTierMessage.value || actionMessage.value)

function selectTier(tier: RuleTierPlan) {
  if (!tier.available || isReadOnly.value) return
  selectedTier.value = tier.tier
  previewActive.value = true
  actionMessage.value = ''
}

/* ---------------- 应用 ---------------- */
function withPreviewPositions(base: LayoutProposal): LayoutProposal | null {
  const live = props.currentPreview
  if (!live || live.zoneId !== zone.value?.id || live.furniture.length !== base.furniture.length) return null
  const positions = new Map(live.furniture.map(item => [item.id, item] as const))
  if (!base.furniture.every(item => positions.has(item.id))) return null
  return { ...base, furniture: base.furniture.map(item => positions.get(item.id)!) }
}

async function apply() {
  if (isReadOnly.value || applying.value) return
  const currentZone = zone.value, proposal = activeProposal.value, plan = planResult.value
  if (!currentZone || !proposal || !plan || !previewActive.value) return
  const zoneId = currentZone.id
  applying.value = true
  actionMessage.value = ''
  try {
    if (!await guard.gateFurnitureEdit(zoneId) || zone.value?.id !== zoneId || activeProposal.value !== proposal) return
    const snapshot = withPreviewPositions(proposal) || proposal
    if (!store.applyLayoutProposal(zoneId, snapshot, JSON.parse(JSON.stringify(plan.preferences)))) {
      actionMessage.value = '预览已过期或存在冲突，请重选方案'
      report(actionMessage.value, 'error')
      return
    }
    previewActive.value = false
    report(`已应用${activeTier.value?.label || ''}方案，共 ${snapshot.furniture.length} 件家具`, 'success')
  } finally {
    applying.value = false
  }
}

/* ---------------- 单元体线稿图标（不含桌类自带示意椅） ---------------- */
const ICONS: Record<RuleIconKey, string> = {
  straight: '<rect x="18" y="24" width="84" height="30" rx="2" fill="currentColor" fill-opacity=".09"/>',
  'l-desk': '<path d="M18 16h68v19H38v27H18V16Z" fill="currentColor" fill-opacity=".09"/>',
  'y-desk': '<g fill="currentColor" fill-opacity=".09"><rect x="48" y="10" width="24" height="26" rx="2"/><rect x="48" y="10" width="24" height="26" rx="2" transform="rotate(120 60 42)"/><rect x="48" y="10" width="24" height="26" rx="2" transform="rotate(240 60 42)"/></g><circle cx="60" cy="42" r="4"/>',
  'mgr-straight': '<rect x="16" y="20" width="88" height="30" rx="2" fill="currentColor" fill-opacity=".09"/><rect x="76" y="54" width="28" height="14" rx="2"/>',
  'mgr-l': '<path d="M14 16h62v18H36v30H14V16Z" fill="currentColor" fill-opacity=".09"/><path d="M82 34h24v30H82V34Z"/>',
  'mgr-side': '<rect x="18" y="20" width="84" height="28" rx="2" fill="currentColor" fill-opacity=".09"/><rect x="84" y="52" width="24" height="16" rx="2"/>',
  'meeting-full': '<rect x="18" y="24" width="84" height="30" rx="2" fill="currentColor" fill-opacity=".09"/>',
  'meeting-module': '<g fill="currentColor" fill-opacity=".09"><rect x="12" y="24" width="28" height="30" rx="2"/><rect x="46" y="24" width="28" height="30" rx="2"/><rect x="80" y="24" width="28" height="30" rx="2"/></g>',
  'train-single': '<rect x="34" y="24" width="52" height="30" rx="2" fill="currentColor" fill-opacity=".09"/>',
  'train-double': '<rect x="18" y="24" width="84" height="30" rx="2" fill="currentColor" fill-opacity=".09"/>',
  'train-trapezoid': '<path d="M32 22h56l18 34H14L32 22Z" fill="currentColor" fill-opacity=".09"/>',
  'sofa-single': '<rect x="44" y="16" width="32" height="12" rx="3" fill="currentColor" fill-opacity=".09"/><rect x="44" y="26" width="32" height="30" rx="4" fill="currentColor" fill-opacity=".09"/><rect x="34" y="22" width="10" height="34" rx="4"/><rect x="76" y="22" width="10" height="34" rx="4"/>',
  'sofa-double': '<rect x="30" y="16" width="60" height="12" rx="3" fill="currentColor" fill-opacity=".09"/><rect x="30" y="26" width="60" height="30" rx="4" fill="currentColor" fill-opacity=".09"/><rect x="20" y="22" width="10" height="34" rx="4"/><rect x="90" y="22" width="10" height="34" rx="4"/><line x1="60" y1="28" x2="60" y2="54"/>',
  'sofa-triple': '<rect x="20" y="16" width="80" height="12" rx="3" fill="currentColor" fill-opacity=".09"/><rect x="20" y="26" width="80" height="30" rx="4" fill="currentColor" fill-opacity=".09"/><rect x="10" y="22" width="10" height="34" rx="4"/><rect x="100" y="22" width="10" height="34" rx="4"/><line x1="46.7" y1="28" x2="46.7" y2="54"/><line x1="73.3" y1="28" x2="73.3" y2="54"/>',
  'sofa-module': '<rect x="22" y="18" width="36" height="38" rx="4" fill="currentColor" fill-opacity=".09"/><rect x="62" y="18" width="36" height="38" rx="4" fill="currentColor" fill-opacity=".09"/><line x1="22" y1="30" x2="58" y2="30"/><line x1="62" y1="30" x2="98" y2="30"/>',
  round: '<circle cx="60" cy="39" r="24" fill="currentColor" fill-opacity=".09"/>',
  square: '<rect x="36" y="15" width="48" height="48" rx="2" fill="currentColor" fill-opacity=".09"/>',
  long: '<rect x="16" y="25" width="88" height="28" rx="2" fill="currentColor" fill-opacity=".09"/>',
  high: '<rect x="24" y="25" width="72" height="28" rx="2" fill="currentColor" fill-opacity=".09"/>',
}
</script>

<template>
  <section class="rule-panel" data-testid="auto-layout-rule-panel">
    <!-- 顶部栏：返回 + 标题 + 空间类型 -->
    <div class="rule-head">
      <button
        v-if="closable"
        type="button"
        class="rule-back-btn"
        data-testid="close-rule-layout-drawer"
        aria-label="返回自动布局"
        @click="emit('close')"
      >← 返回</button>
      <strong class="rule-title">规则排版</strong>
      <label class="rule-select-pill ghost">
        <select
          data-testid="rule-space-select"
          aria-label="空间类型"
          :value="activeRule?.key || ''"
          :disabled="isReadOnly || !zone"
          @change="onSpaceChange(($event.target as HTMLSelectElement).value)"
        >
          <option v-if="!activeRule" value="" disabled>未匹配</option>
          <option v-for="rule in AUTO_LAYOUT_SPACE_RULES" :key="rule.key" :value="rule.key">{{ rule.label }}</option>
        </select>
      </label>
    </div>

    <div class="rule-scroll">
      <div v-if="!zone" class="rule-empty">请先进入要排布的房间</div>
      <div v-else-if="!activeRule" class="rule-empty">当前空间暂无对应规则，请在上方切换空间类型</div>

      <template v-else>
        <!-- 01 单元体 + 规格 -->
        <div class="rule-section-head">
          <span class="rule-section-title">01 单元体</span>
          <label class="rule-select-pill">
            <select
              data-testid="rule-spec-select"
              :aria-label="`${selectedUnit?.name || '单元体'}默认规格`"
              :value="selectedSpecIndex"
              :disabled="isReadOnly || !selectedUnit?.enabled || specs.length <= 1"
              @change="onSpecChange(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="(spec, index) in specs" :key="spec.moduleId + spec.label" :value="index">{{ spec.label }}</option>
            </select>
          </label>
        </div>

        <div class="rule-unit-grid" role="radiogroup" aria-label="单元体">
          <button
            v-for="unit in units"
            :key="unit.id"
            type="button"
            class="rule-unit-card"
            :class="{ selected: unit.id === selectedUnitId, disabled: !unit.enabled }"
            :data-testid="'rule-unit-' + unit.id"
            role="radio"
            :aria-checked="unit.id === selectedUnitId"
            :aria-label="`${unit.name} ${unitShortDims(unit)}${unit.enabled ? '' : ' 暂未接入'}`"
            :title="unit.enabled ? `${unit.name} ${unitShortDims(unit)} mm` : unit.disabledReason"
            :disabled="!unit.enabled || isReadOnly"
            @click="selectUnit(unit)"
          >
            <svg class="rule-unit-svg" viewBox="0 0 120 78" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="ICONS[unit.icon] || ICONS.straight"></svg>
            <span class="rule-unit-name">{{ unit.name }}</span>
            <span class="rule-unit-dims">{{ unitShortDims(unit) }}</span>
          </button>
        </div>

        <!-- 02–05 参数网格：靠墙时方向与靠墙位置同行 -->
        <div class="rule-fields">
          <label class="rule-field-chip">
            <span class="rule-chip-label">排版</span>
            <select
              id="rule-arrangement-select"
              data-testid="rule-arrangement-select"
              aria-label="排版方式"
              :value="selectedArrangement"
              :disabled="isReadOnly || !selectedUnit?.enabled"
              @change="onArrangementChange(($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="label in activeRule.arrangementOrder"
                :key="label"
                :value="label"
                :disabled="!selectedUnit?.arrangements?.[label]"
              >{{ label }}{{ selectedUnit?.arrangements?.[label] ? '' : '（不适用）' }}</option>
            </select>
          </label>

          <label class="rule-field-chip">
            <span class="rule-chip-label">布局</span>
            <select
              id="rule-layout-select"
              data-testid="rule-layout-select"
              aria-label="布局方式"
              :value="selectedLayout"
              :disabled="isReadOnly || !selectedUnit?.enabled"
              @change="onLayoutChange(($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="layout in layoutOptions"
                :key="layout.label"
                :value="layout.label"
                :disabled="!layout.enabled"
              >{{ layout.label }}</option>
            </select>
          </label>

          <label class="rule-field-chip" :class="{ 'rule-field-span': selectedLayout !== '靠墙' }">
            <span class="rule-chip-label">方向</span>
            <select
              id="rule-orientation-select"
              data-testid="rule-orientation-select"
              aria-label="排布方向"
              :value="selectedOrientation"
              :disabled="isReadOnly || !selectedUnit?.enabled"
              @change="onOrientationChange(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="option in RULE_ORIENTATION_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>

          <label v-if="selectedLayout === '靠墙'" class="rule-field-chip">
            <span class="rule-chip-label">靠墙位置</span>
            <select
              id="rule-wall-mode-select"
              data-testid="rule-wall-mode-select"
              aria-label="靠墙位置"
              :value="selectedWallMode"
              :disabled="isReadOnly || !selectedUnit?.enabled"
              @change="onWallModeChange(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="option in wallModeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>

          <label class="rule-field-chip rule-field-span">
            <span class="rule-chip-label">组合</span>
            <select
              id="rule-combo-select"
              data-testid="rule-combo-select"
              aria-label="家具组合"
              :value="selectedCombo"
              :disabled="isReadOnly"
              @change="onComboChange(($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="combo in activeRule.combos"
                :key="combo.label"
                :value="combo.label"
                :disabled="!combo.enabled"
              >{{ combo.label }}</option>
            </select>
          </label>

          <div class="rule-field-chip rule-field-span">
            <span class="rule-chip-label">人数</span>
            <select
              id="rule-capacity-select"
              data-testid="rule-capacity-select"
              aria-label="人数要求"
              :value="capacityMode"
              :disabled="isReadOnly"
              @change="onCapacityModeChange(($event.target as HTMLSelectElement).value)"
            >
              <option value="MAX">MAX（最大容量）</option>
              <option value="CUSTOM">指定人数</option>
            </select>
            <input
              v-if="capacityMode === 'CUSTOM'"
              class="rule-capacity-input"
              data-testid="rule-capacity-input"
              type="number"
              min="1"
              max="500"
              :value="capacityValue"
              :disabled="isReadOnly"
              aria-label="填写人数"
              @input="onCapacityValueInput(($event.target as HTMLInputElement).value)"
            />
          </div>
        </div>

        <!-- 三档方案 -->
        <div class="rule-section-head">
          <span class="rule-section-title">排版档位</span>
          <div class="rule-section-actions">
            <button
              v-if="warnings.length"
              type="button"
              class="rule-text-btn"
              :class="{ active: warningOpen }"
              data-testid="rule-warnings-toggle"
              :aria-expanded="warningOpen"
              @click="warningOpen = !warningOpen; if (warningOpen) compareOpen = false"
            >提示 ({{ warnings.length }})</button>
            <button
              type="button"
              class="rule-text-btn"
              :class="{ active: compareOpen }"
              data-testid="rule-compare-toggle"
              :aria-expanded="compareOpen"
              @click="compareOpen = !compareOpen; if (compareOpen) warningOpen = false"
            >间距对比</button>
          </div>
        </div>

        <div v-if="compareOpen" class="rule-info-box" data-testid="rule-compare-panel">
          <div v-for="tier in tiers" :key="tier.tier" class="rule-compare-row">
            <strong>{{ tier.label }}</strong>
            <span v-if="spacingByTier[tier.tier]" class="rule-compare-metrics">
              <span>排间 {{ spacingByTier[tier.tier].aisleMm }}</span>
              <span>同排 {{ spacingByTier[tier.tier].gapMm }}</span>
              <span>离墙 {{ spacingByTier[tier.tier].wallMm }}</span>
            </span>
          </div>
        </div>
        <ul v-else-if="warningOpen && warnings.length" class="rule-info-box rule-warning-list" data-testid="rule-plan-warnings">
          <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
        </ul>

        <div class="rule-tier-list" role="group" aria-label="排版档位">
          <button
            v-for="tier in tiers"
            :key="tier.tier"
            type="button"
            class="rule-tier-card rule-result-row item"
            :class="{ active: livePreviewing && selectedTier === tier.tier, unavailable: !tier.available }"
            :data-testid="'rule-result-' + tier.tier"
            :title="tier.problem || `${tier.label}：${tier.desc}`"
            :disabled="!tier.available || isReadOnly"
            @click="selectTier(tier)"
          >
            <span class="rule-tier-radio" aria-hidden="true"></span>
            <span class="rule-tier-info">
              <strong>{{ tier.label }}</strong>
              <small>{{ tier.desc }}</small>
            </span>
            <span class="rule-tier-right">
              <span class="rule-capacity-cell" :class="{ short: tierCapacity(tier).short }">
                {{ tierCapacity(tier).main }}<small v-if="tierCapacity(tier).sub">{{ tierCapacity(tier).sub }}</small>
              </span>
              <span class="rule-tier-badge" :data-testid="'rule-preview-' + tier.tier">{{ livePreviewing && selectedTier === tier.tier ? '预览中' : tier.available ? '查看' : '不可用' }}</span>
            </span>
          </button>
        </div>
      </template>
    </div>

    <!-- 底部操作栏 -->
    <div v-if="activeRule && zone" class="rule-foot">
      <p v-if="isReadOnly" class="rule-status warn" role="status">当前空间为只读或已锁定，暂不能应用。</p>
      <p v-else-if="statusError" class="rule-status error" role="alert" data-testid="rule-plan-status">{{ statusError }}</p>
      <button
        v-if="!isReadOnly"
        type="button"
        class="rule-apply-btn"
        data-testid="rule-layout-apply"
        :disabled="applying || !previewActive || !activeProposal || !!planResult?.problem"
        @click="apply"
      >{{ applying ? '正在应用…' : currentPreview?.manuallyAdjusted && previewActive ? '应用当前预览（含调整）' : '应用当前方案' }}</button>
    </div>
  </section>
</template>

<style scoped>
.rule-panel {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: #fff;
}

.rule-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid #eceef2;
  background: #faf9fc;
}

.rule-back-btn {
  flex: none;
  height: 26px;
  padding: 0 8px;
  border: 1px solid #dcdfe5;
  background: #fff;
  color: #4b5563;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.rule-back-btn:hover { border-color: #7c3aed; color: #6d28d9; background: #f5f3ff; }

.rule-title {
  font-size: 12.5px;
  font-weight: 700;
  color: #1f2329;
  white-space: nowrap;
}

.rule-head .rule-select-pill { margin-left: auto; }

.rule-select-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.rule-select-pill select {
  appearance: none;
  height: 26px;
  border: 1px solid #dcdfe5;
  background: #fff;
  color: #374151;
  font-size: 11px;
  padding: 0 22px 0 8px;
  max-width: 170px;
  cursor: pointer;
  outline: none;
  text-overflow: ellipsis;
}

.rule-select-pill.ghost select {
  border-color: #ddd6fe;
  background: #f5f3ff;
  color: #6d28d9;
  font-weight: 600;
}

.rule-select-pill select:hover:not(:disabled) { border-color: #7c3aed; }
.rule-select-pill select:disabled { opacity: .6; cursor: default; }

.rule-select-pill::after {
  content: "";
  position: absolute;
  right: 8px;
  top: 50%;
  width: 5px;
  height: 5px;
  border-right: 1.4px solid #6b7280;
  border-bottom: 1.4px solid #6b7280;
  transform: translateY(-70%) rotate(45deg);
  pointer-events: none;
}

.rule-select-pill.ghost::after { border-color: #7c3aed; }

.rule-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rule-empty {
  padding: 28px 8px;
  text-align: center;
  font-size: 11.5px;
  color: #8a9099;
}

.rule-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.rule-section-title {
  font-size: 11.5px;
  font-weight: 700;
  color: #1f2329;
}

.rule-section-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.rule-text-btn {
  border: 1px solid #e5e7eb;
  background: #fff;
  color: #6b7280;
  font-size: 10.5px;
  padding: 2px 7px;
  cursor: pointer;
}

.rule-text-btn:hover,
.rule-text-btn.active {
  border-color: #c4b5fd;
  background: #f5f3ff;
  color: #6d28d9;
}

.rule-unit-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  gap: 6px;
}

.rule-unit-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 4px 6px;
  border: 1px solid #e4e6ea;
  background: #f8f9fb;
  color: #4b5563;
  cursor: pointer;
  transition: border-color .12s, background .12s, color .12s;
}

.rule-unit-card:hover:not(:disabled) { border-color: #c4b5fd; background: #faf8ff; }

.rule-unit-card.selected {
  border-color: #7c3aed;
  background: #f5f3ff;
  color: #6d28d9;
}

.rule-unit-card:disabled { opacity: .55; cursor: not-allowed; }

.rule-unit-svg {
  width: 60px;
  height: 36px;
  flex: none;
}

.rule-unit-name {
  margin-top: 3px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.25;
}

.rule-unit-dims {
  margin-top: 1px;
  font-size: 9.5px;
  color: #8b919b;
  font-variant-numeric: tabular-nums;
}

.rule-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.rule-field-span { grid-column: span 2; }

.rule-field-chip {
  position: relative;
  display: flex;
  align-items: center;
  height: 32px;
  border: 1px solid #dcdfe5;
  background: #fff;
  padding: 0 22px 0 8px;
  gap: 6px;
  min-width: 0;
}

.rule-field-chip:focus-within { border-color: #7c3aed; }

.rule-chip-label {
  font-size: 10.5px;
  color: #8b919b;
  flex: none;
  white-space: nowrap;
}

.rule-field-chip select {
  appearance: none;
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  color: #1f2329;
  font-size: 11.5px;
  font-weight: 500;
  outline: none;
  cursor: pointer;
  text-overflow: ellipsis;
}

.rule-field-chip select:disabled { opacity: .6; cursor: default; }

.rule-field-chip::after {
  content: "";
  position: absolute;
  right: 8px;
  top: 50%;
  width: 5px;
  height: 5px;
  border-right: 1.3px solid #8b919b;
  border-bottom: 1.3px solid #8b919b;
  transform: translateY(-70%) rotate(45deg);
  pointer-events: none;
}

.rule-capacity-input {
  width: 58px;
  height: 22px;
  flex: none;
  border: 1px solid #d1d5db;
  font-size: 11px;
  text-align: center;
  color: #1f2329;
  outline: none;
  margin-right: -12px;
}

.rule-capacity-input::-webkit-inner-spin-button,
.rule-capacity-input::-webkit-outer-spin-button { appearance: none; margin: 0; }

.rule-info-box {
  border: 1px solid #eceef2;
  background: #f9fafb;
  padding: 7px 9px;
  font-size: 10.5px;
  color: #6b7280;
  line-height: 1.5;
}

.rule-compare-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0;
}

.rule-compare-row strong { color: #1f2329; flex: none; }

.rule-compare-metrics {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0 8px;
}

.rule-compare-metrics span { white-space: nowrap; }

.rule-warning-list {
  margin: 0;
  padding-left: 20px;
}

.rule-tier-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rule-tier-card {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 9px 10px;
  border: 1px solid #e4e6ea;
  background: #f9fafb;
  color: #374151;
  text-align: left;
  cursor: pointer;
  transition: border-color .12s, background .12s;
}

.rule-tier-card:hover:not(:disabled) { border-color: #c4b5fd; background: #faf8ff; }

.rule-tier-card.active {
  border-color: #7c3aed;
  background: #f5f3ff;
  color: #5b21b6;
}

.rule-tier-card.unavailable,
.rule-tier-card:disabled { opacity: .55; cursor: not-allowed; }

.rule-tier-radio {
  width: 12px;
  height: 12px;
  border: 1.5px solid #9ca3af;
  background: #fff;
  position: relative;
  flex: none;
}

.rule-tier-card.active .rule-tier-radio { border-color: #7c3aed; }
.rule-tier-card.active .rule-tier-radio::after {
  content: "";
  position: absolute;
  inset: 2px;
  background: #7c3aed;
}

.rule-tier-info {
  min-width: 0;
  flex: 1;
}

.rule-tier-info strong {
  display: block;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.25;
}

.rule-tier-info small {
  display: block;
  font-size: 10px;
  color: #8b919b;
  margin-top: 1px;
}

.rule-tier-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.rule-capacity-cell {
  font-size: 12.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #1f2329;
  text-align: right;
  white-space: nowrap;
}

.rule-tier-card.active .rule-capacity-cell { color: #6d28d9; }
.rule-capacity-cell.short { color: #c0563c; }
.rule-capacity-cell small { margin-left: 3px; font-weight: 500; font-size: 10px; color: #9ca3af; }

.rule-tier-badge {
  font-size: 10px;
  padding: 2px 6px;
  border: 1px solid #dcdfe5;
  background: #fff;
  color: #6b7280;
  white-space: nowrap;
}

.rule-tier-card.active .rule-tier-badge {
  border-color: #c4b5fd;
  background: #ede9fe;
  color: #6d28d9;
  font-weight: 600;
}

.rule-foot {
  flex: none;
  padding: 10px 12px;
  border-top: 1px solid #eceef2;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rule-status {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.45;
}

.rule-status.error { color: #a65e4c; }
.rule-status.warn { color: #8a6a2c; }

.rule-apply-btn {
  width: 100%;
  height: 34px;
  border: 0;
  background: #7c3aed;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.rule-apply-btn:hover:not(:disabled) { background: #6d28d9; }
.rule-apply-btn:disabled { opacity: .45; cursor: not-allowed; }
</style>
