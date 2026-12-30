import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
let localSearchExpired = false
let browseUnauthorizedOnce = false
let delayUnauthorizedOnce = false
let releaseLateUnauthorized
let markLateUnauthorizedStarted
let activeUserId = 'MOCK-USER'
let authMeRequests = 0
const localSearchProduct = { id: 'LOCAL-MOCK-CHAIR', revision: 1, name: '本地蓝色访客椅', categoryCode: 'CHR', factoryModel: 'LOCAL-01' }
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
const page = await context.newPage()
// 开发模式的警告徽标不参与业务交互，也不能遮挡移动端底部按钮；脚本错误仍由 pageerror 收集。
await page.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style')
    style.textContent = 'nuxt-error-overlay-badge { pointer-events: none !important; }'
    document.head.appendChild(style)
  })
})
const pageErrors = []
page.on('pageerror', error => pageErrors.push(error.message))
page.on('console', message => { if (message.type() === 'error') console.error('CONSOLE:', message.text().slice(0, 300)) })

async function openImportRecords() {
  await page.evaluate(async () => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    await router.push('/products/import-records')
  })
  await page.waitForURL(url => url.pathname === '/products/import-records')
}

const SPACE_RULES = [['职员台', 'STAFF'], ['主管台', 'MANAGER'], ['高管台', 'SENIOR_MANAGER'], ['总裁台', 'PRESIDENT'],
  ['会议台', 'MEETING'], ['洽谈台', 'NEGOTIATION'], ['前台', 'RECEPTION'], ['茶台', 'PANTRY'], ['茶水柜', 'PANTRY']]
const STORAGE_RULES = [['活动小柜', 'MOBILE_SMALL_CABINET'], ['长副柜', 'LONG_SIDE_CABINET'], ['高柜', 'HIGH_CABINET'],
  ['背柜', 'BACK_CABINET'], ['支撑柜', 'SUPPORT_CABINET'], ['副柜', 'SIDE_CABINET'], ['抽屉', 'DRAWER']]
const ALLOWED_COLORS = ['雅士白', '蜜芽胡桃', '液态银', '纳柯']

function spaceTypeOf(name) {
  for (const [word, code] of SPACE_RULES) if (name.includes(word)) return code
  return 'UNSPECIFIED'
}
function productTypeOf(name) {
  if (name.includes('沙发')) return 'SOFA'
  if (name.includes('椅')) return 'CHAIR'
  if (name.includes('台') || name.includes('桌') || name.includes('茶几')) return 'DESK'
  if (name.includes('柜')) return 'CABINET'
  return 'UNCLASSIFIED'
}
function colorsOf(product) {
  return (product.colorPrimaryName || '').split('+').map(part => part.trim()).filter(part => ALLOWED_COLORS.includes(part))
}
function legTypesOf(product) {
  const text = `${product.productName} ${product.description || ''}`
  const legs = []
  if (text.includes('钢脚')) legs.push('STEEL')
  if (text.includes('支撑柜')) legs.push('SUPPORT_CABINET')
  return legs.length ? legs : ['UNSPECIFIED']
}
function storageTypeOf(product) {
  for (const source of [product.productName, product.description || '']) {
    for (const [word, code] of STORAGE_RULES) if (source.includes(word)) return code
  }
  return 'UNSPECIFIED'
}
function widthRangeOf(width) {
  if (width == null) return 'UNSPECIFIED'
  if (width <= 1000) return 'LE_1000'
  if (width <= 1200) return 'R1000_1200'
  if (width <= 1600) return 'R1200_1600'
  if (width <= 2000) return 'R1600_2000'
  if (width <= 2400) return 'R2000_2400'
  if (width <= 2800) return 'R2400_2800'
  return 'GT_2800'
}

const products = []
let seq = 0
function add(name, color, description, material, width, status) {
  seq += 1
  products.push({
    rspuId: `P-${seq}`, rspuCode: `C-${seq}`, externalCode: `E-${seq}`, productName: name,
    productLevel: 'B', colorPrimaryName: color, primaryImageUrl: null, retailPrice: 1000 + seq,
    categoryPath: [productTypeOf(name)],
    status, description, material, width,
    createdAt: '2026-11-01T08:00:00', updatedAt: '2026-11-01T08:00:00',
  })
}
for (let k = 1; k <= 60; k++) add(`1.4米职员台 ${k}`, '蜜芽胡桃+雅士白', '钢脚', 'PB', 1400, 'active')
for (let k = 1; k <= 20; k++) add(`1.6米主管台 ${k}`, '纳柯+液态银', '支撑柜带抽屉，钢脚', 'PB', 1600, 'active')
for (let k = 1; k <= 5; k++) add(`2米文件柜 ${k}`, '雅士白', '高柜', 'PB', 1200, 'active')
for (let k = 1; k <= 5; k++) add(`办公椅 ${k}`, '液态银', '', 'WO', 600, 'active')
for (let k = 1; k <= 10; k++) add(`1.2米双人位 ${k}`, '雅士白', '', 'WO', 1200, 'inactive')

