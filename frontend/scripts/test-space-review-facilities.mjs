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

const { applyConfirmedSpaceGeometry, modifiedSpacesWithFacilities, spaceHasReviewContent, spaceReviewFacilitySummary, zoneReviewGeometryEquivalent } = await import(await load(new URL('../app/utils/spaceReviewFacilities.ts', import.meta.url)))
const { zoneOverlapPairs } = await import(await load(new URL('../app/utils/spatial/review.ts', import.meta.url)))
const zone = (id, status = 'STALE', offset = 0) => ({
  id, kind: 'zone', name: id, x: offset, y: 0, w: 6000, h: 4000,
  polygon: [[offset, 0], [offset + 6000, 0], [offset + 6000, 4000], [offset, 4000]],
  reviewUnit: 'mm', reviewConfirmation: { status, confirmedGeometry: { id } },
})
const cartLine = (id, zoneId) => ({ id, zoneId, zoneName: zoneId, productId: 'P1', qty: 2 })

// 1. 只有 STALE 且存在设施才阻断；CONFIRMED 带设施和 STALE 空空间都继续原流程。
{
  const confirmed = zone('CONFIRMED', 'CONFIRMED', 0)
  const staleEmpty = zone('EMPTY', 'STALE', 10000)
  const staleBusy = zone('BUSY', 'STALE', 20000)
  const objects = [confirmed, staleEmpty, staleBusy,
    { id: 'F1', kind: 'furniture', zoneId: 'CONFIRMED', productId: 'P1' },
    { id: 'F2', kind: 'furniture', zoneId: 'BUSY', productId: '' }]
  assert.deepEqual(modifiedSpacesWithFacilities([confirmed, staleEmpty, staleBusy], objects, []).map(item => item.zone.id), ['BUSY'])
  assert.equal(spaceHasReviewContent(staleEmpty, objects, []), false, '完全为空的空间才允许自动复核')
  assert.equal(spaceHasReviewContent(staleBusy, objects, []), true)
  assert.equal(spaceHasReviewContent(confirmed, objects, []), true, '内容判断不依赖空间确认状态')
}

// 2. 家具、各类障碍、泡泡区、通道、设施标注、附属内容和购物车均完整汇总。
{
  const target = zone('FULL')
  target.obstacles = ['COLUMN', 'SHAFT', 'DOOR_CLEARANCE', 'WINDOW', 'NO_PLACEMENT', 'OTHER'].map((kind, index) => ({ kind, obstacleId: String(index) }))
  target.layoutRegions = [{ regionId: 'R1' }, { regionId: 'R2' }]
  target.layoutPreferences = { channels: [{ id: 'C1' }], exclusions: [{ id: 'E1' }, { id: 'E2' }] }
  target.facilities = [{ facilityId: 'FA1' }]
  const objects = [target,
    { id: 'F1', kind: 'furniture', zoneId: 'FULL', productId: 'P1' },
    { id: 'N1', kind: 'note', zoneId: 'FULL' },
    { id: 'A1', kind: 'arrow', zoneId: 'FULL' },
    { id: 'R1', kind: 'reference', zoneId: 'FULL' },
    { id: 'OTHER-F', kind: 'furniture', zoneId: 'OTHER', productId: 'P2' }]
  const summary = spaceReviewFacilitySummary(target, objects, [cartLine('L1', 'FULL'), cartLine('L2', 'FULL'), cartLine('L3', 'OTHER')])
  const counts = Object.fromEntries(summary.groups.map(group => [group.key, group.count]))
  assert.equal(counts.furniture, 1)
  assert.equal(counts['obstacle-COLUMN'], 2)
  assert.equal(counts['obstacle-DOOR_CLEARANCE'], 1)
  assert.equal(counts['obstacle-WINDOW'], 1)
  assert.equal(counts['obstacle-NO_PLACEMENT'], 1)
  assert.equal(counts['obstacle-OTHER'], 1)
  assert.equal(counts['layout-regions'], 2)
  assert.equal(counts.channels, 1)
  assert.equal(counts['legacy-exclusions'], 2)
  assert.equal(counts.facilities, 1)
  assert.equal(counts.attachments, 3)
  assert.equal(counts.cart, 2)
  assert.equal(summary.canRevert, true)
}

// 3. 仅购物车商品也构成设施阻断；没有确认快照时不能撤回但仍可清空。
{
  const target = zone('CART-ONLY')
  target.reviewConfirmation = { status: 'STALE' }
  const [summary] = modifiedSpacesWithFacilities([target], [target], [cartLine('L1', 'CART-ONLY')])
  assert.deepEqual(summary.groups, [{ key: 'cart', label: '购物车', count: 1 }])
  assert.equal(summary.canRevert, false)
}

