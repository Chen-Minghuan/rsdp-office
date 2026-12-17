import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port) }, stdio: 'ignore',
})

const floorId = 'ROOM-EDIT-FLOOR'
const analysisId = 'ROOM-EDIT-SOURCE'
const room = (id, name, x, reviewUnit, reviewed) => ({
  id, name, kind: 'zone', zoneType: 'OPEN_OFFICE', x, y: 0, w: 6000, h: 4000,
  polygon: [[x, 0], [x + 6000, 0], [x + 6000, 4000], [x, 4000]],
  evidenceKind: 'MANUAL', sourceAnalysisId: analysisId, sourceAnalysisRevision: 1,
  reviewUnit, mmPerSourceUnit: 1, ...(reviewed ? { reviewConfirmation: { status: 'CONFIRMED' } } : {}),
})
const target = room('MAIN', '主房间', 0, 'mm', true)
const furniture = { id: 'DESK', zoneId: target.id, kind: 'furniture', x: 900, y: 700, w: 1500, h: 800, rotation: 0,
  furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '办公桌', productId: 'VARIANT' }
const overlapping = room('OVERLAP', '重叠房间', 5000, 'mm', true)
const pending = room('PENDING', '待复核房间', 12000, 'mm', false)
const uncalibrated = room('UNCALIBRATED', '待校准房间', 20000, 'source', false)
const image = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="white"/></svg>'
const source = {
  analysisId, analysisRevision: 1, status: 'awaiting_confirm', sourceName: '测试.dxf', inputMode: 'cad',
  previewUrl: 'data:image/svg+xml,' + encodeURIComponent(image),
  drawingBounds: { minX: 0, minY: 0, maxX: 26000, maxY: 4000 },
  rooms: [{ roomId: target.id, label: target.name, polygon: target.polygon }],
}
const files = [{ name: source.sourceName, drawingId: 'DRAWING', analysisId }]
let canvas = { projectId: floorId, revision: 1, mode: 'overview', designZoneId: null, files, blank: false,
  objects: [target, overlapping, pending, uncalibrated, furniture] }
