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
  changeLayoutRegionShape, resizeLayoutRegionShape, sanitizeLayoutRegions,
  layoutRegionBorderColor, layoutRegionBorderStyle, layoutRegionControlRing,
  transformLayoutRegionGeometry, layoutRegionProblem, LAYOUT_REGION_CIRCLE_SEGMENTS,
} = regions
const { scaleRectangleContourUniform } = await import(await load(new URL('../app/utils/spatial/contourTransform.ts', import.meta.url)))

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

// 4. 旋转正方形拖角仍是正圆：固定对角、统一比例，禁止翻转和退化。
{
  const anchor = [-2000, 1500], u = [1200, 1600], v = [-1600, 1200]
  const bounds = [anchor, [anchor[0] + u[0], anchor[1] + u[1]], [anchor[0] + u[0] + v[0], anchor[1] + u[1] + v[1]], [anchor[0] + v[0], anchor[1] + v[1]]]
  const circle = changeLayoutRegionShape(makeRegion(rect(0, 0, 10, 10), { shape: 'rect', polygonMm: bounds, boundsMm: bounds }), 'circle')
  assertSquareBounds(circle.boundsMm)
  const start = circle.boundsMm[2]
  const fixed = circle.boundsMm[0]
  const target = [fixed[0] + (start[0] - fixed[0]) * 1.4, fixed[1] + (start[1] - fixed[1]) * 1.4]
  const resized = resizeLayoutRegionShape(circle, 2, target)
  assert.ok(resized)
  assertPointClose(resized.boundsMm[0], fixed, '固定对角不动')
  assertPointClose(resized.boundsMm[2], target, '等比拖到目标角')
  assertSquareBounds(resized.boundsMm)
  assert.ok(Math.abs(areaOf(resized.polygonMm) - areaOf(circle.polygonMm) * 1.4 ** 2) < 1e-5)
  assert.equal(resizeLayoutRegionShape(circle, 2, fixed), null, '零缩放拒绝')
  const flipped = [fixed[0] - (start[0] - fixed[0]), fixed[1] - (start[1] - fixed[1])]
  assert.equal(resizeLayoutRegionShape(circle, 2, flipped), null, '翻转拒绝')
}

// 5. 多边形不参与标准形状转换或四角缩放，共享变换同步 boundsMm。
{
  const polygon = makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'polygon' })
  assert.equal(changeLayoutRegionShape(polygon, 'circle'), null)
  assert.equal(resizeLayoutRegionShape(polygon, 0, [4500, -3000]), null)
  const rounded = changeLayoutRegionShape(makeRegion(rect(1000, 1000, 4000, 2000), { shape: 'rect' }), 'roundedRect')
  const transformed = transformLayoutRegionGeometry(rounded, ([x, y]) => [-y * 2, x * 3])
  for (const key of ['polygonMm', 'boundsMm']) {
    transformed[key].forEach((point, index) => assert.deepEqual(point, [-rounded[key][index][1] * 2, rounded[key][index][0] * 3]))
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

console.log('bubble-contour: 8 groups of assertions passed')
