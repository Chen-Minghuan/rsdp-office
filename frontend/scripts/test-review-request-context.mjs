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
    if (!spec.startsWith('.') && !spec.startsWith('~/')) continue
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'), spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}

const { spaceReviewGeometrySignature, spaceReviewRequestStatus } = await import(await load(new URL('../app/utils/spatial/review.ts', import.meta.url)))
const zone = {
  id: 'ZONE-A', kind: 'zone', polygon: [[0, 0], [1000, 0], [1000, 800], [0, 800]],
  reviewUnit: 'mm', mmPerSourceUnit: 1, zoneType: 'OPEN_OFFICE', obstacles: [],
}
const context = {
  workspaceId: 'FLOOR-A', storageScope: 'USER-A', canvasRevision: 7,
  zoneGeometrySignature: spaceReviewGeometrySignature(zone),
}
const current = () => ({
  workspaceId: 'FLOOR-A', storageScope: 'USER-A', canvasRevision: 7,
  zoneGeometrySignature: spaceReviewGeometrySignature(zone),
})

assert.equal(spaceReviewRequestStatus(context, current()), null, '同账号、同楼层、同修订和同几何时可接受')
assert.equal(spaceReviewRequestStatus(context, { ...current(), canvasRevision: 8 }), 'canvas-changed', '等待期间任何新画布修订都使旧复核失效')
assert.equal(spaceReviewRequestStatus(context, { ...current(), zoneGeometrySignature: null }), 'canvas-changed', '目标空间删除后不得合并旧确认')
zone.polygon[1][0] = 1200
assert.equal(spaceReviewRequestStatus(context, current()), 'canvas-changed', '即使调用方漏增修订，几何签名变化也必须拦截')
zone.polygon[1][0] = 1000
assert.equal(spaceReviewRequestStatus(context, { ...current(), workspaceId: 'FLOOR-B' }), 'context-changed', '切楼层属于上下文变化')
assert.equal(spaceReviewRequestStatus(context, { ...current(), storageScope: 'USER-B' }), 'context-changed', '同楼层 ID 切账号也属于上下文变化')
assert.equal(spaceReviewRequestStatus(context, { ...current(), workspaceId: 'FLOOR-B', canvasRevision: 8 }), 'context-changed', '上下文变化优先，且不落入同页修改提示')

console.log('test-review-request-context: 7 assertions passed')
