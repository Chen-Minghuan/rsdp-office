import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 对已启动的前端运行。仅拦截 API，不访问或修改真实账号。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const admin = { userId: 'admin', username: 'root', displayName: '管理员', role: 'ADMIN', status: 'active' }
  const dealer = { userId: 'boss', username: 'dealer', displayName: '经销商', role: 'DEALER', workspaceType: 'DEALER' }
  let current = admin
  const workspaces = [
    { workspaceId: 'F', workspaceType: 'FACTORY', name: '佛山工厂', ownerUsername: 'factory' },
    { workspaceId: 'A', workspaceType: 'DEALER', name: '华南经销区', ownerUsername: 'dealer' },
    { workspaceId: 'B', workspaceType: 'DEALER', name: '华北经销区', ownerUsername: 'other' },
  ]
  const salespeople = [
    { userId: 'old', username: 'sales00', displayName: '业务员乙', workspaceId: 'F', role: 'USER', status: 'active', dealerWorkspaceIds: ['A'] },
  ]
  const creates = []
  const changes = []
  let rejectRevoke = true
  let adminReads = 0
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: current } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, code = 200, message = '成功') => route.fulfill({ json: { code, message, data } })
    if (path.startsWith('/api/v1/office/admin/')) adminReads++
    if (path === '/api/v1/office/admin/users') return respond([admin, ...salespeople])
    if (path === '/api/v1/office/admin/users/S' && request.method() === 'DELETE') {
      salespeople.splice(salespeople.findIndex(person => person.userId === 'S'), 1)
      return respond(null)
    }
    if (path === '/api/v1/office/admin/workspaces') return respond(workspaces)
    if (path === '/api/v1/office/admin/salespeople') {
      if (request.method() === 'GET') return respond(salespeople)
      creates.push(request.postDataJSON())
      const { username, workspaceId, displayName } = creates.at(-1)
      const sales = { userId: 'S', username, workspaceId, displayName, role: 'USER', status: 'active', dealerWorkspaceIds: [] }
      salespeople.push(sales)
      return respond(sales)
    }
    if (path === '/api/v1/office/admin/salespeople/S/dealers/A' && request.method() === 'PUT') {
      changes.push(request.postDataJSON())
      const { visible } = changes.at(-1)
      if (!visible && rejectRevoke) return respond(null, 400, '请先更换项目负责人')
      salespeople.find(person => person.userId === 'S').dealerWorkspaceIds = visible ? ['A'] : []
      return respond(null)
    }
    if (path === '/api/v1/office/workspace/me') return respond(workspaces[1])
    if (path === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true })
    return respond([])
  })

  await page.goto(`${baseUrl}/users`)
  const panel = page.getByRole('region', { name: '厂家业务员管理' })
  const factory = panel.getByLabel('业务员所属工厂')
  await factory.selectOption('F')
  assert.equal(await factory.locator('option').count(), 2, '工厂下拉框只可选择工厂')
  await panel.getByLabel('业务员账号').fill('sales01')
  await panel.getByLabel('业务员用户名').fill('业务员甲')
  await panel.getByLabel('业务员初始密码').fill('secret1')
  await panel.getByRole('button', { name: '开通厂家业务员' }).click()
  await page.getByRole('button', { name: '管理 华南经销区' }).click()
  const area = page.getByRole('region', { name: '本区厂家业务员分配' })
  const south = area.getByRole('listitem').filter({ hasText: '业务员甲' })
  const grant = south.getByRole('button', { name: '分配可见' })
  const revoke = south.getByRole('button', { name: '撤销可见' })
  await grant.waitFor()
  assert.deepEqual(creates, [{ workspaceId: 'F', username: 'sales01', displayName: '业务员甲', password: 'secret1' }])
  assert.equal(await panel.getByLabel('业务员初始密码').inputValue(), '')
  assert.equal(await area.getByRole('listitem').count(), 2, '经销区展示按区可分配的业务员')
  assert.deepEqual(changes, [], '仅开户不分配可见范围')

  await grant.click()
  await revoke.waitFor()
  await revoke.click()
  await south.getByRole('button', { name: '取消' }).click()
  assert.deepEqual(changes, [{ visible: true }], '取消撤销不能发送写请求')
  await revoke.click()
  await south.getByRole('button', { name: '确认撤销' }).click()
  await page.getByRole('alert').filter({ hasText: '请先更换项目负责人' }).waitFor()
  assert.deepEqual(salespeople.find(person => person.userId === 'S').dealerWorkspaceIds, ['A'])
  rejectRevoke = false
  await south.getByRole('button', { name: '确认撤销' }).click()
  await grant.waitFor()
  assert.deepEqual(changes, [{ visible: true }, { visible: false }, { visible: false }])
  assert.equal(await page.getByRole('alert').count(), 0)

  await grant.click()
  await revoke.click()
  await page.getByRole('button', { name: '管理 华北经销区' }).click()
  assert.equal(await area.getByRole('button', { name: '确认撤销' }).count(), 0)
  await page.getByRole('button', { name: '管理 佛山工厂' }).click()
  const account = page.getByRole('row').filter({ hasText: 'sales01' })
  await account.getByRole('button', { name: '删除', exact: true }).click()
  await account.getByRole('button', { name: '确认删除' }).click()
  await account.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '管理 华南经销区' }).click()
  assert.equal(await area.getByRole('listitem').count(), 1)
  assert.equal(await area.getByRole('button', { name: '确认撤销' }).count(), 0, '删除账号后不能沿用旧的确认操作')

  current = dealer
  const readsBefore = adminReads
  await page.goto(`${baseUrl}/users`)
  await page.getByText(/只有系统管理员可以管理经销区/).waitFor()
  assert.equal(await panel.count(), 0)
  assert.equal(adminReads, readsBefore)
  await page.goto(`${baseUrl}/workspace/users`)
  await page.getByRole('button', { name: '开通员工账号' }).waitFor()
  assert.equal(await page.getByRole('columnheader', { name: '商品录入与编辑' }).count(), 0)
  assert.equal(await page.getByRole('columnheader', { name: '账号', exact: true }).count(), 1)
  assert.equal(await page.getByRole('columnheader', { name: '用户名', exact: true }).count(), 1)
  await page.getByRole('button', { name: '开通员工账号' }).click()
  const employeeDialog = page.getByRole('dialog', { name: '开通员工账号' })
  await employeeDialog.getByLabel('账号', { exact: true }).waitFor()
  assert.equal(await employeeDialog.getByRole('combobox').count(), 0, '经销商不能选择账号来源')
  assert.equal(await employeeDialog.getByLabel('新账号来源').count(), 0)
  assert.deepEqual(errors, [])
  console.log('厂家业务员开户、经销区可见范围、撤销失败与重试、经销商入口隔离通过（模拟 API）')
} finally {
  await browser.close()
}
