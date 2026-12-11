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
const regions = await import(await load(new URL('../app/utils/spatial/layoutRegions.ts', import.meta.url)))
const {
  layoutRegionRing, layoutRegionWorldRing, activeLayoutRegionsForZone, allowedPlacementAreas,
  ringWithinPlacementAreas, layoutRegionProblem, layoutRegionEdgeMeasurements,
  sanitizeLayoutRegions, setPrimaryLayoutRegion, removeLayoutRegion,
  moveLayoutRegion, moveLayoutRegionVertex, resizeLayoutRegionRect, resizeLayoutRegionEllipse, toggleLayoutRegionShape,
  transformLayoutRegionGeometry, layoutRegionControlRing, layoutRegionColor, LAYOUT_REGION_ELLIPSE_SEGMENTS, nextLayoutRegionName, pointInRing,
} = regions

// 画布坐标（毫米场景 Y 向下）矩形环。
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
// LayoutRegion.polygonMm 为 WORLD_MM（Y 向上）：画布环 y 取反。
const world = (ring) => ring.map(([x, y]) => [x, -y])
const makeZone = (polygon, extra = {}) => ({ id: 'ROOM-1', kind: 'zone', name: '测试空间', reviewUnit: 'mm', polygon, obstacles: [], ...extra })
const makeRegion = (canvasRing, extra = {}) => ({
  regionId: extra.regionId || 'R1', spaceId: 'ROOM-1', name: extra.name || '布置区',
  polygonMm: world(canvasRing), isPrimary: !!extra.isPrimary, visible: extra.visible !== false, enabled: extra.enabled !== false,
  ...extra,
})
const areaOf = (ring) => Math.abs(ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
const totalArea = (areas) => areas.reduce((sum, a) => sum + areaOf(a.outer) - a.holes.reduce((s, h) => s + areaOf(h), 0), 0)
const assertPointClose = (actual, expected, message) => {
  assert.ok(Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < 1e-6, `${message}: ${actual} ≠ ${expected}`)
}
const assertRectangle = (ring) => {
  assert.equal(ring.length, 4)
  for (let index = 0; index < 4; index++) {
    const a = ring[index], b = ring[(index + 1) % 4], c = ring[(index + 2) % 4]
    const ab = [b[0] - a[0], b[1] - a[1]], bc = [c[0] - b[0], c[1] - b[1]]
    assert.ok(Math.abs(ab[0] * bc[0] + ab[1] * bc[1]) < 1e-6, '相邻边保持垂直')
  }
}

// 9000×6000 房间（画布坐标原点左上）。
const room = rect(0, 0, 9000, 6000)

// 1. 无布置区 → null（维持旧的全房间行为）；有区但全部停用 → 同样 null。
{
  const zone = makeZone(room)
  assert.equal(allowedPlacementAreas(zone), null, 'no regions → unconstrained')
  assert.equal(ringWithinPlacementAreas(null, rect(-999, -999, 100, 100)), true, 'null areas allow anything')
  zone.layoutRegions = [makeRegion(rect(1000, 1000, 3000, 2000), { enabled: false })]
  assert.equal(allowedPlacementAreas(zone), null, 'all disabled → unconstrained')
  assert.equal(activeLayoutRegionsForZone(zone).length, 0)
}

// 2. 单个矩形区：有效区等于该区；visible=false 不影响计算。
{
  const zone = makeZone(room, { layoutRegions: [makeRegion(rect(1000, 1000, 3000, 2000), { visible: false })] })
  const areas = allowedPlacementAreas(zone)
  assert.equal(areas.length, 1)
  assert.equal(totalArea(areas), 3000 * 2000, 'region area preserved')
  assert.ok(ringWithinPlacementAreas(areas, rect(1100, 1100, 800, 600)), 'furniture inside region allowed')
  assert.ok(!ringWithinPlacementAreas(areas, rect(500, 1100, 800, 600)), 'furniture crossing region edge rejected')
  assert.ok(!ringWithinPlacementAreas(areas, rect(5000, 100, 800, 600)), 'furniture outside region rejected')
}

// 3. 两个不相交区 → 两块有效区，不得合并为矩形包围盒（凹角/负坐标一并覆盖）。
{
  const zone = makeZone(room, {
    layoutRegions: [
      makeRegion(rect(500, 500, 2000, 1500), { regionId: 'RA' }),
      makeRegion(rect(6000, 3000, 2000, 1500), { regionId: 'RB' }),
    ],
  })
  const areas = allowedPlacementAreas(zone)
  assert.equal(areas.length, 2, 'disjoint regions stay disjoint (no bounding-box merge)')
  assert.equal(totalArea(areas), 2 * 2000 * 1500)
  assert.ok(ringWithinPlacementAreas(areas, rect(600, 600, 500, 500)), 'in A allowed')
  assert.ok(ringWithinPlacementAreas(areas, rect(6100, 3100, 500, 500)), 'in B allowed')
  assert.ok(!ringWithinPlacementAreas(areas, rect(4000, 2000, 500, 500)), 'between A and B rejected (bbox would wrongly allow)')
}

// 4. 交叠区并集为一块（L 形）；并集 ∩ 空间仍精确。
{
  const zone = makeZone(room, {
    layoutRegions: [
      makeRegion(rect(1000, 1000, 3000, 2000), { regionId: 'RA' }),
      makeRegion(rect(2000, 2000, 3000, 2000), { regionId: 'RB' }),
    ],
  })
  const areas = allowedPlacementAreas(zone)
  assert.equal(areas.length, 1, 'overlapping regions union into one area')
  assert.equal(totalArea(areas), 3000 * 2000 + 3000 * 2000 - 2000 * 1000, 'union area exact')
}

// 5. 凹多边形（L 形）区：有效区严格遵从多边形，缺口处不可排。
{
  const lShape = [[1000, 1000], [4000, 1000], [4000, 2500], [2500, 2500], [2500, 4000], [1000, 4000]]
  const zone = makeZone(room, { layoutRegions: [makeRegion(lShape)] })
  const areas = allowedPlacementAreas(zone)
  assert.equal(areas.length, 1)
  assert.equal(areas[0].outer.length, 6, 'concave ring preserved, not bbox')
  assert.ok(ringWithinPlacementAreas(areas, rect(1100, 1100, 800, 600)), 'in upper bar allowed')
  assert.ok(!ringWithinPlacementAreas(areas, rect(2600, 2600, 800, 600)), 'in concave notch rejected (bbox would allow)')
}

// 6. 负世界坐标：房间整体在负坐标象限，区域换算一致。
{
  const negRoom = rect(-6000, -4500, 4000, 3000)
  const zone = makeZone(negRoom, { layoutRegions: [makeRegion(rect(-5500, -4000, 2000, 1500))] })
  const areas = allowedPlacementAreas(zone)
  assert.equal(areas.length, 1)
  assert.equal(totalArea(areas), 2000 * 1500)
  assert.ok(ringWithinPlacementAreas(areas, rect(-5400, -3900, 500, 500)))
  assert.ok(!ringWithinPlacementAreas(areas, rect(-1000, -1000, 500, 500)))
}

// 7. 区部分越出空间：有效区被空间轮廓裁剪；layoutRegionProblem 标记越界。
{
  const zone = makeZone(room, { layoutRegions: [makeRegion(rect(8000, 4000, 3000, 3000))] })
  const areas = allowedPlacementAreas(zone)
  assert.equal(totalArea(areas), 1000 * 2000, 'clipped to space outline')
  assert.match(layoutRegionProblem(zone, zone.layoutRegions[0]), /超出空间净轮廓/)
}

// 8. 启用区与空间完全无交集 → 空数组（什么都不可排）。
{
  const zone = makeZone(room, { layoutRegions: [makeRegion(rect(20000, 20000, 1000, 1000))] })
  const areas = allowedPlacementAreas(zone)
  assert.deepEqual(areas, [])
  assert.ok(!ringWithinPlacementAreas(areas, rect(100, 100, 500, 500)))
}

// 9. 自交/退化区：problem 非空；且不进入有效区计算。
{
  const bowtie = [[1000, 1000], [3000, 3000], [3000, 1000], [1000, 3000]]
  const zone = makeZone(room, { layoutRegions: [makeRegion(bowtie), makeRegion(rect(500, 500, 1000, 1000), { regionId: 'OK' })] })
  assert.match(layoutRegionProblem(zone, zone.layoutRegions[0]), /自交/)
  assert.match(layoutRegionProblem(zone, { ...makeRegion([[0, 0], [1, 1]]), polygonMm: [[0, 0], [1, 1]] }), /缺少可核对轮廓|面积过小|顶点/)
  const areas = allowedPlacementAreas(zone)
  assert.equal(areas.length, 1, 'malformed region skipped, valid one kept')
  assert.equal(totalArea(areas), 1000 * 1000)
}

// 10. 边尺寸与距墙量测：3000×2000 区在 (1000,1000)，四边长度与到 9000×6000 房间各墙距离。
{
  const zone = makeZone(room, { layoutRegions: [makeRegion(rect(1000, 1000, 3000, 2000))] })
  const measurements = layoutRegionEdgeMeasurements(zone, zone.layoutRegions[0])
  assert.equal(measurements.length, 4)
  assert.deepEqual(measurements.map(m => Math.round(m.lengthMm)), [3000, 2000, 3000, 2000])
  assert.deepEqual(measurements.map(m => Math.round(m.wallDistanceMm)), [1000, 5000, 3000, 1000], 'top/right/bottom/left wall distances')
}

// 11. sanitize：旧数据缺字段 → []；畸形项跳过；重复 ID 去重；多个主区只留第一个；严禁自动创建。
{
  assert.deepEqual(sanitizeLayoutRegions('ROOM-1', undefined), [])
  assert.deepEqual(sanitizeLayoutRegions('ROOM-1', 'garbage'), [])
  assert.deepEqual(sanitizeLayoutRegions('ROOM-1', [{ noId: true }]), [])
  const raw = [
    { regionId: 'A', polygonMm: world(rect(0, 0, 100, 100)), isPrimary: true },
    { regionId: 'A', polygonMm: world(rect(0, 0, 200, 200)) },
    { regionId: 'B', polygonMm: world(rect(0, 0, 300, 300)), isPrimary: true, visible: false, enabled: false, name: 'B 区' },
  ]
  const cleaned = sanitizeLayoutRegions('ROOM-1', raw)
  assert.equal(cleaned.length, 2, 'duplicate id dropped')
  assert.equal(cleaned.filter(r => r.isPrimary).length, 1, 'single primary enforced')
  assert.equal(cleaned[1].visible, false)
  assert.equal(cleaned[1].enabled, false)
  assert.equal(cleaned[1].name, 'B 区')
  assert.equal(cleaned[0].name, '泡泡图', '缺省名称使用泡泡图')
  assert.equal(cleaned[0].shape, undefined, '旧数据不推断形状')
  const shaped = sanitizeLayoutRegions('ROOM-1', [
    { regionId: 'RECT', polygonMm: world(rect(0, 0, 100, 100)), shape: 'rect', color: '#aabbcc' },
    { regionId: 'POLY', polygonMm: world(rect(200, 0, 100, 100)), shape: 'polygon', color: 'red' },
    { regionId: 'UNKNOWN', polygonMm: world(rect(400, 0, 100, 100)), shape: 'unknown' },
    { regionId: 'ELLIPSE', polygonMm: world(rect(600, 0, 100, 100)), shape: 'ellipse', ellipseBoundsMm: world(rect(600, 0, 100, 100)), color: '#112233' },
    { regionId: 'BAD-ELLIPSE', polygonMm: world(rect(800, 0, 100, 100)), shape: 'ellipse', ellipseBoundsMm: [[0, 0], [1, 0]] },
  ])
  assert.deepEqual(shaped.map(region => region.shape), ['rect', 'polygon', undefined, 'ellipse', undefined], '仅保留明确合法的创建/切换来源')
  assert.deepEqual(shaped.map(region => region.color), ['#AABBCC', undefined, undefined, '#112233', undefined], '颜色统一为六位十六进制')
  assert.deepEqual(shaped[3].ellipseBoundsMm, world(rect(600, 0, 100, 100)), '合法椭圆控制框保留')
  assert.equal(shaped[4].ellipseBoundsMm, undefined, '畸形椭圆不猜测控制框')
  assert.equal(layoutRegionColor(shaped[0]), '#AABBCC')
  assert.equal(layoutRegionColor({ ...shaped[0], color: 'javascript:bad' }), '#589153', '运行时非法颜色回退默认色')
}

// 12. 设主/删除规则：删主区 → 数组序第一个剩余区升主；删光 → 空。
{
  let list = [makeRegion(rect(0, 0, 10, 10), { regionId: 'A' }), makeRegion(rect(0, 0, 10, 10), { regionId: 'B', isPrimary: true }), makeRegion(rect(0, 0, 10, 10), { regionId: 'C' })]
  list = setPrimaryLayoutRegion(list, 'C')
  assert.deepEqual(list.map(r => r.isPrimary), [false, false, true])
  list = removeLayoutRegion(list, 'C')
  assert.deepEqual(list.map(r => r.regionId), ['A', 'B'])
  assert.deepEqual(list.map(r => r.isPrimary), [true, false], 'first remaining promoted')
  assert.deepEqual(removeLayoutRegion(list, 'A').map(r => r.isPrimary), [true], 'B promoted when A removed')
  assert.deepEqual(removeLayoutRegion(removeLayoutRegion(list, 'A'), 'B'), [])
  assert.equal(removeLayoutRegion(list, 'MISSING'), list, 'unknown id is a no-op')
}

// 13. 平移/顶点编辑返回新对象并清掉旧量测；坐标往返换算一致。
{
  const region = makeRegion(rect(1000, 1000, 3000, 2000), { wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 1000 }] })
  const moved = moveLayoutRegion(region, 500, -500)
  assert.deepEqual(moved.polygonMm[0], [1000 + 500, -1000 - 500], 'WORLD_MM delta applies directly (Y up)')
  assert.equal(moved.wallOffsetsMm, undefined, 'stale measurements cleared')
  assert.notEqual(moved, region)
  const edited = moveLayoutRegionVertex(region, 1, 4500, -1000)
  assert.deepEqual(edited.polygonMm[1], [4500, -1000])
  const zone = makeZone(room)
  const roundTrip = layoutRegionWorldRing(zone, layoutRegionRing(zone, region))
  assert.deepEqual(roundTrip, region.polygonMm, 'canvas ↔ world ring round-trip')
}

