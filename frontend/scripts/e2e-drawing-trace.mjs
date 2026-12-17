import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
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
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})

const floorA = 'OFLR-TRACE-A'
const floorB = 'OFLR-TRACE-B'
const drawingId = 'DRAWING-A'
const analysisId = 'FPA-TRACE-A'
const previewPath = '/uploads/floor-plan/TRACE-A.png'
const previewBounds = { minX: 300, minY: 200, maxX: 8300, maxY: 5200 }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAFCAIAAAD38zoCAAAAE0lEQVR4nGP4gAMwFOAADNTTAQCc+FiBOzKsNgAAAABJRU5ErkJggg==', 'base64')
const polygon = [[900, 800], [4300, 800], [4300, 3600], [900, 3600]]
const user = { userId: 'TRACE-USER', username: 'tester', displayName: '描摹测试员', role: 'USER' }
const project = {
  projectId: 'OPRJ-TRACE', name: '楼层描摹回归',
  leader: { userId: user.userId, username: user.username, displayName: user.displayName, role: 'LEADER', permissions: ['READ', 'EDIT'] },
  floors: [floorA, floorB].map((floorId, index) => ({ projectId: 'OPRJ-TRACE', floorId, name: index ? '第二楼层' : '第一楼层', sortOrder: index })),
}
const detectedRoom = {
  id: 'AI-A', kind: 'zone', name: '已识别会议室', zoneType: 'MEETING_ROOM', x: 900, y: 800, w: 3400, h: 2800,
  polygon, sourcePolygon: polygon, sourceAnalysisId: analysisId, sourceAnalysisRevision: 1, reviewUnit: 'mm',
  mmPerSourceUnit: 1, sourceYAxis: 'down', evidenceKind: 'ESTIMATED', geometrySource: 'ai_vision',
}
const placedDesk = { id: 'DESK-A', kind: 'furniture', zoneId: detectedRoom.id, x: 1200, y: 1100, w: 1200, h: 600,
  rotation: 0, furnitureTemplateId: 'desk-straight', productId: 'DESK-SKU', layoutConfirmed: true }
const analysis = {
  analysisId, projectId: floorA, analysisRevision: 1, sourceName: 'A.pdf', status: 'awaiting_confirm', inputMode: 'pdf',
  previewUrl: previewPath, previewBounds, drawingBounds: previewBounds,
  unitResolution: { canonicalUnit: 'mm', confirmed: true, mmPerUnit: 1 },
  rooms: [{ roomId: detectedRoom.id, label: detectedRoom.name, roomType: detectedRoom.zoneType, polygon }],
}
const canvases = new Map([
  [floorA, { projectId: floorA, files: [{ name: 'A.pdf', type: 'PDF', mock: false, size: 50, drawingId, analysisId, appliedAnalysisId: analysisId }],
    objects: [detectedRoom, placedDesk], revision: 7, schemeToken: null, mode: 'overview', designZoneId: null, blank: false }],
  [floorB, { projectId: floorB, files: [{ name: 'B.png', type: 'PNG', mock: false, size: 80, drawingId: 'DRAWING-B' }], objects: [],
    revision: 4, schemeToken: null, mode: 'overview', designZoneId: null, blank: false }],
])
const carts = new Map([[floorA, [{ lineId: 'CART-A', productId: placedDesk.productId, zoneId: detectedRoom.id, qty: 1 }]]])
const writes = []
const errors = []
let recognitionStarts = 0
let releaseImage
let browser

async function fixturePage(imageGate) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: user } }))
  await context.route(`**${previewPath}`, async route => {
    if (imageGate) await imageGate
    await route.fulfill({ contentType: 'image/png', body: png })
  })
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const reply = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return reply([project])
    if (path === `/api/v1/floor-plan/${analysisId}`) return reply(analysis)
    if (path === '/api/v1/floor-plan/analyze') {
      recognitionStarts++
      return reply({ analysisId, taskId: `TASK-${analysisId}` })
    }
    const cartFloorId = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/cart$/)?.[1]
    if (cartFloorId) return reply(carts.get(cartFloorId) ?? [])
    const id = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/canvas$/)?.[1]
    if (!id) return reply([])
    if (request.method() === 'PUT') {
      const { clearCart, expectedCanvasRevision, ...saved } = request.postDataJSON()
      writes.push({ ...saved, projectId: id, clearCart, expectedCanvasRevision })
      const previous = canvases.get(id)
      const schemeToken = previous?.schemeToken ?? null
      if ((saved.schemeToken ?? null) !== schemeToken) return route.fulfill({ status: 409, json: { code: 409, message: '房间方案已变化' } })
      const previousRevision = previous?.revision ?? 1
      const drawingTransition = expectedCanvasRevision !== undefined
      if (saved.revision < previousRevision || drawingTransition
        && (expectedCanvasRevision !== previousRevision || saved.revision !== expectedCanvasRevision + 1)) {
        return route.fulfill({ status: 409, json: { code: 409, message: '画布版本已变化' } })
      }
      const canvas = { ...saved, projectId: id, schemeToken: drawingTransition ? `TRACE-TOKEN-${saved.revision}` : schemeToken }
      canvases.set(id, canvas)
      if (clearCart) carts.set(id, [])
    }
    return reply(canvases.get(id) ?? null)
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  return { page, context }
}

