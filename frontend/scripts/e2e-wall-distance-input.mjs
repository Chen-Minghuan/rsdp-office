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
  const analysisId = 'WALL-DIST-TEST'
  const roomId = 'ROOM-WALL'
  const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect x="0" y="0" width="800" height="500" fill="#fff" stroke="#757371"/></svg>'
  const source = {
    analysisId, analysisRevision: 1, status: 'awaiting_confirm', sourceName: '离墙距离测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewBounds: { minX: 0, minY: 0, maxX: 8000, maxY: 5000 },
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from(drawing).toString('base64'),
    rooms: [{
      roomId, label: '开放办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry',
      polygon: [[0, 0], [8000, 0], [8000, 5000], [0, 5000]],
    }],
  }
  const user = { userId, username: 'test', displayName: '测试用户', role: 'USER' }
  const project = {
    projectId, name: '离墙距离测试',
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
    const minY = Math.min(...zone.polygon.map(p => p[1]))
    const minX = Math.min(...zone.polygon.map(p => p[0]))
    // Two desks: D1 closer to bottom wall when unselected; D2 selected higher up
    draft.objects.push(
      {
        id: 'D1', zoneId: roomId, kind: 'furniture', label: '桌1', furnitureTemplateId: 'desk-straight',
        x: minX + 1000, y: minY + 1200, w: 1400, h: 700, rotation: 0, productId: '',
      },
      {
        id: 'D2', zoneId: roomId, kind: 'furniture', label: '桌2', furnitureTemplateId: 'desk-straight',
        x: minX + 3500, y: minY + 3800, w: 1400, h: 700, rotation: 0, productId: '',
      },
    )
    // Add a door on the top wall (world y = -minY) and a window on the bottom wall
    const makeDoorOuter = (hx, hy, r) => {
      const pts = [[hx, hy]]
      for (let i = 0; i <= 16; i++) {
        const a = -Math.PI / 2 * (i / 16)
        pts.push([hx + r * Math.cos(a), hy + r * Math.sin(a)])
      }
      return pts
    }
    const doorOuter = makeDoorOuter(minX + 1000, -minY, 800)
    zone.obstacles = [
      {
        obstacleId: 'DOOR-1', kind: 'DOOR_CLEARANCE', spaceId: roomId,
        geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: doorOuter, outerVertexIds: doorOuter.map((_, i) => 'DOOR-1-V-' + i), holes: [], holeVertexIds: [] },
        excludesFloorArea: false, source: 'MANUAL',
      },
      {
        obstacleId: 'WIN-1', kind: 'WINDOW', spaceId: roomId,
        geometry: {
          type: 'POLYGON', coordinateSystem: 'WORLD_MM',
          outer: [[minX + 8000 - 0.5, -(minY + 1500)], [minX + 8000 + 0.5, -(minY + 1500)], [minX + 8000 + 0.5, -(minY + 3000)], [minX + 8000 - 0.5, -(minY + 3000)]],
          outerVertexIds: ['W0', 'W1', 'W2', 'W3'], holes: [], holeVertexIds: [],
        },
        excludesFloorArea: false, source: 'MANUAL',
      },
    ]
    localStorage.setItem(key, JSON.stringify(draft))
  }, { userId, projectId, roomId })
  await page.goto(url + '&mode=design&zoneId=' + roomId, { waitUntil: 'networkidle' })

  const canvas = page.getByTestId('office-design-canvas')
  const dimensions = canvas.getByLabel('排版尺寸标注', { exact: true })
  await dimensions.waitFor()

  // Feature 1: Unselected shows whole-room envelope (D2 is 500mm from bottom wall) as read-only (no editable pills)
  assert.equal(await dimensions.locator('[data-clearance-id="bottom"]').getAttribute('data-clearance-mm'), '500')
  assert.equal(await canvas.getByTestId('wall-clearance-pills').count(), 0, '未选中家具时不显示可编辑离墙按钮')

  // Select D1: bottom clearance switches to D1's distance (5000 - (1200 + 700) = 3100mm) and editable pills appear
  await canvas.locator('[data-id="D1"]').click()
  assert.equal(await dimensions.locator('[data-clearance-id="bottom"]').getAttribute('data-clearance-mm'), '3100')
  assert.equal(await canvas.getByTestId('wall-clearance-pills').count(), 1, '选中家具时显示蓝色可编辑离墙按钮')
  assert.equal(await dimensions.locator('[data-clearance-id="bottom"] g').first().getAttribute('stroke'), '#2563eb', '选中家具时离墙尺寸线高亮为蓝色')

  // Click bottom clearance label, enter 2000 and press Enter -> D1 moves down by 1100mm
  await canvas.getByTestId('wall-clearance-label-bottom').click()
  const wallInput = canvas.getByTestId('wall-clearance-input')
  await wallInput.waitFor()
  await wallInput.fill('2000')
  await wallInput.press('Enter')
  await page.waitForTimeout(150)
  assert.equal(await dimensions.locator('[data-clearance-id="bottom"]').getAttribute('data-clearance-mm'), '2000', '家具按输入值精确移动至下侧离墙 2000mm')

  // Undo restores D1 back to 3100mm
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(150)
  assert.equal(await dimensions.locator('[data-clearance-id="bottom"]').getAttribute('data-clearance-mm'), '3100', '撤销恢复家具离墙距离')

  // Out-of-bounds wall distance does not move D1
  await canvas.getByTestId('wall-clearance-label-bottom').click()
  await wallInput.fill('4900')
  await wallInput.press('Enter')
  await page.waitForTimeout(150)
  assert.equal(await dimensions.locator('[data-clearance-id="bottom"]').getAttribute('data-clearance-mm'), '3100', '越界离墙距离被拦截并保留原位')

  // Feature 2: Select door DOOR-1 and verify inline start / width / end pills
  // Top wall edge is normalized CCW (right->left), so start=6200 (right corner), width=800, end=1000 (left corner)
  const doorEl = canvas.locator('[data-obstacle-id="DOOR-1"]')
  await doorEl.click({ position: { x: 20, y: 20 } })
  const overlay = canvas.getByTestId('wall-obstacle-dimensions')
  await overlay.waitFor()
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-start').textContent()).trim(), '6200')
  assert.equal((await canvas.getByTestId('wall-obstacle-width').textContent()).trim(), '800')
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-end').textContent()).trim(), '1000')

  // Edit start distance via inline pill to 300
  await canvas.getByTestId('wall-obstacle-dist-start').click()
  const obstacleInput = canvas.getByTestId('wall-obstacle-inline-input')
  await obstacleInput.waitFor()
  await obstacleInput.fill('300')
  await obstacleInput.press('Enter')
  await page.waitForTimeout(150)
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-start').textContent()).trim(), '300', '门离墙端1更新为 300mm')
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-end').textContent()).trim(), '6900', '门离墙端2同步更新为 6900mm')

  // Edit via property card input (end distance -> 500)
  const cardEndInput = canvas.getByTestId('constraint-wall-dist-end-input')
  await cardEndInput.fill('500')
  await cardEndInput.blur()
  await page.waitForTimeout(150)
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-end').textContent()).trim(), '500', '属性卡修改距墙端2生效')
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-start').textContent()).trim(), '6700', '距墙端1同步更新')

  // Undo restores door back to start 300
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(150)
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-start').textContent()).trim(), '300', '撤销恢复门离墙位置')

  // Select WINDOW and verify inline overlay also works
  const winEl = canvas.locator('[data-obstacle-id="WIN-1"]')
  await winEl.click()
  await overlay.waitFor()
  assert.equal((await canvas.getByTestId('wall-obstacle-width').textContent()).trim(), '1500')
  await canvas.getByTestId('wall-obstacle-dist-start').click()
  await obstacleInput.fill('1000')
  await obstacleInput.press('Enter')
  await page.waitForTimeout(150)
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-start').textContent()).trim(), '1000', '窗按输入离墙距平移生效')

  assert.deepEqual(errors, [])
  console.log('离墙距离输入 E2E 通过：家具精确平移/撤销/越界拦截 + 门与窗离墙精确输入/撤销。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
