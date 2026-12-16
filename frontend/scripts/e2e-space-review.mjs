import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'
import { reviewFloorAnalysis } from './helpers/review-floor-mock.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const page = await context.newPage()
  const captureReview = async name => {
    if (process.env.SPACE_REVIEW_CAPTURE_DIR) await page.screenshot({ path: process.env.SPACE_REVIEW_CAPTURE_DIR + '/' + name + '.png', fullPage: true })
  }
  const errors = []
  const dialogs = []
  const profileRequests = []
  const reviewRequests = []
  const serverCart = new Map()
  context.on('request', request => {
    if (/^\/api\/v1\/office\/projects(?:\/[^/]+)?$/.test(new URL(request.url()).pathname)) profileRequests.push(request.url())
    if (request.method() === 'POST' && /\/review-confirm(?:-all)?$/.test(new URL(request.url()).pathname)) {
      reviewRequests.push(request.postDataJSON())
    }
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.dismiss() })
  const sourceSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="600"><rect width="1100" height="600" fill="white"/><path d="M100 100H700V500H100Z M750 100H1000V200H850V500H750Z" fill="none" stroke="black" stroke-width="4"/></svg>'
  const source = {
    analysisId: 'REVIEW-TEST', status: 'awaiting_confirm', sourceName: '平面图测试.png', inputMode: 'image',
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from(sourceSvg).toString('base64'),
    previewBounds: { minX: 0, minY: 0, maxX: 1100, maxY: 600 },
    unitResolution: { canonicalUnit: 'px', confirmed: false },
    rooms: [
      { roomId: 'TEST-ROOM', label: '测试会议室', roomType: 'MEETING_ROOM', polygon: [[100, 100], [700, 100], [700, 500], [100, 500]], geometrySource: 'ai_vision' },
      { roomId: 'TEST-L', label: 'L 形办公区', roomType: 'OPEN_OFFICE', polygon: [[750, 100], [1000, 100], [1000, 200], [850, 200], [850, 500], [750, 500]], geometrySource: 'ai_vision' },
    ],
  }
  const cadSource = {
    analysisId: 'CAD-TEST', status: 'awaiting_confirm', inputMode: 'cad', geometrySource: 'cad_geometry', sourceName: '坐标方向测试.dxf',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewBounds: { minX: 10000, minY: -5000, maxX: 20000, maxY: 5000 },
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 10000 10000"><rect width="10000" height="10000" fill="white"/><rect x="1000" y="1000" width="6000" height="4000" fill="none" stroke="black" stroke-width="40"/></svg>').toString('base64'),
    rooms: [{ roomId: 'CAD-ROOM', label: 'CAD 会议室', roomType: 'MEETING_ROOM', geometrySource: 'cad_geometry', polygon: [[11000, 4000], [17000, 4000], [17000, 0], [11000, 0]] }],
  }
  const correctedOutline = [[750, 100], [1000, 100], [1000, 250], [900, 250], [900, 500], [750, 500]]
  const correctionSource = id => ({
    ...source, analysisId: id, imageSha256: 'a'.repeat(64),
    rooms: source.rooms.map((room, index) => ({ ...room, roomId: id + '-' + room.roomId, contourGrounded: index === 0 })),
    designCorrections: [
      { name: 'L 形办公区', polygon: correctedOutline, sourceAnalysisId: 'PREVIOUS-ANALYSIS', sourceAnalysisRevision: 1, canvasRevision: 20 },
      { name: '测试会议室', polygon: [[110,250],[690,250],[690,490],[110,490]], sourceAnalysisId: 'PREVIOUS-ANALYSIS', sourceAnalysisRevision: 1, canvasRevision: 20 },
    ],
  })
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects') return route.fulfill({ json: { code: 200, data: [{
      projectId: 'OFFICE-PROJECT-001', name: '空间核对测试',
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层' }],
    }] } })
    if (path === '/api/v1/floor-plan/' + reviewFloorAnalysis.analysisId) {
      return route.fulfill({ json: { code: 200, data: reviewFloorAnalysis } })
    }
    const cartLine = path.match(/^\/api\/v1\/office\/projects\/[^/]+\/cart\/([^/]+)$/)
    if (path.endsWith('/cart') && route.request().method() === 'GET') {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: [...serverCart.values()] }) })
    }
    if (path.endsWith('/cart') && route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      serverCart.set(body.lineId, body)
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: body }) })
    }
    if (cartLine && route.request().method() === 'PUT') {
      const line = serverCart.get(cartLine[1])
      if (line) line.qty = Number(new URL(route.request().url()).searchParams.get('qty'))
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: line || null }) })
    }
    if (cartLine && route.request().method() === 'DELETE') {
      serverCart.delete(cartLine[1])
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: null }) })
    }
    const data = path.includes('/floor-plan/CORRECTION-TEST') ? correctionSource(path.split('/').at(-1)) : path === '/api/v1/floor-plan/REVIEW-TEST' ? source : path === '/api/v1/floor-plan/CAD-TEST' ? cadSource : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const advance = () => page.getByRole('button', { name: '进入家具排版 →', exact: true })
  const choose = name => page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + name, exact: true }).click()
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  // 右栏属性面板已移除：选中空间面积读左侧列表（1 位小数），数值尺寸改画布标签内联编辑
  const selectedArea = () => page.locator('.review-room-item.selected .review-room-area').innerText()
  const labelResize = async (width) => {
    await page.locator('.space-label-editable').click()
    const form = page.locator('[data-testid="label-inline"]')
    await form.waitFor()
    await form.getByLabel('画布空间宽度（毫米）').fill(String(width))
    await form.getByRole('button', { name: '保存', exact: true }).click()
  }
  async function assertAlignment(sourcePoint) {
    const coordinates = await page.locator('[data-layer="underlay"]').evaluate((group, sourcePoint) => {
      const point = new DOMPoint(sourcePoint[0], sourcePoint[1]).matrixTransform(group.getCTM())
      const path = document.querySelector('[data-layer="design"]>g:first-child>path').getAttribute('d')
      const first = path.match(/^M([^,]+),([^LZ ]+)/)
      return { image: [point.x, point.y], polygon: [Number(first[1]), Number(first[2])] }
    }, sourcePoint)
    assert.ok(Math.abs(coordinates.image[0] - coordinates.polygon[0]) < 0.05, JSON.stringify(coordinates))
    assert.ok(Math.abs(coordinates.image[1] - coordinates.polygon[1]) < 0.05, JSON.stringify(coordinates))
  }
  async function sourceScreenPoint(point) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.locator('[data-layer="underlay"]').evaluate((group, point) => {
      const transformed = new DOMPoint(point[0], point[1]).matrixTransform(group.getScreenCTM())
      return { x: transformed.x, y: transformed.y }
    }, point)
  }

  // No profile is needed, even when the backend returns a null canvas for a new workspace.
  await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
  assert.equal(await page.getByText('项目信息', { exact: true }).count(), 0)
  assert.equal(await page.getByText('建筑面积', { exact: true }).count(), 0)
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.equal(await page.locator('[data-review-space-id]').count(), 0, '新工作区不自动填充演示空间')
  assert.equal(await page.getByRole('button', { name: /加载工装示例/ }).count(), 0, '空间核对不提供工装示例入口')
  assert.equal(await page.getByText('底图与轮廓共用同一坐标变换').count(), 0)
  assert.equal(await page.getByText('原始识别与编辑副本分别保留').count(), 0)
  assert.equal(await page.getByRole('button', { name: '撤销', exact: true }).isDisabled(), true, '无历史时撤销按钮禁用')
  assert.equal(await page.getByRole('button', { name: '撤销', exact: true }).getAttribute('title'), 'Ctrl+Z 撤销', '撤销按钮提示 Ctrl+Z')
  await page.keyboard.press('Control+z')
  assert.equal(await page.locator('[data-review-space-id]').count(), 0, '无历史时 Ctrl+Z 不修改空间')
  assert.equal(await page.getByRole('button', { name: '恢复', exact: true }).isDisabled(), true, '无恢复历史时恢复按钮禁用')
  assert.equal(await page.getByRole('button', { name: '恢复', exact: true }).getAttribute('title'), 'Ctrl+Y 恢复', '恢复按钮提示 Ctrl+Y')
  await page.keyboard.press('Control+y')
  assert.equal(await page.locator('[data-review-space-id]').count(), 0, '无恢复历史时 Ctrl+Y 不修改空间')
  await page.goto(baseUrl + '/canvas?analysisId=' + reviewFloorAnalysis.analysisId, { waitUntil: 'networkidle' })
  await page.locator('[data-review-space-id="ROOM-001"]').waitFor()
  assert.match(await page.getByTestId('review-completion-count').innerText(), /0\s*\/\s*2/, '完成空间使用复核门禁口径')
  assert.equal(await page.locator('.review-room-heading h4').evaluate(element => getComputedStyle(element).textAlign), 'center', '房间信息标题居中')
  const headingStyle = await page.locator('.review-room-heading').evaluate(element => {
    const title = element.querySelector('h4')
    const count = element.querySelector('[data-testid="review-completion-count"]')
    const titleBox = title.getBoundingClientRect(), countBox = count.getBoundingClientRect()
    return { background: getComputedStyle(element).backgroundColor, fontSize: parseFloat(getComputedStyle(title).fontSize), fontWeight: Number(getComputedStyle(title).fontWeight), topDelta: Math.abs(titleBox.top - countBox.top), overlap: titleBox.right - countBox.left }
  })
  assert.equal(headingStyle.background, 'rgb(243, 237, 248)', '房间信息标题栏使用淡紫底色')
  assert.ok(headingStyle.fontSize >= 14 && headingStyle.fontWeight >= 700, '房间信息标题加大加粗')
  assert.ok(headingStyle.topDelta <= 1, '房间信息与完成空间计数同一行对齐')
  assert.ok(headingStyle.overlap <= 1, '房间信息与完成空间计数不重叠')
  assert.equal(await page.locator('.review-rooms .review-room-delete').count(), 0, '右侧列表不再显示单项删除 ×')
  assert.equal(await page.locator('.review-room-list .review-room-swatch').count(), 0, '右侧房间名称前不再显示彩色用途方块')
  const batchToggle = page.getByTestId('batch-space-toggle')
  const batchDelete = page.getByTestId('batch-delete-spaces')
  const editPermissions = await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    const member = workspace.currentProject.leader
    const permissions = [...member.permissions]
    member.permissions = ['READ']
    return permissions
  })
  assert.equal(await batchToggle.isDisabled(), true, '只有 READ 权限时批量选择入口禁用')
  assert.equal(await batchDelete.isDisabled(), true, '只有 READ 权限时批量删除入口禁用')
  assert.equal(await page.locator('.review-batch-toolbar').count(), 0, '只读成员不能进入批量选择')
  await page.evaluate(permissions => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentProject.leader.permissions = permissions
  }, editPermissions)
  assert.equal(await batchToggle.isEnabled(), true, '恢复 EDIT 权限后批量选择入口可用')
  assert.equal(await batchDelete.isVisible(), true, '未进入批量模式时删除按钮也保持显示')
  assert.equal(await batchDelete.isDisabled(), true, '普通模式的常驻删除按钮保持禁用')
  assert.equal(await page.locator('.review-room-heading [data-testid="batch-space-toggle"]').count(), 0, '减号位于标题下方的独立操作栏')
  await batchToggle.click()
  const compactButtons = await page.locator('.review-room-commandbar').evaluate(element => {
    const toggle = element.querySelector('[data-testid="batch-space-toggle"]').getBoundingClientRect()
    const remove = element.querySelector('[data-testid="batch-delete-spaces"]').getBoundingClientRect()
    return { toggleWidth: toggle.width, toggleHeight: toggle.height, deleteHeight: remove.height }
  })
  assert.ok(compactButtons.toggleWidth <= 22 && compactButtons.toggleHeight <= 22, '减号按钮使用紧凑尺寸')
  assert.ok(compactButtons.deleteHeight <= 26, '删除按钮使用紧凑尺寸')
  assert.equal(await page.locator('.review-room-batch-check').count(), 2, '减号显示逐项勾选框')
  assert.equal(await batchDelete.isDisabled(), true, '空选择时批量删除禁用')
  assert.equal(await page.getByTestId('batch-selected-count').count(), 0, '未选择时隐藏已选零项')
  assert.equal(await page.getByTestId('batch-select-available').innerText(), '可用', '可用筛选按钮使用简短文案')
  assert.equal(await page.getByTestId('batch-select-pending').innerText(), '待复核', '待复核筛选按钮使用简短文案')
  assert.equal(await page.getByRole('button', { name: /批量重命名/ }).count(), 0, '本期不提供批量重命名')
  const activeBeforeBatchCheck = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').activeZoneId)
  await page.getByRole('checkbox', { name: '批量选择 测试办公室二', exact: true }).check()
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').activeZoneId), activeBeforeBatchCheck, '勾选不改变画布当前空间')
  assert.match(await page.getByTestId('batch-selected-count').innerText(), /1/)
  await page.getByTestId('batch-select-pending').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2, '待复核选择全部未完成空间')
  await page.getByTestId('batch-select-all').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 0, '全部选中时再次全选可清空')
  assert.equal(await page.getByTestId('batch-selected-count').count(), 0, '清空勾选后隐藏零选择计数')
  await page.getByTestId('batch-select-available').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 0, '可用不误选待复核空间')
  await page.getByTestId('batch-select-pending').click()
  for (const width of [1024, 768]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(await page.locator('.review-batch-toolbar').evaluate(element => element.scrollWidth <= element.clientWidth + 1), width + 'px 批量工具栏不横向溢出')
    assert.ok(await page.locator('.review-rooms').evaluate(element => element.scrollWidth <= element.clientWidth + 1), width + 'px 空间面板不横向溢出')
    assert.ok(await page.locator('.review-room-heading').evaluate(element => {
      const title = element.querySelector('h4').getBoundingClientRect()
      const count = element.querySelector('small').getBoundingClientRect()
      return title.right <= count.left + 1
    }), width + 'px 标题与完成计数不挤压')
  }
  await page.setViewportSize({ width: 1600, height: 1000 })
  await captureReview('batch-selection')
  await batchToggle.click()
  assert.equal(await page.locator('.review-room-batch-check').count(), 0, '退出批量模式隐藏勾选框并清空选择')
  assert.equal(await batchDelete.isVisible(), true, '退出批量模式后删除按钮仍保持显示')
  assert.equal(await batchDelete.isDisabled(), true, '退出批量模式后常驻删除按钮恢复禁用')
  const originalBatchListObjects = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const original = JSON.parse(JSON.stringify(store.objects))
    const copies = Array.from({ length: 12 }, (_, index) => ({ ...JSON.parse(JSON.stringify(store.zones[1])), id: 'ROOM-COPY-' + index, name: '长列表空间 ' + index }))
    store.objects = [...store.objects, ...copies]
    return original
  })
  await page.locator('.review-room-item').nth(13).waitFor()
  assert.equal(await page.locator('.review-room-item').count(), 14, '空间列表不再只展示前六项')
  assert.equal(await page.locator('.review-room-list .show-more-rooms').count(), 0, '完整列表不需要查看其余按钮')
  assert.ok(await page.locator('.review-room-list').evaluate(element => element.scrollHeight > element.clientHeight), '长空间列表在面板内部滚动')
  await page.evaluate(original => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects = original
  }, originalBatchListObjects)
  await page.locator('.review-room-item').nth(1).waitFor()
  assert.equal(await page.locator('.review-room-item').count(), 2)
  const reviewSpaceSwitcher = page.getByTestId('design-space-switcher')
  const reviewSpaceList = reviewSpaceSwitcher.locator(':scope > .grid')
  assert.equal(await reviewSpaceList.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length), 1, '核对模式空间列表应保持单列')
  const originalReviewSpace = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones[0]
    const original = { id: zone.id, name: zone.name, zoneType: zone.zoneType }
    zone.name = '超长核对空间名称'.repeat(8)
    zone.zoneType = '未登记的超长空间用途'.repeat(8)
    return original
  })
  const longReviewButton = reviewSpaceSwitcher.locator(`[data-review-space-id="${originalReviewSpace.id}"]`)
  await reviewSpaceSwitcher.getByRole('button', { name: '选择空间 ' + '超长核对空间名称'.repeat(8), exact: true }).waitFor()
  const longReviewName = longReviewButton.locator(':scope > span > span').first()
  const longReviewType = longReviewButton.locator(':scope > span > span').last()
  assert.ok(await longReviewName.evaluate(element => element.scrollWidth > element.clientWidth), '核对空间长名称应在自身宽度内省略')
  assert.ok(await longReviewType.evaluate(element => element.scrollWidth > element.clientWidth), '核对空间长用途应在自身宽度内省略')
  assert.ok(await reviewSpaceSwitcher.evaluate(element => element.scrollWidth <= element.clientWidth + 1), '长名称和用途不得撑宽核对空间列表')
  await page.evaluate(original => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === original.id)
    zone.name = original.name
    zone.zoneType = original.zoneType
  }, originalReviewSpace)
  await reviewSpaceSwitcher.getByRole('button', { name: '选择空间 ' + originalReviewSpace.name, exact: true }).waitFor()
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    state.project = { name: '旧项目资料', area: 800, headcount: 60, budget: 300000, style: '旧风格', description: '旧说明' }
    state.submitted = { projectContext: state.project, zones: [] }
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(state))
  })
  // 复核门禁：未完成复核确认时直达产品方案会被拦回总览
  await page.goto(baseUrl + '/canvas?mode=design&view=products&zoneId=ROOM-001', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.doesNotMatch(page.url(), /mode=design/, '未完成复核确认不能绕过门禁直达排版')
  // 改名保存不自动重签同楼层其他空间的旧失效凭据。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.zones.find(zone => zone.id === 'ROOM-002').reviewConfirmation = { status: 'STALE' }
  })
  await batchToggle.click()
  await page.getByTestId('batch-select-pending').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2, '待复核选择包含复核失效空间')
  await batchToggle.click()
  const originalReviewName = reviewFloorAnalysis.rooms[0].label
  const previousReviewCount = reviewRequests.length
  const renameSaved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith('/canvas'))
  await page.locator('.review-room-item').first().locator('.review-room-name').click()
  const renameRoomInput = page.locator('.review-room-rename-form input')
  await renameRoomInput.fill(originalReviewName + '-改名')
  await renameRoomInput.press('Enter')
  await renameSaved
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').waitForFloorSync())
  assert.equal(reviewRequests.length, previousReviewCount, '仅修改房间名称不得自动签发复核凭据')
  assert.equal((await stored()).objects.find(zone => zone.id === 'ROOM-002').reviewConfirmation?.status, 'STALE')
  await page.locator('.review-room-item').first().locator('.review-room-name').click()
  await page.locator('.review-room-rename-form input').fill(originalReviewName)
  await page.locator('.review-room-rename-form input').press('Enter')
  assert.equal(await advance().getAttribute('aria-disabled'), 'false', '无几何/重叠阻断时允许点击进入家具排版并自动复核')
  assert.equal(await page.locator('.review-room-item .review-badge').first().innerText(), '待复核', '未确认空间徽标统一为待复核')
  assert.equal(await page.locator('[data-layer="design"]>[data-space-problem="true"]').count(), 0, '待复核正常空间不标红')
  assert.equal(await page.locator('[data-layer="design"]>[data-space-id="ROOM-001"] path').getAttribute('fill'), '#f4c2d4', '待复核空间保留按用途划分的颜色')
  assert.equal(await page.locator('.review-canvas-footer .pending-total').innerText(), reviewFloorAnalysis.rooms.length + ' 待复核', '页脚统计待复核空间数')
  await advance().click()
  await page.waitForURL(/mode=design/)
  assert.equal(reviewRequests.at(-1)?.confirmSource, 'SYSTEM_AUTO', '点击进入排版仅签发系统核验凭据')
  const automaticallyChecked = (await stored()).objects.filter(item => item.kind === 'zone')
  assert.equal(automaticallyChecked.length, reviewFloorAnalysis.rooms.length)
  assert.ok(automaticallyChecked.every(zone => zone.reviewConfirmation?.confirmSource === 'SYSTEM_AUTO' && !zone.reviewConfirmation.confirmedByUserId))
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.equal(await page.locator('.review-room-item .review-badge:has-text("待复核")').count(), 0, '自动复核后不再有待复核空间')
  assert.equal(await page.locator('.review-room-item .review-badge[data-review-source="SYSTEM_AUTO"]').first().innerText(), '系统已核验')
  await batchToggle.click()
  await page.getByTestId('batch-select-available').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2, '可用选择包含系统已核验空间')
  await page.getByTestId('batch-select-pending').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 0, '待复核不选择系统已核验空间')
  await batchToggle.click()
  await page.getByTestId('confirm-review-ROOM-001').click()
  await page.getByTestId('confirm-review-ROOM-001').waitFor({ state: 'detached' })
  assert.equal(reviewRequests.at(-1)?.confirmSource, 'MANUAL', '用户可对系统已核验空间执行人工确认')
  await confirmAllReviews(page)
  assert.equal(reviewRequests.at(-1)?.confirmSource, 'MANUAL', '一键复核保留显式人工确认')
  assert.ok((await stored()).objects.filter(item => item.kind === 'zone').every(zone => zone.reviewConfirmation?.confirmSource === 'MANUAL'))
  assert.equal(await page.locator('.review-room-item .review-badge').first().innerText(), '可用', '人工确认后显示可用')
  assert.match(await page.getByTestId('review-completion-count').innerText(), /2\s*\/\s*2/, '人工确认后完成空间计数同步更新')
  await batchToggle.click()
  await page.getByTestId('batch-select-available').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2, '选中可用匹配全部人工确认空间')
  await page.getByTestId('batch-select-pending').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 0, '选中待复核不误选可用空间')
  await batchToggle.click()
  assert.equal(await advance().getAttribute('aria-disabled'), 'false', '复核确认后进入排版按钮可用')
  // A fresh direct link waits for source loading, and now passes the review gate after confirmation.
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=ROOM-001', { waitUntil: 'networkidle' })
  await page.waitForURL(/mode=design/)
  await page.getByTestId('functional-category-workstation').click()
  await page.getByTestId('apply-layout').waitFor()
  assert.equal(await page.getByTestId('guidance-dismiss').count(), 0, '操作引导不保留非退出含义的 ×')
  assert.equal(Object.hasOwn(await stored(), 'project'), false, '旧项目资料从本地草稿移除')
  assert.equal(Object.hasOwn((await stored()).submitted, 'projectContext'), false, '旧需求快照不再含项目资料')
  assert.match(page.url(), /mode=design/)
  await page.goto(baseUrl + '/canvas?renderExperiment=1', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.ok(await advance().isEnabled(), '复核确认后可进入排版')
  assert.equal(await page.getByRole('button', { name: '确认当前空间', exact: true }).count(), 0)
  assert.equal(await page.locator('[data-layer="design"]>g').count(), reviewFloorAnalysis.rooms.length)
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  await page.getByTestId('edit-bar').getByText('按 Esc 或', { exact: true }).waitFor()
  await captureReview('exit-edit')
  await page.keyboard.press('Escape')
  await page.getByTestId('edit-bar').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  await page.getByTestId('cancel-edit').click()
  await page.getByTestId('edit-bar').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  assert.equal(await page.locator('[data-vertex-id]').count(), 4, '只有选中空间展示顶点')
  assert.ok(await page.locator('svg[aria-label="空间核对画布"]').evaluate(svg => {
    const dimensions = svg.querySelector('[data-layer="dimensions"]'), editor = svg.querySelector('[data-layer="contour-editor"]')
    return !!(dimensions && editor && dimensions.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING)
  }), '尺寸数字不得后绘制并覆盖轮廓顶点与补点按钮')
  assert.equal(await selectedArea(), '43.2 m²')
  await assertAlignment([1000, 1000])
  await page.setViewportSize({ width: 1952, height: 1278 })
  await page.setViewportSize({ width: 1600, height: 1000 })
  const beforeZoom = (await stored()).objects.filter(object => object.kind === 'zone')
  await page.getByRole('button', { name: '放大画布' }).click()
  await assertAlignment([1000, 1000])
  assert.deepEqual((await stored()).objects.filter(object => object.kind === 'zone'), beforeZoom)
  await page.getByRole('button', { name: '适屏', exact: true }).click()
  const layersButton = page.getByRole('button', { name: '图层与对照', exact: true })
  const layerSwitches = page.getByTestId('review-underlay-controls')
  const reviewCanvas = page.getByRole('img', { name: '空间核对画布', exact: true })
  const beforeLayers = await reviewCanvas.boundingBox()
  assert.equal(await layersButton.getAttribute('aria-expanded'), 'false')
  assert.equal(await layerSwitches.count(), 0, '图层菜单默认收起')
  await layersButton.click()
  await layerSwitches.waitFor()
  assert.equal(await reviewCanvas.getByTestId('review-underlay-controls').count(), 0, '图层入口移至工具栏')
  assert.deepEqual(await reviewCanvas.boundingBox(), beforeLayers, '图层菜单不挤动画布')
  const opacitySlider = layerSwitches.getByTestId('review-underlay-opacity')
  await opacitySlider.fill('35')
  assert.equal(await page.locator('[data-layer="underlay"]').getAttribute('opacity'), '0.35')
  await layerSwitches.getByRole('switch', { name: '显示原始图纸', exact: true }).uncheck()
  assert.equal(await page.locator('[data-layer="underlay"]').count(), 0)
  await layerSwitches.getByRole('switch', { name: '显示原始图纸', exact: true }).check()
  const outlineSwitch = layerSwitches.getByRole('switch', { name: '设计空间轮廓', exact: true })
  await outlineSwitch.uncheck()
  assert.equal(await page.locator('[data-layer="design"]').count(), 0)
  await outlineSwitch.check()
  const actualDimensions = layerSwitches.getByRole('switch', { name: '实际尺寸标注', exact: true })
  await actualDimensions.uncheck()
  assert.equal(await page.locator('[data-layer="dimensions"]').count(), 0)
  await actualDimensions.check()
  await actualDimensions.press('Escape')
  await layerSwitches.waitFor({ state: 'detached' })
  await layersButton.click()
  assert.equal(await opacitySlider.inputValue(), '35', '重开保留图层设置')
  // 数值尺寸：点画布标签内联编辑（右栏属性面板已移除）
  await page.getByRole('button', { name: '选择 / 缩放', exact: true }).click()
  await layerSwitches.waitFor({ state: 'detached' })
  await labelResize(5000)
  assert.equal(await selectedArea(), '36.0 m²')
  assert.equal((await stored()).objects.find(object => object.id === 'ROOM-001').confirmed, false)
  await page.keyboard.press('Control+z')
  assert.equal(await selectedArea(), '43.2 m²', 'Ctrl+Z 与撤销按钮一样恢复尺寸和面积')
  assert.equal(await page.getByRole('button', { name: '恢复', exact: true }).isEnabled(), true, '撤销后恢复按钮可用')
  const beforeSketchRedo = (await stored()).objects
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await page.getByTestId('sketch-bar').getByText('按 Esc 或', { exact: true }).waitFor()
  await captureReview('exit-sketch')
  const sketchLayout = await page.getByTestId('sketch-bar').evaluate(bar => {
    const hint = bar.querySelector('.sketch-hint')
    const unit = bar.querySelector('.sketch-angle span')
    const cancel = bar.querySelector('[data-testid="cancel-sketch"]')
    const range = document.createRange()
    range.selectNodeContents(hint)
    return {
      hintLines: range.getClientRects().length,
      overflow: bar.scrollWidth - bar.clientWidth,
      unitWidth: unit.getBoundingClientRect().width,
      cancelMarginRight: getComputedStyle(cancel).marginRight,
    }
  })
  assert.equal(sketchLayout.hintLines, 1, '宽度足够时画新空间提示必须自然展开为一行')
  assert.ok(sketchLayout.overflow <= 1, '画新空间操作条不得横向溢出')
  assert.ok(sketchLayout.unitWidth < 30, '旋转单位不得被通用 span 规则撑宽')
  assert.equal(sketchLayout.cancelMarginRight, '0px', '画新空间红叉跟随提示末尾，不预留中间偏右空白')
  assert.equal(await page.getByRole('button', { name: '恢复', exact: true }).isDisabled(), true, '画区期间恢复按钮禁用')
  await page.keyboard.press('Control+y')
  assert.deepEqual((await stored()).objects, beforeSketchRedo, '画区期间 Ctrl+Y 不恢复空间')
  await page.getByTestId('cancel-sketch').click()
  await page.getByTestId('sketch-bar').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await page.getByTestId('sketch-bar').waitFor()
  await page.keyboard.press('Escape')
  await page.getByTestId('sketch-bar').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+y')
  assert.equal(await selectedArea(), '36.0 m²', 'Ctrl+Y 与恢复按钮一样重做尺寸编辑')
  await page.keyboard.press('Control+z')
  assert.equal(await selectedArea(), '43.2 m²')
  const beforeShiftUndo = (await stored()).objects
  await page.keyboard.press('Control+Shift+z')
  assert.deepEqual((await stored()).objects, beforeShiftUndo, 'Ctrl+Shift+Z 不触发页面撤销')
  await page.keyboard.press('Control+Shift+y')
  assert.deepEqual((await stored()).objects, beforeShiftUndo, 'Ctrl+Shift+Y 不触发页面恢复')
  await page.locator('.space-label-editable').click()
  const inputUndoForm = page.locator('[data-testid="label-inline"]')
  await inputUndoForm.getByLabel('画布空间宽度（毫米）').fill('5100')
  await page.keyboard.press('Control+z')
  assert.deepEqual((await stored()).objects, beforeShiftUndo, '输入框内 Ctrl+Z 保留文本编辑且不撤销空间')
  await page.keyboard.press('Control+y')
  assert.deepEqual((await stored()).objects, beforeShiftUndo, '输入框内 Ctrl+Y 保留文本编辑且不恢复空间')
  await inputUndoForm.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  await labelResize(8000)
  assert.equal(await page.locator('.review-room-item.selected .review-badge').innerText(), '需修正', '边界重叠使复核状态回到需修正')
  assert.match(await page.locator('.review-room-item.selected .review-badge').getAttribute('class') || '', /\berror\b/, '需修正徽标使用红色警示样式')
  await batchToggle.click()
  await page.getByTestId('batch-select-pending').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2, '待复核选择包含全部需修正空间')
  assert.equal(await page.getByTestId('batch-check-ROOM-001').isChecked(), true)
  assert.equal(await page.getByTestId('batch-check-ROOM-002').isChecked(), true)
  await batchToggle.click()
  assert.equal(await page.locator('[data-layer="design"]>[data-space-id="ROOM-001"]').getAttribute('data-space-problem'), 'true', '需修正空间标记异常状态')
  assert.equal(await page.locator('[data-layer="design"]>[data-space-id="ROOM-001"] path').getAttribute('fill'), '#f87171', '需修正空间画布填充标红')
  assert.equal(await page.locator('[data-layer="design"]>[data-space-id="ROOM-001"] path').getAttribute('stroke'), '#b91c1c', '选中态需修正空间保留红色描边')
  assert.match(await page.locator('.review-room-item.selected .review-room-hint').innerText(), /边界重叠/, '边界重叠原因展示在卡片提示行')
  assert.equal(await advance().getAttribute('aria-disabled'), 'true', '边界重叠阻断进入家具排版')
  assert.equal(await page.locator('.pending-total').innerText(), '2 待复核', '旧已确认空间发生重叠，两边均计入待复核')
  assert.equal(await page.getByTestId('confirm-all-review').count(), 1, '旧凭据不会隐藏一键复核入口')
  const templateWorkbench = page.getByTestId('template-workbench')
  assert.equal(await templateWorkbench.getAttribute('aria-disabled'), 'false', '跨空间重叠不关闭模板入口')
  await templateWorkbench.click()
  const overlapTemplate = page.getByRole('dialog', { name: '空间模板', exact: true })
  await overlapTemplate.waitFor()
  // 模板弹层打开时不响应画布撤销/恢复快捷键；此时历史非空，守卫失效会改动底层空间。
  const beforeTemplateShortcut = (await stored()).objects
  await page.keyboard.press('Control+z')
  assert.deepEqual((await stored()).objects, beforeTemplateShortcut, '模板弹层打开时 Ctrl+Z 不撤销底层空间')
  await page.keyboard.press('Control+y')
  assert.deepEqual((await stored()).objects, beforeTemplateShortcut, '模板弹层打开时 Ctrl+Y 不恢复底层空间')
  assert.ok(await overlapTemplate.getByRole('button', { name: '按当前空间重新生成' }).isEnabled())
  assert.ok(await overlapTemplate.getByRole('button', { name: '保存空间模板' }).isEnabled())
  assert.ok(await overlapTemplate.getByRole('button', { name: /基于模板进入排版/ }).isDisabled(), '重叠模板保留草稿但拦截排版')
  assert.equal(await overlapTemplate.locator('[data-template-space="ROOM-001"] path').getAttribute('fill'), '#f4c2d4', '空间模板按用途展示颜色，不随核对态标红')
  await overlapTemplate.getByRole('button', { name: '关闭空间模板' }).click()
  await overlapTemplate.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  await page.locator('[data-vertex-id="ROOM-001-V-1"]').click()
  assert.equal(await page.locator('.review-room-item.selected .review-room-name').innerText(), reviewFloorAnalysis.rooms[0].label, '重叠区域的当前空间顶点优先于后绘制空间')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal(await advance().getAttribute('aria-disabled'), 'false', '撤销重叠后恢复可进入排版')
  const beforeLayout = (await stored()).objects.filter(object => object.kind === 'zone')
  const targetRoom = beforeLayout[1]
  await choose(targetRoom.name)
  await advance().click()
  await page.waitForURL(url => url.searchParams.get('mode') === 'design' && url.searchParams.get('view') === 'products')
  const destination = new URL(page.url())
  assert.equal(destination.searchParams.get('floorId'), 'OFFICE-PROJECT-001')
  assert.equal(destination.searchParams.get('zoneId'), targetRoom.id)
  assert.equal(destination.searchParams.get('renderExperiment'), '1', '进入产品选型保留效果图实验参数')
  const schemeRoomHeading = page.getByTestId('product-scheme').getByRole('heading', { name: targetRoom.name, exact: true })
  await schemeRoomHeading.waitFor()
  assert.deepEqual((await stored()).objects.filter(object => object.kind === 'zone').map(({ spaceTemplateId, templateSpaceId, ...zone }) => zone), beforeLayout.map(({ spaceTemplateId, templateSpaceId, ...zone }) => zone), '进入产品方案只绑定模板，不改写人工确认和几何')
  await page.reload({ waitUntil: 'networkidle' })
  await schemeRoomHeading.waitFor()
  assert.equal(page.url(), destination.href, '已确认复核的空间可刷新恢复产品方案')


  // Import an unknown-scale image through the actual upload target route.
  await page.goto(baseUrl + '/canvas?analysisId=REVIEW-TEST', { waitUntil: 'networkidle' })
  // A first fit on a tiny viewport must not stick: growing the window refits until the user pans or zooms.
  const designWidth = () => page.locator('[data-layer="design"]>g').first().evaluate(el => el.getBoundingClientRect().width)
  await page.setViewportSize({ width: 700, height: 500 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.waitForTimeout(500)
  const narrowWidth = await designWidth()
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.waitForTimeout(500)
  assert.ok((await designWidth()) > narrowWidth * 1.5, '小窗口初次适屏后放大窗口会自动重新适屏')
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 测试会议室', exact: true }).waitFor()
  await page.locator('.space-label-editable').click()
  const uncalibratedForm = page.locator('[data-testid="label-inline"]')
  await uncalibratedForm.waitFor()
  assert.equal(await uncalibratedForm.getByLabel('画布空间宽度（毫米）').count(), 0, '未校准不提供数值尺寸编辑')
  await uncalibratedForm.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  assert.ok(await advance().isDisabled())
  await page.goto(baseUrl + '/canvas?analysisId=REVIEW-TEST&mode=design&zoneId=TEST-ROOM', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.doesNotMatch(page.url(), /mode=design/, '未知比例不能绕过实际尺寸要求')
  await assertAlignment([100, 100])
  // Redraw a truncated room with an entrance recess before calibration.
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  const beforeTrace = (await stored()).objects
  await page.getByRole('button', { name: '沿墙重描轮廓', exact: true }).click()
  const outline = [[100, 100], [700, 100], [700, 500], [500, 500], [500, 550], [100, 550]]
  for (const point of outline) {
    const screen = await sourceScreenPoint(point)
    await page.mouse.click(screen.x, screen.y)
  }
  assert.deepEqual((await stored()).objects, beforeTrace, '描点期间不改旧几何')
  assert.equal(await page.getByRole('button', { name: '撤销', exact: true }).isDisabled(), true, '重描期间撤销按钮禁用')
  await page.keyboard.press('Control+z')
  assert.deepEqual((await stored()).objects, beforeTrace, '重描期间 Ctrl+Z 不撤销空间')
  await page.getByRole('button', { name: '保存轮廓', exact: true }).click()
  let traced = (await stored()).objects.find(o => o.id === 'TEST-ROOM')
  assert.equal(traced.polygon.length, 6)
  assert.equal(traced.geometrySource, 'manual_geometry')
  assert.deepEqual(traced.sourcePolygon, beforeTrace.find(o => o.id === 'TEST-ROOM').sourcePolygon)
  assert.equal(traced.reviewUnit, beforeTrace.find(o => o.id === 'TEST-ROOM').reviewUnit, '重描不猜测比例')
  for (let i = 0; i < outline.length; i++) for (let axis = 0; axis < 2; axis++) assert.ok(Math.abs(traced.polygon[i][axis] - outline[i][axis]) < 0.01)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual((await stored()).objects, beforeTrace)
  // 未校准：生成模板/进入排版灰化，点击弹出提示引导两点校准且不跳转；但画布与列表不标红
  {
    assert.equal(await page.locator('[data-layer="design"]>[data-space-problem="true"]').count(), 0, '未校准图纸不把正常空间标红')
    assert.equal(await page.locator('.review-room-item .review-badge').first().innerText(), '待校准', '未校准空间显示待校准徽标')
    assert.doesNotMatch(await page.locator('.review-room-item .review-badge').first().getAttribute('class') || '', /\berror\b/, '待校准不使用红色错误徽标')
    const advanceBtn = page.getByTestId('advance-layout')
    const templateBtn = page.getByTestId('template-workbench')
    assert.equal(await advanceBtn.getAttribute('aria-disabled'), 'true', '未校准进入排版灰化')
    assert.equal(await templateBtn.getAttribute('aria-disabled'), 'true', '未校准生成模板灰化')
    await advanceBtn.dispatchEvent('click')
    const toast = page.locator('.review-toast')
    await toast.waitFor()
    const text = await toast.innerText()
    assert.ok(text.includes('待校准') && text.includes('两点校准'), '弹出提示说明需先两点校准：' + text)
    await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
    assert.equal(await page.locator('[data-testid="unit-module-catalog"]').count(), 0, '弹出提示后不进入排版')
    await templateBtn.dispatchEvent('click')
    await page.locator('.review-toast').waitFor()
    assert.equal(await page.locator('.space-template-dialog, [role="dialog"]').count(), 0, '弹出提示后不打开模板工作台')
  }
  await page.getByRole('button', { name: '两点校准', exact: true }).click()
  await page.getByTestId('calibration-bar').getByText('按 Esc 或', { exact: true }).waitFor()
  await captureReview('exit-calibration')
  await page.keyboard.press('Escape')
  await page.getByTestId('calibration-bar').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '两点校准', exact: true }).click()
  await page.getByTestId('cancel-calibration').click()
  await page.getByTestId('calibration-bar').waitFor({ state: 'detached' })
  const calibrationShortcut = page.getByRole('button', { name: '去校准', exact: true })
  await calibrationShortcut.waitFor()
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await page.getByTestId('sketch-shape-poly').click()
  assert.ok(!await calibrationShortcut.isVisible() || await calibrationShortcut.isDisabled(), '手动画区时不能启动校准')
  await page.getByTestId('cancel-sketch').click()
  await calibrationShortcut.click()
  await page.getByTestId('calibration-bar').getByText('已选 0/2 点', { exact: false }).waitFor()
  assert.equal(await page.getByTestId('calibration-form').count(), 0, '未选两点前不显示实际长度输入')
  for (const point of [[100, 100], [700, 100]]) {
    const screen = await sourceScreenPoint(point)
    await page.mouse.click(screen.x, screen.y)
  }
  await page.getByTestId('calibration-form').waitFor()
  assert.equal(await page.locator('.review-canvas').getByTestId('calibration-form').count(), 1, '实际长度输入显示在画布两点附近')
  assert.equal(await page.getByTestId('calibration-bar').getByLabel('校准参考长度（毫米）').count(), 0, '顶部只保留描点提示和退出，不放数字输入')
  assert.equal(await page.getByLabel('校准参考长度（毫米）').count(), 1, '页面只有一个校准输入框')
  await page.getByLabel('校准参考长度（毫米）').fill('6000')
  await page.getByRole('button', { name: '应用校准', exact: true }).click()
  assert.equal(await selectedArea(), '24.0 m²')
  await assertAlignment([100, 100])
  await page.locator('.review-room-item.selected .review-badge[data-review-confirm="CONFIRMED"]').waitFor({ timeout: 5000 })
  {
    const calibratedRoom = (await stored()).objects.find(o => o.id === 'TEST-ROOM')
    assert.equal(calibratedRoom.reviewConfirmation?.confirmSource, 'SYSTEM_AUTO', '两点校准自动复核标记为 SYSTEM_AUTO')
    assert.equal(calibratedRoom.reviewConfirmation?.confirmedByUserId ?? null, null, '系统自动复核不记录人工确认账号')
  }
  // 画布左上角用途下拉：直接保存到当前选中空间
  await page.getByTestId('canvas-space-category').selectOption('OPEN_OFFICE')
  assert.equal((await stored()).objects.find(o => o.id === 'TEST-ROOM').zoneType, 'OPEN_OFFICE', '画布左上角用途下拉直接保存')
  await page.getByTestId('canvas-space-category').selectOption('MEETING_ROOM')
  const originalPolygon = (await stored()).objects.find(object => object.id === 'TEST-ROOM').sourcePolygon
  const beforeResize = (await stored()).objects
  await labelResize(5000)
  assert.equal(await selectedArea(), '20.0 m²')
  assert.deepEqual((await stored()).objects.find(object => object.id === 'TEST-ROOM').sourcePolygon, originalPolygon)
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L'), beforeResize.find(o => o.id === 'TEST-L'), '数值改尺寸不影响其他空间')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual((await stored()).objects, beforeResize, '数值改尺寸可完整撤销')
  await labelResize(5000)
  assert.equal(await selectedArea(), '20.0 m²', '撤销后再次应用数值尺寸')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 测试会议室', exact: true }).waitFor()
  assert.equal(await selectedArea(), '20.0 m²', '刷新不得重导入而覆盖设计副本')
  // 延迟响应竞态回归：后台自动复核在途且尚未回包时点击「进入家具排版」，须等待在途复核并同步最新修订后再继续，不得报「画布版本已过期」
  {
    await page.evaluate(() => {
      const key = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
      const state = JSON.parse(localStorage.getItem(key))
      const target = state.objects.find(item => item.id === 'TEST-ROOM')
      if (target) target.reviewConfirmation = { status: 'STALE' }
      localStorage.setItem(key, JSON.stringify(state))
    })
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 测试会议室', exact: true }).waitFor()
    let delayedInFlight = false
    let resolveDelayedStart
    const delayedStarted = new Promise(resolve => { resolveDelayedStart = resolve })
    let delayedCompletedRevision = 0
    const recordedRevisions = []
    const raceHandler = async route => {
      const req = route.request()
      const url = req.url()
      if (req.method() === 'POST' && /\/review-confirm$/.test(url) && !delayedInFlight) {
        delayedInFlight = true
        resolveDelayedStart()
        const body = req.postDataJSON()
        delayedCompletedRevision = (body?.baseCanvasRevision || 0) + 1
        await new Promise(resolve => setTimeout(resolve, 450))
        return route.fallback()
      }
      if (req.method() === 'PUT' && /\/canvas$/.test(url) && delayedInFlight) {
        const body = req.postDataJSON()
        if (Number.isFinite(body?.revision)) recordedRevisions.push(body.revision)
      }
      if (req.method() === 'POST' && /\/review-confirm-all$/.test(url) && delayedInFlight) {
        const body = req.postDataJSON()
        if (Number.isFinite(body?.baseCanvasRevision)) recordedRevisions.push(body.baseCanvasRevision)
      }
      return route.fallback()
    }
    await page.route('**/api/v1/**', raceHandler)
    await labelResize(5200)
    await delayedStarted
    // 在途自动复核尚未回包时立刻点击「进入家具排版」
    await advance().click()
    await page.waitForURL(/mode=design/, { timeout: 10000 })
    assert.equal(await page.locator('.review-toast', { hasText: '画布版本已过期' }).count(), 0, '串行队列应等待在途复核完成，不报画布版本已过期')
    assert.ok(recordedRevisions.every(rev => rev >= delayedCompletedRevision), `后续保存/复核请求应使用最新修订 >= ${delayedCompletedRevision}，实际: ${JSON.stringify(recordedRevisions)}`)
    await page.unroute('**/api/v1/**', raceHandler)
    await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 测试会议室', exact: true }).waitFor()
    await labelResize(5000)
    await page.waitForTimeout(1000)
  }
  await choose('L 形办公区')
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  assert.equal(await page.locator('[data-vertex-id]').count(), 6)
  assert.equal(await selectedArea(), '5.5 m²')
  const vertex = page.locator('[data-vertex-id="TEST-L-V-2"]')
  const beforeDrag = (await stored()).objects.find(object => object.id === 'TEST-L').polygon
  await vertex.click({ position: { x: 1, y: 1 } })
  assert.deepEqual((await stored()).objects.find(object => object.id === 'TEST-L').polygon, beforeDrag, '单击顶点只选中，不吸附、不位移、不保存')
  const vertexBox = await vertex.boundingBox()
  const alignmentBox = await page.locator('[data-vertex-id="TEST-L-V-4"]').boundingBox()
  await page.mouse.move(vertexBox.x + 4, vertexBox.y + 4)
  await page.mouse.down()
  await page.mouse.move(alignmentBox.x + 6, vertexBox.y - 36, { steps: 5 })
  await page.locator('[data-axis-guide="x"]').waitFor({ state: 'attached' })
  await page.mouse.up()
  assert.equal(await page.locator('[data-axis-guide]').count(), 0, '松开后隐藏辅助线')
  const moved = (await stored()).objects.find(object => object.id === 'TEST-L')
  assert.equal(moved.polygon.length, 6, '顶点拖动保持异形轮廓')
  assert.notDeepEqual(moved.polygon, beforeDrag)
  assert.equal(moved.polygon[2][0], moved.polygon[4][0], '横坐标在阈值内吸附到其他顶点')
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  await page.locator('[data-edge-index="0"]').click()
  assert.equal((await stored()).objects.find(o => o.id === 'TEST-L').polygon.length, 7)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, moved.polygon)
  assert.equal(await page.getByRole('button', { name: '删除顶点', exact: true }).isDisabled(), true, '撤销补点同步清除顶点选中状态')
  await page.keyboard.press('Delete')
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, moved.polygon, '未选中顶点时 Delete 不删除空间')
  await vertex.click()
  await page.keyboard.press('Delete')
  assert.equal((await stored()).objects.find(o => o.id === 'TEST-L').polygon.length, 5, 'Delete 删除选中顶点而不是整个空间')
  await page.keyboard.press('Delete')
  assert.equal((await stored()).objects.find(o => o.id === 'TEST-L').polygon.length, 5, '连续第二次 Delete 不删除整个空间')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, moved.polygon)
  await page.getByRole('button', { name: '沿墙重描轮廓', exact: true }).click()
  for (const point of [[750, 100], [1000, 500], [1000, 100], [750, 500]]) {
    const screen = await sourceScreenPoint(point)
    await page.mouse.click(screen.x, screen.y)
  }
  assert.ok(await advance().isDisabled())
  await page.getByRole('button', { name: '保存轮廓', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '轮廓存在自交' }).waitFor()
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, moved.polygon)
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('button', { name: '放弃未保存的轮廓并退出重描', exact: true }).count(), 0)
  await page.getByRole('button', { name: '沿墙重描轮廓', exact: true }).click()
  const millimetreOutline = [[750, 100], [1000, 100], [1000, 250], [900, 250], [900, 500], [750, 500]]
  for (const point of millimetreOutline) {
    const screen = await sourceScreenPoint(point)
    await page.mouse.click(screen.x, screen.y)
  }
  await page.getByRole('button', { name: '退回一点', exact: true }).click()
  const lastScreen = await sourceScreenPoint(millimetreOutline.at(-1))
  await page.mouse.click(lastScreen.x, lastScreen.y)
  await page.getByRole('button', { name: '保存轮廓', exact: true }).click()
  traced = (await stored()).objects.find(o => o.id === 'TEST-L')
  assert.equal(traced.polygon.length, millimetreOutline.length, JSON.stringify(traced.polygon))
  for (let i = 0; i < millimetreOutline.length; i++) for (let axis = 0; axis < 2; axis++) assert.ok(Math.abs(traced.polygon[i][axis] - millimetreOutline[i][axis] * 10) < 0.1)
  assert.equal(await selectedArea(), '7.5 m²')
  await page.reload({ waitUntil: 'networkidle' })
  await choose('L 形办公区')
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, traced.polygon)
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  // Direct transform uses design geometry, preserving concavity, source and neighbours.
  await page.getByRole('button', { name: '选择 / 缩放', exact: true }).click()
  assert.equal(await page.locator('[data-resize-handle]').count(), 8)
  const originalTransformObjects = (await stored()).objects
  const baseRing = originalTransformObjects.find(o => o.id === 'TEST-L').polygon
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.1, `${a} != ${b}`)
  async function beginHandleDrag(name, dx, dy) {
    const box = await page.locator(`[data-resize-handle="${name}"]`).boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 5 })
  }
  async function handleDrag(name, dx, dy, cancel = false) {
    await beginHandleDrag(name, dx, dy)
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
  }
  const originScreen = await sourceScreenPoint([0, 0]), unitScreen = await sourceScreenPoint([100, 100])
  const mmPerScreen = 1000 / (unitScreen.x - originScreen.x)
  await handleDrag('e', 40, 0)
  await handleDrag('e', 25, 0)
  const undoOutline = page.locator('.review-history').getByRole('button', { name: '撤销', exact: true, includeHidden: true })
  const redoOutline = page.locator('.review-history').getByRole('button', { name: '恢复', exact: true, includeHidden: true })
  await undoOutline.click()
  assert.equal(await undoOutline.isEnabled(), true)
  assert.equal(await redoOutline.isEnabled(), true)
  const outlineHistory = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { undo: store.undoStack.length, redo: store.redoStack.length, revision: store.canvasRevision }
  })
  const beforeOutlineDrag = await outlineHistory()
  await beginHandleDrag('e', 25, 0)
  assert.equal(await undoOutline.isDisabled(), true)
  assert.equal(await redoOutline.isDisabled(), true)
  await page.keyboard.press('Control+z')
  assert.deepEqual(await outlineHistory(), beforeOutlineDrag, '拖动轮廓时 Ctrl+Z 不消费历史')
  await page.keyboard.press('Control+y')
  assert.deepEqual(await outlineHistory(), beforeOutlineDrag, '拖动轮廓时 Ctrl+Y 不消费历史')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual(await outlineHistory(), beforeOutlineDrag, '取消拖动后历史和修订号保持原样')
  assert.equal(await undoOutline.isEnabled(), true)
  assert.equal(await redoOutline.isEnabled(), true)
  let transformed = (await stored()).objects.find(o => o.id === 'TEST-L')
  assert.equal(transformed.polygon.length, baseRing.length)
  near(transformed.polygon[0][0], baseRing[0][0])
  near(transformed.polygon[1][0], baseRing[1][0] + 40 * mmPerScreen)
  near(transformed.polygon[1][1], baseRing[1][1])
  assert.deepEqual(transformed.sourcePolygon, traced.sourcePolygon)
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-ROOM'), originalTransformObjects.find(o => o.id === 'TEST-ROOM'))
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('checkbox', { name: '锁定比例（角点 / Shift）' }).check()
  await handleDrag('se', 40, 10)
  transformed = (await stored()).objects.find(o => o.id === 'TEST-L')
  const scaleX = (transformed.polygon[1][0] - transformed.polygon[0][0]) / (baseRing[1][0] - baseRing[0][0])
  const scaleY = (transformed.polygon[5][1] - transformed.polygon[0][1]) / (baseRing[5][1] - baseRing[0][1])
  near(scaleX, scaleY)
  assert.ok(scaleX > 1)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await handleDrag('nw', 30, 30, true)
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, baseRing, 'Escape cancels gesture')
  const moveStart = await sourceScreenPoint([800, 350])
  await page.mouse.move(moveStart.x, moveStart.y)
  await page.mouse.down()
  await page.mouse.move(moveStart.x + 20, moveStart.y + 15, { steps: 4 })
  await page.mouse.up()
  transformed = (await stored()).objects.find(o => o.id === 'TEST-L')
  baseRing.forEach(([x, y], i) => { near(transformed.polygon[i][0], x + 20 * mmPerScreen); near(transformed.polygon[i][1], y + 15 * mmPerScreen) })
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  // A local edge pushes its two endpoints without moving unrelated corners.
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  const edgeStart = await sourceScreenPoint([800, 100])
  await page.mouse.move(edgeStart.x, edgeStart.y)
  await page.mouse.down()
  await page.mouse.move(edgeStart.x, edgeStart.y + 20, { steps: 4 })
  await page.mouse.up()
  transformed = (await stored()).objects.find(o => o.id === 'TEST-L')
  near(transformed.polygon[0][1], baseRing[0][1] + 20 * mmPerScreen)
  near(transformed.polygon[1][1], baseRing[1][1] + 20 * mmPerScreen)
  assert.deepEqual(transformed.polygon.slice(2), baseRing.slice(2))
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('button', { name: '选择 / 缩放', exact: true }).click()
  await page.getByRole('button', { name: '放大画布', exact: true }).click()
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, baseRing)
  const zoomOrigin = await sourceScreenPoint([0, 0]), zoomUnit = await sourceScreenPoint([100, 100])
  await handleDrag('n', 0, 10)
  transformed = (await stored()).objects.find(o => o.id === 'TEST-L')
  near(transformed.polygon[0][1], baseRing[0][1] + 10000 / (zoomUnit.x - zoomOrigin.x))
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  const cancelHandle = await page.locator('[data-resize-handle="e"]').boundingBox()
  await page.mouse.move(cancelHandle.x + 5, cancelHandle.y + 5)
  await page.mouse.down()
  await page.mouse.move(cancelHandle.x + 35, cancelHandle.y + 5)
  await page.locator('svg[aria-label="空间核对画布"]').dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.up()
  assert.deepEqual((await stored()).objects.find(o => o.id === 'TEST-L').polygon, baseRing, 'pointercancel restores geometry')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await layersButton.click()
  const narrowMenu = await layerSwitches.boundingBox()
  assert.ok(narrowMenu && narrowMenu.x >= 0 && narrowMenu.x + narrowMenu.width <= 390, '窄屏图层菜单完整可见')
  await layersButton.press('Escape')
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.goto(baseUrl + '/canvas?analysisId=CAD-TEST', { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 CAD 会议室', exact: true }).waitFor()
  assert.equal(await selectedArea(), '24.0 m²')
  await assertAlignment([1000, 1000])
  await page.getByRole('button', { name: '放大画布' }).click()
  await assertAlignment([1000, 1000])
  // A fresh analysis gets a new design overlay; its new raw recognition polygon remains intact.
  for (const id of ['CORRECTION-TEST', 'CORRECTION-TEST-2']) {
    await page.goto(baseUrl + '/canvas?analysisId=' + id, { waitUntil: 'networkidle' })
    await choose('L 形办公区')
    const imported = (await stored()).objects.find(o => o.id === id + '-TEST-L')
    assert.deepEqual(imported.polygon, correctedOutline)
    assert.deepEqual(imported.sourcePolygon, source.rooms[1].polygon)
    assert.equal(imported.geometrySource, 'manual_geometry')
    assert.equal(imported.evidenceKind, 'MANUAL')
    assert.equal(imported.confirmed, false)
    assert.equal(imported.reviewUnit, 'source', '继承轮廓不代替比例确认')
    assert.equal(imported.contourCorrection.sourceAnalysisId, 'PREVIOUS-ANALYSIS')
    assert.deepEqual((await stored()).objects.find(o => o.id === id + '-TEST-ROOM').polygon, source.rooms[0].polygon, '旧错位框不覆盖新定位的封闭房间')
    await choose('测试会议室')
    assert.equal(await page.locator('.review-room-item.selected .review-badge').innerText(), '待校准', '继承轮廓未校准比例在空间列表标记待校准')
    assert.equal(await page.locator('[data-layer="design"]>[data-space-problem="true"]').count(), 0, '继承轮廓未校准不标红')
    await choose('L 形办公区')
    await page.reload({ waitUntil: 'networkidle' })
    assert.deepEqual((await stored()).objects.find(o => o.id === imported.id).polygon, correctedOutline)
  }
  // A shared cart line survives deleting one of two spaces and is reduced by reference count.
  serverCart.set('CART-SHARED-ZONE', { lineId: 'CART-SHARED-ZONE', projectId: 'OFFICE-PROJECT-001', productId: 'SHARED-ZONE-PRODUCT', zoneId: 'CORRECTION-TEST-2-TEST-L', zoneName: 'L 形办公区', qty: 2 })
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const sharedFurniture = (id, zoneId) => ({ id, kind: 'furniture', zoneId, furnitureTemplateId: 'desk-straight', productId: 'SHARED-ZONE-PRODUCT', label: id, x: 0, y: 0, w: 1200, h: 600, rotation: 0, layoutConfirmed: true, productSelection: { product: { id: 'SHARED-ZONE-PRODUCT' }, cartLineId: 'CART-SHARED-ZONE', sourceCanvasRevision: 1 } })
    store.objects.push(
      sharedFurniture('BATCH-SHARED-L', 'CORRECTION-TEST-2-TEST-L'),
      sharedFurniture('BATCH-SHARED-ROOM', 'CORRECTION-TEST-2-TEST-ROOM'),
    )
    store.cart.push({ id: 'CART-SHARED-ZONE', projectId: 'OFFICE-PROJECT-001', productId: 'SHARED-ZONE-PRODUCT', zoneId: 'CORRECTION-TEST-2-TEST-L', zoneName: 'L 形办公区', qty: 2 })
    store.saveLocal()
  })
  await batchToggle.click()
  await page.getByTestId('batch-check-CORRECTION-TEST-2-TEST-L').check()
  const sharedZoneUpdate = page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname.endsWith('/cart/CART-SHARED-ZONE')
    && new URL(response.url()).searchParams.get('qty') === '1')
  await batchDelete.click()
  await sharedZoneUpdate
  assert.equal(await page.locator('.review-room-item').count(), 1, '共享行测试只删除勾选一个空间')
  assert.equal((await stored()).cart.find(item => item.id === 'CART-SHARED-ZONE')?.qty, 1, '删除一个空间后共享选品行只扣减一件')
  assert.equal(serverCart.get('CART-SHARED-ZONE')?.qty, 1, '共享选品扣减同步到服务端')
  assert.equal((await stored()).objects.some(object => object.id === 'BATCH-SHARED-ROOM'), true, '其他空间的共享家具保持不动')
  const sharedZoneUndo = page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname.endsWith('/cart/CART-SHARED-ZONE')
    && new URL(response.url()).searchParams.get('qty') === '2')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await sharedZoneUndo
  assert.equal((await stored()).objects.some(object => object.id === 'BATCH-SHARED-L'), true, '撤销恢复被删空间的共享家具')
  assert.equal((await stored()).cart.find(item => item.id === 'CART-SHARED-ZONE')?.qty, 2, '撤销恢复共享选品数量')
  assert.equal(serverCart.get('CART-SHARED-ZONE')?.qty, 2, '撤销后的共享数量同步到服务端')
  // Batch deletion is one history entry and removes associated objects/cart atomically.
  serverCart.set('BATCH-CART-L', { lineId: 'BATCH-CART-L', projectId: 'OFFICE-PROJECT-001', productId: 'BATCH-PRODUCT', zoneId: 'CORRECTION-TEST-2-TEST-L', zoneName: 'L 形办公区', qty: 1 })
  const beforeBatchDelete = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.push({ id: 'BATCH-NOTE-L', kind: 'note', zoneId: 'CORRECTION-TEST-2-TEST-L', x: 0, y: 0, text: '批量删除关联对象' })
    store.cart.push({ id: 'BATCH-CART-L', productId: 'BATCH-PRODUCT', zoneId: 'CORRECTION-TEST-2-TEST-L', zoneName: 'L 形办公区', qty: 1 })
    store.saveLocal()
    return {
      objects: JSON.parse(JSON.stringify(store.objects)), cart: JSON.parse(JSON.stringify(store.cart)),
      undo: store.undoStack.length, revision: store.canvasRevision,
    }
  })
  await batchToggle.click()
  await page.getByTestId('batch-select-pending').click()
  assert.equal(await page.locator('.review-room-batch-check:checked').count(), 2, '待复核选择包含待校准空间')
  assert.equal(await batchDelete.isEnabled(), true)
  const waitBatchCartDelete = id => page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname.endsWith('/cart/' + id))
  const waitBatchCartRestore = id => page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/cart') && response.request().postDataJSON()?.lineId === id)
  const batchDeleteResponses = ['BATCH-CART-L', 'CART-SHARED-ZONE'].map(waitBatchCartDelete)
  await batchDelete.click()
  await Promise.all(batchDeleteResponses)
  assert.equal(serverCart.size, 0, '整批删除同步清空对应服务端选品行')
  assert.equal(await page.locator('.review-room-item').count(), 0, '批量删除移除全部勾选空间')
  assert.equal((await stored()).objects.some(object => object.id === 'BATCH-NOTE-L'), false, '批量删除同步移除关联对象')
  assert.equal((await stored()).cart.some(item => item.id === 'BATCH-CART-L'), false, '批量删除同步移除关联选品')
  assert.equal((await stored()).blank, true, '批量删除全部空间保存空稿标记')
  assert.equal(await page.locator('.review-room-batch-check').count(), 0, '批量删除完成后退出批量模式')
  const afterBatchDelete = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { undo: store.undoStack.length, revision: store.canvasRevision }
  })
  assert.equal(afterBatchDelete.undo, beforeBatchDelete.undo + 1, '整批删除只增加一条撤销记录')
  assert.equal(afterBatchDelete.revision, beforeBatchDelete.revision + 1, '整批删除只增加一次画布修订')
  const batchUndoResponses = ['BATCH-CART-L', 'CART-SHARED-ZONE'].map(waitBatchCartRestore)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await Promise.all(batchUndoResponses)
  assert.deepEqual((await stored()).objects, beforeBatchDelete.objects, '一次撤销恢复整批空间及关联对象')
  assert.deepEqual((await stored()).cart, beforeBatchDelete.cart, '一次撤销恢复整批选品')
  assert.equal(serverCart.get('BATCH-CART-L')?.qty, 1, '撤销恢复服务端独立选品行')
  assert.equal(serverCart.get('CART-SHARED-ZONE')?.qty, 2, '撤销恢复服务端共享选品行')
  const batchRedoResponses = ['BATCH-CART-L', 'CART-SHARED-ZONE'].map(waitBatchCartDelete)
  await page.getByRole('button', { name: '恢复', exact: true }).click()
  await Promise.all(batchRedoResponses)
  assert.equal(await page.locator('.review-room-item').count(), 0, '一次重做再次应用整批删除')
  assert.equal((await stored()).blank, true)
  assert.equal(serverCart.size, 0, '重做同步删除服务端选品行')
  const batchSecondUndoResponses = ['BATCH-CART-L', 'CART-SHARED-ZONE'].map(waitBatchCartRestore)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await Promise.all(batchSecondUndoResponses)
  assert.deepEqual((await stored()).objects, beforeBatchDelete.objects, '重做后仍可一次撤销恢复')
  // Removing an unused space excludes it from the current layout/template and remains undoable.
  await choose('L 形办公区')
  await page.keyboard.press('Delete')
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), false, '键盘 Delete 删除当前空间')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), true, '删除空间可撤销恢复')
  // 右侧空间属性面板已整体移除；Delete 键删除选中空间并可撤销
  assert.equal(await page.locator('.review-inspector').count(), 0, '右侧空间属性面板已整体移除')
  await choose('L 形办公区')
  await page.keyboard.press('Delete')
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), false, 'Delete 键删除当前选中空间')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), true, 'Delete 键删除可撤销恢复')
  // Deleting the last remaining space keeps the canvas intentionally empty
  // even when the route reloads and tries to auto-import the source analysis.
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 L 形办公区', exact: true }).click()
  await page.keyboard.press('Delete')
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 测试会议室', exact: true }).click()
  await page.keyboard.press('Delete')
  assert.equal(await page.locator('[data-review-space-id]').count(), 0, '删除最后空间后列表为空')
  assert.equal((await stored()).blank, true, '最后空间删除后保存空画布标记')
  assert.deepEqual(dialogs, [], '删除空间不再弹出确认框')
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    state.floorPlan = null
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(state))
  })
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.locator('[data-review-space-id]').count(), 0, '刷新不会自动恢复已删除空间')
  assert.equal(serverCart.size, 0, '刷新不会从服务端读回已删除空间的选品')
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').cart.length), 0, '刷新后的前端选品清单与服务端一致')
  // 空白画布（无图纸）手动画区：形状模块拖出毫米空间
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    state.floorPlan = null
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(state))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.getByRole('button', { name: '开始画空间', exact: true }).click()
  const sketchRect = async (left, top, right, bottom) => {
    const box = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
    const pts = [[left, top], [right, top], [right, bottom], [left, bottom]]
    for (const [fx, fy] of pts) await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
    return pts.map(([fx, fy]) => [box.x + box.width * fx, box.y + box.height * fy])
  }
  const sketchDragBox = async (left, top, right, bottom) => {
    const box = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
    await page.mouse.move(box.x + box.width * left, box.y + box.height * top)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * right, box.y + box.height * bottom, { steps: 5 })
    await page.mouse.up()
  }
  // 默认矩形模块：拖出生成
  await sketchDragBox(0.3, 0.25, 0.55, 0.5)
  let drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
  assert.equal(drawn.length, 1, '矩形模块拖出后保存为一个手动空间')
  assert.equal(drawn[0].polygon.length, 4, '矩形模块生成四顶点轮廓')
  assert.equal(drawn[0].reviewUnit, 'mm', '空白画布画区直接为毫米单位')
  assert.equal(drawn[0].evidenceKind, 'MANUAL', '手画空间标记人工来源')
  assert.ok(drawn[0].actualWidthMm % 100 === 0 && drawn[0].actualWidthMm > 1000, '毫米场景画区取整到 100mm')
  // 空间改名：点击列表中的空间名就地改名（无独立改名按钮）
  await page.locator('.review-room-item .review-room-name').first().click()
  const manualRename = page.getByRole('textbox', { name: /^重命名空间/ })
  await manualRename.fill('手画开放办公区')
  await manualRename.press('Enter')
  await page.getByText('手画开放办公区', { exact: true }).first().waitFor()
  // L 形模块：拖包围盒生成六顶点轮廓
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await page.locator('[data-testid="sketch-shape-L"]').click()
  await sketchDragBox(0.62, 0.55, 0.8, 0.75)
  drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
  assert.equal(drawn.length, 2, 'L 形模块保存第二个空间')
  assert.equal(drawn[1].polygon.length, 6, 'L 形模块生成六顶点轮廓')
  // 旋转模块：90° 旋转后拖出的矩形宽深互换（用同相机的未旋转 L 形推导像素比例，容差含 100mm 取整）
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await page.getByLabel('画区旋转角度（度）').fill('90')
  {
    const box = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
    await sketchDragBox(0.62, 0.1, 0.8, 0.3)
    drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
    assert.equal(drawn.length, 3, '旋转矩形保存为第三个空间')
    const l2 = drawn[1].polygon.map(p => p[0])
    const w2 = Math.max(...l2) - Math.min(...l2)
    const pxPerMm = (0.18 * box.width) / w2
    const expW = (0.3 - 0.1) * box.height / pxPerMm
    const expH = (0.8 - 0.62) * box.width / pxPerMm
    assert.ok(Math.abs(drawn[2].actualWidthMm - expW) <= 100 && Math.abs(drawn[2].actualDepthMm - expH) <= 100,
      '旋转 90° 后宽深互换：' + drawn[2].actualWidthMm + 'x' + drawn[2].actualDepthMm + ' ≈ ' + Math.round(expW) + 'x' + Math.round(expH))
  }
  // 逐点描：毫米场景逐顶点核对存盘几何与点击位置（Y 不翻转）
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await page.locator('[data-testid="sketch-shape-poly"]').click()
  const lFractions = [[0.1, 0.55], [0.25, 0.55], [0.25, 0.65], [0.2, 0.65], [0.2, 0.75], [0.1, 0.75]]
  {
    const box = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
    for (const [fx, fy] of lFractions) await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
  }
  await page.locator('[data-testid="sketch-save"]').click()
  drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
  assert.equal(drawn.length, 4, '逐点描保存第四个空间')
  const ring = drawn[3].polygon
  assert.equal(ring.length, 6, '逐点描 L 形保留全部顶点')
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1])
  const rx = Math.max(...xs) - Math.min(...xs), ry = Math.max(...ys) - Math.min(...ys)
  const fxSpan = 0.25 - 0.1, fySpan = 0.75 - 0.55
  ring.forEach(([px, py], i) => {
    const expectX = Math.min(...xs) + (lFractions[i][0] - 0.1) / fxSpan * rx
    const expectY = Math.min(...ys) + (lFractions[i][1] - 0.55) / fySpan * ry
    assert.ok(Math.abs(px - expectX) < rx * 0.03 && Math.abs(py - expectY) < ry * 0.03, '顶点 ' + i + ' 与点击位置一致（坐标未翻转）')
  })
  assert.ok(await advance().isDisabled(), '手画毫米空间未复核确认前同样不能进入家具排版')
  await page.getByTestId('confirm-all-review').click()
  await page.locator('.review-toast').getByText('已确认', { exact: false }).waitFor()
  {
    const gate = await page.evaluate(() => {
      const advanceBtn = document.querySelector('[data-testid="advance-layout"]')
      return {
        advanceDisabled: advanceBtn?.getAttribute('aria-disabled'),
        advanceTitle: advanceBtn?.getAttribute('title'),
        pendingCount: document.querySelector('.pending-total')?.innerText,
      }
    })
    assert.equal(gate.advanceDisabled, 'true', '手画空间相互重叠，复核确认后仍不能进入家具排版')
    assert.match(gate.advanceTitle || '', /边界重叠/, '门禁提示包含边界重叠原因')
    assert.match(gate.pendingCount || '', /^[1-9]\d* 待复核$/, '即使旧凭据为 CONFIRMED，重叠空间仍计入待复核')
    assert.equal(await page.getByTestId('confirm-all-review').count(), 1, '重叠空间仍可发起服务端重新核对')
  }
  assert.ok(await advance().isDisabled(), '手画空间相互重叠，复核确认后仍不能进入家具排版（边界重叠阻断）')
  // Esc 取消不留下空间
  const beforeSketchUndo = (await stored()).objects
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await sketchRect(0.1, 0.1, 0.2, 0.2)
  assert.equal(await page.getByRole('button', { name: '撤销', exact: true }).isDisabled(), true, '画区期间撤销按钮禁用')
  await page.keyboard.press('Control+z')
  assert.deepEqual((await stored()).objects, beforeSketchUndo, '画区期间 Ctrl+Z 不撤销空间')
  await page.keyboard.press('Escape')
  // 只取消焦点，避免点到顶部的首页链接而离开画布。
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
  assert.equal(drawn.length, 4, 'Esc 取消画区不产生空间')
  // 逐点描 Enter 快捷保存（输入框聚焦时不拦截）
  await page.getByRole('button', { name: '画新空间', exact: true }).click()
  await page.locator('[data-testid="sketch-shape-poly"]').click()
  {
    const box = await page.locator('.space-review svg[aria-label="空间核对画布"]').first().boundingBox()
    for (const [fx, fy] of [[0.6, 0.1], [0.75, 0.1], [0.75, 0.25]]) await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
  }
  await page.getByText(/已选 3 点（Enter 保存）/).waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
  assert.equal(drawn.length, 5, 'Enter 保存逐点描空间')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.waitForTimeout(200)
  drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
  assert.equal(drawn.length, 4, '撤销移除 Enter 保存的空间')
  // 已画空间旋转：绕质心、屏幕顺时针为正（存储环 Y 向下，正角即屏幕顺时针），逐顶点核对
  {
    const centroid = ring => {
      let twiceArea = 0, cx = 0, cy = 0
      for (let i = 0; i < ring.length; i++) {
        const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length]
        const cross = x0 * y1 - x1 * y0
        twiceArea += cross; cx += (x0 + x1) * cross; cy += (y0 + y1) * cross
      }
      return { x: cx / (3 * twiceArea), y: cy / (3 * twiceArea) }
    }
    const rotate = (ring, angleDeg) => {
      const c = centroid(ring), rad = angleDeg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad)
      return ring.map(([x, y]) => [c.x + (x - c.x) * cos - (y - c.y) * sin, c.y + (x - c.x) * sin + (y - c.y) * cos])
    }
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 手动空间 4', exact: true }).click()
    await page.locator('[data-testid="rotate-form"]').waitFor()
    const before = drawn[3].polygon
    assert.equal(before.length, 6, '以六顶点 L 形验证任意多边形旋转')
    await page.getByLabel('空间旋转角度（度，顺时针为正）').fill('30')
    // 调整角度只预览不落库
    {
      const during = (await stored()).objects.find(object => object.id === drawn[3].id)
      during.polygon.forEach(([px, py], i) => {
        assert.ok(Math.abs(px - before[i][0]) < 1e-9 && Math.abs(py - before[i][1]) < 1e-9, '输入角度未应用前存盘几何不变')
      })
    }
    await page.locator('[data-testid="apply-rotation"]').click()
    await page.waitForTimeout(200)
    let rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    const expected = rotate(before, 30)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - expected[i][0]) < 1e-6 && Math.abs(py - expected[i][1]) < 1e-6, '旋转后顶点 ' + i + ' 与质心旋转 30° 一致')
    })
    assert.ok(rotated.actualWidthMm > 0 && rotated.actualDepthMm > 0, '旋转后尺寸派生自新轮廓')
    // 再转 -30° 回到原轮廓（质心不动点，连续旋转不漂移）；Enter 热键应用
    await page.getByLabel('空间旋转角度（度，顺时针为正）').fill('-30')
    await page.getByLabel('空间旋转角度（度，顺时针为正）').press('Enter')
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - before[i][0]) < 1e-6 && Math.abs(py - before[i][1]) < 1e-6, '反向旋转 30° 恢复原轮廓')
    })
    // 撤销恢复旋转前状态
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - before[i][0]) < 1e-6 && Math.abs(py - before[i][1]) < 1e-6, '撤销恢复旋转前轮廓')
    })
    // 点击空白处只是放弃预览，不会应用
    await page.getByLabel('空间旋转角度（度，顺时针为正）').fill('15')
    {
      const box = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
      await page.mouse.click(box.x + box.width * 0.05, box.y + box.height * 0.95)
    }
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - before[i][0]) < 1e-9 && Math.abs(py - before[i][1]) < 1e-9, '点击空白处不应用旋转')
    })
    // 预览放弃后「应用」仍按当前角度提交
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 手动空间 4', exact: true }).click()
    await page.locator('[data-testid="apply-rotation"]').click()
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    const expected15 = rotate(before, 15)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - expected15[i][0]) < 1e-6 && Math.abs(py - expected15[i][1]) < 1e-6, '点「应用」提交 15° 旋转')
    })
    // Esc 取消预览：之后点击画布同样不应用
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 手动空间 4', exact: true }).click()
    await page.getByLabel('空间旋转角度（度，顺时针为正）').fill('10')
    await page.getByLabel('空间旋转角度（度，顺时针为正）').press('Escape')
    {
      const box = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
      await page.mouse.click(box.x + box.width * 0.05, box.y + box.height * 0.95)
    }
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - expected15[i][0]) < 1e-6 && Math.abs(py - expected15[i][1]) < 1e-6, 'Esc 取消后点击画布不应用')
    })
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - before[i][0]) < 1e-6 && Math.abs(py - before[i][1]) < 1e-6, '撤销已应用的旋转')
    })
    // 一键旋转 90°：点击即应用，无需输入角度
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 手动空间 4', exact: true }).click()
    await page.locator('[data-testid="rotate-90"]').click()
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    const expected90 = rotate(before, 90)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - expected90[i][0]) < 1e-6 && Math.abs(py - expected90[i][1]) < 1e-6, '一键旋转 90° 逐顶点一致')
    })
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page.waitForTimeout(200)
    rotated = (await stored()).objects.find(object => object.id === drawn[3].id)
    rotated.polygon.forEach(([px, py], i) => {
      assert.ok(Math.abs(px - before[i][0]) < 1e-6 && Math.abs(py - before[i][1]) < 1e-6, '撤销一键 90° 旋转')
    })
  }
  // 合并/剔除（GEOM-014）：两个相邻矩形合并为大矩形；重叠剔除收窄轮廓；拒绝分支与撤销
  {
    const zoneCount = async () => (await stored()).objects.filter(object => object.kind === 'zone').length
    const zoneById = async (id) => (await stored()).objects.find(object => object.id === id)
    const ringBounds = ring => ({ minX: Math.min(...ring.map(p => p[0])), maxX: Math.max(...ring.map(p => p[0])), minY: Math.min(...ring.map(p => p[1])), maxY: Math.max(...ring.map(p => p[1])) })
    // 存储坐标（环 Y 向下）→ 客户端坐标：每次从任一多边形空间的路径重建映射，免疫相机平移缩放
    const worldToClient = async (sx, sy) => {
      const zone = (await stored()).objects.find(object => object.kind === 'zone' && object.polygon?.length >= 3)
      const d = await page.locator(`svg[aria-label="空间核对画布"] [data-space-id="${zone.id}"] path`).first().getAttribute('d')
      const svgBox = await page.locator('.space-review svg[aria-label="空间核对画布"]').first().boundingBox()
      const pts = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])])
      const world = zone.polygon.map(([x, y]) => [x, -y])
      const sMinX = Math.min(...pts.map(p => p[0])), sMaxX = Math.max(...pts.map(p => p[0]))
      const sMinY = Math.min(...pts.map(p => p[1])), sMaxY = Math.max(...pts.map(p => p[1]))
      const wMinX = Math.min(...world.map(p => p[0])), wMaxX = Math.max(...world.map(p => p[0]))
      const wMinY = Math.min(...world.map(p => p[1])), wMaxY = Math.max(...world.map(p => p[1]))
      const kx = (sMaxX - sMinX) / (wMaxX - wMinX), ky = (sMaxY - sMinY) / (wMaxY - wMinY)
      return { x: svgBox.x + sMinX + (sx - wMinX) * kx, y: svgBox.y + sMaxY - (-sy - wMinY) * ky }
    }
    const worldClick = async (sx, sy) => { const p = await worldToClient(sx, sy); await page.mouse.click(p.x, p.y) }
    const worldDrag = async (x1, y1, x2, y2) => {
      const a = await worldToClient(x1, y1), b = await worldToClient(x2, y2)
      await page.mouse.move(a.x, a.y)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 5 })
      await page.mouse.up()
    }
    const before = await zoneCount()
    await page.getByRole('button', { name: '画新空间', exact: true }).click()
    await page.locator('[data-testid="sketch-shape-rect"]').click()
    await page.getByLabel('画区旋转角度（度）').fill('0')
    await sketchDragBox(0.35, 0.58, 0.5, 0.75)
    let zonesNow = (await stored()).objects.filter(object => object.kind === 'zone')
    const mergeA = zonesNow[zonesNow.length - 1]
    const boundsA = ringBounds(mergeA.polygon)
    // 邻接空间 B：贴着 A 右边画出（共享边；世界坐标驱动，免疫相机漂移）
    await page.getByRole('button', { name: '画新空间', exact: true }).click()
    await page.locator('[data-testid="sketch-shape-rect"]').click()
    await worldDrag(boundsA.maxX, boundsA.minY, boundsA.maxX + 600, boundsA.maxY)
    zonesNow = (await stored()).objects.filter(object => object.kind === 'zone')
    const mergeB = zonesNow[zonesNow.length - 1]
    const boundsB = ringBounds(mergeB.polygon)
    assert.equal(await zoneCount(), before + 2, '合并前画好两个相邻空间')
    assert.equal(boundsB.minX, boundsA.maxX, 'B 与 A 共享边')
    const midAY = (boundsA.minY + boundsA.maxY) / 2
    // 拒绝：从空间列表明确选择不相交空间，避免重叠轮廓造成画布命中歧义。
    await page.locator('[data-testid="tool-merge"]').click()
    await page.locator('[data-testid="boolean-bar"]').waitFor()
    await page.getByTestId('boolean-bar').getByText('按 Esc 或', { exact: true }).waitFor()
    await captureReview('exit-merge')
    await worldClick((boundsA.minX + boundsA.maxX) / 2, midAY)
    await page.getByTestId('boolean-bar').getByText('第 2/2 步：点击要并入', { exact: false }).waitFor()
    await page.locator('[data-testid="tool-merge"]').click()
    await page.getByTestId('boolean-bar').getByText('第 2/2 步：点击要并入', { exact: false }).waitFor()
    assert.equal(await page.getByTestId('boolean-bar').getByText('第 1/2 步', { exact: false }).count(), 0, '再次点击合并空间不得清空第一次点选')
    let disjointZone
    for (const zone of zonesNow.slice(0, -2)) {
      const bounds = ringBounds(zone.polygon)
      const disjoint = bounds.maxX < boundsA.minX || bounds.minX > boundsA.maxX
        || bounds.maxY < boundsA.minY || bounds.minY > boundsA.maxY
      if (!disjoint) continue
      disjointZone = zone
      break
    }
    assert.ok(disjointZone, '存在不相交空间')
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + disjointZone.name, exact: true }).click()
    await page.locator('.review-toast').getByText('不相连', { exact: false }).waitFor()
    assert.equal(await zoneCount(), before + 2, '不相连合并不改动空间')
    assert.deepEqual((await zoneById(mergeA.id)).polygon, mergeA.polygon, '不相连合并不改动轮廓')
    await page.getByTestId('boolean-bar').getByText('第 1/2 步', { exact: false }).waitFor()
    const mergeError = page.locator('.review-result-host .review-toast[data-type="error"]')
    await mergeError.waitFor()
    assert.equal(await mergeError.evaluate(element => getComputedStyle(element.closest('.review-result-host')).position), 'absolute', '顶部提示脱离布局，避免改变画布坐标')
    assert.equal(await mergeError.evaluate(element => getComputedStyle(element).fontSize), '15px')
    assert.equal(await mergeError.evaluate(element => getComputedStyle(element).fontWeight), '600')
    assert.equal(await mergeError.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 241, 241)')
    assert.equal(await mergeError.getByRole('button', { name: '关闭结果提示', exact: true }).count(), 0, '普通失败消息不提供非退出含义的关闭 ×')
    await page.getByTestId('boolean-bar').waitFor()
    assert.equal(await page.locator('[data-testid="boolean-cancel"]').count(), 0, '旧取消按钮已移除')
    await page.getByTestId('cancel-boolean').click()
    await page.getByTestId('boolean-bar').waitFor({ state: 'detached' })
    // Esc 直接退出，不再只清除第一次点选
    await page.locator('[data-testid="tool-merge"]').click()
    await worldClick((boundsA.minX + boundsA.maxX) / 2, midAY)
    await page.getByTestId('boolean-bar').getByText('第 2/2 步：点击要并入', { exact: false }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByTestId('boolean-bar').waitFor({ state: 'detached' })
    // 成功合并：A 保留，B 并入并删除
    await page.locator('[data-testid="tool-merge"]').click()
    await worldClick((boundsA.minX + boundsA.maxX) / 2, midAY)
    await worldClick((boundsB.minX + boundsB.maxX) / 2, (boundsB.minY + boundsB.maxY) / 2)
    await page.locator('.review-toast').getByText('并入', { exact: false }).waitFor()
    assert.equal(await zoneCount(), before + 1, '合并后只剩一个空间')
    const merged = await zoneById(mergeA.id)
    assert.equal(merged.polygon.length, 4, '相邻矩形合并为大矩形')
    assert.equal(Math.round(merged.actualWidthMm), Math.round(mergeA.actualWidthMm + mergeB.actualWidthMm), '合并宽度为两空间之和')
    assert.ok(!(await stored()).objects.some(object => object.id === mergeB.id), '被并入空间已删除')
    // 撤销一次完整恢复两个空间
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page.waitForTimeout(200)
    assert.equal(await zoneCount(), before + 2, '撤销恢复两个空间')
    assert.deepEqual((await zoneById(mergeA.id)).polygon, mergeA.polygon, '撤销恢复保留空间轮廓')
    assert.ok(await zoneById(mergeB.id), '撤销恢复被并入空间')
    // 拒绝：剔除不相交空间
    await page.locator('[data-testid="tool-subtract"]').click()
    await page.getByTestId('boolean-bar').getByText('按 Esc 或', { exact: true }).waitFor()
    await captureReview('exit-subtract')
    await worldClick((boundsA.minX + boundsA.maxX) / 2, midAY)
    await page.getByTestId('boolean-bar').getByText('第 2/2 步：点击与', { exact: false }).waitFor()
    await page.locator('[data-testid="tool-subtract"]').click()
    await page.getByTestId('boolean-bar').getByText('第 2/2 步：点击与', { exact: false }).waitFor()
    assert.equal(await page.getByTestId('boolean-bar').getByText('第 1/2 步', { exact: false }).count(), 0, '再次点击剔除区域不得清空第一次点选')
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + disjointZone.name, exact: true }).click()
    await page.locator('.review-toast').getByText('没有重叠区域', { exact: false }).waitFor()
    assert.deepEqual((await zoneById(mergeA.id)).polygon, mergeA.polygon, '不相交剔除不改动轮廓')
    await page.getByTestId('cancel-boolean').click()
    await page.getByTestId('boolean-bar').waitFor({ state: 'detached' })
    await page.locator('[data-testid="tool-subtract"]').click()
    await worldClick((boundsA.minX + boundsA.maxX) / 2, midAY)
    await page.getByTestId('boolean-bar').getByText('第 2/2 步：点击与', { exact: false }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByTestId('boolean-bar').waitFor({ state: 'detached' })
    await page.getByRole('button', { name: '画新空间', exact: true }).click()
    await page.locator('[data-testid="sketch-shape-rect"]').click()
    await worldDrag(boundsA.minX + mergeA.actualWidthMm / 2, boundsA.minY - 400, boundsA.maxX + 600, boundsA.maxY + 400)
    zonesNow = (await stored()).objects.filter(object => object.kind === 'zone')
    const cutter = zonesNow[zonesNow.length - 1]
    const cutterLeft = ringBounds(cutter.polygon).minX
    await page.locator('[data-testid="tool-subtract"]').click()
    await worldClick(boundsA.minX + 150, midAY)
    await worldClick(boundsA.maxX + 300, midAY)
    await page.locator('.review-toast').getByText('裁掉与', { exact: false }).waitFor()
    assert.equal(await zoneCount(), before + 3, '剔除不删除刀具空间')
    const trimmed = await zoneById(mergeA.id)
    assert.equal(trimmed.polygon.length, 4, '剔除后仍为矩形')
    assert.equal(ringBounds(trimmed.polygon).minX, boundsA.minX, '剔除保留左缘不动')
    assert.ok(Math.abs(trimmed.actualWidthMm - (cutterLeft - boundsA.minX)) <= 1, '剔除后宽度收窄到刀具左缘')
    assert.deepEqual((await zoneById(cutter.id)).polygon, cutter.polygon, '刀具空间保持不动')
    // 撤销恢复剔除前轮廓
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page.waitForTimeout(200)
    assert.deepEqual((await zoneById(mergeA.id)).polygon, mergeA.polygon, '撤销恢复剔除前轮廓')
    // 清理刀具空间，避免与后续段落的空间重叠提示叠加
    await worldClick(boundsA.maxX + 300, midAY)
    await page.keyboard.press('Delete')
    await page.waitForTimeout(200)
    assert.equal(await zoneCount(), before + 2, '刀具空间已删除')
    // 恢复后续段落依赖的选中空间
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 手动空间 4', exact: true }).click()
  }
  // 手画空间场景的 4 个空间相互重叠（按方案 A 触发复核阻断），
  // 后续窗标注测试需要无重叠的干净画布。删除多余空间，只保留"手动空间 4"。
  for (const name of ['手画开放办公区', '手动空间 2', '手动空间 3', '手动空间 5', '手动空间 6']) {
    const sel = page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + name, exact: true })
    if (await sel.count() === 0) continue
    await sel.click()
    await page.keyboard.press('Delete')
  }
  // 窗标注（GEOM-015）：单空间焦点内沿墙拖出窗矩形；仅标注——不扣面积、不改轮廓、可撤销
  {
    const zoneById = async (id) => (await stored()).objects.find(object => object.id === id)
    const ringBounds = ring => ({ minX: Math.min(...ring.map(p => p[0])), maxX: Math.max(...ring.map(p => p[0])), minY: Math.min(...ring.map(p => p[1])), maxY: Math.max(...ring.map(p => p[1])) })
    const zone4 = (await stored()).objects.find(object => object.kind === 'zone' && object.name === '手动空间 4')
    const zb = ringBounds(zone4.polygon)
    const polygonBefore = JSON.stringify(zone4.polygon)
    // 焦点模式只渲染当前空间，映射固定从手动空间 4 的路径重建
    const worldToClient = async (sx, sy) => {
      const d = await page.locator(`svg[aria-label="空间核对画布"] [data-space-id="${zone4.id}"] path`).first().getAttribute('d')
      const svgBox = await page.locator('.space-review svg[aria-label="空间核对画布"]').first().boundingBox()
      const pts = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])])
      const world = zone4.polygon.map(([x, y]) => [x, -y])
      const sMinX = Math.min(...pts.map(p => p[0])), sMaxX = Math.max(...pts.map(p => p[0]))
      const sMinY = Math.min(...pts.map(p => p[1])), sMaxY = Math.max(...pts.map(p => p[1]))
      const wMinX = Math.min(...world.map(p => p[0])), wMaxX = Math.max(...world.map(p => p[0]))
      const wMinY = Math.min(...world.map(p => p[1])), wMaxY = Math.max(...world.map(p => p[1]))
      const kx = (sMaxX - sMinX) / (wMaxX - wMinX), ky = (sMaxY - sMinY) / (wMaxY - wMinY)
      return { x: svgBox.x + sMinX + (sx - wMinX) * kx, y: svgBox.y + sMaxY - (-sy - wMinY) * ky }
    }
    const worldDrag = async (x1, y1, x2, y2) => {
      const a = await worldToClient(x1, y1), b = await worldToClient(x2, y2)
      await page.mouse.move(a.x, a.y)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 5 })
      await page.mouse.up()
    }
    await confirmAllReviews(page)
    await page.getByRole('button', { name: '放大核对当前空间', exact: true }).click()
    await page.getByRole('button', { name: '进入家具排版 →', exact: true }).click()
    await page.getByTestId('toolbar-constraints').click()
    await page.getByTestId('constraint-tool-WINDOW').click()
    const designBox = await page.locator(`polygon[data-id="${zone4.id}"]`).boundingBox()
    await page.mouse.move(designBox.x + 80, designBox.y + 80)
    await page.mouse.down()
    await page.mouse.move(designBox.x + 140, designBox.y + 120, { steps: 5 })
    await page.mouse.up()
    const withWindow = await zoneById(zone4.id)
    assert.equal(withWindow.obstacles?.length, 1, '窗障碍已保存到当前空间')
    assert.equal(withWindow.obstacles[0].kind, 'WINDOW', '障碍类型为窗')
    assert.equal(withWindow.obstacles[0].excludesFloorArea, false, '窗不扣面积')
    assert.equal(JSON.stringify(withWindow.polygon), polygonBefore, '窗不改变空间轮廓')
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page.waitForTimeout(200)
    assert.equal((await zoneById(zone4.id)).obstacles?.length || 0, 0, '撤销移除窗标注')
    await page.getByRole('button', { name: '返回空间总览', exact: true }).first().click()
    await page.getByRole('button', { name: '显示全部空间', exact: true }).click()
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 手动空间 4', exact: true }).click()
  }
  // L 形空间没有矩形宽度字段；用真实画区入口创建独立矩形，恢复完整编辑覆盖。
  await page.keyboard.press('Delete')
  await page.getByRole('button', { name: '开始画空间', exact: true }).click()
  await page.getByTestId('sketch-shape-rect').click()
  await sketchDragBox(0.3, 0.25, 0.65, 0.6)
  const editableRoom = (await stored()).objects.find(object => object.kind === 'zone')
  assert.equal(editableRoom.polygon.length, 4, '尺寸编辑使用矩形测试数据')
  await page.locator('.review-room-name').filter({ hasText: editableRoom.name }).click()
  const renameInput = page.getByRole('textbox', { name: '重命名空间 ' + editableRoom.name, exact: true })
  await renameInput.fill('开放办公区 A')
  await renameInput.press('Enter')
  await page.getByText('开放办公区 A', { exact: true }).first().waitFor()
  assert.ok((await stored()).objects.some(object => object.kind === 'zone' && object.name === '开放办公区 A'), '列表改名已保存')
  // 复核确认后可从总览进入排版
  await confirmAllReviews(page)
  await advance().click()
  await page.getByTestId('product-scheme').waitFor()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('functional-category-workstation').click()
  await page.getByTestId('apply-layout').waitFor()
  await page.getByRole('button', { name: '返回空间总览', exact: true }).first().click()
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区 A', exact: true }).click()
  await page.locator('.space-label-editable').click()
  const inline = page.getByTestId('label-inline')
  await inline.waitFor()
  await inline.getByLabel('画布空间名称').fill('画布改名区')
  await inline.getByLabel('画布空间用途').selectOption('MEETING_ROOM')
  await inline.getByLabel('画布空间宽度（毫米）').fill('5200')
  await inline.getByRole('button', { name: '保存', exact: true }).click()
  const edited = (await stored()).objects.find(object => object.kind === 'zone' && object.name === '画布改名区')
  assert.ok(edited, '画布标签改名已保存')
  assert.equal(edited.zoneType, 'MEETING_ROOM', '画布标签改用途已保存')
  assert.equal(edited.actualWidthMm, 5200, '画布标签改宽度已保存并联动轮廓')
  // 暂停中的结果提示跟随宿主卸载；用真实删除按钮触发 CanvasBoard 消息。
  await page.evaluate(zoneId => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === zoneId)
    const xs = zone.polygon.map(point => point[0]), ys = zone.polygon.map(point => point[1])
    const centerX = (Math.min(...xs) + Math.max(...xs)) / 2, centerY = (Math.min(...ys) + Math.max(...ys)) / 2
    for (const [index, id] of ['NOTIFY-CLEANUP-A', 'NOTIFY-CLEANUP-B'].entries()) {
      store.addObject({ id, kind: 'furniture', zoneId, furnitureTemplateId: 'desk-straight', productId: '', label: id, x: centerX - 600 + index * 700, y: centerY - 200, w: 600, h: 400, rotation: 0, layoutConfirmed: false })
    }
  }, edited.id)
  await confirmAllReviews(page)
  await advance().click()
  await page.getByTestId('office-design-canvas').waitFor()
  await page.getByTestId('office-design-canvas').locator('[data-id="NOTIFY-CLEANUP-A"]').click()
  await page.getByRole('button', { name: '删除选中模块', exact: true }).click()
  const deletedMessage = page.locator('[data-scope="canvas-board"]').getByText('已删除模块，可点击工具栏撤销恢复', { exact: true })
  await deletedMessage.waitFor()
  await page.locator('[data-scope="canvas-board"]').hover()
  await page.getByRole('button', { name: '返回空间总览', exact: true }).first().dispatchEvent('click')
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await confirmAllReviews(page)
  await advance().click()
  await page.getByTestId('office-design-canvas').waitFor()
  assert.equal(await page.locator('[data-scope="canvas-board"]').count(), 0, '暂停提示卸载后不得在重新进入时复活')
  await page.getByTestId('office-design-canvas').locator('[data-id="NOTIFY-CLEANUP-B"]').click()
  await page.getByRole('button', { name: '删除选中模块', exact: true }).click()
  await deletedMessage.waitFor()
  assert.equal(await page.locator('[data-scope="canvas-board"]').getByRole('button', { name: '关闭结果提示', exact: true }).count(), 0, '排版结果消息不提供非退出含义的关闭 ×')
  await page.mouse.move(0, 0)
  await deletedMessage.waitFor({ state: 'detached', timeout: 7000 })
  assert.equal(await page.locator('[data-scope="canvas-board"]').count(), 0, '卸载后新消息仍可正常自动消失')
  assert.ok(profileRequests.every(url => new URL(url).pathname === '/api/v1/office/projects'), '只调用新项目树接口，不调用已删除的项目资料详情接口')
  assert.deepEqual(errors, [])
  console.log('空间核对 UI 回归通过：统一坐标、原图/轮廓/尺寸图层（工具栏图层菜单）、画布左上角用途下拉、毫米编辑与撤销（画布标签内联尺寸）、复核确认门禁（未确认拦截直达地址与页脚按钮、一键复核全部确认、徽标统一待复核/可用、边界重叠阻断且计入待复核、确认后刷新恢复排版）、比例和几何校验、图片两点校准、L 形顶点拖动、凹角重描、八点自由变换/等比缩放/平移/整边推拉、缩放后坐标、取消与撤销、刷新恢复、移动布局、新识别沿用同图人工轮廓、来源与比例保留、旧错位框保护、手动画区（矩形/L 形模块拖拽与逐点描、毫米取整、90° 旋转宽深互换、逐顶点坐标、已画空间质心旋转（输入预览不落库、仅 Enter/应用提交、点空白或 Esc 放弃）与撤销、总览列表与画布标签两处改名、画布名称标签快捷编辑属性、Esc 取消、逐点描 Enter 快捷保存与撤销、空间合并/剔除（相邻合并、重叠剔除、不相连/无重叠拒绝、撤销恢复）、单空间窗标注（不扣面积、不改轮廓、撤销移除）、右栏空间属性面板整体移除）。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
