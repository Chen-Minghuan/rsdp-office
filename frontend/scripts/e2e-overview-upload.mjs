import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 项目总览直接上传、识别并应用当前楼层图纸；API 全部模拟。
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
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready)
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext()
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '图纸上传测试项目',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    collaborators: [], floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  const previewFor = analysisId => 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><desc>' + analysisId + '</desc></svg>').toString('base64')
  const activityItems = Array.from({ length: 10 }, (_, index) => ({
    id: index + 1, projectId: project.projectId, projectName: project.name, type: 'PROJECT_CREATED',
    actorName: index === 9 ? null : `操作人 ${index + 1}`, floorId: null, floorName: null, detail: null,
    occurredAt: new Date(Date.UTC(2026, 11, 15, 10, index)).toISOString(),
  }))
  const activityLimits = []
  let complete = false
  let analysisSequence = 0
  let activeAnalysisId = ''
  const analysisRequests = []
  const cartTransactions = []
  let failNextCartTransaction = false
  const canvases = new Map()
  const carts = new Map()
  let canvasSequence = 0
  const analysisSources = new Map()
  const recognitionReadIds = []
  const analysisFloors = new Map()
  let delayedAnalysisRead
  let failRecognitionReads = false
  const floorCreates = []
  const floorRenames = []
  const coverImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9GQAAAAASUVORK5CYII=', 'base64')
  let coverUploaded = false
  let failNextCoverUpload = false
  let failCoverRead = false
  const coverUploads = []
  const coverReadUserIds = []
  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    const request = route.request()
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/project-activity') {
      if (!url.searchParams.get('projectId')) return respond({ items: [], nextCursor: null })
      activityLimits.push(url.searchParams.get('limit'))
      return respond({ items: activityItems, nextCursor: null })
    }
    if (/^\/api\/v1\/office\/projects\/[^/]+\/reference-image$/.test(path)) {
      if (request.method() === 'GET') {
        coverReadUserIds.push(request.headers()['x-office-expected-user'])
        if (failCoverRead) return route.fulfill({ status: 500, json: { code: 500, message: '模拟封面读取失败', data: null } })
        if (!coverUploaded) return route.fulfill({ status: 404, body: '' })
        return route.fulfill({ contentType: 'image/png', body: coverImage })
      }
      if (request.method() === 'POST') {
        coverUploads.push({ contentType: request.headers()['content-type'], body: request.postData() || '' })
        if (failNextCoverUpload) {
          failNextCoverUpload = false
          return route.fulfill({ status: 500, json: { code: 500, message: '模拟封面保存失败', data: null } })
        }
        coverUploaded = true
        return respond(null)
      }
    }
    if (path === '/api/v1/office/projects') return respond([project])
    if (path.endsWith('/space-structure')) return respond({ projectId: project.projectId, revision: 0, floors: [] })
    if (path === '/api/v1/office/floors/OFFICE-PROJECT-001/room-scheme') {
      const zoneId = new URL(route.request().url()).searchParams.get('zoneId')
      return respond(zoneId === 'ROOM-2'
        ? { activeSlot: 'A', alternativeSaved: true, confirmedSlot: 'B' }
        : { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    }
    if (path === '/api/v1/office/projects/OFFICE-PROJECT-001/floors' && request.method() === 'POST') {
      const name = request.postDataJSON().name
      floorCreates.push(name)
      const floor = { projectId: project.projectId, floorId: 'OFFICE-PROJECT-002', name, sortOrder: 2 }
      project.floors.push(floor)
      return respond(floor)
    }
    if (path === '/api/v1/office/projects/OFFICE-PROJECT-001/floors/OFFICE-PROJECT-002' && request.method() === 'PATCH') {
      const name = request.postDataJSON().name
      floorRenames.push(name)
      const floor = project.floors.find(floor => floor.floorId === 'OFFICE-PROJECT-002')
      floor.name = name
      return respond(floor)
    }
    if (path === '/api/v1/office/projects/OFFICE-PROJECT-001/floors/OFFICE-PROJECT-001' && request.method() === 'PATCH') {
      const name = request.postDataJSON().name
      floorRenames.push(name)
      project.floors[0].name = name
      return respond(project.floors[0])
    }
    if (path === '/api/v1/floor-plan/analyze') {
      activeAnalysisId = `OVERVIEW-${++analysisSequence}`
      const body = request.postDataBuffer().toString()
      const sourceName = body.match(/name="sourceName"\r\n\r\n([^\r]+)/)?.[1] || ''
      analysisRequests.push({ analysisId: activeAnalysisId, body })
      analysisSources.set(activeAnalysisId, sourceName)
      analysisFloors.set(activeAnalysisId, body.match(/name="projectId"\r\n\r\n([^\r]+)/)?.[1])
      return respond({ analysisId: activeAnalysisId })
    }
    const recognitionMatch = path.match(/^\/api\/v1\/floor-plan\/(OVERVIEW-\d+)$/)
    if (recognitionMatch) {
      const analysisId = recognitionMatch[1]
      recognitionReadIds.push(analysisId)
      if (failRecognitionReads) {
        return route.fulfill({ status: 503, json: { code: 503, message: '模拟识别进度查询失败', data: null } })
      }
      const result = {
        analysisId, projectId: analysisFloors.get(analysisId), sourceName: analysisSources.get(analysisId),
        status: complete ? 'awaiting_confirm' : 'analyzing', inputMode: 'image', previewUrl: previewFor(analysisId),
        unitResolution: { canonicalUnit: 'mm', confirmed: true },
        rooms: complete ? [
          { roomId: 'ROOM-1', label: '新办公区', roomType: 'OPEN_OFFICE', polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], geometrySource: 'ai_vision' },
          { roomId: 'ROOM-2', label: '会议室 B', roomType: 'MEETING_ROOM', polygon: [[5000, 0], [8000, 0], [8000, 3000], [5000, 3000]], geometrySource: 'ai_vision' },
        ] : [],
        processing: { stage: complete ? 'DONE' : 'RECOGNIZING' },
      }
      if (delayedAnalysisRead?.id === analysisId) {
        await delayedAnalysisRead.gate
        return respond(result).catch(() => {})
      }
      return respond(result)
    }
    const canvasMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/canvas(\/cart-transaction)?$/)
    if (canvasMatch) {
      const floorId = canvasMatch[1]
      if (request.method() === 'GET') return respond(canvases.get(floorId) ?? null)
      if (canvasMatch[2]) {
        const body = request.postDataJSON()
        cartTransactions.push(body)
        if (failNextCartTransaction) {
          failNextCartTransaction = false
          return route.fulfill({ status: 409, json: { code: 409, message: '模拟删除事务冲突', data: null } })
        }
        const serverCanvas = canvases.get(floorId)
        if (body.canvas.expectedCanvasVersion !== undefined) {
          assert.equal(body.canvas.expectedCanvasVersion, serverCanvas.canvasVersion)
        } else {
          assert.equal(body.canvas.schemeToken, serverCanvas.schemeToken, '历史撤销事务须携带当前 schemeToken')
        }
        assert.equal(body.canvas.expectedCanvasRevision, serverCanvas.revision)
        const canvas = { ...body.canvas, projectId: floorId, canvasVersion: String(++canvasSequence), schemeToken: `revision-${body.canvas.revision}` }
        canvases.set(floorId, canvas)
        carts.set(floorId, body.cart)
        return respond({ canvas, cart: body.cart })
      }
      const payload = request.postDataJSON()
      const canvas = { ...payload, projectId: floorId, canvasVersion: String(++canvasSequence) }
      canvases.set(floorId, canvas)
      return respond(canvas)
    }
    const cartMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/cart$/)
    if (cartMatch && request.method() === 'GET') return respond(carts.get(cartMatch[1]) ?? [])
    return respond(path.includes('/canvas') || path.endsWith('/OFFICE-PROJECT-001') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  const timelineTrack = page.getByTestId('project-activity-timeline-track')
  await timelineTrack.waitFor()
  assert.equal(await timelineTrack.getByTestId('project-activity-item').count(), 10, '项目时间线显示最近 10 个节点')
  assert.ok(activityLimits.includes('10'), '项目时间线按 10 条请求动态')
  const allActivityHref = await page.getByRole('link', { name: '筛选此项目的动态', exact: true }).getAttribute('href')
  const allActivityUrl = new URL(allActivityHref, baseUrl)
  assert.equal(allActivityUrl.pathname, '/workspace/project-activity')
  assert.equal(allActivityUrl.searchParams.get('projectId'), project.projectId)
  assert.equal(allActivityUrl.searchParams.get('range'), 'all', '最近 10 条之外保留全部历史查询入口')
  const timelineActors = timelineTrack.getByTestId('project-activity-actor')
  assert.equal(await timelineActors.count(), 10, '每个时间线节点都显示操作人')
  assert.equal(await timelineActors.first().innerText(), '操作人 1')
  assert.equal(await timelineActors.first().getAttribute('title'), null, '操作人不显示悬停标题')
  assert.equal(await timelineActors.last().innerText(), '—', '无操作人姓名的历史动态显示占位符')
  const firstAction = await timelineTrack.getByTestId('project-activity-item').first().locator('p').first().boundingBox()
  const firstActor = await timelineActors.first().boundingBox()
  assert.ok(firstAction && firstActor && firstActor.y >= firstAction.y + firstAction.height, '操作人位于操作内容下一行')
  const timelineSize = await timelineTrack.evaluate(element => ({
    clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, maxWidth: getComputedStyle(element).maxWidth,
  }))
  assert.notEqual(timelineSize.maxWidth, 'none', '时间线轨道设置最大宽度')
  assert.ok(timelineSize.scrollWidth > timelineSize.clientWidth, '10 个节点超出最大宽度时在轨道内部滚动')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, '时间线不得撑宽页面')
  await timelineTrack.hover()
  await page.mouse.wheel(0, 240)
  await page.waitForFunction(() => {
    const track = document.querySelector('[data-testid="project-activity-timeline-track"]')
    return track && track.scrollLeft > 0
  })
  const timelineToggle = page.getByTestId('project-activity-toggle')
  const timelineToggleIcon = page.getByTestId('project-activity-toggle-icon')
  assert.equal(await timelineToggle.innerText(), '', '时间线隐藏按钮仅显示三角形')
  assert.equal(await timelineToggle.getAttribute('aria-label'), '隐藏项目时间线')
  const expandedIconTransform = await timelineToggleIcon.evaluate(element => getComputedStyle(element).transform)
  await timelineToggle.click()
  await timelineTrack.waitFor({ state: 'hidden' })
  assert.equal(await timelineToggle.getAttribute('aria-label'), '显示项目时间线', '隐藏后按钮提供恢复显示入口')
  assert.equal(await timelineToggle.getAttribute('aria-expanded'), 'false')
  const hiddenIconTransform = await timelineToggleIcon.evaluate(element => getComputedStyle(element).transform)
  assert.notEqual(hiddenIconTransform, expandedIconTransform, '隐藏和显示状态的三角形角度不同')
  await timelineToggle.click()
  await timelineTrack.waitFor({ state: 'visible' })
  assert.equal(await timelineToggle.getAttribute('aria-label'), '隐藏项目时间线')
  assert.equal(await timelineToggle.getAttribute('aria-expanded'), 'true')
  assert.equal(await timelineToggleIcon.evaluate(element => getComputedStyle(element).transform), expandedIconTransform)

  const cover = page.getByTestId('project-overview-fixed-image')
  const coverInput = page.getByTestId('project-reference-image-input')
  const coverButton = page.getByTestId('project-reference-image-upload')
  await page.waitForFunction(() => document.querySelector('[data-testid="project-overview-fixed-image"]')?.naturalWidth === 865)
  assert.equal(await coverButton.getAttribute('aria-label'), '上传项目参考图')
  assert.ok(coverReadUserIds.includes('MOCK-USER'), '参考图读取携带当前账号身份头')
  await coverInput.setInputFiles({ name: 'cover.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
  await page.getByRole('alert').filter({ hasText: '仅支持上传 JPG、PNG 格式的图片' }).waitFor()
  assert.equal(coverUploads.length, 0, '非法格式不得提交参考图上传')

  failNextCoverUpload = true
  await coverInput.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: coverImage })
  await page.getByRole('alert').filter({ hasText: '模拟封面保存失败' }).waitFor()
  assert.equal(await cover.evaluate(image => image.naturalWidth), 865, '上传失败保留默认参考图')
  await coverInput.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: coverImage })
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="project-overview-fixed-image"]')
    return image?.naturalWidth === 1 && image.src.startsWith('blob:')
  })
  assert.equal(await coverButton.getAttribute('aria-label'), '更换项目参考图')
  assert.equal(coverUploads.length, 2, '失败后可重新提交参考图')
  assert.match(coverUploads[0].contentType, /^multipart\/form-data; boundary=/)
  assert.match(coverUploads[1].body, /filename="cover\.png"/)

  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('[data-testid="project-overview-fixed-image"]')?.naturalWidth === 1)
  failCoverRead = true
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('alert').filter({ hasText: '项目参考图读取失败，请稍后重试' }).waitFor()
  assert.equal(await cover.evaluate(image => image.naturalWidth), 865, '读取失败显示默认图并给出明确错误')
  failCoverRead = false
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('[data-testid="project-overview-fixed-image"]')?.naturalWidth === 1)

  const overviewUrl = page.url()
  const pageDropTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['mock image'], '7.png', { type: 'image/png' }))
    return transfer
  })
  const planningHeading = page.getByRole('heading', { name: '空间规划', exact: true })
  const pageDropOverlay = page.getByTestId('floor-drawing-page-drop-overlay')
  await planningHeading.dispatchEvent('dragenter', { dataTransfer: pageDropTransfer })
  await pageDropOverlay.waitFor()
  await planningHeading.dispatchEvent('dragleave', { dataTransfer: pageDropTransfer })
  await pageDropOverlay.waitFor({ state: 'hidden' })
  await planningHeading.dispatchEvent('dragenter', { dataTransfer: pageDropTransfer })
  await planningHeading.dispatchEvent('dragover', { dataTransfer: pageDropTransfer })
  await pageDropOverlay.waitFor()
  await planningHeading.dispatchEvent('drop', { dataTransfer: pageDropTransfer })
  await pageDropTransfer.dispose()
  await pageDropOverlay.waitFor({ state: 'hidden' })
  await page.getByTestId('floor-drawing-upload-entry').getByText('7.png', { exact: true }).waitFor()
  await page.waitForTimeout(1100)
  assert.equal(analysisSequence, 0, '总览上传图纸完成后不得自动识别')
  await page.getByTestId('overview-recognize-drawing').click()
  await page.getByTestId('recognition-progress').waitFor()
  assert.equal(analysisSequence, 1, '从总览空白区域拖入图纸并点击识别后只创建一个识别任务')
  assert.equal(analysisSources.get(activeAnalysisId), '7.png', '总览页面拖放复用当前楼层上传与识别流程')
  assert.equal(await page.getByText('手动画图 / 图纸与绘图', { exact: true }).count(), 0, '上传按钮下方不再显示手动画图入口')
  const gap = await page.evaluate(() => {
    const button = document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getBoundingClientRect()
    const bar = document.querySelector('[data-testid="recognition-progress"]')?.getBoundingClientRect()
    return button && bar ? bar.top - button.bottom : null
  })
  assert.ok(gap !== null && Math.abs(gap) <= 1, `进度条应紧贴上传按钮，实际间距 ${gap}`)
  assert.equal(await page.getByTestId('recognition-progress').innerText(), '', '进度条区域不显示文字')
  await page.getByTestId('overview-recognition-stage').filter({ hasText: '正在识别空间' }).waitFor()
  const uploadButtonText = await page.getByTestId('floor-drawing-upload-entry').innerText()
  assert.match(uploadButtonText, /正在识别\s*\n?\s*正在识别空间\s*\d+%/, '识别中按钮应显示当前阶段与百分比')
  assert.match(await page.getByTestId('overview-recognition-percent').innerText(), /^\d+%$/)
  assert.equal(await page.getByText('识别流程', { exact: true }).count(), 0, '总览不显示识别说明文字')
  complete = true
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.some(zone => zone.name === '新办公区')
  })
  assert.equal(page.url(), overviewUrl, '自动应用后停留在项目总览')
  assert.equal(await page.getByRole('button', { name: '应用识别结果', exact: true }).count(), 0, '总览不显示应用识别结果按钮')
  assert.equal(await page.getByRole('button', { name: '识别图纸', exact: true }).count(), 1, '总览上传按钮下方显示识别图纸按钮')
  const uploadAside = page.getByRole('complementary', { name: '楼层图纸上传' })
  assert.equal(await uploadAside.getByText('识别空间', { exact: true }).count(), 1, '仅空间列表显示识别空间标题，上传面板不显示识别结果统计')
  const uploadEntryAfterRecognition = page.getByTestId('floor-drawing-upload-entry')
  assert.equal(await uploadEntryAfterRecognition.getAttribute('data-drawing-name'), '7.png', '识别成功后按钮对应当前图纸')
  await uploadEntryAfterRecognition.getByTestId('floor-drawing-upload-background').waitFor()
  assert.equal(await uploadEntryAfterRecognition.getByTestId('overview-current-drawing-name').count(), 0,
    '有识别预览背景图时按钮只显示背景图')
  assert.equal(await uploadAside.getByTestId('design-space-switcher').count(), 0, '上传栏不再使用 DesignSpaceSwitcher')
  const spaceSwitcher = uploadAside.locator('.review-room-list')
  const spaceButton = spaceSwitcher.getByRole('button', { name: '选择空间 新办公区', exact: true })
  await spaceButton.waitFor()
  assert.equal(await spaceSwitcher.getByRole('button', { name: '删除空间 新办公区', exact: true }).count(), 1, '有编辑权限时空间列表保留删除入口')
  const switcherTop = await spaceSwitcher.boundingBox()
  const uploadBottom = await uploadAside.getByTestId('floor-drawing-upload-entry').boundingBox()
  assert.ok(switcherTop && uploadBottom && switcherTop.y >= uploadBottom.y + uploadBottom.height - 1, '空间列表应位于楼层图纸上传按钮下方')

  const roomTable = page.getByRole('table', { name: '当前楼层房间进度' })
  const roomRows = roomTable.locator('tbody tr')
  const filterPanel = page.getByTestId('zone-table-filter-panel')
  await roomTable.getByText('已确认|Plan B', { exact: true }).waitFor()
  assert.deepEqual((await roomTable.getByTestId('overview-zone-plan').allTextContents()).map(text => text.replace(/\u00a0/g, ' ')),
    ['Plan A', 'Plan A | Plan B'], '方案列按 Plan A / Plan A | Plan B 显示当前楼层各空间方案')
  assert.equal(await roomRows.count(), 2, '筛选前显示全部空间')

  const nameFilterTrigger = page.getByTestId('filter-room-name')
  await nameFilterTrigger.click()
  const nameFilterInput = page.getByTestId('room-name-filter-input')
  await nameFilterInput.fill('议室')
  assert.equal(await roomRows.count(), 1, '房间名称输入变化时立即筛选')
  assert.match(await roomRows.first().innerText(), /会议室 B/, '名称片段应模糊匹配房间')
  await nameFilterInput.press('Escape')
  await filterPanel.waitFor({ state: 'hidden' })
  assert.equal(await nameFilterTrigger.evaluate(element => element === document.activeElement), true, 'Esc 关闭后焦点返回筛选按钮')
  assert.equal(await roomRows.count(), 1, '关闭浮层后保留名称筛选')
  await nameFilterTrigger.click()
  assert.equal(await nameFilterInput.inputValue(), '议室', '重新打开后保留搜索关键词')
  await nameFilterInput.fill('')
  assert.equal(await roomRows.count(), 2, '清空关键词后恢复全部空间')
  await nameFilterInput.fill('不存在的空间')
  await page.getByText('未找到符合当前筛选条件的空间', { exact: true }).waitFor()
  await page.getByTestId('clear-zone-filters').click()
  assert.equal(await roomRows.count(), 2, '无结果状态可一键清除筛选')

  const categoryFilterTrigger = page.getByTestId('filter-space-category')
  await categoryFilterTrigger.click()
  assert.deepEqual((await filterPanel.getByTestId('zone-filter-option').allTextContents()).map(text => text.trim()),
    ['全部空间用途', '开放办公区', '会议室'], '用途选项来自当前表格且不重复')
  await filterPanel.getByRole('button', { name: '会议室', exact: true }).click()
  assert.equal(await roomRows.count(), 1, '选择用途后仅显示该用途空间')
  assert.match(await roomRows.first().innerText(), /会议室 B/)
  await categoryFilterTrigger.click()
  await filterPanel.getByRole('button', { name: '全部空间用途', exact: true }).click()
  assert.equal(await roomRows.count(), 2, '选择全部用途后恢复全部空间')

  const planFilterTrigger = page.getByTestId('filter-plan')
  await planFilterTrigger.click()
  assert.deepEqual((await filterPanel.getByTestId('zone-filter-option').allTextContents()).map(text => text.trim()),
    ['全部方案', 'Plan A', 'Plan A | Plan B'], '方案选项来自当前表格且不重复')
  await filterPanel.getByRole('button', { name: 'Plan A | Plan B', exact: true }).click()
  assert.equal(await roomRows.count(), 1, '选择方案后仅显示对应空间')
  assert.match(await roomRows.first().innerText(), /会议室 B/)
  await planFilterTrigger.click()
  await filterPanel.getByRole('button', { name: '全部方案', exact: true }).click()
  assert.equal(await roomRows.count(), 2, '选择全部方案后恢复全部空间')

  const statusFilterTrigger = page.getByTestId('filter-confirm-status')
  await statusFilterTrigger.click()
  assert.deepEqual((await filterPanel.getByTestId('zone-filter-option').allTextContents()).map(text => text.trim()),
    ['全部确认状态', '待确认', '已确认|Plan B'], '确认状态选项来自当前表格且不重复，未确认 Plan A 不得误标已确认')
  await filterPanel.getByRole('button', { name: '已确认|Plan B', exact: true }).click()
  assert.equal(await roomRows.count(), 1, '选择确认状态后仅显示对应空间')
  assert.match(await roomRows.first().innerText(), /会议室 B/)
  await statusFilterTrigger.click()
  await filterPanel.getByRole('button', { name: '待确认', exact: true }).click()
  assert.equal(await roomRows.count(), 1)
  assert.match(await roomRows.first().innerText(), /新办公区/)
  await statusFilterTrigger.click()
  await filterPanel.getByRole('button', { name: '全部确认状态', exact: true }).click()
  assert.equal(await roomRows.count(), 2, '选择全部状态后恢复全部空间')
  await categoryFilterTrigger.click()
  await page.getByRole('heading', { name: '空间规划', exact: true }).click()
  await filterPanel.waitFor({ state: 'hidden' })

  const zonesBeforeReplacement = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.stringify(store.zones)
  })
  const buttonDropTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['replacement image'], 'replacement.png', { type: 'image/png' }))
    return transfer
  })
  const postsBeforeButtonDrop = analysisSequence
  await page.getByTestId('floor-drawing-upload-entry').dispatchEvent('drop', { dataTransfer: buttonDropTransfer })
  await buttonDropTransfer.dispose()
  await page.getByTestId('floor-drawing-upload-entry').getByText('replacement.png', { exact: true }).waitFor()
  assert.equal(analysisSequence, postsBeforeButtonDrop, '替换图纸上传完成后不自动识别')
  await page.getByTestId('overview-recognize-drawing').click()
  const overwriteDialog = page.getByTestId('overwrite-zones-dialog')
  await overwriteDialog.waitFor()
  assert.match(await overwriteDialog.innerText(), /当前画布上已有空间，是否替换本楼层的画布空间和待画空间/)
  assert.equal(analysisSequence, postsBeforeButtonDrop, '已有空间时识别开始前先确认覆盖，不创建识别任务')
  assert.equal(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.stringify(store.zones)
  }), zonesBeforeReplacement, '识别开始前不得改动已有空间编辑')
  await page.getByTestId('overwrite-zones-cancel').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  assert.equal(analysisSequence, postsBeforeButtonDrop, '取消覆盖不开始识别任务')
  assert.equal(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.stringify(store.zones)
  }), zonesBeforeReplacement, '取消覆盖不得改动已有空间')
  assert.equal(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.files[0]?.analysisId || ''
  }), '', '取消覆盖不登记本次识别结果')

  await spaceButton.click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === 'OFFICE-PROJECT-001' && !url.searchParams.has('zoneId'), { timeout: 10000 })
  const canvasRoomList = page.locator('.space-review .review-room-list')
  await canvasRoomList.getByRole('button', { name: '选择空间 新办公区', exact: true }).waitFor()
  assert.equal(await canvasRoomList.getByRole('button', { name: '选择空间 新办公区', exact: true }).getAttribute('aria-pressed'), 'true', '跳转画布后选中来源列表的空间')
  assert.equal(await canvasRoomList.getByRole('button', { name: '选择空间 会议室 B', exact: true }).count(), 1, '跳转画布后其他空间仍然可见')
  assert.equal(await page.locator('.space-review [data-layer="design"] > g').count(), 2, '跳转画布后画布保留整层空间')
  assert.equal(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.stringify(store.zones)
  }), zonesBeforeReplacement, '进入和返回画布也不得恢复导入未应用的新识别结果')

  await page.goto(overviewUrl, { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await page.getByTestId('project-overview-drawing').count(), 0, '总览不再显示当前楼层图纸卡片')
  const postsBeforePdf = analysisSequence
  complete = false
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'overview.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-overview') })
  const pdfControls = page.getByTestId('overview-pdf-page-controls')
  await pdfControls.waitFor()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.files[0]?.name === 'overview.pdf' && !store.files[0]?.analysisId
  })
  await page.waitForTimeout(1100)
  assert.equal(analysisSequence, postsBeforePdf, '总览选择 PDF 后不得按默认第一页自动识别')
  await page.getByLabel('overview.pdf 识别页码').fill('3')
  failRecognitionReads = true
  await pdfControls.getByRole('button', { name: '确认页码并识别', exact: true }).click()
  await overwriteDialog.waitFor()
  assert.equal(analysisSequence, postsBeforePdf, 'PDF 已有空间时确认覆盖前不创建识别任务')
  await page.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await page.getByRole('alert').filter({ hasText: '可继续查询，无需重新识别' }).waitFor()
  const resumeRecognition = page.getByTestId('resume-recognition-tracking')
  await resumeRecognition.waitFor()
  const pdfAnalysisId = activeAnalysisId
  assert.equal(analysisSequence, postsBeforePdf + 1)
  assert.match(analysisRequests.at(-1).body, /name="pageNumber"\r\n\r\n3/, '总览 PDF 使用用户确认的页码')
  failRecognitionReads = false
  await resumeRecognition.click()
  await page.getByTestId('recognition-progress').waitFor()
  assert.equal(analysisSequence, postsBeforePdf + 1, '查询失败后续查同一任务，不重新识别')
  assert.equal(activeAnalysisId, pdfAnalysisId)

  // 识别进行中进入画布页必须显示识别状态，不得渲染旧画布或改动已有空间。
  await page.goto(baseUrl + '/canvas?floorId=OFFICE-PROJECT-001', { waitUntil: 'domcontentloaded' })
  await page.getByTestId('drawing-entry').waitFor()
  await page.getByTestId('recognition-progress').waitFor()
  assert.match(await page.getByTestId('drawing-entry').innerText(), /overview\.pdf/, '画布页识别状态显示当前图纸')
  assert.equal(await page.locator('.space-review').count(), 0, '识别进行中画布页不得显示画布')
  assert.equal(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.stringify(store.zones)
  }), zonesBeforeReplacement, '画布页识别状态不改变已有空间')

  await page.goto(overviewUrl, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.getByTestId('recognition-progress').waitFor()
  const overwriteResponse = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
  complete = true
  await overwriteResponse
  await page.waitForFunction(id => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.length === 2 && store.zones.every(zone => zone.sourceAnalysisId === id)
  }, pdfAnalysisId)
  assert.equal(await overwriteDialog.count(), 0, '已确认覆盖后识别完成直接应用，不再重复弹窗')
  const pdfTransactions = cartTransactions.filter(request => request.canvas.files[0].analysisId === pdfAnalysisId)
  assert.equal(pdfTransactions.length, 1, '清空覆盖只提交一次画布与选品事务')
  const clearedRequest = pdfTransactions[0]
  assert.equal(clearedRequest.canvas.mode, 'overview')
  assert.deepEqual(clearedRequest.cart, [], '清空覆盖需同时删除购物车内容')
  assert.equal(clearedRequest.canvas.objects.filter(object => object.kind !== 'zone').length, 0,
    '清空覆盖请求不得残留旧家具或空间内容')
  const clearedState = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({
      objects: store.objects, cart: store.cart, zones: store.zones.map(zone => zone.id),
    }))
  })
  assert.deepEqual(clearedState.cart, [], '清空后购物车为空')
  assert.equal(clearedState.objects.some(object => object.kind === 'furniture'), false, '清空后家具已删除')
  assert.ok(clearedState.objects.every(object => object.kind === 'zone' && object.sourceAnalysisId === pdfAnalysisId),
    '清空后应用最新识别结果生成的空间')
  assert.ok(clearedState.objects.every(object => !object.layoutRegions?.length && !object.facilities?.length),
    '清空后空间内的泡泡图与设施已删除')
  assert.deepEqual(clearedState.zones.sort(), ['ROOM-1', 'ROOM-2'])

  const floorNavigation = page.getByRole('navigation', { name: '项目总览楼层' })
  await page.getByRole('button', { name: '新增楼层', exact: true }).click()
  const floorNameInput = page.getByRole('textbox', { name: '编辑楼层名称', exact: true })
  await floorNameInput.waitFor()
  assert.deepEqual(floorCreates, ['2F'], '总览新增楼层使用不重复的默认名称')
  await floorNameInput.fill('二层')
  await floorNameInput.press('Enter')
  await floorNavigation.getByRole('link', { name: '二层', exact: true }).waitFor()
  assert.deepEqual(floorRenames, ['二层'])
  await floorNavigation.getByRole('link', { name: '默认楼层', exact: true }).dblclick()
  await floorNameInput.fill('不保存的名称')
  await floorNameInput.press('Escape')
  assert.deepEqual(floorRenames, ['二层'], 'Esc 取消总览楼层改名')
  await floorNavigation.getByRole('link', { name: '默认楼层', exact: true }).dblclick()
  await floorNameInput.fill('主楼层')
  await floorNameInput.press('Enter')
  await floorNavigation.getByRole('link', { name: '主楼层', exact: true }).waitFor()
  assert.deepEqual(floorRenames, ['二层', '主楼层'], '总览双击楼层可保存新名称')

  complete = false
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'switch.png', mimeType: 'image/png', buffer: Buffer.from('switch image') })
  await page.getByTestId('floor-drawing-upload-entry').getByText('switch.png', { exact: true }).waitFor()
  await page.getByTestId('overview-recognize-drawing').click()
  await overwriteDialog.waitFor()
  const switchingAnalysisId = `OVERVIEW-${analysisSequence + 1}`
  let releaseOldRead
  delayedAnalysisRead = {
    id: switchingAnalysisId,
    gate: new Promise(resolve => { releaseOldRead = resolve }),
  }
  const switchAnalyzeResponse = page.waitForResponse(result => new URL(result.url()).pathname === '/api/v1/floor-plan/analyze')
  const switchFloorPlanRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/' + switchingAnalysisId)
  await page.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await switchAnalyzeResponse
  await page.getByTestId('recognition-progress').waitFor()
  assert.equal(activeAnalysisId, switchingAnalysisId)
  await switchFloorPlanRequest
  await floorNavigation.getByRole('link', { name: '二层', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === 'OFFICE-PROJECT-002')
  await page.getByTestId('project-bench-overview').waitFor()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.workspaceId === 'OFFICE-PROJECT-002'
  })
  assert.equal(await page.getByTestId('recognition-progress').count(), 0, '切层清除旧楼层识别进度')
  assert.equal(await page.getByTestId('resume-recognition-tracking').count(), 0, '新楼层不显示旧任务续查入口')
  assert.deepEqual(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { files: store.files.length, zones: store.zones.length }
  }), { files: 0, zones: 0 }, '旧楼层图纸和空间不得进入新楼层')
  releaseOldRead()
  delayedAnalysisRead = undefined
  assert.equal(await page.getByTestId('floor-drawing-upload-background').count(), 0, '切换到空楼层后不残留旧楼层图纸背景图')
  const readsAfterSwitch = recognitionReadIds.length
  await page.waitForTimeout(1100)
  assert.equal(recognitionReadIds.length, readsAfterSwitch, '切层后旧任务不继续轮询')

  // 删除楼层平面图：无图纸隐藏、有图纸显示在识别按钮下方；确认后原子清空空间/内容/选品与图纸。
  const secondFloorId = 'OFFICE-PROJECT-002'
  assert.equal(await page.getByTestId('overview-delete-drawing').count(), 0, '无平面图时隐藏删除按钮')
  assert.equal(await page.getByTestId('overview-recognize-drawing').count(), 0, '无平面图时隐藏识别图纸按钮')
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({
    name: 'to-delete.png', mimeType: 'image/png', buffer: Buffer.from('drawing to delete'),
  })
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.files[0]?.name === 'to-delete.png' && store.syncState === 'saved'
  })
  await page.getByTestId('overview-delete-drawing').waitFor()
  const recognizeBox = await page.getByTestId('overview-recognize-drawing').boundingBox()
  const deleteBox = await page.getByTestId('overview-delete-drawing').boundingBox()
  assert.ok(recognizeBox && deleteBox && deleteBox.y >= recognizeBox.y + recognizeBox.height - 1, '删除按钮位于识别图纸按钮下方')

  const seedCanvas = canvases.get(secondFloorId)
  const deleteZonesSeed = [
    { id: 'DEL-Z1', kind: 'zone', name: '待删空间A', zoneType: 'OPEN_OFFICE', x: 0, y: 0, w: 4000, h: 3000,
      polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], reviewUnit: 'mm', mmPerSourceUnit: 1 },
    { id: 'DEL-Z2', kind: 'zone', name: '待删空间B', zoneType: 'MEETING_ROOM', x: 5000, y: 0, w: 3000, h: 3000,
      polygon: [[5000, 0], [8000, 0], [8000, 3000], [5000, 3000]], reviewUnit: 'mm', mmPerSourceUnit: 1 },
    { id: 'DEL-F1', kind: 'furniture', zoneId: 'DEL-Z1', name: '办公桌', x: 200, y: 200, w: 1200, h: 600,
      productId: 'P1', productSelection: { cartLineId: 'DEL-C1', product: { id: 'P1', rspuId: 'R1' } } },
    { id: 'DEL-NOTE', kind: 'note', x: 9000, y: 0, w: 1000, h: 500, text: '楼层公共备注' },
  ]
  const nextSeedVersion = String(++canvasSequence)
  canvases.set(secondFloorId, { ...seedCanvas, objects: deleteZonesSeed, blank: false, mode: 'overview', designZoneId: null,
    revision: seedCanvas.revision + 1, canvasVersion: nextSeedVersion, schemeToken: 'seeded-scheme-1' })
  carts.set(secondFloorId, [
    { lineId: 'DEL-C1', projectId: secondFloorId, zoneId: 'DEL-Z1', zoneName: '待删空间A', productId: 'P1', qty: 1 },
    { lineId: 'DEL-C2', projectId: secondFloorId, zoneId: 'DEL-Z2', zoneName: '待删空间B', productId: 'P2', qty: 3 },
  ])
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.length === 2 && store.cart.length === 2 && store.files[0]?.name === 'to-delete.png'
  })
  await page.getByTestId('overview-delete-drawing').waitFor()

  const editPermissions = project.leader.permissions
  project.leader.permissions = ['READ']
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await page.getByTestId('overview-delete-drawing').count(), 0, '只读成员不显示删除楼层平面图按钮')
  project.leader.permissions = editPermissions
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('overview-delete-drawing').waitFor()

  const txBeforeCancel = cartTransactions.length
  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  assert.equal(await page.getByTestId('overview-open-canvas-edit').isDisabled(), true, '删除弹窗打开时禁用固定空间编辑入口')
  await page.getByTestId('delete-drawing-cancel').click()
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })
  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  await page.getByTestId('delete-drawing-dialog').getByRole('button', { name: '关闭' }).click()
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })
  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  await page.getByTestId('delete-drawing-dialog').click({ position: { x: 8, y: 8 } })
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })
  assert.equal(cartTransactions.length, txBeforeCancel, '取消、关闭、遮罩点击删除均不提交画布事务')
  assert.equal(await page.getByTestId('overview-delete-drawing').count(), 1, '取消后保留删除按钮与图纸')

  await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.updateObject('DEL-Z2', { locked: true })
    await store.flushPendingCanvasSave()
  })
  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-locked-hint').waitFor()
  assert.equal(await page.getByTestId('delete-drawing-confirm').isDisabled(), true, '存在锁定空间时禁用确认删除')
  await page.keyboard.press('Escape')
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })
  await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.updateObject('DEL-Z2', { locked: false })
    await store.flushPendingCanvasSave()
  })
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.zones.some(zone => zone.locked) && store.syncState === 'saved'
  })

  // 远端图纸已被替换或远端存在锁定空间（本地未锁定）时拒绝误删，且不发送事务。
  const originalRemoteFiles = structuredClone(canvases.get(secondFloorId).files)
  const originalRemoteObjects = structuredClone(canvases.get(secondFloorId).objects)
  const txBeforeGuards = cartTransactions.length
  canvases.get(secondFloorId).files = [{ ...originalRemoteFiles[0], drawingId: 'DRAW-REPLACED' }]
  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  await page.getByTestId('delete-drawing-confirm').click()
  await page.getByTestId('delete-drawing-error').filter({ hasText: '当前图纸已变更或已被删除' }).waitFor()
  assert.equal(cartTransactions.length, txBeforeGuards, '远端图纸变更时不发送删除事务')
  await page.getByTestId('delete-drawing-cancel').click()
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })
  canvases.get(secondFloorId).files = originalRemoteFiles

  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  const existingRoom = originalRemoteObjects.find(object => object.kind === 'zone')
  canvases.get(secondFloorId).objects = [...originalRemoteObjects, { ...existingRoom, id: 'NEW-REMOTE-ZONE', name: '同事刚保存的房间' }]
  await page.getByTestId('delete-drawing-confirm').click()
  await page.getByTestId('delete-drawing-error').filter({ hasText: '画布已被其他成员修改' }).waitFor()
  assert.equal(cartTransactions.length, txBeforeGuards, '弹窗未授权删除同事新增空间')
  await page.getByTestId('delete-drawing-cancel').click()
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })

  canvases.set(secondFloorId, {
    ...canvases.get(secondFloorId),
    objects: originalRemoteObjects.map(object => object.id === 'DEL-Z2' ? { ...object, locked: true } : object),
  })
  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  assert.equal(await page.getByTestId('delete-drawing-confirm').isEnabled(), true, '仅远端锁定空间时弹窗本地预检不拦截')
  await page.getByTestId('delete-drawing-confirm').click()
  await page.getByTestId('delete-drawing-error').filter({ hasText: '存在已锁定空间' }).waitFor()
  assert.equal(cartTransactions.length, txBeforeGuards, '远端锁定空间拒绝时不发送删除事务')
  assert.equal(await page.getByTestId('overview-delete-drawing').count(), 1)
  await page.getByTestId('delete-drawing-cancel').click()
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })
  canvases.set(secondFloorId, { ...canvases.get(secondFloorId), objects: originalRemoteObjects })

  failNextCartTransaction = true
  await page.getByTestId('overview-delete-drawing').click()
  const failedTxResponse = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
  await page.getByTestId('delete-drawing-confirm').click()
  assert.equal((await failedTxResponse).status(), 409)
  await page.getByTestId('delete-drawing-error').waitFor()
  assert.equal(await page.getByTestId('overview-delete-drawing').count(), 1, '删除失败保留图纸与删除按钮')
  assert.deepEqual(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { zones: store.zones.length, files: store.files.length, cart: store.cart.length }
  }), { zones: 2, files: 1, cart: 2 }, '删除失败保留原空间、图纸与选品')
  await page.getByTestId('delete-drawing-cancel').click()
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })

  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  const deleteTxResponse = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
  await page.getByTestId('delete-drawing-confirm').click()
  assert.equal((await deleteTxResponse).status(), 200)
  await page.getByTestId('delete-drawing-dialog').waitFor({ state: 'hidden' })
  await page.getByTestId('overview-delete-drawing').waitFor({ state: 'detached' })
  assert.equal(await page.getByTestId('overview-recognize-drawing').count(), 0, '删除图纸后识别图纸按钮隐藏')
  const deleteRequest = cartTransactions.at(-1)
  assert.deepEqual(deleteRequest.canvas.files, [], '删除事务清空图纸文件')
  assert.equal(deleteRequest.canvas.mode, 'overview')
  assert.equal(deleteRequest.canvas.designZoneId, null)
  assert.equal(deleteRequest.canvas.blank, true, '删除清空后画布标记为空白态')
  assert.ok(deleteRequest.canvas.objects.every(object => object.kind !== 'zone' && object.kind !== 'furniture'
    && object.zoneId !== 'DEL-Z1' && object.zoneId !== 'DEL-Z2'), '删除事务移除全部空间及空间内容')
  assert.ok(deleteRequest.canvas.objects.some(object => object.id === 'DEL-NOTE'), '删除事务保留无 zoneId 的楼层级公共备注')
  assert.ok(deleteRequest.cart.every(row => row.zoneId !== 'DEL-Z1' && row.zoneId !== 'DEL-Z2'), '删除事务移除空间对应购物车商品')
  assert.deepEqual(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return {
      zones: store.zones.length, files: store.files.length, cartZoneRows: store.cart.filter(row => row.zoneId).length,
      floorPlan: store.floorPlan, mode: store.canvasMode, objectIds: store.objects.map(object => object.id), blank: store.blank,
    }
  }), { zones: 0, files: 0, cartZoneRows: 0, floorPlan: null, mode: 'overview', objectIds: ['DEL-NOTE'], blank: true })
  assert.equal(await page.getByTestId('floor-drawing-upload-background').count(), 0, '删除后上传卡片不残留旧图纸背景')
  assert.equal(await page.locator('p.preview-message').filter({ hasText: '当前楼层暂无空间。' }).count(), 1, '删除后空间区域显示空状态')
  const remainingRawFiles = await page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('rsdp-office-files')
    request.onerror = () => resolve(-1)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('floorFiles', 'readonly')
      const keys = tx.objectStore('floorFiles').getAllKeys()
      keys.onsuccess = () => {
        db.close()
        resolve(keys.result.filter(key => String(key).includes('OFFICE-PROJECT-002:to-delete.png')).length)
      }
    }
  }))
  assert.equal(remainingRawFiles, 0, '当前楼层原图缓存已删除')

  // 撤销一次恢复空间、选品与图纸绑定，并验证原图已写入备份表及撤销跨刷新持久化。
  const backupBlobs = await page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('rsdp-office-files')
    request.onerror = () => resolve([])
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('floorFileBackups', 'readonly')
      const all = tx.objectStore('floorFileBackups').getAll()
      all.onsuccess = () => {
        db.close()
        resolve(all.result.filter(record => record.floorId === 'OFFICE-PROJECT-002' && record.name === 'to-delete.png')
          .map(record => record.blob?.size ?? 0))
      }
    }
  }))
  assert.ok(backupBlobs.some(size => size > 0), '删除后原图已备份到 floorFileBackups 供撤销回读')
  const undoTxResponse = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.undo()
  })
  assert.equal((await undoTxResponse).status(), 200, '撤销删除提交一次原子事务恢复')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.files.length === 1 && store.zones.length === 2 && store.canvasCartBusy === false
  })
  assert.equal(canvases.get(secondFloorId).files[0]?.name, 'to-delete.png', '撤销事务恢复远端图纸文件记录')
  const afterUndoDelete = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { fileName: store.files[0]?.name, zones: store.zones.length, qty: store.cart.reduce((sum, row) => sum + row.qty, 0) }
  })
  assert.deepEqual(afterUndoDelete, { fileName: 'to-delete.png', zones: 2, qty: 4 }, '撤销恢复图纸、全部空间与空间选品数量')
  await page.getByTestId('overview-delete-drawing').waitFor()

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  assert.deepEqual(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { files: store.files.length, zones: store.zones.length, noteKept: store.objects.some(object => object.id === 'DEL-NOTE') }
  }), { files: 1, zones: 2, noteKept: true }, '撤销后刷新仍保持恢复的图纸与空间')

  // 再次删除后验证刷新跨会话保持空态。
  await page.getByTestId('overview-delete-drawing').click()
  await page.getByTestId('delete-drawing-dialog').waitFor()
  const secondDeleteTx = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
  await page.getByTestId('delete-drawing-confirm').click()
  assert.equal((await secondDeleteTx).status(), 200)
  await page.getByTestId('overview-delete-drawing').waitFor({ state: 'detached' })

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await page.getByTestId('overview-delete-drawing').count(), 0, '刷新后仍保持无图纸且隐藏删除按钮')
  assert.deepEqual(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { files: store.files.length, zones: store.zones.length, floorPlan: store.floorPlan }
  }), { files: 0, zones: 0, floorPlan: null }, '刷新后远端与本地均无旧图纸和空间')

  await floorNavigation.getByRole('link', { name: '主楼层', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === 'OFFICE-PROJECT-001')
  await page.getByTestId('recognition-progress').waitFor()
  assert.equal(activeAnalysisId, switchingAnalysisId, '返回原楼层恢复同一识别任务')
  assert.equal(analysisSequence, postsBeforePdf + 2, 'PDF 与切层恢复均不得额外创建识别任务')
  assert.ok(recognitionReadIds.slice(readsAfterSwitch).includes(switchingAnalysisId), '返回原楼层后继续查询原任务')
  const secondFloor = 'OFFICE-PROJECT-002'
  await page.goto(baseUrl + '/workspace/project-bench?floorId=' + secondFloor)
  await page.waitForURL(url => url.pathname === '/workspace/project-bench'
    && url.searchParams.get('floorId') === secondFloor && url.searchParams.get('view') === 'overview')
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await page.getByTestId('drawing-workbench-floor').count(), 0, '旧图纸识别页已下线')
  assert.deepEqual(errors, [])
  console.log('项目总览上传 UI 通过：时间线横向翻阅与隐藏恢复；项目参考图上传/回读/失败；页面空白处与按钮拖放上传且不重复创建任务；图片上传后手动点击识别、PDF 确认页码与失败续查；已有空间识别前确认覆盖、取消不开始识别；识别中进入画布页只显示识别状态；清空覆盖删除旧内容并应用最新结果；删除楼层平面图按钮显隐/权限/位置、取消/关闭/遮罩/Esc、本地与远端锁定拦截、远端图纸变更拒绝、409 失败保留、确认清空并保留楼层备注、撤销恢复与跨刷新持久化；空间表格筛选与整层跳转；总览新增/改名楼层；识别中切层清理并返回续查；旧图纸地址重定向到总览。API 全部模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    const exited = once(app, 'exit')
    app.kill('SIGTERM')
    await exited
  }
}
