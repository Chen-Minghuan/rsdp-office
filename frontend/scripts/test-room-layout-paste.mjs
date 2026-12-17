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

const { createRoomLayoutClipboard, createRoomLayoutPreview, planRoomLayoutPaste } = await import(await load(new URL('../app/utils/roomLayoutPaste.ts', import.meta.url)))
const zone = (id, x, name = id) => ({ id, kind: 'zone', name, x, y: 0, w: 6000, h: 4000, polygon: [[x, 0], [x + 6000, 0], [x + 6000, 4000], [x, 4000]], spaceTemplateId: 'T-' + id })
const selection = (lineId, productId) => ({ cartLineId: lineId, sourceCanvasRevision: 7, product: { id: productId, name: productId } })
const furniture = (id, x, productId = '', lineId) => ({ id, kind: 'furniture', zoneId: 'A', x, y: 300, w: 1200, h: 600, rotation: 90, mirrorX: true, mirrorY: true, productId, productSelection: lineId ? selection(lineId, productId) : undefined, layoutConfirmed: true })
const line = (id, productId, qty, zoneId = 'A') => ({ id, productId, qty, zoneId, zoneName: zoneId })

const source = zone('A', 1000)
const target = zone('B', 10000, '目标会议室')
const items = [
  { ...furniture('F1', 1200, 'P1', 'L1'), manualGroupId: 'MG', manualUnitId: 'MU' },
  { ...furniture('F2', 2600, 'P1', 'L1'), manualGroupId: 'MG', manualUnitId: 'MU2' },
  furniture('F3', 4100),
  furniture('F4', 5000, 'STALE', 'MISSING'),
]
const sourceCart = [line('L1', 'P1', 2), line('TARGET', 'P0', 3, 'B')]
const clipboard = createRoomLayoutClipboard('FLOOR', source, items, sourceCart)
assert.ok(clipboard)
const originalClipboard = JSON.stringify(clipboard)
let serial = 0
const ids = prefix => `${prefix}-${++serial}`
const preview = createRoomLayoutPreview(clipboard, target, new Set(['F1', 'line-1']), ids)
assert.deepEqual(preview.map(item => [item.x, item.y]), [[10200, 300], [11600, 300], [13100, 300], [14000, 300]], '仅平移初始预览并保持相对排版')
assert.equal(preview[0].id !== preview[1].id, true)
assert.equal(preview[0].manualGroupId, preview[1].manualGroupId, '完整手动组保留并重新成组')
assert.notEqual(preview[0].manualGroupId, 'MG')
assert.equal(preview[0].zoneId, 'B')
assert.equal(preview[0].rotation, 90)
assert.equal(preview[0].mirrorY, true)
assert.equal(preview[0].layoutConfirmed, false)
assert.equal(preview[0].spaceTemplateId, 'T-B')

// 用户把整组拖到任意位置，包括越界/重叠；预览不得回写剪贴板。
preview.forEach(item => { item.x = -500; item.y = -900 })
assert.equal(JSON.stringify(clipboard), originalClipboard)
const existing = furniture('EXISTING', 0)
existing.zoneId = 'B'
existing.layoutConfirmed = true
const other = furniture('OTHER', 0)
other.zoneId = 'C'
other.layoutConfirmed = true
const beforeObjects = [source, target, existing, other, ...items]
const beforeCart = [...sourceCart]
const beforeSnapshot = JSON.stringify({ objects: beforeObjects, cart: beforeCart })
const plan = planRoomLayoutPaste({ clipboard, previewItems: preview, target, objects: beforeObjects, cart: beforeCart, canvasRevision: 42, idFactory: ids })
const pasted = plan.objects.filter(item => item.kind === 'furniture' && plan.copiedIds.includes(item.id))
assert.equal(pasted.length, 4)
assert.equal(pasted.every(item => item.x === -500 && item.y === -900), true, '任意坐标原样提交')
assert.equal(pasted.every(item => item.layoutConfirmed === false), true)
assert.equal(plan.objects.find(item => item.id === 'EXISTING').layoutConfirmed, false, '目标原有家具退出已确认排版')
assert.equal(plan.objects.find(item => item.id === 'OTHER').layoutConfirmed, true, '其他房间不受影响')
assert.equal(plan.objects.find(item => item.id === 'F1').layoutConfirmed, true, '源房间保持不变')
const selected = pasted.filter(item => item.productId === 'P1')
assert.equal(selected.length, 2)
assert.equal(selected[0].productSelection.cartLineId, selected[1].productSelection.cartLineId)
assert.equal(selected[0].productSelection.sourceCanvasRevision, 42)
const addedLines = plan.cart.slice(beforeCart.length)
assert.equal(addedLines.length, 1)
assert.deepEqual(addedLines.map(row => [row.productId, row.zoneId, row.zoneName, row.qty]), [['P1', 'B', '目标会议室', 2]])
assert.equal(addedLines[0].id, selected[0].productSelection.cartLineId)
assert.equal(plan.cart.find(row => row.id === 'TARGET').qty, 3, '目标已有报价保留')
assert.equal(pasted.find(item => item.id === preview[2].id).productId, '', '未选品家具正常复制')
assert.equal(pasted.find(item => item.id === preview[3].id).productSelection, undefined)
assert.equal(plan.skippedSelectionCount, 1, '无效选品不得伪造报价绑定')
assert.equal(JSON.stringify({ objects: beforeObjects, cart: beforeCart }), beforeSnapshot, '计划不得修改输入快照')
assert.equal(JSON.stringify(clipboard), originalClipboard, '重复粘贴仍可使用原始快照')

assert.equal(createRoomLayoutClipboard('FLOOR', source, [], []), null)
assert.throws(() => planRoomLayoutPaste({ clipboard, previewItems: [preview[0], preview[0]], target, objects: beforeObjects, cart: beforeCart, canvasRevision: 43, idFactory: ids }), /重复/)
console.log('test-room-layout-paste: all cases passed')
