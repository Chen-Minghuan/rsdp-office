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
  changeLayoutRegionShape, replaceLayoutRegionPolygon, resizeLayoutRegionShape, resizeLayoutRegionShapeEdge, sanitizeLayoutRegions,
  layoutRegionBorderColor, layoutRegionBorderStyle, layoutRegionFillOpacity,
  layoutRegionBorderOpacity, layoutRegionBorderWidth, layoutRegionControlRing,
  transformLayoutRegionGeometry, layoutRegionProblem, LAYOUT_REGION_CIRCLE_SEGMENTS,
} = regions
const { scaleRectangleContourUniform, scalePolygonContourUniform, scaleRectangleContourFree, scalePolygonContourFree, resizeEdgeFromVertex } = await import(await load(new URL('../app/utils/spatial/contourTransform.ts', import.meta.url)))

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
const world = ring => ring.map(([x, y]) => [x, -y])
const makeZone = polygon => ({ id: 'ROOM-1', kind: 'zone', name: '测试空间', reviewUnit: 'mm', polygon, obstacles: [] })
const makeRegion = (canvasRing, extra = {}) => ({
  regionId: 'R1', spaceId: 'ROOM-1', name: '泡泡图 1', polygonMm: world(canvasRing),
  isPrimary: true, visible: true, enabled: true, ...extra,
})
const areaOf = ring => Math.abs(ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const point = ([x, y]) => ({ x, y })
const scaleFromArrays = (ring, index, start, current) => scaleRectangleContourUniform(ring, index, point(start), point(current))
const assertPointClose = (actual, expected, message = '') => assert.ok(distance(actual, expected) < 1e-6, `${message}: ${actual} ≠ ${expected}`)
const assertSquareBounds = bounds => {
  assert.equal(bounds.length, 4)
  assert.ok(Math.abs(distance(bounds[0], bounds[1]) - distance(bounds[0], bounds[3])) < 1e-6, '控制框两邻边等长')
}

// 1. 矩形切换为圆角矩形：控制框不变，输出真实圆弧点集且保留样式。
{
  const rectangle = makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'rect', color: '#112233', borderColor: '#AABBCC', borderStyle: 'solid' })
  const snapshot = structuredClone(rectangle)
  const rounded = changeLayoutRegionShape(rectangle, 'roundedRect')
  assert.ok(rounded)
  assert.equal(rounded.shape, 'roundedRect')
  assert.deepEqual(rounded.boundsMm, rectangle.polygonMm)
  assert.equal(rounded.polygonMm.length, 36, '四个八段圆弧，每段含端点')
  assert.ok(areaOf(rounded.polygonMm) < areaOf(rectangle.polygonMm), '圆角裁去四角面积')
  assert.equal(layoutRegionProblem(makeZone(rect(0, 0, 9000, 6000)), rounded), null)
  assert.equal(rounded.color, '#112233')
  assert.equal(rounded.borderColor, '#AABBCC')
  assert.equal(rounded.borderStyle, 'solid')
  assert.deepEqual(rectangle, snapshot, '形状转换不修改输入')
}

// 2. 圆角矩形四角独立改宽深，固定对角且实际环随控制框重建。
{
  const rounded = changeLayoutRegionShape(makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'rect' }), 'roundedRect')
  const anchor = rounded.boundsMm[2]
  const u = [rounded.boundsMm[1][0] - anchor[0], rounded.boundsMm[1][1] - anchor[1]]
  const v = [rounded.boundsMm[3][0] - anchor[0], rounded.boundsMm[3][1] - anchor[1]]
  const target = [anchor[0] + 1.5 * u[0] + 0.75 * v[0], anchor[1] + 1.5 * u[1] + 0.75 * v[1]]
  const resized = resizeLayoutRegionShape(rounded, 0, target)
  assert.ok(resized)
  assert.deepEqual(resized.boundsMm[2], anchor)
  assertPointClose(resized.boundsMm[0], target, '被拖角更新')
  assert.equal(resized.polygonMm.length, 36)
  assert.notDeepEqual(resized.polygonMm, rounded.polygonMm)
}

