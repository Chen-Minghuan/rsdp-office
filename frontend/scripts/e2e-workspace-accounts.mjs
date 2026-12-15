import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 仅使用模拟 API，切换状态、重置密码与删除都不会触及本地账号。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const owner = { userId: 'D', username: 'dealer', displayName: '开发经销商主号', role: 'DEALER', workspaceType: 'DEALER', status: 'active' }
  const employee = { role: 'USER', source: 'DEALER_STAFF', status: 'active', createdAt: '2026-11-17T03:36:00' }
  const users = [
    { ...employee, userId: 'A', username: 'designer', displayName: '开发项目协作者' },
    owner,
    { ...employee, userId: 'B', username: 'lead', displayName: '开发项目负责人' },
  ]
  const writes = []
  await page.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1/office/workspace/', '')
    const reply = (data, code = 200, message = '成功') => route.fulfill({ json: { code, data, message } })
    if (path === '/api/auth/me') return reply(owner)
    if (path === 'me') return reply({ workspaceId: 'W', ownerUserId: 'D', name: '本地开发经销商', workspaceType: owner.workspaceType })
    if (path === 'shared-catalog') return reply({ workspaceEnabled: true })
    if (path === 'pricing') return reply({ workspaceId: 'W', coefficient: 1.2, pricingMode: null, version: 1 })
    if (path === 'users' && request.method() === 'GET') return reply(users)
    if (!path.startsWith('users')) return reply([])
    writes.push([request.method(), path, request.postDataJSON()])
    const body = request.postDataJSON()
    if (path === 'users') {
      if (users.some(user => user.username === body.username)) return reply(null, 400, '账号已存在')
      users.push({ ...employee, userId: 'C', username: body.username, displayName: body.displayName })
      return reply(users.at(-1))
    }
    if (path === 'users/C/status') users.at(-1).status = body.status
    if (path === 'users/C' && request.method() === 'DELETE') users.pop()
    return reply(null)
  })

  const main = page.getByRole('main')
  const table = main.getByRole('table', { name: '员工账号' })
  const open = main.getByRole('button', { name: '开通员工账号' })
  const search = main.getByRole('searchbox')
  const dialog = page.getByRole('dialog')
  const capture = async (name, target = main) => {
    if (process.env.OUT_DIR) await target.screenshot({ path: process.env.OUT_DIR + '/' + name + '.png' })
  }
  await page.goto(baseUrl + '/workspace/users', { waitUntil: 'networkidle' })
  await main.getByRole('heading', { name: /员工列表\s*2/ }).waitFor()
  assert.doesNotMatch(await main.innerText(), /dealer|开发经销商主号|系统角色|新账号来源|商品录入与编辑/)
  assert.equal(await main.locator('input[type=password]').count(), 0)
  assert.equal(await table.locator('tbody tr').count(), 2)
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await capture('accounts-' + width)
    assert.ok(await main.evaluate(el => el.scrollWidth <= el.clientWidth), '工作区不能横向溢出 ' + width)
    assert.ok(await table.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '员工表不能横向溢出 ' + width)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await search.fill('LEAD')
  assert.equal(await table.locator('tbody tr').count(), 1)
  await search.fill('协作')
  assert.match(await table.innerText(), /designer/)
  await search.fill('dealer')
  await main.getByText('没有匹配的员工').waitFor()
  await main.getByRole('button', { name: '清空搜索' }).click()
  await open.click()
  const login = dialog.getByLabel('账号', { exact: true })
  const name = dialog.getByLabel('用户名', { exact: true })
  const password = dialog.getByLabel('初始密码')
  await login.waitFor()
  await capture('create', page)
  await login.fill('staff')
  await password.fill('demo-456')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await open.click()
  assert.equal(await login.inputValue(), '')
  assert.equal(await password.inputValue(), '')
  assert.deepEqual(writes, [])
  await login.fill('dealer')
  await name.fill('林晓')
  await password.fill('demo-123')
  const submit = dialog.getByRole('button', { name: '开通', exact: true })
  await submit.click()
  await dialog.getByRole('alert').filter({ hasText: '账号已存在' }).waitFor()
  await login.fill('staff')
  await submit.click()
  const row = table.getByRole('row').filter({ hasText: '林晓' })
  await row.waitFor()
  assert.deepEqual(writes.at(-1), ['POST', 'users', { username: 'staff', displayName: '林晓', password: 'demo-123', source: 'DEALER_STAFF' }])
  await row.getByRole('button', { name: '停用' }).click()
  await row.getByText('已停用').waitFor()
  await row.getByRole('button', { name: '启用' }).click()
  await row.getByText('在用').waitFor()
  await row.getByRole('button', { name: '重置密码' }).click()
  await dialog.getByLabel('重置 staff 的密码').fill('demo-456')
  await dialog.getByRole('button', { name: '确认重置' }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1), ['POST', 'users/C/password', { password: 'demo-456' }])
  await row.getByRole('button', { name: '删除' }).click()
  await dialog.getByRole('button', { name: '取消' }).click()
  assert.equal(writes.length, 5)
  await row.getByRole('button', { name: '删除' }).click()
  await dialog.getByRole('button', { name: '确认删除' }).click()
  await row.waitFor({ state: 'detached' })
  assert.deepEqual(writes.at(-1).slice(0, 2), ['DELETE', 'users/C'])
  users.splice(0, users.length, owner)
  await page.reload()
  await main.getByText('暂无员工账号').waitFor()
  assert.equal(await table.locator('tbody tr').count(), 0)
  assert.ok(await open.isVisible())
  owner.workspaceType = 'FACTORY'
  users.push({ ...employee, userId: 'E', username: 'factory_user', displayName: '工厂员工', productEntryEnabled: true })
  await page.reload()
  await table.getByRole('switch', { name: '工厂员工 的商品录入权限', checked: true }).waitFor()
  assert.equal(await open.count(), 0)
  assert.deepEqual(errors, [])
  console.log('工作区员工列表、排除主号、搜索、窄屏、开通及账号管理、工厂权限通过（模拟 API）')
} finally {
  await browser.close()
}
