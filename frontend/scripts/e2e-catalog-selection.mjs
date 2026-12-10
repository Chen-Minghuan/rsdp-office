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
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const floorId = 'OFFICE-PROJECT-001'
  const variantId = 'WG-1938-V001'
  const product = {
    id: variantId, rspuId: 'WG-1938', variantId, name: 'WG-1938 四脚访客椅',
    widthMm: 510, depthMm: 540, heightMm: 780, widthCm: 51, depthCm: 54, price: 1075,
    desc: '', variant: '胡桃木色', kind: 'chair', uses: ['RECEPTION'],
  }
  const imported = {
    rspuId: 'WG-1938', rspuCode: 'WG-1938', externalCode: 'WG-1938', productName: product.name,
    categoryPath: ['椅类'], colorPrimaryName: '胡桃木色', primaryImageUrl: null, retailPrice: 1075,
    status: 'active', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
  }
  const staffDesk = { ...imported, rspuId: 'STAFF-D', productName: '1.2米双人位职员台', categoryPath: ['办公家具'] }
  const localDesk = { id: 'LOCAL-D', name: '1.2米单人位职员台左', categoryCode: 'OF', factoryModel: 'D-1200' }
  const executiveDesk = { ...staffDesk, rspuId: 'EXEC-D', productName: '2.6米高管台右' }
  const localExecutiveDesk = { ...localDesk, id: 'LOCAL-E', name: '3米高管台左' }
  const detail = {
    ...imported, description: '测试商品', sourceChannel: 'SHARED', ownerFactoryCode: null,
    sourceFactoryName: null, deletedAt: null, images: [],
    variants: [{
      variantId, displayName: '胡桃木色', sizeCode: '510×540×780', sizeText: '510×540×780',
      dimensions: '510×540×780', dimensionsText: '510×540×780', widthMm: 510,
      packageCount: 1, packageVolumeCbm: null, grossWeight: null,
      colorCode: 'WALNUT', colorText: '胡桃木色', materialCode: 'WOOD', materialText: '实木',
      status: 'active', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    }],
  }
  const otherVariantId = 'WG-1938-V002'
  detail.variants.push({ ...detail.variants[0], variantId: otherVariantId, displayName: '另一规格' })
  const local = { id: 'LOCAL-CHAIR', name: '本地访客椅', categoryCode: '椅类', factoryModel: 'OFFICE-C1' }
  const localVariantId = 'LOCAL-CHAIR-V2'
  const localCandidateProduct = { ...product, id: 'OFFICE-LOCAL-' + localVariantId,
    rspuId: 'OFFICE-LOCAL-' + local.id, variantId: localVariantId, name: local.name, price: 0 }
  let showShared = true
  let pauseNextDraft = false
  let releaseDraft
  const draftGate = new Promise(resolve => { releaseDraft = resolve })
  const candidate = { product, tier: 'CLOSE', fitRatio: 0.98, relevanceScore: 98, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类四脚结构' }
  let saved
  let selectionRequest
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond([{
      projectId: floorId, name: '选品导航测试项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], referenceImages: [],
      floors: [{ projectId: floorId, floorId, name: '默认楼层', sortOrder: 1 }],
    }])
    if (path === '/api/v1/office/workspace/shared-catalog') {
      if (request.method() === 'PUT') showShared = request.postDataJSON().enabled
      return respond({ workspaceEnabled: showShared, dealer: true, effectiveVisible: showShared })
    }
    if (path === `/api/v1/office/projects/${floorId}/canvas`) {
      if (request.method() === 'PUT') {
        saved = request.postDataJSON()
        if (pauseNextDraft) {
          pauseNextDraft = false
          await draftGate
        }
        return respond(saved)
      }
      return respond(saved)
    }
    if (path === '/api/v1/products/STAFF-D') return respond({ ...detail, ...staffDesk })
    if (path === '/api/v1/products/WG-1938') return respond(detail)
    if (path === '/api/v1/office/products') return respond(showShared ? [product] : [localCandidateProduct])
    if (path === '/api/v1/office/local-products/LOCAL-CHAIR') {
      return respond({ product: local, variants: [
        { id: 'LOCAL-CHAIR-V1', name: '本地规格 1', widthMm: 500, depthMm: 540, heightMm: 780 },
        { id: localVariantId, name: '本地规格 2', widthMm: 510, depthMm: 540, heightMm: 780 },
      ], images: [], canWrite: false })
    }
    if (path === '/api/v1/products/browse/facets') return respond({ localCategories: showShared ? [] : ['椅类'],
      sharedCategories: showShared ? ['椅类', '办公家具', '家具 / 桌子'] : [], colors: ['胡桃木色'], sharedUnavailable: false, advanced: { groups: {} } })
    if (path === '/api/v1/products/browse/suggestions') {
      const query = new URL(request.url()).searchParams
      const executive = query.get('search') === '高管桌'
      const names = [executive ? localExecutiveDesk.name : localDesk.name]
      if (showShared && query.get('includeShared') === 'true') names.push(executive ? executiveDesk.productName : staffDesk.productName)
      return respond(names)
    }
    if (path === '/api/v1/products/browse') {
      const query = new URL(request.url()).searchParams
      if (['职员桌', '员工桌', '高管桌'].includes(query.get('search')) && !query.get('category')) {
        const executive = query.get('search') === '高管桌'
        const rows = [{ local: executive ? localExecutiveDesk : localDesk, shared: null }]
        if (showShared) rows.push({ local: null, shared: executive ? executiveDesk : staffDesk })
        return respond({ rows, total: rows.length, catalogTotal: 4, localTotal: 1, canManageLocal: false, sharedUnavailable: false })
      }
      const rows = showShared ? [{ local: null, shared: imported }]
        : !query.get('status') && !query.get('category')?.startsWith('shared:') ? [{ local, shared: null }] : []
      return respond({ rows, total: rows.length, catalogTotal: 1,
        localTotal: showShared ? 0 : 1, canManageLocal: false, sharedUnavailable: false })
    }
    if (path === `/api/v1/office/projects/${floorId}/module-products`) {
      const body = request.postDataJSON()
      selectionRequest = body
      const matchProduct = body.productId === localCandidateProduct.id ? localCandidateProduct
      : { ...product, id: body.productId, variantId: body.productId }
    const match = { ...candidate, product: matchProduct }
      for (const item of saved.objects) {
        if (!body.targetIds.includes(item.id)) continue
        item.productId = body.productId
        item.productSelection = { ...match, cartLineId: `module-${item.id}`, sourceCanvasRevision: saved.revision }
      }
      const cartItems = body.targetIds.map(id => ({ lineId: `module-${id}`, projectId: floorId, zoneId: body.zoneId, zoneName: '门厅', productId: body.productId, qty: 1 }))
      saved.revision++
      return respond({ canvas: saved, cartItems, match })
    }
    return respond([])
  })

  // 直接打开商品库：没有选品上下文，底部栏不应出现。
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  assert.equal(await page.getByTestId('catalog-selection-tray').count(), 0, '直接进入商品库不显示底部选品栏')

  const ordinarySearch = page.getByRole('searchbox', { name: '搜索商品名称或编码' })
  await ordinarySearch.fill('职员桌')
  await page.getByRole('listbox').waitFor()
  await ordinarySearch.press('Enter')
  await page.getByTestId('product-card-STAFF-D').waitFor()
  assert.equal(await ordinarySearch.inputValue(), '职员桌')
  assert.equal(await page.getByTestId('product-card-WG-1938').count(), 0)

  await ordinarySearch.fill('高管桌')
  await page.getByRole('option', { name: executiveDesk.productName }).waitFor()
  await ordinarySearch.press('Enter')
  await page.getByTestId('product-card-EXEC-D').waitFor()
  await page.getByText(localExecutiveDesk.name, { exact: true }).waitFor()
  assert.equal(await ordinarySearch.inputValue(), '高管桌')

  await page.goto(`${baseUrl}/canvas?floorId=${floorId}`, { waitUntil: 'networkidle' })
  saved = await page.evaluate(floor => {
    const key = `rsdp-office-v01:MOCK-USER:${floor}`
    const state = JSON.parse(localStorage.getItem(key) || '{}')
    const chairModule = { id: 'chair-module', name: '四脚访客椅', category: '椅类', kind: 'chair', widthMm: 510, depthMm: 540, heightMm: 780, glyphTemplateId: 'chair-office', custom: true }
    const deskModule = { id: 'desk-module', name: '职员直线桌', category: '职员桌', kind: 'desk', widthMm: 1200, depthMm: 600, glyphTemplateId: 'desk-straight', custom: true }
    const executiveModule = { id: 'executive-module', name: '高管直线桌', category: '高管桌', kind: 'desk', widthMm: 2000, depthMm: 800, glyphTemplateId: 'desk-straight', custom: true }
    const meetingModule = { id: 'meeting-module', name: '八席矩形会议桌', category: '会议与洽谈', kind: 'table', widthMm: 2400, depthMm: 1100, glyphTemplateId: 'table-conference-rect', custom: true }
    const receptionModule = { id: 'reception-module', name: '前台工位', category: '前台', kind: 'counter', widthMm: 1000, depthMm: 600, glyphTemplateId: 'counter-straight', custom: true }
    state.objects = [
      { id: 'Z', kind: 'zone', x: 0, y: 0, w: 5000, h: 4500, name: '门厅', zoneType: 'RECEPTION', seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[0,0],[5000,0],[5000,4500],[0,4500]] },
      { id: 'C1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'chair-office', label: '四脚访客椅', moduleSnapshot: chairModule, x: 500, y: 500, w: 510, h: 540, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'C2', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'chair-office', label: '四脚访客椅', moduleSnapshot: chairModule, x: 1500, y: 500, w: 510, h: 540, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'D1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-straight', label: '职员直线桌', moduleSnapshot: deskModule, x: 500, y: 2200, w: 1200, h: 600, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'G1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-executive', label: '高管直线桌', moduleSnapshot: executiveModule, x: 2600, y: 2200, w: 2000, h: 800, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'X1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'counter-straight', label: '前台工位', moduleSnapshot: receptionModule, x: 2600, y: 800, w: 1000, h: 600, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'T1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'table-conference-rect', label: '八席矩形会议桌', moduleSnapshot: meetingModule, x: 500, y: 3000, w: 2400, h: 1100, rotation: 0, productId: '', layoutConfirmed: false },
    ]
    state.canvasRevision = 3
    state.canvasMode = 'design'
    state.designZoneId = 'Z'
    state.cart = []
    state.floorPlan = null
    state.spaceTemplate = null
    localStorage.setItem(key, JSON.stringify(state))
    return { projectId: floor, objects: state.objects, files: [], revision: 3, schemeToken: null, mode: 'design', designZoneId: 'Z', blank: false }
  }, floorId)
  await page.goto(`${baseUrl}/canvas?mode=design&view=products&floorId=${floorId}&zoneId=Z`, { waitUntil: 'networkidle' })

  const strip = page.getByTestId('canvas-furniture-strip')
  await strip.waitFor()
  assert.equal(await page.getByTestId('catalog-select-for').count(), 0, '不再保留每个槽位的去选品')
  assert.equal(await page.getByTestId('catalog-selection-action').count(), 1, '只保留一个全局去选品按钮')
  const action = page.getByTestId('catalog-selection-action')
  assert.equal(await action.isDisabled(), true, '排版未确认时不能去选品')
  await page.getByTestId('catalog-selection-gate').waitFor()
  assert.match(await page.getByTestId('catalog-selection-gate').textContent(), /排版尚未确认/)
  assert.equal(new URL(page.url()).pathname, '/canvas')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.forEach(object => { if (object.kind === 'furniture') object.layoutConfirmed = true })
    store.saveLocal()
  })
  // 直接改 store 不产生保存请求；同步 mock 的已存画布和本地草稿，整页刷新后仍按已确认排版读取。
  saved.objects.forEach(object => { if (object.kind === 'furniture') object.layoutConfirmed = true })
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="catalog-selection-action"]')
    return button instanceof HTMLButtonElement && !button.disabled
  })
  assert.equal(await page.getByTestId('catalog-selection-gate').count(), 0, '确认排版后解除限制')
  await action.click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C1,C2', '第一次去选品按底部栏顺序落到第一个位置')
  assert.equal(new URL(page.url()).searchParams.get('category'), '椅类')

  const tray = page.getByTestId('catalog-selection-tray')
  await tray.waitFor()
  assert.match(await tray.textContent(), /四脚访客椅/)
  assert.match(await tray.textContent(), /已选 0\/5 个位置/)
  await page.waitForFunction(() => {
    const select = document.querySelector('select[aria-label="筛选产品分类"]')
    return select instanceof HTMLSelectElement && select.value === 'shared:椅类'
  })
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).inputValue(), 'shared:椅类')
  assert.equal(await page.getByRole('combobox', { name: '筛选商品状态' }).count(), 0)

  // 商品库底部栏点击其他位置：切换品类筛选。
  await page.getByTestId('catalog-selection-slot-D1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'D1')
  assert.equal(new URL(page.url()).searchParams.get('search'), '职员桌')
  const deskSearch = page.getByRole('searchbox', { name: '搜索商品名称或编码' })
  await page.getByText(localDesk.name, { exact: true }).first().waitFor()
  await page.getByTestId('product-card-STAFF-D').waitFor()
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).inputValue(), '')
  assert.equal(await deskSearch.inputValue(), '职员桌')
  assert.equal(await page.getByTestId('catalog-selection-category-fallback').count(), 0)
  assert.equal(await page.getByTestId('product-card-WG-1938').count(), 0)
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('product-card-STAFF-D').waitFor()
  await deskSearch.fill('员工桌')
  await deskSearch.press('Enter')
  await page.waitForURL(url => url.searchParams.get('search') === '员工桌')
  await page.getByTestId('product-card-STAFF-D').click()
  await page.waitForURL(url => url.pathname === '/products/STAFF-D' && url.searchParams.get('targetIds') === 'D1')
  await page.getByRole('link', { name: '返回商品库' }).first().click()
  await page.waitForURL(url => url.pathname === '/products' && url.searchParams.get('search') === '员工桌')
  await page.getByTestId('product-card-STAFF-D').waitFor()
  assert.equal(await deskSearch.inputValue(), '员工桌')
  const legacyDesk = new URL(page.url())
  legacyDesk.searchParams.delete('search')
  legacyDesk.searchParams.set('category', '职员桌')
  await page.goto(legacyDesk.href, { waitUntil: 'networkidle' })
  await page.getByTestId('product-card-STAFF-D').waitFor()
  assert.equal(await deskSearch.inputValue(), '职员桌')
  await page.getByRole('button', { name: '清空条件' }).click()
  await page.waitForURL(url => !url.searchParams.has('category') && !url.searchParams.has('search'))
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await deskSearch.inputValue(), '')
  await page.getByTestId('product-card-WG-1938').waitFor()
  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'C1,C2')

  await page.getByTestId('catalog-selection-slot-G1').click()
  await page.waitForURL(url => url.searchParams.get('targetIds') === 'G1' && url.searchParams.get('search') === '高管桌')
  await page.getByTestId('product-card-EXEC-D').waitFor()
  await page.getByText(localExecutiveDesk.name, { exact: true }).waitFor()
  assert.equal(await deskSearch.inputValue(), '高管桌')
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).inputValue(), '')
  assert.equal(await page.getByTestId('catalog-selection-category-fallback').count(), 0)
  assert.equal(await page.getByTestId('product-card-WG-1938').count(), 0)
  const legacyExecutive = new URL(page.url())
  legacyExecutive.searchParams.delete('search')
  legacyExecutive.searchParams.set('category', '高管桌')
  await page.goto(legacyExecutive.href, { waitUntil: 'networkidle' })
  await page.getByTestId('product-card-EXEC-D').waitFor()
  assert.equal(await deskSearch.inputValue(), '高管桌')
  assert.equal(await page.getByTestId('catalog-selection-category-fallback').count(), 0)

  // 会议桌应匹配公共库的通用桌子分类，而不是清空分类显示全部商品。
  await page.getByTestId('catalog-selection-slot-T1').click()
  await page.waitForURL(url => url.searchParams.get('targetIds') === 'T1')
  assert.equal(new URL(page.url()).searchParams.get('category'), '会议与洽谈')
  await page.waitForFunction(() => {
    const select = document.querySelector('select[aria-label="筛选产品分类"]')
    return select instanceof HTMLSelectElement && select.value === 'shared:家具 / 桌子'
  })
  assert.equal(await page.getByTestId('catalog-selection-category-fallback').count(), 0)

  // 没有对应品类的槽位不拿家具名当搜索词，保留当前可浏览商品。
  await page.getByTestId('catalog-selection-slot-X1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'X1')
  await page.getByTestId('catalog-selection-category-fallback').waitFor()
  assert.match(await page.getByTestId('catalog-selection-category-fallback').textContent(), /前台工位/)
  assert.equal(await page.getByRole('searchbox', { name: '搜索商品名称或编码' }).inputValue(), '')
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).inputValue(), '')
  await page.getByTestId('product-card-WG-1938').waitFor()

  // 分类未匹配只降级一次；刷新进入该上下文后，搜索 facets 也不能清空用户关键词。
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('catalog-selection-category-fallback').waitFor()
  const fallbackSearch = page.getByRole('searchbox', { name: '搜索商品名称或编码' })
  await fallbackSearch.fill('WG-1938')
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse'
      && new URL(response.url()).searchParams.get('search') === 'WG-1938'),
    fallbackSearch.press('Enter'),
  ])
  await page.waitForTimeout(250)
  assert.equal(await fallbackSearch.inputValue(), 'WG-1938', '分类 facets 刷新后仍保留用户搜索词')

  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'C1,C2')

  // 商品卡片仍然进入详情；详情页右下角可选择并填入当前槽位。
  await page.getByTestId('product-card-WG-1938').click()
  await page.waitForURL(url => url.pathname === '/products/WG-1938')
  const detailQuery = new URL(page.url()).searchParams
  assert.equal(detailQuery.get('selectFor'), '1')
  assert.equal(detailQuery.get('targetIds'), 'C1,C2')
  const chooseButton = page.getByTestId('catalog-select-product')
  await chooseButton.waitFor()
  assert.match(await chooseButton.textContent(), /选择该商品/)
  const specification = page.getByLabel('选择规格', { exact: true })
  assert.equal(await specification.inputValue(), variantId)
  pauseNextDraft = true
  const draftRequest = page.waitForRequest(request => request.method() === 'PUT' && new URL(request.url()).pathname.endsWith('/canvas'))
  await chooseButton.click()
  await draftRequest
  assert.equal(await specification.isDisabled(), true, '核验期间不能变更规格')
  await specification.evaluate((select, id) => {
    select.value = id
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }, otherVariantId)
  releaseDraft()

  await page.waitForURL(url => url.pathname === '/products')
  assert.deepEqual(selectionRequest.targetIds, ['C1', 'C2'])
  assert.equal(selectionRequest.applyToSameModules, true)
  assert.equal(selectionRequest.productId, variantId)
  assert.equal(selectionRequest.rspuId, 'WG-1938')
  const selectedSlot = page.getByTestId('catalog-selection-slot-C1')
  const selectedPrice = selectedSlot.getByTestId('catalog-selection-price')
  await selectedSlot.waitFor()
  await page.waitForFunction(() => {
    const slot = document.querySelector('[data-testid="catalog-selection-slot-C1"]')
    return !!slot && /WG-1938/.test(slot.textContent || '')
  })
  assert.match(await selectedSlot.textContent(), /WG-1938/)
  assert.equal((await selectedPrice.textContent())?.trim(), '¥1,075')
  assert.doesNotMatch(await selectedPrice.textContent(), /WG-1938|WG-1938-V001/, '价格行不再重复显示商品编码')
  // 快照与缓存价格冲突时取缓存价；后端去掉快照价格后仍使用缓存价。
  const livePrices = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const selected = store.objects.filter(item => item.id === 'C1' || item.id === 'C2')
    const price = () => document.querySelector('[data-testid="catalog-selection-slot-C1"] [data-testid="catalog-selection-price"]')?.textContent?.trim()
    for (const item of selected) item.productSelection.product.price = 1
    await new Promise(resolve => setTimeout(resolve, 0))
    const conflictingSnapshot = price()
    for (const item of selected) delete item.productSelection.product.price
    await new Promise(resolve => setTimeout(resolve, 0))
    return { conflictingSnapshot, missingSnapshot: price() }
  })
  assert.deepEqual(livePrices, { conflictingSnapshot: '¥1,075', missingSnapshot: '¥1,075' })
  assert.match(await tray.textContent(), /已选 1\/5 个位置/)

  // 同一页面关闭和重开公共库，槽位按新目录显示价格，已选状态仍保留。
  const sharedCatalogSwitch = page.getByRole('switch', { name: '公共库' })
  await sharedCatalogSwitch.click()
  await page.getByText('公共库已关闭，对整个工作区生效', { exact: true }).waitFor()
  await page.getByTestId('product-card-OFFICE-LOCAL-' + local.id).waitFor()
  assert.equal((await selectedPrice.textContent())?.trim(), '待报价', '关库后不再显示旧公共目录价格')
  assert.match(await tray.textContent(), /已选 1\/5 个位置/)
  await sharedCatalogSwitch.click()
  await page.getByText('公共库已开启，对整个工作区生效', { exact: true }).waitFor()
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="catalog-selection-slot-C1"] [data-testid="catalog-selection-price"]')?.textContent?.trim() === '¥1,075')

  const final = await page.evaluate(floor => JSON.parse(localStorage.getItem(`rsdp-office-v01:MOCK-USER:${floor}`)), floorId)
  assert.deepEqual(final.objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.x, item.y, item.w, item.h, item.rotation]), saved.objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.x, item.y, item.w, item.h, item.rotation]))
  assert.deepEqual(final.objects.filter(item => item.kind === 'furniture' && item.productId === variantId).map(item => item.id), ['C1', 'C2'])
  assert.equal(final.objects.find(item => item.id === 'D1').productId, '', '非目标家具不得被绑定')
  assert.equal(final.cart.length, 2)

  // 同组角标：组号-子序号，单件组不标；画布单选家具提供「单独选品」入口。
  await page.goto(`${baseUrl}/canvas?mode=design&view=products&floorId=${floorId}&zoneId=Z`, { waitUntil: 'networkidle' })
  await page.getByTestId('canvas-furniture-strip').waitFor()
  assert.equal(await page.getByTestId('furniture-group-badge-C1').textContent(), '1-1', '同组第一把角标为组号-子序号')
  assert.equal(await page.getByTestId('furniture-group-badge-C2').textContent(), '1-2')
  assert.equal(await page.getByTestId('furniture-group-badge-D1').count(), 0, '单件组不显示角标')
  await page.getByTestId('furniture-strip-item-C1').hover()
  const canvasDetails = page.getByTestId('catalog-selection-items-C1')
  await canvasDetails.waitFor()
  assert.match(await page.getByTestId('catalog-selection-item-C2').textContent(), /1-2/, '画布底部槽位展示子项明细')
  await page.getByTestId('catalog-selection-item-C2').click()
  const canvasSingleEntry = page.getByTestId('single-furniture-selection')
  await canvasSingleEntry.waitFor()
  assert.match(await canvasSingleEntry.getAttribute('title'), /1-2/, '画布模式点击子项选中该件家具')
  assert.equal(await page.locator('.scheme-board-footer').count(), 0, '商品栏下方不再保留独立提示与操作行')
  assert.equal(await page.getByText('点击画布家具查看已选商品', { exact: true }).count(), 0, '独立行左侧提示已移除')
  const canvasTrayBox = await page.getByTestId('canvas-furniture-strip').boundingBox()
  const catalogActionBox = await page.getByTestId('catalog-selection-action').boundingBox()
  const copyButtonBox = await page.getByRole('button', { name: '复制选品', exact: true }).boundingBox()
  const pasteButtonBox = await page.getByRole('button', { name: '粘贴选品', exact: true }).boundingBox()
  assert.equal(await page.getByTestId('canvas-selection-actions').count(), 1, '复制粘贴操作收纳在商品栏右侧')
  assert.ok(canvasTrayBox && catalogActionBox && copyButtonBox && pasteButtonBox
    && copyButtonBox.y >= catalogActionBox.y + catalogActionBox.height
    && copyButtonBox.x >= catalogActionBox.x - 1
    && pasteButtonBox.x + pasteButtonBox.width <= catalogActionBox.x + catalogActionBox.width + 1
    && copyButtonBox.y + copyButtonBox.height <= canvasTrayBox.y + canvasTrayBox.height + 1,
  '复制/粘贴位于去选品下方且不占独立行')
  await page.locator('[data-id="C2"]').click()
  const singleEntry = page.getByTestId('single-furniture-selection')
  await singleEntry.waitFor()
  const canvasTrayAfterSelection = await page.getByTestId('canvas-furniture-strip').boundingBox()
  assert.ok(canvasTrayBox && canvasTrayAfterSelection && Math.abs(canvasTrayAfterSelection.height - canvasTrayBox.height) <= 1,
    '单独选品入口出现时不改变底部栏高度，避免单击被误判为拖动')
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="single-furniture-selection"]')
    return button instanceof HTMLButtonElement && !button.disabled
  })
  assert.equal(await singleEntry.isDisabled(), false)
  await singleEntry.click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C2', '单独选品只带当前这一把')
  await tray.waitFor()
  assert.equal(await page.getByTestId('catalog-selection-slot-C1').getAttribute('aria-pressed'), 'true', '单件 targetIds 也能定位到所属槽位')

  // 去选品优先进入当前选中的底部位置；取消选中后回退到第一个未选位置。
  const canvasUrl = `${baseUrl}/canvas?mode=design&view=products&floorId=${floorId}&zoneId=Z`
  const actionReady = () => page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="catalog-selection-action"]')
    return button instanceof HTMLButtonElement && !button.disabled
  })
  await page.goto(canvasUrl, { waitUntil: 'networkidle' })
  await page.getByTestId('canvas-furniture-strip').waitFor()
  await actionReady()
  await page.getByTestId('furniture-strip-item-T1').click()
  assert.equal(await page.getByTestId('furniture-strip-item-T1').getAttribute('aria-pressed'), 'true')
  await page.getByTestId('catalog-selection-action').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'T1', '选中会议桌位置后去选品应优先进入该位置')
  assert.equal(new URL(page.url()).searchParams.get('category'), '会议与洽谈')

  await page.goto(canvasUrl, { waitUntil: 'networkidle' })
  await page.getByTestId('canvas-furniture-strip').waitFor()
  await actionReady()
  await page.getByTestId('furniture-strip-item-T1').click()
  await page.waitForTimeout(500) // 避免两次点击被识别为双击替换
  await page.getByTestId('furniture-strip-item-T1').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="furniture-strip-item-T1"]')?.getAttribute('aria-pressed') === 'false')
  assert.equal(await page.getByTestId('furniture-strip-item-T1').getAttribute('aria-pressed'), 'false')
  await page.getByTestId('catalog-selection-action').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'D1', '取消选中后回退到第一个未选位置')

  await page.goto(canvasUrl, { waitUntil: 'networkidle' })
  await page.getByTestId('canvas-furniture-strip').waitFor()
  await actionReady()
  await page.getByTestId('furniture-strip-item-C1').click()
  await page.getByTestId('catalog-selection-action').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C1,C2', '选中已选位置去选品进入整组')
  assert.equal(new URL(page.url()).searchParams.get('category'), '椅类')

  // 悬停子项点击后底部卡片切换展示该子项，且去选品只带这一件。
  await page.goto(canvasUrl, { waitUntil: 'networkidle' })
  await page.getByTestId('canvas-furniture-strip').waitFor()
  await actionReady()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const c2 = store.objects.find(object => object.id === 'C2')
    c2.productId = ''
    c2.productSelection = null
  })
  const stripC1 = page.getByTestId('furniture-strip-item-C1')
  assert.match(await stripC1.textContent(), /WG-1938/)
  await stripC1.hover()
  await page.getByTestId('catalog-selection-item-C2').click()
  await page.waitForFunction(() => !/WG-1938/.test(document.querySelector('[data-testid="furniture-strip-item-C1"]')?.textContent || ''))
  assert.match(await stripC1.textContent(), /待选品/, '点击子项后卡片切换展示该子项')
  assert.equal(await stripC1.getAttribute('aria-pressed'), 'true', '组内单件选中仍高亮所属位置')
  await page.getByTestId('catalog-selection-action').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C2', '组内单件选中后去选品只带该件')
  assert.equal(new URL(page.url()).searchParams.get('category'), '椅类')

  // 部分已选：去选品落到该组且只带未选家具，提交不覆盖已选。
  await page.goto(`${baseUrl}/canvas?mode=design&view=products&floorId=${floorId}&zoneId=Z`, { waitUntil: 'networkidle' })
  await page.getByTestId('canvas-furniture-strip').waitFor()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const c2 = store.objects.find(object => object.id === 'C2')
    c2.productId = ''
    c2.productSelection = null
  })
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="catalog-selection-action"]')
    return button instanceof HTMLButtonElement && !button.disabled
  })
  await page.getByTestId('catalog-selection-action').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C2', '部分已选的组不再被跳过，且只带未选家具')
  await page.waitForFunction(() => {
    const slot = document.querySelector('[data-testid="catalog-selection-slot-C1"]')
    return !!slot && /已选 1\/2 件/.test(slot.textContent || '')
  })
  assert.match(await tray.textContent(), /已选 0\/5 个位置/, '部分已选的槽位不计入已选位置')
  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.getByTestId('product-card-WG-1938').waitFor()
  await page.getByTestId('product-card-WG-1938').click()
  await page.waitForURL(url => url.pathname === '/products/WG-1938')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C2', '商品库点击部分已选槽位仍是补选')
  await page.getByTestId('catalog-apply-scope').waitFor()
  assert.equal(await page.getByTestId('catalog-apply-scope-single').isChecked(), true, '单件目标默认仅换此把')
  assert.equal(await page.getByTestId('catalog-single-target').inputValue(), 'C2')
  assert.match(await page.getByTestId('catalog-single-target').textContent(), /1-1（已选）/)
  assert.match(await page.getByTestId('catalog-single-target').textContent(), /1-2（未选）/)
  assert.match(await page.getByTestId('catalog-apply-scope').textContent(), /整组 2 件（全部替换，含已选）/, '单件进入时整组替换需显式选择')
  const c1Before = await page.evaluate(floor => JSON.parse(localStorage.getItem(`rsdp-office-v01:MOCK-USER:${floor}`)).objects.find(item => item.id === 'C1').productSelection, floorId)
  await page.getByTestId('catalog-select-product').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.deepEqual(selectionRequest.targetIds, ['C2'], '补选提交不包含已选家具')
  assert.equal(selectionRequest.moduleId, 'C2')
  assert.equal(selectionRequest.applyToSameModules, false)
  const c1After = await page.evaluate(floor => JSON.parse(localStorage.getItem(`rsdp-office-v01:MOCK-USER:${floor}`)).objects.find(item => item.id === 'C1').productSelection, floorId)
  assert.deepEqual(c1After, c1Before, '已选家具的原选品不被覆盖')
  await page.waitForFunction(() => /已选 1\/5 个位置/.test(document.querySelector('[data-testid="catalog-selection-tray"]')?.textContent || ''))

  // 全已选：详情页「整组替换 / 仅换此把」。
  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'C1,C2')
  await page.getByTestId('product-card-WG-1938').click()
  await page.waitForURL(url => url.pathname === '/products/WG-1938')
  await page.getByTestId('catalog-apply-scope').waitFor()
  assert.equal(await page.getByTestId('catalog-apply-scope-group').isChecked(), true, '整组目标默认整组替换')
  assert.match(await page.getByTestId('catalog-apply-scope').textContent(), /整组 2 件（全部替换，含已选）/)
  await page.getByTestId('catalog-apply-scope-single').check()
  await page.getByTestId('catalog-single-target').selectOption('C1')
  await page.getByTestId('catalog-select-product').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.deepEqual(selectionRequest.targetIds, ['C1'], '仅换此把只绑定选中的子项')
  assert.equal(selectionRequest.moduleId, 'C1')
  assert.equal(selectionRequest.applyToSameModules, false)
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C1', '返回商品库保持实际应用范围')
  await page.getByTestId('product-card-WG-1938').waitFor()
  await page.getByTestId('product-card-WG-1938').click()
  await page.waitForURL(url => url.pathname === '/products/WG-1938')
  await page.getByTestId('catalog-apply-scope').waitFor()
  assert.equal(await page.getByTestId('catalog-apply-scope-single').isChecked(), true, '单件返回后默认仅换此把')
  await page.getByTestId('catalog-apply-scope-group').check()
  await page.getByTestId('catalog-select-product').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.deepEqual(selectionRequest.targetIds, ['C1', 'C2'], '整组替换绑定整组')
  assert.equal(selectionRequest.applyToSameModules, true)
  // 关闭公共库时，槽位仍能用本地品类找到商品，并绑定无参考价的具体规格。
  showShared = false
  await page.goto(`${baseUrl}/products?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C2&category=椅类`)
  const localCard = page.getByTestId('product-card-OFFICE-LOCAL-' + local.id)
  await localCard.waitFor()
  const localBrowse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.get('category') === 'local:椅类'
  })
  await page.getByTestId('catalog-selection-slot-D1').click()
  await page.waitForURL(url => url.searchParams.get('targetIds') === 'D1')
  await page.getByTestId('catalog-selection-slot-C1').click()
  assert.equal(new URL((await localBrowse).url()).searchParams.get('status'), null)
  await localCard.click()
  await page.waitForURL(url => url.pathname === '/products/local/' + local.id)
  assert.equal(new URL(page.url()).searchParams.get('selectFor'), '1')
  await page.getByLabel('选择规格', { exact: true }).selectOption(localVariantId)
  await page.getByTestId('catalog-apply-scope-single').check()
  await page.getByTestId('catalog-single-target').selectOption('C2')
  await page.getByTestId('catalog-select-product').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(selectionRequest.productId, localCandidateProduct.id)
  assert.deepEqual(selectionRequest.targetIds, ['C2'])
  assert.equal(saved.objects.find(item => item.id === 'C1').productId, variantId)
  assert.equal(saved.objects.find(item => item.id === 'C2').productId, localCandidateProduct.id)
  const mixedSlot = page.getByTestId('catalog-selection-slot-C1')
  await mixedSlot.waitFor()
  await mixedSlot.hover()
  const itemDetails = page.getByTestId('catalog-selection-items-C1')
  await itemDetails.waitFor()
  assert.match(await page.getByTestId('catalog-selection-item-C1').textContent(), /1-1/)
  assert.match(await page.getByTestId('catalog-selection-item-C1').textContent(), /WG-1938 四脚访客椅/)
  assert.match(await page.getByTestId('catalog-selection-item-C1').textContent(), /¥1,075/)
  assert.match(await page.getByTestId('catalog-selection-item-C2').textContent(), /1-2/)
  assert.match(await page.getByTestId('catalog-selection-item-C2').textContent(), /本地访客椅/)
  assert.match(await page.getByTestId('catalog-selection-item-C2').textContent(), /待报价/)
  const detailsBox = await itemDetails.boundingBox()
  const mixedTrayBox = await tray.boundingBox()
  assert.ok(detailsBox && mixedTrayBox && detailsBox.y >= 0 && detailsBox.y + detailsBox.height <= mixedTrayBox.y,
    '子项弹层完整显示在底部栏上方')
  assert.notEqual(await itemDetails.evaluate(element => getComputedStyle(element).boxShadow), 'none', '子项弹层使用可见阴影')
  await itemDetails.hover()
  await page.waitForTimeout(200)
  assert.equal(await itemDetails.isVisible(), true, '鼠标移入弹层后保持展开')
  const targetBeforeDisplaySwitch = new URL(page.url()).searchParams.get('targetIds')
  await page.getByTestId('catalog-selection-item-C2').click()
  await itemDetails.waitFor({ state: 'detached' })
  await page.waitForFunction(() => {
    const slot = document.querySelector('[data-testid="catalog-selection-slot-C1"]')
    return !!slot && /本地访客椅/.test(slot.textContent || '')
  })
  assert.match(await mixedSlot.textContent(), /本地访客椅/)
  assert.match(await mixedSlot.textContent(), /待报价/)
  assert.doesNotMatch(await mixedSlot.textContent(), /WG-1938 四脚访客椅/)
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), targetBeforeDisplaySwitch, '切换展示子项不改变实际选品目标')
  await mixedSlot.hover()
  await page.getByTestId('catalog-selection-item-C1').click()
  await page.waitForFunction(() => {
    const slot = document.querySelector('[data-testid="catalog-selection-slot-C1"]')
    return !!slot && /WG-1938 四脚访客椅/.test(slot.textContent || '')
  })

  // 键盘无障碍：Tab 进入子项弹层、选中/Escape 关闭后焦点回到原卡片且不重开、Tab 离开最后一项跳到下一卡片。
  await page.getByTestId('catalog-selection-slot-D1').focus()
  await mixedSlot.focus()
  await itemDetails.waitFor()
  await page.keyboard.press('Tab')
  await page.waitForTimeout(200)
  assert.equal(await itemDetails.isVisible(), true, 'Tab 进入弹层后保持展开')
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'catalog-selection-item-C1', '首次 Tab 聚焦第一个子项')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'catalog-selection-item-C2', '再次 Tab 聚焦第二个子项')
  await page.keyboard.press('Enter')
  await itemDetails.waitFor({ state: 'detached' })
  await page.waitForFunction(() => /本地访客椅/.test(document.querySelector('[data-testid="catalog-selection-slot-C1"]')?.textContent || ''))
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'catalog-selection-slot-C1', '回车选中子项后焦点回到原卡片')
  await page.waitForTimeout(200)
  assert.equal(await itemDetails.count(), 0, '回到原卡片后弹层不会立即重开')

  await page.getByTestId('catalog-selection-slot-D1').focus()
  await mixedSlot.focus()
  await itemDetails.waitFor()
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'catalog-selection-item-C1')
  await page.keyboard.press('Escape')
  await itemDetails.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'catalog-selection-slot-C1', 'Escape 关闭弹层后焦点回到原卡片')
  await page.waitForTimeout(200)
  assert.equal(await itemDetails.count(), 0, 'Escape 关闭后弹层不会立即重开')

  await page.getByTestId('catalog-selection-slot-D1').focus()
  await mixedSlot.focus()
  await itemDetails.waitFor()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await itemDetails.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'catalog-selection-slot-D1', 'Tab 离开最后子项后跳到下一张卡片')

  // 恢复展示 C1，供后续快照价格断言验证。
  await mixedSlot.focus()
  await itemDetails.waitFor()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await itemDetails.waitFor({ state: 'detached' })
  await page.waitForFunction(() => /WG-1938 四脚访客椅/.test(document.querySelector('[data-testid="catalog-selection-slot-C1"]')?.textContent || ''))

  // 仅扩展展示数据为 10 件，验证八行上限与列表滚动，不触发新的商品绑定。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const source = store.objects.find(item => item.id === 'C2')
    for (let index = 3; index <= 10; index++) {
      store.objects.push({ ...source, id: `C${index}`,
        productSelection: source.productSelection ? { ...source.productSelection, cartLineId: `module-C${index}` } : null })
    }
  })
  await mixedSlot.hover()
  const itemList = page.getByTestId('catalog-selection-item-list-C1')
  await itemList.waitFor()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="catalog-selection-item-list-C1"] > li').length === 10)
  const listMetrics = await itemList.evaluate(list => {
    const rect = list.getBoundingClientRect()
    return {
      clientHeight: list.clientHeight,
      scrollHeight: list.scrollHeight,
      eighthVisible: list.children[7].getBoundingClientRect().bottom <= rect.bottom + 1,
      ninthBelow: list.children[8].getBoundingClientRect().top >= rect.bottom - 1,
    }
  })
  assert.equal(listMetrics.clientHeight, 544, '弹层列表最多展示八个子项')
  assert.ok(listMetrics.scrollHeight > listMetrics.clientHeight, '超过八个子项时出现滚动区域')
  assert.ok(listMetrics.eighthVisible && listMetrics.ninthBelow, '第八项完整可见且第九项位于滚动区域之后')
  await itemList.evaluate(list => { list.scrollTop = list.scrollHeight })
  await page.waitForFunction(() => document.querySelector('[data-testid="catalog-selection-item-list-C1"]').scrollTop > 0)
  const lastItemBox = await page.getByTestId('catalog-selection-item-C10').boundingBox()
  const listBox = await itemList.boundingBox()
  assert.ok(lastItemBox && listBox && lastItemBox.y + lastItemBox.height <= listBox.y + listBox.height + 1,
    '滚动后可以查看第十个子项')
  await page.mouse.move(20, 20)
  await itemDetails.waitFor({ state: 'detached' })
  await page.getByTestId('catalog-selection-slot-D1').hover()
  assert.equal(await page.getByTestId('catalog-selection-items-D1').count(), 0, '单子项位置不显示子项弹层')
  const fallbackPrices = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(item => item.id === 'C1').productSelection.product.price = 680
    await new Promise(resolve => setTimeout(resolve, 0))
    const snapshot = document.querySelector('[data-testid="catalog-selection-slot-C1"] [data-testid="catalog-selection-price"]')?.textContent?.trim()
    store.objects = store.objects.filter(item => item.id !== 'C1')
    await new Promise(resolve => setTimeout(resolve, 0))
    const local = document.querySelector('[data-testid="catalog-selection-slot-C2"] [data-testid="catalog-selection-price"]')?.textContent?.trim()
    return { snapshot, local }
  })
  assert.deepEqual(fallbackPrices, { snapshot: '¥680', local: '待报价' }, '公共商品退出缓存后回退快照，本地零价商品显示待报价')

  // 清空分类后进入详情，返回商品库不应恢复旧分类。
  await page.getByRole('combobox', { name: '筛选产品分类' }).selectOption('')
  await page.waitForFunction(() => !new URL(location.href).searchParams.has('category'))
  const localCardAfterClear = page.getByTestId('product-card-OFFICE-LOCAL-' + local.id)
  await localCardAfterClear.waitFor()
  await localCardAfterClear.click()
  await page.waitForURL(url => url.pathname === '/products/local/' + local.id)
  assert.equal(new URL(page.url()).searchParams.has('category'), false, '清空分类后详情不应携带旧分类')
  await page.getByRole('link', { name: '返回商品库' }).first().click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.has('category'), false, '返回商品库不应恢复旧分类')
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).inputValue(), '', '分类应保持清空')

  // 同组选中已经选品和待选品的两件家具，提交前明确提示会替换的数量。
  showShared = true
  const boundChair = saved.objects.find(item => item.id === 'C1')
  const unaffectedVariant = saved.objects.find(item => item.id === 'C2').productId
  assert.equal(boundChair.productId, variantId)
  const newChairId = 'C-MIXED'
  saved.objects.push({ ...boundChair, id: newChairId, x: 3650, y: 400, productId: '', productSelection: null })
  saved.revision++
  await page.goto(canvasUrl, { waitUntil: 'networkidle' })
  await actionReady()
  await page.locator('[data-id="C1"]').click()
  await page.locator(`[data-id="${newChairId}"]`).click({ modifiers: ['Shift'] })
  await page.getByTestId('catalog-selection-action').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), `C1,${newChairId}`)
  await page.getByTestId('product-card-WG-1938').click()
  await page.waitForURL(url => url.pathname === '/products/WG-1938')
  await page.getByText('本次 2 件（将替换 1 件已选商品）', { exact: true }).waitFor()
  await page.getByLabel('选择规格', { exact: true }).selectOption(otherVariantId)
  await page.getByTestId('catalog-select-product').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.deepEqual(selectionRequest.targetIds, ['C1', newChairId], '只应用到已明确选中的两件家具')
  assert.equal(saved.objects.find(item => item.id === 'C1').productId, otherVariantId)
  assert.equal(saved.objects.find(item => item.id === newChairId).productId, otherVariantId)
  assert.equal(saved.objects.find(item => item.id === 'C2').productId, unaffectedVariant, '同组未选中的家具保持原选品')

  assert.deepEqual(errors, [], `页面不应有运行错误：${errors.join('; ')}`)
  console.log('选品底部栏通过：直接进库不显示、全局去选品按序落位、槽位切换品类、详情选择回填且几何不变；同组角标、子项单独选品、部分已选只补选未选且不覆盖已选、整组替换/仅换此把、核验期间锁定规格、关库后绑定本地商品、多子项悬停明细、点击切换底部卡展示、八项滚动与弹层阴影。全部 API 模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
}
