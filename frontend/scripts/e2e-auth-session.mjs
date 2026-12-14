import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const baseUrl = (process.env.BASE_URL || 'http://localhost:3001').replace(/\/$/, '')
const basePath = new URL(baseUrl).pathname.replace(/\/$/, '')
const routePath = path => `${basePath}${path}` || '/'
let activeUserId = 'MOCK-USER'
let unauthorizedOnce = false
let authMeUnavailableOnce = false
let homepageRequests = 0
let favoriteGateUser = ''
let releaseFavoriteResponse
let markFavoriteStarted
let delayAuthReconcileOnce = false
let delayedAuthPage
let delayAuthMeAfterList401 = false
let failAuthMeAfterList401 = false
let releaseAuthReconcile
let markAuthReconcileStarted
let localProductWrites = 0
const sharedProduct = {
  rspuId: 'P-1', rspuCode: 'C-1', externalCode: 'E-1', productName: '缓存测试椅',
  productLevel: 'B', colorPrimaryName: '黑色', primaryImageUrl: null, retailPrice: 199,
  status: 'active', description: '用于验证缓存恢复后的会话失效', materialTags: [], detailImageUrls: null,
  createdAt: null, updatedAt: null, deletedAt: null, variants: [], images: [],
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
if (process.env.DISABLE_BROADCAST_CHANNEL === '1') {
  await context.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', { value: undefined, configurable: true }))
}
const errors = []

await context.route('**/api/auth/me', async route => {
  if (delayAuthReconcileOnce && (!delayedAuthPage || route.request().frame().page() === delayedAuthPage)) {
    delayAuthReconcileOnce = false
    delayedAuthPage = undefined
    await new Promise(resolve => {
      releaseAuthReconcile = resolve
      markAuthReconcileStarted?.()
    })
  }
  if (authMeUnavailableOnce) {
    authMeUnavailableOnce = false
    return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 503, message: '会话服务暂时不可用', data: null }) })
  }
  return route.fulfill({ json: activeUserId
    ? { code: 200, data: { userId: activeUserId, username: 'test', displayName: activeUserId === 'MOCK-USER-B' ? '账号B' : '测试用户', role: 'USER' } }
    : { code: 401, message: '登录会话已失效', data: null } })
})
await context.route('**/api/auth/login', route => {
  activeUserId = route.request().postDataJSON().username === 'account-b' ? 'MOCK-USER-B' : 'MOCK-USER'
  return route.fulfill({ json: { code: 200, data: { userId: activeUserId, username: 'test', displayName: activeUserId === 'MOCK-USER-B' ? '账号B' : '测试用户', role: 'USER' } } })
})
await context.route('**/api/auth/logout', route => {
  activeUserId = null
  return route.fulfill({ json: { code: 200, data: null } })
})
await context.route('**/api/v1/**', async route => {
  const request = route.request()
  const url = new URL(request.url())
  const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: status === 200 ? '成功' : '登录会话已失效', data }) })
  if (url.pathname === '/api/v1/products/capabilities') return respond({ managed: false })
  if (url.pathname === '/api/v1/office/homepage') {
    homepageRequests++
    return respond({ copy: null, cases: {}, images: {}, removedCases: [] })
  }
  if (url.pathname === '/api/v1/products/P-1') return respond(sharedProduct)
  if (url.pathname === '/api/v1/office/local-products') {
    if (request.method() === 'POST') { localProductWrites++; return respond([]) }
    return respond({ products: [], hasMore: false, canWrite: true, onCount: 0, offCount: 0 })
  }
  if (url.pathname === '/api/v1/office/favorites/product-ids') {
    const requestUserId = activeUserId
    if (favoriteGateUser === requestUserId) {
      favoriteGateUser = ''
      markFavoriteStarted?.(requestUserId)
      await new Promise(resolve => { releaseFavoriteResponse = resolve })
    }
    return respond(requestUserId === 'MOCK-USER' ? ['P-1'] : [])
  }
  if (url.pathname === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true, dealer: false, effectiveVisible: true })
  if (url.pathname === '/api/v1/products/browse/facets') return respond({ localCategories: [], sharedCategories: [], sharedUnavailable: false, colors: [], advanced: { groups: {} } })
  if (url.pathname === '/api/v1/products/browse' && request.method() === 'GET') {
    if (unauthorizedOnce) {
      unauthorizedOnce = false
      if (delayAuthMeAfterList401) {
        delayAuthMeAfterList401 = false
        delayAuthReconcileOnce = true
      }
      if (failAuthMeAfterList401) {
        failAuthMeAfterList401 = false
        authMeUnavailableOnce = true
      }
      return respond(null, 401)
    }
    return respond({ rows: [{ local: null, shared: sharedProduct }], total: 1, catalogTotal: 1, localTotal: 0, canManageLocal: false, sharedUnavailable: false })
  }
  return respond([])
})

