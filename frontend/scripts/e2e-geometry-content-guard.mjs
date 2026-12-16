import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm } from './helpers/review-confirm-mock.mjs'

// 空间边框/面积修改拦截回归（模拟 API + 独立预览服务）：
// 有结构类对象的空间在改宽深、旋转、删顶点、重描、尺寸校准、柱形剔除时先弹窗，
// 逐空间选择「撤销」（保持原几何与对象）或「清空」（应用修改并清空结构类对象）。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})

const projectId = 'GUARD-PROJECT'
const floorId = 'GUARD-FLOOR'
const floorSource = (() => {
  const preview = '<svg xmlns="http://www.w3.org/2000/svg" width="10000" height="7000" viewBox="-500 -500 10000 7000"><rect x="-500" y="-500" width="10000" height="7000" fill="white"/><path d="M0 0H9000V6000H0Z M3000 0V6000 M6000 0V6000" fill="none" stroke="black" stroke-width="40"/></svg>'
  return {
    analysisId: 'GUARD-FLOOR-PLAN', status: 'awaiting_confirm', sourceName: '拦截回归底图.png', inputMode: 'image', geometrySource: 'ai_vision',
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from(preview).toString('base64'),
    previewBounds: { minX: -500, minY: -500, maxX: 9500, maxY: 6500 },
    drawingBounds: { minX: 0, minY: 0, maxX: 9000, maxY: 6000 },
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    rooms: [
      { roomId: 'G-A', label: '空间A', roomType: 'MEETING_ROOM', polygon: [[0, 0], [3000, 0], [3000, 6000], [0, 6000]], widthMm: 3000, depthMm: 6000, geometrySource: 'ai_vision' },
      { roomId: 'G-B', label: '空间B', roomType: 'OPEN_OFFICE', polygon: [[3000, 0], [6000, 0], [6000, 6000], [3000, 6000]], widthMm: 3000, depthMm: 6000, geometrySource: 'ai_vision' },
      { roomId: 'G-C', label: '空间C', roomType: 'OPEN_OFFICE', polygon: [[6000, 0], [9000, 0], [9000, 6000], [6000, 6000]], widthMm: 3000, depthMm: 6000, geometrySource: 'ai_vision' },
    ],
  }
})()

