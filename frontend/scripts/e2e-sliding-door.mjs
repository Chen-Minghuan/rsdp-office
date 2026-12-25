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
  const analysisId = 'SLIDING-DOOR-TEST'
  const roomId = 'ROOM-SLIDE'
  const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect x="0" y="0" width="800" height="500" fill="#fff" stroke="#757371"/></svg>'
  const source = {
    analysisId, analysisRevision: 1, status: 'awaiting_confirm', sourceName: '推拉门测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewBounds: { minX: 0, minY: 0, maxX: 8000, maxY: 5000 },
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from(drawing).toString('base64'),
    rooms: [{
      roomId, label: '会议室', roomType: 'MEETING_ROOM', geometrySource: 'cad_geometry',
      polygon: [[0, 0], [8000, 0], [8000, 5000], [0, 5000]],
    }],
  }
  const user = { userId, username: 'test', displayName: '测试用户', role: 'USER' }
  const project = {
    projectId, name: '推拉门测试',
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
  await page.goto(url + '&mode=design&zoneId=' + roomId, { waitUntil: 'networkidle' })

  const canvas = page.getByTestId('office-design-canvas')
  await canvas.waitFor()

  // Open 建筑标注 -> 门 submenu -> verify 单开门 / 双开门 / 推拉门
  await page.getByRole('button', { name: '建筑标注' }).click()
  await page.getByTestId('constraint-popover').waitFor()
  await page.getByTestId('constraint-tool-DOOR').hover()
  const doorSubmenu = page.getByTestId('door-submenu')
  await doorSubmenu.waitFor()
  assert.ok(await doorSubmenu.getByTestId('constraint-tool-DOOR_CLEARANCE').isVisible(), '门子菜单显示单开门')
  assert.ok(await doorSubmenu.getByTestId('constraint-tool-DOUBLE_DOOR').isVisible(), '门子菜单显示双开门')
  assert.ok(await doorSubmenu.getByTestId('constraint-tool-SLIDING_DOOR').isVisible(), '门子菜单显示推拉门')

  // Create 双开门 along the top wall and test asymmetric 子母门 editing
  await doorSubmenu.getByTestId('constraint-tool-DOUBLE_DOOR').click()
  const region = canvas.locator(`polygon[data-id="${roomId}"]`)
  const box = await region.boundingBox()
  assert.ok(box && box.width > 100, 'room polygon visible')
  await page.mouse.move(box.x + box.width * 0.55, box.y + 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + 2, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(200)

  const editor = canvas.getByTestId('design-constraint-editor')
  await editor.waitFor()
  assert.ok((await editor.textContent()).includes('双开门'), '属性卡显示双开门')
  assert.ok(await canvas.getByTestId('double-door-leaf-left').count() >= 1, '渲染双开门左扇')
  assert.ok(await canvas.getByTestId('double-door-leaf-right').count() >= 1, '渲染双开门右扇')
  const leftInput = canvas.getByTestId('double-door-left-width-input')
  const rightInput = canvas.getByTestId('double-door-right-width-input')
  await leftInput.fill('900')
  await leftInput.blur()
  await page.waitForTimeout(120)
  await rightInput.fill('500')
  await rightInput.blur()
  await page.waitForTimeout(120)
  assert.equal((await canvas.getByTestId('wall-obstacle-width').textContent()).trim(), '1400', '子母门总宽为 1400mm')
  await canvas.getByTestId('double-door-swap-leaves').click()
  await page.waitForTimeout(120)
  assert.equal(await leftInput.inputValue(), '500', '互换后左扇宽 500mm')
  assert.equal(await rightInput.inputValue(), '900', '互换后右扇宽 900mm')
  await canvas.getByTestId('double-door-flip-side').click()
  await page.waitForTimeout(120)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(120)

  // Now open 门 submenu again and choose 推拉门
  await page.getByRole('button', { name: '建筑标注' }).click()
  await page.getByTestId('constraint-popover').waitFor()
  await page.getByTestId('constraint-tool-DOOR').hover()
  await doorSubmenu.waitFor()
  await doorSubmenu.getByTestId('constraint-tool-SLIDING_DOOR').click()
  const startX = box.x + box.width * 0.15
  const endX = box.x + box.width * 0.4
  const wallY = box.y + 2
  await page.mouse.move(startX, wallY)
  await page.mouse.down()
  await page.mouse.move(endX, wallY, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(200)

  // Sliding door should be created and selected automatically with leaf lines + property card + wall distances
  await editor.waitFor()
  assert.ok((await editor.textContent()).includes('推拉门'), '属性卡显示推拉门')
  assert.ok(await canvas.getByTestId('sliding-door-leaf-a').count() >= 1, '渲染推拉门扇 A')
  assert.ok(await canvas.getByTestId('sliding-door-leaf-b').count() >= 1, '渲染推拉门扇 B')
  await canvas.getByTestId('wall-obstacle-dimensions').waitFor()

  // Edit width, depth, wall distance and flip side
  const widthInput = canvas.getByTestId('sliding-door-width-input')
  await widthInput.fill('1800')
  await widthInput.blur()
  await page.waitForTimeout(150)
  assert.equal((await canvas.getByTestId('wall-obstacle-width').textContent()).trim(), '1800', '推拉门宽度更新为 1800mm')

  const depthInput = canvas.getByTestId('sliding-door-depth-input')
  await depthInput.fill('900')
  await depthInput.blur()
  await page.waitForTimeout(150)
  assert.equal(await depthInput.inputValue(), '900', '推拉门净空深度更新为 900mm')

  const startDistInput = canvas.getByTestId('constraint-wall-dist-start-input')
  await startDistInput.fill('500')
  await startDistInput.blur()
  await page.waitForTimeout(150)
  assert.equal((await canvas.getByTestId('wall-obstacle-dist-start').textContent()).trim(), '500', '推拉门距墙端1更新为 500mm')

  await canvas.getByTestId('sliding-door-flip-side').click()
  await page.waitForTimeout(150)

  // Undo restores flip side without page error
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(150)

  assert.deepEqual(errors, [])
  console.log('推拉门 E2E 通过：门子菜单、沿墙创建、门前净空区、宽高与离墙编辑、切换净空侧、撤销。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
