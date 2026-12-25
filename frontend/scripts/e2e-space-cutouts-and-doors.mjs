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

const floorId = 'GEOMETRY-FLOOR'
const projectId = 'GEOMETRY-PROJECT'
const room = (id, name, polygon) => {
  const xs = polygon.map(([x]) => x), ys = polygon.map(([, y]) => y)
  return {
    id, name, kind: 'zone', zoneType: 'OPEN_OFFICE', polygon, evidenceKind: 'MANUAL', reviewUnit: 'mm',
    x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys),
    confirmed: true, reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' },
  }
}
const rect = (x, y) => [[x, y], [x + 4000, y], [x + 4000, y + 3000], [x, y + 3000]]
const target = room('A', '剔除房间', rect(0, 0))
const neighbor = { ...room('B', '保留房间', rect(3980, 0)), locked: true }
const slope = room('SLOPE', '斜墙房间', [[0, 5000], [5300, 6370], [5300, 9370], [0, 8000]])
const corner = room('CORNER', '墙角房间', rect(7000, 5000))
function wallDoor(zone, obstacleId, hingeX, radius) {
  return {
    obstacleId, spaceId: zone.id, kind: 'DOOR_CLEARANCE', excludesFloorArea: false, source: 'MANUAL',
    geometry: {
      type: 'POLYGON', coordinateSystem: 'WORLD_MM', holes: [], holeVertexIds: [],
      outer: [[hingeX, -zone.y], ...Array.from({ length: 17 }, (_, index) => {
        const angle = index * Math.PI / 32
        return [hingeX + radius * Math.cos(angle), -zone.y + radius * Math.sin(angle)]
      })],
      outerVertexIds: Array.from({ length: 18 }, (_, index) => obstacleId + '-V-' + index),
    },
  }
}
const cornerDoor = wallDoor(corner, 'CORNER-DOOR', corner.x, 800)
corner.obstacles = [cornerDoor]
const nearEnd = room('NEAR-END', '靠墙端门扇房间', rect(12000, 5000))
const nearEndDoor = wallDoor(nearEnd, 'NEAR-END-DOOR', nearEnd.x + 300, 900)
nearEnd.obstacles = [nearEndDoor]
const desk = zone => ({ id: 'DESK-' + zone.id, zoneId: zone.id, kind: 'furniture', x: zone.x + 1500, y: zone.y + 1300,
  w: 1200, h: 600, rotation: 0, label: '办公桌', furnitureTemplateId: 'desk-straight', layoutConfirmed: true })
let canvas = { projectId: floorId, revision: 10, mode: 'overview', designZoneId: null, files: [], blank: false,
  objects: [target, neighbor, slope, corner, nearEnd, desk(target), desk(neighbor)], schemeToken: 'geometry-scheme' }
