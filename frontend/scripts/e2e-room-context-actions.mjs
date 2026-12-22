import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})
const floorId = 'ROOM-CONTEXT-FLOOR'
const zone = (id, name, x) => ({
  id, kind: 'zone', name, zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', x, y: 0, w: 5000, h: 4000,
  actualWidthMm: 5000, actualDepthMm: 4000, reviewUnit: 'mm', mmPerSourceUnit: 1,
  polygon: [[x, 0], [x + 5000, 0], [x + 5000, 4000], [x, 4000]],
  sourcePolygon: [[x, 0], [x + 5000, 0], [x + 5000, 4000], [x, 4000]], sourceYAxis: 'down',
  geometrySource: 'manual_geometry', evidenceKind: 'MANUAL', confirmed: true,
  reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' },
})
const furniture = (id, zoneId, x, y, extra = {}) => ({
  id, kind: 'furniture', zoneId, furnitureTemplateId: 'desk-straight', label: id,
  x, y, w: 1200, h: 600, rotation: 0, layoutConfirmed: true, ...extra,
})
const selected = furniture('SOURCE-SELECTED', 'SOURCE', 500, 500, {
  rotation: 90, mirrorX: true, productId: 'PRODUCT-A',
  productSelection: { product: { id: 'PRODUCT-A', name: '商品 A' }, cartLineId: 'CART-A', sourceCanvasRevision: 8 },
})
const unselected = furniture('SOURCE-EMPTY', 'SOURCE', 2200, 900, { productId: '', rotation: 180, mirrorY: true })
const targetOriginal = furniture('TARGET-ORIGINAL', 'TARGET', 10300, 1500, {
  productId: 'PRODUCT-B', productSelection: { product: { id: 'PRODUCT-B', name: '商品 B' }, cartLineId: 'CART-B', sourceCanvasRevision: 8 },
})
const fireFacility = {
  facilityId: 'TARGET-FIRE', spaceId: 'TARGET', kind: 'FIRE_FACILITY', shape: 'polygon',
  pointsMm: [[10500, -3000], [10800, -3000], [10800, -3300], [10500, -3300]],
  clearanceMm: 300, source: 'MANUAL', visible: true,
}
let canvas = {
  projectId: floorId, revision: 8, schemeToken: 'revision-8', files: [], mode: 'overview', designZoneId: null, blank: false,
  objects: [zone('SOURCE', '来源房间', 0), { ...zone('TARGET', '目标房间', 7000), facilities: [fireFacility] }, selected, unselected, targetOriginal],
}
let cart = [
  { lineId: 'CART-A', projectId: floorId, zoneId: 'SOURCE', zoneName: '来源房间', productId: 'PRODUCT-A', qty: 1 },
  { lineId: 'CART-B', projectId: floorId, zoneId: 'TARGET', zoneName: '目标房间', productId: 'PRODUCT-B', qty: 1 },
]
const previousCart = () => cart.map(({ projectId, ...row }) => row)
let failTransaction = false
let retireNextPaste = false
let showAlternative = false
let schemeActivations = 0
let transactionCount = 0
let delayedTransaction
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } })
  const page = await context.newPage()
  const captureDir = process.env.ROOM_CONTEXT_CAPTURE_DIR
  if (captureDir) await mkdir(captureDir, { recursive: true })
  const capture = async name => { if (captureDir) await page.screenshot({ path: `${captureDir}/${name}.png`, fullPage: true }) }
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{
      projectId: floorId, name: '房间右键操作回归',
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
      floors: [{ projectId: floorId, floorId, name: '一层', sortOrder: 1 }],
    }])
    if (path.endsWith('/cart') && request.method() === 'GET') return ok(cart)
    if (path.endsWith('/canvas/cart-transaction')) {
      transactionCount++
      if (delayedTransaction) {
        const delay = delayedTransaction
        delayedTransaction = undefined
        await delay
      }
      if (failTransaction) {
        failTransaction = false
        return route.fulfill({ json: { code: 500, message: '模拟报价写入失败' } })
      }
      const body = request.postDataJSON()
      assert.equal(body.canvas.expectedCanvasRevision, canvas.revision, `事务 ${transactionCount} 必须基于当前服务端修订`)
      assert.deepEqual(body.previousCart, previousCart())
      if (retireNextPaste) {
        retireNextPaste = false
        const existingIds = new Set(canvas.objects.map(item => item.id))
        const removedLines = new Set()
        for (const item of body.canvas.objects) {
          if (existingIds.has(item.id) || item.productId !== 'PRODUCT-A') continue
          removedLines.add(item.productSelection.cartLineId)
          item.productId = ''
          delete item.productSelection
        }
        assert.equal(removedLines.size, 1)
        body.cart = body.cart.filter(row => !removedLines.has(row.lineId))
      }
      canvas = { ...body.canvas, projectId: floorId, schemeToken: `revision-${body.canvas.revision}` }
      cart = body.cart.map(row => ({ ...row, projectId: floorId }))
      return ok({ canvas, cart })
    }
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') canvas = { ...canvas, ...request.postDataJSON(), projectId: floorId }
      return ok(canvas)
    }
    if (path.endsWith('/room-scheme/activate')) schemeActivations++
    if (path.endsWith('/room-scheme')) return ok({ activeSlot: 'A', alternativeSaved: showAlternative, confirmedSlot: null })
    if (path.endsWith('/room-scheme/slots')) return ok({ activeSlot: 'A', active: [], inactive: [], bySlot: { A: [], B: [] } })
    return ok([])
  })
  const storeState = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({ objects: store.objects, cart: store.cart, issues: store.proposalFurnitureCartMismatches, revision: store.canvasRevision, undo: store.undoStack.length, redo: store.redoStack.length }))
  })
  const layoutOnly = state => ({ furniture: state.objects.filter(item => item.kind === 'furniture'), cart: state.cart, undo: state.undo, redo: state.redo })
  const openMenu = async id => {
    await page.locator(`[data-space-id="${id}"] > path`).first().click({ button: 'right', position: { x: 24, y: 24 } })
    await page.getByTestId('room-action-menu').waitFor()
  }
  await page.goto(`${baseUrl}/canvas?floorId=${floorId}`, { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.equal(await page.locator('.review-canvas-actions').count(), 0, '移除右下角重复的原图/聚焦按钮')
  assert.ok(await page.getByTestId('review-underlay-settings-button').isVisible(), '底图设置入口保留')
  assert.ok(await page.getByTestId('fit-all-spaces').isVisible(), '工具栏显示全部空间入口保留')

  await openMenu('SOURCE')
  assert.equal((await page.getByTestId('room-action-menu').innerText()).trim(), '', '房间菜单只显示图标')
  assert.ok((await page.getByTestId('room-action-menu').boundingBox()).width <= 50)
  assert.equal(await page.getByTestId('room-action-delete').count(), 0, '房间右键菜单不再提供删除入口')
  assert.equal(await page.getByTestId('room-action-lock').locator('path').getAttribute('d'), 'M8 10V7a4 4 0 0 1 7.5-2', '未锁定房间显示开锁图标')
  assert.equal(await page.getByTestId('room-action-lock').locator('circle').count(), 1, '锁图标带圆形钥匙孔')
  await capture('room-action-menu')
  await page.getByTestId('room-action-copy').click()
  await page.getByText('已复制「来源房间」', { exact: false }).waitFor()
  const beforePaste = await storeState()
  await openMenu('TARGET')
  await page.getByTestId('room-action-paste').click()
  await page.getByTestId('layout-plan-preview').waitFor()
  assert.equal(await page.getByTestId('room-layout-paste-toolbar').count(), 0, '粘贴不再显示顶部点击提示栏')
  await page.getByText('右键确认粘贴', { exact: false }).waitFor()
  await capture('room-layout-paste')
  assert.equal(await page.locator('[data-preview-id]').count(), 2)
  assert.equal(await page.getByRole('button', { name: '新建 Plan B', exact: true }).isDisabled(), true, '粘贴预览期间禁止切换房间方案')
  assert.equal(transactionCount, 0)
  assert.deepEqual(layoutOnly(await storeState()), layoutOnly(beforePaste), '预览不修改家具、报价或历史')
  for (const viewport of [{ width: 768, height: 800 }, { width: 1024, height: 820 }, { width: 1500, height: 950 }]) {
    await page.setViewportSize(viewport)
    assert.ok(await page.getByTestId('layout-plan-preview').isVisible())
    assert.equal(await page.getByTestId('room-layout-paste-confirm').count(), 0)
    assert.equal(await page.getByTestId('room-layout-paste-cancel').count(), 0)
  }

  await page.keyboard.press('Escape')
  await page.getByTestId('layout-plan-preview').waitFor({ state: 'hidden' })
  assert.equal(transactionCount, 0)
  assert.deepEqual(layoutOnly(await storeState()), layoutOnly(beforePaste), 'Esc 取消粘贴不写家具和报价')
  await page.getByTestId('exit-room').click()
  await openMenu('TARGET')
  await page.getByTestId('room-action-paste').click()
  await page.getByTestId('layout-plan-preview').waitFor()

  // 拖动一件即整组共同平移；吸附开关保持默认开启，但房间粘贴不吸附。
  const previews = page.locator('[data-preview-id]')
  const beforePositions = await previews.evaluateAll(items => items.map(item => ({ id: item.dataset.previewId, x: parseFloat(item.style.left), y: parseFloat(item.style.top) })))
  const zoom = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom)
  const firstBox = await previews.first().boundingBox()
  await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(firstBox.x + firstBox.width / 2 + 120 * zoom, firstBox.y + firstBox.height / 2 + 75 * zoom, { steps: 6 })
  await page.mouse.up()
  const afterPositions = await previews.evaluateAll(items => items.map(item => ({ id: item.dataset.previewId, x: parseFloat(item.style.left), y: parseFloat(item.style.top) })))
  for (const before of beforePositions) {
    const after = afterPositions.find(item => item.id === before.id)
    assert.ok(Math.abs(after.x - before.x - 120) <= 2, JSON.stringify({ before, after }))
    assert.ok(Math.abs(after.y - before.y - 75) <= 2, JSON.stringify({ before, after }))
  }
  assert.deepEqual(layoutOnly(await storeState()), layoutOnly(beforePaste), '整组拖动仍只写临时预览')

  // 服务端失败时预览保留，家具和报价不产生半份提交；在预览家具上右键确认。
  failTransaction = true
  await previews.first().click({ button: 'right' })
  await page.getByRole('alert').filter({ hasText: '模拟报价写入失败' }).waitFor()
  await page.getByTestId('layout-plan-preview').waitFor()
  assert.deepEqual(layoutOnly(await storeState()), layoutOnly(beforePaste))
  const successResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/canvas/cart-transaction'))
  const beforeSuccessTransactions = transactionCount
  await page.locator('[data-id="TARGET-ORIGINAL"]').evaluate(element => {
    for (let index = 0; index < 2; index++) element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
  })
  await successResponse
  await page.getByTestId('layout-plan-preview').waitFor({ state: 'hidden' })
  assert.equal(transactionCount, beforeSuccessTransactions + 1, '快速重复右键只提交一次原子事务')
  const pasted = await storeState()
  assert.equal(pasted.objects.filter(item => item.kind === 'furniture').length, 5)
  const copies = pasted.objects.filter(item => item.kind === 'furniture' && item.zoneId === 'TARGET' && item.id !== 'TARGET-ORIGINAL')
  assert.equal(copies.length, 2)
  assert.equal(copies.filter(item => item.productId === 'PRODUCT-A').length, 1)
  assert.equal(copies.filter(item => !item.productId).length, 1)
  assert.ok(copies.every(item => item.layoutConfirmed === false))
  assert.equal(pasted.objects.find(item => item.id === 'TARGET-ORIGINAL').layoutConfirmed, false)
  assert.equal(pasted.objects.find(item => item.id === 'SOURCE-SELECTED').layoutConfirmed, true)
  assert.equal(pasted.objects.find(item => item.id === 'SOURCE-SELECTED').productSelection.cartLineId, 'CART-A')
  const copiedSelected = copies.find(item => item.productId === 'PRODUCT-A')
  const newLine = pasted.cart.find(item => item.id === copiedSelected.productSelection.cartLineId)
  assert.equal(newLine.zoneId, 'TARGET')
  assert.equal(newLine.qty, 1)
  assert.equal(copiedSelected.productSelection.sourceCanvasRevision, 9)
  assert.equal(pasted.objects.find(item => item.id === 'TARGET-ORIGINAL').productSelection.cartLineId, 'CART-B')
  assert.ok(pasted.issues.every(issue => issue.cartExcessQuantity === 0 && issue.missing.every(item => item.name === 'SOURCE-EMPTY')), '仅未选品家具列入待选，不产生报价错配')

  // 标注锁定时，纯家具粘贴仍可原子撤销/重做家具、报价与确认状态。
  const annotationLock = page.getByTestId('annotation-lock-toggle')
  await annotationLock.click()
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects.length === 5)
  const undone = await storeState()
  assert.equal(undone.objects.filter(item => item.kind === 'furniture').length, 3)
  assert.equal(undone.cart.length, 2)
  assert.equal(undone.objects.find(item => item.id === 'TARGET-ORIGINAL').layoutConfirmed, true)
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').redo())
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects.filter(item => item.kind === 'furniture').length === 5)
  const redone = await storeState()
  assert.equal(redone.cart.length, 3)
  assert.equal(redone.objects.find(item => item.id === 'TARGET-ORIGINAL').layoutConfirmed, false)
  assert.equal(await annotationLock.getAttribute('aria-pressed'), 'true')
  await annotationLock.click()

  // 重做粘贴的请求在途时，确认净空既不改设施，也不提前使当前家具失效。
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  await page.locator('[data-facility-id="TARGET-FIRE"]').click()
  const confirmClearance = page.getByTestId('fire-clearance-confirm')
  const status = page.getByTestId('fire-clearance-status')
  await confirmClearance.waitFor()
  assert.match(await status.textContent(), /历史提示型/)
  const beforeBusy = await storeState()
  assert.equal(beforeBusy.objects.find(item => item.id === 'TARGET-ORIGINAL').layoutConfirmed, true)
  const released = Promise.withResolvers()
  delayedTransaction = released.promise
  const redoRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/canvas/cart-transaction'))
  await page.evaluate(() => { void document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').redo() })
  try {
    await redoRequest
    assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasCartBusy), true)
    await confirmClearance.dispatchEvent('click', { bubbles: true }, { timeout: 5000 })
    await page.getByTestId('notify-toast').filter({ hasText: '画布正在保存，请稍后重试' }).waitFor({ timeout: 5000 })
    assert.deepEqual(await storeState(), beforeBusy, '保存期间净空、家具确认、画布版本及历史均不变')
    assert.match(await status.textContent(), /历史提示型/)
  } finally {
    released.resolve()
  }
  await page.waitForFunction(() => !document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasCartBusy)
  const afterBusy = await storeState()
  await confirmClearance.click()
  assert.match(await status.textContent(), /已确认消防净空/)
  const afterConfirm = await storeState()
  assert.equal(afterConfirm.revision, afterBusy.revision + 1)
  assert.equal(afterConfirm.undo, afterBusy.undo + 1)
  assert.equal(afterConfirm.objects.find(item => item.id === 'SOURCE-SELECTED').layoutConfirmed, true)
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  assert.deepEqual((await storeState()).objects, afterBusy.objects, '一次撤销恢复确认前的设施和家具状态')
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').flushPendingCanvasSave()), true)

  await page.getByTestId('exit-room').click()
  await page.getByTestId('enter-room').waitFor()

  // 选择模式允许整间拖动移动，但不渲染缩放热区，也不打开标签属性编辑。
  await page.getByTestId('fit-all-spaces').click()
  const beforeSelectionDrag = await storeState()
  const beforeSourcePolygon = beforeSelectionDrag.objects.find(item => item.id === 'SOURCE').polygon
  const sourcePath = page.locator('[data-space-id="SOURCE"] > path').first()
  const sourceBox = await sourcePath.boundingBox()
  await page.mouse.move(sourceBox.x + 24, sourceBox.y + 24)
  await page.mouse.down()
  await page.mouse.move(sourceBox.x + 124, sourceBox.y + 64, { steps: 5 })
  await page.mouse.up()
  const movedSource = (await storeState()).objects.find(item => item.id === 'SOURCE')
  assert.notDeepEqual(movedSource.polygon, beforeSourcePolygon, '选择模式拖动会移动房间轮廓')
  assert.equal(await page.locator('[data-layer="selection-frame"]').count(), 0, '选择模式不渲染缩放热区')
  assert.equal(await page.locator('.space-label-editable').count(), 0, '选择模式标签不打开属性编辑')
  // 撤销移动，恢复原始位置。
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  assert.deepEqual((await storeState()).objects.find(item => item.id === 'SOURCE').polygon, beforeSourcePolygon, '移动可撤销恢复')

  await openMenu('TARGET')
  await page.getByTestId('room-action-lock').click()
  await page.getByTestId('room-list-locked').first().waitFor()
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.find(zone => zone.id === 'TARGET').locked), true)
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  assert.equal(await page.evaluate(() => !!document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.find(zone => zone.id === 'TARGET').locked), false)
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').redo())
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.find(zone => zone.id === 'TARGET').locked), true)

  // 键盘 Delete / Backspace 不能删除锁定房间，且有提示。
  await page.locator('[data-space-id="TARGET"] > path').first().click()
  await page.keyboard.press('Delete')
  await page.getByTestId('notify-toast').filter({ hasText: '已锁定，请先解锁后再删除' }).waitFor()
  assert.ok((await storeState()).objects.some(item => item.id === 'TARGET'), '键盘 Delete 不能删除锁定房间')

  await openMenu('TARGET')
  assert.equal(await page.getByTestId('room-action-lock').locator('path').getAttribute('d'), 'M8 10V7a4 4 0 0 1 8 0v3', '已锁定房间显示闭合锁图标')
  await page.getByTestId('room-action-paste').click({ force: true })
  await page.getByTestId('notify-toast').filter({ hasText: '已锁定，请先解锁' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('mode'), null)
  await openMenu('TARGET')
  assert.equal(await page.getByTestId('room-action-delete').count(), 0, '锁定状态下也不恢复删除入口')
  await page.keyboard.press('Escape')

  // 锁定房间不可批量勾选，批量删除只作用于未锁定房间。
  await page.getByTestId('batch-space-toggle').click()
  await page.getByTestId('batch-check-TARGET').click()
  await page.getByTestId('notify-toast').filter({ hasText: '已锁定，请先解锁' }).waitFor()
  assert.equal(await page.getByTestId('batch-check-TARGET').isChecked(), false, '锁定房间无法批量勾选')
  const batchSelectAll = page.getByTestId('batch-select-all')
  assert.equal(await batchSelectAll.textContent(), '全选')
  await batchSelectAll.click()
  assert.equal(await page.getByTestId('batch-check-SOURCE').isChecked(), true)
  assert.equal(await page.getByTestId('batch-check-TARGET').isChecked(), false)
  assert.equal(await batchSelectAll.textContent(), '清空', '勾选全部未锁定房间后切换为清空')
  await batchSelectAll.click()
  assert.equal(await page.getByTestId('batch-check-SOURCE').isChecked(), false)
  assert.equal(await batchSelectAll.textContent(), '全选')
  await page.getByTestId('batch-check-SOURCE').click()
  await page.getByTestId('batch-delete-spaces').click()
  await page.waitForFunction(() => !document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.some(zone => zone.id === 'SOURCE'))
  assert.ok((await storeState()).objects.some(item => item.id === 'TARGET'), '批量删除保留锁定房间')
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.some(zone => zone.id === 'SOURCE'))
  await page.getByTestId('batch-space-toggle').click()

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('room-list-locked').first().waitFor()
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.find(zone => zone.id === 'TARGET').locked), true)
  await openMenu('TARGET')
  await page.getByTestId('room-action-enter').click()
  await page.getByTestId('room-locked-banner').waitFor()
  assert.equal(await page.getByRole('button', { name: '新建 Plan B', exact: true }).isDisabled(), true, '锁定房间禁止切换方案')
  // 房间锁定：顶部工具栏的标注/旋转/镜像工具保持可见但禁用，不被巡查只读逻辑隐藏。
  for (const id of ['toolbar-regions', 'toolbar-constraints', 'toolbar-facilities', 'toolbar-channels', 'rotate-selection', 'mirror-selection', 'mirror-y-selection']) {
    assert.equal(await page.getByTestId(id).count(), 1, `锁定房间工具栏保留 ${id}`)
    assert.equal(await page.getByTestId(id).isDisabled(), true, `锁定房间工具栏禁用 ${id}`)
  }
  await capture('room-locked')
  await page.getByTestId('design-room-unlock').click()
  await page.getByTestId('room-locked-banner').waitFor({ state: 'hidden' })

  // 菜单在窄视口边缘仍完整留在视口内。
  await page.getByTestId('exit-room').click()
  await openMenu('SOURCE')
  await page.getByTestId('room-action-lock').click()
  await openMenu('SOURCE')
  await page.getByTestId('room-action-copy').click()
  await page.getByTestId('notify-toast').filter({ hasText: '已复制「来源房间」' }).waitFor()
  await openMenu('SOURCE')
  await page.getByTestId('room-action-lock').click()
  assert.equal(await page.evaluate(() => !!document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.find(zone => zone.id === 'SOURCE').locked), false)
  for (const viewport of [{ width: 768, height: 800 }, { width: 1024, height: 820 }, { width: 1500, height: 950 }]) {
    await page.setViewportSize(viewport)
    await page.locator('[data-space-id="SOURCE"] > path').first().dispatchEvent('contextmenu', { clientX: viewport.width - 8, clientY: viewport.height - 10, button: 2 })
    await page.getByTestId('room-action-menu').waitFor()
    const menuBox = await page.getByTestId('room-action-menu').boundingBox()
    assert.ok(menuBox.x >= 0 && menuBox.y >= 0 && menuBox.x + menuBox.width <= viewport.width && menuBox.y + menuBox.height <= viewport.height, JSON.stringify({ viewport, menuBox }))
    await page.keyboard.press('Escape')
    await page.getByTestId('room-action-menu').waitFor({ state: 'hidden' })
  }
  await openMenu('SOURCE')
  await page.getByTestId('room-action-more').click({ force: true })
  await page.getByTestId('notify-toast').filter({ hasText: '暂未开放' }).waitFor()
  // 服务端返回已剥离的副本，页面提示重新选品并采用服务端保存的清单。
  const beforeRetired = await storeState()
  const existingIds = new Set(beforeRetired.objects.map(item => item.id))
  await openMenu('TARGET')
  await page.getByTestId('room-action-paste').click()
  await page.getByTestId('layout-plan-preview').waitFor()
  retireNextPaste = true
  await previews.first().click({ button: 'right' })
  await page.getByText('已粘贴 2 件家具；1 件原选品已失效或无法沿用，请重新选品', { exact: true }).waitFor()
  const afterRetired = await storeState()
  const unboundCopies = afterRetired.objects.filter(item => !existingIds.has(item.id))
  assert.equal(unboundCopies.length, 2)
  assert.ok(unboundCopies.every(item => !item.productId && !item.productSelection))
  assert.deepEqual(afterRetired.cart, beforeRetired.cart, '已失效的规格不增加目标清单项')

  await page.getByTestId('exit-room').click()
  await openMenu('TARGET')
  const lockSave = page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname.endsWith('/canvas')
    && response.request().postDataJSON().objects.some(item => item.id === 'TARGET' && item.locked))
  await page.getByTestId('room-action-lock').click()
  await lockSave
  showAlternative = true
  await page.goto(`${baseUrl}/proposal?floorId=${floorId}`, { waitUntil: 'networkidle' })
  await page.getByTestId('proposal-space-item').filter({ hasText: '目标房间' }).click()
  const lockedProposal = page.getByRole('region', { name: '目标房间详情' })
  await lockedProposal.getByText('房间已锁定，请先解锁后切换方案', { exact: true }).waitFor()
  const planB = lockedProposal.getByRole('button', { name: 'Plan B', exact: true })
  await planB.waitFor()
  assert.equal(await planB.isDisabled(), true)
  await planB.dispatchEvent('click')
  assert.equal(schemeActivations, 0, '全案清单不得向服务端发出锁定房间的切换请求')

  assert.deepEqual(errors, [])
  console.log('房间右键、整组粘贴、报价原子保存、撤销重做、保存期间消防净空确认、锁定与窄视口回归通过（模拟 API）')
} finally {
  await browser?.close()
  app.kill()
}
