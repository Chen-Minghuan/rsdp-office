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
const { facilityLabel, facilityShape, facilityFootprintRing, facilityClearanceRing, facilityProblem, facilityLayoutHints, sanitizeFacilities, migrateLegacyPointOutlets, scaleOutletRectMm, isOutletKind, FACILITY_POINT_MARKER_MM, FACILITY_POINT_MARKER_MIN_MM, FACILITY_POINT_MARKER_MAX_MM } = facilities
const { zoneMeasurements } = await import(await load(new URL('../app/utils/spatial/review.ts', import.meta.url)))

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
const world = (ring) => ring.map(([x, y]) => [x, -y])
const makeZone = (polygon, extra = {}) => ({ id: 'ROOM-1', kind: 'zone', name: '测试空间', reviewUnit: 'mm', polygon, obstacles: [], ...extra })
const makeFacility = (kind, canvasPoints, extra = {}) => ({
  facilityId: extra.facilityId || 'F1', kind, spaceId: 'ROOM-1',
  shape: facilityShape(kind), pointsMm: canvasPoints.map(([x, y]) => [x, -y]),
  visible: extra.visible !== false, source: 'MANUAL', ...extra,
})
const room = rect(0, 0, 9000, 6000)

// 1. 类型语义：点位型/线型/占用型分类与标签。
{
  assert.equal(facilityShape('POWER_OUTLET'), 'polygon', '电源点位复用电箱的占地矩形')
  assert.equal(facilityShape('DATA_OUTLET'), 'polygon', '弱电点位复用电箱的占地矩形')
  assert.equal(facilityShape('SKIRTING'), 'polyline')
  assert.equal(facilityShape('FIRE_FACILITY'), 'polygon')
  assert.equal(facilityShape('ELECTRICAL_BOX'), 'polygon')
  assert.equal(facilityLabel('FIRE_FACILITY'), '消防设备')
  assert.equal(facilityLabel('POWER_OUTLET'), '电源插座', '历史未区分安装位置的插座使用通用名称')
  assert.equal(facilityLabel('POWER_OUTLET', 'floor'), '地插')
  assert.equal(facilityLabel('POWER_OUTLET', 'wall'), '墙插')
  assert.equal(facilityLabel('DATA_OUTLET'), '弱电', '默认标注不带「点位」后缀')
}

// 2. 占地：电源/弱电与电箱一致用自身矩形轮廓；旧单点数据仍按标记尺寸渲染；线型无占地。
{
  const zone = makeZone(room)
  const outlet = makeFacility('POWER_OUTLET', rect(1000, 1000, 200, 150))
  assert.deepEqual(facilityFootprintRing(zone, outlet), rect(1000, 1000, 200, 150), '占地型点位使用自身轮廓')
  const legacySized = { ...makeFacility('POWER_OUTLET', [[1000, 1000]]), shape: 'point', sizeMm: { widthMm: 300, depthMm: 120 } }
  const legacyFootprint = facilityFootprintRing(zone, legacySized)
  assert.equal(Math.max(...legacyFootprint.map(p => p[0])) - Math.min(...legacyFootprint.map(p => p[0])), 300, '旧单点按 sizeMm 渲染')
  const legacyDefault = facilityFootprintRing(zone, { ...makeFacility('POWER_OUTLET', [[1000, 1000]]), shape: 'point' })
  assert.equal(Math.max(...legacyDefault.map(p => p[0])) - Math.min(...legacyDefault.map(p => p[0])), FACILITY_POINT_MARKER_MM, '旧单点缺省按默认标记尺寸')
  const skirting = makeFacility('SKIRTING', [[0, 100], [5000, 100]])
  assert.equal(facilityFootprintRing(zone, skirting), null, 'polyline has no footprint')
}

// 3. 操作净空：仅占用型 + 人工 clearanceMm 生效；包围盒外扩；缺省无净空环。
{
  const zone = makeZone(room)
  const fire = makeFacility('FIRE_FACILITY', rect(1000, 1000, 800, 600))
  assert.deepEqual(facilityClearanceRing(zone, fire), rect(700, 700, 1400, 1200), '消防设备显示缺省 300 mm 参考范围')
  const withClearance = makeFacility('FIRE_FACILITY', rect(1000, 1000, 800, 600), { clearanceMm: 900 })
  const ring = facilityClearanceRing(zone, withClearance)
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1])
  assert.deepEqual([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], [100, 100, 2700, 2500], 'bbox expanded by clearance')
}

