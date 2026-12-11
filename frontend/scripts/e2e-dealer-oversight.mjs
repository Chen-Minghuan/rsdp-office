import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 对运行中的前端使用模拟 API，覆盖只读入口、跨区切换与两个相互独立的敏感信息授权。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const api = '/api/v1/office/admin/dealer-oversight'
const admin = { userId: 'ADMIN', username: 'admin', displayName: '管理员', role: 'ADMIN' }
const account = (userId, displayName, status = 'active') => ({ userId, displayName, status, username: userId.toLowerCase() })
const north = {
  workspaceId: 'NORTH', name: '华北经销区', ownerDisplayName: '刘经理', ownerUsername: 'north', ownerStatus: 'active',
  employeeCount: 3, activeEmployeeCount: 2, teamCount: 1, salespersonCount: 1,
  projectCount: 2, designingCount: 1, deliveringCount: 1, completedCount: 0,
}
const south = {
  workspaceId: 'SOUTH', name: '华南经销区', ownerDisplayName: '周经理', ownerUsername: 'south', ownerStatus: 'disabled',
  employeeCount: 1, activeEmployeeCount: 1, teamCount: 0, salespersonCount: 0,
  projectCount: 1, designingCount: 0, deliveringCount: 0, completedCount: 1,
}
const project = (projectId, name, status, leaderUserId, leaderName, teamIds = []) => ({
  projectId, name, status, updatedAt: '2026-12-10T12:10:00', leaderUserId, leaderName, teamIds,
  floorCount: 1, memberCount: teamIds.length ? 2 : 1,
})
const northDetail = {
  overview: north, employees: [account('LIN', '林晓'), account('WANG', '王明'), account('LI', '李芳', 'disabled')],
  teams: [{ teamId: 'T1', name: '一组', leaderUserId: 'LIN', memberUserIds: ['LIN', 'WANG'] }],
  salespeople: [account('SALES', '郭平')], businessEnabled: true, financeEnabled: false,
  projects: [project('P1', '研发中心', 'DESIGNING', 'WANG', '王明', ['T1']), project('P2', '旧门店', 'DELIVERING', 'LIN', '林晓')],
}
const southDetail = {
  overview: south, employees: [account('LU', '陆宁')], teams: [], salespeople: [], businessEnabled: false, financeEnabled: true,
  projects: [project('P3', '南区展厅', 'COMPLETED', 'LU', '陆宁')],
}
let currentUser = admin
let areaUnavailable = false
let quote = { revision: 3, createdAt: '2026-12-10T11:11:00', totalAmount: 12050, productGrossProfit: 1850, pricingMode: 'MARGIN', pricingValue: 0.15 }
let release
const delayed = new Promise(resolve => { release = resolve })
const requests = []
const errors = []
const writes = []
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', exception => errors.push(exception.message))
  await context.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, code = 200, message = '成功') => route.fulfill({ json: { code, data, message } })
    if (request.method() !== 'GET') writes.push([path, request.method()])
    if (path === '/api/auth/me') return respond(currentUser)
    if (!path.startsWith(api)) return respond([])
    requests.push(path)
    if (path === api) return respond([north, south])
    if (path === api + '/NORTH') return areaUnavailable ? respond(null, 403, '当前经销区不可用') : respond(northDetail)
    if (path === api + '/SOUTH') return respond(southDetail)
    if (path === api + '/NORTH/projects/P1') return respond({
      projectId: 'P1', members: [
        { userId: 'WANG', displayName: '王明', role: 'LEADER', factorySales: false },
        { userId: 'SALES', displayName: '郭平', role: 'COLLABORATOR', factorySales: true },
      ],
      ...(northDetail.businessEnabled ? { business: { customerRequirements: '北区专属需求', floors: [{ name: '北区一层', confirmedAt: '2026-12-10T13:35:00' }] } } : {}),
    })
    if (path === api + '/NORTH/projects/P2') {
      await delayed
      return respond({ projectId: 'P2', members: [], business: { customerRequirements: '过期需求', floors: [] } })
    }
    if (path === api + '/SOUTH/projects/P3') return respond({
      projectId: 'P3', members: [{ userId: 'LU', displayName: '陆宁', role: 'LEADER', factorySales: false }],
      finance: { quotation: quote },
    })
    errors.push('意外请求 ' + path)
    return respond(null, 404, '记录不存在')
  })
  const main = page.locator('main')
  const button = name => main.getByRole('button', { name, exact: true })
  const link = page.getByTestId('app-sidebar').getByRole('link', { name: '经销区监管' })
  const narrowCheck = async () => assert.equal(await main.evaluate(node => node.scrollWidth > node.clientWidth + 1), false, '监管页不应横向溢出')
  const area = main.getByLabel('切换经销区')
  await page.goto(baseUrl + '/admin/oversight')
  await button('查看华北经销区').waitFor()
  assert.equal(await link.getAttribute('href'), '/admin/oversight')
  assert.deepEqual(requests, [api], '总览不预取敏感资料')
  await main.getByLabel('搜索经销区或主号').fill('刘经理')
  assert.equal(await button('查看华南经销区').count(), 0)
  await button('查看华北经销区').click()
  await main.getByText(/项目负责人 王明/).waitFor()
  await main.getByLabel('项目阶段').selectOption('DELIVERING')
  assert.equal(await button('查看研发中心详情').count(), 0)
  await button('小组 · 1').click()
  await main.getByText('小组组长 林晓').waitFor()
  await button('经销商员工 · 3').click()
  await main.getByText('已停用', { exact: true }).waitFor()
  await button('厂家业务员 · 1').click()
  await main.getByText('郭平', { exact: true }).waitFor()
  await button('项目 · 2').click()
  await button('查看研发中心详情').click()
  await main.getByText('北区专属需求').waitFor()
  await main.getByText('经销商未授权查看财务资料').waitFor()
  await main.getByText(/已确认 · 2026-12-10/).waitFor()
  assert.ok((await main.getByRole('article', { name: '研发中心' }).innerText()).includes('郭平'))
  // 监管页不刷新时，重新展开也必须看到撤回结果，页头与详情一致。
  northDetail.businessEnabled = false
  await button('收起研发中心详情').click()
  await button('查看研发中心详情').click()
  await main.getByText('经销商未授权查看业务资料').waitFor()
  await main.getByText(/业务未授权 · 财务未授权/).waitFor()
  assert.doesNotMatch(await main.innerText(), /北区专属需求/)
  await page.setViewportSize({ width: 375, height: 812 })
  await narrowCheck()
  const pending = page.waitForRequest(req => req.url().endsWith('/NORTH/projects/P2'))
  await button('查看旧门店详情').click()
  await pending
  assert.equal(await main.getByText('北区专属需求').count(), 0)
  await area.selectOption('SOUTH')
  await button('查看南区展厅详情').click()
  await main.getByText('经销商未授权查看业务资料').waitFor()
  await main.getByText('15%', { exact: true }).waitFor()
  await main.getByText(/12,050\.00/).waitFor()
  release()
  await narrowCheck()
  assert.doesNotMatch(await main.innerText(), /过期需求|北区专属需求|研发中心/)
  quote = null
  await button('收起南区展厅详情').click()
  await button('查看南区展厅详情').click()
  await main.getByText('暂无已确认报价').waitFor()
  areaUnavailable = true
  await area.selectOption('NORTH')
  await main.getByRole('alert').filter({ hasText: '当前经销区不可用' }).waitFor()
  assert.doesNotMatch(await main.innerText(), /南区展厅|12,050/)
  areaUnavailable = false
  northDetail.businessEnabled = false
  await button('重新加载').click()
  await button('查看研发中心详情').click()
  await main.getByText('经销商未授权查看业务资料').waitFor()
  await main.getByText('经销商未授权查看财务资料').waitFor()
  assert.doesNotMatch(await main.innerText(), /北区专属需求|过期需求/)
  await button('全部经销区').click()
  await button('查看华北经销区').waitFor()
  await narrowCheck()
  await page.setViewportSize({ width: 1280, height: 800 })
  const previousReads = requests.length
  currentUser = { ...account('OWNER', '经销商主号'), role: 'DEALER', workspaceType: 'DEALER' }
  await page.reload()
  await main.getByText('仅系统管理员可查看经销区监管。').waitFor()
  assert.equal(await link.count(), 0)
  assert.equal(requests.length, previousReads, '非管理员直达页面不能发起监管查询')
  assert.deepEqual(writes, [], '监管页不应写入任何数据')
  assert.deepEqual(errors, [])
  console.log('经销区监管模拟回归通过，已验证只读、授权隔离、跨区迟到响应、错误重试和窄屏布局。')
} finally {
  release()
  await browser.close()
}
