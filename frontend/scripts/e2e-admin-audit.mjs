import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 系统管理员巡查 UI 回归：独立端口 + 模拟 API。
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
    customerRequirements: '保留三间独立会议室', requirementsRevision: 1,
    leader: { userId: `LEAD-${suffix}`, username: `lead${suffix}`, displayName: `负责人${suffix}`, role: 'LEADER', permissions: ['READ'] },
    collaborators: suffix === 'A' ? [{
      userId: admin.userId, username: admin.username, displayName: admin.displayName, role: 'COLLABORATOR',
      permissions: ['READ', 'EDIT', 'EXPORT_PROJECT', 'QUOTE_READ', 'EXPORT_QUOTE'],
    }] : [], referenceImages: [], floors: [
      { floorId: `OFLR-${suffix}`, projectId: `OPRJ-${suffix}`, name: '一层', sortOrder: 0, referenceImages: [] },
      ...extraFloors,
    ],
  })
  const projects = [
    project('A', 'WS-A', '工作区甲', [
      { floorId: 'OFLR-REUPLOAD', projectId: 'OPRJ-A', name: '二层重传', sortOrder: 1, referenceImages: [] },
      { floorId: 'OFLR-RECOGNIZED', projectId: 'OPRJ-A', name: '三层已识别', sortOrder: 2, referenceImages: [] },
      { floorId: 'OFLR-UNAPPLIED', projectId: 'OPRJ-A', name: '四层待应用', sortOrder: 3, referenceImages: [] },
    ]),
    project('B', 'WS-B', '工作区乙'),
  ]
  const projectWriteRequests = []
  const drawingPreviewUrl = '/uploads/floor-plan/audit-preview.png'
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4+vXrfwAJoQPf1gvoUgAAAABJRU5ErkJggg==', 'base64')
  const polygon = [[0, 0], [6000, 0], [6000, 4000], [0, 4000]]
  const analysis = (analysisId, projectId, roomId, label) => ({
    analysisId, projectId, sourceName: '1.png', status: 'completed', analysisRevision: 1, parseStatus: 'SUCCESS',
    inputMode: 'image', previewUrl: drawingPreviewUrl,
    rooms: [{ roomId, label, roomType: 'MEETING_ROOM', polygon, bboxMm: [0, 0, 6000, 4000] }],
  })
  const analyses = {
    'FPA-AUDIT-1': analysis('FPA-AUDIT-1', 'OFLR-A', 'ZONE-AUDIT-1', '巡查测试会议室'),
    'FPA-AUDIT-OLD': analysis('FPA-AUDIT-OLD', 'OFLR-REUPLOAD', 'ZONE-OLD-1', '旧图纸会议室'),
    'FPA-AUDIT-REC': {
      ...analysis('FPA-AUDIT-REC', 'OFLR-RECOGNIZED', 'ZONE-REC-1', '已识别新图纸房间'),
      previewBounds: { minX: 0, minY: 0, maxX: 6000, maxY: 4000 },
    },
    'FPA-AUDIT-UNAPPLIED': analysis('FPA-AUDIT-UNAPPLIED', 'OFLR-UNAPPLIED', 'ZONE-UNAPPLIED-1', '待应用的识别房间'),
  }

  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: admin } }))
  await context.route(`**${drawingPreviewUrl}`, route => route.fulfill({ contentType: 'image/png', body: image }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (/\/(cart|canvas|requirements|customer-comment|review-confirm(?:-all)?)(\/|$)/.test(path) && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      projectWriteRequests.push(`${request.method()} ${path}`)
      return respond({ message: '只读巡查禁止修改项目' }, 403)
    }
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond(projects)
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/users/assignable') return respond([])
    if (path === '/api/v1/office/projects/OPRJ-A/quotation/latest') return respond({
      quotationId: 'QUOTE-AUDIT-1', projectId: 'OPRJ-A', totalAmount: 300, lines: [],
    })
    if (path.endsWith('/quotation/latest') || path.endsWith('/quotation/latest-record')) return respond(null)
    if (path.endsWith('/room-scheme')) return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/room-scheme/slots')) return respond({ activeSlot: 'A', active: [], inactive: [] })
    const analysisId = path.startsWith('/api/v1/floor-plan/') ? path.split('/').at(-1) : null
    if (analysisId && analyses[analysisId] && request.method() === 'GET') return respond(analyses[analysisId])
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
        reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'SYSTEM_AUTO' },
        customerComment: { version: 1, blocks: [{ type: 'text', text: '客户希望增配电源插座。' }] },
        evidenceKind: 'MANUAL',
        sourceAnalysisId: 'FPA-AUDIT-1',
        layoutPreferences: { channels: [{ id: 'AUDIT-CHANNEL', orientation: 'vertical', offsetMm: 4200, widthMm: 700 }] },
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
        id: 'ZONE-OLD-1',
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
        sourceAnalysisId: 'FPA-AUDIT-OLD',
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
        reviewUnit: 'source',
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
    if (path === '/api/v1/office/projects/OFLR-UNAPPLIED/canvas') return respond({
      projectId: 'OFLR-UNAPPLIED', objects: [], mode: 'overview', designZoneId: null, revision: 1, schemeToken: null, blank: false,
      files: [{ name: '1.png', size: 2048, drawingId: 'DRAW-UNAPPLIED-1', analysisId: 'FPA-AUDIT-UNAPPLIED' }],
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
  await page.getByRole('button', { name: '查看项目需求', exact: true }).click()
  const requirements = page.getByPlaceholder('填写客户需求与注意事项')
  assert.equal(await requirements.inputValue(), '保留三间独立会议室')
  assert.equal(await requirements.isEditable(), false, '巡查只能浏览项目需求')
  assert.equal(await page.getByRole('button', { name: '保存备注' }).count(), 0, '巡查不得显示保存备注入口')
  await page.getByRole('button', { name: '关闭客户需求' }).click()

  await page.goto(`${baseUrl}/workspace/quotes`, { waitUntil: 'networkidle' })
  await page.getByText(/管理员巡查视图，不能确认、调整或导出报价/).waitFor()
  await page.getByText('报价合计 ¥300', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '确认报价' }).count(), 0, '只读视图不得显示确认报价入口')
  assert.equal(await page.getByRole('button', { name: '导出已确认报价' }).count(), 0, '历史成员进入巡查后不得导出报价')
  const topbarBadge = page.locator('[data-testid="audit-view-badge"]')
  assert.ok((await topbarBadge.innerText()).includes('工作区甲'), '进入报价页时顶栏应显示当前项目所属工作区甲')
  const quoteSelect = page.getByLabel('报价所属项目')
  const spaceLink = page.getByRole('link', { name: '空间设计', exact: true })
  const activeFloorHref = await spaceLink.getAttribute('href')
  const optionTexts = await quoteSelect.locator('option').allTextContents()
  assert.deepEqual(optionTexts, ['工作区甲 · 同名项目', '工作区乙 · 同名项目'], '报价下拉框应区分跨工作区同名项目')
  await quoteSelect.selectOption('OPRJ-B')
  await page.waitForFunction(() => document.querySelector('[data-testid="audit-view-badge"]')?.textContent?.includes('工作区乙'))
  assert.ok(!(await topbarBadge.innerText()).includes('工作区甲'), '报价页切换项目后顶栏不得继续显示旧工作区')
  assert.equal(await spaceLink.getAttribute('href'), activeFloorHref, '巡查报价时保留空间设计所属楼层')

  await page.goto(`${baseUrl}/proposal?floorId=OFLR-A`, { waitUntil: 'networkidle' })
  await page.getByTestId('proposal-audit-banner').waitFor()
  assert.equal(await page.getByRole('button', { name: '确认方案', exact: true }).count(), 0, '历史成员进入巡查后不得确认方案')
  assert.equal(await page.getByRole('button', { name: '导出方案清单 CSV' }).count(), 0, '历史成员进入巡查后不得导出方案')
  await page.locator('.comment-panel').click()
  const commentDrawer = page.getByRole('dialog', { name: '客户批注' })
  await commentDrawer.getByText('客户希望增配电源插座。', { exact: true }).waitFor()
  assert.equal(await commentDrawer.getByTestId('proposal-comment-editor').getAttribute('contenteditable'), 'false', '巡查只能查看客户批注')
  assert.equal(await commentDrawer.getByTestId('proposal-comment-save').count(), 0, '历史成员进入巡查后不得保存批注')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-A`, { waitUntil: 'networkidle' })
  assert.equal(await page.locator('[data-testid="drawing-entry"]').count(), 0, '已识别楼层巡查不应被拦截在识别图纸页')
  const reviewBadge = page.locator('[data-testid="space-review-audit-badge"]')
  await reviewBadge.waitFor()
  assert.ok((await reviewBadge.innerText()).includes('工作区甲'), '空间核对页应展示工作区甲只读巡查提示')
  const roomCard = page.locator('.review-rooms').getByRole('button', { name: '选择空间 巡查测试会议室' })
  await roomCard.waitFor()
  await roomCard.getByText('系统已核验', { exact: true }).waitFor()
  assert.equal(await page.locator('.review-room-delete').count(), 0, '只读空间核对页不得显示删除空间按钮')
  assert.equal(await page.getByTestId('confirm-review-ZONE-AUDIT-1').count(), 0, '只读空间不能将系统核验升级为人工确认')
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
  const moduleBtn = page.locator('[data-product-module-id="desk-straight-desk-only"]')
  assert.equal(await moduleBtn.getAttribute('draggable'), 'false', '手动布局只读态图例不得允许拖拽')
  assert.ok(await moduleBtn.isDisabled(), '手动布局只读态图例应为禁用状态')
  const drop = await page.getByTestId('office-design-canvas').evaluate(async board => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    // 模拟权限撤回时仍在途的模块拖拽，确保画布收到带有摆放草稿的真实投放事件。
    const template = { id: 'desk-straight-desk-only', name: '职员直线桌（单桌）', category: '职员桌', kind: 'desk', widthMm: 1200, depthMm: 600, seatlessOf: 'desk-straight' }
    store.furniturePlacement = { zoneId: store.designZoneId, template, widthMm: 1200, depthMm: 600, rotation: 0, spacing: { wallMm: 0, aisleMm: 900, gapMm: 0 } }
    await new Promise(resolve => requestAnimationFrame(resolve))
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('application/x-rsdp-office-module', template.id)
    const { x, y, width, height } = board.getBoundingClientRect()
    const options = { bubbles: true, cancelable: true, clientX: x + width / 2, clientY: y + height / 2, dataTransfer }
    const dragover = new DragEvent('dragover', options)
    const dropEvent = new DragEvent('drop', options)
    board.dispatchEvent(dragover)
    board.dispatchEvent(dropEvent)
    store.cancelFurniturePlacement()
    return [dragover.defaultPrevented, dropEvent.defaultPrevented]
  })
  assert.deepEqual(drop, [false, false], '巡查画布不能接受模块拖入')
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
  await page.locator('[data-channel-id="AUDIT-CHANNEL"]').first().click()
  const channelWidth = page.getByLabel('通道属性宽度（毫米）')
  assert.equal(await channelWidth.inputValue(), '700', '巡查可读取通道宽度')
  assert.ok(await channelWidth.isDisabled(), '巡查不能改写通道宽度')
  assert.equal(await page.locator('[data-testid^="channel-width-handle-"], [data-testid^="channel-travel-handle-"]').count(), 0, '通道巡查不显示拖柄')

  const readFurniture = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const { x, y } = store.objects.find(object => object.id === 'FURN-AUDIT-1')
    return { x, y, revision: store.canvasRevision }
  })
  const originalFurniture = await readFurniture()
  await page.getByRole('button', { name: '3D 白模', exact: true }).click()
  const whiteModel = page.getByTestId('white-model-preview')
  await page.locator('[data-testid="white-model-preview"][data-ready="true"]').waitFor()
  assert.equal(await whiteModel.getAttribute('data-readonly'), 'true', '单空间排版中的 3D 白模也必须只读')
  await whiteModel.getByTestId('white-model-select-FURN-AUDIT-1').click()
  assert.equal(await whiteModel.getByTestId('white-model-keyboard-help').count(), 0, '巡查白模不显示移动提示')
  const { start, target } = await page.evaluate(() => ({ start: window.__whiteModelProject('FURN-AUDIT-1'), target: window.__whiteModelProject('point:2900,1750') }))
  assert.ok(start && target, '白模必须先绘制家具及拖动目标')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 12 })
  await page.mouse.up()
  assert.deepEqual(await readFurniture(), originalFurniture, '3D 鼠标拖动不能改变巡查画布位置或修订')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-REUPLOAD`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="drawing-entry"]').waitFor()
  assert.ok((await page.locator('[data-testid="drawing-entry"]').innerText()).includes('请先识别当前图纸'), '同名新图纸未识别时巡查应拦截在识别提示页')
  await page.goto(`${baseUrl}/workspace/project-bench?floorId=OFLR-REUPLOAD`, { waitUntil: 'networkidle' })
  await page.getByText('图纸识别结果', { exact: true }).waitFor()
  assert.equal(await page.getByRole('img', { name: '图纸预览', exact: true }).count(), 0, '同名重传后不得显示本楼层旧图纸预览')

  await page.goto(`${baseUrl}/canvas?floorId=OFLR-RECOGNIZED`, { waitUntil: 'networkidle' })
  assert.equal(await page.locator('[data-testid="drawing-entry"]').count(), 0, '带 drawingId 与 analysisId 的已识别新图纸巡查不应被误拦')
  const uncalibratedRoom = page.locator('.review-rooms').getByRole('button', { name: '选择空间 已识别新图纸房间' })
  await uncalibratedRoom.getByText('待校准', { exact: true }).waitFor()
  await page.locator('[data-layer="underlay"] image').waitFor()
  assert.equal(await page.getByRole('button', { name: '去校准', exact: true }).count(), 0, '只读待校准空间不得显示校准快捷入口')

  for (const [floorId, roomName] of [['OFLR-RECOGNIZED', '已识别新图纸房间'], ['OFLR-UNAPPLIED', '待应用的识别房间']]) {
    await page.goto(`${baseUrl}/workspace/project-bench?floorId=${floorId}`, { waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: '图纸识别结果', exact: true }).waitFor()
    await page.getByText('房间明细', { exact: true }).click()
    await page.getByRole('listitem').filter({ hasText: roomName }).waitFor()
    const preview = page.getByRole('img', { name: '图纸预览', exact: true })
    assert.equal(new URL(await preview.getAttribute('src'), baseUrl).pathname, drawingPreviewUrl, '巡查可读取本楼层图纸预览')
    assert.ok(await preview.evaluate(async image => { await image.decode(); return image.naturalWidth > 0 }), '巡查预览图实际加载成功')
    assert.equal(await page.getByTestId('mode-tab-manual').count(), 0, '巡查不能进入手绘和描摹')
    assert.equal(await page.getByLabel('上传一张办公图纸', { exact: true }).count(), 0, '巡查不能上传或替换图纸')
    assert.equal(await page.getByTestId('enter-space-design').isEnabled(), floorId === 'OFLR-RECOGNIZED', '巡查仅能进入已应用空间的图纸')
  }
  await page.goto(`${baseUrl}/canvas?floorId=OFLR-UNAPPLIED`, { waitUntil: 'networkidle' })
  await page.getByTestId('drawing-entry').waitFor()
  assert.equal(await page.getByRole('button', { name: '选择空间 待应用的识别房间' }).count(), 0, '巡查不能通过画布直达地址应用空间')

  assert.deepEqual(projectWriteRequests, [], '只读巡查期间不得发出购物车、画布、空间复核或项目需求写请求')
  assert.deepEqual(errors, [])

  const dealerContext = await browser.newContext()
  const dealer = { userId: 'DEALER-1', username: 'dealer', displayName: '经销商主号', role: 'DEALER' }
  await dealerContext.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: dealer } }))
  await dealerContext.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    const data = path === '/api/v1/office/projects'
      ? projects.map(project => ({ ...project, auditView: false, workspaceId: 'WS-A', workspaceName: '工作区甲' }))
      : null
    return route.fulfill({ json: { code: 200, data } })
  })
  const dealerPage = await dealerContext.newPage()
  await dealerPage.goto(`${baseUrl}/workspace/project-bench?view=overview&floorId=OFLR-A`, { waitUntil: 'networkidle' })
  await dealerPage.getByTestId('project-bench-overview').waitFor()
  await dealerPage.getByRole('navigation', { name: '项目总览楼层' }).getByRole('link', { name: '三层已识别' }).click()
  await dealerPage.getByRole('link', { name: '三层已识别', current: 'page' }).waitFor()
  await dealerPage.getByTestId('workspace-center-trigger').hover()
  await dealerPage.getByTestId('workspace-center-panel').getByRole('link', { name: '商品报价', exact: true }).click()
  await dealerPage.waitForURL('**/workspace/quotes')
  const dealerSpaceLink = dealerPage.getByRole('link', { name: '空间设计', exact: true })
  const dealerActiveFloorHref = await dealerSpaceLink.getAttribute('href')
  assert.equal(dealerActiveFloorHref, '/canvas?floorId=OFLR-RECOGNIZED')
  await dealerPage.getByRole('region', { name: '报价条件' }).locator('select').first().selectOption('OPRJ-B')
  assert.equal(await dealerSpaceLink.getAttribute('href'), dealerActiveFloorHref, '更换报价项目不能改变经销商的在编楼层')
  await dealerSpaceLink.click()
  await dealerPage.waitForURL('**/canvas?floorId=OFLR-RECOGNIZED')
  await dealerContext.close()

  console.log('管理员巡查 UI 通过：跨工作区筛选、只读需求和报价、图纸恢复及同名重传隔离、二维通道、模块拖放、3D 白模和经销商楼层上下文。全部 API 模拟。')
} finally {
  await browser?.close()
  app.kill()
}
