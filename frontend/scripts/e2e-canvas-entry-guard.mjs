import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 画布入口：仅上传未识别也能正常显示画布并保留已有编辑；floorId 必须匹配当前楼层。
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
try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '画布入口测试项目',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    collaborators: [],
    floors: [
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-EB1403C1', name: '1F', sortOrder: 1 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-OTHER-0001', name: '2F', sortOrder: 2 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-FRESH-0001', name: '3F', sortOrder: 3 },
      { projectId: 'OFFICE-PROJECT-001', floorId: 'OFLR-SYNCED-0001', name: '4F', sortOrder: 4 },
    ],
  }
  let canvasRecord = {
    projectId: 'OFLR-EB1403C1', objects: [], files: [], mode: 'overview', designZoneId: null,
    revision: 5, schemeToken: 'tok', blank: false,
  }
  const syncedZone = name => ({
    id: name === '旧房间' ? 'OLD-ROOM' : 'NEW-ROOM', kind: 'zone', x: 0, y: 0, w: 4000, h: 3000,
    name, zoneType: 'MEETING_ROOM', reviewUnit: 'mm', evidenceKind: 'MANUAL',
    polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
  })
  const syncedFile = (drawingId, name) => ({ drawingId, name, size: 10, type: 'PNG', mock: false })
  let syncedCart = []
  let syncedCanvasRecord = {
    projectId: 'OFLR-SYNCED-0001', objects: [syncedZone('旧房间')], files: [syncedFile('D-OLD', 'old.png')],
    mode: 'overview', designZoneId: null, revision: 5, schemeToken: 'tok', blank: false,
  }
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (path.endsWith('/canvas') && request.method() === 'GET') {
      if (path.includes('/OFLR-SYNCED-0001/')) return respond(syncedCanvasRecord)
      return respond(path.includes('/OFLR-EB1403C1/') ? canvasRecord : null)
    }
    if (path.endsWith('/canvas') && request.method() === 'PUT') {
      const payload = request.postDataJSON()
      if (path.includes('/OFLR-SYNCED-0001/')) {
        syncedCanvasRecord = { ...syncedCanvasRecord, ...payload, revision: payload.revision, schemeToken: 'tok' }
        return respond(syncedCanvasRecord)
      }
      canvasRecord = { ...payload, revision: (canvasRecord?.revision || 1) + (canvasRecord ? 1 : 0), schemeToken: 'tok' }
      return respond(canvasRecord)
    }
    if (path.endsWith('/cart')) return respond(path.includes('/OFLR-SYNCED-0001/') ? syncedCart : [])
    if (path.includes('/floor-plan/')) return respond(null)
    if (path.endsWith('/floors') || path.includes('/room-scheme')) return respond(null)
    return respond([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const png = await readFile(new URL('../app/assets/project-reference-cover.png', import.meta.url))
  const officeState = () => page.evaluate(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const office = pinia._s.get('office')
    const workspace = pinia._s.get('workspace')
    return {
      workspaceId: office.workspaceId,
      files: office.files.map(file => ({ name: file.name, drawingId: file.drawingId, analysisId: file.analysisId })),
      zones: office.zones.map(zone => zone.name),
      floorPlanAnalysisId: office.floorPlan?.analysisId,
      currentFloorId: workspace.currentFloorId,
      entry: !!document.querySelector('[data-testid="drawing-entry"]'),
      pending: !!document.querySelector('[data-testid="canvas-floor-pending"]'),
      review: !!document.querySelector('.space-review'),
      sketch: !!document.querySelector('[data-testid="sketch-bar"]'),
    }
  })

  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-EB1403C1', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.importFloorPlanToZones({
      analysisId: 'OLD-ANALYSIS', projectId: 'OFLR-EB1403C1', sourceName: 'old.png', status: 'awaiting_confirm',
      inputMode: 'image', unitResolution: { canonicalUnit: 'mm', confirmed: true },
      rooms: [{
        roomId: 'OLD-ROOM', label: '旧会议室', roomType: 'MEETING_ROOM',
        polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], geometrySource: 'ai_vision',
      }],
    })
  })
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: '1.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, '1.png')
  const uploaded = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { name: store.files[0].name, drawingId: store.files[0].drawingId }
  })
  await page.waitForFunction(async ({ name, drawingId }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('rsdp-office-files')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    if (!db.objectStoreNames.contains('floorFiles')) { db.close(); return false }
    const records = await new Promise((resolve, reject) => {
      const tx = db.transaction('floorFiles', 'readonly')
      const request = tx.objectStore('floorFiles').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return records.some(record => record.name === name && record.floorId === 'OFLR-EB1403C1'
      && record.blob?.size > 0 && (!drawingId || record.id.includes(drawingId)))
  }, uploaded)

  // 上传后防抖保存尚未写入且远端已有旧画布时，整页进入同楼层仍应显示画布，保留编辑并显示本地上传底图。
  await page.goto(baseUrl + '/canvas?floorId=OFLR-EB1403C1', { waitUntil: 'networkidle' })
  await page.locator('.space-review').waitFor()
  const underlay = page.locator('[data-layer="underlay"] image')
  await underlay.waitFor()
  const entered = await officeState()
  assert.equal(entered.workspaceId, 'OFLR-EB1403C1')
  assert.equal(entered.files[0]?.name, '1.png', '刷新后本地上传图纸不能被旧远端画布覆盖')
  assert.ok(entered.files[0]?.drawingId, '未识别图纸仍保留图纸标识')
  assert.equal(entered.files[0]?.analysisId, undefined, '未执行空间识别')
  assert.deepEqual(entered.zones, ['旧会议室'], '已有空间编辑保留')
  assert.equal(entered.floorPlanAnalysisId, 'OLD-ANALYSIS', '已有图纸方案保留')
  assert.equal(entered.entry, false, '仅上传未识别不应停留在识别提示页')
  assert.equal(entered.review, true, '仅上传未识别也能正常显示画布')
  assert.match(await underlay.getAttribute('href'), /^blob:/, '未识别时使用本地上传图片作底图')
  assert.equal(await underlay.getAttribute('width'), '865', '底图按图片原始宽度显示')
  assert.equal(await underlay.getAttribute('height'), '481', '底图按图片原始高度显示')
  assert.equal(await page.locator('.missing-source-note').count(), 0, '显示底图后不出现空白画布提示')
  assert.equal(await page.getByText('请先识别当前图纸，再进入空间。已有图纸的编辑仍保留。').count(), 0)
  assert.ok(await page.getByText('旧会议室', { exact: true }).first().isVisible(), '画布显示原有空间')

  // 带底图的画布仍可正常画区。
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
  await page.getByTestId('sketch-shape-rect').click()
  const boardBox = await page.locator('.space-review svg[aria-label="空间核对画布"]').first().boundingBox()
  await page.mouse.move(boardBox.x + boardBox.width * 0.15, boardBox.y + boardBox.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(boardBox.x + boardBox.width * 0.35, boardBox.y + boardBox.height * 0.45, { steps: 5 })
  await page.mouse.up()
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.length === 2)
  const drawn = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.map(zone => ({ name: zone.name, reviewUnit: zone.reviewUnit }))
  })
  assert.equal(drawn.length, 2, '底图上可继续新建空间')
  assert.equal(drawn[1].reviewUnit, 'source', '未识别且未校准的底图上新空间按源像素记录，等待两点校准')
  assert.ok(await underlay.isVisible(), '画区后底图仍保留')
  assert.ok(uploaded.drawingId, '上传记录带 drawingId')

  // 不存在的 floorId 不能回退到首个楼层显示画布。
  await page.goto(baseUrl + '/canvas?floorId=ARBITRARY-ID', { waitUntil: 'networkidle' })
  await page.waitForURL(url => url.pathname === '/workspace/project-bench')
  assert.equal((await officeState()).review, false, '任意 floorId 不得渲染画布')
  assert.equal(await page.locator('.space-review').count(), 0)

  // 其他有效楼层只显示自己的画布状态，不串入已上传图纸所在楼层的图纸或空间编辑。
  await page.goto(baseUrl + '/canvas?floorId=OFLR-OTHER-0001', { waitUntil: 'networkidle' })
  await page.locator('.space-review').waitFor()
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia._s.get('workspace')?.currentFloorId === 'OFLR-OTHER-0001')
  const other = await officeState()
  assert.equal(other.workspaceId, 'OFLR-OTHER-0001')
  assert.deepEqual(other.files, [], '其他楼层不应带入上传楼层图纸')
  assert.deepEqual(other.zones, [], '其他楼层不应带入上传楼层空间编辑')
  assert.equal(other.review, true, '其他有效楼层正常显示画布')
  assert.equal(await page.getByTestId('drawing-entry').count(), 0)
  assert.equal(await page.locator('.space-review').filter({ hasText: '旧会议室' }).count(), 0)
  assert.equal(await page.locator('[data-layer="underlay"]').count(), 0, '未上传图片的楼层不显示底图')
  await page.locator('.missing-source-note').filter({ hasText: '空白手动画布' }).waitFor()

  // 全新楼层仅上传图片未识别：显示本地上传底图并可正常手动画区。
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFLR-FRESH-0001', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({ name: '2.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(name => document.querySelector('[data-testid="floor-drawing-upload-entry"]')?.getAttribute('data-drawing-name') === name, '2.png')
  const freshUpload = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { name: store.files[0].name, drawingId: store.files[0].drawingId }
  })
  await page.waitForFunction(async ({ name, drawingId }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('rsdp-office-files')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    if (!db.objectStoreNames.contains('floorFiles')) { db.close(); return false }
    const records = await new Promise((resolve, reject) => {
      const tx = db.transaction('floorFiles', 'readonly')
      const request = tx.objectStore('floorFiles').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return records.some(record => record.name === name && record.floorId === 'OFLR-FRESH-0001'
      && record.blob?.size > 0 && (!drawingId || record.id.includes(drawingId)))
  }, freshUpload)
  await page.goto(baseUrl + '/canvas?floorId=OFLR-FRESH-0001', { waitUntil: 'networkidle' })
  await page.locator('.space-review').waitFor()
  const freshUnderlay = page.locator('[data-layer="underlay"] image')
  await freshUnderlay.waitFor()
  assert.match(await freshUnderlay.getAttribute('href'), /^blob:/, '全新楼层未识别时显示本地上传底图')
  assert.equal(await freshUnderlay.getAttribute('width'), '865')
  assert.equal(await freshUnderlay.getAttribute('height'), '481')
  assert.equal(await page.locator('.missing-source-note').count(), 0)
  await page.getByTestId('sketch-start').click()
  const freshBox = await page.locator('.space-review svg[aria-label="空间核对画布"]').first().boundingBox()
  await page.mouse.move(freshBox.x + freshBox.width * 0.25, freshBox.y + freshBox.height * 0.25)
  await page.mouse.down()
  await page.mouse.move(freshBox.x + freshBox.width * 0.55, freshBox.y + freshBox.height * 0.55, { steps: 5 })
  await page.mouse.up()
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.length === 1)
  assert.ok(await freshUnderlay.isVisible(), '全新楼层画区后底图仍展示')
  // 已同步的本地缓存：其他浏览器换图并保存新房间后，刷新应采纳服务器的新版本。
  const syncedFloorId = 'OFLR-SYNCED-0001'
  const syncedState = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return {
      workspaceId: store.workspaceId,
      initialized: store.initialized,
      files: store.files.map(file => ({ name: file.name, drawingId: file.drawingId })),
      zones: store.zones.map(zone => zone.name),
      canvasRevision: store.canvasRevision,
      savedCanvasRevision: store.savedCanvasRevision,
      cart: store.cart.map(item => item.id),
    }
  })
  const waitSyncedFloor = () => page.waitForFunction(floorId => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.initialized && store.workspaceId === floorId
  }, syncedFloorId)
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=' + syncedFloorId, { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitSyncedFloor()
  const syncedInitial = await syncedState()
  assert.equal(syncedInitial.files[0]?.drawingId, 'D-OLD')
  assert.deepEqual(syncedInitial.zones, ['旧房间'])
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.saveLocal()
  })
  syncedCanvasRecord = {
    ...syncedCanvasRecord,
    objects: [syncedZone('新房间')], files: [syncedFile('D-NEW', 'new.png')], revision: 6,
  }
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitSyncedFloor()
  const syncedUpdated = await syncedState()
  assert.equal(syncedUpdated.files[0]?.drawingId, 'D-NEW', '已同步缓存刷新后采纳服务器新图纸')
  assert.equal(syncedUpdated.files[0]?.name, 'new.png')
  assert.deepEqual(syncedUpdated.zones, ['新房间'], '已同步缓存刷新后采纳服务器新房间')
  assert.equal(syncedUpdated.canvasRevision, 6)
  assert.equal(syncedUpdated.savedCanvasRevision, 6)

  // 本地确有未同步草稿时，即使远端修订更靠前也不能覆盖本地状态。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.$patch({
      canvasRevision: store.canvasRevision + 1,
      cart: [{ id: 'LOCAL-CART', productId: 'PRODUCT-LOCAL', zoneId: 'NEW-ROOM', zoneName: '新房间', qty: 1 }],
    })
    store.saveLocal()
  })
  syncedCart = [{ id: 'REMOTE-CART', productId: 'PRODUCT-REMOTE', zoneId: 'NEW-ROOM', zoneName: '远端房间', qty: 2 }]
  syncedCanvasRecord = {
    ...syncedCanvasRecord,
    objects: [syncedZone('远端房间')], files: [syncedFile('D-REMOTE', 'remote.png')], revision: 7,
  }
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await waitSyncedFloor()
  const syncedProtected = await syncedState()
  assert.equal(syncedProtected.files[0]?.drawingId, 'D-NEW', '未同步本地草稿不被远端新版本覆盖')
  assert.deepEqual(syncedProtected.zones, ['新房间'])
  assert.deepEqual(syncedProtected.cart, ['LOCAL-CART'], '保护未同步画布时也保留本地未同步购物车')

  assert.deepEqual(errors, [])
  console.log('画布入口回归通过')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) {
      const exited = once(app, 'exit')
      app.kill('SIGTERM')
      await exited
    }
  }
}
