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
console.log('object-measurements: temporary two-object distance passed')