// 4. 撤回精确恢复白名单快照：旧快照缺失字段不残留，展示字段与非白名单内容不被快照覆盖。
{
  const target = zone('LEGACY')
  target.obstacles = [{ kind: 'COLUMN', obstacleId: 'NEW-COLUMN' }]
  target.actualWidthMm = 6000
  target.layoutRegions = [{ regionId: 'KEEP-REGION' }]
  target.facilities = [{ facilityId: 'KEEP-FACILITY' }]
  applyConfirmedSpaceGeometry(target, {
    id: 'LEGACY', zoneType: 'OPEN_OFFICE', reviewUnit: 'mm', mmPerSourceUnit: 1,
    actualDepthMm: 4000, polygon: [[0, 0], [4000, 0], [4000, 4000], [0, 4000]],
    x: 0, y: 0, w: 4000, h: 4000, name: '不应覆盖空间名称',
  })
  assert.equal(target.obstacles, undefined, '旧快照没有 obstacles 时不得保留撤回前新增障碍')
  assert.equal(target.actualWidthMm, undefined, '旧快照缺失的其他白名单字段同样移除')
  assert.equal(target.w, 4000)
  assert.equal(target.name, 'LEGACY')
  assert.equal(target.layoutRegions[0].regionId, 'KEEP-REGION')
  assert.equal(target.facilities[0].facilityId, 'KEEP-FACILITY')
}

// 5. 跨空间重叠检测覆盖容差与边界；主线允许重叠，不再从设施门禁中排除重叠空间。
{
  const movedEmpty = zone('A', 'STALE', 31000)
  const neighbor = zone('B', 'STALE', 34000)
  const objects = [{ id: 'FB', kind: 'furniture', zoneId: 'B', productId: 'P1' }]
  const cart = [cartLine('LB', 'B')]
  assert.deepEqual(zoneOverlapPairs([movedEmpty, neighbor]).map(pair => [pair.first.id, pair.second.id]), [['A', 'B']])
  assert.deepEqual(modifiedSpacesWithFacilities([movedEmpty, neighbor], objects, cart).map(item => item.zone.id), ['B'], '重叠空间仍按服务端 STALE 与设施决定是否进入门禁')

  // 共用边（零面积交集）和小容差接触都合法，不产生重叠对。
  const adjacent = zone('A', 'STALE', 28000)
  assert.deepEqual(zoneOverlapPairs([adjacent, neighbor]), [])
  const withinTolerance = zone('A', 'STALE', 28010)
  assert.deepEqual(zoneOverlapPairs([withinTolerance, neighbor]), [], '1% 容差内的接触不阻断复核')
  const clearlyOverlapping = zone('A', 'STALE', 28300)
  assert.equal(zoneOverlapPairs([clearlyOverlapping, neighbor]).length, 1)
  assert.deepEqual(modifiedSpacesWithFacilities([adjacent, neighbor], objects, cart).map(item => item.zone.id), ['B'])
}

// 6. 整体平移保持复核；轮廓或面积变化仍失效，即使面积不变也不能绕过边框变化判断。
{
  const original = zone('MOVE', 'CONFIRMED', 1000)
  original.zoneType = 'OPEN_OFFICE'
  original.mmPerSourceUnit = 1
  original.actualWidthMm = 6000
  original.actualDepthMm = 4000
  const moved = { ...original, x: 3500, y: -700,
    polygon: original.polygon.map(([x, y]) => [x + 2500, y - 700]) }
  assert.equal(zoneReviewGeometryEquivalent(original, moved), true, '世界坐标整体平移不改变轮廓形状或面积')
  const resized = { ...moved, w: 6500, actualWidthMm: 6500,
    polygon: [[3500, -700], [10000, -700], [10000, 3300], [3500, 3300]] }
  assert.equal(zoneReviewGeometryEquivalent(moved, resized), false, '宽度或面积变化必须重新复核')
  const sameAreaDifferentBorder = { ...original, w: 12000, h: 2000, actualWidthMm: 12000, actualDepthMm: 2000,
    polygon: [[1000, 0], [13000, 0], [13000, 2000], [1000, 2000]] }
  assert.equal(zoneReviewGeometryEquivalent(original, sameAreaDifferentBorder), false, '面积相同但边框改变仍需重新复核')
  assert.equal(zoneReviewGeometryEquivalent(original, { ...moved, zoneType: 'MEETING_ROOM' }), false, '用途变化沿用原失效规则')
  const legacy = { ...original, polygon: undefined }
  assert.equal(zoneReviewGeometryEquivalent(legacy, { ...legacy, x: 9000, y: 800 }), true, '旧矩形空间平移同样豁免')
}

console.log('test-space-review-facilities: all 6 cases passed')
