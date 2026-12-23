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
    if (spec === 'vue') {
      source = source.replaceAll(`'${spec}'`, `'${new URL('../node_modules/vue/index.mjs', import.meta.url).href}'`)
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
  layoutRegionRing, layoutRegionWorldRing, ringWithinPlacementAreas, layoutRegionProblem, layoutRegionDraftProblem, layoutRegionEdgeMeasurements,
  sanitizeLayoutRegions, setPrimaryLayoutRegion, removeLayoutRegion,
  moveLayoutRegion, moveLayoutRegionVertex, resizeLayoutRegionRect, resizeLayoutRegionEllipse, toggleLayoutRegionShape,
  transformLayoutRegionGeometry, layoutRegionControlRing, layoutRegionColor, LAYOUT_REGION_ELLIPSE_SEGMENTS, nextLayoutRegionName, pointInRing,
  insertPointIntoNearestPolygonEdge,
} = regions
const { officePlacementHardProblem } = await import(await load(new URL('../app/utils/officeManualPlacement.ts', import.meta.url)))
const { useAnnotationPolygonSketch } = await import(await load(new URL('../app/composables/useAnnotationPolygonSketch.ts', import.meta.url)))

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

// 1. 通用完整包含函数仍用于真实房间等硬边界。
{
  const areas = [{ outer: room, holes: [] }]
  assert.ok(ringWithinPlacementAreas(areas, rect(100, 100, 800, 600)), '房间内占地允许')
  assert.ok(!ringWithinPlacementAreas(areas, rect(8500, 100, 800, 600)), '越出真实房间拒绝')
}

// 2. 泡泡图不再限制家具：跨边、完全在区外均允许；真实房间越界仍拒绝。
{
  const zone = makeZone(room, { layoutRegions: [makeRegion(rect(1000, 1000, 3000, 2000))] })
  const spacing = { wallMm: 0, gapMm: 0, aisleMm: 0 }
  const furniture = (x, y) => ({ id: 'F', kind: 'furniture', zoneId: 'ROOM-1', productId: '', furnitureTemplateId: 'desk-straight', x, y, w: 800, h: 600, rotation: 0, layoutConfirmed: false })
  assert.equal(officePlacementHardProblem(zone, furniture(1100, 1100), [], spacing), null, '泡泡图内允许')
  assert.equal(officePlacementHardProblem(zone, furniture(500, 1100), [], spacing), null, '跨越泡泡图边缘允许')
  assert.equal(officePlacementHardProblem(zone, furniture(5000, 100), [], spacing), null, '完全在泡泡图外但位于房间内允许')
  assert.match(officePlacementHardProblem(zone, furniture(8500, 100), [], spacing), /超出空间边界/, '真实房间边界不放宽')
  zone.layoutRegions = [makeRegion(rect(20000, 20000, 1000, 1000))]
  assert.equal(officePlacementHardProblem(zone, furniture(100, 100), [], spacing), null, '泡泡图与房间无交集也不阻断家具')
}

