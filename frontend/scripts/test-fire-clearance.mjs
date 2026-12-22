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

const facilities = await import(await load(new URL('../app/utils/spatial/facilities.ts', import.meta.url)))
const fire = await import(await load(new URL('../app/utils/spatial/fireClearance.ts', import.meta.url)))
const placement = await import(await load(new URL('../app/utils/officeManualPlacement.ts', import.meta.url)))
const autoLayout = await import(await load(new URL('../app/utils/officeAutoLayout.ts', import.meta.url)))
const planning = await import(await load(new URL('../app/utils/layoutPlanning.ts', import.meta.url)))
const { furnitureById } = await import(await load(new URL('../app/utils/manualFurniture.ts', import.meta.url)))

const { facilityShape, facilityLayoutHints, fireClearanceState, fireClearanceStatusText, isConfirmedFireClearance, sanitizeFacilities, facilityClearanceRing } = facilities
const { isFireClearanceRestrictedFurniture, confirmedFireClearanceRegions, fireClearanceBindingSignature } = fire
const { officePlacementHardProblem } = placement
const { planOfficeFurniture } = autoLayout

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
const world = ring => ring.map(([x, y]) => [x, -y])
const makeZone = (polygon, extra = {}) => ({ id: 'ROOM-1', kind: 'zone', name: '测试空间', reviewUnit: 'mm', polygon, obstacles: [], ...extra })
const makeFire = (canvasPoints, extra = {}) => ({
  facilityId: extra.facilityId || 'FIRE-1', kind: 'FIRE_FACILITY', spaceId: 'ROOM-1',
  shape: 'polygon', pointsMm: world(canvasPoints), visible: extra.visible !== false, source: 'MANUAL', ...extra,
})
const makeFurniture = (id, x, y, extra = {}) => ({
  id, kind: 'furniture', zoneId: 'ROOM-1', productId: '', furnitureTemplateId: 'desk-straight',
  x, y, w: 1200, h: 600, rotation: 0, label: extra.label || '职员桌', ...extra,
})
const zeroSpacing = { wallMm: 0, gapMm: 0, aisleMm: 0 }

// 1. 净空状态：人工确认 / 历史提示型 / 无可信尺寸明确区分，文案不能把默认参考值说成已确认净空。
{
  const zone = makeZone(rect(0, 0, 9000, 6000))
  const noDimension = makeFire(rect(1000, 1000, 800, 600))
  assert.equal(fireClearanceState(noDimension), 'no-dimension')
  assert.match(fireClearanceStatusText(noDimension), /未设置可信净空尺寸/)
  assert.match(fireClearanceStatusText(noDimension), /仅提示/)
  assert.equal(isConfirmedFireClearance(noDimension), false)

  const legacy = makeFire(rect(1000, 1000, 800, 600), { clearanceMm: 900 })
  assert.equal(fireClearanceState(legacy), 'legacy-hint')
  assert.match(fireClearanceStatusText(legacy), /历史提示型/)
  assert.match(fireClearanceStatusText(legacy), /仅提示/)
  assert.equal(isConfirmedFireClearance(legacy), false)

  const confirmed = makeFire(rect(1000, 1000, 800, 600), { clearanceMm: 900, clearanceConfirmed: true })
  assert.equal(fireClearanceState(confirmed), 'confirmed')
  assert.match(fireClearanceStatusText(confirmed), /已确认/)
  assert.match(fireClearanceStatusText(confirmed), /900/)
  assert.match(fireClearanceStatusText(confirmed), /禁放/)
  assert.equal(isConfirmedFireClearance(confirmed), true)

  const invalidConfirmed = makeFire(rect(1000, 1000, 800, 600), { clearanceMm: 0, clearanceConfirmed: true })
  assert.equal(fireClearanceState(invalidConfirmed), 'no-dimension', '已标记确认但缺少可信正数尺寸仍按无可信尺寸处理')
  assert.equal(isConfirmedFireClearance(invalidConfirmed), false)
  assert.deepEqual(facilityClearanceRing(zone, noDimension), rect(700, 700, 1400, 1200), '视觉参考范围仍保留 300mm 默认提示')
}

// 2. 需限制的家具类型：非座椅类受限；座椅（layoutRole=seat / chair 模板 / 座椅类目）允许。
{
  assert.equal(isFireClearanceRestrictedFurniture({ layoutRole: 'primary', furnitureTemplateId: 'desk-straight' }), true)
  assert.equal(isFireClearanceRestrictedFurniture({ furnitureTemplateId: 'table-conference-rect' }), true)
  assert.equal(isFireClearanceRestrictedFurniture({ furnitureTemplateId: 'cabinet-high' }), true)
  assert.equal(isFireClearanceRestrictedFurniture({ furnitureTemplateId: 'sofa-double' }), true)
  assert.equal(isFireClearanceRestrictedFurniture({ layoutRole: 'seat', furnitureTemplateId: 'chair-office' }), false)
  assert.equal(isFireClearanceRestrictedFurniture({ furnitureTemplateId: 'chair-meeting' }), false)
  assert.equal(isFireClearanceRestrictedFurniture({ furnitureTemplateId: 'custom-1', moduleSnapshot: { glyphTemplateId: 'chair-meeting', kind: 'chair', category: '座椅' } }), false)
  assert.equal(isFireClearanceRestrictedFurniture({ moduleSnapshot: { kind: 'chair', category: '座椅' } }), false)
  assert.equal(isFireClearanceRestrictedFurniture({ moduleSnapshot: { kind: 'desk', category: '职员桌' } }), true)
}

