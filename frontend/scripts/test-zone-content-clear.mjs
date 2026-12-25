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

const {
  structuralContentForZones, zoneStructuralContent, hasStructuralContent, clearZoneStructuralPatch,
} = await import(await load(new URL('../app/utils/spatial/zoneContent.ts', import.meta.url)))
const { planZoneContentClear } = await import(await load(new URL('../app/utils/cartLineReduction.ts', import.meta.url)))

function zone(id, extra = {}) {
  return {
    id, kind: 'zone', name: '空间' + id, zoneType: 'OPEN_OFFICE',
    polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
    x: 0, y: 0, w: 4000, h: 3000,
    sourcePolygon: [[0, 0], [100, 0], [100, 75], [0, 75]],
    reviewUnit: 'mm', mmPerSourceUnit: 40,
    measureLinks: [{ id: 'M-' + id, from: [0, 0], to: [1000, 0], label: '4000' }],
    layoutPreferences: { targetSeats: 6, objective: 'max-capacity', channels: [{ id: 'C1' }], exclusions: [{ id: 'E1' }] },
    obstacles: [{ obstacleId: 'O1', kind: 'COLUMN' }],
    layoutRegions: [{ regionId: 'R1' }],
    facilities: [{ facilityId: 'FAC1' }],
    ...extra,
  }
}
const furniture = (id, zoneId, productId = 'P1', lineId) => ({
  id, kind: 'furniture', zoneId, x: 0, y: 0, w: 1200, h: 600, productId,
  productSelection: lineId ? { cartLineId: lineId } : undefined,
})
const cartLine = (id, qty, zoneId, zoneName = zoneId, productId = 'P1') => ({ id, projectId: 'F1', zoneId, zoneName, productId, qty })
const clone = value => JSON.parse(JSON.stringify(value))

// 1. 结构类内容统计：家具/商品、九类障碍、布置区、通道、设施、自有与共享购物车行；批注等不计入。
{
  const kinds = ['DOOR_OPENING', 'DOOR_CLEARANCE', 'DOUBLE_DOOR', 'SLIDING_DOOR', 'WINDOW', 'NO_PLACEMENT', 'COLUMN', 'SHAFT', 'OTHER']
  const z = zone('Z1', {
    obstacles: kinds.map((kind, index) => ({ obstacleId: 'O' + index, kind })),
    layoutPreferences: { channels: [{ id: 'C1' }, { id: 'C2' }], exclusions: [{ id: 'E1' }] },
  })
  const z2 = zone('Z2')
  const objects = [
    z, z2,
    furniture('F1', 'Z1', 'P1', 'L1'),
    furniture('F2', 'Z1', 'P1', 'L1'),
    furniture('F3', 'Z1', 'P2'),
    furniture('F4', 'Z2', 'P1', 'L1'),
    { id: 'N1', kind: 'note', zoneId: 'Z1', x: 0, y: 0, text: '批注' },
    { id: 'A1', kind: 'arrow', zoneId: 'Z1', points: [] },
    { id: 'REF1', kind: 'reference', zoneId: 'Z1', url: '/ref.png', x: 0, y: 0, w: 100, h: 100 },
  ]
  const cart = [
    cartLine('L1', 3, 'Z1'),
    cartLine('L2', 1, 'Z1'),
    cartLine('L3', 2, 'Z2', 'Z2', 'P9'),
  ]
  const content = zoneStructuralContent(z, objects, cart)
  assert.equal(content.furniture, 3)
  assert.equal(content.selectedProducts, 3)
  assert.equal(content.obstacles, 9)
  assert.deepEqual(content.obstacleKinds, {
    DOOR_OPENING: 1, DOOR_CLEARANCE: 1, DOUBLE_DOOR: 1, SLIDING_DOOR: 1, WINDOW: 1, NO_PLACEMENT: 1, COLUMN: 1, SHAFT: 1, OTHER: 1,
  })
  assert.equal(content.layoutRegions, 1)
  assert.equal(content.channels, 2)
  assert.equal(content.legacyExclusions, 1)
  assert.equal(content.facilities, 1)
  assert.equal(content.cartLines, 2, '自有行 L2 与被本空间家具引用的共享行 L1 去重计入')
  assert.equal(content.total, 3 + 9 + 1 + 2 + 1 + 1 + 2)
  assert.equal(hasStructuralContent(content), true)
  const both = structuralContentForZones([z, z2], objects, cart)
  assert.equal(both.furniture, 4)
  assert.equal(both.cartLines, 3, '多空间合并统计时共享购物车行按行 ID 去重')

  const annotationOnly = zone('Z3', { obstacles: [], layoutRegions: [], facilities: [], layoutPreferences: {} })
  const annotationObjects = [
    annotationOnly,
    { id: 'N2', kind: 'note', zoneId: 'Z3', text: '仅批注' },
    { id: 'A2', kind: 'arrow', zoneId: 'Z3' },
    { id: 'REF2', kind: 'reference', zoneId: 'Z3' },
  ]
  const empty = zoneStructuralContent(annotationOnly, annotationObjects, [])
  assert.equal(empty.total, 0)
  assert.equal(empty.cartLines, 0)
  assert.equal(hasStructuralContent(empty), false, '只有批注/箭头/参考图/测距不触发拦截')

  const legacyOnly = zone('Z4', {
    obstacles: [], layoutRegions: [], facilities: [],
    layoutPreferences: { targetSeats: 2, exclusions: [{ id: 'LEGACY-ONLY' }] },
  })
  const legacyContent = zoneStructuralContent(legacyOnly, [legacyOnly], [])
  assert.equal(legacyContent.legacyExclusions, 1)
  assert.equal(legacyContent.total, 1)
  assert.equal(hasStructuralContent(legacyContent), true, '只有旧禁放区也必须触发拦截')
}