// 3. 泡泡图自身仍校验自交、退化和越出真实房间。
{
  const bowtie = [[1000, 1000], [3000, 3000], [3000, 1000], [1000, 3000]]
  const zone = makeZone(room, { layoutRegions: [makeRegion(bowtie)] })
  assert.match(layoutRegionProblem(zone, zone.layoutRegions[0]), /自交/)
  assert.match(layoutRegionProblem(zone, { ...makeRegion([[0, 0], [1, 1]]), polygonMm: [[0, 0], [1, 1]] }), /缺少可核对轮廓|面积过小|顶点/)
  assert.match(layoutRegionProblem(zone, makeRegion(rect(8000, 4000, 3000, 3000))), /超出空间净轮廓/)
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

// 24. 矩形识别容差只吸收浮点尾差，超出正交或闭合阈值时拒绝。
{
  const skewedWithinTolerance = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' })
  skewedWithinTolerance.polygonMm[1][0] += 0.001
  skewedWithinTolerance.polygonMm[0][0] += 0.001
  assert.ok(toggleLayoutRegionShape(skewedWithinTolerance), '归一化正交误差不超过 1e-6 时接受')

  const skewedBeyondTolerance = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' })
  skewedBeyondTolerance.polygonMm[1][0] += 0.01
  skewedBeyondTolerance.polygonMm[0][0] += 0.01
  assert.equal(toggleLayoutRegionShape(skewedBeyondTolerance), null, '归一化正交误差超过 1e-6 时拒绝')

  const closedWithinTolerance = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' })
  closedWithinTolerance.polygonMm[2][0] += 0.005
  assert.ok(toggleLayoutRegionShape(closedWithinTolerance), '闭合误差不超过 0.01mm 最小阈值时接受')

  const openBeyondTolerance = makeRegion(rect(1000, 1000, 3000, 2000), { shape: 'rect' })
  openBeyondTolerance.polygonMm[2][0] += 0.02
  assert.equal(toggleLayoutRegionShape(openBeyondTolerance), null, '闭合误差超过毫米阈值时拒绝')
}

// 25. 描点画图泡泡闭合后点击：按点到线段距离找最近边并在该边中间插入点击点。
{
  const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
  const snapshot = structuredClone(square)

  // 靠近右边 BC（非收尾边）：插入 B 与 C 之间，点坐标就是点击位置。
  const onRight = { x: 120, y: 50 }
  const rightInserted = insertPointIntoNearestPolygonEdge(square, onRight)
  assert.equal(rightInserted.index, 2)
  assert.deepEqual(rightInserted.points, [square[0], square[1], onRight, square[2], square[3]])
  assert.equal(rightInserted.points[2], onRight, '新点保留点击坐标引用')

  // 靠近左边 DA（收尾边 D→A）：追加到末尾，保持旧行为。
  const onLeft = { x: -10, y: 50 }
  const leftInserted = insertPointIntoNearestPolygonEdge(square, onLeft)
  assert.equal(leftInserted.index, 4)
  assert.deepEqual(leftInserted.points, [...square, onLeft])

  // 靠近底边 AB（最先创建的边）：仍插入到最近边，不追加到收尾边。
  const onBottom = { x: 50, y: -15 }
  const bottomInserted = insertPointIntoNearestPolygonEdge(square, onBottom)
  assert.equal(bottomInserted.index, 1)
  assert.deepEqual(bottomInserted.points, [square[0], onBottom, square[1], square[2], square[3]])

  // 三角形同理按闭合环三条边比较垂直距离。
  const triangle = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 100, y: 150 }]
  const onDiagonal = { x: 160, y: 70 }
  const triangleInserted = insertPointIntoNearestPolygonEdge(triangle, onDiagonal)
  assert.equal(triangleInserted.index, 2, '靠近第二、三点之间的边，插入中间')
  assert.deepEqual(triangleInserted.points, [triangle[0], triangle[1], onDiagonal, triangle[2]])

  // 不足三点仍为开放折线，直接追加。
  const openAppended = insertPointIntoNearestPolygonEdge(triangle.slice(0, 2), onDiagonal)
  assert.equal(openAppended.index, 2)
  assert.deepEqual(openAppended.points, [triangle[0], triangle[1], onDiagonal])

  assert.deepEqual(square, snapshot, '插入不修改输入数组')
}

// 26. 两个画布共用草稿：最近边加点、非法插入拒绝、拖动后仍精确撤回实际加点。
{
  const sketch = useAnnotationPolygonSketch({ active: true, zoom: 1 })
  const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
  square.forEach(point => sketch.pointerDown(point))
  assert.deepEqual(sketch.points.value, square)

  sketch.pointerDown({ x: 120, y: 50 })
  assert.equal(sketch.points.value.length, 5)
  assert.deepEqual(sketch.points.value[2], { x: 120, y: 50 }, '闭合后插入右边而非追加末尾')
  assert.equal(sketch.pointerDown({ x: 122, y: 52 }), 'vertex')
  sketch.pointerMove({ x: 140, y: 60 })
  sketch.pointerUp()
  assert.deepEqual(sketch.points.value[2], { x: 140, y: 60 }, '新插入顶点可拖动')
  sketch.undoPoint()
  assert.deepEqual(sketch.points.value.map(point => ({ ...point })), square, '撤回移除移动后的实际加点，不误删末尾顶点')

  const concave = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 50 }, { x: 0, y: 100 }]
  let rejectedInsertion = null
  for (let x = -200; x <= 200 && !rejectedInsertion; x += 20) {
    for (let y = -200; y <= 200 && !rejectedInsertion; y += 20) {
      if (concave.some(point => Math.hypot(point.x - x, point.y - y) <= 3)) continue
      sketch.points.value = concave.map(point => ({ ...point }))
      if (sketch.addPoint({ x, y })) continue
      rejectedInsertion = { x, y }
    }
  }
  assert.ok(rejectedInsertion, '测试夹具覆盖一个会导致自交的最近边插入位置')
  assert.deepEqual(sketch.points.value, concave, '插入导致自交时保留最后有效草稿')
}