// 3. 矩形切换圆形时取短边为直径，64 点正圆且只暴露四个控制角。
{
  const rectangle = makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'rect' })
  const circle = changeLayoutRegionShape(rectangle, 'circle')
  assert.ok(circle)
  assert.equal(circle.shape, 'circle')
  assert.equal(circle.polygonMm.length, LAYOUT_REGION_CIRCLE_SEGMENTS)
  assertSquareBounds(circle.boundsMm)
  assert.ok(Math.abs(distance(circle.boundsMm[0], circle.boundsMm[1]) - 2000) < 1e-6, `圆形直径错误：${JSON.stringify(circle.boundsMm)}`)
  const center = [3000, -2000]
  for (const point of circle.polygonMm) assert.ok(Math.abs(distance(point, center) - 1000) < 1e-6, '采样点到圆心等距')
  assert.equal(layoutRegionControlRing(makeZone(rect(0, 0, 9000, 6000)), circle).length, 4)
}

// 4. 旋转正方形拖角仍是正圆：固定圆心、统一比例，禁止翻转和退化。
{
  const anchor = [-2000, 1500], u = [1200, 1600], v = [-1600, 1200]
  const bounds = [anchor, [anchor[0] + u[0], anchor[1] + u[1]], [anchor[0] + u[0] + v[0], anchor[1] + u[1] + v[1]], [anchor[0] + v[0], anchor[1] + v[1]]]
  const circle = changeLayoutRegionShape(makeRegion(rect(0, 0, 10, 10), { shape: 'rect', polygonMm: bounds, boundsMm: bounds }), 'circle')
  assertSquareBounds(circle.boundsMm)
  const start = circle.boundsMm[2]
  const centerOf = ring => ring[0].map((value, axis) => (value + ring[2][axis]) / 2)
  const fixed = centerOf(circle.boundsMm)
  const target = fixed.map((value, axis) => value + (start[axis] - value) * 1.4)
  const resized = resizeLayoutRegionShape(circle, 2, target)
  assert.ok(resized)
  assertPointClose(centerOf(resized.boundsMm), fixed, '拖角固定圆心')
  assertPointClose(resized.boundsMm[2], target, '等比拖到目标角')
  assertSquareBounds(resized.boundsMm)
  assert.ok(Math.abs(areaOf(resized.polygonMm) - areaOf(circle.polygonMm) * 1.4 ** 2) < 1e-5)
  assert.equal(resizeLayoutRegionShape(circle, 2, fixed), null, '零缩放拒绝')
  const flipped = [fixed[0] - (start[0] - fixed[0]), fixed[1] - (start[1] - fixed[1])]
  assert.equal(resizeLayoutRegionShape(circle, 2, flipped), null, '翻转拒绝')

  const small = changeLayoutRegionShape(makeRegion(rect(0, 0, 1000, 1000), { shape: 'rect' }), 'circle')
  const doubled = resizeLayoutRegionShape(small, 2, [1500, -1500])
  assert.ok(doubled)
  assertPointClose(centerOf(doubled.boundsMm), [500, -500], '直径从 1000 放大至 2000 mm 时圆心不动')
  assert.equal(distance(doubled.boundsMm[0], doubled.boundsMm[1]), 2000)
}