// 2. 清空补丁：仅移除结构字段与 channels/旧 exclusions，保留名称、轮廓、测距与其他排版偏好。
{
  const z = zone('Z1')
  const before = clone(z)
  const patch = clearZoneStructuralPatch(z)
  assert.deepEqual(patch.obstacles, [])
  assert.deepEqual(patch.layoutRegions, [])
  assert.deepEqual(patch.facilities, [])
  assert.deepEqual(patch.layoutPreferences, { targetSeats: 6, objective: 'max-capacity' })
  assert.deepEqual(z, before, '补丁不得就地改写原空间')
  const applied = { ...z, ...patch }
  assert.equal(applied.name, '空间Z1')
  assert.equal(applied.zoneType, 'OPEN_OFFICE')
  assert.deepEqual(applied.polygon, z.polygon)
  assert.deepEqual(applied.measureLinks, z.measureLinks)
  assert.equal(applied.layoutPreferences.channels, undefined)
  assert.equal(applied.layoutPreferences.exclusions, undefined)
}

// 3. 清空计划：共享行拆分并重绑，目标空间自有手动行删除，目标空间结构清空；批注等与其他空间保留。
{
  const z1 = zone('Z1')
  const z2 = zone('Z2')
  const z3 = zone('Z3')
  const objects = [
    z1, z2, z3,
    furniture('F1', 'Z1', 'P1', 'L1'),
    furniture('F2', 'Z2', 'P1', 'L1'),
    furniture('F3', 'Z3', 'P1', 'L1'),
    furniture('F4', 'Z2', 'P2', 'L2'),
    { id: 'N1', kind: 'note', zoneId: 'Z1', text: '保留批注' },
    { id: 'A1', kind: 'arrow', zoneId: 'Z1' },
    { id: 'REF1', kind: 'reference', zoneId: 'Z1' },
  ]
  const cart = [
    cartLine('L1', 3, 'Z1'),
    cartLine('L2', 2, 'Z1', 'Z1', 'P9'),
    cartLine('L3', 4, 'Z2', 'Z2', 'P3'),
  ]
  const originalObjects = clone(objects)
  const originalCart = clone(cart)
  let serial = 0
  const plan = planZoneContentClear(objects, cart, new Set(['Z1']), () => 'new-' + ++serial)
  assert.deepEqual(objects, originalObjects, '清空计划不得就地改写原始对象')
  assert.deepEqual(cart, originalCart, '清空计划不得就地改写原始购物车')

  const remainingFurniture = plan.objects.filter(object => object.kind === 'furniture')
  assert.deepEqual(remainingFurniture.map(item => [item.id, item.zoneId]), [
    ['F2', 'Z2'], ['F3', 'Z3'], ['F4', 'Z2'],
  ])
  assert.deepEqual(plan.removedFurniture.map(item => item.id), ['F1'])
  const f2 = remainingFurniture.find(item => item.id === 'F2')
  const f3 = remainingFurniture.find(item => item.id === 'F3')
  assert.equal(f2.productSelection.cartLineId, 'L1', '原行归到保留空间后保留行 ID')
  assert.equal(f3.productSelection.cartLineId, 'new-1', '其他保留空间拆出新行并重绑')
  assert.deepEqual(plan.cart.map(row => [row.id, row.zoneId, row.qty, row.productId]), [
    ['L1', 'Z2', 1, 'P1'],
    ['new-1', 'Z3', 1, 'P1'],
    ['L3', 'Z2', 4, 'P3'],
  ])
  const clearedZone = plan.objects.find(object => object.id === 'Z1')
  assert.equal(clearedZone.name, '空间Z1')
  assert.deepEqual(clearedZone.obstacles, [])
  assert.deepEqual(clearedZone.layoutRegions, [])
  assert.deepEqual(clearedZone.facilities, [])
  assert.deepEqual(clearedZone.layoutPreferences, { targetSeats: 6, objective: 'max-capacity' })
  assert.deepEqual(clearedZone.measureLinks, z1.measureLinks)
  assert.ok(plan.objects.some(object => object.id === 'N1' && object.zoneId === 'Z1'), '批注保留')
  assert.ok(plan.objects.some(object => object.id === 'A1' && object.zoneId === 'Z1'), '箭头保留')
  assert.ok(plan.objects.some(object => object.id === 'REF1' && object.zoneId === 'Z1'), '参考图保留')
  assert.deepEqual(plan.objects.find(object => object.id === 'Z2').obstacles, z2.obstacles)
  assert.deepEqual(plan.objects.find(object => object.id === 'Z3').layoutPreferences, z3.layoutPreferences)
}