// 27. 共用草稿：8px 命中、3px 拖拽阈值、光标与单击已有顶点。
{
  const sketch = useAnnotationPolygonSketch({ active: true, zoom: 1 })
  const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
  square.forEach(point => sketch.pointerDown(point))
  sketch.pointerUp()

  assert.equal(sketch.pointerDown({ x: 1, y: 1 }), 'vertex', '8px 内命中已有顶点')
  assert.equal(sketch.cursor.value, 'grabbing')
  sketch.pointerMove({ x: 2, y: 2 })
  assert.deepEqual(sketch.points.value[0], square[0], '不足 3px 不移动顶点')
  sketch.pointerMove({ x: -10, y: -10 })
  assert.deepEqual(sketch.points.value[0], { x: -10, y: -10 }, '达到阈值后拖动顶点')
  sketch.pointerUp()
  assert.equal(sketch.cursor.value, null)
  assert.equal(sketch.points.value.length, 4, '点击已有顶点不新增点')

  sketch.pointerMove({ x: -9, y: -9 })
  assert.equal(sketch.hoverIndex.value, 0)
  assert.equal(sketch.cursor.value, 'move')
  sketch.pointerLeave()
  assert.equal(sketch.hoverIndex.value, null)

  sketch.pointerDown({ x: -10, y: -10 })
  sketch.pointerMove({ x: 0, y: 0 })
  sketch.pointerUp()
  sketch.pointerMove({ x: 10, y: 10 })
  assert.deepEqual(sketch.points.value[0], square[0], 'pointerUp 结束拖动后移动不再改变顶点')
}

// 28. 共用草稿：非法拖动保留最后有效位置并提示一次原因，重置清理所有状态。
{
  let active = true
  const messages = []
  const sketch = useAnnotationPolygonSketch({ active: () => active, zoom: 1, onProblem: message => messages.push(message) })
  const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
  square.forEach(point => sketch.pointerDown(point))
  sketch.pointerDown({ x: 0, y: 0 })
  sketch.pointerMove({ x: 100, y: 100 })
  assert.deepEqual(sketch.points.value.map(point => ({ ...point })), square, '拖到自交/重复顶点位置时保持原有效轮廓')
  assert.deepEqual(messages, ['轮廓存在自交，请修正顶点'], '非法拖动提示几何失败原因')
  sketch.pointerMove({ x: 100, y: 90 })
  assert.equal(messages.length, 1, '同一次拖动停留在非法位置不重复提示')
  sketch.pointerMove({ x: -20, y: -20 })
  assert.deepEqual(sketch.points.value[0], { x: -20, y: -20 }, '后续合法位置仍可拖动')
  sketch.pointerMove({ x: 100, y: 100 })
  assert.equal(messages.length, 2, '回到合法位置后再次非法拖动重新提示')
  assert.deepEqual(sketch.points.value[0], { x: -20, y: -20 }, '再次非法拖动保留最后一次有效位置')

  sketch.reset()
  assert.equal(sketch.points.value.length, 0)
  assert.equal(sketch.dragIndex.value, null)
  assert.equal(sketch.hoverIndex.value, null)
  assert.equal(sketch.cursor.value, null)
  active = false
  assert.equal(sketch.pointerDown({ x: 50, y: 50 }), null)
  assert.equal(sketch.pointerMove({ x: 50, y: 50 }), false)
  assert.equal(sketch.points.value.length, 0, '非激活工具不收集点')
}

// 29. 顶点越出空间时撤回整次拖动，复用正式越界提示并保留草稿继续编辑。
{
  const zone = makeZone(rect(0, 0, 100, 100))
  const messages = []
  const sketch = useAnnotationPolygonSketch({
    active: true,
    zoom: 1,
    boundaryProblem: candidate => layoutRegionDraftProblem(zone, candidate.map(point => [point.x, -point.y])),
    onProblem: message => messages.push(message),
  })
  const square = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 }]
  const original = square.map(point => ({ ...point }))
  square.forEach(point => sketch.pointerDown(point))
  sketch.pointerUp()
  sketch.pointerDown({ x: 20, y: 20 })
  sketch.pointerMove({ x: 10, y: 10 })
  assert.deepEqual(sketch.points.value[0], { x: 10, y: 10 }, '界内拖动正常预览')
  sketch.pointerMove({ x: -20, y: 20 })
  assert.deepEqual(sketch.points.value.map(point => ({ ...point })), original, '越界后恢复本次拖动前的顶点，而非最后中间位置')
  assert.equal(sketch.dragIndex.value, null, '越界立即结束本次拖动')
  assert.deepEqual(messages, ['布置区超出空间净轮廓，请调整边界'], '复用正式布置区越界提示且只提示一次')
  sketch.pointerMove({ x: 130, y: 20 })
  assert.equal(messages.length, 1, '越界取消拖动后的移动不重复提示')

  sketch.pointerDown({ x: 20, y: 20 })
  sketch.pointerMove({ x: 30, y: 30 })
  sketch.pointerUp()
  assert.deepEqual(sketch.points.value[0], { x: 30, y: 30 }, '回退后仍可使用现有点位再次拖动')
}

