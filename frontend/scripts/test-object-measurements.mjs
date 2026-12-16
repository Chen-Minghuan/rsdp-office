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
const { ringDistance, collectMeasureTargets, linkAnnotationLabels, wallEdgeId, parseWallEdgeId, pointToSegmentDistanceMm } = await import(await load(new URL('../app/utils/objectMeasurements.ts', import.meta.url)))
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
assert.equal(ringDistance(rect(0, 0, 100, 100), rect(150, 0, 100, 100)).distanceMm, 50)
assert.equal(ringDistance(rect(0, 0, 100, 100), rect(50, 50, 100, 100)).distanceMm, 0)
// PR #84：部分重叠的 0mm 标注必须位于真实交集内，不得使用首条边起点。
const overlapA = rect(0, 0, 100, 100)
const overlapB = rect(50, -20, 100, 40)
const overlap = ringDistance(overlapA, overlapB)
assert.equal(overlap.distanceMm, 0)
assert.deepEqual(overlap.from, [75, 10], '重叠交集 x=50–100、y=0–20 的中心')
assert.deepEqual(overlap.to, overlap.from)
assert.deepEqual(ringDistance(overlapB, overlapA).from, [75, 10], '交换端点顺序不改变交集标注点')
const zone = { id: 'Z', polygon: rect(0, 0, 1000, 1000) }
const furniture = [
  { id: 'A', kind: 'furniture', zoneId: 'Z', x: 100, y: 100, w: 100, h: 100, rotation: 0 },
  { id: 'B', kind: 'furniture', zoneId: 'Z', x: 250, y: 100, w: 100, h: 100, rotation: 0 },
]
const skirting = { facilityId: 'S1', kind: 'SKIRTING', shape: 'polyline', spaceId: 'Z', pointsMm: [[250, 0], [600, 0]], visible: true }
const facilities = [skirting]
const targets = collectMeasureTargets({ zone, furniture, facilities, obstacles: [], regions: [], channels: [] })
const link = { id: 'temporary', fromKind: 'furniture', fromId: 'A', toKind: 'furniture', toId: 'B' }
assert.equal(linkAnnotationLabels([link], targets)[0].distanceMm, 50)
assert.deepEqual(linkAnnotationLabels([{ ...link, toId: 'missing' }], targets), [])

// 踢脚线（polyline 设施）进入测距目标，家具↔踢脚线出读数
const skirtingTarget = targets.find(target => target.kind === 'facility' && target.id === 'S1')
assert.ok(skirtingTarget, 'skirting polyline should be a measure target')
assert.equal(skirtingTarget.label, '踢脚线')
assert.equal(linkAnnotationLabels([{ id: 't', fromKind: 'furniture', fromId: 'B', toKind: 'facility', toId: 'S1' }], targets)[0].distanceMm, 100)

// 墙边：每条边一个目标，家具↔墙、踢脚线↔墙均可测
assert.equal(wallEdgeId('Z', 2), 'Z#wall-2')
assert.deepEqual(parseWallEdgeId('Z#wall-2'), { zoneId: 'Z', edgeIndex: 2 })
assert.equal(parseWallEdgeId('Z'), null)
const wallTargets = targets.filter(target => target.kind === 'wall')
assert.equal(wallTargets.length, 4)
assert.equal(linkAnnotationLabels([{ id: 't', fromKind: 'furniture', fromId: 'B', toKind: 'wall', toId: 'Z#wall-0' }], targets)[0].distanceMm, 100)
assert.equal(linkAnnotationLabels([{ id: 't', fromKind: 'facility', fromId: 'S1', toKind: 'wall', toId: 'Z#wall-0' }], targets)[0].distanceMm, 0)

