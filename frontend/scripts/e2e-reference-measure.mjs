import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'

// 参考原图摆位与测距：编辑挂起时保留只读家具，退出后恢复；模拟 API + 独立预览服务。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const preview = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="white"/></svg>'
  const source = {
    analysisId: 'REFERENCE-MEASURE', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '参考测距.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewUrl: 'data:image/svg+xml,' + encodeURIComponent(preview),
    drawingBounds: { minX: 0, minY: 0, maxX: 16000, maxY: 10000 },
    rooms: [{ roomId: 'REFERENCE-ROOM', label: '开放办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[0, 0], [16000, 0], [16000, 10000], [0, 10000]] }],
  }
  let floorPlanRequests = 0
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/layout-reference/source')) return route.fulfill({ contentType: 'image/svg+xml', body: preview })
    if (path.endsWith('/layout-reference/recognize')) return route.fulfill({ json: { code: 200, data: [
      { templateId: 'desk-straight', categoryId: 'workstation', x: 0.48, y: 0.46, width: 0.09, depth: 0.08, rotation: 0, confidence: 'high' },
    ] } })
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') return route.fulfill({ json: { code: 200, data: [{
      projectId: 'OFFICE-PROJECT-001', name: '参考测距项目', leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层' }],
    }] } })
    const data = path.endsWith('/floor-plan/REFERENCE-MEASURE') ? (floorPlanRequests++ === 0 ? source : null) : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/canvas?analysisId=REFERENCE-MEASURE', { waitUntil: 'networkidle' })
  await page.evaluate(() => {
    const key = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
    const draft = JSON.parse(localStorage.getItem(key))
    for (const zone of draft.objects.filter(object => object.kind === 'zone')) zone.reviewUnit = 'mm'
    localStorage.setItem(key, JSON.stringify(draft))
  })
  await page.goto(baseUrl + '/canvas?analysisId=REFERENCE-MEASURE', { waitUntil: 'networkidle' })
  await confirmAllReviews(page)
  await page.getByTestId('enter-room').click()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('reference-draft-panel').waitFor()
  await page.getByRole('button', { name: '适屏', exact: true }).click()

  const measureButton = page.getByRole('button', { name: '测距', exact: true })
  async function clickRoom(point) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const screen = await page.locator('polygon[data-id="REFERENCE-ROOM"]').evaluate((polygon, pt) => {
      const projected = new DOMPoint(pt[0], pt[1]).matrixTransform(polygon.getScreenCTM())
      return { x: projected.x, y: projected.y }
    }, point)
    await page.mouse.click(screen.x, screen.y)
  }
  const referenceItems = page.locator('[data-testid="reference-canvas-layer"] [data-reference-index]')
  await referenceItems.first().waitFor()
  assert.equal(await referenceItems.count(), 1)

  await measureButton.click()
  await page.getByTestId('reference-draft-panel').waitFor({ state: 'detached' })
  await page.getByTestId('reference-canvas-layer').waitFor()
  assert.equal(await page.getByTestId('reference-canvas-layer').getAttribute('data-reference-readonly'), 'true', '测距保留识别家具为只读参考')
  assert.equal(await referenceItems.count(), 1, '进入测距不得隐藏识别家具')
  await referenceItems.first().click()
  await clickRoom([1000, -9000])
  await page.locator('[data-testid="canvas-measure-links"] [data-link-id="current-measurement"]').waitFor()
  assert.ok((await page.getByTestId('canvas-measure-links').textContent()).includes('家具–位置'), '识别家具可作为测距端点')
  await page.keyboard.press('Delete')
  assert.equal(await referenceItems.count(), 1, '测距中的 Delete 不删除只读参考家具')
  await page.keyboard.press('Escape')
  assert.equal(await measureButton.getAttribute('aria-pressed'), 'false', 'Esc 退出测距')
  assert.equal(await page.getByTestId('canvas-measure-links').count(), 0)
  await page.getByTestId('reference-draft-panel').waitFor()
  assert.equal(await referenceItems.count(), 1, '退出测距恢复原参考摆位')
  assert.equal(await page.getByTestId('reference-canvas-layer').getAttribute('data-reference-readonly'), null)

  await page.getByTestId('reference-cancel-draft').click()
  await measureButton.click()
  await clickRoom([1000, -9000])
  await page.getByTestId('measure-pending-point').waitFor()
  await clickRoom([2000, -9000])
  await page.locator('[data-testid="canvas-measure-links"] [data-link-id="current-measurement"]').waitFor()
  await page.keyboard.press('Escape')

  await measureButton.click()
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('reference-draft-panel').waitFor()
  assert.equal(await measureButton.getAttribute('aria-pressed'), 'false', '打开参考摆位时退出测距')
  assert.deepEqual(errors, [])
  console.log('reference-measure e2e passed: readonly reference retained and measurable, Esc restore, two-point readout, reference reopen')
} finally {
  await browser?.close()
  app.kill()
}
