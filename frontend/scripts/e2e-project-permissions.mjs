import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 项目成员权限 UI 回归：独立端口 + 模拟 API。
// 覆盖：主号勾选权限的级联规则与 PUT 请求体（权限真实发出）、取消「项目查看」级联清空、
// 无改动不发请求、协作者只能添加成员、报价和导出入口按授权显示、
// 报价查看与报价导出分离、授权负责人的商品毛利合计不依赖价格参数或出厂价、
// 新协作者可继续添加、厂家业务员只读、负责人可移出、工厂主号不能新建项目。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
let browser
try {
  let up = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { up = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(up, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })

  const projectId = 'OPRJ-PERM'
  const floorId = 'OFLR-PERM'
  // authEnabled 在构建产物中恒为 true；DEALER 短路全部权限检查，USER 走项目成员权限分支
  const dealer = { userId: 'BOSS-1', username: 'boss', displayName: '主号', role: 'DEALER' }
  const collaboratorAccount = { userId: 'COLLAB-1', username: 'collab', displayName: '协作甲', role: 'USER' }
  let authUser = dealer
  const directory = {
    'LEAD-1': { userId: 'LEAD-1', username: 'lead', displayName: '负责人甲' },
    'COLLAB-1': { userId: 'COLLAB-1', username: 'collab', displayName: '协作甲' },
    'USR-3': { userId: 'USR-3', username: 'other', displayName: '协作丙' },
    'USR-4': { userId: 'USR-4', username: 'fourth', displayName: '协作丁' },
    'SALES': { userId: 'SALES', username: 'sales', displayName: '业务员乙', factorySales: true },
  }
  const project = {
    projectId, name: '权限测试项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { ...directory['LEAD-1'], role: 'LEADER', permissions: ['READ', 'EDIT', 'MANAGE_MEMBERS'] },
    collaborators: [{ ...directory['COLLAB-1'], role: 'COLLABORATOR', permissions: [] }],
    floors: [{ floorId, projectId, name: '1F', sortOrder: 0, referenceImages: [] }],
  }
  const putBodies = []
  const createBodies = []
  const candidateQueries = []
  const projects = [project]
  // 报价回读不传原价或计价参数，只有授权负责人能收到商品毛利合计。
  const quotationRecord = {
    quotationId: 'QT-1', projectId, projectName: '权限测试项目', revision: 1, status: 'CONFIRMED',
    pricingMode: null, pricingValue: null, totalAmount: 412.8, missingPriceLines: 0,
    createdBy: 'LEAD-1', createdAt: '2026-11-25T10:00:00',
    lines: [{ productName: '行政桌 1200', variant: '暖白 / 钢脚', qty: 1, factoryPrice: null, unitPrice: 412.8, subtotal: 412.8 }],
  }

  let canvasDto = null
  let cartLines = []
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: authUser } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond(projects)
    if (path === '/api/v1/office/projects' && request.method() === 'POST') {
      const body = request.postDataJSON()
      createBodies.push(body)
      const created = {
        ...project, projectId: 'NEW-PROJECT', name: body.name,
        leader: { ...directory[body.leaderUserId], role: 'LEADER', permissions: ['READ'] },
        collaborators: body.collaboratorUserIds.map(id => ({ ...directory[id], role: 'COLLABORATOR', permissions: ['READ'] })),
        floors: body.floors.map((floor, index) => ({
          ...floor, floorId: 'NEW-FLOOR-' + index, projectId: 'NEW-PROJECT', sortOrder: index, referenceImages: [],
        })),
      }
      projects.push(created)
      return respond(created)
    }
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/users/assignable') {
      candidateQueries.push(new URL(request.url()).searchParams)
      return respond(Object.values(directory))
    }
    if (path === `/api/v1/office/projects/${projectId}/members` && request.method() === 'PUT') {
      const body = request.postDataJSON()
      putBodies.push(body)
      // 与后端语义一致：permissions 缺省时保留原有授权
      const apply = (userId, role, previous) => ({ ...directory[userId], role, permissions: body.permissions?.[userId] ?? previous ?? ['READ'] })
      project.leader = apply(body.leaderUserId, 'LEADER', project.leader?.userId === body.leaderUserId ? project.leader.permissions : null)
      project.collaborators = (body.collaboratorUserIds || []).map(userId =>
        apply(userId, 'COLLABORATOR', project.collaborators.find(member => member.userId === userId)?.permissions))
      return respond(project)
    }
    if (path.endsWith('/space-structure') && request.method() === 'GET') {
      const targetId = path.split('/')[5]
      const target = projects.find(item => item.projectId === targetId) || project
      return respond({
        projectId: targetId,
        floors: target.floors.map(floor => ({
          floorId: floor.floorId, floorName: floor.name, sortOrder: floor.sortOrder, zones: [], ungroupedSpaces: [],
        })),
      })
    }
    if (path === `/api/v1/office/projects/${projectId}/quotation/latest`) return respond(quotationRecord)
    if (path === `/api/v1/office/projects/${projectId}/quotation/latest-record`) return respond(quotationRecord)
    if (path === '/api/v1/office/products') return respond([
      { id: 'P1', rspuId: 'R1', variantId: 'V1', widthMm: 1200, depthMm: 550, heightMm: 750, widthCm: 120, depthCm: 55, name: '行政桌 1200', desc: '', variant: '暖白 / 钢脚', price: 1999, kind: 'desk' },
    ])
    // 画布与购物车按楼层 ID 挂在 projects/{floorId} 路径下；只读成员不读 localStorage，数据只能来自接口
    if (path === `/api/v1/office/projects/${floorId}/canvas`) return respond(canvasDto)
    if (path === `/api/v1/office/projects/${floorId}/cart`) return respond(cartLines)
    return respond(path.endsWith('/canvas') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const benchUrl = `${baseUrl}/workspace/project-bench?floorId=${floorId}`
  const sidebar = page.getByTestId('app-sidebar')
  const tree = sidebar.getByTestId('spatial-structure-tree')
  const dialog = page.getByTestId('space-structure-dialog')
  const settingsEntry = sidebar.getByRole('button', { name: '编辑项目设置', exact: true })
  const openSettings = async (expectedProject = projectId) => {
    await settingsEntry.click()
    await dialog.waitFor()
    await dialog.getByTestId('leader-select').waitFor()
    assert.equal(candidateQueries.at(-1)?.get('projectId'), expectedProject, '查询可添加成员时必须限定当前项目')
  }
  const save = () => dialog.getByRole('button', { name: '保存', exact: true }).click()
  const saveMembers = async () => {
    const count = putBodies.length
    await save()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(putBodies.length, count + 1, '成员变动应只提交一次')
    return putBodies.at(-1)
  }
  const add = name => dialog.getByTestId('collaborator-option').filter({ hasText: name }).click()

  // 场景 1：只有负责人能被授予毛利查看。协作者的报价查看和导出仍可独立配置。
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await openSettings()
  await dialog.locator('table[aria-label="项目成员权限"]').waitFor()
  assert.ok(await page.getByLabel('负责人甲的项目查看').isDisabled(), '负责人必须保留项目查看权限')
  assert.equal(await dialog.getByRole('columnheader', { name: '成员管理' }).count(), 0, '成员操作不再是可授权的选项')
  assert.equal(await dialog.getByTestId('leader-select').locator('option', { hasText: '业务员乙' }).count(), 0, '厂家业务员不能担任负责人')
  assert.equal(await page.getByLabel('协作甲的毛利查看').count(), 0, '协作者不能被授予毛利查看')
  await page.getByLabel('负责人甲的毛利查看').check()
  assert.ok(await page.getByLabel('负责人甲的报价查看').isChecked(), '勾选毛利查看应级联勾上报价查看')
  await page.getByLabel('协作甲的报价导出').check()
  assert.ok(await page.getByLabel('协作甲的项目查看').isChecked(), '勾选报价导出应级联勾上项目查看')
  assert.ok(await page.getByLabel('协作甲的报价查看').isChecked(), '勾选报价导出应级联勾上报价查看')
  const firstPut = page.waitForRequest(request => request.method() === 'PUT' && request.url().includes(`/projects/${projectId}/members`))
  await save()
  const grantBody = (await firstPut).postDataJSON()
  assert.equal(grantBody.leaderUserId, 'LEAD-1', 'PUT 应携带负责人')
  assert.deepEqual(grantBody.collaboratorUserIds, ['COLLAB-1'], 'PUT 应携带协作者集合')
  assert.deepEqual([...grantBody.permissions['COLLAB-1']].sort(), ['EXPORT_QUOTE', 'QUOTE_READ', 'READ'],
    '协作者的报价导出权限不含毛利查看')
  assert.deepEqual([...grantBody.permissions['LEAD-1']].sort(), ['EDIT', 'MARGIN_READ', 'QUOTE_READ', 'READ'],
    '负责人应可获得毛利查看，旧成员管理授权不得写回')
  assert.deepEqual(grantBody.expectedMemberIds, ['LEAD-1', 'COLLAB-1'])
  await page.waitForLoadState('networkidle')
  await dialog.waitFor({ state: 'detached' })
  // 回读链路：刷新后重开弹窗，权限勾选态来自项目数据
  await page.reload({ waitUntil: 'networkidle' })
  await openSettings()
  assert.ok(await page.getByLabel('负责人甲的毛利查看').isChecked(), '刷新后毛利查看应回读为已勾选')
  assert.ok(await page.getByLabel('协作甲的报价导出').isChecked(), '刷新后报价导出应回读为已勾选')

  // 场景 2（主号）：取消「项目查看」级联清空该成员其余权限；无任何改动时保存不发 PUT
  await page.getByLabel('协作甲的项目查看').uncheck()
  for (const label of ['项目编辑', '报价查看', '方案导出', '报价导出']) {
    assert.ok(!(await page.getByLabel(`协作甲的${label}`).isChecked()), `取消项目查看后「${label}」应被级联清空`)
  }
  const secondPut = page.waitForRequest(request => request.method() === 'PUT' && request.url().includes(`/projects/${projectId}/members`))
  await save()
  assert.deepEqual((await secondPut).postDataJSON().permissions['COLLAB-1'], [], '取消项目查看后该成员权限应为空数组')
  await dialog.waitFor({ state: 'detached' })
  await openSettings()
  const putsBeforeNoop = putBodies.length
  await save()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(putBodies.length, putsBeforeNoop, '权限与成员均无改动时不得发出 PUT members 请求')

  // 场景 3（仅 READ 协作者，兼容旧 DTO）：可添加成员，编辑/报价/导出入口关闭
  authUser = collaboratorAccount
  project.collaborators[0].permissions = ['READ']
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '权限测试项目' }).waitFor()
  assert.equal(await settingsEntry.count(), 1, '可查看项目的内部协作者应看到项目设置入口')
  assert.equal(await tree.getByRole('button', { name: '＋ 添加新楼层' }).count(), 0, '无 EDIT 时不得显示添加楼层入口')
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '权限测试项目' }).dblclick()
  assert.equal(await page.locator('input[aria-label="双击编辑项目名称"]').count(), 0, '侧栏项目名不提供双击改名')
  await page.locator('[data-testid="workspace-center-trigger"]').hover()
  const panel = page.locator('[data-testid="workspace-center-panel"]')
  await panel.waitFor()
  assert.equal(await panel.getByText('商品报价').count(), 0, '无 QUOTE_READ 时用户面板不得显示商品报价入口')
  await page.keyboard.press('Escape')
  await page.goto(`${baseUrl}/workspace/quotes`, { waitUntil: 'networkidle' })
  await page.getByText('当前账号暂无报价查看权限。').waitFor()
  // 方案页：无 EXPORT_PROJECT/EDIT 时导出与确认入口关闭，只读查看仍可用。
  // 只读成员不读 localStorage（canEditFloor 为否），画布与购物车只能来自接口
  canvasDto = {
    revision: 3, mode: 'overview', designZoneId: null, blank: false, files: [],
    objects: [
      { id: 'Z1', kind: 'zone', name: '开放办公区', x: 0, y: 0, w: 6000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', confirmed: true, reviewConfirmation: { status: 'CONFIRMED' },
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], obstacles: [], facilities: [] },
      { id: 'A1', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'desk-straight', label: '行政桌', x: 400, y: 400, w: 1200, h: 600, rotation: 0,
        productId: 'P1', layoutConfirmed: true, productSelection: { product: null, cartLineId: 'L1', sourceCanvasRevision: 3 } },
    ],
  }
  cartLines = [{ id: 'L1', productId: 'P1', zoneId: 'Z1', zoneName: '开放办公区', qty: 1 }]
  await page.goto(`${baseUrl}/proposal?floorId=${floorId}`, { waitUntil: 'networkidle' })
  await page.locator('.proposal-aside').getByText('方案摘要').waitFor()
  assert.equal(await page.getByRole('button', { name: /导出方案清单 CSV/ }).count(), 0, '无 EXPORT_PROJECT 时不得显示导出方案清单入口')
  assert.equal(await page.getByRole('button', { name: /确认方案/ }).count(), 0, '无 EDIT 时不得显示确认方案入口')
  assert.equal(await page.getByRole('link', { name: /返回继续设计/ }).count(), 0, '无 EDIT 时不得显示返回继续设计入口')
  assert.equal(await page.getByRole('link', { name: /查看空间总览/ }).count(), 0, '方案摘要不得显示查看空间总览入口')

  // 场景 4（QUOTE_READ 无 EXPORT_QUOTE）：报价可见，导出及毛利隐藏。
  project.collaborators[0].permissions = ['READ', 'QUOTE_READ']
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="workspace-center-trigger"]').hover()
  await panel.waitFor()
  await panel.getByText('商品报价').waitFor()
  await page.keyboard.press('Escape')
  await page.goto(`${baseUrl}/workspace/quotes`, { waitUntil: 'networkidle' })
  await page.getByText('行政桌 1200').waitFor()
  await page.getByText('报价合计 ¥412.8').waitFor()
  assert.equal(await page.getByRole('columnheader', { name: '出厂价' }).count(), 0)
  assert.equal(await page.getByTestId('quotation-goods-profit').count(), 0, '协作者不显示毛利')
  assert.equal(await page.getByRole('button', { name: '导出已确认报价' }).count(), 0, '无 EXPORT_QUOTE 时不得显示导出已确认报价按钮')
  project.collaborators[0].permissions = ['READ', 'QUOTE_READ', 'EXPORT_QUOTE']
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('行政桌 1200').waitFor()
  await page.getByRole('button', { name: '导出已确认报价' }).waitFor()

  const previousLeaderPermissions = project.leader.permissions
  project.leader.permissions = ['READ', 'QUOTE_READ', 'MARGIN_READ']
  authUser = { ...directory['LEAD-1'], role: 'USER' }
  quotationRecord.goodsGrossProfit = 112.8
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('quotation-goods-profit').getByText('商品毛利合计 ¥112.80').waitFor()
  assert.equal(await page.getByRole('columnheader', { name: '出厂价' }).count(), 0)
  assert.equal(await page.getByText(/报价系数|毛利率/).count(), 0)
  project.leader.permissions = previousLeaderPermissions
  authUser = collaboratorAccount
  delete quotationRecord.goodsGrossProfit

  // 场景 5：协作者能添加、能撤销本次选择，不能移出已加入的人或授权。
  project.collaborators[0].permissions = ['READ']
  Object.assign(project, { canAddMembers: true, canRemoveMembers: false, canGrantPermissions: false })
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await openSettings()
  assert.ok(await page.getByLabel('编辑项目名称').isDisabled(), '无 EDIT 时项目名称不可编辑')
  assert.ok(await dialog.getByTestId('leader-select').isDisabled(), '协作者不能指定负责人')
  assert.equal(await dialog.locator('table[aria-label="项目成员权限"]').count(), 0, '非主号不得渲染权限授权表格')
  assert.equal(await dialog.getByRole('button', { name: /移出成员/ }).count(), 0)
  await add('协作丙')
  await dialog.getByRole('button', { name: /取消添加 协作丙/ }).click()
  assert.equal(await dialog.getByTestId('collaborator-tag').filter({ hasText: '协作丙' }).count(), 0)
  await add('协作丙')
  const membersBody = await saveMembers()
  assert.ok(!('permissions' in membersBody), '非主号保存成员时 PUT 不得携带 permissions 字段')
  assert.deepEqual(membersBody.expectedMemberIds, ['LEAD-1', 'COLLAB-1'])
  assert.deepEqual([...membersBody.collaboratorUserIds].sort(), ['COLLAB-1', 'USR-3'], '协作者集合应包含新增成员')

  // 场景 6：被协作者邀请的新成员无需再次授权，即可继续邀请本人可见的厂家业务员。
  authUser = { ...directory['USR-3'], role: 'USER' }
  await page.reload({ waitUntil: 'networkidle' })
  await openSettings()
  assert.equal(await dialog.getByRole('button', { name: /移出成员/ }).count(), 0)
  await add('业务员乙')
  await dialog.getByTestId('collaborator-tag').filter({ hasText: '厂家业务员 · 仅查看' }).waitFor()
  const inviteBody = await saveMembers()
  assert.deepEqual(inviteBody.expectedMemberIds, ['LEAD-1', 'COLLAB-1', 'USR-3'])
  assert.deepEqual(inviteBody.collaboratorUserIds, ['COLLAB-1', 'USR-3', 'SALES'])
  assert.ok(!('permissions' in inviteBody))

  // 场景 7：外部成员即使拥有 READ，也没有添加和移出入口。
  authUser = { ...directory.SALES, role: 'USER' }
  project.canAddMembers = false
  const queriesBeforeSales = candidateQueries.length
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('workspace-center-trigger').getByText('业务员乙', { exact: true }).waitFor()
  await settingsEntry.click()
  await dialog.waitFor()
  await dialog.getByTestId('leader-select').waitFor()
  assert.equal(await dialog.getByTestId('leader-select').isDisabled(), true)
  assert.equal(await dialog.getByRole('button', { name: '保存', exact: true }).isDisabled(), true, '无编辑或成员权限时不可保存')
  assert.equal(await dialog.getByRole('button', { name: /移出成员|取消添加/ }).count(), 0)
  assert.equal(await dialog.locator('table[aria-label="项目成员权限"]').count(), 0)
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(candidateQueries.length, queriesBeforeSales)

  // 场景 8：项目负责人可移出成员，不能更换负责人或分配权限。
  authUser = { ...directory['LEAD-1'], role: 'USER' }
  Object.assign(project, { canAddMembers: true, canRemoveMembers: true })
  await page.reload({ waitUntil: 'networkidle' })
  await openSettings()
  assert.ok(await dialog.getByTestId('leader-select').isDisabled())
  assert.equal(await dialog.getByRole('table', { name: '项目成员权限' }).count(), 0)
  await dialog.getByRole('button', { name: /移出成员 协作丙/ }).click()
  const removal = await saveMembers()
  assert.deepEqual(removal.collaboratorUserIds, ['COLLAB-1', 'SALES'])
  assert.deepEqual(removal.expectedMemberIds, ['LEAD-1', 'COLLAB-1', 'USR-3', 'SALES'])
  assert.ok(!('permissions' in removal))

  // 场景 9：主号只给内部成员分配权限，厂家业务员既不能担任负责人也不出现在授权矩阵中。
  authUser = dealer
  project.canGrantPermissions = true
  await page.reload({ waitUntil: 'networkidle' })
  await openSettings()
  assert.equal(await dialog.getByRole('table', { name: '项目成员权限' }).getByText(/业务员乙/).count(), 0)
  assert.equal(await dialog.getByTestId('leader-select').locator('option', { hasText: '业务员乙' }).count(), 0)
  await add('协作丁')
  assert.ok(await page.getByLabel('协作丁的项目查看').isChecked())
  await dialog.getByTestId('leader-select').selectOption('USR-4')
  await add('负责人甲')
  assert.equal(await page.getByLabel('负责人甲的毛利查看').count(), 0, '原负责人降为协作者后不再有毛利查看选项')
  assert.ok(await page.getByLabel('协作丁的项目查看').isDisabled())
  const ownerBody = await saveMembers()
  assert.equal(ownerBody.leaderUserId, 'USR-4')
  assert.deepEqual(ownerBody.permissions['USR-4'], ['READ'])
  assert.deepEqual([...ownerBody.permissions['LEAD-1']].sort(), ['EDIT', 'QUOTE_READ', 'READ'], '降为协作者时只移除原负责人的毛利权限')
  assert.ok(!('SALES' in ownerBody.permissions))
  assert.deepEqual(ownerBody.expectedMemberIds, ['LEAD-1', 'COLLAB-1', 'SALES'])

  // 场景 10：工厂主号仍可进入存量项目，但不能新建项目。
  authUser = { ...dealer, workspaceType: 'FACTORY' }
  await page.reload({ waitUntil: 'networkidle' })
  await settingsEntry.waitFor()
  assert.equal(await page.getByRole('button', { name: /新建项目/ }).count(), 0)

  // 场景 11：同一员工在不同项目可有不同身份。返回上一项目时放弃未保存的邀请并重算操作权限。
  authUser = collaboratorAccount
  Object.assign(project, { canRemoveMembers: false, canGrantPermissions: false })
  projects.push({
    ...project, projectId: 'SECOND', name: '第二个项目', canRemoveMembers: true,
    leader: { ...directory['COLLAB-1'], role: 'LEADER', permissions: ['READ'] },
    collaborators: [{ ...directory['LEAD-1'], role: 'COLLABORATOR', permissions: ['READ'] }],
    floors: [{ floorId: 'SECOND-FLOOR', projectId: 'SECOND', name: '1F', sortOrder: 0, referenceImages: [] }],
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.goto(`${baseUrl}/workspace/project-bench?floorId=SECOND-FLOOR`, { waitUntil: 'networkidle' })
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '第二个项目' }).waitFor()
  await openSettings('SECOND')
  await dialog.getByRole('button', { name: /移出成员 负责人甲/ }).waitFor()
  const beforeSwitch = putBodies.length
  await add('协作丙')
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '权限测试项目' }).waitFor()
  await dialog.waitFor({ state: 'detached' })
  await openSettings()
  assert.equal(await dialog.getByRole('button', { name: /移出成员|取消添加/ }).count(), 0)
  assert.equal(putBodies.length, beforeSwitch)
  // 项目负责人按经销区获得创建入口，可在项目列表页创建新项目。
  authUser = { ...collaboratorAccount, workspaceType: 'DEALER' }
  await page.goto(`${baseUrl}/workspace/project-bench`, { waitUntil: 'networkidle' })
  const restore = page.getByTestId('project-create-restore')
  if (await restore.count()) await restore.click()
  const create = page.getByTestId('project-create-sidebar')
  await create.waitFor()
  const leadField = create.getByTestId('leader-select')
  await create.waitFor()
  assert.ok(await leadField.isDisabled())
  assert.equal(await leadField.inputValue(), 'COLLAB-1')
  await create.getByPlaceholder(/深圳 XX/).fill('负责人新建项目')
  await create.getByTestId('collaborator-option').filter({ hasText: '协作丙' }).click()
  await create.getByRole('button', { name: '创建项目', exact: true }).click()
  await create.waitFor({ state: 'detached' })
  assert.equal(createBodies.length, 1)
  assert.equal(createBodies[0].name, '负责人新建项目')
  assert.equal(createBodies[0].leaderUserId, 'COLLAB-1')
  assert.deepEqual(createBodies[0].collaboratorUserIds, ['USR-3'])
  assert.equal('teamIds' in createBodies[0], false)
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '负责人新建项目' }).waitFor()

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('项目成员权限 UI 回归通过，覆盖权限勾选与回读、报价与导出、协作者连续邀请、负责人移出、厂家只读和工厂主号创建限制。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