let scheme = { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null }
let failActivation = true
let cart = [{ lineId: 'LINE', zoneId: target.id, productId: 'VARIANT', qty: 1 }]
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'TEST-USER', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{ projectId: 'ROOM-EDIT', name: '房间编辑回归',
      floors: [{ projectId: 'ROOM-EDIT', floorId, name: '1F' }] }])
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') canvas = { ...canvas, ...request.postDataJSON(), revision: canvas.revision + 1 }
      return ok(canvas)
    }
    if (path.endsWith('/floor-plan/' + analysisId)) return ok(source)
    if (path.endsWith('/layout-reference/source')) return route.fulfill({ contentType: 'image/svg+xml', body: image })
    if (path.endsWith('/layout-reference/recognize')) return ok([])
    if (path.endsWith('/cart')) return ok(cart)
    if (path.endsWith('/room-scheme')) return ok(scheme)
    if (path.endsWith('/room-scheme/clear-selection')) {
      assert.equal(request.postDataJSON().zoneId, target.id)
      cart = []
      canvas = { ...canvas, objects: canvas.objects.map(object => {
        if (object.id !== furniture.id) return object
        const { productId, ...unbound } = object
        return unbound
      }) }
      return ok({ canvas, cart, scheme })
    }
    if (path.endsWith('/room-scheme/activate')) {
      assert.equal(request.postDataJSON().zoneId, target.id)
      if (failActivation) {
        failActivation = false
        return route.fulfill({ json: { code: 409, message: '方案已更新，请重试' } })
      }
      scheme = { activeSlot: request.postDataJSON().targetSlot, alternativeSaved: true, confirmedSlot: null }
      return ok({ canvas, cart, scheme })
    }
    return ok([])
  })
  const page = await context.newPage()
  await page.goto(`${baseUrl}/canvas?floorId=${floorId}&zoneId=${target.id}`)
  await page.getByTestId('enter-room').click()
  await page.getByTestId('overlap-enter-dialog').getByText('重叠房间', { exact: false }).waitFor()
  await page.getByTestId('overlap-enter-confirm').click()
  await page.getByTestId('product-scheme').waitFor()

  const designResizer = page.getByRole('separator', { name: '拖动调整侧边栏宽度', exact: true })
  const designSidebar = page.getByTestId('design-workflow-sidebar')
  const initialSidebarWidth = (await designSidebar.boundingBox()).width
  await designResizer.focus()
  await designResizer.press('ArrowLeft')
  assert.equal((await designSidebar.boundingBox()).width, initialSidebarWidth + 16, '左方向键增加设计侧栏宽度')
  const resizerBox = await designResizer.boundingBox()
  const resizeStartX = resizerBox.x + resizerBox.width / 2
  const resizeEndX = resizerBox.x - 60
  await page.mouse.move(resizeStartX, resizerBox.y + resizerBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(resizeEndX, resizerBox.y + resizerBox.height / 2)
  await page.mouse.up()
  assert.equal((await designSidebar.boundingBox()).width, initialSidebarWidth + 16 + Math.round(resizeStartX - resizeEndX), '指针拖动与键盘调整共用同一侧栏宽度')

  const create = page.getByRole('button', { name: '新建 Plan B' })
  await create.click()
  await page.getByRole('alert').getByText('方案已更新，请重试', { exact: true }).waitFor()
  await create.click()
  const planB = page.getByRole('button', { name: 'Plan B', exact: true })
  await planB.waitFor()
  await page.waitForFunction(() => document.querySelector('[aria-label="房间方案"] button[aria-pressed="true"]')?.textContent?.trim() === 'Plan B')

  const planA = page.getByRole('button', { name: 'Plan A', exact: true })
  await planA.click()
  await page.waitForFunction(() => document.querySelector('[aria-label="房间方案"] button[aria-pressed="true"]')?.textContent?.trim() === 'Plan A')

  page.once('dialog', dialog => dialog.accept())
  const cleared = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/room-scheme/clear-selection') && response.ok())
  await page.getByRole('button', { name: '清空选品', exact: true }).click()
  await cleared
  await page.locator('.board-element[data-id="DESK"]').waitFor()
  assert.equal(canvas.objects.find(item => item.id === furniture.id).layoutConfirmed, true)

  await page.locator('[data-space-id="PENDING"]').click()
  await page.getByRole('alert').getByText('当前空间待复核确认', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('zoneId'), target.id, '待复核的房间不能替换当前房间')

  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('reference-clear-and-recognize').click()
  const sourceRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/layout-reference/source'))
  await page.getByTestId('reference-clear-confirm-ok').click()
  await sourceRequest

  await page.goto(`${baseUrl}/proposal?floorId=${floorId}`)
  const detail = page.getByRole('region', { name: '主房间详情' })
  await detail.getByRole('button', { name: '确认空间', exact: true }).click()
  await detail.getByRole('button', { name: '空间已确认', exact: true }).waitFor()
  scheme = { ...scheme, confirmedSlot: 'B' }
  await page.goto(`${baseUrl}/canvas?floorId=${floorId}&mode=design&view=products&zoneId=${target.id}`)
  await page.getByText('已确认使用 Plan B，请在全案清单取消确认后切换。', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Plan A', exact: true }).isDisabled(), true)
  assert.equal(await page.getByRole('button', { name: 'Plan B', exact: true }).isDisabled(), true)
  await page.getByTestId('exit-room').click()
  await page.getByTestId('enter-room').waitFor()
  console.log('房间方案重试与锁定、清空选品、待复核切换反馈、原图摆位和重叠空间清单确认通过（模拟 API）')
} finally {
  await browser?.close()
  app.kill()
}
