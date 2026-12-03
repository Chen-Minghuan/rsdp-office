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
const projectId2 = 'OPRJ-SCHEME-OTHER'
const zone = {
  id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: '副总办公室', zoneType: 'EXECUTIVE_OFFICE',
  reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL',
  polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
  spaceTemplateId: 'LSTPL-EXISTING', templateSpaceId: 'ROOM',
}
const furniture = {
  id: 'DESK', zoneId: zone.id, kind: 'furniture', x: 900, y: 700, w: 1500, h: 800, rotation: 0,
  furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '办公桌',
}
const product = { id: 'SKU', variantId: 'SKU', rspuId: 'RSPU', name: '胡桃木办公桌', variant: '1400×700', price: 1250, widthMm: 1400, depthMm: 700 }
const product2 = { rspuId: 'RSPU2', productName: '胡桃木边柜', retailPrice: 980, status: 'active', categoryPath: ['办公家具', '边柜'] }
const catalog = [{ rspuId: 'RSPU', productName: product.name, retailPrice: 1250, status: 'active', categoryPath: ['办公家具', '办公桌'] }]
const browseCatalog = [...catalog, product2]
const selected = { ...furniture, productId: product.id, productSelection: { cartLineId: 'LINE', product } }
const legacyPlanBOutlet = {
  facilityId: 'LEGACY-PLAN-B-POWER', kind: 'POWER_OUTLET', spaceId: zone.id, shape: 'point',
  pointsMm: [[5200, -600]], sizeMm: { widthMm: 200, depthMm: 100 }, visible: true, source: 'MANUAL',
}
const cartLine = { lineId: 'LINE', zoneId: zone.id, zoneName: zone.name, projectId: floorId, productId: product.id, qty: 1 }
let canvas = { projectId: floorId, revision: 5, mode: 'design', designZoneId: zone.id, objects: [zone, { ...selected, layoutConfirmed: false }], files: [], blank: false }
let cart = [cartLine]
let slot = 'A', otherSlot = null, confirmation = null, submitted = null, conceptSubmitted = null
let canvasSaves = 0
let legacyPlanBServed = false
let confirmedSlot = null
let bundleApiMissing = true
const seededBundleId = 'BUNDLE-1'
const bundles = new Map()
let deleteFailures = 0
let slowListGets = 0
let favoriteVariantDelay = 0
const bundleEvents = []
const applyRequests = []
const previewRequests = []
const selectionRequests = []
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
function seedBundle(bundleId, name) {
  const row = { bundleId, name, revision: 1, items: [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 1, name: product.name, variant: product.variant }] }
  bundles.set(bundleId, row)
  return row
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
      return ok([
        { projectId, name: '办公总部', customerRequirements: '深色木纹', floors: [{ projectId, floorId, name: '11F' }] },
        { projectId: projectId2, name: '第二办公区', customerRequirements: '', floors: [] },
      ])
    }
    if (path === '/api/v1/products') return ok(catalog)
    if (path === '/api/v1/products/page') return ok({ rows: catalog, total: catalog.length, catalogTotal: catalog.length, activeTotal: catalog.length, page: 1, size: 20 })
    if (path === '/api/v1/office/workspace/shared-catalog') return ok({ workspaceEnabled: true, effectiveVisible: true })
    if (path === '/api/v1/products/browse') return ok({ rows: browseCatalog.map(shared => ({ local: null, shared })),
      total: browseCatalog.length, catalogTotal: browseCatalog.length, localTotal: 0 })
    if (path.endsWith('/products/RSPU')) {
      if (favoriteVariantDelay) await delay(favoriteVariantDelay)
      return ok({ variants: [{ variantId: 'SKU', displayName: product.variant, status: 'active' }] })
    }
    if (path.endsWith('/products/RSPU2')) return ok({ variants: [{ variantId: 'SKU2', displayName: '浅胡桃', status: 'active' }] })
    if (path === '/api/v1/office/favorites/folders') return ok([
      { folderId: 'DEFAULT', name: '默认收藏夹', itemCount: 1, defaultFolder: true, selected: true },
      { folderId: 'EMPTY-FOLDER', name: '空收藏夹', itemCount: 0, defaultFolder: false, selected: false },
    ])
    if (path === '/api/v1/office/favorites/product-ids') return ok(['RSPU'])
    if (path === '/api/v1/office/favorites/items') {
      const folderId = new URL(request.url()).searchParams.get('folderId')
      return ok(folderId === 'EMPTY-FOLDER' ? [] : catalog)
    }
    if (path === `/api/v1/office/projects/${projectId}/favorites/product-ids`) return ok(['RSPU'])
    if (path === `/api/v1/office/projects/${projectId}/favorites/items`) return ok(catalog)
    if (path === `/api/v1/office/projects/${projectId2}/favorites/product-ids`) return ok(['RSPU'])
    if (path === `/api/v1/office/projects/${projectId2}/favorites/items`) return ok([product2])
    if (path.endsWith('/product-bundles')) {
      if (bundleApiMissing) return route.fulfill({ status: 404, json: { message: 'No static resource api/v1/office/product-bundles' } })
      const snapshot = JSON.parse(JSON.stringify([...bundles.values()]))
      if (slowListGets > 0) {
        slowListGets--
        await delay(4000)
      }
      return ok(snapshot)
    }
    if (path.includes('/product-bundles/') && method === 'PUT') {
      await delay(1000)
      const body = request.postDataJSON()
      const bundleId = path.split('/').at(-1)
      const previous = bundles.get(bundleId)
      if (body.revision !== (previous?.revision || 0)) return route.fulfill({ json: { code: 400, message: '商品组合已变化，请重新读取后编辑' } })
      for (const row of body.items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity }))) {
        if (row.rspuId === 'RSPU2') assert.deepEqual(row, { rspuId: 'RSPU2', variantId: 'SKU2', quantity: 1 })
        else {
          assert.equal(row.variantId, 'SKU')
          assert.ok(row.quantity === 1 || row.quantity === 2, '组合数量只应为 1 或 2')
        }
      }
      const stored = {
        bundleId, name: body.name, revision: body.revision + 1,
        items: body.items.map(item => ({
          ...item,
          name: item.rspuId === 'RSPU2' ? product2.productName : product.name,
          variant: item.rspuId === 'RSPU2' ? '浅胡桃' : product.variant,
        })),
      }
      bundles.set(bundleId, stored)
      bundleEvents.push('save:' + bundleId + ':' + stored.revision)
      return ok(stored)
    }
    if (path.includes('/product-bundles/') && method === 'DELETE') {
      const bundleId = path.split('/').at(-1)
      const revision = Number(new URL(request.url()).searchParams.get('revision'))
      await delay(400)
      if (deleteFailures > 0) {
        deleteFailures--
        bundleEvents.push('delete-fail:' + bundleId)
        return route.fulfill({ status: 500, json: { message: '删除失败' } })
      }
      const stored = bundles.get(bundleId)
      assert.ok(stored, '服务端组合已不存在，删除不应重复提交')
      assert.equal(revision, stored.revision, '删除必须使用保存后的最新 revision')
      bundles.delete(bundleId)
      bundleEvents.push('delete:' + bundleId)
      return ok(null)
    }
    if (path.endsWith('/canvas')) {
      if (method === 'PUT') {
        canvasSaves++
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
    if (path.endsWith('/room-scheme/preview-products')) {
      const body = request.postDataJSON()
      previewRequests.push(body.items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity })))
      return ok({
        zoneId: zone.id, revision: canvas.revision, items: body.items,
        assignments: body.items.flatMap(item => Array.from({ length: item.quantity }, () => ({
          moduleId: furniture.id, moduleLabel: furniture.label, rspuId: item.rspuId, variantId: item.variantId,
          productName: product.name, variantName: product.variant,
        }))),
        excluded: [],
      })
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
        if (slot === 'B' && !legacyPlanBServed) {
          objects = objects.map(item => item.id === zone.id
            ? { ...item, facilities: [...(item.facilities || []).filter(facility => facility.facilityId !== legacyPlanBOutlet.facilityId), legacyPlanBOutlet] }
            : item)
          legacyPlanBServed = true
        }
      } else if (action === 'clear-selection') {
        objects = [zone, furniture]
        cart = []
      } else {
        assert.equal(slot, 'B')
        applyRequests.push(body.items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity })))
        objects = [zone, selected]
        cart = [cartLine]
      }
      canvas = { ...canvas, objects, revision: canvas.revision + 1, schemeToken: 'TOKEN-' + (canvas.revision + 1) }
      confirmation = null
      return ok({ canvas, cart, scheme: { activeSlot: slot, alternativeSaved: !!otherSlot, confirmedSlot } })
    }
    if (path.endsWith('/module-products')) {
      const body = request.postDataJSON()
      selectionRequests.push(body)
      const targetIds = body.applyToSameModules ? body.targetIds : [body.moduleId]
      const lines = targetIds.map(id => ({ lineId: `module-${id}`, zoneId: zone.id, zoneName: zone.name, projectId: floorId, productId: product.id, qty: 1 }))
      const objects = canvas.objects.map(item => targetIds.includes(item.id)
        ? { ...item, productId: product.id, productSelection: { cartLineId: `module-${item.id}`, product } }
        : item)
      canvas = { ...canvas, objects, revision: canvas.revision + 1 }
      cart = [...cart.filter(item => !targetIds.includes(item.lineId?.replace(/^module-/, ''))), ...lines]
      return ok({ canvas, cartItems: lines, match: { product } })
    }
    if (path.endsWith('/module-recommendations')) {
      return ok({
        moduleId: furniture.id, zoneId: zone.id, canvasRevision: canvas.revision,
        targetCategory: '办公桌', eligibleVariantCount: 1, sameModuleCount: 1, missingDimensions: 0,
        candidates: [{ product: { ...product, imageUrl: null, colorPrimaryName: '胡桃色' }, tier: 'EXACT', fitRatio: 1, remainingWidthMm: 100, remainingDepthMm: 100, relevanceScore: 90, matchReason: '测试匹配' }],
      })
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
  const initialCanvas = canvas
  const savesBeforeLoad = canvasSaves
  canvas = { ...canvas, objects: [{ ...zone, facilities: [legacyPlanBOutlet] }, selected] }
  await page.goto(schemeUrl, { waitUntil: 'networkidle' })
  await page.locator(`polygon[data-facility-id="${legacyPlanBOutlet.facilityId}"]`).waitFor()
  const readLayout = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { revision: store.canvasRevision, confirmed: store.layoutConfirmedForZone('ROOM') }
  })
  assert.deepEqual(await readLayout(), { revision: initialCanvas.revision, confirmed: true },
    '首次加载旧点位保持原有排版确认和服务端修订')
  assert.equal(canvasSaves, savesBeforeLoad, '首次加载不应仅因点位格式转换自动保存')
  canvas = initialCanvas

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
  const schemeCanvasForMax = page.getByTestId('office-design-canvas')
  for (let index = 0; index < 60; index++) await schemeCanvasForMax.dispatchEvent('wheel', { deltaY: -120 })
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '500%', '产品方案滚轮放大不超过滑块上限 500%（PR #41 评审）')
  await schemeZoom.getByRole('button', { name: '适屏', exact: true }).click()
  const schemeCanvas = page.getByTestId('office-design-canvas')
  for (let index = 0; index < 60; index++) await schemeCanvas.dispatchEvent('wheel', { deltaY: 120 })
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '10%', '产品方案滚轮缩小不应低于适屏的 10%')
  const schemeAccent = await backgroundOf(page.getByRole('button', { name: '选择', exact: true }))
  assert.equal(schemeAccent, spaceAccent, '两个设计页的选中工具应使用同一颜色')
  const schemeOutput = page.locator('.scheme-output')
  await schemeOutput.getByRole('button', { name: '3D 白模', exact: true }).waitFor()
  await schemeOutput.getByRole('button', { name: 'AI 效果图', exact: true }).waitFor()
  const schemeOutputLayout = await schemeOutput.evaluate(output => {
    const body = output.parentElement
    const board = body?.querySelector('.scheme-board')
    const sidebar = body?.querySelector('[data-testid=design-workflow-sidebar]')
    if (!body || !board || !sidebar) return null
    const bodyRect = body.getBoundingClientRect()
    const boardRect = board.getBoundingClientRect()
    const sidebarRect = sidebar.getBoundingClientRect()
    const outputRect = output.getBoundingClientRect()
    return {
      insideBody: body.classList.contains('scheme-body'),
      belowBoard: outputRect.top >= boardRect.bottom - 1,
      matchesBoardWidth: Math.abs(outputRect.left - boardRect.left) <= 1 && Math.abs(outputRect.width - boardRect.width) <= 1,
      sidebarAtRight: Math.abs(sidebarRect.left - boardRect.right) <= 1 && Math.abs(sidebarRect.right - bodyRect.right) <= 1,
      sidebarFullHeight: Math.abs(sidebarRect.top - bodyRect.top) <= 1 && Math.abs(sidebarRect.height - bodyRect.height) <= 1,
    }
  })
  assert.deepEqual(schemeOutputLayout, {
    insideBody: true,
    belowBoard: true,
    matchesBoardWidth: true,
    sidebarAtRight: true,
    sidebarFullHeight: true,
  }, '侧栏应位于 scheme-body 右侧并贯穿全部高度，footer 应与 scheme-board 等宽')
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
  const templateIdAfterReentry = await page.evaluate(() => {
    const app = document.querySelector('#__nuxt').__vue_app__
    const store = app.config.globalProperties.$pinia._s.get('office')
    store.spaceTemplate = null
    store.enterDesign('ROOM')
    return store.zones[0]?.spaceTemplateId
  })
  assert.equal(templateIdAfterReentry, 'LSTPL-EXISTING', '空间内容未变、仅内存模板缺失时，进入排版不得轮换 spaceTemplateId，避免方案确认指纹无故失效')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.syncState === 'saved'
  })
  const idAfterRealDelete = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = JSON.parse(JSON.stringify(store.zones[0]))
    store.addObject({ ...zone, id: 'TMP-ZONE', name: '临时空间' })
    store.deleteZone('TMP-ZONE')
    store.enterDesign('ROOM')
    return store.zones.find(item => item.id === 'ROOM')?.spaceTemplateId
  })
  assert.notEqual(idAfterRealDelete, 'LSTPL-EXISTING', '真实删除空间后必须重新生成模板 ID，不能复用旧 ID')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.syncState === 'saved'
  })
  const templateAfterRefreshGeometryEdit = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    // 模拟刷新后模板尚未恢复：模板为空时直接修改空间轮廓
    store.spaceTemplate = null
    store.updateZonePolygon('ROOM', [[0, 0], [6000, 0], [6000, 3000], [0, 3000]])
    store.confirmZone('ROOM')
    store.enterDesign('ROOM')
    return store.zones.find(item => item.id === 'ROOM')?.spaceTemplateId
  })
  assert.notEqual(templateAfterRefreshGeometryEdit, idAfterRealDelete, '刷新后模板尚未恢复时进行的几何编辑也必须轮换 spaceTemplateId')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.syncState === 'saved'
  })
  assert.equal(await page.getByTestId('tab-style-recommendation').count(), 0, '产品方案不再显示顶级款式推荐页签')
  assert.equal((await page.getByTestId('tab-product-selection').innerText()).trim(), '手动布局', '产品选型页签改名为手动布局')
  assert.equal(await page.getByRole('button', { name: '自动选品', exact: true }).count(), 0, '自动选品按钮由排版步骤取代')
  const stepLayout = page.getByTestId('scheme-step-layout')
  const stepSelect = page.getByTestId('scheme-step-select')
  await stepLayout.waitFor()
  assert.equal(await stepSelect.getAttribute('aria-disabled'), 'true', '未确认排版时选品锁定')
  await stepSelect.click({ force: true })
  await page.getByText('请先完成第 1 步排版', { exact: false }).waitFor()
  assert.equal(await page.getByRole('button', { name: '项目选品库', exact: true }).count(), 0, '排版步骤不显示选品来源')
  assert.equal(await page.getByTestId('design-workflow-sidebar').getByRole('region', { name: '自选商品组合' }).count(), 0, '排版步骤不显示组合面板')
  async function assertLayoutActions(primaryName) {
    const container = page.getByTestId('layout-actions')
    const primary = container.getByRole('button', { name: primaryName, exact: true })
    const clear = container.getByRole('button', { name: '清空排版', exact: true })
    await primary.waitFor()
    const [containerBox, primaryBox, clearBox] = await Promise.all([container.boundingBox(), primary.boundingBox(), clear.boundingBox()])
    assert.ok(containerBox && primaryBox && clearBox)
    assert.ok(Math.abs(primaryBox.y - clearBox.y) <= 1, `${primaryName}与清空排版应位于同一行`)
    assert.ok(Math.abs(primaryBox.width - clearBox.width) <= 1, '两个排版操作应等宽')
    assert.ok(Math.abs(primaryBox.x - containerBox.x) <= 1, '主操作应位于第一列')
    assert.ok(Math.abs(clearBox.x + clearBox.width - containerBox.x - containerBox.width) <= 1, '清空排版应位于第二列且不溢出')
  }
  await assertLayoutActions('确认当前排版')
  await page.getByRole('button', { name: '确认当前排版', exact: true }).click()
  await page.getByRole('button', { name: '项目选品库', exact: true }).waitFor()
  assert.equal(await stepSelect.getAttribute('aria-disabled'), 'false', '确认排版后选品解锁')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.furniturePlacement = { zoneId: 'ROOM', furnitureTemplateId: 'desk-straight' }
  })
  await stepLayout.click()
  await assertLayoutActions('重新调整排版')
  await stepSelect.click()
  const placementAfterSelect = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furniturePlacement)
  assert.equal(placementAfterSelect, null, '进入选品步骤应取消未完成的家具摆放')
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  assert.equal(await backgroundOf(page.getByRole('button', { name: '项目选品库', exact: true })), await backgroundOf(currentNav))
  await page.getByTestId('tab-product-selection').click()
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true', '来源内容显示时必须选中产品选型')
  const schemeBundles = page.getByTestId('design-workflow-sidebar').getByRole('region', { name: '自选商品组合' })
  await schemeBundles.waitFor()
  const bundleError = schemeBundles.getByRole('alert')
  await bundleError.getByText('当前服务暂未提供商品组合，更新服务后可重试。', { exact: false }).waitFor()
  assert.doesNotMatch(await bundleError.innerText(), /\/api\/|https?:|404/)
  assert.equal(await schemeBundles.getByRole('button', { name: '＋ 新建组合' }).count(), 0, '产品选型不再提供顶部新建组合入口')
  assert.equal(await schemeBundles.getByRole('button', { name: '＋ 创建新的组合' }).count(), 0, '产品选型不再提供底部新建组合入口')
  assert.equal(await schemeBundles.getByText('拖拽商品到组合卡，或点击商品空位添加', { exact: true }).count(), 0, '组合拖拽提示已移除')
  assert.equal(await schemeBundles.evaluate(panel => panel.scrollWidth > panel.clientWidth), false)
    if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-legacy-server.png' })
  bundleApiMissing = false
  await bundleError.getByRole('button', { name: '重试' }).click()
  await schemeBundles.getByText('将常用商品保存为组合', { exact: false }).waitFor()
  // 商品库页的组合面板已由上游 ProductComboPanel 接管；这里通过页面内请求预置组合（走 mock 路由），再切来源重载面板
  const seeded = await page.evaluate(async () => {
    const response = await fetch('/api/v1/office/product-bundles/BUNDLE-1', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '主管办公室组合', revision: 0, items: [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 1 }] }),
    })
    return response.status
  })
  assert.equal(seeded, 200, '预置组合应成功')
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await page.getByTestId('scheme-favorites-panel').waitFor()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  await schemeBundles.waitFor()
  const bundlePanel = schemeBundles
  await bundlePanel.getByTestId('bundle-card').getByRole('button', { name: '展开组合', exact: true }).click()
  await bundlePanel.locator('form.bundle-editor').waitFor({ state: 'visible' })
  const activeBundleCard = bundlePanel.locator('[data-testid="bundle-card"].is-active')
  assert.equal(await activeBundleCard.count(), 1, '展开组合只显示一张卡片')
  await activeBundleCard.getByRole('button', { name: '重命名组合', exact: true }).waitFor()
  await activeBundleCard.getByRole('button', { name: '删除', exact: true }).waitFor()
  const nameBox = await activeBundleCard.locator('.bundle-select').boundingBox()
  const renameBox = await activeBundleCard.getByRole('button', { name: '重命名组合', exact: true }).boundingBox()
  const toggleBox = await activeBundleCard.getByRole('button', { name: '收起组合', exact: true }).boundingBox()
  assert.ok(Math.abs(renameBox.y - nameBox.y) < 10, '重命名/删除应与组合名称同一行')
  assert.ok(renameBox.x >= nameBox.x + nameBox.width && renameBox.x + renameBox.width <= toggleBox.x, '重命名/删除应位于名称与展开箭头之间')
  assert.equal(await page.getByLabel('组合名称').count(), 0, '非重命名状态不重复显示组合名称输入框')
  await activeBundleCard.getByRole('button', { name: '重命名组合', exact: true }).click()
  assert.equal(await page.getByLabel('组合名称').evaluate(element => document.activeElement === element), true, '重命名按钮聚焦组合名称')
  await page.getByLabel('组合名称').fill('主管办公室组合')
  await page.getByText('组合已保存', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '保存组合', exact: true }).count(), 0, '自动保存后移除保存按钮')
  assert.equal(await page.getByRole('button', { name: '删除组合', exact: true }).count(), 0, '底部删除按钮移除')
  assert.equal(await page.getByRole('button', { name: '关闭编辑', exact: true }).count(), 0, '关闭编辑按钮移除')
  assert.equal(await page.getByRole('button', { name: '加入规格', exact: true }).count(), 0, '不再显示加入规格')
  assert.equal(await page.getByRole('button', { name: '取消选规格', exact: true }).count(), 0, '不再显示取消选规格')
  await activeBundleCard.getByRole('button', { name: '收起组合', exact: true }).click()
  await bundlePanel.locator('form.bundle-editor').waitFor({ state: 'hidden' })
  await bundlePanel.getByTestId('bundle-card').getByRole('button', { name: '展开组合', exact: true }).click()
  await bundlePanel.locator('form.bundle-editor').waitFor({ state: 'visible' })
  await bundlePanel.getByTestId('bundle-add-slot').waitFor()
  await bundlePanel.getByTestId('bundle-add-slot').click()
  await bundlePanel.locator('.bundle-product-options').getByRole('button', { name: '胡桃木办公桌', exact: true }).waitFor()
  await bundlePanel.getByTestId('bundle-add-slot').click()
  await bundlePanel.locator('.bundle-product-options').waitFor({ state: 'hidden' })
  assert.equal(await bundlePanel.getByRole('button', { name: '＋ 创建新的组合', exact: true }).count(), 0, '组合卡底部不再重复新建入口')
  await bundlePanel.locator('.bundle-item-image').waitFor()
  assert.equal(await bundlePanel.locator('.bundle-item-image').count(), 1, '组合卡片展示商品图片')
  await bundlePanel.getByRole('button', { name: '收起商品', exact: true }).click()
  await bundlePanel.locator('.bundle-items').waitFor({ state: 'hidden' })
  assert.equal(await bundlePanel.locator('.bundle-item-image').isVisible(), true, '收起商品明细时图片区域保持显示')
  await bundlePanel.getByRole('button', { name: '展开商品', exact: true }).click()
  await bundlePanel.locator('.bundle-items').waitFor({ state: 'visible' })
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/bundle-card.png' })
  await activeBundleCard.getByRole('button', { name: '重命名组合', exact: true }).click()
  await page.getByLabel('组合名称').fill('慢请求名称A')
  await page.waitForTimeout(700)
  await page.getByLabel('组合名称').fill('慢请求名称B')
  await activeBundleCard.getByRole('button', { name: '收起组合', exact: true }).click()
  await bundlePanel.getByTestId('bundle-card').getByRole('button', { name: '展开组合', exact: true }).click()
  await page.waitForTimeout(2800)
  assert.equal(bundles.get(seededBundleId).name, '慢请求名称B', '慢保存请求期间的后续编辑必须排队保存，不能被旧响应覆盖')
  // 既有组合的添加商品、自动保存与删除不依赖已移除的新建按钮
  const createdBundleStatus = await page.evaluate(async () => {
    const response = await fetch('/api/v1/office/product-bundles/BUNDLE-NEW', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '方案页新建组合', revision: 0, items: [] }),
    })
    return response.status
  })
  assert.equal(createdBundleStatus, 200)
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('product-bundles').load())
  const newBundleCard = bundlePanel.getByTestId('bundle-card').filter({ hasText: '方案页新建组合' })
  await newBundleCard.getByRole('button', { name: '展开组合', exact: true }).click()
  await newBundleCard.getByTestId('bundle-add-slot').click()
  const productOptions = bundlePanel.locator('.bundle-product-options')
  await productOptions.getByRole('button', { name: '胡桃木边柜', exact: true }).waitFor()
  assert.equal(await productOptions.getByText('请先在商品库选择商品加入组合', { exact: false }).count(), 0, '方案页组合面板必须提供真实商品来源')
  await productOptions.getByRole('button', { name: '胡桃木边柜', exact: true }).click()
  for (let attempt = 0; attempt < 50 && ![...bundles.values()].some(row => row.name === '方案页新建组合' && row.items.length === 1); attempt++) await delay(100)
  const createdBundle = [...bundles.values()].find(row => row.name === '方案页新建组合')
  assert.ok(createdBundle, '新建组合应保存到服务端')
  assert.deepEqual(createdBundle.items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity })),
    [{ rspuId: 'RSPU2', variantId: 'SKU2', quantity: 1 }], '从真实商品库加入的规格应保存到组合')
  assert.equal(await newBundleCard.locator('.bundle-item-image').count(), 1)
  page.once('dialog', dialog => dialog.accept())
  await newBundleCard.getByRole('button', { name: '删除', exact: true }).click()
  await bundlePanel.getByText('组合已删除', { exact: true }).waitFor()
  await bundlePanel.getByTestId('bundle-card').filter({ hasText: '慢请求名称B' }).getByRole('button', { name: '展开组合', exact: true }).click()
  await bundlePanel.locator('form.bundle-editor').waitFor({ state: 'visible' })
  await activeBundleCard.getByRole('button', { name: '重命名组合', exact: true }).click()
  await page.getByLabel('组合名称').fill('切换前保存')
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await page.getByTestId('scheme-favorites-panel').waitFor()
  await page.waitForTimeout(1400)
  assert.equal(bundles.get(seededBundleId).name, '切换前保存', '600ms 内切换来源（面板卸载）也必须完成待保存内容')
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  await schemeBundles.waitFor()
  await schemeBundles.locator('.bundle-select').filter({ hasText: '切换前保存' }).waitFor()
  assert.deepEqual(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('product-bundles').pendingIds), [], '卸载后的保存完成也必须清除 pending')
  const schemeSourceAccent = await backgroundOf(currentNav)
  await page.waitForFunction(expected => getComputedStyle(document.querySelector('[data-testid="tab-product-selection"]')).backgroundColor === expected, schemeSourceAccent)
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-bundles.png' })
  assert.equal(await page.getByText('产品选型 · 手动排版', { exact: false }).count(), 0, '项目选品库不再显示家具手动排版')
  assert.equal(await page.getByRole('button', { name: '收藏', exact: true }).count(), 1, '产品选型提供统一收藏入口')
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await page.getByTestId('tab-product-selection').click()
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true', '来源内容显示时必须选中产品选型')
  const schemeFavorites = page.getByTestId('scheme-favorites-panel')
  await schemeFavorites.waitFor()
  const projectFavoriteTab = schemeFavorites.getByRole('tab', { name: '项目收藏夹', exact: true })
  const personalFavoriteTab = schemeFavorites.getByRole('tab', { name: '个人收藏夹', exact: true })
  const noFurnitureHint = '请先在画布或下方家具列表中选择家具，再点击「应用到当前家具」。'
  assert.equal(await projectFavoriteTab.getAttribute('aria-selected'), 'true', '收藏默认打开项目收藏夹')
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText(noFurnitureHint, { exact: true }).waitFor()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  assert.equal(await schemeFavorites.getByLabel('选择项目').count(), 0, '产品选型项目收藏不提供跨项目下拉选择')
  const currentProjectName = schemeFavorites.getByTestId('scheme-current-project')
  await currentProjectName.getByText('办公总部', { exact: true }).waitFor()
  assert.equal(await schemeFavorites.getByText('（当前项目）', { exact: false }).count(), 0, '项目名称不再显示当前项目后缀')
  assert.equal(await schemeFavorites.getByText('项目收藏仅当前账号可见，不与项目成员共享。', { exact: true }).count(), 0, '项目收藏夹移除隐私说明')
  await schemeFavorites.getByText('收藏商品 · 1 件', { exact: true }).waitFor()
  assert.equal(await schemeFavorites.getByText('在售', { exact: true }).count(), 0, '收藏卡不显示在售状态')
  assert.equal(await schemeFavorites.getByText('RSPU', { exact: true }).count(), 0, '收藏卡不显示商品编号')
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-project-favorites.png' })
  await page.evaluate(id => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentProjectId = id }, projectId2)
  await currentProjectName.getByText('第二办公区', { exact: true }).waitFor()
  await schemeFavorites.getByText('胡桃木边柜', { exact: true }).waitFor()
  assert.equal(await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).count(), 0, '切换项目后不再保留旧项目收藏商品')
  await page.evaluate(id => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentProjectId = id }, projectId)
  await currentProjectName.getByText('办公总部', { exact: true }).waitFor()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  await personalFavoriteTab.click()
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText(noFurnitureHint, { exact: true }).waitFor()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  assert.equal(await schemeFavorites.getByRole('button', { name: /新建收藏夹/ }).count(), 0, '产品选型侧栏不再提供新建收藏夹入口')
  const folderTrigger = schemeFavorites.getByTestId('scheme-folder-trigger')
  const folderMenu = schemeFavorites.getByTestId('scheme-folder-menu')
  const currentFurniture = schemeFavorites.getByTestId('scheme-current-furniture')
  await folderTrigger.waitFor()
  assert.equal(await folderTrigger.getAttribute('aria-expanded'), 'false', '收藏夹选项默认收起')
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-personal-favorites.png' })
  const closedFurnitureTop = (await currentFurniture.boundingBox()).y
  await folderTrigger.click()
  await folderMenu.waitFor()
  assert.equal(await folderTrigger.getAttribute('aria-expanded'), 'true')
  assert.equal((await currentFurniture.boundingBox()).y, closedFurnitureTop, '收藏夹浮层展开不得推动下方内容')
  assert.equal(await folderMenu.getByRole('button', { name: /全部收藏/ }).getAttribute('aria-pressed'), 'true')
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-personal-favorites-open.png' })
  await folderMenu.getByRole('button', { name: /默认收藏夹/ }).click()
  await folderMenu.waitFor({ state: 'hidden' })
  await folderTrigger.getByText('默认收藏夹', { exact: true }).waitFor()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  assert.equal(await folderTrigger.getAttribute('aria-expanded'), 'false', '选中收藏夹后自动收起')
  await folderTrigger.click()
  await schemeFavorites.getByRole('heading', { name: '个人收藏夹', exact: true }).click()
  await folderMenu.waitFor({ state: 'hidden' })
  assert.equal(await folderTrigger.getAttribute('aria-expanded'), 'false', '点击外部收起收藏夹选项')
  await folderTrigger.click()
  await page.keyboard.press('Escape')
  await folderMenu.waitFor({ state: 'hidden' })
  assert.equal(await folderTrigger.evaluate(element => element === document.activeElement), true, 'Esc 收起后焦点返回触发按钮')
  await folderTrigger.click()
  await folderMenu.getByRole('button', { name: /全部收藏/ }).click()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  await page.getByTestId('furniture-strip-item-DESK').click()
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText('办公桌', { exact: false }).waitFor()
  assert.equal(await schemeFavorites.getByRole('button', { name: '按收藏筛选推荐', exact: true }).count(), 0, '按收藏筛选推荐入口已删除')
  assert.equal(await schemeFavorites.getByRole('button', { name: '调整收藏夹', exact: true }).count(), 0, '产品选型收藏卡不再显示调整收藏夹')
  assert.equal(await schemeFavorites.getByRole('button', { name: '应用当前收藏', exact: true }).count(), 0, '整夹批量入口已移除')
  assert.equal(await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).count(), 1, '每个收藏商品提供当前家具应用入口')
  const favoriteActionHeights = await schemeFavorites.locator('ul[aria-label="收藏商品列表"] > li').first().locator('.mt-auto > *').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height))
  assert.ok(Math.max(...favoriteActionHeights) - Math.min(...favoriteActionHeights) < 2, '小卡片查看详情与应用按钮应保持同一行高')
  assert.equal(await schemeFavorites.locator('ul[aria-label="收藏商品列表"]').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length), 2, '产品选型收藏使用双列小卡片')
  assert.equal(await projectFavoriteTab.getAttribute('aria-selected'), 'false')
  assert.equal(await personalFavoriteTab.getAttribute('aria-selected'), 'true')
  await projectFavoriteTab.click()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  await page.getByRole('button', { name: '款式推荐', exact: true }).click()
  await page.getByLabel('匹配单位模块').selectOption('DESK')
  await page.getByTestId('module-product-recommendations').getByText('胡桃木办公桌', { exact: true }).waitFor()
  assert.equal(await schemeBundles.count(), 0, '款式推荐隐藏组合面板')
  assert.equal(await schemeFavorites.count(), 0, '款式推荐隐藏收藏面板')
  await stepLayout.click()
  await page.getByText('产品选型 · 手动排版', { exact: false }).waitFor()
  assert.equal(await page.getByRole('button', { name: '项目选品库', exact: true }).count(), 0, '排版步骤隐藏选品来源')
  assert.equal(await schemeBundles.count(), 0, '返回排版后隐藏组合面板')
  assert.equal(await schemeFavorites.count(), 0, '返回排版后隐藏收藏面板')
  await stepSelect.click()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  const plan = name => page.getByRole('button', { name: `Plan ${name}`, exact: true })
  await page.locator('button[aria-pressed=true]').filter({ hasText: 'Plan A' }).waitFor()
  // Plan B 按需创建：初始只有 Plan A 和「+」按钮
  assert.equal(await plan('B').count(), 0)
  const { revision: beforePlanBRevision } = await readLayout()
  const savesBeforePlanB = canvasSaves
  await page.getByRole('button', { name: '新建 Plan B' }).click()
  await page.getByText('已创建 Plan B', { exact: false }).waitFor()
  await plan('B').waitFor()
  const migratedPlanBOutlet = await page.evaluate(id => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.find(zone => zone.id === 'ROOM')?.facilities?.find(facility => facility.facilityId === id)
  }, legacyPlanBOutlet.facilityId)
  assert.equal(migratedPlanBOutlet?.shape, 'polygon', '切换方案返回的旧电源点位也必须迁移为矩形')
  assert.equal(migratedPlanBOutlet?.pointsMm?.length, 4, '切换方案迁移后的电源应有四个角点')
  await page.locator(`[data-facility-id="${legacyPlanBOutlet.facilityId}"]`).click()
  await page.getByTestId('facility-vertex-0').waitFor()
  assert.equal(await page.locator('[data-testid^="facility-vertex-"]').count(), 4, '切换方案迁移后选中应显示四角缩放手柄')
  assert.deepEqual(await readLayout(), { revision: beforePlanBRevision + 1, confirmed: true },
    'Plan B 沿用切换接口的修订和已确认排版')
  assert.equal(await stepSelect.getAttribute('aria-disabled'), 'false', '点位转换后仍可进入选品')
  await page.waitForLoadState('networkidle')
  assert.equal(canvasSaves, savesBeforePlanB + 1, '切换前保存一次画布，格式转换不另发保存')
  await page.keyboard.press('Escape')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清空选品' }).click()
  await page.getByText('已清空当前房间选品').waitFor()
  await plan('A').click()
  await page.getByText('已切换至 Plan A', { exact: true }).waitFor()
  assert.equal(cart.length, 1)
  await plan('B').click()
  await page.getByText('已切换至 Plan B', { exact: true }).waitFor()
  assert.equal(cart.length, 0)
  assert.equal(await stepSelect.getAttribute('aria-disabled'), 'false', '切回已保存 Plan B 后选品步骤仍应可用')
  await stepSelect.click()
  await page.getByRole('button', { name: '项目选品库', exact: true }).waitFor()
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await schemeFavorites.waitFor()
  await personalFavoriteTab.click()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  assert.equal(await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).isDisabled(), true, '未选家具时单件应用必须禁用')
  await page.locator('.board-element[data-id="DESK"]').click()
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText('办公桌', { exact: false }).waitFor()
  assert.equal(await stepSelect.getAttribute('aria-pressed'), 'true', '画布点击家具必须留在选品步骤')
  assert.equal(await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).isDisabled(), false, '选择底部家具后单件应用解锁')
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await page.getByText('已为 1 件当前家具应用商品，并自动保存', { exact: false }).waitFor()
  assert.equal(selectionRequests.at(-1).moduleId, 'DESK', '唯一规格且单件待选时应直接绑定当前家具')
  assert.deepEqual(selectionRequests.at(-1).targetIds, ['DESK'])
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await page.getByTestId('scheme-product-apply-dialog').getByText('确认后会替换商品绑定', { exact: false }).waitFor()
  await page.getByTestId('confirm-single-product').click()
  await page.getByText('已为 1 件当前家具应用商品，并自动保存', { exact: false }).waitFor()
  assert.equal(selectionRequests.at(-1).applyToSameModules, false, '单件已选替换不得扩大到同组其他家具')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清空选品' }).click()
  await page.getByText('已清空当前房间选品').waitFor()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = store.objects.find(item => item.id === 'DESK')
    store.objects.push({ ...desk, id: 'DESK2', furnitureTemplateId: 'chair-visitor', productId: 'KEEP', productSelection: { cartLineId: 'KEEP-LINE', product: { ...desk.productSelection?.product, id: 'KEEP' } } })
  })
  favoriteVariantDelay = 1000
  const beforeTargetRace = selectionRequests.length
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await page.getByTestId('furniture-strip-item-DESK2').click()
  await delay(1300)
  favoriteVariantDelay = 0
  assert.equal(selectionRequests.length, beforeTargetRace, '规格返回前切换家具不得把旧请求应用到新家具')
  assert.equal(await page.getByTestId('scheme-product-apply-dialog').count(), 0, '目标变化后不得打开旧目标确认框')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.id !== 'DESK2')
  })
  await page.getByTestId('furniture-strip-item-DESK').click()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = store.objects.find(item => item.id === 'DESK')
    if (!store.objects.some(item => item.id === 'DESK2')) store.objects.push({ ...desk, id: 'DESK2', productId: undefined, productSelection: undefined })
  })
  await page.getByTestId('furniture-strip-item-DESK').click()
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText('办公桌 × 2', { exact: false }).waitFor()
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await page.getByTestId('scheme-product-apply-dialog').getByText('办公桌 × 2', { exact: true }).waitFor()
  await page.getByTestId('confirm-single-product').click()
  await page.getByText('已为 2 件当前家具应用商品，并自动保存', { exact: false }).waitFor()
  assert.equal(selectionRequests.at(-1).applyToSameModules, true)
  assert.deepEqual(selectionRequests.at(-1).targetIds, ['DESK', 'DESK2'], '底部家具组必须只应用本组待选家具')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清空选品' }).click()
  await page.getByText('已清空当前房间选品').waitFor()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  await schemeBundles.waitFor()
  await schemeBundles.getByTestId('bundle-card').filter({ hasText: '切换前保存' }).getByRole('button', { name: '展开组合', exact: true }).click()
  await schemeBundles.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await page.getByText('已为 1 件当前家具应用商品，并自动保存', { exact: false }).waitFor()
  assert.equal(selectionRequests.at(-1).productId, 'SKU', '组合明细可复用已选规格直接应用当前家具')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清空选品' }).click()
  await page.getByText('已清空当前房间选品').waitFor()
  // 组合数量修改在保存完成前禁止应用，保存成功后必须按最新数量选品
  const applyBundleButton = page.getByTestId('apply-bundle')
  assert.equal(await applyBundleButton.isDisabled(), false, '切换来源后保存已完成，不应一直禁用应用')
  await schemeBundles.locator('form.bundle-editor').waitFor({ state: 'visible' })
  await page.getByLabel('胡桃木办公桌数量').fill('2')
  await page.waitForTimeout(100)
  assert.equal(await applyBundleButton.isDisabled(), true, '组合修改保存完成前不得应用组合')
  await page.waitForFunction(() => !document.querySelector('[data-testid="apply-bundle"]').disabled)
  assert.equal(bundles.get(seededBundleId).items[0].quantity, 2, '保存成功后服务端组合应为新数量')
  const applyCount = applyRequests.length
  await applyBundleButton.click()
  await page.getByTestId('confirm-batch-products').waitFor()
  await page.evaluate(() => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasRevision++ })
  await page.getByText('预览已失效', { exact: false }).waitFor()
  assert.equal(applyRequests.length, applyCount, '组合预览后方案变化不得提交旧分配')
  await applyBundleButton.click()
  await page.getByTestId('confirm-batch-products').click()
  await page.getByText('已更新当前房间选品，剩余 0 件家具待选').waitFor()
  assert.equal(applyRequests.length, applyCount + 1)
  assert.deepEqual(applyRequests.at(-1), [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 2 }], '应用组合必须按保存后的最新数量选品')
  // 恢复数量为 1 并重新应用，后续流程按 1 件家具验收
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清空选品' }).click()
  await page.getByText('已清空当前房间选品').waitFor()
  await page.getByLabel('胡桃木办公桌数量').fill('1')
  for (let attempt = 0; attempt < 50 && bundles.get(seededBundleId).items[0].quantity !== 1; attempt++) await delay(100)
  assert.equal(bundles.get(seededBundleId).items[0].quantity, 1, '恢复数量应保存成功')
  await page.waitForFunction(() => !document.querySelector('[data-testid="apply-bundle"]').disabled)
  await applyBundleButton.click()
  await page.getByTestId('confirm-batch-products').click()
  await page.getByText('已更新当前房间选品，剩余 0 件家具待选').waitFor()
  assert.deepEqual(applyRequests.at(-1), [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 1 }])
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
  await page.goto(schemeUrl)
  await page.getByTestId('product-scheme').waitFor()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  const deletePanel = page.getByTestId('design-workflow-sidebar').getByRole('region', { name: '自选商品组合' })
  await deletePanel.waitFor()
  await deletePanel.getByTestId('bundle-card').getByRole('button', { name: '展开组合', exact: true }).click()
  await deletePanel.getByRole('button', { name: '重命名组合', exact: true }).click()
  await page.getByLabel('组合名称').fill('删除竞态名称')
  await page.waitForTimeout(700)
  page.once('dialog', dialog => dialog.accept())
  await deletePanel.getByRole('button', { name: '删除', exact: true }).click()
  await deletePanel.getByText('组合已删除', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('选择商品组合').count(), 0, '删除唯一组合后选择框应消失，不得再应用已删除组合')
  await page.waitForTimeout(1500)
  assert.equal(await page.getByLabel('选择商品组合').count(), 0, '删除后晚到的保存响应不得复活组合')
  assert.equal(await deletePanel.getByTestId('bundle-card').count(), 0, '面板也不得复活已删除组合')
  const seedEvents = bundleEvents.filter(event => event.includes(seededBundleId))
  const deleteEventIndex = seedEvents.indexOf('delete:' + seededBundleId)
  assert.ok(deleteEventIndex > 0 && seedEvents[deleteEventIndex - 1].startsWith('save:' + seededBundleId), '删除必须在在途保存完成后串行执行，并使用最新 revision')
  assert.equal(deleteEventIndex, seedEvents.length - 1, '删除后不得再有晚到的保存写入服务端组合')
  assert.equal(bundles.has(seededBundleId), false, '删除后晚到的保存响应不得复活服务端组合')
  // 删除失败必须恢复可保存状态
  seedBundle('BUNDLE-RECOVER', '可恢复组合')
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await page.getByTestId('scheme-favorites-panel').waitFor()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  await deletePanel.waitFor()
  await deletePanel.getByTestId('bundle-card').getByRole('button', { name: '展开组合', exact: true }).click()
  await deletePanel.getByRole('button', { name: '重命名组合', exact: true }).click()
  await page.getByLabel('组合名称').fill('删除失败前保存')
  for (let attempt = 0; attempt < 50 && bundles.get('BUNDLE-RECOVER')?.name !== '删除失败前保存'; attempt++) await delay(100)
  assert.equal(bundles.get('BUNDLE-RECOVER').name, '删除失败前保存', '删除前组合应已保存')
  deleteFailures = 1
  page.once('dialog', dialog => dialog.accept())
  await deletePanel.getByRole('button', { name: '删除', exact: true }).click()
  await deletePanel.getByRole('alert').getByText('暂时无法删除商品组合，请重试。', { exact: false }).waitFor()
  assert.equal(await deletePanel.getByRole('button', { name: '删除', exact: true }).count(), 1, '删除失败后仍保留删除入口')
  await deletePanel.getByRole('button', { name: '重命名组合', exact: true }).click()
  await page.getByLabel('组合名称').fill('删除失败后仍可保存')
  for (let attempt = 0; attempt < 50 && bundles.get('BUNDLE-RECOVER')?.name !== '删除失败后仍可保存'; attempt++) await delay(100)
  assert.equal(bundles.get('BUNDLE-RECOVER').name, '删除失败后仍可保存', '删除失败后必须恢复可保存状态，后续编辑仍能自动保存')
  page.once('dialog', dialog => dialog.accept())
  await deletePanel.getByRole('button', { name: '删除', exact: true }).click()
  await deletePanel.getByText('组合已删除', { exact: true }).waitFor()
  assert.equal(bundles.has('BUNDLE-RECOVER'), false, '删除失败恢复后仍可正常删除')
  // 慢列表响应不得覆盖保存后的最新组合列表
  seedBundle('BUNDLE-SLOW', '慢列表组合')
  slowListGets = 1
  await page.goto(schemeUrl)
  await page.getByTestId('product-scheme').waitFor()
  const slowPanel = page.getByTestId('design-workflow-sidebar').getByRole('region', { name: '自选商品组合' })
  await slowPanel.waitFor()
  await slowPanel.getByTestId('bundle-card').filter({ hasText: '慢列表组合' }).getByRole('button', { name: '展开组合', exact: true }).click()
  await slowPanel.getByRole('button', { name: '重命名组合', exact: true }).click()
  await page.getByLabel('组合名称').fill('慢列表后保存')
  for (let attempt = 0; attempt < 50 && bundles.get('BUNDLE-SLOW')?.name !== '慢列表后保存'; attempt++) await delay(100)
  await page.waitForTimeout(3000)
  assert.equal(await slowPanel.getByLabel('组合名称').inputValue(), '慢列表后保存', '慢列表响应不得覆盖保存后的最新组合名称')
  // 后端保留失效商品名称时也必须显示失效，不提供正常详情链接。
  bundles.set('BUNDLE-INVALID', { bundleId: 'BUNDLE-INVALID', name: '含失效商品', revision: 1,
    items: [{ rspuId: 'GONE', variantId: 'GONE-V', quantity: 1, name: '保留名称的旧商品', variant: '历史规格', available: false }] })
  bundles.set('BUNDLE-PRICES', { bundleId: 'BUNDLE-PRICES', name: '含规格价格的组合', revision: 1, items: [
    { rspuId: 'OFFICE-LOCAL-CABINET', variantId: 'CABINET-V', quantity: 1, name: '1.8米矮柜', variant: '1800×400×800', unitPrice: 4461 },
    { rspuId: 'RSPU', variantId: 'SKU', quantity: 1, name: product.name, variant: product.variant, unitPrice: product.price },
    { rspuId: 'OFFICE-LOCAL-DESK', variantId: 'DESK-V', quantity: 1, name: '未定价商品', variant: '默认规格' },
  ] })
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await page.getByTestId('scheme-favorites-panel').waitFor()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  const invalidPanel = page.getByRole('region', { name: '自选商品组合' })
  const invalidCard = invalidPanel.getByTestId('bundle-card').filter({ hasText: '含失效商品' })
  await invalidCard.getByRole('button', { name: '展开组合', exact: true }).click()
  assert.match(await invalidCard.innerText(), /保留名称的旧商品.*已失效/)
  assert.equal(await invalidCard.getByRole('link', { name: '保留名称的旧商品' }).count(), 0)
  const pricedCard = invalidPanel.getByTestId('bundle-card').filter({ hasText: '含规格价格的组合' })
  await pricedCard.getByRole('button', { name: '展开组合', exact: true }).click()
  await pricedCard.getByText('参考价 ¥ 4,461.00', { exact: true }).waitFor()
  await pricedCard.getByText('销售价 ¥ 1,250.00', { exact: true }).waitFor()
  await pricedCard.getByText('价格待补', { exact: true }).waitFor()

  // 会话重置后的旧保存结果不得进入新会话。
  await page.evaluate(() => {
    const model = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('product-bundles')
    const draft = model.edit({ bundleId: 'BUNDLE-SESSION', name: '旧会话组合', revision: 0, items: [] })
    model.changed(draft.bundleId)
  })
  await page.waitForTimeout(100)
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('product-bundles').$reset())
  await page.waitForTimeout(1200)
  const resetState = await page.evaluate(() => {
    const model = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('product-bundles')
    return { bundles: model.bundles, drafts: model.drafts, pending: model.pendingIds }
  })
  assert.deepEqual(resetState, { bundles: [], drafts: {}, pending: [] }, '旧会话的延迟响应必须被丢弃')

  // 两步流程：排版失效、清空家具、切换页签后都必须重新校验并回退到第 1 步
  const stepMessageText = '排版已变更或失效，请重新确认第 1 步排版'
  await page.getByRole('button', { name: '项目选品库', exact: true }).waitFor()
  await page.evaluate(() => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').unconfirmLayout('ROOM')
  })
  await page.getByText(stepMessageText, { exact: false }).waitFor()
  assert.equal(await page.getByTestId('scheme-step-select').getAttribute('aria-pressed'), 'false', '排版失效后必须回退到第 1 步')
  assert.equal(await page.getByRole('button', { name: '项目选品库', exact: true }).count(), 0, '排版失效后不得继续显示选品来源')
  await page.evaluate(() => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').confirmLayout('ROOM')
  })
  await page.getByTestId('scheme-step-select').click()
  await page.getByRole('button', { name: '项目选品库', exact: true }).waitFor()
  // 切到自动布局页签期间排版失效，再切回手动布局必须重新门控
  await page.getByTestId('tab-auto-layout').click()
  await page.evaluate(() => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').unconfirmLayout('ROOM')
  })
  await page.getByTestId('tab-product-selection').click()
  await page.getByText(stepMessageText, { exact: false }).waitFor()
  assert.equal(await page.getByTestId('scheme-step-select').getAttribute('aria-pressed'), 'false', '切换页签后不得沿用残留的选品步骤')
  assert.equal(await page.getByRole('button', { name: '项目选品库', exact: true }).count(), 0, '切换页签回退后不得显示选品来源')
  await page.getByTestId('scheme-step-select').click({ force: true })
  assert.equal(await page.getByRole('button', { name: '项目选品库', exact: true }).count(), 0, '残留选品状态不能绕过排版门控')
  // 清空家具后排版自动失效，步骤回退
  await page.evaluate(() => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').confirmLayout('ROOM')
  })
  await page.getByTestId('scheme-step-select').click()
  await page.getByRole('button', { name: '项目选品库', exact: true }).waitFor()
  await page.evaluate(() => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').clearFurniture('ROOM')
  })
  await page.getByText(stepMessageText, { exact: false }).waitFor()
  assert.equal(await page.getByTestId('scheme-step-select').getAttribute('aria-pressed'), 'false', '清空排版后必须回退到第 1 步')
  assert.equal(await page.getByRole('button', { name: '项目选品库', exact: true }).count(), 0, '清空排版后不得显示选品来源')
  await page.setViewportSize({ width: 600, height: 860 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  const narrowOutputLayout = await schemeOutput.evaluate(output => {
    const body = output.parentElement
    const sidebar = body?.querySelector('[data-testid=design-workflow-sidebar]')
    if (!body || !sidebar) return null
    return {
      insideBody: body.classList.contains('scheme-body'),
      belowSidebar: output.getBoundingClientRect().top >= sidebar.getBoundingClientRect().bottom - 1,
    }
  })
  assert.deepEqual(narrowOutputLayout, { insideBody: true, belowSidebar: true }, '窄屏 footer 应纵向排列在侧栏之后')
  const recordsButton = schemeOutput.getByRole('button', { name: '生成记录', exact: true })
  await recordsButton.scrollIntoViewIfNeeded()
  const recordsBox = await recordsButton.boundingBox()
  assert.ok(recordsBox && recordsBox.y >= 0 && recordsBox.y + recordsBox.height <= 860, '窄屏滚动后应能看到完整生成记录按钮')
  await recordsButton.click()
  const narrowRecords = page.getByRole('dialog', { name: '方案效果图' })
  await narrowRecords.waitFor()
  await narrowRecords.getByRole('button', { name: '关闭效果预览' }).click()
  await narrowRecords.waitFor({ state: 'hidden' })
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-narrow.png' })

  assert.deepEqual(pageErrors, [])
  console.log('Product scheme mock UI passed: bundle, Plan A/B create, choice confirm/cancel lock, clear, confirmation after reload, formal render, narrow layout')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
