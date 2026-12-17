import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 空间整体拖动回归（模拟 API + 独立预览服务）：
// 空间包含家具（含商品引用）、障碍、泡泡区、设施、通道与批注时，整体拖动后全部内容随空间同位移，
// 一次撤销同时恢复空间与全部内容。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const source = {
    analysisId: 'REVIEW-TEST', status: 'awaiting_confirm', sourceName: '平面图测试.png', inputMode: 'image',
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="-100 -100 8200 9200"><rect x="-100" y="-100" width="8200" height="9200" fill="white"/><rect x="0" y="0" width="6000" height="7200" fill="none" stroke="black" stroke-width="40"/></svg>').toString('base64'),
    previewBounds: { minX: -100, minY: -100, maxX: 8100, maxY: 9100 },
    drawingBounds: { minX: 0, minY: 0, maxX: 6000, maxY: 7200 },
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    rooms: [{ roomId: 'TEST-ROOM', label: '测试会议室', roomType: 'MEETING_ROOM', polygon: [[0, 0], [6000, 0], [6000, 7200], [0, 7200]], geometrySource: 'ai_vision' }],
  }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects') return route.fulfill({ json: { code: 200, data: [{
      projectId: 'OFFICE-PROJECT-001', name: '空间平移测试',
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层' }],
    }] } })
    const data = path === '/api/v1/floor-plan/REVIEW-TEST' ? source : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.goto(baseUrl + '/canvas?analysisId=REVIEW-TEST', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.locator('[data-review-space-id]').first().waitFor()
  async function sourceScreenPoint(point) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.locator('[data-layer="underlay"]').evaluate((group, pt) => {
      const transformed = new DOMPoint(pt[0], pt[1]).matrixTransform(group.getScreenCTM())
      return { x: transformed.x, y: transformed.y }
    }, point)
  }
  const seeded = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === 'TEST-ROOM')
    if (!zone) throw new Error('测试空间未导入')
    const factor = zone.reviewUnit === 'mm' ? -1 : 1
    const toWorldRing = ring => ring.map(([x, y]) => [x, y * factor])
    zone.obstacles = [{
      obstacleId: 'E2E-OB', kind: 'NO_PLACEMENT', spaceId: zone.id, excludesFloorArea: false,
      geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM',
        // 靠近空间左上角：拖动预览轮廓移开后障碍暂未随动，是最容易触发“未与所属空间相交”临时警告的位置。
        outer: toWorldRing([[40, 40], [160, 40], [160, 160], [40, 160]]),
        outerVertexIds: [], holes: [], holeVertexIds: [] },
    }]
    zone.layoutRegions = [{
      regionId: 'E2E-REGION', spaceId: zone.id, name: '泡泡图 1', shape: 'ellipse',
      polygonMm: toWorldRing([[2000, 2000], [3000, 2000], [3000, 2800], [2000, 2800]]),
      ellipseBoundsMm: toWorldRing([[2000, 2000], [3000, 2000], [3000, 2800], [2000, 2800]]),
      isPrimary: true, visible: true, enabled: true, wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 1200 }],
    }]
    zone.facilities = [{ facilityId: 'E2E-FAC', kind: 'POWER_OUTLET', spaceId: zone.id, shape: 'polygon',
      pointsMm: toWorldRing([[3000, 3000], [3150, 3000], [3150, 3150], [3000, 3150]]), visible: true }]
    zone.layoutPreferences = { strategy: 'template', targetSeats: 0, includeChairs: false, resizeMeetingTable: false, seatClearanceMm: 560, channels: [
      { id: 'E2E-CV', orientation: 'vertical', offsetMm: 2000, widthMm: 900, startMm: 1000, endMm: 5000 },
      { id: 'E2E-CH', orientation: 'horizontal', offsetMm: 2200, widthMm: 900, startMm: 1500, endMm: 4500 },
    ] }
    zone.measureLinks = [{ id: 'E2E-LINK', fromKind: 'point', fromId: 'p', fromPoint: [500, 500], toKind: 'wall', toId: 'w' }]
    const productSelection = { productId: 'E2E-P', variantId: 'E2E-V', cartLineId: 'E2E-C', sourceCanvasRevision: 1 }
    store.objects.push(
      { id: 'E2E-FURN', kind: 'furniture', zoneId: zone.id, x: 2500, y: 2500, w: 1200, h: 600, rotation: 90, productId: 'E2E-P', productSelection, layoutConfirmed: true },
      { id: 'E2E-NOTE', kind: 'note', zoneId: zone.id, x: 800, y: 800, text: '跟随空间' },
      { id: 'E2E-ARROW', kind: 'arrow', zoneId: zone.id, x: 700, y: 700, x2: 900, y2: 950 },
      { id: 'E2E-REF', kind: 'reference', zoneId: zone.id, x: 600, y: 600, caption: '参考' },
    )
    return {
      reviewUnit: zone.reviewUnit, factor, polygon: zone.polygon,
      obstacles: JSON.parse(JSON.stringify(zone.obstacles)),
      layoutRegions: JSON.parse(JSON.stringify(zone.layoutRegions)),
      facilities: JSON.parse(JSON.stringify(zone.facilities)),
      channels: JSON.parse(JSON.stringify(zone.layoutPreferences.channels)),
      measureLinks: JSON.parse(JSON.stringify(zone.measureLinks)),
      furniture: { x: 2500, y: 2500, productSelection }, note: { x: 800, y: 800 }, arrow: { x: 700, y: 700, x2: 900, y2: 950 }, reference: { x: 600, y: 600 },
    }
  })
  assert.equal(seeded.reviewUnit, 'mm', '校准后的毫米空间使用 WORLD_MM 换算')
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  await page.locator('[data-layer="contour-editor"]').waitFor()
  const moveStart = await sourceScreenPoint([1000, 1000])
  const roomCardState = () => page.locator('.review-room-item', { hasText: '测试会议室' }).evaluate((item) => {
    const card = item.querySelector('.review-room-card')
    return {
      hasProblem: !!card?.classList.contains('has-problem'),
      badge: item.querySelector('.review-badge')?.textContent?.trim() || '',
      hint: item.querySelector('.review-room-hint')?.textContent?.trim() || '',
    }
  })
  await page.mouse.move(moveStart.x, moveStart.y)
  await page.mouse.down()
  await page.mouse.move(moveStart.x + 40, moveStart.y + 30, { steps: 5 })
  // 松手前：空间内容尚未提交同步，空间列表不得显示“柱或禁放区未与所属空间相交”等临时警告或“需修正”。
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const draggingState = await roomCardState()
  assert.equal(draggingState.hasProblem, false, `拖动期间空间列表不应标记问题: ${JSON.stringify(draggingState)}`)
  assert.notEqual(draggingState.badge, '需修正', '拖动期间不应显示需修正')
  assert.ok(!draggingState.hint.includes('禁放区'), `拖动期间不应显示临时障碍警告: ${draggingState.hint}`)
  await page.mouse.up()
  // 松手后：空间与内容已原子平移，空间列表恢复检查且不出现误报。
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const droppedState = await roomCardState()
  assert.equal(droppedState.hasProblem, false, `松手后空间列表不应误报: ${JSON.stringify(droppedState)}`)
  assert.notEqual(droppedState.badge, '需修正', '松手后不应显示需修正')
  assert.ok(!droppedState.hint.includes('禁放区'), `松手后不应显示障碍警告: ${droppedState.hint}`)
  // 松手后空间列表恢复检查：制造真实越界障碍应立即重新出现警告（验证抑制未卡在拖动状态）。
  const probeState = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === 'TEST-ROOM')
    const original = zone.obstacles
    const copy = JSON.parse(JSON.stringify(original))
    const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    zone.obstacles = [{ ...copy[0], geometry: { ...copy[0].geometry, outer: [[20000, 0], [20100, 0], [20100, 100], [20000, 100]] } }]
    await frames()
    const item = [...document.querySelectorAll('.review-room-item')].find(el => el.textContent?.includes('测试会议室'))
    const result = {
      hasProblem: !!item?.querySelector('.review-room-card.has-problem'),
      badge: item?.querySelector('.review-badge')?.textContent?.trim() || '',
      hint: item?.querySelector('.review-room-hint')?.textContent?.trim() || '',
    }
    zone.obstacles = original
    await frames()
    return result
  })
  assert.equal(probeState.hasProblem, true, `松手后应恢复问题检查: ${JSON.stringify(probeState)}`)
  assert.equal(probeState.badge, '需修正')
  assert.ok(probeState.hint.includes('禁放区'), `松手后应能再次显示障碍警告: ${probeState.hint}`)
  const afterMove = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === 'TEST-ROOM')
    return {
      zone: JSON.parse(JSON.stringify({ polygon: zone.polygon, x: zone.x, y: zone.y, obstacles: zone.obstacles, layoutRegions: zone.layoutRegions, facilities: zone.facilities, layoutPreferences: zone.layoutPreferences, measureLinks: zone.measureLinks, sourcePolygon: zone.sourcePolygon })),
      furniture: JSON.parse(JSON.stringify(store.objects.find(item => item.id === 'E2E-FURN'))),
      note: store.objects.find(item => item.id === 'E2E-NOTE'),
      arrow: store.objects.find(item => item.id === 'E2E-ARROW'),
      reference: store.objects.find(item => item.id === 'E2E-REF'),
      undoStack: store.undoStack.length,
    }
  })
  const dx = afterMove.zone.polygon[0][0] - seeded.polygon[0][0]
  const dy = afterMove.zone.polygon[0][1] - seeded.polygon[0][1]
  assert.ok(Math.abs(dx) > 10 && Math.abs(dy) > 10, `空间应已位移: ${dx}, ${dy}`)
  const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message || ''} expected ${expected}, got ${actual}`)
  seeded.polygon.forEach(([x, y], i) => {
    near(afterMove.zone.polygon[i][0] - x, dx, '轮廓 dx')
    near(afterMove.zone.polygon[i][1] - y, dy, '轮廓 dy')
  })
  assert.deepEqual(afterMove.zone.sourcePolygon, seeded.polygon, '原始识别轮廓不随平移修改')
  near(afterMove.zone.x, seeded.polygon[0][0] + dx, '包围盒 x')
  near(afterMove.zone.y, Math.min(...seeded.polygon.map(p => p[1])) + dy, '包围盒 y')
  near(afterMove.furniture.x - seeded.furniture.x, dx, '家具 x')
  near(afterMove.furniture.y - seeded.furniture.y, dy, '家具 y')
  assert.deepEqual(afterMove.furniture.productSelection, seeded.furniture.productSelection, '商品引用随家具保留')
  assert.equal(afterMove.furniture.rotation, 90)
  near(afterMove.note.x - seeded.note.x, dx, '批注 x')
  near(afterMove.note.y - seeded.note.y, dy, '批注 y')
  near(afterMove.arrow.x - seeded.arrow.x, dx, '箭头起点 x')
  near(afterMove.arrow.y2 - seeded.arrow.y2, dy, '箭头终点 y')
  near(afterMove.reference.x - seeded.reference.x, dx, '参考图 x')
  near(afterMove.reference.y - seeded.reference.y, dy, '参考图 y')
  const worldDy = dy * seeded.factor
  afterMove.zone.obstacles[0].geometry.outer.forEach(([x, y], i) => {
    near(x - seeded.obstacles[0].geometry.outer[i][0], dx, '障碍 x')
    near(y - seeded.obstacles[0].geometry.outer[i][1], worldDy, '障碍 y')
  })
  afterMove.zone.layoutRegions[0].polygonMm.forEach(([x, y], i) => {
    near(x - seeded.layoutRegions[0].polygonMm[i][0], dx, '布置区 x')
    near(y - seeded.layoutRegions[0].polygonMm[i][1], worldDy, '布置区 y')
  })
  afterMove.zone.layoutRegions[0].ellipseBoundsMm.forEach(([x, y], i) => {
    near(x - seeded.layoutRegions[0].ellipseBoundsMm[i][0], dx, '椭圆控制框 x')
    near(y - seeded.layoutRegions[0].ellipseBoundsMm[i][1], worldDy, '椭圆控制框 y')
  })
  assert.deepEqual(afterMove.zone.layoutRegions[0].wallOffsetsMm, seeded.layoutRegions[0].wallOffsetsMm, '墙距量测保留')
  afterMove.zone.facilities[0].pointsMm.forEach(([x, y], i) => {
    near(x - seeded.facilities[0].pointsMm[i][0], dx, '设施 x')
    near(y - seeded.facilities[0].pointsMm[i][1], worldDy, '设施 y')
  })
  const vertical = afterMove.zone.layoutPreferences.channels.find(c => c.id === 'E2E-CV')
  const verticalBefore = seeded.channels.find(c => c.id === 'E2E-CV')
  near(vertical.offsetMm - verticalBefore.offsetMm, dx, '纵向通道位置随 x')
  near(vertical.startMm - verticalBefore.startMm, dy, '纵向通道起点随 y')
  near(vertical.endMm - verticalBefore.endMm, dy, '纵向通道终点随 y')
  const horizontal = afterMove.zone.layoutPreferences.channels.find(c => c.id === 'E2E-CH')
  const horizontalBefore = seeded.channels.find(c => c.id === 'E2E-CH')
  near(horizontal.offsetMm - horizontalBefore.offsetMm, dy, '横向通道位置随 y')
  near(horizontal.startMm - horizontalBefore.startMm, dx, '横向通道起点随 x')
  near(horizontal.endMm - horizontalBefore.endMm, dx, '横向通道终点随 x')
  near(afterMove.zone.measureLinks[0].fromPoint[0] - seeded.measureLinks[0].fromPoint[0], dx, '测距点 x')
  near(afterMove.zone.measureLinks[0].fromPoint[1] - seeded.measureLinks[0].fromPoint[1], dy, '测距点 y')

  // 一次撤销同时恢复空间和全部内容，证明处于同一条历史记录。
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  const restored = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === 'TEST-ROOM')
    return {
      zone: JSON.parse(JSON.stringify({ polygon: zone.polygon, obstacles: zone.obstacles, layoutRegions: zone.layoutRegions, facilities: zone.facilities, layoutPreferences: zone.layoutPreferences, measureLinks: zone.measureLinks })),
      furniture: JSON.parse(JSON.stringify(store.objects.find(item => item.id === 'E2E-FURN'))),
      note: store.objects.find(item => item.id === 'E2E-NOTE'),
      arrow: store.objects.find(item => item.id === 'E2E-ARROW'),
      reference: store.objects.find(item => item.id === 'E2E-REF'),
    }
  })
  assert.deepEqual(restored.zone.polygon, seeded.polygon, '撤销恢复空间轮廓')
  assert.deepEqual(restored.zone.obstacles, seeded.obstacles, '撤销恢复障碍')
  assert.deepEqual(restored.zone.layoutRegions, seeded.layoutRegions, '撤销恢复布置区')
  assert.deepEqual(restored.zone.facilities, seeded.facilities, '撤销恢复设施')
  assert.deepEqual(restored.zone.layoutPreferences.channels, seeded.channels, '撤销恢复通道')
  assert.deepEqual(restored.zone.measureLinks, seeded.measureLinks, '撤销恢复测距点')
  near(restored.furniture.x, seeded.furniture.x, '撤销恢复家具 x')
  near(restored.furniture.y, seeded.furniture.y, '撤销恢复家具 y')
  near(restored.note.x, seeded.note.x, '撤销恢复批注')
  near(restored.arrow.x2, seeded.arrow.x2, '撤销恢复箭头')
  near(restored.reference.y, seeded.reference.y, '撤销恢复参考图')
  assert.deepEqual(pageErrors, [], '拖动与撤销过程无页面异常')
  console.log('zone move e2e passed')
} finally {
  await browser?.close()
  app.kill()
}
