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
      const body = request.postDataJSON()
      canvas = { ...body.canvas, projectId: floorId, schemeToken: body.canvas.schemeToken || 'geometry-scheme' }
      return ok({ canvas, cart: [] })
    }
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') canvas = { ...canvas, ...request.postDataJSON() }
      return ok(canvas)
    }
    if (path.endsWith('/spaces/A/review-confirm')) {
      return ok({ spaceId: 'A', status: 'CONFIRMED', confirmSource: 'SYSTEM_AUTO', canvasRevision: canvas.revision })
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
  await page.getByTestId('design-constraint-editor').getByRole('button', { name: '换向', exact: true }).click()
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
  assert.deepEqual(errors, [])
  console.log('柱形剔除隔离、斜墙外开门保存与墙角换向失败反馈通过（模拟 API）')
} finally {
  await browser?.close()
  app.kill()
}