// 点到墙边距离（吸附判定）
assert.equal(pointToSegmentDistanceMm([500, 30], [0, 0], [1000, 0]), 30)
assert.equal(pointToSegmentDistanceMm([1200, 0], [0, 0], [1000, 0]), 200)
// 平行边最近点不唯一：取重叠段中点，标注线落在中部而非边端点
const parallel = ringDistance(rect(0, 100, 400, 100), rect(100, 0, 200, 50))
assert.equal(parallel.distanceMm, 50)
assert.deepEqual(parallel.from, [200, 100])
assert.deepEqual(parallel.to, [200, 50])
// 坐标点端点：两点为标尺（宽深+斜距），对象↔点为边到点最短距离，点在环内为 0
const rulerLink = { id: 'r', fromKind: 'point', fromId: '', toKind: 'point', toId: '', fromPoint: [0, 0], toPoint: [1200, 1600] }
const rulerLabel = linkAnnotationLabels([rulerLink], targets)[0]
assert.equal(rulerLabel.distanceMm, 2000)
assert.equal(rulerLabel.text, '宽 1,200 × 深 1,600 mm · 斜距 2,000 mm')
assert.equal(rulerLabel.fromIsPoint, true)
const furniturePoint = linkAnnotationLabels([{ id: 'fp', fromKind: 'furniture', fromId: 'A', toKind: 'point', toId: '', toPoint: [150, 300] }], targets)[0]
assert.equal(furniturePoint.distanceMm, 100, '家具底边到点的垂距')
assert.deepEqual(furniturePoint.from, [150, 200])
assert.deepEqual(furniturePoint.to, [150, 300])
assert.equal(furniturePoint.toIsPoint, true)
assert.equal(linkAnnotationLabels([{ id: 'ip', fromKind: 'furniture', fromId: 'A', toKind: 'point', toId: '', toPoint: [150, 150] }], targets)[0].distanceMm, 0, '点在家具占地内为 0')

// PR #84 评审：旋转家具必须按真实轮廓，不得把外接矩形角落的空白算进占地。
const rotatedTargets = collectMeasureTargets({
  zone,
  furniture: [{ id: 'ROTATED', kind: 'furniture', zoneId: 'Z', x: 0, y: 0, w: 1000, h: 1000, rotation: 45 }],
  facilities: [], obstacles: [], regions: [], channels: [],
})
const rotatedPoint = linkAnnotationLabels([{ id: 'rp', fromKind: 'furniture', fromId: 'ROTATED', toKind: 'point', toId: '', toPoint: [1200, 0] }], rotatedTargets)[0]
assert.ok(Math.abs(rotatedPoint.distanceMm - (1200 / Math.SQRT2 - 500)) < 1e-6, '旋转 45° 家具到点的真实净距约 349mm，不得误读为 0')

// 两件家具的外接矩形重叠时，正净距仍应取旋转边到另一件家具的最近点。
const nearFurniture = { ...furniture[1], id: 'NEAR', x: 0, y: 0, w: 126.8, h: 126.8 }
const nearTarget = collectMeasureTargets({ zone, furniture: [nearFurniture], facilities: [], obstacles: [], regions: [], channels: [] })
const rotatedFurnitureLink = { ...link, fromId: 'ROTATED', toId: 'NEAR' }
const rotatedPair = linkAnnotationLabels([rotatedFurnitureLink], [...rotatedTargets, ...nearTarget])[0]
const expectedGap = (1000 - 2 * nearFurniture.w) / Math.SQRT2 - 500
assert.ok(Math.abs(rotatedPair.distanceMm - expectedGap) < 1e-6, '外接矩形重叠的两件家具仍相隔约 27.8 mm')
assert.deepEqual(rotatedPair.to, [126.8, 126.8])
assert.ok(Math.abs(Math.hypot(rotatedPair.from[0] - rotatedPair.to[0], rotatedPair.from[1] - rotatedPair.to[1]) - expectedGap) < 1e-6)
assert.match(rotatedPair.text, /28 mm/)
const touchingSize = (1000 - 500 * Math.SQRT2) / 2
for (const size of [touchingSize, touchingSize + 10]) {
  const touching = collectMeasureTargets({ zone, furniture: [{ ...nearFurniture, w: size, h: size }], facilities: [], obstacles: [], regions: [], channels: [] })
  assert.ok(linkAnnotationLabels([rotatedFurnitureLink], [...rotatedTargets, ...touching])[0].distanceMm < 1e-6, '实际接触或相交仍显示 0 mm')
}

// 折线自身没有内部，但完全位于闭合家具占地内时，净距按任务约定为 0。
const containedLine = { facilityId: 'INSIDE', kind: 'SKIRTING', shape: 'polyline', spaceId: 'Z', pointsMm: [[120, 120], [180, 180]], visible: true }
const containedTargets = collectMeasureTargets({ zone, furniture: [furniture[0]], facilities: [containedLine], obstacles: [], regions: [], channels: [] })
const contained = linkAnnotationLabels([{ id: 'inside', fromKind: 'furniture', fromId: 'A', toKind: 'facility', toId: 'INSIDE' }], containedTargets)[0]
assert.equal(contained.distanceMm, 0, '折线完全位于家具占地内时净距为 0')
assert.deepEqual(contained.from, contained.to, '包含判 0 不画穿模距离线')
console.log('object-measurements: temporary two-object distance passed')
