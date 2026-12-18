import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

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
  const context = await browser.newContext({ viewport: { width: 1750, height: 1150 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/v1/office/projects' && request.method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [{
        projectId: 'OFFICE-PROJECT-001', name: '画布区域填充测试',
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
        floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
      }] } })
    }
    const data = path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ json: { code: 200, data } })
  })
  const storageKey = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
  const polygon = [[-10000, -6000], [2000, -6000], [2000, 2000], [-10000, 2000]]
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.evaluate(({ key, polygon }) => {
    const draft = JSON.parse(localStorage.getItem(key)) || {}
    draft.objects = [{
      id: 'FILL-ROOM', kind: 'zone', x: -10000, y: -6000, w: 12000, h: 8000, name: '填充测试空间', zoneType: 'OPEN_OFFICE',
      seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' },
      evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', polygon,
    }]
    draft.floorPlan = null
    draft.spaceTemplate = null
    draft.canvasMode = 'overview'
    draft.designZoneId = null
    localStorage.setItem(key, JSON.stringify(draft))
  }, { key: storageKey, polygon })

  await page.goto(baseUrl + '/canvas?mode=design&zoneId=FILL-ROOM', { waitUntil: 'networkidle' })
  const canvas = page.getByTestId('office-design-canvas')
  await canvas.waitFor()
  await page.locator('polygon.board-element[data-id="FILL-ROOM"]').waitFor()

  const style = await canvas.evaluate(element => {
    const fill = document.querySelector('[data-testid="design-zone-fill"]')
    const fillPolygon = fill?.querySelector('polygon')
    const outline = document.querySelector('polygon.board-element[data-id="FILL-ROOM"]')
    return {
      background: getComputedStyle(element).backgroundColor,
      fillPointerEvents: fill ? getComputedStyle(fill).pointerEvents : '',
      fillColor: fillPolygon ? getComputedStyle(fillPolygon).fill : '',
      fillPoints: fillPolygon?.getAttribute('points') || '',
      outlineFill: outline?.getAttribute('fill') || '',
      fillBeforeOutline: !!fill && !!outline && !!(fill.compareDocumentPosition(outline) & Node.DOCUMENT_POSITION_FOLLOWING),
    }
  })
  assert.equal(style.background, 'rgb(123, 128, 136)', '设计画布背景为深灰色 #7B8088')
  assert.equal(style.fillPointerEvents, 'none', '区域填充层不拦截画布指针事件')
  assert.equal(style.fillColor, 'rgb(224, 225, 227)', '区域内部填充为浅灰色 #E0E1E3')
  assert.equal(style.fillPoints, polygon.map(point => point.join(',')).join(' '), '填充层使用空间真实轮廓')
  assert.equal(style.outlineFill, 'transparent', '轮廓层只保留描边，不重复填充')
  assert.equal(style.fillBeforeOutline, true, '内部填充层位于轮廓与底图之前')

  const hitFillLayer = await page.evaluate(() => {
    const outline = document.querySelector('polygon.board-element[data-id="FILL-ROOM"]')
    const rect = outline?.getBoundingClientRect()
    if (!rect) return true
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return !!target?.closest('[data-testid="design-zone-fill"]')
  })
  assert.equal(hitFillLayer, false, '空间中心命中不落到填充层')
  assert.deepEqual(errors, [])
  console.log('设计画布区域填充 UI 模拟通过，覆盖深灰背景、浅灰内部填充独立图层、真实轮廓、仅描边轮廓与指针穿透。')
} finally {
  if (browser) await browser.close()
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit').catch(() => {})
  }
}
