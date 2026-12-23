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
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试经销商', role: 'DEALER' } } }))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64')
  const projects = []
  const createBodies = []
  let createRequestCount = 0
  let createGate = null
  let failNextCreate = false
  const floorPlans = new Map()
  const planWrites = []
  let projectDetailsCount = 0
  let projectDetailsGate = null
  const deletedFloorIds = []
  let addedFloorSeq = 0
  const saves = []
  const summaryRequests = []
  const requirementAttachments = []
  let attachmentUploadSequence = 0
  const structureSpacesByFloor = {}
  let structureSpaceSeq = 0
  let structureRevision = 0

  const projectStructurePayload = () => {
    const project = projects.find(item => item.projectId === 'OPRJ-TEST') || { floors: [] }
    return {
      projectId: 'OPRJ-TEST',
      revision: structureRevision,
      floors: [...project.floors]
        .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
        .map((floor, index) => ({
          floorId: floor.floorId,
          floorName: floor.name ?? floor.floorName,
          sortOrder: floor.sortOrder ?? index,
          zones: [],
          ungroupedSpaces: (structureSpacesByFloor[floor.floorId] || []).map((space, spaceIndex) => ({
            spaceId: space.spaceId,
            name: space.name,
            sortOrder: spaceIndex,
            canvasZoneId: space.canvasZoneId,
          })),
        })),
    }
  }

  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    const planProjectId = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/space-plan$/)?.[1]
    if (planProjectId) {
      assert.equal(request.headers()['x-office-expected-user'], 'MOCK-USER')
      const project = projects.find(item => item.projectId === planProjectId)
      if (request.method() === 'PUT') {
        const { floors } = request.postDataJSON()
        planWrites.push(floors)
        for (const change of floors) {
          assert.ok(project.floors.some(floor => floor.floorId === change.floorId))
          assert.equal(change.revision, floorPlans.get(change.floorId)?.revision ?? 0)
          floorPlans.set(change.floorId, { ...change, revision: change.revision + 1 })
        }
      }
      return respond(project.floors.map(floor => ({
        floorId: floor.floorId, revision: 0, nodes: [], ...floorPlans.get(floor.floorId),
        canvasSpaces: floor.floorId === 'OFLR-2' ? [{ id: 'ROOM-B', name: '办公室1' }] : [],
      })))
    }
    if (request.method() === 'GET' && path.endsWith('/room-scheme')) {
      if (new URL(request.url()).searchParams.get('zoneId') === 'PROJECT-A-ROOM') {
        return respond({ activeSlot: 'C', alternativeSaved: true, confirmedSlot: 'C', slots: ['A', 'B', 'C'] })
      }
      return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    }
    if (path === '/api/v1/office/projects' && request.method() === 'GET') {
      assert.equal(new URL(request.url()).searchParams.get('includeBudget'), 'false')
      return respond(projects)
    }
    if (path === '/api/v1/office/projects/budgets') {
      return respond(Object.fromEntries(projects.map(project => [project.projectId, { budgetTotal: 4321, budgetStatus: 'PENDING_PRICING' }])))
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
      const project = {
        projectId, name: body.name, customerRequirements: body.customerRequirements, requirementsRevision: 1,
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ'] }, collaborators: [],
        floors: body.floors.map((floor, index) => ({ projectId, floorId: `${floorIdPrefix}${index + 1}`, name: floor.name, sortOrder: index + 1 })),
      }
      projects.push(project)
      return respond(project)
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
      return respond({
        attachments: attachmentListProject === 'OPRJ-TEST' ? [...requirementAttachments] : [],
        customerRequirements: project.customerRequirements,
        requirementsRevision: project.requirementsRevision,
      })
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/requirements/attachments' && request.method() === 'POST') {
      const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': request.headers()['content-type'] } }).formData()
      const file = form.get('file')
      const attachment = { attachmentId: `OPRA-${++attachmentUploadSequence}`, fileName: file.name, fileType: file.name.split('.').at(-1), fileSize: file.size, parseStatus: 'READY', parseError: null, uploadedAt: '2026-12-13T09:00:00' }
      requirementAttachments.push(attachment)
      projects[0].requirementsRevision++
      return respond({ attachment, requirementsRevision: projects[0].requirementsRevision })
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/requirements/summary' && request.method() === 'POST') {
      const body = request.postDataJSON()
      summaryRequests.push(body)
      return respond({
        keyPoints: [
          '总裁办公室采用现代简约风格，整体偏深色系。',
          '保留独立会客区，配置沙发、茶几与储物柜。',
          '开放办公区计划容纳60人，需保证通道顺畅。',
          '会议室配置长桌、会议椅及饮水设备。',
        ],
        sourceRevision: body.requirementsRevision,
        cacheHit: false,
      })
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/requirements' && request.method() === 'PATCH') {
      const project = projects[0]
      project.customerRequirements = request.postDataJSON().customerRequirements
      project.requirementsRevision++
      return respond(project)
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/floors' && request.method() === 'POST') {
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
    if (path === '/api/v1/office/projects/OPRJ-TEST/space-structure' && request.method() === 'GET') {
      return respond(projectStructurePayload())
    }
    if (path === '/api/v1/office/projects/OPRJ-TEST/space-structure' && request.method() === 'PUT') {
      const body = request.postDataJSON()
      const project = projects[0]
      const nextFloors = []
      for (const floor of body.floors) {
        let existing = project.floors.find(item => item.floorId === floor.floorId)
        if (!existing) {
          existing = { projectId: 'OPRJ-TEST', floorId: `OFLR-NEW-${++addedFloorSeq}`, name: floor.floorName, sortOrder: nextFloors.length }
        } else {
          existing.name = floor.floorName
        }
        floor.floorId = existing.floorId
        nextFloors.push(existing)
        const previousSpaces = new Map((structureSpacesByFloor[existing.floorId] || []).map(space => [space.spaceId, space]))
        const payloadSpaces = [
          ...floor.zones.flatMap(zone => zone.spaces),
          ...floor.ungroupedSpaces,
        ]
        structureSpacesByFloor[existing.floorId] = payloadSpaces.map(space => {
          const old = space.spaceId ? previousSpaces.get(space.spaceId) : null
          return {
            spaceId: space.spaceId || `OSP-NEW-${++structureSpaceSeq}`,
            name: space.name,
            canvasZoneId: old?.canvasZoneId ?? null,
          }
        })
      }
      project.floors = nextFloors
      structureRevision += 1
      return respond(projectStructurePayload())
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
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 340, '侧栏默认宽度应为 340px')

  async function dragSidebarTo(offsetX) {
    const box = await sidebarResizeHandle.boundingBox()
    assert.ok(box, '侧栏拖拽把手应可定位')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + offsetX, box.y + box.height / 2)
    await page.mouse.up()
  }

  await dragSidebarTo(40)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 380, '向右拖动应增大侧边栏宽度')
  await dragSidebarTo(1000)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 400, '侧栏宽度最大为 400px')
  await dragSidebarTo(-1000)
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 240, '侧栏宽度最左为 240px')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(Math.round(await appSidebar.evaluate(element => element.getBoundingClientRect().width)), 240, '刷新后应恢复上次侧栏宽度')
  await page.setViewportSize({ width: 600, height: 1000 })
  assert.equal(await sidebarResizeHandle.isVisible(), false, '窄屏不应显示侧栏宽度拖拽把手')
  await page.setViewportSize({ width: 1600, height: 1000 })

  // 在项目列表页通过创建侧栏新建项目（页面功能保持不变）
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
  assert.equal(await createSidebar.getByText('先规划项目与楼层', { exact: false }).count(), 0, '侧栏头部不再显示说明文字')
  assert.equal(await createSidebar.getByRole('heading', { name: '楼层规划', exact: true }).count(), 0, '楼层规划区块不再显示标题')
  assert.equal(await createSidebar.getByText('项目创建后，在「编辑 → 项目成员」中为成员勾选权限。', { exact: false }).count(), 0, '成员选择不再显示说明文字')
  assert.equal(await createSidebar.getByText('仅主号和负责人可移出成员', { exact: false }).count(), 0, '项目成员编辑器不再显示说明段落')
  await createSidebar.getByRole('button', { name: '创建项目', exact: true }).click()
  await createSidebar.locator('footer [role="alert"]').filter({ hasText: '请输入项目名称' }).waitFor()
  assert.equal(createRequestCount, 0, '项目名为空时不得发出创建请求')
  await createSidebar.getByPlaceholder('例如：深圳 XX 集团总部办公').fill('总部办公大楼')
  assert.equal(await createSidebar.locator('textarea').count(), 0, '新建项目侧栏不再提供客户需求输入')
  await createSidebar.getByTestId('collaborator-search').fill('协作')
  const collaboratorOption = createSidebar.getByTestId('collaborator-option').filter({ hasText: '项目协作者' })
  await collaboratorOption.waitFor()
  await collaboratorOption.click()
  await createSidebar.getByTestId('collaborator-tag').filter({ hasText: '项目协作者' }).waitFor()
  await createSidebar.getByPlaceholder('例如：1F, 2F, 7~9F, 11F').fill('2F')
  await createSidebar.getByRole('button', { name: '添加楼层', exact: true }).click()
  assert.deepEqual(await createSidebar.locator('span').filter({ hasText: /^1F$|^2F$/ }).allTextContents(), ['1F', '2F'])
  failNextCreate = true
  await createSidebar.getByRole('button', { name: '创建项目', exact: true }).click()
  await createSidebar.getByRole('alert').filter({ hasText: '模拟创建失败' }).waitFor()
  assert.equal(createBodies.length, 0, '创建失败不得新增项目')
  let releaseCreate
  createGate = new Promise(resolve => { releaseCreate = resolve })
  await createSidebar.getByRole('button', { name: '创建项目', exact: true }).click()
  await createSidebar.getByRole('button', { name: '创建中…', exact: true }).waitFor()
  releaseCreate()
  createGate = null
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await createSidebar.count(), 0, '进入项目总览后不再显示创建侧栏')
  assert.equal(createRequestCount, 2, '创建请求失败后重试成功')
  assert.equal(createBodies.length, 1)
  assert.equal(createBodies[0].customerRequirements, '', '侧栏创建项目不携带客户需求，可在项目内补充')
  assert.deepEqual(createBodies[0].collaboratorUserIds, ['USER-COLLABORATOR'])
  assert.equal(Object.hasOwn(createBodies[0], 'referenceImages'), false, '创建项目请求不再携带项目图片')
  const createdUrl = new URL(page.url())
  assert.equal(createdUrl.pathname, workbenchPath)
  assert.equal(createdUrl.searchParams.get('view'), 'overview', '创建项目后进入楼层项目总览')
  assert.equal(createdUrl.searchParams.get('floorId'), 'OFLR-1', '总览 floorId 为当前创建的首个楼层')

  // 新侧栏结构：头部项目名 + 返回项目列表；空间结构树 / 项目需求上下对半分
  const treeSection = appSidebar.getByTestId('spatial-structure-tree')
  const requirementsSection = appSidebar.getByTestId('project-requirements-section')
  await treeSection.waitFor()
  await requirementsSection.waitFor()
  const headName = appSidebar.locator('.sidebar-head strong')
  assert.equal((await headName.textContent()).trim(), '总部办公大楼', '侧栏头部显示当前项目名')
  assert.equal(await appSidebar.locator('.sidebar-head').getByRole('link', { name: '返回项目列表', exact: true }).count(), 1, '侧栏头部提供返回项目列表入口')
  const overviewBack = page.getByTestId('project-bench-page').locator('.project-bench-back')
  const overviewContent = page.getByTestId('project-bench-overview')
  const [overviewBackBox, overviewContentBox] = await Promise.all([overviewBack.boundingBox(), overviewContent.boundingBox()])
  assert.ok(overviewBackBox && overviewContentBox && overviewBackBox.y + overviewBackBox.height <= overviewContentBox.y - 5, '总览返回按钮应上移并与总览内容保持间距')
  const splitHandle = appSidebar.getByTestId('sidebar-split-handle')
  assert.equal(await splitHandle.count(), 1, '两个区块之间提供拖拽分隔条')
  const [initialTreeBox, initialReqBox] = await Promise.all([treeSection.boundingBox(), requirementsSection.boundingBox()])
  assert.ok(initialTreeBox && initialReqBox)
  assert.ok(Math.abs(initialTreeBox.height - initialReqBox.height) <= 4, '空间结构树与项目需求默认上下对半分')
  assert.ok(initialTreeBox.y < initialReqBox.y, '空间结构树位于项目需求上方')
  // 拖拽分隔条调整上下比例，刷新后保持
  const handleBox = await splitHandle.boundingBox()
  const splitRootBox = await appSidebar.locator('.sidebar-split').boundingBox()
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2 + 120)
  await page.mouse.up()
  // The expandable panels animate their flex sizes, including changes from the splitter.
  await Promise.all([treeSection, requirementsSection].map(pane => pane.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(resolve))
    await Promise.all(element.getAnimations().map(animation => animation.finished))
  })))
  const [grownTreeBox, shrunkReqBox] = await Promise.all([treeSection.boundingBox(), requirementsSection.boundingBox()])
  assert.ok(grownTreeBox.height > initialTreeBox.height + 60, '向下拖动分隔条应增大空间结构树高度')
  assert.ok(shrunkReqBox.height < initialReqBox.height - 60, '向下拖动分隔条应减小项目需求高度')
  const grownShare = grownTreeBox.height / splitRootBox.height
  await page.reload({ waitUntil: 'networkidle' })
  await treeSection.waitFor()
  await requirementsSection.waitFor()
  const [reloadedTreeBox, reloadedReqBox] = await Promise.all([treeSection.boundingBox(), requirementsSection.boundingBox()])
  const reloadedRootBox = await appSidebar.locator('.sidebar-split').boundingBox()
  assert.ok(Math.abs(reloadedTreeBox.height / reloadedRootBox.height - grownShare) < 0.03, '刷新后应保持上次上下比例')
  assert.ok(reloadedTreeBox.height > reloadedReqBox.height + 50)
  // 恢复 50/50 方便后续检查
  const resetHandleBox = await splitHandle.boundingBox()
  await page.mouse.move(resetHandleBox.x + resetHandleBox.width / 2, resetHandleBox.y + resetHandleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(resetHandleBox.x + resetHandleBox.width / 2, resetHandleBox.y + resetHandleBox.height / 2 - 120)
  await page.mouse.up()

  // 空间结构树基础：1F 当前展开、2F 折叠、空空间提示、搜索框存在
  const floorButton = id => appSidebar.locator(`[data-floor-id="${id}"]`)
  assert.equal(await floorButton('OFLR-1').getAttribute('aria-expanded'), 'true', '当前楼层默认展开')
  assert.equal(await floorButton('OFLR-2').getAttribute('aria-expanded'), 'false', '非当前楼层默认折叠')
  assert.match(await appSidebar.locator('.summary').innerText(), /全部空间\s*（0 个空间）/, '当前楼层无空间时统计为 0')
  await appSidebar.getByText('当前楼层暂无空间', { exact: true }).waitFor()
  assert.equal(await appSidebar.locator('input[aria-label="搜索空间"]').count(), 0, '空间结构树搜索框默认隐藏')
  // 隐藏旧入口：新建项目/项目列表/添加新楼层/管理员入口
  for (const name of ['＋ 新建项目', '项目列表', '＋ 添加新楼层', '需求']) {
    assert.equal(await appSidebar.getByRole('button', { name, exact: true }).count(), 0, `旧侧栏入口「${name}」应已隐藏`)
  }
  // 导入记录入口已从侧栏删除
  assert.equal(await appSidebar.getByRole('link', { name: '导入记录', exact: true }).count(), 0, '侧栏不再显示导入记录入口')
  assert.equal(await appSidebar.getByRole('navigation', { name: '工作区导航' }).count(), 0, '侧栏不再保留工作区导航区')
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

  // 项目需求：侧栏创建时未填写，可在项目总览侧栏补充后直接展示，不自动调用百炼生成要点
  const checklistItems = requirementsSection.getByTestId('requirement-checklist-item')
  await requirementsSection.getByRole('button', { name: '编辑项目需求', exact: true }).click()
  await page.getByRole('heading', { name: '客户需求备注', exact: true }).waitFor()
  await page.getByPlaceholder('填写客户需求与注意事项').fill('保留开放办公区，控制预算')
  await page.getByRole('button', { name: '保存备注', exact: true }).click()
  await page.getByRole('button', { name: '关闭客户需求', exact: true }).click()
  await checklistItems.first().waitFor()
  assert.equal(summaryRequests.length, 0, '进入页面不自动请求需求总结')
  assert.equal(await checklistItems.count(), 1, '已保存备注按行展示为需求要点')
  assert.match(await checklistItems.first().innerText(), /^1\. 保留开放办公区，控制预算$/, '清单带编号')
  assert.equal(await requirementsSection.getByRole('checkbox').count(), 0, '清单不再提供勾选按钮')
  assert.equal(await checklistItems.first().locator('.box').count(), 0)
  // 需求搜索高亮与循环定位
  await requirementsSection.getByRole('button', { name: '搜索项目需求', exact: true }).click()
  const reqSearch = requirementsSection.locator('input[aria-label="筛选需求要点"]')
  await reqSearch.fill('办公')
  assert.equal(await checklistItems.count(), 1, '搜索时保留全部需求条目')
  assert.equal(await requirementsSection.locator('mark.req-highlight').count(), 1, '命中关键词高亮显示')
  assert.equal(await checklistItems.nth(0).evaluate(el => el.classList.contains('current-match')), true, '自动定位到命中的需求')
  assert.match(await checklistItems.nth(0).innerText(), /^1\. 保留开放办公区，控制预算$/, '高亮不改变原编号文本')
  await reqSearch.fill('不存在的需求')
  assert.equal(await checklistItems.count(), 1, '无匹配时仍保留全部条目')
  await requirementsSection.getByTestId('requirement-search-empty').waitFor()
  await reqSearch.fill('')
  await requirementsSection.getByRole('button', { name: '搜索项目需求', exact: true }).click()
  assert.equal(await checklistItems.count(), 1)

  // 编辑弹窗修改需求：保存后立即展示新备注，不触发模型总结
  await requirementsSection.getByRole('button', { name: '编辑项目需求', exact: true }).click()
  const editDialog = page.getByRole('heading', { name: '客户需求备注', exact: true })
  await editDialog.waitFor()
  await page.getByPlaceholder('填写客户需求与注意事项').fill('新增20个工位，保留会议室')
  const editRequirementsResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/v1/office/projects/OPRJ-TEST/requirements'
    && response.request().method() === 'PATCH')
  await page.getByRole('button', { name: '保存备注', exact: true }).click()
  await page.getByText('已保存。既有推荐和方案请结合新需求重新复核。', { exact: true }).waitFor()
  await editRequirementsResponse
  await page.getByRole('button', { name: '关闭客户需求', exact: true }).click()
  await editDialog.waitFor({ state: 'hidden' })
  await checklistItems.first().waitFor()
  assert.equal(await checklistItems.count(), 1)
  assert.match(await checklistItems.first().innerText(), /^1\. 新增20个工位，保留会议室$/, '保存备注后直接显示新内容')
  assert.equal(summaryRequests.length, 0, '修改备注不调用百炼生成要点')

  // 项目需求录入弹窗：多个文件保存时一并落库
  await requirementsSection.getByRole('button', { name: '上传需求附件', exact: true }).click()
  const requirementsEntry = page.getByTestId('requirements-entry-dialog')
  await requirementsEntry.waitFor()
  await requirementsEntry.locator('input[type=file]:enabled').waitFor({ state: 'attached' })
  await requirementsEntry.getByLabel('选择需求文件').setInputFiles([
    { name: '河南项目需求.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-requirements') },
    { name: '办公家具清单.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK-word-requirements') },
  ])
  await requirementsEntry.getByRole('button', { name: '保存', exact: true }).click()
  await requirementsEntry.waitFor({ state: 'detached' })
  assert.equal(requirementAttachments.length, 2, '保存弹窗时上传全部暂存文件')
  await checklistItems.first().waitFor()
  assert.equal(await checklistItems.count(), 1)
  assert.match(await checklistItems.first().innerText(), /^1\. 新增20个工位，保留会议室$/)
  assert.equal(summaryRequests.length, 0, '保存附件不改需求文本且不触发模型总结')

  // 空间规划可以先于上传保存，分区和房间不会写入画布。
  const openProjectEditor = () => appSidebar.getByRole('button', { name: '编辑项目设置', exact: true }).click()
  await openProjectEditor()
  const projectDialog = page.getByTestId('space-structure-dialog')
  const plan = projectDialog.getByRole('region', { name: '项目空间规划', exact: true })
  const savePlan = () => projectDialog.getByRole('button', { name: '保存', exact: true }).click()
  await plan.getByRole('button', { name: /^1F/ }).click()
  await plan.getByLabel('常用功能分区').selectOption('接待区')
  await plan.getByLabel('功能分区', { exact: true }).fill('贵宾接待区')
  await plan.getByRole('button', { name: '在分区新增房间' }).click()
  await plan.getByLabel('房间', { exact: true }).fill('VIP 接待室')
  assert.equal(await plan.getByLabel('标准用途').locator('option:checked').textContent(), '未指定')
  await savePlan()
  await plan.waitFor({ state: 'hidden' })
  const firstPlan = planWrites[0][0]
  assert.equal(firstPlan.floorId, 'OFLR-1')
  assert.equal(firstPlan.nodes[1].parentId, firstPlan.nodes[0].id)
  assert.equal(firstPlan.nodes[1].standardUse, null)

  await openProjectEditor()
  await plan.getByRole('button', { name: /^1F/ }).click()
  assert.equal(await plan.getByLabel('房间', { exact: true }).inputValue(), 'VIP 接待室')
  await plan.getByLabel('归属').selectOption({ label: '当前楼层' })
  await plan.getByLabel('标准用途').selectOption('RECEPTION')
  await plan.getByRole('button', { name: /^2F/ }).click()
  assert.equal(await plan.getByLabel('房间', { exact: true }).count(), 0, '规划房间按楼层隔离')
  await plan.getByRole('button', { name: '在楼层新增房间' }).click()
  await plan.getByLabel('房间', { exact: true }).fill('办公室1')
  await plan.getByRole('button', { name: '关联同名空间' }).click()
  await savePlan()
  await plan.waitFor({ state: 'hidden' })
  const [updatedFirstPlan, secondPlan] = planWrites[1]
  assert.equal(updatedFirstPlan.nodes[1].id, firstPlan.nodes[1].id)
  assert.equal(updatedFirstPlan.nodes[1].parentId, null)
  assert.equal(updatedFirstPlan.nodes[1].standardUse, 'RECEPTION')
  assert.equal(secondPlan.nodes[0].canvasSpaceId, 'ROOM-B')

  // 铅笔编辑项目设置：改名（项目与楼层）
  await appSidebar.getByRole('button', { name: '编辑项目设置', exact: true }).click()
  const settingsDialog = page.locator('form', { hasText: '编辑项目与楼层' })
  await settingsDialog.waitFor()
  await page.getByRole('textbox', { name: '编辑项目名称' }).fill('总部办公项目（已编辑）')
  await page.getByRole('textbox', { name: '编辑楼层名称 1' }).fill('首层')
  const detailsBeforeSave = projectDetailsCount
  let releaseProjectDetails
  projectDetailsGate = new Promise(resolve => { releaseProjectDetails = resolve })
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const savingButton = settingsDialog.getByRole('button', { name: '保存中…', exact: true })
  await savingButton.waitFor()
  assert.ok(await savingButton.isDisabled(), '保存响应等待期间按钮不可再次提交')
  releaseProjectDetails()
  projectDetailsGate = null
  await page.getByRole('heading', { name: '编辑项目与楼层', exact: true }).waitFor({ state: 'hidden' })
  assert.equal(projectDetailsCount, detailsBeforeSave + 1, '修改项目与楼层名称发送一次保存请求')
  await page.getByRole('navigation', { name: '项目总览楼层' }).getByRole('link', { name: '首层', exact: true }).waitFor()
  assert.equal((await headName.textContent()).trim(), '总部办公项目（已编辑）', '侧栏项目名随改名更新')
  await floorButton('OFLR-1').waitFor()
  assert.match(await floorButton('OFLR-1').innerText(), /首层/, '楼层树显示新楼层名')
  assert.match(page.url(), /floorId=OFLR-1/)

  // 添加第 3 层（旧入口隐藏，走工作区能力），侧栏应出现 3F
  await page.evaluate(async () => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    await workspace.addFloor('3F')
  })
  await page.waitForURL(url => url.searchParams.get('floorId') === 'OFLR-3' && url.searchParams.get('view') === 'overview')
  await page.getByTestId('project-bench-overview').waitFor()
  await floorButton('OFLR-3').waitFor()
  const threeFloorNode = floorButton('OFLR-3').locator('..')
  const threeFloorSpaceHint = threeFloorNode.getByText('当前楼层暂无空间', { exact: true })
  await floorButton('OFLR-3').click()
  await threeFloorSpaceHint.waitFor()
  assert.equal(await floorButton('OFLR-3').getAttribute('aria-expanded'), 'true', '点击楼层可展开空间')
  await floorButton('OFLR-3').click()
  await threeFloorSpaceHint.waitFor({ state: 'hidden' })
  assert.equal(await floorButton('OFLR-3').getAttribute('aria-expanded'), 'false', '再次点击可收起空间')
  await floorButton('OFLR-3').click()
  await threeFloorSpaceHint.waitFor()
  // 从项目总览切回首层（测试准备直接切换工作楼层）
  await page.evaluate(async () => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    await workspace.activateFloor('OFLR-1')
  })
  await page.waitForURL(url => url.searchParams.get('floorId') === 'OFLR-1' && url.searchParams.get('view') === 'overview')
  await page.getByTestId('project-bench-overview').waitFor()

  // 为楼层写入空间数据，验证树的搜索与点击空间跳转
  const floorFixtures = [
    { floorId: 'OFLR-1', zoneId: 'PROJECT-A-ROOM', name: '总部独立会议室' },
    { floorId: 'OFLR-2', zoneId: 'PROJECT-A-ROOM-2', name: '总部二层独立会议室' },
    { floorId: 'OFLR-3', zoneId: 'PROJECT-A-ROOM-3', name: '总部三层开放办公区' },
  ]
  await page.evaluate(fixtures => {
    for (const { floorId, zoneId, name } of fixtures) {
      const key = `rsdp-office-v01:MOCK-USER:${floorId}`
      const zone = {
        id: zoneId, kind: 'zone', name, zoneType: 'MEETING_ROOM', x: 0, y: 0, w: 4000, h: 3000,
        polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
        reviewUnit: 'mm', evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', reviewConfirmation: { status: 'CONFIRMED' },
      }
      localStorage.setItem(key, JSON.stringify({
        ...JSON.parse(localStorage.getItem(key) || '{}'), files: [], floorPlan: null, spaceTemplate: null,
        canvasMode: 'overview', designZoneId: null, objects: [zone], initialized: true, workspaceId: 'old-saved-workspace', cart: [],
      }))
    }
  }, floorFixtures)
  for (const { floorId, zoneId, name } of floorFixtures) {
    structureSpacesByFloor[floorId] = [{ spaceId: `OSP-${zoneId}`, name, canvasZoneId: zoneId }]
  }
  await page.goto(`${baseUrl}/canvas?floorId=OFLR-1`, { waitUntil: 'networkidle' })
  const spaceRow = appSidebar.locator('[data-space-id="PROJECT-A-ROOM"]')
  await spaceRow.waitFor()
  assert.match(await spaceRow.innerText(), /总部独立会议室/)
  assert.match(await appSidebar.locator('.summary').innerText(), /全部空间\s*（3 个空间）/, '统计全部楼层空间数')
  // 搜索过滤空间（点击搜索图标展开）
  await appSidebar.getByRole('button', { name: '搜索空间', exact: true }).click()
  const treeSearch = appSidebar.locator('input[aria-label="搜索空间"]')
  await treeSearch.waitFor()
  await treeSearch.fill('不存在')
  await appSidebar.getByText('没有匹配的空间', { exact: true }).waitFor()
  assert.equal(await spaceRow.count(), 0)
  await treeSearch.fill('独立')
  await spaceRow.waitFor()
  await treeSearch.fill('')
  // 点击空间选中当前空间（总览页）
  await spaceRow.click()
  assert.equal(await spaceRow.getAttribute('aria-current'), 'page', '点击空间应选中当前空间')
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').activeZoneId), 'PROJECT-A-ROOM')
  // 展开 2F：两个楼层独立展开，不切换当前工作楼层
  await floorButton('OFLR-2').click()
  const secondSpace = appSidebar.locator('[data-space-id="PROJECT-A-ROOM-2"]')
  await secondSpace.waitFor()
  assert.match(await secondSpace.innerText(), /总部二层独立会议室/)
  assert.equal(await appSidebar.locator('[data-space-id="PROJECT-A-ROOM"]').count(), 1, '展开 2F 时 1F 空间保持可见')
  assert.equal(new URL(page.url()).searchParams.get('floorId'), 'OFLR-1', '展开楼层不切换当前工作楼层')
  assert.equal(await floorButton('OFLR-1').getAttribute('aria-expanded'), 'true', '第一个楼层保持展开')

  // 总览保留固定编辑入口、空间多选批删和撤销恢复
  const first = floorFixtures[0]
  await page.goto(`${baseUrl}${workbenchPath}?view=overview&floorId=${first.floorId}`, { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  const roomTable = page.getByRole('table', { name: '当前楼层房间进度' })
  const roomRow = roomTable.getByRole('row').filter({ hasText: first.name })
  await roomRow.waitFor()
  const floatingEdit = page.getByTestId('overview-open-canvas-edit')
  assert.equal(await floatingEdit.evaluate(element => getComputedStyle(element).position), 'fixed', '空间编辑入口固定在视口右下角')
  const floatingEditBox = await floatingEdit.boundingBox()
  assert.ok(floatingEditBox)
  assert.ok(floatingEditBox.x + floatingEditBox.width <= 1600 && floatingEditBox.y + floatingEditBox.height <= 1000, '悬浮入口不超出当前视口')

  const overviewUrl = page.url()
  await page.getByRole('button', { name: '设置汇报提案日期' }).click()
  const dateDialog = page.getByRole('dialog', { name: '汇报提案日期' })
  await dateDialog.waitFor()
  assert.equal(await floatingEdit.isDisabled(), true, '打开日期弹窗时禁用空间编辑入口')
  await floatingEdit.dispatchEvent('click')
  assert.equal(await page.getByTestId('decision-card-dialog').count(), 0, '弹窗期间的点击事件不能打开问答卡')
  const editX = floatingEditBox.x + floatingEditBox.width / 2, editY = floatingEditBox.y + floatingEditBox.height / 2
  assert.ok(await dateDialog.evaluate((element, [x, y]) => element.contains(document.elementFromPoint(x, y)), [editX, editY]),
    '悬浮入口所在位置应由日期遮罩命中')
  await page.mouse.click(editX, editY)
  await dateDialog.waitFor({ state: 'detached' })
  assert.equal(page.url(), overviewUrl, '点击遮罩不跳转画布')
  assert.equal(await page.getByTestId('decision-card-dialog').count(), 0)
  assert.equal(await floatingEdit.isEnabled(), true, '关闭日期弹窗后恢复空间编辑入口')

  await page.setViewportSize({ width: 1100, height: 1000 })
  await roomRow.getByTestId('overview-zone-customer-confirm').getByText('已确认|Plan C', { exact: true }).waitFor()
  const planCell = roomRow.getByTestId('overview-zone-plan')
  assert.equal((await planCell.innerText()).replace(/\s+/g, ' ').trim(), 'Plan A | Plan B | Plan C')
  const planLayout = await roomRow.evaluate((row) => {
    const plan = row.querySelector('[data-testid="overview-zone-plan"]')
    const confirmed = row.querySelector('[data-testid="overview-zone-customer-confirm"]')
    const range = document.createRange()
    range.selectNodeContents(plan)
    const boxes = [...range.getClientRects()]
    return {
      lines: new Set(boxes.map(box => box.top)).size,
      planTextRight: Math.max(...boxes.map(box => box.right)),
      confirmedLeft: confirmed.getBoundingClientRect().left,
    }
  })
  assert.ok(planLayout.lines > 1, '1100px 下三种方案名称可换行')
  assert.ok(planLayout.planTextRight <= planLayout.confirmedLeft + 0.5, '三方案文字不盖住相邻客户确认状态')
  await page.setViewportSize({ width: 1600, height: 1000 })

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

  // 从总览页经侧栏返回项目列表
  await appSidebar.locator('.sidebar-head').getByRole('link', { name: '返回项目列表', exact: true }).click()
  await page.waitForURL(url => url.pathname === workbenchPath)
  // 项目总览页同样不显示已删除的导入记录入口
  await page.goto(`${baseUrl}${workbenchPath}?view=overview&floorId=OFLR-1`, { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await appSidebar.getByRole('link', { name: '导入记录', exact: true }).count(), 0, '项目总览页不显示导入记录')
  // 总览页切换楼层（测试准备直接调用工作区切换）
  await page.evaluate(async () => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    await workspace.activateFloor('OFLR-2')
  })
  await page.waitForURL(url => url.searchParams.get('view') === 'overview' && url.searchParams.get('floorId') === 'OFLR-2')

  // 项目设置弹窗中删除楼层（保持既有删除能力）
  await appSidebar.getByRole('button', { name: '编辑项目设置', exact: true }).click()
  const deleteDialog = page.locator('form', { hasText: '编辑项目与楼层' })
  await deleteDialog.waitFor()
  await page.getByRole('button', { name: '删除楼层 3F', exact: true }).click()
  const confirmFloorDelete = page.getByRole('dialog', { name: '删除楼层', exact: true })
  await confirmFloorDelete.getByText('确定删除楼层「3F」吗？', { exact: false }).waitFor()
  await confirmFloorDelete.getByRole('button', { name: '确认删除', exact: true }).click()
  await confirmFloorDelete.waitFor({ state: 'hidden' })
  await deleteDialog.getByRole('button', { name: '保存', exact: true }).click()
  await deleteDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').projects[0].floors.map(floor => floor.floorId)), ['OFLR-1', 'OFLR-2'], '保存后删除楼层且仅保留剩余楼层')
  await floorButton('OFLR-3').waitFor({ state: 'detached' })

  // 长内容不撑出侧栏
  const longProjectName = `长项目${'P'.repeat(150)}`
  const longFloorName = `长楼层${'F'.repeat(150)}`
  const longSpaceName = `空间${'Z'.repeat(36)}`
  projects.splice(0, projects.length, {
    projectId: 'OPRJ-TEST', name: longProjectName, customerRequirements: '', requirementsRevision: 1,
    leader: { userId: 'MOCK-USER', username: 'test', displayName: `负责人${'L'.repeat(150)}`, role: 'LEADER' },
    collaborators: [],
    floors: [{ projectId: 'OPRJ-TEST', floorId: 'OFLR-LONG', name: longFloorName, sortOrder: 1 }],
  })
  await page.evaluate(({ spaceName }) => {
    localStorage.setItem('rsdp-office-workspace-v1:MOCK-USER', JSON.stringify({ projectId: 'OPRJ-TEST', floorId: 'OFLR-LONG' }))
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFLR-LONG', JSON.stringify({
      files: [], floorPlan: null, spaceTemplate: null, canvasMode: 'overview', designZoneId: null, activeZoneId: 'LONG-ZONE',
      objects: [{ id: 'LONG-ZONE', kind: 'zone', name: spaceName, zoneType: 'MEETING_ROOM', x: 0, y: 0, w: 4000, h: 3000,
        polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], reviewUnit: 'mm', evidenceKind: 'MANUAL',
        geometrySource: 'manual_geometry', reviewConfirmation: { status: 'CONFIRMED' } }],
      initialized: true, workspaceId: 'old-saved-workspace', cart: [],
    }))
  }, { spaceName: longSpaceName })
  for (const key of Object.keys(structureSpacesByFloor)) delete structureSpacesByFloor[key]
  structureSpacesByFloor['OFLR-LONG'] = [{ spaceId: 'OSP-LONG', name: longSpaceName, canvasZoneId: 'LONG-ZONE' }]
  await page.goto(`${baseUrl}/canvas?floorId=OFLR-LONG`, { waitUntil: 'networkidle' })
  const longSpaceRow = appSidebar.locator('[data-space-id="LONG-ZONE"]')
  await longSpaceRow.waitFor()
  const sidebarContent = appSidebar.locator('.sidebar-content')
  const assertContained = async (locator, label) => {
    const size = await locator.evaluate(element => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }))
    assert.ok(size.scrollWidth <= size.clientWidth + 1, `${label}不应横向溢出：${JSON.stringify(size)}`)
  }
  await assertContained(sidebarContent, '侧栏内容')
  await assertContained(treeSection, '空间结构树')
  const longProjectLabel = headName
  assert.equal(await longProjectLabel.evaluate(element => getComputedStyle(element).textOverflow), 'ellipsis')
  assert.ok(await longProjectLabel.evaluate(element => element.scrollWidth > element.clientWidth), '长项目名应省略')
  assert.ok(await longSpaceRow.locator('span.truncate').evaluate(element => element.scrollWidth > element.clientWidth), '长空间名应省略')

  assert.ok(saves.every(save => save.path.includes(save.body.projectId)), '画布保存必须使用原楼层隔离键')
  assert.deepEqual(errors, [])
  console.log('E2E project floors passed')
} finally {
  if (browser) await browser.close()
  app.kill('SIGTERM')
}
