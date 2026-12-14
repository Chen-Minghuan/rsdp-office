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
    analysisId: 'STRICT-TEST', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '严格排布测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    rooms: [{ roomId: 'STRICT-ROOM', label: '开放办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[0,0],[16000,0],[16000,10000],[0,10000]] }],
  }
  let floorPlanRequests = 0
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') {
      const project = { projectId: 'OFFICE-PROJECT-001', name: '自动排版测试项目', customerRequirements: '', requirementsRevision: 1, leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }] }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: [project] }) })
    }
    const data = path.endsWith('/floor-plan/STRICT-TEST') ? (floorPlanRequests++ === 0 ? source : null) : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  await page.goto(`${baseUrl}/canvas?analysisId=STRICT-TEST`, { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区', exact: true }).waitFor()
  // The mock source is intentionally converted to a calibrated design copy so
  // this UI test exercises the layout stage rather than the review gate.
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    for (const zone of draft.objects.filter(object => object.kind === 'zone')) zone.reviewUnit = 'mm'
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(draft))
  })
  await page.goto(`${baseUrl}/canvas?analysisId=STRICT-TEST`, { waitUntil: 'networkidle' })
  const enter = page.getByRole('button', { name: '进入家具排版 →', exact: true })
  await confirmAllReviews(page)
  await enter.click()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('functional-category-workstation').click()
  await page.getByRole('tab', { name: '选择排布', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: '自动优化', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '矩阵', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '一字单排', exact: true }).count(), 1)
  assert.equal(await page.getByRole('button', { name: '一字对坐', exact: true }).count(), 1)
  await page.getByRole('tab', { name: '调整参数', exact: true }).click()
  assert.equal(await page.getByTestId('advanced-spacing').getAttribute('open'), null, '高级间距默认折叠')
  const width = page.getByRole('spinbutton', { name: '模块宽度（毫米）', exact: true })
  const depth = page.getByRole('spinbutton', { name: '模块进深（毫米）', exact: true })
  const initialWidth = Number(await width.inputValue()), initialDepth = Number(await depth.inputValue())
  await width.press('ArrowUp')
  assert.equal(Number(await width.inputValue()), initialWidth + 50, '宽度方向键按 50 mm 增加')
  await width.press('ArrowDown')
  assert.equal(Number(await width.inputValue()), initialWidth)
  await page.getByRole('button', { name: '模块进深减少 50 毫米', exact: true }).click()
  assert.equal(Number(await depth.inputValue()), initialDepth - 50, '进深按钮按 50 mm 减少')
  await page.getByRole('button', { name: '模块进深增加 50 毫米', exact: true }).click()
  assert.equal(Number(await depth.inputValue()), initialDepth)
  const initialCapacity = Number((await page.getByTestId('module-capacity').innerText()).replace(/[^0-9]/g, ''))
  assert.ok(initialCapacity > 0)
  await page.getByTestId('apply-layout').click()
  let furniture = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'STRICT-ROOM')
  assert.equal(furniture.length, initialCapacity)
  assert.ok(furniture.every(item => item.layoutSettings.arrangementPresetId === 'straight-desk-row' && item.layoutSettings.arrangementRuleVersion === '2026-10-edge-fill-v7' && item.layoutSettings.spacing?.faceGapMm === 1000))

  async function reopenScoreMode(scoreMode) {
    await page.evaluate(mode => {
      const key = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
      const draft = JSON.parse(localStorage.getItem(key))
      const prefs = draft.objects.find(item => item.id === 'STRICT-ROOM').layoutPreferences
      if (mode === undefined) delete prefs.scoreMode
      else prefs.scoreMode = mode
      localStorage.setItem(key, JSON.stringify(draft))
    }, scoreMode)
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByTestId('tab-auto-layout').click()
    await page.getByTestId('functional-category-workstation').click()
  }

  const originalIds = furniture.map(item => item.id)
  for (const scoreMode of [undefined, 'legacy']) {
    await reopenScoreMode(scoreMode)
    await page.getByTestId('layout-unchanged').waitFor()
    assert.equal(await page.getByTestId('apply-layout').count(), 0, '已应用的旧默认评分方案不产生待应用预览')
    await page.getByTestId('auto-confirm-recommend').waitFor()
    assert.deepEqual((await state()).objects.filter(item => item.kind === 'furniture').map(item => item.id), originalIds)
  }
  await reopenScoreMode('balanced')
  assert.equal(await page.getByTestId('score-mode-balanced').count(), 0, '新界面不提供综合评分开关')
  await page.getByRole('tab', { name: '选择排布', exact: true }).click()
  await page.getByRole('button', { name: '一字对坐', exact: true }).click()
  await page.getByRole('tab', { name: '调整参数', exact: true }).click()
  await page.getByTestId('apply-layout').click()
  furniture = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'STRICT-ROOM')
  assert.ok(furniture.some(item => item.rotation === 180 || item.rotation === 270), '对坐应包含朝向相对的桌列')
  assert.ok(furniture.every(item => item.layoutSettings.spacing?.faceGapMm === 1600))
  assert.equal((await state()).objects.find(item => item.id === 'STRICT-ROOM').layoutPreferences.scoreMode, 'balanced', '重排继续使用已保存的综合评分')

  await page.getByTestId('tab-auto-layout').click()
  await page.getByLabel('自动布局家具模块').selectOption('desk-screen-l')
  await page.getByRole('tab', { name: '选择排布', exact: true }).click()
  for (const label of ['L 型单排', 'L 型对坐', 'F 型单排', 'T 型对坐', 'C 型对坐', '十字型对坐']) assert.equal(await page.getByRole('button', { name: label, exact: true }).count(), 1)
  assert.equal(await page.getByRole('button', { name: '背靠背', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '中间通道', exact: true }).count(), 0)
  await page.getByRole('button', { name: '十字型对坐', exact: true }).click()
  await page.getByRole('tab', { name: '调整参数', exact: true }).click()
  assert.equal(await page.getByTestId('advanced-spacing').getAttribute('open'), null, '切换图例不展开高级间距')
  assert.ok(Number((await page.getByTestId('module-capacity').innerText()).replace(/[^0-9]/g, '')) > 0)
  await page.getByTestId('apply-layout').click()
  furniture = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'STRICT-ROOM')
  assert.ok(furniture.length > 0 && furniture.every(item => item.layoutSettings.spacing?.faceGapMm === 900))

  await page.getByLabel('自动布局家具模块').selectOption('cabinet-mobile')
  await width.fill('40')
  await width.press('ArrowUp')
  assert.equal(await width.inputValue(), '90')
  await width.press('ArrowDown')
  assert.equal(await width.inputValue(), '40', '50 mm 步进保留低于 50 mm 的合法尺寸')
  await page.getByTestId('apply-layout').click()
  furniture = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'STRICT-ROOM')
  assert.ok(furniture.some(item => item.furnitureTemplateId === 'cabinet-mobile' && item.w === 40), '40 mm 规格按实际尺寸应用')
  assert.deepEqual(errors, [])
  console.log('严格产品样式 UI 通过：布局快照、默认间距、50 mm 步进、40 mm 尺寸和旧评分偏好恢复。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
