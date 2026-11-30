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
    if (path === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true, dealer: false, effectiveVisible: true })
    if (path === `/api/v1/office/projects/${floorId}/canvas`) {
      if (request.method() === 'PUT') { saved = request.postDataJSON(); return respond(saved) }
      return respond(saved)
    }
    if (path === '/api/v1/products/WG-1938') return respond(detail)
    if (path === '/api/v1/products/browse/facets') return respond({ localCategories: [], sharedCategories: ['椅类', '职员桌', '家具 / 桌类 / 大班台'], colors: ['胡桃木色'], sharedUnavailable: false, advanced: { groups: {} } })
    if (path === '/api/v1/products/browse') return respond({ rows: [{ local: null, shared: imported }], total: 1, catalogTotal: 1, activeTotal: 1, localTotal: 0, canManageLocal: false, sharedUnavailable: false })
    if (path === `/api/v1/office/projects/${floorId}/module-recommendations`) {
      const body = request.postDataJSON()
      return respond({ zoneId: body.zoneId, moduleId: body.moduleId, canvasRevision: body.canvasRevision, widthMm: 510, depthMm: 540, targetCategory: '椅类', sameModuleCount: 2, missingDimensions: 0, eligibleVariantCount: 1, candidates: [candidate] })
    }
    if (path === `/api/v1/office/projects/${floorId}/module-products`) {
      const body = request.postDataJSON()
      selectionRequest = body
      for (const item of saved.objects) {
        if (!body.targetIds.includes(item.id)) continue
        item.productId = body.productId
        item.productSelection = { ...candidate, cartLineId: `module-${item.id}`, sourceCanvasRevision: saved.revision }
      }
      const cartItems = body.targetIds.map(id => ({ lineId: `module-${id}`, projectId: floorId, zoneId: body.zoneId, zoneName: '门厅', productId: body.productId, qty: 1 }))
      saved.revision++
      return respond({ canvas: saved, cartItems, match: candidate })
    }
    return respond([])
  })

  // 直接打开商品库：没有选品上下文，底部栏不应出现。
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  assert.equal(await page.getByTestId('catalog-selection-tray').count(), 0, '直接进入商品库不显示底部选品栏')

  await page.goto(`${baseUrl}/canvas?floorId=${floorId}`, { waitUntil: 'networkidle' })
  saved = await page.evaluate(floor => {
    const key = `rsdp-office-v01:MOCK-USER:${floor}`
    const state = JSON.parse(localStorage.getItem(key) || '{}')
    const chairModule = { id: 'chair-module', name: '四脚访客椅', category: '椅类', kind: 'chair', widthMm: 510, depthMm: 540, heightMm: 780, glyphTemplateId: 'chair-office', custom: true }
    const deskModule = { id: 'desk-module', name: '职员直线桌', category: '职员桌', kind: 'desk', widthMm: 1200, depthMm: 600, glyphTemplateId: 'desk-straight', custom: true }
    const executiveModule = { id: 'executive-module', name: '高管直线桌', category: '高管桌', kind: 'desk', widthMm: 2000, depthMm: 800, glyphTemplateId: 'desk-straight', custom: true }
    const receptionModule = { id: 'reception-module', name: '前台工位', category: '前台', kind: 'counter', widthMm: 1000, depthMm: 600, glyphTemplateId: 'counter-straight', custom: true }
    state.objects = [
      { id: 'Z', kind: 'zone', x: 0, y: 0, w: 5000, h: 4000, name: '门厅', zoneType: 'RECEPTION', seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[0,0],[5000,0],[5000,4000],[0,4000]] },
      { id: 'C1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'chair-office', label: '四脚访客椅', moduleSnapshot: chairModule, x: 500, y: 500, w: 510, h: 540, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'C2', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'chair-office', label: '四脚访客椅', moduleSnapshot: chairModule, x: 1500, y: 500, w: 510, h: 540, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'D1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-straight', label: '职员直线桌', moduleSnapshot: deskModule, x: 500, y: 2200, w: 1200, h: 600, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'G1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-executive', label: '高管直线桌', moduleSnapshot: executiveModule, x: 2600, y: 2200, w: 2000, h: 800, rotation: 0, productId: '', layoutConfirmed: false },
      { id: 'X1', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'counter-straight', label: '前台工位', moduleSnapshot: receptionModule, x: 2600, y: 800, w: 1000, h: 600, rotation: 0, productId: '', layoutConfirmed: false },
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
  })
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
  assert.match(await tray.textContent(), /已选 0\/4 个位置/)
  await page.waitForFunction(() => {
    const select = document.querySelector('select[aria-label="筛选产品分类"]')
    return select instanceof HTMLSelectElement && select.value === 'shared:椅类'
  })
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).inputValue(), 'shared:椅类')
  assert.equal(await page.getByRole('combobox', { name: '筛选商品状态' }).inputValue(), 'active')

  // 商品库底部栏点击其他位置：切换品类筛选。
  await page.getByTestId('catalog-selection-slot-D1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'D1')
  assert.equal(new URL(page.url()).searchParams.get('category'), '职员桌')
  await page.waitForFunction(() => {
    const select = document.querySelector('select[aria-label="筛选产品分类"]')
    return select instanceof HTMLSelectElement && select.value === 'shared:职员桌'
  })
  await page.getByTestId('catalog-selection-slot-C1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'C1,C2')

  // 家具分类「高管桌」按别名匹配到商品库的「大班台」路径。
  await page.getByTestId('catalog-selection-slot-G1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'G1')
  await page.waitForFunction(() => {
    const select = document.querySelector('select[aria-label="筛选产品分类"]')
    return select instanceof HTMLSelectElement && select.value === 'shared:家具 / 桌类 / 大班台'
  })
  assert.equal(await page.getByRole('searchbox', { name: '搜索商品名称或编码' }).inputValue(), '')
  assert.equal(await page.getByTestId('catalog-selection-category-fallback').count(), 0)

  // 没有对应品类的槽位不再拿家具名当商品搜索词，回退到全部在售并给出提示。
  await page.getByTestId('catalog-selection-slot-X1').click()
  await page.waitForURL(url => new URL(url).searchParams.get('targetIds') === 'X1')
  await page.getByTestId('catalog-selection-category-fallback').waitFor()
  assert.match(await page.getByTestId('catalog-selection-category-fallback').textContent(), /前台工位/)
  assert.equal(await page.getByRole('searchbox', { name: '搜索商品名称或编码' }).inputValue(), '')
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).inputValue(), '')
  await page.getByTestId('product-card-WG-1938').waitFor()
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
  await chooseButton.click()

  await page.waitForURL(url => url.pathname === '/products')
  assert.deepEqual(selectionRequest.targetIds, ['C1', 'C2'])
  assert.equal(selectionRequest.applyToSameModules, true)
  assert.equal(selectionRequest.productId, variantId)
  const selectedSlot = page.getByTestId('catalog-selection-slot-C1')
  await selectedSlot.waitFor()
  await page.waitForFunction(() => {
    const slot = document.querySelector('[data-testid="catalog-selection-slot-C1"]')
    return !!slot && /WG-1938/.test(slot.textContent || '')
  })
  assert.match(await selectedSlot.textContent(), /WG-1938/)
  assert.match(await tray.textContent(), /已选 1\/4 个位置/)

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
  await page.locator('[data-id="C2"]').click()
  const singleEntry = page.getByTestId('single-furniture-selection')
  await singleEntry.waitFor()
  assert.equal(await singleEntry.isDisabled(), false)
  await singleEntry.click()
  await page.waitForURL(url => url.pathname === '/products')
  assert.equal(new URL(page.url()).searchParams.get('targetIds'), 'C2', '单独选品只带当前这一把')
  await tray.waitFor()
  assert.equal(await page.getByTestId('catalog-selection-slot-C1').getAttribute('aria-pressed'), 'true', '单件 targetIds 也能定位到所属槽位')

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
  assert.match(await tray.textContent(), /已选 0\/4 个位置/, '部分已选的槽位不计入已选位置')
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
  await page.waitForFunction(() => /已选 1\/4 个位置/.test(document.querySelector('[data-testid="catalog-selection-tray"]')?.textContent || ''))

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
  assert.deepEqual(errors, [], `页面不应有运行错误：${errors.join('; ')}`)
  console.log('选品底部栏通过：直接进库不显示、全局去选品按序落位、槽位切换品类、详情选择回填且几何不变；同组角标、子项单独选品、部分已选只补选未选且不覆盖已选、整组替换/仅换此把。全部 API 模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
}
