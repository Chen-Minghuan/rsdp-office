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
const ALLOWED_COLORS = ['雅士白', '蜜芽胡桃', '液态银', '纳柯', '白色']
const FEATURE_LABELS = {
  CABLE_HOLE: '带穿线孔', UPHOLSTERED_SEAT: '软包坐卧', NAP: '可午休', TABLE_TOP: '桌几台面',
  LEISURE: '休闲放松', MODULAR: '模块组合', TUCK_UNDER_DESK: '可推入桌底', FOLDABLE: '可折叠伸缩', SPACE_SAVING: '省空间',
}
const FEATURE_ORDER = Object.keys(FEATURE_LABELS)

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
function featuresOf(product) {
  if (product.productName.includes('职员台')) return ['CABLE_HOLE', 'TUCK_UNDER_DESK']
  if (product.productName.includes('办公椅')) return ['UPHOLSTERED_SEAT', 'LEISURE']
  return []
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

// 与后端 CatalogColorWords 对齐：颜色文本拆成单色词，配置/工艺/图样词不作为颜色选项。
const COLOR_NON_WORD = /灯带|带灯|电力轨道|轨道|独立副柜|副柜|独立升降台|升降台|双电机|电机|烧水壶|乌金石|茶盘|铝框|钢脚|生态皮|图样|手绘|不统一/
function colorWords(raw) {
  return [...new Set(String(raw || '').split(/[+\s/／，,、]+/)
    .map(part => part.trim().replace(/(实色漆|混纺)+$/, ''))
    .filter(word => word && !COLOR_NON_WORD.test(word)))]
}
// 与后端一致：忽略末尾「色」归并同义写法（黑/黑色），匹配按整词而非子串。
const colorKey = word => word.length > 1 && word.endsWith('色') ? word.slice(0, -1) : word
const colorDisplay = (key, word) => key.length === 1 ? key + '色' : (word.endsWith('色') ? word : key)
function expandColors(raws) {
  const byKey = new Map()
  for (const raw of raws) {
    for (const word of colorWords(raw)) {
      const key = colorKey(word)
      const current = byKey.get(key)
      if (!current || (!current.endsWith('色') && word.endsWith('色'))) byKey.set(key, colorDisplay(key, word))
    }
  }
  return [...byKey.values()]
}
// 与后端 CatalogColorWords.matches 对齐：筛选值同样拆词并要求所有颜色词都命中（AND），兼容旧组合色值；空串/全配置词不匹配。
const matchesColor = (raw, color) => {
  if (!color || !String(color).trim()) return false
  const wantedKeys = [...new Set(colorWords(color).map(colorKey))]
  if (!wantedKeys.length) return false
  const actualKeys = new Set(colorWords(raw).map(colorKey))
  return wantedKeys.every(key => actualKeys.has(key))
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
// 职员台 60、主管台 20、文件柜 5、办公椅 5，加 120 条会议桌凑够 210 条在售数据，覆盖 100/150/200 分页。
for (let k = 1; k <= 60; k++) add(`1.4米职员台 ${k}`, '蜜芽胡桃+雅士白', '钢脚', 'PB', 1400, 'active')
for (let k = 1; k <= 20; k++) add(`1.6米主管台 ${k}`, '纳柯+液态银', '支撑柜带抽屉，钢脚', 'PB', 1600, 'active')
for (let k = 1; k <= 5; k++) add(`2米文件柜 ${k}`, '雅士白', '高柜', 'PB', 1200, 'active')
for (let k = 1; k <= 5; k++) add(`办公椅 ${k}`, '液态银', '', 'WO', 600, 'active')
for (let k = 1; k <= 120; k++) add(`3米会议桌 ${k}`, '白色', '', 'PB', 3000, 'active')
for (let k = 1; k <= 10; k++) add(`1.2米双人位 ${k}`, k % 2 ? '黑+电力轨道' : '黑色 胡桃色+暮山黑橡+电力轨道', '', 'WO', 1200, 'inactive')

function buildFacets(base) {
  const tally = values => values.reduce((map, value) => map.set(value, (map.get(value) || 0) + 1), new Map())
  const widthRangeCounts = tally(base.map(product => widthRangeOf(product.width)))
  const levelCounts = tally(base.map(product => product.productLevel))
  const spaceCounts = tally(base.map(product => spaceTypeOf(product.productName)))
  const typeCounts = tally(base.map(product => productTypeOf(product.productName)))
  const storageCounts = tally(base.map(product => storageTypeOf(product)))
  const legCounts = tally(base.flatMap(product => legTypesOf(product)))
  const colorCounts = tally(base.flatMap(product => colorsOf(product)))
  const featureCounts = tally(base.flatMap(product => featuresOf(product)))
  const materialCounts = tally(base.map(product => product.material))
  const option = (code, label, count) => ({ code, label, count, disabled: count === 0 })
  const group = (order, labels, counts) => order.map(code => option(code, labels[code] ?? code, counts.get(code) || 0))
  return {
    groups: {
      levels: group(['S', 'A', 'B', 'C'], { S: 'S级', A: 'A级', B: 'B级', C: 'C级' }, levelCounts),
      spaceTypes: group(['STAFF', 'MANAGER', 'SENIOR_MANAGER', 'PRESIDENT', 'MEETING', 'NEGOTIATION', 'RECEPTION', 'PANTRY'],
        { STAFF: '职员空间', MANAGER: '主管空间', SENIOR_MANAGER: '高管空间', PRESIDENT: '总裁空间', MEETING: '会议空间', NEGOTIATION: '洽谈空间', RECEPTION: '接待空间', PANTRY: '茶水空间' }, spaceCounts),
      productTypes: group(['DESK', 'CABINET', 'CHAIR', 'SOFA'],
        { DESK: '桌类', CABINET: '柜类', CHAIR: '椅子', SOFA: '沙发' }, typeCounts),
      materials: [...materialCounts.keys()].sort().map(code => option(code, code, materialCounts.get(code))),
      colors: [...colorCounts.keys()].map(code => option(code, code, colorCounts.get(code))),
      features: FEATURE_ORDER.map(code => option(code, FEATURE_LABELS[code], featureCounts.get(code) || 0)),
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
let localColorProbe = false
// 仅追加到 facets 顶层 colors，不改变商品 mock 行数与既有筛选计数。
const SWATCH_PROBE_COLORS = ['薄荷绿', '雾霾蓝', '黄棕色实色漆', '侘寂浅色', '未识别XYZ']
const localColorProducts = [
  { id: "LOCAL-C1", revision: 1, name: "本地藏蓝休闲椅", categoryCode: "CHR", factoryModel: "LOCAL-C1-M" },
  { id: "LOCAL-C2", revision: 1, name: "本地藏蓝矮凳", categoryCode: "CHR", factoryModel: "LOCAL-C2-M" },
]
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
      localCategories: localColorProbe ? ['CHR'] : [], sharedCategories: dynamicFacetCategories
        ? [...new Set(filterBase(params).flatMap(product => product.categoryPath))]
        : ['DESK', 'CABINET', 'CHAIR', '桌类', '桌', 'DESK'],
      sharedUnavailable: false,
      colors: [...expandColors(products.map(product => product.colorPrimaryName)), ...SWATCH_PROBE_COLORS, ...(localColorProbe ? ["本地藏蓝"] : [])],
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
      size: Number(url.searchParams.get('size') || 100),
      search: (url.searchParams.get('search') || '').toLowerCase(),
      searchId: url.searchParams.get('searchId') || '',
      color: url.searchParams.get('color') || '',
      category: url.searchParams.get('category') || '',
      levels: url.searchParams.getAll('levels'),
      spaceTypes: url.searchParams.getAll('spaceTypes'),
      productTypes: url.searchParams.getAll('productTypes'),
      materials: url.searchParams.getAll('materials'),
      colors: url.searchParams.getAll('colors'),
      features: url.searchParams.getAll('features'),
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
      && (!params.features.length || featuresOf(product).some(feature => params.features.includes(feature)))
      && (!params.widthRanges.length || params.widthRanges.includes(widthRangeOf(product.width)))
      && (!params.legTypes.length || legTypesOf(product).some(leg => params.legTypes.includes(leg)))
      && (!params.storageTypes.length || params.storageTypes.includes(storageTypeOf(product)))
      && (!params.color || matchesColor(product.colorPrimaryName, params.color))
      && (!params.category || params.category === 'shared:' + product.categoryPath.join(' / '))
    ))
    const ranking = params.searchId === textSearchId ? ['P-90', 'P-87', 'P-81'] : ['P-89', 'P-84']
    const ordered = params.searchId ? ranking.flatMap(id => matching.filter(product => product.rspuId === id)) : matching
    // 模拟后端 matchLocal && !advancedActive：快捷颜色/字典分类不排除本地商品，高级筛选生效时才排除。
    const advancedActive = params.levels.length + params.spaceTypes.length + params.productTypes.length + params.materials.length
      + params.colors.length + params.features.length + params.widthRanges.length + params.legTypes.length + params.storageTypes.length > 0
    const localMatching = !localColorProbe || advancedActive ? [] : localColorProducts.filter(item =>
      (!params.category || params.category === 'local:' + item.categoryCode)
      && (!params.color || params.color === "本地藏蓝") && (!params.search || item.name.toLowerCase().includes(params.search)))
    const combined = [
      ...localMatching.map(item => ({ local: item, shared: null })),
      ...ordered.map(({ description, material, width, createdAt, updatedAt, ...summary }) => ({ local: null, shared: summary })),
    ]
    return respond({
      rows: combined.slice((params.page - 1) * params.size, params.page * params.size),
      total: combined.length, catalogTotal: sharedEnabled ? filterBase({ search: '' }).length : 0,
      localTotal: localMatching.length, canManageLocal: false, sharedUnavailable: false,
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
  if (url.pathname === '/api/v1/dicts/category') return respond([{ dictCode: 'CHR', dictName: '椅子' }])
  if (url.pathname === '/api/v1/products' && request.method() === 'GET') return respond(products.map(({ description, material, width, ...summary }) => summary))
  if (url.pathname === '/api/v1/office/favorites/product-ids') return respond([])
  if (url.pathname === '/api/v1/office/favorites/items') return respond([])
  if (url.pathname === '/api/v1/office/favorites/folders') return respond([])
  if (url.pathname === '/api/v1/office/projects' && request.method() === 'GET') return respond([])
  if (/^\/api\/v1\/office\/projects\/[^/]+\/favorites\/(product-ids|items)$/.test(url.pathname)) return respond([])
  return respond([])
})

const cards = page.locator('[aria-label="商品卡片列表"] > *')
const chips = page.locator('.active-filter-chip')
const filterGroups = page.locator('.catalog-filter-groups')
const GROUP_KEYS = {
  '产品等级': 'levels', '空间场景': 'spaceTypes', '产品品类': 'productTypes', '商品分类': 'category',
  '颜色材质': 'color-material', '功能特点': 'features', '尺寸分类': 'widthRanges', '桌脚分类': 'legTypes', '收纳分类': 'storageTypes',
}
const groupSection = labelOrKey => filterGroups.getByTestId(`filter-group-${GROUP_KEYS[labelOrKey] || labelOrKey}`)
const filterChip = (groupKey, code) => filterGroups.locator(`[data-testid="filter-chip-${groupKey}"][data-value="${code}"]`)
const categoryChip = value => filterChip('category', value.startsWith('shared:') || value.startsWith('local:') ? value : `shared:${value}`)
const totalText = () => page.getByText(/共 \d+ 件商品/).first().innerText()
const pickChip = (groupKey, code) => filterChip(groupKey, code).click()
const clearGroup = group => groupSection(group).getByRole('button', { name: '清空', exact: true }).click()

function settleCatalogLayout() {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

// pageSize 改变会立即重算“正在显示”区间，断言请求记录前先等骨架屏消失并完成两轮渲染。
async function waitForListSettled() {
  await settleCatalogLayout()
  await page.waitForFunction(() => !document.querySelector('[aria-label="正在加载商品"]'))
}

try {
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await cards.first().waitFor()
  const pageSize = page.getByLabel('每页显示数量')
  const customSizeInput = page.getByLabel('自定义每页数量')
  const pager = page.getByRole('navigation', { name: '商品列表页码' })
  const nextPage = pager.getByRole('button', { name: '下一页' })
  const firstPageButton = pager.getByRole('button', { name: '首页' })

  // 每页默认 100，提供 100/150/200/自定义，不再提供自动或旧下拉入口。
  assert.equal(await pageSize.inputValue(), '100')
  assert.equal(await pageSize.locator('option:checked').textContent(), '100 条')
  assert.deepEqual(await pageSize.locator('option').allTextContents(), ['100 条', '150 条', '200 条', '自定义'])
  assert.equal(await customSizeInput.count(), 0)
  assert.equal(await page.getByRole('button', { name: /^全部筛选/ }).count(), 0)
  assert.equal(await page.getByRole('combobox', { name: '筛选商品颜色' }).count(), 0)
  assert.equal(await page.getByRole('combobox', { name: '筛选产品分类' }).count(), 0)
  await page.getByText('等级、空间、品类、材质、功能等筛选仅作用于公共库').waitFor()
  assert.match(await totalText(), /共 210 件商品/)
  assert.equal(await cards.count(), 100)

  // 分组顺序固定，目录路径仅按实际筛选值去重。
  assert.deepEqual(await filterGroups.locator('section.filter-group').evaluateAll(sections => sections.map(el => el.getAttribute('aria-label'))), [
    '产品等级', '空间场景', '产品品类', '商品分类', '颜色材质', '功能特点', '尺寸分类', '桌脚分类', '收纳分类',
  ])
  const categoryGroup = groupSection('商品分类')
  assert.equal(await categoryGroup.locator('[data-testid="filter-chip-category"]').count(), 5)
  for (const code of ['DESK', 'CABINET', 'CHAIR', '桌类', '桌']) {
    await categoryChip(code).waitFor()
  }
  const chipListStyle = await groupSection('空间场景').locator('.chip-list').evaluate(el => {
    const style = getComputedStyle(el)
    return { maxHeight: style.maxHeight, overflowY: style.overflowY }
  })
  assert.deepEqual(chipListStyle, { maxHeight: '188px', overflowY: 'auto' }, '组内超过约 6 行时内部滚动且无展开按钮')
  assert.equal(await groupSection('空间场景').getByRole('button', { name: /展开全部/ }).count(), 0)

  // 100/150/200 切换回第一页并改变列表请求 size。
  await nextPage.click()
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 101–200'))
  await pageSize.selectOption('150')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–150'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).size, 150)
  assert.equal(pageRequests.at(-1).page, 1)
  assert.equal(await cards.count(), 150)

  // 第 2 页进入详情再返回，保留手动每页 150 与第 2 页缓存。
  await nextPage.click()
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 151–210'))
  const firstCardOnPageTwo = page.getByTestId('product-card-P-151')
  await firstCardOnPageTwo.waitFor()
  await firstCardOnPageTwo.getByRole('link').click()
  await page.waitForURL('**/products/P-151')
  await page.getByRole('link', { name: '返回商品库' }).click()
  await page.waitForURL('**/products')
  await firstCardOnPageTwo.waitFor()
  await settleCatalogLayout()
  assert.equal(await pageSize.inputValue(), '150', '从详情返回时保留手动设置的每页数量')
  assert.match(await totalText(), /共 210 件商品/)

  await pageSize.selectOption('200')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–200'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).size, 200)

  // 自定义输入：回车与失焦生效，越界/非法值回退 100。
  await pageSize.selectOption('custom')
  assert.equal(await customSizeInput.isVisible(), true)
  assert.equal(await pageSize.inputValue(), 'custom')
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).size, 200, '仅选择自定义尚未应用数值时不发新请求')
  await customSizeInput.fill('20')
  await customSizeInput.press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–20'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).size, 20)
  assert.equal(pageRequests.at(-1).page, 1)
  assert.equal(await cards.count(), 20)
  assert.equal(await pageSize.inputValue(), 'custom')

  await customSizeInput.fill('30')
  await customSizeInput.blur()
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–30') && document.body.innerText.includes('共 210 件商品'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).size, 30)

  for (const invalid of ['0', '501', '-3', '']) {
    // 先回到自定义 20，确保下一次回退一定会发出 size=100 的新请求。
    await customSizeInput.fill('20')
    await customSizeInput.press('Enter')
    await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–20'))
    await waitForListSettled()
    const fallbackResponse = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/v1/products/browse' && url.searchParams.get('size') === '100'
    })
    await customSizeInput.fill(invalid)
    await customSizeInput.press('Enter')
    await fallbackResponse
    await waitForListSettled()
    assert.equal(await customSizeInput.inputValue(), '100', `非法每页数量 ${JSON.stringify(invalid)} 输入框回显 100`)
    await waitForListSettled()
    assert.equal(pageRequests.at(-1).size, 100, `非法每页数量 ${JSON.stringify(invalid)} 请求 size 回退 100`)
    assert.equal(await pageSize.inputValue(), 'custom')
  }
  await pageSize.selectOption('100')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–100'))
  assert.equal(await customSizeInput.count(), 0, '切回固定档位后收起自定义输入框')
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).size, 100)

  // 商品分类单选 chip：选中、互斥切换、再点取消、组内清空，均回第 1 页。
  await nextPage.click()
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 101–200'))
  await categoryChip('DESK').click()
  await page.waitForFunction(() => document.body.innerText.includes('共 200 件商品'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).page, 1)
  assert.equal(pageRequests.at(-1).category, 'shared:DESK')
  await categoryChip('CHAIR').click()
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品') && document.body.innerText.includes('正在显示 1–5'))
  assert.equal(await categoryChip('DESK').getAttribute('aria-pressed'), 'false')
  assert.equal(await categoryChip('CHAIR').getAttribute('aria-pressed'), 'true')
  assert.equal(await chips.count(), 0, '商品分类不混入高级筛选已选标签')
  await categoryChip('CHAIR').click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).category, '')

  // 平铺 chip 多选立即生效、再点取消、组间 AND / 功能组内 OR。
  await pickChip('spaceTypes', 'STAFF')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  assert.equal(await chips.count(), 1)
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).page, 1)
  assert.deepEqual(pageRequests.at(-1).spaceTypes, ['STAFF'])
  assert.equal(await filterChip('spaceTypes', 'STAFF').getAttribute('aria-pressed'), 'true')

  await pickChip('features', 'CABLE_HOLE')
  await page.waitForFunction(() => {
    const match = document.body.innerText.match(/共 (\d+) 件商品/)
    return match && Number(match[1]) === 60 && document.querySelectorAll('.active-filter-chip').length === 2
  })
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).features, ['CABLE_HOLE'], 'features 作为查询参数传给后端')

  // 组间 AND：办公椅空间类型为 UNSPECIFIED，叠加职员空间后仍只有 60 条职员台。
  await pickChip('features', 'UPHOLSTERED_SEAT')
  await page.waitForFunction(() => {
    const match = document.body.innerText.match(/共 (\d+) 件商品/)
    return match && Number(match[1]) === 60 && document.querySelectorAll('.active-filter-chip').length === 3
  })
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).features, ['CABLE_HOLE', 'UPHOLSTERED_SEAT'])
  assert.deepEqual(pageRequests.at(-1).spaceTypes, ['STAFF'])
  assert.equal(await chips.count(), 3)

  // 取消空间限制后，功能特点组内 OR：职员台（穿线孔）60 + 办公椅（软包坐卧）5 = 65 条。
  await pickChip('spaceTypes', 'STAFF')
  await page.waitForFunction(() => document.body.innerText.includes('共 65 件商品'))
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).spaceTypes, [])
  assert.deepEqual(pageRequests.at(-1).features, ['CABLE_HOLE', 'UPHOLSTERED_SEAT'])
  assert.equal(await chips.count(), 2)

  // 重新选上空间场景，为下面的单组清空用例恢复组间 AND 状态。
  await pickChip('spaceTypes', 'STAFF')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  await waitForListSettled()
  assert.equal(await chips.count(), 3)

  // 单组清空只清该组：功能特点清空后空间场景仍保留。
  await clearGroup('功能特点')
  await page.waitForFunction(() => {
    const match = document.body.innerText.match(/共 (\d+) 件商品/)
    return match && Number(match[1]) === 60 && document.querySelector('[data-testid="filter-group-spaceTypes"] [aria-pressed="true"]')
  })
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).features, [])
  assert.deepEqual(pageRequests.at(-1).spaceTypes, ['STAFF'])
  assert.equal(await chips.count(), 1)
  await pickChip('spaceTypes', 'STAFF')
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  assert.equal(await chips.count(), 0)

  // 颜色材质：颜色为本地+公共单选快捷筛选（不计高级标签），材质为公共多选；不重复渲染规格色多选。
  const colorList = page.getByTestId('filter-colors')
  const colorChip = value => colorList.locator(`[data-testid="filter-chip-color"][data-value="${value}"]`)
  const whiteChip = colorChip('白色')
  const ivoryChip = colorChip('雅士白')
  assert.equal(await groupSection('颜色材质').locator('.chip-list').count(), 2, '颜色材质组只渲染快捷颜色与材质两个子组')
  assert.equal(await whiteChip.locator('.dot').count(), 1, '色卡内颜色展示色点')
  assert.equal(await whiteChip.locator('.dot').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)')
  assert.deepEqual(await ivoryChip.locator('.dot').evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor)), ['rgb(255, 255, 255)'], '未入词典的雅士白按词根「白」给近似色块')
  const groupLabelStyle = await groupSection('空间场景').locator('.filter-label').evaluate(el => {
    const style = getComputedStyle(el)
    return { fontSize: style.fontSize, fontWeight: style.fontWeight, color: style.color }
  })
  assert.deepEqual(groupLabelStyle, { fontSize: '12.5px', fontWeight: '600', color: 'rgb(37, 33, 42)' }, '组标题 12.5px/600 使用 ink 色')
  assert.equal(await groupSection('空间场景').getByRole('button', { name: '清空', exact: true }).evaluate(el => getComputedStyle(el).fontSize), '10.5px')
  assert.equal(await filterGroups.evaluate(el => getComputedStyle(el).rowGap), '14px')

  // 颜色色块：后端已把复合文本拆成单色选项，每个 chip 只画一个圆形色块。
  const dotColors = async name => colorChip(name).locator('.dot').evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor))
  assert.deepEqual(await dotColors('薄荷绿'), ['rgb(158, 216, 192)'], '精确词典命中薄荷绿')
  assert.deepEqual(await dotColors('雾霾蓝'), ['rgb(58, 110, 165)'], '未入词典按词根蓝兜底')
  assert.deepEqual(await dotColors('黄棕色实色漆'), ['rgb(125, 84, 56)'], '剥掉实色漆工艺后缀后按棕色词根解析')
  assert.deepEqual(await dotColors('侘寂浅色'), ['rgb(221, 213, 199)'], '词典中的侘寂浅色')
  assert.deepEqual(await dotColors('暮山黑橡'), ['rgb(59, 49, 43)'], '带配置词的商品只贡献单色选项')
  assert.equal(await dotColors('未识别XYZ').then(list => list.length), 0, '未识别词不画色块')
  const colorChipLabels = (await colorList.locator('.chip').allInnerTexts()).map(label => label.trim())
  assert.ok(!colorChipLabels.some(label => /[+\s/／，,、]/.test(label)), '颜色选项不再出现「胡桃色 黑色」这类组合色')
  assert.ok(!colorChipLabels.includes('电力轨道'), '电力轨道等配置词不进入颜色选项')
  assert.ok(colorChipLabels.includes('黑色') && !colorChipLabels.includes('黑'), '黑与黑色归并为一个选项')
  assert.ok(colorChipLabels.includes('胡桃色') && colorChipLabels.includes('暮山黑橡'), '复合文本拆出单色选项')
  const maxDotsPerChip = await colorList.locator('.chip').evaluateAll(els => Math.max(...els.map(el => el.querySelectorAll('.dot').length)))
  assert.ok(maxDotsPerChip <= 1, '单色选项最多一个色块')
  assert.equal(await whiteChip.locator('.dot').evaluate(el => getComputedStyle(el).borderRadius), '50%', '色块显示为圆形')
  assert.equal(await whiteChip.locator('.dot.is-light').count(), 1, '纯白色块带浅色描边类以便白底辨认')
  await ivoryChip.click() // 按颜色词匹配：职员台（蜜芽胡桃+雅士白）60 条 + 文件柜（雅士白）5 条
  await page.waitForFunction(() => document.body.innerText.includes('共 65 件商品') && document.querySelector('[data-testid="filter-colors"] .chip[aria-pressed="true"]'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '雅士白')
  assert.deepEqual(pageRequests.at(-1).colors, [], '快捷颜色不走高级 colors 参数')
  assert.equal(await chips.count(), 0, '快捷颜色不计入高级筛选已选标签')

  // 单选互斥切换与再点取消。
  await whiteChip.click()
  await page.waitForFunction(() => document.body.innerText.includes('共 120 件商品'))
  assert.equal(await whiteChip.getAttribute('aria-pressed'), 'true')
  assert.equal(await ivoryChip.getAttribute('aria-pressed'), 'false')
  await whiteChip.click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品') && !document.querySelector('[data-testid="filter-colors"] .chip[aria-pressed="true"]'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '')

  // 快捷颜色叠公共材质多选，再整组清空。
  await ivoryChip.click()
  await page.waitForFunction(() => document.body.innerText.includes('共 65 件商品'))
  await filterChip('materials', 'WO').click()
  await page.getByText('没有找到匹配的商品').waitFor()
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).materials, ['WO'])
  assert.equal(pageRequests.at(-1).color, '雅士白')
  await clearGroup('颜色材质')
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '')
  assert.deepEqual(pageRequests.at(-1).materials, [])
  assert.equal(await chips.count(), 0)

  // 快捷颜色可筛选本地商品且不把本地商品误排除（高级筛选未激活时本地颜色商品仍在结果中）。
  localColorProbe = true
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 212 件商品'))
  await waitForListSettled()
  const localChair = categoryChip('local:CHR')
  await localChair.filter({ hasText: '椅子 · CHR' }).waitFor()
  await filterChip('productTypes', 'CHAIR').filter({ hasText: '椅子' }).waitFor()
  await localChair.click()
  await page.getByTestId('product-card-OFFICE-LOCAL-LOCAL-C1').waitFor()
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).category, 'local:CHR')
  assert.match(await totalText(), /共 2 件商品/)
  await localChair.click()
  await page.waitForFunction(() => document.body.innerText.includes('共 212 件商品'))
  const localColorChip = colorChip('本地藏蓝')
  await localColorChip.waitFor()
  await localColorChip.click()
  await page.waitForFunction(() => document.body.innerText.includes('共 2 件商品'))
  await page.getByText('本地藏蓝休闲椅', { exact: true }).waitFor()
  await page.getByText('本地藏蓝矮凳', { exact: true }).waitFor()
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '本地藏蓝')
  assert.deepEqual(pageRequests.at(-1).colors, [])
  assert.equal(await cards.count(), 2, '本地颜色筛选结果保留本地商品卡片')
  assert.equal(await chips.count(), 0)
  await localColorChip.click()
  await page.waitForFunction(() => document.body.innerText.includes('共 212 件商品'))
  localColorProbe = false
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  await waitForListSettled()

  // 旧缓存/旧链接的组合颜色值「纳柯+液态银」：按所有颜色词都命中（AND）筛出主管台 20 条，
  // 左栏在单色选项之外追加可取消的当前值 chip；点击取消后恢复全量 210 条。
  await openImportRecords()
  await page.evaluate(() => {
    const nuxtApp = document.querySelector('#__nuxt').__vue_app__.$nuxt
    const listCache = nuxtApp?.payload?.state?.['$soffice-catalog-list-cache']
    const entries = listCache ? Object.values(listCache).filter(entry => entry && entry.selectionQuery === '') : []
    if (!entries.length) throw new Error('未找到商品库列表缓存，无法模拟旧缓存组合色')
    for (const entry of entries) entry.color = '纳柯+液态银'
  })
  const legacyColorResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.get('color') === '纳柯+液态银'
  })
  await page.goBack()
  await page.waitForURL(url => url.pathname === '/products')
  await legacyColorResponse
  await page.waitForFunction(() => document.body.innerText.includes('共 20 件商品'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '纳柯+液态银')
  assert.equal(pageRequests.at(-1).page, 1)
  assert.equal(await cards.count(), 20, '组合色 AND 匹配只筛出 20 条主管台，不含只命中液态银的办公椅')
  const legacyColorCardTexts = await cards.allInnerTexts()
  assert.ok(legacyColorCardTexts.every(text => text.includes('主管台') && !text.includes('办公椅')))
  const legacyColorChip = colorList.locator('[data-testid="filter-chip-color"][data-value="纳柯+液态银"]')
  await legacyColorChip.waitFor()
  assert.equal(await legacyColorChip.getAttribute('aria-pressed'), 'true')
  assert.equal((await legacyColorChip.innerText()).trim(), '纳柯+液态银')
  assert.equal(await colorChip('纳柯').count(), 1, '左栏仍保留单色选项「纳柯」')
  assert.equal(await colorChip('液态银').count(), 1, '左栏仍保留单色选项「液态银」')
  assert.equal(await chips.count(), 0, '快捷颜色及旧组合色值不计入高级筛选已选标签')
  await legacyColorChip.click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品')
    && !document.querySelector('[data-testid="filter-chip-color"][data-value="纳柯+液态银"]'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '')
  assert.equal(await cards.count(), 100, '取消旧组合色当前值 chip 后恢复全量列表')

  // 新搜索不等待旧选项；迟到的旧选项不能覆盖当前基础集。
  const searchInput = page.getByLabel('搜索商品名称或编码')
  const requestsBeforeTyping = pageRequests.length
  const facetsBeforeTyping = facetRequests.length
  await searchInput.pressSequentially('职', { delay: 20 })
  await page.waitForTimeout(400)
  await searchInput.pressSequentially('员', { delay: 20 })
  await page.waitForTimeout(400)
  assert.equal(pageRequests.length, requestsBeforeTyping, '输入过程中不得请求商品列表')
  assert.equal(facetRequests.length, facetsBeforeTyping, '输入过程中不得刷新筛选基数')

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
  assert.equal(await filterChip('spaceTypes', 'STAFF').isDisabled(), true)
  assert.equal(await filterChip('spaceTypes', 'MANAGER').isDisabled(), false)
  assert.equal(facetRequests.at(-1).search, '主管')
  await searchInput.fill('')
  await searchInput.press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))

  // 尺寸区间筛选 + 已选 chip 单删。
  // 尺寸区间筛选 + 已选 chip 单删。1.2–1.6m 覆盖职员台 1400mm（60 条）与主管台 1600mm（20 条）。
  await pickChip('widthRanges', 'R1200_1600')
  await page.waitForFunction(() => document.body.innerText.includes('共 80 件商品'))
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).widthRanges, ['R1200_1600'])
  await chips.filter({ hasText: '1.2–1.6m' }).waitFor()
  await chips.first().click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  assert.equal(await chips.count(), 0)

  // 快捷颜色叠加品类高级 chip；应用失败保留旧列表与已应用条件，重试成功。
  await colorChip('纳柯').click() // 按颜色词匹配「纳柯+液态银」的主管台 20 条
  await page.waitForFunction(() => document.body.innerText.includes('共 20 件商品'))
  assert.equal(await chips.count(), 0)
  await pickChip('productTypes', 'DESK')
  await page.waitForFunction(() => document.querySelectorAll('.active-filter-chip').length === 1)
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '纳柯')
  assert.deepEqual(pageRequests.at(-1).productTypes, ['DESK'])

  failNextPage = true
  await pickChip('storageTypes', 'HIGH_CABINET')
  await page.locator('#catalog-filter-column [role="alert"]').waitFor()
  assert.ok((await page.locator('#catalog-filter-column [role="alert"]').innerText()).length > 0)
  assert.match(await totalText(), /共 20 件商品/)
  assert.equal(await chips.count(), 1)
  assert.equal(await filterChip('storageTypes', 'HIGH_CABINET').getAttribute('aria-pressed'), 'false')
  failNextPage = false
  await pickChip('storageTypes', 'HIGH_CABINET')
  await page.getByText('没有找到匹配的商品').waitFor()
  assert.equal(await chips.count(), 2)
  assert.equal(await page.locator('#catalog-filter-column [role="alert"]').count(), 0, '重试成功后清除筛选错误提示')

  // 已选标签区的“清空全部”只清高级筛选，快捷颜色仍保留；底部“全部清除”清空全部条件并恢复全量。
  await page.getByRole('button', { name: '清空全部', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 20 件商品') && document.querySelectorAll('.active-filter-chip').length === 0)
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).color, '纳柯')
  await clearGroup('颜色材质')
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  await pickChip('levels', 'B')
  await page.waitForFunction(() => document.body.innerText.includes('B级') && document.querySelectorAll('.active-filter-chip').length === 1)
  await filterGroups.getByRole('button', { name: '全部清除', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品') && document.querySelectorAll('.active-filter-chip').length === 0)
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).levels, [])

  await pickChip('levels', 'B')
  const levelTag = chips.filter({ hasText: 'B级' })
  await levelTag.waitFor()
  delayListOnceMs = 1500
  const pendingMaterial = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.getAll('levels').includes('B')
      && url.searchParams.getAll('materials').includes('WO')
  })
  await pickChip('materials', 'WO')
  await pendingMaterial
  await levelTag.click()
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).levels, [])
  assert.deepEqual(pageRequests.at(-1).materials, ['WO'], '移除等级标签保留尚未返回的材质条件')
  assert.equal(await filterChip('materials', 'WO').getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: '清空全部', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))

  // 搜索后筛选回到第一页且只发一次请求（自定义 20 条配合职员 60 条可翻到第 2 页）。
  await searchInput.fill('职员台')
  await searchInput.press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  await pageSize.selectOption('custom')
  await customSizeInput.fill('20')
  await customSizeInput.press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–20') && document.body.innerText.includes('共 60 件商品'))
  await nextPage.click()
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 21–40'))
  const pageTwoFilterRequests = pageRequests.length
  delayListOnceMs = 1500
  const filterApplied = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.get('page') === '1'
      && url.searchParams.getAll('levels').includes('B')
  })
  await pickChip('levels', 'B')
  await filterApplied
  await chips.first().waitFor()
  await page.waitForFunction(() => {
    const match = document.body.innerText.match(/正在显示 (\d+)–(\d+)/)
    return match && match[1] === '1' && match[2] === '20'
  })
  assert.equal(pageRequests.length, pageTwoFilterRequests + 1, '第 2 页应用筛选只请求一次第 1 页')
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).page, 1)

  // 清空条件恢复全部，并复位每页 100。
  await page.getByRole('button', { name: '清空条件', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).search, '')
  assert.deepEqual(pageRequests.at(-1).levels, [])
  assert.deepEqual(pageRequests.at(-1).productTypes, [])
  await pageSize.selectOption('100')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–100'))
  await page.evaluate(() => window.scrollTo(0, 0))

  // 清空条件后立即离开再返回，旧关键词不得复活
  await page.getByLabel('搜索商品名称或编码').fill('办公椅')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  delayListOnceMs = 1500
  await page.getByRole('button', { name: '清空条件', exact: true }).click()
  await openImportRecords()
  await page.goBack()
  await page.waitForURL(url => url.pathname === '/products')
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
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
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  assert.equal(await page.getByLabel('搜索商品名称或编码').inputValue(), '', '搜索请求未返回就离开，旧关键词不得复活')
  assert.equal(await chips.count(), 0)

  // 列表先返回、facets 后返回时，缓存不得拼成“新列表 + 旧 facets”（商品分类 chip 同步验证）。
  dynamicFacetCategories = true
  const chairFacets = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse/facets'
    && new URL(response.url()).searchParams.get('search') === '办公椅')
  await page.getByLabel('搜索商品名称或编码').fill('办公椅')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await chairFacets
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  await page.waitForFunction(() => {
    const labels = [...document.querySelectorAll('[data-testid="filter-chip-category"]')].map(el => el.textContent.trim())
    return labels.includes('CHAIR') && !labels.includes('DESK')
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
  assert.equal(await categoryChip('CHAIR').count(), 0,
    '新关键词列表不得恢复旧关键词 facets 的商品分类 chip')
  await categoryChip('DESK').waitFor()
  dynamicFacetCategories = false
  await page.getByRole('button', { name: '清空条件', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))

  // 过期响应不覆盖新条件：慢速商品分类 chip 请求先发出，快速新分类后发出。
  delayNextPageMs = 900
  void categoryChip('CHAIR').click()
  await page.waitForTimeout(80)
  await categoryChip('DESK').click()
  await page.waitForFunction(() => document.body.innerText.includes('共 200 件商品'), null, { timeout: 5000 })
  await page.waitForTimeout(1400)
  assert.match(await totalText(), /共 200 件商品/)
  assert.equal(await categoryChip('DESK').getAttribute('aria-pressed'), 'true')
  assert.equal(await categoryChip('CHAIR').getAttribute('aria-pressed'), 'false')
  await clearGroup('商品分类')
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))

  // 刷新保留高级筛选
  const chairBrowse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.getAll('productTypes').includes('CHAIR')
  })
  await pickChip('productTypes', 'CHAIR')
  await chairBrowse
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品') && document.querySelectorAll('.active-filter-chip').length === 1)
  const refreshedBrowse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse')
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await refreshedBrowse
  await page.waitForFunction(() => !document.querySelector('[aria-label="正在加载商品"]'))
  await page.waitForTimeout(300)
  await waitForListSettled()
  assert.deepEqual(pageRequests.at(-1).productTypes, ['CHAIR'])

  // 左栏 chip 筛选非模态，可直接点击商品进入详情
  await page.locator('[aria-label="商品卡片列表"] a').first().click()
  await page.waitForURL(/\/products\/P-\d+/)
  await page.getByRole('region', { name: '商品资料' }).getByText('实木', { exact: true }).waitFor()
  await page.getByText('架子：进口白蜡木实木', { exact: true }).waitFor()
  await page.getByRole('region', { name: '规格与报价' }).getByTestId('catalog-product-dimensions').waitFor()
  assert.equal(await page.getByText('见商品资料', { exact: true }).count(), 0, '规格材质缺失时直接回落商品材质')
  assert.equal(await page.getByText('商品记录', { exact: true }).count(), 0, '普通账号看不到商品记录')
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })

  // Smart search submits once, carries only the search ID on later pages, and keeps selected filters.
  await categoryChip('CHAIR').click()
  await page.waitForFunction(() => document.body.innerText.includes('共 5 件商品'))
  const chairTypeBrowse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse' && new URL(response.url()).searchParams.getAll('productTypes').includes('CHAIR'))
  await pickChip('productTypes', 'CHAIR')
  await chairTypeBrowse
  await waitForListSettled()
  assert.equal(await chips.count(), 1)
  await page.getByRole('button', { name: '描述搜款' }).click()
  await page.getByLabel('输入商品描述').fill('浅蓝网背访客椅')
  assert.equal(smartRequests.length, 0)
  await page.getByLabel('输入商品描述').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('共 2 件商品'))
  assert.match(smartRequests[0].contentType, /^multipart\/form-data; boundary=/)
  assert.match(smartRequests[0].body, /浅蓝网背访客椅/)
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).searchId, textSearchId)
  assert.equal(pageRequests.at(-1).search, '')
  assert.deepEqual(pageRequests.at(-1).productTypes, ['CHAIR'])
  assert.match(await cards.first().innerText(), /办公椅 5/)

  const file = page.getByLabel('上传搜款参考图')
  await file.setInputFiles({ name: 'chair.png', mimeType: 'image/png', buffer: Buffer.from('placeholder') })
  await page.waitForFunction(() => document.body.innerText.includes('共 1 件商品'))
  assert.match(smartRequests[1].body, /filename="chair.png"/)
  await waitForListSettled()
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
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).searchId, '')
  // 公共库关闭时高级平铺组禁用并保留提示。
  await page.getByText('公共库已关闭，以下公共筛选暂不可选。').waitFor()
  assert.equal(await filterChip('productTypes', 'CHAIR').isDisabled(), true)
  // 快捷颜色不受 localOnly 禁用；此处商品总数与本地商品均为 0，沿用旧下拉的“无商品可筛”禁用条件。
  assert.equal(await colorList.locator('.chip').first().isDisabled(), true, '没有任何商品时快捷颜色随列表禁用，与旧下拉一致')
  await page.getByRole('button', { name: '描述搜款' }).click()
  await page.getByLabel('输入商品描述').fill('工作区里的蓝色访客椅')
  await page.getByLabel('输入商品描述').press('Enter')
  await page.getByText(/本地商品搜款/).waitFor()
  await cards.first().getByText('本地蓝色访客椅', { exact: true }).waitFor()
  assert.match(await cards.first().innerText(), /本地蓝色访客椅/)
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).searchId, localSearchId)
  assert.match(smartRequests.at(-1).body, /name="scope"\r\n\r\nlocal/)
  await cards.first().getByRole('link').click()
  await page.waitForURL(/\/products\/local\/LOCAL-MOCK-CHAIR/)
  localSearchExpired = true
  await page.goBack()
  await page.getByText('智能搜款已过期，请重新提交描述或参考图。', { exact: true }).waitFor()
  await page.waitForFunction(() => !document.body.innerText.includes('本地蓝色访客椅'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).searchId, '')
  assert.equal(await page.getByRole('button', { name: '退出智能搜款' }).count(), 0)
  await page.getByRole('switch', { name: '公共库' }).click()
  await page.getByRole('button', { name: '参考图搜款' }).waitFor()

  // 后续 401 由点击刷新触发，避免测试调整视口时的自动回源抢先消耗模拟响应。
  await pageSize.selectOption('150')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–150') || document.body.innerText.includes('正在显示 1–1'))
  await waitForListSettled()
  assert.equal(pageRequests.at(-1).size, 150)
  // 手机 390×844：沿用折叠按钮与已选数量，展开后可点 chip、单组清空与全部清除，不产生横向溢出。
  await page.setViewportSize({ width: 390, height: 844 })
  const filterColumn = page.locator('#catalog-filter-column')
  assert.equal(await filterColumn.isVisible(), false, '移动端默认收起筛选栏')
  await page.getByRole('button', { name: /筛选条件/ }).click()
  await filterGroups.getByRole('button', { name: '全部清除', exact: true }).waitFor()
  await pickChip('spaceTypes', 'STAFF')
  await page.waitForFunction(() => document.body.innerText.includes('共 60 件商品'))
  assert.equal((await page.locator('.mobile-filter-count').innerText()).trim(), '1', '移动端按钮展示已选数量')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, '移动端平铺筛选不得产生横向溢出')
  await clearGroup('空间场景')
  await page.waitForFunction(() => document.body.innerText.includes('共 210 件商品'))
  assert.equal(await page.locator('.mobile-filter-count').count(), 0)
  await page.getByRole('button', { name: /筛选条件/ }).click()
  assert.equal(await filterColumn.isVisible(), false, '再次点击收起筛选栏')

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
    page: params.page, size: params.size, search: params.search, levels: params.levels,
    spaceTypes: params.spaceTypes, productTypes: params.productTypes, materials: params.materials,
    colors: params.colors, features: params.features, widthRanges: params.widthRanges, legTypes: params.legTypes,
    storageTypes: params.storageTypes, category: params.category, color: params.color,
  })), null, 1))
  throw error
} finally {
  await browser.close()
}