// 4. 校验：点数/形状不符、自交、出空间范围。
{
  const zone = makeZone(room)
  assert.match(facilityProblem(zone, makeFacility('POWER_OUTLET', [[1, 1], [2, 2]])), /至少需要三个顶点/)
  assert.match(facilityProblem(zone, makeFacility('SKIRTING', [[1, 1]])), /至少需要两个点/)
  const bowtie = makeFacility('FIRE_FACILITY', [[1000, 1000], [3000, 3000], [3000, 1000], [1000, 3000]])
  assert.match(facilityProblem(zone, bowtie), /自交/)
  assert.match(facilityProblem(zone, makeFacility('DATA_OUTLET', rect(20000, 20000, 150, 150))), /未与所属空间相交/)
  assert.equal(FACILITY_POINT_MARKER_MIN_MM, 50)
  assert.equal(FACILITY_POINT_MARKER_MAX_MM, 600)
  assert.match(facilityProblem(zone, makeFacility('POWER_OUTLET', rect(1000, 1000, 49, 150))), /50.*600/, '电源点位占地边长下限')
  assert.match(facilityProblem(zone, makeFacility('DATA_OUTLET', rect(1000, 1000, 150, 601))), /50.*600/, '弱电点位占地边长上限')
  assert.equal(facilityProblem(zone, makeFacility('POWER_OUTLET', rect(1000, 1000, 50, 600))), null)
  assert.equal(facilityProblem(zone, makeFacility('ELECTRICAL_BOX', rect(1000, 1000, 2000, 1500))), null, '电箱等占用型不受点位边长限制')
  assert.equal(facilityProblem(zone, makeFacility('FIRE_FACILITY', rect(1000, 1000, 800, 600))), null)
  assert.equal(facilityProblem(zone, makeFacility('SKIRTING', [[0, 100], [5000, 100]])), null)
}

// 5. 排版提示（全部提示级）：占用型压占提示、未标注净空注明「仅提示」、点位遮挡提示、线型不逐件提示、隐藏设施不提示。
{
  const zone = makeZone(room, {
    facilities: [
      makeFacility('FIRE_FACILITY', rect(1000, 1000, 800, 600), { facilityId: 'FIRE', name: '消防箱' }),
      makeFacility('ELECTRICAL_BOX', rect(5000, 1000, 500, 400), { facilityId: 'BOX', clearanceMm: 800 }),
      makeFacility('POWER_OUTLET', rect(6900, 900, 200, 200), { facilityId: 'PWR' }),
      makeFacility('SKIRTING', [[0, 5900], [9000, 5900]], { facilityId: 'SKIRT' }),
      makeFacility('DATA_OUTLET', rect(7800, 4800, 150, 150), { facilityId: 'HIDDEN', visible: false }),
    ],
  })
  const targets = [
    { id: 'T1', label: '职员桌', ring: rect(900, 900, 1200, 600) },
    { id: 'T2', label: '书柜', ring: rect(4500, 900, 900, 400) },
    { id: 'T3', label: '沙发', ring: rect(6900, 900, 1500, 700) },
    { id: 'T4', label: '茶几', ring: rect(7800, 4800, 800, 500) },
    { id: 'T5', label: '隔断', ring: rect(100, 5600, 800, 300) },
  ]
  const hints = facilityLayoutHints(zone, targets)
  const fire = hints.find(h => h.facilityId === 'FIRE' && h.targetId === 'T1')
  assert.ok(fire, 'furniture over fire facility flagged')
  assert.match(fire.message, /默认参考范围 300mm/, '缺省消防范围标为参考值')
  assert.match(fire.message, /消防箱/)
  const box = hints.find(h => h.facilityId === 'BOX' && h.targetId === 'T2')
  assert.ok(box, 'furniture within manual clearance flagged')
  assert.match(box.message, /800mm/, 'manual clearance value quoted')
  const pwr = hints.find(h => h.facilityId === 'PWR' && h.targetId === 'T3')
  assert.ok(pwr, 'furniture covering outlet flagged')
  assert.match(pwr.message, /遮挡/)
  assert.ok(!hints.some(h => h.facilityId === 'SKIRT'), 'skirting never produces per-item hints')
  assert.ok(!hints.some(h => h.facilityId === 'HIDDEN'), 'hidden facility produces no hints')
  assert.ok(!hints.some(h => h.targetId === 'T4' && h.facilityId !== 'HIDDEN'), 'unrelated furniture not flagged')
}

