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
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const source = {
    analysisId: 'RECOGNITION-PASTE', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '识别粘贴门禁.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="white"/><rect x="96" y="110" width="128" height="55" fill="silver"/></svg>'),
    drawingBounds: { minX: 0, minY: 0, maxX: 12000, maxY: 8000 },
    rooms: [{ roomId: 'PASTE-ROOM', label: '开放办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]] }],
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
  const furnitureCount = () => page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects.filter(item => item.kind === 'furniture').length)
  const prepareClipboard = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.furnitureClipboard = { zoneId: store.designZoneId, items: [{ id: 'PASTE-SOURCE', kind: 'furniture', zoneId: store.designZoneId, furnitureTemplateId: 'desk-straight', label: '识别中粘贴', x: 6000, y: 2000, w: 1200, h: 600, rotation: 0 }] }
  })
  const pasteFromCanvas = async () => {
    await page.getByTestId('office-design-canvas').focus()
    await page.keyboard.press('Control+V')
  }

  await page.goto(`${baseUrl}/canvas?analysisId=RECOGNITION-PASTE`, { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区', exact: true }).waitFor()
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    for (const zone of draft.objects.filter(object => object.kind === 'zone')) zone.reviewUnit = 'mm'
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(draft))
  })
  await page.goto(`${baseUrl}/canvas?analysisId=RECOGNITION-PASTE`, { waitUntil: 'networkidle' })
  await confirmAllReviews(page)
  await page.goto(`${baseUrl}/canvas?analysisId=RECOGNITION-PASTE&mode=design&zoneId=PASTE-ROOM`, { waitUntil: 'networkidle' })
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('layout-reference-panel').waitFor()
  await page.getByRole('combobox', { name: '标注功能' }).selectOption('workstation')
  await page.getByTestId('reference-template').first().click()
  await page.getByTestId('reference-recognize').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognize"]')?.textContent === '正在识别…')
  await page.keyboard.press('Escape')
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })

  await prepareClipboard()
  await pasteFromCanvas()
  await page.getByTestId('recognition-gate-dialog').waitFor({ timeout: 2000 })
  assert.equal(await furnitureCount(), 0, '识别门禁未回答前 Ctrl+V 不得写入')
  await page.getByTestId('recognition-gate-keep').click()
  assert.equal(await furnitureCount(), 0, '保持识别后不得粘贴')

  await pasteFromCanvas()
  await page.getByTestId('recognition-gate-dialog').waitFor({ timeout: 2000 })
  await page.getByTestId('recognition-gate-cancel').click()
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects.filter(item => item.kind === 'furniture').length === 1)
  assert.equal(await page.evaluate(() => Object.keys(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).length), 0, '继续编辑后原识别任务已清除')
  recognizeRelease()
  await page.waitForTimeout(200)
  assert.equal(await furnitureCount(), 1, '取消识别后的迟到结果不得覆盖粘贴')
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects.filter(item => item.layoutReference).length), 0)
  assert.deepEqual(errors, [])
  console.log('e2e-recognition-paste: 识别中 Ctrl+V 先门禁；保持识别不写入，取消识别后仅粘贴一次，迟到结果不覆盖；API 模拟')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