// 14. 命名递增与点包含。
{
  assert.equal(nextLayoutRegionName([]), '泡泡图 1')
  assert.equal(nextLayoutRegionName([{ name: '泡泡图 1' }]), '泡泡图 2')
  assert.ok(pointInRing(room, 4500, 3000))
  assert.ok(!pointInRing(room, 9500, 3000))
}

// 15. 新矩形四个角均为固定对角缩放：一轴放大、另一轴缩小，保持直角与顶点顺序。
{
  const region = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect', wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 1000 }] })
  const snapshot = JSON.parse(JSON.stringify(region))
  for (let vertexIndex = 0; vertexIndex < 4; vertexIndex++) {
    const anchorIndex = (vertexIndex + 2) % 4, nextIndex = (anchorIndex + 1) % 4, previousIndex = (anchorIndex + 3) % 4
    const anchor = region.polygonMm[anchorIndex]
    const u = [region.polygonMm[nextIndex][0] - anchor[0], region.polygonMm[nextIndex][1] - anchor[1]]
    const v = [region.polygonMm[previousIndex][0] - anchor[0], region.polygonMm[previousIndex][1] - anchor[1]]
    const target = [anchor[0] + 1.5 * u[0] + 0.75 * v[0], anchor[1] + 1.5 * u[1] + 0.75 * v[1]]
    const resized = resizeLayoutRegionRect(region, vertexIndex, target)
    assert.ok(resized, '合法矩形角点缩放')
    assert.notEqual(resized, region)
    assert.equal(resized.shape, 'rect')
    assert.equal(resized.wallOffsetsMm, undefined, '缩放清除旧量测')
    assert.deepEqual(resized.polygonMm[anchorIndex], anchor, '对角保持不动')
    assertPointClose(resized.polygonMm[nextIndex], [anchor[0] + 1.5 * u[0], anchor[1] + 1.5 * u[1]], '第一条邻边独立放大')
    assertPointClose(resized.polygonMm[previousIndex], [anchor[0] + 0.75 * v[0], anchor[1] + 0.75 * v[1]], '第二条邻边独立缩小')
    assertPointClose(resized.polygonMm[vertexIndex], target, '被拖角更新到局部轴投影')
    assertRectangle(resized.polygonMm)
    assert.ok(Math.abs(areaOf(resized.polygonMm) - areaOf(region.polygonMm) * 1.5 * 0.75) < 1e-6, '面积按两轴缩放')
  }
  assert.deepEqual(region, snapshot, '输入区域及点数组不被修改')
}

