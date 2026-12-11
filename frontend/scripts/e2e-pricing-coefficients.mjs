import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 仅模拟接口。验证系数入口、版本、服务端试算结果以及人员切换后的字段隔离。
const base = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const account = (id, role = 'USER') => ({ userId: id, username: id, displayName: id, role, workspaceType: 'DEALER' })
  const owner = account('owner', 'DEALER')
  const leader = { ...account('lead'), permissions: ['READ'] }
  const staff = { ...account('staff'), permissions: ['READ', 'EDIT', 'QUOTE_READ'] }
  const sales = { ...account('sales'), permissions: ['READ'], factorySales: true }
  let user = owner
  let region = { workspaceId: 'A', coefficient: 1.2, version: 1 }
  let custom = null
  let projectVersion = 1
  let missing = false
  let releaseNextPreview
  const nextPreview = new Promise(resolve => { releaseNextPreview = resolve })
  const pricing = () => ({
    projectId: 'P', projectCoefficient: custom, workspaceCoefficient: region.coefficient,
    effectiveCoefficient: custom ?? region.coefficient, workspaceVersion: region.version, version: projectVersion,
  })
  const reads = [], writes = [], confirmations = []
  const project = {
    projectId: 'P', name: '南区办公项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { ...leader, role: 'LEADER' }, collaborators: [staff, sales].map(item => ({ ...item, role: 'COLLABORATOR' })),
    referenceImages: [], floors: [{ projectId: 'P', floorId: 'F', name: '首层', sortOrder: 1, referenceImages: [] }],
  }
  await context.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1/office', '')
    const send = (data, code = 200, message = '成功') => route.fulfill({ json: { code, message, data } })
    if (path === '/api/auth/me') return send(user)
    if (path === '/workspace/me') return send({ workspaceId: 'A', workspaceType: user.workspaceType, name: '经销区甲' })
    if (path === '/workspace/shared-catalog') return send({ workspaceEnabled: true })
    if (path === '/workspace/oversight-grants') return send({ workspaceId: 'A', businessEnabled: false, financeEnabled: false, version: 0 })
    if (path === '/projects') return send([
      { ...project, canGrantPermissions: user.role === 'DEALER' },
      ...(user === owner ? [{ ...project, projectId: 'Q', name: '北区办公项目', floors: [], canGrantPermissions: true }] : []),
    ])
    if (path === '/projects/budgets') return send({ P: { budgetTotal: Math.round(pricing().effectiveCoefficient * 10000), budgetStatus: 'COMPLETE' } })
    if (path === '/projects/F/canvas') return send(null)
    if (path.endsWith('/pricing')) {
      if (request.method() === 'GET') {
        reads.push(path)
        return send(path === '/workspace/pricing' ? region : pricing())
      }
      const body = request.postDataJSON()
      writes.push(body)
      if (path === '/workspace/pricing') {
        region = { ...body, version: region.version + 1 }
        return send(region)
      }
      if (body.workspaceVersion !== region.version) return send(null, 409, '经销区系数已更新')
      custom = body.projectCoefficient
      projectVersion++
      return send(pricing())
    }
    if (path.endsWith('/proposal-confirmation')) return send({ confirmationId: 'C', current: true })
    if (path.endsWith('/quotation/latest')) return send(user === staff ? {
      projectId: 'P', pricingMode: 'COEFFICIENT', pricingValue: 1.2, totalAmount: 2575.20,
      lines: [{ productName: '工位桌', qty: 2, factoryPrice: 1073, unitPrice: 1287.60, subtotal: 2575.20 }],
    } : null)
    if (path === '/projects/Q/quotation/preview') return nextPreview.then(() => send({
      managedPricing: true, pricingMode: 'COEFFICIENT', pricingValue: 3.8888, projectId: 'Q', projectName: '北区办公项目',
      generatedAt: '2026-12-11T15:00:00', proposalConfirmationIds: {}, floors: [],
    }))
    if (path.endsWith('/quotation/preview')) return send({
      managedPricing: true, pricingMode: 'COEFFICIENT', pricingValue: 1.3456, projectId: 'P', projectName: project.name,
      generatedAt: '2026-12-11T15:00:00', proposalConfirmationIds: { F: 'C' },
      floors: [{ floorId: 'F', floorName: '首层', spaces: [{ zoneId: 'Z', zoneName: '大厅', lines: [{
        productId: 'OFFICE-LOCAL-V', rspuId: 'OFFICE-LOCAL-P', productName: '工位桌', qty: 1,
        unitPrice: missing ? null : 134.56, issue: missing ? '缺少出厂价' : null, factoryPrice: 100,
      }] }] }],
    })
    if (path.endsWith('/quotation/confirmed-match')) return send({ matched: false })
    if (path.endsWith('/quotation/confirm')) {
      confirmations.push(request.postDataJSON())
      return send({ quotationId: 'QT-1', projectId: 'P', status: 'CONFIRMED', revision: 1, totalAmount: 134.56, lines: [] })
    }
    return send([])
  })
  const open = route => page.goto(base + route, { waitUntil: 'networkidle' })
  const input = name => page.getByRole('textbox', { name, exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const overview = '/workspace/project-bench?view=overview&floorId=F'
  await open('/workspace/users')
  const area = input('经销区系数')
  assert.equal(await area.inputValue(), '1.2')
  for (const invalid of ['0', '100.001', '1.00001', '1e2', '']) {
    await area.fill(invalid)
    assert.ok(await button('保存经销区系数').isDisabled())
  }
  await area.fill('1.2345')
  await button('保存经销区系数').click()
  await page.getByText('经销区系数已保存', { exact: true }).waitFor()
  assert.deepEqual(writes, [{ workspaceId: 'A', coefficient: 1.2345, version: 1 }])
  await open(overview)
  const specific = input('项目系数')
  assert.equal(await specific.inputValue(), '')
  await specific.fill('1.2344')
  await page.getByText('项目系数不能低于经销区系数 1.2345').waitFor()
  assert.ok(await button('保存项目系数').isDisabled())
  await specific.fill('1.3333')
  await button('保存项目系数').click()
  await page.getByTestId('project-reference-budget').filter({ hasText: '13,333' }).waitFor()
  assert.deepEqual(writes.at(-1), { projectId: 'P', projectCoefficient: 1.3333, version: 1, workspaceVersion: 2 })
  user = leader
  await open(overview)
  assert.equal(await specific.inputValue(), '1.3333')
  region.version++
  await button('跟随经销区').click()
  await button('保存项目系数').click()
  await page.getByText('经销区系数已更新').waitFor()
  await button('重新加载系数').click()
  await button('跟随经销区').click()
  await button('保存项目系数').click()
  await page.getByText('项目系数已保存', { exact: true }).waitFor()
  assert.deepEqual(writes.at(-1), { projectId: 'P', projectCoefficient: null, version: 2, workspaceVersion: 3 })
  const initial = reads.length
  for (user of [sales, staff, { ...owner, workspaceType: 'FACTORY' }]) {
    await open(overview)
    assert.equal(await specific.count(), 0)
    await open('/workspace/users')
    assert.equal(await area.count(), 0)
  }
  assert.equal(reads.length, initial, '非经销商主号或负责人不请求系数')
  user = staff
  await open('/workspace/quotes')
  await page.getByText('工位桌', { exact: true }).waitFor()
  await page.getByText('报价合计 ¥2575.20', { exact: true }).waitFor()
  const staffRow = page.getByRole('row').filter({ hasText: '工位桌' })
  await staffRow.getByText('1287.60', { exact: true }).waitFor()
  await staffRow.getByText('2575.20', { exact: true }).waitFor()
  assert.doesNotMatch(await page.locator('main').innerText(), /出厂价|毛利|系数|1073/)
  user = owner
  await open('/workspace/quotes')
  await page.getByText(/出厂价 × 项目系数 1.3456/).waitFor()
  assert.equal(await page.getByLabel('报价系数', { exact: true }).count(), 0)
  assert.equal(await page.getByLabel('工位桌 成交单价').count(), 0)
  await button('确认报价').click()
  await page.getByTestId('quotation-confirm-button').click()
  await page.getByText(/已确认报价 QT-1/).waitFor()
  assert.equal(confirmations[0].pricingValue, 1.3456)
  assert.equal(confirmations[0].pricingMode, 'COEFFICIENT')
  assert.equal(confirmations[0].lines[0].unitPrice, 134.56)
  const chooseProject = page.getByRole('region', { name: '报价条件' }).getByRole('combobox')
  const pending = page.waitForRequest(request => request.url().includes('/projects/Q/quotation/preview'))
  await chooseProject.selectOption('Q')
  await pending
  assert.doesNotMatch(await page.locator('main').innerText(), /1\.3456|工位桌|134\.56/)
  await chooseProject.selectOption('P')
  await page.getByText(/出厂价 × 项目系数 1.3456/).waitFor()
  const late = page.waitForResponse(response => response.url().includes('/projects/Q/quotation/preview'))
  releaseNextPreview()
  await late
  await page.waitForLoadState('networkidle')
  assert.doesNotMatch(await page.locator('main').innerText(), /3\.8888/)
  missing = true
  await button('重新试算').click()
  await page.getByText('缺少出厂价', { exact: true }).waitFor()
  assert.ok(await button('确认报价').isDisabled())
  assert.equal(await page.getByLabel('工位桌 成交单价').count(), 0)
  assert.deepEqual(errors, [])
  console.log('系数模拟回归通过，涵盖两级设置、精度与下限、跟随、版本冲突、身份隔离、跨项目乱序、锁定单价、缺价拦截及报价提交。')
} finally {
  await browser.close()
}
