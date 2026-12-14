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
  let region = { workspaceId: 'A', coefficient: 1.2, pricingMode: 'COEFFICIENT', version: 1 }
  let catalogEnabled = true
  let custom = null
  let projectVersion = 1
  let missing = false
  let releaseNextPreview
  const nextPreview = new Promise(resolve => { releaseNextPreview = resolve })
  const pricing = () => ({
    projectId: 'P', pricingMode: region.pricingMode, projectCoefficient: custom, workspaceCoefficient: region.coefficient,
    effectiveCoefficient: Math.max(custom ?? 0, region.coefficient), workspaceVersion: region.version, version: projectVersion,
  })
  const reads = [], writes = [], confirmations = []
  const project = {
    projectId: 'P', name: '南区办公项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { ...owner, role: 'LEADER', permissions: ['READ'] }, collaborators: [staff, sales].map(item => ({ ...item, role: 'COLLABORATOR' })),
    referenceImages: [], floors: [{ projectId: 'P', floorId: 'F', name: '首层', sortOrder: 1, referenceImages: [] }],
  }
  await context.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1/office', '')
    const send = (data, code = 200, message = '成功') => route.fulfill({ json: { code, message, data } })
    if (path === '/api/auth/me') return send(user)
    if (path === '/workspace/me') return send({ workspaceId: 'A', workspaceType: user.workspaceType, name: '经销区甲' })
    if (path === '/workspace/shared-catalog') {
      if (request.method() === 'PUT') catalogEnabled = request.postDataJSON().enabled
      return send({ workspaceEnabled: catalogEnabled })
    }
    if (path === '/projects') return send([
      { ...project, canGrantPermissions: user.role === 'DEALER' },
      ...(user === owner ? [{
        ...project, projectId: 'Q', name: '北区办公项目', leader: { ...leader, role: 'LEADER' }, canGrantPermissions: true,
        floors: [{ ...project.floors[0], projectId: 'Q', floorId: 'G' }],
      }] : []),
    ])
    if (path === '/projects/budgets') return send({ P: { budgetTotal: Math.round(pricing().effectiveCoefficient * 10000), budgetStatus: 'COMPLETE' } })
    if (path === '/projects/F/canvas' || path === '/projects/G/canvas') return send(null)
    if (path.endsWith('/pricing')) {
      if (request.method() === 'GET') {
        reads.push(path)
        return send(path === '/workspace/pricing' ? region : pricing())
      }
      const body = request.postDataJSON()
      writes.push(body)
      if (path === '/workspace/pricing') {
        if (region.pricingMode !== body.pricingMode && custom != null) {
          projectVersion++
          custom = null
        }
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
      managedPricing: true, pricingMode: region.pricingMode, pricingValue: region.pricingMode === 'MARGIN' ? 0.2 : 1.3456, projectId: 'P', projectName: project.name,
      generatedAt: '2026-12-11T15:00:00', proposalConfirmationIds: { F: 'C' },
      floors: [{ floorId: 'F', floorName: '首层', spaces: [{ zoneId: 'Z', zoneName: '大厅', lines: [{
        productId: 'OFFICE-LOCAL-V', rspuId: 'OFFICE-LOCAL-P', productName: '工位桌', qty: 1,
        unitPrice: missing ? null : region.pricingMode === 'MARGIN' ? 154.31 : 134.56,
        issue: missing ? '缺少出厂价' : null, factoryPrice: region.pricingMode === 'MARGIN' ? 123.45 : 100,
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
  const workspaceCenter = page.getByTestId('workspace-center-panel')
  const workspaceTrigger = page.getByTestId('workspace-center-trigger')
  const pricingEntry = workspaceCenter.getByRole('button', { name: '项目系数', exact: true })
  const pricingDialog = page.getByRole('dialog', { name: '项目系数', exact: true })
  async function switchProject(name) {
    const sidebar = page.getByTestId('app-sidebar')
    await sidebar.getByRole('button', { name: '项目列表', exact: true }).click()
    await sidebar.getByRole('button', { name: '切换到项目 ' + name }).click()
    await sidebar.locator('article').getByText(name, { exact: true }).waitFor()
    await workspaceTrigger.hover()
    await workspaceCenter.waitFor()
  }
  async function openProjectPricing(label = '项目系数') {
    await workspaceTrigger.hover()
    await pricingEntry.click()
    await pricingDialog.getByText('南区办公项目', { exact: true }).waitFor()
    if (label) await input(label).waitFor()
  }
  await open('/workspace/users')
  const area = input('经销区系数')
  assert.equal(await area.inputValue(), '1.2')
  for (const label of ['公共库', '经销区系数']) {
    const help = button(label + '说明')
    const details = page.locator(`[id="${await help.getAttribute('aria-controls')}"]`)
    assert.ok(await details.isHidden())
    await help.click()
    await details.waitFor()
    await help.click()
    await details.waitFor({ state: 'hidden' })
  }
  const catalog = page.getByRole('switch', { name: '公共库', exact: true })
  await catalog.click()
  await page.getByRole('switch', { name: '公共库', checked: false }).waitFor()
  assert.equal(catalogEnabled, false)
  await catalog.press('Space')
  await page.getByRole('switch', { name: '公共库', checked: true }).waitFor()
  assert.equal(catalogEnabled, true)
  assert.deepEqual(writes, [], '公共库切换不改动计价系数')
  for (const invalid of ['0', '100.001', '1.00001', '1e2', '']) {
    await area.fill(invalid)
    assert.ok(await button('保存经销区系数').isDisabled())
  }
  await area.fill('1.2345')
  await page.getByText(/保留项目设置，按较高值计价/).waitFor()
  await button('保存经销区系数').click()
  await page.getByText('经销区系数已保存', { exact: true }).waitFor()
  assert.deepEqual(writes, [{ workspaceId: 'A', coefficient: 1.2345, pricingMode: 'COEFFICIENT', version: 1 }])
  await open(overview)
  const specific = input('项目系数')
  assert.equal(await specific.count(), 0, '项目概览不展示系数表单')
  await workspaceTrigger.hover()
  await workspaceCenter.getByRole('link', { name: /^工作区账号/ }).waitFor()
  assert.equal(await pricingEntry.count(), 0, '主号兼任负责人也只通过工作区账号设置经销区系数')
  await switchProject('北区办公项目')
  await workspaceCenter.getByRole('link', { name: /^工作区账号/ }).waitFor()
  assert.equal(await pricingEntry.count(), 0, '主号可以管理本区，但不能看到他人负责项目的系数入口')
  if (process.env.OUT_DIR) await workspaceCenter.screenshot({ path: process.env.OUT_DIR + '/owner.png' })
  await switchProject('南区办公项目')
  assert.equal(await pricingEntry.count(), 0, '切回主号本人负责的项目仍无项目系数入口')
  if (process.env.OUT_DIR) await workspaceCenter.screenshot({ path: process.env.OUT_DIR + '/owner-leader.png' })
  assert.equal(await pricingDialog.count(), 0)
  assert.deepEqual(reads, ['/workspace/pricing'], '主号切换项目不读取项目系数')
  project.leader = { ...leader, role: 'LEADER' }
  user = leader
  await open(overview)
  await workspaceTrigger.hover()
  await pricingEntry.waitFor()
  assert.equal(await workspaceCenter.getByRole('link', { name: /^工作区账号/ }).count(), 0)
  assert.deepEqual(reads, ['/workspace/pricing'], '员工负责人打开工作区中心时不预读系数')
  if (process.env.OUT_DIR) await workspaceCenter.screenshot({ path: process.env.OUT_DIR + '/employee-leader.png' })
  await openProjectPricing()
  assert.equal(await specific.inputValue(), '')
  await specific.fill('1.2344')
  await page.getByText('项目系数不能低于经销区系数 1.2345').waitFor()
  assert.ok(await button('保存项目系数').isDisabled())
  await specific.fill('1.3333')
  await button('保存项目系数').click()
  await page.getByTestId('project-reference-budget').filter({ hasText: '13,333' }).waitFor()
  assert.deepEqual(writes.at(-1), { projectId: 'P', projectCoefficient: 1.3333, pricingMode: 'COEFFICIENT', version: 1, workspaceVersion: 2 })
  await page.keyboard.press('Escape')
  await pricingDialog.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'workspace-center-trigger')
  await open(overview)
  await openProjectPricing()
  assert.equal(await specific.inputValue(), '1.3333')
  region.coefficient = 1.6
  region.version++
  await button('跟随经销区').click()
  await button('保存项目系数').click()
  await page.getByText('经销区系数已更新').waitFor()
  await button('重新加载系数').click()
  await pricingDialog.getByText('当前 × 1.6', { exact: true }).waitFor()
  await pricingDialog.getByText(/已保留 × 1.3333/).waitFor()
  assert.equal(await specific.inputValue(), '1.3333')
  assert.equal(await specific.getAttribute('aria-invalid'), 'false')
  assert.ok(await button('保存项目系数').isDisabled())
  await specific.fill('1.45')
  await pricingDialog.getByText('项目系数不能低于经销区系数 1.6').waitFor()
  assert.ok(await button('保存项目系数').isDisabled())
  await button('跟随经销区').click()
  await button('保存项目系数').click()
  await page.getByText('项目系数已保存', { exact: true }).waitFor()
  assert.deepEqual(writes.at(-1), { projectId: 'P', projectCoefficient: null, pricingMode: 'COEFFICIENT', version: 2, workspaceVersion: 3 })
  region.coefficient = 1.2345
  const initial = reads.length
  for (user of [sales, staff, { ...owner, workspaceType: 'FACTORY' }]) {
    await open(overview)
    await workspaceTrigger.hover()
    await workspaceCenter.waitFor()
    assert.equal(await pricingEntry.count(), 0)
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
  missing = false
  region.pricingMode = null
  user = leader
  await open(overview)
  await openProjectPricing(null)
  await pricingDialog.getByText(/请先由经销商主号/).waitFor()
  assert.equal(await pricingDialog.getByRole('textbox').count(), 0)
  user = owner
  await open('/workspace/users')
  assert.ok(await button('保存经销区系数').isEnabled(), '首次可以直接确认默认乘法')
  await button('保存经销区系数').click()
  await page.getByText('经销区系数已保存', { exact: true }).waitFor()
  assert.equal(writes.at(-1).pricingMode, 'COEFFICIENT')
  await button('除法').click()
  await page.getByText(/切换后所有项目将跟随本区/).waitFor()
  const rate = input('经销区毛利率')
  assert.equal(await rate.inputValue(), '', '切换模式不能把旧倍数当成百分数')
  for (const invalid of ['0', '100', '-2', '0.001', '20.999', '1e1']) {
    await rate.fill(invalid)
    assert.ok(await button('保存经销区毛利率').isDisabled())
  }
  await rate.fill('20')
  await button('保存经销区毛利率').click()
  await page.getByText('经销区毛利率已保存', { exact: true }).waitFor()
  assert.deepEqual(writes.at(-1), { workspaceId: 'A', pricingMode: 'MARGIN', coefficient: 0.2, version: 4 })
  assert.equal(await rate.inputValue(), '20')
  user = leader
  await open(overview)
  await openProjectPricing('项目毛利率')
  assert.equal(await pricingDialog.getByRole('group', { name: '经销区计价方式' }).count(), 0)
  await pricingDialog.getByText('除法 · 沿用经销区').waitFor()
  const projectRate = input('项目毛利率')
  await projectRate.fill('19.99')
  await page.getByText('项目毛利率不能低于经销区毛利率 20%').waitFor()
  assert.ok(await button('保存项目毛利率').isDisabled())
  await projectRate.fill('25.13')
  await button('保存项目毛利率').click()
  await page.getByText('项目毛利率已保存', { exact: true }).waitFor()
  assert.equal(writes.at(-1).projectCoefficient, 0.2513)
  assert.equal(writes.at(-1).pricingMode, 'MARGIN')
  await button('跟随经销区').click()
  await button('保存项目毛利率').click()
  await page.getByText('项目毛利率已保存', { exact: true }).waitFor()
  assert.equal(writes.at(-1).projectCoefficient, null)
  user = owner
  await open('/workspace/quotes')
  await page.getByText(/出厂价 ÷（1 − 20%）/).waitFor()
  await button('确认报价').click()
  await page.getByTestId('quotation-confirm-button').click()
  await page.getByText(/已确认报价 QT-1/).waitFor()
  assert.equal(confirmations.at(-1).pricingMode, 'MARGIN')
  assert.equal(confirmations.at(-1).pricingValue, 0.2)
  assert.equal(confirmations.at(-1).lines[0].unitPrice, 154.31)
  assert.deepEqual(errors, [])
  console.log('乘法与毛利率除法模拟回归通过，覆盖主号先选方式、项目继承、下限、精度、跟随、冲突、角色隔离、试算与确认。')
} finally {
  await browser.close()
}
