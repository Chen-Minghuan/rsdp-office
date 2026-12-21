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
    if (path.endsWith('/canvas/cart-transaction') && route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: {
        canvas: { ...body.canvas, projectId: 'OFFICE-PROJECT-001', schemeToken: 'MOCK-SCHEME-' + body.canvas.revision },
        cart: body.cart,
      } }) })
    }
    const data = path.includes('/floor-plan/CORRECTION-TEST') ? correctionSource(path.split('/').at(-1)) : path === '/api/v1/floor-plan/REVIEW-TEST' ? source : path === '/api/v1/floor-plan/CAD-TEST' ? cadSource : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const advance = () => page.getByTestId('enter-room')
  const choose = name => page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + name, exact: true }).click()
  const deleteFromList = async name => {
    const toggle = page.getByTestId('batch-space-toggle')
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
    await page.getByRole('checkbox', { name: '批量选择 ' + name, exact: true }).check()
    await page.getByTestId('batch-delete-spaces').click()
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + name, exact: true }).waitFor({ state: 'detached' })
  }
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  const waitForStoredZone = (id, present) => page.waitForFunction(({ id, present }) => {
    const state = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return state.objects.some(object => object.id === id) === present
  }, { id, present })
  // 普通选择只读；显式进入编辑轮廓后，可点画布标签做名称、用途和数值尺寸编辑。
  const selectedArea = () => page.locator('.review-room-item.selected .review-room-area').innerText()
  const openLabelEditor = async () => {
    if (await page.getByTestId('edit-bar').count() === 0) await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
    await page.locator('.space-label-editable').click()
    const form = page.locator('[data-testid="label-inline"]')
    await form.waitFor()
    return form
  }
  const labelResize = async (width) => {
    const form = await openLabelEditor()
    await form.getByTestId('label-width-input').fill(String(width))
    await form.getByRole('button', { name: '保存', exact: true }).click()
    if (await page.getByTestId('cancel-edit').count()) await page.getByTestId('cancel-edit').click()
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

  async function clickReviewBlank() {
    const box = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
    assert.ok(box)
    for (const [fx, fy] of [[0.02, 0.5], [0.98, 0.95], [0.5, 0.98], [0.05, 0.05], [0.95, 0.05]]) {
      const x = box.x + box.width * fx, y = box.y + box.height * fy
      const tag = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName?.toLowerCase() || '', [x, y])
      if (tag !== 'svg' && tag !== 'image') continue
      await page.mouse.click(x, y)
      return
    }
    throw new Error('未找到可点击的画布空白处')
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
  const reviewSpaceSwitcher = page.getByTestId('design-space-switcher')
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
  const longReviewName = longReviewButton.locator('span').first()
  assert.ok(await longReviewName.evaluate(element => element.scrollWidth > element.clientWidth), '核对空间长名称应在自身宽度内省略')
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
  assert.equal(reviewRequests.at(-1)?.confirmSource, 'SYSTEM_AUTO', '点击进入房间仅为当前空间签发系统核验凭据')
  const automaticallyChecked = (await stored()).objects.filter(item => item.kind === 'zone')
  assert.equal(automaticallyChecked.length, reviewFloorAnalysis.rooms.length)
  const enteredRoomReview = automaticallyChecked.find(zone => zone.id === 'ROOM-001')
  assert.equal(enteredRoomReview.reviewConfirmation?.confirmSource, 'SYSTEM_AUTO', '进入房间只自动复核当前选中空间')
  assert.equal(enteredRoomReview.reviewConfirmation?.confirmedByUserId ?? null, null)
  assert.ok(automaticallyChecked.filter(zone => zone.id !== 'ROOM-001').every(zone => zone.reviewConfirmation?.status !== 'CONFIRMED'), '进入当前房间不自动确认其他空间')
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.notEqual((await stored()).objects.find(zone => zone.id === 'ROOM-002').reviewConfirmation?.confirmSource, 'SYSTEM_AUTO', '未选中的其他空间不因进入当前房间而自动复核')
  assert.equal(await page.locator('.review-room-item .review-badge:has-text("复核失效")').count(), 1, '其他空间原有失效凭据不被进入当前房间自动修复')
  assert.equal(await page.locator('.review-room-item .review-badge[data-review-source="SYSTEM_AUTO"]').first().innerText(), '系统已核验')
  await page.getByTestId('confirm-review-ROOM-001').click()
  await page.getByTestId('confirm-review-ROOM-001').waitFor({ state: 'detached' })
  assert.equal(reviewRequests.at(-1)?.confirmSource, 'MANUAL', '用户可对系统已核验空间执行人工确认')
  await confirmAllReviews(page)
  assert.equal(reviewRequests.at(-1)?.confirmSource, 'MANUAL', '一键复核保留显式人工确认')
  assert.ok((await stored()).objects.filter(item => item.kind === 'zone').every(zone => zone.reviewConfirmation?.confirmSource === 'MANUAL'))
  assert.equal(await page.locator('.review-room-item .review-badge').first().innerText(), '可用', '人工确认后显示可用')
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
  const selectedSpaceOutline = page.locator('[data-layer="design"] [data-space-id="ROOM-001"] > path')
  assert.ok(Number(await selectedSpaceOutline.getAttribute('stroke-width')) >= 3.5, '普通选中房间使用加粗实际轮廓')
  assert.equal(await selectedSpaceOutline.getAttribute('stroke-dasharray'), null, '普通选中房间使用实线')
  assert.equal(await page.locator('[data-layer="selection-frame"]').count(), 0, '普通选择模式不提供隐形缩放热区')
  assert.equal(await page.locator('.space-label-editable').count(), 0, '普通选择模式不开放标签属性编辑')
  assert.equal(await page.locator('[data-layer="contour-editor"]').count(), 0, '未点击编辑轮廓时不显示顶点与补点层')
  assert.equal(await page.locator('[data-vertex-id], [data-edge-index]').count(), 0, '选择状态不显示顶点或边中点加号')
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  await page.getByTestId('edit-bar').getByText('按 Esc 或', { exact: true }).waitFor()
  await captureReview('exit-edit')
  await page.keyboard.press('Escape')
  await page.getByTestId('edit-bar').waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-vertex-id], [data-edge-index]').count(), 0, 'Esc 退出后不残留顶点或补点')
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  await page.getByTestId('cancel-edit').click()
  await page.getByTestId('edit-bar').waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-vertex-id], [data-edge-index]').count(), 0, '退出按钮清除顶点与补点')
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  assert.equal(await page.locator('[data-vertex-id]').count(), 4, '只有选中空间展示顶点')
  // Ctrl/Cmd + 拖角：按下锁定等比手势；原轮廓与临时提示只在拖拽期间显示，松手一次提交。
  const tooltipVertex = page.locator('[data-vertex-id="ROOM-001-V-2"]')
  await tooltipVertex.hover()
  const scaleTooltip = page.getByTestId('contour-vertex-tooltip')
  await scaleTooltip.waitFor()
  assert.match(await scaleTooltip.textContent() || '', /拖动：微调顶点位置/)
  assert.match(await scaleTooltip.textContent() || '', /Ctrl \/ ⌘ \+ 拖动：等比缩放/)
  assert.equal(await tooltipVertex.locator('title').count(), 0, '角点使用即时自定义提示，不叠加延迟原生 tooltip')
  await page.getByTestId('edit-bar').getByText('拖动顶点可吸附横/纵辅助线；点击 ＋ 补转折点。', { exact: true }).click()
  assert.equal(await page.getByTestId('edit-bar').count(), 1, '点击操作栏不退出编辑轮廓')
  await clickReviewBlank()
  await page.getByTestId('edit-bar').waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-vertex-id]').count(), 0, '点击图形外空白退出编辑轮廓')
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  const scaleOriginal = (await stored()).objects.find(object => object.id === 'ROOM-001').polygon
  const scaleHistory = () => page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undoStack.length)
  const scaleHistoryBefore = await scaleHistory()
  const scaleVertex = page.locator('[data-vertex-id="ROOM-001-V-2"]')
  await page.keyboard.down('Control')
  assert.equal(await scaleVertex.getAttribute('data-scale-corner'), 'true', '按住 Ctrl 高亮矩形角点')
  assert.match(await scaleVertex.evaluate(element => getComputedStyle(element).cursor), /resize/, '角点显示方向匹配的双向箭头光标')
  const scaleBox = await scaleVertex.boundingBox()
  assert.ok(scaleBox)
  const scaleScreenX = scaleBox.x + scaleBox.width / 2, scaleScreenY = scaleBox.y + scaleBox.height / 2
  await page.mouse.move(scaleScreenX, scaleScreenY)
  await page.mouse.down()
  await page.mouse.move(scaleScreenX + 36, scaleScreenY + 24, { steps: 5 })
  await page.getByTestId('contour-scale-hint').waitFor()
  await page.getByTestId('contour-scale-original').waitFor()
  await captureReview('ctrl-uniform-scale')
  assert.match(await page.getByTestId('contour-scale-hint').innerText(), /等比缩放 \d+% · [\d,]+ × [\d,]+ mm/)
  assert.match(await page.getByTestId('contour-scale-hint').innerText(), /Esc 取消本次拖拽/)
  assert.deepEqual((await stored()).objects.find(object => object.id === 'ROOM-001').polygon, scaleOriginal, '拖拽预览不改已保存轮廓')
  await page.keyboard.up('Control')
  await page.mouse.move(scaleScreenX + 48, scaleScreenY + 30, { steps: 3 })
  assert.equal(await page.getByTestId('contour-scale-hint').count(), 1, '拖动途中松开 Ctrl 不改变本次手势')
  await page.mouse.up()
  const scaledRoom = (await stored()).objects.find(object => object.id === 'ROOM-001')
  assert.deepEqual(scaledRoom.polygon[0], scaleOriginal[0], '等比缩放固定对角')
  const scaledLength = (ring, index) => Math.hypot(ring[(index + 1) % 4][0] - ring[index][0], ring[(index + 1) % 4][1] - ring[index][1])
  assert.ok(Math.abs(scaledLength(scaledRoom.polygon, 0) / scaledLength(scaleOriginal, 0) - scaledLength(scaledRoom.polygon, 1) / scaledLength(scaleOriginal, 1)) < 1e-6, '四角等比联动')
  assert.equal(await scaleHistory(), scaleHistoryBefore + 1, '松手只产生一次保存与撤销记录')
  assert.equal(await page.getByTestId('contour-scale-hint').count(), 0)
  assert.equal(await page.getByTestId('contour-scale-original').count(), 0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual((await stored()).objects.find(object => object.id === 'ROOM-001').polygon, scaleOriginal)
  await page.keyboard.down('Control')
  await page.mouse.move(scaleScreenX, scaleScreenY)
  await page.mouse.down()
  await page.mouse.move(scaleScreenX + 30, scaleScreenY + 20, { steps: 4 })
  await page.getByTestId('contour-scale-hint').waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.up('Control')
  await page.mouse.up()
  assert.deepEqual((await stored()).objects.find(object => object.id === 'ROOM-001').polygon, scaleOriginal, 'Esc 取消本次等比拖拽')
  assert.equal(await scaleHistory(), scaleHistoryBefore, '取消拖拽不新增历史')
  assert.equal(await page.getByTestId('contour-scale-hint').count(), 0)
  const scaleAnchorBox = await page.locator('[data-vertex-id="ROOM-001-V-0"]').boundingBox()
  assert.ok(scaleAnchorBox)
  await page.keyboard.down('Control')
  await page.mouse.move(scaleScreenX, scaleScreenY)
  await page.mouse.down()
  await page.mouse.move(scaleAnchorBox.x + scaleAnchorBox.width / 2, scaleAnchorBox.y + scaleAnchorBox.height / 2, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  assert.deepEqual((await stored()).objects.find(object => object.id === 'ROOM-001').polygon, scaleOriginal, '有效预览后拖到零缩放终点也不提交')
  assert.equal(await scaleHistory(), scaleHistoryBefore, '非法缩放终点不新增保存与撤销记录')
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
  const layersButton = page.getByRole('button', { name: '设置', exact: true })
  const layerSwitches = page.getByTestId('review-underlay-settings')
  const reviewCanvas = page.getByRole('img', { name: '空间核对画布', exact: true })
  const beforeLayers = await reviewCanvas.boundingBox()
  assert.equal(await layersButton.getAttribute('aria-expanded'), 'false')
  assert.equal(await layerSwitches.count(), 0, '图层菜单默认收起')
  await layersButton.click()
  await layerSwitches.waitFor()
  assert.equal(await reviewCanvas.getByTestId('review-underlay-settings').count(), 0, '图层入口移至工具栏')
  assert.deepEqual(await reviewCanvas.boundingBox(), beforeLayers, '图层菜单不挤动画布')
  const opacitySlider = layerSwitches.getByTestId('review-underlay-opacity')
  await opacitySlider.fill('35')
  assert.equal(await page.locator('[data-layer="underlay"]').getAttribute('opacity'), '0.35')
  await layerSwitches.getByRole('switch', { name: '原始底图', exact: true }).uncheck()
  assert.equal(await page.locator('[data-layer="underlay"]').count(), 0)
  await layerSwitches.getByRole('switch', { name: '原始底图', exact: true }).check()
  const outlineSwitch = layerSwitches.getByRole('switch', { name: '房间轮廓', exact: true })
  await outlineSwitch.uncheck()
  assert.equal(await page.locator('[data-layer="design"]').count(), 0)
  await outlineSwitch.check()
  const actualDimensions = layerSwitches.getByRole('switch', { name: '显示尺寸', exact: true })
  await actualDimensions.uncheck()
  assert.equal(await page.locator('[data-layer="dimensions"]').count(), 0)
  await actualDimensions.check()
  await actualDimensions.press('Escape')
  await layerSwitches.waitFor({ state: 'detached' })
  await layersButton.click()
  assert.equal(await opacitySlider.inputValue(), '35', '重开保留图层设置')
  // 数值尺寸：普通选择只读，由 labelResize 显式进入编辑轮廓后点画布标签。
  await page.getByRole('button', { name: '选择', exact: true }).click()
  await layerSwitches.waitFor({ state: 'detached' })
  await labelResize(5000)
  assert.equal(await selectedArea(), '36.0 m²')
  assert.equal((await stored()).objects.find(object => object.id === 'ROOM-001').confirmed, false)
  await page.keyboard.press('Control+z')
  assert.equal(await selectedArea(), '43.2 m²', 'Ctrl+Z 与撤销按钮一样恢复尺寸和面积')
  assert.equal(await page.getByRole('button', { name: '恢复', exact: true }).isEnabled(), true, '撤销后恢复按钮可用')
  const beforeSketchRedo = (await stored()).objects
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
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
  assert.equal(sketchLayout.hintLines, 1, '宽度足够时新建房间提示必须自然展开为一行')
  assert.ok(sketchLayout.overflow <= 1, '新建房间操作条不得横向溢出')
  assert.ok(sketchLayout.unitWidth < 30, '旋转单位不得被通用 span 规则撑宽')
  assert.equal(sketchLayout.cancelMarginRight, '0px', '新建房间红叉跟随提示末尾，不预留中间偏右空白')
  assert.equal(await page.getByRole('button', { name: '恢复', exact: true }).isDisabled(), true, '画区期间恢复按钮禁用')
  await page.keyboard.press('Control+y')
  assert.deepEqual((await stored()).objects, beforeSketchRedo, '画区期间 Ctrl+Y 不恢复空间')
  await page.getByTestId('cancel-sketch').click()
  await page.getByTestId('sketch-bar').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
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
  const inputUndoForm = await openLabelEditor()
  await inputUndoForm.getByTestId('label-width-input').fill('5100')
  await page.keyboard.press('Control+z')
  assert.deepEqual((await stored()).objects, beforeShiftUndo, '输入框内 Ctrl+Z 保留文本编辑且不撤销空间')
  await page.keyboard.press('Control+y')
  assert.deepEqual((await stored()).objects, beforeShiftUndo, '输入框内 Ctrl+Y 保留文本编辑且不恢复空间')
  await inputUndoForm.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  await labelResize(8000)
  assert.equal(await page.locator('.review-room-item.selected .review-badge').innerText(), '复核失效', '边界重叠使旧复核凭据失效')
  assert.match(await page.locator('.review-room-item.selected .review-badge').getAttribute('class') || '', /\bpending\b/, '复核失效使用待处理样式')
  assert.equal(await page.locator('[data-layer="design"]>[data-space-id="ROOM-001"]').getAttribute('data-space-problem'), 'true', '需修正空间标记异常状态')
  assert.equal(await page.locator('[data-layer="design"]>[data-space-id="ROOM-001"] path').getAttribute('fill'), '#f87171', '需修正空间画布填充标红')
  assert.equal(await page.locator('[data-layer="design"]>[data-space-id="ROOM-001"] path').getAttribute('stroke'), '#b91c1c', '选中态需修正空间保留红色描边')
  assert.match(await page.locator('.review-room-item.selected .review-room-hint').innerText(), /空间重叠/, '重叠原因与不影响各自家具摆放的提示展示在卡片提示行')
  assert.equal(await advance().getAttribute('aria-disabled'), 'false', '跨空间重叠不直接阻断进入当前房间')
  assert.equal(await page.locator('.pending-total').innerText(), '1 待复核', '仅当前编辑空间的凭据失效，跨空间重叠不使另一空间失效')
  assert.equal(await page.getByTestId('confirm-all-review').count(), 1, '旧凭据不会隐藏一键复核入口')
  await advance().click()
  const overlapEnter = page.getByTestId('overlap-enter-dialog')
  await overlapEnter.waitFor()
  assert.match(await overlapEnter.innerText(), /边界重叠/)
  await page.getByTestId('overlap-enter-cancel').click()
  await overlapEnter.waitFor({ state: 'detached' })
  assert.doesNotMatch(page.url(), /mode=design/, '返回调整时停留在空间总览')
  assert.equal(await page.locator('.pending-total').innerText(), '1 待复核', '只有实际编辑过的空间复核失效，另一空间凭据保留')
  assert.equal(await page.getByTestId('confirm-all-review').count(), 1, '复核失效空间仍可发起服务端重新核对')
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
  const schemeRoomHeading = page.getByTestId('design-space-switcher').locator(`[data-space-id="${targetRoom.id}"][aria-current="page"]`)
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
  // 加宽左侧栏后放大窗口画布宽度增幅约 1.4 倍，仍应明显自动重新适屏
  assert.ok((await designWidth()) > narrowWidth * 1.3, '小窗口初次适屏后放大窗口会自动重新适屏')
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 测试会议室', exact: true }).waitFor()
  const uncalibratedForm = await openLabelEditor()
  assert.equal(await uncalibratedForm.getByTestId('label-width-input').isDisabled(), true, '未校准不提供数值尺寸编辑')
  assert.equal(await uncalibratedForm.getByTestId('label-width-up').isDisabled(), true, '未校准不提供尺寸步进')
  await uncalibratedForm.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  assert.equal(await advance().getAttribute('aria-disabled'), 'true', '未知比例通过 aria-disabled 提示不可进入')
  await page.goto(baseUrl + '/canvas?analysisId=REVIEW-TEST&mode=design&zoneId=TEST-ROOM', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.doesNotMatch(page.url(), /mode=design/, '未知比例不能绕过实际尺寸要求')
  await assertAlignment([100, 100])
  // Redraw a truncated room with an entrance recess before calibration.
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  const beforeTrace = (await stored()).objects
  await page.getByRole('button', { name: '沿墙重描轮廓', exact: true }).click()
  const outline = [[100, 100], [700, 100], [700, 500], [500, 500], [500, 550], [100, 550]]
  const firstTracePoint = await sourceScreenPoint(outline[0])
  await page.mouse.click(firstTracePoint.x, firstTracePoint.y)
  const secondTracePoint = await sourceScreenPoint(outline[1])
  await page.mouse.move(secondTracePoint.x, secondTracePoint.y + 4)
  await page.getByTestId('trace-next-preview').waitFor()
  assert.equal(await page.getByTestId('trace-next-preview').getAttribute('data-snap-axis'), 'horizontal', '重描下一点显示水平吸附辅助线')
  assert.equal(await page.getByTestId('trace-vertical-guide').count(), 0, '水平吸附后无垂直分量')
  await page.mouse.click(secondTracePoint.x, secondTracePoint.y + 4)
  const thirdTracePoint = await sourceScreenPoint(outline[2])
  await page.mouse.move(thirdTracePoint.x + 4, thirdTracePoint.y)
  assert.equal(await page.getByTestId('trace-next-preview').getAttribute('data-snap-axis'), 'vertical', '重描下一点显示垂直吸附辅助线')
  assert.equal(await page.getByTestId('trace-horizontal-guide').count(), 0, '垂直吸附后无水平分量')
  await page.mouse.click(thirdTracePoint.x + 4, thirdTracePoint.y)
  const diagonalTracePoint = await sourceScreenPoint([550, 450])
  await page.mouse.move(diagonalTracePoint.x, diagonalTracePoint.y)
  assert.equal(await page.getByTestId('trace-next-preview').getAttribute('data-snap-axis'), '', '斜向连线不错误吸轴')
  assert.equal(await page.getByTestId('trace-horizontal-guide').count(), 1, '斜向显示水平投影')
  assert.equal(await page.getByTestId('trace-vertical-guide').count(), 1, '斜向显示垂直投影')
  for (const point of outline.slice(3)) {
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
  // 未校准：生成模板/进入排版灰化，点击弹出提示引导尺寸校准且不跳转；但画布与列表不标红
  {
    assert.equal(await page.locator('[data-layer="design"]>[data-space-problem="true"]').count(), 0, '未校准图纸不把正常空间标红')
    assert.equal(await page.locator('.review-room-item .review-badge').first().innerText(), '待校准', '未校准空间显示待校准徽标')
    assert.equal(await page.locator('.review-room-item .review-room-area').first().innerText(), '面积待校准', '未校准空间不得把来源坐标面积标成平方米')
    assert.doesNotMatch(await page.locator('.review-room-item .review-badge').first().getAttribute('class') || '', /\berror\b/, '待校准不使用红色错误徽标')
    const advanceBtn = advance()
    const templateBtn = page.getByTestId('template-workbench')
    assert.equal(await advanceBtn.getAttribute('aria-disabled'), 'true', '未校准进入排版灰化')
    assert.equal(await templateBtn.getAttribute('aria-disabled'), 'true', '未校准生成模板灰化')
    await advanceBtn.dispatchEvent('click')
    const toast = page.locator('.review-toast')
    await toast.waitFor()
    const text = await toast.innerText()
    assert.ok(text.includes('待校准') && text.includes('尺寸校准'), '弹出提示说明需先尺寸校准：' + text)
    await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
    assert.equal(await page.locator('[data-testid="unit-module-catalog"]').count(), 0, '弹出提示后不进入排版')
    await templateBtn.dispatchEvent('click')
    await page.locator('.review-toast').waitFor()
    assert.equal(await page.locator('.space-template-dialog, [role="dialog"]').count(), 0, '弹出提示后不打开模板工作台')
  }
  await page.getByRole('button', { name: '尺寸校准', exact: true }).click()
  await page.getByTestId('calibration-bar').getByText('按 Esc 或', { exact: true }).waitFor()
  await captureReview('exit-calibration')
  await page.keyboard.press('Escape')
  await page.getByTestId('calibration-bar').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '尺寸校准', exact: true }).click()
  await page.getByTestId('cancel-calibration').click()
  await page.getByTestId('calibration-bar').waitFor({ state: 'detached' })
  const calibrationShortcut = page.getByRole('button', { name: '去校准', exact: true })
  await calibrationShortcut.waitFor()
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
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
    assert.equal(calibratedRoom.reviewConfirmation?.confirmSource, 'SYSTEM_AUTO', '尺寸校准自动复核标记为 SYSTEM_AUTO')
    assert.equal(calibratedRoom.reviewConfirmation?.confirmedByUserId ?? null, null, '系统自动复核不记录人工确认账号')
  }
  // 画布左上角功能分区下拉：直接保存到当前选中空间，不改标准用途
  await page.getByTestId('review-display-category').selectOption('FUNC:OFFICE')
  assert.equal((await stored()).objects.find(o => o.id === 'TEST-ROOM').displayCategory, 'FUNC:OFFICE', '画布左上角功能分区下拉直接保存')
  assert.equal((await stored()).objects.find(o => o.id === 'TEST-ROOM').zoneType, 'MEETING_ROOM', '功能分区不写回标准用途')
  await page.getByTestId('review-display-category').selectOption('FUNC:MEETING')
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
  const nonRectBefore = (await stored()).objects.find(object => object.id === 'TEST-L').polygon
  const nonRectHistoryBefore = await scaleHistory()
  const nonRectVertex = page.locator('[data-vertex-id="TEST-L-V-2"]')
  const nonRectBox = await nonRectVertex.boundingBox()
  assert.ok(nonRectBox)
  await page.keyboard.down('Control')
  assert.equal(await page.locator('[data-vertex-id][data-scale-corner="true"]').count(), 6, '按住 Ctrl 高亮任意多边形全部顶点')
  assert.match(await nonRectVertex.evaluate(element => getComputedStyle(element).cursor), /resize/, '多边形顶点显示方向匹配的双向箭头')
  await page.mouse.move(nonRectBox.x + 4, nonRectBox.y + 4)
  await page.mouse.down()
  assert.equal(await page.getByTestId('contour-vertex-tooltip').count(), 0, '开始拖动后隐藏角点提示')
  await page.mouse.move(nonRectBox.x + 24, nonRectBox.y + 14, { steps: 3 })
  await page.getByTestId('contour-scale-hint').waitFor()
  await page.getByTestId('contour-scale-original').waitFor()
  assert.match(await page.getByTestId('contour-scale-hint').innerText(), /等比缩放 \d+% · [\d,]+ × [\d,]+ mm/)
  assert.deepEqual((await stored()).objects.find(object => object.id === 'TEST-L').polygon, nonRectBefore, '多边形缩放预览不改已保存轮廓')
  await page.mouse.up()
  await page.keyboard.up('Control')
  const nonRectAfter = (await stored()).objects.find(object => object.id === 'TEST-L').polygon
  assert.equal(nonRectAfter.length, 6, '多边形等比缩放保持顶点数量')
  assert.notDeepEqual(nonRectAfter, nonRectBefore, '非矩形 Ctrl 拖拽成功缩放轮廓')
  const ringCenter = ring => {
    const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
  }
  const ringArea = ring => Math.abs(ring.reduce((sum, point, index) => {
    const next = ring[(index + 1) % ring.length]
    return sum + point[0] * next[1] - next[0] * point[1]
  }, 0)) / 2
  const beforeCenter = ringCenter(nonRectBefore), afterCenter = ringCenter(nonRectAfter)
  assert.ok(Math.hypot(afterCenter[0] - beforeCenter[0], afterCenter[1] - beforeCenter[1]) < 1e-6, '多边形缩放固定包围盒中心')
  const beforeWidth = Math.max(...nonRectBefore.map(point => point[0])) - Math.min(...nonRectBefore.map(point => point[0]))
  const afterWidth = Math.max(...nonRectAfter.map(point => point[0])) - Math.min(...nonRectAfter.map(point => point[0]))
  const scale = afterWidth / beforeWidth
  nonRectBefore.forEach((point, index) => {
    const expected = [afterCenter[0] + (point[0] - beforeCenter[0]) * scale, afterCenter[1] + (point[1] - beforeCenter[1]) * scale]
    assert.ok(Math.hypot(nonRectAfter[index][0] - expected[0], nonRectAfter[index][1] - expected[1]) < 1e-5, '凹多边形全部顶点使用同一比例')
  })
  assert.ok(Math.abs(ringArea(nonRectAfter) / ringArea(nonRectBefore) - scale ** 2) < 1e-6, '多边形面积按比例平方变化')
  assert.equal(await scaleHistory(), nonRectHistoryBefore + 1, '多边形松手只保存一次')
  assert.equal(await page.locator('.review-toast').filter({ hasText: '仅矩形角点支持' }).count(), 0)
  assert.equal(await page.getByTestId('contour-scale-hint').count(), 0)
  assert.equal(await page.getByTestId('contour-scale-original').count(), 0)
  assert.equal(await selectedArea(), (ringArea(nonRectAfter) / 1e6).toFixed(1) + ' m²')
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
  await page.getByRole('button', { name: '选择', exact: true }).click()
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
  await page.getByRole('button', { name: '选择', exact: true }).click()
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
  const completeDeleteTransaction = async action => {
    const response = page.waitForResponse(result => result.request().method() === 'PUT' && new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
    await action()
    assert.ok((await response).ok(), '空间删除或撤销事务成功')
    await page.waitForFunction(() => !document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasCartBusy)
  }
  // Removing an unused space excludes it from the current layout/template and remains undoable.
  await choose('L 形办公区')
  assert.equal(await page.locator('.review-rooms').getByRole('button', { name: '删除空间 L 形办公区', exact: true }).count(), 0, '单空间删除入口已并入批量选择')
  await page.getByTestId('batch-space-toggle').click()
  await page.getByTestId('batch-check-CORRECTION-TEST-2-TEST-L').check()
  await completeDeleteTransaction(() => page.getByTestId('batch-delete-spaces').click())
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), false, '空间列表删除按钮同步移除空间')
  await completeDeleteTransaction(() => page.getByRole('button', { name: '撤销', exact: true }).click())
  await waitForStoredZone('CORRECTION-TEST-2-TEST-L', true)
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), true, '删除空间可撤销恢复')
  // 右侧空间属性面板已整体移除；Delete 键删除选中空间并可撤销
  assert.equal(await page.locator('.review-inspector').count(), 0, '右侧空间属性面板已整体移除')
  await choose('L 形办公区')
  await completeDeleteTransaction(() => page.keyboard.press('Delete'))
  await waitForStoredZone('CORRECTION-TEST-2-TEST-L', false)
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), false, 'Delete 键删除当前选中空间')
  await completeDeleteTransaction(() => page.getByRole('button', { name: '撤销', exact: true }).click())
  await waitForStoredZone('CORRECTION-TEST-2-TEST-L', true)
  assert.equal((await stored()).objects.some(object => object.id === 'CORRECTION-TEST-2-TEST-L'), true, 'Delete 键删除可撤销恢复')
  // Deleting the last remaining space keeps the canvas intentionally empty
  // even when the route reloads and tries to auto-import the source analysis.
  await page.getByTestId('batch-space-toggle').click()
  await page.getByTestId('batch-select-all').click()
  await completeDeleteTransaction(() => page.getByTestId('batch-delete-spaces').click())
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
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
  await page.locator('[data-testid="sketch-shape-L"]').click()
  await sketchDragBox(0.62, 0.55, 0.8, 0.75)
  drawn = (await stored()).objects.filter(object => object.kind === 'zone' && object.geometrySource === 'manual_geometry')
  assert.equal(drawn.length, 2, 'L 形模块保存第二个空间')
  assert.equal(drawn[1].polygon.length, 6, 'L 形模块生成六顶点轮廓')
  // 旋转模块：90° 旋转后拖出的矩形宽深互换（用同相机的未旋转 L 形推导像素比例，容差含 100mm 取整）
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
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
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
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
  assert.ok(await advance().isEnabled(), '手画毫米空间可点击进入，由进入流程复核当前空间')
  assert.equal(await advance().getAttribute('aria-disabled'), 'false', '未复核本身不再禁用进入房间按钮')
  await page.getByTestId('confirm-all-review').click()
  await page.locator('.review-toast').getByText('已确认', { exact: false }).waitFor()
  {
    const gate = await page.evaluate(() => {
      const advanceBtn = document.querySelector('[data-testid="enter-room"]')
      return {
        advanceDisabled: advanceBtn?.getAttribute('aria-disabled'),
        advanceTitle: advanceBtn?.getAttribute('title'),
        pendingCount: document.querySelector('.pending-total')?.innerText,
      }
    })
    assert.equal(gate.advanceDisabled, 'false', '跨空间重叠不阻断进入当前房间')
    assert.match(gate.advanceTitle || '', /进入选中房间/, '按钮提示保持当前房间入口语义')
    assert.equal(gate.pendingCount, '0 待复核', '完成复核后重叠提示不计入待复核数量')
    assert.equal(await page.getByTestId('review-footer-warning').count(), 1, '重叠空间仍显示几何风险提示')
    assert.equal(await page.getByTestId('confirm-all-review').count(), 0, '全部空间已确认后隐藏一键复核，重叠不制造额外待复核项')
  }
  assert.equal(await advance().isDisabled(), false, '空间重叠通过确认弹层处理，不再直接禁用入房按钮')
  await advance().click()
  await page.getByTestId('overlap-enter-dialog').waitFor()
  assert.match(await page.getByTestId('overlap-enter-dialog').innerText(), /边界重叠/, '进入重叠空间前明确提示')
  await page.getByTestId('overlap-enter-cancel').click()
  await page.getByTestId('overlap-enter-dialog').waitFor({ state: 'detached' })
  assert.doesNotMatch(page.url(), /mode=design/, '返回调整保持空间核对页')
  // Esc 取消不留下空间
  const beforeSketchUndo = (await stored()).objects
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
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
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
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
    await page.getByRole('button', { name: '新建房间', exact: true }).click()
    await page.locator('[data-testid="sketch-shape-rect"]').click()
    await page.getByLabel('画区旋转角度（度）').fill('0')
    await sketchDragBox(0.35, 0.58, 0.5, 0.75)
    let zonesNow = (await stored()).objects.filter(object => object.kind === 'zone')
    const mergeA = zonesNow[zonesNow.length - 1]
    const boundsA = ringBounds(mergeA.polygon)
    // 邻接空间 B：贴着 A 右边画出（共享边；世界坐标驱动，免疫相机漂移）
    await page.getByRole('button', { name: '新建房间', exact: true }).click()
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

    await page.locator('[data-testid="subtract-mode-zones"]').click()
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
    await page.locator('[data-testid="subtract-mode-zones"]').click()
    await worldClick((boundsA.minX + boundsA.maxX) / 2, midAY)
    await page.getByTestId('boolean-bar').getByText('第 2/2 步：点击与', { exact: false }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByTestId('boolean-bar').waitFor({ state: 'detached' })
    await page.getByRole('button', { name: '新建房间', exact: true }).click()
    await page.locator('[data-testid="sketch-shape-rect"]').click()
    await worldDrag(boundsA.minX + mergeA.actualWidthMm / 2, boundsA.minY - 400, boundsA.maxX + 600, boundsA.maxY + 400)
    zonesNow = (await stored()).objects.filter(object => object.kind === 'zone')
    const cutter = zonesNow[zonesNow.length - 1]
    const cutterLeft = ringBounds(cutter.polygon).minX
    await page.locator('[data-testid="tool-subtract"]').click()
    await page.locator('[data-testid="subtract-mode-zones"]').click()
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
    await waitForStoredZone(cutter.id, false)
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
    await deleteFromList(name)
  }
  // 干净画布上的多房间柱剔除：一个柱形跨共享墙，一次提交、一次撤销/恢复两个房间。
  {
    const base = (await stored()).objects.find(object => object.kind === 'zone' && object.name === '手动空间 4')
    const bounds = ring => ({ minX: Math.min(...ring.map(p => p[0])), maxX: Math.max(...ring.map(p => p[0])), minY: Math.min(...ring.map(p => p[1])), maxY: Math.max(...ring.map(p => p[1])) })
    const baseBounds = bounds(base.polygon)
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
    const worldDrag = async (x1, y1, x2, y2) => {
      const a = await worldToClient(x1, y1), b = await worldToClient(x2, y2)
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up()
    }
    const worldClick = async (x, y) => { const point = await worldToClient(x, y); await page.mouse.click(point.x, point.y) }
    await page.getByRole('button', { name: '新建房间', exact: true }).click()
    await page.locator('[data-testid="sketch-shape-rect"]').click()
    const neighborStart = Math.ceil(baseBounds.maxX / 100) * 100 + 100
    await worldDrag(neighborStart, baseBounds.minY, neighborStart + 600, baseBounds.maxY)
    const zones = (await stored()).objects.filter(object => object.kind === 'zone')
    const neighbor = zones.find(zone => zone.id !== base.id)
    const neighborBounds = bounds(neighbor.polygon)
    assert.equal(neighborBounds.minX, neighborStart, '干净画布上准备好相邻房间')
    await page.locator('[data-testid="tool-subtract"]').click()
    await page.getByRole('button', { name: '画柱子剔除', exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '完成此柱形', exact: true }).count(), 0, '点击起点或 Enter 已完成柱形，不重复显示完成按钮')
    const cutTop = Math.min(baseBounds.minY, neighborBounds.minY) - 100
    const cutLeft = baseBounds.maxX - 137.25, cutRight = neighborBounds.minX + 100, cutBottom = cutTop + 300
    await worldClick(cutLeft, cutTop)
    const columnHorizontal = await worldToClient(cutRight, cutTop)
    await page.mouse.move(columnHorizontal.x, columnHorizontal.y + 4)
    await page.getByTestId('trace-next-preview').waitFor()
    assert.equal(await page.getByTestId('trace-next-preview').getAttribute('data-snap-axis'), 'horizontal', '柱形下一点显示水平吸附辅助线')
    await page.mouse.click(columnHorizontal.x, columnHorizontal.y + 4)
    const columnVertical = await worldToClient(cutRight, cutBottom)
    await page.mouse.move(columnVertical.x + 4, columnVertical.y)
    assert.equal(await page.getByTestId('trace-next-preview').getAttribute('data-snap-axis'), 'vertical', '柱形下一点显示垂直吸附辅助线')
    await page.mouse.click(columnVertical.x + 4, columnVertical.y)
    await worldClick(cutLeft, cutBottom)
    const columnDiagonal = await worldToClient(cutLeft + 100, cutTop + 100)
    await page.mouse.move(columnDiagonal.x, columnDiagonal.y)
    assert.equal(await page.getByTestId('trace-next-preview').getAttribute('data-snap-axis'), '', '柱形斜向预览不吸轴')
    assert.equal(await page.getByTestId('trace-horizontal-guide').count(), 1, '柱形斜向显示水平投影')
    assert.equal(await page.getByTestId('trace-vertical-guide').count(), 1, '柱形斜向显示垂直投影')
    assert.equal(await page.locator('[data-layer="trace"] > circle').count(), 4, '逐次点击生成四个精确连线顶点')
    await page.keyboard.press('Control+z')
    assert.equal(await page.locator('[data-layer="trace"] > circle').count(), 3, 'Ctrl+Z 撤回当前柱形的一个顶点')
    await page.keyboard.press('Control+y')
    assert.equal(await page.locator('[data-layer="trace"] > circle').count(), 4, 'Ctrl+Y 恢复当前柱形的顶点')
    await page.keyboard.press('Enter')
    assert.equal(await page.getByTestId('column-cutout-drafts').locator('path').count(), 1, 'Enter 完成当前柱形并保持范围')
    await page.locator('[data-testid="apply-column-cutout"]').click()
    await page.locator('.review-toast').waitFor()
    assert.match(await page.locator('.review-toast').textContent(), /已从 2 个空间剔除相交区域/)
    const zoneById = async id => (await stored()).objects.find(object => object.id === id)
    const cutBase = await zoneById(base.id), cutNeighbor = await zoneById(neighbor.id)
    assert.notDeepEqual(cutBase.polygon, base.polygon, '跨墙柱形剔除原房间')
    assert.ok(cutBase.polygon.some(([x]) => Math.abs(x - cutLeft) < 0.001), '非整百点击坐标原样进入剔除结果，不在完成时自动取整')
    assert.notDeepEqual(cutNeighbor.polygon, neighbor.polygon, '同一柱形同时剔除相邻房间')
    await page.getByRole('button', { name: '撤销', exact: true }).click(); await page.waitForTimeout(200)
    assert.deepEqual((await zoneById(base.id)).polygon, base.polygon, '一次撤销恢复原房间')
    assert.deepEqual((await zoneById(neighbor.id)).polygon, neighbor.polygon, '同一撤销恢复相邻房间')
    await page.getByRole('button', { name: '恢复', exact: true }).click(); await page.waitForTimeout(200)
    assert.deepEqual((await zoneById(base.id)).polygon, cutBase.polygon, '一次恢复重新应用原房间')
    assert.deepEqual((await zoneById(neighbor.id)).polygon, cutNeighbor.polygon, '同一恢复重新应用相邻房间')
    await page.getByRole('button', { name: '撤销', exact: true }).click(); await page.waitForTimeout(200)
    // 完全不相交的柱形：静默结束、不改轮廓，并保留此前一次剔除的恢复栈。
    await page.locator('[data-testid="tool-subtract"]').click()
    const missLeft = baseBounds.maxX + 10, missRight = neighborBounds.minX - 10
    assert.ok(missRight - missLeft > 20, '使用两个房间之间的真实空隙绘制无交集柱形')
    const missTop = Math.max(baseBounds.minY, neighborBounds.minY) + 100, missBottom = missTop + 200
    for (const [x, y] of [[missLeft, missTop], [missRight, missTop], [missRight, missBottom], [missLeft, missBottom]]) await worldClick(x, y)
    assert.equal(await page.locator('[data-layer="trace"] > circle').count(), 4, '无交集柱形的四次点击都落在有效画布内')
    await page.keyboard.press('Enter')
    await page.locator('[data-testid="apply-column-cutout"]').click()
    await page.waitForTimeout(200)
    assert.equal(await page.getByTestId('boolean-bar').count(), 0, '无交集提交应退出模式；页面状态：' + await page.locator('.review-toast').allTextContents() + ' / ' + await page.getByTestId('boolean-bar').allTextContents())
    assert.equal(await page.locator('.review-toast').count(), 0, '整批无交集时不显示错误提示')
    assert.deepEqual((await zoneById(base.id)).polygon, base.polygon, '无交集柱形不修改原房间')
    assert.deepEqual((await zoneById(neighbor.id)).polygon, neighbor.polygon, '无交集柱形不修改相邻房间')
    await page.getByRole('button', { name: '恢复', exact: true }).click(); await page.waitForTimeout(200)
    assert.deepEqual((await zoneById(base.id)).polygon, cutBase.polygon, '无交集提交没有清空此前的恢复记录')
    assert.deepEqual((await zoneById(neighbor.id)).polygon, cutNeighbor.polygon, '恢复记录仍是此前一次多房间剔除')
    await page.getByRole('button', { name: '撤销', exact: true }).click(); await page.waitForTimeout(200)
    await deleteFromList(neighbor.name)
    await choose('手动空间 4')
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
    await advance().click()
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
    await page.getByTestId('exit-room').click()
    await page.locator('.review-canvas-actions').getByRole('button', { name: '显示全部空间', exact: true }).click()
    await page.locator('.review-rooms').getByRole('button', { name: '选择空间 手动空间 4', exact: true }).click()
  }
  // L 形空间没有矩形宽度字段；用真实画区入口创建独立矩形，恢复完整编辑覆盖。
  await deleteFromList('手动空间 4')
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
  await page.getByTestId('exit-room').click()
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区 A', exact: true }).click()
  const inline = await openLabelEditor()
  await inline.getByLabel('画布空间名称').fill('画布改名区')
  await inline.getByTestId('label-category-trigger').click()
  await inline.getByTestId('label-category-option-FUNC:MEETING').click()
  await inline.getByTestId('label-width-input').fill('5200')
  await inline.getByRole('button', { name: '保存', exact: true }).click()
  const edited = (await stored()).objects.find(object => object.kind === 'zone' && object.name === '画布改名区')
  assert.ok(edited, '画布标签改名已保存')
  assert.equal(edited.zoneType, 'OPEN_OFFICE', '功能分区不写回标准用途')
  assert.equal(edited.displayCategory, 'FUNC:MEETING', '功能分区已保存')
  assert.equal(edited.actualWidthMm, 5200, '画布标签改宽度已保存并联动轮廓')

  // SPACE-SETTINGS 房间设置：10mm 步进、取消不落库、净高度与自定义分类。
  await page.locator('.space-label-editable').click()
  const settings = page.getByTestId('label-inline')
  await settings.waitFor()
  assert.equal(await settings.getByTestId('label-height-input').inputValue(), '2800', '未填写净高度的旧空间使用默认示意高度')
  await settings.getByTestId('label-name-toggle').click()
  assert.ok(await settings.getByTestId('label-name-options').getByRole('option', { name: '画布改名区', exact: true }).count(), '名称下拉提供当前楼层已有名称候选')
  await page.keyboard.press('Escape')
  await page.locator('.space-label-editable').click()
  await settings.getByTestId('label-width-input').fill('4505')
  await settings.getByTestId('label-width-up').click()
  assert.equal(await settings.getByTestId('label-width-input').inputValue(), '4515', '开间按当前值 +10mm，不取整到 10 的倍数')
  await settings.getByTestId('label-width-down').click()
  await settings.getByTestId('label-width-down').click()
  assert.equal(await settings.getByTestId('label-width-input').inputValue(), '4495', '开间按当前值 -10mm')
  await settings.getByTestId('label-height-up').click()
  assert.equal(await settings.getByTestId('label-height-input').inputValue(), '2810', '净高度支持 10mm 步进')
  await settings.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  const afterCancel = (await stored()).objects.find(object => object.id === edited.id)
  assert.equal(afterCancel.actualWidthMm, 5200, '步进后取消不写入几何')
  assert.equal(afterCancel.clearHeightMm, undefined, '取消不写入净高度')

  await page.locator('.space-label-editable').click()
  await settings.getByTestId('label-height-input').fill('3200')
  await settings.getByTestId('label-category-trigger').click()
  await settings.getByTestId('label-custom-category-add').click()
  await settings.getByTestId('label-custom-category-input').fill('贵宾接待')
  await settings.getByTestId('label-custom-category-confirm').click()
  await settings.getByRole('button', { name: '保存', exact: true }).click()
  const customized = (await stored()).objects.find(object => object.id === edited.id)
  assert.equal(customized.clearHeightMm, 3200, '净高度按空间保存')
  assert.equal(customized.displayCategory, 'CUSTOM:贵宾接待', '自定义功能分区已保存')
  assert.equal(customized.zoneType, 'OPEN_OFFICE', '自定义功能分区保留原标准用途')
  assert.equal(customized.actualWidthMm, 5200, '仅改分类与净高度不改变平面几何')

  await page.locator('.space-label-editable').click()
  await settings.getByTestId('label-category-trigger').click()
  await settings.getByTestId('label-category-option-CUSTOM:贵宾接待').waitFor()
  await settings.getByTestId('label-category-option-FUNC:MEETING').click()
  await settings.getByRole('button', { name: '保存', exact: true }).click()
  assert.equal((await stored()).objects.find(object => object.id === edited.id).displayCategory, 'FUNC:MEETING', '自定义功能分区可切回内置功能分区')
  assert.equal((await stored()).objects.find(object => object.id === edited.id).zoneType, 'OPEN_OFFICE', '切换功能分区不改变标准用途')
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
  await page.getByTestId('exit-room').dispatchEvent('click')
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

  await page.getByTestId('exit-room').click()
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 画布改名区', exact: true }).click()
  await page.getByLabel('空间旋转角度（度，顺时针为正）').fill('27')
  await page.getByLabel('空间旋转角度（度，顺时针为正）').press('Enter')
  await confirmAllReviews(page)
  await page.evaluate((zoneId) => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === zoneId)
    store.addObject({
      id: 'CONFIRMED-DESK', kind: 'furniture', zoneId, furnitureTemplateId: 'desk-straight', productId: '',
      label: '已确认桌', x: zone.x + zone.w / 2 - 300, y: zone.y + zone.h / 2 - 200,
      w: 600, h: 400, rotation: 0, layoutConfirmed: true,
    })
  }, edited.id)
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  const rotatedCorner = page.locator(`[data-vertex-id="${edited.id}-V-2"]`)
  const rotatedCornerBox = await rotatedCorner.boundingBox()
  assert.ok(rotatedCornerBox)
  const rotatedX = rotatedCornerBox.x + rotatedCornerBox.width / 2, rotatedY = rotatedCornerBox.y + rotatedCornerBox.height / 2
  const unchangedPolygon = (await stored()).objects.find(object => object.id === edited.id).polygon
  const unchangedHistory = await outlineHistory()
  const assertNoScaleCommit = async message => {
    const objects = (await stored()).objects
    assert.deepEqual(objects.find(item => item.id === edited.id).polygon, unchangedPolygon, message)
    assert.equal(objects.find(item => item.id === 'CONFIRMED-DESK').layoutConfirmed, true, message)
    assert.deepEqual(await outlineHistory(), unchangedHistory, message)
  }
  await page.keyboard.down('Meta')
  await page.mouse.click(rotatedX, rotatedY)
  await assertNoScaleCommit('Cmd 单击旋转矩形角点保留轮廓、修订、撤销记录与排版确认')
  await page.mouse.down()
  await page.mouse.move(rotatedX + 1, rotatedY)
  await page.mouse.up()
  await assertNoScaleCommit('未达到屏幕拖动阈值时不提交')
  await page.mouse.move(rotatedX, rotatedY)
  await page.mouse.down()
  await page.mouse.move(rotatedX + 28, rotatedY + 19, { steps: 5 })
  await page.getByTestId('contour-scale-hint').waitFor()
  await page.mouse.move(rotatedX, rotatedY, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Meta')
  await assertNoScaleCommit('有效预览后拖回起点也不提交')

  assert.ok(profileRequests.every(url => new URL(url).pathname === '/api/v1/office/projects'), '只调用新项目树接口，不调用已删除的项目资料详情接口')
  assert.deepEqual(errors, [])
  console.log('空间核对 UI 回归通过：现行入房与重叠确认、设置菜单、校准、测距、空间树配色、普通顶点/补点/拖边、Ctrl/Cmd 矩形及任意多边形等比缩放（手势锁定、临时提示、Esc、非法终点保护、一次提交）、空白退出、自由变换、手画空间、旋转、合并/剔除、撤销与刷新恢复，以及既有设施/消息清理流程。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
