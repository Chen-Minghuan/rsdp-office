import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 系统管理员巡查 UI 回归：独立端口 + 模拟 API。
// 覆盖：默认全部工作区、工作区筛选、所属工作区列、总览只读标识、报价页只读提示与确认入口关闭。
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

  const admin = { userId: 'ADMIN-1', username: 'admin', displayName: '系统管理员', role: 'ADMIN' }
  const project = (suffix, workspaceId, workspaceName, extraFloors = []) => ({
    projectId: `OPRJ-${suffix}`, name: '同名项目', workspaceId, workspaceName, auditView: true, status: 'DESIGNING',
    leader: { userId: `LEAD-${suffix}`, username: `lead${suffix}`, displayName: `负责人${suffix}`, role: 'LEADER', permissions: ['READ'] },
    collaborators: [], referenceImages: [], floors: [
      { floorId: `OFLR-${suffix}`, projectId: `OPRJ-${suffix}`, name: '一层', sortOrder: 0, referenceImages: [] },
      ...extraFloors,
    ],
  })
  const projects = [
    project('A', 'WS-A', '工作区甲', [
      { floorId: 'OFLR-REUPLOAD', projectId: 'OPRJ-A', name: '二层重传', sortOrder: 1, referenceImages: [] },
      { floorId: 'OFLR-RECOGNIZED', projectId: 'OPRJ-A', name: '三层已识别', sortOrder: 2, referenceImages: [] },
    ]),
    project('B', 'WS-B', '工作区乙'),
  ]
  const cartWriteRequests = []

  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: admin } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path.includes('/cart') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      cartWriteRequests.push(`${request.method()} ${path}`)
      return respond({ message: '只读巡查禁止修改购物车' }, 403)
    }
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond(projects)
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/users/assignable') return respond([])
    if (path.endsWith('/quotation/latest') || path.endsWith('/quotation/latest-record')) return respond(null)
    if (path.endsWith('/room-scheme')) return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/room-scheme/slots')) return respond({ activeSlot: 'A', active: [], inactive: [] })
    if (path === '/api/v1/floor-plan/FPA-AUDIT-1' && request.method() === 'GET') return respond({
      analysisId: 'FPA-AUDIT-1',
      projectId: 'OFLR-A',
      sourceName: '1.png',
      status: 'completed',
      analysisRevision: 1,
      rooms: [{
        roomId: 'ZONE-AUDIT-1',
        name: '巡查测试会议室',
        roomType: 'MEETING_ROOM',
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
        bboxMm: [0, 0, 6000, 4000],
      }],
    })
    if (path === '/api/v1/floor-plan/FPA-AUDIT-REC' && request.method() === 'GET') return respond({
      analysisId: 'FPA-AUDIT-REC',
      projectId: 'OFLR-RECOGNIZED',
      sourceName: '1.png',
      status: 'completed',
      analysisRevision: 1,
      rooms: [{
        roomId: 'ZONE-REC-1',
        name: '已识别新图纸房间',
        roomType: 'OPEN_OFFICE',
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
        bboxMm: [0, 0, 6000, 4000],
      }],
    })
    if (path === '/api/v1/office/projects/OFLR-A/canvas') return respond({
      projectId: 'OFLR-A',
      objects: [{
        id: 'ZONE-AUDIT-1',
        kind: 'zone',
        name: '巡查测试会议室',
        zoneType: 'MEETING_ROOM',
        x: 0,
        y: 0,
        w: 6000,
        h: 4000,
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
        reviewUnit: 'mm',
        reviewConfirmation: { status: 'CONFIRMED' },
        evidenceKind: 'MANUAL',
        sourceAnalysisId: 'FPA-AUDIT-1',
      }, {
        id: 'FURN-AUDIT-1',
        zoneId: 'ZONE-AUDIT-1',
        kind: 'furniture',
        x: 900,
        y: 700,
        w: 1500,
        h: 800,
        rotation: 0,
        furnitureTemplateId: 'desk-straight',
        productId: 'PROD-AUDIT-1',
        layoutConfirmed: true,
        label: '巡查办公桌',
      }],
      files: [{ name: '1.png', size: 1024 }],
      mode: 'overview',
      designZoneId: null,
      revision: 1,
      schemeToken: 'TOKEN-AUDIT-1',
      blank: false,
    })
    if (path === '/api/v1/office/projects/OFLR-REUPLOAD/canvas') return respond({
      projectId: 'OFLR-REUPLOAD',
      objects: [{
        id: 'ZONE-AUDIT-1',
        kind: 'zone',
        name: '旧图纸会议室',
        zoneType: 'MEETING_ROOM',
        x: 0,
        y: 0,
        w: 6000,
        h: 4000,
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
        reviewUnit: 'mm',
        reviewConfirmation: { status: 'CONFIRMED' },
        evidenceKind: 'MANUAL',
        sourceAnalysisId: 'FPA-AUDIT-1',
      }],
      files: [{ name: '1.png', size: 2048, drawingId: 'DRAW-NEW-2' }],
      mode: 'overview',
      designZoneId: null,
      revision: 2,
      schemeToken: 'TOKEN-REUPLOAD-1',
      blank: false,
    })
    if (path === '/api/v1/office/projects/OFLR-RECOGNIZED/canvas') return respond({
      projectId: 'OFLR-RECOGNIZED',
      objects: [{
        id: 'ZONE-REC-1',
        kind: 'zone',
        name: '已识别新图纸房间',
        zoneType: 'OPEN_OFFICE',
        x: 0,
        y: 0,
        w: 6000,
        h: 4000,
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
        reviewUnit: 'mm',
        reviewConfirmation: { status: 'CONFIRMED' },
        evidenceKind: 'MANUAL',
        sourceAnalysisId: 'FPA-AUDIT-REC',
      }],
      files: [{ name: '1.png', size: 2048, drawingId: 'DRAW-REC-1', analysisId: 'FPA-AUDIT-REC' }],
      mode: 'overview',
      designZoneId: null,
      revision: 2,
      schemeToken: 'TOKEN-REC-1',
      blank: false,
    })
    if (path === '/api/v1/office/projects/OFLR-A/cart') return respond([
      { lineId: 'CART-AUDIT-1', productId: 'PROD-AUDIT-1', zoneId: 'ZONE-AUDIT-1', qty: 1 },
    ])
    if (path.endsWith('/canvas')) return respond(null)
    if (path.endsWith('/cart')) return respond([])
    return respond([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  await page.goto(`${baseUrl}/workspace/project-bench`, { waitUntil: 'networkidle' })
  const workspaceFilter = page.getByLabel('按工作区筛选')
  await workspaceFilter.waitFor()
  const projectEntries = page.getByRole('button', { name: '进入项目 同名项目' })
  assert.equal(await projectEntries.count(), 2, '默认应显示全部工作区的项目')
  assert.ok(await page.getByRole('columnheader', { name: '所属工作区' }).isVisible(), '巡查列表应显示所属工作区列')
  assert.ok(await page.getByRole('cell', { name: '工作区甲' }).isVisible(), '应显示第一工作区名称')
  assert.ok(await page.getByRole('cell', { name: '工作区乙' }).isVisible(), '应显示第二工作区名称')

  await workspaceFilter.selectOption('WS-A')
  assert.equal(await projectEntries.count(), 1, '按工作区筛选后只显示该工作区项目')

  await projectEntries.first().click()
  await page.locator('[data-testid="project-bench-overview"]').waitFor()
  await page.getByText('只读查看').first().waitFor()
  assert.equal(await page.locator('[data-testid="project-overview-drawing"]').innerText(), '1.png')
  await page.getByText('空间已导入').waitFor()
  assert.equal(await page.getByRole('button', { name: '设置汇报提案日期' }).count(), 0, '只读视图不得显示提案日期设置')

  await page.goto(`${baseUrl}/workspace/quotes`, { waitUntil: 'networkidle' })
  await page.getByText(/管理员巡查视图，不能确认、调整或导出报价/).waitFor()
  assert.equal(await page.getByRole('button', { name: '确认报价' }).count(), 0, '只读视图不得显示确认报价入口')
  const topbarBadge = page.locator('[data-testid="audit-view-badge"]')
  assert.ok((await topbarBadge.innerText()).includes('工作区甲'), '进入报价页时顶栏应显示当前项目所属工作区甲')
  const quoteSelect = page.getByLabel('报价所属项目')
  const optionTexts = await quoteSelect.locator('option').allTextContents()
  assert.deepEqual(optionTexts, ['工作区甲 · 同名项目', '工作区乙 · 同名项目'], '报价下拉框应区分跨工作区同名项目')
  await quoteSelect.selectOption('OPRJ-B')
  await page.waitForFunction(() => document.querySelector('[data-testid="audit-view-badge"]')?.textContent?.includes('工作区乙'))
  assert.ok(!(await topbarBadge.innerText()).includes('工作区甲'), '报价页切换项目后顶栏不得继续显示旧工作区')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-A`, { waitUntil: 'networkidle' })
  assert.equal(await page.locator('[data-testid="drawing-entry"]').count(), 0, '已识别楼层巡查不应被拦截在识别图纸页')
  const reviewBadge = page.locator('[data-testid="space-review-audit-badge"]')
  await reviewBadge.waitFor()
  assert.ok((await reviewBadge.innerText()).includes('工作区甲'), '空间核对页应展示工作区甲只读巡查提示')
  const roomCard = page.locator('.review-rooms').getByRole('button', { name: '选择空间 巡查测试会议室' })
  await roomCard.waitFor()
  assert.equal(await page.locator('.review-room-delete').count(), 0, '只读空间核对页不得显示删除空间按钮')
  assert.equal(await page.locator('[data-testid="confirm-all-review"]').count(), 0, '只读空间核对页不得显示一键复核按钮')
  assert.equal(await page.locator('[data-testid="tool-merge"]').count(), 0, '只读空间核对页不得显示合并空间按钮')
  assert.equal(await page.locator('[data-testid="tool-subtract"]').count(), 0, '只读空间核对页不得显示剔除区域按钮')
  assert.equal(await page.locator('.space-review').getByRole('button', { name: '撤销' }).count(), 0, '只读空间核对页不得显示撤销按钮')
  await roomCard.click()
  await page.keyboard.press('Delete')
  assert.equal(await roomCard.count(), 1, '只读空间核对页按 Delete 不得删除本地空间')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-A&zoneId=ZONE-AUDIT-1&mode=design&view=products`, { waitUntil: 'networkidle' })
  const canvasBadge = page.locator('[data-testid="canvas-audit-badge"]')
  await canvasBadge.waitFor()
  assert.ok((await canvasBadge.innerText()).includes('只读查看'), '产品选型页应展示只读查看提示')
  assert.equal(await page.locator('[data-testid="toolbar-channels"]').count(), 0, '产品选型只读巡查不得显示通道编辑入口')
  assert.equal(await page.locator('[data-testid="toolbar-constraints"]').count(), 0, '产品选型只读巡查不得显示建筑标注入口')
  assert.equal(await page.locator('[data-testid="toolbar-regions"]').count(), 0, '产品选型只读巡查不得显示布置区入口')
  assert.equal(await page.locator('[data-testid="toolbar-facilities"]').count(), 0, '产品选型只读巡查不得显示设施标注入口')
  const productFurn = page.locator('[data-id="FURN-AUDIT-1"]')
  await productFurn.waitFor()
  await productFurn.click()
  assert.equal(await page.getByRole('button', { name: '删除选中模块' }).count(), 0, '产品选型只读画布不得显示删除选中模块按钮')
  await page.keyboard.press('Delete')
  assert.equal(await productFurn.count(), 1, '产品选型只读画布按 Delete 不得删除家具')

  await page.locator('[data-testid="tab-auto-layout"]').click()
  assert.equal(await page.locator('[data-testid="auto-clear-layout"]').count(), 0, '产品选型自动布局页签不得显示清空排版按钮')
  assert.equal(await page.locator('[data-testid="auto-confirm-recommend"]').count(), 0, '产品选型自动布局页签不得显示确认排版按钮')

  await page.locator('[data-testid="tab-product-selection"]').click()
  await page.locator('[data-testid="scheme-step-layout"]').click()
  assert.equal(await page.locator('[data-testid="layout-actions"]').count(), 0, '手动布局只读态不得显示确认/清空排版按钮')
  const moduleBtn = page.locator('[data-product-module-id="desk-straight"]')
  assert.equal(await moduleBtn.getAttribute('draggable'), 'false', '手动布局只读态图例不得允许拖拽')
  assert.ok(await moduleBtn.isDisabled(), '手动布局只读态图例应为禁用状态')
  await page.evaluate(() => {
    const board = document.querySelector('[data-testid="canvas-board"]')
    if (!board) return
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('application/x-rsdp-office-module', 'desk-straight')
    board.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
    board.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  })
  assert.equal(await page.locator('[data-id^="FURN-"]').count(), 1, '只读态模拟拖拽放置不得新增家具')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-A&zoneId=ZONE-AUDIT-1&mode=design`, { waitUntil: 'networkidle' })
  await canvasBadge.waitFor()
  assert.ok((await canvasBadge.innerText()).includes('只读查看'), '单空间排版页应展示只读查看提示')
  assert.equal(await page.locator('[data-testid="toolbar-channels"]').count(), 0, '单空间排版只读巡查不得显示通道编辑入口')
  assert.equal(await page.locator('[data-testid="auto-clear-layout"]').count(), 0, '单空间排版只读巡查不得显示清空排版按钮')
  const layoutFurn = page.locator('[data-id="FURN-AUDIT-1"]')
  await layoutFurn.waitFor()
  await layoutFurn.click()
  assert.equal(await page.getByRole('button', { name: '删除选中模块' }).count(), 0, '单空间排版只读画布不得显示删除选中模块按钮')
  await page.keyboard.press('Delete')
  assert.equal(await layoutFurn.count(), 1, '单空间排版只读画布按 Delete 不得删除家具')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-REUPLOAD`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="drawing-entry"]').waitFor()
  assert.ok((await page.locator('[data-testid="drawing-entry"]').innerText()).includes('请先识别当前图纸'), '同名新图纸未识别时巡查应拦截在识别提示页')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-RECOGNIZED`, { waitUntil: 'networkidle' })
  assert.equal(await page.locator('[data-testid="drawing-entry"]').count(), 0, '带 drawingId 与 analysisId 的已识别新图纸巡查不应被误拦')
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 已识别新图纸房间' }).waitFor()

  assert.deepEqual(cartWriteRequests, [], '只读巡查期间不得发出任何购物车写入/删除请求')
  assert.deepEqual(errors, [])
  console.log('Admin audit E2E passed: workspace filter, workspace column, read-only overview, quotes sync and space-review.')
} finally {
  await browser?.close()
  app.kill()
}