// 16. 旋转矩形沿用自身局部边方向，不退化为世界轴对齐包围盒，也不套用设施尺寸上限。
{
  const anchor = [-2000, 1500], u = [1200, 1600], v = [-800, 600]
  const ring = [
    anchor,
    [anchor[0] + u[0], anchor[1] + u[1]],
    [anchor[0] + u[0] + v[0], anchor[1] + u[1] + v[1]],
    [anchor[0] + v[0], anchor[1] + v[1]],
  ]
  const region = makeRegion(rect(0, 0, 10, 10), { shape: 'rect', polygonMm: ring })
  const target = [anchor[0] + 1.4 * u[0] + 0.6 * v[0], anchor[1] + 1.4 * u[1] + 0.6 * v[1]]
  const resized = resizeLayoutRegionRect(region, 2, target)
  assert.ok(resized, '旋转矩形可缩放')
  const expected = [
    anchor,
    [anchor[0] + 1.4 * u[0], anchor[1] + 1.4 * u[1]],
    target,
    [anchor[0] + 0.6 * v[0], anchor[1] + 0.6 * v[1]],
  ]
  resized.polygonMm.forEach((point, index) => assertPointClose(point, expected[index], `旋转矩形顶点 ${index}`))
  assertRectangle(resized.polygonMm)
  assert.ok(Math.hypot(u[0], u[1]) > 600 && Math.hypot(...resized.polygonMm[1].map((value, index) => value - anchor[index])) > 600, '无 50–600mm 设施钳制')
}

