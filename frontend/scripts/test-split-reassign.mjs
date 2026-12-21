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

const { planSplitReassignment, planSplitGeometry } = await import(await load(new URL('../app/utils/spatial/splitReassign.ts', import.meta.url)))
const { planZoneDeletion, planZoneContentClear } = await import(await load(new URL('../app/utils/cartLineReduction.ts', import.meta.url)))

let uuidCounter = 0
const newId = () => `line-new-${++uuidCounter}`
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]

// 1. 拆分后家具、选品清单（含共享行拆分）、障碍/门窗/泡泡/设施按实际位置重分配到新房间
{
  const zoneA = {
    id: 'Z-A', kind: 'zone', name: '大办公区', zoneType: 'OPEN_OFFICE',
    x: 0, y: 0, w: 6000, h: 4000, polygon: rect(0, 0, 6000, 4000),
    reviewUnit: 'mm', seats: 0, note: '', tone: 'blue',
    obstacles: [
      {
        obstacleId: 'OBS-COL-RIGHT', kind: 'COLUMN', spaceId: 'Z-A',
        geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[4500, -500], [5000, -500], [5000, -1000], [4500, -1000]], outerVertexIds: ['0', '1', '2', '3'], holes: [], holeVertexIds: [] },
        excludesFloorArea: true, source: 'MANUAL',
      },
      {
        obstacleId: 'OBS-WIN-LEFT', kind: 'WINDOW', spaceId: 'Z-A',
        geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[300, 0.5], [1500, 0.5], [1500, -0.5], [300, -0.5]], outerVertexIds: ['0', '1', '2', '3'], holes: [], holeVertexIds: [] },
        excludesFloorArea: false, source: 'MANUAL',
      },
    ],
    layoutRegions: [
      { regionId: 'REG-RIGHT', spaceId: 'Z-A', name: '右侧泡泡', polygonMm: rect(4200, -2500, 1200, 1000), isPrimary: true, visible: true, enabled: true },
    ],
    facilities: [
      { facilityId: 'FAC-RIGHT', kind: 'POWER_OUTLET', subKind: 'floor', shape: 'polygon', spaceId: 'Z-A', pointsMm: rect(4300, -3200, 180, 180) },
    ],
  }
  const zoneB = {
    id: 'Z-B', kind: 'zone', name: '切割条', zoneType: 'CORRIDOR',
    x: 2000, y: 0, w: 2000, h: 4000, polygon: rect(2000, 0, 2000, 4000),
    reviewUnit: 'mm', seats: 0, note: '', tone: 'green',
  }
  const deskLeft = {
    id: 'F-LEFT', kind: 'furniture', zoneId: 'Z-A', productId: 'P-1', label: '左侧工位',
    x: 400, y: 500, w: 1200, h: 600, rotation: 0, layoutConfirmed: true,
    productSelection: { productId: 'P-1', cartLineId: 'LINE-1' },
  }
  const deskRight = {
    id: 'F-RIGHT', kind: 'furniture', zoneId: 'Z-A', productId: 'P-1', label: '右侧工位',
    x: 4400, y: 500, w: 1200, h: 600, rotation: 0, layoutConfirmed: true,
    productSelection: { productId: 'P-1', cartLineId: 'LINE-1' },
  }
  const objects = [zoneA, zoneB, deskLeft, deskRight]
  const cart = [
    { id: 'LINE-1', productId: 'P-1', zoneId: 'Z-A', zoneName: '大办公区', qty: 2 },
  ]

  const leftPiece = { zone: { ...zoneA, polygon: rect(0, 0, 2000, 4000), x: 0, y: 0, w: 2000, h: 4000 }, ring: rect(0, 0, 2000, 4000) }
  const rightPiece = { zone: { ...zoneA, id: 'Z-A-2', name: '大办公区 2', polygon: rect(4000, 0, 2000, 4000), x: 4000, y: 0, w: 2000, h: 4000 }, ring: rect(4000, 0, 2000, 4000) }
  const splits = new Map([
    ['Z-A', [leftPiece, rightPiece]],
    ['Z-B', []],
  ])

  const res = planSplitReassignment(objects, cart, splits, newId)
  assert.ok(!('problem' in res), 'valid split succeeds: ' + JSON.stringify(res))

  const nextLeftDesk = res.objects.find(o => o.id === 'F-LEFT')
  const nextRightDesk = res.objects.find(o => o.id === 'F-RIGHT')
  assert.equal(nextLeftDesk.zoneId, 'Z-A')
  assert.equal(nextRightDesk.zoneId, 'Z-A-2')
  assert.equal(nextLeftDesk.layoutConfirmed, false)
  assert.equal(nextRightDesk.layoutConfirmed, false)

  const leftRow = res.cart.find(c => c.zoneId === 'Z-A')
  const rightRow = res.cart.find(c => c.zoneId === 'Z-A-2')
  assert.equal(leftRow.qty, 1)
  assert.equal(rightRow.qty, 1)
  assert.equal(rightRow.zoneName, '大办公区 2')
  assert.equal(nextLeftDesk.productSelection.cartLineId, leftRow.id)
  assert.equal(nextRightDesk.productSelection.cartLineId, rightRow.id)
  assert.notEqual(leftRow.id, rightRow.id)

  const nextLeftZone = res.objects.find(o => o.id === 'Z-A')
  const nextRightZone = res.objects.find(o => o.id === 'Z-A-2')
  assert.deepEqual(nextLeftZone.obstacles.map(o => o.obstacleId), ['OBS-WIN-LEFT'])
  assert.deepEqual(nextRightZone.obstacles.map(o => o.obstacleId), ['OBS-COL-RIGHT'])
  assert.equal(nextRightZone.obstacles[0].spaceId, 'Z-A-2')
  assert.equal(nextRightZone.layoutRegions[0].spaceId, 'Z-A-2')
  assert.equal(nextRightZone.facilities[0].spaceId, 'Z-A-2')
}

