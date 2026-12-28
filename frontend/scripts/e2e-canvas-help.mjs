import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 帮助菜单真实内容回归（模拟 API + 独立预览服务）；不覆盖已撤销的通用图元与对齐。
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
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '帮助回归测试',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['EDIT'] }, collaborators: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({ json: { code: 200, data: path === '/api/v1/office/projects' ? [project] : null } })
  })
  const storageKey = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
  const canvas = page.getByTestId('office-design-canvas')
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.evaluate(key => {
    const draft = JSON.parse(localStorage.getItem(key)) || {}
    const zone = {
      id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 8000, h: 5000, name: '测试房间', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue',
      reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry',
      polygon: [[0, 0], [8000, 0], [8000, 5000], [0, 5000]],
    }
    const furniture = (id, x) => ({ id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', productId: '', label: id, x, y: 1000, w: 800, h: 500, rotation: 0, layoutConfirmed: true })
    draft.objects = [zone, furniture('A', 1000), furniture('B', 3000)]
    draft.files = []
    draft.cart = []
    draft.undoStack = []
    draft.redoStack = []
    draft.floorPlan = null
    draft.spaceTemplate = null
    draft.canvasMode = 'overview'
    draft.designZoneId = null
    draft.canvasRevision = 1
    draft.savedCanvasRevision = 1
    draft.blank = false
    localStorage.setItem(key, JSON.stringify(draft))
  }, storageKey)
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=ROOM', { waitUntil: 'networkidle' })
  await canvas.waitFor()

  // 已撤销入口不再出现。
  assert.equal(await page.getByTestId('toolbar-primitives').count(), 0, '通用图元入口已撤销')
  await canvas.locator('[data-id="A"]').click()
  await canvas.locator('[data-id="B"]').click({ modifiers: ['Shift'] })
  await page.getByText('已选 2 件模块').waitFor()
  assert.equal(await page.getByTestId('arrange-toggle').count(), 0, '对齐入口已撤销')
  await canvas.locator('[data-id="A"]').click()
  assert.equal(await page.getByTestId('array-toggle').count(), 1, '阵列入口保留')

  // 帮助菜单四项打开真实内容。
  const openHelp = async key => {
    await page.getByTestId('canvas-help-button').click()
    await page.getByTestId('canvas-help-menu').waitFor()
    await page.getByTestId('help-' + key).click()
    await page.getByTestId('help-dialog').waitFor()
  }
  await page.getByTestId('canvas-help-button').click()
  await page.getByTestId('canvas-help-menu').waitFor()
  for (const key of ['shortcuts', 'help-center', 'tutorial', 'feedback']) assert.equal(await page.getByTestId('help-' + key).count(), 1)
  await page.getByTestId('help-shortcuts').click()
  await page.getByTestId('help-dialog').waitFor()
  assert.match(await page.getByTestId('help-shortcuts-content').innerText(), /Ctrl \+ Z/)
  assert.match(await page.getByTestId('help-shortcuts-content').innerText(), /空格 \+ 左键拖动/)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.getByTestId('help-dialog-close').evaluate(button => button === document.activeElement), true)
  await page.keyboard.press('Escape')
  await page.getByTestId('help-dialog').waitFor({ state: 'detached' })

  await openHelp('help-center')
  const centerText = await page.getByTestId('help-center-content').innerText()
  assert.match(centerText, /适用对象/)
  assert.match(centerText, /泡泡标注/)
  assert.match(centerText, /顺序/)
  assert.match(centerText, /阵列/)
  assert.doesNotMatch(centerText, /通用图元|对齐/)
  await page.getByTestId('help-dialog-close').click()
  await page.getByTestId('help-dialog').waitFor({ state: 'detached' })

  await openHelp('tutorial')
  const tutorialText = await page.getByTestId('help-tutorial-content').innerText()
  assert.match(tutorialText, /进入空间/)
  assert.match(tutorialText, /保存与撤销/)
  await page.keyboard.press('Escape')
  await page.getByTestId('help-dialog').waitFor({ state: 'detached' })

  await openHelp('feedback')
  assert.match(await page.getByTestId('help-feedback-content').innerText(), /复现步骤/)
  assert.equal(await page.getByTestId('feedback-copy-guide').count(), 1)
  await page.keyboard.press('Escape')
  await page.getByTestId('help-dialog').waitFor({ state: 'detached' })

  assert.equal(errors.length, 0, '无页面脚本异常：' + errors.join(' | '))
  console.log('canvas help e2e passed; removed primitive and align entries absent')
} finally {
  await browser?.close().catch(() => {})
  app.kill()
}