// 6. 净面积不受影响：设施不算 excludesFloorArea 障碍，zoneMeasurements 口径不变。
{
  const zone = makeZone(room, { facilities: [makeFacility('FIRE_FACILITY', rect(1000, 1000, 800, 600))] })
  const measurements = zoneMeasurements(zone)
  assert.equal(measurements.area, measurements.boundaryArea, 'facilities never deduct floor area')
}

// 7. sanitize：旧数据缺字段 → []；未知 kind/形状点数不符跳过；clearanceMm 非正数清除；source 白名单。
{
  assert.deepEqual(sanitizeFacilities('ROOM-1', undefined), [])
  assert.deepEqual(sanitizeFacilities('ROOM-1', [{ facilityId: 'X', kind: 'COLUMN', pointsMm: [[0, 0]] }]), [])
  assert.deepEqual(sanitizeFacilities('ROOM-1', [{ facilityId: 'X', kind: 'POWER_OUTLET', pointsMm: [[0, 0], [1, 1]] }]), [])
  const cleaned = sanitizeFacilities('ROOM-1', [
    { facilityId: 'A', kind: 'FIRE_FACILITY', pointsMm: world(rect(0, 0, 100, 100)), clearanceMm: -5, source: 'HACKED', name: '消火栓' },
  ])
  assert.equal(cleaned.length, 1)
  assert.equal(cleaned[0].clearanceMm, undefined, 'non-positive clearance dropped')
  assert.equal(cleaned[0].source, 'MANUAL', 'unknown source falls back')
  assert.equal(cleaned[0].name, '消火栓')
  assert.equal(cleaned[0].shape, 'polygon', 'shape derived from kind')
  // 旧单点点位迁移为以点为中心的小矩形；沿用当时合法标记尺寸；超范围回退默认；新版四点数据原样保留。
  const migrated = sanitizeFacilities('ROOM-1', [{ facilityId: 'P1', kind: 'POWER_OUTLET', pointsMm: [[1000, -1000]] }])[0]
  assert.equal(migrated.shape, 'polygon', '旧单点迁移为占地矩形')
  assert.equal(migrated.pointsMm.length, 4)
  assert.equal(Math.max(...migrated.pointsMm.map(p => p[0])) - Math.min(...migrated.pointsMm.map(p => p[0])), FACILITY_POINT_MARKER_MM, '缺省迁移为默认标记尺寸')
  assert.equal(migrated.sizeMm, undefined, '迁移后尺寸由轮廓表达')
  const migratedSized = sanitizeFacilities('ROOM-1', [{ facilityId: 'P2', kind: 'DATA_OUTLET', pointsMm: [[1000, -1000]], sizeMm: { widthMm: 300, depthMm: 120 } }])[0]
  assert.equal(Math.max(...migratedSized.pointsMm.map(p => p[0])) - Math.min(...migratedSized.pointsMm.map(p => p[0])), 300, '沿用当时标记宽度')
  assert.equal(Math.max(...migratedSized.pointsMm.map(p => p[1])) - Math.min(...migratedSized.pointsMm.map(p => p[1])), 120, '沿用当时标记深度')
  const migratedOversize = sanitizeFacilities('ROOM-1', [{ facilityId: 'P3', kind: 'POWER_OUTLET', pointsMm: [[100, -100]], sizeMm: { widthMm: 5000, depthMm: 150 } }])[0]
  assert.equal(Math.max(...migratedOversize.pointsMm.map(p => p[0])) - Math.min(...migratedOversize.pointsMm.map(p => p[0])), FACILITY_POINT_MARKER_MM, '超范围旧尺寸回退默认')
  const kept = sanitizeFacilities('ROOM-1', [{ facilityId: 'P4', kind: 'POWER_OUTLET', pointsMm: world(rect(1000, 1000, 200, 200)) }])[0]
  assert.equal(kept.pointsMm.length, 4, '新版占地矩形原样保留')
  assert.equal(kept.shape, 'polygon')
}