function buildFacets(base) {
  const tally = values => values.reduce((map, value) => map.set(value, (map.get(value) || 0) + 1), new Map())
  const widthRangeCounts = tally(base.map(product => widthRangeOf(product.width)))
  const levelCounts = tally(base.map(product => product.productLevel))
  const spaceCounts = tally(base.map(product => spaceTypeOf(product.productName)))
  const typeCounts = tally(base.map(product => productTypeOf(product.productName)))
  const storageCounts = tally(base.map(product => storageTypeOf(product)))
  const legCounts = tally(base.flatMap(product => legTypesOf(product)))
  const colorCounts = tally(base.flatMap(product => colorsOf(product)))
  const materialCounts = tally(base.map(product => product.material))
  const option = (code, label, count) => ({ code, label, count, disabled: count === 0 })
  const group = (order, labels, counts) => order.map(code => option(code, labels[code] ?? code, counts.get(code) || 0))
  return {
    groups: {
      levels: group(['S', 'A', 'B', 'C'], { S: 'S级', A: 'A级', B: 'B级', C: 'C级' }, levelCounts),
      spaceTypes: group(['STAFF', 'MANAGER', 'SENIOR_MANAGER', 'PRESIDENT', 'MEETING', 'NEGOTIATION', 'RECEPTION', 'PANTRY'],
        { STAFF: '职员空间', MANAGER: '主管空间', SENIOR_MANAGER: '高管空间', PRESIDENT: '总裁空间', MEETING: '会议空间', NEGOTIATION: '洽谈空间', RECEPTION: '接待空间', PANTRY: '茶水空间' }, spaceCounts),
      productTypes: group(['DESK', 'CABINET', 'CHAIR', 'SOFA'],
        { DESK: '桌类', CABINET: '柜类', CHAIR: '椅类', SOFA: '沙发类' }, typeCounts),
      materials: [...materialCounts.keys()].sort().map(code => option(code, code, materialCounts.get(code))),
      colors: [...colorCounts.keys()].map(code => option(code, code, colorCounts.get(code))),
      widthRanges: [
        ['LE_1000', '1m及以下'], ['R1000_1200', '1–1.2m'], ['R1200_1600', '1.2–1.6m'],
        ['R1600_2000', '1.6–2m'], ['R2000_2400', '2–2.4m'], ['R2400_2800', '2.4–2.8m'],
        ['GT_2800', '2.8m以上'],
      ].map(([code, label]) => option(code, label, widthRangeCounts.get(code) || 0)),
      legTypes: group(['STEEL', 'SUPPORT_CABINET'], { STEEL: '钢脚', SUPPORT_CABINET: '支撑柜' }, legCounts),
      storageTypes: group(['MOBILE_SMALL_CABINET', 'LONG_SIDE_CABINET', 'HIGH_CABINET', 'BACK_CABINET', 'SUPPORT_CABINET', 'SIDE_CABINET', 'DRAWER'],
        { MOBILE_SMALL_CABINET: '活动小柜', LONG_SIDE_CABINET: '长副柜', HIGH_CABINET: '高柜', BACK_CABINET: '背柜', SUPPORT_CABINET: '支撑柜', SIDE_CABINET: '副柜', DRAWER: '抽屉' }, storageCounts),
    },
  }
}

let failNextPage = false
let delayNextPageMs = 0
let delayListOnceMs = 0
const pageRequests = []
const facetRequests = []
let nextFacetDelayMs = 0
let dynamicFacetCategories = false
let sharedEnabled = true
const smartRequests = []
const textSearchId = 'd50708ae-e6a7-4f3a-a1bf-8627c7c80638'
const imageSearchId = '3016462c-795d-4583-8f84-75b53509b5b3'
const localSearchId = 'local-f34276cc-c005-46f3-b8a4-69d210b64806'

function filterBase(params) {
  return products.filter(product => product.status === 'active' && (
    !params.search || [product.productName, product.rspuCode, product.externalCode, product.rspuId].some(value => value?.toLowerCase().includes(params.search))
  ))
}

await context.route('**/api/auth/me', route => { authMeRequests++; return route.fulfill({ json: activeUserId
  ? { code: 200, data: { userId: activeUserId, username: 'test', displayName: activeUserId === 'MOCK-USER-B' ? '账号B' : '测试用户', role: 'USER' } }
  : { code: 401, message: '登录会话已失效', data: null } }) })