// 2. 横跨拆分边界或位于被剔除重叠区的家具/标注必须拦截并给出清晰中文提示
{
  const zoneA = {
    id: 'Z-A', kind: 'zone', name: 'A区', zoneType: 'OPEN_OFFICE',
    x: 0, y: 0, w: 6000, h: 4000, polygon: rect(0, 0, 6000, 4000),
    reviewUnit: 'mm', seats: 0, note: '', tone: 'blue',
  }
  const straddleDesk = {
    id: 'F-STRADDLE', kind: 'furniture', zoneId: 'Z-A', productId: 'P-1', label: '会议大桌',
    x: 1800, y: 500, w: 1200, h: 800, rotation: 0,
  }
  const splits = new Map([
    ['Z-A', [
      { zone: { ...zoneA, polygon: rect(0, 0, 2000, 4000) }, ring: rect(0, 0, 2000, 4000) },
      { zone: { ...zoneA, id: 'Z-A-2', name: 'A区 2', polygon: rect(4000, 0, 2000, 4000) }, ring: rect(4000, 0, 2000, 4000) },
    ]],
  ])
  const res = planSplitReassignment([zoneA, straddleDesk], [], splits, newId)
  assert.ok('problem' in res, 'straddling furniture blocks split')
  assert.ok(res.problem.includes('会议大桌'), 'error names straddling furniture: ' + res.problem)
}