// 5. 多边形与标准形状在同一 regionId 原地互切；多边形仍不使用标准四角缩放，共享变换同步 boundsMm。
{
  const polygon = makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'polygon', color: '#112233', borderOpacity: 0.6 })
  const snapshot = structuredClone(polygon)
  const rounded = changeLayoutRegionShape(polygon, 'roundedRect')
  assert.ok(rounded, '多边形可显式切换为圆角矩形')
  assert.equal(rounded.regionId, polygon.regionId)
  assert.equal(rounded.shape, 'roundedRect')
  const sortRing = ring => [...ring].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  assert.deepEqual(sortRing(rounded.boundsMm), sortRing(polygon.polygonMm), '多边形按实际轮廓包围框生成标准形状，顶点顺序可规范化')
  assert.equal(rounded.polygonMm.length, 36)
  assert.equal(rounded.color, '#112233')
  assert.equal(rounded.borderOpacity, 0.6)
  const backToPolygon = replaceLayoutRegionPolygon(rounded, rounded.boundsMm)
  assert.ok(backToPolygon, '重新逐点绘制完成后可替换为多边形')
  assert.equal(backToPolygon.regionId, rounded.regionId)
  assert.equal(backToPolygon.shape, 'polygon')
  assert.deepEqual(backToPolygon.polygonMm, rounded.boundsMm, '标准形状转多边形使用四点控制框，不暴露采样点')
  assert.equal(backToPolygon.boundsMm, undefined)
  assert.equal(backToPolygon.polygonMm.length, 4)
  assert.equal(replaceLayoutRegionPolygon(rounded, [[0, 0], [100, 0], [200, 0]]), null, '退化重绘轮廓不替换原图')
  const circle = changeLayoutRegionShape(polygon, 'circle')
  assert.ok(circle)
  assert.equal(circle.polygonMm.length, LAYOUT_REGION_CIRCLE_SEGMENTS)
  assertSquareBounds(circle.boundsMm)
  const legacy = changeLayoutRegionShape({ ...polygon, shape: undefined }, 'rect')
  assert.ok(legacy, '无 shape 旧区域只有显式操作才转换')
  assert.equal(legacy.shape, 'rect')
  assert.equal(changeLayoutRegionShape(makeRegion([[0, 0], [100, 0], [200, 0]], { shape: 'polygon' }), 'rect'), null, '退化多边形不转换')
  const concave = makeRegion([[100, 100], [3000, 100], [3000, 900], [900, 900], [900, 2500], [100, 2500]], { shape: 'polygon' })
  const concaveSnapshot = structuredClone(concave)
  const concaveToRect = changeLayoutRegionShape(concave, 'rect')
  assert.ok(concaveToRect)
  const concaveZone = makeZone([[0, 0], [4000, 0], [4000, 1000], [1000, 1000], [1000, 3000], [0, 3000]])
  assert.match(layoutRegionProblem(concaveZone, concaveToRect) || '', /超出空间净轮廓/, '凹形包围盒越界时仍由保存校验拒绝')
  assert.deepEqual(concave, concaveSnapshot, '转换候选不修改原多边形')
  assert.deepEqual(polygon, snapshot, '双向转换不修改输入')
  assert.equal(resizeLayoutRegionShape(polygon, 0, [4500, -3000]), null, '多边形继续自由顶点编辑，不使用标准形状缩放')
  const roundedForTransform = changeLayoutRegionShape(makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'rect' }), 'roundedRect')
  const transformed = transformLayoutRegionGeometry(roundedForTransform, ([x, y]) => [-y * 2, x * 3])
  for (const key of ['polygonMm', 'boundsMm']) {
    transformed[key].forEach((point, index) => assert.deepEqual(point, [-roundedForTransform[key][index][1] * 2, roundedForTransform[key][index][0] * 3]))
  }
}

// 6. 边框缺省虚线、颜色独立并安全回退；sanitize 保留新字段和旧椭圆几何。
{
  const region = makeRegion(rect(0, 0, 100, 100), { color: '#aabbcc' })
  assert.equal(layoutRegionBorderStyle(region), 'dashed')
  assert.equal(layoutRegionBorderColor(region), '#AABBCC')
  assert.equal(layoutRegionBorderStyle({ ...region, borderStyle: 'solid' }), 'solid')
  assert.equal(layoutRegionBorderStyle({ ...region, borderStyle: 'bad' }), 'dashed')
  assert.equal(layoutRegionBorderColor({ ...region, borderColor: 'red' }), '#AABBCC')
  const oldEllipseRing = Array.from({ length: 64 }, (_, index) => [3000 + Math.cos(index * Math.PI * 2 / 64) * 1000, -2000 + Math.sin(index * Math.PI * 2 / 64) * 500])
  const cleaned = sanitizeLayoutRegions('ROOM-1', [
    { regionId: 'NEW', polygonMm: world(rect(0, 0, 100, 100)), shape: 'roundedRect', boundsMm: world(rect(0, 0, 100, 100)), color: '#112233', borderColor: '#abcdef', borderStyle: 'solid' },
    { regionId: 'OLD', polygonMm: oldEllipseRing, shape: 'ellipse', ellipseBoundsMm: world(rect(2000, 1500, 2000, 1000)) },
  ])
  assert.equal(cleaned[0].shape, 'roundedRect')
  assert.deepEqual(cleaned[0].boundsMm, world(rect(0, 0, 100, 100)))
  assert.equal(cleaned[0].borderColor, '#ABCDEF')
  assert.equal(cleaned[0].borderStyle, 'solid')
  assert.equal(cleaned[1].shape, 'ellipse')
  assert.deepEqual(cleaned[1].polygonMm, oldEllipseRing, '旧椭圆加载不改实际点集')
}