// 3. 手动放置入口：同一人工确认净空样本下，受限家具拦截、允许座椅通过；历史/无尺寸只提示不阻断。
{
  const fireConfirmed = makeFire(rect(1000, 1000, 800, 600), { clearanceMm: 900, clearanceConfirmed: true, name: '消防箱' })
  const zone = makeZone(rect(0, 0, 9000, 6000), { facilities: [fireConfirmed] })
  const regions = confirmedFireClearanceRegions(zone)
  assert.equal(regions.length, 1)
  assert.deepEqual(regions[0].ring, rect(100, 100, 2600, 2400), '确认净空环按占地包围盒外扩 clearanceMm')
  const deskInside = makeFurniture('D1', 1000, 1000)
  const problem = officePlacementHardProblem(zone, deskInside, [], zeroSpacing)
  assert.match(problem || '', /消防净空/)
  assert.match(problem || '', /消防箱/)
  assert.match(problem || '', /900/)
  const chairInside = makeFurniture('C1', 1000, 1000, { furnitureTemplateId: 'chair-meeting', layoutRole: 'seat', w: 550, h: 580, label: '会议椅' })
  assert.equal(officePlacementHardProblem(zone, chairInside, [], zeroSpacing), null, '可移动座椅允许进入消防净空')
  const manualChairInside = makeFurniture('C2', 1000, 1000, { furnitureTemplateId: 'chair-office', w: 650, h: 650, label: '办公转椅' })
  assert.equal(officePlacementHardProblem(zone, manualChairInside, [], zeroSpacing), null, '手动摆放座椅按模板识别为允许')
  const deskOutside = makeFurniture('D2', 5000, 4000)
  assert.equal(officePlacementHardProblem(zone, deskOutside, [], zeroSpacing), null)

  const hiddenZone = makeZone(rect(0, 0, 9000, 6000), { facilities: [{ ...fireConfirmed, visible: false }] })
  assert.match(officePlacementHardProblem(hiddenZone, deskInside, [], zeroSpacing) || '', /消防净空/, '显隐只影响渲染，隐藏不解除禁放规则')

  const legacyZone = makeZone(rect(0, 0, 9000, 6000), { facilities: [{ ...fireConfirmed, clearanceConfirmed: undefined }] })
  assert.equal(officePlacementHardProblem(legacyZone, deskInside, [], zeroSpacing), null, '历史提示型标注不硬阻断手动放置')
  const noDimensionZone = makeZone(rect(0, 0, 9000, 6000), { facilities: [makeFire(rect(1000, 1000, 800, 600))] })
  assert.equal(officePlacementHardProblem(noDimensionZone, deskInside, [], zeroSpacing), null, '无可信尺寸不硬阻断手动放置')

  const noDimHints = facilityLayoutHints(noDimensionZone, [{ id: 'D1', label: '职员桌', ring: rect(1000, 1000, 1200, 600) }])
  assert.match(noDimHints[0]?.message || '', /默认参考范围 300mm/)
  assert.match(noDimHints[0]?.message || '', /仅提示/)
  const legacyHints = facilityLayoutHints(legacyZone, [{ id: 'D1', label: '职员桌', ring: rect(1000, 1000, 1200, 600) }])
  assert.match(legacyHints[0]?.message || '', /历史提示型/)
  assert.match(legacyHints[0]?.message || '', /仅提示/)
  const confirmedHints = facilityLayoutHints(zone, [{ id: 'D1', label: '职员桌', ring: rect(1000, 1000, 1200, 600) }])
  assert.match(confirmedHints[0]?.message || '', /已确认消防净空/)
}

// 4. 自动排版入口：确认净空对受限家具作为硬阻挡，不会把桌排进禁放范围；无确认净空不改变自动排版。
{
  const room = rect(0, 0, 6000, 4000)
  const fireConfirmed = makeFire(rect(2400, 1600, 800, 600), { clearanceMm: 900, clearanceConfirmed: true })
  const zone = makeZone(room, { facilities: [fireConfirmed] })
  const clearance = rect(1500, 700, 2600, 2400)
  const spacing = { wallMm: 0, aisleMm: 0, gapMm: 0 }
  const plan = planOfficeFurniture(zone, 1200, 600, 'auto', spacing)
  assert.ok(plan.slots.length > 0, '带确认净空时仍能在可用区域排布')
  const overlapsFire = slot => slot.x < clearance[1][0] && slot.x + slot.w > clearance[0][0] && slot.y < clearance[2][1] && slot.y + slot.h > clearance[0][1]
  assert.ok(!plan.slots.some(overlapsFire), '自动排版的受限家具不得进入已确认消防净空')
  const baseline = planOfficeFurniture(makeZone(room), 1200, 600, 'auto', spacing)
  assert.ok(baseline.slots.length > plan.slots.length, '确认净空样本确应减少可排位置，测试几何有效')

  const legacyZone = makeZone(room, { facilities: [{ ...fireConfirmed, clearanceConfirmed: undefined }] })
  const legacyPlan = planOfficeFurniture(legacyZone, 1200, 600, 'auto', spacing)
  assert.equal(legacyPlan.slots.length, baseline.slots.length, '历史提示型净空不进入自动排版硬阻挡')
}

