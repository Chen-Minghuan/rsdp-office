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
const otherFloorId = 'GUARD-OTHER-FLOOR'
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
let activeFloorSource = floorSource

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
let failNextCartTransaction = false
const cartTransactions = []
function setServerCanvas(state) {
  canvas = {
    projectId: floorId, revision: ++revisionSeq, mode: 'overview', designZoneId: null, files: state.files || [], blank: false,
    objects: state.objects || [], schemeToken: 'scheme-' + revisionSeq,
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
        floors: [
          { projectId, floorId, name: '一层', sortOrder: 1 },
          { projectId, floorId: otherFloorId, name: '二层', sortOrder: 2 },
        ],
      }])
    }
    if (path === '/api/v1/floor-plan/' + floorSource.analysisId) return ok(activeFloorSource)
    if (path.endsWith('/canvas/cart-transaction') && request.method() === 'PUT') {
      const body = request.postDataJSON()
      cartTransactions.push(body)
      if (failNextCartTransaction) {
        failNextCartTransaction = false
        return route.fulfill({ status: 500, json: { code: 500, message: '模拟事务保存失败' } })
      }
      const cartIdentity = rows => rows.map(({ lineId, productId, qty, zoneId, zoneName }) => ({ lineId, productId, qty, zoneId, zoneName }))
      assert.deepEqual(cartIdentity(body.previousCart), cartIdentity(serverCart), '事务提交前的购物车必须与服务端一致')
      canvas = { ...body.canvas, projectId: floorId, schemeToken: 'scheme-' + body.canvas.revision }
      serverCart = body.cart.map(row => ({ ...row, projectId: floorId }))
      return ok({ canvas, cart: serverCart })
    }
    if (path === `/api/v1/office/projects/${otherFloorId}/canvas`) {
      return ok({ projectId: otherFloorId, objects: [], files: [], revision: 1, blank: true, mode: 'overview', designZoneId: null, schemeToken: 'other' })
    }
    if (path === `/api/v1/office/projects/${otherFloorId}/cart`) return ok([])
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
      files: store.files,
      floorPlan: store.floorPlan,
      syncError: store.syncError,
      revision: store.canvasRevision,
      undoCount: store.undoStack.length,
      redoCount: store.redoStack.length,
    }))
  })
  const zoneOf = (snap, id) => snap.zones.find(zone => zone.id === id)
  const furnitureOf = (snap, zoneId) => snap.objects.filter(object => object.kind === 'furniture' && object.zoneId === zoneId)
  const choose = name => page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + name, exact: true }).click()
  async function openLabelEditor() {
    const editor = page.locator('[data-layer="contour-editor"]')
    if (!(await editor.isVisible())) await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
    await page.locator('.space-label-editable').click()
  }
  const dialog = () => page.getByTestId('geometry-guard-dialog')
  async function waitDialog() {
    await dialog().waitFor()
    await page.getByTestId('geometry-guard-row').first().waitFor()
  }
  async function dialogGone() {
    await dialog().waitFor({ state: 'detached' })
  }
  async function transact(action) {
    const response = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
    await action()
    await response
    await page.waitForFunction(() => !document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasCartBusy)
  }
  async function clearZone(zoneId) {
    await transact(() => page.getByTestId('geometry-guard-clear-' + zoneId).click())
    await dialogGone()
  }
  // 飞书式拖拽旋转：从右下角手柄拖到屏幕顺时针 90° 位置（绕包围盒中心），松手触发旋转与几何守卫。
  async function dragRotate90() {
    await page.getByTestId('rotate-handle-se').waitFor()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const se = await page.getByTestId('rotate-handle-se').boundingBox()
    const nw = await page.getByTestId('rotate-handle-nw').boundingBox()
    const sx = se.x + se.width / 2, sy = se.y + se.height / 2
    const cx = (sx + nw.x + nw.width / 2) / 2, cy = (sy + nw.y + nw.height / 2) / 2
    const halfW = (se.x - nw.x) / 2, halfH = (se.y - nw.y) / 2
    await page.mouse.move(sx, sy)
    await page.mouse.down()
    await page.mouse.move(cx - halfH, cy + halfW, { steps: 8 })
    await page.mouse.up()
  }
  async function openSavedScenario(stateFactory) {
    setServerCanvas(stateFactory())
    await page.evaluate(() => localStorage.clear())
    await page.goto(baseUrl + '/canvas?floorId=' + floorId, { waitUntil: 'networkidle' })
    await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
    await page.locator('[data-review-space-id]').first().waitFor()
  }
  async function openFloorScenario(source = floorSource) {
    activeFloorSource = source
    // 校准比例绑定底图上传 ID；模拟真实楼层画布中的当前图纸文件。
    setServerCanvas({
      objects: [],
      cart: [],
      files: [{
        drawingId: 'GUARD-DRAWING-' + source.analysisId,
        name: source.sourceName,
        analysisId: source.analysisId,
        appliedAnalysisId: source.analysisId,
        size: 1024,
        type: 'image/png',
        mock: false,
      }],
    })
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
    serverCart = [cartDto('L-GA', 'P-GA', 1, 'G-A', '空间A'), cartDto('L-GB', 'P-GB', 1, 'G-B', '空间B')]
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
    await openLabelEditor()
    const form = page.locator('[data-testid="label-inline"]')
    await form.waitFor()
    await form.getByTestId('label-width-input').fill('3500')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '单空间修改只列出该空间一行')
    assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), 'A')
    const contentText = await page.getByTestId('geometry-guard-content-A').innerText()
    for (const expected of ['家具 2 件', '已选商品 2 件', '门洞净空 1', '窗 1', '禁放区 1', '柱 1', '井道 1', '其他障碍 1', '泡泡区 1', '通道 1', '设施 1', '购物车 3 行']) {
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
    await openLabelEditor()
    await form.waitFor()
    await form.getByTestId('label-width-input').fill('3500')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    await clearZone('A')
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
    assert.deepEqual(serverCart.map(row => [row.lineId, row.zoneId, row.qty]), current.cart.map(row => [row.id, row.zoneId, row.qty]), '共享行改挂与数量在同一事务写入服务端')
    assert.equal(current.undoCount, beforeUndo + 1, '几何修改与清空只产生一条撤销历史')
    const transactionCount = cartTransactions.length
    await transact(() => page.getByRole('button', { name: '撤销', exact: true }).click())
    current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, beforeA.polygon, '一次撤销同时恢复原几何')
    assert.deepEqual(zoneOf(current, 'A').obstacles, beforeA.obstacles, '一次撤销同时恢复障碍')
    assert.equal(furnitureOf(current, 'A').length, 2, '一次撤销同时恢复家具')
    assert.deepEqual(current.cart, baseline.cart, '一次撤销同时恢复共享及手动购物车行')
    assert.deepEqual(serverCart.map(row => [row.lineId, row.zoneId, row.qty]), current.cart.map(row => [row.id, row.zoneId, row.qty]), '撤销也通过事务恢复服务端购物车')
    assert.equal(cartTransactions.length, transactionCount + 1)
    assert.equal(current.undoCount, beforeUndo)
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

    await dragRotate90()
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
    await page.getByRole('button', { name: '删除顶点', exact: true }).click()
    await waitDialog()
    await clearZone('A')
    current = await state()
    assert.equal(zoneOf(current, 'A').polygon.length, beforePolygon.length - 1, '清空后应用删除顶点轮廓')
    assert.equal(furnitureOf(current, 'A').length, 0, '删除顶点选择清空后移除家具')
    assert.deepEqual(zoneOf(current, 'A').obstacles, [])
    await transact(() => page.getByRole('button', { name: '撤销', exact: true }).click())
    current = await state()
    assert.deepEqual(zoneOf(current, 'A').polygon, beforePolygon)
    assert.equal(furnitureOf(current, 'A').length, 1)
    await page.getByTestId('cancel-edit').click()
    await page.getByTestId('edit-bar').waitFor({ state: 'detached' })

    await dragRotate90()
    await waitDialog()
    await clearZone('A')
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
    await clearZone('B')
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
    await clearZone('G-A')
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
    await clearZone('G-B')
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
    assert.ok(Math.abs(current.floorPlan.unitResolution.mmPerUnit - 2) < 1e-6, '底图使用新的全局比例，而非被撤销空间的首个旧比例')
    assert.ok(current.zones.every(zone => zone.reviewUnit === 'mm'), '重新校准后所有空间保持统一 WORLD_MM 框架')
    assert.equal(zoneOf(current, 'G-A').mmPerSourceUnit, 1)
    assert.ok(Math.abs(afterB.mmPerSourceUnit - 2) < 1e-6)
    assert.ok(Math.abs(afterC.mmPerSourceUnit - 2) < 1e-6)

    // 再次校准：此前撤销的 A 从旧比例 1 到新比例 8，其余空间从 2 到 8。
    await page.getByRole('button', { name: '尺寸校准', exact: true }).click()
    await page.getByTestId('calibration-bar').waitFor()
    for (const point of [[500, 500], [1500, 500]]) {
      const screen = await sourceScreenPoint(point)
      await page.mouse.click(screen.x, screen.y)
    }
    await page.getByTestId('calibration-form').waitFor()
    await page.getByLabel('校准参考长度（毫米）').fill('8000')
    await page.getByRole('button', { name: '应用校准', exact: true }).click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '第二次校准仅 A 仍有结构内容')
    await clearZone('G-A')
    const second = await state()
    before['G-A'].forEach(([x, y], index) => {
      assert.ok(Math.abs(zoneOf(second, 'G-A').polygon[index][0] - x * 8) < 0.05
        && Math.abs(zoneOf(second, 'G-A').polygon[index][1] - y * 8) < 0.05, '此前撤销空间按自身旧比例换算到新全局比例')
    })
    for (const id of ['G-B', 'G-C']) {
      before[id].forEach(([x, y], index) => {
        assert.ok(Math.abs(zoneOf(second, id).polygon[index][0] - x * 8) < 0.05
          && Math.abs(zoneOf(second, id).polygon[index][1] - y * 8) < 0.05, id + ' 最终回到源坐标的八倍，首次浮点误差不被二次放大')
      })
    }
    assert.ok(Math.abs(second.floorPlan.unitResolution.mmPerUnit - 8) < 1e-3)
    assert.ok(second.zones.every(zone => Math.abs(zone.mmPerSourceUnit - 8) < 1e-3 && zone.reviewUnit === 'mm'))
  }

  // 5b. 未校准的新底图在已有毫米空间楼层上首次校准：毫米空间保留原尺寸/对象，只换算仍为源坐标的空间。
  {
    await openFloorScenario()
    await injectFloorContent()
    await page.evaluate(() => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      store.$patch({
        files: [{ drawingId: 'GUARD-NEW-DRAWING', name: '新底图.png', size: 1024, type: 'image/png', mock: false }],
      })
      const zoneB = store.zones.find(zone => zone.id === 'G-B')
      zoneB.reviewUnit = 'source'
      zoneB.mmPerSourceUnit = 1
      zoneB.calibrationDrawingId = 'GUARD-NEW-DRAWING'
    })
    const baseline = await state()
    const beforeA = zoneOf(baseline, 'G-A')
    const beforeB = zoneOf(baseline, 'G-B')
    const beforeC = zoneOf(baseline, 'G-C')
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
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '新底图校准只列出需要换算的源坐标空间')
    assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), 'G-B')
    await transact(() => page.getByTestId('geometry-guard-clear-G-B').click())
    await dialogGone()
    const current = await state()
    const afterA = zoneOf(current, 'G-A')
    const afterB = zoneOf(current, 'G-B')
    const afterC = zoneOf(current, 'G-C')
    assert.deepEqual(afterA.polygon, beforeA.polygon, '已有毫米空间不因新底图比例被放大')
    assert.equal(afterA.actualWidthMm, beforeA.actualWidthMm)
    assert.ok(Math.abs(afterA.mmPerSourceUnit - 1) < 1e-6)
    assert.equal(afterA.reviewUnit, 'mm')
    assert.equal(furnitureOf(current, 'G-A').length, 1, '已有毫米空间未进入拦截弹窗，家具保留')
    assert.ok(current.cart.some(row => row.id === 'L-GA'), '已有毫米空间购物车保留')
    assert.deepEqual(afterC.polygon, beforeC.polygon, '其他已有毫米空间同样保持原尺寸')
    assert.ok(Math.abs(afterC.mmPerSourceUnit - 1) < 1e-6)
    beforeB.polygon.forEach(([x, y], index) => {
      assert.ok(Math.abs(afterB.polygon[index][0] - x * 2) < 0.05 && Math.abs(afterB.polygon[index][1] - y * 2) < 0.05, '源坐标空间按新底图校准比例换算')
    })
    assert.ok(Math.abs(afterB.mmPerSourceUnit - 2) < 1e-3)
    assert.equal(afterB.reviewUnit, 'mm')
    assert.equal(furnitureOf(current, 'G-B').length, 0, '源坐标空间清空选择后移除家具')
    assert.equal(current.cart.some(row => row.id === 'L-GB'), false, '源坐标空间清空后移除购物车行')
    assert.ok(Math.abs(current.files[0].reviewCalibration.mmPerSourceUnit - 2) < 1e-3, '新底图保存本次校准比例')
    assert.equal(current.files[0].reviewCalibration.drawingId, 'GUARD-NEW-DRAWING')
    assert.equal(current.files[0].drawingId, 'GUARD-NEW-DRAWING')
    assert.equal(current.floorPlan.unitResolution.mmPerUnit ?? 1, 1, '旧图纸的平面比例不被新底图校准改写')
  }

  // 5c. 更换底图后同一端点/长度连续校准两次：原空间保持尺寸与确认；新画空间只按自己的原比例跟随新底图。
  {
    await openFloorScenario()
    await page.evaluate(() => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      store.$patch({
        files: [{ drawingId: 'GUARD-REPEAT-DRAWING', name: '重复校准底图.png', size: 1024, type: 'image/png', mock: false }],
        objects: [{
          id: 'REPEAT-ROOM', kind: 'zone', x: 0, y: 0, w: 4000, h: 3000,
          name: '原有空间', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue',
          polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
          actualWidthMm: 4000, actualDepthMm: 3000, reviewUnit: 'mm', mmPerSourceUnit: 1,
          source: 'user_annotation', geometrySource: 'manual_geometry', evidenceKind: 'MANUAL', confirmed: true,
          reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL', confirmedByUserId: 'USER-1' },
        }],
        cart: [],
        canvasMode: 'overview',
        designZoneId: null,
      })
    })
    await page.waitForTimeout(150)
    const baseline = await state()
    const beforeRoom = zoneOf(baseline, 'REPEAT-ROOM')
    for (const round of [1, 2]) {
      await page.getByRole('button', { name: '尺寸校准', exact: true }).click()
      await page.getByTestId('calibration-bar').waitFor()
      for (const point of [[500, 500], [1500, 500]]) {
        const screen = await sourceScreenPoint(point)
        await page.mouse.click(screen.x, screen.y)
      }
      await page.getByTestId('calibration-form').waitFor()
      await page.getByLabel('校准参考长度（毫米）').fill('2000')
      await page.getByRole('button', { name: '应用校准', exact: true }).click()
      await page.getByTestId('calibration-bar').waitFor({ state: 'detached' })
      await page.waitForTimeout(120)
      const current = await state()
      const room = zoneOf(current, 'REPEAT-ROOM')
      assert.equal(await page.getByTestId('geometry-guard-dialog').count(), 0, `第 ${round} 次校准不弹出内容保护`)
      assert.deepEqual(room.polygon, beforeRoom.polygon, `第 ${round} 次校准保持原空间轮廓`)
      assert.equal(room.actualWidthMm, 4000, `第 ${round} 次校准保持原空间宽度`)
      assert.equal(room.actualDepthMm, 3000, `第 ${round} 次校准保持原空间进深`)
      assert.equal(room.mmPerSourceUnit, 1, `第 ${round} 次校准保持独立空间的旧比例标记`)
      assert.equal(room.calibrationDrawingId, undefined, `第 ${round} 次校准不把原空间绑定到新底图`)
      assert.equal(room.reviewConfirmation?.status, 'CONFIRMED', `第 ${round} 次校准不使独立空间确认失效`)
      assert.ok(Math.abs(current.files[0].reviewCalibration.mmPerSourceUnit - 2) < 1e-3, '相同端点与长度下新底图比例保持 2')
    }

    const newZoneId = await page.evaluate(() => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      return store.addDrawnZone([[5000, 0], [6000, 0], [6000, 1000], [5000, 1000]], true, {
        structureSpaceId: 'REPEAT-NEW', name: '新画空间',
      }).id
    })
    const newZoneBefore = zoneOf(await state(), newZoneId)
    assert.equal(newZoneBefore.calibrationDrawingId, 'GUARD-REPEAT-DRAWING', '校准后的当前底图上新画空间绑定当前底图')
    await page.evaluate(id => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      const zone = store.zones.find(item => item.id === id)
      store.addObject({
        id: 'REPEAT-FURNITURE', kind: 'furniture', zoneId: id, x: zone.x + 100, y: 100,
        w: 500, h: 400, rotation: 0, label: '测试桌', furnitureTemplateId: 'desk-straight', layoutConfirmed: true,
      })
    }, newZoneId)
    await page.waitForTimeout(100)

    await page.getByRole('button', { name: '尺寸校准', exact: true }).click()
    await page.getByTestId('calibration-bar').waitFor()
    for (const point of [[500, 500], [1500, 500]]) {
      const screen = await sourceScreenPoint(point)
      await page.mouse.click(screen.x, screen.y)
    }
    await page.getByTestId('calibration-form').waitFor()
    await page.getByLabel('校准参考长度（毫米）').fill('4000')
    await page.getByRole('button', { name: '应用校准', exact: true }).click()
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '仅带家具且将改几何的当前底图空间触发内容保护')
    assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), newZoneId)
    await transact(() => page.getByTestId('geometry-guard-clear-' + newZoneId).click())
    await dialogGone()
    await page.getByTestId('calibration-bar').waitFor({ state: 'detached' })
    const current = await state()
    const newZoneAfter = zoneOf(current, newZoneId)
    assert.ok(Math.abs(newZoneAfter.actualWidthMm - 2000) < 0.05, '当前底图空间按自身旧比例 2 换算到新比例 4')
    assert.ok(Math.abs(newZoneAfter.actualDepthMm - 2000) < 0.05)
    assert.ok(Math.abs(newZoneAfter.mmPerSourceUnit - 4) < 1e-3)
    assert.equal(newZoneAfter.calibrationDrawingId, 'GUARD-REPEAT-DRAWING')
    assert.equal(furnitureOf(current, newZoneId).length, 0, '清空确认后移除该空间家具')
    assert.deepEqual(zoneOf(current, 'REPEAT-ROOM').polygon, beforeRoom.polygon, '当前底图实际缩放时独立旧空间仍保持原尺寸')
    assert.equal(zoneOf(current, 'REPEAT-ROOM').calibrationDrawingId, undefined)
    assert.ok(Math.abs(current.files[0].reviewCalibration.mmPerSourceUnit - 4) < 1e-3)
  }

  // 6. 首次校准：任何源坐标空间选择撤销都整单拒绝，避免混合 SOURCE_PAGE / WORLD_MM。
  {
    await openFloorScenario({ ...floorSource, unitResolution: { canonicalUnit: 'px', confirmed: false } })
    await injectFloorContent()
    const baseline = await state()
    const transactionCount = cartTransactions.length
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
    await page.getByTestId('geometry-guard-undo-G-A').click()
    await page.getByTestId('geometry-guard-clear-G-B').click()
    await dialogGone()
    await page.locator('.review-toast').getByText('首次校准必须统一应用到全部空间', { exact: false }).waitFor()
    const current = await state()
    assert.deepEqual(current.objects, baseline.objects, '首次校准存在撤销行时所有空间几何与对象保持不变')
    assert.deepEqual(current.cart, baseline.cart)
    assert.equal(current.floorPlan.unitResolution.canonicalUnit, 'px')
    assert.ok(current.zones.every(zone => zone.reviewUnit === 'source'))
    assert.equal(cartTransactions.length, transactionCount, '坐标框架冲突不得提交清空事务')
    await page.getByTestId('cancel-calibration').click()
  }

  // 7. 旧 exclusions 禁放区加载时迁移为建筑禁放区，同样触发拦截，清空后保留其他排版偏好。
  {
    const roomA = savedRoom('A', '空间A', 0)
    roomA.layoutPreferences = { targetSeats: 2, exclusions: [{ id: 'LEGACY-EXCLUSION', x: 500, y: 500, w: 400, h: 300 }] }
    await openSavedScenario(() => ({ objects: [roomA], cart: [] }))
    await choose('空间A')
    await openLabelEditor()
    const form = page.getByTestId('label-inline')
    await form.getByTestId('label-width-input').fill('3500')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    assert.match(await page.getByTestId('geometry-guard-content-A').innerText(), /禁放区 1/)
    await clearZone('A')
    const current = await state()
    assert.equal(zoneOf(current, 'A').actualWidthMm, 3500)
    assert.deepEqual(zoneOf(current, 'A').layoutPreferences, { targetSeats: 2 })
  }

  // 8. 共享行已只被 B 家具引用：清空原属 A 时仅改挂也必须提交。
  {
    const roomA = savedRoom('A', '空间A', 0)
    const roomB = savedRoom('B', '空间B', 5000)
    const sharedB = furniture('F-SHARED-B', 'B', 6200, 1200, { productId: 'P-SHARED', productSelection: selection('P-SHARED', 'L-SHARED') })
    await openSavedScenario(() => ({ objects: [roomA, roomB, sharedB], cart: [cartDto('L-SHARED', 'P-SHARED', 1, 'A', '空间A')] }))
    await choose('空间A')
    await openLabelEditor()
    const form = page.getByTestId('label-inline')
    await form.getByTestId('label-width-input').fill('3500')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    assert.match(await page.getByTestId('geometry-guard-content-A').innerText(), /购物车 1 行/)
    await clearZone('A')
    const current = await state()
    assert.deepEqual(current.cart.map(row => [row.id, row.zoneId, row.zoneName, row.qty]), [['L-SHARED', 'B', '空间B', 1]])
    assert.deepEqual(serverCart.map(row => [row.lineId, row.zoneId, row.zoneName, row.qty]), [['L-SHARED', 'B', '空间B', 1]], '仅归属变化也同步到服务端')
    assert.equal(furnitureOf(current, 'B')[0].productSelection.cartLineId, 'L-SHARED')
  }

  // 9. 合并：确认前汇总两个空间，确认后强制清空结构内容并保留批注/箭头/参考图，一次撤销完整恢复。
  {
    const roomA = savedRoom('A', '空间A', 0)
    const roomB = savedRoom('B', '空间B', 4000)
    const roomC = savedRoom('C', '空间C', 10000)
    const contentA = richZoneContent(roomA, 'P-A', 'L-A', 'N-A')
    const contentB = richZoneContent(roomB, 'P-B', 'L-B', 'N-B')
    const sharedObjects = [
      furniture('F-SHARED-A', 'A', 1200, 1800, { productId: 'P-SHARED', productSelection: selection('P-SHARED', 'L-SHARED') }),
      furniture('F-SHARED-B', 'B', 5200, 1800, { productId: 'P-SHARED', productSelection: selection('P-SHARED', 'L-SHARED') }),
      furniture('F-SHARED-C', 'C', 11200, 1800, { productId: 'P-SHARED', productSelection: selection('P-SHARED', 'L-SHARED') }),
    ]
    await openSavedScenario(() => ({
      objects: [roomA, roomB, roomC, ...contentA.objects, ...contentB.objects, ...sharedObjects],
      cart: [
        cartDto('L-SHARED', 'P-SHARED', 3, 'A', '空间A'),
        ...contentA.cart,
        ...contentB.cart,
        cartDto('L-MANUAL', 'P-MANUAL', 2, 'B', '空间B'),
      ],
    }))
    const baseline = await state()
    const transactionCount = cartTransactions.length
    async function chooseMerge() {
      await page.getByTestId('tool-merge').click()
      await choose('空间A')
      await choose('空间B')
      await waitDialog()
    }

    await page.getByTestId('tool-merge').click()
    await choose('空间A')
    await choose('空间C')
    await page.locator('.review-toast').getByText('两空间不相连', { exact: false }).waitFor()
    assert.equal(await dialog().count(), 0, '不相连时先提示错误，不弹出内容清空弹窗')
    assert.deepEqual((await state()).objects, baseline.objects, '不相连校验不改动任何对象')

    await chooseMerge()
    assert.match(await dialog().innerText(), /合并空间将清空两个空间的内容/)
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 2, '两个合并空间的内容分开显示为两行')
    assert.equal(await page.getByTestId('geometry-guard-row').nth(0).getAttribute('data-zone-id'), 'A', '第一行对应保留空间 A')
    assert.equal(await page.getByTestId('geometry-guard-row').nth(1).getAttribute('data-zone-id'), 'B', '第二行对应被并入空间 B')
    assert.equal(await page.getByTestId('geometry-guard-clear-A').count(), 0, '合并弹窗不再提供逐行按钮')
    assert.equal(await page.getByTestId('geometry-guard-merge-clear').innerText(), '清空')
    assert.equal(await page.getByTestId('geometry-guard-merge-undo').innerText(), '撤销')
    const contentTextA = await page.getByTestId('geometry-guard-content-A').innerText()
    for (const expected of ['家具 2 件', '已选商品 2 件', '门洞净空 1', '窗 1', '禁放区 1', '柱 1', '井道 1', '其他障碍 1', '泡泡区 1', '通道 1', '设施 1', '购物车 2 行']) {
      assert.ok(contentTextA.includes(expected), `合并弹窗 A 行缺少内容「${expected}」: ${contentTextA}`)
    }
    const contentTextB = await page.getByTestId('geometry-guard-content-B').innerText()
    for (const expected of ['家具 2 件', '已选商品 2 件', '门洞净空 1', '窗 1', '禁放区 1', '柱 1', '井道 1', '其他障碍 1', '泡泡区 1', '通道 1', '设施 1', '购物车 3 行']) {
      assert.ok(contentTextB.includes(expected), `合并弹窗 B 行缺少内容「${expected}」: ${contentTextB}`)
    }
    assert.deepEqual((await state()).objects, baseline.objects, '合并确认前不改动任何对象')
    await page.getByTestId('geometry-guard-merge-undo').click()
    await dialogGone()
    let current = await state()
    assert.deepEqual(current.objects, baseline.objects, '撤销合并保留两个空间及全部内容')
    assert.deepEqual(current.cart, baseline.cart, '撤销合并保留购物车')
    assert.equal(cartTransactions.length, transactionCount, '撤销合并不提交清空事务')

    await chooseMerge()
    await transact(() => page.getByTestId('geometry-guard-merge-clear').click())
    await dialogGone()
    current = await state()
    assert.deepEqual(current.zones.map(zone => zone.id), ['A', 'C'], '合并后仅保留目标空间与未参与空间')
    const merged = zoneOf(current, 'A')
    assert.equal(merged.actualWidthMm, 8000, '合并轮廓覆盖原两个空间')
    assert.deepEqual(merged.obstacles, [], '两个空间的障碍均清空')
    assert.deepEqual(merged.layoutRegions, [], '两个空间的泡泡区均清空')
    assert.deepEqual(merged.facilities, [], '两个空间的设施均清空')
    assert.equal(merged.layoutPreferences.channels, undefined, '两个空间的通道均清空')
    assert.equal(merged.layoutPreferences.strategy, 'template', '非结构排版偏好保留')
    assert.deepEqual(merged.measureLinks, zoneOf(baseline, 'A').measureLinks, '保留空间测距连线不受影响')
    assert.equal(current.objects.filter(object => object.kind === 'furniture').length, 1, '两个合并空间的家具及商品绑定均移除')
    assert.equal(furnitureOf(current, 'A').length, 0)
    assert.equal(furnitureOf(current, 'C').length, 1, '未参与空间家具保留')
    for (const id of ['N-A', 'AR-A', 'REF-A', 'N-B', 'AR-B', 'REF-B']) {
      assert.ok(current.objects.some(object => object.id === id && object.zoneId === 'A'), `${id} 保留并改挂合并后空间`)
    }
    assert.deepEqual(zoneOf(current, 'C').polygon, zoneOf(baseline, 'C').polygon, '未参与空间几何不变')
    assert.deepEqual(current.cart.map(row => [row.id, row.zoneId, row.qty]), [
      ['L-SHARED', 'C', 1],
    ], '两个空间的自有/手动行删除，共享行只为未参与空间保留')
    assert.equal(furnitureOf(current, 'C')[0].productSelection.cartLineId, 'L-SHARED', '未参与空间商品引用保持有效')
    assert.deepEqual(serverCart.map(row => [row.lineId, row.zoneId, row.qty]), current.cart.map(row => [row.id, row.zoneId, row.qty]), '合并清空与共享行处理写入同一事务')
    assert.equal(current.undoCount, baseline.undoCount + 1, '合并与清空共用一条撤销历史')
    await page.locator('.review-toast').getByText('两个空间的家具、商品、购物车、障碍、泡泡区、通道和设施已清空', { exact: false }).waitFor()

    await transact(() => page.getByRole('button', { name: '撤销', exact: true }).click())
    current = await state()
    assert.equal(current.zones.length, 3, '一次撤销恢复合并前两个空间')
    assert.equal(furnitureOf(current, 'A').length, 2, '一次撤销恢复保留空间家具')
    assert.equal(furnitureOf(current, 'B').length, 2, '一次撤销恢复被并入空间家具')
    for (const id of ['A', 'B']) {
      assert.deepEqual(zoneOf(current, id).polygon, zoneOf(baseline, id).polygon, `${id} 撤销恢复原轮廓`)
      assert.deepEqual(zoneOf(current, id).obstacles, zoneOf(baseline, id).obstacles, `${id} 撤销恢复障碍`)
      assert.deepEqual(zoneOf(current, id).layoutRegions, zoneOf(baseline, id).layoutRegions, `${id} 撤销恢复泡泡区`)
      assert.deepEqual(zoneOf(current, id).facilities, zoneOf(baseline, id).facilities, `${id} 撤销恢复设施`)
      assert.deepEqual(zoneOf(current, id).layoutPreferences, zoneOf(baseline, id).layoutPreferences, `${id} 撤销恢复通道与排版偏好`)
    }
    for (const [id, zoneId] of [['N-A', 'A'], ['AR-A', 'A'], ['REF-A', 'A'], ['N-B', 'B'], ['AR-B', 'B'], ['REF-B', 'B']]) {
      assert.ok(current.objects.some(object => object.id === id && object.zoneId === zoneId), `${id} 撤销恢复原归属`)
    }
    assert.deepEqual(current.cart, baseline.cart, '一次撤销恢复全部购物车行')
    assert.deepEqual(serverCart.map(row => [row.lineId, row.zoneId, row.qty]), current.cart.map(row => [row.id, row.zoneId, row.qty]), '撤销同步恢复服务端购物车')
    assert.equal(current.undoCount, baseline.undoCount)
  }

  // 9b. 合并时只有一个空间有内容：弹窗只列出该空间一行，右下角统一提供撤销/清空。
  {
    const roomA = savedRoom('A', '空间A', 0)
    const roomB = savedRoom('B', '空间B', 4000)
    const contentA = richZoneContent(roomA, 'P-A', 'L-A', 'N-A')
    await openSavedScenario(() => ({
      objects: [roomA, roomB, ...contentA.objects],
      cart: [...contentA.cart],
    }))
    const baseline = await state()
    await page.getByTestId('tool-merge').click()
    await choose('空间A')
    await choose('空间B')
    await waitDialog()
    assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '仅列出有内容的空间')
    assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), 'A')
    assert.equal(await page.getByTestId('geometry-guard-content-B').count(), 0, '无内容的空间不显示')
    assert.match(await page.getByTestId('geometry-guard-content-A').innerText(), /家具 1 件/)
    assert.equal(await page.getByTestId('geometry-guard-merge-clear').innerText(), '清空')
    assert.equal(await page.getByTestId('geometry-guard-merge-undo').innerText(), '撤销')
    await page.getByTestId('geometry-guard-merge-undo').click()
    await dialogGone()
    const current = await state()
    assert.deepEqual(current.zones, baseline.zones, '撤销合并保留两个空间')
    assert.deepEqual(current.objects, baseline.objects, '撤销合并保留全部内容')
  }

  // 10. 无效轮廓不提交；事务失败后切换楼层也不能单独保存几何。
  {
    const roomA = savedRoom('A', '空间A', 0)
    const content = richZoneContent(roomA, 'P-A', 'L-A', 'N-A')
    await openSavedScenario(() => ({ objects: [roomA, ...content.objects], cart: content.cart }))
    await choose('空间A')
    // 加载旧门洞会触发既有迁移保存，等该保存完成再记录事务基线。
    await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').syncState === 'saved')
    const baseline = await state()
    const beforeServerCart = structuredClone(serverCart)
    const beforeServerObjects = structuredClone(canvas.objects)
    const beforeTransactions = cartTransactions.length
    await openLabelEditor()
    const form = page.getByTestId('label-inline')
    await form.getByLabel('画布空间名称').fill('未提交的空间名称')
    await form.getByTestId('label-width-input').fill('1')
    await form.getByTestId('label-depth-input').fill('1')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    await page.getByTestId('geometry-guard-clear-A').click()
    await dialogGone()
    await page.locator('.review-toast').getByText('轮廓面积过小', { exact: false }).waitFor()
    assert.deepEqual(await state(), baseline, '无效尺寸保留轮廓、名称、内容、修订与历史')
    assert.equal(cartTransactions.length, beforeTransactions, '无效尺寸不得发送清空事务')

    await form.getByTestId('label-width-input').fill('3500')
    await form.getByTestId('label-depth-input').fill('3000')
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await waitDialog()
    failNextCartTransaction = true
    await clearZone('A')
    await page.locator('.review-toast').getByText('空间尺寸未修改', { exact: false }).waitFor()
    const { syncError, ...current } = await state()
    assert.ok(syncError, '事务失败保留明确保存错误')
    assert.deepEqual({ ...current, syncError: baseline.syncError }, baseline, '失败事务保留几何、名称、对象、选品与历史')
    assert.equal(cartTransactions.length, beforeTransactions + 1)
    assert.deepEqual(serverCart, beforeServerCart, '失败事务不改变服务端购物车')
    assert.deepEqual(canvas.objects, beforeServerObjects, '失败事务不改变服务端画布')

    await page.evaluate(floor => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path: '/canvas', query: { floorId: floor } }), otherFloorId)
    await page.waitForFunction(floor => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      return store.workspaceId === floor && store.initialized
    }, otherFloorId)
    assert.deepEqual(canvas.objects, beforeServerObjects, '切换楼层不应将失败事务中的几何单独写入服务端')
    assert.deepEqual(serverCart, beforeServerCart, '切换楼层仍保留原选品')
  }

  assert.deepEqual(pageErrors, [], '拦截流程无页面异常')
  console.log('geometry content guard e2e passed')
} finally {
  await browser?.close()
  app.kill()
}
