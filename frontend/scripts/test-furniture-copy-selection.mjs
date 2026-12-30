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

const { planFurnitureCopySelection } = await import(await load(new URL('../app/utils/furnitureCopySelection.ts', import.meta.url)))
const { proposalFurnitureCartMismatches } = await import(await load(new URL('../app/utils/proposalFurnitureGate.ts', import.meta.url)))

const zone = { id: 'Z1', kind: 'zone', name: '吧台区', x: 0, y: 0, w: 6000, h: 4000, polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]] }
const selection = (lineId, productId, rev = 7) => ({
  cartLineId: lineId,
  sourceCanvasRevision: rev,
  product: { id: productId, name: `商品-${productId}`, rspuId: `R-${productId}` },
})
const furniture = (id, productId = '', lineId, x = 1000) => ({
  id,
  kind: 'furniture',
  zoneId: 'Z1',
  x,
  y: 300,
  w: 500,
  h: 502,
  rotation: 0,
  productId,
  productSelection: lineId ? selection(lineId, productId) : undefined,
  layoutConfirmed: false,
})
const line = (id, productId, qty, zoneId = 'Z1', comboId) => ({
  id,
  productId,
  qty,
  zoneId,
  zoneName: zone.name,
  ...(comboId ? { comboId } : {}),
})

let serial = 0
const idFactory = prefix => `${prefix}-${++serial}`

// 1. Direct duplicate / paste of a selected furniture item in the same zone
{
  const original = furniture('F1', 'P1', 'L1')
  const copy = furniture('F2', 'P1', 'L1', 1700)
  const cart = [line('L1', 'P1', 1)]
  const beforeCopies = JSON.stringify([copy])
  const beforeCart = JSON.stringify(cart)

  const plan = planFurnitureCopySelection({ copies: [copy], zone, cart, canvasRevision: 12, idFactory })
  assert.equal(plan.copiedSelectionCount, 1)
  assert.equal(plan.skippedSelectionCount, 0)
  assert.equal(plan.toAdd.length, 0)
  assert.equal(plan.toUpdate.length, 1)
  assert.equal(plan.toUpdate[0].line.id, 'L1')
  assert.equal(plan.toUpdate[0].qty, 2)
  assert.equal(plan.copies[0].productId, 'P1')
  assert.equal(plan.copies[0].productSelection.cartLineId, 'L1')
  assert.equal(plan.copies[0].productSelection.sourceCanvasRevision, 12)
  assert.notEqual(plan.copies[0].productSelection, copy.productSelection, 'productSelection 必须深拷贝')
  assert.deepEqual(proposalFurnitureCartMismatches([zone], [original, ...plan.copies], plan.nextCart), [])
  assert.equal(JSON.stringify([copy]), beforeCopies, '不得修改输入 copies')
  assert.equal(JSON.stringify(cart), beforeCart, '不得修改输入 cart')
}

// 2. Batch copy of mixed items (2 sharing same line, 1 unselected, 1 stale/missing cart line)
{
  const originals = [
    furniture('M1', 'P1', 'L1', 500),
    furniture('M2', 'P1', 'L1', 1100),
    furniture('M3', '', undefined, 1700),
    furniture('M4', 'STALE', 'MISSING', 2300),
  ]
  const copies = [
    furniture('C1', 'P1', 'L1', 500),
    furniture('C2', 'P1', 'L1', 1100),
    furniture('C3', '', undefined, 1700),
    furniture('C4', 'STALE', 'MISSING', 2300),
  ]
  const cart = [line('L1', 'P1', 2)]
  const plan = planFurnitureCopySelection({ copies, zone, cart, canvasRevision: 20, idFactory })

  assert.equal(plan.copiedSelectionCount, 2)
  assert.equal(plan.skippedSelectionCount, 1)
  assert.equal(plan.toAdd.length, 0)
  assert.equal(plan.toUpdate.length, 1)
  assert.equal(plan.toUpdate[0].qty, 4, '共享购物车行应增加 2')
  assert.equal(plan.copies[0].productSelection.cartLineId, 'L1')
  assert.equal(plan.copies[1].productSelection.cartLineId, 'L1')
  assert.equal(plan.copies[2].productId, '')
  assert.equal(plan.copies[2].productSelection, undefined)
  assert.equal(plan.copies[3].productId, '')
  assert.equal(plan.copies[3].productSelection, undefined)
  assert.deepEqual(
    proposalFurnitureCartMismatches([zone], [originals[0], originals[1], plan.copies[0], plan.copies[1]], plan.nextCart),
    [],
  )
}

// 3. Copy then delete original (line removed from current cart, preserved in sourceCart), then paste
{
  const copy = furniture('DEL-COPY', 'P-COMBO', 'L-OLD', 1000)
  const sourceCart = [line('L-OLD', 'P-COMBO', 1, 'Z1', 'COMBO-9')]
  const currentCart = []
  const beforeSource = JSON.stringify(sourceCart)
  const beforeCart = JSON.stringify(currentCart)

  const plan = planFurnitureCopySelection({
    copies: [copy],
    zone,
    cart: currentCart,
    sourceCart,
    canvasRevision: 33,
    idFactory,
  })
  assert.equal(plan.copiedSelectionCount, 1)
  assert.equal(plan.skippedSelectionCount, 0)
  assert.equal(plan.toUpdate.length, 0)
  assert.equal(plan.toAdd.length, 1)
  const added = plan.toAdd[0]
  assert.equal(added.productId, 'P-COMBO')
  assert.equal(added.zoneId, 'Z1')
  assert.equal(added.zoneName, zone.name)
  assert.equal(added.qty, 1)
  assert.equal(added.comboId, 'COMBO-9')
  assert.equal(plan.copies[0].productSelection.cartLineId, added.id)
  assert.equal(plan.copies[0].productSelection.sourceCanvasRevision, 33)
  assert.deepEqual(proposalFurnitureCartMismatches([zone], plan.copies, plan.nextCart), [])
  assert.equal(JSON.stringify(sourceCart), beforeSource, '不得修改输入 sourceCart')
  assert.equal(JSON.stringify(currentCart), beforeCart, '不得修改输入 cart')
}

console.log('test-furniture-copy-selection: all cases passed')
