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
  const zone = (id, name, x, confirmSource) => ({
    id, kind: 'zone', name, zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', x, y: 0, w: 4000, h: 3000,
    actualWidthMm: 4000, actualDepthMm: 3000, reviewUnit: 'mm', polygon: [[x,0],[x+4000,0],[x+4000,3000],[x,3000]],
    sourcePolygon: [[x,0],[x+4000,0],[x+4000,3000],[x,3000]], sourceYAxis: 'down', geometrySource: 'manual_geometry', evidenceKind: 'MANUAL',
    confirmed: true, reviewConfirmation: { status: 'CONFIRMED', confirmSource },
  })
  const furniture = (id, zoneId, x, lineId = 'CART-SHARED', productId = 'SHARED-PRODUCT') => ({
    id, kind: 'furniture', zoneId, furnitureTemplateId: 'desk-straight', productId, label: id,
    x, y: 1000, w: 1200, h: 600, rotation: 0, layoutConfirmed: true,
    productSelection: { product: { id: productId }, cartLineId: lineId, sourceCanvasRevision: 1 },
  })
  let savedCanvas = {
    projectId: 'OFFICE-PROJECT-001', revision: 8, schemeToken: 'revision-8', files: [], mode: 'overview', designZoneId: null, blank: false,
    objects: [
      zone('BATCH-A', '空间 A', 0, 'MANUAL'), zone('BATCH-B', '空间 B', 6000, 'SYSTEM_AUTO'),
      furniture('FURNITURE-A', 'BATCH-A', 500), furniture('FURNITURE-B', 'BATCH-B', 6500),
      furniture('FURNITURE-A2', 'BATCH-A', 2000, 'CART-A', 'A-PRODUCT'),
      { id: 'NOTE-A', kind: 'note', zoneId: 'BATCH-A', x: 0, y: 0, text: '关联便签' },
    ],
  }
  const initialCanvas = structuredClone(savedCanvas)
  const previousCart = () => [...serverCart.values()].map(({ projectId, ...row }) => row)
  const initialCart = previousCart()
  let failure
  let legacyCartWrites = 0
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
    if (path.endsWith('/cart') && request.method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [...serverCart.values()] } })
    }
    if (path.endsWith('/canvas/cart-transaction')) {
      const body = request.postDataJSON()
      if (failure) {
        const rejected = failure
        failure = undefined
        return route.fulfill({ json: rejected })
      }
      assert.equal(body.canvas.expectedCanvasRevision, savedCanvas.revision)
      assert.equal(body.canvas.schemeToken, savedCanvas.schemeToken)
      assert.deepEqual(body.previousCart, previousCart())
      savedCanvas = { ...body.canvas, projectId: savedCanvas.projectId, schemeToken: 'revision-' + body.canvas.revision }
      serverCart.clear()
      for (const row of body.cart) serverCart.set(row.lineId, { ...row, projectId: savedCanvas.projectId })
      return route.fulfill({ json: { code: 200, data: { canvas: savedCanvas, cart: [...serverCart.values()] } } })
    }
    if (/\/cart(?:\/|$)/.test(path)) legacyCartWrites++
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') savedCanvas = { ...savedCanvas, ...request.postDataJSON() }
      return route.fulfill({ json: { code: 200, data: savedCanvas } })
    }
    const data = path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ json: { code: 200, data } })
  })
  const state = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({ objects: store.objects, cart: store.cart, blank: store.blank, issues: store.proposalFurnitureCartMismatches, undo: store.undoStack.length, redo: store.redoStack.length, revision: store.canvasRevision }))
  })
  const transact = async button => {
    const response = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
    await button.click()
    await response
    await page.getByText('正在提交画布和选品…', { exact: true }).waitFor({ state: 'hidden' })
  }
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.locator('.review-room-item').nth(1).waitFor()
  assert.equal(await page.locator('.review-room-item').count(), 2)
  assert.match(await page.getByTestId('review-completion-count').innerText(), /2\s*\/\s*2/)
  assert.equal(await page.locator('.review-room-swatch').count(), 0)
  assert.equal(await page.locator('.review-room-delete').count(), 0)
  const toggle = page.getByTestId('batch-space-toggle')
  const remove = page.getByTestId('batch-delete-spaces')
  const commandbar = page.locator('.review-room-commandbar')
  assert.equal(await remove.isVisible(), false, '普通模式禁用时隐藏批量删除按钮')
  assert.equal(await commandbar.isVisible(), false, '删除按钮禁用时隐藏批量删除操作栏')

  const reviewResizer = page.getByRole('separator', { name: '拖动调整右侧空间列表宽度', exact: true })
  const reviewAside = page.locator('.review-rooms')
  const initialAsideWidth = (await reviewAside.boundingBox()).width
  await reviewResizer.focus()
  await reviewResizer.press('ArrowLeft')
  assert.equal((await reviewAside.boundingBox()).width, initialAsideWidth + 16, '左方向键增加空间列表宽度')
  await reviewResizer.press('Shift+ArrowRight')
  assert.equal((await reviewAside.boundingBox()).width, Math.max(200, initialAsideWidth - 32), 'Shift+右方向键按大步长缩窄')
  const resizedBox = await reviewResizer.boundingBox()
  await page.mouse.move(resizedBox.x + resizedBox.width / 2, resizedBox.y + resizedBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(resizedBox.x - 60, resizedBox.y + resizedBox.height / 2)
  await page.mouse.up()
  assert.ok((await reviewAside.boundingBox()).width >= initialAsideWidth + 27, '指针向左拖动继续增加空间列表宽度')

  const editPermissions = await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    const member = workspace.currentProject.leader
    const original = [...member.permissions]
    member.permissions = ['READ']
    return original
  })
  assert.equal(await toggle.isDisabled(), true, 'READ 成员禁用批量选择')
  assert.equal(await remove.isVisible(), false, 'READ 成员隐藏批量删除按钮')
  await page.evaluate(permissions => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentProject.leader.permissions = permissions
  }, editPermissions)
  assert.equal(await toggle.isEnabled(), true)

  await toggle.click()
  assert.equal(await remove.isVisible(), false, '批量模式零选择时隐藏删除按钮')
  assert.equal(await commandbar.isVisible(), false, '批量模式零选择时隐藏批量删除操作栏')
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
  assert.equal(await commandbar.isVisible(), true, '可删除时显示批量删除操作栏')
  for (const rejection of [{ code: 409, message: '画布已变化，请刷新后重试' }, { code: 500, message: '选品写入失败' }]) {
    failure = rejection
    await transact(remove)
    await page.getByRole('alert').filter({ hasText: rejection.message }).waitFor()
    assert.deepEqual(await state(), beforePartial, '失败保留画布、清单、版本和历史记录')
    assert.deepEqual(savedCanvas, initialCanvas)
    assert.deepEqual(previousCart(), initialCart)
    assert.equal(await page.getByTestId('batch-check-BATCH-A').isChecked(), true)
  }
  await transact(remove)
  let current = await state()
  assert.deepEqual(current.objects.filter(item => item.kind === 'zone').map(item => item.id), ['BATCH-B'])
  assert.equal(current.objects.some(item => item.id === 'NOTE-A'), false)
  assert.equal(current.objects.find(item => item.id === 'FURNITURE-B')?.productSelection.cartLineId, 'CART-SHARED')
  assert.deepEqual(previousCart(), [{ ...initialCart[0], qty: 1, zoneId: 'BATCH-B', zoneName: '空间 B' }])
  assert.deepEqual(current.issues, [], '保留房间可以通过选品校验')
  assert.equal(current.undo, beforePartial.undo + 1)
  assert.equal(current.revision, beforePartial.revision + 1)
  const partialCart = current.cart
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '恢复', exact: true })

  failure = { code: 409, message: '选品清单已变化，请刷新后重试' }
  await transact(undo)
  await page.getByRole('alert').filter({ hasText: '选品清单已变化' }).waitFor()
  assert.deepEqual(await state(), current, '撤销失败保留历史和已提交状态')
  await transact(undo)
  current = await state()
  assert.deepEqual(current.objects.map(item => item.id), beforePartial.objects.map(item => item.id))
  assert.equal(current.cart.filter(item => item.productId === 'SHARED-PRODUCT').length, 2, '撤销拆分恢复各房间独立选品')
  assert.deepEqual(current.issues, [], '恢复的家具通过选品校验')
  await transact(redo)
  assert.deepEqual((await state()).cart, partialCart)
  assert.deepEqual((await state()).issues, [])
  await transact(undo)

  await toggle.click()
  await page.getByTestId('batch-select-available').click()
  const beforeFull = await state()
  await transact(remove)
  current = await state()
  assert.equal(current.objects.length, 0)
  assert.equal(current.cart.length, 0)
  assert.equal(current.blank, true)
  assert.equal(serverCart.size, 0)
  assert.equal(current.undo, beforeFull.undo + 1)
  assert.equal(current.revision, beforeFull.revision + 1)
  assert.equal(await page.locator('.review-room-batch-check').count(), 0)

  await transact(undo)
  assert.deepEqual((await state()).objects, beforeFull.objects)
  assert.deepEqual((await state()).cart, beforeFull.cart)
  await transact(redo)
  assert.equal((await state()).objects.length, 0)
  assert.equal((await state()).blank, true)
  assert.equal(serverCart.size, 0)
  assert.equal(legacyCartWrites, 0, '删除和历史提交均不得单独写购物车')
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.equal((await state()).objects.length, 0, '刷新不重新导入已删除空间')
  assert.equal((await state()).cart.length, 0, '刷新不读回已删除选品')
  assert.deepEqual(errors, [])
  console.log('空间批量删除 UI 模拟通过，覆盖版本冲突、选品写入失败、共享行归属与拆分、选品校验、撤销重做和刷新。')
} finally {
  if (browser) await browser.close()
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit').catch(() => {})
  }
}
