import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// CAD 后台识别：点击识别后即使 analyze 响应未返回就切楼层或去产品库，任务仍记录在原楼层，回来后恢复并自动应用。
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
let browser
const floor1 = 'OFFICE-PROJECT-001'
const floor2 = 'OFFICE-PROJECT-002'
try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready)
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext()
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))

  const project = {
    projectId: floor1, name: 'CAD后台识别测试项目',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    collaborators: [],
    floors: [
      { projectId: floor1, floorId: floor1, name: '1F', sortOrder: 1 },
      { projectId: floor1, floorId: floor2, name: '2F', sortOrder: 2 },
    ],
  }
  const previewUrl = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"></svg>').toString('base64')
  let analysisSequence = 0
  const analysisBodies = []
  const analysisFloors = new Map()
  const analysisNames = new Map()
  const completedAnalyses = new Set()
  const canvases = new Map()
  const carts = new Map()
  let canvasSequence = 0
  const analyzeGates = []
  const delayedAnalyzeIds = []

  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    const request = route.request()
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (/^\/api\/v1\/office\/projects\/[^/]+\/reference-image$/.test(path)) {
      if (request.method() === 'GET') return route.fulfill({ status: 404, body: '' })
      return respond(null)
    }
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === `/api/v1/office/projects/${floor1}/space-structure`) return respond({ projectId: floor1, revision: 0, floors: [] })
    if (path === '/api/v1/floor-plan/analyze') {
      const analysisId = `CAD-ASYNC-${++analysisSequence}`
      const body = request.postDataBuffer().toString()
      analysisBodies.push(body)
      analysisFloors.set(analysisId, body.match(/name="projectId"\r\n\r\n([^\r]+)/)?.[1])
      analysisNames.set(analysisId, body.match(/name="sourceName"\r\n\r\n([^\r]+)/)?.[1])
      const gateEntry = analyzeGates.shift()
      if (gateEntry) {
        delayedAnalyzeIds.push(analysisId)
        await gateEntry.gate
      }
      return respond({ analysisId, taskId: `TASK-${analysisId}` }).catch(() => {})
    }
    const recognitionMatch = path.match(/^\/api\/v1\/floor-plan\/(CAD-ASYNC-\d+)$/)
    if (recognitionMatch && request.method() === 'GET') {
      const analysisId = recognitionMatch[1]
      const done = completedAnalyses.has(analysisId)
      return respond({
        analysisId, projectId: analysisFloors.get(analysisId), sourceName: analysisNames.get(analysisId),
        status: done ? 'awaiting_confirm' : 'analyzing', inputMode: 'cad', geometrySource: 'cad_geometry', previewUrl,
        unitResolution: { canonicalUnit: 'mm', confirmed: true },
        drawingBounds: { minX: 0, minY: 0, maxX: 8000, maxY: 3000 },
        rooms: done ? [
          { roomId: 'ROOM-1', label: '新办公区', roomType: 'OPEN_OFFICE', polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], geometrySource: 'cad_geometry' },
          { roomId: 'ROOM-2', label: '会议室 B', roomType: 'MEETING_ROOM', polygon: [[5000, 0], [8000, 0], [8000, 3000], [5000, 3000]], geometrySource: 'cad_geometry' },
        ] : [],
        processing: { stage: done ? 'DONE' : 'RECOGNIZING' },
      })
    }
    const canvasMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/canvas(\/cart-transaction)?$/)
    if (canvasMatch) {
      const floorId = canvasMatch[1]
      if (request.method() === 'GET') return respond(canvases.get(floorId) ?? null)
      if (canvasMatch[2]) {
        const body = request.postDataJSON()
        const canvas = { ...body.canvas, projectId: floorId, canvasVersion: String(++canvasSequence), schemeToken: `revision-${body.canvas.revision}` }
        canvases.set(floorId, canvas)
        carts.set(floorId, body.cart)
        return respond({ canvas, cart: body.cart })
      }
      const payload = request.postDataJSON()
      const canvas = { ...payload, projectId: floorId, canvasVersion: String(++canvasSequence) }
      canvases.set(floorId, canvas)
      return respond(canvas)
    }
    const cartMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/cart$/)
    if (cartMatch && request.method() === 'GET') return respond(carts.get(cartMatch[1]) ?? [])
    if (path === '/api/v1/products/browse') return respond({ items: [], total: 0, page: 1, size: 20 })
    if (path === '/api/v1/products/browse/facets') return respond({ categories: [], colors: [], brands: [] })
    return respond([])
  })

  function readStoredTasks(targetFloorId) {
    return page.evaluate(id => Object.keys(sessionStorage)
      .filter(key => key.startsWith('rsdp-office-recognition-task-v1:') && key.endsWith(':' + id))
      .map(key => JSON.parse(sessionStorage.getItem(key))), targetFloorId)
  }
  async function storeState() {
    return page.evaluate(() => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      return { workspaceId: store.workspaceId, zones: store.zones.map(zone => zone.name), files: store.files.map(file => file.name) }
    })
  }

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=' + floor1, { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  const floorNavigation = page.getByRole('navigation', { name: '项目总览楼层' })

  // 场景一：1F CAD 点击识别后，analyze 响应未返回就切到 2F；回来后恢复并自动应用空间。
  let releaseFirst
  analyzeGates.push({ gate: new Promise(resolve => { releaseFirst = resolve }) })
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: '1F-plan.dwg', mimeType: 'application/octet-stream', buffer: Buffer.from('dwg-bytes-1') })
  await page.getByTestId('floor-drawing-upload-entry').getByText('1F-plan.dwg', { exact: true }).waitFor()
  await page.waitForFunction(() => !document.querySelector('[data-testid="overview-recognize-drawing"]')?.disabled)
  const firstAnalyzeRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/analyze')
  await page.getByTestId('overview-recognize-drawing').click()
  await firstAnalyzeRequest

  await floorNavigation.getByRole('link', { name: '2F', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === floor2)
  await page.waitForFunction(expected => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.workspaceId === expected
  }, floor2)
  const firstAnalyzeDone = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  releaseFirst()
  await firstAnalyzeDone
  await page.waitForTimeout(200)
  const firstStored = await readStoredTasks(floor1)
  assert.equal(firstStored.length, 1, '切到 2F 后，迟到的 1F 识别任务编号仍必须写入 1F 的恢复记录')
  assert.equal(firstStored[0].analysisId, delayedAnalyzeIds[0])
  assert.match(analysisBodies[0], /name="background"\r\n\r\ntrue/, 'CAD 识别请求必须带 background=true')
  assert.equal((await storeState()).zones.length, 0, '1F 任务不得写入 2F 画布')

  completedAnalyses.add(delayedAnalyzeIds[0])
  await floorNavigation.getByRole('link', { name: '1F', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === floor1)
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.map(zone => zone.name).sort().join(',') === '会议室 B,新办公区'
  }, null, { timeout: 15000 })
  await page.waitForFunction(id => !Object.keys(sessionStorage)
    .some(key => key.startsWith('rsdp-office-recognition-task-v1:') && key.endsWith(':' + id)), floor1, { timeout: 5000 })
  assert.equal((await storeState()).files[0], '1F-plan.dwg')

  // 场景二：在 2F 上传并识别另一张 CAD，响应未返回就点顶栏去产品库，识别完后回 2F 自动应用。
  await floorNavigation.getByRole('link', { name: '2F', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === floor2)
  let releaseSecond
  analyzeGates.push({ gate: new Promise(resolve => { releaseSecond = resolve }) })
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: '2F-plan.dxf', mimeType: 'application/dxf', buffer: Buffer.from('dxf-bytes-2') })
  await page.getByTestId('floor-drawing-upload-entry').getByText('2F-plan.dxf', { exact: true }).waitFor()
  await page.waitForFunction(() => !document.querySelector('[data-testid="overview-recognize-drawing"]')?.disabled)
  const secondAnalyzeRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/analyze')
  await page.getByTestId('overview-recognize-drawing').click()
  await secondAnalyzeRequest

  await page.locator('[data-nav-id="products"]').click()
  await page.waitForURL(url => url.pathname === '/products')
  const secondAnalyzeDone = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  releaseSecond()
  await secondAnalyzeDone
  await page.waitForTimeout(300)
  const secondStored = await readStoredTasks(floor2)
  assert.equal(secondStored.length, 1, '离开项目去产品库后，2F 的迟到识别任务编号仍必须写入 2F 的恢复记录')
  assert.equal(secondStored[0].analysisId, delayedAnalyzeIds[1])
  assert.match(analysisBodies[1], /name="background"\r\n\r\ntrue/)

  completedAnalyses.add(delayedAnalyzeIds[1])
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=' + floor2, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.map(zone => zone.name).sort().join(',') === '会议室 B,新办公区'
  }, null, { timeout: 15000 })
  const floor1Canvas = canvases.get(floor1)
  assert.ok(floor1Canvas.objects.filter(object => object.kind === 'zone').every(object => object.sourceAnalysisId === delayedAnalyzeIds[0]),
    '2F 应用结果时不能改动 1F 已应用的空间来源')

  // 同一楼层的后发 CAD 请求先返回，旧回执不得改写刷新恢复记录。
  const beginOverwrite = async () => {
    const button = page.getByTestId('overview-recognize-drawing')
    await page.waitForFunction(() => document.querySelector('[data-testid="overview-recognize-drawing"]')?.disabled === false)
    await button.click()
    const started = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/analyze')
    await page.getByTestId('overwrite-zones-confirm').click()
    await started
  }
  let releaseOld, releaseNew
  analyzeGates.push({ gate: new Promise(resolve => { releaseOld = resolve }) })
  analyzeGates.push({ gate: new Promise(resolve => { releaseNew = resolve }) })
  await beginOverwrite()
  await floorNavigation.getByRole('link', { name: '1F', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === floor1)
  await floorNavigation.getByRole('link', { name: '2F', exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('floorId') === floor2)
  await beginOverwrite()

  const newResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  releaseNew()
  const { data: { analysisId: newTaskId } } = await (await newResponse).json()
  await page.waitForFunction(({ floorId, taskId }) => Object.keys(sessionStorage)
    .filter(key => key.startsWith('rsdp-office-recognition-task-v1:') && key.endsWith(':' + floorId))
    .some(key => JSON.parse(sessionStorage.getItem(key))?.analysisId === taskId), { floorId: floor2, taskId: newTaskId })
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  releaseOld()
  await oldResponse
  await page.waitForLoadState('networkidle')
  assert.equal((await readStoredTasks(floor2))[0]?.analysisId, newTaskId, '旧回执不能覆盖恢复记录')
  const resumed = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/' + newTaskId)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await resumed
  assert.equal((await readStoredTasks(floor2))[0]?.analysisId, newTaskId, '刷新只恢复最新提交的 CAD 任务')

  assert.deepEqual(errors, [])
  console.log('CAD 后台识别 UI 通过：analyze 未返回即切 2F / 去产品库均保留原楼层任务与 background=true；返回原楼层恢复并自动应用；楼层间画布互不串扰；同楼层乱序回执刷新后只恢复最新任务。API 全部模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    const exited = once(app, 'exit')
    app.kill('SIGTERM')
    await exited
  }
}