// 3. 剔除区域（交集）后，原两房间及选品行一并删除且 undo 快照完整保留原选品
{
  const zoneA = { id: 'Z-A', kind: 'zone', name: '甲', zoneType: 'OPEN_OFFICE', x: 0, y: 0, w: 3000, h: 3000 }
  const zoneB = { id: 'Z-B', kind: 'zone', name: '乙', zoneType: 'OPEN_OFFICE', x: 1000, y: 0, w: 3000, h: 3000 }
  const zoneC = { id: 'Z-C', kind: 'zone', name: '丙', zoneType: 'MEETING_ROOM', x: 6000, y: 0, w: 3000, h: 3000 }
  const deskA = { id: 'F-A', kind: 'furniture', zoneId: 'Z-A', productId: 'P-1', productSelection: { productId: 'P-1', cartLineId: 'L-A' } }
  const deskC = { id: 'F-C', kind: 'furniture', zoneId: 'Z-C', productId: 'P-2', productSelection: { productId: 'P-2', cartLineId: 'L-C' } }
  const cart = [
    { id: 'L-A', productId: 'P-1', zoneId: 'Z-A', zoneName: '甲', qty: 1 },
    { id: 'L-C', productId: 'P-2', zoneId: 'Z-C', zoneName: '丙', qty: 1 },
  ]
  const plan = planZoneDeletion([zoneA, zoneB, zoneC, deskA, deskC], cart, new Set(['Z-A', 'Z-B']), newId)
  assert.deepEqual(plan.next.cart.map(c => c.id), ['L-C'])
  assert.deepEqual(plan.undo.cart.map(c => c.id), ['L-A', 'L-C'])
}

// 4. 拆分几何前置校验与页面/Store 共用结果
{
  const base = { id: 'Z-A', kind: 'zone', name: 'A', zoneType: 'OPEN_OFFICE', x: 0, y: 0, w: 4000, h: 4000, polygon: rect(0, 0, 4000, 4000), reviewUnit: 'mm', seats: 0, note: '', tone: 'blue' }
  const overlap = { ...base, id: 'Z-B', name: 'B', polygon: rect(3000, 0, 4000, 4000) }
  const valid = planSplitGeometry(base, overlap)
  assert.ok(!('problem' in valid), 'overlapping rooms pass geometry precheck')
  assert.equal(valid.firstRings.length, 1)
  assert.equal(valid.secondRings.length, 1)

  const apart = planSplitGeometry(base, { ...base, id: 'Z-C', polygon: rect(5000, 0, 4000, 4000) })
  assert.ok('problem' in apart && apart.problem.includes('没有重叠'), 'disjoint rooms fail precheck')

  const mismatch = planSplitGeometry(base, { ...overlap, reviewUnit: 'source' })
  assert.ok('problem' in mismatch && mismatch.problem.includes('单位基准'), 'mixed review units fail precheck')

  const same = planSplitGeometry(base, { ...base, id: 'Z-D' })
  assert.ok('problem' in same && same.problem.includes('完全重合'), 'identical rooms fail precheck')
}