console.log('layout-facilities: 10 groups of assertions passed')

// 8. 点位等比缩放：锚定对角、两轴同比例、50–600mm 钳制、非矩形返回 null。
{
  assert.equal(isOutletKind('POWER_OUTLET'), true)
  assert.equal(isOutletKind('DATA_OUTLET'), true)
  assert.equal(isOutletKind('ELECTRICAL_BOX'), false)
  const worldRect = [[1000, -1000], [1200, -1000], [1200, -1150], [1000, -1150]] // 200×150，Y 向上
  const scaled = scaleOutletRectMm(worldRect, 2, [1400, -1450])
  assert.ok(scaled, '矩形可缩放')
  const w = Math.abs(scaled[2][0] - scaled[0][0]), h = Math.abs(scaled[2][1] - scaled[0][1])
  assert.ok(Math.abs(w / h - 200 / 150) < 1e-6, '等比缩放保持宽高比')
  assert.deepEqual(scaled[0], worldRect[0], '锚定被拖角的对角不动')
  const grow = scaleOutletRectMm(worldRect, 2, [1400, -1450])
  assert.ok(Math.abs(grow[2][0] - 1000) > 200, '向外拖放大')
  const shrink = scaleOutletRectMm(worldRect, 2, [1050, -1037.5])
  assert.ok(Math.abs(shrink[2][0] - 1000) < 200, '向内拖缩小')
  const maxed = scaleOutletRectMm(worldRect, 2, [99999, -99999])
  assert.ok(Math.abs(maxed[2][0] - maxed[0][0]) <= FACILITY_POINT_MARKER_MAX_MM + 1e-6, '放大钳制在上限')
  assert.ok(Math.abs(maxed[2][1] - maxed[0][1]) <= FACILITY_POINT_MARKER_MAX_MM + 1e-6, '两轴都不超上限')
  const mined = scaleOutletRectMm(worldRect, 2, [1000, -1000])
  assert.ok(Math.abs(mined[2][0] - mined[0][0]) >= FACILITY_POINT_MARKER_MIN_MM - 1e-6, '缩小钳制在下限')
  assert.ok(Math.abs(mined[2][1] - mined[0][1]) >= FACILITY_POINT_MARKER_MIN_MM - 1e-6, '两轴都不低于下限')
  assert.equal(scaleOutletRectMm([[1, 1], [2, 2]], 0, [3, 3]), null, '非四顶点矩形不缩放')
}

// 9. 旋转矩形（rotateZone 后设施随轮廓倾斜）：校验与缩放按实际边长，不按轴对齐包围盒（PR #41 评审）。
{
  const zone = makeZone(room)
  const rotate45 = (ring) => {
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length
    const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length
    const cos = Math.SQRT1_2, sin = Math.SQRT1_2
    return ring.map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos])
  }
  // 500×500 旋转 45°：包围盒约 707，但实际边长 500，必须通过校验
  assert.equal(facilityProblem(zone, makeFacility('POWER_OUTLET', rotate45(rect(1000, 1000, 500, 500)))), null, '旋转后按实际边长校验，不按包围盒误判')
  // 700×700 旋转 45°：实际边长 700 超上限，仍须拒绝
  assert.match(facilityProblem(zone, makeFacility('DATA_OUTLET', rotate45(rect(1000, 1000, 700, 700)))), /50.*600/, '旋转后实际边长超限仍拒绝')
  // 200×200 旋转 45°（世界坐标）：角点等比缩放可用，锚定对角
  const worldRotated = rotate45(rect(1000, 1000, 200, 200)).map(([x, y]) => [x, -y])
  const anchor = worldRotated[0]
  const start = worldRotated[2]
  const target = [anchor[0] + (start[0] - anchor[0]) * 1.5, anchor[1] + (start[1] - anchor[1]) * 1.5]
  const scaled = scaleOutletRectMm(worldRotated, 2, target)
  assert.ok(scaled, '旋转矩形可拖角缩放（对角线轴分量为零也不退化）')
  assert.deepEqual(scaled[0], anchor, '旋转缩放仍锚定对角')
  const edge = (ring, a, b) => Math.hypot(ring[b][0] - ring[a][0], ring[b][1] - ring[a][1])
  assert.ok(Math.abs(edge(scaled, 0, 1) - 300) < 1e-6 && Math.abs(edge(scaled, 1, 2) - 300) < 1e-6, '按 1.5 倍等比放大到 300×300')
  // 钳制按实际边长：猛拖放大 → 边长钳到 600；缩到锚点 → 钳到 50
  const maxed = scaleOutletRectMm(worldRotated, 2, [anchor[0] + 99999, anchor[1] + 99999])
  assert.ok(Math.abs(edge(maxed, 0, 1) - 600) < 1e-6 && Math.abs(edge(maxed, 1, 2) - 600) < 1e-6, '放大钳制按实际边长 600')
  const mined = scaleOutletRectMm(worldRotated, 2, anchor)
  assert.ok(Math.abs(edge(mined, 0, 1) - 50) < 1e-6 && Math.abs(edge(mined, 1, 2) - 50) < 1e-6, '缩小钳制按实际边长 50')
}