// 17. 非矩形、非法索引/坐标、退化、过小及翻转均拒绝，不把普通四边形静默改成矩形。
{
  const region = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' })
  const anchor = region.polygonMm[2]
  const u = [region.polygonMm[1][0] - anchor[0], region.polygonMm[1][1] - anchor[1]]
  const v = [region.polygonMm[3][0] - anchor[0], region.polygonMm[3][1] - anchor[1]]
  assert.equal(resizeLayoutRegionRect(region, 0, anchor), null, '拖到固定角为退化')
  assert.equal(resizeLayoutRegionRect(region, 0, [anchor[0] - 0.1 * u[0] + 0.5 * v[0], anchor[1] - 0.1 * u[1] + 0.5 * v[1]]), null, '禁止越过对角翻转')
  assert.equal(resizeLayoutRegionRect(region, 0, [anchor[0] + 1e-6 * u[0] + 1e-6 * v[0], anchor[1] + 1e-6 * u[1] + 1e-6 * v[1]]), null, '复用最小面积校验')
  for (const index of [-1, 4, 1.5]) assert.equal(resizeLayoutRegionRect(region, index, [4000, -3000]), null)
  assert.equal(resizeLayoutRegionRect(region, 0, [NaN, -3000]), null)
  assert.equal(resizeLayoutRegionRect({ ...region, shape: 'polygon' }, 0, [4500, -3500]), null)
  assert.equal(resizeLayoutRegionRect({ ...region, polygonMm: region.polygonMm.slice(0, 3) }, 0, [4500, -3500]), null)
  const skewed = makeRegion([[1000, 1000], [4000, 1200], [4000, 3000], [1000, 3000]], { shape: 'rect' })
  assert.equal(resizeLayoutRegionRect(skewed, 0, [4500, -3500]), null, '非正交输入拒绝')
  const open = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' })
  open.polygonMm[0] = [950, -950]
  assert.equal(resizeLayoutRegionRect(open, 0, [4500, -3500]), null, '非闭合矩形角关系拒绝')
}

