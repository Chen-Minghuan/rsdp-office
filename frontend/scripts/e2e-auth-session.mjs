import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const baseUrl = (process.env.BASE_URL || 'http://localhost:3001').replace(/\/$/, '')
const basePath = new URL(baseUrl).pathname.replace(/\/$/, '')
const routePath = path => `${basePath}${path}` || '/'
let activeUserId = 'MOCK-USER'
let unauthorizedOnce = false
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
const errors = []

await context.route('**/api/auth/me', route => route.fulfill({ json: activeUserId
  ? { code: 200, data: { userId: activeUserId, username: 'test', displayName: activeUserId === 'MOCK-USER-B' ? '账号B' : '测试用户', role: 'USER' } }
  : { code: 401, message: '登录会话已失效', data: null } }))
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
  if (url.pathname === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true, dealer: false, effectiveVisible: true })
  if (url.pathname === '/api/v1/products/browse/facets') return respond({ localCategories: [], sharedCategories: [], sharedUnavailable: false, colors: [], advanced: { groups: {} } })
  if (url.pathname === '/api/v1/products/browse' && request.method() === 'GET') {
    if (unauthorizedOnce) { unauthorizedOnce = false; return respond(null, 401) }
    return respond({ rows: [], total: 0, catalogTotal: 0, localTotal: 0, canManageLocal: false, sharedUnavailable: false })
  }
  return respond([])
})

function watchErrors(page) {
  page.on('pageerror', error => errors.push(error.message))
}

try {
  const page = await context.newPage()
  watchErrors(page)
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '刷新商品列表' }).waitFor()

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

  const other = await context.newPage()
  watchErrors(other)
  await other.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' })
  await other.locator('#username').fill('account-b')
  await other.locator('#password').fill('password')
  await other.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('账号B'))
  assert.equal(new URL(page.url()).pathname, routePath('/products'), '其他标签页换账号后，旧页面应在原路由重新鉴权')

  await other.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await other.getByRole('button', { name: '退出登录', exact: true }).click()
  await other.waitForURL(url => url.pathname === routePath('/login'))
  await page.waitForURL(url => url.pathname === routePath('/login'))
  assert.equal(new URL(page.url()).pathname, routePath('/login'), '其他标签页退出后，旧页面必须重新鉴权')
  assert.deepEqual(errors, [], `页面脚本错误: ${errors.join('; ')}`)
  console.log(`e2e-auth-session: passed at ${baseUrl}`)
} finally {
  await browser.close()
}