const OBSTACLE_KINDS = ['DOOR_CLEARANCE', 'WINDOW', 'NO_PLACEMENT', 'COLUMN', 'SHAFT', 'OTHER']
function obstacle(zoneId, kind, index, x, y = -500) {
  const width = kind === 'DOOR_CLEARANCE' ? 400 : 300
  const outer = kind === 'DOOR_CLEARANCE'
    ? [[x, 0], [x + width, 0], [x + width, -300], [x, -300]]
    : [[x, y], [x + width, y], [x + width, y - 300], [x, y - 300]]
  return {
    obstacleId: zoneId + '-OB-' + index, spaceId: zoneId, kind, excludesFloorArea: false, source: 'MANUAL',
    geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer, outerVertexIds: [], holes: [], holeVertexIds: [] },
  }
}
function region(zoneId, x, y = -1000) {
  return {
    regionId: zoneId + '-REGION', spaceId: zoneId, name: '泡泡图 1', shape: 'ellipse',
    polygonMm: [[x, y], [x + 1000, y], [x + 1000, y - 800], [x, y - 800]],
    ellipseBoundsMm: [[x, y], [x + 1000, y], [x + 1000, y - 800], [x, y - 800]],
    isPrimary: true, visible: true, enabled: true, wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 700 }],
  }
}
function facility(zoneId, x, y = -1500) {
  return {
    facilityId: zoneId + '-FAC', kind: 'POWER_OUTLET', spaceId: zoneId, shape: 'polygon',
    pointsMm: [[x, y], [x + 150, y], [x + 150, y - 150], [x, y - 150]], visible: true,
  }
}
function preferences(x = 2000) {
  return {
    strategy: 'template', targetSeats: 0, includeChairs: false, resizeMeetingTable: false, seatClearanceMm: 560,
    channels: [{ id: 'CH-' + x, orientation: 'vertical', offsetMm: x, widthMm: 600, startMm: 500, endMm: 2500 }],
  }
}
function savedRoom(id, name, x, width = 4000, depth = 3000) {
  return {
    id, name, kind: 'zone', zoneType: 'OPEN_OFFICE', evidenceKind: 'MANUAL', reviewUnit: 'mm',
    polygon: [[x, 0], [x + width, 0], [x + width, depth], [x, depth]],
    x, y: 0, w: width, h: depth, confirmed: true,
    reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' },
  }
}
function furniture(id, zoneId, x, y, options = {}) {
  return {
    id, kind: 'furniture', zoneId, x, y, w: 1000, h: 600, rotation: 0, label: '办公桌',
    furnitureTemplateId: 'desk-straight', layoutConfirmed: true, ...options,
  }
}
function selection(productId, lineId) {
  return { productId, variantId: productId + '-V', cartLineId: lineId, sourceCanvasRevision: 1 }
}
function cartDto(lineId, productId, qty, zoneId, zoneName) {
  return { lineId, projectId: floorId, productId, zoneId, zoneName, qty }
}
function richZoneContent(zone, productId, lineId, noteId) {
  zone.obstacles = OBSTACLE_KINDS.map((kind, index) => obstacle(zone.id, kind, index, 400 + index * 450))
  zone.obstacles[0] = obstacle(zone.id, 'DOOR_CLEARANCE', 0, 500)
  zone.layoutRegions = [region(zone.id, 1000, -1000)]
  zone.facilities = [facility(zone.id, 1500, -1500)]
  zone.layoutPreferences = preferences(2000)
  zone.measureLinks = [{ id: zone.id + '-ML', fromKind: 'point', fromId: 'p', fromPoint: [500, 500], toKind: 'wall', toId: 'w' }]
  return {
    objects: [
      furniture('F-' + zone.id, zone.id, zone.x + 1200, 1000, { productId, productSelection: selection(productId, lineId) }),
      { id: 'N-' + zone.id, kind: 'note', zoneId: zone.id, x: zone.x + 400, y: 400, text: '保留批注' },
      { id: 'AR-' + zone.id, kind: 'arrow', zoneId: zone.id, x: zone.x + 300, y: 300, x2: zone.x + 500, y2: 500 },
      { id: 'REF-' + zone.id, kind: 'reference', zoneId: zone.id, x: zone.x + 200, y: 200, caption: '参考图' },
    ],
    cart: [cartDto(lineId, productId, 1, zone.id, zone.name)],
  }
}

let canvas = null
let serverCart = []
let revisionSeq = 100
function setServerCanvas(state) {
  canvas = {
    projectId: floorId, revision: ++revisionSeq, mode: 'overview', designZoneId: null, files: [], blank: false,
    objects: state.objects || [], schemeToken: null,
  }
  serverCart = (state.cart || []).map(row => ({ ...row }))
}

