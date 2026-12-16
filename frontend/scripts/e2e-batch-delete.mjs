import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const serverCart = new Map()
  const cartDto = (id, zoneId, productId, qty) => ({ lineId: id, projectId: 'OFFICE-PROJECT-001', zoneId, zoneName: zoneId === 'BATCH-A' ? '空间 A' : '空间 B', productId, qty })
  serverCart.set('CART-SHARED', cartDto('CART-SHARED', 'BATCH-A', 'SHARED-PRODUCT', 2))
  serverCart.set('CART-A', cartDto('CART-A', 'BATCH-A', 'A-PRODUCT', 1))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/v1/office/projects' && request.method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [{
        projectId: 'OFFICE-PROJECT-001', name: '空间批量删除测试',
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
        floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层', sortOrder: 1 }],
      }] } })
    }
    const cartLine = path.match(/^\/api\/v1\/office\/projects\/[^/]+\/cart\/([^/]+)$/)
    if (path.endsWith('/cart') && request.method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [...serverCart.values()] } })
    }
    if (path.endsWith('/cart') && request.method() === 'POST') {
      const body = request.postDataJSON()
      serverCart.set(body.lineId, body)
      return route.fulfill({ json: { code: 200, data: body } })
    }
    if (cartLine && request.method() === 'PUT') {
      const line = serverCart.get(cartLine[1])
      if (line) line.qty = Number(new URL(request.url()).searchParams.get('qty'))
      return route.fulfill({ json: { code: 200, data: line || null } })
    }
    if (cartLine && request.method() === 'DELETE') {
      serverCart.delete(cartLine[1])
      return route.fulfill({ json: { code: 200, data: null } })
    }
    const data = path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ json: { code: 200, data } })
  })
  const state = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({ objects: store.objects, cart: store.cart, blank: store.blank, undo: store.undoStack.length, redo: store.redoStack.length, revision: store.canvasRevision }))
  })
  const waitQty = (id, qty) => page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname.endsWith('/cart/' + id) && new URL(response.url()).searchParams.get('qty') === String(qty))
  const waitDelete = id => page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname.endsWith('/cart/' + id))
  const waitRestore = id => page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname.endsWith('/cart') && response.request().postDataJSON()?.lineId === id)
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = (id, name, x, confirmSource) => ({
      id, kind: 'zone', name, zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', x, y: 0, w: 4000, h: 3000,
      actualWidthMm: 4000, actualDepthMm: 3000, reviewUnit: 'mm', polygon: [[x,0],[x+4000,0],[x+4000,3000],[x,3000]],
      sourcePolygon: [[x,0],[x+4000,0],[x+4000,3000],[x,3000]], sourceYAxis: 'down', geometrySource: 'manual_geometry', evidenceKind: 'MANUAL',
      confirmed: true, reviewConfirmation: { status: 'CONFIRMED', confirmSource },
    })
    const furniture = (id, zoneId) => ({
      id, kind: 'furniture', zoneId, furnitureTemplateId: 'desk-straight', productId: 'SHARED-PRODUCT', label: id,
      x: 0, y: 0, w: 1200, h: 600, rotation: 0, layoutConfirmed: true,
      productSelection: { product: { id: 'SHARED-PRODUCT' }, cartLineId: 'CART-SHARED', sourceCanvasRevision: 1 },
    })
    store.objects = [
      zone('BATCH-A', '空间 A', 0, 'MANUAL'), zone('BATCH-B', '空间 B', 6000, 'SYSTEM_AUTO'),
      furniture('FURNITURE-A', 'BATCH-A'), furniture('FURNITURE-B', 'BATCH-B'),
      { id: 'NOTE-A', kind: 'note', zoneId: 'BATCH-A', x: 0, y: 0, text: '关联便签' },
    ]
    store.cart = [
      { id: 'CART-SHARED', projectId: 'OFFICE-PROJECT-001', zoneId: 'BATCH-A', zoneName: '空间 A', productId: 'SHARED-PRODUCT', qty: 2 },
      { id: 'CART-A', projectId: 'OFFICE-PROJECT-001', zoneId: 'BATCH-A', zoneName: '空间 A', productId: 'A-PRODUCT', qty: 1 },
    ]
    store.activeZoneId = 'BATCH-A'
    store.saveLocal()
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.review-room-item').nth(1).waitFor()
  assert.equal(await page.locator('.review-room-item').count(), 2)
  assert.match(await page.getByTestId('review-completion-count').innerText(), /2\s*\/\s*2/)
  assert.equal(await page.locator('.review-room-swatch').count(), 0)
  assert.equal(await page.locator('.review-room-delete').count(), 0)
  const toggle = page.getByTestId('batch-space-toggle')
  const remove = page.getByTestId('batch-delete-spaces')
  assert.equal(await remove.isVisible(), true)
  assert.equal(await remove.isDisabled(), true)

  const editPermissions = await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    const member = workspace.currentProject.leader
    const original = [...member.permissions]
    member.permissions = ['READ']
    return original
  })
  assert.equal(await toggle.isDisabled(), true, 'READ 成员禁用批量选择')
  assert.equal(await remove.isDisabled(), true, 'READ 成员禁用批量删除')
  await page.evaluate(permissions => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentProject.leader.permissions = permissions
  }, editPermissions)
  assert.equal(await toggle.isEnabled(), true)

  await toggle.click()
  await page.getByTestId('batch-select-available').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2, '可用包含人工确认和系统已核验')
  await page.getByTestId('batch-select-pending').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 0)
  await page.getByTestId('batch-select-all').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2)
  await page.getByTestId('batch-select-all').click()
  assert.equal(await page.getByTestId('batch-selected-count').count(), 0, '清空后隐藏零选择计数')
  const beforePartial = await state()
  const activeBefore = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').activeZoneId)
  await page.getByTestId('batch-check-BATCH-A').check()
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').activeZoneId), activeBefore, '勾选不改变画布当前空间')
  assert.equal(await remove.isEnabled(), true)
  const sharedReduction = waitQty('CART-SHARED', 1)
  const independentDeletion = waitDelete('CART-A')
  await remove.click()
  await Promise.all([sharedReduction, independentDeletion])
  let current = await state()
  assert.deepEqual(current.objects.filter(item => item.kind === 'zone').map(item => item.id), ['BATCH-B'])
  assert.equal(current.objects.some(item => item.id === 'FURNITURE-B'), true, '其他空间共享家具保留')
  assert.equal(current.objects.some(item => item.id === 'NOTE-A'), false)
  assert.equal(current.cart.find(item => item.id === 'CART-SHARED')?.qty, 1, '共享行只扣减被删空间引用')
  assert.equal(serverCart.get('CART-SHARED')?.qty, 1)
  assert.equal(serverCart.has('CART-A'), false)
  assert.equal(current.undo, beforePartial.undo + 1)
  assert.equal(current.revision, beforePartial.revision + 1)

  const sharedRestore = waitQty('CART-SHARED', 2)
  const independentRestore = waitRestore('CART-A')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await Promise.all([sharedRestore, independentRestore])
  current = await state()
  assert.deepEqual(current.objects, beforePartial.objects, '一次撤销恢复空间、共享家具和关联对象')
  assert.deepEqual(current.cart, beforePartial.cart)
  assert.equal(serverCart.get('CART-SHARED')?.qty, 2)
  assert.equal(serverCart.get('CART-A')?.qty, 1)

  await toggle.click()
  await page.getByTestId('batch-select-available').click()
  const beforeFull = await state()
  const fullDeleteResponses = [waitDelete('CART-SHARED'), waitDelete('CART-A')]
  await remove.click()
  await Promise.all(fullDeleteResponses)
  current = await state()
  assert.equal(current.objects.length, 0)
  assert.equal(current.cart.length, 0)
  assert.equal(current.blank, true)
  assert.equal(serverCart.size, 0)
  assert.equal(current.undo, beforeFull.undo + 1)
  assert.equal(current.revision, beforeFull.revision + 1)
  assert.equal(await page.locator('.review-room-batch-check').count(), 0)

  const fullRestoreResponses = [waitRestore('CART-SHARED'), waitRestore('CART-A')]
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await Promise.all(fullRestoreResponses)
  assert.deepEqual((await state()).objects, beforeFull.objects)
  assert.deepEqual((await state()).cart, beforeFull.cart)
  const redoResponses = [waitDelete('CART-SHARED'), waitDelete('CART-A')]
  await page.getByRole('button', { name: '恢复', exact: true }).click()
  await Promise.all(redoResponses)
  assert.equal((await state()).objects.length, 0)
  assert.equal((await state()).blank, true)
  assert.equal(serverCart.size, 0)
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.equal((await state()).objects.length, 0, '刷新不重新导入已删除空间')
  assert.equal((await state()).cart.length, 0, '刷新不读回已删除选品')
  assert.deepEqual(errors, [])
  console.log('空间批量删除专项通过：状态筛选、READ 禁用、共享行扣减、服务端删除/恢复、一次撤销/重做、空稿刷新。全部 API 模拟。')
} finally {
  if (browser) await browser.close()
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit').catch(() => {})
  }
}