let serverCart = []
let failNextTransaction = false
let canvasCartRequests = 0
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'TEST-USER', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{ projectId, name: '建筑几何回归', floors: [{ projectId, floorId, name: '1F' }] }])
    if (path.endsWith('/canvas/cart-transaction') && request.method() === 'PUT') {
      canvasCartRequests++
      if (failNextTransaction) {
        failNextTransaction = false
        return route.fulfill({ status: 500, json: { code: 500, message: '模拟事务保存失败' } })
      }
      const body = request.postDataJSON()
      if (canvas.schemeToken === 'shared-cart-split-fixture') {
        const lines = new Map(body.cart.map(row => [row.lineId, row]))
        const used = new Map()
        for (const item of body.canvas.objects.filter(item => item.productSelection?.cartLineId)) {
          const id = item.productSelection.cartLineId
          const line = lines.get(id)
          const qty = (used.get(id) ?? 0) + 1
          if (line?.zoneId !== item.zoneId || line.productId !== item.productId || qty > line.qty) {
            return route.fulfill({ status: 400, json: { code: 400, message: '保留家具与选品清单不一致，请重新操作' } })
          }
          used.set(id, qty)
        }
      }
      canvas = { ...body.canvas, projectId: floorId, schemeToken: body.canvas.schemeToken || 'geometry-scheme' }
      serverCart = (body.cart || []).map(row => ({ ...row }))
      return ok({ canvas, cart: serverCart })
    }
    if (path === `/api/v1/office/projects/${floorId}/cart` && request.method() === 'GET') return ok(serverCart)
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') canvas = { ...canvas, ...request.postDataJSON() }
      return ok(canvas)
    }
    const confirm = path.match(/\/spaces\/([^/]+)\/review-confirm$/)
    if (confirm) {
      return ok({ spaceId: decodeURIComponent(confirm[1]), status: 'CONFIRMED', confirmSource: 'SYSTEM_AUTO', canvasRevision: canvas.revision })
    }
    return ok([])
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const object = id => page.evaluate(id => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return office.objects.find(item => item.id === id)
  }, id)
  const root = `${baseUrl}/canvas?floorId=${floorId}`
  await page.goto(root)
  await page.getByTestId('tool-subtract').click()
  const overview = page.getByRole('img', { name: '空间核对画布', exact: true })
  const targetPath = overview.locator('[data-layer="design"] [data-space-id="A"] path').first()
  await targetPath.waitFor()
  const neighborBefore = await object('B')
  const bounds = await targetPath.boundingBox()
  assert.ok(bounds)
  const point = (x, y) => ({ x: bounds.x + bounds.width * x / target.w, y: bounds.y + bounds.height * y / target.h })
  for (const [x, y] of [[650, -350], [1400, -350], [1400, 520], [650, 520]]) {
    const p = point(x, y)
    await page.mouse.click(p.x, p.y)
  }
  await page.keyboard.press('Enter')
  await page.getByTestId('column-cutout-drafts').waitFor()
  const cutSave = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/canvas/cart-transaction')
    && request.postDataJSON()?.canvas?.objects?.some(item => item.id === 'A' && JSON.stringify(item.polygon) !== JSON.stringify(target.polygon)))
  await page.getByTestId('apply-column-cutout').click()
  await page.getByTestId('geometry-guard-dialog').waitFor()
  assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '仅列出受剔除影响且有结构对象的空间 A')
  assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), 'A')
  await page.getByTestId('geometry-guard-clear-A').click()
  await page.getByText('已从 1 个空间剔除相交区域；已清空 1 个空间的结构类对象，可撤销或恢复', { exact: true }).waitFor()
  await cutSave
  assert.notDeepEqual((await object('A')).polygon, target.polygon)
  assert.equal(await object('DESK-A'), undefined, '选择清空后应用剔除并移除 A 空间家具')
  assert.deepEqual(JSON.parse(JSON.stringify(await object('B'))), JSON.parse(JSON.stringify(neighborBefore)), '未裁剪的锁定邻室保持锁定、几何与复核凭据')
  assert.equal((await object('DESK-B')).layoutConfirmed, true, '20 mm 容差内重叠的邻室排版保持确认')

  const openRoom = async id => {
    await page.goto(`${root}&mode=design&view=products&zoneId=${id}`)
    await page.getByTestId('product-scheme').waitFor()
    await page.locator(`polygon[data-id="${id}"]`).waitFor()
  }
  await openRoom('SLOPE')
  await page.getByTestId('toolbar-constraints').click()
  await page.getByTestId('constraint-tool-DOOR').hover()
  await page.getByTestId('door-submenu').waitFor()
  await page.getByTestId('constraint-tool-DOOR_CLEARANCE').click()
  const slopeBox = await page.locator('polygon[data-id="SLOPE"]').boundingBox()
  assert.ok(slopeBox)
  const mousePoint = (x, y) => ({ x: slopeBox.x + slopeBox.width * x / slope.w, y: slopeBox.y + slopeBox.height * (y - slope.y) / slope.h })
  const start = mousePoint(2320, 5620), end = mousePoint(3120, 5110)
  const doorSave = page.waitForResponse(response => response.request().method() === 'PUT' && response.request().postDataJSON()?.objects?.some(item => item.id === 'SLOPE' && item.obstacles?.length === 1))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
  await page.getByTestId('design-constraint-editor').waitFor()
  assert.ok((await doorSave).ok(), '模拟画布接口接受斜墙门洞保存')
  const savedSlope = await object('SLOPE')
  assert.equal(savedSlope.reviewConfirmation.status, 'CONFIRMED')
  const [hinge, leaf] = savedSlope.obstacles[0].geometry.outer
  const wallDistance = ([x, y]) => Math.abs(5300 * (y + 5000) + 1370 * x) / Math.hypot(5300, 1370)
  assert.ok(wallDistance(hinge) < 0.001 && wallDistance(leaf) < 0.001, '斜墙铰链与门扇端点均贴墙')
  assert.ok(savedSlope.obstacles[0].geometry.outer.at(-1)[1] > hinge[1], '扇形朝室外开启')

  await openRoom('CORNER')
  await page.locator('[data-obstacle-id="CORNER-DOOR"]').click()
  const revisionBefore = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasRevision)
  await page.getByTestId('constraint-rotate').click()
  await page.getByText('门洞旋转后无法按原尺寸贴墙，已保留原几何', { exact: true }).waitFor()
  assert.deepEqual((await object('CORNER')).obstacles, [cornerDoor], '换向失败保留原门洞')
  await page.getByTestId('constraint-mirror-horizontal').click()
  await page.getByText('门水平镜像后无法按原尺寸贴墙，已保留原几何', { exact: true }).waitFor()
  assert.deepEqual((await object('CORNER')).obstacles, [cornerDoor], '水平镜像失败不写入门洞几何')
  const revisionAfter = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasRevision)
  assert.equal(revisionAfter, revisionBefore, '换向和镜像失败均不提交新的画布修订')
  await openRoom(nearEnd.id)
  await page.locator('[data-obstacle-id="NEAR-END-DOOR"]').click()
  const nearEndRevision = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasRevision)
  for (const [testId, message] of [
    ['constraint-mirror-horizontal', '门水平镜像后无法按原尺寸贴墙，已保留原几何'],
    ['constraint-mirror-horizontal', '门水平镜像后无法按原尺寸贴墙，已保留原几何'],
    ['constraint-rotate', '门洞旋转后无法按原尺寸贴墙，已保留原几何'],
  ]) {
    await page.getByTestId(testId).click()
    await page.getByText(message, { exact: true }).waitFor()
    assert.deepEqual((await object(nearEnd.id)).obstacles, [nearEndDoor], '短侧只剩 300 mm，门扇仍保留 900 mm 半径')
    assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasRevision), nearEndRevision)
  }

  const cartLines = () => page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').cart.map(row => ({ id: row.id, zoneId: row.zoneId, qty: row.qty })))
  const makeSplitFixture = (idPrefix, namePrefix) => {
    const roomA = room(idPrefix + '-A', namePrefix + ' A', rect(0, 0))
    const roomB = room(idPrefix + '-B', namePrefix + ' B', rect(3000, 0))
    roomA.obstacles = [{
      obstacleId: idPrefix + '-COLUMN', spaceId: roomA.id, kind: 'COLUMN', excludesFloorArea: false, source: 'MANUAL',
      geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[500, -500], [800, -500], [800, -800], [500, -800]], outerVertexIds: [], holes: [], holeVertexIds: [] },
    }]
    roomA.layoutRegions = [{
      regionId: idPrefix + '-REGION', spaceId: roomA.id, name: '泡泡图 1', shape: 'ellipse',
      polygonMm: [[1000, -1000], [2000, -1000], [2000, -1800], [1000, -1800]],
      ellipseBoundsMm: [[1000, -1000], [2000, -1000], [2000, -1800], [1000, -1800]],
      isPrimary: true, visible: true, enabled: true, wallOffsetsMm: [],
    }]
    roomA.facilities = [{
      facilityId: idPrefix + '-FAC', kind: 'POWER_OUTLET', spaceId: roomA.id, shape: 'polygon',
      pointsMm: [[1500, -1500], [1650, -1500], [1650, -1650], [1500, -1650]], visible: true,
    }]
    roomA.layoutPreferences = {
      strategy: 'template', targetSeats: 4, includeChairs: false, resizeMeetingTable: false, seatClearanceMm: 560,
      channels: [{ id: idPrefix + '-CH', orientation: 'vertical', offsetMm: 2000, widthMm: 600, startMm: 500, endMm: 2500 }],
    }
    const lineId = 'L-' + idPrefix
    const deskA = { ...desk(roomA), productId: 'P-SPLIT', productSelection: { productId: 'P-SPLIT', cartLineId: lineId } }
    const note = { id: 'NOTE-' + idPrefix, kind: 'note', zoneId: roomA.id, x: roomA.x + 400, y: roomA.y + 400, text: '保留批注' }
    return {
      roomA, roomB, deskA, note,
      objects: [roomA, roomB, deskA, note],
      cart: [{ lineId, projectId: floorId, productId: 'P-SPLIT', zoneId: roomA.id, zoneName: roomA.name, qty: 1 }],
    }
  }
  const splitA = makeSplitFixture('INTERSECTION', '相交')
  const roomA = splitA.roomA
  const roomB = splitA.roomB
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'split-content-fixture', objects: splitA.objects }
  serverCart = splitA.cart
  await page.goto(root)
  const boundary = id => overview.locator(`[data-layer="design"] [data-space-id="${id}"] path`).first()
  await boundary(roomA.id).waitFor()
  const chooseRoom = async (id, fraction) => {
    const box = await boundary(id).boundingBox()
    assert.ok(box)
    await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2)
  }
  const openSplitDialog = async (first, second) => {
    await chooseRoom(first, 0.25)
    await chooseRoom(second, 0.75)
    await page.getByTestId('geometry-guard-dialog').waitFor()
  }
  await page.getByTestId('tool-split').click()
  await openSplitDialog(roomA.id, roomB.id)
  assert.equal(await page.getByTestId('geometry-guard-row').count(), 1, '仅列出有家具内容的相交 A')
  assert.equal(await page.getByTestId('geometry-guard-row').first().getAttribute('data-zone-id'), roomA.id)
  const splitContent = await page.getByTestId('geometry-guard-content-' + roomA.id).innerText()
  for (const part of ['家具 1 件', '购物车 1 行', '柱 1', '泡泡区 1', '通道 1', '设施 1']) {
    assert.ok(splitContent.includes(part), '弹窗显示空间内容明细：' + part + '；实际：' + splitContent)
  }
  // 取消路径：Esc、右上角关闭、遮罩与「取消」按钮均不改几何、对象与购物车。
  const panelCancel = async (trigger) => {
    await trigger()
    await page.getByTestId('geometry-guard-dialog').waitFor({ state: 'detached' })
    assert.equal(await page.getByTestId('geometry-guard-dialog').count(), 0, '取消后关闭弹窗')
  }
  await panelCancel(() => page.keyboard.press('Escape'))
  await page.getByText('已取消本次拆分，空间与对象保持不变', { exact: true }).waitFor()
  assert.equal((await object(roomA.id)).w, 4000, 'Esc 取消不改几何')
  assert.ok(await object('DESK-' + roomA.id), 'Esc 取消保留家具')
  assert.deepEqual(await cartLines(), splitA.cart.map(row => ({ id: row.lineId, zoneId: row.zoneId, qty: row.qty })), 'Esc 取消保留购物车')
  await openSplitDialog(roomA.id, roomB.id)
  await panelCancel(() => page.getByTestId('geometry-guard-close').click())
  assert.equal((await object(roomA.id)).w, 4000, '关闭按钮取消不改几何')
  await openSplitDialog(roomA.id, roomB.id)
  await panelCancel(async () => {
    const box = await page.locator('.geometry-guard-backdrop').boundingBox()
    assert.ok(box)
    await page.mouse.click(box.x + 5, box.y + 5)
  })
  assert.ok(await object('DESK-' + roomA.id), '遮罩取消保留家具')
  await openSplitDialog(roomA.id, roomB.id)
  await panelCancel(() => page.getByTestId('geometry-guard-confirm-cancel').click())
  assert.equal((await object(roomA.id)).w, 4000, '取消按钮不改几何')
  assert.ok(await object('DESK-' + roomA.id), '取消按钮保留家具')
  await openSplitDialog(roomA.id, roomB.id)
  await page.getByTestId('geometry-guard-confirm-clear').click()
  await page.getByText('已拆分「相交 A」与「相交 B」的重叠部分；已清空空间内的家具、商品、购物车、障碍、泡泡区、通道和设施，可撤销', { exact: true }).waitFor()
  assert.equal((await object(roomA.id)).w, 3000)
  assert.equal((await object(roomB.id)).w, 3000)
  assert.equal(await object('DESK-' + roomA.id), undefined, '清空后拆除家具并完成拆分')
  assert.deepEqual(await cartLines(), [], '清空后移除来源空间购物车行')
  const clearedA = await object(roomA.id)
  assert.deepEqual(clearedA.obstacles, [], '清空障碍')
  assert.deepEqual(clearedA.layoutRegions, [], '清空泡泡区')
  assert.deepEqual(clearedA.facilities, [], '清空设施')
  assert.equal(clearedA.layoutPreferences.channels, undefined, '清空通道')
  assert.equal(clearedA.layoutPreferences.targetSeats, 4, '保留其他布局偏好')
  assert.equal((await object(splitA.note.id)).zoneId, roomA.id, '批注保留并按原拆分规则归属')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.waitForFunction(id => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.find(zone => zone.id === id)?.w === 4000 && !store.canvasCartBusy
  }, roomA.id)
  assert.ok(await object('DESK-' + roomA.id), '一次撤销恢复几何与家具')
  assert.deepEqual(await cartLines(), splitA.cart.map(row => ({ id: row.lineId, zoneId: row.zoneId, qty: row.qty })), '一次撤销恢复购物车行')
  const undoneA = await object(roomA.id)
  assert.deepEqual(undoneA.obstacles.map(item => item.obstacleId), ['INTERSECTION-COLUMN'], '一次撤销恢复障碍')
  assert.equal(undoneA.layoutRegions.length, 1, '一次撤销恢复泡泡区')
  assert.equal(undoneA.facilities.length, 1, '一次撤销恢复设施')
  assert.equal(undoneA.layoutPreferences.channels.length, 1, '一次撤销恢复通道')
  assert.ok(await object(splitA.note.id), '一次撤销保留批注')

  // 来自重叠区域的旧选品与第三个空间共用一行，撤销必须恢复两间房各自合法的家具引用。
  const shared = makeSplitFixture('SHARED-CART', '共享清单')
  const third = room('SHARED-CART-C', '共享清单 C', rect(9000, 0))
  shared.deskA.x = 3450
  shared.deskA.w = 400
  const thirdDesk = { ...desk(third), productId: shared.deskA.productId, productSelection: { ...shared.deskA.productSelection } }
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'shared-cart-split-fixture', objects: [...shared.objects, third, thirdDesk] }
  serverCart = shared.cart.map(line => ({ ...line, zoneId: third.id, zoneName: third.name, qty: 2 }))
  await page.goto(root)
  await boundary(shared.roomA.id).waitFor()
  await page.getByTestId('tool-split').click()
  await openSplitDialog(shared.roomA.id, shared.roomB.id)
  await page.getByTestId('geometry-guard-confirm-clear').click()
  await page.getByText(/已拆分「共享清单 A」/).waitFor()
  assert.equal(await object(shared.deskA.id), undefined, '拆分清空位于重叠区的家具')
  assert.deepEqual(await cartLines(), [{ id: shared.cart[0].lineId, zoneId: third.id, qty: 1 }])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.waitForFunction(id => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.find(zone => zone.id === id)?.w === 4000 && !store.canvasCartBusy
  }, shared.roomA.id)
  for (const [item, zone] of [[shared.deskA, shared.roomA], [thirdDesk, third]]) {
    const restored = await object(item.id)
    const savedLine = serverCart.find(row => row.lineId === restored?.productSelection?.cartLineId)
    assert.equal(savedLine?.zoneId, zone.id, '恢复的家具引用归属同一房间')
    assert.equal(savedLine.qty, 1)
  }
  assert.equal((await object(shared.roomB.id)).w, 4000)
  await page.getByRole('button', { name: '恢复', exact: true }).click()
  await page.waitForFunction(id => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.objects.some(item => item.id === id) && !store.canvasCartBusy
  }, shared.deskA.id)
  assert.equal(serverCart.length, 1, '重做恢复拆分后的清单')

  // 模拟确认期间画布被更新；第一下确认只能刷新明细，第二下确认才提交。
  const stale = makeSplitFixture('STALE-DETAIL', '明细变化')
  const restoredColumn = stale.roomA.obstacles[0]
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'stale-detail-split-fixture', objects: stale.objects }
  serverCart = stale.cart
  await page.goto(root)
  await boundary(stale.roomA.id).waitFor()
  await page.evaluate(zoneId => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.updateObject(zoneId, { obstacles: [] })
  }, stale.roomA.id)
  const backgroundUndo = page.locator('.review-history button[aria-label="撤销"]')
  assert.equal(await backgroundUndo.isEnabled(), true, '确认前可以撤销删除柱')
  await page.getByTestId('tool-split').click()
  await openSplitDialog(stale.roomA.id, stale.roomB.id)
  const dialogContent = page.getByTestId('geometry-guard-content-' + stale.roomA.id)
  assert.doesNotMatch(await dialogContent.innerText(), /柱 1/)
  assert.equal(await backgroundUndo.isDisabled(), true, '确认期间禁用底层撤销按钮')
  assert.equal(await page.getByTestId('geometry-guard-close').evaluate(button => document.activeElement === button), true)
  for (const key of ['Shift+Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab']) {
    await page.keyboard.press(key)
    assert.equal(await page.getByTestId('geometry-guard-dialog').evaluate(panel => panel.contains(document.activeElement)), true,
      `${key} 后焦点留在确认弹窗内`)
  }
  await page.getByTestId('geometry-guard-confirm-clear').focus()
  await page.keyboard.press('Control+z')
  assert.equal((await object(stale.roomA.id)).obstacles?.length || 0, 0)
  const requestsBeforeRefresh = canvasCartRequests
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.undo()
  })
  assert.equal((await object(stale.roomA.id)).obstacles[0].obstacleId, restoredColumn.obstacleId)
  await page.getByTestId('geometry-guard-confirm-clear').click()
  await page.getByText(/画布内容已更新，请核对最新明细/).waitFor()
  assert.match(await dialogContent.innerText(), /柱 1/, '重新确认展示新加入的柱')
  assert.equal(canvasCartRequests, requestsBeforeRefresh, '旧明细的确认没有发起清空事务')
  assert.equal((await object(stale.roomA.id)).w, 4000)
  assert.equal((await object(stale.roomA.id)).obstacles[0].obstacleId, restoredColumn.obstacleId)
  await page.getByTestId('geometry-guard-confirm-clear').click()
  await page.getByText(/已拆分「明细变化 A」/).waitFor()
  assert.deepEqual((await object(stale.roomA.id)).obstacles, [])

  // 事务保存失败：不清空本地家具/购物车，几何保持原样，提示明确错误。
  const failureFixture = makeSplitFixture('FAIL', '失败')
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'failure-split-fixture', objects: failureFixture.objects }
  serverCart = failureFixture.cart
  await page.goto(root)
  await boundary(failureFixture.roomA.id).waitFor()
  await page.getByTestId('tool-split').click()
  await openSplitDialog(failureFixture.roomA.id, failureFixture.roomB.id)
  failNextTransaction = true
  await page.getByTestId('geometry-guard-confirm-clear').click()
  await page.getByTestId('geometry-guard-dialog').waitFor({ state: 'detached' })
  await page.locator('.review-toast').filter({ hasText: '无法拆分：' }).last().waitFor()
  const syncError = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').syncError)
  assert.ok(syncError, '保存失败保留明确保存错误')
  assert.equal((await object(failureFixture.roomA.id)).w, 4000, '保存失败保留原几何')
  assert.ok(await object('DESK-' + failureFixture.roomA.id), '保存失败保留家具')
  assert.deepEqual(await cartLines(), failureFixture.cart.map(row => ({ id: row.lineId, zoneId: row.zoneId, qty: row.qty })), '保存失败保留购物车')
  assert.equal(serverCart.length, 1, '保存失败不改服务端购物车')
  assert.ok(canvas.objects.some(item => item.id === failureFixture.roomA.id), '保存失败不改服务端画布')

  // 共享购物车行数量与引用不一致时，预览清空计划抛出明确提示，不产生未处理异常且不修改数据。
  const badA = room('BAD-CART-A', '异常清单 A', rect(0, 0))
  const badB = room('BAD-CART-B', '异常清单 B', rect(3000, 0))
  const badC = room('BAD-CART-C', '异常清单 C', rect(9000, 0))
  const badDeskA = { ...desk(badA), productId: 'P-BAD', productSelection: { productId: 'P-BAD', cartLineId: 'L-BAD' } }
  const badDeskC1 = { ...desk(badC), productId: 'P-BAD', productSelection: { productId: 'P-BAD', cartLineId: 'L-BAD' } }
  const badDeskC2 = { ...desk(badC), id: 'DESK-BAD-C2', productId: 'P-BAD', productSelection: { productId: 'P-BAD', cartLineId: 'L-BAD' } }
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'bad-cart-split-fixture', objects: [badA, badB, badC, badDeskA, badDeskC1, badDeskC2] }
  serverCart = [{ lineId: 'L-BAD', projectId: floorId, productId: 'P-BAD', zoneId: badA.id, zoneName: badA.name, qty: 1 }]
  await page.goto(root)
  await boundary(badA.id).waitFor()
  await page.getByTestId('tool-split').click()
  await openSplitDialog(badA.id, badB.id)
  await page.getByTestId('geometry-guard-confirm-clear').click()
  await page.getByTestId('geometry-guard-dialog').waitFor({ state: 'detached' })
  await page.locator('.review-toast').filter({ hasText: '无法拆分：共享选品数量不足，请先核对全案清单' }).waitFor()
  assert.equal((await object(badA.id)).w, 4000, '异常共享行不改几何')
  assert.ok(await object('DESK-' + badA.id), '异常共享行保留来源空间家具')
  assert.equal(serverCart.length, 1, '异常共享行不改服务端购物车')

  // 几何前置校验：不相连的两个空间直接报错，不弹出内容确认。
  const apartA = room('APART-A', '分离 A', rect(0, 0))
  const apartB = room('APART-B', '分离 B', rect(5000, 0))
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'apart-split-fixture', objects: [apartA, apartB, desk(apartA)] }
  serverCart = []
  await page.goto(root)
  await boundary(apartA.id).waitFor()
  await page.getByTestId('tool-split').click()
  await chooseRoom(apartA.id, 0.25)
  await chooseRoom(apartB.id, 0.75)
  await page.getByText('无法拆分：两个空间没有重叠区域，无需拆分', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('geometry-guard-dialog').count(), 0, '不相连空间不弹内容确认')
  assert.equal((await object(apartA.id)).w, 4000, '前置校验失败不修改几何')
  assert.ok(await object('DESK-' + apartA.id), '前置校验失败保留家具')

  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'restored-split-content-fixture', objects: splitA.objects }
  serverCart = splitA.cart
  await page.goto(root)
  await boundary(roomA.id).waitFor()
  await chooseRoom(roomA.id, 0.25)
  const channelsBefore = ((await object(roomA.id)).layoutPreferences?.channels || []).length
  await page.getByTestId('toolbar-channels').click()
  await page.getByTestId('add-channel-vertical').click()
  assert.equal((await object(roomA.id)).layoutPreferences.channels.length, channelsBefore + 1, '全层态能保存通道标注')
  const confirmIntersection = async () => {
    await page.getByTestId('tool-subtract').click()
    await page.getByTestId('subtract-mode-zones').click()
    await chooseRoom(roomA.id, 0.25)
    await chooseRoom(roomB.id, 0.75)
    await page.getByTestId('geometry-guard-dialog').waitFor()
  }
  await confirmIntersection()
  assert.equal(await page.getByTestId('geometry-guard-row').count(), 2)
  await page.getByTestId('geometry-guard-merge-undo').click()
  assert.ok(await object('DESK-' + roomA.id), '取消交集剔除保留原家具')
  await page.keyboard.press('Escape')
  await confirmIntersection()
  await page.getByTestId('geometry-guard-merge-clear').click()
  await page.getByText('已保留「相交 A」与「相交 B」的相交区域并生成新空间，原两个空间已删除，可撤销', { exact: true }).waitFor()
  assert.equal(await object(roomA.id), undefined)
  assert.equal(await object(roomB.id), undefined)
  assert.equal(await object('DESK-' + roomA.id), undefined)
  const remaining = canvas.objects.filter(item => item.kind === 'zone')
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].w, 1000, '新空间只保留交集')

  const bothA = room('BOTH-A', '双内容 A', rect(0, 0))
  const bothB = room('BOTH-B', '双内容 B', rect(3000, 0))
  const bothDeskA = { ...desk(bothA), productId: 'P-BOTH-A', productSelection: { productId: 'P-BOTH-A', cartLineId: 'L-BOTH-A' } }
  const bothDeskB = { ...desk(bothB), productId: 'P-BOTH-B', productSelection: { productId: 'P-BOTH-B', cartLineId: 'L-BOTH-B' } }
  const bothCart = [
    { lineId: 'L-BOTH-A', projectId: floorId, productId: 'P-BOTH-A', zoneId: bothA.id, zoneName: bothA.name, qty: 1 },
    { lineId: 'L-BOTH-B', projectId: floorId, productId: 'P-BOTH-B', zoneId: bothB.id, zoneName: bothB.name, qty: 1 },
  ]
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'both-content-split-fixture', objects: [bothA, bothB, bothDeskA, bothDeskB] }
  serverCart = bothCart
  await page.goto(root)
  await boundary(bothA.id).waitFor()
  await page.getByTestId('tool-split').click()
  await chooseRoom(bothA.id, 0.25)
  await chooseRoom(bothB.id, 0.75)
  await page.getByTestId('geometry-guard-dialog').waitFor()
  assert.equal(await page.getByTestId('geometry-guard-row').count(), 2, '两个空间都有内容时各列一行')
  assert.deepEqual(
    await page.getByTestId('geometry-guard-row').evaluateAll(rows => rows.map(row => row.getAttribute('data-zone-id'))),
    [bothA.id, bothB.id],
  )
  await page.getByTestId('geometry-guard-confirm-clear').click()
  await page.getByText('已拆分「双内容 A」与「双内容 B」的重叠部分；已清空空间内的家具、商品、购物车、障碍、泡泡区、通道和设施，可撤销', { exact: true }).waitFor()
  assert.equal(await object('DESK-' + bothA.id), undefined)
  assert.equal(await object('DESK-' + bothB.id), undefined)
  assert.deepEqual(await cartLines(), [], '两个来源空间的购物车行均已清空')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.waitForFunction(([first, second]) => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.find(zone => zone.id === first)?.w === 4000
      && store.zones.find(zone => zone.id === second)?.w === 4000 && !store.canvasCartBusy
  }, [bothA.id, bothB.id])
  assert.ok(await object('DESK-' + bothA.id), '一次撤销恢复两个空间全部家具')
  assert.ok(await object('DESK-' + bothB.id))
  assert.equal((await cartLines()).length, 2, '一次撤销恢复两个空间购物车行')

  const cleanA = room('CLEAN-A', '空空间 A', rect(0, 0))
  const cleanB = room('CLEAN-B', '空空间 B', rect(3000, 0))
  canvas = { ...canvas, revision: canvas.revision + 100, mode: 'overview', designZoneId: null,
    schemeToken: 'clean-split-fixture', objects: [cleanA, cleanB] }
  serverCart = []
  await page.goto(root)
  await boundary(cleanA.id).waitFor()
  await page.getByTestId('tool-split').click()
  await chooseRoom(cleanA.id, 0.25)
  await chooseRoom(cleanB.id, 0.75)
  await page.getByText('已拆分「空空间 A」与「空空间 B」的重叠部分，可撤销', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('geometry-guard-dialog').count(), 0, '两个空间均无内容时不弹窗')
  assert.equal((await object(cleanA.id)).w, 3000)
  assert.equal((await object(cleanB.id)).w, 3000)
  assert.deepEqual(errors, [])
  console.log('柱形剔除、门洞、全层通道、交集剔除及空间拆分回归通过，覆盖共享选品撤销重做、弹窗焦点和明细过期（模拟 API）')
} finally {
  await browser?.close()
  app.kill()
}