await context.route('**/api/v1/**', async route => {
  const request = route.request()
  const url = new URL(request.url())
  const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: status === 200 ? '成功' : '服务暂不可用', data }) })
  if (url.pathname === '/api/v1/office/local-products/imports') return respond({ records: [], hasMore: false, canWrite: false })
  if (url.pathname === `/api/v1/office/local-products/${localSearchProduct.id}`) {
    return respond({ product: localSearchProduct, variants: [], images: [], canWrite: false })
  }
  if (url.pathname === '/api/v1/products/capabilities') return respond({ managed: false })
  if (url.pathname === '/api/v1/office/workspace/shared-catalog') {
    if (request.method() !== 'GET') sharedEnabled = request.postDataJSON().enabled
    return respond({ workspaceEnabled: sharedEnabled, dealer: true, effectiveVisible: sharedEnabled })
  }
  if (url.pathname === '/api/v1/products/browse/search' && request.method() === 'POST') {
    const contentType = request.headers()['content-type']
    const body = request.postData()
    smartRequests.push({ contentType, body })
    if (body.includes('unavailable.png')) return respond(null, 500)
    if (body.includes('name="scope"\r\n\r\nlocal')) return respond({ searchId: localSearchId, keywordOnly: false })
    return respond({ searchId: body.includes('name="image"') ? imageSearchId : textSearchId, keywordOnly: false })
  }
  if (url.pathname === '/api/v1/products/browse/facets') {
    const params = {
      search: (url.searchParams.get('search') || '').toLowerCase(),
    }
    facetRequests.push(params)
    const delay = nextFacetDelayMs
    nextFacetDelayMs = 0
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    return respond({
      localCategories: [], sharedCategories: dynamicFacetCategories
        ? [...new Set(filterBase(params).flatMap(product => product.categoryPath))]
        : ['DESK', 'CABINET', 'CHAIR'],
      sharedUnavailable: false,
      colors: [...new Set(products.map(product => product.colorPrimaryName).filter(Boolean))],
      advanced: buildFacets(filterBase(params)),
    })
  }
  if (url.pathname === '/api/v1/products/browse/suggestions') return respond([])
  if (url.pathname === '/api/v1/products/browse' && request.method() === 'GET') {
    if (delayUnauthorizedOnce) {
      delayUnauthorizedOnce = false
      markLateUnauthorizedStarted()
      await new Promise(resolve => { releaseLateUnauthorized = resolve })
      return respond(null, 401)
    }
    if (browseUnauthorizedOnce) { browseUnauthorizedOnce = false; return respond(null, 401) }
    const params = {
      page: Number(url.searchParams.get('page') || 1),
      size: Number(url.searchParams.get('size') || 20),
      search: (url.searchParams.get('search') || '').toLowerCase(),
      searchId: url.searchParams.get('searchId') || '',
      color: url.searchParams.get('color') || '',
      category: url.searchParams.get('category') || '',
      levels: url.searchParams.getAll('levels'),
      spaceTypes: url.searchParams.getAll('spaceTypes'),
      productTypes: url.searchParams.getAll('productTypes'),
      materials: url.searchParams.getAll('materials'),
      colors: url.searchParams.getAll('colors'),
      widthRanges: url.searchParams.getAll('widthRanges'),
      legTypes: url.searchParams.getAll('legTypes'),
      storageTypes: url.searchParams.getAll('storageTypes'),
    }
    pageRequests.push(params)
    if (failNextPage) return respond(null, 500)
    if (activeUserId === 'MOCK-USER-B') return respond({ rows: [], total: 0, catalogTotal: 0, localTotal: 0, canManageLocal: false, sharedUnavailable: false })
    if (delayNextPageMs) { const delay = delayNextPageMs; delayNextPageMs = 0; await new Promise(resolve => setTimeout(resolve, delay)) }
    if (delayListOnceMs) { const delay = delayListOnceMs; delayListOnceMs = 0; await new Promise(resolve => setTimeout(resolve, delay)) }
    if (params.searchId === localSearchId && localSearchExpired) {
      return route.fulfill({ json: { code: 410, message: '本地商品搜款已失效，请重新提交描述或参考图', data: null } })
    }
    if (params.searchId === localSearchId) return respond({
      rows: [{ local: localSearchProduct, shared: null }],
      total: 1, catalogTotal: 1, localTotal: 1, canManageLocal: false, sharedUnavailable: false,
    })
    const matching = (sharedEnabled ? filterBase(params) : []).filter(product => (
      (!params.levels.length || params.levels.includes(product.productLevel))
      && (!params.spaceTypes.length || params.spaceTypes.includes(spaceTypeOf(product.productName)))
      && (!params.productTypes.length || params.productTypes.includes(productTypeOf(product.productName)))
      && (!params.materials.length || params.materials.includes(product.material))
      && (!params.colors.length || colorsOf(product).some(color => params.colors.includes(color)))
      && (!params.widthRanges.length || params.widthRanges.includes(widthRangeOf(product.width)))
      && (!params.legTypes.length || legTypesOf(product).some(leg => params.legTypes.includes(leg)))
      && (!params.storageTypes.length || params.storageTypes.includes(storageTypeOf(product)))
      && (!params.color || (product.colorPrimaryName || '').trim() === params.color)
      && (!params.category || params.category === 'shared:' + product.categoryPath.join(' / '))
    ))
    const ranking = params.searchId === textSearchId ? ['P-90', 'P-87', 'P-81'] : ['P-89', 'P-84']
    const ordered = params.searchId ? ranking.flatMap(id => matching.filter(product => product.rspuId === id)) : matching
    return respond({
      rows: ordered.slice((params.page - 1) * params.size, params.page * params.size)
        .map(({ description, material, width, createdAt, updatedAt, ...summary }) => ({ local: null, shared: summary })),
      total: ordered.length, catalogTotal: sharedEnabled ? filterBase({ search: '' }).length : 0,
      localTotal: 0, canManageLocal: false, sharedUnavailable: false,
    })
  }
  if (/^\/api\/v1\/products\/P-\d+$/.test(url.pathname) && request.method() === 'GET') {
    const product = products.find(item => item.rspuId === url.pathname.split('/').pop())
    const hasProductMaterial = product.material === 'WO'
    return respond({
      // 该账号既非经销商主号也非录入员，后端不下发商品记录时间戳。
      ...product, createdAt: undefined, updatedAt: undefined, deletedAt: undefined, detailImageUrls: null,
      materialTags: hasProductMaterial ? ['WO'] : [],
      description: hasProductMaterial ? '架子：进口白蜡木实木' : product.description,
      variants: [{ variantId: product.rspuId + '-V1', displayName: product.productName, sizeCode: null, sizeText: null,
        dimensions: null, widthMm: product.width, productLevel: 'B', packageCount: null, packageVolumeCbm: null,
        grossWeight: null, colorCode: null, colorText: null, materialCode: null, materialText: hasProductMaterial ? null : product.material,
        status: product.status, createdAt: product.createdAt, updatedAt: product.updatedAt }],
      images: [],
    })
  }
  if (url.pathname === '/api/v1/dicts/material') return respond([{ dictCode: 'WO', dictName: '实木' }])
  if (url.pathname === '/api/v1/products' && request.method() === 'GET') return respond(products.map(({ description, material, width, ...summary }) => summary))
  if (url.pathname === '/api/v1/office/favorites/product-ids') return respond([])
  if (url.pathname === '/api/v1/office/favorites/items') return respond([])
  if (url.pathname === '/api/v1/office/favorites/folders') return respond([])
  if (url.pathname === '/api/v1/office/projects' && request.method() === 'GET') return respond([])
  if (/^\/api\/v1\/office\/projects\/[^/]+\/favorites\/(product-ids|items)$/.test(url.pathname)) return respond([])
  return respond([])
})