// 7. 普通矩形 Ctrl 等比缩放：固定对角、面积按平方增长、输入不可变。
{
  const ring = rect(1000, 1000, 4000, 2000)
  const snapshot = structuredClone(ring)
  const start = ring[2], anchor = ring[0]
  const target = [anchor[0] + (start[0] - anchor[0]) * 1.25, anchor[1] + (start[1] - anchor[1]) * 1.25]
  const scaled = scaleFromArrays(ring, 2, start, target)
  assert.ok(scaled)
  assertPointClose(scaled[0], anchor)
  assertPointClose(scaled[2], target)
  assert.ok(Math.abs(areaOf(scaled) - areaOf(ring) * 1.25 ** 2) < 1e-6)
  assert.deepEqual(ring, snapshot)
  assert.deepEqual(scaleFromArrays(ring, 2, start, start), ring, '未移动保持原轮廓')
  const offsetStart = [start[0] + 100, start[1] + 100]
  const offsetTarget = [anchor[0] + (offsetStart[0] - anchor[0]) * 1.1, anchor[1] + (offsetStart[1] - anchor[1]) * 1.1]
  const offsetScaled = scaleFromArrays(ring, 2, offsetStart, offsetTarget)
  assert.ok(offsetScaled)
  assertPointClose(offsetScaled[2], [anchor[0] + (start[0] - anchor[0]) * 1.1, anchor[1] + (start[1] - anchor[1]) * 1.1], '以 pointerdown 实际位置为比例基准，避免手柄内偏移造成跳变')
}

// 8. 旋转矩形按自身局部轴等比缩放；非矩形、翻转和零缩放拒绝。
{
  const anchor = [1000, 1000], u = [1200, 1600], v = [-800, 600]
  const ring = [anchor, [anchor[0] + u[0], anchor[1] + u[1]], [anchor[0] + u[0] + v[0], anchor[1] + u[1] + v[1]], [anchor[0] + v[0], anchor[1] + v[1]]]
  const start = ring[2], fixed = ring[0]
  const target = [fixed[0] + (start[0] - fixed[0]) * 0.5, fixed[1] + (start[1] - fixed[1]) * 0.5]
  const scaled = scaleFromArrays(ring, 2, start, target)
  assert.ok(scaled)
  assertPointClose(scaled[0], fixed)
  assertPointClose(scaled[2], target)
  assert.ok(Math.abs(areaOf(scaled) - areaOf(ring) * 0.25) < 1e-6)
  assert.equal(scaleFromArrays([[0, 0], [4000, 0], [3000, 2000], [0, 2000]], 2, [3000, 2000], [3500, 2500]), null)
  assert.equal(scaleFromArrays(ring, 2, start, fixed), null)
  assert.equal(scaleFromArrays(ring, 2, start, [fixed[0] - (start[0] - fixed[0]), fixed[1] - (start[1] - fixed[1])]), null)
  assert.equal(scaleFromArrays(ring, -1, start, target), null)
}