// 独立座椅在通用居中和网格候选生成时仍可使用净空内的唯一位置。
{
  const zone = makeZone(rect(0, 0, 900, 900), {
    facilities: [makeFire(rect(400, 400, 100, 100), { clearanceMm: 450, clearanceConfirmed: true })],
  })
  for (const presetId of ['general-center', 'general-auto']) {
    const request = {
      widthMm: 650, depthMm: 650, spacing: zeroSpacing, productStyleId: 'general', presetId,
      preferences: planning.defaultLayoutPreferences(),
    }
    const seat = { ...request, module: furnitureById.get('chair-office') }
    const proposal = planning.planLayoutProposal(zone, [], seat)
    const baseline = planning.planLayoutProposal({ ...zone, facilities: [] }, [], seat)
    assert.equal(proposal.problem, null, presetId)
    assert.equal(proposal.furniture.length, 1, presetId)
    assert.deepEqual(proposal.furniture, baseline.furniture, presetId)
    assert.equal(officePlacementHardProblem(zone, proposal.furniture[0], [], zeroSpacing), null, presetId)

    const cabinet = { ...request, module: furnitureById.get('cabinet-mobile') }
    assert.equal(planning.planLayoutProposal({ ...zone, facilities: [] }, [], cabinet).furniture.length, 1, presetId)
    assert.equal(planning.planLayoutProposal(zone, [], cabinet).furniture.length, 0, presetId)
  }
}

// 5. 确认净空变更检测：调整确认净空后签名变化（供 store 失效受影响排版）；显隐不影响绑定签名。
{
  const zone = makeZone(rect(0, 0, 9000, 6000))
  const confirmed = makeFire(rect(1000, 1000, 800, 600), { clearanceMm: 900, clearanceConfirmed: true })
  const signature = fireClearanceBindingSignature(zone, confirmed)
  assert.ok(signature)
  assert.notEqual(fireClearanceBindingSignature(zone, { ...confirmed, clearanceMm: 1200 }), signature, '调整净空值改变绑定签名')
  assert.notEqual(fireClearanceBindingSignature(zone, { ...confirmed, pointsMm: world(rect(1400, 1000, 800, 600)) }), signature, '移动消防设备改变绑定签名')
  assert.equal(fireClearanceBindingSignature(zone, { ...confirmed, visible: false }), signature, '显隐变化不影响绑定签名')
  assert.equal(fireClearanceBindingSignature(zone, { ...confirmed, clearanceConfirmed: undefined }), null)
  assert.equal(fireClearanceBindingSignature(zone, makeFire(rect(1000, 1000, 800, 600))), null)
}

// 6. sanitize 兼容：保留人工确认标记；非消防/无正数净空/非 true 不保留确认标记。
{
  const cleaned = sanitizeFacilities('ROOM-1', [
    { facilityId: 'A', kind: 'FIRE_FACILITY', pointsMm: world(rect(0, 0, 100, 100)), clearanceMm: 900, clearanceConfirmed: true, source: 'MANUAL' },
    { facilityId: 'B', kind: 'FIRE_FACILITY', pointsMm: world(rect(1000, 0, 100, 100)), clearanceMm: 900, clearanceConfirmed: false, source: 'MANUAL' },
    { facilityId: 'C', kind: 'FIRE_FACILITY', pointsMm: world(rect(2000, 0, 100, 100)), clearanceMm: -1, clearanceConfirmed: true, source: 'MANUAL' },
    { facilityId: 'D', kind: 'ELECTRICAL_BOX', pointsMm: world(rect(3000, 0, 100, 100)), clearanceMm: 600, clearanceConfirmed: true, source: 'MANUAL' },
  ])
  assert.equal(cleaned.find(f => f.facilityId === 'A').clearanceConfirmed, true)
  assert.equal(cleaned.find(f => f.facilityId === 'B').clearanceConfirmed, undefined)
  assert.equal(cleaned.find(f => f.facilityId === 'C').clearanceConfirmed, undefined)
  assert.equal(cleaned.find(f => f.facilityId === 'C').clearanceMm, undefined)
  assert.equal(cleaned.find(f => f.facilityId === 'D').clearanceConfirmed, undefined)
}

console.log('fire-clearance: assertions passed')