// 18. 多边形工具的四点矩形与无 shape 旧数据仍只移动被拖顶点。
{
  for (const region of [makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'polygon' }), makeRegion(rect(1000, 1000, 3000, 2000))]) {
    const edited = moveLayoutRegionVertex(region, 0, 900, -900)
    assert.deepEqual(edited.polygonMm[0], [900, -900])
    for (let index = 1; index < 4; index++) assert.deepEqual(edited.polygonMm[index], region.polygonMm[index])
    assert.equal(edited.shape, region.shape, '单顶点编辑不改创建来源')
  }
}

// 19. 矩形与内接椭圆互换：64 点实际轮廓、控制框、面积与切回精度。
{
  const region = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect', color: '#123ABC', wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 1000 }] })
  const snapshot = JSON.parse(JSON.stringify(region))
  const ellipse = toggleLayoutRegionShape(region)
  assert.ok(ellipse, '有效矩形可切换为椭圆')
  assert.equal(ellipse.shape, 'ellipse')
  assert.equal(ellipse.polygonMm.length, LAYOUT_REGION_ELLIPSE_SEGMENTS)
  assert.deepEqual(ellipse.ellipseBoundsMm, region.polygonMm, '控制框保存原矩形')
  assert.equal(ellipse.color, '#123ABC', '切换保留颜色')
  assert.equal(ellipse.wallOffsetsMm, undefined)
  const expectedArea = LAYOUT_REGION_ELLIPSE_SEGMENTS * 1500 * 1000 * Math.sin(Math.PI * 2 / LAYOUT_REGION_ELLIPSE_SEGMENTS) / 2
  assert.ok(Math.abs(areaOf(ellipse.polygonMm) - expectedArea) < 1e-6, '采样面积符合 64 点椭圆公式')
  const center = [2500, -2000]
  for (const [x, y] of ellipse.polygonMm) assert.ok(((x - center[0]) / 1500) ** 2 + ((y - center[1]) / 1000) ** 2 <= 1 + 1e-9, '采样点位于椭圆边界内')
  assert.deepEqual(layoutRegionControlRing(makeZone(room), ellipse), layoutRegionRing(makeZone(room), region), '画布只暴露四个控制角')
  assert.deepEqual(layoutRegionEdgeMeasurements(makeZone(room), ellipse), [], '椭圆不显示采样弦量测')
  const restored = toggleLayoutRegionShape(ellipse)
  assert.ok(restored)
  assert.equal(restored.shape, 'rect')
  assert.deepEqual(restored.polygonMm, region.polygonMm, '切回精确恢复矩形')
  assert.equal(restored.ellipseBoundsMm, undefined)
  assert.deepEqual(region, snapshot, '切换不修改输入')
  assert.equal(toggleLayoutRegionShape({ ...region, shape: 'polygon' }), null, '普通多边形不提供切换')
}