let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({
    json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'DEALER' } },
  }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const request = route.request()
    const path = new URL(request.url()).pathname
    const ok = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') {
      return ok([{
        projectId, name: '空间边框拦截回归',
        leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
        floors: [{ projectId, floorId, name: '一层', sortOrder: 1 }],
      }])
    }
    if (path === '/api/v1/floor-plan/' + floorSource.analysisId) return ok(floorSource)
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON()
        canvas = { ...canvas, ...body, projectId: floorId, mode: body.mode || 'overview', designZoneId: body.designZoneId ?? null }
      }
      return ok(canvas)
    }
    const cartMatch = path.match(/\/api\/v1\/office\/projects\/[^/]+\/cart(?:\/([^/]+))?$/)
    if (cartMatch) {
      const lineId = cartMatch[1] ? decodeURIComponent(cartMatch[1]) : null
      if (request.method() === 'GET') return ok(serverCart)
      if (request.method() === 'DELETE') {
        serverCart = serverCart.filter(row => row.lineId !== lineId)
        return ok(null)
      }
      if (request.method() === 'PUT') {
        const qty = Number(new URL(request.url()).searchParams.get('qty'))
        const row = serverCart.find(item => item.lineId === lineId)
        if (row) row.qty = qty
        return ok(row || null)
      }
      if (request.method() === 'POST') {
        const body = request.postDataJSON()
        const row = {
          lineId: body.lineId || body.lineId || 'line-' + Date.now(), projectId: floorId,
          productId: body.productId, zoneId: body.zoneId, zoneName: body.zoneName, qty: body.qty,
        }
        const index = serverCart.findIndex(item => item.lineId === row.lineId)
        if (index >= 0) serverCart[index] = row
        else serverCart.push(row)
        return ok(row)
      }
    }
    if (path.includes('/review-confirm')) return ok({ spaceId: '', status: 'CONFIRMED', confirmSource: 'SYSTEM_AUTO', canvasRevision: canvas?.revision || 1 })
    return ok([])
  })

  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })

  const state = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({
      objects: store.objects,
      zones: store.zones,
      cart: store.cart,
      undoCount: store.undoStack.length,
      redoCount: store.redoStack.length,
    }))
  })
  const zoneOf = (snap, id) => snap.zones.find(zone => zone.id === id)
  const furnitureOf = (snap, zoneId) => snap.objects.filter(object => object.kind === 'furniture' && object.zoneId === zoneId)
  const choose = name => page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + name, exact: true }).click()
  const dialog = () => page.getByTestId('geometry-guard-dialog')
  async function waitDialog() {
    await dialog().waitFor()
    await page.getByTestId('geometry-guard-row').first().waitFor()
  }
  async function dialogGone() {
    await dialog().waitFor({ state: 'detached' })
  }
  async function openSavedScenario(stateFactory) {
    setServerCanvas(stateFactory())
    await page.evaluate(() => localStorage.clear())
    await page.goto(baseUrl + '/canvas?floorId=' + floorId, { waitUntil: 'networkidle' })
    await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
    await page.locator('[data-review-space-id]').first().waitFor()
  }
  async function openFloorScenario() {
    setServerCanvas({ objects: [], cart: [] })
    await page.evaluate(() => localStorage.clear())
    await page.goto(baseUrl + '/canvas?floorId=' + floorId, { waitUntil: 'networkidle' })
    await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
    await page.goto(baseUrl + '/canvas?floorId=' + floorId + '&analysisId=' + floorSource.analysisId, { waitUntil: 'networkidle' })
    await page.locator('[data-review-space-id="G-A"]').waitFor()
  }
  async function injectFloorContent() {
    await page.evaluate(() => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      const zoneA = store.zones.find(zone => zone.id === 'G-A')
      const zoneB = store.zones.find(zone => zone.id === 'G-B')
      zoneA.obstacles = [{
        obstacleId: 'G-A-OB', spaceId: 'G-A', kind: 'NO_PLACEMENT', excludesFloorArea: false, source: 'MANUAL',
        geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[500, -500], [800, -500], [800, -800], [500, -800]], outerVertexIds: [], holes: [], holeVertexIds: [] },
      }]
      zoneA.layoutRegions = [{
        regionId: 'G-A-REGION', spaceId: 'G-A', name: '泡泡区', shape: 'ellipse',
        polygonMm: [[1000, -1000], [2000, -1000], [2000, -1800], [1000, -1800]],
        ellipseBoundsMm: [[1000, -1000], [2000, -1000], [2000, -1800], [1000, -1800]],
        isPrimary: true, visible: true, enabled: true, wallOffsetsMm: [],
      }]
      zoneA.facilities = [{
        facilityId: 'G-A-FAC', kind: 'POWER_OUTLET', spaceId: 'G-A', shape: 'polygon',
        pointsMm: [[1200, -1200], [1350, -1200], [1350, -1350], [1200, -1350]], visible: true,
      }]
      zoneA.layoutPreferences = { strategy: 'template', targetSeats: 0, includeChairs: false, resizeMeetingTable: false, seatClearanceMm: 560, channels: [
        { id: 'G-A-CH', orientation: 'vertical', offsetMm: 1500, widthMm: 600, startMm: 500, endMm: 4500 },
      ] }
      zoneA.measureLinks = [{ id: 'G-A-LINK', fromKind: 'point', fromId: 'p', fromPoint: [500, 500], toKind: 'wall', toId: 'w' }]
      zoneB.obstacles = [{
        obstacleId: 'G-B-OB', spaceId: 'G-B', kind: 'NO_PLACEMENT', excludesFloorArea: false, source: 'MANUAL',
        geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[3500, -500], [3800, -500], [3800, -800], [3500, -800]], outerVertexIds: [], holes: [], holeVertexIds: [] },
      }]
      store.objects.push(
        { id: 'G-FURN-A', kind: 'furniture', zoneId: 'G-A', x: 1200, y: 1200, w: 1000, h: 600, rotation: 0, label: '桌', productId: 'P-GA', productSelection: { productId: 'P-GA', variantId: 'V-GA', cartLineId: 'L-GA', sourceCanvasRevision: 1 }, layoutConfirmed: true },
        { id: 'G-FURN-B', kind: 'furniture', zoneId: 'G-B', x: 3500, y: 1200, w: 1000, h: 600, rotation: 0, label: '桌', productId: 'P-GB', productSelection: { productId: 'P-GB', variantId: 'V-GB', cartLineId: 'L-GB', sourceCanvasRevision: 1 }, layoutConfirmed: true },
        { id: 'G-NOTE-A', kind: 'note', zoneId: 'G-A', x: 700, y: 700, text: '保留批注A' },
        { id: 'G-NOTE-B', kind: 'note', zoneId: 'G-B', x: 3700, y: 700, text: '保留批注B' },
      )
      store.cart.push(
        { id: 'L-GA', projectId: 'GUARD-FLOOR', zoneId: 'G-A', zoneName: '空间A', productId: 'P-GA', qty: 1 },
        { id: 'L-GB', projectId: 'GUARD-FLOOR', zoneId: 'G-B', zoneName: '空间B', productId: 'P-GB', qty: 1 },
      )
    })
  }
  async function sourceScreenPoint(point) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.locator('[data-layer="underlay"]').evaluate((group, pt) => {
      const transformed = new DOMPoint(pt[0], pt[1]).matrixTransform(group.getScreenCTM())
      return { x: transformed.x, y: transformed.y }
    }, point)
  }
  async function worldToClient(x, y) {
    const zone = (await state()).zones.find(zone => zone.id === 'A')
    const path = page.getByRole('img', { name: '空间核对画布', exact: true }).locator('[data-layer="design"] [data-space-id="A"] path').first()
    const bounds = await path.boundingBox()
    return { x: bounds.x + bounds.width * (x - zone.x) / zone.w, y: bounds.y + bounds.height * (y - zone.y) / zone.h }
  }

  // 1. 数值宽深修改：弹窗明细、Esc 取消、撤销、清空；批注/参考图/测距保留，其他空间与共享购物车同步。
  {
    const roomA = savedRoom('A', '空间A', 0)
    const roomB = savedRoom('B', '空间B', 5000)
    const roomC = savedRoom('C', '空间C', 10000)
    const contentA = richZoneContent(roomA, 'P-A', 'L-A', 'N-A')
    contentA.cart.push(cartDto('L-SHARED', 'P-1', 2, 'A', '空间A'), cartDto('L-MANUAL', 'P-M', 2, 'A', '空间A'))
    const contentB = richZoneContent(roomB, 'P-B', 'L-B', 'N-B')
    contentB.cart.push(cartDto('L-SHARED', 'P-1', 2, 'A', '空间A')) // 会被去重后按保留家具拆分；下方直接构造标准共享行
    // 用共享行指向 A 与 B 的家具，替换重复构造。
    const sharedObjects = [
      { id: 'F-SHARED-A', kind: 'furniture', zoneId: 'A', x: 1200, y: 1800, w: 1000, h: 600, rotation: 0, label: '共享商品桌', productId: 'P-1', productSelection: selection('P-1', 'L-SHARED'), layoutConfirmed: true },
      { id: 'F-SHARED-B', kind: 'furniture', zoneId: 'B', x: 6200, y: 1800, w: 1000, h: 600, rotation: 0, label: '共享商品桌', productId: 'P-1', productSelection: selection('P-1', 'L-SHARED'), layoutConfirmed: true },
    ]
    await openSavedScenario(() => ({
      objects: [
        roomA, roomB, roomC,
        ...contentA.objects, ...sharedObjects,
        ...contentB.objects,
      ],
      cart: [
        cartDto('L-SHARED', 'P-1', 2, 'A', '空间A'),
        cartDto('L-A', 'P-A', 1, 'A', '空间A'),
        cartDto('L-B', 'P-B', 1, 'B', '空间B'),
        cartDto('L-MANUAL', 'P-M', 2, 'A', '空间A'),
      ],
    }))
    await choose('空间A')
    const baseline = await state()
    const beforeA = zoneOf(baseline, 'A')
    const beforeUndo = baseline.undoCount
    assert.equal(furnitureOf(baseline, 'A').length, 2)

    // 打开数值宽深编辑，弹窗展示空间内容明细。
    await page.locator('.space-label-editable').click()
    const form = page.locator('[data-testid="label-inline"]')
    await form.waitFor()
    await form.getByLabel('画布空间宽度（毫米）').fill('3500')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '单空间修改只列出该空间一行')
    assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), 'A')
    const contentText = await page.getByTestId('geometry-guard-content-A').innerText()
    for (const expected of ['家具 2 件', '已选商品 2 件', '门洞 1', '窗 1', '禁放区 1', '柱 1', '井道 1', '其他障碍 1', '泡泡区 1', '通道 1', '设施 1', '购物车 3 行']) {
      assert.ok(contentText.includes(expected), `弹窗明细缺少「${expected}」: ${contentText}`)
    }
    let current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, beforeA.polygon, '弹窗决策前不改动空间几何')
    assert.equal(furnitureOf(current, 'A').length, 2)
    assert.equal(current.undoCount, beforeUndo)

    // Esc 关闭弹窗 = 取消本次操作，几何/对象/历史保持。
    await page.keyboard.press('Escape')
    await dialogGone()
    current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, beforeA.polygon)
    assert.equal(current.undoCount, beforeUndo)
    assert.equal(await form.isVisible(), true, '取消弹窗后保留尚未保存的尺寸编辑，可继续调整')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()

    // 撤销：不接受尺寸修改且保留对象，不产生历史记录。
    await page.getByTestId('geometry-guard-undo-A').click()
    await dialogGone()
    current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, beforeA.polygon, '撤销保持原边框')
    assert.deepEqual(zoneOf(current, 'A').obstacles, beforeA.obstacles, '撤销保留障碍')
    assert.equal(furnitureOf(current, 'A').length, 2, '撤销保留家具')
    assert.equal(current.cart.length, 4, '撤销保留购物车')
    assert.equal(current.undoCount, beforeUndo, '撤销不新增历史')

    // 清空：应用新尺寸并清空该空间结构类对象。
    await page.locator('.space-label-editable').click()
    await form.waitFor()
    await form.getByLabel('画布空间宽度（毫米）').fill('3500')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    await page.getByTestId('geometry-guard-clear-A').click()
    await dialogGone()
    await page.waitForTimeout(150)
    current = await state()
    const afterA = zoneOf(current, 'A')
    const xs = afterA.polygon.map(point => point[0])
    assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 3500) < 0.01, '清空后应用新宽度')
    assert.equal(afterA.actualWidthMm, 3500)
    assert.deepEqual(afterA.obstacles, [])
    assert.deepEqual(afterA.layoutRegions, [])
    assert.deepEqual(afterA.facilities, [])
    assert.equal(afterA.layoutPreferences.channels, undefined)
    assert.equal(afterA.layoutPreferences.strategy, 'template', '其余排版偏好保留')
    assert.deepEqual(afterA.measureLinks, beforeA.measureLinks, '测距连线保留')
    assert.equal(furnitureOf(current, 'A').length, 0, 'A 空间家具已清空')
    assert.ok(current.objects.some(object => object.id === 'N-A' && object.zoneId === 'A'), '批注保留')
    assert.ok(current.objects.some(object => object.id === 'AR-A' && object.zoneId === 'A'), '箭头保留')
    assert.ok(current.objects.some(object => object.id === 'REF-A' && object.zoneId === 'A'), '参考图保留')
    assert.equal(furnitureOf(current, 'B').length, 2, 'B 空间家具不受影响')
    const afterB = zoneOf(current, 'B')
    const beforeB = zoneOf(baseline, 'B')
    assert.deepEqual(afterB.polygon, beforeB.polygon, 'B 空间几何不变')
    assert.deepEqual(afterB.obstacles, beforeB.obstacles, 'B 空间障碍不变')
    assert.deepEqual(afterB.layoutPreferences, beforeB.layoutPreferences, 'B 空间通道偏好不变')
    assert.deepEqual(current.cart.map(row => [row.id, row.zoneId, row.qty]), [
      ['L-SHARED', 'B', 1],
      ['L-B', 'B', 1],
    ], '共享购物车行按保留空间扣减改挂，A 自有及手动行删除，B 行保留')
    const sharedB = furnitureOf(current, 'B').find(item => item.id === 'F-SHARED-B')
    assert.equal(sharedB.productSelection.cartLineId, 'L-SHARED', '保留家具购物车行引用有效')
    assert.equal(await page.locator('.review-room-item.selected .review-room-name').innerText(), '空间A')
  }

  // 2. 旋转与删除顶点：拦截、撤销保留对象、清空应用并清空。
  {
    const roomA = savedRoom('A', '空间A', 0)
    const content = richZoneContent(roomA, 'P-A', 'L-A', 'N-A')
    await openSavedScenario(() => ({ objects: [roomA, ...content.objects], cart: content.cart }))
    await choose('空间A')
    const baseline = await state()
    const beforePolygon = zoneOf(baseline, 'A').polygon
    const beforeUndo = baseline.undoCount

    await page.getByTestId('rotate-90').click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), 'A')
    await page.getByTestId('geometry-guard-undo-A').click()
    await dialogGone()
    let current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, beforePolygon, '撤销旋转保持原轮廓')
    assert.deepEqual(zoneOf(current, 'A').obstacles, zoneOf(baseline, 'A').obstacles)
    assert.equal(furnitureOf(current, 'A').length, 1)
    assert.equal(current.undoCount, beforeUndo)

    await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
    await page.getByTestId('edit-bar').waitFor()
    await page.locator('[data-vertex-id="A-V-1"]').click()
    await page.getByRole('button', { name: '删除顶点', exact: true }).click()
    await waitDialog()
    await page.getByTestId('geometry-guard-undo-A').click()
    await dialogGone()
    current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, beforePolygon, '撤销删除顶点保持顶点与轮廓')
    assert.equal(furnitureOf(current, 'A').length, 1)
    await page.getByTestId('cancel-edit').click()
    await page.getByTestId('edit-bar').waitFor({ state: 'detached' })

    await page.getByTestId('rotate-90').click()
    await waitDialog()
    await page.getByTestId('geometry-guard-clear-A').click()
    await dialogGone()
    await page.waitForTimeout(150)
    current = await state()
    const after = zoneOf(current, 'A')
    assert.notDeepEqual(after.polygon, beforePolygon, '清空后应用旋转轮廓')
    assert.ok(Math.abs(after.actualWidthMm - 3000) < 0.01 && Math.abs(after.actualDepthMm - 4000) < 0.01, '旋转后宽深互换')
    assert.deepEqual(after.obstacles, [])
    assert.deepEqual(after.layoutRegions, [])
    assert.deepEqual(after.facilities, [])
    assert.equal(after.layoutPreferences.channels, undefined)
    assert.equal(furnitureOf(current, 'A').length, 0)
    assert.deepEqual(current.cart, [], '清空后对应购物车行移除')
    assert.ok(current.objects.some(object => object.id === 'N-A'), '旋转清空后批注保留')
    assert.ok(current.objects.some(object => object.id === 'REF-A'), '旋转清空后参考图保留')
  }

  // 3. 柱形剔除：两个有内容空间各一行，独立「撤销/清空」；全部决定后一次提交。
  {
    const roomA = savedRoom('A', '空间A', 0)
    const roomB = savedRoom('B', '空间B', 4000)
    const contentA = richZoneContent(roomA, 'P-A', 'L-A', 'N-A')
    const contentB = richZoneContent(roomB, 'P-B', 'L-B', 'N-B')
    await openSavedScenario(() => ({
      objects: [roomA, roomB, ...contentA.objects, ...contentB.objects],
      cart: [...contentA.cart, ...contentB.cart],
    }))
    const baseline = await state()
    await page.getByTestId('tool-subtract').click()
    for (const [x, y] of [[3900, 500], [4300, 500], [4300, 1200], [3900, 1200]]) {
      const point = await worldToClient(x, y)
      await page.mouse.click(point.x, point.y)
    }
    await page.keyboard.press('Enter')
    await page.getByTestId('apply-column-cutout').click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 2, '柱形跨共享墙时列出两个受影响空间')
    assert.equal(await page.getByTestId('geometry-guard-row').nth(0).getAttribute('data-zone-id'), 'A')
    assert.equal(await page.getByTestId('geometry-guard-row').nth(1).getAttribute('data-zone-id'), 'B')
    await page.getByTestId('geometry-guard-undo-A').click()
    assert.equal(await dialog().isVisible(), true, '多行决定未完成时弹窗保持')
    assert.ok((await page.getByTestId('geometry-guard-row').nth(0).innerText()).includes('已撤销'))
    assert.equal(await page.getByTestId('geometry-guard-undo-A').isDisabled(), true)
    let current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, zoneOf(baseline, 'A').polygon, '全部决定前不提交任何空间几何')
    await page.getByTestId('geometry-guard-clear-B').click()
    await dialogGone()
    await page.waitForTimeout(150)
    current = await state()
    const afterA = zoneOf(current, 'A')
    const afterB = zoneOf(current, 'B')
    assert.deepEqual(afterA.polygon, zoneOf(baseline, 'A').polygon, '撤销行保持原轮廓')
    assert.equal(furnitureOf(current, 'A').length, 1, '撤销行保留家具')
    assert.deepEqual(afterA.obstacles, zoneOf(baseline, 'A').obstacles, '撤销行保留障碍')
    assert.notDeepEqual(afterB.polygon, zoneOf(baseline, 'B').polygon, '清空行应用柱形剔除')
    assert.equal(furnitureOf(current, 'B').length, 0, '清空行移除家具')
    assert.deepEqual(afterB.obstacles, [])
    assert.deepEqual(afterB.layoutRegions, [])
    assert.deepEqual(afterB.facilities, [])
    assert.equal(afterB.layoutPreferences.channels, undefined)
    assert.ok(current.objects.some(object => object.id === 'N-A'), '撤销行批注保留')
    assert.ok(current.objects.some(object => object.id === 'N-B'), '清空行批注保留')
    assert.deepEqual(current.cart.map(row => [row.id, row.zoneId, row.qty]), [
      ['L-A', 'A', 1],
    ], '仅清空空间 B 的购物车行被移除')
  }

  // 4. 底图重描轮廓：有对象空间保存时弹窗，撤销保留对象与轮廓，清空应用新轮廓并清空结构对象。
  {
    await openFloorScenario()
    await injectFloorContent()
    await choose('空间A')
    const baseline = await state()
    const beforeA = zoneOf(baseline, 'G-A')
    await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
    await page.getByTestId('edit-bar').waitFor()
    await page.getByRole('button', { name: '沿墙重描轮廓', exact: true }).click()
    for (const point of [[500, 500], [2500, 500], [2500, 5500], [500, 5500]]) {
      const screen = await sourceScreenPoint(point)
      await page.mouse.click(screen.x, screen.y)
    }
    await page.getByRole('button', { name: '保存轮廓', exact: true }).click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 1)
    await page.getByTestId('geometry-guard-undo-G-A').click()
    await dialogGone()
    let current = await state()
    assert.deepEqual(zoneOf(current, 'G-A').polygon, beforeA.polygon, '撤销重描保持原轮廓')
    assert.deepEqual(zoneOf(current, 'G-A').obstacles, beforeA.obstacles)
    assert.equal(furnitureOf(current, 'G-A').length, 1, '撤销重描保留家具')
    await page.getByRole('button', { name: '保存轮廓', exact: true }).click()
    await waitDialog()
    await page.getByTestId('geometry-guard-clear-G-A').click()
    await dialogGone()
    await page.waitForTimeout(150)
    current = await state()
    const afterA = zoneOf(current, 'G-A')
    assert.notDeepEqual(afterA.polygon, beforeA.polygon, '清空后应用重描轮廓')
    assert.ok(afterA.polygon.length === 4)
    assert.deepEqual(afterA.obstacles, [])
    assert.deepEqual(afterA.layoutRegions, [])
    assert.deepEqual(afterA.facilities, [])
    assert.equal(afterA.layoutPreferences.channels, undefined)
    assert.deepEqual(afterA.measureLinks, beforeA.measureLinks, '重描清空后测距保留')
    assert.equal(furnitureOf(current, 'G-A').length, 0)
    assert.ok(current.objects.some(object => object.id === 'G-NOTE-A'), '重描清空后批注保留')
    assert.equal(furnitureOf(current, 'G-B').length, 1, '未参与重描的其他空间保留')
    assert.equal(current.cart.some(row => row.id === 'L-GA'), false, '重描清空后对应购物车行移除')
    assert.equal(current.cart.some(row => row.id === 'L-GB'), true, '其他空间购物车行保留')
  }

  // 5. 尺寸校准：两个有内容空间各一行独立决定，无内容空间自动跟随缩放。
  {
    await openFloorScenario()
    await injectFloorContent()
    const baseline = await state()
    const before = Object.fromEntries(['G-A', 'G-B', 'G-C'].map(id => [id, zoneOf(baseline, id).polygon]))
    await page.getByRole('button', { name: '尺寸校准', exact: true }).click()
    await page.getByTestId('calibration-bar').waitFor()
    for (const point of [[500, 500], [1500, 500]]) {
      const screen = await sourceScreenPoint(point)
      await page.mouse.click(screen.x, screen.y)
    }
    await page.getByTestId('calibration-form').waitFor()
    await page.getByLabel('校准参考长度（毫米）').fill('2000')
    await page.getByRole('button', { name: '应用校准', exact: true }).click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 2, '校准弹窗仅列出有结构内容的两个空间')
    assert.equal(await page.getByTestId('geometry-guard-row').nth(0).getAttribute('data-zone-id'), 'G-A')
    assert.equal(await page.getByTestId('geometry-guard-row').nth(1).getAttribute('data-zone-id'), 'G-B')
    await page.getByTestId('geometry-guard-undo-G-A').click()
    assert.equal(await dialog().isVisible(), true)
    const during = await state()
    assert.deepEqual(zoneOf(during, 'G-B').polygon, before['G-B'], '全部决定前不应用校准缩放')
    await page.getByTestId('geometry-guard-clear-G-B').click()
    await dialogGone()
    await page.waitForTimeout(200)
    const current = await state()
    assert.deepEqual(zoneOf(current, 'G-A').polygon, before['G-A'], '撤销行保持原几何与面积')
    assert.equal(furnitureOf(current, 'G-A').length, 1, '撤销行保留家具')
    assert.deepEqual(zoneOf(current, 'G-A').obstacles, zoneOf(baseline, 'G-A').obstacles, '撤销行保留障碍')
    assert.ok(current.cart.some(row => row.id === 'L-GA'), '撤销行购物车行保留')
    const afterB = zoneOf(current, 'G-B')
    zoneOf(baseline, 'G-B').polygon.forEach(([x, y], index) => {
      assert.ok(Math.abs(afterB.polygon[index][0] - x * 2) < 0.01 && Math.abs(afterB.polygon[index][1] - y * 2) < 0.01, '清空行按校准比例缩放')
    })
    assert.deepEqual(afterB.obstacles, [])
    assert.equal(furnitureOf(current, 'G-B').length, 0)
    assert.ok(current.objects.some(object => object.id === 'G-NOTE-B'), '清空行批注保留')
    assert.equal(current.cart.some(row => row.id === 'L-GB'), false, '清空行购物车行移除')
    const afterC = zoneOf(current, 'G-C')
    before['G-C'].forEach(([x, y], index) => {
      assert.ok(Math.abs(afterC.polygon[index][0] - x * 2) < 0.01 && Math.abs(afterC.polygon[index][1] - y * 2) < 0.01, '无内容空间自动校准')
    })
  }

  assert.deepEqual(pageErrors, [], '拦截流程无页面异常')
  console.log('geometry content guard e2e passed')
} finally {
  await browser?.close()
  app.kill()
}