// 30. 新增点同样经 ringProblem 校验并提示拒绝原因；重复顶点不新增也不提示。
{
  const messages = []
  const sketch = useAnnotationPolygonSketch({ active: true, zoom: 1, onProblem: message => messages.push(message) })
  assert.equal(sketch.pointerDown({ x: 0, y: 0 }), 'point')
  assert.equal(sketch.pointerDown({ x: 100, y: 0 }), 'point')
  assert.equal(sketch.pointerDown({ x: 50, y: 0 }), null, '第三点退化为共线零面积时拒绝新增')
  assert.equal(sketch.points.value.length, 2)
  assert.deepEqual(messages, ['轮廓面积过小'], '新增被几何规则拒绝时提示原因')
  assert.equal(sketch.pointerDown({ x: 0, y: 0 }), 'vertex', '8px 内命中已有顶点，不重复新增')
  sketch.pointerUp()
  assert.equal(sketch.pointerDown({ x: 0, y: 100 }), 'point')
  assert.equal(sketch.points.value.length, 3)
  assert.equal(sketch.addPoint({ x: 0, y: 100 }), false, '重复顶点不新增')
  assert.equal(messages.length, 1, '重复点击去重不提示几何错误')
  assert.equal(sketch.addPoint({ x: -10, y: 50 }), true)
  assert.deepEqual(sketch.points.value.map(point => ({ ...point })), [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }, { x: -10, y: 50 }], '闭合后新增按最近边插入')
  sketch.reset()
  assert.equal(sketch.points.value.length, 0, '重置清空新增点记录')
  assert.equal(sketch.undoPoint(), undefined)
  assert.equal(sketch.points.value.length, 0, '重置后撤回不会恢复旧点')
}

// 31. 形成闭合环或在最近边插点时复用房间边界校验。
{
  const zone = makeZone(rect(0, 0, 100, 100))
  const messages = []
  const sketch = useAnnotationPolygonSketch({
    active: true,
    zoom: 1,
    boundaryProblem: candidate => layoutRegionDraftProblem(zone, candidate.map(point => [point.x, -point.y])),
    onProblem: message => messages.push(message),
  })
  const first = { x: 20, y: 20 }, second = { x: 80, y: 20 }, third = { x: 80, y: 80 }
  sketch.addPoint(first)
  sketch.addPoint(second)
  assert.equal(sketch.addPoint({ x: 80, y: 120 }), false, '第三点越界时不形成闭合环')
  assert.deepEqual(sketch.points.value, [first, second])
  assert.equal(sketch.addPoint(third), true)
  assert.equal(sketch.addPoint({ x: 120, y: 50 }), false, '闭合后拒绝在房间外插点')
  assert.deepEqual(sketch.points.value, [first, second, third])
  assert.deepEqual(messages, Array(2).fill('布置区超出空间净轮廓，请调整边界'))
  sketch.undoPoint()
  assert.deepEqual(sketch.points.value, [first, second], '拒绝点不占用撤点记录')
}

// 32. 撤回插入点前结束拖动，后续指针移动不能修改剩余顶点。
{
  const sketch = useAnnotationPolygonSketch({ active: true, zoom: 1 })
  const triangle = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]
  triangle.forEach(point => sketch.addPoint(point))
  sketch.addPoint({ x: 50, y: 0 })
  assert.equal(sketch.pointerDown({ x: 100, y: 0 }), 'vertex')
  assert.equal(sketch.dragIndex.value, 2)
  sketch.undoPoint()
  assert.equal(sketch.dragIndex.value, null)
  assert.equal(sketch.hoverIndex.value, null)
  sketch.pointerMove({ x: 110, y: 30 })
  assert.deepEqual(sketch.points.value, triangle)
}

console.log('layout-regions: 32 groups of assertions passed')
