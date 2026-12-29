import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm } from './helpers/review-confirm-mock.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const externalBaseUrl = process.env.BASE_URL
const baseUrl = externalBaseUrl || `http://localhost:${port}`
const app = externalBaseUrl ? null : spawn(process.execPath, ['.output/server/index.mjs'], {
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
const smallProduct = { ...product, id: 'SKU_SMALL', variantId: 'SKU_SMALL', variant: '1200×600', widthMm: 1200, depthMm: 600 }
const localDesk = { id: 'OFFICE-LOCAL-LV2', variantId: 'OFFICE-LOCAL-LV2', rspuId: 'OFFICE-LOCAL-LP2', name: '本地职员台', variant: '1500×800', widthMm: 1500, depthMm: 800 }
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
let slot = 'A', confirmation = null, submitted = null, conceptSubmitted = null
const inactiveSlots = new Map()
let canvasSaves = 0
let legacyPlanBServed = false
let proposalExportRequests = 0
let proposalPreviewRequests = 0
let confirmedSlot = null
const schemeSlotOrder = ['A', 'B', 'C']
const createdSchemeSlots = () => schemeSlotOrder.filter(item => item === slot || inactiveSlots.has(item))
const schemeState = () => ({ activeSlot: slot, alternativeSaved: createdSchemeSlots().length > 1, confirmedSlot, slots: createdSchemeSlots() })
let bundleApiMissing = true
const seededBundleId = 'BUNDLE-1'
const bundles = new Map()
let deleteFailures = 0
let slowListGets = 0
let favoriteVariantDelay = 0
let favoriteMatchPreviewDelay = 0
let failNextMatchPreview = false
const bundleEvents = []
const applyRequests = []
const previewRequests = []
const selectionRequests = []
const localPreviewRequests = []
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
function seedBundle(bundleId, name) {
  const row = { bundleId, name, revision: 1, items: [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 1, name: product.name, variant: product.variant }] }
  bundles.set(bundleId, row)
  return row
}
let browser
productScheme: try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app?.exitCode !== null) throw new Error(externalBaseUrl ? 'BASE_URL 服务不可用' : '请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1536, height: 1000 }, acceptDownloads: true })
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'TEST-USER', username: 'test', displayName: 'Alice', role: 'DEALER' },
  } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', async route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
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
      return ok({
        rspuId: 'RSPU', rspuCode: 'OF-TEST-001', externalCode: null, productName: product.name,
        colorPrimaryName: '胡桃木', description: '实木办公桌，原型演示数据。', retailPrice: 1250,
        primaryImageUrl: null, status: 'active', images: [],
        variants: [
          { variantId: 'SKU', displayName: product.variant, status: 'active', sizeText: '1400×700', retailPrice: 1250 },
          { variantId: 'SKU_SMALL', displayName: smallProduct.variant, status: 'active', sizeText: '1200×600', retailPrice: 990 },
        ],
      })
    }
    if (path === '/api/v1/office/local-products/LP1') return ok({
      product: { id: 'LP1', name: '本地洽谈椅', factoryModel: 'LC-01', categoryCode: 'CHAIR' },
      variants: [{ id: 'LV1', name: '标准款', widthMm: 500, depthMm: 500, heightMm: 800, referencePrice: 460 }],
      images: [], canWrite: false,
    })
    if (path === '/api/v1/office/local-products/LP2') return ok({
      product: { id: 'LP2', name: '本地职员台', factoryModel: 'LC-02', categoryCode: 'DESK' },
      variants: [
        { id: 'LV2', name: '1500×800', widthMm: 1500, depthMm: 800, heightMm: 750, referencePrice: 900 },
        { id: 'LV2B', name: '1400×700', widthMm: 1400, depthMm: 700, heightMm: 750, referencePrice: 860 },
      ],
      images: [], canWrite: false,
    })
    if (path.endsWith('/products/RSPU2')) return ok({ variants: [{ variantId: 'SKU2', displayName: '浅胡桃', status: 'active' }] })
    if (path === '/api/v1/office/favorites/folders') return ok([
      { folderId: 'DEFAULT', name: '默认收藏夹', itemCount: 1, defaultFolder: true, selected: true },
      { folderId: 'EMPTY-FOLDER', name: '空收藏夹', itemCount: 0, defaultFolder: false, selected: false },
    ])
    if (path === '/api/v1/office/favorites/product-ids') return ok(['RSPU'])
    if (path === '/api/v1/office/favorites/items') {
      const folderId = new URL(request.url()).searchParams.get('folderId')
      if (folderId === 'EMPTY-FOLDER') return ok([])
      if (folderId === 'DEFAULT') return ok([...catalog, { rspuId: 'OFFICE-LOCAL-LP1', productName: '本地洽谈椅', retailPrice: 460, status: 'active', primaryImageUrl: null }, { rspuId: 'OFFICE-LOCAL-LP2', productName: '本地职员台', retailPrice: 900, status: 'active', primaryImageUrl: null }])
      return ok(catalog)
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
        assert.equal(draft.schemeToken ?? null, canvas.schemeToken ?? null)
        canvas = draft
      }
      return ok(canvas)
    }
    if (path.endsWith('/canvas/cart-transaction')) {
      const { canvas: draft, cart: rows } = request.postDataJSON()
      assert.equal(draft.expectedCanvasRevision, canvas.revision)
      assert.equal(draft.schemeToken ?? null, canvas.schemeToken ?? null)
      canvas = { ...draft, projectId: floorId, schemeToken: 'transaction-' + draft.revision }
      cart = rows.map(row => ({ ...row, projectId: floorId }))
      return ok({ canvas, cart })
    }
    if (path.endsWith('/cart')) return ok(cart)
    if (path.endsWith('/room-scheme')) return ok(schemeState())
    if (path.endsWith('/room-scheme/slots')) {
      const summarize = item => ({ id: item.id, label: item.label ?? null, productName: item.productSelection?.product?.name ?? null, w: item.w, h: item.h })
      const inRoom = item => item.kind === 'furniture' && item.zoneId === zone.id
      const active = canvas.objects.filter(inRoom).map(summarize)
      const bySlot = Object.fromEntries(createdSchemeSlots().map(item => [
        item,
        (item === slot ? canvas.objects : inactiveSlots.get(item)?.objects || []).filter(inRoom).map(summarize),
      ]))
      const inactive = createdSchemeSlots().filter(item => item !== slot).map(item => bySlot[item]).find(Boolean) || []
      return ok({ activeSlot: slot, active, inactive, bySlot })
    }
    if (path.endsWith('/room-scheme/preview-targets')) {
      const body = request.postDataJSON()
      if (favoriteMatchPreviewDelay) await delay(favoriteMatchPreviewDelay)
      if (failNextMatchPreview) {
        return route.fulfill({ status: 500, json: { code: 500, message: '测试预览失败' } })
      }
      const isLocal = String(body.rspuId || '').startsWith('OFFICE-LOCAL-')
      const variant = isLocal ? localDesk : body.variantId === 'SKU_SMALL' ? smallProduct : product
      if (isLocal) localPreviewRequests.push({ rspuId: body.rspuId, variantId: body.variantId })
      const requested = body.targetIds?.length ? new Set(body.targetIds) : null
      const targets = canvas.objects.filter(item => item.kind === 'furniture' && item.zoneId === zone.id && (!requested || requested.has(item.id))).map(item => {
        const minWidthMm = Math.max(0, item.w - 500), minDepthMm = Math.max(0, item.h - 500)
        const categoryMatches = !String(item.furnitureTemplateId || '').includes('chair')
        const normal = variant.widthMm >= minWidthMm && variant.widthMm <= item.w && variant.depthMm >= minDepthMm && variant.depthMm <= item.h
        const rotated = variant.depthMm >= minWidthMm && variant.depthMm <= item.w && variant.widthMm >= minDepthMm && variant.widthMm <= item.h
        const compatible = categoryMatches && (normal || rotated)
        return {
          moduleId: item.id, moduleLabel: item.label, widthMm: item.w, depthMm: item.h,
          targetCategory: categoryMatches ? '主管 / 高管桌' : '办公椅 / 转椅', waiting: !item.productId && !item.productSelection,
          compatible, reason: compatible ? '' : categoryMatches ? '商品规格超出推荐尺寸范围' : '商品品类与当前家具不匹配',
          minWidthMm, maxWidthMm: item.w, minDepthMm, maxDepthMm: item.h,
          groupKey: `${item.furnitureTemplateId || 'none'}-${item.w}-${item.h}-${item.heightMm ?? ''}`,
        }
      })
      return ok({
        zoneId: zone.id, revision: canvas.revision, rspuId: body.rspuId, variantId: body.variantId,
        productName: variant.name, variantName: variant.variant,
        productWidthMm: variant.widthMm, productDepthMm: variant.depthMm, targets,
      })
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
        assert.ok(createdSchemeSlots().length > 1, '没有其他方案时不能确认方案选择')
        confirmedSlot = slot
        return ok(schemeState())
      }
      if (action === 'cancel-choice') {
        confirmedSlot = null
        return ok(schemeState())
      }
      assert.equal(body.revision, canvas.revision)
      assert.equal(body.schemeToken ?? undefined, canvas.schemeToken)
      let objects = canvas.objects
      if (action === 'activate') {
        assert.equal(confirmedSlot, null, '已确认方案选择的空间不能切换')
        const created = createdSchemeSlots()
        if (!created.includes(body.targetSlot)) {
          const next = schemeSlotOrder.find(item => !created.includes(item))
          assert.equal(body.targetSlot, next, '新方案必须按 A→B→C 顺序创建')
        }
        const old = { objects, cart }
        const incoming = inactiveSlots.get(body.targetSlot) || old
        inactiveSlots.delete(body.targetSlot)
        inactiveSlots.set(slot, old)
        slot = body.targetSlot
        ;({ objects, cart } = incoming)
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
        assert.equal(slot, 'C')
        applyRequests.push(body.items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity })))
        objects = [zone, selected]
        cart = [cartLine]
      }
      canvas = { ...canvas, objects, revision: canvas.revision + 1, schemeToken: 'TOKEN-' + (canvas.revision + 1) }
      confirmation = null
      return ok({ canvas, cart, scheme: schemeState() })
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
    if (path === `/api/v1/office/projects/${floorId}/proposal/export-preview` && method === 'GET') {
      assert.equal(new URL(request.url()).searchParams.get('confirmationId'), confirmation?.confirmationId)
      proposalPreviewRequests++
      return ok({
        groups: [{ zoneName: '副总办公室', rows: [{ productId: 'SKU', name: '胡桃木办公桌', variant: '1600x800 加配版', qty: 1, price: 3230, subtotal: 3230 }], subtotal: 3230 }],
        total: 3230,
      })
    }
    if (path === `/api/v1/office/projects/${floorId}/proposal/export` && method === 'POST') {
      assert.equal(new URL(request.url()).searchParams.get('confirmationId'), confirmation?.confirmationId)
      proposalExportRequests++
      return route.fulfill({ status: 200, contentType: 'text/csv;charset=utf-8', body: '\uFEFF空间区域,商品名称,数量\r\n副总办公室,胡桃木办公桌,1' })
    }
    if (path.endsWith('/proposal-confirmation')) {
      if (method === 'POST') {
        assert.deepEqual(request.postDataJSON(), { canvasRevision: canvas.revision, schemeToken: canvas.schemeToken })
        confirmation = { confirmationId: 'PROP-TEST', canvasRevision: canvas.revision, confirmedAt: '2026-11-24T12:00:00', current: true }
      }
      return ok(confirmation)
    }
    if (path.endsWith('/render-previews/models')) return ok({ models: ['qwen-image-3.0'] })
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
  const groupsOnly = process.env.SCHEME_GROUPS_ONLY === '1'
  let spaceAccent
  if (!groupsOnly) {
    await page.goto(baseUrl + '/canvas?floorId=' + floorId)
    const spaceActive = page.getByRole('button', { name: '选择', exact: true })
    await spaceActive.waitFor()
    spaceAccent = await backgroundOf(spaceActive)
    const reviewZoom = page.getByTestId('canvas-zoom-control')
    await reviewZoom.getByRole('button', { name: '适屏', exact: true }).click()
    const reviewZoomOut = reviewZoom.getByRole('button', { name: '缩小画布' })
    for (let index = 0; index < 30; index++) await reviewZoomOut.click()
    assert.equal((await reviewZoom.getByRole('status').textContent())?.trim(), '10%', '空间设计连续缩小不应低于适屏的 10%')
    await reviewZoom.getByRole('button', { name: '适屏', exact: true }).click()
    if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/space-design.png' })
  }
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
  const desk = page.locator('.board-element[data-id="DESK"]')
  const wheel = page.getByTestId('furniture-radial-menu')
  const openWheel = async () => {
    await desk.hover()
    await page.mouse.down()
    await page.waitForTimeout(600)
    assert.equal(await wheel.count(), 0, '不足一秒不弹出菜单')
    await wheel.waitFor({ timeout: 1200 })
    await page.mouse.up()
    return wheel.boundingBox()
  }
  await desk.click()
  assert.equal(await wheel.count(), 0)
  await desk.hover()
  const deskBox = await desk.boundingBox()
  const deskCenter = { x: deskBox.x + deskBox.width / 2, y: deskBox.y + deskBox.height / 2 }
  await page.mouse.down()
  await page.mouse.move(deskCenter.x + 35, deskCenter.y, { steps: 6 })
  await page.waitForTimeout(1100)
  assert.equal(await wheel.count(), 0, '左拖家具超过一秒也不打开菜单')
  assert.ok((await desk.boundingBox()).x > deskBox.x + 20, '家具随鼠标拖动')
  await page.mouse.move(deskCenter.x, deskCenter.y)
  await page.mouse.up()
  const wheelBox = await openWheel()
  assert.deepEqual(await wheel.locator('.sector').evaluateAll(nodes => nodes.map(node => node.querySelectorAll('svg').length)), [1, 2, 1, 1, 2, 1])
  assert.equal(await wheel.getByRole('button').count(), 1, '只有中心拖动手柄可操作')
  for (const circle of [wheel, wheel.getByRole('button')]) {
    assert.equal(await circle.evaluate(node => getComputedStyle(node).borderRadius), '50%', '全局直角样式不得覆盖菜单圆形')
  }
  assert.equal(wheelBox.width, 212)
  assert.equal(wheelBox.height, 212)
  assert.ok(Math.abs(wheelBox.x - deskBox.x - deskBox.width - 14) < 2, '菜单应在家具右侧')
  assert.ok(Math.abs(wheelBox.y + wheelBox.height / 2 - deskCenter.y) < 2, '菜单与家具垂直居中')
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.getByTestId('office-design-canvas').screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/furniture-wheel.png' })
  for (const sector of [1, 3, 4]) {
    const box = await wheel.locator('.sector').nth(sector).locator('svg').first().boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  assert.deepEqual(await wheel.boundingBox(), wheelBox, '占位外圈点击不改变菜单')
  assert.deepEqual(await readLayout(), { revision: initialCanvas.revision, confirmed: true })
  await wheel.getByRole('button', { name: '拖动菜单' }).hover()
  await page.mouse.down()
  await page.mouse.move(wheelBox.x + wheelBox.width / 2 + 60, wheelBox.y + wheelBox.height / 2 + 45, { steps: 6 })
  await page.mouse.up()
  const movedWheel = await wheel.boundingBox()
  assert.ok(Math.abs(movedWheel.x - wheelBox.x - 60) < 2 && Math.abs(movedWheel.y - wheelBox.y - 45) < 2)
  assert.deepEqual(await desk.boundingBox(), deskBox, '拖动菜单不移动家具')
  await page.mouse.wheel(0, -120)
  await page.waitForFunction(width => document.querySelector('.board-element[data-id="DESK"]').getBoundingClientRect().width > width, deskBox.width)
  assert.deepEqual(await wheel.boundingBox(), movedWheel, '画布缩放不影响已拖动菜单的位置与大小')
  await page.keyboard.press('Escape')
  assert.equal(await wheel.count(), 0)
  await desk.click({ button: 'right' })
  await page.getByTestId('furniture-size-dialog').waitFor({ timeout: 3000 })
  assert.deepEqual(await readLayout(), { revision: initialCanvas.revision, confirmed: true })
  canvas = { ...canvas, objects: [zone, { ...selected, x: 4350, rotation: 45 }] }
  await page.goto(schemeUrl, { waitUntil: 'networkidle' })
  const edgeWheel = await openWheel()
  const rotatedDesk = await desk.boundingBox()
  const viewport = await page.getByTestId('office-design-canvas').boundingBox()
  assert.ok(Math.abs(rotatedDesk.x - edgeWheel.x - edgeWheel.width - 14) < 2, '旋转家具右侧空间不足时在左侧显示')
  assert.ok(edgeWheel.x >= viewport.x && edgeWheel.y >= viewport.y)
  await page.mouse.click(viewport.x + 10, viewport.y + 10)
  assert.equal(await wheel.count(), 0, '点击外部关闭菜单')
  await page.goto(schemeUrl.replace('&view=products', ''), { waitUntil: 'networkidle' })
  await desk.hover()
  await page.mouse.down()
  await page.waitForTimeout(1100)
  assert.equal(await wheel.count(), 0, '非选品页面不启用长按菜单')
  await page.mouse.up()
  console.log('Furniture radial menu: route, drag, hold, icons, zoom, rotation, edges and right click passed')

  // 产品替换：菜单替换自动确认当前楼层排版并进入手动布局②选品 + 款式推荐。
  canvas = { ...initialCanvas, objects: [zone, { ...selected, layoutConfirmed: false }] }
  await page.goto(schemeUrl, { waitUntil: 'networkidle' })
  await desk.waitFor()
  assert.deepEqual(await readLayout(), { revision: initialCanvas.revision, confirmed: false }, '替换前排版尚未确认')
  await desk.click()
  await openWheel()
  const replaceIconBox = await wheel.locator('.sector').first().locator('svg').boundingBox()
  await page.mouse.click(replaceIconBox.x + replaceIconBox.width / 2, replaceIconBox.y + replaceIconBox.height / 2)
  assert.equal(await wheel.count(), 0, '点击产品替换后关闭菜单')
  await page.getByTestId('module-product-recommendations').waitFor({ timeout: 5000 })
  await page.getByTestId('module-product-recommendations').getByText('胡桃木办公桌', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('scheme-step-select').getAttribute('aria-pressed'), 'true', '产品替换后进入手动布局②选品')
  assert.equal((await readLayout()).confirmed, true, '产品替换自动确认当前楼层排版')
  assert.equal(await page.getByRole('button', { name: '款式推荐', exact: true }).getAttribute('aria-pressed'), 'true', '产品替换后选中款式推荐来源')
  assert.equal(await page.getByRole('button', { name: '项目选品库', exact: true }).getAttribute('aria-pressed'), 'false')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.syncState === 'saved'
  })
  // 清除本次确认产生的本地草稿，避免后续用例以旧草稿修订号覆盖模拟画布。
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('rsdp-office-v01')) localStorage.removeItem(key)
    }
  })
  console.log('Furniture product replace: auto-confirm, select step and style recommendations passed')

  // 产品组合：多选组合、整组选中/移动/旋转、追加成员、刷新恢复与解除组合。
  const localStorageBeforeGroups = await page.evaluate(() => ({ ...localStorage }))
  const productGroupPrefix = 'rsdp-office-furniture-product-groups:'
  const productLockPrefix = 'rsdp-office-furniture-product-locks:'
  const readProductGroups = () => page.evaluate(prefix => {
    const result = []
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || '{}')
        const groups = parsed.zones?.ROOM
        if (Array.isArray(groups)) result.push(...groups)
      } catch {}
    }
    return result
  }, productGroupPrefix)
  const readProductLocks = () => page.evaluate(prefix => {
    const result = []
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || '{}')
        const locks = parsed.zones?.ROOM
        if (Array.isArray(locks)) result.push(...locks)
      } catch {}
    }
    return result
  }, productLockPrefix)
  const readFurniture = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.filter(object => object.kind === 'furniture').map(object => ({
      id: object.id, x: object.x, y: object.y, w: object.w, h: object.h, rotation: object.rotation,
      mirrorX: object.mirrorX, mirrorY: object.mirrorY,
    }))
  })
  const centerDistance = (items, firstId, secondId) => {
    const first = items.find(item => item.id === firstId)
    const second = items.find(item => item.id === secondId)
    return Math.hypot((first.x + first.w / 2) - (second.x + second.w / 2), (first.y + first.h / 2) - (second.y + second.h / 2))
  }
  const openWheelAt = async locator => {
    const box = await locator.boundingBox()
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await wheel.waitFor({ timeout: 1500 })
    await page.mouse.up()
    return box
  }
  const combineSector = () => wheel.locator('.sector').nth(5).locator('.placeholder-icon')
  const waitCombineLabel = label => page.waitForFunction(expected => {
    const icon = document.querySelector('[data-testid="furniture-radial-menu"] .sector:nth-child(6) .placeholder-icon')
    return icon?.getAttribute('aria-label') === expected
  }, label, { timeout: 2000 })
  const clickCombine = async label => {
    await waitCombineLabel(label)
    await combineSector().locator('svg').click()
  }
  const lockSector = () => wheel.locator('.sector').nth(2).locator('.placeholder-icon')
  const waitLockLabel = label => page.waitForFunction(expected => {
    const icon = document.querySelector('[data-testid="furniture-radial-menu"] .sector:nth-child(3) .placeholder-icon')
    return icon?.getAttribute('aria-label') === expected
  }, label, { timeout: 2000 })
  const clickLock = async label => {
    await waitLockLabel(label)
    await lockSector().locator('svg').click()
  }
  await page.evaluate(([groupPrefix, lockPrefix]) => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(groupPrefix) || key.startsWith(lockPrefix)) localStorage.removeItem(key)
    }
  }, [productGroupPrefix, productLockPrefix])
  const groupFurniture = [
    { ...furniture, id: 'DESK-A', x: 500, y: 1400, label: '桌A', layoutConfirmed: true },
    { ...furniture, id: 'DESK-B', x: 2300, y: 1400, label: '桌B', layoutConfirmed: true },
    { ...furniture, id: 'DESK-C', x: 4100, y: 500, label: '桌C', layoutConfirmed: true },
  ]
  canvas = { ...initialCanvas, objects: [zone, ...groupFurniture] }
  await page.goto(schemeUrl, { waitUntil: 'networkidle' })
  const deskA = page.locator('.board-element[data-id="DESK-A"]')
  const deskB = page.locator('.board-element[data-id="DESK-B"]')
  const deskC = page.locator('.board-element[data-id="DESK-C"]')
  await deskA.waitFor()
  await deskA.click()
  await openWheelAt(deskA)
  await clickCombine('产品组合')
  assert.deepEqual(await readProductGroups(), [], '单个产品点击组合不生效')
  await page.keyboard.press('Escape')
  assert.equal(await wheel.count(), 0)

  await deskB.click({ modifiers: ['Shift'] })
  await page.getByText('已选 2 件模块', { exact: true }).waitFor()
  await openWheelAt(deskA)
  await clickCombine('产品组合')
  await waitCombineLabel('解除组合')
  assert.deepEqual(await readProductGroups(), [['DESK-A', 'DESK-B']], '组合应写入 localStorage')
  await page.keyboard.press('Escape')

  // 右键与框选组合内任一成员都应扩展到完整组合。
  await deskA.click({ button: 'right' })
  await page.getByTestId('furniture-size-dialog').waitFor({ timeout: 3000 })
  assert.equal(await page.getByText('已选 2 件模块', { exact: true }).count(), 1, '右键组合成员应选中整组')
  await page.getByTestId('furniture-size-dialog').getByRole('button', { name: '关闭' }).click()
  const blankForMarquee = await page.getByTestId('office-design-canvas').boundingBox()
  await page.mouse.click(blankForMarquee.x + 10, blankForMarquee.y + 10)
  const marqueeBox = await deskA.boundingBox()
  await page.mouse.move(marqueeBox.x - 6, marqueeBox.y - 6)
  await page.mouse.down()
  await page.mouse.move(marqueeBox.x + marqueeBox.width + 6, marqueeBox.y + marqueeBox.height + 6, { steps: 6 })
  await page.mouse.up()
  await page.getByText('已选 2 件模块', { exact: true }).waitFor()

  await deskC.click()
  await deskA.click()
  await page.getByText('已选 2 件模块', { exact: true }).waitFor()
  const beforeRotate = await readFurniture()
  const rotateInput = page.getByTestId('rotate-angle-form').locator('input')
  await rotateInput.fill('30')
  await rotateInput.press('Enter')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return ['DESK-A', 'DESK-B'].every(id => store.objects.find(object => object.id === id)?.rotation === 30)
  })
  const rotated = await readFurniture()
  assert.equal(rotated.find(item => item.id === 'DESK-C')?.rotation, 0, '旋转组合不应影响组外家具')
  assert.ok(Math.abs(centerDistance(rotated, 'DESK-A', 'DESK-B') - centerDistance(beforeRotate, 'DESK-A', 'DESK-B')) < 0.5,
    '组合旋转保持组内相对位置')

  // 右键尺寸弹窗只传单件 ID，也应联动整个产品组合旋转/镜像，且不影响组外家具。
  await deskA.click({ button: 'right' })
  const sizeDialog = page.getByTestId('furniture-size-dialog')
  await sizeDialog.waitFor({ timeout: 3000 })
  await page.getByTestId('size-dialog-rotate-90').click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return ['DESK-A', 'DESK-B'].every(id => store.objects.find(object => object.id === id)?.rotation === 120)
      && store.objects.find(object => object.id === 'DESK-C')?.rotation === 0
  })
  const dialogAngle = page.getByTestId('size-dialog-rotate-angle')
  await dialogAngle.fill('-90')
  await dialogAngle.press('Enter')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return ['DESK-A', 'DESK-B'].every(id => store.objects.find(object => object.id === id)?.rotation === 30)
  })
  await page.getByTestId('size-dialog-mirror').click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return ['DESK-A', 'DESK-B'].every(id => {
      const item = store.objects.find(object => object.id === id)
      return item?.rotation === 330 && item?.mirrorX === true
    })
  })
  const dialogMirrored = await readFurniture()
  assert.equal(dialogMirrored.find(item => item.id === 'DESK-C')?.mirrorX, undefined, '镜像组合不应影响组外家具')
  assert.ok(Math.abs(centerDistance(dialogMirrored, 'DESK-A', 'DESK-B') - centerDistance(beforeRotate, 'DESK-A', 'DESK-B')) < 0.5,
    '组合镜像保持组内相对位置')
  await page.getByTestId('size-dialog-mirror').click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return ['DESK-A', 'DESK-B'].every(id => {
      const item = store.objects.find(object => object.id === id)
      return item?.rotation === 30 && item?.mirrorX === false
    })
  })
  await sizeDialog.getByRole('button', { name: '关闭' }).click()

  await deskA.click()
  await page.getByText('已选 2 件模块', { exact: true }).waitFor()
  const beforeDragA = await deskA.boundingBox()
  const beforeDragB = await deskB.boundingBox()
  const beforeDragC = await deskC.boundingBox()
  const dragStart = { x: beforeDragA.x + beforeDragA.width / 2, y: beforeDragA.y + beforeDragA.height / 2 }
  await page.mouse.move(dragStart.x, dragStart.y)
  await page.mouse.down()
  await page.mouse.move(dragStart.x, dragStart.y + 45, { steps: 6 })
  await page.mouse.up()
  const afterDragA = await deskA.boundingBox()
  const afterDragB = await deskB.boundingBox()
  const afterDragC = await deskC.boundingBox()
  assert.ok(afterDragA.y > beforeDragA.y + 25, '拖动组合应移动被拖家具')
  assert.ok(Math.abs(afterDragB.x - beforeDragB.x - (afterDragA.x - beforeDragA.x)) < 2, '拖动组合应同时移动组内其他家具')
  assert.ok(Math.abs(afterDragB.y - beforeDragB.y - (afterDragA.y - beforeDragA.y)) < 2)
  assert.ok(Math.abs(afterDragC.x - beforeDragC.x) < 1 && Math.abs(afterDragC.y - beforeDragC.y) < 1, '拖动组合不应移动组外家具')

  await deskC.click({ modifiers: ['Shift'] })
  await page.getByText('已选 3 件模块', { exact: true }).waitFor()
  await openWheelAt(deskA)
  await clickCombine('产品组合')
  await waitCombineLabel('解除组合')
  assert.deepEqual(await readProductGroups(), [['DESK-A', 'DESK-B', 'DESK-C']], '多选追加成员后应合并为一个组合')
  await page.keyboard.press('Escape')

  await page.goto(schemeUrl, { waitUntil: 'networkidle' })
  await deskA.waitFor()
  await deskA.click()
  await page.getByText('已选 3 件模块', { exact: true }).waitFor()
  await openWheelAt(deskA)
  await waitCombineLabel('解除组合')
  await clickCombine('解除组合')
  await waitCombineLabel('产品组合')
  assert.deepEqual(await readProductGroups(), [], '解除组合应移除 localStorage 组合记录')
  await page.keyboard.press('Escape')
  const ungroupedBefore = await readFurniture()
  const ungroupedBox = await deskA.boundingBox()
  await page.mouse.move(ungroupedBox.x + ungroupedBox.width / 2, ungroupedBox.y + ungroupedBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(ungroupedBox.x + ungroupedBox.width / 2, ungroupedBox.y + ungroupedBox.height / 2 - 45, { steps: 6 })
  await page.mouse.up()
  const ungroupedAfter = await readFurniture()
  assert.ok(ungroupedAfter.find(item => item.id === 'DESK-A').y < ungroupedBefore.find(item => item.id === 'DESK-A').y, '解除组合后拖动应只移动当前家具')
  assert.equal(ungroupedAfter.find(item => item.id === 'DESK-B').y, ungroupedBefore.find(item => item.id === 'DESK-B').y, '解除组合后不应再联动其他原组合成员')
  const blankCanvas = await page.getByTestId('office-design-canvas').boundingBox()
  await page.mouse.click(blankCanvas.x + 10, blankCanvas.y + 10)
  await deskA.click()
  assert.equal(await page.getByText('已选 3 件模块', { exact: true }).count(), 0, '解除组合后点击单个家具不再选中整组')

  // 产品上锁：单件、多选与组合锁定后不能拖动，刷新后保持，解锁后恢复移动。
  await openWheelAt(deskA)
  await clickLock('产品上锁')
  await waitLockLabel('解锁')
  assert.deepEqual(await readProductLocks(), ['DESK-A'], '单件上锁应写入 localStorage')
  await page.keyboard.press('Escape')
  const lockedSingleBefore = (await readFurniture()).find(item => item.id === 'DESK-A')
  const lockedSingleBox = await deskA.boundingBox()
  await page.mouse.move(lockedSingleBox.x + lockedSingleBox.width / 2, lockedSingleBox.y + lockedSingleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(lockedSingleBox.x + lockedSingleBox.width / 2, lockedSingleBox.y + lockedSingleBox.height / 2 + 45, { steps: 6 })
  await page.mouse.up()
  const lockedSingleAfter = (await readFurniture()).find(item => item.id === 'DESK-A')
  assert.equal(lockedSingleAfter.x, lockedSingleBefore.x, '上锁产品不能移动 X 位置')
  assert.equal(lockedSingleAfter.y, lockedSingleBefore.y, '上锁产品不能移动 Y 位置')
  await page.getByText('已上锁，请先解锁后再移动家具').first().waitFor({ timeout: 2000 })
  await openWheelAt(deskA)
  await clickLock('解锁')
  await waitLockLabel('产品上锁')
  assert.deepEqual(await readProductLocks(), [], '解锁应移除 localStorage 锁定记录')
  await page.keyboard.press('Escape')
  const unlockedSingleBox = await deskA.boundingBox()
  await page.mouse.move(unlockedSingleBox.x + unlockedSingleBox.width / 2, unlockedSingleBox.y + unlockedSingleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(unlockedSingleBox.x + unlockedSingleBox.width / 2, unlockedSingleBox.y + unlockedSingleBox.height / 2 + 45, { steps: 6 })
  await page.mouse.up()
  assert.ok((await deskA.boundingBox()).y > unlockedSingleBox.y + 25, '解锁后产品应恢复可拖动')

  await deskB.click({ modifiers: ['Shift'] })
  await page.getByText('已选 2 件模块', { exact: true }).waitFor()
  await openWheelAt(deskA)
  await clickLock('产品上锁')
  await waitLockLabel('解锁')
  assert.deepEqual(await readProductLocks(), ['DESK-A', 'DESK-B'], '多选上锁应锁定全部选中产品')
  await page.keyboard.press('Escape')
  const multiBefore = await readFurniture()
  const lockedBBox = await deskB.boundingBox()
  await page.mouse.move(lockedBBox.x + lockedBBox.width / 2, lockedBBox.y + lockedBBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(lockedBBox.x + lockedBBox.width / 2, lockedBBox.y + lockedBBox.height / 2 + 45, { steps: 6 })
  await page.mouse.up()
  const multiAfter = await readFurniture()
  for (const id of ['DESK-A', 'DESK-B']) {
    assert.equal(multiAfter.find(item => item.id === id).y, multiBefore.find(item => item.id === id).y, `多选锁定后 ${id} 不能移动`)
  }
  await openWheelAt(deskA)
  await clickLock('解锁')
  await waitLockLabel('产品上锁')
  assert.deepEqual(await readProductLocks(), [], '多选解锁应清空锁定记录')
  await clickCombine('产品组合')
  await waitCombineLabel('解除组合')
  assert.deepEqual(await readProductGroups(), [['DESK-A', 'DESK-B']], '重新组合后应保存组合关系')
  await clickLock('产品上锁')
  await waitLockLabel('解锁')
  assert.deepEqual(await readProductLocks(), ['DESK-A', 'DESK-B'], '组合上锁应锁定整组产品')
  await page.keyboard.press('Escape')

  await page.goto(schemeUrl, { waitUntil: 'networkidle' })
  await deskA.waitFor()
  await deskA.click()
  await page.getByText('已选 2 件模块', { exact: true }).waitFor()
  await openWheelAt(deskA)
  await waitLockLabel('解锁')
  assert.deepEqual(await readProductLocks(), ['DESK-A', 'DESK-B'], '刷新后应恢复组合锁定状态')
  await page.keyboard.press('Escape')
  const groupLockBefore = await readFurniture()
  const lockedGroupBox = await deskA.boundingBox()
  await page.mouse.move(lockedGroupBox.x + lockedGroupBox.width / 2, lockedGroupBox.y + lockedGroupBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(lockedGroupBox.x + lockedGroupBox.width / 2, lockedGroupBox.y + lockedGroupBox.height / 2 + 45, { steps: 6 })
  await page.mouse.up()
  const groupLockAfter = await readFurniture()
  for (const id of ['DESK-A', 'DESK-B']) {
    assert.equal(groupLockAfter.find(item => item.id === id).y, groupLockBefore.find(item => item.id === id).y, `组合锁定后 ${id} 不能移动`)
  }
  await openWheelAt(deskA)
  await clickLock('解锁')
  await waitLockLabel('产品上锁')
  assert.deepEqual(await readProductLocks(), [], '组合解锁应清空整组锁定')
  await page.keyboard.press('Escape')
  const unlockedGroupBefore = await readFurniture()
  const unlockedGroupBox = await deskA.boundingBox()
  await page.mouse.move(unlockedGroupBox.x + unlockedGroupBox.width / 2, unlockedGroupBox.y + unlockedGroupBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(unlockedGroupBox.x + unlockedGroupBox.width / 2, unlockedGroupBox.y + unlockedGroupBox.height / 2 + 45, { steps: 6 })
  await page.mouse.up()
  const unlockedGroupAfter = await readFurniture()
  assert.ok(unlockedGroupAfter.find(item => item.id === 'DESK-A').y > unlockedGroupBefore.find(item => item.id === 'DESK-A').y, '组合解锁后应恢复可拖动')
  assert.ok(unlockedGroupAfter.find(item => item.id === 'DESK-B').y > unlockedGroupBefore.find(item => item.id === 'DESK-B').y, '组合解锁后应整组恢复可拖动')
  // 白模键盘和拖动均只提交命中的家具 ID，store 负责补齐完整组合。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const result = store.moveFurnitureGroup(['DESK-A'], 'ROOM', 0, -20)
    if (result && !result.startsWith('已移动')) throw new Error(result)
  })
  const afterSingleMove = await readFurniture()
  for (const id of ['DESK-A', 'DESK-B']) {
    assert.equal(afterSingleMove.find(item => item.id === id).y, unlockedGroupAfter.find(item => item.id === id).y - 20)
  }

  // 失效家具的锁定记录只在读取时忽略；删除后再锁定其他家具不得覆盖原记录，撤销恢复后锁定仍生效。
  await openWheelAt(deskA)
  await clickLock('产品上锁')
  await waitLockLabel('解锁')
  await page.keyboard.press('Escape')
  assert.deepEqual(await readProductLocks(), ['DESK-A', 'DESK-B'])
  assert.equal(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.deleteFurnitureGroup(['DESK-B'], 'ROOM')
  }), true, '删除组合成员 B')
  await deskC.click()
  await openWheelAt(deskC)
  await clickLock('产品上锁')
  await waitLockLabel('解锁')
  await page.keyboard.press('Escape')
  assert.deepEqual(await readProductLocks(), ['DESK-A', 'DESK-B', 'DESK-C'], '锁定其他家具时保留失效家具锁定记录')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.undo()
  })
  assert.ok((await readFurniture()).some(item => item.id === 'DESK-B'), '撤销恢复被删除的家具')
  await deskB.click()
  await openWheelAt(deskB)
  await waitLockLabel('解锁')
  assert.deepEqual(await readProductLocks(), ['DESK-A', 'DESK-B', 'DESK-C'], '恢复家具后仍保持原锁定')
  await page.keyboard.press('Escape')
  const lockTab = await page.context().newPage()
  try {
    await lockTab.route('**/__furniture-lock-test', route => route.fulfill({ contentType: 'text/html', body: '<title>家具锁测试页</title>' }))
    await lockTab.goto(baseUrl + '/__furniture-lock-test')
    await lockTab.evaluate(prefix => {
      const key = Object.keys(localStorage).find(key => key.startsWith(prefix))
      const stored = JSON.parse(localStorage.getItem(key))
      stored.zones.ROOM.push('OTHER-TAB-LOCK')
      localStorage.setItem(key, JSON.stringify(stored))
    }, productLockPrefix)
    await openWheelAt(deskB)
    await clickLock('解锁')
    assert.ok((await readProductLocks()).includes('OTHER-TAB-LOCK'), '本标签页解锁不会覆盖另一个标签页新增的锁')
    await page.keyboard.press('Escape')
  } finally {
    await lockTab.close()
  }

  const groupsInA = await readProductGroups()
  await page.evaluate(prefix => {
    const key = Object.keys(localStorage).find(key => key.startsWith(prefix))
    const stored = JSON.parse(localStorage.getItem(key))
    stored.zones['ROOM::plan-B'] = structuredClone(stored.zones.ROOM)
    localStorage.setItem(key, JSON.stringify(stored))
    window.dispatchEvent(new StorageEvent('storage', { key }))
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.roomSchemeSlots.ROOM = 'B'
  }, productGroupPrefix)
  await deskA.click()
  await openWheelAt(deskA)
  await clickCombine('解除组合')
  assert.deepEqual(await readProductGroups(), groupsInA, '解除 Plan B 的组合保留 Plan A 的同 ID 家具组合')
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.roomSchemeSlots.ROOM = 'A'
  })
  console.log('Furniture product locks: single/multi/group lock, drag blocking, reload persistence, stale record retention and unlock passed')
  await page.waitForTimeout(1100)
  await page.evaluate(snapshot => {
    localStorage.clear()
    for (const [key, value] of Object.entries(snapshot)) localStorage.setItem(key, value)
  }, localStorageBeforeGroups)
  console.log('Furniture product groups: combine, group move/rotate, add member, reload persistence and ungroup passed')
  if (groupsOnly) {
    assert.deepEqual(pageErrors, [])
    break productScheme
  }
  canvas = initialCanvas

  let releaseCatalog
  const catalogGate = new Promise(resolve => { releaseCatalog = resolve })
  await context.route('**/api/v1/office/products?floorId=*', async route => {
    await catalogGate
    return route.fulfill({ json: { code: 200, data: [] } })
  }, { times: 1 })
  try {
    const catalogRequested = page.waitForRequest('**/api/v1/office/products?floorId=*')
    await page.goto(schemeUrl)
    await catalogRequested
    await page.getByTestId('product-scheme').waitFor({ timeout: 5000 })
    await page.getByTestId('office-design-canvas').waitFor({ timeout: 5000 })
  } finally {
    releaseCatalog()
  }
  const schemeBack = page.getByTestId('exit-room')
  await schemeBack.waitFor()
  assert.equal(await page.getByTestId('design-workflow-sidebar').getByRole('button', { name: '返回空间总览', exact: true }).count(), 0,
    '产品选型面板打开时不得保留侧栏旧返回入口')
  await schemeBack.click()
  await page.getByTestId('product-scheme').waitFor({ state: 'detached' })
  await page.goto(schemeUrl)
  await page.getByTestId('product-scheme').waitFor()
  await page.getByTestId('office-design-canvas').waitFor()
  const schemeZoom = page.getByTestId('canvas-zoom-control')
  await schemeZoom.getByRole('button', { name: '适屏', exact: true }).click()
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '100%', '产品方案适屏后应以 100% 为基准')
  await schemeZoom.getByRole('button', { name: '放大画布', exact: true }).click()
  assert.ok(parseInt(await schemeZoom.getByRole('status').textContent()) > 100, '放大按钮应提高适屏相对倍率')
  await schemeZoom.getByRole('button', { name: '适屏', exact: true }).click()
  const schemeCanvasForMax = page.getByTestId('office-design-canvas')
  for (let index = 0; index < 60; index++) await schemeCanvasForMax.dispatchEvent('wheel', { deltaY: -120 })
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '500%', '产品方案滚轮放大不超过缩放上限 500%（PR #41 评审）')
  await schemeZoom.getByRole('button', { name: '适屏', exact: true }).click()
  const schemeCanvas = page.getByTestId('office-design-canvas')
  for (let index = 0; index < 60; index++) await schemeCanvas.dispatchEvent('wheel', { deltaY: 120 })
  assert.equal((await schemeZoom.getByRole('status').textContent())?.trim(), '10%', '产品方案滚轮缩小不应低于适屏的 10%')
  const schemeAccent = await backgroundOf(page.getByRole('button', { name: '选择', exact: true }))
  assert.equal(schemeAccent, spaceAccent, '两个设计页的选中工具应使用同一颜色')
  const schemeOutput = page.locator('.scheme-output')
  await schemeOutput.getByRole('button', { name: '生成记录', exact: true }).waitFor()
  assert.equal(await schemeOutput.getByRole('button', { name: /^(3D 白模|AI 效果图)$/ }).count(), 0)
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
  await page.getByRole('link', { name: '产品画布', exact: true }).click()
  await page.getByTestId('white-model-confirm-view').click()
  const conceptDialog = page.getByRole('region', { name: '单空间效果预览' })
  await conceptDialog.waitFor()
  await conceptDialog.getByLabel('生成模型').selectOption('qwen-image-3.0')
  const conceptGenerate = conceptDialog.getByRole('button', { name: '生成效果预览', exact: true })
  assert.equal(await conceptGenerate.isDisabled(), false, '方案确认前概念预览应可生成')
  await conceptGenerate.click()
  await conceptDialog.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.ok(conceptSubmitted, '方案确认前应提交概念预览请求')
  assert.equal(conceptSubmitted.confirmationId, undefined, '概念预览请求不能携带确认 ID')
  await conceptDialog.getByRole('button', { name: '返回调整视角' }).click()
  await page.getByRole('button', { name: '关闭 3D 预览' }).click()
  await schemeOutput.waitFor()
  const currentNav = page.getByTestId('tab-product-selection')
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
  const idAfterRealDelete = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = JSON.parse(JSON.stringify(store.zones[0]))
    store.addObject({ ...zone, id: 'TMP-ZONE', name: '临时空间' })
    if (!await store.deleteZone('TMP-ZONE')) throw new Error(store.syncError)
    store.enterDesign('ROOM')
    return store.zones.find(item => item.id === 'ROOM')?.spaceTemplateId
  })
  assert.notEqual(idAfterRealDelete, 'LSTPL-EXISTING', '真实删除空间后必须重新生成模板 ID，不能复用旧 ID')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.syncState === 'saved'
  })
  const templateAfterRefreshGeometryEdit = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    // 模拟刷新后模板尚未恢复：模板为空时直接修改空间轮廓
    store.spaceTemplate = null
    const problem = await store.updateZonePolygon('ROOM', [[0, 0], [6000, 0], [6000, 3000], [0, 3000]])
    if (problem) throw new Error(problem)
    await store.confirmSpaceReview('ROOM')
    if (!store.enterDesign('ROOM')) throw new Error(store.zoneEntryBlocker('ROOM'))
    return store.zones.find(item => item.id === 'ROOM')?.spaceTemplateId
  })
  assert.notEqual(templateAfterRefreshGeometryEdit, idAfterRealDelete, '刷新后模板尚未恢复时进行的几何编辑也必须轮换 spaceTemplateId')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.syncState === 'saved'
  })
  await page.evaluate(url => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push(url), schemeUrl.slice(baseUrl.length))
  await schemeOutput.waitFor()
  assert.equal(await page.getByTestId('tab-style-recommendation').count(), 0, '产品方案不再显示顶级款式推荐页签')
  assert.equal((await page.getByTestId('tab-product-selection').innerText()).trim(), '手动布局', '产品选型页签改名为手动布局')
  await page.getByTestId('tab-product-selection').click()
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
  assert.equal(await activeBundleCard.getByRole('button', { name: '重命名组合', exact: true }).count(), 0, '组合名称不可重命名')
  assert.equal(await activeBundleCard.getByRole('button', { name: '删除', exact: true }).count(), 0, '组合不可在此删除')
  assert.equal(await activeBundleCard.getByRole('spinbutton', { name: /数量$/ }).count(), 0, '不再提供数量编辑')
  assert.equal(await activeBundleCard.getByRole('button', { name: /^移除/ }).count(), 0, '不再提供单项移除')
  assert.equal(await activeBundleCard.getByText('组合修改会自动保存', { exact: false }).count(), 0, '自动保存提示移除')
  assert.match(await activeBundleCard.innerText(), /胡桃木办公桌[\s\S]*数量 1/, '商品行以静态文字显示数量')
  await activeBundleCard.getByRole('button', { name: '收起组合', exact: true }).click()
  await bundlePanel.locator('form.bundle-editor').waitFor({ state: 'hidden' })
  await bundlePanel.getByTestId('bundle-card').getByRole('button', { name: '展开组合', exact: true }).click()
  await bundlePanel.locator('form.bundle-editor').waitFor({ state: 'visible' })
  assert.equal(await bundlePanel.getByTestId('bundle-add-slot').count(), 0, '不再提供添加商品入口')
  assert.equal(await bundlePanel.getByRole('button', { name: '＋ 创建新的组合', exact: true }).count(), 0, '组合卡不再重复新建入口')
  await bundlePanel.locator('.bundle-item-image').waitFor()
  assert.equal(await bundlePanel.locator('.bundle-item-image').count(), 1, '组合卡片展示商品图片')
  await bundlePanel.getByRole('button', { name: '收起商品', exact: true }).click()
  await bundlePanel.locator('.bundle-items').waitFor({ state: 'hidden' })
  assert.equal(await bundlePanel.locator('.bundle-item-image').isVisible(), true, '收起商品明细时图片区域保持显示')
  await bundlePanel.getByRole('button', { name: '展开商品', exact: true }).click()
  await bundlePanel.locator('.bundle-items').waitFor({ state: 'visible' })
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/bundle-card.png' })
  // 只读面板：切换来源再回来仍可查看同一组合，且不产生待保存内容
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await page.getByTestId('scheme-favorites-panel').waitFor()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  await schemeBundles.waitFor()
  await schemeBundles.getByTestId('bundle-card').filter({ hasText: '主管办公室组合' }).waitFor()
  assert.deepEqual(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('product-bundles').pendingIds), [], '只读面板不应产生待保存内容')
  const schemeSourceAccent = await backgroundOf(page.getByRole('button', { name: '项目选品库', exact: true }))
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
  const noFurnitureHint = '可直接点击商品的应用按钮，再选择匹配家具；也可先选择家具。'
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
  // 本地商品详情同样在当前页弹窗展示
  await schemeFavorites.getByText('本地洽谈椅', { exact: true }).waitFor()
  await schemeFavorites.getByRole('button', { name: '查看本地洽谈椅详情', exact: true }).click()
  const localQuickView = page.getByTestId('catalog-product-quick-view')
  await localQuickView.waitFor()
  await localQuickView.getByRole('heading', { name: '本地洽谈椅', exact: true }).waitFor()
  await localQuickView.getByText('LC-01', { exact: true }).waitFor()
  assert.ok(page.url().includes('/canvas'), '本地商品详情不跳转产品库')
  await page.keyboard.press('Escape')
  await localQuickView.waitFor({ state: 'hidden' })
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
  // 查看详情：当前页弹窗，不跳转独立商品详情页
  const favoriteDetailButton = schemeFavorites.getByRole('button', { name: '查看胡桃木办公桌详情', exact: true })
  await favoriteDetailButton.waitFor()
  assert.equal(await schemeFavorites.getByRole('link', { name: '查看胡桃木办公桌详情', exact: true }).count(), 0, '产品选型收藏详情不再是跳转链接')
  await favoriteDetailButton.click()
  const quickView = page.getByTestId('catalog-product-quick-view')
  await quickView.waitFor()
  await quickView.getByRole('heading', { name: '胡桃木办公桌', exact: true }).waitFor()
  await quickView.getByText('OF-TEST-001', { exact: true }).waitFor()
  assert.ok(page.url().includes('/canvas'), '查看详情停留在产品选型页')
  await quickView.getByTestId('catalog-product-dimensions').getByText('1400×700', { exact: true }).waitFor()
  await quickView.getByLabel('选择规格').selectOption('SKU_SMALL')
  await quickView.getByTestId('catalog-product-dimensions').getByText('1200×600', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await quickView.waitFor({ state: 'hidden' })
  assert.ok(page.url().includes('/canvas'), '关闭详情弹窗不离开产品选型页')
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
  const recommendationSidebar = page.getByTestId('design-workflow-sidebar')
  assert.equal(await recommendationSidebar.getByText('功能类型', { exact: true }).count(), 0)
  assert.equal(await recommendationSidebar.getByText(/^尺寸（毫米）/).count(), 0)
  assert.equal(await page.getByText('此收藏中暂无匹配当前家具的在售商品。', { exact: false }).count(), 0, '直接点款式推荐不应保留收藏过滤')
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
  const waitForActivePlan = name => page.waitForFunction(expected =>
    document.querySelector('[aria-label="房间方案"] button[aria-pressed="true"]')?.textContent?.trim() === `Plan ${expected}`, name)
  async function clearCurrentSelection() {
    page.once('dialog', dialog => dialog.accept())
    const response = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/room-scheme/clear-selection'))
    await page.getByRole('button', { name: '清空选品' }).click()
    assert.equal((await response).status(), 200)
  }
  await page.locator('button[aria-pressed=true]').filter({ hasText: 'Plan A' }).waitFor()
  // Plan B 按需创建：初始只有 Plan A 和「+」按钮
  assert.equal(await plan('B').count(), 0)
  const { revision: beforePlanBRevision } = await readLayout()
  const savesBeforePlanB = canvasSaves
  await page.getByRole('button', { name: '新建 Plan B' }).click()
  await waitForActivePlan('B')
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
  await clearCurrentSelection()
  await plan('A').click()
  await waitForActivePlan('A')
  assert.equal(cart.length, 1)
  await plan('B').click()
  await waitForActivePlan('B')
  assert.equal(cart.length, 0)
  // 从当前 Plan B 创建 Plan C，复制其空选品；三种方案齐全后不再显示新增入口
  await page.getByRole('button', { name: '新建 Plan C', exact: true }).click()
  await waitForActivePlan('C')
  for (const name of ['A', 'B', 'C']) assert.equal(await plan(name).count(), 1, `应显示 Plan ${name}`)
  assert.equal(await page.getByRole('button', { name: /^新建 Plan / }).count(), 0, '创建 Plan C 后隐藏新增按钮')
  assert.equal(cart.length, 0, 'Plan C 首次创建复制当前 Plan B 的选品')
  assert.equal(await stepSelect.getAttribute('aria-disabled'), 'false', '切回已保存 Plan B 后选品步骤仍应可用')
  await stepSelect.click()
  await page.getByRole('button', { name: '项目选品库', exact: true }).waitFor()
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await schemeFavorites.waitFor()
  await personalFavoriteTab.click()
  await schemeFavorites.getByText('胡桃木办公桌', { exact: true }).waitFor()
  assert.equal(await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).isDisabled(), false, '未选家具时也可进入单件匹配预览')
  const beforeUnselectedPreview = selectionRequests.length
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await page.getByTestId('scheme-product-match-panel').waitFor()
  await page.getByTestId('scheme-product-match-panel').getByText('找到 1 个匹配家具位置', { exact: false }).waitFor()
  assert.equal(await page.locator('.board-element[data-id="DESK"]').getAttribute('data-product-match'), 'match', '画布同步高亮可应用家具')
  assert.equal(await page.getByTestId('furniture-strip-item-DESK').getAttribute('data-product-match'), 'match', '底部家具卡片同步高亮可应用家具')
  assert.equal(selectionRequests.length, beforeUnselectedPreview, '打开匹配预览不得直接写入商品')
  await page.keyboard.press('Escape')
  await page.getByTestId('scheme-product-match-panel').waitFor({ state: 'hidden' })
  // 详情弹窗内直接进入匹配预览
  await schemeFavorites.getByRole('button', { name: '查看胡桃木办公桌详情', exact: true }).click()
  const applyQuickView = page.getByTestId('catalog-product-quick-view')
  await applyQuickView.getByLabel('选择规格').selectOption('SKU_SMALL')
  await applyQuickView.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await applyQuickView.waitFor({ state: 'hidden' })
  await page.getByTestId('scheme-product-match-panel').getByText('找到 1 个匹配家具位置', { exact: false }).waitFor()
  assert.equal(await page.getByLabel('选择应用规格').inputValue(), 'SKU_SMALL', '详情弹窗所选规格必须透传到匹配预览')
  assert.equal(selectionRequests.length, beforeUnselectedPreview, '详情弹窗应用仍需用户确认')
  await page.keyboard.press('Escape')
  await page.getByTestId('scheme-product-match-panel').waitFor({ state: 'hidden' })
  // 单件应用忙状态只作用于被点击的收藏卡片
  const folderTriggerAgain = schemeFavorites.getByTestId('scheme-folder-trigger')
  await folderTriggerAgain.click()
  await schemeFavorites.getByTestId('scheme-folder-menu').getByRole('button', { name: /默认收藏夹/ }).click()
  const favoriteItems = schemeFavorites.locator('ul[aria-label="收藏商品列表"] > li')
  await favoriteItems.filter({ hasText: '本地洽谈椅' }).waitFor()
  favoriteVariantDelay = 1200
  await favoriteItems.filter({ hasText: '胡桃木办公桌' }).getByRole('button', { name: '应用到当前家具', exact: true }).click()
  assert.equal(await schemeFavorites.getByText('应用中…', { exact: true }).count(), 1, '仅被点击的收藏卡片显示应用中')
  const untouchedApply = favoriteItems.filter({ hasText: '本地洽谈椅' }).getByRole('button', { name: '应用到当前家具', exact: true })
  assert.equal(await untouchedApply.textContent(), '应用到当前家具', '其他收藏卡片保持原按钮文案')
  assert.equal(await untouchedApply.isDisabled(), false, '其他收藏卡片不得因他项应用而禁用变淡')
  assert.equal(await favoriteItems.filter({ hasText: '胡桃木办公桌' }).getByRole('button', { name: '应用中…', exact: true }).isDisabled(), true, '被点击的收藏卡片显示应用中并禁用')
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-favorite-single-busy.png' })
  const beforeBusyReorder = selectionRequests.length
  await untouchedApply.click()
  assert.equal(await page.getByTestId('scheme-product-match-panel').count(), 0, '忙碌期间点击其他卡片不得打断进行中的应用')
  await page.getByTestId('scheme-product-match-panel').waitFor()
  await page.getByTestId('scheme-product-match-panel').getByText('胡桃木办公桌', { exact: false }).waitFor()
  assert.equal(selectionRequests.length, beforeBusyReorder, '忙碌期间点击其他卡片不得产生请求')
  favoriteVariantDelay = 0
  await page.keyboard.press('Escape')
  await page.getByTestId('scheme-product-match-panel').waitFor({ state: 'hidden' })
  // 本地商品应用必须携带 OFFICE-LOCAL 引用规格
  await favoriteItems.filter({ hasText: '本地职员台' }).getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await page.getByTestId('scheme-product-match-panel').waitFor()
  assert.deepEqual(localPreviewRequests.at(-1), { rspuId: 'OFFICE-LOCAL-LP2', variantId: 'OFFICE-LOCAL-LV2' }, '本地规格预览必须携带引用')
  await page.keyboard.press('Escape')
  await page.getByTestId('scheme-product-match-panel').waitFor({ state: 'hidden' })
  // 本地商品详情切换第二种规格后应用，匹配预览必须使用该规格
  await favoriteItems.filter({ hasText: '本地职员台' }).getByRole('button', { name: '查看本地职员台详情', exact: true }).click()
  const localApplyQuickView = page.getByTestId('catalog-product-quick-view')
  await localApplyQuickView.getByLabel('选择规格').selectOption('OFFICE-LOCAL-LV2B')
  await localApplyQuickView.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await localApplyQuickView.waitFor({ state: 'hidden' })
  await page.getByTestId('scheme-product-match-panel').waitFor()
  assert.equal(await page.getByLabel('选择应用规格').inputValue(), 'OFFICE-LOCAL-LV2B', '本地详情所选规格必须透传到匹配预览')
  await page.keyboard.press('Escape')
  await page.getByTestId('scheme-product-match-panel').waitFor({ state: 'hidden' })
  await folderTriggerAgain.click()
  await schemeFavorites.getByTestId('scheme-folder-menu').getByRole('button', { name: /全部收藏/ }).click()
  await page.locator('.board-element[data-id="DESK"]').click()
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText('办公桌', { exact: false }).waitFor()
  assert.equal(await stepSelect.getAttribute('aria-pressed'), 'true', '画布点击家具必须留在选品步骤')
  assert.equal(await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).isDisabled(), false, '选择底部家具后单件应用解锁')
  const beforeSelectedPreview = selectionRequests.length
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  const selectedMatchPanel = page.getByTestId('scheme-product-match-panel')
  await selectedMatchPanel.getByText('尺寸在可应用范围内', { exact: true }).waitFor()
  assert.equal(selectionRequests.length, beforeSelectedPreview, '有匹配预览仍需用户确认')
  assert.equal(await selectedMatchPanel.locator('.dimension-card').getByText('可应用范围', { exact: true }).count(), 0, '有匹配时不重复展示可应用范围')
  assert.equal(await page.getByTestId('furniture-strip-item-DESK').getByText('尺寸在推荐范围内', { exact: true }).count(), 0, '底部选中卡片不重复展示范围提示')
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-product-match.png' })
  await selectedMatchPanel.getByTestId('confirm-match-product').click()
  await selectedMatchPanel.waitFor({ state: 'hidden' })
  assert.equal(selectionRequests.at(-1).moduleId, 'DESK', '确认后绑定当前匹配家具')
  assert.deepEqual(selectionRequests.at(-1).targetIds, ['DESK'])
  assert.equal(selectionRequests.at(-1).rspuId, 'RSPU', '确认请求必须携带商品主档 ID')
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByText('确认后会替换商品绑定', { exact: false }).waitFor()
  await selectedMatchPanel.getByTestId('confirm-match-product').click()
  await selectedMatchPanel.waitFor({ state: 'hidden' })
  assert.equal(selectionRequests.at(-1).applyToSameModules, false, '单件已选替换不得扩大到同组其他家具')
  await clearCurrentSelection()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = store.objects.find(item => item.id === 'DESK')
    store.objects.push({ ...desk, id: 'SMALL', label: '单人位职员台', x: desk.x + 1800, w: 1200, h: 600, productId: undefined, productSelection: undefined })
  })
  await page.getByTestId('furniture-strip-item-SMALL').click()
  const beforeNoMatch = selectionRequests.length
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByText('当前家具无法应用此规格', { exact: true }).waitFor()
  await selectedMatchPanel.getByText('可应用范围', { exact: true }).waitFor()
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-product-no-match.png' })
  assert.equal(await selectedMatchPanel.getByTestId('confirm-match-product').isDisabled(), true, '无匹配时不能确认绑定')
  await selectedMatchPanel.getByRole('button', { name: '选其他家具', exact: true }).click()
  await selectedMatchPanel.getByText('找到 1 个匹配家具位置', { exact: false }).waitFor()
  assert.equal(await page.locator('.board-element[data-id="DESK"]').getAttribute('data-product-match'), 'match', '改选其他家具后重新高亮全房间匹配目标')
  await page.getByTestId('furniture-strip-item-SMALL').click()
  await selectedMatchPanel.getByText('当前家具无法应用此规格', { exact: true }).waitFor()
  assert.equal(await selectedMatchPanel.getByRole('button', { name: '换规格', exact: true }).count(), 0, '收藏商品无匹配时不提供换规格按钮')
  assert.equal(await selectedMatchPanel.getByRole('button', { name: '查看相近尺寸商品', exact: true }).count(), 0, '收藏商品无匹配时不提供相近尺寸按钮')
  assert.equal(await selectedMatchPanel.getByTestId('show-similar-variants').count(), 0, '收藏商品不渲染相近尺寸入口')
  await page.keyboard.press('Escape')
  await selectedMatchPanel.waitFor({ state: 'hidden' })
  assert.equal(selectionRequests.length, beforeNoMatch, '无匹配与取消全过程均不得写入商品')
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByText('当前家具无法应用此规格', { exact: true }).waitFor()
  favoriteMatchPreviewDelay = 1000
  const slowPreviewStarted = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/room-scheme/preview-targets') && request.postData().includes('SKU_SMALL'))
  await selectedMatchPanel.getByLabel('选择应用规格').selectOption('SKU_SMALL')
  await slowPreviewStarted
  await page.getByTestId('furniture-strip-item-DESK').click()
  await delay(1100)
  favoriteMatchPreviewDelay = 0
  assert.equal(await page.getByTestId('scheme-product-match-panel').count(), 0, '二次预览期间改选必须使旧面板和响应失效')
  assert.equal(selectionRequests.length, beforeNoMatch, '慢响应不得恢复旧目标或写入商品')
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByText('尺寸在可应用范围内', { exact: true }).waitFor()
  failNextMatchPreview = true
  await selectedMatchPanel.getByLabel('选择应用规格').selectOption('SKU_SMALL')
  await selectedMatchPanel.locator('.match-error').waitFor()
  failNextMatchPreview = false
  assert.equal(await selectedMatchPanel.getByLabel('选择应用规格').inputValue(), 'SKU', '预览失败必须保留旧规格与旧预览的一致状态')
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.id !== 'SMALL')
  })
  await page.getByTestId('furniture-strip-item-DESK').click()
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
  assert.equal(await page.getByTestId('scheme-product-match-panel').count(), 0, '目标变化后不得打开旧目标匹配面板')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.id !== 'DESK2')
  })
  await page.getByTestId('furniture-strip-item-DESK').click()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = store.objects.find(item => item.id === 'DESK')
    if (!store.objects.some(item => item.id === 'DESK2')) store.objects.push({ ...desk, id: 'DESK2', x: desk.x + 1800, productId: undefined, productSelection: undefined })
  })
  await page.getByTestId('furniture-strip-item-DESK').click()
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText('办公桌 × 2', { exact: false }).waitFor()
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByText('办公桌 × 2', { exact: false }).waitFor()
  assert.equal(await selectedMatchPanel.locator('.target-option').count(), 1, '同尺寸家具应合并为一个应用目标')
  assert.ok((await selectedMatchPanel.locator('.target-option').first().innerText()).includes('共 2 个位置'), '合并目标显示组内位置数')
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-target-grouped.png' })
  await page.locator('.board-element[data-id="DESK2"]').click({ modifiers: ['Shift'] })
  assert.equal(await page.locator('.board-element[data-id="DESK2"]').getAttribute('data-product-match'), 'selected', '匹配模式 Shift 点画布只保留当前单件')
  assert.equal(await page.locator('.board-element[data-id="DESK"]').getAttribute('data-product-match'), 'muted', '匹配模式画布不得跨组扩张选择')
  await page.getByTestId('furniture-strip-item-DESK').click()
  await selectedMatchPanel.getByText('办公桌 × 2', { exact: false }).waitFor()
  await selectedMatchPanel.getByTestId('confirm-match-product').click()
  await selectedMatchPanel.waitFor({ state: 'hidden' })
  assert.equal(selectionRequests.at(-1).applyToSameModules, true)
  assert.deepEqual(selectionRequests.at(-1).targetIds, ['DESK', 'DESK2'], '底部家具组必须只应用本组待选家具')
  assert.equal(await schemeFavorites.getByText('应用中…', { exact: true }).count(), 0, '应用成功后收藏卡片不得残留应用中')
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).waitFor()
  await clearCurrentSelection()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = store.objects.find(item => item.id === 'DESK')
    store.objects.push({ ...desk, id: 'DESK2', x: desk.x + 1800, productId: undefined, productSelection: undefined })
  })
  await page.locator('.board-element[data-id="DESK2"]').click()
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByText('尺寸在可应用范围内', { exact: true }).waitFor()
  await selectedMatchPanel.getByTestId('confirm-match-product').click()
  await selectedMatchPanel.waitFor({ state: 'hidden' })
  await page.getByTestId('furniture-strip-item-DESK').click()
  await schemeFavorites.getByTestId('scheme-current-furniture').getByText('默认补 1 件待选家具', { exact: false }).waitFor()
  await schemeFavorites.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByText('尺寸在可应用范围内', { exact: true }).waitFor()
  assert.equal(await selectedMatchPanel.locator('.target-option').count(), 1, '混合家具组只预览实际会补选的待选成员')
  await page.locator('.board-element[data-id="DESK"]').click()
  assert.equal(await page.getByTestId('furniture-strip-item-DESK').getAttribute('data-product-match'), 'selected', '组内单件定向时底部卡片不得误报不可应用')
  await page.keyboard.press('Escape')
  await clearCurrentSelection()
  await page.getByRole('button', { name: '项目选品库', exact: true }).click()
  await schemeBundles.waitFor()
  await schemeBundles.getByTestId('bundle-card').filter({ hasText: '主管办公室组合' }).getByRole('button', { name: '展开组合', exact: true }).click()
  await schemeBundles.getByRole('button', { name: '应用到当前家具', exact: true }).click()
  await selectedMatchPanel.getByTestId('confirm-match-product').click()
  await selectedMatchPanel.waitFor({ state: 'hidden' })
  assert.equal(selectionRequests.at(-1).productId, 'SKU', '组合明细复用已选规格并经匹配确认后应用')
  await clearCurrentSelection()
  // 组合只读展示固定数量，保存完成后可直接应用
  const applyBundleButton = page.getByTestId('apply-bundle')
  assert.equal(await applyBundleButton.isDisabled(), false, '切换来源后组合不应一直禁用应用')
  await schemeBundles.locator('form.bundle-editor').waitFor({ state: 'visible' })
  assert.equal(await page.getByLabel('胡桃木办公桌数量').count(), 0, '组合面板不再提供数量编辑')
  assert.match(await schemeBundles.locator('[data-testid="bundle-card"].is-active').innerText(), /数量 1/, '商品行以静态文字显示数量')
  const applyCount = applyRequests.length
  await applyBundleButton.click()
  await page.getByTestId('confirm-batch-products').waitFor()
  await page.evaluate(() => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasRevision++ })
  await page.getByText('预览已失效', { exact: false }).waitFor()
  assert.equal(applyRequests.length, applyCount, '组合预览后方案变化不得提交旧分配')
  await applyBundleButton.click()
  const appliedBundle = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/room-scheme/apply-products'))
  await page.getByTestId('confirm-batch-products').click()
  assert.equal((await appliedBundle).status(), 200)
  assert.equal(applyRequests.length, applyCount + 1)
  assert.deepEqual(applyRequests.at(-1), [{ rspuId: 'RSPU', variantId: 'SKU', quantity: 1 }], '应用组合必须按已保存数量选品')
  await page.getByRole('link', { name: '去全案清单确认' }).click()
  const csvExportButton = page.getByRole('button', { name: '导出方案清单 CSV', exact: true })
  await csvExportButton.waitFor()
  assert.equal(await csvExportButton.isDisabled(), true, '方案确认前不得导出全案清单')
  // 已有 Plan A/B/C 但未确认方案选择：横幅展示三个方案的家具对比，确认方案被预检查拦截
  const choiceBanner = page.getByTestId('proposal-scheme-choice-issues')
  await choiceBanner.getByText('1 个空间待确认方案', { exact: true }).waitFor()
  await choiceBanner.locator('summary').click()
  await choiceBanner.getByText('副总办公室', { exact: true }).waitFor()
  await choiceBanner.getByText('已创建 Plan A、Plan B、Plan C，请确认使用哪个方案', { exact: true }).waitFor()
  await choiceBanner.getByText('1 件家具', { exact: true }).first().waitFor()
  assert.equal(await choiceBanner.locator('.scheme-choice-plan').count(), 3, 'Plan A/B/C 应分别显示家具摘要')
  assert.equal(await choiceBanner.getByText('1 件家具', { exact: true }).count(), 3)
  assert.ok((await choiceBanner.getByText('胡桃木办公桌 × 1', { exact: true }).count()) >= 1)
  await page.getByRole('button', { name: '确认方案', exact: true }).click()
  const precheckModal = page.getByTestId('proposal-precheck-modal')
  await precheckModal.waitFor()
  await precheckModal.getByText('方案选择未确认', { exact: true }).waitFor()
  await precheckModal.getByText('副总办公室', { exact: true }).click()
  await precheckModal.waitFor({ state: 'hidden' })
  // 确认使用当前 Plan C：按钮锁定，选中的 Plan C 保持选中样式，其他方案不可点击
  await page.getByTestId('scheme-choice-confirm').click()
  await page.getByText('副总办公室 已确认使用 Plan C', { exact: true }).waitFor()
  await choiceBanner.waitFor({ state: 'hidden' })
  for (const name of ['A', 'B', 'C']) assert.equal(await plan(name).isDisabled(), true, `确认后 Plan ${name} 不可点击`)
  assert.equal(await plan('C').getAttribute('aria-pressed'), 'true', '确认后 Plan C 保持选中')
  // 取消确认恢复切换，横幅重新出现
  await page.getByTestId('scheme-choice-cancel').click()
  await page.getByText('副总办公室 已取消方案确认，可重新切换', { exact: true }).waitFor()
  await choiceBanner.waitFor({ state: 'visible' })
  assert.equal(await plan('A').isDisabled(), false, '取消后恢复切换')
  await page.getByTestId('scheme-choice-confirm').click()
  await page.getByText('副总办公室 已确认使用 Plan C', { exact: true }).waitFor()
  await page.getByRole('button', { name: '确认方案', exact: true }).click()
  await page.getByText('方案已确认', { exact: true }).waitFor()
  await page.reload()
  await page.getByText('方案已确认', { exact: true }).waitFor()
  assert.equal(await csvExportButton.isDisabled(), false, '方案确认后允许导出全案清单')
  await csvExportButton.click()
  const csvDialog = page.getByTestId('proposal-csv-export-dialog')
  await csvDialog.waitFor()
  await csvDialog.getByText('副总办公室', { exact: true }).waitFor()
  assert.match(await csvDialog.textContent(), /胡桃木办公桌/, '预览必须显示服务端补全的商品资料')
  assert.match(await csvDialog.textContent(), /1600x800 加配版/, '预览规格必须来自服务端同一明细')
  await csvDialog.getByText('¥3,230.00', { exact: true }).first().waitFor()
  assert.equal(proposalPreviewRequests, 1, '打开预览应读取一次服务端统一明细')
  assert.equal(await csvDialog.getByTestId('proposal-csv-space').getAttribute('rowspan'), '1')
  await csvDialog.getByTestId('proposal-csv-space-subtotal').getByText('副总办公室合计', { exact: true }).waitFor()
  assert.match(await csvDialog.getByTestId('proposal-csv-grand-total').textContent(), /商品合计\s*¥3,230\.00/)
  await csvDialog.getByRole('button', { name: '取消', exact: true }).click()
  await csvDialog.waitFor({ state: 'hidden' })
  assert.equal(proposalExportRequests, 0, '取消预览不得发起导出')
  await csvExportButton.click()
  await csvDialog.waitFor()
  const csvDownload = page.waitForEvent('download')
  const csvExportResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === `/api/v1/office/projects/${floorId}/proposal/export`)
  await page.getByTestId('proposal-csv-export-confirm').click()
  assert.equal((await csvExportResponse).status(), 200)
  const download = await csvDownload
  assert.equal(download.suggestedFilename(), 'RSDP_办公方案_演示BOM.csv')
  assert.equal(await download.failure(), null)
  assert.equal(proposalExportRequests, 1, '确认预览后只导出一次')
  await csvDialog.waitFor({ state: 'hidden' })
  const csvSuccessDialog = page.getByTestId('proposal-csv-success-dialog')
  await csvSuccessDialog.getByText('方案清单导出成功', { exact: true }).waitFor()
  await csvSuccessDialog.getByRole('button', { name: '关闭', exact: true }).click()
  await csvSuccessDialog.waitFor({ state: 'hidden' })
  await page.goto(schemeUrl)
  await page.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  const render = page.getByRole('region', { name: '方案效果图' })
  await render.waitFor()
  await render.getByLabel('生成模型').selectOption('qwen-image-3.0')
  assert.equal(await render.getByLabel('效果图风格').count(), 0)
  await render.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  await render.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.equal(submitted.confirmationId, confirmation.confirmationId)
  assert.equal(submitted.view, 'AUTO')
  assert.equal(submitted.style, undefined)
  await render.getByRole('button', { name: '返回空间编辑' }).click()
  await schemeOutput.waitFor()
  // 未摆家具的房间也应能打开 3D 白模：3D 只依赖已校准房间，不依赖家具数量
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.kind === 'zone')
  })
  await page.getByRole('link', { name: '产品画布', exact: true }).click()
  const whiteModel = page.getByTestId('white-model-preview')
  await whiteModel.waitFor()
  assert.equal(await whiteModel.getAttribute('data-furniture'), '0', '空房间白模应显示 0 件家具')
  assert.ok(Number(await whiteModel.getAttribute('data-walls')) > 0, '空房间白模仍应生成墙体')
  await page.getByRole('button', { name: '关闭 3D 预览' }).click()
  await whiteModel.waitFor({ state: 'hidden' })
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-desktop.png' })
  await page.goto(schemeUrl)
  await page.getByTestId('product-scheme').waitFor()
  await page.getByTestId('tab-product-selection').click()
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
  await pricedCard.getByText('¥ 4,461.00', { exact: true }).waitFor()
  await pricedCard.getByText('¥ 1,250.00', { exact: true }).waitFor()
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
  const narrowRecords = page.getByRole('region', { name: '方案效果图' })
  await narrowRecords.waitFor()
  assert.equal(await narrowRecords.evaluate(element => element.scrollWidth > element.clientWidth), false)
  await narrowRecords.getByRole('button', { name: '返回空间编辑' }).click()
  await narrowRecords.waitFor({ state: 'hidden' })
  if (process.env.SCHEME_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCHEME_SCREENSHOT_DIR + '/scheme-narrow.png' })

  assert.deepEqual(pageErrors, [])
  console.log('Product scheme mock UI passed: bundle, Plan A/B/C create, choice confirm/cancel lock, clear, confirmation after reload, formal render, narrow layout')
} finally {
  await browser?.close()
  app?.kill('SIGTERM')
}