// 4. 目标空间只有手动加购行、没有家具时也能清空购物车行；多空间同时清空时仅保留第三空间。
{
  const z1 = zone('Z1', { obstacles: [], layoutRegions: [], facilities: [], layoutPreferences: {} })
  const z2 = zone('Z2')
  const z3 = zone('Z3')
  const objects = [
    z1, z2, z3,
    furniture('F1', 'Z1', 'P1', 'L1'),
    furniture('F2', 'Z2', 'P1', 'L1'),
    furniture('F3', 'Z3', 'P1', 'L1'),
  ]
  const cart = [cartLine('L1', 3, 'Z1'), cartLine('L2', 2, 'Z1', 'Z1', 'P9')]
  const plan = planZoneContentClear(objects, cart, ['Z1', 'Z3'], () => 'new-2')
  assert.deepEqual(plan.removedFurniture.map(item => item.id), ['F1', 'F3'])
  assert.deepEqual(plan.cart.map(row => [row.id, row.zoneId, row.qty]), [['L1', 'Z2', 1]])
  const f2 = plan.objects.find(object => object.id === 'F2')
  assert.equal(f2.productSelection.cartLineId, 'L1')
  assert.deepEqual(plan.objects.find(object => object.id === 'Z1').obstacles, [], '结构已清空的空间仍标记为已清空')
  assert.deepEqual(plan.objects.find(object => object.id === 'Z3').facilities, [])
}

// 5. 仅目标空间手动加购行（无家具）：整行移除，不再影响其他空间。
{
  const z1 = zone('Z1', { obstacles: [], layoutRegions: [], facilities: [], layoutPreferences: {} })
  const z2 = zone('Z2')
  const cart = [cartLine('L1', 2, 'Z1'), cartLine('L2', 1, 'Z2')]
  const plan = planZoneContentClear([z1, z2], cart, ['Z1'], () => 'unused')
  assert.deepEqual(plan.removedFurniture, [])
  assert.deepEqual(plan.cart, [cart[1]])
}

// 6. 共享行已只被保留空间引用时，清空原属空间仍须改挂行归属。
{
  const z1 = zone('Z1', { obstacles: [], layoutRegions: [], facilities: [], layoutPreferences: {} })
  const z2 = zone('Z2', { obstacles: [], layoutRegions: [], facilities: [], layoutPreferences: {} })
  const objects = [z1, z2, furniture('F-B', 'Z2', 'P1', 'L-SHARED')]
  const cart = [cartLine('L-SHARED', 1, 'Z1')]
  const plan = planZoneContentClear(objects, cart, ['Z1'], () => 'unused')
  assert.deepEqual(plan.removedFurniture, [])
  assert.deepEqual(plan.cart.map(row => [row.id, row.zoneId, row.zoneName, row.qty]), [['L-SHARED', 'Z2', '空间Z2', 1]])
  assert.equal(plan.objects.find(object => object.id === 'F-B').productSelection.cartLineId, 'L-SHARED')
}

console.log('test-zone-content-clear: all cases passed')
