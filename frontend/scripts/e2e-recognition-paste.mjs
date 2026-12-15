import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1700, height: 1100 } })
  const page = await context.newPage()
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const source = {
    analysisId: 'RECOGNITION-PASTE', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '识别粘贴门禁.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="white"/><rect x="96" y="110" width="128" height="55" fill="silver"/></svg>'),
    drawingBounds: { minX: 0, minY: 0, maxX: 12000, maxY: 8000 },
    rooms: [
      { roomId: 'COPY-ROOM', label: '来源办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[0, 0], [5500, 0], [5500, 8000], [0, 8000]] },
      { roomId: 'PASTE-ROOM', label: '目标办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[6500, 0], [12000, 0], [12000, 8000], [6500, 8000]] },
    ],
  }
  let floorPlanRequests = 0
  let recognizeRelease = null
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', async route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/layout-reference/source')) return route.fulfill({ contentType: 'image/svg+xml', body: decodeURIComponent(source.previewUrl.split(',')[1]) })
    if (path.endsWith('/layout-reference/recognize')) {
      await new Promise(resolve => { recognizeRelease = resolve })
      return route.fulfill({ json: { code: 200, data: [{ templateId: 'desk-straight', categoryId: 'workstation', group: 'office', x: 0.2, y: 0.2, width: 0.16, depth: 0.11, rotation: 0, confidence: 'high' }] } })
    }
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [{ projectId: 'OFFICE-PROJECT-001', name: '识别粘贴门禁', leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], referenceImages: [], floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }] }] } })
    }
    const data = path.endsWith('/floor-plan/RECOGNITION-PASTE') ? (floorPlanRequests++ === 0 ? source : null) : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ json: { code: 200, data } })
  })
  const destinationState = () => page.evaluate(() => {
    const stores = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s
    const office = stores.get('office')
    return {
      roomId: office.designZoneId,
      sourceId: office.furnitureClipboard?.zoneId,
      furniture: office.furnitureForZone('PASTE-ROOM').map(item => ({ id: item.id, recognized: !!item.layoutReference })),
      tasks: Object.values(stores.get('layoutReference')?.tasks || {}).map(task => ({ roomId: task.zoneId, status: task.status })),
    }
  })
  // Snapshot from a previous layout in this room, since recognition requires that the current layout is empty.
  const prepareClipboard = width => page.evaluate(width => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.furnitureClipboard = { zoneId: 'PASTE-ROOM', items: [{ id: 'PASTE-SOURCE', kind: 'furniture', zoneId: 'PASTE-ROOM', furnitureTemplateId: 'desk-straight', label: '识别中粘贴', x: 8000, y: -4600, w: width, h: 600, rotation: 0 }] }
  }, width)
  const pasteFromCanvas = async () => {
    await page.getByTestId('office-design-canvas').focus()
    await page.keyboard.press(`${modifier}+V`)
  }

  await page.goto(`${baseUrl}/canvas?analysisId=RECOGNITION-PASTE`, { waitUntil: 'networkidle' })
  const destination = page.locator('.review-rooms').getByRole('button', { name: '选择空间 目标办公区', exact: true })
  await destination.waitFor()
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    for (const zone of draft.objects.filter(object => object.kind === 'zone')) zone.reviewUnit = 'mm'
    draft.objects.push({ id: 'COPY-CHAIR', kind: 'furniture', zoneId: 'COPY-ROOM', furnitureTemplateId: 'chair-office', label: '来源椅', x: 2300, y: -4600, w: 650, h: 650, rotation: 0, layoutConfirmed: false })
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(draft))
  })
  await page.goto(`${baseUrl}/canvas?analysisId=RECOGNITION-PASTE`, { waitUntil: 'networkidle' })
  await confirmAllReviews(page)
  await page.goto(`${baseUrl}/canvas?analysisId=RECOGNITION-PASTE&mode=design&zoneId=COPY-ROOM`, { waitUntil: 'networkidle' })
  const chair = page.getByTestId('office-design-canvas').locator('[data-id="COPY-CHAIR"]')
  await chair.click()
  await page.getByText('当前空间：来源办公区', { exact: true }).evaluate(element => {
    const selection = document.getSelection()
    const range = document.createRange()
    range.selectNodeContents(element)
    selection.removeAllRanges()
    selection.addRange(range)
    document.addEventListener('copy', event => {
      element.dataset.copiedText = document.getSelection()?.toString()
      event.preventDefault()
    }, { once: true })
  })
  await page.keyboard.press(`${modifier}+C`)
  await page.locator('[data-copied-text="当前空间：来源办公区"]').waitFor()
  assert.equal((await destinationState()).sourceId, undefined, '复制页面文字不更新家具剪贴板')
  await page.evaluate(() => document.getSelection()?.removeAllRanges())
  await chair.click()
  await page.keyboard.press(`${modifier}+C`)
  assert.equal((await destinationState()).sourceId, 'COPY-ROOM', '没有文字选区时仍可复制家具')

  await page.getByTestId('complete-current-space').click()
  await destination.click()
  await page.getByTestId('advance-layout').click()
  await page.waitForURL(url => url.searchParams.get('zoneId') === 'PASTE-ROOM' && url.searchParams.get('mode') === 'design')
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('mixed-layout-reference').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="mixed-layout-reference"]')?.textContent === '正在识别…')
  const running = { roomId: 'PASTE-ROOM', sourceId: 'COPY-ROOM', furniture: [], tasks: [{ roomId: 'PASTE-ROOM', status: 'running' }] }
  assert.deepEqual(await destinationState(), running)
  const gate = page.getByTestId('recognition-gate-dialog')
  const status = page.getByTestId('canvas-operation-status')

  await pasteFromCanvas()
  await status.getByText('请切换到复制来源空间后再粘贴', { exact: true }).waitFor()
  assert.equal(await gate.count(), 0, '跨空间粘贴不弹出取消识别门禁')
  assert.deepEqual(await destinationState(), running, '跨空间拒绝保留本空间识别与原剪贴板')

  await prepareClipboard(13000)
  await pasteFromCanvas()
  await status.getByText('附近没有可放置副本的空位，请先挪动原模块或腾出空间', { exact: true }).waitFor()
  assert.equal(await gate.count(), 0, '没有合法落位时不提示取消识别')
  const runningWithSameRoomClipboard = { ...running, sourceId: 'PASTE-ROOM' }
  assert.deepEqual(await destinationState(), runningWithSameRoomClipboard, '无法落位时保留本空间识别')

  await prepareClipboard(1200)
  await pasteFromCanvas()
  await gate.waitFor({ timeout: 2000 })
  assert.deepEqual(await destinationState(), runningWithSameRoomClipboard, '识别门禁未回答前不得写入')
  await page.getByTestId('recognition-gate-keep').click()
  assert.deepEqual(await destinationState(), runningWithSameRoomClipboard, '保持识别后不得粘贴')

  await pasteFromCanvas()
  await gate.waitFor({ timeout: 2000 })
  await page.getByTestId('recognition-gate-cancel').click()
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furnitureForZone('PASTE-ROOM').length === 1)
  const pasted = await destinationState()
  assert.deepEqual(pasted.tasks, [], '继续编辑后原识别任务已清除')
  assert.equal(pasted.furniture[0].recognized, false)
  const lateResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/layout-reference/recognize'))
  recognizeRelease()
  await lateResponse
  await page.waitForTimeout(200)
  assert.deepEqual(await destinationState(), pasted, '取消识别后的迟到结果不得覆盖粘贴')
  assert.deepEqual(errors, [])
  console.log('e2e-recognition-paste: 保留原生文字复制；跨空间和无法落位的粘贴保留识别；可落位粘贴经过门禁，迟到结果不覆盖；API 模拟')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