function watchErrors(page) {
  page.on('pageerror', error => errors.push(error.message))
}

async function replaceProductQuery(page, query) {
  await page.evaluate(async nextQuery => {
    const app = document.querySelector('#__nuxt').__vue_app__
    await app.config.globalProperties.$router.replace({ path: '/products', query: nextQuery })
  }, query)
}

try {
  const page = await context.newPage()
  watchErrors(page)
  await page.goto(`${baseUrl}/home`, { waitUntil: 'networkidle' })
  await page.locator('#homepage-title').waitFor()
  assert.equal(homepageRequests, 1, '首页内容必须由独立 mock 接口返回')
  assert.equal(await page.getByText('已保存内容暂时无法读取，当前展示默认内容。', { exact: true }).count(), 0)

  // 同账号跨标签页重新登录：核对期间暂停提交，核对后保留新增商品草稿。
  const localListRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/office/local-products')
  await page.goto(`${baseUrl}/products/local`, { waitUntil: 'networkidle' })
  assert.equal((await (await localListRequest).allHeaders())['x-office-expected-user'], 'MOCK-USER', '读取本地目录时应核对当前页面账号')
  await page.getByRole('button', { name: '新增商品', exact: true }).click()
  const draftName = page.getByLabel('商品名称', { exact: true })
  const draftSave = page.getByRole('button', { name: '保存', exact: true })
  await draftName.fill('未保存的草稿商品')
  await page.evaluate(() => { window.__sameAccountDraftMarker = 'keep' })
  const sameAccountTab = await context.newPage()
  watchErrors(sameAccountTab)
  await sameAccountTab.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' })
  await sameAccountTab.locator('#username').fill('test')
  await sameAccountTab.locator('#password').fill('password')
  delayAuthReconcileOnce = true
  delayedAuthPage = page
  const sameAccountStarted = new Promise(resolve => { markAuthReconcileStarted = resolve })
  const sameAccountCheck = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/me' && response.status() === 200)
  await sameAccountTab.getByRole('button', { name: '登录', exact: true }).click()
  await sameAccountStarted
  await page.waitForFunction(() => document.querySelector('form fieldset button[type="submit"]')?.matches(':disabled'))
  assert.equal(await draftSave.isDisabled(), true, '身份核对期间表单禁止提交')
  assert.equal(await draftName.inputValue(), '未保存的草稿商品')
  await page.keyboard.press('Enter')
  assert.equal(localProductWrites, 0, '等待身份核对时不得发送保存请求')
  releaseAuthReconcile()
  await sameAccountCheck
  await page.waitForFunction(() => document.querySelector('form fieldset button[type="submit"]')?.matches(':enabled'))
  assert.equal(await page.evaluate(() => window.__sameAccountDraftMarker), 'keep', '同账号重新登录不得刷新草稿页')
  assert.equal(await draftName.inputValue(), '未保存的草稿商品', '同账号重新登录必须保留输入内容')
  assert.equal(new URL(page.url()).pathname, routePath('/products/local'))
  await sameAccountTab.close()

  // 同页换账号：旧收藏立即清除，A 的迟到收藏响应不得写入 B。
  favoriteGateUser = 'MOCK-USER'
  const favoriteAStarted = new Promise(resolve => { markFavoriteStarted = resolve })
  await page.goto(`${baseUrl}/products`, { waitUntil: 'domcontentloaded' })
  await favoriteAStarted
  await page.getByRole('button', { name: '刷新商品列表' }).waitFor()
  await page.getByTestId('product-card-P-1').waitFor()
  const personalFavorite = page.getByRole('button', { name: '个人收藏缓存测试椅', exact: true })
  activeUserId = 'MOCK-USER-B'
  await replaceProductQuery(page, { authProbe: 'late-a' })
  await page.getByText('账号B', { exact: true }).waitFor()
  await page.getByTestId('product-card-P-1').waitFor()
  releaseFavoriteResponse()
  await page.waitForTimeout(200)
  assert.equal(await personalFavorite.getAttribute('aria-pressed'), 'false', 'A 的迟到收藏响应不得覆盖 B')

  activeUserId = 'MOCK-USER'
  await replaceProductQuery(page, { authProbe: 'a-ready' })
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏缓存测试椅"]')?.getAttribute('aria-pressed') === 'true')

  // B 的新收藏请求尚未返回时，A 已显示的收藏标记也必须立即清除。
  favoriteGateUser = 'MOCK-USER-B'
  const favoriteBStarted = new Promise(resolve => { markFavoriteStarted = resolve })
  activeUserId = 'MOCK-USER-B'
  await replaceProductQuery(page, { authProbe: 'b-pending' })
  await favoriteBStarted
  await page.getByTestId('product-card-P-1').waitFor()
  assert.equal(await personalFavorite.getAttribute('aria-pressed'), 'false', '等待 B 收藏响应时不得保留 A 的标记')
  releaseFavoriteResponse()

  activeUserId = 'MOCK-USER'
  await replaceProductQuery(page, {})
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏缓存测试椅"]')?.getAttribute('aria-pressed') === 'true')

  activeUserId = null
  unauthorizedOnce = true
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await page.waitForURL(url => url.pathname === routePath('/login') && url.searchParams.get('redirect') === '/products')
  assert.equal(new URL(page.url()).pathname, routePath('/login'), '401 必须落到当前 base 下的登录页')

  await page.locator('#username').fill('test')
  await page.locator('#password').fill('password')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL(url => url.pathname === routePath('/products'))
  assert.equal(new URL(page.url()).pathname, routePath('/products'), '重新登录不得重复拼接 base')
  await page.getByRole('button', { name: '刷新商品列表' }).waitFor()
  await page.getByTestId('product-card-P-1').waitFor()

  // 详情返回恢复旧列表后，列表 401 必须立即清掉旧商品，不能等待身份复核结束。
  await page.getByTestId('product-card-P-1').click()
  await page.waitForURL(url => url.pathname === routePath('/products/P-1'))
  await page.getByText('缓存测试椅', { exact: true }).first().waitFor()
  const authReconcileStarted = new Promise(resolve => { markAuthReconcileStarted = resolve })
  unauthorizedOnce = true
  delayAuthMeAfterList401 = true
  failAuthMeAfterList401 = true
  await page.goBack()
  await page.waitForURL(url => url.pathname === routePath('/products'))
  await authReconcileStarted
  const listAlert = page.getByRole('alert').filter({ hasText: '商品暂时无法加载' })
  await listAlert.waitFor()
  assert.equal(await page.getByTestId('product-card-P-1').count(), 0, '身份复核等待期间不得保留缓存商品')
  await listAlert.getByText('技术详情', { exact: true }).click()
  await listAlert.getByText('正在确认登录状态，请稍候。', { exact: true }).waitFor()
  releaseAuthReconcile()
  await listAlert.getByText('登录状态暂时无法确认，请刷新重试或重新登录。', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, routePath('/products'), '身份复核 503 不应误跳登录页')
  await listAlert.getByRole('button', { name: '重新加载' }).click()
  await page.getByTestId('product-card-P-1').waitFor()

  // 普通导航遇到临时 503 不得被当成退出。
  await page.getByTestId('product-card-P-1').click()
  await page.waitForURL(url => url.pathname === routePath('/products/P-1'))
  authMeUnavailableOnce = true
  await page.goBack()
  await page.waitForURL(url => url.pathname === routePath('/products'))
  await page.getByTestId('product-card-P-1').waitFor()
  assert.equal(new URL(page.url()).pathname, routePath('/products'), '导航鉴权 503 不得清除有效会话')

  // bfcache 恢复必须重新执行鉴权；headless 下用 persisted pageshow 合成事件验证。
  await page.evaluate(() => { window.__persistedProbe = 'old-page' })
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))),
  ])
  await page.getByTestId('product-card-P-1').waitFor()
  assert.equal(await page.evaluate(() => window.__persistedProbe), undefined, 'persisted pageshow 应重新加载页面')

  const other = await context.newPage()
  watchErrors(other)
  await other.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' })
  await other.locator('#username').fill('account-b')
  await other.locator('#password').fill('password')
  await other.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('账号B'))
  assert.equal(new URL(page.url()).pathname, routePath('/products'), '其他标签页换账号后，旧页面应在原路由重新鉴权')

  await other.waitForURL(url => url.pathname === routePath('/home'))
  await other.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await other.getByTestId('workspace-center-trigger').hover()
  await other.getByTestId('workspace-center-panel').getByRole('button', { name: '退出登录', exact: true }).click()
  await other.waitForURL(url => url.pathname === routePath('/login'))
  await page.waitForURL(url => url.pathname === routePath('/login'))
  assert.equal(new URL(page.url()).pathname, routePath('/login'), '其他标签页退出后，旧页面必须重新鉴权')
  assert.deepEqual(errors, [], `页面脚本错误: ${errors.join('; ')}`)
  console.log(`e2e-auth-session: passed at ${baseUrl}${process.env.DISABLE_BROADCAST_CHANNEL === '1' ? ' (storage fallback)' : ''}`)
} finally {
  await browser.close()
}
