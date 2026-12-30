import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const floorId = 'FLOOR'
const cartLine = { lineId: 'L1', productId: 'SKU1', zoneId: 'ROOM', zoneName: '办公室', qty: 1 }
const zone = {
  id: 'ROOM', kind: 'zone', name: '办公室', zoneType: 'OPEN_OFFICE', x: 0, y: 0, w: 6000, h: 4000,
  polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' },
}
const furniture = {
  id: 'F1', kind: 'furniture', zoneId: 'ROOM', label: '办公桌', x: 500, y: 500, w: 1200, h: 600,
  rotation: 0, furnitureTemplateId: 'desk-straight', productId: 'SKU1',
  productSelection: { cartLineId: 'L1', sourceCanvasRevision: 8, product: { id: 'SKU1', rspuId: 'PRODUCT1', name: '办公桌' } },
}
let canvas = { projectId: floorId, revision: 8, canvasVersion: '8', schemeToken: 'T8', mode: 'design', designZoneId: 'ROOM', files: [], objects: [zone, furniture] }
let cart = [cartLine]
let policy = 'reject'
let transactions = 0
let separateCartWrites = 0

try {
  const page = await browser.newPage()
  const user = { userId: 'U1', username: 'test', displayName: '测试账号', role: 'USER' }
  await page.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: user } }))
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const reply = (data, code = 200, message = '') => route.fulfill({ json: { code, message, data } })
    if (path === '/api/v1/office/projects') {
      return reply([{ projectId: floorId, name: '测试项目', leader: { ...user, permissions: ['EDIT'] },
        floors: [{ projectId: floorId, floorId, name: '一楼', sortOrder: 1 }] }])
    }
    if (path.endsWith('/canvas/cart-transaction')) {
      const body = request.postDataJSON()
      transactions++
      assert.equal(body.previousCart.find(line => line.lineId === 'L1').qty, 1)
      assert.equal(body.cart.find(line => line.lineId === 'L1').qty, 2)
      assert.equal(body.canvas.objects.filter(item => item.kind === 'furniture').length, 2)
      if (policy === 'reject') return reply(null, 409, '模拟清单写入失败')
      cart = policy === 'off-sale' ? [cartLine] : body.cart
      canvas = { ...body.canvas, projectId: floorId, canvasVersion: String(body.canvas.revision), schemeToken: 'T' + body.canvas.revision }
      if (policy === 'off-sale') {
        const copied = canvas.objects.find(item => item.kind === 'furniture' && item.id !== 'F1')
        copied.productId = ''
        delete copied.productSelection
      }
      return reply({ canvas, cart })
    }
    if (path.endsWith('/canvas') && request.method() === 'GET') return reply(canvas)
    if (path.endsWith('/cart') && request.method() === 'GET') return reply(cart)
    if (path.includes('/cart') && request.method() !== 'GET') separateCartWrites++
    return reply(null)
  })
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=ROOM')
  await page.locator('[data-id="F1"]').waitFor()
  const invoke = action => page.evaluate(async action => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const undoCount = store.undoStack.length
    let message
    if (action === 'paste') {
      store.copyFurnitureSelection(['F1'], 'ROOM')
      message = await store.pasteFurnitureClipboard('ROOM')
    } else message = await store.duplicateFurniture('F1')
    return {
      message,
      selected: store.furnitureForZone('ROOM').map(item => [item.id, item.productId]),
      qty: store.cart.find(line => line.id === 'L1')?.qty,
      historyAdded: store.undoStack.length - undoCount,
    }
  }, action)

  for (const action of ['copy', 'paste']) {
    const result = await invoke(action)
    assert.match(result.message, /模拟清单写入失败/)
    assert.deepEqual(result.selected, [['F1', 'SKU1']])
    assert.equal(result.qty, 1)
    assert.equal(result.historyAdded, 0)
  }
  policy = 'off-sale'
  const result = await invoke('paste')
  assert.match(result.message, /1 件原选品已失效或无法沿用，请重新选品/)
  assert.equal(result.selected.length, 2)
  assert.equal(result.selected.find(([id]) => id === 'F1')[1], 'SKU1')
  assert.equal(result.selected.find(([id]) => id !== 'F1')[1], '')
  assert.equal(result.qty, 1)
  assert.equal(result.historyAdded, 1)
  assert.equal(transactions, 3)
  assert.equal(separateCartWrites, 0)
  console.log('家具复制与粘贴事务通过：双操作失败保留画布、清单和撤销历史，失效商品只清理副本。API 模拟。')
} finally {
  await browser.close()
}
