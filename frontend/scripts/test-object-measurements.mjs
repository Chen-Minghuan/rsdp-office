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
const { ringDistance, collectMeasureTargets, linkAnnotationLabels } = await import(await load(new URL('../app/utils/objectMeasurements.ts', import.meta.url)))
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
assert.equal(ringDistance(rect(0, 0, 100, 100), rect(150, 0, 100, 100)).distanceMm, 50)
assert.equal(ringDistance(rect(0, 0, 100, 100), rect(50, 50, 100, 100)).distanceMm, 0)
const zone = { id: 'Z', polygon: rect(0, 0, 1000, 1000) }
const furniture = [
  { id: 'A', kind: 'furniture', zoneId: 'Z', x: 100, y: 100, w: 100, h: 100, rotation: 0 },
  { id: 'B', kind: 'furniture', zoneId: 'Z', x: 250, y: 100, w: 100, h: 100, rotation: 0 },
]
const targets = collectMeasureTargets({ zone, furniture, facilities: [], obstacles: [], regions: [], channels: [] })
const link = { id: 'temporary', fromKind: 'furniture', fromId: 'A', toKind: 'furniture', toId: 'B' }
assert.equal(linkAnnotationLabels([link], targets)[0].distanceMm, 50)
assert.deepEqual(linkAnnotationLabels([{ ...link, toId: 'missing' }], targets), [])
console.log('object-measurements: temporary two-object distance passed')
