import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir } from 'node:fs/promises'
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
const outDir = process.env.OUT_DIR || './.tmp/rsdp-space-review-facilities'
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  await mkdir(outDir, { recursive: true })
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const page = await context.newPage(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  const storageKey = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
  let serverCart = []
  let serverCanvas = null
  let confirmAllCalls = 0
  let clearCalls = 0
  let forbiddenDeleteCalls = 0
  const autoReviewRequests = []
  let failNextClear = false
  let loseNextClearResponse = false
  let failNextRevertSave = false
  const snapshotFields = ['id', 'zoneType', 'reviewUnit', 'mmPerSourceUnit', 'actualWidthMm', 'actualDepthMm', 'polygon', 'x', 'y', 'w', 'h', 'obstacles']
  const snapshotOf = zone => Object.fromEntries(snapshotFields.filter(key => zone[key] !== undefined).map(key => [key, zone[key]]))
  const reviewShapeOf = zone => {
    const snapshot = snapshotOf(zone)
    delete snapshot.x
    delete snapshot.y
    if (snapshot.polygon?.length) {
      const [originX, originY] = snapshot.polygon[0]
      snapshot.polygon = snapshot.polygon.map(([x, y]) => [x - originX, y - originY])
    }
    return snapshot
  }
  let latestZones = []
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method()
    if (path === '/api/v1/office/projects' && method === 'GET') {
      return route.fulfill({ json: { code: 200, data: [{ projectId: 'OFFICE-PROJECT-001', name: '设施复核测试', leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] }, floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层' }] }] } })
    }
    if (path.endsWith('/canvas') && method === 'PUT') {
      const body = request.postDataJSON()
      if (failNextRevertSave) {
        failNextRevertSave = false
        return route.fulfill({ json: { code: 400, message: '模拟撤回报存失败', data: null } })
      }
      latestZones = body.objects.filter(object => object.kind === 'zone').map(object => {
        if (!object.reviewConfirmation?.confirmedGeometry) return object
        object.reviewConfirmation.status = JSON.stringify(reviewShapeOf(object)) === JSON.stringify(reviewShapeOf(object.reviewConfirmation.confirmedGeometry)) ? 'CONFIRMED' : 'STALE'
        return object
      })
      const byId = new Map(latestZones.map(zone => [zone.id, zone]))
      const objects = body.objects.map(object => byId.get(object.id) || object)
      serverCanvas = { ...body, projectId: 'OFFICE-PROJECT-001', objects, schemeToken: body.schemeToken ?? null }
      return route.fulfill({ json: { code: 200, data: serverCanvas } })
    }
    const singleReview = path.match(/\/spaces\/([^/]+)\/review-confirm$/)
    if (singleReview && method === 'POST') {
      const zoneId = decodeURIComponent(singleReview[1])
      const confirmSource = request.postDataJSON().confirmSource
      autoReviewRequests.push({ zoneId, confirmSource })
      return route.fulfill({ json: { code: 200, data: { spaceId: zoneId, status: 'CONFIRMED', confirmSource,
        canvasRevision: serverCanvas.revision + 1, confirmedCanvasRevision: serverCanvas.revision } } })
    }
    if (path.endsWith('/spaces/review-confirm-all') && method === 'POST') {
      confirmAllCalls++
      const confirmed = [], alreadyConfirmed = []
      for (const zone of latestZones) {
        const item = { spaceId: zone.id, canvasRevision: 100, status: 'CONFIRMED', confirmedCanvasRevision: 99, confirmedByUserId: 'MOCK-USER', confirmedAt: new Date().toISOString() }
        ;(zone.reviewConfirmation?.status === 'CONFIRMED' ? alreadyConfirmed : confirmed).push(item)
      }
      return route.fulfill({ json: { code: 200, data: { canvasRevision: 100, confirmed, alreadyConfirmed, failed: [] } } })
    }
    if (path.endsWith('/canvas') && method === 'GET') return route.fulfill({ json: { code: 200, data: serverCanvas } })
    if (path.endsWith('/clear-content') && method === 'POST') {
      clearCalls++
      const body = request.postDataJSON()
      if (failNextClear) {
        failNextClear = false
        return route.fulfill({ json: { code: 400, message: '模拟清空事务失败', data: null } })
      }
      if (!serverCanvas || body.baseCanvasRevision !== serverCanvas.revision || body.schemeToken !== serverCanvas.schemeToken) {
        return route.fulfill({ json: { code: 400, message: '画布已变化，请刷新后重新操作', data: null } })
      }
      const zoneId = decodeURIComponent(path.split('/')[path.split('/').length - 2])
      if (!serverCanvas.objects.some(object => object.kind === 'zone' && object.id === zoneId)) {
        return route.fulfill({ json: { code: 400, message: '空间不存在', data: null } })
      }
      const removedCartLineIds = serverCart.filter(item => item.zoneId === zoneId).map(item => item.lineId)
      serverCart = serverCart.filter(item => item.zoneId !== zoneId)
      serverCanvas = {
        ...serverCanvas,
        revision: serverCanvas.revision + 1,
        mode: 'overview',
        designZoneId: null,
        objects: serverCanvas.objects.filter(object => object.kind === 'zone' || object.zoneId !== zoneId).map(object => {
          if (object.kind !== 'zone' || object.id !== zoneId) return object
          return { ...object, obstacles: [], layoutRegions: [], facilities: [], layoutPreferences: object.layoutPreferences ? { ...object.layoutPreferences, channels: [], exclusions: [] } : object.layoutPreferences, confirmed: false, confirmedAt: undefined }
        }),
      }
      latestZones = serverCanvas.objects.filter(object => object.kind === 'zone')
      if (loseNextClearResponse) {
        loseNextClearResponse = false
        return route.abort('failed')
      }
      return route.fulfill({ json: { code: 200, data: { spaceId: zoneId, canvasRevision: serverCanvas.revision, canvas: serverCanvas, removedCartLineIds } } })
    }
    if (/\/cart\/[^/]+$/.test(path) && method === 'DELETE') {
      forbiddenDeleteCalls++
      return route.fulfill({ json: { code: 500, message: '清空不得逐条删除购物车', data: null } })
    }
    if (path.endsWith('/cart') && method === 'GET') return route.fulfill({ json: { code: 200, data: serverCart } })
    return route.fulfill({ json: { code: 200, data: [] } })
  })

  const state = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify(store.$state))
  })
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  const worldRect = (x, y, w, h) => rect(x, y, w, h).map(([px, py]) => [px, -py])
  const zone = (id, x, status, withSnapshot = true) => {
    const currentPolygon = rect(x, 0, 5000, 4000), confirmedPolygon = rect(x, 0, 4000, 4000)
    const obstacles = ['DOOR_CLEARANCE', 'WINDOW', 'NO_PLACEMENT'].map((kind, index) => ({
      obstacleId: id + '-O-' + index, kind, spaceId: id, excludesFloorArea: kind === 'NO_PLACEMENT',
      geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: worldRect(x + 300 + index * 800, 400, 500, 500), outerVertexIds: [], holes: [], holeVertexIds: [] },
    }))
    const confirmedGeometry = { id, zoneType: 'OPEN_OFFICE', reviewUnit: 'mm', mmPerSourceUnit: 1, actualWidthMm: 4000, actualDepthMm: 4000, polygon: confirmedPolygon, x, y: 0, w: 4000, h: 4000, obstacles: [] }
    return {
      id, kind: 'zone', name: id === 'ROOM-A' ? '会议室 A' : id === 'ROOM-B' ? '办公区 B' : id,
      zoneType: 'MEETING_ROOM', seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', mmPerSourceUnit: 1,
      x, y: 0, w: 5000, h: 4000, actualWidthMm: 5000, actualDepthMm: 4000,
      polygon: currentPolygon, sourcePolygon: confirmedPolygon, obstacles,
      layoutRegions: [{ regionId: id + '-R', spaceId: id, name: '泡泡区', polygonMm: worldRect(x + 300, 300, 1000, 1000), isPrimary: true, visible: true, enabled: true }],
      facilities: [{ facilityId: id + '-F', kind: 'POWER_OUTLET', spaceId: id, shape: 'polygon', pointsMm: worldRect(x + 400, 400, 200, 200), visible: true }],
      layoutPreferences: { strategy: 'recommended', targetSeats: 0, includeChairs: true, resizeMeetingTable: false, seatClearanceMm: 560, channels: [{ id: id + '-C', orientation: 'vertical', offsetMm: x + 2000, widthMm: 900 }], exclusions: [{ id: id + '-E', label: '旧禁放区', x: x + 100, y: 100, w: 200, h: 200 }] },
      reviewConfirmation: { status, ...(withSnapshot ? { confirmedGeometry } : {}) },
    }
  }
  const furniture = (id, zoneId, x, cartLineId) => ({ id, kind: 'furniture', zoneId, x, y: 1000, w: 1200, h: 600, rotation: 0, productId: 'PRODUCT-' + zoneId, productSelection: { cartLineId, sourceCanvasRevision: 1 }, layoutConfirmed: false })
  const cart = (id, zoneId) => ({ id, productId: 'PRODUCT-' + zoneId, zoneId, zoneName: zoneId, qty: 1 })
  async function seed(initialStatus = 'CONFIRMED') {
    latestZones = []
    serverCanvas = null
    failNextClear = false
    loseNextClearResponse = false
    failNextRevertSave = false
    clearCalls = 0
    forbiddenDeleteCalls = 0
    const seededCart = [cart('CART-A-1', 'ROOM-A'), cart('CART-A-2', 'ROOM-A'), cart('CART-B-1', 'ROOM-B'), cart('CART-O-1', 'OTHER')]
    serverCart = seededCart.map(({ id, ...line }) => ({ ...line, lineId: id }))
    const other = zone('OTHER', 20000, 'CONFIRMED', false)
    const empty = zone('EMPTY', 30000, 'STALE', false)
    empty.obstacles = []
    empty.layoutRegions = []
    empty.facilities = []
    empty.layoutPreferences.channels = []
    empty.layoutPreferences.exclusions = []
    await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
    await page.evaluate(({ key, zones, objects, cart }) => {
      const draft = JSON.parse(localStorage.getItem(key)) || {}
      Object.assign(draft, { workspaceId: 'OFFICE-PROJECT-001', objects: [...zones, ...objects], cart, files: [], floorPlan: null, spaceTemplate: null, blank: false, canvasRevision: 10, schemeToken: null, canvasMode: 'overview', designZoneId: null, activeZoneId: 'ROOM-A', undoStack: [], redoStack: [] })
      localStorage.setItem(key, JSON.stringify(draft))
    }, {
      key: storageKey,
      zones: [zone('ROOM-A', 0, initialStatus), zone('ROOM-B', 10000, initialStatus), other, empty],
      objects: [
        furniture('FA-1', 'ROOM-A', 500, 'CART-A-1'), furniture('FB-1', 'ROOM-B', 10500, 'CART-B-1'), furniture('FO-1', 'OTHER', 20500, 'CART-O-1'),
        { id: 'NOTE-A', kind: 'note', zoneId: 'ROOM-A', x: 100, y: 100, text: '便签' },
        { id: 'ARROW-A', kind: 'arrow', zoneId: 'ROOM-A', x: 100, y: 100, x2: 300, y2: 300 },
        { id: 'REF-A', kind: 'reference', zoneId: 'ROOM-A', x: 100, y: 100, caption: '参考' },
      ],
      cart: seededCart,
    })
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByTestId('confirm-all-review').waitFor()
  }

  // 清空：多空间独立、失败不修改本地、重试、一次撤销恢复，最后自动继续复核。
  await seed()
  const seeded = await state()
  assert.ok(seeded.objects.filter(zone => ['ROOM-A', 'ROOM-B'].includes(zone.id)).every(zone => zone.reviewConfirmation.status === 'CONFIRMED'), '前置夹具应先保持本地已确认')
  await page.getByTestId('confirm-all-review').click()
  await page.getByTestId('review-facility-dialog').waitFor()
  const beforeFailedClear = await state()
  assert.ok(beforeFailedClear.objects.filter(zone => ['ROOM-A', 'ROOM-B'].includes(zone.id)).every(zone => zone.reviewConfirmation.status === 'STALE'), '必须先合并保存回执，再按服务端 STALE 弹出门禁')
  assert.equal(confirmAllCalls, 0, '存在设施阻断时不得调用一键复核接口')
  assert.deepEqual(await page.locator('[data-review-facility-zone]').evaluateAll(rows => rows.map(row => row.dataset.reviewFacilityZone)), ['ROOM-A', 'ROOM-B'])
  assert.equal(await page.locator('[data-review-facility-zone="OTHER"]').count(), 0, '未修改空间带设施不弹窗')
  assert.equal(await page.locator('[data-review-facility-zone="EMPTY"]').count(), 0, 'STALE 空设施空间不弹窗')
  await page.screenshot({ path: outDir + '/01-facility-dialog.png', animations: 'disabled' })
  await page.setViewportSize({ width: 1500, height: 480 })
  const facilityList = page.getByTestId('review-facility-list')
  assert.ok(await facilityList.evaluate(element => element.scrollHeight > element.clientHeight), '低高度视口下空间列表应超出可视区域')
  const dialogHeight = await page.getByRole('dialog').evaluate(element => element.getBoundingClientRect().height)
  assert.ok(dialogHeight <= 480 * 0.7 + 1, '弹窗高度不得超过视口的 70%')
  await facilityList.hover()
  await page.mouse.wheel(0, 240)
  await page.waitForFunction(() => document.querySelector('[data-testid="review-facility-list"]').scrollTop > 0)
  assert.equal(await page.getByRole('dialog').locator('footer').isVisible(), true, '列表滚动时底部说明保持可见')
  await page.screenshot({ path: outDir + '/02-facility-dialog-scrolled.png', animations: 'disabled' })
  await page.setViewportSize({ width: 1500, height: 1000 })
  failNextClear = true
  await page.getByTestId('review-facility-clear-ROOM-A').click()
  await page.getByRole('alert').filter({ hasText: '模拟清空事务失败' }).waitFor()
  assert.deepEqual((await state()).objects, beforeFailedClear.objects, '清空失败不得先清空本地画布')
  assert.deepEqual((await state()).cart, beforeFailedClear.cart, '清空失败不得先删除本地购物车')
  assert.deepEqual(serverCart.filter(item => item.zoneId === 'ROOM-A').map(item => item.lineId).sort(), ['CART-A-1', 'CART-A-2'], '失败后服务端仍保留两条购物车行')
  assert.ok(serverCanvas.objects.some(object => object.id === 'FA-1'), '失败后服务端仍保留家具')
  assert.equal(confirmAllCalls, 0)
  await page.getByRole('button', { name: '关闭设施处理窗口' }).click()
  await page.reload({ waitUntil: 'networkidle' })
  let current
  current = await state()
  assert.deepEqual(current.cart.filter(item => item.zoneId === 'ROOM-A').map(item => item.id).sort(), ['CART-A-1', 'CART-A-2'], '失败后关闭并刷新仍显示两条，与家具引用一致')
  assert.ok(current.objects.some(object => object.id === 'FA-1'))
  await page.getByTestId('confirm-all-review').click()
  await page.getByTestId('review-facility-dialog').waitFor()
  await page.getByTestId('review-facility-clear-ROOM-A').click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.objects.some(object => object.kind !== 'zone' && object.zoneId === 'ROOM-A') && !store.cart.some(item => item.zoneId === 'ROOM-A')
  })
  current = await state()
  const clearedA = current.objects.find(object => object.id === 'ROOM-A')
  assert.deepEqual(clearedA.obstacles, [])
  assert.deepEqual(clearedA.layoutRegions, [])
  assert.deepEqual(clearedA.facilities, [])
  assert.deepEqual(clearedA.layoutPreferences.channels, [])
  assert.ok(!clearedA.layoutPreferences.exclusions?.length, '旧禁放区迁移后也不得保留')
  assert.ok(current.objects.some(object => object.id === 'FB-1'), '清空 A 不得影响 B')
  assert.ok(current.objects.some(object => object.id === 'FO-1'), '清空 A 不得影响其他已确认空间')
  assert.ok(current.cart.some(item => item.id === 'CART-O-1'))
  assert.equal(await page.locator('[data-review-facility-zone="ROOM-A"]').count(), 0)
  assert.equal(await page.locator('[data-review-facility-zone="ROOM-B"]').count(), 1)
  assert.equal(forbiddenDeleteCalls, 0, '清空必须走单次事务命令，不得再逐条删除购物车')
  assert.equal(clearCalls, 2)
  await page.getByRole('button', { name: '关闭设施处理窗口' }).click()
  assert.equal((await state()).undoStack.length, 0, '服务端清空不能留下会恢复已删购物车引用的本地撤销')
  await page.reload({ waitUntil: 'networkidle' })
  current = await state()
  assert.equal(current.cart.some(item => item.id === 'CART-A-1' || item.id === 'CART-A-2'), false, '刷新后清空结果保持一致')
  assert.ok(current.objects.some(object => object.id === 'FB-1'), '刷新后 B 仍保留')
  await page.getByTestId('confirm-all-review').click()
  await page.getByTestId('review-facility-clear-ROOM-A').waitFor({ state: 'detached' })
  const confirmResponse = page.waitForResponse(response => response.url().includes('/spaces/review-confirm-all'))
  await page.getByTestId('review-facility-clear-ROOM-B').click()
  await confirmResponse
  await page.getByTestId('review-facility-dialog').waitFor({ state: 'detached' })
  assert.equal(confirmAllCalls, 1, '最后一个空间清空后自动继续一次复核')
  current = await state()
  assert.equal(current.objects.some(object => object.kind !== 'zone' && ['ROOM-A', 'ROOM-B'].includes(object.zoneId)), false)
  assert.equal(current.cart.some(item => ['ROOM-A', 'ROOM-B'].includes(item.zoneId)), false)
  assert.ok(current.objects.some(object => object.id === 'FO-1'))
  assert.ok(current.cart.some(item => item.id === 'CART-O-1'))

  // 撤回：恢复最近确认快照且不影响其他空间；无快照只能清空，处理后继续复核。
  await seed('STALE')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    delete store.zones.find(zone => zone.id === 'ROOM-A').reviewConfirmation.confirmedGeometry.obstacles
    delete store.zones.find(zone => zone.id === 'ROOM-B').reviewConfirmation.confirmedGeometry
  })
  const beforeRevert = await state()
  await page.getByTestId('confirm-all-review').click()
  await page.getByTestId('review-facility-dialog').waitFor()
  assert.equal(await page.getByTestId('review-facility-revert-ROOM-B').isDisabled(), true, '缺少确认快照时撤回不可用')
  failNextRevertSave = true
  await page.getByTestId('review-facility-revert-ROOM-A').click()
  await page.getByRole('alert').filter({ hasText: '模拟撤回报存失败' }).waitFor()
  assert.equal(await page.getByTestId('review-facility-dialog').isVisible(), true, '撤回报存失败保留弹窗与重试入口')
  assert.equal(confirmAllCalls, 1, '撤回报存失败不得自动继续复核')
  await page.getByTestId('review-facility-revert-ROOM-A').click()
  await page.locator('[data-review-facility-zone="ROOM-A"]').waitFor({ state: 'detached' })
  current = await state()
  const revertedA = current.objects.find(object => object.id === 'ROOM-A')
  assert.deepEqual(revertedA.polygon, beforeRevert.objects.find(object => object.id === 'ROOM-A').reviewConfirmation.confirmedGeometry.polygon)
  assert.equal(revertedA.w, 4000)
  assert.equal(revertedA.zoneType, 'OPEN_OFFICE')
  assert.equal(revertedA.obstacles, undefined, '旧快照缺少 obstacles 时移除新增障碍，而不是保留当前值')
  assert.equal(revertedA.reviewConfirmation.status, 'CONFIRMED', '撤回后由保存响应恢复确认')
  assert.deepEqual(current.objects.find(object => object.id === 'ROOM-B'), beforeRevert.objects.find(object => object.id === 'ROOM-B'), '撤回 A 不影响 B')
  assert.ok(current.objects.some(object => object.id === 'FA-1'), '撤回保留非快照设施')
  assert.ok(current.cart.some(item => item.id === 'CART-A-1'), '撤回不改购物车')
  const secondConfirmResponse = page.waitForResponse(response => response.url().includes('/spaces/review-confirm-all'))
  await page.getByTestId('review-facility-clear-ROOM-B').click()
  await secondConfirmResponse
  assert.equal(confirmAllCalls, 2)
  // 服务端已提交但响应丢失：不能当作未清空而保留旧引用，刷新后以服务端结果为准。
  await seed('STALE')
  await page.getByTestId('confirm-all-review').click()
  await page.getByTestId('review-facility-dialog').waitFor()
  loseNextClearResponse = true
  await page.getByTestId('review-facility-clear-ROOM-A').click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.objects.some(object => object.kind !== 'zone' && object.zoneId === 'ROOM-A') && !store.cart.some(item => item.zoneId === 'ROOM-A')
  })
  assert.equal(await page.getByTestId('review-facility-clear-ROOM-A').count(), 0, '已确认提交后不要求用户重复清空')
  await page.getByRole('button', { name: '关闭设施处理窗口' }).click()
  await page.reload({ waitUntil: 'networkidle' })
  current = await state()
  assert.equal(current.cart.some(item => item.zoneId === 'ROOM-A'), false)
  assert.equal(current.objects.some(object => object.id === 'FA-1'), false)
  assert.ok(current.cart.some(item => item.id === 'CART-B-1'), '其他空间购物车不受影响')

  // 后台自动复核：非空空间不得进入批量或单个 SYSTEM_AUTO，只处理完全为空的空间。
  await seed('STALE')
  autoReviewRequests.length = 0
  const autoBatchCalls = confirmAllCalls
  const emptyAutoReview = page.waitForRequest(request => request.method() === 'POST' && request.url().includes('/spaces/EMPTY/review-confirm'))
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.pendingAutoConfirmAll = true
    store.schedulePersist()
  })
  await emptyAutoReview
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.pendingAutoConfirmAll && store.pendingAutoConfirmZoneIds.length === 0
  })
  assert.equal(confirmAllCalls, autoBatchCalls, '有待复核非空空间时不得调用批量自动复核')
  assert.deepEqual(autoReviewRequests, [{ zoneId: 'EMPTY', confirmSource: 'SYSTEM_AUTO' }], '后台只自动复核空空间')
  current = await state()
  assert.equal(current.objects.find(zone => zone.id === 'EMPTY').reviewConfirmation.status, 'CONFIRMED')
  assert.ok(current.objects.filter(zone => ['ROOM-A', 'ROOM-B'].includes(zone.id))
    .every(zone => zone.reviewConfirmation.status === 'STALE'), '非空空间保持待人工复核')

  // 纯平移不拦截；边框/面积改变且空间有内容时才进入设施处理门禁。
  await seed('CONFIRMED')
  autoReviewRequests.length = 0
  await page.evaluate(fields => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    for (const id of ['ROOM-A', 'ROOM-B']) {
      const zone = store.zones.find(item => item.id === id)
      zone.reviewConfirmation.confirmedGeometry = Object.fromEntries(fields.filter(key => zone[key] !== undefined).map(key => [key, zone[key]]))
      zone.reviewConfirmation.status = 'CONFIRMED'
    }
  }, snapshotFields)
  const moveSaved = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/canvas'))
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.moveObject('ROOM-A', 1200, 600)
  })
  await moveSaved
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').waitForFloorSync('OFFICE-PROJECT-001'))
  current = await state()
  assert.equal(current.objects.find(zone => zone.id === 'ROOM-A').reviewConfirmation.status, 'CONFIRMED', '含家具设施的空间纯平移后仍保持确认')
  assert.equal(autoReviewRequests.filter(item => item.zoneId === 'ROOM-A').length, 0, '纯平移不触发新的自动复核')
  const movedReviewResponse = page.waitForResponse(response => response.url().includes('/spaces/review-confirm-all'))
  await page.getByTestId('confirm-all-review').click()
  const movedReview = await movedReviewResponse
  await page.waitForFunction(() => !document.querySelector('[data-testid="confirm-all-review"]')?.disabled)
  assert.equal(await page.getByTestId('review-facility-dialog').count(), 0, '纯平移不弹设施处理窗口')
  const movedReviewBody = await movedReview.json()
  assert.ok(movedReviewBody.data.alreadyConfirmed.some(item => item.spaceId === 'ROOM-A'), '平移空间沿用已有有效凭据')

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.updateZonePolygon('ROOM-A', [[1200, 600], [6700, 600], [6700, 4600], [1200, 4600]])
  })
  await page.getByTestId('confirm-all-review').click()
  await page.getByTestId('review-facility-dialog').waitFor()
  assert.deepEqual(await page.locator('[data-review-facility-zone]').evaluateAll(rows => rows.map(row => row.dataset.reviewFacilityZone)), ['ROOM-A'], '边框和面积变化后仅拦截有内容的变更空间')
  current = await state()
  assert.equal(current.objects.find(zone => zone.id === 'ROOM-A').reviewConfirmation.status, 'STALE')
  assert.deepEqual(errors, [])
  console.log('e2e-space-review-facilities: all cases passed; screenshots in ' + outDir)
} finally {
  if (browser) await browser.close()
  app.kill()
}
