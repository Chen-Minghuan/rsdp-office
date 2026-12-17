import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 历史楼层商品小计 UI 回归：自起服务，API 全部模拟。
// 覆盖缺价、无记录、商品变化、换房但商品数量不变、报价版本/时间与演示模式。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
let browser
try {
  let up = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { up = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(up, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const projectId = 'OPRJ-QUOTE'
  const floorId = 'OFLR-QUOTE'
  const otherFloorId = 'OFLR-QUOTE-2'
  const storageKeyFor = id => 'rsdp-office-v01:MOCK-USER:' + id
  const storageKey = storageKeyFor(floorId)
  const P1 = { id: 'P1', rspuId: 'R1', variantId: 'V1', widthMm: 1200, depthMm: 550, heightMm: 750, widthCm: 120, depthCm: 55, name: '行政桌 1200', desc: '', variant: '暖白 / 钢脚', price: 1999, kind: 'desk' }
  const P2 = { ...P1, id: 'P2', rspuId: 'R2', variantId: 'V2', name: '会议椅', price: 399, kind: 'chair' }
  const P3 = { ...P1, id: 'P3', rspuId: 'R3', variantId: 'V3', name: '商品不可用', price: 0, kind: 'cabinet' }
  const baseLine = { floorId, floorName: '1F', zoneId: 'Z1', zoneName: '开放办公区', productId: 'P1', rspuId: 'R1', productName: '行政桌 1200', variant: '暖白 / 钢脚', imageUrl: null, qty: 1, factoryPrice: 344, unitPrice: 412.8 }
  const baseRecord = {
    quotationId: 'QT-1', projectId, projectName: '报价展示项目', revision: 1, status: 'CONFIRMED',
    pricingMode: 'COEFFICIENT', pricingValue: 1.2, goodsTotal: 512.8, serviceFee: 0, logisticsFee: 0,
    fees: [], totalAmount: 512.8, lineCount: 2, missingPriceLines: 0, createdBy: 'MOCK-USER', createdAt: '2026-11-25T10:00:00',
  }
  // 场景通过替换 latestRecord 切换；页面每次 reload 重新拉取
  let latestRecord = null
  let latestAnyRecord = null
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects') return respond([{ projectId, name: '报价展示项目', leader: {
      userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'],
    }, floors: [{ floorId, projectId, name: '1F' }, { floorId: otherFloorId, projectId, name: '2F' }] }])
    if (path === '/api/v1/office/products') return respond([P1, P2, P3])
    if (path === `/api/v1/office/projects/${projectId}/quotation/latest`) return respond(latestRecord)
    if (path === `/api/v1/office/projects/${projectId}/quotation/latest-record`) return respond(latestAnyRecord || latestRecord)
    return respond(path.endsWith('/canvas') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const url = baseUrl + '/proposal?floorId=' + floorId
  await page.goto(url, { waitUntil: 'networkidle' })
  // 页面商品必须与报价行（productId + 数量）严格一致才显示历史楼层小计，因此按场景重写页面商品集合
  const writePageState = (productIds, targetFloorId = floorId) => page.evaluate(({ key, ids }) => {
    const state = JSON.parse(localStorage.getItem(key) || '{}')
    state.objects = [
      { id: 'Z1', kind: 'zone', name: '开放办公区', x: 0, y: 0, w: 6000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', confirmed: true, reviewConfirmation: { status: 'CONFIRMED' },
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], obstacles: [], facilities: [] },
      ...ids.map((productId, index) => ({ id: 'A' + index, kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'desk-straight', label: '家具 ' + productId, x: 400 + index * 1400, y: 400, w: 1200, h: 600, rotation: 0,
        productId, layoutConfirmed: true,
        productSelection: { product: null, cartLineId: 'L' + index, sourceCanvasRevision: 3 } })),
    ]
    state.cart = ids.map((productId, index) => ({ id: 'L' + index, productId, zoneId: 'Z1', zoneName: '开放办公区', qty: 1 }))
    state.canvasRevision = 3; state.canvasMode = 'overview'; state.designZoneId = null
    state.floorPlan = null; state.spaceTemplate = null
    localStorage.setItem(key, JSON.stringify(state))
  }, { key: storageKeyFor(targetFloorId), ids: productIds })

  const aside = page.locator('.proposal-aside')

  // 场景 1：完整报价且与页面商品一致 → 显示「历史楼层小计」，金额为全部行小计合计
  latestRecord = { ...baseRecord, lines: [
    { ...baseLine, subtotal: 412.8, issue: null },
    { ...baseLine, productId: 'P2', productName: '会议椅', subtotal: 100, issue: null },
  ] }
  await writePageState(['P1', 'P2'])
  await page.goto(url, { waitUntil: 'networkidle' })
  await aside.getByText('最近确认的楼层商品小计', { exact: true }).waitFor()
  assert.match(await aside.textContent(), /¥512\.80/, '完整报价应显示全部行合计')
  assert.match(await aside.textContent(), /历史报价快照/, '完整报价应保留数据口径说明')
  assert.equal(await aside.getByText('最近确认的已报价商品小计', { exact: true }).count(), 0, '完整报价不得显示缺价小计')
  assert.equal(await aside.locator('.aside-quote-hint.incomplete').count(), 0, '完整报价不得有缺价提示')
  assert.match(await aside.getByTestId('quotation-revision').textContent(), /报价版本号1/)
  assert.match(await aside.getByTestId('quotation-time').textContent(), /确认时间：2026-11-25 10:00:00/)
  assert.equal(await aside.getByText('最终报价', { exact: true }).count(), 0)
  assert.equal(await aside.getByText('参考金额', { exact: true }).locator('..').locator('strong').evaluate(el => getComputedStyle(el).textDecorationLine), 'none')

  // 同楼层换房、商品与总数量不变：仍可看历史小计，但必须保留历史标识、版本和确认时间。
  await page.evaluate(key => {
    const state = JSON.parse(localStorage.getItem(key))
    for (const item of state.objects) {
      if (item.kind === 'zone') { item.id = 'Z2'; item.name = '新会议室' }
      else if (item.kind === 'furniture') item.zoneId = 'Z2'
    }
    for (const item of state.cart) { item.zoneId = 'Z2'; item.zoneName = '新会议室' }
    state.canvasRevision += 1
    localStorage.setItem(key, JSON.stringify(state))
  }, storageKey)
  await page.reload({ waitUntil: 'networkidle' })
  await aside.getByText('最近确认的楼层商品小计', { exact: true }).waitFor()
  assert.match(await aside.getByTestId('floor-quote-total').textContent(), /¥512\.80/)
  assert.equal(await aside.getByText('最终报价', { exact: true }).count(), 0)
  assert.match(await aside.getByTestId('quotation-revision').textContent(), /报价版本号1/)
  assert.match(await aside.getByTestId('quotation-time').textContent(), /确认时间：2026-11-25 10:00:00/)


  // 场景 2：部分缺价 → 改显示「已报价商品小计」，缺价行不计入并红色提示
  latestRecord = { ...baseRecord, lineCount: 3, missingPriceLines: 1, lines: [
    { ...baseLine, subtotal: 412.8, issue: null },
    { ...baseLine, productId: 'P2', productName: '会议椅', subtotal: 100, issue: null },
    { ...baseLine, productId: 'P3', productName: '商品不可用', factoryPrice: null, unitPrice: null, subtotal: null, issue: '缺出厂价，无法试算' },
  ] }
  await writePageState(['P1', 'P2', 'P3'])
  await page.reload({ waitUntil: 'networkidle' })
  await aside.getByText('最近确认的已报价商品小计', { exact: true }).waitFor()
  assert.match(await aside.textContent(), /¥512\.80/, '缺价行不得计入合计，金额仍为已定价行小计')
  assert.equal(await aside.getByText('最近确认的楼层商品小计', { exact: true }).count(), 0, '缺价时不得显示历史楼层小计')
  const hint = aside.locator('.aside-quote-hint.incomplete').filter({ hasText: '报价不完整' })
  await hint.waitFor()
  assert.match(await hint.textContent(), /含缺价 1 行（未计入），报价不完整/)
  assert.equal(await hint.evaluate(el => getComputedStyle(el).color), 'rgb(185, 28, 28)', '缺价提示应为红色')

  // 场景 3：全部缺价 → 已报价商品小计为 ¥0.00，提示行数为总行数
  latestRecord = { ...baseRecord, lineCount: 2, missingPriceLines: 2, lines: [
    { ...baseLine, factoryPrice: null, unitPrice: null, subtotal: null, issue: '缺出厂价，无法试算' },
    { ...baseLine, productId: 'P2', productName: '商品不可用', factoryPrice: null, unitPrice: null, subtotal: null, issue: '商品不可用' },
  ] }
  await writePageState(['P1', 'P2'])
  await page.reload({ waitUntil: 'networkidle' })
  await aside.getByText('最近确认的已报价商品小计', { exact: true }).waitFor()
  assert.match(await aside.textContent(), /¥0\.00/, '全部缺价时合计为 0')
  assert.match(await hint.textContent(), /含缺价 2 行（未计入），报价不完整/)

  // 场景 4：无确认报价 → 不显示历史楼层小计行
  latestRecord = null
  await page.reload({ waitUntil: 'networkidle' })
  await aside.getByText('方案摘要').waitFor()
  await page.waitForLoadState('networkidle')
  assert.equal(await aside.getByText('最近确认的楼层商品小计', { exact: true }).count(), 0, '无确认报价不显示历史楼层小计')
  assert.equal(await aside.getByText('最近确认的已报价商品小计', { exact: true }).count(), 0, '无确认报价不显示已报价商品小计')

  // 场景 5：报价快照与页面商品不一致（报价后页面改商品）→ 不显示历史楼层小计，参考金额不加删除线
  latestRecord = { ...baseRecord, lines: [
    { ...baseLine, subtotal: 412.8, issue: null },
    { ...baseLine, productId: 'P2', productName: '会议椅', subtotal: 100, issue: null },
  ] }
  await writePageState(['P1'])
  await page.reload({ waitUntil: 'networkidle' })
  await aside.getByText('方案摘要').waitFor()
  await page.waitForLoadState('networkidle')
  assert.equal(await aside.getByText('最近确认的楼层商品小计', { exact: true }).count(), 0, '报价与页面商品不一致时不显示历史楼层小计')
  assert.equal(await aside.getByText('最近确认的已报价商品小计', { exact: true }).count(), 0, '报价与页面商品不一致时不显示已报价商品小计')
  assert.equal(await aside.getByTestId('floor-quote-total').count(), 0)
  assert.match(await aside.getByTestId('quotation-revision').textContent(), /上一次报价版本号1/)
  assert.match(await aside.getByTestId('quotation-time').textContent(), /2026-11-25 10:00:00/)

  // 无已确认报价时只展示最近记录的信息，不展示该记录的金额。
  latestRecord = null
  latestAnyRecord = { quotationId: 'QT-2', revision: 2, status: 'STALE', createdAt: '2026-11-26T09:30:00' }
  await page.reload({ waitUntil: 'networkidle' })
  await aside.getByTestId('quotation-revision').waitFor()
  assert.match(await aside.getByTestId('quotation-revision').textContent(), /上一次报价版本号2/)
  assert.match(await aside.getByTestId('quotation-time').textContent(), /报价记录时间：2026-11-26 09:30:00/)
  assert.equal(await aside.getByTestId('floor-quote-total').count(), 0)

  // 演示数据不应产生虚构的确认报价或报价版本。
  await page.goto(url + '&preview=1', { waitUntil: 'networkidle' })
  await aside.getByText('方案摘要', { exact: true }).waitFor()
  assert.equal(await aside.getByTestId('floor-quote-total').count(), 0)
  assert.equal(await aside.getByTestId('quotation-revision').count(), 0)
  assert.equal(await aside.getByText('最终报价', { exact: true }).count(), 0)

  // 目录失败只影响参考金额，清单仍可读，重试后金额恢复。
  const catalogUrl = '**/api/v1/office/products?floorId=*'
  const reference = aside.locator('.aside-summary').filter({ hasText: '参考金额' }).locator('strong')
  await context.route(catalogUrl, route => route.fulfill({
    status: 503, json: { code: 503, data: null },
  }), { times: 1 })
  await page.goto(url)
  await aside.getByText('商品目录暂时无法加载', { exact: true }).waitFor()
  assert.equal(await reference.textContent(), '暂不可用')
  await aside.getByText('1 件', { exact: true }).waitFor()
  await aside.getByRole('button', { name: '重试', exact: true }).click()
  await reference.getByText('¥1,999', { exact: true }).waitFor()

  // 源楼层的慢目录不得卡住首次显示，也不得在目标楼层就绪后覆盖目标金额。
  await writePageState(['P1'], otherFloorId)
  let releaseOldCatalog
  const holdOldCatalog = new Promise(resolve => { releaseOldCatalog = resolve })
  await context.route(catalogUrl, async route => {
    await holdOldCatalog
    return route.fulfill({ json: { code: 200, data: [{ ...P1, price: 8888 }] } })
  }, { times: 1 })
  try {
    const requested = page.waitForRequest(catalogUrl)
    await page.reload()
    await requested
    await reference.getByText('加载中…', { exact: true }).waitFor({ timeout: 5000 })
    await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({
      path: '/proposal', query: { floorId },
    }), otherFloorId)
    await aside.getByText('方案摘要', { exact: true }).waitFor()
    await page.locator(`[data-testid="proposal-floor-select"][data-floor-id="${otherFloorId}"]`).waitFor()
    await reference.getByText('¥1,999', { exact: true }).waitFor()
    const oldResponse = page.waitForResponse(catalogUrl)
    releaseOldCatalog()
    await (await oldResponse).finished()
    await page.waitForLoadState('networkidle')
    assert.equal(await reference.textContent(), '¥1,999', '迟到的来源楼层目录不得覆盖当前数据')
  } finally {
    releaseOldCatalog()
  }

  // 公共选品未进入批量目录时保留已选资料；详情可查后只使用绑定规格的当前价格。
  await writePageState(['PUBLIC-CHAIR-V1', 'PUBLIC-CHAIR-V1'], otherFloorId)
  const snapshot = { ...P2, id: 'PUBLIC-CHAIR-V1', rspuId: 'PUBLIC-CHAIR', variantId: 'PUBLIC-CHAIR-V1',
    name: '已选公共椅', variant: '630 × 630 × 860', widthMm: 630, depthMm: 630, heightMm: 860, price: 9999 }
  await page.evaluate(({ key, snapshot }) => {
    const state = JSON.parse(localStorage.getItem(key))
    for (const object of state.objects) {
      if (object.kind === 'furniture') object.productSelection.product = snapshot
    }
    localStorage.setItem(key, JSON.stringify(state))
  }, { key: storageKeyFor(otherFloorId), snapshot })
  const detailUrl = '**/api/v1/products/PUBLIC-CHAIR'
  await context.route(detailUrl, route => route.fulfill({ status: 404, json: { code: 404, data: null } }), { times: 1 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /已选公共椅/ }).click()
  const productDialog = page.getByRole('dialog', { name: '已选公共椅' })
  await productDialog.getByText('选型时保存的商品资料，当前目录待核验。').waitFor()
  await productDialog.getByText('630 × 630 mm', { exact: true }).waitFor()
  await productDialog.getByText('待核价', { exact: true }).waitFor()

  let detailRequests = 0
  await context.route(detailUrl, route => {
    detailRequests++
    return route.fulfill({ json: { code: 200, data: { rspuId: snapshot.rspuId, status: 'active',
      productName: '公共椅当前目录名称', retailPrice: 1700, variants: [
        { variantId: 'PUBLIC-CHAIR-V2', status: 'active', retailPrice: 600 },
        { variantId: snapshot.id, status: 'active', displayName: snapshot.variant, retailPrice: 1615 },
      ] } } })
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /公共椅当前目录名称/ }).click()
  await page.getByRole('dialog', { name: '公共椅当前目录名称' }).getByText('¥3,230', { exact: true }).waitFor()
  assert.equal(detailRequests, 1, '同款两件家具只补查一次详情')

  // 已选公共规格的报价摘要可以没有排版尺寸，不能丢掉项目价并回退到目录售价。
  await context.route(catalogUrl, route => route.fulfill({ json: { code: 200, data: [{
    id: snapshot.id, rspuId: snapshot.rspuId, name: '已核价公共椅', price: 1287.60, projectPriced: true,
  }] } }), { times: 1 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /已核价公共椅/ }).click()
  const pricedChair = page.getByRole('dialog', { name: '已核价公共椅' })
  await pricedChair.getByText('项目单价', { exact: true }).waitFor()
  await pricedChair.getByText('¥1,287.60', { exact: true }).waitFor()
  await pricedChair.getByText('¥2,575.20', { exact: true }).waitFor()
  assert.doesNotMatch(await pricedChair.innerText(), /出厂单价|系数/)
  assert.equal(await reference.textContent(), '¥2,575.20', '方案摘要和商品详情均按分显示两件公共商品的小计')
  assert.equal(detailRequests, 1, '已核价的公共规格无需补查目录售价')

  // 旧空间无画布家具时，仍可直接改清单里的合并数量或设为 0 移除。
  const cartUrl = `**/api/v1/office/projects/${floorId}/cart`
  let legacyCart = [
    { lineId: 'OLD-1', productId: 'VAR-OLD', zoneId: 'REMOVED-ROOM', zoneName: '旧业务一部', qty: 93 },
    { lineId: 'OLD-2', productId: 'VAR-OLD', zoneId: 'REMOVED-ROOM', zoneName: '旧业务一部', qty: 1 },
  ]
  const cartWrites = []
  let rejectCartWrite = true
  await context.route(cartUrl, route => route.fulfill({ json: { code: 200, data: legacyCart } }))
  await context.route(`${cartUrl}/**`, route => {
    const url = new URL(route.request().url())
    const lineId = url.pathname.split('/').at(-1)
    const method = route.request().method()
    const quantity = method === 'DELETE' ? 0 : Number(url.searchParams.get('qty'))
    cartWrites.push({ method, lineId, quantity })
    if (rejectCartWrite) return route.fulfill({ json: { code: 409, message: '模拟保存失败' } })
    const line = legacyCart.find(line => line.lineId === lineId)
    if (method === 'DELETE') legacyCart = legacyCart.filter(line => line.lineId !== lineId)
    else line.qty = quantity
    return route.fulfill({ json: { code: 200, data: method === 'DELETE' ? null : line } })
  })
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /旧业务一部.*94 件商品/ }).click()
  await page.getByRole('button', { name: /VAR-OLD.*94/ }).click()
  const drawer = page.getByRole('dialog')
  const quantity = drawer.getByRole('spinbutton', { name: '商品数量' })
  assert.equal(await quantity.inputValue(), '94')
  await quantity.fill('1.5')
  await quantity.press('Enter')
  await drawer.getByRole('alert').getByText(/请输入/).waitFor()
  assert.equal(cartWrites.length, 0, '非法数量不得发送请求')

  await quantity.fill('50')
  await quantity.press('Enter')
  await drawer.getByRole('alert').getByText('模拟保存失败').waitFor()
  assert.equal(await quantity.inputValue(), '50', '保存失败保留输入以便重试')
  await page.getByRole('button', { name: /旧业务一部.*94 件商品/ }).waitFor()
  rejectCartWrite = false
  await drawer.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByRole('button', { name: /旧业务一部.*50 件商品/ }).waitFor()
  await drawer.getByRole('button', { name: '增加数量' }).click()
  await page.getByRole('button', { name: /旧业务一部.*51 件商品/ }).waitFor()
  await quantity.fill('0')
  await drawer.getByText('保存为 0 将移除这条商品清单记录。').waitFor()
  await quantity.press('Enter')
  await drawer.waitFor({ state: 'hidden' })
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.getByText('旧业务一部', { exact: true }).count(), 0)
  assert.deepEqual(cartWrites, [
    { method: 'DELETE', lineId: 'OLD-2', quantity: 0 },
    { method: 'DELETE', lineId: 'OLD-2', quantity: 0 },
    { method: 'PUT', lineId: 'OLD-1', quantity: 50 },
    { method: 'PUT', lineId: 'OLD-1', quantity: 51 },
    { method: 'DELETE', lineId: 'OLD-1', quantity: 0 },
  ])

  // 预览与下载都绑定点击时的确认版本，迟到的源楼层响应不能打开弹窗。
  await writePageState(['P1'], floorId)
  await writePageState(['P1'], otherFloorId)
  await context.route('**/api/v1/office/floors/*/proposal-confirmation', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)
    return route.fulfill({ json: { code: 200, data: {
      confirmationId: `CONFIRM-${id}`, canvasRevision: 3, confirmedAt: '2026-12-12T10:00:00', current: true,
    } } })
  })
  const previewPattern = '**/api/v1/office/projects/*/proposal/export-preview?*'
  const downloadPattern = '**/api/v1/office/projects/*/proposal/export?*'
  let releasePreview
  const delayedPreview = new Promise(resolve => { releasePreview = resolve })
  const exportCalls = []
  await context.route(previewPattern, async route => {
    const request = new URL(route.request().url())
    const id = request.pathname.split('/').at(-3)
    exportCalls.push(['preview', id, request.searchParams.get('confirmationId')])
    if (id === floorId) await delayedPreview
    return route.fulfill({ json: { code: 200, data: { total: 1999, groups: [{
      zoneName: id === floorId ? '一层清单' : '二层清单',
      rows: [{ productId: 'P1', name: P1.name, variant: P1.variant, qty: 1, price: 1999, subtotal: 1999 }],
      subtotal: 1999,
    }] } } })
  })
  await context.route(downloadPattern, route => {
    const request = new URL(route.request().url())
    exportCalls.push(['download', request.pathname.split('/').at(-3), request.searchParams.get('confirmationId')])
    return route.fulfill({ contentType: 'text/csv', body: '二层清单,1999' })
  })
  try {
    await page.goto(url, { waitUntil: 'networkidle' })
    const exportButton = aside.getByRole('button', { name: '导出方案清单 CSV' })
    const started = page.waitForRequest(previewPattern)
    await exportButton.click()
    await started
    const floorSelect = page.getByTestId('proposal-floor-select')
    await floorSelect.click()
    await page.getByTestId('proposal-floor-option').filter({ hasText: '2F' }).click()
    await page.locator(`[data-testid="proposal-floor-select"][data-floor-id="${otherFloorId}"]`).waitFor()
    const staleResponse = page.waitForResponse(previewPattern)
    releasePreview()
    await (await staleResponse).finished()
    await page.waitForLoadState('networkidle')
    const csvDialog = page.getByTestId('proposal-csv-export-dialog')
    assert.equal(await csvDialog.count(), 0, '切楼后不得显示迟到的来源楼层 CSV 预览')
    await exportButton.click()
    await csvDialog.getByText('二层清单', { exact: true }).waitFor()
    const downloaded = page.waitForEvent('download')
    await page.getByTestId('proposal-csv-export-confirm').click()
    await downloaded
    assert.deepEqual(exportCalls, [
      ['preview', floorId, `CONFIRM-${floorId}`],
      ['preview', otherFloorId, `CONFIRM-${otherFloorId}`],
      ['download', otherFloorId, `CONFIRM-${otherFloorId}`],
    ])
  } finally {
    releasePreview()
  }

  // 上海零点、返回前台和同楼层重新进入方案均重新核价；已确认的历史快照保持原值。
  await writePageState(['P1'])
  latestAnyRecord = null
  latestRecord = { ...baseRecord, lineCount: 1, lines: [{ ...baseLine, subtotal: 412.8, issue: null }] }
  let projectPrice = 1999
  let catalogReads = 0
  await context.route(catalogUrl, route => {
    catalogReads++
    return route.fulfill({ json: { code: 200, data: [{ ...P1, projectPriced: true, price: projectPrice }] } })
  })
  await page.clock.install({ time: new Date('2026-12-11T23:55:00+08:00') })
  await page.goto(url, { waitUntil: 'networkidle' })
  await reference.getByText('¥1,999', { exact: true }).waitFor()
  assert.equal(catalogReads, 1, '首次进入方案仅加载一次目录')
  projectPrice = null
  await page.clock.fastForward(5 * 60_000)
  await reference.getByText('待核价', { exact: true }).waitFor()
  assert.equal(catalogReads, 2, '上海零点应重新核价')
  assert.match(await aside.getByTestId('floor-quote-total').textContent(), /¥412\.80/)

  projectPrice = 1234
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  await reference.getByText('¥1,234', { exact: true }).waitFor()
  assert.equal(catalogReads, 3, '同一次返回前台只应发起一次核价')
  await context.route(catalogUrl, route => route.fulfill({ status: 503, json: { code: 503, data: null } }), { times: 1 })
  await page.evaluate(async floorId => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    await router.push({ path: '/proposal', query: { floorId, preview: '1' } })
    await router.push({ path: '/proposal', query: { floorId } })
  }, floorId)
  await reference.getByText('暂不可用', { exact: true }).waitFor()
  await aside.getByTestId('floor-quote-total').getByText('¥412.80', { exact: true }).waitFor()
  assert.doesNotMatch(await aside.innerText(), /¥1,234/, '刷新失败不能沿用之前的项目价')

  // 已打开的清单收到推送后静默重查当前楼层，断线重连时补查，预览模式不保留订阅。
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: {
    userId: 'MOCK-USER', username: 'test', displayName: '测试负责人', role: 'USER', workspaceType: 'DEALER',
  } } }))
  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super()
        this.url = url
        this.withCredentials = options.withCredentials
        window.priceSource = this
      }
      close() { this.closed = true }
    }
  })
  await page.reload({ waitUntil: 'networkidle' })
  await reference.getByText('¥1,234', { exact: true }).waitFor()
  const source = await page.evaluate(() => [window.priceSource.url, window.priceSource.withCredentials])
  assert.ok(source[0].endsWith('/api/v1/office/projects/' + projectId + '/price-events'))
  assert.equal(source[1], true)
  const beforePush = catalogReads
  projectPrice = 1500
  await page.evaluate(() => {
    window.priceSource.dispatchEvent(new MessageEvent('price-changed', { data: '1' }))
    window.priceSource.dispatchEvent(new MessageEvent('price-changed', { data: '1' }))
  })
  await reference.getByText('¥1,500', { exact: true }).waitFor()
  assert.equal(catalogReads, beforePush + 1)
  projectPrice = 1300
  await page.evaluate(() => window.priceSource.dispatchEvent(new Event('open')))
  await reference.getByText('¥1,300', { exact: true }).waitFor()
  assert.equal(catalogReads, beforePush + 2)
  await aside.getByTestId('floor-quote-total').getByText('¥412.80', { exact: true }).waitFor()
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({
    path: '/proposal', query: { floorId, preview: '1' },
  }), floorId)
  await page.waitForFunction(() => window.priceSource.closed)

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('全案清单 UI 通过：历史小计、SSE 更新与重连、跨日与前台核价、楼层切换、数量输入、失败重试、移除及 CSV 确认绑定。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
