import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 用模拟接口覆盖开户、身份显示、登录落点和项目路由隔离。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  const admin = { userId: 'A', username: 'admin', displayName: '管理员', role: 'ADMIN', status: 'active' }
  const workspaces = [
    { workspaceId: 'W', workspaceType: 'DEALER', name: '甲经销区', ownerUsername: 'dealer' },
    { workspaceId: 'F', workspaceType: 'FACTORY', name: '乙工厂', ownerUsername: 'factory' },
  ]
  const creates = []
  const errors = []
  const requests = []
  let entry
  let current = admin
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, code = 200, message = '成功') => route.fulfill({ json: { code, message, data } })
    if (path === '/api/auth/login') {
      current = entry
      return respond(entry)
    }
    if (path === '/api/auth/me') return respond(current)
    if (current === entry) requests.push(path)
    if (path === '/api/v1/office/admin/users') return respond(entry ? [admin, entry] : [admin])
    if (path === '/api/v1/office/admin/workspaces') return respond(workspaces)
    if (path === '/api/v1/office/admin/data-entry-users' && request.method() === 'POST') {
      creates.push(request.postDataJSON())
      if (creates.length === 1) return respond(null, 400, '账号已存在')
      const { username, displayName, workspaceId } = creates.at(-1)
      entry = { userId: 'E', username, displayName, workspaceId, workspaceType: 'DEALER', role: 'DATA_ENTRY', status: 'active' }
      return respond(entry)
    }
    if (path === '/api/v1/office/local-products') {
      return respond({ canWrite: true, products: [], hasMore: false, onCount: 0, offCount: 0 })
    }
    if (path === '/api/v1/products/capabilities') return respond({ managed: true })
    if (path === '/api/v1/products/page') return respond({ rows: [], total: 0, catalogTotal: 0, activeTotal: 0, page: 1, size: 20 })
    if (path === '/api/v1/products/browse') return respond({ rows: [], total: 0, catalogTotal: 0, localTotal: 0, canManageLocal: true })
    if (path === '/api/v1/products/browse/facets') return respond({ categories: [], colors: [], tags: [], suppliers: [], priceBands: [] })
    return respond([])
  })

  await page.goto(baseUrl + '/users')
  const panel = page.getByRole('region', { name: '数据录入员管理' })
  const workspace = panel.getByLabel('录入员商品来源')
  await workspace.selectOption('W')
  assert.deepEqual(await workspace.locator('option').evaluateAll(rows => rows.map(row => row.value)), ['', 'W', 'F'])
  assert.match(await workspace.locator('option[value="F"]').innerText(), /工厂独立库/)
  assert.match(await workspace.locator('option[value="W"]').innerText(), /经销商共享库/)
  await panel.getByLabel('录入员账号').fill('existing')
  await panel.getByLabel('录入员用户名').fill('录入员甲')
  await panel.getByLabel('录入员初始密码').fill('secret1')
  const create = panel.getByRole('button', { name: '开通数据录入员' })
  await create.click()
  await page.getByRole('alert').filter({ hasText: '账号已存在' }).waitFor()
  await panel.getByLabel('录入员账号').fill('entry01')
  await create.click()
  const row = page.getByRole('row').filter({ hasText: 'entry01' })
  await row.getByText('数据录入员', { exact: true }).waitFor()
  await page.getByRole('region', { name: '当前工作区管理' }).getByRole('heading', { name: '甲经销区' }).waitFor()
  assert.deepEqual(creates.at(-1), { workspaceId: 'W', username: 'entry01', displayName: '录入员甲', password: 'secret1' })
  assert.equal(await panel.getByLabel('录入员初始密码').inputValue(), '')

  await page.goto(baseUrl + '/login')
  await page.getByLabel('账号', { exact: true }).fill('entry01')
  await page.getByLabel('密码', { exact: true }).fill('secret1')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  const checkEntry = async () => {
    await page.waitForURL(baseUrl + '/products')
    await page.getByRole('link', { name: '管理本地商品', exact: true }).waitFor()
    await page.getByTestId('user-session').getByText('录入员甲', { exact: true }).waitFor()
    const nav = page.getByRole('navigation', { name: '主导航' })
    assert.deepEqual(await nav.getByRole('link').evaluateAll(elements => elements.map(element => element.textContent.trim())), ['产品库'])
    assert.equal(await page.getByTestId('workspace-topbar').getByText('商品录入', { exact: true }).count(), 0,
      '数据录入员顶部导航不再单独提供商品录入按钮')
    assert.doesNotMatch(await page.locator('body').innerText(), /项目工作台|项目与楼层|报价管理|商品报价|经销区管理|经销区监管|小组管理/)
  }
  await checkEntry()
  await page.getByTestId('workspace-center-trigger').focus()
  await page.keyboard.press('Enter')
  await page.getByTestId('workspace-center-panel').waitFor()
  assert.doesNotMatch(await page.getByTestId('workspace-center-panel').innerText(), /商品报价|工作区账号|小组/)
  for (const path of ['/users', '/workspace/quotes', '/workspace/project-bench', '/admin/oversight',
    '/products/admin/test', '/canvas?floorId=F', '/products?selectFor=1&floorId=F&zoneId=Z&targetIds=M']) {
    await page.goto(baseUrl + path)
    await checkEntry()
  }
  assert.deepEqual(requests.filter(path => /\/(projects|admin|canvas|workspace\/users)(\/|$)/.test(path)), [])
  assert.deepEqual(errors, [])
  console.log('独立录入员模拟回归通过，已验证管理员开户、工厂隔离、错误恢复、登录和项目入口限制。')
} finally {
  await browser.close()
}