// 5. 先按空间清空结构内容，再拆分可移除横跨家具、设施、障碍与购物车并成功生成拆分结果
{
  const zoneA = {
    id: 'Z-A', kind: 'zone', name: 'A区', zoneType: 'OPEN_OFFICE',
    x: 0, y: 0, w: 6000, h: 4000, polygon: rect(0, 0, 6000, 4000),
    reviewUnit: 'mm', seats: 0, note: '', tone: 'blue',
    obstacles: [{ obstacleId: 'OBS-1', kind: 'COLUMN', spaceId: 'Z-A', geometry: { outer: rect(4500, -500, 500, 500) } }],
    layoutRegions: [{ regionId: 'REG-1', spaceId: 'Z-A', name: '泡泡', polygonMm: rect(4200, -2500, 1200, 1000), isPrimary: true, visible: true, enabled: true }],
    facilities: [{ facilityId: 'FAC-1', kind: 'POWER_OUTLET', shape: 'polygon', spaceId: 'Z-A', pointsMm: rect(4300, -3200, 180, 180) }],
  }
  const zoneB = {
    id: 'Z-B', kind: 'zone', name: 'B区', zoneType: 'CORRIDOR',
    x: 2000, y: 0, w: 2000, h: 4000, polygon: rect(2000, 0, 2000, 4000),
    reviewUnit: 'mm', seats: 0, note: '', tone: 'green',
  }
  const straddleDesk = {
    id: 'F-STRADDLE', kind: 'furniture', zoneId: 'Z-A', productId: 'P-1', label: '会议大桌',
    x: 1800, y: 500, w: 1200, h: 800, rotation: 0, layoutConfirmed: true,
    productSelection: { productId: 'P-1', cartLineId: 'LINE-1' },
  }
  const note = { id: 'N-LEFT', kind: 'note', zoneId: 'Z-A', x: 500, y: 500, text: '保留批注' }
  const objects = [zoneA, zoneB, straddleDesk, note]
  const cart = [{ id: 'LINE-1', productId: 'P-1', zoneId: 'Z-A', zoneName: 'A区', qty: 1 }]
  const splits = new Map([
    ['Z-A', [
      { zone: { ...zoneA, polygon: rect(0, 0, 2000, 4000) }, ring: rect(0, 0, 2000, 4000) },
      { zone: { ...zoneA, id: 'Z-A-2', name: 'A区 2', polygon: rect(4000, 0, 2000, 4000) }, ring: rect(4000, 0, 2000, 4000) },
    ]],
    ['Z-B', []],
  ])
  const cleared = planZoneContentClear(objects, cart, ['Z-A', 'Z-B'], newId)
  assert.equal(cleared.objects.some(o => o.id === 'F-STRADDLE'), false, 'clear removes furniture before split')
  assert.equal(cleared.cart.length, 0, 'clear removes owned cart line')
  assert.ok(cleared.objects.some(o => o.id === 'N-LEFT'), 'non-structural note is preserved')
  const res = planSplitReassignment(cleared.objects, cleared.cart, splits, newId)
  assert.ok(!('problem' in res), 'split succeeds after clearing straddling content: ' + JSON.stringify(res))
  assert.equal(res.objects.some(o => o.id === 'F-STRADDLE'), false)
  assert.equal(res.cart.length, 0)
  const left = res.objects.find(o => o.id === 'Z-A')
  assert.deepEqual(left.obstacles, [], 'cleared obstacle not redistributed')
  assert.deepEqual(left.layoutRegions, [], 'cleared bubble region not redistributed')
  assert.deepEqual(left.facilities, [], 'cleared facility not redistributed')
  assert.equal(res.objects.find(o => o.id === 'N-LEFT').zoneId, 'Z-A', 'note reassigned normally')
}