// 20. 有效可排区使用实际椭圆，不使用外接矩形。
{
  const rectRegion = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' })
  const ellipse = toggleLayoutRegionShape(rectRegion)
  const zone = makeZone(room, { layoutRegions: [ellipse] })
  const areas = allowedPlacementAreas(zone)
  assert.equal(areas.length, 1)
  assert.ok(ringWithinPlacementAreas(areas, rect(2450, 1950, 100, 100)), '椭圆中心可排')
  assert.ok(!ringWithinPlacementAreas(areas, rect(1005, 1005, 10, 10)), '外接矩形角部不可排')
  assert.ok(areaOf(areas[0].outer) < 3000 * 2000 * 0.8, '有效面积不是矩形包围盒')
}

// 21. 椭圆四角缩放固定对角、宽深独立，控制框与实际环同步且禁止翻转。
{
  const ellipse = toggleLayoutRegionShape(makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' }))
  const snapshot = structuredClone(ellipse)
  const bounds = ellipse.ellipseBoundsMm
  const anchor = bounds[2], u = [bounds[1][0] - anchor[0], bounds[1][1] - anchor[1]], v = [bounds[3][0] - anchor[0], bounds[3][1] - anchor[1]]
  const target = [anchor[0] + 1.3 * u[0] + 0.7 * v[0], anchor[1] + 1.3 * u[1] + 0.7 * v[1]]
  const resized = resizeLayoutRegionEllipse(ellipse, 0, target)
  assert.ok(resized, '椭圆可四角缩放')
  assert.equal(resized.shape, 'ellipse')
  assert.equal(resized.polygonMm.length, LAYOUT_REGION_ELLIPSE_SEGMENTS)
  assert.deepEqual(resized.ellipseBoundsMm[2], anchor, '固定对角不动')
  assertPointClose(resized.ellipseBoundsMm[1], [anchor[0] + 1.3 * u[0], anchor[1] + 1.3 * u[1]], '第一轴放大')
  assertPointClose(resized.ellipseBoundsMm[3], [anchor[0] + 0.7 * v[0], anchor[1] + 0.7 * v[1]], '第二轴缩小')
  assertPointClose(resized.ellipseBoundsMm[0], target)
  assert.ok(Math.abs(areaOf(resized.polygonMm) - areaOf(ellipse.polygonMm) * 1.3 * 0.7) < 1e-6, '椭圆面积按两轴缩放')
  assert.equal(resizeLayoutRegionEllipse(ellipse, 0, [anchor[0] - 0.1 * u[0] + 0.5 * v[0], anchor[1] - 0.1 * u[1] + 0.5 * v[1]]), null, '禁止翻转')
  assert.equal(resizeLayoutRegionEllipse({ ...ellipse, ellipseBoundsMm: [[0, 0], [1, 0]] }, 0, target), null)
  assert.equal(toggleLayoutRegionShape({ ...ellipse, ellipseBoundsMm: undefined }), null)
  assert.deepEqual(ellipse, snapshot, '椭圆缩放不修改输入')
}

// 22. 共享几何变换始终同步实际轮廓和控制框。
{
  const ellipse = toggleLayoutRegionShape(makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect', wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 10 }] }))
  const moved = moveLayoutRegion(ellipse, 250, -400)
  for (let index = 0; index < ellipse.polygonMm.length; index++) assert.deepEqual(moved.polygonMm[index], [ellipse.polygonMm[index][0] + 250, ellipse.polygonMm[index][1] - 400])
  for (let index = 0; index < 4; index++) assert.deepEqual(moved.ellipseBoundsMm[index], [ellipse.ellipseBoundsMm[index][0] + 250, ellipse.ellipseBoundsMm[index][1] - 400])
  const transformed = transformLayoutRegionGeometry(moved, ([x, y]) => [-y * 2, x * 3])
  for (const key of ['polygonMm', 'ellipseBoundsMm']) {
    transformed[key].forEach((point, index) => assert.deepEqual(point, [-moved[key][index][1] * 2, moved[key][index][0] * 3], `${key} 使用同一点变换`))
  }
  assert.equal(transformed.wallOffsetsMm, undefined)
}

// 23. 旋转矩形生成旋转椭圆，不使用世界轴对齐包围盒。
{
  const anchor = [-2000, 1500], u = [1200, 1600], v = [-800, 600]
  const ring = [anchor, [anchor[0] + u[0], anchor[1] + u[1]], [anchor[0] + u[0] + v[0], anchor[1] + u[1] + v[1]], [anchor[0] + v[0], anchor[1] + v[1]]]
  const rectangle = makeRegion(rect(0, 0, 10, 10), { shape: 'rect', polygonMm: ring })
  const ellipse = toggleLayoutRegionShape(rectangle)
  assert.ok(ellipse)
  const center = [anchor[0] + (u[0] + v[0]) / 2, anchor[1] + (u[1] + v[1]) / 2]
  for (const [x, y] of ellipse.polygonMm) {
    const dx = x - center[0], dy = y - center[1]
    const localU = (dx * u[0] + dy * u[1]) / (u[0] ** 2 + u[1] ** 2)
    const localV = (dx * v[0] + dy * v[1]) / (v[0] ** 2 + v[1] ** 2)
    assert.ok(Math.abs(localU ** 2 + localV ** 2 - 0.25) < 1e-9, '采样沿旋转局部半轴')
  }
  assert.deepEqual(toggleLayoutRegionShape(ellipse).polygonMm, ring, '旋转椭圆精确切回原矩形')
}

console.log('layout-regions: 23 groups of assertions passed')