// 10. 读取流程迁移（PR #41 评审：sanitize 此前无调用方，旧单点点位加载后无角点手柄）。
{
  const legacyZone = { id: 'Z-LEGACY', kind: 'zone', name: '旧空间', reviewUnit: 'mm', polygon: room,
    facilities: [
      { facilityId: 'OLD-P', kind: 'POWER_OUTLET', spaceId: 'Z-LEGACY', shape: 'point', pointsMm: [[1000, -1000]], sizeMm: { widthMm: 300, depthMm: 120 }, visible: true, source: 'MANUAL' },
      { facilityId: 'NEW-P', kind: 'DATA_OUTLET', spaceId: 'Z-LEGACY', shape: 'polygon', pointsMm: world(rect(2000, 2000, 150, 150)), visible: true, source: 'MANUAL' },
      { facilityId: 'SKIRT', kind: 'SKIRTING', spaceId: 'Z-LEGACY', shape: 'polyline', pointsMm: [[0, -100], [5000, -100]], visible: true, source: 'MANUAL' },
    ] }
  const freshZone = { id: 'Z-FRESH', kind: 'zone', name: '新空间', reviewUnit: 'mm', polygon: room,
    facilities: [{ facilityId: 'FRESH-P', kind: 'POWER_OUTLET', spaceId: 'Z-FRESH', shape: 'polygon', pointsMm: world(rect(500, 500, 200, 200)), visible: true, source: 'MANUAL' }] }
  const noFacilityZone = { id: 'Z-NONE', kind: 'zone', name: '无设施', reviewUnit: 'mm', polygon: room }
  const objects = [legacyZone, freshZone, noFacilityZone]
  const migrated = migrateLegacyPointOutlets(objects)
  assert.deepEqual(migrated, ['Z-LEGACY'], '只报告发生迁移的空间')
  const oldOutlet = legacyZone.facilities.find(f => f.facilityId === 'OLD-P')
  assert.equal(oldOutlet.shape, 'polygon', '旧单点加载即迁移为占地矩形')
  assert.equal(oldOutlet.pointsMm.length, 4)
  assert.equal(Math.max(...oldOutlet.pointsMm.map(p => p[0])) - Math.min(...oldOutlet.pointsMm.map(p => p[0])), 300, '沿用旧标记宽度')
  assert.equal(Math.max(...oldOutlet.pointsMm.map(p => p[1])) - Math.min(...oldOutlet.pointsMm.map(p => p[1])), 120, '沿用旧标记深度')
  assert.equal(legacyZone.facilities.find(f => f.facilityId === 'NEW-P').pointsMm.length, 4, '新版矩形不受影响')
  assert.equal(legacyZone.facilities.find(f => f.facilityId === 'SKIRT').pointsMm.length, 2, '踢脚线不受影响')
  assert.equal(freshZone.facilities[0].pointsMm.length, 4, '全新数据不受影响')
  assert.deepEqual(migrateLegacyPointOutlets(objects), [], '迁移幂等，二次执行为空')
}