const workbench = floorId => `${baseUrl}/workspace/project-bench?floorId=${floorId}`
const canvas = floorId => `${baseUrl}/canvas?floorId=${floorId}`
const preview = page => page.locator('[data-layer="underlay"] image')
const rooms = page => page.locator('.review-rooms')
const traceStart = page => page.getByTestId('start-underlay-tracing')
const selectTrace = async page => {
  await page.getByTestId('mode-tab-manual').click()
  await page.getByTestId('manual-mode-trace').click()
}
const readDraft = page => page.evaluate(() => {
  const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
  return { floorId: store.workspaceId, plan: store.floorPlan, files: store.files, zones: store.zones, cart: store.cart, schemeToken: store.schemeToken }
})

try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('测试预览服务未就绪，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })

  // 延迟第一楼层的资源响应，切到第二楼层后再放行。
  const imageGate = new Promise(resolve => { releaseImage = resolve })
  const race = await fixturePage(imageGate)
  const originalB = JSON.stringify(canvases.get(floorB))
  await race.page.goto(workbench(floorA), { waitUntil: 'domcontentloaded' })
  await selectTrace(race.page)
  await race.page.getByLabel('清空现有空间，纯底图重新描摹').check()
  race.page.once('dialog', dialog => dialog.accept())
  await traceStart(race.page).click()
  await traceStart(race.page).getByText('正在准备底图…', { exact: true }).waitFor()
  await race.page.getByTestId('app-sidebar').getByRole('button', { name: '第二楼层', exact: true }).click()
  await race.page.getByRole('heading', { name: '第二楼层 · 图纸与绘图', exact: true }).waitFor()
  releaseImage()
  await race.page.waitForLoadState('networkidle')
  await race.page.waitForTimeout(1000) // 等待可能的画布自动保存。
  assert.equal(race.page.url(), workbench(floorB), '旧楼层的描摹准备不能把新楼层跳转到画布')
  assert.equal((await readDraft(race.page)).plan, null, '旧预览不能进入第二楼层草稿')
  assert.equal(JSON.stringify(canvases.get(floorB)), originalB)
  assert.deepEqual(writes.filter(write => write.projectId === floorB), [], '迟到的描摹不能向第二楼层发出写请求')
  await race.page.getByTestId('mode-tab-upload').click()
  await race.page.getByRole('button', { name: '移除 B.png', exact: true }).click()
  await selectTrace(race.page)
  const multipleFiles = await race.page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['first'], 'first.png', { type: 'image/png' }))
    transfer.items.add(new File(['second'], 'second.png', { type: 'image/png' }))
    return transfer
  })
  await race.page.getByRole('button', { name: /点击或拖拽上传底图/ }).dispatchEvent('drop', { dataTransfer: multipleFiles })
  await multipleFiles.dispose()
  await race.page.getByRole('alert').filter({ hasText: '一次只能上传一张图纸' }).waitFor()
  assert.equal((await readDraft(race.page)).files.length, 0, '描摹模式拒绝多文件且不写入新图纸')
  await race.context.close()

  const { page } = await fixturePage()
  await page.goto(workbench(floorA), { waitUntil: 'networkidle' })
  await selectTrace(page)
  await traceStart(page).click()
  await page.getByTestId('trace-guide-bar').waitFor()
  const preserved = await readDraft(page)
  assert.deepEqual(preserved.plan.previewBounds, previewBounds, '复用已识别底图时沿用世界坐标边界')
  assert.deepEqual(preserved.zones.map(zone => zone.polygon), [polygon], '保留现有空间不会修改毫米轮廓')
  assert.equal(preserved.cart.length, 1, '保留现有空间不清空已选品')
  assert.equal(preserved.schemeToken, 'TRACE-TOKEN-8', '保留空间切换底稿后应采用新的画布令牌')

  await page.getByTestId('back-to-upload').click()
  await selectTrace(page)
  await page.getByLabel('清空现有空间，纯底图重新描摹').check()
  page.once('dialog', dialog => dialog.dismiss())
  await traceStart(page).click()
  assert.deepEqual((await readDraft(page)).zones.map(zone => zone.id), [detectedRoom.id], '取消重新描摹保留原空间')
  page.once('dialog', dialog => dialog.accept())
  await traceStart(page).click()
  await page.getByTestId('trace-guide-bar').waitFor()
  assert.deepEqual((await readDraft(page)).zones, [])
  assert.deepEqual(carts.get(floorA), [], '确认重新描摹后画布与旧选品在同一保存请求中清空')
  await page.getByTestId('trace-guide-bar').getByRole('button', { name: /两点校准比例|已校准比例/ }).click()

  const image = await preview(page).boundingBox()
  assert.ok(image && image.width > 0 && image.height > 0)
  await page.mouse.click(image.x + image.width * 0.3, image.y + image.height * 0.3)
  await page.mouse.click(image.x + image.width * 0.6, image.y + image.height * 0.3)
  await page.getByLabel('校准参考长度（毫米）').fill('6000')
  await page.getByRole('button', { name: '应用校准', exact: true }).click()
  await page.getByTestId('sketch-bar').waitFor()

  const saved = page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname === `/api/v1/office/projects/${floorA}/canvas`
    && response.request().postDataJSON().objects.some(object => object.kind === 'zone' && object.evidenceKind === 'MANUAL'))
  const area = await preview(page).boundingBox()
  await page.mouse.move(area.x + area.width * 0.35, area.y + area.height * 0.4)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.55, area.y + area.height * 0.65, { steps: 5 })
  await page.mouse.up()
  await rooms(page).getByRole('button', { name: '选择空间 手动空间 1', exact: true }).waitFor()
  assert.ok((await saved).ok(), '手绘空间和描摹元数据已写入服务端画布')
  const traced = await readDraft(page)
  const savedTrace = canvases.get(floorA).files[0].trace
  assert.equal(traced.files[0].analysisId, analysisId, '同一上传仍保留历史识别引用')
  assert.equal(savedTrace.version, 1)
  assert.equal(savedTrace.id, traced.plan.analysisId)
  assert.equal(savedTrace.mmPerSourceUnit, traced.plan.unitResolution.mmPerUnit)
  assert.ok(savedTrace.mmPerSourceUnit > 0)
  assert.ok(traced.zones[0].sourcePolygon.every(([x, y], index) => {
    const [worldX, worldY] = traced.zones[0].polygon[index]
    return Math.abs(x * savedTrace.mmPerSourceUnit - worldX) < 0.05 && Math.abs(y * savedTrace.mmPerSourceUnit - worldY) < 0.05
  }), '校准后描出的原始像素轮廓应与毫米轮廓对齐')

  await page.getByTestId('back-to-upload').click()
  await page.getByTestId('enter-space-design').click()
  await rooms(page).getByRole('button', { name: '选择空间 手动空间 1', exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.has('analysisId'), false, '普通进入空间不得重新应用旧识别')
  assert.deepEqual((await readDraft(page)).zones.map(zone => zone.id), traced.zones.map(zone => zone.id))

  // 新浏览器没有同楼层 localStorage 和 IndexedDB，只按已保存 API 数据恢复。
  const reopened = await fixturePage()
  await reopened.page.goto(canvas(floorA), { waitUntil: 'networkidle' })
  await rooms(reopened.page).getByRole('button', { name: '选择空间 手动空间 1', exact: true }).waitFor()
  await preview(reopened.page).waitFor()
  const restored = await readDraft(reopened.page)
  assert.equal(restored.plan.analysisId, traced.plan.analysisId)
  assert.equal(restored.plan.sourceDrawingId, drawingId)
  assert.deepEqual(restored.plan.previewBounds, traced.plan.previewBounds)
  assert.equal(restored.plan.unitResolution.mmPerUnit, traced.plan.unitResolution.mmPerUnit)
  assert.deepEqual(restored.zones.map(zone => zone.polygon), traced.zones.map(zone => zone.polygon))
  assert.deepEqual(restored.cart, [], '新会话不会重新加载已清除的旧选品')

  await reopened.page.getByTestId('back-to-upload').click()
  const applyRecognition = reopened.page.getByRole('button', { name: '应用识别结果', exact: true })
  reopened.page.once('dialog', dialog => dialog.dismiss())
  await applyRecognition.click()
  assert.equal((await readDraft(reopened.page)).files[0].trace?.id, savedTrace.id, '取消应用识别保留已保存的描摹稿')
  reopened.page.once('dialog', dialog => dialog.accept())
  await applyRecognition.click()
  await rooms(reopened.page).getByRole('button', { name: '选择空间 已识别会议室', exact: true }).waitFor()
  assert.deepEqual((await readDraft(reopened.page)).zones.map(zone => zone.id), [detectedRoom.id], '显式确认后才应用识别空间')
  assert.equal(canvases.get(floorA).files[0].trace, undefined, '应用识别结果后同步移除服务端描摹元数据')

  assert.equal(recognitionStarts, 0, '描摹和恢复无需触发新识别')
  assert.deepEqual(errors, [])
  console.log('垫图描摹 UI 通过：多文件拖放拒绝、切换楼层隔离、保留原坐标、纯底图校准画区、回工作台再进入、新浏览器恢复和显式应用识别。全部 API 模拟。')
} finally {
  releaseImage?.()
  try { await browser?.close() } finally {
    if (app.exitCode === null) {
      const exited = once(app, 'exit')
      app.kill('SIGTERM')
      await exited
    }
  }
}