// 9. 填充/描边透明度与粗细：旧数据默认值、字段清洗和独立设置。
{
  const legacy = makeRegion(rect(0, 0, 100, 100))
  assert.equal(layoutRegionFillOpacity(legacy), 0.16)
  assert.equal(layoutRegionFillOpacity({ ...legacy, isPrimary: false }), 0.07)
  assert.equal(layoutRegionBorderOpacity(legacy), 1)
  assert.equal(layoutRegionBorderWidth(legacy), 2)
  const styled = { ...legacy, fillOpacity: 0.32, borderOpacity: 0.85, borderWidth: 6 }
  assert.equal(layoutRegionFillOpacity(styled), 0.32)
  assert.equal(layoutRegionBorderOpacity(styled), 0.85)
  assert.equal(layoutRegionBorderWidth(styled), 6)
  assert.equal(layoutRegionFillOpacity({ ...legacy, fillOpacity: 0 }), 0, '零透明度是有效值')
  assert.equal(layoutRegionBorderOpacity({ ...legacy, borderOpacity: 2 }), 1, '超界透明度钳制')
  assert.equal(layoutRegionBorderWidth({ ...legacy, borderWidth: -4 }), 1, '非法负粗细钳制到下限')
  const cleaned = sanitizeLayoutRegions('ROOM-1', [{ ...styled, fillOpacity: 0.5, borderOpacity: 0.25, borderWidth: 4 }])
  assert.equal(cleaned[0].fillOpacity, 0.5)
  assert.equal(cleaned[0].borderOpacity, 0.25)
  assert.equal(cleaned[0].borderWidth, 4)
}

// 10. 标准形状拖边：矩形固定对边单轴改尺寸，正圆绕圆心等比，旋转局部轴不退化。
{
  const rounded = changeLayoutRegionShape(makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'rect' }), 'roundedRect')
  const resized = resizeLayoutRegionShapeEdge(rounded, 0, [3000, -1000], [3000, -500])
  assert.ok(resized)
  assert.deepEqual(resized.boundsMm[2], rounded.boundsMm[2], '对边角 2 不动')
  assert.deepEqual(resized.boundsMm[3], rounded.boundsMm[3], '对边角 3 不动')
  assertPointClose(resized.boundsMm[0], [1000, -500])
  assertPointClose(resized.boundsMm[1], [5000, -500])
  assert.equal(resized.polygonMm.length, 36)
  assert.equal(resizeLayoutRegionShapeEdge(rounded, 0, [3000, -1000], [3000, -3000]), null, '拖过对边拒绝')

  const circle = changeLayoutRegionShape(makeRegion(rect(0, 0, 2000, 2000), { shape: 'rect' }), 'circle')
  const circleResized = resizeLayoutRegionShapeEdge(circle, 0, [1000, 0], [1000, 500])
  assert.ok(circleResized)
  assertSquareBounds(circleResized.boundsMm)
  assertPointClose(circleResized.boundsMm[0], [-500, 500], '正圆拖边绕原圆心等比')
  assert.ok(Math.abs(areaOf(circleResized.polygonMm) - areaOf(circle.polygonMm) * 2.25) < 1e-5)
}

// 11. 任意凹多边形 Ctrl 等比缩放：包围盒中心固定、顶点数和凹口保持、面积按平方增长。
{
  const ring = [[0, 0], [4000, 0], [4000, 1000], [2000, 1000], [2000, 3000], [0, 3000]]
  const center = [2000, 1500], start = ring[2]
  const target = [center[0] + (start[0] - center[0]) * 1.25, center[1] + (start[1] - center[1]) * 1.25]
  const scaled = scalePolygonContourUniform(ring, 2, point(start), point(target))
  assert.ok(scaled)
  assert.equal(scaled.length, ring.length)
  scaled.forEach((p, index) => assertPointClose(p, [center[0] + (ring[index][0] - center[0]) * 1.25, center[1] + (ring[index][1] - center[1]) * 1.25]))
  assert.ok(Math.abs(areaOf(scaled) - areaOf(ring) * 1.25 ** 2) < 1e-6)
  assert.equal(scalePolygonContourUniform(ring, 2, point(start), point(center)), null, '零缩放拒绝')
  const flipped = [center[0] - (start[0] - center[0]), center[1] - (start[1] - center[1])]
  assert.equal(scalePolygonContourUniform(ring, 2, point(start), point(flipped)), null, '翻转拒绝')
  assert.equal(scalePolygonContourUniform(ring, -1, point(start), point(target)), null, '非法顶点拒绝')
}

