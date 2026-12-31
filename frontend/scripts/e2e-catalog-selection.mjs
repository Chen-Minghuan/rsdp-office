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
  const selectionSearchRequests = []
  const variantId = 'WG-1938-V001'
  const product = {
    id: variantId, rspuId: 'WG-1938', variantId, name: 'WG-1938 四脚访客椅',
    colorPrimaryName: '胡桃木色', imageUrl: '/api/v1/images/chair',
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
      retailPrice: 1075,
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
  let pauseNextSelection = false
  let releaseSelection
  let selectionGate = new Promise(resolve => { releaseSelection = resolve })
  let failNextRecommendation = false
  let failNextFacets = false
  let pauseNextFacets = false
  let facetsGate = Promise.resolve()
  let failNextSmartSearch = false
  let overrideRecommendationCandidates = null
  let rejectSelectionMessage = ''
  let pauseNextRecommendation = false
  let recommendationGate = Promise.resolve()
  let releaseRecommendation = () => {}
  let onRecommendationStarted = () => {}
  const candidate = { product, tier: 'CLOSE', fitRatio: 0.98, relevanceScore: 98, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类四脚结构' }
  let saved
  const savedBundles = []
  let selectionRequest
  let recommendationRequests = 0
  let canvasWrites = 0
  let rejectCanvasWrites = false
  let rejectCanvasReads = false
  let expiredImageRequests = 0
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/products/capabilities') return respond({ managed: false })
    if (path === '/api/v1/office/product-bundles' && request.method() === 'GET') return respond(savedBundles)
    if (/^\/api\/v1\/office\/product-bundles\/[^/]+$/.test(path) && request.method() === 'PUT') {
      const body = request.postDataJSON()
      const bundle = { bundleId: path.split('/').at(-1), name: body.name, revision: (body.revision || 0) + 1,
        items: (body.items || []).map(item => ({ ...item, name: product.name, variant: '胡桃木色' })) }
      const bundleIndex = savedBundles.findIndex(row => row.bundleId === bundle.bundleId)
      if (bundleIndex >= 0) savedBundles[bundleIndex] = bundle
      else savedBundles.push(bundle)
      return respond(bundle)
    }
    if (path === '/api/v1/images/expired' || path === '/api/v1/office/local-products/images/expired') {
      expiredImageRequests++
      return route.fulfill({ json: { code: 404, message: '图片不存在', data: null } })
    }
    if (path === '/api/v1/images/chair' || path === '/api/v1/office/local-products/images/reference') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16"/></svg>' })
    }
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond([{
      projectId: floorId, name: '选品导航测试项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
      floors: [{ projectId: floorId, floorId, name: '默认楼层', sortOrder: 1 }],
    }])
    if (path === '/api/v1/office/workspace/shared-catalog') {
      if (request.method() === 'PUT') showShared = request.postDataJSON().enabled
      return respond({ workspaceEnabled: showShared, dealer: true, effectiveVisible: showShared })
    }
    if (path === `/api/v1/office/projects/${floorId}/canvas`) {
      if (request.method() === 'PUT') {
        canvasWrites++
        if (rejectCanvasWrites) return respond(null, 403)
        saved = request.postDataJSON()
        return respond(saved)
      }
      if (rejectCanvasReads) return respond(null, 503)
      return respond(saved)
    }
    if (path === '/api/v1/products/STAFF-D') return respond({ ...detail, ...staffDesk })
    if (path === '/api/v1/products/WG-1938') return respond(detail)
    if (path === '/api/v1/office/products') return respond(showShared ? [product] : [localCandidateProduct])
    if (path === `/api/v1/office/projects/${floorId}/module-recommendations` && request.method() === 'POST') {
      recommendationRequests++
      if (failNextRecommendation) {
        failNextRecommendation = false
        return respond(null, 503)
      }
      if (pauseNextRecommendation) {
        pauseNextRecommendation = false
        onRecommendationStarted()
        await recommendationGate
      }
      const body = request.postDataJSON()
      // 框式推荐：每个家具只返回该家具适配的候选。这里以办公椅/访客椅的公共 WG-1938
      // 和本地 LOCAL-CHAIR-V2 为代表，其它家具返回空集合。
      const moduleId = body.moduleId
      const chairCandidates = overrideRecommendationCandidates
        ? overrideRecommendationCandidates
        : moduleId === 'C1' || moduleId === 'C2'
          ? showShared
            ? [{ product, tier: 'CLOSE', fitRatio: 1, relevanceScore: 98, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类 · 商品分类' }]
            : [{ product: localCandidateProduct, tier: 'CLOSE', fitRatio: 1, relevanceScore: 98, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类 · 商品分类' }]
          : []
      return respond({
        moduleId,
        zoneId: body.zoneId,
        canvasRevision: body.canvasRevision,
        widthMm: 510,
        depthMm: 540,
        targetCategory: '访客椅',
        sameModuleCount: 2,
        missingDimensions: 0,
        eligibleVariantCount: chairCandidates.length,
        candidates: chairCandidates,
      })
    }
    if (path === '/api/v1/office/local-products/LOCAL-CHAIR') {
      return respond({ product: local, variants: [
        { id: 'LOCAL-CHAIR-V1', name: '本地规格 1', widthMm: 500, depthMm: 540, heightMm: 780 },
        { id: localVariantId, name: '本地规格 2', widthMm: 510, depthMm: 540, heightMm: 780 },
      ], images: [], canWrite: false })
    }
    if (path === '/api/v1/products/browse/search' && request.method() === 'POST') {
      if (failNextSmartSearch) {
        failNextSmartSearch = false
        return respond(null, 503)
      }
      return respond({ searchId: 'SMART-SEARCH-1', keywordOnly: false })
    }
    if (path === '/api/v1/products/browse/facets') {
      if (pauseNextFacets) {
        pauseNextFacets = false
        await facetsGate
      }
      if (failNextFacets) {
        failNextFacets = false
        return route.fulfill({ json: { code: 503, message: '筛选服务暂不可用', data: null } })
      }
      return respond({ localCategories: showShared ? [] : ['椅类'],
        sharedCategories: showShared ? ['椅类', '办公家具', '家具 / 桌子'] : [], colors: ['胡桃木色'],
        sharedUnavailable: false, advanced: { groups: { levels: [{ code: 'A', label: 'A级' }] } } })
    }
    if (path === '/api/v1/products/browse/suggestions') {
      const query = new URL(request.url()).searchParams
      const executive = query.get('search') === '高管桌'
      const names = [executive ? localExecutiveDesk.name : localDesk.name]
      if (showShared && query.get('includeShared') === 'true') names.push(executive ? executiveDesk.productName : staffDesk.productName)
      return respond(names)
    }
    if (path === '/api/v1/products/browse') {
      const query = new URL(request.url()).searchParams
      if (query.get('search') === 'WG-1938') selectionSearchRequests.push(request.url())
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
      if (pauseNextSelection) {
        pauseNextSelection = false
        await selectionGate
      }
      if (rejectSelectionMessage) {
        const message = rejectSelectionMessage
        rejectSelectionMessage = ''
        return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 400, message }) })
      }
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

  // 加入组合只保留拖拽路径：优先用 Playwright 原生 dragTo 拖到组合卡 drop 区；若 HTML5 原生拖拽不生效，
  // 在同一个 DataTransfer 上依次派发 dragstart / dragover / drop（补 dragend），让卡片 dragProduct 与面板 onDrop 按真实事件协作。
  async function dragProductCardToCombo(cardSelector, targetSelector, waitAdded) {
    try {
      await page.locator(cardSelector).dragTo(page.locator(targetSelector), { timeout: 8000 })
      await waitAdded({ timeout: 4000 })
      return
    } catch {
      // 原生拖拽未完成，回退到共享 DataTransfer 的 HTML5 拖拽事件序列，不直接调用组件方法。
    }
    await page.evaluate(({ source, target }) => {
      const card = document.querySelector(source)
      const dropZone = document.querySelector(target)
      if (!card || !dropZone) throw new Error('拖拽商品卡片或目标组合卡不存在')
      const dataTransfer = new DataTransfer()
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }))
      if (!dataTransfer.getData('application/x-rsdp-product')) throw new Error('卡片 dragstart 未写入商品 ID')
      dropZone.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
      dropZone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
      card.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer }))
    }, { source: cardSelector, target: targetSelector })
    await waitAdded({ timeout: 10000 })
  }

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
  assert.equal(new URL(page.url()).searchParams.get('category'), null, '去选品不再带 category，改走框式推荐')

  const tray = page.getByTestId('catalog-selection-tray')
  await tray.waitFor()
  assert.match(await tray.textContent(), /四脚访客椅/)
  assert.match(await tray.textContent(), /已选 0\/5 个位置/)
  // 普通浏览和推荐可能出现同一张商品卡，提示也会先于候选数量渲染。
  const loadedHint = page.getByTestId('catalog-selection-hint').filter({ hasText: /候选 \d+ 个商品/ })
  await loadedHint.waitFor()
  assert.match(await page.getByTestId('catalog-selection-hint').textContent(), /四脚访客椅/)
  await page.waitForFunction(() => /候选 1 个商品 · 匹配规格 1 条/.test(document.querySelector('[data-testid="catalog-selection-hint"]')?.textContent || ''))
  assert.match(await page.getByTestId('catalog-selection-hint').textContent(), /候选 1 个商品 · 匹配规格 1 条/)
  // 选品上下文里搜索框、商品分类 chip、快捷颜色 chip、分组筛选、组合、收藏入口都要保留，且推荐模式下立即可用（不能灰掉）。
  const filterGroups = page.locator('.catalog-filter-groups')
  const groupSectionKeys = { '产品等级': 'levels', '商品分类': 'category' }
  const groupSection = label => filterGroups.getByTestId(`filter-group-${groupSectionKeys[label] || label}`)
  const categoryGroup = groupSection('商品分类')
  const categoryChip = value => categoryGroup.locator(`[data-testid="filter-chip-category"][data-value="shared:${value}"]`)
  const quickColorList = page.getByTestId('filter-colors')
  const quickColorChip = value => quickColorList.locator(`[data-testid="filter-chip-color"][data-value="${value}"]`)
  const initialSearch = page.getByRole('searchbox', { name: '搜索商品名称或编码' })
  await initialSearch.waitFor()
  await categoryChip('椅类').waitFor()
  await quickColorChip('胡桃木色').waitFor()
  assert.equal(await initialSearch.isDisabled(), false, '推荐模式下搜索框立即可用')
  assert.equal(await categoryChip('椅类').isDisabled(), false, '推荐模式下商品分类 chip 立即可用')
  assert.equal(await quickColorChip('胡桃木色').isDisabled(), false, '推荐模式下快捷颜色 chip 立即可用')
  assert.equal(await page.getByRole('button', { name: /^全部筛选/ }).count(), 0, '抽屉入口已移除，平铺分组常驻')

  // 平铺 facets 在 reload 后自动加载：用 gate 挂起首请求验证加载中不误报等级组，再失败并手动重试。
  let releaseFacets
  facetsGate = new Promise(resolve => { releaseFacets = resolve })
  pauseNextFacets = true
  failNextFacets = true
  const facetsLoad = page.waitForRequest(req => new URL(req.url()).pathname === '/api/v1/products/browse/facets')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await filterGroups.getByText('正在加载筛选选项…').waitFor()
  await facetsLoad
  assert.equal(await groupSection('产品等级').count(), 0, 'facets 请求未完成时不得渲染等级组或误报没有等级选项')
  releaseFacets()
  const retryFacets = page.locator('#catalog-filter-column').getByRole('button', { name: '重试', exact: true })
  await retryFacets.waitFor()
  await page.locator('#catalog-filter-column').getByText('分类和颜色暂时无法加载，请重试。').waitFor()
  assert.equal(await groupSection('产品等级').count(), 0)
  await retryFacets.click()
  await groupSection('产品等级').locator('[data-testid="filter-chip-levels"][data-value="A"]').waitFor()
  assert.equal(await page.locator('#catalog-filter-column').getByText('分类和颜色暂时无法加载，请重试。').count(), 0)
  await page.getByTestId('catalog-selection-hint').waitFor()
  await categoryChip('椅类').waitFor()
  await page.getByRole('switch', { name: '公共库' }).waitFor()
  await page.getByTestId('product-card-WG-1938').waitFor()
  assert.equal(await page.getByRole('combobox', { name: '筛选商品状态' }).count(), 0)

  const recommendationCard = page.getByTestId('product-card-WG-1938')
  await recommendationCard.getByText('1 个适配规格 · 100% 贴合').waitFor()
  await recommendationCard.getByRole('button', { name: /项目收藏/ }).click()
  const favoriteDialog = page.getByRole('dialog', { name: '收藏商品' })
  const selectionProjectPicker = page.getByTestId('project-favorite-picker')
  await selectionProjectPicker.waitFor()
  assert.equal(await favoriteDialog.count(), 0, '新增项目收藏只显示项目菜单')
  await page.keyboard.press('Escape')
  await selectionProjectPicker.waitFor({ state: 'hidden' })
  await recommendationCard.getByRole('button', { name: /个人收藏/ }).click()
  await page.getByTestId('personal-group-picker').waitFor()
  assert.equal(await favoriteDialog.count(), 0, '新增个人收藏先就近选择分组')
  await page.keyboard.press('Escape')
  assert.equal(await recommendationCard.getByRole('button', { name: /加入组合/ }).count(), 0, '卡片底部加入组合按钮已移除')
  // ProductComboPanel 的 drop 处理不变：拖入已有组合卡直接入组（不弹命名弹窗）。
  // 命名弹窗改由面板创建入口验证并 Escape 关闭；随后建组合、拖入推荐商品卡验证真实拖拽入组流程。
  const comboPanel = page.getByTestId('combo-panel')
  await comboPanel.getByRole('button', { name: '创建新的组合' }).click()
  const comboNameDialog = page.getByRole('dialog', { name: '命名组合' })
  await comboNameDialog.waitFor()
  await page.keyboard.press('Escape')
  await comboNameDialog.waitFor({ state: 'hidden' })
  await comboPanel.getByRole('button', { name: '创建新的组合' }).click()
  await comboNameDialog.getByRole('textbox', { name: '组合名称' }).fill('访客椅搭配组合')
  await comboNameDialog.getByRole('button', { name: '确认', exact: true }).click()
  await comboNameDialog.waitFor({ state: 'hidden' })
  const firstComboCard = comboPanel.getByTestId('combo-card').first()
  await firstComboCard.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="product-card-WG-1938"]')?.getAttribute('draggable') === 'true')
  await dragProductCardToCombo('[data-testid="product-card-WG-1938"]', '[data-testid="combo-panel"] [data-testid="combo-card"]',
    opts => firstComboCard.getByRole('link', { name: `查看${product.name}详情` }).waitFor(opts))
  assert.equal(savedBundles.at(-1).items[0].rspuId, 'WG-1938')

  // 用户退出推荐视图后回到普通商品库（保留 selectFor 上下文，卡片仍能进入详情选品）。
  await page.getByTestId('catalog-selection-exit').click()
  await page.waitForFunction(() => !document.querySelector('[data-testid="catalog-selection-hint"]'))
  await page.getByTestId('catalog-selection-context').waitFor()
  assert.match(await page.getByTestId('catalog-selection-context').textContent(), /四脚访客椅/)
  await page.getByTestId('product-card-WG-1938').waitFor()
  await categoryChip('椅类').click()
  const writesBeforeDetail = canvasWrites
  rejectCanvasWrites = true
  await page.getByTestId('product-card-WG-1938').getByRole('link').click()
  await page.getByTestId('catalog-matched-variants').waitFor()
  assert.equal(canvasWrites, writesBeforeDetail, '打开已保存布局的详情直接读取推荐，即使写入不被允许')
  await page.getByRole('link', { name: '返回商品库', exact: true }).first().click()
  await page.getByTestId('product-card-WG-1938').waitFor()
  await page.getByTestId('catalog-selection-context').waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="filter-chip-category"][aria-pressed="true"]')?.textContent?.trim() === '椅类')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C1,C2')
  assert.equal(await page.getByTestId('catalog-selection-hint').count(), 0)
  rejectCanvasWrites = false
  // 再点槽位回到推荐视图。
  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.getByTestId('product-card-WG-1938').waitFor()
  await loadedHint.waitFor()
  assert.match(await page.getByTestId('catalog-selection-hint').textContent(), /候选 1 个商品/)

  // 商品库底部栏点击其他位置：切到该家具的框式推荐。
  await page.getByTestId('catalog-selection-slot-D1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'D1')
  assert.equal(new URL(page.url()).searchParams.get('search'), '职员桌')
  const deskSearch = page.getByRole('searchbox', { name: '搜索商品名称或编码' })
  await page.getByText(localDesk.name, { exact: true }).first().waitFor()
  await page.getByTestId('product-card-STAFF-D').waitFor()
  assert.equal(await categoryGroup.locator('[data-testid="filter-chip-category"][aria-pressed="true"]').count(), 0)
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
  await page.getByRole('button', { name: '查看适配推荐' }).click()
  await page.waitForFunction(() => /职员直线桌/.test(document.querySelector('[data-testid="catalog-selection-hint"]')?.textContent || ''))
  await page.getByTestId('catalog-selection-exit').click()
  await page.waitForURL(url => url.searchParams.get('catalogMode') === 'browse' && !url.searchParams.has('category') && !url.searchParams.has('search'))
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
  assert.equal(await categoryGroup.locator('[data-testid="filter-chip-category"][aria-pressed="true"]').count(), 0)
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
  await page.getByTestId('catalog-selection-hint').waitFor()
  const legacyMeeting = new URL(page.url())
  legacyMeeting.searchParams.set('category', '会议与洽谈')
  await page.goto(legacyMeeting.href, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('[data-testid="filter-chip-category"][aria-pressed="true"]')?.textContent?.trim() === '家具 / 桌子')
  assert.equal(await page.getByTestId('catalog-selection-category-fallback').count(), 0)

  // 没有对应品类的槽位不拿家具名当搜索词，保留当前可浏览商品。
  await page.getByTestId('catalog-selection-slot-X1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'X1')
  const legacyReception = new URL(page.url())
  legacyReception.searchParams.set('category', '前台')
  await page.goto(legacyReception.href, { waitUntil: 'networkidle' })
  await page.getByTestId('catalog-selection-category-fallback').waitFor()
  assert.match(await page.getByTestId('catalog-selection-category-fallback').textContent(), /前台工位/)
  assert.equal(await page.getByRole('searchbox', { name: '搜索商品名称或编码' }).inputValue(), '')
  assert.equal(await categoryGroup.locator('[data-testid="filter-chip-category"][aria-pressed="true"]').count(), 0)
  await page.getByTestId('product-card-WG-1938').waitFor()

  // 分类未匹配只降级一次；刷新进入该上下文后，搜索 facets 也不能清空用户关键词。
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('catalog-selection-category-fallback').waitFor()
  const fallbackSearch = page.getByRole('searchbox', { name: '搜索商品名称或编码' })
  const catalogLayout = () => page.evaluate(() => ({
    scrollWidth: Math.round(document.querySelector('.catalog-product-scroll')?.getBoundingClientRect().width || 0),
    scrollHeight: Math.round(document.querySelector('.catalog-product-scroll')?.getBoundingClientRect().height || 0),
    sidebarHeight: Math.round(document.querySelector('.catalog-collections')?.getBoundingClientRect().height || 0),
    viewportHeight: innerHeight,
    pageSize: document.querySelector('.catalog-pagination select option:checked')?.textContent,
  }))
  const layoutBeforeSearch = await catalogLayout()
  await fallbackSearch.fill('WG-1938')
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse'
      && new URL(response.url()).searchParams.get('search') === 'WG-1938'),
    fallbackSearch.press('Enter'),
  ])
  await fallbackSearch.press('Enter')
  await page.waitForTimeout(250)
  assert.equal(await fallbackSearch.inputValue(), 'WG-1938', '分类 facets 刷新后仍保留用户搜索词')
  assert.equal(selectionSearchRequests.length, 1, `选品搜索同步 URL 时只能请求一次商品列表：${JSON.stringify({ requests: selectionSearchRequests, before: layoutBeforeSearch, after: await catalogLayout() })}`)

  // 框式推荐无候选时展示空态，不回退到全库分类筛选。
  await page.getByTestId('catalog-selection-slot-X1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'X1')
  await page.waitForFunction(() => /前台工位/.test(document.querySelector('[data-testid="catalog-selection-hint"]')?.textContent || ''))
  await page.getByText('暂无适配的商品', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('product-card-WG-1938').count(), 0, '无候选时不展示任何商品卡')

  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'C1,C2')

  // 更高版本的本地草稿尚未写回时，详情读取适配推荐前应保存一次。
  await page.getByTestId('product-card-WG-1938').waitFor()
  const writesBeforeDirtyDetail = canvasWrites
  const dirtyRevision = await page.evaluate(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const office = pinia._s.get('office')
    office.objects.find(item => item.id === 'C1').x += 1
    return ++office.canvasRevision
  })
  await page.getByTestId('product-card-WG-1938').getByRole('link').click()
  await page.getByTestId('catalog-matched-variants').waitFor()
  assert.equal(canvasWrites, writesBeforeDirtyDetail + 1)
  assert.equal(saved.revision, dirtyRevision)
  await page.getByRole('link', { name: '返回商品库', exact: true }).last().click()
  await page.getByTestId('product-card-WG-1938').waitFor()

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
  // 适配规格清单应可见。
  await page.getByTestId('catalog-matched-variants').waitFor()
  assert.equal(await page.getByTestId(`catalog-matched-variant-${variantId}`).count(), 1)
  assert.equal(await specification.inputValue(), variantId, '选品模式默认选中框式推荐的首个适配规格')
  const publicVariantIds = await specification.locator('option').evaluateAll(options => options.map(option => option.value))
  assert.deepEqual(publicVariantIds, [variantId, otherVariantId], '推荐规格排首位，同时保留其余在售规格')
  // 手动切换到非推荐在售规格：按钮保持可点，由后端核验是否可用；不通过时展示后端原因。
  await specification.selectOption(otherVariantId)
  assert.equal(await chooseButton.isDisabled(), false, '非推荐在售规格允许提交系统核验')
  rejectSelectionMessage = '商品规格或品类与当前家具不匹配'
  await chooseButton.click()
  await page.getByText('商品规格或品类与当前家具不匹配').waitFor()
  assert.equal(selectionRequest.productId, otherVariantId)
  // 切回推荐适配规格完成选品。
  await specification.selectOption(variantId)
  assert.equal(await specification.inputValue(), variantId)
  pauseNextSelection = true
  const bindRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/module-products'))
  await chooseButton.click()
  await bindRequest
  assert.equal(await specification.isDisabled(), true, '核验期间不能变更规格')
  releaseSelection()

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
  // 历史公共商品图片失效，当前可见本地目录中有名称、尺寸、颜色完全相同的规格。
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').catalogStatus === 'ready')
  const reference = { ...product, id: 'OFFICE-LOCAL-V1', rspuId: 'OFFICE-LOCAL-P1', variantId: 'V1',
    imageUrl: '/api/v1/office/local-products/images/reference', price: 821 }
  const setCatalog = products => page.evaluate(items => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').products = items
  }, products)
  await setCatalog([reference])
  await selectedSlot.locator('img[src$="/images/chair"]').evaluate(img => img.decode())
  assert.doesNotMatch(await selectedSlot.textContent(), /参考图/, '有效原图优先')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    for (const item of store.objects.filter(item => ['C1', 'C2'].includes(item.id))) {
      item.productSelection.product.imageUrl = '/api/v1/images/expired'
    }
  })
  await selectedSlot.getByText('参考图', { exact: true }).waitFor()
  await selectedSlot.hover()
  const referenceImages = tray.locator('img[src$="/images/reference"]')
  await referenceImages.nth(2).waitFor()
  assert.equal(await referenceImages.count(), 3)
  await referenceImages.evaluateAll(images => Promise.all(images.map(img => img.decode())))
  assert.equal(expiredImageRequests, 1, '展开子项时不重复请求失效图片')
  assert.equal((await selectedPrice.textContent())?.trim(), '待报价', '参考图不改变原选品价格')
  const glyph = selectedSlot.locator('svg[data-furniture-template]')
  for (const products of [[{ ...reference, colorPrimaryName: '白色' }], [{ ...reference, widthMm: 511 }],
    [reference, { ...reference, id: 'OFFICE-LOCAL-V2', rspuId: 'OFFICE-LOCAL-P2' }]]) {
    await setCatalog(products)
    await glyph.waitFor()
    assert.equal(await tray.locator('img').count(), 0, '同名但规格不符或匹配不唯一时仅展示家具示意图')
  }
  const failedReference = page.waitForResponse(response => response.url().endsWith('/local-products/images/expired'))
  await setCatalog([{ ...reference, imageUrl: '/api/v1/office/local-products/images/expired' }])
  await failedReference
  await glyph.waitFor()
  await page.keyboard.press('Escape')
  await sharedCatalogSwitch.click()
  await page.getByText('公共库已开启，对整个工作区生效', { exact: true }).waitFor()
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="catalog-selection-slot-C1"] [data-testid="catalog-selection-price"]')?.textContent?.trim() === '¥1,075')

  await setCatalog([{ ...product, projectPriced: true, price: 1287.60 }])
  await selectedPrice.filter({ hasText: '¥1,287.60' }).waitFor()

  const final = await page.evaluate(floor => JSON.parse(localStorage.getItem(`rsdp-office-v01:MOCK-USER:${floor}`)), floorId)
  assert.deepEqual(final.objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.x, item.y, item.w, item.h, item.rotation]), saved.objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.x, item.y, item.w, item.h, item.rotation]))
  assert.deepEqual(final.objects.filter(item => item.kind === 'furniture' && item.productId === variantId).map(item => item.id), ['C1', 'C2'])
  assert.equal(final.objects.find(item => item.id === 'D1').productId, '', '非目标家具不得被绑定')
  assert.equal(final.cart.length, 2)

  // 同组角标逐件关联选品：已选显示勾加组号，单件未选组不标。
  await page.goto(`${baseUrl}/canvas?mode=design&view=products&floorId=${floorId}&zoneId=Z`, { waitUntil: 'networkidle' })
  await page.getByTestId('canvas-furniture-strip').waitFor()
  assert.equal(await page.getByTestId('furniture-group-badge-C1').textContent(), '✓ 1-1', '同组第一把已选品显示勾加组号')
  assert.equal(await page.getByTestId('furniture-group-badge-C2').textContent(), '✓ 1-2', '同组第二把已选品显示勾加组号')
  assert.equal(await page.getByTestId('furniture-group-badge-D1').count(), 0, '单件未选组不显示角标')
  assert.equal(await page.getByTestId('furniture-selection-badge-D1').count(), 0, '单件未选品不显示中心勾')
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
  assert.equal(new URL(page.url()).searchParams.get('category'), null)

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
  assert.equal(new URL(page.url()).searchParams.get('category'), null)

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
  assert.equal(new URL(page.url()).searchParams.get('category'), null)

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
  assert.equal(c1After?.product?.id, c1Before?.product?.id, '已选家具商品 ID 不被覆盖')
  assert.equal(c1After?.product?.variantId, c1Before?.product?.variantId, '已选家具变体 ID 不被覆盖')
  assert.equal(c1After?.cartLineId, c1Before?.cartLineId, '已选家具清单行不被覆盖')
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
  // 关闭公共库时，框式推荐只返回本地候选，详情写回本地规格。
  showShared = false
  await page.goto(`${baseUrl}/products?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C2`)
  const localCard = page.getByTestId('product-card-OFFICE-LOCAL-' + local.id)
  await localCard.waitFor()
  await localCard.click()
  await page.waitForURL(url => url.pathname === '/products/local/' + local.id)
  assert.equal(new URL(page.url()).searchParams.get('selectFor'), '1')
  await page.getByTestId('catalog-matched-variants').waitFor()
  const localSpec = page.getByLabel('选择规格', { exact: true })
  const localSpecIds = await localSpec.locator('option').evaluateAll(options => options.map(option => option.value))
  assert.deepEqual(localSpecIds, [localVariantId, 'LOCAL-CHAIR-V1'], '本地商品同样推荐规格优先且保留其他规格')
  await localSpec.selectOption(localVariantId)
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
  assert.match(await page.getByTestId('catalog-selection-item-C1').textContent(), /待报价/, '关闭公共库时混合组内的公共商品也不能使用快照价')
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
  assert.deepEqual(fallbackPrices, { snapshot: '待报价', local: '待报价' }, '公共商品退出目录后不得复用快照价，本地零价商品显示待报价')

  // 首次推荐失败（503）：应显示错误面板与重试入口，而不是直接展示普通商品列表；重试后恢复推荐。
  showShared = true
  failNextRecommendation = true
  await page.goto(`${baseUrl}/products?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C1,C2`)
  await page.getByText('适配推荐加载失败', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('product-card-WG-1938').count(), 0, '推荐失败时不直接落回普通商品卡')
  await page.getByRole('button', { name: '重试' }).click()
  await page.getByTestId('product-card-WG-1938').waitFor()
  await loadedHint.waitFor()
  assert.match(await page.getByTestId('catalog-selection-hint').textContent(), /候选 1 个商品/)

  // 迟到的推荐不能覆盖用户正在进行的搜索结果。
  pauseNextRecommendation = true
  recommendationGate = new Promise(resolve => { releaseRecommendation = resolve })
  const recommendationStarted = new Promise(resolve => { onRecommendationStarted = resolve })
  await page.goto(`${baseUrl}/products?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C1,C2`)
  await recommendationStarted
  const searchbox = page.getByRole('searchbox', { name: '搜索商品名称或编码' })
  await searchbox.fill('黑色办公椅')
  const browseRequest = page.waitForRequest(req => {
    const url = new URL(req.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.get('search') === '黑色办公椅'
  })
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await browseRequest
  await page.getByTestId('catalog-selection-context').waitFor()
  releaseRecommendation()
  await page.waitForTimeout(300)
  assert.equal(await page.getByTestId('catalog-selection-hint').count(), 0, '迟到推荐不得覆盖已切换的搜索结果')
  assert.equal(await page.getByTestId('catalog-selection-context').count(), 1)
  assert.equal(await searchbox.inputValue(), '黑色办公椅')

  // 普通浏览中切换过分类后，再次点击底部槽位仍能正常回到框式推荐视图。
  await categoryChip('椅类').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="filter-chip-category"][aria-pressed="true"]')?.textContent?.trim() === '椅类')
  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.getByTestId('product-card-WG-1938').waitFor()
  await loadedHint.waitFor()
  assert.match(await page.getByTestId('catalog-selection-hint').textContent(), /候选 1 个商品/)

  // 提交期间慢返回的推荐不得自动切换正在提交的规格。
  showShared = false
  pauseNextRecommendation = true
  recommendationGate = new Promise(resolve => { releaseRecommendation = resolve })
  const localRecStarted = new Promise(resolve => { onRecommendationStarted = resolve })
  await page.goto(`${baseUrl}/products/local/${local.id}?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C2`)
  await localRecStarted
  const localSpecWhilePending = page.getByLabel('选择规格', { exact: true })
  await localSpecWhilePending.waitFor()
  assert.equal(await localSpecWhilePending.inputValue(), 'LOCAL-CHAIR-V1', '推荐未返回前默认选中首个规格')
  selectionGate = new Promise(resolve => { releaseSelection = resolve })
  pauseNextSelection = true
  const slowBindRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/module-products'))
  await page.getByTestId('catalog-select-product').click()
  await slowBindRequest
  // 在提交进行中放行推荐（推荐首推 LOCAL-CHAIR-V2），界面仍必须保持 LOCAL-CHAIR-V1。
  releaseRecommendation()
  await page.waitForTimeout(250)
  assert.equal(await localSpecWhilePending.inputValue(), 'LOCAL-CHAIR-V1', '提交期间慢返回推荐不得自动切换界面规格')
  releaseSelection()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(selectionRequest.productId, 'OFFICE-LOCAL-LOCAL-CHAIR-V1', '提交请求与界面保持一致')
  await page.getByTestId('product-card-OFFICE-LOCAL-' + local.id).waitFor()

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

  // 场景 A：推荐模式下切换公共库开关后，描述搜款返回 503 时不应卡在「正在加载商品」且刷新按钮保持可用。
  showShared = true
  await page.goto(canvasUrl, { waitUntil: 'networkidle' })
  await actionReady()
  await page.locator('[data-id="C1"]').click()
  await page.getByTestId('catalog-selection-action').click()
  await page.waitForURL(url => url.pathname === '/products')
  await page.getByTestId('product-card-WG-1938').waitFor()
  const switchBtn = page.getByRole('switch', { name: '公共库' })
  const localRecAfterSwitch = page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/module-recommendations'))
  await switchBtn.click()
  await localRecAfterSwitch
  await page.getByTestId('product-card-OFFICE-LOCAL-' + local.id).waitFor()
  await page.getByRole('button', { name: '描述搜款' }).click()
  await page.getByRole('searchbox', { name: '输入商品描述' }).fill('黑色办公椅')
  failNextSmartSearch = true
  const failedSearchRes = page.waitForResponse(res => new URL(res.url()).pathname === '/api/v1/products/browse/search')
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await failedSearchRes
  await page.locator('.catalog-filter-column [role="alert"]').waitFor()
  assert.equal(await page.locator('[aria-label="正在加载商品"]').count(), 0, '描述搜款失败后列表不得卡在正在加载')
  assert.equal(await page.getByTestId('catalog-selection-hint').isVisible(), true, '描述搜款失败后保留原推荐视图')
  assert.equal(await page.getByTestId('product-card-OFFICE-LOCAL-' + local.id).isVisible(), true, '原推荐商品卡保持可见')
  const refreshBtn = page.getByRole('button', { name: '刷新商品列表' })
  assert.equal(await refreshBtn.isDisabled(), false, '描述搜款失败后刷新按钮仍可点击')
  const refreshRec = page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/module-recommendations'))
  await refreshBtn.click()
  await refreshRec
  await page.getByTestId('product-card-OFFICE-LOCAL-' + local.id).waitFor()

  // 场景 B1：推荐接口仅返回已失效旧规格 A 时，详情页过滤掉失效规格并默认选中首个在售规格，不显示「未知规格」。
  showShared = true
  overrideRecommendationCandidates = [{
    product: { ...product, id: 'STALE-VARIANT-A', variantId: 'STALE-VARIANT-A', variant: '已下架旧规格' },
    tier: 'CLOSE', fitRatio: 0.99, relevanceScore: 99, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类',
  }]
  const staleRecRes = page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/module-recommendations'))
  await page.goto(`${baseUrl}/products/WG-1938?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C1`)
  await staleRecRes
  await page.getByText('框式推荐未匹配到本商品规格，仍可在上方选择在售规格提交系统核验。').waitFor()
  const specSelectB1 = page.getByLabel('选择规格', { exact: true })
  assert.equal(await specSelectB1.locator('option', { hasText: '未知规格' }).count(), 0, '不得渲染已失效的未知规格')
  assert.equal(await specSelectB1.inputValue(), variantId, '无有效推荐规格时默认选中首个在售规格')
  assert.equal(await page.getByTestId('catalog-select-product').isDisabled(), false, '默认选中在售规格后选择该商品可用')
  await page.getByTestId('catalog-select-product').click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(selectionRequest.productId, variantId, '可直接提交首个在售规格')

  // 场景 B2：推荐接口同时返回失效规格 A 与在售规格 B 时，过滤掉 A 并默认选中 B。
  overrideRecommendationCandidates = [
    {
      product: { ...product, id: 'STALE-VARIANT-A', variantId: 'STALE-VARIANT-A', variant: '已下架旧规格' },
      tier: 'CLOSE', fitRatio: 0.99, relevanceScore: 99, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类',
    },
    {
      product: { ...product, id: otherVariantId, variantId: otherVariantId, variant: '另一规格' },
      tier: 'CLOSE', fitRatio: 0.95, relevanceScore: 95, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类',
    },
  ]
  await page.goto(`${baseUrl}/products/WG-1938?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C1`)
  await page.getByTestId('catalog-matched-variants').waitFor()
  const specSelectB2 = page.getByLabel('选择规格', { exact: true })
  assert.equal(await specSelectB2.locator('option', { hasText: '未知规格' }).count(), 0, '混合返回时也不得渲染未知规格')
  assert.equal(await specSelectB2.inputValue(), otherVariantId, '过滤失效规格后应默认选中在售推荐规格 B')
  assert.equal(await page.getByTestId('catalog-select-product').isDisabled(), false, '选中在售推荐规格 B 后选择该商品可用')
  overrideRecommendationCandidates = null

  // 旧链接部分目标已删除时仅浏览商品，不能向仍存在的子集发起推荐或选品。
  const requestsBeforeInvalidTarget = recommendationRequests
  await page.goto(`${baseUrl}/products?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C1,DELETED`)
  await page.getByTestId('catalog-selection-unavailable').filter({ hasText: '原选品位置已失效' }).waitFor()
  await page.getByTestId('catalog-selection-slot-C1').waitFor()
  const fallbackCard = page.getByTestId('product-card-WG-1938')
  await fallbackCard.waitFor()
  const fallbackLink = await fallbackCard.getByRole('link').getAttribute('href')
  assert.equal(new URL(fallbackLink, baseUrl).searchParams.has('selectFor'), false, '普通商品卡不携带失效的选品目标')
  assert.equal(await page.getByRole('searchbox', { name: '搜索商品名称或编码' }).isEnabled(), true)
  assert.equal(await page.getByRole('button', { name: '刷新商品列表' }).isEnabled(), true)
  assert.equal(recommendationRequests, requestsBeforeInvalidTarget)
  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.getByTestId('catalog-selection-hint').waitFor()
  await page.getByTestId('product-card-WG-1938').getByText('1 个适配规格 · 100% 贴合').waitFor()
  assert.equal(await page.getByTestId('catalog-selection-unavailable').count(), 0, '切换有效槽位后恢复选品推荐')

  rejectCanvasReads = true
  await page.goto(`${baseUrl}/products?selectFor=1&floorId=${floorId}&zoneId=Z&targetIds=C1`)
  await page.getByTestId('catalog-selection-unavailable').filter({ hasText: '选品清单加载失败' }).waitFor()
  await page.getByTestId('product-card-WG-1938').waitFor()
  assert.equal(await page.getByTestId('catalog-selection-hint').count(), 0, '画布加载失败时不能按本地旧目标推荐')
  rejectCanvasReads = false

  await page.goto(`${baseUrl}/products?selectFor=1&floorId=DELETED-FLOOR&zoneId=Z&targetIds=C1`)
  await page.getByTestId('catalog-selection-unavailable').filter({ hasText: '未找到选品对应楼层' }).waitFor()
  await page.getByTestId('product-card-WG-1938').waitFor()
  await page.getByRole('link', { name: '退出选品' }).click()
  await page.waitForURL(url => url.pathname === '/products' && !url.search)
  assert.equal(await page.getByTestId('catalog-selection-tray').count(), 0)

  assert.deepEqual(errors, [], `页面不应有运行错误：${errors.join('; ')}`)
  console.log('选品底部栏通过：直接进库不显示、全局去选品按序落位、槽位切换走框式推荐、详情选择回填且几何不变；同组角标、子项单独选品、部分已选只补选未选且不覆盖已选、整组替换/仅换此把、核验期间锁定规格、关库后框式推荐返回本地候选并绑定本地规格、多子项悬停明细、点击切换底部卡展示、八项滚动与弹层阴影。全部 API 模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
}
