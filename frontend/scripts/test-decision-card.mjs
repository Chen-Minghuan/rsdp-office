import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

const source = stripTypeScriptTypes(await readFile(new URL('../app/utils/decisionCard.ts', import.meta.url), 'utf8'))
const mod = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const {
  activeQuestionIds, pendingQuestionIds, orderedQuestionIds, defaultDecisionAnswer, initialDecisionState,
  decisionAnswerFromState, composeDecisionSavePayload, budgetQualityConflict, budgetRangeWan,
} = mod

assert.deepEqual(activeQuestionIds(true), ['delivery', 'quality', 'budget', 'layout', 'redlines'])
assert.deepEqual(activeQuestionIds(false), ['delivery', 'quality', 'budget', 'layout', 'style'])

const profile = {
  delivery: { value: { tier: '30_45' }, source: 'ai' },
  quality: { value: { mode: 'SPLIT', highZones: ['reception'], upgradeToS: false }, source: 'confirmed' },
}
assert.deepEqual(pendingQuestionIds(profile, true), ['budget', 'layout', 'redlines'], '已有答案的题跳过，第 5 题按参考图选合规')
assert.deepEqual(pendingQuestionIds(profile, false), ['budget', 'layout', 'style'], '无参考图时第 5 题问风格')
assert.deepEqual(pendingQuestionIds({}, true), ['delivery', 'quality', 'budget', 'layout', 'redlines'])
assert.deepEqual(orderedQuestionIds(profile, true), ['budget', 'layout', 'redlines', 'delivery', 'quality'], '无答案题在前，有答案题在后且保持原顺序')
assert.deepEqual(orderedQuestionIds({}, true), ['delivery', 'quality', 'budget', 'layout', 'redlines'])
assert.deepEqual(orderedQuestionIds({
  delivery: { value: { tier: '30_45' }, source: 'ai' },
  quality: { value: { mode: 'ALL_B' }, source: 'ai' },
  budget: { value: { tier: '500_900' }, source: 'ai' },
  layout: { value: { pattern: 'COMFORT_140' }, source: 'ai' },
  redlines: { value: { noneExplicit: true }, source: 'ai' },
}, true), ['delivery', 'quality', 'budget', 'layout', 'redlines'], '全部有答案时 5 题仍按原顺序全部出现')

const defaults = Object.fromEntries(['delivery', 'quality', 'budget', 'layout', 'style', 'redlines'].map(id => [id, defaultDecisionAnswer(id)]))
assert.equal(defaults.delivery.source, 'default')
assert.deepEqual(defaults.delivery.value, { tier: 'UNKNOWN', progressStage: 'SKIP' })
assert.deepEqual(defaults.quality.value, { mode: 'UNKNOWN' })
assert.deepEqual(defaults.budget.value, { tier: 'UNKNOWN' })
assert.deepEqual(defaults.layout.value, { pattern: 'UNKNOWN' })
assert.deepEqual(defaults.style.value, { tone: 'UNKNOWN' })
assert.equal(defaults.redlines.value.noneExplicit, true)

let state = initialDecisionState()
assert.equal(decisionAnswerFromState('delivery', state.delivery), null, '未选择时不算已回答')
state.delivery.tier = 'LE_10'
let answer = decisionAnswerFromState('delivery', state.delivery)
assert.deepEqual(answer.value, { tier: 'LE_10', urgentSplitMode: 'WORKSTATION_ONLY_10', urgentZones: ['open_office'] })
assert.equal(answer.source, 'confirmed')
state.delivery.urgentSplitMode = 'CUSTOM_10'
state.delivery.urgentZones = ['reception', 'boardroom']
assert.deepEqual(decisionAnswerFromState('delivery', state.delivery).value.urgentZones, ['reception', 'boardroom'])

state = initialDecisionState()
state.budget.tier = 'CUSTOM'
assert.equal(decisionAnswerFromState('budget', state.budget), null, '自定义预算未填写金额不算已回答')
state.budget.customWan = '80'
assert.deepEqual(decisionAnswerFromState('budget', state.budget).value, { tier: 'CUSTOM', customWan: '80' })
assert.equal(decisionAnswerFromState('budget', state.budget).source, 'confirmed')

state = initialDecisionState()
state.layout.pattern = 'COMPACT_120'
state.layout.targetSeats = '120'
assert.deepEqual(decisionAnswerFromState('layout', state.layout).value,
  { pattern: 'COMPACT_120', targetSeats: '120', compactPref: 'EXACT_SEATS' })
state.layout.pattern = 'CREATIVE_Y120'
assert.deepEqual(decisionAnswerFromState('layout', state.layout).value, { pattern: 'CREATIVE_Y120', ySameFactory: 'STRICT_SAME' })

state = initialDecisionState()
assert.equal(decisionAnswerFromState('redlines', state.redlines), null)
state.redlines.bidding = true
state.redlines.noLacquer = true
assert.deepEqual(decisionAnswerFromState('redlines', state.redlines).value, {
  bidding: true, biddingTags: ['TEN_RING_E0'], noLacquer: true, elevatorLimit: false,
  elevatorDepth: 'KNOCKDOWN_FIRST', catalogLimit: false, catalogScope: 'PRIVATE_PLUS_PUBLIC', noneExplicit: false,
})

assert.equal(budgetQualityConflict('ALL_HIGH', 'LE_500', '', 1000), true)
assert.equal(budgetQualityConflict('ALL_HIGH', 'CUSTOM', '50', 1000), true)
assert.equal(budgetQualityConflict('ALL_HIGH', 'CUSTOM', '80', 1000), false)
assert.equal(budgetQualityConflict('SPLIT', 'LE_500', '', 1000), false)
assert.equal(budgetQualityConflict('ALL_HIGH', 'LE_500', '', null), true)
assert.deepEqual(budgetRangeWan(1000, '500_900', '', 'SPLIT'), [50, 90])
assert.deepEqual(budgetRangeWan(1000, 'CUSTOM', '80', 'SPLIT'), [72, 84])
assert.equal(budgetRangeWan(null, '500_900', '', 'SPLIT'), null)

const savedProfile = {
  delivery: { value: { tier: 'GT_45' }, source: 'ai' },
  style: { value: { tone: 'MODERN_MINIMAL' }, source: 'confirmed' },
}
const completed = {
  budget: { value: { tier: '500_900' }, source: 'default' },
  style: { value: { tone: 'BUSINESS_STEADY' }, source: 'confirmed' },
}
const payload = composeDecisionSavePayload(savedProfile, completed)
assert.equal(payload.delivery.value.tier, 'GT_45')
assert.equal(payload.budget.value.tier, '500_900')
assert.equal(payload.style.value.tone, 'BUSINESS_STEADY', '本次确认/修改的答案覆盖旧预填值')

console.log('decision-card pure tests passed')