const dialog = page.getByRole('dialog', { name: '全部筛选' })
const cards = page.locator('[aria-label="商品卡片列表"] > *')
const chips = page.locator('.active-filter-chip')
const totalText = () => page.getByText(/共 \d+ 件商品/).first().innerText()
const quickColor = page.getByRole('combobox', { name: '筛选商品颜色' })

async function openDialog() {
  await page.getByRole('button', { name: /^全部筛选/ }).click()
  await dialog.waitFor()
}
async function pickGroup(group, optionName) {
  await dialog.locator(`section[aria-label="${group}"]`).getByRole('button', { name: optionName, exact: true }).click()
}
async function closeDialog() {
  await dialog.getByRole('button', { name: '完成', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}

function settleCatalogLayout() {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

try {
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await cards.first().waitFor()
  const pageSize = page.getByLabel('每页显示数量')
  const pager = page.getByRole('navigation', { name: '商品列表页码' })
  const pageTwo = pager.locator('[aria-current="page"]').filter({ hasText: /^2$/ })
  const nextPage = pager.getByRole('button', { name: '下一页' })

  assert.equal(await pageSize.inputValue(), 'auto')
  const automaticLabel = await pageSize.locator('option:checked').textContent()
  await nextPage.click()
  await pageTwo.waitFor()
  await cards.first().waitFor()
  const browseCallsBeforeDrawer = pageRequests.length
  await openDialog()
  await dialog.getByRole('button', { name: '关闭全部筛选' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await settleCatalogLayout()
  await pageTwo.waitFor()
  assert.equal(await pageSize.locator('option:checked').textContent(), automaticLabel)
  assert.equal(pageRequests.length, browseCallsBeforeDrawer, '打开并取消筛选时保留自动分页和当前列表')

  await pageSize.selectOption('50')
  await page.getByTestId('product-card-P-1').waitFor()
  await nextPage.click()
  const firstCardOnManualPage = page.getByTestId('product-card-P-51')
  await firstCardOnManualPage.getByRole('link').click()
  await page.waitForURL('**/products/P-51')
  await page.getByRole('link', { name: '返回商品库' }).click()
  await page.waitForURL('**/products')
  await firstCardOnManualPage.waitFor()
  await settleCatalogLayout()
  assert.equal(await pageSize.inputValue(), '50', '从详情返回时保留手动设置')
  await pageTwo.waitFor()

  await pageSize.selectOption('20')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–20'))
  assert.equal(await cards.count(), 20)
  assert.match(await totalText(), /共 90 件商品/)
  assert.equal(await chips.count(), 0)

  // 快捷颜色、分类及每页条数变动都必须回到第一页，不能沿用旧页码。
  for (const [label, value] of [['筛选商品颜色', '蜜芽胡桃+雅士白'], ['筛选产品分类', 'shared:DESK'], ['每页显示数量', '50']]) {
    await page.getByRole('button', { name: '下一页' }).click()
    await page.waitForFunction(() => document.body.innerText.includes('正在显示 21–40'))
    await page.getByRole('combobox', { name: label }).selectOption(value)
    await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–'))
    assert.equal(pageRequests.at(-1).page, 1, label + ' 修改后回到第一页')
    await page.getByRole('combobox', { name: label }).selectOption(label === '每页显示数量' ? '20' : '')
    await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品') && document.body.innerText.includes('正在显示 1–20'))
  }

  // 输入未完成不刷新列表和筛选基数，只有回车/搜索按钮才提交。
  const searchInput = page.getByLabel('搜索商品名称或编码')
  const requestsBeforeTyping = pageRequests.length
  const facetsBeforeTyping = facetRequests.length
  await searchInput.pressSequentially('职', { delay: 20 })
  await page.waitForTimeout(400)
  await searchInput.pressSequentially('员', { delay: 20 })
  await page.waitForTimeout(400)
  assert.equal(pageRequests.length, requestsBeforeTyping, '输入过程中不得请求商品列表')
  assert.equal(facetRequests.length, facetsBeforeTyping, '输入过程中不得刷新筛选基数')

  // 新搜索不等待旧选项；迟到的旧选项不能覆盖当前基础集。
  nextFacetDelayMs = 1000
  const oldFacetsStarted = page.waitForRequest(request => request.url().includes('/browse/facets?') && new URL(request.url()).searchParams.get('search') === '职员')
  await searchInput.fill('职员')
  await searchInput.press('Enter')
  await oldFacetsStarted
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  const newFacetsFinished = page.waitForResponse(response => response.url().includes('/browse/facets?') && new URL(response.url()).searchParams.get('search') === '主管')
  await searchInput.fill('主管')
  await searchInput.press('Enter')
  await newFacetsFinished
  await page.waitForTimeout(1200)
  await openDialog()
  const spaces = dialog.locator('section[aria-label="空间类型"]')
  assert.equal(await spaces.getByRole('button', { name: '职员空间', exact: true }).isDisabled(), true)
  assert.equal(await spaces.getByRole('button', { name: '主管空间', exact: true }).isDisabled(), false)
  assert.equal(facetRequests.at(-1).search, '主管')
  await closeDialog()
  await searchInput.fill('')
  await searchInput.press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))

  // 点选立即筛选，弹层保持打开
  await openDialog()
  const gridBox = await page.locator('[aria-label="商品卡片列表"]').boundingBox()
  const dialogBox = await dialog.boundingBox()
  assert.ok(dialogBox.y > 100, '面板从工具栏区域开始')
  assert.ok(dialogBox.x + dialogBox.width <= gridBox.x + 1, '高级筛选位于左栏，不遮挡商品区')

  // 关闭后可从左栏原按钮再次打开。
  await closeDialog()
  await dialog.waitFor({ state: 'hidden' })
  await openDialog()
  await pickGroup('空间类型', '职员空间')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  assert.equal(await chips.count(), 1)
  assert.equal(await dialog.isVisible(), true, '点选后面板保持打开可继续多选')
  assert.equal(pageRequests.at(-1).page, 1)
  assert.deepEqual(pageRequests.at(-1).spaceTypes, ['STAFF'])

  // 再次点击取消选中，立即恢复
  await pickGroup('空间类型', '职员空间')
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))
  assert.equal(await chips.count(), 0)

  // 完成关闭，已应用条件保留
  await closeDialog()
  assert.equal(await chips.count(), 0)

  // 弹层回显 + Esc 关闭不改变已应用条件
  await openDialog()
  await pickGroup('空间类型', '职员空间')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  await closeDialog()
  await openDialog()
  assert.equal(await dialog.locator('section[aria-label="空间类型"]').getByRole('button', { name: '职员空间', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await chips.count(), 1)
  assert.match(await totalText(), /共 60 件商品/)

  // 清空立即生效
  await openDialog()
  await dialog.getByRole('button', { name: '清空', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))
  assert.equal(await chips.count(), 0)
  await closeDialog()

  // 滚动时页签追踪分组
  await openDialog()
  await page.locator('.af-body').evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.waitForTimeout(250)
  assert.equal((await dialog.locator('.af-tab.is-active').innerText()).trim(), '收纳分类', '滚动到底部页签追踪到收纳分类')
  await page.locator('.af-body').evaluate(el => { el.scrollTop = 0 })
  await page.waitForTimeout(250)
  assert.equal((await dialog.locator('.af-tab.is-active').innerText()).trim(), '产品等级', '滚回顶部页签追踪到产品等级')
  await closeDialog()

  // 尺寸区间筛选
  await openDialog()
  await pickGroup('尺寸分类', '1.2–1.6m')
  await page.waitForFunction(() => document.body.innerText.includes('共 80 件商品'))
  assert.deepEqual(pageRequests.at(-1).widthRanges, ['R1200_1600'])
  await closeDialog()
  await chips.filter({ hasText: '1.2–1.6m' }).waitFor()

  // 单删标签
  await chips.first().click()
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))
  assert.equal(await chips.count(), 0)

  // 快捷颜色筛选独立于高级筛选标签
  await quickColor.selectOption('液态银')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  assert.equal(await chips.count(), 0)

  // 高级筛选叠加快捷条件
  await openDialog()
  await pickGroup('产品分类', '椅类')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  assert.equal(await chips.count(), 1)
  await closeDialog()

  // 应用失败保留旧列表并提示，重试成功
  failNextPage = true
  await openDialog()
  await pickGroup('收纳分类', '高柜')
  await dialog.getByRole('alert').waitFor()
  assert.ok((await dialog.getByRole('alert').innerText()).length > 0)
  assert.match(await totalText(), /共 5 件商品/)
  assert.equal(await chips.count(), 1)
  assert.equal(await dialog.locator('section[aria-label="收纳分类"]').getByRole('button', { name: '高柜', exact: true }).getAttribute('aria-pressed'), 'false')
  failNextPage = false
  await pickGroup('收纳分类', '高柜')
  await page.getByText('没有找到匹配的商品').waitFor()
  assert.equal(await chips.count(), 2)
  await closeDialog()

  // 清空全部高级标签，快捷颜色仍生效；再清空快捷条件恢复 100
  await page.getByRole('button', { name: '清空全部', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  assert.equal(await chips.count(), 0)
  await quickColor.selectOption('')
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))

  // 搜索后筛选回到第一页
  await page.getByLabel('搜索商品名称或编码').fill('职员台')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  await page.getByRole('button', { name: '下一页' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 21–40'))
  await openDialog()
  const pageTwoFilterRequests = pageRequests.length
  delayListOnceMs = 1500
  await pickGroup('产品等级', 'B级')
  await page.getByText('应用中…', { exact: true }).waitFor()
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–20'))
  await page.getByText('应用中…', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(pageRequests.length, pageTwoFilterRequests + 1, '第二页应用高级筛选只能请求一次第一页')
  assert.equal(pageRequests.at(-1).page, 1)
  await closeDialog()

  // 清空条件恢复全部
  await page.getByRole('button', { name: '清空条件', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))
  assert.equal(pageRequests.at(-1).search, '')
  assert.deepEqual(pageRequests.at(-1).levels, [])
  assert.deepEqual(pageRequests.at(-1).productTypes, [])

  // 清空条件后立即离开再返回，旧关键词不得复活
  await page.getByLabel('搜索商品名称或编码').fill('办公椅')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  await page.waitForFunction(() => { const el = document.querySelector('[aria-label="搜索商品名称或编码"]'); return el && el.value === '办公椅' })
  delayListOnceMs = 1500
  await page.getByRole('button', { name: '清空条件', exact: true }).click()
  await openImportRecords()
  await page.goBack()
  await page.waitForURL(url => url.pathname === '/products')
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))
  const searchValueAfterReturn = await page.evaluate(() => document.querySelector('[aria-label="搜索商品名称或编码"]')?.value)
  assert.equal(searchValueAfterReturn, '', '清空条件后离开再返回，旧关键词不得复活')
  assert.equal(await chips.count(), 0)

  // 普通搜索也应立即作废旧快照，不只覆盖“清空条件”按钮
  await page.getByLabel('搜索商品名称或编码').fill('办公椅')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  delayListOnceMs = 1500
  const delayedSearch = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/products/browse'
    && new URL(request.url()).searchParams.get('search') === '职员台')
  await page.getByLabel('搜索商品名称或编码').fill('职员台')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await delayedSearch
  await openImportRecords()
  await page.goBack()
  await page.waitForURL(url => url.pathname === '/products')
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))
  assert.equal(await page.getByLabel('搜索商品名称或编码').inputValue(), '', '搜索请求未返回就离开，旧关键词不得复活')
  assert.equal(await chips.count(), 0)

  // 列表先返回、facets 后返回时，缓存不得拼成“新列表 + 旧 facets”
  dynamicFacetCategories = true
  const chairFacets = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse/facets'
    && new URL(response.url()).searchParams.get('search') === '办公椅')
  await page.getByLabel('搜索商品名称或编码').fill('办公椅')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await chairFacets
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  await page.waitForFunction(() => {
    const options = [...document.querySelectorAll('select[aria-label="筛选产品分类"] option')].map(option => option.value)
    return options.includes('shared:CHAIR') && !options.includes('shared:DESK')
  })
  nextFacetDelayMs = 1500
  await page.getByLabel('搜索商品名称或编码').fill('职员台')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  await openImportRecords()
  nextFacetDelayMs = 1500
  await page.goBack()
  await page.waitForURL(url => url.pathname === '/products')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  assert.equal(await page.locator('select[aria-label="筛选产品分类"] option[value="shared:CHAIR"]').count(), 0,
    '新关键词列表不得恢复旧关键词 facets')
  await page.waitForFunction(() => document.querySelector('select[aria-label="筛选产品分类"] option[value="shared:DESK"]'))
  dynamicFacetCategories = false
  await page.getByRole('button', { name: '清空条件', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 90 件商品'))

  // 过期响应不覆盖新条件
  delayNextPageMs = 900
  void quickColor.selectOption('雅士白')
  await page.waitForTimeout(80)
  await quickColor.selectOption('液态银')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'), null, { timeout: 5000 })
  await page.waitForTimeout(1400)
  assert.match(await totalText(), /共 5 件商品/)
  assert.equal(await quickColor.inputValue(), '液态银')

  // 刷新保留高级筛选
  await openDialog()
  await pickGroup('产品分类', '椅类')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  await closeDialog()
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  await page.waitForTimeout(300)
  assert.deepEqual(pageRequests.at(-1).productTypes, ['CHAIR'])

  // 面板打开时可直接点击商品进入详情（非模态）
  await openDialog()
  await page.locator('[aria-label="商品卡片列表"] a').first().click()
  await page.waitForURL(/\/products\/P-\d+/)
  await page.getByRole('region', { name: '商品资料' }).getByText('实木', { exact: true }).waitFor()
  await page.getByText('架子：进口白蜡木实木', { exact: true }).waitFor()
  await page.getByRole('region', { name: '商品规格' }).getByText('实木', { exact: true }).waitFor()
  assert.equal(await page.getByText('见商品资料', { exact: true }).count(), 0, '规格材质缺失时直接回落商品材质')
  assert.equal(await page.getByText('商品记录', { exact: true }).count(), 0, '普通账号看不到商品记录')
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })

  // Smart search submits once, carries only the search ID on later pages, and keeps selected filters.
  await page.getByRole('combobox', { name: '筛选产品分类' }).selectOption('shared:CHAIR')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  await openDialog()
  await pickGroup('产品分类', '椅类')
  await closeDialog()
  await page.getByRole('button', { name: '描述搜款' }).click()
  await page.getByLabel('输入商品描述').fill('浅蓝网背访客椅')
  assert.equal(smartRequests.length, 0)
  await page.getByLabel('输入商品描述').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 2 件商品'))
  assert.match(smartRequests[0].contentType, /^multipart\/form-data; boundary=/)
  assert.match(smartRequests[0].body, /浅蓝网背访客椅/)
  assert.equal(pageRequests.at(-1).searchId, textSearchId)
  assert.equal(pageRequests.at(-1).search, '')
  assert.deepEqual(pageRequests.at(-1).productTypes, ['CHAIR'])
  assert.match(await cards.first().innerText(), /办公椅 5/)

  const file = page.getByLabel('上传搜款参考图')
  await file.setInputFiles({ name: 'chair.png', mimeType: 'image/png', buffer: Buffer.from('placeholder') })
  await page.waitForFunction(() => document.body.innerText.includes('共 1 件商品'))
  assert.match(smartRequests[1].body, /filename="chair.png"/)
  assert.equal(pageRequests.at(-1).searchId, imageSearchId)
  assert.deepEqual(pageRequests.at(-1).productTypes, ['CHAIR'])
  await file.setInputFiles({ name: 'unavailable.png', mimeType: 'image/png', buffer: Buffer.from('placeholder') })
  await page.getByRole('alert').waitFor()
  assert.match(await totalText(), /共 1 件商品/)

  const localBrowse = page.waitForResponse(response => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v1/products/browse'
    && !new URL(response.url()).searchParams.has('searchId'))
  await page.getByRole('switch', { name: '公共库' }).click()
  await localBrowse
  assert.equal(await page.getByRole('switch', { name: '公共库' }).getAttribute('aria-checked'), 'false')
  await page.waitForFunction(() => !document.body.innerText.includes('公共库搜款：'))
  assert.equal(pageRequests.at(-1).searchId, '')
  await page.getByRole('button', { name: '描述搜款' }).click()
  await page.getByLabel('输入商品描述').fill('工作区里的蓝色访客椅')
  await page.getByLabel('输入商品描述').press('Enter')
  await page.getByText(/本地商品搜款/).waitFor()
  await cards.first().getByText('本地蓝色访客椅', { exact: true }).waitFor()
  assert.match(await cards.first().innerText(), /本地蓝色访客椅/)
  assert.equal(pageRequests.at(-1).searchId, localSearchId)
  assert.match(smartRequests.at(-1).body, /name="scope"\r\n\r\nlocal/)
  await cards.first().getByRole('link').click()
  await page.waitForURL(/\/products\/local\/LOCAL-MOCK-CHAIR/)
  localSearchExpired = true
  await page.goBack()
  await page.getByText('智能搜款已过期，请重新提交描述或参考图。', { exact: true }).waitFor()
  await page.waitForFunction(() => !document.body.innerText.includes('本地蓝色访客椅'))
  assert.equal(pageRequests.at(-1).searchId, '')
  assert.equal(await page.getByRole('button', { name: '退出智能搜款' }).count(), 0)
  await page.getByRole('switch', { name: '公共库' }).click()
  await page.getByRole('button', { name: '参考图搜款' }).waitFor()

  // 后续 401 由点击刷新触发，避免测试调整视口时的自动回源抢先消耗模拟响应。
  await pageSize.selectOption('20')
  await cards.first().waitFor()
  // 手机 390×844 全屏弹层
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /筛选条件/ }).click()
  await page.getByRole('button', { name: /^全部筛选/ }).click()
  await dialog.waitFor()
  const footer = await page.locator('[data-testid="advanced-filter-footer"]').boundingBox()
  assert.ok(footer, '底部按钮区域应可见')
  assert.ok(footer.y + footer.height <= 844, '底部按钮应完整位于视口内')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, '弹层不得产生横向溢出')
  await closeDialog()

  assert.deepEqual(pageErrors, [], `页面脚本错误: ${pageErrors.join('; ')}`)
  await page.setViewportSize({ width: 1600, height: 1000 })
  const lateRequestStarted = new Promise(resolve => { markLateUnauthorizedStarted = resolve })
  delayUnauthorizedOnce = true
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await lateRequestStarted
  activeUserId = 'MOCK-USER-B'
  await openImportRecords()
  await page.getByText('账号B', { exact: true }).waitFor()
  const authChecksBeforeLateResponse = authMeRequests
  await page.evaluate(() => { window.__accountBPageReady = true })
  const lateResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse' && response.status() === 401)
  releaseLateUnauthorized()
  await lateResponse
  await page.waitForTimeout(200)
  assert.equal(authMeRequests, authChecksBeforeLateResponse, 'A 的迟到 401 不得重新检查 B 的会话')
  assert.equal(await page.evaluate(() => window.__accountBPageReady), true, 'A 的迟到 401 不得刷新 B 页面')
  assert.equal(new URL(page.url()).pathname, '/products/import-records')
  assert.deepEqual(pageErrors, [], `迟到 401 后页面脚本错误: ${pageErrors.join('; ')}`)

  activeUserId = 'MOCK-USER'
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await cards.first().waitFor()
  activeUserId = 'MOCK-USER-B'
  browseUnauthorizedOnce = true
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await page.getByText('账号B', { exact: true }).waitFor()
  await page.getByText('商品库还是空的', { exact: true }).waitFor()
  assert.equal(await page.locator('[data-testid^="product-card-"]').count(), 0)
  assert.equal(new URL(page.url()).pathname, '/products')

  activeUserId = null
  browseUnauthorizedOnce = true
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === '/products')
  await page.getByText('登录已失效，请重新登录。', { exact: true }).waitFor()
  console.log('e2e-product-filters: all assertions passed')
} catch (error) {
  await page.screenshot({ path: 'C:/Users/34717/AppData/Local/Temp/merge-debug.png' }).catch(() => {})
  console.error('BODY_TEXT:', (await page.locator('body').innerText()).slice(0, 600))
  console.error('PAGE_REQUESTS:', JSON.stringify(pageRequests.map(params => ({
    page: params.page, search: params.search, levels: params.levels,
    spaceTypes: params.spaceTypes, productTypes: params.productTypes, materials: params.materials,
    colors: params.colors, widthRanges: params.widthRanges, legTypes: params.legTypes,
    storageTypes: params.storageTypes, color: params.color,
  })), null, 1))
  throw error
} finally {
  await browser.close()
}
