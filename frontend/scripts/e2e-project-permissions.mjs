import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 项目权限 UI 回归：独立端口 + 模拟 API。
// 覆盖：单独的成员管理入口与授权保存；只读协作者不可编辑项目与楼层；
// 报价查看与导出分离、授权负责人的商品毛利合计、方案页无导出/确认入口、工厂主号不能新建项目。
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
  }
  const project = {
    projectId, name: '权限测试项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { ...directory['LEAD-1'], role: 'LEADER', permissions: ['READ', 'EDIT', 'MANAGE_MEMBERS'] },
    collaborators: [{ ...directory['COLLAB-1'], role: 'COLLABORATOR', permissions: [] }],
    floors: [{ floorId, projectId, name: '1F', sortOrder: 0, referenceImages: [] }],
  }
  let assignableRequests = 0
  const memberWrites = []
  let canvasDto = null
  let cartLines = []
  // 报价回读不传原价或计价参数，只有授权负责人能收到商品毛利合计。
  const quotationRecord = {
    quotationId: 'QT-1', projectId, projectName: '权限测试项目', revision: 1, status: 'CONFIRMED',
    pricingMode: null, pricingValue: null, totalAmount: 412.8, missingPriceLines: 0,
    createdBy: 'LEAD-1', createdAt: '2026-11-25T10:00:00',
    lines: [{ productName: '行政桌 1200', variant: '暖白 / 钢脚', qty: 1, factoryPrice: null, unitPrice: 412.8, subtotal: 412.8 }],
  }

  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: authUser } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond([project])
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === `/api/v1/office/projects/${projectId}/members` && request.method() === 'PUT') {
      const payload = request.postDataJSON()
      memberWrites.push(payload)
      project.leader.permissions = payload.permissions[project.leader.userId]
      for (const member of project.collaborators) member.permissions = payload.permissions[member.userId]
      return respond(project)
    }
    if (path === '/api/v1/office/users/assignable') {
      assignableRequests++
      return respond(Object.values(directory))
    }
    if (path.endsWith('/space-structure') && request.method() === 'GET') {
      const targetId = path.split('/')[5]
      return respond({
        projectId: targetId,
        floors: project.floors.map(floor => ({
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

  // 场景 1：有编辑权限的主号打开项目设置，只看到项目与空间结构，不再有成员权限入口与候选成员请求。
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await settingsEntry.click()
  await dialog.waitFor()
  await dialog.getByRole('heading', { name: '编辑项目与楼层', exact: true }).waitFor()
  assert.equal(await dialog.getByText('项目成员与权限', { exact: true }).count(), 0, '弹窗不再显示项目成员与权限区块')
  assert.equal(await dialog.getByTestId('project-member-editor').count(), 0, '弹窗不再包含成员编辑组件')
  assert.equal(await dialog.locator('table[aria-label="项目成员权限"]').count(), 0, '弹窗不再渲染成员权限矩阵')
  assert.equal(await dialog.getByRole('button', { name: '保存', exact: true }).isDisabled(), false, '有编辑权限可保存项目与空间结构')
  assert.equal(assignableRequests, 0, '弹窗不再请求可添加成员')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })

  const membersEntry = tree.getByRole('button', { name: '管理项目成员', exact: true })
  await membersEntry.click()
  const membersDialog = page.getByRole('dialog', { name: '管理项目成员' })
  await membersDialog.getByRole('table', { name: '项目成员权限' }).waitFor()
  await membersDialog.getByLabel('协作甲的项目编辑').check()
  await membersDialog.getByRole('button', { name: '保存修改' }).click()
  await membersDialog.waitFor({ state: 'detached' })
  assert.equal(memberWrites.length, 1)
  assert.deepEqual(memberWrites[0].permissions['COLLAB-1'], ['READ', 'EDIT'])
  assert.deepEqual(memberWrites[0].expectedMemberIds, ['LEAD-1', 'COLLAB-1'])

  // 场景 2（仅 READ 协作者，兼容旧 DTO）：可打开只读弹窗，编辑/报价/导出入口关闭。
  authUser = collaboratorAccount
  project.collaborators[0].permissions = ['READ']
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '权限测试项目' }).waitFor()
  assert.equal(await settingsEntry.count(), 1, '可查看项目的内部协作者应看到项目设置入口')
  assert.equal(await tree.getByRole('button', { name: '＋ 添加新楼层' }).count(), 0, '无 EDIT 时不得显示添加楼层入口')
  await settingsEntry.click()
  await dialog.waitFor()
  await dialog.getByRole('heading', { name: '查看项目与楼层', exact: true }).waitFor()
  assert.equal(await dialog.getByText('项目成员与权限', { exact: true }).count(), 0)
  assert.equal(await dialog.getByLabel('编辑项目名称').isDisabled(), true, '无编辑权限不可改项目名')
  assert.equal(await dialog.getByRole('button', { name: '保存', exact: true }).isDisabled(), true, '无编辑权限不可保存')
  const requestsBeforeInviteDialog = assignableRequests
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  const inviteCandidates = page.waitForResponse(response => response.url().includes('/users/assignable'))
  await membersEntry.click()
  await membersDialog.getByTestId('project-member-editor').waitFor()
  assert.equal(await membersDialog.getByRole('table', { name: '项目成员权限' }).count(), 0, '仅可邀请的协作者无授权矩阵')
  await inviteCandidates
  assert.ok(assignableRequests > requestsBeforeInviteDialog)
  await membersDialog.getByRole('button', { name: '关闭成员管理' }).click()
  await membersDialog.waitFor({ state: 'detached' })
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

  // 场景 3（QUOTE_READ 无 EXPORT_QUOTE）：报价可见，导出及毛利隐藏。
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
  delete quotationRecord.goodsGrossProfit

  // 场景 4：工厂主号仍可进入存量项目，但不能新建项目。
  authUser = { ...dealer, workspaceType: 'FACTORY' }
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await settingsEntry.waitFor()
  assert.equal(await page.getByRole('button', { name: /新建项目/ }).count(), 0)

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('项目权限与弹窗回归通过：独立成员入口与主号授权、只读协作者限制、报价与导出、毛利合计、方案页入口和工厂主号限制。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
