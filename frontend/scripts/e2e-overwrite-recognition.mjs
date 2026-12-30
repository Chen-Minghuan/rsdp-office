import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 识别覆盖已有空间的边界：锁定拒绝、保存失败保留任务、刷新重试、撤销快照、
// 识别完成后取消恢复原绑定、旧分析标识下画布页仍只显示识别状态。API 全部模拟。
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
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitUntil(check, message, timeout = 15000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await check()) return
    await sleep(100)
  }
  throw new Error(message)
}
try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await sleep(200)
  }
  assert.ok(ready, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext()
  let reconcileGate
  await context.route('**/api/auth/me', async route => {
    if (reconcileGate) await reconcileGate
    return route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } })
  })
  const user = { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '覆盖识别测试项目',
    leader: user, collaborators: [],
    floors: [
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '1F', sortOrder: 1 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-B', name: '2F', sortOrder: 2 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-C', name: '3F', sortOrder: 3 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-D', name: '4F', sortOrder: 4 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-E', name: '5F', sortOrder: 5 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-F', name: '6F', sortOrder: 6 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-G', name: '7F', sortOrder: 7 },
    ],
  }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64')
  const previewFor = analysisId => 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><desc>' + analysisId + '</desc></svg>').toString('base64')
  const canvasRecords = new Map()
  const cartLines = new Map()
  const structureRows = new Map()
  let structureRevision = 0
  let beforeStructureSubmit
  const toStructureRows = objects => objects.filter(item => item.kind === 'zone').map((zone, sortOrder) => ({
    spaceId: 'STRUCT-' + zone.id, zoneId: null, name: zone.name, sortOrder, canvasZoneId: zone.id,
    functionalZone: zone.displayCategory || 'FUNC:OTHER',
  }))
  const analyses = new Map()
  const analyzeRequests = []
  const recognitionGets = []
  const ordinaryCanvasWrites = []
  let canvasSequence = 0
  let analyzeGate
  let analysisSequence = 0
  let failCartTransaction = false
  let cartTransactions = 0
  const cartTransactionExpected = []
  const cartTransactionReplaceFlags = []
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const respond = data => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === `/api/v1/office/projects/${project.projectId}/space-structure`) {
      return respond({ projectId: project.projectId, revision: structureRevision,
        floors: project.floors.map(floor => ({ floorId: floor.floorId, floorName: floor.name, zones: [],
          ungroupedSpaces: structureRows.get(floor.floorId) ?? toStructureRows(canvasRecords.get(floor.floorId)?.objects ?? []) })) })
    }
    if (path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    const floorMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/canvas(?:\/cart-transaction)?$/)
    if (floorMatch) {
      const floorId = floorMatch[1]
      if (path.endsWith('/cart-transaction') && request.method() === 'PUT') {
        cartTransactions++
        const body = request.postDataJSON()
        cartTransactionReplaceFlags.push(body.canvas.replaceStructureSpaces === true)
        if (failCartTransaction) {
          return route.fulfill({ json: { code: 500, message: '模拟清空覆盖保存失败', data: null } })
        }
        const currentRevision = canvasRecords.get(floorId)?.revision ?? 1
        cartTransactionExpected.push(body.canvas.expectedCanvasRevision)
        if (body.canvas.expectedCanvasRevision !== currentRevision
          || body.canvas.expectedCanvasVersion && body.canvas.expectedCanvasVersion !== canvasRecords.get(floorId)?.canvasVersion) {
          return route.fulfill({ status: 409, json: { code: 409, message: '画布已变化，请刷新后重试', data: null } })
        }
        const canvas = {
          projectId: floorId, revision: body.canvas.revision, canvasVersion: String(++canvasSequence), schemeToken: `revision-${body.canvas.revision}`,
          files: body.canvas.files, mode: body.canvas.mode, designZoneId: body.canvas.designZoneId,
          blank: body.canvas.blank, objects: body.canvas.objects,
        }
        let structureChange
        if (body.canvas.replaceStructureSpaces || body.canvas.restoreStructure) {
          if (beforeStructureSubmit) {
            beforeStructureSubmit()
            beforeStructureSubmit = undefined
          }
          if (body.canvas.replaceStructureSpaces && body.canvas.expectedStructureRevision !== structureRevision) {
            return route.fulfill({ json: { code: 409, message: '空间结构已更新，请重新确认覆盖' } })
          }
          const previousSpaces = structureRows.get(floorId) ?? toStructureRows(canvasRecords.get(floorId)?.objects ?? [])
          const currentSpaces = body.canvas.restoreStructure?.spaces ?? toStructureRows(canvas.objects)
          if (body.canvas.restoreStructure) assert.deepEqual(body.canvas.restoreStructure.expectedSpaces, previousSpaces)
          structureRows.set(floorId, currentSpaces)
          structureRevision++
          structureChange = { previousSpaces, currentSpaces }
        }
        canvasRecords.set(floorId, canvas)
        cartLines.set(floorId, body.cart)
        return respond({ canvas, cart: body.cart, structureChange })
      }
      if (path.endsWith('/canvas') && request.method() === 'GET') return respond(canvasRecords.get(floorId) || null)
      if (path.endsWith('/canvas') && request.method() === 'PUT') {
        const payload = request.postDataJSON()
        const record = {
          ...payload, projectId: floorId, revision: payload.revision, canvasVersion: String(++canvasSequence),
          schemeToken: payload.schemeToken ?? canvasRecords.get(floorId)?.schemeToken ?? null,
        }
        ordinaryCanvasWrites.push({ floorId, payload })
        canvasRecords.set(floorId, record)
        return respond(record)
      }
    }
    const cartMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/cart$/)
    if (cartMatch && request.method() === 'GET') return respond(cartLines.get(cartMatch[1]) || [])
    if (path === '/api/v1/floor-plan/models') {
      return respond({ defaultModel: 'qwen4-max', models: ['qwen4-max', 'gemini-4-neon', 'gpt-6.2-sol'] })
    }
    if (path === '/api/v1/floor-plan/analyze') {
      const analysisId = `OVERWRITE-${++analysisSequence}`
      const body = request.postDataBuffer().toString()
      const sourceName = body.match(/name="sourceName"\r\n\r\n([^\r]+)/)?.[1] || ''
      const floorId = body.match(/name="projectId"\r\n\r\n([^\r]+)/)?.[1] || body.match(/name="floorId"\r\n\r\n([^\r]+)/)?.[1]
      analyses.set(analysisId, { complete: false, floorId, sourceName })
      analyzeRequests.push({ analysisId, sourceName, floorId })
      if (analyzeGate) await analyzeGate
      return respond({ analysisId })
    }
    if (path === '/api/v1/floor-plan/OLD-E') {
      return respond({
        analysisId: 'OLD-E', projectId: 'OFLR-E', sourceName: 'old-e.png', status: 'awaiting_confirm',
        inputMode: 'image', previewUrl: previewFor('OLD-E'), unitResolution: { canonicalUnit: 'mm', confirmed: true },
        rooms: [{ roomId: 'OLD-E-ROOM', label: '旧E会议室', roomType: 'MEETING_ROOM', polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], geometrySource: 'ai_vision' }],
      })
    }
    const recognitionMatch = path.match(/^\/api\/v1\/floor-plan\/(OVERWRITE-\d+)$/)
    if (recognitionMatch) {
      const analysisId = recognitionMatch[1]
      if (request.method() === 'GET') recognitionGets.push(analysisId)
      const entry = analyses.get(analysisId)
      if (!entry) return route.fulfill({ status: 404, json: { code: 404, message: '任务不存在', data: null } })
      return respond({
        analysisId, projectId: entry.floorId, sourceName: entry.sourceName,
        status: entry.failed ? 'failed' : entry.complete ? 'awaiting_confirm' : 'analyzing', inputMode: 'image', previewUrl: previewFor(analysisId),
        errorMessage: entry.failed ? '模拟识别失败，请稍后重试' : null,
        unitResolution: { canonicalUnit: 'mm', confirmed: true },
        rooms: entry.complete && !entry.failed ? [
          { roomId: 'ROOM-1', label: '新开放区', roomType: 'OPEN_OFFICE', polygon: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]], geometrySource: 'ai_vision' },
          { roomId: 'ROOM-2', label: '新会议室', roomType: 'MEETING_ROOM', polygon: [[6000, 0], [10000, 0], [10000, 4000], [6000, 4000]], geometrySource: 'ai_vision' },
        ] : [],
        processing: { stage: entry.failed ? 'FAILED' : entry.complete ? 'DONE' : 'RECOGNIZING',
          startedAt: new Date().toISOString(), elapsedMs: 1000, cacheHit: !entry.complete && !entry.failed },
      })
    }
    return respond(path.includes('/canvas') || path === '/api/v1/office/projects/OFFICE-PROJECT-001' ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const storeState = () => page.evaluate(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const store = pinia._s.get('office')
    return {
      workspaceId: store.workspaceId,
      files: store.files.map(file => ({ name: file.name, drawingId: file.drawingId, analysisId: file.analysisId, appliedAnalysisId: file.appliedAnalysisId, analysisPageNumber: file.analysisPageNumber })),
      zones: store.zones.map(zone => ({ id: zone.id, name: zone.name, locked: !!zone.locked, sourceAnalysisId: zone.sourceAnalysisId })),
      furniture: store.objects.filter(object => object.kind === 'furniture').map(object => object.id),
      notes: store.objects.filter(object => object.kind === 'note').map(object => object.id),
      cart: store.cart.map(item => item.id),
      floorPlanAnalysisId: store.floorPlan?.analysisId,
      undoCount: store.undoStack.length,
      task: (() => {
        const key = Object.keys(sessionStorage).find(key => key.startsWith('rsdp-office-recognition-task-v1:') && key.endsWith(':' + store.workspaceId))
        return key ? JSON.parse(sessionStorage.getItem(key)) : null
      })(),
    }
  })
  const indexedFloorFileNames = () => page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('rsdp-office-files')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('floorFiles')) { db.close(); resolve([]); return }
      const all = db.transaction('floorFiles', 'readonly').objectStore('floorFiles').getAll()
      all.onsuccess = () => { db.close(); resolve(all.result.map(record => record.name)) }
      all.onerror = () => { db.close(); reject(all.error) }
    }
  }))

  // 阶段 A：已有空间、家具、泡泡图、设施、购物车与楼层级备注。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'old.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'old.png')
  await page.waitForFunction(() => !document.querySelector('input[aria-label="上传一张办公图纸"]').disabled)
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.importFloorPlanToZones({
      sourceDrawingId: store.files[0].drawingId,
      analysisId: 'OLD-ANALYSIS', projectId: 'OFFICE-PROJECT-001', sourceName: 'old.png', status: 'awaiting_confirm',
      inputMode: 'image', unitResolution: { canonicalUnit: 'mm', confirmed: true },
      rooms: [{
        roomId: 'OLD-ROOM', label: '旧会议室', roomType: 'MEETING_ROOM',
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], geometrySource: 'ai_vision',
      }],
    })
    const zone = store.zones[0]
    zone.locked = true
    zone.layoutRegions = [{ regionId: 'REGION-1', spaceId: zone.id, name: '旧泡泡', shape: 'rect' }]
    zone.facilities = [{ facilityId: 'FACILITY-1', spaceId: zone.id, kind: 'OUTLET' }]
    store.objects.push({ id: 'OLD-FURNITURE', kind: 'furniture', zoneId: zone.id, x: 0, y: 0, w: 1200, h: 600, rotation: 0, productId: 'PRODUCT-1', label: '旧家具' })
    store.objects.push({ id: 'FLOOR-NOTE', kind: 'note', x: 100, y: 100, text: '楼层级备注' })
    store.cart.push({ id: 'CART-OLD', productId: 'PRODUCT-1', zoneId: zone.id, zoneName: zone.name, qty: 1 })
  })
  cartLines.set('OFFICE-PROJECT-001', [{ lineId: 'CART-OLD', productId: 'PRODUCT-1', zoneId: 'OLD-ROOM', zoneName: '旧会议室', qty: 1 }])
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'new.png')
  await page.waitForTimeout(1000)

  // 1. 存在已锁定空间时，识别前直接提示解锁，不弹窗、不创建识别任务、不改动画布。
  await page.getByTestId('overview-recognize-drawing').click()
  await page.getByRole('alert').filter({ hasText: '存在已锁定空间，请先解锁后再清空并识别' }).waitFor()
  assert.equal(analyzeRequests.length, 0, '锁定空间时不得创建识别任务')
  assert.equal(await page.getByTestId('overwrite-zones-dialog').count(), 0, '锁定空间时不显示覆盖确认弹窗')
  const lockedState = await storeState()
  assert.equal(lockedState.zones[0].locked, true)
  assert.deepEqual(lockedState.zones.map(zone => zone.name), ['旧会议室'])
  assert.equal(lockedState.files[0].analysisId, undefined, '拒绝识别时不登记分析标识')

  // 解锁后识别：识别完成但保存事务失败时不改动旧设计，并保留覆盖任务供刷新后继续应用。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.$patch({ objects: store.objects.map(object => object.kind === 'zone' ? { ...object, locked: false } : object), canvasRevision: store.canvasRevision + 1 })
    store.schedulePersist()
  })
  await page.getByTestId('overview-recognize-drawing').click()
  const overwriteDialog = page.getByTestId('overwrite-zones-dialog')
  await overwriteDialog.waitFor()
  failCartTransaction = true
  const firstAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await firstAnalyze
  const firstAnalysisId = analyzeRequests[0].analysisId
  analyses.get(firstAnalysisId).complete = true
  await page.getByTestId('project-bench-overview').getByRole('alert').filter({ hasText: '模拟清空覆盖保存失败' }).waitFor()
  const failedState = await storeState()
  assert.deepEqual(failedState.zones.map(zone => zone.name), ['旧会议室'], '保存失败保留旧空间')
  assert.deepEqual(failedState.furniture, ['OLD-FURNITURE'], '保存失败保留旧家具')
  assert.deepEqual(failedState.cart, ['CART-OLD'], '保存失败保留旧购物车')
  assert.deepEqual(failedState.notes, ['FLOOR-NOTE'])
  assert.equal(failedState.files[0].analysisId, undefined, '任务编号单独保存，失败时不改写当前图纸')
  assert.equal(failedState.task?.analysisId, firstAnalysisId, '保存失败后保留识别任务')
  assert.equal(failedState.task?.overwriteZones, true, '任务保留覆盖意图')
  assert.equal(cartTransactions, 1)

  // 刷新后恢复覆盖任务并自动重试同一识别结果。
  failCartTransaction = false
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.length === 2 && state.zones.every(zone => zone.sourceAnalysisId === firstAnalysisId)
  }, '刷新后未自动应用覆盖识别结果')
  const appliedState = await storeState()
  assert.deepEqual(appliedState.zones.map(zone => zone.name).sort(), ['新会议室', '新开放区'])
  assert.deepEqual(appliedState.furniture, [], '清空后旧家具已删除')
  assert.deepEqual(appliedState.cart, [], '清空后购物车已清空')
  assert.deepEqual(appliedState.notes, ['FLOOR-NOTE'], '楼层级未归属对象保留')
  assert.equal(appliedState.task, null, '应用成功后清除识别任务')
  assert.equal(analyzeRequests.length, 1, '刷新后复用同一识别结果，不重新分析')
  const clearedZones = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.stringify(store.zones.map(zone => ({ layoutRegions: zone.layoutRegions || [], facilities: zone.facilities || [] })))
  })
  assert.ok(!clearedZones.includes('旧泡泡') && !clearedZones.includes('OUTLET'), '清空后泡泡图与设施已删除')
  assert.ok(appliedState.undoCount >= 1, '清空覆盖保留撤销快照')
  assert.deepEqual(cartTransactionReplaceFlags.slice(0, 2), [true, true], '识别覆盖事务必须携带结构替换标记')
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  await waitUntil(async () => (await storeState()).zones.some(zone => zone.name === '旧会议室'), '撤销未恢复覆盖前空间')
  assert.equal(cartTransactionReplaceFlags.at(-1), false, '撤销等普通画布保存不得携带结构替换标记')
  const undoneState = await storeState()
  assert.deepEqual(undoneState.furniture, ['OLD-FURNITURE'], '撤销恢复覆盖前家具')
  assert.deepEqual(undoneState.cart, ['CART-OLD'], '撤销恢复覆盖前购物车')
  assert.equal(undoneState.floorPlanAnalysisId, 'OLD-ANALYSIS', '撤销恢复旧识别记录')
  assert.equal(undoneState.files[0]?.analysisId, 'OLD-ANALYSIS', '撤销恢复旧图纸识别绑定')
  assert.equal(undoneState.files[0]?.appliedAnalysisId, 'OLD-ANALYSIS', '撤销恢复旧图纸已应用绑定')
  assert.equal(canvasRecords.get('OFFICE-PROJECT-001')?.files?.[0]?.analysisId, 'OLD-ANALYSIS', '撤销同步远端旧识别绑定')
  assert.equal(canvasRecords.get('OFFICE-PROJECT-001')?.files?.[0]?.appliedAnalysisId, 'OLD-ANALYSIS', '撤销同步远端旧已应用绑定')
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').redo())
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.length === 2 && state.zones.every(zone => zone.sourceAnalysisId === firstAnalysisId)
  }, '重做未恢复覆盖后的空间')
  const redoneState = await storeState()
  assert.equal(redoneState.files[0]?.analysisId, firstAnalysisId, '重做恢复新识别绑定')
  assert.equal(redoneState.files[0]?.appliedAnalysisId, firstAnalysisId, '重做恢复新已应用绑定')
  assert.equal(redoneState.floorPlanAnalysisId, firstAnalysisId, '重做恢复新识别记录')
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.some(zone => zone.name === '旧会议室') && state.files[0]?.analysisId === 'OLD-ANALYSIS'
  }, '再次撤销未恢复旧设计')
  const recognitionGetsBeforeReenter = recognitionGets.length
  await page.goto(baseUrl + '/canvas?floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.locator('.space-review').waitFor()
  await page.waitForTimeout(500)
  const reenteredState = await storeState()
  assert.deepEqual(reenteredState.zones.map(zone => zone.name), ['旧会议室'], '撤销后重新进入画布不得再次导入新识别结果')
  assert.deepEqual(reenteredState.furniture, ['OLD-FURNITURE'], '重新进入画布保留旧家具')
  assert.deepEqual(reenteredState.cart, ['CART-OLD'], '重新进入画布保留旧选品')
  assert.equal(reenteredState.floorPlanAnalysisId, 'OLD-ANALYSIS')
  assert.equal(reenteredState.files[0]?.analysisId, 'OLD-ANALYSIS')
  assert.equal(recognitionGets.length, recognitionGetsBeforeReenter, '撤销后重新进入画布不得重新请求新识别结果')

  // 阶段 B：识别完成后才确认的覆盖，刷新保留弹窗与旧识别绑定，取消恢复原绑定。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-B', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitUntil(async () => (await storeState()).workspaceId === 'OFLR-B', '未切换到楼层 B')
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'b.png')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.$patch({ files: [{ ...store.files[0], analysisId: 'OLD-B', appliedAnalysisId: 'OLD-B', analysisPageNumber: 3 }] })
    store.schedulePersist()
  })
  await page.waitForTimeout(1000)
  // 会话核对未完成时不得发起识别；核对完成后沿用当前图纸。
  let releaseSessionCheck
  reconcileGate = new Promise(resolve => { releaseSessionCheck = resolve })
  const sessionCheck = page.waitForRequest(request => new URL(request.url()).pathname === '/api/auth/me')
  await page.evaluate(() => {
    const channel = new BroadcastChannel('rsdp-auth-session')
    channel.postMessage({ type: 'session-changed' })
    channel.close()
  })
  await sessionCheck
  await page.waitForFunction(() => document.querySelector('[data-testid="overview-recognize-drawing"]')?.disabled === true)
  assert.equal(analyzeRequests.length, 1, '会话核对期间不得新建识别任务')
  releaseSessionCheck()
  reconcileGate = undefined
  await page.waitForFunction(() => document.querySelector('[data-testid="overview-recognize-drawing"]')?.disabled === false)
  const beforeAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await page.getByTestId('overview-recognize-drawing').click()
  await beforeAnalyze
  const secondAnalysisId = analyzeRequests.at(-1).analysisId
  assert.equal(analyzeRequests.length, 2, '无空间时直接开始识别，不弹覆盖确认')

  await page.getByTestId('recognition-progress').waitFor()
  assert.equal(await page.getByTestId('stop-recognition-tracking').count(), 0, '总览不再提供停止查看进度入口')
  assert.equal(analyzeRequests.length, 2, '识别中不重复创建任务')

  // 识别进行中新增空间，使完成时进入“完成后确认”阶段。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.push({
      id: 'LATE-ZONE', kind: 'zone', x: 0, y: 0, w: 4000, h: 3000, name: '临时空间', zoneType: 'MEETING_ROOM',
      seats: 0, note: '', tone: 'blue', reviewUnit: 'mm',
      reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry',
      polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
    })
    store.canvasRevision += 1
    store.schedulePersist()
  })
  await page.waitForTimeout(1000)
  analyses.get(secondAnalysisId).complete = true
  await overwriteDialog.waitFor()
  await overwriteDialog.getByText('当前画布上已有空间，是否替换本楼层的画布空间和待画空间？').waitFor()
  const afterDialogState = await storeState()
  assert.equal(afterDialogState.task?.analysisId, secondAnalysisId)
  assert.equal(afterDialogState.files[0]?.analysisId, 'OLD-B', '识别中保留原图纸绑定')
  assert.equal(afterDialogState.files[0]?.analysisPageNumber, 3)
  assert.deepEqual(afterDialogState.zones.map(zone => zone.name), ['临时空间'], '确认前不改动空间')

  // 刷新后仍恢复“完成后确认”弹窗，取消恢复原识别绑定与页码。
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await overwriteDialog.waitFor()
  assert.equal(analyzeRequests.length, 2, '刷新恢复弹窗不重新分析')
  await overwriteDialog.getByTestId('overwrite-zones-cancel').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  const cancelledState = await storeState()
  assert.equal(cancelledState.files[0]?.analysisId, 'OLD-B', '取消后恢复原识别绑定')
  assert.equal(cancelledState.files[0]?.analysisPageNumber, 3, '取消后恢复原识别页码')
  assert.equal(cancelledState.files[0]?.appliedAnalysisId, 'OLD-B')
  assert.deepEqual(cancelledState.zones.map(zone => zone.name), ['临时空间'], '取消不改动画布空间')
  assert.equal(cancelledState.task, null, '取消后清除识别任务')

  // 阶段 C：旧绑定落后于新任务/远端旧画布时，识别进行中进入画布页仍只显示识别状态。
  await page.getByTestId('overview-recognize-drawing').click()
  await overwriteDialog.waitFor()
  const thirdAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await thirdAnalyze
  const thirdAnalysisId = analyzeRequests.at(-1).analysisId
  await page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/' + thirdAnalysisId)
  // 模拟远端画布仍是旧分析绑定且修订号更高，整页进入画布时本地缓存会被远端旧画布覆盖。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.saveLocal()
  })
  const stale = canvasRecords.get('OFLR-B') || {}
  canvasRecords.set('OFLR-B', {
    ...stale,
    revision: 999,
    files: (stale.files || []).map(file => ({ ...file, analysisId: 'OLD-B', appliedAnalysisId: 'OLD-B', analysisPageNumber: 3 })),
  })
  await page.goto(baseUrl + '/canvas?floorId=OFLR-B', { waitUntil: 'domcontentloaded' })
  await page.getByTestId('drawing-entry').waitFor()
  await page.getByTestId('recognition-progress').waitFor()
  assert.equal(await page.locator('.space-review').count(), 0, '识别进行中不得渲染旧画布')
  const runningState = await storeState()
  assert.equal(runningState.workspaceId, 'OFLR-B')
  assert.deepEqual(runningState.zones.map(zone => zone.name), ['临时空间'], '识别状态页不改动已有空间')
  analyses.get(thirdAnalysisId).complete = true
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.length === 2 && state.zones.every(zone => zone.sourceAnalysisId === thirdAnalysisId) && state.task === null
  }, '画布页识别完成后未自动应用已确认的覆盖结果或未清除任务')
  await page.locator('.space-review').waitFor()
  assert.equal(await page.getByTestId('drawing-entry').count(), 0, '应用完成后显示画布')
  const finishedState = await storeState()
  assert.equal(finishedState.files[0]?.analysisId, thirdAnalysisId)
  assert.equal(finishedState.task, null, '自动应用后清除识别任务')

  // 阶段 D：覆盖保存失败后同事新增房间，刷新不得自动删除同事内容，须重新确认。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-C', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitUntil(async () => (await storeState()).workspaceId === 'OFLR-C', '未切换到楼层 C')
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'c.png')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.importFloorPlanToZones({
      analysisId: 'OLD-C', projectId: 'OFLR-C', sourceName: 'c.png', status: 'awaiting_confirm',
      inputMode: 'image', unitResolution: { canonicalUnit: 'mm', confirmed: true },
      rooms: [{
        roomId: 'OLD-C-ROOM', label: 'C旧会议室', roomType: 'MEETING_ROOM',
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], geometrySource: 'ai_vision',
      }],
    })
    const zone = store.zones[0]
    store.objects.push({ id: 'C-FURNITURE', kind: 'furniture', zoneId: zone.id, x: 0, y: 0, w: 1200, h: 600, rotation: 0, productId: 'PRODUCT-1', label: 'C旧家具' })
    store.cart.push({ id: 'CART-C-OLD', productId: 'PRODUCT-1', zoneId: zone.id, zoneName: zone.name, qty: 1 })
    store.canvasRevision += 1
    store.schedulePersist()
  })
  cartLines.set('OFLR-C', [{ lineId: 'CART-C-OLD', productId: 'PRODUCT-1', zoneId: 'OLD-C-ROOM', zoneName: 'C旧会议室', qty: 1 }])
  await page.waitForTimeout(1000)
  await page.getByTestId('overview-recognize-drawing').click()
  await overwriteDialog.waitFor()
  failCartTransaction = true
  const cAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await cAnalyze
  const cAnalysisId = analyzeRequests.at(-1).analysisId
  analyses.get(cAnalysisId).complete = true
  await page.getByTestId('project-bench-overview').getByRole('alert').filter({ hasText: '模拟清空覆盖保存失败' }).waitFor()
  await page.waitForTimeout(1000)
  const transactionsBeforeConflict = cartTransactions
  const currentCRecord = canvasRecords.get('OFLR-C')
  assert.ok(currentCRecord, '楼层 C 应有远端画布')
  const colleagueCRecord = {
    ...currentCRecord,
    revision: (currentCRecord.revision ?? 1) + 1,
    schemeToken: `colleague-c-rev-${(currentCRecord.revision ?? 1) + 1}`,
    objects: [
      ...currentCRecord.objects,
      {
        id: 'COLLEAGUE-C-ZONE', kind: 'zone', x: 8000, y: 0, w: 3000, h: 2000, name: '同事新房间',
        zoneType: 'MEETING_ROOM', seats: 0, note: '', tone: 'green', reviewUnit: 'mm',
        polygon: [[8000, 0], [11000, 0], [11000, 2000], [8000, 2000]],
        evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', confirmed: false,
      },
    ],
  }
  canvasRecords.set('OFLR-C', colleagueCRecord)
  cartLines.set('OFLR-C', [
    ...(cartLines.get('OFLR-C') || []),
    { lineId: 'CART-C-B', productId: 'PRODUCT-1', zoneId: 'COLLEAGUE-C-ZONE', zoneName: '同事新房间', qty: 1 },
  ])
  failCartTransaction = false
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await overwriteDialog.waitFor()
  await overwriteDialog.getByTestId('overwrite-zones-error').filter({ hasText: '画布已被其他成员修改' }).waitFor()
  assert.equal(cartTransactions, transactionsBeforeConflict, '刷新后检测到远端变化不得自动发起覆盖事务')
  const conflictState = await storeState()
  assert.ok(conflictState.zones.some(zone => zone.name === '同事新房间'), '冲突提示期间保留同事新房间')
  assert.equal(conflictState.task?.overwriteZones, false, '冲突后任务退出自动覆盖')
  assert.ok(conflictState.task?.overwriteBaseline, '冲突后保留最新远端基线')
  assert.equal(canvasRecords.get('OFLR-C')?.revision, colleagueCRecord.revision, '冲突提示期间远端未被修改')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.length === 2 && state.zones.every(zone => zone.sourceAnalysisId === cAnalysisId) && state.task === null
  }, '重新确认后未应用覆盖识别结果')
  assert.equal(cartTransactions, transactionsBeforeConflict + 1, '显式再次确认后只提交一次覆盖事务')
  assert.equal(cartTransactionExpected.at(-1), colleagueCRecord.revision, '重新确认使用最新远端修订号做 CAS')
  const confirmedState = await storeState()
  assert.ok(!confirmedState.zones.some(zone => zone.name === '同事新房间'), '重新确认后才清空含同事房间的旧画布')
  assert.deepEqual(confirmedState.cart, [], '重新确认后购物车清空')

  // 阶段 E：识别完成后确认弹窗期间远端被修改，第一次点击只提示冲突，第二次点击才覆盖。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-D', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitUntil(async () => (await storeState()).workspaceId === 'OFLR-D', '未切换到楼层 D')
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'd.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'd.png')
  await page.waitForTimeout(1000)
  const dAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await page.getByTestId('overview-recognize-drawing').click()
  await dAnalyze
  const dAnalysisId = analyzeRequests.at(-1).analysisId
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.push({
      id: 'LATE-D-ZONE', kind: 'zone', x: 0, y: 0, w: 4000, h: 3000, name: 'D临时空间', zoneType: 'MEETING_ROOM',
      seats: 0, note: '', tone: 'blue', reviewUnit: 'mm',
      reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry',
      polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
    })
    store.canvasRevision += 1
    store.schedulePersist()
  })
  await page.waitForTimeout(1000)
  analyses.get(dAnalysisId).complete = true
  await overwriteDialog.waitFor()
  const currentDRecord = canvasRecords.get('OFLR-D')
  assert.ok(currentDRecord, '楼层 D 应有远端画布')
  const colleagueDRecord = {
    ...currentDRecord,
    revision: (currentDRecord.revision ?? 1) + 1,
    schemeToken: `colleague-d-rev-${(currentDRecord.revision ?? 1) + 1}`,
    objects: [
      ...currentDRecord.objects,
      {
        id: 'COLLEAGUE-D-ZONE', kind: 'zone', x: 6000, y: 0, w: 3000, h: 2000, name: 'D同事新房间',
        zoneType: 'MEETING_ROOM', seats: 0, note: '', tone: 'green', reviewUnit: 'mm',
        polygon: [[6000, 0], [9000, 0], [9000, 2000], [6000, 2000]],
        evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', confirmed: false,
      },
    ],
  }
  canvasRecords.set('OFLR-D', colleagueDRecord)
  const transactionsBeforeDConfirm = cartTransactions
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.getByTestId('overwrite-zones-error').filter({ hasText: '画布已被其他成员修改' }).waitFor()
  assert.equal(cartTransactions, transactionsBeforeDConfirm, '阶段后确认首次发现远端变化不得提交事务')
  assert.equal(await overwriteDialog.count(), 1, '冲突后覆盖确认弹窗保持打开')
  assert.equal(canvasRecords.get('OFLR-D')?.revision, colleagueDRecord.revision, '首次点击未修改远端画布')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.length === 2 && state.zones.every(zone => zone.sourceAnalysisId === dAnalysisId) && state.task === null
  }, '阶段后再次确认未应用覆盖识别结果')
  assert.equal(cartTransactions, transactionsBeforeDConfirm + 1, '阶段后再次确认只提交一次覆盖事务')
  assert.equal(cartTransactionExpected.at(-1), colleagueDRecord.revision, '阶段后再次确认使用最新远端修订号')

  // 阶段 F：上传替换旧图纸后覆盖识别，撤销同时恢复旧图纸原图、识别绑定与旧设计，重新进入画布不再导入新结果。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-E', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitUntil(async () => (await storeState()).workspaceId === 'OFLR-E', '未切换到楼层 E')
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'old-e.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'old-e.png')
  const oldEDrawingId = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const drawingId = store.files[0].drawingId
    store.$patch({ files: [{ ...store.files[0], analysisId: 'OLD-E', appliedAnalysisId: 'OLD-E', analysisPageNumber: 1 }] })
    store.importFloorPlanToZones({
      analysisId: 'OLD-E', projectId: 'OFLR-E', sourceName: 'old-e.png', sourceDrawingId: drawingId,
      status: 'awaiting_confirm', inputMode: 'image', unitResolution: { canonicalUnit: 'mm', confirmed: true },
      rooms: [{
        roomId: 'OLD-E-ROOM', label: '旧E会议室', roomType: 'MEETING_ROOM',
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], geometrySource: 'ai_vision',
      }],
    })
    const zone = store.zones[0]
    store.objects.push({ id: 'OLD-E-FURNITURE', kind: 'furniture', zoneId: zone.id, x: 0, y: 0, w: 1200, h: 600, rotation: 0, productId: 'PRODUCT-1', label: '旧E家具' })
    store.objects.push({ id: 'FLOOR-NOTE-E', kind: 'note', x: 100, y: 100, text: '楼层E备注' })
    store.cart.push({ id: 'CART-E-OLD', productId: 'PRODUCT-1', zoneId: zone.id, zoneName: zone.name, qty: 1 })
    store.canvasRevision += 1
    store.schedulePersist()
    return drawingId
  })
  cartLines.set('OFLR-E', [{ lineId: 'CART-E-OLD', productId: 'PRODUCT-1', zoneId: 'OLD-E-ROOM', zoneName: '旧E会议室', qty: 1 }])
  await page.waitForTimeout(1000)
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'new-e.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'new-e.png')
  await page.waitForTimeout(1000)
  assert.ok(!(await indexedFloorFileNames()).includes('old-e.png'), '替换上传后旧图纸从当前楼层文件表移除')
  assert.equal(canvasRecords.get('OFLR-E').files[0].previousDesignDrawing.drawingId, oldEDrawingId)
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.getByTestId('overview-recognize-drawing').click()
  await overwriteDialog.waitFor()
  const eAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await eAnalyze
  const eAnalysisId = analyzeRequests.at(-1).analysisId
  analyses.get(eAnalysisId).complete = true
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.length === 2 && state.zones.every(zone => zone.sourceAnalysisId === eAnalysisId) && state.task === null
  }, '楼层 E 覆盖识别未应用')
  const appliedE = await storeState()
  assert.equal(appliedE.files[0]?.name, 'new-e.png')
  assert.equal(appliedE.files[0]?.appliedAnalysisId, eAnalysisId)
  assert.deepEqual(appliedE.furniture, [])
  await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    await store.undo()
  })
  await waitUntil(async () => {
    const state = await storeState()
    return state.zones.some(zone => zone.name === '旧E会议室') && state.files[0]?.name === 'old-e.png'
  }, '楼层 E 撤销未恢复旧图纸与空间')
  const undoneE = await storeState()
  assert.equal(undoneE.files[0]?.drawingId, oldEDrawingId, '撤销恢复旧图纸身份')
  assert.equal(undoneE.files[0]?.analysisId, 'OLD-E', '撤销恢复旧图纸识别绑定')
  assert.equal(undoneE.files[0]?.appliedAnalysisId, 'OLD-E', '撤销恢复旧图纸已应用绑定')
  assert.equal(undoneE.floorPlanAnalysisId, 'OLD-E')
  assert.deepEqual(undoneE.furniture, ['OLD-E-FURNITURE'])
  assert.deepEqual(undoneE.cart, ['CART-E-OLD'])
  assert.deepEqual(undoneE.notes, ['FLOOR-NOTE-E'])
  const remoteE = canvasRecords.get('OFLR-E')
  assert.equal(remoteE?.files?.[0]?.name, 'old-e.png')
  assert.equal(remoteE?.files?.[0]?.analysisId, 'OLD-E')
  assert.equal(remoteE?.files?.[0]?.appliedAnalysisId, 'OLD-E')
  assert.ok((await indexedFloorFileNames()).includes('old-e.png'), '撤销后旧图纸原图仍可从本地读取')
  const recognitionGetsBeforeE = recognitionGets.length
  await page.goto(baseUrl + '/canvas?floorId=OFLR-E', { waitUntil: 'networkidle' })
  await page.locator('.space-review').waitFor()
  await page.waitForTimeout(500)
  const reenteredE = await storeState()
  assert.deepEqual(reenteredE.zones.map(zone => zone.name), ['旧E会议室'], '撤销后重新进入画布不得再次导入新识别结果')
  assert.deepEqual(reenteredE.furniture, ['OLD-E-FURNITURE'], '重新进入画布保留旧家具')
  assert.deepEqual(reenteredE.cart, ['CART-E-OLD'], '重新进入画布保留旧选品')
  assert.equal(reenteredE.floorPlanAnalysisId, 'OLD-E')
  assert.equal(reenteredE.files[0]?.analysisId, 'OLD-E')
  assert.equal(recognitionGets.length, recognitionGetsBeforeE, '撤销后重新进入画布不得重新请求新识别结果')
  // 已保存描摹稿按明确替换处理。新结果撤销后恢复 trace 字段和旧空间。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-F', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'trace.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'trace.png')
  await page.evaluate(previewUrl => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.files[0].trace = { id: 'TRACE-F', version: 1, previewUrl,
      previewBounds: { minX: 0, minY: 0, maxX: 1000, maxY: 600 }, sourceYAxis: 'down', mmPerSourceUnit: 1 }
    store.addDrawnZone([[0, 0], [500, 0], [500, 500], [0, 500]], true)
  }, 'data:image/png;base64,' + png.toString('base64'))
  await waitUntil(() => canvasRecords.get('OFLR-F')?.files[0]?.trace?.id === 'TRACE-F', '描摹稿尚未保存')
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.getByTestId('overview-recognize-drawing').click()
  await overwriteDialog.getByRole('heading', { name: '替换描摹稿' }).waitFor()
  const traceAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await traceAnalyze
  const traceAnalysisId = analyzeRequests.at(-1).analysisId
  analyses.get(traceAnalysisId).complete = true
  await waitUntil(async () => (await storeState()).floorPlanAnalysisId === traceAnalysisId,
    '已确认替换的描摹稿未应用识别结果')
  assert.equal(canvasRecords.get('OFLR-F').files[0].trace, undefined)
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  assert.equal(canvasRecords.get('OFLR-F').files[0].trace.id, 'TRACE-F')
  assert.equal((await storeState()).zones.length, 1)

  // 同事在识别 POST 返回前保存房间和楼层备注，启动和进入画布均不能写回旧数据。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-G', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: 'g.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, 'g.png')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.addDrawnZone([[0, 0], [500, 0], [500, 500], [0, 500]], true)
  })
  let releaseAnalyze
  analyzeGate = new Promise(resolve => { releaseAnalyze = resolve })
  const startedAnalyze = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/floor-plan/analyze')
  const returnedAnalyze = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await page.getByTestId('overview-recognize-drawing').click()
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await startedAnalyze
  await waitUntil(() => analyzeRequests.at(-1)?.floorId === 'OFLR-G', '识别请求未到达模拟服务端')
  const cleanG = canvasRecords.get('OFLR-G')
  const lastOrdinaryWrite = ordinaryCanvasWrites.length
  const collaboratorRoom = { ...cleanG.objects.find(object => object.kind === 'zone'),
    id: 'COLLEAGUE-G', x: 800, name: '同事锁定房间', locked: true,
    polygon: [[800, 0], [1300, 0], [1300, 500], [800, 500]] }
  const collaboratorNote = { id: 'COLLEAGUE-NOTE', kind: 'note', x: 100, y: 100, text: '同事新增楼层备注' }
  canvasRecords.set('OFLR-G', { ...cleanG, revision: cleanG.revision + 1, canvasVersion: String(++canvasSequence),
    objects: [...cleanG.objects, collaboratorRoom, collaboratorNote] })
  releaseAnalyze()
  await returnedAnalyze
  analyzeGate = null
  const analysisG = analyzeRequests.at(-1).analysisId
  await waitUntil(async () => (await storeState()).task?.analysisId === analysisG, '任务未登记')
  await sleep(1000)
  assert.equal(ordinaryCanvasWrites.length, lastOrdinaryWrite, '识别开始返回后不得普通保存整份画布')
  const transactionsBeforeG = cartTransactions
  await page.goto(baseUrl + '/canvas?floorId=OFLR-G', { waitUntil: 'domcontentloaded' })
  await page.getByTestId('recognition-progress').waitFor()
  analyses.get(analysisG).complete = true
  await page.getByTestId('drawing-entry').getByRole('alert').filter({ hasText: '画布已被其他成员修改' }).waitFor()
  assert.equal(cartTransactions, transactionsBeforeG, '画布入口须校验覆盖时的内容基线')
  assert.ok((await storeState()).zones.some(zone => zone.id === collaboratorRoom.id))
  await page.getByTestId('drawing-entry').getByRole('link', { name: '返回项目总览' }).click()
  await overwriteDialog.getByText('同事锁定房间（已锁定）').waitFor()
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.getByRole('alert').filter({ hasText: '存在已锁定空间' }).waitFor()
  assert.equal(cartTransactions, transactionsBeforeG, '重新确认仍不能删除远端锁定的房间')
  const lockedG = canvasRecords.get('OFLR-G')
  canvasRecords.set('OFLR-G', { ...lockedG, canvasVersion: String(++canvasSequence),
    objects: lockedG.objects.map(object => object.id === collaboratorRoom.id ? { ...object, locked: false } : object) })
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.getByText('同事锁定房间', { exact: true }).waitFor()
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  assert.ok(canvasRecords.get('OFLR-G').objects.some(object => object.id === collaboratorNote.id), '覆盖保留远端新增楼层备注')
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  assert.ok(canvasRecords.get('OFLR-G').objects.some(object => object.id === collaboratorRoom.id), '撤销恢复最终确认过的远端房间')
  // 结构同事编辑只推进结构版本，不推进画布版本。
  await page.getByTestId('overview-recognize-drawing').click()
  await overwriteDialog.waitFor()
  const submitted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/floor-plan/analyze')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await submitted
  const plannedTask = analyzeRequests.at(-1).analysisId
  const pendingRoom = { spaceId: 'PENDING-G', zoneId: null, name: '同事规划间', sortOrder: 9,
    canvasZoneId: null, functionalZone: 'FUNC:MEETING' }
  structureRows.get('OFLR-G').push(pendingRoom)
  structureRevision++
  const writesBeforePlanningConflict = cartTransactions
  analyses.get(plannedTask).complete = true
  await overwriteDialog.getByText('同事规划间（待画）').waitFor()
  assert.equal(cartTransactions, writesBeforePlanningConflict, '结构版本变化时不提交覆盖事务')
  const laterRoom = { ...pendingRoom, spaceId: 'PENDING-G-2', name: '第二间同事规划间', sortOrder: 10 }
  beforeStructureSubmit = () => {
    structureRows.get('OFLR-G').push(laterRoom)
    structureRevision++
  }
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.getByText('第二间同事规划间（待画）', { exact: true }).waitFor()
  assert.equal(cartTransactions, writesBeforePlanningConflict + 1, '提交前再变更时由后端拒绝')
  await overwriteDialog.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  assert.ok(!structureRows.get('OFLR-G').some(row => row.spaceId === pendingRoom.spaceId))
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').undo())
  assert.deepEqual(structureRows.get('OFLR-G').filter(row => row.canvasZoneId === null), [pendingRoom, laterRoom],
    '撤销恢复最后确认过的待画行和原 ID、分类及顺序')
  assert.deepEqual(errors, [])
  console.log('覆盖识别边界回归通过：锁定拒绝；保存失败保留旧设计与任务；刷新自动重试并保留楼层级对象与撤销快照（含图纸识别绑定）；完成后确认刷新恢复、取消还原绑定；旧分析绑定下画布页仅显示识别状态并在完成后应用；同事保存新房间后刷新不自动覆盖并须重新确认；阶段后确认期间远端变化首次点击只提示冲突；替换旧图纸后覆盖撤销恢复旧原图、识别绑定与旧设计，重新进入画布不再重复导入新结果；会话核对与缓存进度提示保持可用。API 全部模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    const exited = once(app, 'exit')
    app.kill('SIGTERM')
    await exited
  }
}
