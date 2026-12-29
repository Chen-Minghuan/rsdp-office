import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

const source = stripTypeScriptTypes(await readFile(new URL('../app/utils/projectBenchRoutes.ts', import.meta.url), 'utf8'))
const routes = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const { productSchemeRoute, productCanvasRoute } = routes
const context = { analysisId: 'A', renderExperiment: '1', confirmationId: 'UNTRUSTED', previewId: 'OLD', render: 'formal' }
const design = { floorId: 'F', zoneId: 'Z', analysisId: 'A', renderExperiment: '1' }
assert.deepEqual(productCanvasRoute('F', 'Z', context), { path: '/product-canvas', query: design })
assert.deepEqual(productCanvasRoute('F', 'Z', context, 'concept').query, { ...design, render: 'concept' })
assert.deepEqual(productCanvasRoute('F', 'Z', context, 'formal', 'P').query, { ...design, render: 'formal', previewId: 'P' })
assert.deepEqual(productSchemeRoute('F', 'Z', context).query, { ...design, mode: 'design', view: 'products' })

const withContext = productSchemeRoute('FLOOR-1', 'ROOM-1', {
  analysisId: 'ANALYSIS-1',
  renderExperiment: '1',
  mode: 'overview',
  view: 'drawing',
  zoneId: 'OTHER-ROOM',
  floorId: 'OTHER-FLOOR',
})
assert.equal(withContext.path, '/canvas')
assert.deepEqual(withContext.query, {
  floorId: 'FLOOR-1', mode: 'design', view: 'products', zoneId: 'ROOM-1',
  analysisId: 'ANALYSIS-1', renderExperiment: '1',
}, '只保留 analysisId 和 renderExperiment，不泄漏当前路由的其他参数')

assert.deepEqual(productSchemeRoute('FLOOR-1', 'ROOM-1').query, {
  floorId: 'FLOOR-1', mode: 'design', view: 'products', zoneId: 'ROOM-1',
}, '没有上下文时不新增参数')

assert.deepEqual(productSchemeRoute('FLOOR-1', 'ROOM-1', { analysisId: '', renderExperiment: 1 }).query, {
  floorId: 'FLOOR-1', mode: 'design', view: 'products', zoneId: 'ROOM-1',
}, '空值和非字符串上下文不写入 URL')

assert.deepEqual(productSchemeRoute('FLOOR-1', undefined).query, {
  floorId: 'FLOOR-1', mode: 'design', view: 'products',
}, '未指定空间时不写入 zoneId')

assert.deepEqual(productSchemeRoute(undefined, undefined).query, {
  mode: 'design', view: 'products',
}, '空 floorId 和 zoneId 不写入 URL')

console.log('productSchemeRoute 上下文通过：仅保留必要路由参数，空值和其他 query 不泄漏。')