// 6. 仅清空一侧来源空间：保留另一侧空间的结构内容与共享行重绑，横跨界线的批注仍按原规则阻断
{
  const zoneA = {
    id: 'Z-A', kind: 'zone', name: 'A区', zoneType: 'OPEN_OFFICE',
    x: 0, y: 0, w: 6000, h: 4000, polygon: rect(0, 0, 6000, 4000),
    reviewUnit: 'mm', seats: 0, note: '', tone: 'blue',
  }
  const zoneB = {
    id: 'Z-B', kind: 'zone', name: 'B区', zoneType: 'CORRIDOR',
    x: 4000, y: 0, w: 4000, h: 4000, polygon: rect(4000, 0, 4000, 4000),
    reviewUnit: 'mm', seats: 0, note: '', tone: 'green',
    obstacles: [{ obstacleId: 'OBS-B', kind: 'COLUMN', spaceId: 'Z-B', geometry: { outer: rect(6600, -1400, 400, 400) } }],
  }
  const deskA = {
    id: 'F-A', kind: 'furniture', zoneId: 'Z-A', productId: 'P-1', label: 'A 桌',
    x: 500, y: 500, w: 1200, h: 800, rotation: 0,
    productSelection: { productId: 'P-1', cartLineId: 'L-SHARED' },
  }
  const deskB = {
    id: 'F-B', kind: 'furniture', zoneId: 'Z-B', productId: 'P-1', label: 'B 桌',
    x: 6200, y: 500, w: 1200, h: 800, rotation: 0,
    productSelection: { productId: 'P-1', cartLineId: 'L-SHARED' },
  }
  const objects = [zoneA, zoneB, deskA, deskB]
  const cart = [{ id: 'L-SHARED', productId: 'P-1', zoneId: 'Z-A', zoneName: 'A区', qty: 2 }]
  const cleared = planZoneContentClear(objects, cart, ['Z-A'], newId)
  assert.equal(cleared.objects.some(o => o.id === 'F-A'), false)
  assert.equal(cleared.cart.length, 1)
  assert.equal(cleared.cart[0].zoneId, 'Z-B', '共享行扣减 A 桌后归保留空间 B')
  assert.equal(cleared.cart[0].qty, 1)
  assert.equal(cleared.cart[0].id, 'L-SHARED', '共享行改挂到保留空间，保留原行 ID')
  assert.equal(cleared.objects.find(o => o.id === 'F-B').productSelection.cartLineId, cleared.cart[0].id)
  assert.deepEqual(cleared.objects.find(o => o.id === 'Z-B').obstacles.map(o => o.obstacleId), ['OBS-B'], '未清空空间 B 保留障碍')
  const splits = new Map([
    ['Z-A', [{ zone: { ...zoneA, w: 4000, polygon: rect(0, 0, 4000, 4000) }, ring: rect(0, 0, 4000, 4000) }]],
    ['Z-B', [{ zone: { ...zoneB, x: 6000, w: 2000, polygon: rect(6000, 0, 2000, 4000) }, ring: rect(6000, 0, 2000, 4000) }]],
  ])
  const res = planSplitReassignment(cleared.objects, cleared.cart, splits, newId)
  assert.ok(!('problem' in res), 'single-side clear splits with kept side content: ' + JSON.stringify(res))
  assert.equal(res.objects.find(o => o.id === 'F-B').zoneId, 'Z-B', '保留侧家具随拆分进入对应新轮廓')
  assert.deepEqual(res.objects.find(o => o.id === 'Z-B').obstacles.map(o => o.obstacleId), ['OBS-B'])
  assert.deepEqual(res.cart.map(row => [row.zoneId, row.qty]), [['Z-B', 1]])

  // 批注不属于结构内容，清空后仍保留；横跨拆分边界的批注继续阻断拆分而不是被静默清除。
  const note = { id: 'N-CROSS', kind: 'note', zoneId: 'Z-A', x: 5000, y: 500, text: '跨边界批注' }
  const clearedWithNote = planZoneContentClear([...objects, note], cart, ['Z-A'], newId)
  assert.ok(clearedWithNote.objects.some(o => o.id === 'N-CROSS'), '清空结构内容保留批注')
  const blocked = planSplitReassignment(clearedWithNote.objects, clearedWithNote.cart, splits, newId)
  assert.ok('problem' in blocked && blocked.problem.includes('便签标注'), '横跨界线的批注仍阻断拆分: ' + JSON.stringify(blocked))
}

// 7. 共享行数量不足时 planZoneContentClear 抛出明确错误，供 store 转为可读失败提示
{
  const zoneA = { id: 'Z-A', kind: 'zone', name: 'A', zoneType: 'OPEN_OFFICE', x: 0, y: 0, w: 2000, h: 2000, polygon: rect(0, 0, 2000, 2000), reviewUnit: 'mm' }
  const zoneC = { id: 'Z-C', kind: 'zone', name: 'C', zoneType: 'OPEN_OFFICE', x: 4000, y: 0, w: 2000, h: 2000, polygon: rect(4000, 0, 2000, 2000), reviewUnit: 'mm' }
  const deskA = { id: 'F-A', kind: 'furniture', zoneId: 'Z-A', productId: 'P-1', productSelection: { productId: 'P-1', cartLineId: 'L-BAD' } }
  const deskC1 = { id: 'F-C1', kind: 'furniture', zoneId: 'Z-C', productId: 'P-1', productSelection: { productId: 'P-1', cartLineId: 'L-BAD' } }
  const deskC2 = { id: 'F-C2', kind: 'furniture', zoneId: 'Z-C', productId: 'P-1', productSelection: { productId: 'P-1', cartLineId: 'L-BAD' } }
  const cart = [{ id: 'L-BAD', productId: 'P-1', zoneId: 'Z-A', zoneName: 'A', qty: 1 }]
  assert.throws(() => planZoneContentClear([zoneA, zoneC, deskA, deskC1, deskC2], cart, ['Z-A'], newId), /共享选品数量不足/)
}

console.log('test-split-reassign: all assertions passed')
