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
  const preview = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"/>').toString('base64')
  const activityItems = Array.from({ length: 10 }, (_, index) => ({
    id: index + 1, projectId: project.projectId, projectName: project.name, type: 'PROJECT_CREATED',
    actorName: index === 9 ? null : `操作人 ${index + 1}`, floorId: null, floorName: null, detail: null,
    occurredAt: new Date(Date.UTC(2026, 11, 15, 10, index)).toISOString(),
  }))
  const activityLimits = []
  let complete = false
  await context.route('**/api/v1/**', route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/project-activity') {
      if (!url.searchParams.get('projectId')) return respond({ items: [], nextCursor: null })
      activityLimits.push(url.searchParams.get('limit'))
      return respond({ items: activityItems, nextCursor: null })
    }
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === '/api/v1/office/floors/OFFICE-PROJECT-001/room-scheme') {
      const zoneId = new URL(route.request().url()).searchParams.get('zoneId')
      return respond(zoneId === 'ROOM-2'
        ? { activeSlot: 'A', alternativeSaved: true, confirmedSlot: 'B' }
        : { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    }
    if (path === '/api/v1/floor-plan/analyze') return respond({ analysisId: 'OVERVIEW-1' })
    if (path === '/api/v1/floor-plan/OVERVIEW-1') return respond({
      analysisId: 'OVERVIEW-1', sourceName: '7.png', status: complete ? 'awaiting_confirm' : 'analyzing', inputMode: 'image', previewUrl: preview,
      unitResolution: { canonicalUnit: 'mm', confirmed: true },
      rooms: complete ? [
        { roomId: 'ROOM-1', label: '新办公区', roomType: 'OPEN_OFFICE', polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], geometrySource: 'ai_vision' },
        { roomId: 'ROOM-2', label: '会议室 B', roomType: 'MEETING_ROOM', polygon: [[5000, 0], [8000, 0], [8000, 3000], [5000, 3000]], geometrySource: 'ai_vision' },
      ] : [],
      processing: { stage: complete ? 'DONE' : 'RECOGNIZING' },
    })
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
  const overviewUrl = page.url()
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: '7.png', mimeType: 'image/png', buffer: Buffer.from('mock image') })
  await page.getByTestId('recognition-progress').waitFor()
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
  assert.equal(await page.getByRole('button', { name: '识别图纸', exact: true }).count(), 0, '总览不显示识别图纸按钮')
  const uploadAside = page.getByRole('complementary', { name: '楼层图纸上传' })
  assert.equal(await uploadAside.getByText('识别空间', { exact: true }).count(), 1, '仅空间列表显示识别空间标题，上传面板不显示识别结果统计')
  assert.match(await page.getByTestId('floor-drawing-upload-entry').innerText(), /当前图纸\s*\n?\s*7\.png/, '识别成功后按钮显示当前图纸名称')
  const nameStyle = await page.getByTestId('overview-current-drawing-name').evaluate(element => ({
    maxWidth: getComputedStyle(element).maxWidth,
    textOverflow: getComputedStyle(element).textOverflow,
  }))
  assert.notEqual(nameStyle.maxWidth, 'none', '图纸文件名应有最大显示宽度')
  assert.equal(nameStyle.textOverflow, 'ellipsis', '过长的图纸文件名应截断显示')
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
  assert.deepEqual(await roomTable.getByTestId('overview-zone-plan').allTextContents(),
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
    ['全部确认状态', '已确认', '已确认|Plan B'], '确认状态选项来自当前表格且不重复')
  await filterPanel.getByRole('button', { name: '已确认|Plan B', exact: true }).click()
  assert.equal(await roomRows.count(), 1, '选择确认状态后仅显示对应空间')
  assert.match(await roomRows.first().innerText(), /会议室 B/)
  await statusFilterTrigger.click()
  await filterPanel.getByRole('button', { name: '已确认', exact: true }).click()
  assert.equal(await roomRows.count(), 1)
  assert.match(await roomRows.first().innerText(), /新办公区/)
  await statusFilterTrigger.click()
  await filterPanel.getByRole('button', { name: '全部确认状态', exact: true }).click()
  assert.equal(await roomRows.count(), 2, '选择全部状态后恢复全部空间')
  await categoryFilterTrigger.click()
  await page.getByRole('heading', { name: '空间规划', exact: true }).click()
  await filterPanel.waitFor({ state: 'hidden' })

  assert.deepEqual(errors, [])
  await spaceButton.click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === 'OFFICE-PROJECT-001' && !url.searchParams.has('zoneId'), { timeout: 10000 })
  const canvasRoomList = page.locator('.space-review .review-room-list')
  await canvasRoomList.getByRole('button', { name: '选择空间 新办公区', exact: true }).waitFor()
  assert.equal(await canvasRoomList.getByRole('button', { name: '选择空间 新办公区', exact: true }).getAttribute('aria-pressed'), 'true', '跳转画布后选中来源列表的空间')
  assert.equal(await canvasRoomList.getByRole('button', { name: '选择空间 会议室 B', exact: true }).count(), 1, '跳转画布后其他空间仍然可见')
  assert.equal(await page.locator('.space-review [data-layer="design"] > g').count(), 2, '跳转画布后画布保留整层空间')
  console.log('项目总览上传 UI 通过：时间线显示 10 个节点及逐节点操作人，限制最大宽度并支持滚轮横向翻阅、不同角度三角形隐藏与恢复显示；选图后自动识别并应用，停留在总览且不显示识别/应用按钮；空间表格支持名称即时搜索、分类与客户确认状态筛选、清除条件及浮层关闭；上传按钮下方空间列表可进入空间并保持整层可见。API 全部模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    const exited = once(app, 'exit')
    app.kill('SIGTERM')
    await exited
  }
}