// 12. 矩形自由缩放（轴对齐与旋转）、多边形自由缩放与按角点修改边长。
{
  // 轴对齐矩形：固定对角，宽深独立缩放。
  const axisRect = rect(0, 0, 4000, 2000)
  const freeScaled = scaleRectangleContourFree(axisRect, 2, point([4000, 2000]), point([5000, 2600]))
  assert.ok(freeScaled)
  assertPointClose(freeScaled[0], [0, 0], '固定对角')
  assertPointClose(freeScaled[1], [5000, 0])
  assertPointClose(freeScaled[2], [5000, 2600])
  assertPointClose(freeScaled[3], [0, 2600])
  assert.equal(scaleRectangleContourFree(axisRect, 2, point([4000, 2000]), point([0, 2600])), null, '零宽拒绝')
  assert.equal(scaleRectangleContourFree(axisRect, 2, point([4000, 2000]), point([-100, 2600])), null, '翻转拒绝')

  // 旋转 30° 矩形：保持 90° 与旋转角，对角固定。
  const angle = Math.PI / 6
  const ux = Math.cos(angle), uy = Math.sin(angle)
  const vx = -uy, vy = ux
  const rotatedRect = [
    [0, 0],
    [ux * 4000, uy * 4000],
    [ux * 4000 + vx * 2000, uy * 4000 + vy * 2000],
    [vx * 2000, vy * 2000],
  ]
  const start = rotatedRect[2]
  const current = [start[0] + ux * 1000 + vx * 500, start[1] + uy * 1000 + vy * 500]
  const rotScaled = scaleRectangleContourFree(rotatedRect, 2, point(start), point(current))
  assert.ok(rotScaled)
  assertPointClose(rotScaled[0], [0, 0], '旋转矩形固定对角')
  assert.ok(Math.abs(distance(rotScaled[0], rotScaled[1]) - 5000) < 1e-6, '旋转矩形宽度更新为 5000')
  assert.ok(Math.abs(distance(rotScaled[0], rotScaled[3]) - 2500) < 1e-6, '旋转矩形深度更新为 2500')
  const e0x = rotScaled[1][0] - rotScaled[0][0], e0y = rotScaled[1][1] - rotScaled[0][1]
  const e3x = rotScaled[3][0] - rotScaled[0][0], e3y = rotScaled[3][1] - rotScaled[0][1]
  assert.ok(Math.abs(e0x * e3x + e0y * e3y) < 1e-6, '旋转矩形保持直角')

  // 非矩形多边形自由缩放：固定对侧包围盒边，按被拖顶点相对固定边的实际投影计算 sx/sy，确保被拖顶点跟手。
  const lShape = [[0, 0], [4000, 0], [4000, 1000], [2000, 1000], [2000, 3000], [0, 3000]]
  const lScaledH = scalePolygonContourFree(lShape, 2, point([4000, 1000]), point([5000, 1000]))
  assert.ok(lScaledH)
  assert.equal(lScaledH.length, 6)
  assertPointClose(lScaledH[0], [0, 0])
  assertPointClose(lScaledH[1], [5000, 0])
  assertPointClose(lScaledH[2], [5000, 1000], 'L 形横向拖动 V2 跟手')
  assertPointClose(lScaledH[5], [0, 3000])

  const lScaledV = scalePolygonContourFree(lShape, 2, point([4000, 1000]), point([4000, 2000]))
  assert.ok(lScaledV)
  assert.equal(lScaledV.length, 6)
  assertPointClose(lScaledV[2], [4000, 2000], 'L 形纵向拖动 V2 精确落在 Y=2000（非 1666.7）')
  assertPointClose(lScaledV[5], [0, 3000], 'L 形纵向拖动固定底边 Y=3000')
  assertPointClose(lScaledV[0], [0, 1500], 'L 形顶边按同一 sy=0.5 缩放')

  const lScaledDiag = scalePolygonContourFree(lShape, 2, point([4000, 1000]), point([5000, 2000]))
  assert.ok(lScaledDiag)
  assertPointClose(lScaledDiag[2], [5000, 2000], 'L 形斜向拖动 V2 精确跟手')
  assert.equal(scalePolygonContourFree(lShape, 2, point([4000, 1000]), point([0, 1000])), null, 'L 形零宽拒绝')
  assert.equal(scalePolygonContourFree(lShape, 2, point([4000, 1000]), point([4000, 3000])), null, 'L 形零高拒绝')

  // 按稳定顶点/边 ID 与显式 rectangleFrame 修改边长。
  const rectIds = ['R-0', 'R-1', 'R-2', 'R-3']
  const rectFrame = { angleDeg: 0, cornerVertexIds: { u0v0: 'R-0', u1v0: 'R-1', u1v1: 'R-2', u0v1: 'R-3' } }
  const resizedFrom2 = resizeEdgeFromVertex(axisRect, rectIds, ['R-1', 'R-2'], 'R-2', 3500, rectFrame)
  assert.ok(resizedFrom2)
  assertPointClose(resizedFrom2[0], [0, 0])
  assertPointClose(resizedFrom2[1], [4000, 0])
  assertPointClose(resizedFrom2[2], [4000, 3500])
  assertPointClose(resizedFrom2[3], [0, 3500])

  const resizedFrom0 = resizeEdgeFromVertex(axisRect, rectIds, ['R-0', 'R-1'], 'R-0', 5000, rectFrame)
  assert.ok(resizedFrom0)
  assertPointClose(resizedFrom0[1], [4000, 0], '固定边另一端 R-1')
  assertPointClose(resizedFrom0[0], [-1000, 0])
  assertPointClose(resizedFrom0[3], [-1000, 2000])

  const rotFrame = { angleDeg: 30, cornerVertexIds: { u0v0: 'R-0', u1v0: 'R-1', u1v1: 'R-2', u0v1: 'R-3' } }
  const resizedRot = resizeEdgeFromVertex(rotatedRect, rectIds, ['R-0', 'R-1'], 'R-1', 5000, rotFrame)
  assert.ok(resizedRot)
  assertPointClose(resizedRot[0], [0, 0])
  assert.ok(Math.abs(distance(resizedRot[0], resizedRot[1]) - 5000) < 1e-6)
  assert.ok(Math.abs(distance(resizedRot[0], resizedRot[3]) - 2000) < 1e-6)

  // 四点多边形模式（rectangleFrame=null）不传播对边，仅移动指定顶点。
  const resizedFourPoly = resizeEdgeFromVertex(axisRect, rectIds, ['R-1', 'R-2'], 'R-2', 3500, null)
  assert.ok(resizedFourPoly)
  assertPointClose(resizedFourPoly[0], [0, 0])
  assertPointClose(resizedFourPoly[1], [4000, 0])
  assertPointClose(resizedFourPoly[2], [4000, 3500])
  assertPointClose(resizedFourPoly[3], [0, 2000], '多边形模式不传播对边')

  // 非矩形只移动指定顶点。
  const lIds = ['L-0', 'L-1', 'L-2', 'L-3', 'L-4', 'L-5']
  const resizedL = resizeEdgeFromVertex(lShape, lIds, ['L-0', 'L-1'], 'L-1', 5500, null)
  assert.ok(resizedL)
  assertPointClose(resizedL[0], [0, 0])
  assertPointClose(resizedL[1], [5500, 0])
  assertPointClose(resizedL[2], [4000, 1000], '非矩形不联动其他顶点')

  // 非法输入与 >1mm 边界规则。
  assert.equal(resizeEdgeFromVertex(axisRect, rectIds, ['R-0', 'R-1'], 'R-2', 5000, rectFrame), null, '顶点不在该边上拒绝')
  assert.equal(resizeEdgeFromVertex(axisRect, rectIds, ['R-0', 'R-2'], 'R-2', 5000, rectFrame), null, '非相邻端点拒绝')
  assert.equal(resizeEdgeFromVertex(axisRect, rectIds, ['R-0', 'R-1'], 'R-1', 0, rectFrame), null, '零边长拒绝')
  assert.equal(resizeEdgeFromVertex(axisRect, rectIds, ['R-0', 'R-1'], 'R-1', 1, rectFrame), null, '等于 1mm 拒绝（要求 >1mm）')
  assert.ok(resizeEdgeFromVertex(axisRect, rectIds, ['R-0', 'R-1'], 'R-1', 1.5, rectFrame), '大于 1mm 允许')
  assert.equal(resizeEdgeFromVertex(axisRect, rectIds, ['R-0', 'R-1'], 'R-1', -100, rectFrame), null, '负边长拒绝')
}

console.log('bubble-contour: 12 groups of assertions passed')
