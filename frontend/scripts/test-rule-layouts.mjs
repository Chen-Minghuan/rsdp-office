import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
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
const { AUTO_LAYOUT_SPACE_RULES, ruleLayoutOptionsForUnit } = await import(await load(new URL('../app/utils/autoLayoutRules.ts', import.meta.url)))
const { planRuleLayoutTiers } = await import(await load(new URL('../app/utils/autoLayoutRulePlan.ts', import.meta.url)))
const { officeFurnitureFootprintWithinRoom } = await import(await load(new URL('../app/utils/officeManualPlacement.ts', import.meta.url)))
const { furnitureIntersects } = await import(await load(new URL('../app/utils/meetingFurnitureCollision.ts', import.meta.url)))
const { confirmedLayoutProblem } = await import(await load(new URL('../app/utils/layoutPlanning.ts', import.meta.url)))
const { furnitureById, furnitureTemplateShowsSeat } = await import(await load(new URL('../app/utils/manualFurniture.ts', import.meta.url)))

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
console.log('ok')
