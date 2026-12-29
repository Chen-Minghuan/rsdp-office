import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { performance } from 'node:perf_hooks'
const startedAt = performance.now()
const cache = new Map()
async function load(path) {
  if (cache.has(path.href)) return cache.get(path.href)
  let source = stripTypeScriptTypes(await readFile(path, 'utf8'))
  const imports = [...source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)]
  for (const match of imports) {
    const spec = match[1]
    if (spec === 'polygon-clipping') {
      source = source.replaceAll(`'${spec}'`, `'${new URL('../node_modules/polygon-clipping/dist/polygon-clipping.esm.js', import.meta.url).href}'`)
      continue
    }
    if (!spec.startsWith('.') && !spec.startsWith('~/')) continue
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'), spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}
const {
  AUTO_LAYOUT_SPACE_RULES, ruleDefaultLayoutForUnit, ruleLayoutOptionsForUnit,
  ruleWallOptionsForOrientation, ruleWallSidesForOrientation,
} = await import(await load(new URL('../app/utils/autoLayoutRules.ts', import.meta.url)))
const { planRuleLayoutTiers } = await import(await load(new URL('../app/utils/autoLayoutRulePlan.ts', import.meta.url)))
const { officeFurnitureFootprintWithinRoom } = await import(await load(new URL('../app/utils/officeManualPlacement.ts', import.meta.url)))
const { furnitureIntersects } = await import(await load(new URL('../app/utils/meetingFurnitureCollision.ts', import.meta.url)))
const { confirmedLayoutProblem, furnitureSeatCount } = await import(await load(new URL('../app/utils/layoutPlanning.ts', import.meta.url)))
const { furnitureById, furnitureTemplateShowsSeat, manualFurnitureSeatCount } = await import(await load(new URL('../app/utils/manualFurniture.ts', import.meta.url)))
const { rotatedFurnitureFootprint } = await import(await load(new URL('../app/utils/layoutConstraints.ts', import.meta.url)))
const { furnitureFootprintRings } = await import(await load(new URL('../app/utils/furnitureFootprint.ts', import.meta.url)))
const { assignAutoLayoutDeskGroups, rekeyAppliedProposalFurniture } = await import(await load(new URL('../app/utils/autoLayoutDeskGroups.ts', import.meta.url)))
const { canSetManualFurnitureMain, withManualFurnitureMain } = await import(await load(new URL('../app/utils/manualFurnitureGroup.ts', import.meta.url)))

const zoneOf = (type, w, h) => ({
  id: 'ROOM', zoneType: type, reviewUnit: 'mm',
  x: 0, y: 0, w, h,
  polygon: [[0, 0], [w, 0], [w, h], [0, h]],
})

let cases = 0, available = 0, failures = []
const room = zoneOf('OPEN_OFFICE', 24000, 18000)
for (const rule of AUTO_LAYOUT_SPACE_RULES) {
  if (rule.key === 'staff') {
    assert.ok(!rule.units.some(unit => unit.id === 'arc-l'), '职员空间已移除重复的弧形L桌')
  }
  for (const unit of rule.units) {
    assert.ok(unit.enabled, `${rule.key}/${unit.id} 已启用`)
    for (const spec of unit.specs) {
      const testZone = { ...room, zoneType: rule.zoneTypes[0] }
      const arrangements = rule.arrangementOrder.filter(label => unit.arrangements[label])
      if (rule.key === 'staff') {
        assert.equal(arrangements.length, unit.id === 'y-desk' ? rule.arrangementOrder.length : rule.arrangementOrder.length - 1, `${rule.key}/${unit.id} Y字仅适用于 Y 型桌`)
      } else {
        assert.equal(arrangements.length, rule.arrangementOrder.length, `${rule.key}/${unit.id} 支持全部排版方式`)
      }
      const layoutOptions = ruleLayoutOptionsForUnit(rule, unit)
      const layouts = layoutOptions.filter(option => option.enabled).map(option => option.label)
      assert.ok(layouts.length > 0, `${rule.key}/${unit.id} 有可用布局方式`)
      for (const arrangementLabel of arrangements) {
        const layoutsForArrangement = unit.arrangements[arrangementLabel].layout
          ? [unit.arrangements[arrangementLabel].layout]
          : layouts
        for (const layoutLabel of layoutsForArrangement) {
          for (const combo of rule.combos) {
            assert.ok(combo.enabled, `${rule.key} 组合全部启用`)
            cases++
            let result
            try {
              result = planRuleLayoutTiers(testZone, [], rule, {
                unit, spec, arrangementLabel, layoutLabel, comboLabel: combo.label,
                capacityMode: 'MAX', capacityValue: 0,
              })
            } catch (error) {
              failures.push(`${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: throw ${error?.stack || error}`)
              continue
            }
            const ok = result.tiers.filter(tier => tier.available)
            if (!ok.length) {
              failures.push(`${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: ${result.problem || result.tiers[0]?.problem}`)
              continue
            }
            available++
            if (rule.key === 'staff' && layoutLabel === '桌岛') {
              const byTier = Object.fromEntries(result.tiers.map(tier => [tier.tier, tier.available ? tier.proposal.seats : null]))
              if (byTier.compact != null && byTier.standard != null) {
                assert.ok(byTier.compact >= byTier.standard, `${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: 紧凑(${byTier.compact}) 应 ≥ 标准(${byTier.standard})`)
              }
              if (byTier.standard != null && byTier.comfort != null) {
                assert.ok(byTier.standard >= byTier.comfort, `${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: 标准(${byTier.standard}) 应 ≥ 舒适(${byTier.comfort})`)
              }
            }
            for (const tier of ok) {
              const proposal = tier.proposal
              assert.ok(proposal.furniture.length > 0)
              assert.ok(proposal.furniture.every(item => typeof item.id === 'string' && item.id))
              assert.equal(new Set(proposal.furniture.map(item => item.id)).size, proposal.furniture.length, 'unique ids')
              if (rule.key === 'executive') {
                assert.equal(typeof proposal.officeSeats, 'number')
                assert.equal(typeof proposal.guestSeats, 'number')
              }
              if (rule.key === 'staff' || rule.key === 'executive') {
                for (const item of proposal.furniture) {
                  const template = furnitureById.get(item.furnitureTemplateId)
                  if (template && ['职员桌', '主管桌', '高管桌'].includes(template.category)) {
                    assert.ok(!furnitureTemplateShowsSeat(template), `${rule.key}/${unit.id} 桌类不使用带示意椅图例：${item.furnitureTemplateId}`)
                  }
                }
              }
              if (rule.key === 'staff') {
                const chairs = proposal.furniture.filter(item => item.furnitureTemplateId === 'chair-office')
                if (combo.includeChairs) {
                  assert.ok(chairs.length > 0, `${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: 应生成办公转椅`)
                } else {
                  assert.equal(chairs.length, 0, `${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: 无椅组合不应生成办公转椅`)
                }
              }
              const savedProblem = confirmedLayoutProblem(testZone, proposal.furniture)
              if (savedProblem) failures.push(`${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: confirmed problem ${savedProblem}`)
              for (const item of proposal.furniture) {
                if (!officeFurnitureFootprintWithinRoom(item, testZone.polygon)) {
                  failures.push(`${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: out of room ${item.furnitureTemplateId}`)
                }
              }
              for (let i = 0; i < proposal.furniture.length; i++) {
                for (let j = i + 1; j < proposal.furniture.length; j++) {
                  if (furnitureIntersects(proposal.furniture[i], proposal.furniture[j], 0)) {
                    failures.push(`${rule.key}/${unit.id}/${spec.label}/${arrangementLabel}/${layoutLabel}/${combo.label}: overlap ${proposal.furniture[i].furnitureTemplateId} × ${proposal.furniture[j].furnitureTemplateId}`)
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

const small = zoneOf('OPEN_OFFICE', 6000, 5000)
for (const rule of AUTO_LAYOUT_SPACE_RULES) {
  if (rule.key === 'staff') {
    assert.ok(!rule.units.some(unit => unit.id === 'arc-l'), '职员空间已移除重复的弧形L桌')
  }
  for (const unit of rule.units) {
    const spec = unit.specs[0]
    const arrangementLabel = rule.arrangementOrder.find(label => unit.arrangements[label])
    const layoutLabel = unit.arrangements[arrangementLabel].layout || ruleLayoutOptionsForUnit(rule, unit).find(option => option.enabled).label
    const result = planRuleLayoutTiers({ ...small, zoneType: rule.zoneTypes[0] }, [], rule, {
      unit, spec, arrangementLabel, layoutLabel, comboLabel: rule.defaultComboLabel,
      capacityMode: 'CUSTOM', capacityValue: 4,
    })
    for (const tier of result.tiers) {
      if (!tier.proposal) continue
      for (const item of tier.proposal.furniture) {
        assert.ok(officeFurnitureFootprintWithinRoom(item, small.polygon), `${rule.key}/${unit.id} 小空间越界 ${item.furnitureTemplateId}`)
      }
    }
  }
}

console.log(`rule layout cases: ${cases}, available: ${available}, failures: ${failures.length}`)
for (const failure of failures.slice(0, 40)) console.log('FAIL', failure)
assert.equal(failures.length, 0, 'all combinations produce valid, non-overlapping, in-room layouts')

let extendedPlanCalls = 0
let extendedProposalsChecked = 0

function createSectionRunner(name) {
  const sectionStarted = performance.now()
  const planCallsAtStart = extendedPlanCalls
  const proposalsAtStart = extendedProposalsChecked
  let testCases = 0, passed = 0, failed = 0
  return {
    check(label, fn) {
      testCases++
      try {
        fn()
        passed++
      } catch (error) {
        failed++
        failures.push(`[${name}] ${label}: ${error?.message || error}`)
      }
    },
    finish() {
      const summary = {
        cases: testCases,
        passed,
        failed,
        planCalls: extendedPlanCalls - planCallsAtStart,
        proposals: extendedProposalsChecked - proposalsAtStart,
        elapsedMs: Math.round(performance.now() - sectionStarted),
      }
      console.log(`rule layout ${name}: cases=${summary.cases}, passed=${summary.passed}, failed=${summary.failed}, planCalls=${summary.planCalls}, proposals=${summary.proposals}, elapsed=${summary.elapsedMs}ms`)
      return summary
    },
  }
}

const normAngle = angle => ((angle % 360) + 360) % 360
const angleSet = items => [...new Set(items.map(item => normAngle(item.rotation)))].sort((a, b) => a - b)
const roomBounds = zone => {
  const xs = zone.polygon.map(point => point[0])
  const ys = zone.polygon.map(point => point[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}
const wallRotation = { top: 0, right: 90, bottom: 180, left: 270 }
const edgeDistances = (item, zone) => {
  const bounds = roomBounds(zone)
  const rect = rotatedFurnitureFootprint(item)
  return {
    left: rect.x - bounds.minX,
    right: bounds.maxX - (rect.x + rect.w),
    top: rect.y - bounds.minY,
    bottom: bounds.maxY - (rect.y + rect.h),
  }
}
const centerNearestWall = (item, zone) => {
  const bounds = roomBounds(zone)
  const rect = rotatedFurnitureFootprint(item)
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2
  return Object.entries({
    left: cx - bounds.minX,
    right: bounds.maxX - cx,
    top: cy - bounds.minY,
    bottom: bounds.maxY - cy,
  }).sort((a, b) => a[1] - b[1])[0][0]
}

const isStaffDesk = item => item.layoutRole !== 'seat'
  && (item.moduleSnapshot?.category || furnitureById.get(item.furnitureTemplateId)?.category) === '职员桌'

function mainFurnitureFor(rule, spec, items) {
  if (rule.key === 'staff') return items.filter(isStaffDesk)
  return items.filter(item => item.layoutRole !== 'seat' && item.furnitureTemplateId === spec.moduleId)
}

function assertValidRuleGeometry(zone, proposal, label) {
  extendedProposalsChecked++
  assert.ok(proposal && proposal.furniture.length > 0, `${label}: 方案为空`)
  assert.equal(proposal.problem, null, `${label}: proposal.problem=${proposal.problem}`)
  const items = proposal.furniture
  assert.ok(items.every(item => typeof item.id === 'string' && item.id), `${label}: 家具 ID 无效`)
  assert.equal(new Set(items.map(item => item.id)).size, items.length, `${label}: 家具 ID 重复`)
  const problem = confirmedLayoutProblem(zone, items)
  assert.equal(problem, null, `${label}: confirmedLayoutProblem=${problem}`)
  const boxes = items.map(item => rotatedFurnitureFootprint(item))
  for (let i = 0; i < items.length; i++) {
    assert.ok(officeFurnitureFootprintWithinRoom(items[i], zone.polygon), `${label}: 越界 ${items[i].furnitureTemplateId}`)
    for (let j = i + 1; j < items.length; j++) {
      const a = boxes[i], b = boxes[j]
      const boundsOverlap = a.x < b.x + b.w - 0.001 && b.x < a.x + a.w - 0.001
        && a.y < b.y + b.h - 0.001 && b.y < a.y + a.h - 0.001
      if (boundsOverlap) {
        assert.ok(!furnitureIntersects(items[i], items[j], 0), `${label}: 重叠 ${items[i].furnitureTemplateId} × ${items[j].furnitureTemplateId}`)
      }
    }
  }
}

function runRulePlan(key, options) {
  const rule = AUTO_LAYOUT_SPACE_RULES.find(entry => entry.key === key)
  assert.ok(rule, `未知规则 ${key}`)
  const unit = options.unitId ? rule.units.find(entry => entry.id === options.unitId) : rule.units[0]
  assert.ok(unit, `${key} 未知单元 ${options.unitId}`)
  const spec = options.spec || unit.specs[options.specIndex || 0]
  const layoutLabel = options.layoutLabel ?? ruleDefaultLayoutForUnit(rule, unit, options.arrangementLabel)
  const zone = options.zone || zoneOf(rule.zoneTypes[0], options.w || 12000, options.h || 10000)
  const input = {
    unit, spec, arrangementLabel: options.arrangementLabel, layoutLabel,
    comboLabel: options.comboLabel || rule.defaultComboLabel,
    capacityMode: options.capacityMode || 'MAX',
    capacityValue: options.capacityValue || 0,
  }
  if (options.orientation !== undefined) input.orientation = options.orientation
  if (options.wallMode !== undefined) input.wallMode = options.wallMode
  extendedPlanCalls++
  return { rule, unit, spec, zone, input, result: planRuleLayoutTiers(zone, options.existing || [], rule, input) }
}

function recordPlanFailure(section, label, planFn) {
  try {
    return planFn()
  } catch (error) {
    section.check(`${label}/plan`, () => { throw error })
    return null
  }
}

// 1. 全 6 类空间显式横/纵方向控制与三档朝向锁定。
const orientationRunner = createSectionRunner('orientation')
const orientationScenarios = []
for (const [arrangementLabel, unitId] of [['单排', 'straight'], ['对坐', 'straight'], ['背靠背', 'straight'], ['错位', 'straight'], ['Y字', 'y-desk']]) {
  orientationScenarios.push({ key: 'staff', unitId, arrangementLabel, layoutLabel: '桌岛', staffMod180: true })
}
for (const unitId of ['mgr-straight', 'mgr-l', 'mgr-side']) {
  for (const arrangementLabel of ['单席', '双席并排', '双席对坐']) {
    orientationScenarios.push({
      key: 'executive', unitId, arrangementLabel, layoutLabel: '居中',
      baseAngles: arrangementLabel === '双席对坐' ? [0, 180] : [0],
    })
  }
}
for (const unitId of ['meeting-full', 'meeting-module']) {
  for (const arrangementLabel of ['单桌', '拼接', 'U型', 'O型', '岛式']) {
    orientationScenarios.push({
      key: 'meeting', unitId, arrangementLabel, layoutLabel: '居中',
      baseAngles: ['U型', 'O型'].includes(arrangementLabel) ? [0, 90] : [0],
    })
  }
}
for (const unitId of ['train-single', 'train-double', 'train-trapezoid']) {
  for (const arrangementLabel of ['单向', '岛式', '鱼骨式', 'U型']) {
    const layoutLabel = arrangementLabel === 'U型' ? '围合' : arrangementLabel === '岛式' ? '分组' : '矩阵'
    const baseAngles = arrangementLabel === '鱼骨式' ? [30, 330] : arrangementLabel === 'U型' ? [0, 90] : [0]
    orientationScenarios.push({ key: 'training', unitId, arrangementLabel, layoutLabel, baseAngles })
  }
}
const sofaBaseAngles = { 一字型: [0], L型: [0, 90], U型: [0, 90, 270], 对坐: [0, 180] }
for (const unitId of ['sofa-single', 'sofa-double', 'sofa-triple', 'sofa-module']) {
  for (const arrangementLabel of ['一字型', 'L型', 'U型', '对坐']) {
    orientationScenarios.push({
      key: 'reception', unitId, arrangementLabel, layoutLabel: '居中',
      baseAngles: sofaBaseAngles[arrangementLabel],
    })
  }
}
for (const unitId of ['long', 'square', 'high']) {
  for (const arrangementLabel of ['单组', '多组']) {
    orientationScenarios.push({ key: 'negotiation', unitId, arrangementLabel, layoutLabel: '居中', baseAngles: [0] })
  }
}
orientationRunner.check('六类空间方向矩阵齐备', () => {
  assert.deepEqual([...new Set(orientationScenarios.map(scenario => scenario.key))].sort(),
    ['executive', 'meeting', 'negotiation', 'reception', 'staff', 'training'])
  assert.ok(orientationScenarios.some(scenario => scenario.key === 'staff' && scenario.unitId === 'y-desk' && scenario.arrangementLabel === 'Y字'))
  for (const label of ['单排', '对坐', '背靠背', '错位']) {
    assert.ok(orientationScenarios.some(scenario => scenario.key === 'staff' && scenario.arrangementLabel === label))
  }
})

for (const scenario of orientationScenarios) {
  const labelBase = `${scenario.key}/${scenario.unitId}/${scenario.arrangementLabel}/${scenario.layoutLabel}`
  const planned = {}
  for (const orientation of ['horizontal', 'vertical']) {
    const zone = zoneOf(AUTO_LAYOUT_SPACE_RULES.find(rule => rule.key === scenario.key).zoneTypes[0], 15000, 12000)
    const run = recordPlanFailure(orientationRunner, `${labelBase}/${orientation}`, () => runRulePlan(scenario.key, {
      ...scenario, orientation, wallMode: 'both', zone,
    }))
    if (!run) continue
    planned[orientation] = { ...run, zone }
    for (const tier of run.result.tiers) {
      orientationRunner.check(`${labelBase}/${orientation}/${tier.tier}`, () => {
        assert.equal(run.result.problem, null, `result.problem=${run.result.problem}`)
        assert.ok(tier.available, `方案不可用: ${tier.problem}`)
        assertValidRuleGeometry(run.zone, tier.proposal, `${labelBase}/${orientation}/${tier.tier}`)
        const main = mainFurnitureFor(run.rule, run.spec, tier.proposal.furniture)
        assert.ok(main.length > 0, '主家具为空')
        const rawAngles = angleSet(main)
        if (scenario.staffMod180) {
          const expectedMod = orientation === 'horizontal' ? 0 : 90
          assert.ok(main.every(item => ((item.rotation % 180) + 180) % 180 === expectedMod),
            `${orientation === 'horizontal' ? '横排出现 90° 回退' : '纵排出现非纵排回退'}: 主家具角度=${rawAngles}`)
        } else {
          const alpha = orientation === 'horizontal' ? 0 : 90
          const canonical = [...new Set(main.map(item => normAngle(item.rotation - alpha)))].sort((a, b) => a - b)
          assert.deepEqual(canonical, scenario.baseAngles, `归一旋转角集合不符，实际 raw=${rawAngles}`)
        }
      })
    }
  }
  for (let index = 0; index < 3; index++) {
    orientationRunner.check(`${labelBase}/三档横纵旋转角分布区分/${['compact', 'standard', 'comfort'][index]}`, () => {
      const hTier = planned.horizontal?.result.tiers[index]
      const vTier = planned.vertical?.result.tiers[index]
      assert.ok(hTier?.available && vTier?.available, `横纵两向同档均需可用`)
      const hMain = mainFurnitureFor(planned.horizontal.rule, planned.horizontal.spec, hTier.proposal.furniture)
      const vMain = mainFurnitureFor(planned.vertical.rule, planned.vertical.spec, vTier.proposal.furniture)
      assert.notDeepEqual(angleSet(hMain), angleSet(vMain), '横排与纵排主家具旋转角集合未区分')
    })
  }
}
const orientationSummary = orientationRunner.finish()

// 2. 靠墙位置细分与方向联动（仅作用于主家具，不受配件/椅子干扰）。
const wallRunner = createSectionRunner('wall')
for (const orientation of ['auto', 'vertical']) {
  wallRunner.check(`wallOptions/${orientation}`, () => {
    assert.deepEqual(ruleWallOptionsForOrientation(orientation).map(option => option.label), ['都靠墙', '左靠墙', '右靠墙'])
    assert.deepEqual(ruleWallSidesForOrientation(orientation, 'first'), ['left'])
    assert.deepEqual(ruleWallSidesForOrientation(orientation, 'second'), ['right'])
    assert.deepEqual(ruleWallSidesForOrientation(orientation, 'both'), ['left', 'right'])
    assert.deepEqual(ruleWallOptionsForOrientation(orientation, 'staff').map(option => option.label), ['都靠墙', '上靠墙', '下靠墙'])
    assert.deepEqual(ruleWallSidesForOrientation(orientation, 'first', 'staff'), ['top'])
    assert.deepEqual(ruleWallSidesForOrientation(orientation, 'second', 'staff'), ['bottom'])
    assert.deepEqual(ruleWallSidesForOrientation(orientation, 'both', 'staff'), ['top', 'bottom'])
  })
}
wallRunner.check('wallOptions/horizontal', () => {
  assert.deepEqual(ruleWallOptionsForOrientation('horizontal').map(option => option.label), ['都靠墙', '上靠墙', '下靠墙'])
  assert.deepEqual(ruleWallSidesForOrientation('horizontal', 'first'), ['top'])
  assert.deepEqual(ruleWallSidesForOrientation('horizontal', 'second'), ['bottom'])
  assert.deepEqual(ruleWallSidesForOrientation('horizontal', 'both'), ['top', 'bottom'])
  assert.deepEqual(ruleWallOptionsForOrientation('horizontal', 'staff').map(option => option.label), ['都靠墙', '左靠墙', '右靠墙'])
  assert.deepEqual(ruleWallSidesForOrientation('horizontal', 'first', 'staff'), ['left'])
  assert.deepEqual(ruleWallSidesForOrientation('horizontal', 'second', 'staff'), ['right'])
  assert.deepEqual(ruleWallSidesForOrientation('horizontal', 'both', 'staff'), ['left', 'right'])
})

const wallSpaceCases = [
  { key: 'staff', unitId: 'straight', arrangementLabel: '单排', comboLabel: '工位+柜体', staff: true },
  { key: 'executive', unitId: 'mgr-straight', arrangementLabel: '单席', comboLabel: '不配置（仅主管桌）', staff: false },
  { key: 'reception', unitId: 'sofa-single', arrangementLabel: '一字型', comboLabel: '不配置（仅沙发）', staff: false },
  { key: 'negotiation', unitId: 'long', arrangementLabel: '对坐', comboLabel: '不配置（仅洽谈桌）', staff: false },
]
const wallCombinations = [
  { orientation: 'auto', wallMode: 'first', allowed: ['left'] },
  { orientation: 'auto', wallMode: 'second', allowed: ['right'] },
  { orientation: 'auto', wallMode: 'both', allowed: ['left', 'right'] },
  { orientation: 'vertical', wallMode: 'first', allowed: ['left'] },
  { orientation: 'vertical', wallMode: 'second', allowed: ['right'] },
  { orientation: 'vertical', wallMode: 'both', allowed: ['left', 'right'] },
  { orientation: 'horizontal', wallMode: 'first', allowed: ['top'] },
  { orientation: 'horizontal', wallMode: 'second', allowed: ['bottom'] },
  { orientation: 'horizontal', wallMode: 'both', allowed: ['top', 'bottom'] },
]
for (const space of wallSpaceCases) {
  for (const combination of wallCombinations) {
    const labelBase = `${space.key}/${combination.orientation}/${combination.wallMode}`
    const run = recordPlanFailure(wallRunner, labelBase, () => runRulePlan(space.key, {
      ...space, layoutLabel: '靠墙', ...combination, w: 12000, h: 10000,
    }))
    if (!run) continue
    for (const tier of run.result.tiers) {
      wallRunner.check(`${labelBase}/${tier.tier}`, () => {
        assert.equal(run.result.problem, null, `result.problem=${run.result.problem}`)
        assert.ok(tier.available, `方案不可用: ${tier.problem}`)
        assertValidRuleGeometry(run.zone, tier.proposal, `${labelBase}/${tier.tier}`)
        const main = space.staff
          ? tier.proposal.furniture.filter(isStaffDesk)
          : tier.proposal.furniture.filter(item => item.furnitureTemplateId === run.spec.moduleId)
        assert.ok(main.length > 0, '主家具为空')
        if (space.staff) {
          const allDistances = main.map(item => edgeDistances(item, run.zone))
          const isHorizontal = combination.orientation === 'horizontal'
          const expectedSide = isHorizontal
            ? (combination.wallMode === 'second' ? 'right' : 'left')
            : (combination.wallMode === 'second' ? 'bottom' : 'top')
          const oppositeSide = isHorizontal
            ? (combination.wallMode === 'second' ? 'left' : 'right')
            : (combination.wallMode === 'second' ? 'top' : 'bottom')
          const touchesExpected = allDistances.some(distances => Math.abs(distances[expectedSide]) <= 1)
          assert.ok(touchesExpected, `职员靠墙未贴 ${expectedSide} 墙面: min=${Math.min(...allDistances.map(d => d[expectedSide]))}`)
          if (combination.orientation !== 'auto' || combination.wallMode !== 'both') {
            const expectedAngle = isHorizontal ? 0 : 90
            assert.ok(main.every(item => normAngle(item.rotation) % 180 === expectedAngle), `职员靠墙朝向不符: expected ${expectedAngle}`)
          }
          if (combination.wallMode !== 'both') {
            const oppositeMin = Math.min(...allDistances.map(d => d[oppositeSide]))
            assert.ok(oppositeMin > 1, `单侧靠墙时不应贴对侧 ${oppositeSide} 墙面: min=${oppositeMin}`)
          }
          const cabinets = tier.proposal.furniture.filter(item => item.furnitureTemplateId === 'cabinet-short')
          assert.ok(cabinets.length > 0, '组合应包含 cabinet-short 以验证主家具口径')
          assert.ok(cabinets.every(item => item.manualGroupId === undefined && item.manualDeskRole === undefined),
            'cabinet-short 不应被打主续/手动组标记')
          return
        }
        const populatedWalls = new Set()
        for (const item of main) {
          const distances = edgeDistances(item, run.zone)
          const wallInset = item.layoutSettings?.spacing?.wallMm ?? 0
          const matchingAllowed = combination.allowed.filter(side => normAngle(item.rotation) === wallRotation[side]
            && Math.abs(distances[side] - wallInset) <= 1)
          assert.ok(matchingAllowed.length > 0,
            `主家具未贴指定允许墙 rot=${item.rotation} distances=${JSON.stringify(distances)} wallInset=${wallInset}`)
          for (const side of matchingAllowed) populatedWalls.add(side)
          assert.ok(combination.allowed.includes(centerNearestWall(item, run.zone)),
            `主家具最近墙为禁用墙: rot=${item.rotation} distances=${JSON.stringify(distances)}`)
          for (const forbidden of ['top', 'right', 'bottom', 'left'].filter(side => !combination.allowed.includes(side))) {
            const onForbiddenWallLine = normAngle(item.rotation) === wallRotation[forbidden]
              && Math.abs(distances[forbidden]) <= wallInset + 1
            assert.ok(!onForbiddenWallLine, `主家具出现在禁用 ${forbidden} 墙线上`)
          }
        }
        if (space.key !== 'executive' && combination.wallMode === 'both') {
          for (const side of combination.allowed) assert.ok(populatedWalls.has(side), `都靠墙时允许墙 ${side} 无分布`)
        }
      })
    }
  }
}
// 2b. 职员靠墙专项：通道切分、贴墙边通道内侧边缘、无通道连续贴墙（方式 B）、桌背贴墙+配椅。
{
  const staffRule = AUTO_LAYOUT_SPACE_RULES.find(r => r.key === 'staff')
  const straightUnit = staffRule.units.find(u => u.id === 'straight')
  const straightSpec = straightUnit.specs[0]
  const channelZone = {
    ...zoneOf('OPEN_OFFICE', 16000, 10000),
    layoutPreferences: {
      channels: [
        { id: 'ch-mid', orientation: 'horizontal', offsetMm: 4550, widthMm: 900, clearanceMm: 0 },
        { id: 'ch-bottom', orientation: 'horizontal', offsetMm: 9100, widthMm: 900, clearanceMm: 0 },
      ],
    },
  }
  const chRes = planRuleLayoutTiers(channelZone, [], staffRule, {
    unit: straightUnit, spec: straightSpec, arrangementLabel: '单排', layoutLabel: '靠墙',
    comboLabel: '工位+椅', capacityMode: 'MAX', capacityValue: 0, orientation: 'vertical', wallMode: 'both',
  })
  for (const tier of chRes.tiers) {
    wallRunner.check(`staff-wall-channels/vertical-both/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertValidRuleGeometry(channelZone, tier.proposal, `staff-wall-channels/${tier.tier}`)
      const desks = tier.proposal.furniture.filter(isStaffDesk)
      const boxes = desks.map(item => rotatedFurnitureFootprint(item))
      const upper = boxes.filter(b => b.y + b.h <= 4550 + 1)
      const lower = boxes.filter(b => b.y >= 5450 - 1)
      assert.ok(upper.length > 0 && lower.length > 0, '上下两段均应有工位')
      assert.ok(Math.abs(Math.min(...upper.map(b => b.y)) - 0) <= 1, '上半段应贴上墙(y=0)')
      assert.ok(Math.abs(Math.max(...lower.map(b => b.y + b.h)) - 9100) <= 1, '下半段应贴下通道内侧上沿(y=9100)')
      assert.ok(tier.proposal.warnings.some(w => w.includes('下墙存在通道')), '应提示下墙存在通道')
      assert.ok(tier.proposal.furniture.some(item => item.furnitureTemplateId === 'chair-office'), '应成功配置转椅')
    })
  }
  const noChZone = zoneOf('OPEN_OFFICE', 12000, 10000)
  const noChRes = planRuleLayoutTiers(noChZone, [], staffRule, {
    unit: straightUnit, spec: straightSpec, arrangementLabel: '单排', layoutLabel: '靠墙',
    comboLabel: '工位+椅', capacityMode: 'MAX', capacityValue: 0, orientation: 'vertical', wallMode: 'both',
  })
  for (const tier of noChRes.tiers) {
    wallRunner.check(`staff-wall-method-b/vertical-both/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertValidRuleGeometry(noChZone, tier.proposal, `staff-wall-method-b/${tier.tier}`)
      const desks = tier.proposal.furniture.filter(isStaffDesk)
      const boxes = desks.map(item => rotatedFurnitureFootprint(item))
      assert.ok(Math.abs(Math.min(...boxes.map(b => b.y)) - 0) <= 1, '方式 B 无通道时应统一贴上墙')
      const colXs = [...new Set(boxes.map(b => Math.round(b.x)))]
      const gapMm = tier.proposal.furniture[0]?.layoutSettings?.spacing?.gapMm ?? 0
      for (const colX of colXs) {
        const col = boxes.filter(b => Math.round(b.x) === colX).sort((a, b) => a.y - b.y)
        for (let i = 1; i < col.length; i++) {
          assert.ok(col[i].y - (col[i - 1].y + col[i - 1].h) <= gapMm + 2, '方式 B 同一列应连续不拆分')
        }
      }
      assert.ok(tier.proposal.furniture.some(item => item.furnitureTemplateId === 'chair-office'), '靠墙应成功配置转椅')
    })
  }
  // 2c. 对坐横排 + 中间横通道 + 底部横通道 + 纵通道（复现图一/图二）：所有对坐桌双侧必须留足椅子净空且不缺椅。
  for (const midOffset of [4550, 3800]) {
    const pairChZone = {
      ...zoneOf('OPEN_OFFICE', 16000, 10000),
      layoutPreferences: {
        channels: [
          { id: 'ch-mid-h', orientation: 'horizontal', offsetMm: midOffset, widthMm: 900, clearanceMm: 0 },
          { id: 'ch-bottom-h', orientation: 'horizontal', offsetMm: 9100, widthMm: 900, clearanceMm: 0 },
          { id: 'ch-mid-v', orientation: 'vertical', offsetMm: 6200, widthMm: 900, clearanceMm: 0 },
        ],
      },
    }
    const pairChRes = planRuleLayoutTiers(pairChZone, [], staffRule, {
      unit: straightUnit, spec: straightSpec, arrangementLabel: '对坐', layoutLabel: '靠墙',
      comboLabel: '工位+椅', capacityMode: 'MAX', capacityValue: 0, orientation: 'horizontal', wallMode: 'both',
    })
    for (const tier of pairChRes.tiers) {
      wallRunner.check(`staff-wall-pair-channels/${midOffset}/${tier.tier}`, () => {
        assert.ok(tier.available, `方案不可用: ${tier.problem}`)
        assertValidRuleGeometry(pairChZone, tier.proposal, `staff-wall-pair-channels/${midOffset}/${tier.tier}`)
        const desks = tier.proposal.furniture.filter(isStaffDesk)
        const chairs = tier.proposal.furniture.filter(item => item.furnitureTemplateId === 'chair-office')
        const expectedSeats = desks.reduce((sum, desk) => sum + manualFurnitureSeatCount(desk), 0)
        assert.ok(desks.length > 0, '应放置对坐桌')
        assert.ok(desks.some(desk => desk.furnitureTemplateId === 'desk-four-hidden-desk-only'), '连排对坐应优先使用职员四人桌')
        assert.equal(chairs.length, expectedSeats, `每张对坐桌/四人桌应配齐转椅: expected=${expectedSeats}, chairs=${chairs.length}`)
      })
    }
  }
}
const wallSummary = wallRunner.finish()

// 3. 职员空间对坐合并为对桌模块、配椅与自定义工位收口。
const pairRunner = createSectionRunner('pairs')
const pointSegmentDistance = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, lengthSquared = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared))
  return Math.hypot(px - ax - dx * t, py - ay - dy * t)
}

function assertPairChairs(proposal, allowedTemplateIds, label) {
  const allowed = new Set(Array.isArray(allowedTemplateIds) ? allowedTemplateIds : [allowedTemplateIds])
  const items = proposal.furniture
  const desks = items.filter(item => allowed.has(item.furnitureTemplateId))
  const chairs = items.filter(item => item.furnitureTemplateId === 'chair-office')
  const capacities = desks.map(desk => manualFurnitureSeatCount(desk))
  const totalSlots = capacities.reduce((sum, cap) => sum + cap, 0)
  assert.ok(desks.length > 0, `${label}: 对桌/四人桌为空`)
  assert.equal(chairs.length, totalSlots, `${label}: ${desks.length} 张桌应配 ${totalSlots} 把椅，实际 ${chairs.length}`)
  // 椅与任意家具均不碰撞（confirmedLayoutProblem 已做硬校验，此处给出逐椅明确诊断）。
  const chairBoxes = chairs.map(chair => rotatedFurnitureFootprint(chair))
  for (let index = 0; index < chairs.length; index++) {
    const chairBox = chairBoxes[index]
    for (const other of items) {
      if (other.id === chairs[index].id) continue
      const otherBox = rotatedFurnitureFootprint(other)
      if (chairBox.x < otherBox.x + otherBox.w - 0.001 && otherBox.x < chairBox.x + chairBox.w - 0.001
        && chairBox.y < otherBox.y + otherBox.h - 0.001 && otherBox.y < chairBox.y + chairBox.h - 0.001) {
        assert.ok(!furnitureIntersects(chairs[index], other, 0), `${label}: 第 ${index + 1} 把 chair-office 与 ${other.furnitureTemplateId} 碰撞`)
      }
    }
  }
  const segmentsByDesk = desks.map(desk => furnitureFootprintRings(desk).flatMap(ring =>
    ring.map((point, index) => [point, ring[(index + 1) % ring.length]])))
  const edges = chairs.map((chair) => {
    const px = chair.x + chair.w / 2, py = chair.y + chair.h / 2
    return segmentsByDesk.map((segments, deskIndex) => {
      let minDistance = Infinity
      for (const [[ax, ay], [bx, by]] of segments) {
        minDistance = Math.min(minDistance, pointSegmentDistance(px, py, ax, ay, bx, by))
      }
      return { deskIndex, distance: minDistance }
    }).filter(entry => entry.distance <= 900).sort((a, b) => a.distance - b.distance).map(entry => entry.deskIndex)
  })
  // 按每张桌子的座位数（四人桌 4、对桌 2）做二部图匹配，证明椅子可无复用地配齐每张桌。
  const slotOffsets = []
  let offset = 0
  for (const cap of capacities) {
    slotOffsets.push(offset)
    offset += cap
  }
  const matchedChairBySlot = new Array(totalSlots).fill(-1)
  const assignChair = (chairIndex, seenSlots) => {
    for (const deskIndex of edges[chairIndex]) {
      const start = slotOffsets[deskIndex]
      const cap = capacities[deskIndex]
      for (let local = 0; local < cap; local++) {
        const slot = start + local
        if (seenSlots.has(slot)) continue
        seenSlots.add(slot)
        if (matchedChairBySlot[slot] === -1 || assignChair(matchedChairBySlot[slot], seenSlots)) {
          matchedChairBySlot[slot] = chairIndex
          return true
        }
      }
    }
    return false
  }
  let matched = 0
  for (let chairIndex = 0; chairIndex < chairs.length; chairIndex++) {
    if (assignChair(chairIndex, new Set())) matched++
  }
  assert.equal(matched, totalSlots, `${label}: 配椅匹配失败（${matched}/${totalSlots}）`)
}

const straightUnit = AUTO_LAYOUT_SPACE_RULES.find(rule => rule.key === 'staff').units.find(unit => unit.id === 'straight')
const wideStraightSpec = straightUnit.specs.find(spec => spec.widthMm === 1600 && spec.depthMm === 700)
assert.ok(wideStraightSpec, '职员一字桌缺少 1600×700 非方形对桌规格')
for (const spec of [straightUnit.specs[0], wideStraightSpec]) {
  for (const orientation of ['auto', 'horizontal', 'vertical']) {
    for (const comboLabel of ['工位+椅', '不配置（仅主体家具）']) {
      const labelBase = `straight/对坐/桌岛/${spec.label}/${orientation}/${comboLabel}`
      const run = recordPlanFailure(pairRunner, labelBase, () => runRulePlan('staff', {
        unitId: 'straight', arrangementLabel: '对坐', layoutLabel: '桌岛', spec, orientation, comboLabel,
      }))
      if (!run) continue
      for (const tier of run.result.tiers) {
        pairRunner.check(`${labelBase}/${tier.tier}`, () => {
          assert.ok(tier.available, `方案不可用: ${tier.problem}`)
          assertValidRuleGeometry(run.zone, tier.proposal, `${labelBase}/${tier.tier}`)
          const items = tier.proposal.furniture
          const desks = items.filter(isStaffDesk)
          assert.ok(desks.length > 0)
          assert.ok(desks.every(desk => ['desk-four-hidden-desk-only', 'desk-pair-desk-only'].includes(desk.furnitureTemplateId)),
            `主网格含非四人桌/对桌模板: ${[...new Set(desks.map(desk => desk.furnitureTemplateId))]}`)
          assert.ok(desks.some(desk => desk.furnitureTemplateId === 'desk-four-hidden-desk-only'),
            '多对连排时应优先合并为职员四人桌')
          assert.equal(furnitureById.get('desk-four-hidden-desk-only').seatCount, 4)
          assert.equal(furnitureById.get('desk-pair-desk-only').seatCount, 2)
          for (const desk of desks) {
            if (desk.furnitureTemplateId === 'desk-four-hidden-desk-only') {
              assert.ok(Math.abs(desk.w - spec.widthMm * 2) < 0.001 && Math.abs(desk.h - spec.depthMm * 2) < 0.001,
                `四人桌宽高 ${desk.w}×${desk.h} != ${spec.widthMm * 2}×${spec.depthMm * 2}`)
              assert.equal(manualFurnitureSeatCount(desk), 4)
            } else {
              assert.ok(Math.abs(desk.w - spec.widthMm) < 0.001 && Math.abs(desk.h - spec.depthMm * 2) < 0.001,
                `对桌宽高 ${desk.w}×${desk.h} != ${spec.widthMm}×${spec.depthMm * 2}`)
              assert.equal(manualFurnitureSeatCount(desk), 2)
            }
          }
          const expectedSeats = desks.reduce((sum, desk) => sum + manualFurnitureSeatCount(desk), 0)
          assert.equal(tier.proposal.seats, expectedSeats, 'proposal.seats 应等于桌模块座位数之和')
          assert.equal(furnitureSeatCount(items, false), tier.proposal.seats, '工位统计与桌模块座位数不符')
          const chairs = items.filter(item => item.furnitureTemplateId === 'chair-office')
          if (comboLabel === '工位+椅') assertPairChairs(tier.proposal, ['desk-four-hidden-desk-only', 'desk-pair-desk-only'], `${labelBase}/${tier.tier}`)
          else assert.equal(chairs.length, 0, '无椅组合椅子数应为 0')
        })
      }
    }
  }
}

const lPairSpecs = AUTO_LAYOUT_SPACE_RULES.find(rule => rule.key === 'staff').units.find(unit => unit.id === 'l-desk').specs
for (const spec of lPairSpecs) {
  for (const orientation of ['horizontal', 'vertical']) {
    const labelBase = `l-desk/对坐/桌岛/${spec.label}/${orientation}/工位+椅`
    const run = recordPlanFailure(pairRunner, labelBase, () => runRulePlan('staff', {
      unitId: 'l-desk', arrangementLabel: '对坐', layoutLabel: '桌岛', spec, orientation, comboLabel: '工位+椅',
    }))
    if (!run) continue
    for (const tier of run.result.tiers) {
      pairRunner.check(`${labelBase}/${tier.tier}`, () => {
        assert.ok(tier.available, `方案不可用: ${tier.problem}`)
        assertValidRuleGeometry(run.zone, tier.proposal, `${labelBase}/${tier.tier}`)
        const desks = tier.proposal.furniture.filter(isStaffDesk)
        assert.ok(desks.length > 0 && desks.every(desk => desk.furnitureTemplateId === 'desk-l-pair-desk-only'),
          `L 对坐主家具模板不符: ${[...new Set(desks.map(desk => desk.furnitureTemplateId))]}`)
        assert.equal(furnitureById.get('desk-l-pair-desk-only').seatCount, 2)
        for (const desk of desks) assert.equal(manualFurnitureSeatCount(desk), 2)
        assert.equal(tier.proposal.seats, desks.length * 2)
        assertPairChairs(tier.proposal, 'desk-l-pair-desk-only', `${labelBase}/${tier.tier}`)
      })
    }
  }
}

for (const orientation of ['auto', 'horizontal', 'vertical']) {
  const labelBase = `straight/对坐/混合/自定义人数6/${orientation}`
  const run = recordPlanFailure(pairRunner, labelBase, () => runRulePlan('staff', {
    unitId: 'straight', arrangementLabel: '对坐', layoutLabel: '混合', orientation,
    comboLabel: '工位+椅', capacityMode: 'CUSTOM', capacityValue: 6, w: 14000, h: 10000,
  }))
  if (!run) continue
  for (const tier of run.result.tiers) {
    pairRunner.check(`${labelBase}/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertValidRuleGeometry(run.zone, tier.proposal, `${labelBase}/${tier.tier}`)
      const desks = tier.proposal.furniture.filter(isStaffDesk)
      assert.equal(tier.proposal.seats, 6, `总工位数应为 6，实际 ${tier.proposal.seats}`)
      assert.equal(furnitureSeatCount(tier.proposal.furniture, false), 6, '家具工位求和应为 6')
      assert.equal(desks.reduce((sum, desk) => sum + manualFurnitureSeatCount(desk), 0), 6, '桌面模块工位求和应为 6')
      assert.equal(desks.length, 2, '6 工位应恰好由 1 张四人桌 + 1 张对桌组成，不应额外补沿墙桌')
      assert.equal(desks.filter(desk => desk.furnitureTemplateId === 'desk-four-hidden-desk-only').length, 1, '应优先合并 1 张职员四人桌')
      assert.equal(desks.filter(desk => desk.furnitureTemplateId === 'desk-pair-desk-only').length, 1, '剩余 2 位使用 1 张职员直线对桌')
      assert.equal(tier.proposal.shortfall, 0)
    })
  }
}
for (const targetSeats of [5, 7]) {
  for (const layoutLabel of ['桌岛', '靠墙']) {
    const labelBase = `straight/对坐/${layoutLabel}/奇数人数${targetSeats}`
    const run = recordPlanFailure(pairRunner, labelBase, () => runRulePlan('staff', {
      unitId: 'straight', arrangementLabel: '对坐', layoutLabel, orientation: 'horizontal',
      comboLabel: '工位+椅', capacityMode: 'CUSTOM', capacityValue: targetSeats, w: 14000, h: 10000,
    }))
    if (!run) continue
    for (const tier of run.result.tiers) {
      pairRunner.check(`${labelBase}/${tier.tier}`, () => {
        assert.ok(tier.available, `方案不可用: ${tier.problem}`)
        assertValidRuleGeometry(run.zone, tier.proposal, `${labelBase}/${tier.tier}`)
        const desks = tier.proposal.furniture.filter(isStaffDesk)
        const chairs = tier.proposal.furniture.filter(item => item.furnitureTemplateId === 'chair-office')
        const seatSum = desks.reduce((sum, desk) => sum + manualFurnitureSeatCount(desk), 0)
        assert.ok(desks.some(desk => desk.furnitureTemplateId === 'desk-four-hidden-desk-only'), '奇数连排对坐应优先使用职员四人桌')
        assert.equal(tier.proposal.seats, seatSum, 'proposal.seats 应等于桌面模块座位数之和')
        assert.equal(chairs.length, seatSum, `应配齐 ${seatSum} 把转椅，实际 ${chairs.length}`)
        assert.ok(tier.proposal.seats >= targetSeats, `奇数目标 ${targetSeats} 应至少满足目标座位数，实际 ${tier.proposal.seats}`)
      })
    }
  }
}

{
  const staffRule = AUTO_LAYOUT_SPACE_RULES.find(rule => rule.key === 'staff')
  const spec = straightUnit.specs[0]
  const pillarOuter = [[6400, 2000], [7200, 2000], [7200, 2800], [6400, 2800]]
  const pillarZone = {
    ...zoneOf('OPEN_OFFICE', 14000, 10000),
    obstacles: [{
      obstacleId: 'p-mid',
      kind: 'COLUMN',
      spaceId: 'ROOM',
      geometry: {
        type: 'POLYGON',
        coordinateSystem: 'WORLD_MM',
        outer: pillarOuter,
        outerVertexIds: pillarOuter.map((_, idx) => `p-mid-V-${idx}`),
        holes: [],
        holeVertexIds: [],
      },
      excludesFloorArea: true,
      source: 'MANUAL',
    }],
  }
  const pillarRes = planRuleLayoutTiers(pillarZone, [], staffRule, {
    unit: straightUnit, spec, arrangementLabel: '对坐', layoutLabel: '靠墙',
    comboLabel: '工位+椅', capacityMode: 'MAX', capacityValue: 0, orientation: 'horizontal', wallMode: 'both',
  })
  for (const tier of pillarRes.tiers) {
    pairRunner.check(`straight/对坐/靠墙/柱体打断连排/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertValidRuleGeometry(pillarZone, tier.proposal, `straight/对坐/靠墙/柱体/${tier.tier}`)
      const desks = tier.proposal.furniture.filter(isStaffDesk)
      const chairs = tier.proposal.furniture.filter(item => item.furnitureTemplateId === 'chair-office')
      const seatSum = desks.reduce((sum, desk) => sum + manualFurnitureSeatCount(desk), 0)
      assert.ok(desks.some(desk => desk.furnitureTemplateId === 'desk-four-hidden-desk-only'), '受阻后其余连排仍优先使用四人桌')
      assert.equal(chairs.length, seatSum, `每张四人桌/对桌应配齐转椅: expected=${seatSum}, chairs=${chairs.length}`)
    })
  }
}
const pairSummary = pairRunner.finish()

// 4. 主续桌分组、独立单桌、非桌件隔离与落库 ID 重映射。
const groupRunner = createSectionRunner('desk-groups')
function sideTouchComponents(desks, axis) {
  const parent = desks.map((_, index) => index)
  const find = index => parent[index] === index ? index : (parent[index] = find(parent[index]))
  const union = (a, b) => {
    const rootA = find(a), rootB = find(b)
    if (rootA !== rootB) parent[rootB] = rootA
  }
  const boxes = desks.map(desk => rotatedFurnitureFootprint(desk))
  for (let i = 0; i < desks.length; i++) {
    for (let j = i + 1; j < desks.length; j++) {
      const a = boxes[i], b = boxes[j]
      if (Math.abs((((desks[i].rotation - desks[j].rotation) % 180) + 180) % 180) > 0.001) continue
      let touching = false
      if (axis === 'horizontal') {
        const gapX = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w))
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
        touching = gapX <= 1 && overlapY > 1.001
      } else {
        const gapY = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h))
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
        touching = gapY <= 1 && overlapX > 1.001
      }
      if (touching) union(i, j)
    }
  }
  const components = new Map()
  for (let index = 0; index < desks.length; index++) {
    const root = find(index)
    components.set(root, [...(components.get(root) || []), desks[index]])
  }
  return [...components.values()]
}

function assertMainContinuationLayout(zone, proposal, axis, label, requireCabinetAndChairs = false, requireMultiComponent = true) {
  assertValidRuleGeometry(zone, proposal, label)
  const items = proposal.furniture
  const desks = items.filter(isStaffDesk)
  assert.ok(desks.length >= 2, `${label}: 职员桌不足 2 张`)
  assert.ok(items.every(item => item.layoutGroupId === `auto:${zone.id}`), `${label}: 家具未保留 layoutGroupId`)
  const components = sideTouchComponents(desks, axis)
  const byManualGroup = new Map()
  for (const desk of desks.filter(item => item.manualGroupId !== undefined)) {
    byManualGroup.set(desk.manualGroupId, [...(byManualGroup.get(desk.manualGroupId) || []), desk])
  }
  const seenGroupIds = new Set()
  let multiComponents = 0
  for (const component of components) {
    if (component.length === 1) {
      const [single] = component
      assert.equal(single.manualGroupId, undefined, `${label}: 未贴靠其他桌的单桌不应有 manualGroupId`)
      assert.equal(single.manualDeskRole, undefined, `${label}: 未贴靠其他桌的单桌不应有 manualDeskRole`)
      assert.equal(single.manualUnitId, undefined, `${label}: 独立单桌不应有 manualUnitId`)
      continue
    }
    multiComponents++
    const groupIds = new Set(component.map(desk => desk.manualGroupId))
    assert.equal(groupIds.size, 1, `${label}: 贴合排/列未共用同一 manualGroupId`)
    const [groupId] = groupIds
    assert.equal(typeof groupId, 'string')
    assert.ok(!seenGroupIds.has(groupId), `${label}: 同一 manualGroupId 被不同物理排/列共用`)
    seenGroupIds.add(groupId)
    assert.equal(byManualGroup.get(groupId)?.length, component.length, `${label}: 手动组混入非本排/列家具`)
    const mains = component.filter(desk => desk.manualDeskRole === 'main')
    assert.equal(mains.length, 1, `${label}: 每排/列应恰好 1 张主桌，实际 ${mains.length}`)
    assert.ok(component.filter(desk => desk.id !== mains[0].id).every(desk => desk.manualDeskRole === 'continuation'),
      `${label}: 主桌之外的同组桌应全部为 continuation`)
    const sorted = [...component].sort((a, b) => axis === 'horizontal' ? a.x - b.x : a.y - b.y)
    const [expectedMain] = sorted
    assert.equal(mains[0].id, expectedMain.id,
      `${label}: 主桌应为该排/列最${axis === 'horizontal' ? '左(min X)' : '上(min Y)'}侧桌`)
    const otherEnd = sorted.at(-1)
    assert.equal(otherEnd.manualDeskRole, 'continuation')
    assert.equal(canSetManualFurnitureMain(items, otherEnd.id), true, `${label}: 另一端续桌 canSetManualFurnitureMain 应为 true`)
    const switched = withManualFurnitureMain(items, otherEnd.id)
    assert.equal(switched.find(item => item.id === otherEnd.id)?.manualDeskRole, 'main')
    assert.equal(switched.find(item => item.id === expectedMain.id)?.manualDeskRole, 'continuation')
  }
  if (requireMultiComponent) assert.ok(multiComponents > 0, `${label}: 未覆盖到 ≥2 张贴合桌`)
  assert.equal(byManualGroup.size, seenGroupIds.size, `${label}: 存在不符合物理贴合连通分量的手动组`)
  for (const item of items) {
    if (item.furnitureTemplateId === 'chair-office' || item.furnitureTemplateId === 'cabinet-short') {
      assert.equal(item.manualGroupId, undefined, `${label}: ${item.furnitureTemplateId} 不应有 manualGroupId`)
      assert.equal(item.manualDeskRole, undefined, `${label}: ${item.furnitureTemplateId} 不应有 manualDeskRole`)
    }
  }
  if (requireCabinetAndChairs) {
    assert.ok(items.some(item => item.furnitureTemplateId === 'chair-office'), `${label}: 应包含 chair-office`)
    assert.ok(items.some(item => item.furnitureTemplateId === 'cabinet-short'), `${label}: 应包含 cabinet-short`)
  }
}

const groupScenarios = [
  { label: '横排单排一字桌', arrangementLabel: '单排', layoutLabel: '桌岛', orientation: 'horizontal', axis: 'horizontal', w: 12000, h: 9000 },
  { label: '横排对坐对桌', arrangementLabel: '对坐', layoutLabel: '桌岛', orientation: 'horizontal', axis: 'horizontal', w: 12000, h: 9000 },
  { label: '纵排单排一字桌', arrangementLabel: '单排', layoutLabel: '桌岛', orientation: 'vertical', axis: 'vertical', w: 12000, h: 9000 },
  { label: '纵排对坐对桌', arrangementLabel: '对坐', layoutLabel: '桌岛', orientation: 'vertical', axis: 'vertical', w: 12000, h: 9000 },
  { label: '纵排上靠墙(vertical)', arrangementLabel: '单排', layoutLabel: '靠墙', orientation: 'vertical', wallMode: 'first', axis: 'vertical', w: 12000, h: 10000 },
  { label: '纵排下靠墙(vertical)', arrangementLabel: '单排', layoutLabel: '靠墙', orientation: 'vertical', wallMode: 'second', axis: 'vertical', w: 12000, h: 10000 },
  { label: '上靠墙(auto)', arrangementLabel: '单排', layoutLabel: '靠墙', orientation: 'auto', wallMode: 'first', axis: 'vertical', w: 12000, h: 10000 },
  { label: '下靠墙(auto)', arrangementLabel: '单排', layoutLabel: '靠墙', orientation: 'auto', wallMode: 'second', axis: 'vertical', w: 12000, h: 10000 },
]
for (const scenario of groupScenarios) {
  const run = recordPlanFailure(groupRunner, scenario.label, () => runRulePlan('staff', {
    ...scenario, unitId: 'straight', comboLabel: scenario.layoutLabel === '靠墙' ? '工位+椅+柜体' : '工位+椅',
  }))
  if (!run) continue
  for (const tier of run.result.tiers) {
    groupRunner.check(`${scenario.label}/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertMainContinuationLayout(run.zone, tier.proposal, scenario.axis, `${scenario.label}/${tier.tier}`,
        scenario.layoutLabel === '靠墙')
    })
  }
}
for (const scenario of groupScenarios.slice(0, 2)) {
  const run = recordPlanFailure(groupRunner, `${scenario.label}/无椅组合`, () => runRulePlan('staff', {
    ...scenario, unitId: 'straight', comboLabel: '不配置（仅主体家具）',
  }))
  if (!run) continue
  for (const tier of run.result.tiers) {
    groupRunner.check(`${scenario.label}/无椅组合/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertMainContinuationLayout(run.zone, tier.proposal, scenario.axis, `${scenario.label}/无椅/${tier.tier}`)
      if (scenario.arrangementLabel === '对坐') {
        assert.ok(tier.proposal.furniture.filter(isStaffDesk).every(desk => ['desk-four-hidden-desk-only', 'desk-pair-desk-only'].includes(desk.furnitureTemplateId)))
      }
    })
  }
}

const narrowRun = recordPlanFailure(groupRunner, '窄墙独立单桌', () => runRulePlan('staff', {
  unitId: 'straight', arrangementLabel: '单排', layoutLabel: '桌岛', orientation: 'horizontal',
  comboLabel: '不配置（仅主体家具）', w: 2200, h: 9000,
}))
if (narrowRun) {
  for (const tier of narrowRun.result.tiers) {
    groupRunner.check(`窄墙独立单桌/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertMainContinuationLayout(narrowRun.zone, tier.proposal, 'horizontal', `窄墙独立单桌/${tier.tier}`, false, false)
      const desks = tier.proposal.furniture.filter(isStaffDesk)
      assert.ok(desks.length >= 2 && desks.every(desk => desk.manualGroupId === undefined && desk.manualDeskRole === undefined),
        '窄房间单桌列中每张未侧贴桌均应保持独立、无 manualGroupId/manualDeskRole')
    })
  }
}
const targetOneRun = recordPlanFailure(groupRunner, '目标仅 1 张独立单桌', () => runRulePlan('staff', {
  unitId: 'straight', arrangementLabel: '单排', layoutLabel: '桌岛', orientation: 'horizontal',
  comboLabel: '工位+椅', capacityMode: 'CUSTOM', capacityValue: 1, w: 10000, h: 8000,
}))
if (targetOneRun) {
  for (const tier of targetOneRun.result.tiers) {
    groupRunner.check(`目标仅 1 张独立单桌/${tier.tier}`, () => {
      assert.ok(tier.available, `方案不可用: ${tier.problem}`)
      assertValidRuleGeometry(targetOneRun.zone, tier.proposal, `目标 1 工位/${tier.tier}`)
      const desks = tier.proposal.furniture.filter(isStaffDesk)
      assert.equal(desks.length, 1)
      assert.equal(desks[0].manualGroupId, undefined)
      assert.equal(desks[0].manualDeskRole, undefined)
    })
  }
}

const makeDeskItem = (id, x, y, rotation = 0, templateId = 'desk-straight-desk-only', w = 1400, h = 700) => ({
  id, kind: 'furniture', zoneId: 'ROOM', productId: '', x, y, w, h, rotation,
  furnitureTemplateId: templateId, label: furnitureById.get(templateId)?.name || templateId,
  layoutGroupId: 'auto:ROOM', layoutRole: 'primary', layoutConfirmed: false,
})
const fixture = [
  makeDeskItem('H3', 3800, 1000), makeDeskItem('H1', 1000, 1000), makeDeskItem('H2', 2400, 1000),
  makeDeskItem('V3', 6000, 4800, 90), makeDeskItem('V1', 6000, 2000, 90), makeDeskItem('V2', 6000, 3400, 90),
  makeDeskItem('SOLO', 10500, 1000),
  makeDeskItem('CHAIR', 2400, 1700, 0, 'chair-office', 550, 580),
  makeDeskItem('CAB', 1000, 1700, 0, 'cabinet-short', 1200, 450),
]
fixture[7].layoutRole = 'seat'
const fixtureSnapshot = structuredClone(fixture)
const groupedFixture = assignAutoLayoutDeskGroups(fixture)
const byFixtureId = new Map(groupedFixture.map(item => [item.id, item]))

groupRunner.check('assignAutoLayoutDeskGroups/横排乱序输入主桌取 min X 且可切主续', () => {
  assert.equal(new Set(['H1', 'H2', 'H3'].map(id => byFixtureId.get(id).manualGroupId)).size, 1)
  assert.ok(byFixtureId.get('H1').manualGroupId)
  assert.equal(byFixtureId.get('H1').manualDeskRole, 'main')
  assert.ok(['H2', 'H3'].every(id => byFixtureId.get(id).manualDeskRole === 'continuation'))
  assert.equal(canSetManualFurnitureMain(groupedFixture, 'H3'), true)
  const switched = withManualFurnitureMain(groupedFixture, 'H3')
  assert.equal(switched.find(item => item.id === 'H3').manualDeskRole, 'main')
  assert.equal(switched.find(item => item.id === 'H1').manualDeskRole, 'continuation')
})
groupRunner.check('assignAutoLayoutDeskGroups/纵排乱序输入主桌取 min Y', () => {
  assert.equal(new Set(['V1', 'V2', 'V3'].map(id => byFixtureId.get(id).manualGroupId)).size, 1)
  assert.ok(byFixtureId.get('V1').manualGroupId)
  assert.notEqual(byFixtureId.get('V1').manualGroupId, byFixtureId.get('H1').manualGroupId)
  assert.equal(byFixtureId.get('V1').manualDeskRole, 'main')
  assert.ok(['V2', 'V3'].every(id => byFixtureId.get(id).manualDeskRole === 'continuation'))
})
groupRunner.check('assignAutoLayoutDeskGroups/不修改输入、独立单桌与椅柜脱组、layoutGroupId 保留', () => {
  assert.deepEqual(fixture, fixtureSnapshot, 'assignAutoLayoutDeskGroups 不得原地修改输入')
  assert.equal(groupedFixture.length, fixture.length)
  for (const original of fixture) {
    const output = byFixtureId.get(original.id)
    assert.equal(output.layoutGroupId, 'auto:ROOM')
    assert.equal(original.x, output.x, '分组不应改写坐标')
    assert.equal(original.y, output.y)
  }
  for (const id of ['SOLO', 'CHAIR', 'CAB']) {
    assert.equal(byFixtureId.get(id).manualGroupId, undefined, `${id} 不应有 manualGroupId`)
    assert.equal(byFixtureId.get(id).manualDeskRole, undefined, `${id} 不应有 manualDeskRole`)
    assert.equal(byFixtureId.get(id).manualUnitId, undefined, `${id} 不应有 manualUnitId`)
    assert.equal(byFixtureId.get(id).manualParentId, undefined, `${id} 不应有 manualParentId`)
  }
  assert.deepEqual(fixture.map(item => item.manualGroupId), fixture.map(() => undefined), '输入对象不得被原地写入 manualGroupId')
})

function verifyRekeyMapping(source, rekeyed) {
  const oldIds = new Set(source.map(item => item.id))
  const oldGroupIds = new Set(source.map(item => item.manualGroupId).filter(Boolean))
  const oldUnitIds = new Set(source.map(item => item.manualUnitId).filter(Boolean))
  const oldTokens = new Set([...oldIds, ...oldGroupIds, ...oldUnitIds])
  const newIds = new Set(rekeyed.map(item => item.id))
  assert.equal(rekeyed.length, source.length)
  assert.equal(newIds.size, source.length, '重映射后的家具 ID 不唯一')
  const oldIdToNewId = new Map(source.map((item, index) => [item.id, rekeyed[index].id]))
  const groupMap = new Map(), unitMap = new Map()
  for (let index = 0; index < source.length; index++) {
    const before = source[index], after = rekeyed[index]
    assert.notEqual(after.id, before.id)
    assert.ok(!oldIds.has(after.id), `新家具 ID 残留旧 ID: ${after.id}`)
    assert.equal(after.layoutGroupId, before.layoutGroupId)
    for (const [field, map] of [['manualGroupId', groupMap], ['manualUnitId', unitMap]]) {
      if (before[field]) {
        const value = after[field]
        assert.equal(typeof value, 'string', `${field} 应重映射为非空新 ID`)
        assert.ok(value !== before[field] && !oldTokens.has(value), `${field} 残留旧 ID`)
        if (map.has(before[field])) assert.equal(map.get(before[field]), value, `${field} 同一旧 ID 映射不一致`)
        else map.set(before[field], value)
      } else {
        assert.equal(after[field], undefined, `${field} 原缺省应保持 undefined`)
      }
    }
    if (before.manualParentId) {
      assert.ok(oldIds.has(before.manualParentId), '测试输入中的 manualParentId 应指向组内家具')
      assert.equal(after.manualParentId, oldIdToNewId.get(before.manualParentId), 'manualParentId 未映射到重映射后的父桌 ID')
      assert.ok(newIds.has(after.manualParentId), 'manualParentId 断链')
      assert.notEqual(after.manualParentId, before.manualParentId)
      assert.equal(after.manualParentAnchorId, before.manualParentAnchorId)
    } else {
      assert.equal(after.manualParentId, undefined)
    }
  }
  assert.equal(groupMap.size, oldGroupIds.size)
  assert.equal(new Set(groupMap.values()).size, oldGroupIds.size, '不同旧 manualGroupId 映射到了相同新 ID')
  assert.equal(unitMap.size, oldUnitIds.size)
  assert.equal(new Set(unitMap.values()).size, oldUnitIds.size, '不同旧 manualUnitId 映射到了相同新 ID')
  const newReferences = rekeyed.flatMap(item => [item.id, item.manualGroupId, item.manualUnitId, item.manualParentId].filter(Boolean))
  assert.ok(newReferences.every(value => !oldTokens.has(value)), '重映射结果存在旧 ID 残留')
}

for (const [axis, orientation] of [['horizontal', 'horizontal'], ['vertical', 'vertical']]) {
  const labelBase = `rekeyAppliedProposalFurniture/${axis}`
  const run = recordPlanFailure(groupRunner, labelBase, () => runRulePlan('staff', {
    unitId: 'straight', arrangementLabel: '单排', layoutLabel: '桌岛', orientation,
    comboLabel: '工位+椅+柜体', w: 12000, h: 9000,
  }))
  if (!run) continue
  const standard = run.result.tiers.find(tier => tier.tier === 'standard')
  groupRunner.check(`${labelBase}/前置标准档含多组与主父子链`, () => {
    assert.ok(standard?.available, `标准档不可用: ${standard?.problem}`)
    assert.ok(new Set(standard.proposal.furniture.map(item => item.manualGroupId).filter(Boolean)).size >= 2)
    assert.ok(standard.proposal.furniture.some(item => item.manualParentId))
  })
  if (!standard?.available) continue
  const source = standard.proposal.furniture
  const sourceSnapshot = structuredClone(source)
  const oldTokens = new Set(source.flatMap(item => [item.id, item.manualGroupId, item.manualUnitId, item.manualParentId].filter(Boolean)))
  let serial = 0
  const generatedIds = new Set()
  const idFactory = (prefix) => {
    let id
    do { id = `saved-${prefix}-${++serial}` } while (oldTokens.has(id) || generatedIds.has(id))
    generatedIds.add(id)
    return id
  }
  const rekeyed = rekeyAppliedProposalFurniture(source, idFactory)
  groupRunner.check(`${labelBase}/ID、manualGroupId、manualUnitId、manualParentId 全新无残留无断链`, () => {
    assert.deepEqual(source, sourceSnapshot, 'rekeyAppliedProposalFurniture 不得原地修改输入')
    assert.ok(generatedIds.size >= new Set(rekeyed.map(item => item.id)).size, 'idFactory 应被用于生成新家具 ID')
    verifyRekeyMapping(source, rekeyed)
  })
  groupRunner.check(`${labelBase}/重映射后 canSet 与 withManualFurnitureMain 成功切主桌`, () => {
    const groups = new Map()
    for (const item of rekeyed.filter(item => item.manualGroupId)) {
      groups.set(item.manualGroupId, [...(groups.get(item.manualGroupId) || []), item])
    }
    let switchedGroups = 0
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const candidate = [...group].sort((a, b) => axis === 'horizontal' ? b.x - a.x : b.y - a.y)[0]
      assert.equal(canSetManualFurnitureMain(rekeyed, candidate.id), true, '另一端续桌在重映射后不可改选主桌')
      const switched = withManualFurnitureMain(rekeyed, candidate.id)
      assert.equal(switched.find(item => item.id === candidate.id)?.manualDeskRole, 'main')
      assert.equal(switched.filter(item => item.manualGroupId === candidate.manualGroupId && item.manualDeskRole === 'main').length, 1)
      for (const item of rekeyed) {
        const next = switched.find(entry => entry.id === item.id)
        assert.ok(next, '切换主桌后家具丢失')
        assert.equal(next.manualGroupId, item.manualGroupId)
        assert.equal(next.manualUnitId, item.manualUnitId)
        assert.equal(next.manualParentId, item.manualParentId)
      }
      switchedGroups++
    }
    assert.ok(switchedGroups >= 2, '重映射后应至少在多个贴合桌组上成功切换主桌')
  })
}
const groupSummary = groupRunner.finish()

const extendedSummaries = [orientationSummary, wallSummary, pairSummary, groupSummary]
const extendedCases = extendedSummaries.reduce((sum, item) => sum + item.cases, 0)
const extendedPassed = extendedSummaries.reduce((sum, item) => sum + item.passed, 0)
const extendedFailed = extendedSummaries.reduce((sum, item) => sum + item.failed, 0)
console.log(`rule layout extended summary: cases=${extendedCases}, passed=${extendedPassed}, failed=${extendedFailed}, planCalls=${extendedPlanCalls}, proposals=${extendedProposalsChecked}, totalElapsed=${Math.round(performance.now() - startedAt)}ms`)
for (const failure of failures.slice(0, 80)) console.log('FAIL', failure)
assert.equal(failures.length, 0, 'all rule layout matrix and extended rule checks pass')
console.log('ok')
