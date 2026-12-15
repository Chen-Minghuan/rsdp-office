import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 项目权限与空间结构弹窗回归：独立端口 + 模拟 API。
// 覆盖：弹窗不再包含成员权限编辑区、主号可编辑、只读协作者可打开弹窗但不可保存、
// 只读协作者入口关闭（EDIT/MANAGE_MEMBERS/QUOTE_READ/EXPORT_PROJECT/EXPORT_QUOTE）、
// 报价查看与报价导出分离、毛利字段随 pricingMode 为 null 隐藏（后端 MARGIN_READ 软校验契约）、
// 仅 MANAGE_MEMBERS 协作者可打开弹窗但不可编辑内容。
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
  }
  const project = {
    projectId, name: '权限测试项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { ...directory['LEAD-1'], role: 'LEADER', permissions: ['READ', 'EDIT', 'MANAGE_MEMBERS'] },
    collaborators: [{ ...directory['COLLAB-1'], role: 'COLLABORATOR', permissions: [] }],
    floors: [{ floorId, projectId, name: '1F', sortOrder: 0, referenceImages: [] }],
  }
  const putBodies = []
  // 模拟无 MARGIN_READ 时后端置 null 的软校验契约：pricingMode/pricingValue/factoryPrice 均为 null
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
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond([project])
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/users/assignable') return respond(Object.values(directory))
    if (path === `/api/v1/office/projects/${projectId}/members` && request.method() === 'PUT') {
      const body = request.postDataJSON()
      putBodies.push(body)
      // 与后端语义一致：permissions 缺省时保留原有授权
      const apply = (userId, role, previous) => ({ ...directory[userId], role, permissions: body.permissions?.[userId] ?? previous ?? [] })
      project.leader = apply(body.leaderUserId, 'LEADER', project.leader?.userId === body.leaderUserId ? project.leader.permissions : null)
      project.collaborators = (body.collaboratorUserIds || []).map(userId =>
        apply(userId, 'COLLABORATOR', project.collaborators.find(member => member.userId === userId)?.permissions))
      return respond(project)
    }
    if (path === `/api/v1/office/projects/${projectId}/space-structure` && request.method() === 'GET') {
      return respond({
        projectId,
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
  const dialog = page.locator('form', { hasText: '编辑项目与楼层' })
  // 项目设置入口位于空间结构树工具栏，按权限禁用
  const settingsEntry = sidebar.getByRole('button', { name: '编辑项目设置', exact: true })
  const openSettings = async () => {
    await settingsEntry.click()
    await dialog.waitFor()
    await dialog.getByLabel('编辑楼层名称 1').waitFor()
  }

  // 场景 1（主号）：铅笔入口可打开弹窗，弹窗内不再提供成员权限编辑区
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '权限测试项目' }).waitFor()
  await openSettings()
  assert.equal(await settingsEntry.isDisabled(), false, '主号可打开项目编辑入口')
  assert.equal(await dialog.locator('table[aria-label="项目成员权限"]').count(), 0, '弹窗不再包含成员权限编辑区')
  assert.equal(await page.getByLabel('编辑项目名称').isDisabled(), false, '有 EDIT 权限时项目名称可编辑')
  assert.equal(await dialog.getByLabel('上传空间结构文档').isDisabled(), false, '有 EDIT 权限时可上传空间结构文档')
  assert.equal(await dialog.getByRole('button', { name: '保存', exact: true }).isDisabled(), false, '有 EDIT 权限时可保存')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })

  // 场景 2（只读协作者，仅 READ）：铅笔仍可打开弹窗，但只读不可保存；编辑/报价/导出入口保持关闭
  authUser = collaboratorAccount
  project.collaborators[0].permissions = ['READ']
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await sidebar.locator('.sidebar-head strong').filter({ hasText: '权限测试项目' }).waitFor()
  assert.equal(await settingsEntry.isDisabled(), false, '当前登录用户均可点击铅笔入口')
  await openSettings()
  assert.equal(await page.getByLabel('编辑项目名称').isDisabled(), true, '无 EDIT 时项目名称不可编辑')
  assert.equal(await dialog.getByLabel('编辑楼层名称 1').isDisabled(), true, '无 EDIT 时楼层名称不可编辑')
  assert.equal(await dialog.locator('table[aria-label="项目成员权限"]').count(), 0, '弹窗不包含成员权限区')
  assert.equal(await dialog.getByRole('button', { name: '保存', exact: true }).isDisabled(), true, '无 EDIT 时保存按钮禁用')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await tree.getByRole('button', { name: '＋ 添加新楼层' }).count(), 0, '侧栏已隐藏添加楼层入口')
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

  // 场景 4（QUOTE_READ 无 EXPORT_QUOTE）：报价可见、导出隐藏；pricingMode 为 null 时毛利字段不展示
  project.collaborators[0].permissions = ['READ', 'QUOTE_READ']
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="workspace-center-trigger"]').hover()
  await panel.waitFor()
  await panel.getByText('商品报价').waitFor()
  await page.keyboard.press('Escape')
  await page.goto(`${baseUrl}/workspace/quotes`, { waitUntil: 'networkidle' })
  await page.getByText('行政桌 1200').waitFor()
  await page.getByText('报价合计 ¥412.8').waitFor()
  assert.equal(await page.getByRole('columnheader', { name: '出厂价' }).count(), 0, 'pricingMode 为 null（无毛利查看）时不得显示出厂价列')
  assert.equal(await page.getByRole('columnheader', { name: '商品毛利' }).count(), 0, 'pricingMode 为 null（无毛利查看）时不得显示商品毛利列')
  assert.equal(await page.getByRole('button', { name: '导出已确认报价' }).count(), 0, '无 EXPORT_QUOTE 时不得显示导出已确认报价按钮')
  project.collaborators[0].permissions = ['READ', 'QUOTE_READ', 'EXPORT_QUOTE']
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('行政桌 1200').waitFor()
  await page.getByRole('button', { name: '导出已确认报价' }).waitFor()

  // 场景 5（MANAGE_MEMBERS 无 EDIT）：可打开弹窗但无编辑权限，成员管理不再位于弹窗
  project.collaborators[0].permissions = ['READ', 'MANAGE_MEMBERS']
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  const manageEntry = settingsEntry
  await manageEntry.waitFor()
  assert.equal(await manageEntry.isDisabled(), false, '仅 MANAGE_MEMBERS 时可打开项目编辑入口')
  await manageEntry.click()
  await dialog.getByLabel('编辑楼层名称 1').waitFor()
  assert.ok(await page.getByLabel('编辑项目名称').isDisabled(), '无 EDIT 时项目名称不可编辑')
  assert.ok(await dialog.getByRole('button', { name: '保存', exact: true }).isDisabled(), '无 EDIT 时保存按钮禁用')
  assert.equal(await dialog.locator('table[aria-label="项目成员权限"]').count(), 0, '成员权限编辑区不在弹窗中')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('项目权限 UI 通过：弹窗不含成员权限区、只读/MANAGE_MEMBERS 仅查看不可保存、报价查看/导出分离与毛利列隐藏。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
