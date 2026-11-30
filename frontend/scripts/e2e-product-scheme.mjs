import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://localhost:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, NITRO_PORT: String(port), NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})

const floorId = 'OFLR-SCHEME'
const projectId = 'OPRJ-SCHEME'
const zone = {
  id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: '副总办公室', zoneType: 'EXECUTIVE_OFFICE',
  reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL',
  polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
}
const furniture = {
  id: 'DESK', zoneId: zone.id, kind: 'furniture', x: 900, y: 700, w: 1500, h: 800, rotation: 0,
  furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '办公桌',
}
const product = { id: 'SKU', variantId: 'SKU', rspuId: 'RSPU', name: '胡桃木办公桌', variant: '1400×700', price: 1250, widthMm: 1400, depthMm: 700 }
const catalog = [{ rspuId: 'RSPU', productName: product.name, retailPrice: 1250, status: 'active', categoryPath: ['办公家具', '办公桌'] }]
const selected = { ...furniture, productId: product.id, productSelection: { cartLineId: 'LINE', product } }
const cartLine = { lineId: 'LINE', zoneId: zone.id, zoneName: zone.name, projectId: floorId, productId: product.id, qty: 1 }
let canvas = { projectId: floorId, revision: 5, mode: 'design', designZoneId: zone.id, objects: [zone, selected], files: [], blank: false }
let cart = [cartLine]
let slot = 'A', otherSlot = null, confirmation = null, submitted = null, conceptSubmitted = null
let confirmedSlot = null
// 组合只用于产品方案的下拉应用；组合自身的新建/校验由 e2e:product-combos 覆盖，避免本专项依赖旧商品库前置。
const bundle = {
  bundleId: 'BUNDLE-SCHEME', name: '主管办公室组合', revision: 1,
  items: [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 1, name: product.name, variant: product.variant }],
}
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1536, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'TEST-USER', username: 'test', displayName: 'Alice', role: 'DEALER' },
  } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') {
      return ok([{ projectId, name: '办公总部', customerRequirements: '深色木纹', floors: [{ projectId, floorId, name: '11F' }] }])
    }
    if (path === '/api/v1/products') return ok(catalog)
    if (path === '/api/v1/products/page') return ok({ rows: catalog, total: catalog.length, catalogTotal: catalog.length, activeTotal: catalog.length, page: 1, size: 20 })
    if (path === '/api/v1/office/workspace/shared-catalog') return ok({ workspaceEnabled: true, effectiveVisible: true })
    if (path === '/api/v1/products/browse') return ok({ rows: catalog.map(shared => ({ local: null, shared })),
      total: catalog.length, catalogTotal: catalog.length, activeTotal: catalog.length, localTotal: 0 })
    if (path.endsWith('/products/RSPU')) return ok({ variants: [{ variantId: 'SKU', displayName: product.variant, status: 'active' }] })
    if (path.endsWith('/product-bundles')) return ok(bundle ? [bundle] : [])
    if (path.endsWith('/canvas')) {
      if (method === 'PUT') {
        const draft = request.postDataJSON()
        assert.equal(draft.schemeToken, canvas.schemeToken)
        canvas = draft
      }
      return ok(canvas)
    }
    if (path.endsWith('/cart')) return ok(cart)
    if (path.endsWith('/room-scheme')) return ok({ activeSlot: slot, alternativeSaved: !!otherSlot, confirmedSlot })
    if (path.endsWith('/room-scheme/slots')) {
      const summarize = item => ({ id: item.id, label: item.label ?? null, productName: item.productSelection?.product?.name ?? null, w: item.w, h: item.h })
      const inRoom = item => item.kind === 'furniture' && item.zoneId === zone.id
      return ok({ activeSlot: slot, active: canvas.objects.filter(inRoom).map(summarize), inactive: (otherSlot?.objects || []).filter(inRoom).map(summarize) })
    }
    if (path.includes('/room-scheme/')) {
      const action = path.split('/').at(-1)
      const body = request.postDataJSON()
      assert.equal(body.zoneId, zone.id)
      if (action === 'confirm-choice' || action === 'cancel-choice') {
        assert.equal(body.revision, canvas.revision)
        assert.equal(body.schemeToken ?? undefined, canvas.schemeToken)
        assert.equal(body.targetSlot, slot, '确认/取消必须携带用户所见目标方案')
        confirmation = null
      }
      if (action === 'confirm-choice') {
        assert.ok(otherSlot, '没有 Plan B 时不能确认方案选择')
        confirmedSlot = slot
        return ok({ activeSlot: slot, alternativeSaved: true, confirmedSlot })
      }
      if (action === 'cancel-choice') {
        confirmedSlot = null
        return ok({ activeSlot: slot, alternativeSaved: true, confirmedSlot })
      }
      assert.equal(body.revision, canvas.revision)
      assert.equal(body.schemeToken ?? undefined, canvas.schemeToken)
      let objects = canvas.objects
      if (action === 'activate') {
        assert.equal(confirmedSlot, null, '已确认方案选择的空间不能切换')
        const old = { objects, cart }
        if (otherSlot) ({ objects, cart } = otherSlot)
        otherSlot = old
        slot = body.targetSlot
      } else if (action === 'clear-selection') {
        objects = [zone, furniture]
        cart = []
      } else {
        assert.equal(slot, 'B')
        assert.deepEqual(body.items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity })), [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 1 }])
        objects = [zone, selected]
        cart = [cartLine]
      }
      canvas = { ...canvas, objects, revision: canvas.revision + 1, schemeToken: 'TOKEN-' + (canvas.revision + 1) }
      confirmation = null
      return ok({ canvas, cart, scheme: { activeSlot: slot, alternativeSaved: !!otherSlot, confirmedSlot } })
    }
    if (path.endsWith('/proposal-confirmation')) {
      if (method === 'POST') {
        assert.deepEqual(request.postDataJSON(), { canvasRevision: canvas.revision, schemeToken: canvas.schemeToken })
        confirmation = { confirmationId: 'PROP-TEST', canvasRevision: canvas.revision, confirmedAt: '2026-11-24T12:00:00', current: true }
      }
      return ok(confirmation)
    }
    if (path.endsWith('/render-previews')) {
      if (method === 'GET') return ok([])
      const body = request.postDataJSON()
      assert.equal(body.expectedSnapshot.furniture[0].productId, product.id)
      if (body.confirmationId) {
        submitted = body
        assert.equal(body.confirmationId, 'PROP-TEST')
        return ok({ ...body, previewId: 'RPRE-FORMAL', purpose: 'CONFIRMED_SCHEME', stale: false,
          snapshot: body.expectedSnapshot, status: 'FAILED', errorMessage: '测试供应商响应', createdAt: new Date().toISOString() })
      }
      conceptSubmitted = body
      assert.equal(body.confirmationId, undefined, '概念预览请求不能携带确认 ID')
      return ok({ ...body, previewId: 'RPRE-CONCEPT', purpose: 'CONCEPT_PREVIEW', stale: false,
        snapshot: body.expectedSnapshot, status: 'FAILED', errorMessage: '测试供应商响应', createdAt: new Date().toISOString() })
    }
    return ok([])
  })

  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const backgroundOf = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor)
  await page.goto(baseUrl + '/canvas?floorId=' + floorId)
  const spaceActive = page.locator('.review-toolbar button.active').first()
  await spaceActive.waitFor()
  const spaceAccent = await backgroundOf(spaceActive)
  const reviewZoom = page.getByTestId('canvas-zoom-control')
  await reviewZoom.getByRole('button', { name: '适屏', exact: true }).click()
  const reviewZoomOut = reviewZoom.getByRole('button', { name: '缩小画布' })
  for (let index = 0; index < 30; index++) await reviewZoomOut.click()
  assert.equal((await reviewZoom.getByRole('status').textContent())?.trim(), '10%', '空间设计连续缩小不应低于适屏的 10%')
  await reviewZoom.getByRole('button', { name: '适屏', exact: true }).click()
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/space-design.png' })
  const schemeUrl = baseUrl + '/canvas?mode=design&view=products&zoneId=ROOM&floorId=' + floorId
  let releaseCatalog
  const catalogGate = new Promise(resolve => { releaseCatalog = resolve })
  await context.route('**/api/v1/office/products', async route => {
    await catalogGate
    return route.fulfill({ json: { code: 200, data: [] } })
  }, { times: 1 })
  try {
    const catalogRequested = page.waitForRequest('**/api/v1/office/products')
    await page.goto(schemeUrl)
    await catalogRequested
    await page.getByTestId('product-scheme').waitFor({ timeout: 5000 })
    await page.getByTestId('office-design-canvas').waitFor({ timeout: 5000 })
  } finally {
    releaseCatalog()
  }
  const schemeZoom = page.getByTestId('canvas-zoom-control')
  const schemeZoomSlider = schemeZoom.getByRole('slider', { name: '画布缩放百分比' })
  await schemeZoomSlider.waitFor()
  await schemeZoom.getByRole('button', { name: '适屏', exact: true }).click()
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '100%', '产品方案适屏后应以 100% 为基准')
  await schemeZoomSlider.fill('150')
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '150%', '产品方案滑块应更新适屏相对倍率')
  await schemeZoom.getByRole('button', { name: '适屏', exact: true }).click()
  const schemeCanvas = page.getByTestId('office-design-canvas')
  for (let index = 0; index < 60; index++) await schemeCanvas.dispatchEvent('wheel', { deltaY: 120 })
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '10%', '产品方案滚轮缩小不应低于适屏的 10%')
  const schemeAccent = await backgroundOf(page.getByRole('button', { name: '选择', exact: true }))
  assert.equal(schemeAccent, spaceAccent, '两个设计页的选中工具应使用同一颜色')
  const schemeOutput = page.locator('.scheme-output')
  await schemeOutput.getByRole('button', { name: '3D 白模', exact: true }).waitFor()
  await schemeOutput.getByRole('button', { name: 'AI 效果图', exact: true }).waitFor()
  assert.equal(await page.locator('.scheme-board').getByRole('button', { name: '3D 白模', exact: true }).count(), 0, '产品选型顶部不重复显示 3D 白模')
  assert.equal(await page.locator('.scheme-board').getByRole('button', { name: 'AI 效果图', exact: true }).count(), 0, '产品选型顶部不重复显示 AI 效果图')
  // 方案确认前：AI 效果图打开概念预览，而不是被正式方案门禁拦住
  await schemeOutput.getByRole('button', { name: 'AI 效果图', exact: true }).click()
  const conceptDialog = page.getByRole('dialog', { name: '单空间效果预览' })
  await conceptDialog.waitFor()
  const conceptGenerate = conceptDialog.getByRole('button', { name: '生成效果预览', exact: true })
  assert.equal(await conceptGenerate.isDisabled(), false, '方案确认前概念预览应可生成')
  await conceptGenerate.click()
  await conceptDialog.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.ok(conceptSubmitted, '方案确认前应提交概念预览请求')
  assert.equal(conceptSubmitted.confirmationId, undefined, '概念预览请求不能携带确认 ID')
  await conceptDialog.getByRole('button', { name: '关闭效果预览' }).click()
  await conceptDialog.waitFor({ state: 'hidden' })
  const currentNav = page.getByRole('link', { name: '产品选型', exact: true })
  assert.equal(await backgroundOf(page.getByRole('button', { name: '自动选品', exact: true })), await backgroundOf(currentNav))
  const plan = name => page.getByRole('button', { name: `Plan ${name}`, exact: true })
  await page.locator('button[aria-pressed=true]').filter({ hasText: 'Plan A' }).waitFor()
  // Plan B 按需创建：初始只有 Plan A 和「+」按钮
  assert.equal(await plan('B').count(), 0)
  await page.getByRole('button', { name: '新建 Plan B' }).click()
  await page.getByText('已创建 Plan B', { exact: false }).waitFor()
  await plan('B').waitFor()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清空选品' }).click()
  await page.getByText('已清空当前房间选品').waitFor()
  await plan('A').click()
  await page.getByText('已切换至 Plan A', { exact: true }).waitFor()
  assert.equal(cart.length, 1)
  await plan('B').click()
  await page.getByText('已切换至 Plan B', { exact: true }).waitFor()
  assert.equal(cart.length, 0)
  await page.getByLabel('选择商品组合').selectOption(bundle.bundleId)
  await page.getByRole('button', { name: '应用组合' }).click()
  await page.getByText('已更新当前房间选品，剩余 0 件家具待选').waitFor()
  await page.getByRole('link', { name: '去项目清单确认' }).click()
  // 有 Plan B 但未确认方案选择：横幅展示两个方案的家具对比，确认方案被预检查拦截
  const choiceBanner = page.getByTestId('proposal-scheme-choice-issues')
  await choiceBanner.getByText('1 个空间待确认方案', { exact: true }).waitFor()
  await choiceBanner.locator('summary').click()
  await choiceBanner.getByText('副总办公室', { exact: true }).waitFor()
  await choiceBanner.getByText('1 件家具', { exact: true }).first().waitFor()
  assert.equal(await choiceBanner.getByText('1 件家具', { exact: true }).count(), 2, 'Plan A/B 应各显示家具件数')
  assert.ok((await choiceBanner.getByText('胡桃木办公桌 × 1', { exact: true }).count()) >= 1)
  await page.getByRole('button', { name: '确认方案', exact: true }).click()
  const precheckModal = page.getByTestId('proposal-precheck-modal')
  await precheckModal.waitFor()
  await precheckModal.getByText('方案选择未确认', { exact: true }).waitFor()
  await precheckModal.getByText('副总办公室', { exact: true }).click()
  await precheckModal.waitFor({ state: 'hidden' })
  // 确认使用当前 Plan B：按钮锁定，选中的 Plan B 保持选中样式，Plan A 不可点击
  await page.getByTestId('scheme-choice-confirm').click()
  await page.getByText('副总办公室 已确认使用 Plan B', { exact: true }).waitFor()
  await choiceBanner.waitFor({ state: 'hidden' })
  assert.equal(await plan('A').isDisabled(), true, '确认后 Plan A 不可点击')
  assert.equal(await plan('B').getAttribute('aria-pressed'), 'true', '确认后 Plan B 保持选中')
  assert.equal(await plan('B').isDisabled(), true, '确认后 Plan B 也不可再切换')
  // 取消确认恢复切换，横幅重新出现
  await page.getByTestId('scheme-choice-cancel').click()
  await page.getByText('副总办公室 已取消方案确认，可重新切换', { exact: true }).waitFor()
  await choiceBanner.waitFor({ state: 'visible' })
  assert.equal(await plan('A').isDisabled(), false, '取消后恢复切换')
  await page.getByTestId('scheme-choice-confirm').click()
  await page.getByText('副总办公室 已确认使用 Plan B', { exact: true }).waitFor()
  await page.getByRole('button', { name: '确认方案', exact: true }).click()
  await page.getByText('方案已确认', { exact: true }).waitFor()
  await page.reload()
  await page.getByText('方案已确认', { exact: true }).waitFor()
  await page.goto(schemeUrl)
  await page.getByRole('button', { name: '暖木自然', exact: true }).click()
  await page.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  const render = page.getByRole('dialog', { name: '方案效果图' })
  assert.equal(await render.getByLabel('效果图风格').inputValue(), '暖木自然')
  await render.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  await render.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.equal(submitted.confirmationId, confirmation.confirmationId)
  await render.getByRole('button', { name: '关闭效果预览' }).click()
  // 未摆家具的房间也应能打开 3D 白模：3D 只依赖已校准房间，不依赖家具数量
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.kind === 'zone')
  })
  const whiteModelButton = page.locator('.scheme-output').getByRole('button', { name: '3D 白模', exact: true })
  assert.equal(await whiteModelButton.isDisabled(), false, '空房间不应禁用 3D 白模')
  await whiteModelButton.click()
  const whiteModel = page.getByTestId('white-model-preview')
  await whiteModel.waitFor()
  assert.equal(await whiteModel.getAttribute('data-furniture'), '0', '空房间白模应显示 0 件家具')
  assert.ok(Number(await whiteModel.getAttribute('data-walls')) > 0, '空房间白模仍应生成墙体')
  await page.getByRole('button', { name: '关闭 3D 预览' }).click()
  await whiteModel.waitFor({ state: 'hidden' })
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-desktop.png' })
  await page.setViewportSize({ width: 600, height: 860 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-narrow.png' })
  assert.deepEqual(pageErrors, [])
  console.log('Product scheme mock UI passed: bundle, Plan A/B create, choice confirm/cancel lock, clear, confirmation after reload, formal render, narrow layout')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
