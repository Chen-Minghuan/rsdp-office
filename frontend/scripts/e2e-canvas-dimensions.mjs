import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { confirmAllReviews, createReviewConfirmMock, fulfillReviewConfirm } from './helpers/review-confirm-mock.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd,
  env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})

let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const userId = 'MOCK-USER'
  const projectId = 'OFFICE-PROJECT-001'
  const analysisId = 'CANVAS-DIMENSIONS'
  const roomId = 'ROOM-LARGE'
  const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="600"><path d="M0 0h1100v600H0z M0 300h1100" fill="#fff" stroke="#757371"/></svg>'
  const source = {
    analysisId, analysisRevision: 1, status: 'awaiting_confirm', sourceName: '大开间尺寸测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewBounds: { minX: -20000, minY: -12000, maxX: 24000, maxY: 12000 },
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from(drawing).toString('base64'),
    rooms: [{
      roomId, label: '大开间办公室', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry',
      polygon: [[-18000, -10000], [22000, -10000], [22000, 10000], [-18000, 10000]],
    }],
  }
  const user = { userId, username: 'test', displayName: '测试用户', role: 'USER' }
  const project = {
    projectId, name: '大开间尺寸测试',
    leader: { ...user, role: 'LEADER', permissions: ['READ', 'EDIT'] },
    floors: [{ projectId, floorId: projectId, name: '默认楼层', sortOrder: 1 }],
  }
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: user } }))
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const { pathname } = new URL(route.request().url())
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (pathname === '/api/v1/office/projects') return respond([project])
    if (pathname.endsWith('/floor-plan/' + analysisId)) return respond(source)
    if (pathname.endsWith('/canvas') && route.request().method() === 'PUT') return respond(route.request().postDataJSON())
    return respond(pathname.endsWith('/canvas') || pathname.endsWith('/' + projectId) ? null : [])
  })

  const url = baseUrl + '/canvas?analysisId=' + analysisId
  await page.goto(url, { waitUntil: 'networkidle' })
  await confirmAllReviews(page)
  await page.evaluate(({ userId, projectId, roomId }) => {
    const key = 'rsdp-office-v01:' + userId + ':' + projectId
    const draft = JSON.parse(localStorage.getItem(key))
    const zone = draft.objects.find(object => object.id === roomId)
    draft.objects.push({
      id: 'EDGE', zoneId: roomId, kind: 'furniture', label: '贴墙桌', furnitureTemplateId: 'desk-straight',
      x: zone.x + 8000, y: Math.min(...zone.polygon.map(point => point[1])),
      w: 2000, h: 1000, rotation: 0, productId: '',
    })
    zone.facilities = [{
      facilityId: 'OUTLET', kind: 'POWER_OUTLET', spaceId: roomId, name: '地插 A', shape: 'polygon',
      pointsMm: [[0, 0], [200, 0], [200, 200], [0, 200]], visible: true,
    }]
    localStorage.setItem(key, JSON.stringify(draft))
  }, { userId, projectId, roomId })
  await page.goto(url + '&mode=design&zoneId=' + roomId, { waitUntil: 'networkidle' })

  const canvas = page.getByTestId('office-design-canvas')
  const region = canvas.locator('polygon[data-id="' + roomId + '"]')
  const dimensions = canvas.getByLabel('排版尺寸标注', { exact: true })
  const desk = canvas.locator('[data-id="EDGE"]')
  await dimensions.waitFor()
  await desk.click()
  const roomLength = dimensions.getByText('外接长 40,000 mm', { exact: true })
  const roomWidth = dimensions.getByText('外接宽 20,000 mm', { exact: true })
  const furnitureSize = dimensions.getByText('2000 × 1000 mm', { exact: true })
  const topClearance = dimensions.locator('[data-clearance-id="top"][data-clearance-mm="0"]')
  const clearanceText = topClearance.locator('text').filter({ hasText: '上侧离墙 0 mm' })
  const outlet = canvas.getByTestId('facility-label-OUTLET')
  const zoomControl = page.getByTestId('canvas-zoom-control')
  const zoom = zoomControl.getByRole('slider', { name: '画布缩放百分比' })
  const zoomReadout = zoomControl.locator('output')

  async function assertScreenFont(label, expected, name) {
    const size = await label.evaluate(element => {
      const matrix = element.getScreenCTM()
      return parseFloat(getComputedStyle(element).fontSize) * Math.hypot(matrix.a, matrix.b)
    })
    assert.ok(Math.abs(size - expected) <= 0.5, name + '保留 ' + expected + 'px 屏幕字号，实际 ' + size + 'px')
  }
  await assertScreenFont(outlet, 10, '40 米大开间适屏的设施文字')
  await zoom.fill('10')
  assert.ok((await region.boundingBox()).width < 140, '覆盖低于 140px 原隐藏阈值的场景')
  await assertScreenFont(roomLength, 11, '低倍率外接长')
  await assertScreenFont(roomWidth, 11, '低倍率外接宽')
  await assertScreenFont(furnitureSize, 11, '低倍率已选家具尺寸')
  await assertScreenFont(clearanceText, 10, '低倍率贴墙净距')
  await assertScreenFont(outlet, 10, '低倍率设施文字')

  const tickWidths = await topClearance.locator('line').evaluateAll(lines => lines.map(line => {
    const matrix = line.getScreenCTM()
    const start = new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(matrix)
    const end = new DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value).matrixTransform(matrix)
    return Math.abs(end.x - start.x)
  }))
  assert.ok(tickWidths.some(width => Math.abs(width - 6) <= 0.5), '0 mm 仍保留与量测轴垂直的 6px 刻度')

  // 两个反向滚轮事件在同一帧内到达，第一步先受边界限制，第二步仍须生效。
  async function wheelInOneFrame(deltaYs) {
    await canvas.evaluate(async (element, deltas) => {
      for (const deltaY of deltas) element.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY }))
      await new Promise(requestAnimationFrame)
    }, deltaYs)
  }
  await wheelInOneFrame([100, -100])
  assert.equal(await zoomReadout.textContent(), '11%', '从 10% 下限缩小后再放大')
  await zoom.fill('500')
  await wheelInOneFrame([-100, 100])
  assert.equal(await zoomReadout.textContent(), '459%', '从 500% 上限放大后再缩小')

  await zoomControl.getByRole('button', { name: '适屏', exact: true }).click()
  const drawingImage = canvas.getByTestId('design-underlay').locator('img')
  await drawingImage.waitFor()
  assert.equal(await drawingImage.getAttribute('draggable'), 'false', '底图关闭浏览器原生拖动')
  const [deskBox, canvasBox, drawingBox] = await Promise.all([desk.boundingBox(), canvas.boundingBox(), drawingImage.boundingBox()])
  assert.ok(deskBox && canvasBox && drawingBox, '画布、底图和家具均可见')
  const start = { x: deskBox.x - 15, y: deskBox.y - 12 }
  assert.ok(start.x > drawingBox.x && start.y > drawingBox.y, '从底图范围内的空白位置开始框选')
  await canvas.evaluate(element => {
    element.addEventListener('pointerdown', event => { element.dataset.marqueeDefaultPrevented = String(event.defaultPrevented) }, { once: true })
    element.addEventListener('dragstart', () => { element.dataset.marqueeNativeDrag = 'true' }, { once: true })
  })
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await furnitureSize.waitFor({ state: 'detached' })
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.75, canvasBox.y + canvasBox.height * 0.75, { steps: 12 })
  await page.mouse.up()
  await furnitureSize.waitFor()
  assert.deepEqual(await canvas.evaluate(element => ({
    defaultPrevented: element.dataset.marqueeDefaultPrevented,
    nativeDrag: element.dataset.marqueeNativeDrag,
    nativeSelection: window.getSelection()?.toString(),
  })), { defaultPrevented: 'true', nativeDrag: undefined, nativeSelection: '' }, '跨底图框选家具时屏蔽浏览器原生选择和拖动')

  assert.deepEqual(errors, [])
  console.log('画布尺寸 UI 通过：适屏与低倍率文字、0 mm 刻度、滚轮边界和底图框选。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
