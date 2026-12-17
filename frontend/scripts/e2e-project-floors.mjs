import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})
let browser
try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready)
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  // 本地构建默认开启鉴权（frontend/.env VITE_AUTH_ENABLED=1），需 mock 会话接口
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试经销商', role: 'DEALER' } } }))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // 模拟发布后仍打开的旧标签页。日常上传和楼层清理不应等待 v2 连接关闭。
  const oldTab = await context.newPage()
  await oldTab.route(baseUrl + '/legacy-cache-test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await oldTab.goto(baseUrl + '/legacy-cache-test')
  await oldTab.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('rsdp-office-files', 2)
    request.onupgradeneeded = () => request.result.createObjectStore('floorFiles', { keyPath: 'id' })
    request.onsuccess = () => { window.legacyFloorFiles = request.result; resolve() }
    request.onerror = () => reject(request.error)
  }))
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64')
  const projects = []
  const createBodies = []
  let createRequestCount = 0
  let failNextCreate = false
  let createGate = null
  const projectReferencePatches = []
  let projectDetailsGate = null
  let projectDetailsCount = 0
  const deletedFloorIds = []
  let addedFloorSeq = 0
  const saves = []
  const scopedCarts = new Map()
  const pendingCartReads = new Map()
  const summaryRequests = []
  const summaryPlans = []
  const requirementAttachments = []
  let attachmentUploadSequence = 0
  let attachmentUploadAttempts = 0
  let failNextAttachmentUpload = false
  let rejectNextAttachmentUploadForSessionChange = false
  let nextAttachmentReadGate
  let nextAttachmentUploadGate
  function planSummary(fail = false) {
    let release
    const promise = new Promise(resolve => { release = resolve })
    const plan = { promise, release, fail }
    summaryPlans.push(plan)
    return plan
  }
  planSummary()
  let budgetGate = null
  let delayNextProjects = null
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    const cartFloorId = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/cart$/)?.[1]
    if (request.method() === 'GET' && cartFloorId && scopedCarts.has(cartFloorId)) {
      await pendingCartReads.get(cartFloorId)
      return respond(scopedCarts.get(cartFloorId))
    }
    if (request.method() === 'GET' && path.endsWith('/room-scheme')) {
      return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    }
    if (path === '/api/v1/office/projects' && request.method() === 'GET') {
      assert.equal(new URL(request.url()).searchParams.get('includeBudget'), 'false')
      if (delayNextProjects) {
        // 延迟响应按请求发出时的旧快照返回，模拟"列表请求先于删除发出、响应后到"的竞态
        const { snapshot, gate } = delayNextProjects
        delayNextProjects = null
        await gate
        return respond(snapshot)
      }
      return respond(projects)
    }
    if (path === '/api/v1/office/projects/budgets') {
      await budgetGate
      return respond(Object.fromEntries(projects.map(project =>
        [project.projectId, { budgetTotal: 4321, budgetStatus: 'PENDING_PRICING' }])))
    }
    if (path === '/api/v1/floor-plan/analyze') return respond({ analysisId: 'ANALYSIS-2F', taskId: 'TASK-2F' })
    if (path === '/api/v1/floor-plan/ANALYSIS-2F') {
      return respond({ analysisId: 'ANALYSIS-2F', projectId: 'OFLR-2', status: 'awaiting_confirm', rooms: [] })
    }
    if (path === '/api/v1/office/users/assignable') return respond([
      { userId: 'MOCK-USER', username: 'test', displayName: '测试经销商' },
      { userId: 'USER-COLLABORATOR', username: 'collaborator', displayName: '项目协作者' },
    ])
    if (path === '/api/v1/office/projects' && request.method() === 'POST') {
      createRequestCount++
      const body = request.postDataJSON()
      if (failNextCreate) {
        failNextCreate = false
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 500, message: '模拟创建失败', data: null }) })
      }
      if (createGate) await createGate
      createBodies.push(body)
      const isSecondProject = projects.length > 0
      const projectId = isSecondProject ? 'OPRJ-TEST-2' : 'OPRJ-TEST'
      const floorIdPrefix = isSecondProject ? 'OFLR-SECOND-' : 'OFLR-'
      const project = { projectId, name: body.name, customerRequirements: body.customerRequirements, requirementsRevision: 1,
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER' }, collaborators: [],
        floors: body.floors.map((floor, index) => ({ projectId, floorId: `${floorIdPrefix}${index + 1}`, name: floor.name, sortOrder: index + 1 })) }
      projects.push(project)
      return respond(project)
    }
    if (request.method() === 'PATCH' && /^\/api\/v1\/office\/projects\/[^/]+\/references$/.test(path)) {
      projectReferencePatches.push(request.postDataJSON())
      return respond(null)
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST' && request.method() === 'PATCH') {
      projectDetailsCount++
      if (projectDetailsGate) await projectDetailsGate
      projects[0].name = request.postDataJSON().name
      return respond(projects[0])
    }
    if (path.startsWith('/api/v1/office/projects/OPRJ-TEST/floors/') && request.method() === 'PATCH') {
      const floor = projects[0].floors.find(item => item.floorId === path.split('/').at(-1))
      floor.name = request.postDataJSON().name
      return respond(floor)
    }
    if (path.startsWith('/api/v1/office/projects/OPRJ-TEST/floors/') && request.method() === 'DELETE') {
      const floorId = path.split('/').at(-1)
      deletedFloorIds.push(floorId)
      projects[0].floors = projects[0].floors.filter(item => item.floorId !== floorId)
      return respond(null)
    }
    if (path.includes('/requirements')) {
      assert.equal(request.headers()['x-office-expected-user'], 'MOCK-USER', '需求请求应核验当前账号')
    }
    const attachmentListProject = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/requirements\/attachments$/)?.[1]
    if (attachmentListProject && request.method() === 'GET') {
      const project = projects.find(item => item.projectId === attachmentListProject)
      const snapshot = {
        attachments: attachmentListProject === 'OPRJ-TEST' ? [...requirementAttachments] : [],
        customerRequirements: project.customerRequirements,
        requirementsRevision: project.requirementsRevision,
      }
      const gate = nextAttachmentReadGate
      nextAttachmentReadGate = undefined
      if (gate) await gate
      return respond(snapshot)
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/requirements/attachments' && request.method() === 'POST') {
      attachmentUploadAttempts++
      if (rejectNextAttachmentUploadForSessionChange) {
        rejectNextAttachmentUploadForSessionChange = false
        return route.fulfill({ status: 409, json: { code: 409, message: '登录账号已变化，请刷新页面后重试' } })
      }
      if (failNextAttachmentUpload) {
        failNextAttachmentUpload = false
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 500, message: '模拟附件上传失败', data: null }) })
      }
      const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': request.headers()['content-type'] } }).formData()
      const file = form.get('file')
      const gate = nextAttachmentUploadGate
      nextAttachmentUploadGate = undefined
      if (gate) await gate
      const attachment = { attachmentId: `OPRA-${++attachmentUploadSequence}`, fileName: file.name, fileType: file.name.split('.').at(-1), fileSize: file.size, parseStatus: 'READY', parseError: null, uploadedAt: '2026-12-13T09:00:00' }
      requirementAttachments.push(attachment)
      projects[0].requirementsRevision++
      return respond({ attachment, requirementsRevision: projects[0].requirementsRevision })
    }
    const attachmentDelete = path.match(/^\/api\/v1\/office\/projects\/OPRJ-TEST\/requirements\/attachments\/([^/]+)$/)
    if (attachmentDelete && request.method() === 'DELETE') {
      const index = requirementAttachments.findIndex(item => item.attachmentId === attachmentDelete[1])
      assert.ok(index >= 0, '删除附件必须存在')
      const [attachment] = requirementAttachments.splice(index, 1)
      projects[0].requirementsRevision++
      return respond({ attachment, requirementsRevision: projects[0].requirementsRevision })
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/requirements/summary' && request.method() === 'POST') {
      const body = request.postDataJSON()
      summaryRequests.push(body)
      const plan = summaryPlans[summaryRequests.length - 1]
      if (plan) await plan.promise
      if (plan?.fail) {
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 500, message: '模型暂不可用', data: null }) })
      }
      return respond({ keyPoints: [
        '总裁办公室采用现代简约风格，整体偏深色系。',
        '保留独立会客区，配置沙发、茶几与储物柜。',
        '开放办公区计划容纳60人，需保证通道顺畅。',
        '会议室配置长桌、会议椅及饮水设备。',
      ], sourceRevision: body.requirementsRevision, cacheHit: false })
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/requirements') {
      const project = projects[0]
      project.customerRequirements = request.postDataJSON().customerRequirements
      project.requirementsRevision++
      return respond(project)
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/floors') {
      // 首次新增保持 OFLR-3 供既有断言使用；其后的新增生成独立 ID，避免与已删除楼层冲突。
      addedFloorSeq++
      const floor = { projectId: 'OPRJ-TEST', floorId: addedFloorSeq === 1 ? 'OFLR-3' : `OFLR-EXTRA-${addedFloorSeq}`, name: request.postDataJSON().name, sortOrder: projects[0].floors.length + 1 }
      projects[0].floors.push(floor)
      return respond(floor)
    }
    if (path.endsWith('/canvas/cart-transaction')) {
      const body = request.postDataJSON()
      const floorId = decodeURIComponent(path.match(/\/projects\/([^/]+)\/canvas\/cart-transaction/)?.[1] || '')
      return respond({ canvas: { ...body.canvas, projectId: floorId, schemeToken: `TRANSACTION-${body.canvas.revision}` }, cart: body.cart })
    }
    if (path.endsWith('/canvas') && request.method() === 'PUT') { saves.push({ path, body: request.postDataJSON() }); return respond(null) }
    return respond(path.endsWith('/canvas') ? null : [])
  })

  const workbenchPath = '/workspace/project-bench'
  await page.goto(baseUrl + workbenchPath, { waitUntil: 'networkidle' })
  await page.getByTestId('project-empty-state').waitFor()
  const appSidebar = page.getByTestId('app-sidebar')
  assert.equal(await appSidebar.locator('.sidebar-content').evaluate(element => getComputedStyle(element).scrollbarWidth), 'none', '侧栏应隐藏原生纵向滚动条，但保留滚动能力')
  const sidebarResizeHandle = page.getByTestId('sidebar-resize-handle')
  assert.equal(await sidebarResizeHandle.count(), 1, '桌面端应提供侧栏宽度拖拽把手')
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 176, '侧栏默认宽度应为 176px')

  async function dragSidebarTo(offsetX) {
    const box = await sidebarResizeHandle.boundingBox()
    assert.ok(box, '侧栏拖拽把手应可定位')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + offsetX, box.y + box.height / 2)
    await page.mouse.up()
  }

  await dragSidebarTo(80)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 256, '向右拖动应增大侧边栏宽度')
  await dragSidebarTo(1000)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 320, '侧栏宽度最大为 320px')
  await dragSidebarTo(-1000)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 176, '侧栏宽度最左为默认 176px')

  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 176, '刷新后应恢复上次侧栏宽度')
  await page.setViewportSize({ width: 600, height: 1000 })
  assert.equal(await sidebarResizeHandle.isVisible(), false, '窄屏不应显示侧栏宽度拖拽把手')
  await page.setViewportSize({ width: 1600, height: 1000 })
  const createSidebar = page.getByTestId('project-create-sidebar')
  const restoreCreateButton = page.getByTestId('project-create-restore')
  await createSidebar.waitFor({ state: 'attached' })
  assert.equal(await createSidebar.isVisible(), false, '项目列表默认隐藏创建侧栏')
  await restoreCreateButton.waitFor()
  assert.equal(await page.getByTestId('project-empty-state').getByRole('button', { name: '新建项目', exact: true }).count(), 0, '空状态使用页面恢复入口，不重复提供弹窗入口')
  await restoreCreateButton.click()
  await createSidebar.waitFor()
  await restoreCreateButton.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelector('[data-testid="project-create-sidebar"] [data-testid="leader-select"]')?.value === 'MOCK-USER')
  await createSidebar.getByRole('button', { name: '创建项目', exact: true }).click()
  await createSidebar.getByRole('alert').filter({ hasText: '请输入项目名称' }).waitFor()
  assert.equal(createRequestCount, 0, '项目名为空时不得发出创建请求')
  assert.equal(await createSidebar.getByPlaceholder('请输入项目地址').count(), 0, '不提供未持久化的项目地址输入')
  assert.equal(await createSidebar.getByPlaceholder('请输入负责人联系方式').count(), 0, '不提供未持久化的负责人联系方式输入')
  await createSidebar.getByPlaceholder('例如：深圳 XX 集团总部办公').fill('总部办公大楼')
  await createSidebar.getByPlaceholder('记录客户偏好、工位数量、预算或其他需要持续提醒的事项').fill('保留开放办公区，控制预算')
  await createSidebar.getByTestId('collaborator-search').fill('协作')
  const collaboratorOption = createSidebar.getByTestId('collaborator-option').filter({ hasText: '项目协作者' })
  await collaboratorOption.waitFor()
  await collaboratorOption.click()
  await createSidebar.getByTestId('collaborator-tag').filter({ hasText: '项目协作者' }).waitFor()
  await createSidebar.getByPlaceholder('例如：1F, 2F, 7~9F, 11F').fill('2F')
  await createSidebar.getByRole('button', { name: '添加楼层', exact: true }).click()
  assert.deepEqual(await createSidebar.locator('span').filter({ hasText: /^1F$|^2F$/ }).allTextContents(), ['1F', '2F'])

  const createRequestsBeforeToggle = createRequestCount
  const hideCreateButton = createSidebar.getByTestId('project-create-sidebar-hide')
  assert.equal(await hideCreateButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(105, 50, 153)', '隐藏按钮应使用紫色背景')
  await hideCreateButton.click()
  assert.equal(await createSidebar.count(), 1, '隐藏创建侧栏不应卸载表单组件')
  assert.equal(await createSidebar.isVisible(), false, '隐藏后创建侧栏不可见')
  await restoreCreateButton.waitFor()
  const [restoreZIndex, statusZIndex] = await Promise.all([
    restoreCreateButton.evaluate(button => Number(getComputedStyle(button).zIndex)),
    page.locator('section[aria-label="项目阶段筛选"]').evaluate(section => Number(getComputedStyle(section).zIndex)),
  ])
  assert.ok(restoreZIndex > statusZIndex, '新建项目恢复按钮的层级应高于项目阶段看板')
  assert.ok(await restoreCreateButton.evaluate((button) => {
    const rect = button.getBoundingClientRect()
    return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('[data-testid="project-create-restore"]') === button
  }), '恢复按钮应实际位于看板上方并可点击')
  await restoreCreateButton.click()
  await createSidebar.waitFor()
  await restoreCreateButton.waitFor({ state: 'detached' })
  assert.equal(await createSidebar.getByPlaceholder('例如：深圳 XX 集团总部办公').inputValue(), '总部办公大楼')
  assert.equal(await createSidebar.getByPlaceholder('记录客户偏好、工位数量、预算或其他需要持续提醒的事项').inputValue(), '保留开放办公区，控制预算')
  await createSidebar.getByTestId('collaborator-tag').filter({ hasText: '项目协作者' }).waitFor()
  assert.deepEqual(await createSidebar.locator('span').filter({ hasText: /^1F$|^2F$/ }).allTextContents(), ['1F', '2F'])
  assert.equal(createRequestCount, createRequestsBeforeToggle, '隐藏和恢复侧栏不得发起创建请求')

  failNextCreate = true
  await createSidebar.getByRole('button', { name: '创建项目', exact: true }).click()
  await createSidebar.getByRole('alert').filter({ hasText: '模拟创建失败' }).waitFor()
  assert.equal(await createSidebar.getByPlaceholder('例如：深圳 XX 集团总部办公').inputValue(), '总部办公大楼')
  assert.equal(createBodies.length, 0, '创建失败不得新增项目')

  let releaseCreate
  createGate = new Promise(resolve => { releaseCreate = resolve })
  await createSidebar.getByRole('button', { name: '创建项目', exact: true }).click()
  const submittingButton = createSidebar.getByRole('button', { name: '创建中…', exact: true })
  await submittingButton.waitFor()
  assert.equal(await submittingButton.isDisabled(), true, '提交中应禁用创建按钮')
  await createSidebar.locator('form').evaluate(form => form.requestSubmit())
  await page.waitForTimeout(100)
  assert.equal(createRequestCount, 2, '重复提交不得再次请求创建接口')
  releaseCreate()
  createGate = null
  await page.getByRole('heading', { name: '1F · 图纸与绘图', exact: true }).waitFor()
  assert.equal(await createSidebar.count(), 0, '进入图纸页后不再显示创建侧栏')
  assert.equal(Object.hasOwn(createBodies[0], 'referenceImages'), false, '创建项目请求不再携带项目图片')
  assert.equal(Object.hasOwn(createBodies[0], 'projectAddress'), false, '创建请求不携带未定义的项目地址字段')
  assert.equal(Object.hasOwn(createBodies[0], 'leaderContact'), false, '创建请求不携带未定义的负责人联系方式字段')
  assert.equal(Object.hasOwn(createBodies[0], 'address'), false, '不得使用其他地址字段写入请求')
  assert.deepEqual(createBodies[0].collaboratorUserIds, ['USER-COLLABORATOR'])
  assert.equal(new URL(page.url()).pathname, workbenchPath)
  assert.match(page.url(), /floorId=OFLR-1/)

  const requirementsPanel = page.getByTestId('project-requirements-panel')
  await requirementsPanel.waitFor()
  const floorSectionLabel = page.getByText('项目与楼层', { exact: true }).first()
  const panelBox = await requirementsPanel.boundingBox()
  const floorLabelBox = await floorSectionLabel.boundingBox()
  assert.ok(panelBox && floorLabelBox && panelBox.y < floorLabelBox.y, '项目需求面板应位于项目与楼层上方')
  const userSession = page.getByTestId('workspace-topbar').getByTestId('user-session')
  await userSession.waitFor()
  assert.equal(await appSidebar.getByTestId('user-session').count(), 0, '侧栏不再显示用户信息')
  assert.equal(await page.locator('header').getByRole('button', { name: '退出登录', exact: true }).count(), 0, '顶栏不常驻退出登录')
  assert.equal(await appSidebar.getByRole('button', { name: '退出登录', exact: true }).count(), 0, '退出登录收在顶栏账号浮层内')
  await userSession.getByTestId('workspace-center-trigger').hover()
  const userMenu = page.getByTestId('workspace-center-panel')
  await userMenu.waitFor()
  assert.equal(await userMenu.getByRole('button', { name: '退出登录', exact: true }).count(), 1, '退出登录位于账号浮层底部')
  await page.keyboard.press('Escape')
  await userMenu.waitFor({ state: 'hidden' })
  const rawRequirements = requirementsPanel.getByRole('textbox', { name: '项目需求原文', exact: true })
  await rawRequirements.waitFor()
  assert.equal(await rawRequirements.inputValue(), '保留开放办公区，控制预算')
  assert.equal(await rawRequirements.evaluate(element => element.readOnly), true, '原文展示面应使用只读文本框')
  assert.equal(await requirementsPanel.getByTestId('requirements-summary-face').getAttribute('aria-hidden'), 'true', '初始应显示原文而不是演示总结')
  const uploadRequirementsButton = requirementsPanel.getByRole('button', { name: '上传文件', exact: true })
  const summarizeButton = requirementsPanel.getByRole('switch', { name: '总结', exact: true })
  const flipCard = requirementsPanel.getByTestId('requirements-flip-card')
  const summaryThumb = summarizeButton.getByTestId('summary-switch-thumb')
  assert.equal(await summarizeButton.getAttribute('aria-checked'), 'false', '原文时滑动开关应处于关闭状态')
  const rawThumbX = (await summaryThumb.boundingBox())?.x
  const summaryLabel = summarizeButton.locator('.requirements-summary-label')
  assert.ok(rawThumbX !== undefined && (await summaryLabel.boundingBox()).x > rawThumbX, '原文时“总结”文字应在滑块右侧')
  assert.equal(await summaryThumb.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 254, 251)', '滑块应为白色圆钮')
  const rawFace = requirementsPanel.getByTestId('requirements-raw-face')
  const summaryFace = requirementsPanel.getByTestId('requirements-summary-face')
  const summaryTextarea = summaryFace.locator('textarea[aria-label="AI总结关键点"]')
  assert.equal(await summaryTextarea.count(), 1, '总结面应使用独立文本框')
  assert.equal(await summaryTextarea.evaluate(element => element.readOnly), true, 'AI总结文本框应只读')
  for (const [name, locator] of [['上传按钮', uploadRequirementsButton], ['总结开关', summarizeButton], ['原文卡片', rawFace], ['总结卡片', summaryFace]]) {
    assert.notEqual(await locator.evaluate(element => getComputedStyle(element).borderTopLeftRadius), '0px', `${name}应显示圆角`)
  }
  assert.equal(await summaryThumb.evaluate(element => getComputedStyle(element).borderTopLeftRadius), '50%', '滑钮应为圆形')
  assert.notEqual(await summaryFace.evaluate(element => getComputedStyle(element).scrollbarWidth), 'none', '总结面保留一条原生滚动条')
  assert.notEqual(await rawFace.evaluate(element => getComputedStyle(element).scrollbarWidth), 'none', '原文面同样保留原生滚动条')
  assert.equal(await summaryTextarea.evaluate(element => getComputedStyle(element).scrollbarWidth), 'none', '总结文本框不应出现第二条滚动条')
  assert.equal(await summaryTextarea.evaluate(element => getComputedStyle(element).overflowY), 'hidden', '总结文本框自身不滚动')
  assert.equal(await flipCard.getAttribute('data-view'), 'raw')
  const requirementsFileInput = requirementsPanel.getByTestId('requirements-file-input')
  rejectNextAttachmentUploadForSessionChange = true
  const attemptsBeforeRejection = attachmentUploadAttempts
  await requirementsFileInput.setInputFiles([
    { name: '账号变化.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-session') },
    { name: '应停止上传.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-next') },
  ])
  await requirementsPanel.getByRole('alert').filter({ hasText: '登录账号已变化' }).waitFor()
  await requirementsPanel.getByRole('button', { name: '上传文件', exact: true }).waitFor()
  assert.equal(attachmentUploadAttempts, attemptsBeforeRejection + 1, '账号不一致后不得继续发送同一批次的其他文件')
  assert.equal(requirementAttachments.length, 0, '拒绝旧账号请求后不得保存附件')
  failNextAttachmentUpload = true
  await requirementsFileInput.setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-broken') })
  await requirementsPanel.getByRole('alert').filter({ hasText: '模拟附件上传失败' }).waitFor()
  await requirementsFileInput.setInputFiles([
    { name: '河南项目需求.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-requirements') },
    { name: '办公家具清单.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK-word-requirements') },
  ])
  const attachmentList = requirementsPanel.getByTestId('requirement-attachment-list')
  await attachmentList.getByText('河南项目需求.pdf', { exact: true }).waitFor()
  await attachmentList.getByText('办公家具清单.docx', { exact: true }).waitFor()
  assert.equal(requirementAttachments.length, 2, '单个上传失败后其余文件应继续上传')
  const summaryRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/office/projects/OPRJ-TEST/requirements/summary')
  await summarizeButton.click()
  await summaryRequest
  await requirementsPanel.getByText('生成中…', { exact: true }).waitFor()
  assert.equal(await flipCard.getAttribute('data-view'), 'raw', 'AI返回成功前应保持原文面')
  summaryPlans[0].release()
  await page.waitForFunction(() => document.querySelector('[data-testid="requirements-flip-card"]')?.getAttribute('data-view') === 'summary')
  assert.equal(await flipCard.getAttribute('data-view'), 'summary', '第一次点击总结应在AI返回后翻到总结面')
  assert.equal(await rawFace.getAttribute('aria-hidden'), 'true')
  assert.equal(await summaryFace.getAttribute('aria-hidden'), 'false')
  assert.equal(await attachmentList.isVisible(), false, '总结状态不得展示上传文件卡片')
  assert.equal(await requirementsPanel.getByText('演示数据', { exact: true }).count(), 0, '真实接口接入后不应再显示演示标记')
  assert.deepEqual(summaryRequests, [{ requirementsRevision: 3 }], '上传附件后总结请求必须携带最新需求来源版本')
  assert.match(await summaryTextarea.inputValue(), /^1\. 总裁办公室采用现代简约风格，整体偏深色系。[\s\S]*4\. 会议室配置长桌、会议椅及饮水设备。$/, 'AI关键点应在文本框内按编号换行')
  await page.waitForTimeout(1000)
  assert.match(await flipCard.evaluate(element => getComputedStyle(element).transform), /^matrix3d\(/, '原文面与总结面应作为正反两面一起3D翻转')
  assert.equal(await flipCard.evaluate(element => element.querySelectorAll(':scope > .requirements-face').length), 2, '两个文本框必须同属一张翻转卡片')
  assert.equal(await rawFace.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)', '正面应为白色原文')
  assert.equal(await summaryFace.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(243, 237, 248)', '总结背面采用统一浅紫')
  assert.ok(await summaryTextarea.evaluate(element => element.scrollHeight <= element.clientHeight + 1), '总结文本框应随内容撑高，滚动只发生在卡片层')
  assert.equal(await summarizeButton.getAttribute('aria-checked'), 'true', '总结面应打开滑动开关')
  const summaryThumbX = (await summaryThumb.boundingBox())?.x
  assert.ok(rawThumbX !== undefined && summaryThumbX !== undefined && summaryThumbX > rawThumbX, '总结时滑块应实际向右滑动')
  assert.ok((await summaryLabel.boundingBox()).x < summaryThumbX, '总结时“总结”文字应换到滑块左侧')
  assert.equal(await summaryThumb.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 254, 251)', '总结状态滑块仍为白色')
  await summarizeButton.click()
  assert.equal(await flipCard.getAttribute('data-view'), 'raw', '再次点击总结应翻回原文')
  assert.equal(await summarizeButton.getAttribute('aria-checked'), 'false')
  await page.waitForFunction(expectedX => {
    const thumb = document.querySelector('[data-testid="summary-switch-thumb"]')
    const card = document.querySelector('[data-testid="requirements-flip-card"]')
    return !!thumb && !!card
      && Math.abs(thumb.getBoundingClientRect().x - expectedX) < 1
      && getComputedStyle(card).transform === 'none'
  }, rawThumbX, { timeout: 5000 })
  assert.equal((await summaryThumb.boundingBox())?.x, rawThumbX, '返回原文时滑块应回到左侧')
  assert.equal(await flipCard.evaluate(element => getComputedStyle(element).transform), 'none', '返回原文时整卡应翻回正面')
  assert.equal(await rawFace.getAttribute('aria-hidden'), 'false')
  assert.equal(await summaryFace.getAttribute('aria-hidden'), 'true')
  assert.equal(await attachmentList.isVisible(), true, '返回原文后应恢复文件卡片')
  await summarizeButton.click()
  assert.equal(summaryRequests.length, 1, '同一版本再次查看总结不应重复调用生成接口')
  await summarizeButton.click()
  await attachmentList.getByRole('button', { name: '删除附件 办公家具清单.docx', exact: true }).click()
  await attachmentList.getByText('办公家具清单.docx', { exact: true }).waitFor({ state: 'detached' })
  assert.equal(requirementAttachments.length, 1)
  assert.equal(await flipCard.getAttribute('data-view'), 'raw', '删除附件后必须返回原文并使旧总结失效')
  const deletedAttachmentSummary = planSummary(false)
  await summarizeButton.click()
  deletedAttachmentSummary.release()
  await page.waitForFunction(() => document.querySelector('[data-testid="requirements-flip-card"]')?.getAttribute('data-view') === 'summary')
  assert.equal(summaryRequests.length, 2, '删除附件后应按新版本重新总结')
  assert.equal(summaryRequests[1].requirementsRevision, 4)
  await summarizeButton.click()
  await page.reload({ waitUntil: 'networkidle' })
  await rawRequirements.waitFor()
  assert.equal(await requirementsPanel.getByTestId('requirements-summary-face').getAttribute('aria-hidden'), 'true', '刷新后仍应默认显示原文')

  const navigation = page.getByRole('navigation', { name: '工作区导航' })
  async function openImportRecords() {
    await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push('/products/import-records'))
    await page.waitForURL(url => url.pathname === '/products/import-records')
  }
  const mainNav = page.getByRole('navigation', { name: '主导航' })
  const productLibrary = mainNav.getByRole('link', { name: '产品库', exact: true })
  await productLibrary.click()
  await page.waitForURL(url => url.pathname === '/products')
  await page.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^1F/ }).click()
  await page.getByRole('heading', { name: '1F · 图纸与绘图', exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, workbenchPath)
  assert.equal(new URL(page.url()).searchParams.get('floorId'), 'OFLR-1')

  await productLibrary.click()
  await page.waitForURL(url => url.pathname === '/products')
  await page.getByRole('button', { name: '2F', exact: true }).click()
  await page.getByRole('heading', { name: '2F · 图纸与绘图', exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, workbenchPath)
  assert.equal(new URL(page.url()).searchParams.get('floorId'), 'OFLR-2')

  await openImportRecords()
  await page.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^2F/ }).click()
  await page.getByRole('heading', { name: '2F · 图纸与绘图', exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, workbenchPath)
  assert.equal(new URL(page.url()).searchParams.get('floorId'), 'OFLR-2')
  await page.getByRole('button', { name: '1F', exact: true }).click()
  await page.getByRole('heading', { name: '1F · 图纸与绘图', exact: true }).waitFor()

  await page.goto(`${baseUrl}/products?floorId=OFLR-1&mode=design&zoneId=OLD-ZONE&analysisId=OLD-ANALYSIS`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '2F', exact: true }).click()
  await page.getByRole('heading', { name: '2F · 图纸与绘图', exact: true }).waitFor()
  assert.deepEqual([...new URL(page.url()).searchParams.entries()], [['floorId', 'OFLR-2']])
  await page.getByRole('button', { name: '1F', exact: true }).click()
  await page.getByRole('heading', { name: '1F · 图纸与绘图', exact: true }).waitFor()

  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: png })
  await page.getByText('first.png', { exact: true }).last().waitFor()
  await page.getByRole('button', { name: '折叠1F空间', exact: true }).click()
  assert.equal(await page.getByTestId('design-space-switcher').isVisible(), false)
  await page.goto(`${baseUrl}/canvas?floorId=OFLR-1`, { waitUntil: 'networkidle' })
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === 'OFLR-1')
  await page.getByRole('button', { name: '2F', exact: true }).click()
  await page.waitForURL(url => url.pathname === workbenchPath && url.searchParams.get('floorId') === 'OFLR-2')
  assert.equal(new URL(page.url()).search, '?floorId=OFLR-2', '侧栏楼层切换应清除原页面查询参数')
  await page.getByRole('heading', { name: '2F · 图纸与绘图', exact: true }).waitFor()
  assert.equal(await page.getByTestId('design-space-switcher').isVisible(), true)
  assert.equal(await page.getByText('first.png', { exact: true }).count(), 0)
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: png })
  await page.getByText('second.png', { exact: true }).last().waitFor()
  const recognitionRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/analyze')
  await page.getByRole('button', { name: '识别图纸', exact: true }).click()
  const request = await recognitionRequest
  const form = await new Response(request.postDataBuffer(), {
    headers: { 'Content-Type': request.headers()['content-type'] },
  }).formData()
  assert.equal(form.get('projectId'), 'OFLR-2')
  await page.getByText('识别空间', { exact: true }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('second.png', { exact: true }).last().waitFor()
  await page.getByRole('button', { name: '1F', exact: true }).click()
  await page.getByText('first.png', { exact: true }).last().waitFor()
  assert.equal(await page.getByTestId('design-space-switcher').isVisible(), false)
  await page.getByRole('button', { name: '展开1F空间', exact: true }).click()
  assert.equal(await page.getByTestId('design-space-switcher').isVisible(), true)
  const records = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const req = indexedDB.open('rsdp-office-files'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error) })
    const tx = db.transaction('floorFiles', 'readonly')
    return await new Promise((resolve, reject) => { const req = tx.objectStore('floorFiles').getAll(); req.onsuccess = () => resolve(req.result.map(item => [item.floorId, item.name])); req.onerror = () => reject(req.error) })
  })
  assert.deepEqual(records.map(item => item[1]).sort(), ['first.png', 'second.png'])
  assert.ok(records.some(item => item[0] === 'OFLR-1') && records.some(item => item[0] === 'OFLR-2'))

  await page.getByRole('button', { name: /总部办公大楼/ }).click()
  assert.equal(await page.getByRole('button', { name: '2F', exact: true }).isVisible(), false)
  await page.getByRole('button', { name: /总部办公大楼/ }).click()
  await page.getByRole('button', { name: '需求', exact: true }).click()
  await page.locator('form textarea').fill('新增 20 个工位，保留会议室')
  await page.getByRole('button', { name: '保存备注', exact: true }).click()
  await page.getByText('已保存。既有推荐和方案请结合新需求重新复核。', { exact: true }).waitFor()
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await rawRequirements.waitFor()
  assert.equal(await rawRequirements.inputValue(), '新增 20 个工位，保留会议室')
  await rawRequirements.dblclick()
  await page.getByRole('textbox', { name: '双击填写客户需求', exact: true }).fill('双击补充需求\n第二行备注')
  await page.getByRole('textbox', { name: '双击填写客户需求', exact: true }).press('Control+Enter')
  await rawRequirements.waitFor()
  assert.equal(await rawRequirements.inputValue(), '双击补充需求\n第二行备注')
  assert.equal(await page.getByRole('textbox', { name: '双击填写客户需求', exact: true }).count(), 0)

  const oldFailure = planSummary(true)
  await summarizeButton.click()
  await page.waitForFunction(() => document.querySelector('[data-testid="project-requirements-panel"]')?.querySelector('button[aria-busy="true"]'))
  await rawRequirements.dblclick()
  await page.getByRole('textbox', { name: '双击填写客户需求', exact: true }).fill('旧请求完成后再次编辑')
  await page.getByRole('textbox', { name: '双击填写客户需求', exact: true }).press('Control+Enter')
  await rawRequirements.waitFor()
  assert.equal(await rawRequirements.inputValue(), '旧请求完成后再次编辑')
  const newSummary = planSummary(false)
  await summarizeButton.click()
  await requirementsPanel.getByText('生成中…', { exact: true }).waitFor()
  oldFailure.release()
  await page.waitForTimeout(100)
  assert.equal(await requirementsPanel.getByRole('alert').filter({ hasText: '模型暂不可用' }).count(), 0, '旧请求失败不能污染新原文')
  await requirementsPanel.getByText('生成中…', { exact: true }).waitFor()
  assert.equal(await flipCard.getAttribute('data-view'), 'raw', '旧请求失败不能清除新请求加载状态')
  newSummary.release()
  await page.waitForFunction(() => document.querySelector('[data-testid="requirements-flip-card"]')?.getAttribute('data-view') === 'summary')

  await page.getByTitle('编辑项目名称和楼层名称', { exact: true }).click()
  const settingsDialog = page.locator('form', { hasText: '编辑项目与楼层' })
  await settingsDialog.waitFor()
  assert.equal(await settingsDialog.getByTestId('reference-images-editor').count(), 0, '项目设置不再提供项目图片上传')
  const referencePatchesBeforeSave = projectReferencePatches.length
  await page.getByRole('textbox', { name: '编辑项目名称' }).fill('总部办公项目（已编辑）')
  await page.getByRole('textbox', { name: '编辑楼层名称 1' }).fill('首层')
  const detailsBeforeSave = projectDetailsCount
  let releaseProjectDetails
  projectDetailsGate = new Promise(resolve => { releaseProjectDetails = resolve })
  await page.getByRole('button', { name: '保存修改', exact: true }).click()
  const savingButton = settingsDialog.getByRole('button', { name: '保存中…', exact: true })
  await savingButton.waitFor()
  assert.ok(await savingButton.isDisabled(), '保存响应等待期间按钮不可再次提交')
  await settingsDialog.dispatchEvent('submit', { cancelable: true, bubbles: true })
  releaseProjectDetails()
  projectDetailsGate = null
  await page.getByRole('heading', { name: '编辑项目与楼层', exact: true }).waitFor({ state: 'hidden' })
  assert.equal(projectDetailsCount, detailsBeforeSave + 1, '保存等待期间重复派发提交仍只发送一次项目改名请求')
  assert.equal(projectReferencePatches.length, referencePatchesBeforeSave, '项目设置保存不得调用已移除的项目图片接口')
  await page.getByRole('heading', { name: '首层 · 图纸与绘图', exact: true }).waitFor()
  assert.equal(await page.getByRole('region', { name: '项目设计流程' }).getByText('first.png', { exact: true }).count(), 0)
  assert.match(page.url(), /floorId=OFLR-1/)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFLR-1')).files[0].name), 'first.png')

  await page.getByRole('button', { name: /首层 当前/ }).dblclick()
  await page.getByRole('textbox', { name: '双击编辑楼层名称', exact: true }).fill('一层')
  await page.getByRole('textbox', { name: '双击编辑楼层名称', exact: true }).press('Enter')
  await page.getByRole('button', { name: /一层 当前/ }).waitFor()
  await page.getByRole('button', { name: /总部办公项目（已编辑）/ }).dblclick()
  await page.getByRole('textbox', { name: '双击编辑项目名称', exact: true }).fill('总部项目双击')
  await page.getByRole('textbox', { name: '双击编辑项目名称', exact: true }).press('Enter')
  await page.getByRole('button', { name: /总部项目双击/ }).waitFor()
  const projectTree = page.getByRole('region', { name: '项目与楼层', exact: true })
  const workspaceNavigation = page.getByRole('navigation', { name: '工作区导航', exact: true })
  async function assertSidebarActions(visible, label) {
    for (const name of ['＋ 新建项目', '项目列表', '需求', '＋ 添加新楼层']) {
      assert.equal(await projectTree.getByRole('button', { name, exact: true }).count(), visible ? 1 : 0, `${label}：${name}按钮应${visible ? '显示' : '隐藏'}`)
    }
    assert.equal(await projectTree.getByTitle('编辑项目名称和楼层名称', { exact: true }).count(), visible ? 1 : 0, `${label}：项目编辑按钮应${visible ? '显示' : '隐藏'}`)
    assert.equal(await workspaceNavigation.getByRole('link', { name: '导入记录', exact: true }).count(), 0, `${label}：工作区导航不得提供导入记录入口`)
  }
  await assertSidebarActions(true, '图纸上传页')
  const treeColumnCounts = await projectTree.locator(':scope > div.grid, article > div.grid').evaluateAll(elements =>
    elements.map(element => getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length))
  assert.equal(treeColumnCounts.length, 2, '应同时渲染项目卡片与楼层列表')
  assert.ok(treeColumnCounts.every(count => count === 1), '项目卡片和楼层列表应保持单列')
  const originalTreeLayout = await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    const project = workspace.currentProject
    const floor = workspace.currentFloor
    const original = { projectName: project.projectName, floorName: floor.floorName, error: workspace.error }
    project.projectName = '超长项目名称'.repeat(12)
    floor.floorName = '超长楼层名称'.repeat(12)
    workspace.error = '保存失败：' + '网络错误详细信息'.repeat(12)
    return original
  })
  const longProjectNameA = '超长项目名称'.repeat(12)
  const longFloorNameA = '超长楼层名称'.repeat(12)
  await projectTree.getByText(longProjectNameA, { exact: true }).waitFor()
  const longProjectLabel = projectTree.getByText(longProjectNameA, { exact: true })
  assert.equal(await longProjectLabel.evaluate(element => getComputedStyle(element).textOverflow), 'ellipsis')
  assert.ok(await longProjectLabel.evaluate(element => element.scrollWidth > element.clientWidth), '长项目名称应在自身宽度内省略')
  const longFloorLabel = projectTree.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: longFloorNameA }).locator('span').first()
  assert.ok(await longFloorLabel.evaluate(element => element.scrollWidth > element.clientWidth), '长楼层名称应在自身宽度内省略')
  const treeError = projectTree.getByRole('alert')
  await treeError.waitFor()
  assert.equal(await treeError.evaluate(element => getComputedStyle(element).overflowWrap), 'break-word', '长错误信息应允许换行')
  assert.ok(await projectTree.evaluate(element => element.scrollWidth <= element.clientWidth + 1), '长名称和错误信息不得撑宽项目树')
  await page.evaluate(original => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    workspace.currentProject.projectName = original.projectName
    workspace.currentFloor.floorName = original.floorName
    workspace.error = original.error
  }, originalTreeLayout)
  await projectTree.getByRole('button', { name: /总部项目双击/ }).waitFor()
  await projectTree.getByRole('button', { name: /一层 当前/ }).waitFor()
  const secondFloor = page.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^2F/ })
  await secondFloor.click()
  await page.getByRole('button', { name: /2F 当前/ }).waitFor()
  await secondFloor.dblclick()
  await page.getByRole('textbox', { name: '双击编辑楼层名称', exact: true }).fill('不会保存')
  await page.getByRole('textbox', { name: '双击编辑楼层名称', exact: true }).press('Escape')
  assert.equal(await page.getByRole('button', { name: /2F 当前/ }).count(), 1)
  await page.waitForURL(/floorId=OFLR-2/)
  await page.getByRole('button', { name: '一层', exact: true }).click()
  await page.waitForURL(/floorId=OFLR-1/)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFLR-1')).files[0].name), 'first.png')

  await page.getByRole('button', { name: '＋ 添加新楼层', exact: true }).click()
  await page.getByRole('textbox', { name: '新楼层名称' }).fill('3F')
  await page.getByRole('button', { name: '添加', exact: true }).click()
  await page.getByRole('heading', { name: '3F · 图纸与绘图', exact: true }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '3F · 图纸与绘图', exact: true }).waitFor()

  await page.getByRole('button', { name: '＋ 新建项目', exact: true }).click()
  await page.getByPlaceholder('例如：深圳 XX 集团总部办公').fill('滨江智能办公')
  await page.getByRole('button', { name: '创建项目', exact: true }).click()
  await page.waitForURL(/floorId=OFLR-SECOND-1/)
  await page.goto(`${baseUrl}/canvas?floorId=OFLR-SECOND-1`, { waitUntil: 'networkidle' })
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === 'OFLR-SECOND-1')
  await assertSidebarActions(true, '空间画布页')
  assert.equal(await projectTree.getByRole('button', { name: /总部项目双击/ }).count(), 0, '侧栏只显示当前项目')
  assert.equal(await projectTree.getByRole('button', { name: /滨江智能办公/ }).count(), 1)

  const projectBenchLink = page.getByRole('link', { name: '项目工作台', exact: true })
  const navigationYBefore = (await projectBenchLink.boundingBox())?.y
  const projectListToggle = page.getByRole('button', { name: '项目列表', exact: true })
  await projectListToggle.click()
  const projectList = page.getByTestId('project-list-popover')
  await projectList.waitFor()
  const projectListColumnCounts = await projectList.getByRole('button').evaluateAll(elements =>
    elements.map(element => getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length))
  assert.equal(projectListColumnCounts.length, 2)
  assert.ok(projectListColumnCounts.every(count => count === 1), '项目列表应保持单列')
  await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    const template = workspace.projects[0]
    workspace.projects.push(...Array.from({ length: 16 }, (_, index) => ({
      ...template,
      projectId: `OPRJ-SCROLL-${index}`,
      projectName: `滚动测试项目 ${index + 1}`,
      floors: template.floors.map((floor, floorIndex) => ({ ...floor, projectId: `OPRJ-SCROLL-${index}`, floorId: `OFLR-SCROLL-${index}-${floorIndex}` })),
    })))
  })
  const scrollableProjectList = await projectList.evaluate(element => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
  }))
  assert.equal(scrollableProjectList.maxHeight, '320px', '项目列表最大高度应为 320px')
  assert.ok(scrollableProjectList.scrollHeight > scrollableProjectList.clientHeight, '长项目列表应产生内部滚动区域')
  assert.equal(scrollableProjectList.overflowY, 'auto', '项目列表应启用纵向滚动')
  await projectList.hover()
  await page.mouse.wheel(0, 600)
  await page.waitForFunction(() => (document.querySelector('[data-testid="project-list-popover"]')?.scrollTop || 0) > 0)
  await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    workspace.projects.splice(2)
    document.querySelector('[data-testid="project-list-popover"]').scrollTop = 0
  })
  assert.equal(await projectList.getByRole('button').count(), 2, '滚动回归后应还原项目列表')
  assert.equal(await projectListToggle.getAttribute('aria-expanded'), 'true')
  assert.ok((await projectListToggle.getAttribute('class') || '').split(/\s+/).includes('bg-cream'), '项目列表打开时按钮应显示选中状态')
  const navigationYAfter = (await projectBenchLink.boundingBox())?.y
  assert.equal(navigationYAfter, navigationYBefore, '项目列表应覆盖侧栏内容，不能推挤导航')
  await page.waitForTimeout(5100)
  await projectList.waitFor()
  assert.equal(await projectListToggle.getAttribute('aria-expanded'), 'true')
  assert.ok((await projectListToggle.getAttribute('class') || '').split(/\s+/).includes('bg-cream'), '项目列表应保持打开，直到用户主动关闭、路由变化或选择项目')
  await page.evaluate(() => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    return router.push({ query: { ...router.currentRoute.value.query, projectListRouteChange: '1' } })
  })
  await projectList.waitFor({ state: 'hidden' })
  assert.equal(await projectListToggle.getAttribute('aria-expanded'), 'false', '路由变化应关闭项目列表')
  await projectListToggle.click()
  await projectList.waitFor()
  await projectTree.getByText('项目与楼层', { exact: true }).click()
  await projectList.waitFor({ state: 'hidden' })
  assert.equal(await projectListToggle.getAttribute('aria-expanded'), 'false', '点击项目列表外部应关闭列表')
  await projectListToggle.click()
  await projectList.waitFor()
  await projectList.getByRole('button', { name: '切换到项目 总部项目双击', exact: true }).click()
  await projectList.waitFor({ state: 'hidden' })
  await page.waitForURL(url => url.pathname === workbenchPath && url.searchParams.get('floorId') === 'OFLR-1')
  assert.equal(new URL(page.url()).search, '?floorId=OFLR-1', '项目切换应清除原页面查询参数')
  await projectTree.getByRole('button', { name: /总部项目双击/ }).waitFor()
  assert.equal(await projectTree.getByRole('button', { name: /滨江智能办公/ }).count(), 0, '切换后只保留新当前项目的树')

  // 附件请求结束前切换项目，回来后应同时恢复原项目的附件和需求来源版本。
  let completeProjectSwitchUpload
  nextAttachmentUploadGate = new Promise(resolve => { completeProjectSwitchUpload = resolve })
  const attachmentUpload = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/requirements/attachments'))
  await requirementsFileInput.setInputFiles({ name: '切项目期间上传.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-project-switch') })
  await attachmentUpload
  try {
    await projectListToggle.click()
    await projectList.getByRole('button', { name: '切换到项目 滨江智能办公', exact: true }).click()
    await page.waitForURL(url => url.searchParams.get('floorId') === 'OFLR-SECOND-1')
  } finally {
    completeProjectSwitchUpload()
  }
  await page.waitForLoadState('networkidle')
  await projectListToggle.click()
  await projectList.getByRole('button', { name: '切换到项目 总部项目双击', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === 'OFLR-1')
  await attachmentList.getByText('切项目期间上传.pdf', { exact: true }).waitFor()
  const projectSwitchSummary = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/requirements/summary'))
  await summarizeButton.click()
  assert.equal((await projectSwitchSummary).postDataJSON().requirementsRevision, projects[0].requirementsRevision, '返回原项目后应按最新需求版本总结')
  await summaryFace.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="requirements-flip-card"]')?.getAttribute('data-view') === 'summary')
  await summarizeButton.click()

  let releaseBudget
  budgetGate = new Promise(resolve => { releaseBudget = resolve })
  try {
    await page.getByRole('link', { name: '返回项目列表', exact: true }).click()
    await page.getByTestId('project-create-sidebar').waitFor({ state: 'attached' })
    assert.equal(await page.getByTestId('project-create-sidebar').isVisible(), false, '返回项目列表时创建侧栏仍默认隐藏')
    await page.getByTestId('project-create-restore').waitFor()
    const workbenchList = page.getByRole('region', { name: '项目列表', exact: true })
    const openProject = workbenchList.getByRole('button', { name: '进入项目 总部项目双击', exact: true }).first()
    await openProject.waitFor()
    assert.equal(await openProject.isEnabled(), true, '预算仍在加载时可进入项目')
    await workbenchList.getByText('加载中…', { exact: true }).first().waitFor()
    releaseBudget()
    await workbenchList.getByText('待补价', { exact: true }).first().waitFor()
    await workbenchList.getByText(/4,321/).first().waitFor()
    await openProject.click()
  } finally {
    releaseBudget()
    budgetGate = null
  }
  await page.waitForURL(url => url.pathname === workbenchPath && url.searchParams.get('floorId') === 'OFLR-1' && url.searchParams.get('view') === 'overview')
  assert.equal(await page.getByTestId('project-create-sidebar').count(), 0, '项目总览不显示创建侧栏')
  await page.getByTestId('project-overview-drawing').filter({ hasText: 'first.png' }).waitFor()
  assert.equal(await page.getByRole('button', { name: '放大first.png', exact: true }).count(), 0,
    '尚无识别预览的图纸只显示占位图')
  await page.evaluate(async () => {
    const app = document.querySelector('#__nuxt').__vue_app__
    const floorId = new URL(location.href).searchParams.get('floorId') || app.config.globalProperties.$pinia._s.get('workspace').currentFloorId
    await app.config.globalProperties.$router.push({ path: '/workspace/project-bench', query: { view: 'drawing', floorId } })
  })
  await projectTree.getByRole('button', { name: '＋ 新建项目', exact: true }).click()
  await page.getByRole('heading', { name: '创建办公项目', exact: true }).waitFor()
  await page.getByRole('button', { name: '关闭创建项目', exact: true }).click()
  // 项目切换用例已回到 1F；导航回归的空间数据必须写入后续点击的 3F。
  await page.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^3F/ }).click()
  await page.getByRole('heading', { name: '3F · 图纸与绘图', exact: true }).waitFor()
  await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.$patch({ objects: [{
      id: 'NAVIGATION-ZONE', kind: 'zone', name: '导航会议室', zoneType: 'MEETING_ROOM',
      x: 0, y: 0, w: 4000, h: 3000, polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
    }] })
  })
  await productLibrary.click()
  await page.waitForURL(url => url.pathname === '/products')
  await page.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^3F/ }).click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === 'OFLR-3')
  await page.getByRole('button', { name: '一层', exact: true }).click()
  await page.getByRole('heading', { name: '一层 · 图纸与绘图', exact: true }).waitFor()
  assert.deepEqual([...new URL(page.url()).searchParams.entries()], [['floorId', 'OFLR-1']])
  await page.getByText('first.png', { exact: true }).last().waitFor()
  await page.goto(`${baseUrl}/?floorId=OFLR-1`, { waitUntil: 'networkidle' })
  await page.waitForURL(url => url.pathname === workbenchPath && url.searchParams.get('floorId') === 'OFLR-1')
  await page.getByRole('heading', { name: '一层 · 图纸与绘图', exact: true }).waitFor()
  await page.goto(`${baseUrl}${workbenchPath}/?floorId=OFLR-1`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '一层 · 图纸与绘图', exact: true }).waitFor()

  const first = { floorId: 'OFLR-1', project: '总部项目双击', floor: '一层', zoneId: 'PROJECT-A-ROOM', name: '总部独立会议室', qty: 2 }
  const floorTreeTarget = { floorId: 'OFLR-2', project: '总部项目双击', floor: '2F', zoneId: 'PROJECT-A-ROOM-2', name: '总部二层独立会议室', qty: 1 }
  const second = { floorId: 'OFLR-SECOND-1', project: '滨江智能办公', floor: '1F', zoneId: 'PROJECT-B-ROOM', name: '滨江独立会议室', qty: 7 }
  for (const { floorId, zoneId, name, qty } of [first, floorTreeTarget, second]) {
    scopedCarts.set(floorId, [{ lineId: `cart-${floorId}`, projectId: floorId, zoneId, zoneName: name, productId: 'SAMPLE-OF-03', qty }])
  }
  await page.evaluate(fixtures => {
    for (const { floorId, zoneId, name, qty } of fixtures) {
      const key = `rsdp-office-v01:MOCK-USER:${floorId}`
      const zone = {
        id: zoneId, kind: 'zone', name, zoneType: 'MEETING_ROOM', x: 0, y: 0, w: 4000, h: 3000,
        polygon: floorId === 'OFLR-1'
          ? [[0, 0], [4000, 0], [4000, 2000], [3000, 2000], [3000, 3000], [0, 3000]]
          : [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
        reviewUnit: 'mm', evidenceKind: 'MANUAL',
        geometrySource: 'manual_geometry', reviewConfirmation: { status: 'CONFIRMED' },
      }
      const furniture = Array.from({ length: qty }, (_, index) => ({
        id: `${floorId}-FURNITURE-${index + 1}`, kind: 'furniture', zoneId, furnitureTemplateId: 'meeting-table',
        productId: 'SAMPLE-OF-03', label: '回归测试会议桌', x: 300 + index * 1300, y: 500, w: 1200, h: 600, rotation: 0,
        layoutConfirmed: true, productSelection: { product: { id: 'SAMPLE-OF-03' }, cartLineId: `cart-${floorId}`, sourceCanvasRevision: 1 },
      }))
      localStorage.setItem(key, JSON.stringify({
        ...JSON.parse(localStorage.getItem(key) || '{}'), files: [], floorPlan: null, spaceTemplate: null,
        canvasMode: 'overview', designZoneId: null, objects: [zone, ...furniture],
        initialized: true, workspaceId: 'old-saved-workspace',
        cart: [{ id: `cart-${floorId}`, projectId: floorId, zoneId, zoneName: name, productId: 'SAMPLE-OF-03', qty }],
      }))
    }
  }, [first, floorTreeTarget, second])

  const benchLink = mainNav.getByRole('link', { name: '项目工作台', exact: true })
  const overviewStep = mainNav.getByRole('link', { name: '空间编辑', exact: true })
  const budgetStep = mainNav.getByRole('link', { name: '全案清单', exact: true })
  const budget = page.locator('.proposal-page')
  async function expandProposalNavigation() {
    await page.waitForTimeout(150)
    const expand = page.getByTestId('sidebar-expand-handle')
    if (await expand.count()) {
      await expand.click()
      await projectTree.waitFor()
    }
  }
  async function verifyProjectSteps(active, other) {
    for (const step of [overviewStep, budgetStep]) {
      assert.equal(new URL(await step.getAttribute('href'), baseUrl).searchParams.get('floorId'), active.floorId)
    }
    await overviewStep.click()
    await page.locator('.review-rooms').getByRole('button', { name: `选择空间 ${active.name}`, exact: true }).click()
    assert.equal(await page.getByText(other.name, { exact: true }).count(), 0)
    await page.getByTestId('enter-room').click()
    await page.waitForURL(url => url.searchParams.get('mode') === 'design' && url.searchParams.get('zoneId') === active.zoneId && url.searchParams.get('floorId') === active.floorId)
    await page.getByTestId('office-design-canvas').waitFor()
    assert.equal(new URL(page.url()).searchParams.get('view'), 'products')
    await page.getByTestId('tab-product-selection').waitFor()
    assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true')
    assert.equal(await page.getByTestId('scheme-step-select').getAttribute('aria-pressed'), 'true', '已确认排版的楼层应恢复选品步骤')
    await page.getByRole('button', { name: '款式推荐', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: '款式推荐', exact: true }).getAttribute('aria-pressed'), 'true')
    await budgetStep.click()
    await page.getByTestId('workspace-topbar-context').filter({ hasText: `${active.project} / ${active.floor}` }).waitFor()
    await budget.getByRole('button', { name: new RegExp(active.name) }).first().waitFor()
    await budget.locator('.aside-summary').filter({ hasText: '商品总数' }).getByText(`${active.qty} 件`, { exact: true }).waitFor()
    assert.equal(await budget.getByText(other.name, { exact: true }).count(), 0)
  }
  let completeEarlierAttachmentRead
  nextAttachmentReadGate = new Promise(resolve => { completeEarlierAttachmentRead = resolve })
  const earlierAttachmentRead = page.waitForRequest(request => request.method() === 'GET' && request.url().endsWith('/requirements/attachments'))
  await page.goto(`${baseUrl}${workbenchPath}?view=overview&floorId=${first.floorId}`, { waitUntil: 'domcontentloaded' })
  const sidebarRequirements = appSidebar.getByTestId('project-requirements-panel')
  const sharedAttachmentName = '总览共享附件.pdf'
  try {
    await earlierAttachmentRead
    await sidebarRequirements.getByTestId('requirements-file-input').setInputFiles({
      name: sharedAttachmentName, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-shared'),
    })
    await sidebarRequirements.getByText(sharedAttachmentName, { exact: true }).waitFor()
  } finally {
    completeEarlierAttachmentRead()
  }
  await page.waitForLoadState('networkidle')
  assert.equal(await sidebarRequirements.getByText(sharedAttachmentName, { exact: true }).count(), 1, '旧列表响应不能覆盖已上传附件')
  await sidebarRequirements.getByRole('button', { name: `删除附件 ${sharedAttachmentName}`, exact: true }).click()
  await sidebarRequirements.getByText(sharedAttachmentName, { exact: true }).waitFor({ state: 'detached' })
  const roomTable = page.getByRole('table', { name: '当前楼层房间进度' })
  const roomRow = roomTable.getByRole('row').filter({ hasText: first.name })
  await roomRow.getByRole('cell', { name: '11.0 m²', exact: true }).waitFor()
  await roomRow.getByRole('cell', { name: '2 / 2 件', exact: true }).waitFor()
  const floatingEdit = page.getByTestId('overview-open-canvas-edit')
  assert.equal(await floatingEdit.evaluate(element => getComputedStyle(element).position), 'fixed', '空间编辑入口固定在视口右下角')
  const floatingEditBox = await floatingEdit.boundingBox()
  assert.ok(floatingEditBox.x + floatingEditBox.width <= 1600 && floatingEditBox.y + floatingEditBox.height <= 1000, '悬浮入口不超出当前视口')

  const roomCheckbox = page.getByTestId(`overview-select-zone-${first.zoneId}`)
  await roomRow.getByTestId('overview-zone-category').click()
  assert.equal(await roomCheckbox.isChecked(), true, '点击空间行非交互区域切换复选状态')
  assert.equal(await roomRow.getAttribute('data-selected'), 'true')
  await page.getByTestId('overview-selected-zone-count').getByText('已选 1 个空间', { exact: true }).waitFor()
  await page.getByTestId('overview-cancel-zone-selection').click()
  assert.equal(await roomCheckbox.isChecked(), false, '取消按钮清空全部选中')
  await roomCheckbox.check()
  assert.equal(await roomRow.getAttribute('data-selected'), 'true', '复选框保持原有选择行为')
  await roomCheckbox.uncheck()
  await page.getByTestId('overview-select-all-zones').check()
  assert.equal(await roomCheckbox.isChecked(), true, '全选当前列表空间')
  const deleted = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/canvas/cart-transaction') && response.ok())
  await page.getByTestId('overview-delete-selected-zones').click()
  await deleted
  await roomRow.waitFor({ state: 'detached' })
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  await roomRow.waitFor()
  assert.equal(await roomCheckbox.isChecked(), false, '撤销恢复空间且已删除项不残留勾选')

  await assertSidebarActions(false, '项目总览页')
  await projectTree.getByTitle('单击折叠', { exact: true }).filter({ hasText: '总部项目双击' }).dblclick()
  assert.equal(await projectTree.getByRole('textbox', { name: '双击编辑项目名称', exact: true }).count(), 0, '总览双击项目不得进入改名')
  await projectTree.getByTitle('单击切换楼层', { exact: true }).filter({ hasText: '一层' }).dblclick()
  assert.equal(await projectTree.getByRole('textbox', { name: '双击编辑楼层名称', exact: true }).count(), 0, '总览双击楼层不得进入改名')
  for (const [label, overviewPath] of [
    ['末尾斜杠的项目总览页', `${workbenchPath}/?view=overview&floorId=${first.floorId}`],
    ['省略楼层参数的项目总览页', `${workbenchPath}?view=overview`],
  ]) {
    await page.goto(`${baseUrl}${overviewPath}`, { waitUntil: 'networkidle' })
    // 先确认当前楼层总览实际渲染，再核对侧栏与页面使用同一判定。
    await roomRow.getByRole('cell', { name: '11.0 m²', exact: true }).waitFor()
    await roomRow.getByRole('cell', { name: '2 / 2 件', exact: true }).waitFor()
    await assertSidebarActions(false, label)
  }
  await page.getByRole('navigation', { name: '项目总览楼层' }).getByRole('link', { name: '2F', exact: true }).click()
  await roomTable.getByRole('link', { name: floorTreeTarget.name, exact: true }).waitFor()
  await assertSidebarActions(false, '切换楼层后的项目总览页')
  assert.equal(await roomRow.count(), 0, '总览切层后不能显示上一层房间')
  await roomTable.getByRole('link', { name: floorTreeTarget.name, exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('zoneId') === floorTreeTarget.zoneId && url.searchParams.get('view') === 'products')
  await benchLink.click()
  await roomTable.getByRole('link', { name: floorTreeTarget.name, exact: true }).waitFor()
  await page.getByRole('navigation', { name: '项目总览楼层' }).getByRole('link', { name: '一层', exact: true }).click()
  await roomRow.waitFor()
  await verifyProjectSteps(first, second)
  await expandProposalNavigation()

  // 全案清单左侧空间入口必须进入新版产品选型，不能落到普通设计画布。
  const proposalSpaceButton = projectTree.getByRole('button', { name: `选择排版空间 ${first.name}`, exact: true })
  await proposalSpaceButton.waitFor()
  await proposalSpaceButton.click()
  await page.waitForURL(url => url.pathname === '/canvas'
    && url.searchParams.get('floorId') === first.floorId
    && url.searchParams.get('zoneId') === first.zoneId
    && url.searchParams.get('mode') === 'design'
    && url.searchParams.get('view') === 'products')
  await page.getByTestId('product-scheme').waitFor()
  await page.getByTestId('office-design-canvas').waitFor()
  await page.waitForFunction(zoneId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').designZoneId === zoneId, first.zoneId)
  await page.getByTestId('tab-product-selection').waitFor()
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true', '左侧空间入口应恢复产品选型的选品步骤')
  assert.equal(await page.getByTestId('complete-current-space').count(), 0, '左侧空间入口不能进入普通设计画布')

  // 普通设计直达地址仍可打开，退出房间后通过统一空间编辑入口进入选品。
  await page.goto(`${baseUrl}/canvas?floorId=${first.floorId}&mode=design&zoneId=${first.zoneId}`, { waitUntil: 'networkidle' })
  await page.getByTestId('office-design-canvas').waitFor()
  assert.equal(await page.getByTestId('product-scheme').count(), 0, '直达普通设计视图时不应渲染产品选型')
  await page.getByTestId('exit-room').click()
  await page.locator('.review-rooms').getByRole('button', { name: `选择空间 ${first.name}`, exact: true }).click()
  await page.getByTestId('enter-room').click()
  await page.waitForURL(url => url.pathname === '/canvas'
    && url.searchParams.get('floorId') === first.floorId
    && url.searchParams.get('zoneId') === first.zoneId
    && url.searchParams.get('mode') === 'design'
    && url.searchParams.get('view') === 'products')
  await page.getByTestId('product-scheme').waitFor()
  await budgetStep.click()
  await page.getByTestId('workspace-topbar-context').filter({ hasText: `${first.project} / ${first.floor}` }).waitFor()
  await expandProposalNavigation()

  // 楼层树在清单内切换时，页面只显示目标楼层的选品核对结果。
  scopedCarts.set(floorTreeTarget.floorId, [{ lineId: `cart-${floorTreeTarget.floorId}`, projectId: floorTreeTarget.floorId, zoneId: floorTreeTarget.zoneId, zoneName: floorTreeTarget.name, productId: 'SAMPLE-OF-03', qty: floorTreeTarget.qty + 1 }])
  await projectTree.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^2F/ }).click()
  await page.waitForURL(url => url.pathname === '/proposal' && url.searchParams.get('floorId') === floorTreeTarget.floorId)
  const selectionIssues = page.getByTestId('proposal-selection-issues')
  await selectionIssues.locator('summary').click()
  await selectionIssues.getByText(floorTreeTarget.name, { exact: true }).waitFor()
  await selectionIssues.getByText('家具 1 件 · 清单 2 件', { exact: true }).waitFor()
  assert.equal(await selectionIssues.getByText(first.name, { exact: true }).count(), 0, '不能显示来源楼层的核对结果')
  const confirmProposalButton = page.getByRole('button', { name: '确认方案', exact: true })
  assert.equal(await confirmProposalButton.isEnabled(), true, '存在待核对选品时确认方案按钮保持可点击')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await confirmProposalButton.click()
  const precheckModal = page.getByTestId('proposal-precheck-modal')
  await precheckModal.waitFor()
  await precheckModal.getByText('选品数量不一致', { exact: true }).waitFor()
  const floorSelectionIssue = precheckModal.getByRole('button').filter({ hasText: '选品数量不一致' }).filter({ hasText: floorTreeTarget.name })
  await floorSelectionIssue.waitFor()
  await precheckModal.getByText('家具 1 件 · 清单 2 件', { exact: true }).waitFor()
  assert.equal(await precheckModal.getByText(first.name, { exact: true }).count(), 0, '弹窗不能显示来源楼层的核对结果')
  await floorSelectionIssue.click()
  await page.waitForURL(url => url.pathname === '/canvas'
    && url.searchParams.get('floorId') === floorTreeTarget.floorId
    && url.searchParams.get('zoneId') === floorTreeTarget.zoneId
    && url.searchParams.get('mode') === 'design'
    && url.searchParams.get('view') === 'products')
  assert.equal(await page.getByRole('dialog').count(), 0, '跳转后弹窗应关闭')
  scopedCarts.set(floorTreeTarget.floorId, [{ lineId: `cart-${floorTreeTarget.floorId}`, projectId: floorTreeTarget.floorId, zoneId: floorTreeTarget.zoneId, zoneName: floorTreeTarget.name, productId: 'SAMPLE-OF-03', qty: floorTreeTarget.qty }])

  // 已配齐来源楼层时，直达另一楼层仍应只展示目标的核对结果。
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path: '/canvas', query: { floorId } }), first.floorId)
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === first.floorId)
  await page.waitForFunction(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').workspaceId === floorId, first.floorId)
  scopedCarts.set(second.floorId, [{ lineId: `cart-${second.floorId}`, projectId: second.floorId, zoneId: second.zoneId, zoneName: second.name, productId: 'SAMPLE-OF-03', qty: second.qty + 1 }])
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path: '/proposal', query: { floorId } }), second.floorId)
  await page.waitForURL(url => url.pathname === '/proposal' && url.searchParams.get('floorId') === second.floorId)
  await selectionIssues.locator('summary').click()
  await selectionIssues.getByText(second.name, { exact: true }).waitFor()
  await selectionIssues.getByText('家具 7 件 · 清单 8 件', { exact: true }).waitFor()
  assert.equal(await selectionIssues.getByText(first.name, { exact: true }).count(), 0, '不能显示旧楼层的核对结果')
  assert.equal(await page.getByRole('dialog').count(), 0)

  // 目标楼层补齐同一购物车行后，应当允许进入 proposal，不能被旧楼层状态误拦截。
  scopedCarts.set(second.floorId, [{ lineId: `cart-${second.floorId}`, projectId: second.floorId, zoneId: second.zoneId, zoneName: second.name, productId: 'SAMPLE-OF-03', qty: second.qty }])
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path: '/canvas', query: { floorId } }), first.floorId)
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === first.floorId)
  await page.waitForFunction(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').workspaceId === floorId, first.floorId)
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path: '/proposal', query: { floorId } }), second.floorId)
  await page.waitForURL(url => url.pathname === '/proposal' && url.searchParams.get('floorId') === second.floorId)
  await budget.getByRole('button', { name: new RegExp(second.name) }).first().waitFor()
  assert.equal(await selectionIssues.count(), 0, '目标楼层数量一致时应移除核对提示')
  await page.locator('button:enabled').filter({ hasText: /^确认方案$/ }).waitFor()

  // 后续跨项目加载遮罩场景从第一项目开始，确保点击项目列表确实触发目标楼层读取。
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path: '/canvas', query: { floorId } }), first.floorId)
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === first.floorId)
  await page.waitForFunction(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').workspaceId === floorId, first.floorId)

  let releaseCartRead
  pendingCartReads.set(second.floorId, new Promise(resolve => { releaseCartRead = resolve }))
  const secondCartRequest = page.waitForRequest(request => new URL(request.url()).pathname === `/api/v1/office/projects/${second.floorId}/cart`)
  await projectListToggle.click()
  await projectList.getByRole('button', { name: `切换到项目 ${second.project}`, exact: true }).click()
  try {
    await secondCartRequest
    await page.getByText('正在加载当前楼层…', { exact: true }).waitFor()
    assert.equal(await budget.count(), 0)
    assert.equal(await page.getByTestId('workspace-topbar-context').count(), 0)
    assert.equal(await projectTree.getByText(first.name, { exact: true }).count(), 0)
  } finally {
    pendingCartReads.delete(second.floorId)
    releaseCartRead()
  }
  await page.waitForURL(url => url.pathname === workbenchPath && url.searchParams.get('floorId') === second.floorId)
  await page.getByRole('heading', { name: '1F · 图纸与绘图', exact: true }).waitFor()
  await verifyProjectSteps(second, first)
  // 跨项目直达保留目标楼层的空间参数，同楼层切换入口不会沿用演示参数。
  await page.evaluate(({ floorId, zoneId }) => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path: '/canvas', query: { floorId, mode: 'design', zoneId } }), first)
  await page.waitForURL(url => url.searchParams.get('floorId') === first.floorId && url.searchParams.get('zoneId') === first.zoneId)
  await page.getByTestId('office-design-canvas').waitFor()
  await page.goto(`${baseUrl}/proposal?floorId=${first.floorId}&preview=1`, { waitUntil: 'networkidle' })
  await expandProposalNavigation()
  await page.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^3F/ }).click()
  await page.waitForURL(url => url.pathname === '/proposal' && url.search === '?floorId=OFLR-3')
  await page.getByTestId('workspace-topbar-context').filter({ hasText: `${first.project} / 3F` }).waitFor()
  assert.equal(await budget.getByText('方案演示', { exact: true }).count(), 0)

  // 删除前保留含全部楼层的旧快照，供后面"迟到的列表响应"竞态回归使用。
  const staleProjectsSnapshot = JSON.parse(JSON.stringify(projects))
  const deletedCacheKeys = ['MOCK-USER:OFLR-3:legacy-scoped.png', 'OFLR-3:legacy.png']
  const retainedCacheKey = 'OTHER-USER:OFLR-3:other.png'
  await oldTab.evaluate(keys => new Promise((resolve, reject) => {
    const tx = window.legacyFloorFiles.transaction('floorFiles', 'readwrite')
    for (const id of keys) tx.objectStore('floorFiles').put({ id, blob: new Blob(['old drawing']) })
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  }), [...deletedCacheKeys, retainedCacheKey])

  // 删除楼层：确认弹窗提示不可恢复，删除激活楼层后切换到同项目剩余楼层，最后一层禁止删除。
  await page.getByTitle('编辑项目名称和楼层名称', { exact: true }).click()
  const deleteButtons = page.getByRole('button', { name: /^删除楼层 / })
  assert.equal(await deleteButtons.count(), 3, '三个楼层均应显示删除按钮')
  await page.getByRole('button', { name: '删除楼层 3F', exact: true }).click()
  const confirmFloorDelete = page.getByRole('dialog', { name: '删除楼层', exact: true })
  await confirmFloorDelete.getByText('确定删除楼层「3F」吗？', { exact: false }).waitFor()
  await confirmFloorDelete.getByText('此操作不可恢复', { exact: false }).waitFor()
  await confirmFloorDelete.getByRole('button', { name: '确认删除', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === 'OFLR-1')
  assert.equal(await projectTree.getByRole('button', { name: /^3F/ }).count(), 0, '楼层树不应再显示已删除的 3F')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-workspace-v1:MOCK-USER')).floorId), 'OFLR-1', '选中记录应切换到剩余楼层')
  assert.equal(await page.evaluate(() => localStorage.getItem('rsdp-office-v01:MOCK-USER:OFLR-3')), null, '已删除楼层的本地草稿应清理')
  await oldTab.waitForFunction(keys => new Promise((resolve, reject) => {
    const request = window.legacyFloorFiles.transaction('floorFiles').objectStore('floorFiles').getAllKeys()
    request.onsuccess = () => resolve(keys.every(key => !request.result.includes(key)))
    request.onerror = () => reject(request.error)
  }), deletedCacheKeys, { timeout: 5000 })
  assert.ok(await oldTab.evaluate(key => new Promise((resolve, reject) => {
    const request = window.legacyFloorFiles.transaction('floorFiles').objectStore('floorFiles').getKey(key)
    request.onsuccess = () => resolve(request.result === key)
    request.onerror = () => reject(request.error)
  }), retainedCacheKey), '楼层清理仅删除当前账号和可归属的无账号旧缓存')
  await oldTab.close()
  assert.equal(await deleteButtons.count(), 2)
  // 竞态回归：删除 2F 前触发列表重取并挂起在删除前的旧快照上；响应晚于删除到达时不得恢复已删除楼层。
  let releaseStaleList
  delayNextProjects = { snapshot: staleProjectsSnapshot, gate: new Promise(resolve => { releaseStaleList = resolve }) }
  const staleListRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/office/projects' && request.method() === 'GET')
  const staleListResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/office/projects' && response.request().method() === 'GET')
  await page.evaluate(() => { void document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').refreshProjects() })
  await staleListRequest
  await page.getByRole('button', { name: '删除楼层 2F', exact: true }).click()
  const confirmSecondDelete = page.getByRole('dialog', { name: '删除楼层', exact: true })
  await confirmSecondDelete.getByRole('button', { name: '确认删除', exact: true }).click()
  await confirmSecondDelete.waitFor({ state: 'hidden' })
  releaseStaleList()
  await staleListResponse
  await page.waitForTimeout(100)
  assert.deepEqual(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').projects[0].floors.map(floor => floor.floorId)), ['OFLR-1'], '迟到的旧列表响应不得恢复已删除的楼层')
  assert.equal(await projectTree.getByRole('button', { name: /^3F/ }).count(), 0, '楼层树不应恢复已删除的 3F')
  assert.equal(await projectTree.getByRole('button', { name: /^2F/ }).count(), 0, '楼层树不应恢复已删除的 2F')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-workspace-v1:MOCK-USER')).floorId), 'OFLR-1', '迟到响应不得改变选中记录')
  await page.getByRole('button', { name: '删除楼层 一层', exact: true }).waitFor()
  const lastDeleteButton = page.getByRole('button', { name: '删除楼层 一层', exact: true })
  assert.equal(await lastDeleteButton.isDisabled(), true, '最后一层应禁止删除')
  assert.equal(await lastDeleteButton.getAttribute('title'), '项目至少需要保留一个楼层')
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('heading', { name: '编辑项目与楼层', exact: true }).waitFor({ state: 'hidden' })

  // 竞态回归：删除正在切换中的目标楼层。删除须等待在途切换落定再发出，
  // 随后明确接管到剩余楼层，不得让选中状态停在已删除楼层。
  await page.getByRole('button', { name: '＋ 添加新楼层', exact: true }).click()
  await page.getByRole('textbox', { name: '新楼层名称' }).fill('竞态层')
  await page.getByRole('button', { name: '添加', exact: true }).click()
  await page.getByRole('heading', { name: '竞态层 · 图纸与绘图', exact: true }).waitFor()
  deletedFloorIds.length = 0
  let releaseRaceRead
  pendingCartReads.set('OFLR-1', new Promise(resolve => { releaseRaceRead = resolve }))
  const raceCartRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/office/projects/OFLR-1/cart')
  await projectTree.getByTitle('单击切换楼层，双击修改楼层名称').filter({ hasText: /^一层/ }).click()
  await raceCartRequest
  await page.getByTitle('编辑项目名称和楼层名称', { exact: true }).click()
  await page.getByRole('button', { name: '删除楼层 一层', exact: true }).click()
  const confirmRaceDelete = page.getByRole('dialog', { name: '删除楼层', exact: true })
  await confirmRaceDelete.getByRole('button', { name: '确认删除', exact: true }).click()
  await page.waitForTimeout(300)
  assert.deepEqual(deletedFloorIds, [], '指向目标楼层的在途切换落定前不应发出删除请求')
  pendingCartReads.delete('OFLR-1')
  releaseRaceRead()
  await page.waitForURL(url => url.searchParams.get('floorId') === 'OFLR-EXTRA-2')
  await page.getByRole('heading', { name: '竞态层 · 图纸与绘图', exact: true }).waitFor()
  assert.deepEqual(deletedFloorIds, ['OFLR-1'])
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentFloorId), 'OFLR-EXTRA-2', '删除后应接管到剩余楼层')
  await page.waitForFunction(() => { const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office'); return office.workspaceId === 'OFLR-EXTRA-2' && office.initialized })
  assert.equal(await projectTree.getByRole('button', { name: /^一层/ }).count(), 0, '楼层树不应再显示已删除的一层')

  // 长内容不能通过 grid/flex 的固有宽度撑出侧栏；使用独立数据，避免干扰既有业务流程。
  const longProjectName = `长项目${'P'.repeat(150)}`
  const longFloorName = `长楼层${'F'.repeat(150)}`
  const longLeaderName = `负责人${'L'.repeat(150)}`
  const longSpaceName = `空间${'Z'.repeat(36)}`
  const longZoneType = `UNKNOWN_${'T'.repeat(100)}`
  projects.splice(0, projects.length, {
    projectId: 'OPRJ-TEST', name: longProjectName, customerRequirements: '', requirementsRevision: 1,
    leader: { userId: 'MOCK-USER', username: 'test', displayName: longLeaderName, role: 'LEADER' },
    collaborators: [],
    floors: [{ projectId: 'OPRJ-TEST', floorId: 'OFLR-LONG', name: longFloorName, sortOrder: 1 }],
  })
  await page.evaluate(({ spaceName, zoneType }) => {
    localStorage.setItem('rsdp-office-workspace-v1:MOCK-USER', JSON.stringify({ projectId: 'OPRJ-TEST', floorId: 'OFLR-LONG' }))
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFLR-LONG', JSON.stringify({
      files: [], floorPlan: null, spaceTemplate: null, canvasMode: 'overview', designZoneId: null, activeZoneId: 'LONG-ZONE',
      objects: [{ id: 'LONG-ZONE', kind: 'zone', name: spaceName, zoneType, x: 0, y: 0, w: 4000, h: 3000,
        polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], reviewUnit: 'mm', evidenceKind: 'MANUAL',
        geometrySource: 'manual_geometry', reviewConfirmation: { status: 'CONFIRMED' } }],
      initialized: true, workspaceId: 'old-saved-workspace',
    }))
  }, { spaceName: longSpaceName, zoneType: longZoneType })
  await page.goto(`${baseUrl}/canvas?floorId=OFLR-LONG`, { waitUntil: 'networkidle' })
  await page.locator('[data-review-space-id="LONG-ZONE"]').waitFor()
  const sidebarContent = appSidebar.locator('.sidebar-content')
  const reviewSpace = page.locator('[data-review-space-id="LONG-ZONE"]')

  async function assertContained(locator, label) {
    const size = await locator.evaluate(element => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }))
    assert.ok(size.scrollWidth <= size.clientWidth + 1, `${label}不应横向溢出：${JSON.stringify(size)}`)
  }
  async function assertInsideSidebar(locator, label) {
    const [contentBox, box] = await Promise.all([sidebarContent.boundingBox(), locator.boundingBox()])
    assert.ok(contentBox && box && box.x + box.width <= contentBox.x + contentBox.width + 1, `${label}应完整位于侧栏内`)
  }
  async function assertEllipsized(locator, label) {
    const style = await locator.evaluate(element => ({
      clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, textOverflow: getComputedStyle(element).textOverflow,
    }))
    assert.equal(style.textOverflow, 'ellipsis', `${label}应使用省略号`)
    assert.ok(style.scrollWidth > style.clientWidth, `${label}应实际发生截断`)
  }
  async function assertLongContentLayout(label) {
    await assertContained(sidebarContent, `${label}侧栏内容`)
    await assertContained(projectTree, `${label}项目树`)
    await assertContained(page.getByTestId('design-space-switcher'), `${label}空间列表`)
    await assertEllipsized(projectTree.locator('article strong').first(), `${label}项目名`)
    await assertEllipsized(projectTree.locator('article span.block.truncate'), `${label}负责人`)
    await assertEllipsized(projectTree.locator(`span[title="${longFloorName}"]`), `${label}楼层名`)
    await assertEllipsized(reviewSpace.locator('span.truncate').first(), `${label}空间名`)
    await assertEllipsized(reviewSpace.locator('span.truncate').last(), `${label}空间类型`)
    await assertInsideSidebar(projectTree.getByRole('button', { name: '需求', exact: true }), `${label}需求按钮`)
    await assertInsideSidebar(projectTree.getByRole('button', { name: `删除空间 ${longSpaceName}`, exact: true }), `${label}删除空间按钮`)
  }

  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 176)
  await assertLongContentLayout('176px 侧栏')
  await projectListToggle.click()
  await projectList.waitFor()
  await assertContained(projectList, '长项目名项目弹层')
  await assertEllipsized(projectList.getByTitle(longProjectName, { exact: true }), '弹层项目名')
  await assertInsideSidebar(projectList, '项目弹层')
  await projectListToggle.click()
  await dragSidebarTo(1000)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 320)
  await assertLongContentLayout('320px 侧栏')
  await dragSidebarTo(-1000)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 176)

  await projectTree.getByTitle('单击折叠，双击修改项目名称', { exact: true }).dblclick()
  const longProjectInput = projectTree.getByRole('textbox', { name: '双击编辑项目名称', exact: true })
  await longProjectInput.waitFor()
  await assertContained(sidebarContent, '项目名编辑状态')
  await assertInsideSidebar(longProjectInput, '项目名编辑输入框')
  await longProjectInput.press('Escape')
  await projectTree.getByTitle('单击切换楼层，双击修改楼层名称', { exact: true }).dblclick()
  const longFloorInput = projectTree.getByRole('textbox', { name: '双击编辑楼层名称', exact: true })
  await longFloorInput.waitFor()
  await assertContained(sidebarContent, '楼层名编辑状态')
  await assertInsideSidebar(longFloorInput, '楼层名编辑输入框')
  await longFloorInput.press('Escape')
  await reviewSpace.dblclick()
  const longSpaceInput = projectTree.getByRole('textbox', { name: `重命名空间 ${longSpaceName}`, exact: true })
  await longSpaceInput.waitFor()
  await longSpaceInput.fill('R'.repeat(40))
  await assertContained(sidebarContent, '空间名编辑状态')
  await assertInsideSidebar(longSpaceInput, '空间名编辑输入框')
  await longSpaceInput.press('Escape')

  const longError = `保存失败：https://${'E'.repeat(160)}.example`
  const projectPatchUrl = '**/api/v1/office/projects/OPRJ-TEST'
  const failProjectPatch = route => route.request().method() === 'PATCH'
    ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 400, message: longError, data: null }) })
    : route.fallback()
  await page.route(projectPatchUrl, failProjectPatch)
  try {
    await projectTree.getByTitle('单击折叠，双击修改项目名称', { exact: true }).dblclick()
    await longProjectInput.fill(`${longProjectName}Q`)
    await longProjectInput.press('Enter')
    const errorAlert = projectTree.getByRole('alert')
    await errorAlert.waitFor()
    assert.equal(await errorAlert.textContent(), longError)
    assert.equal(await errorAlert.evaluate(element => getComputedStyle(element).overflowWrap), 'break-word')
    await assertContained(errorAlert, '长保存错误')
    await assertContained(sidebarContent, '长错误与编辑状态')
  } finally {
    await page.unroute(projectPatchUrl, failProjectPatch)
  }
  await longProjectInput.press('Escape')

  assert.ok(saves.every(save => save.path.includes(save.body.projectId)), '画布保存必须使用原楼层隔离键')
  assert.deepEqual(errors, [])
  console.log('E2E project floors passed')
} finally {
  if (browser) await browser.close()
  app.kill('SIGTERM')
}
