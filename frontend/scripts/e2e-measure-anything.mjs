import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'

// LAYOUT-052 一次性测距泛化回归（模拟 API）：
// 踢脚线（折线设施）可作为测距端点出读数（PR #84 评审修复）；
// 墙体每条边可点选吸附测距并有绿色描边高亮；家具↔墙、踢脚线↔墙均出读数。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const outDir = process.env.OUT_DIR || '../output/measure-anything'
await mkdir(outDir, { recursive: true })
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
  const reviewMock = createReviewConfirmMock()
  const defaultProject = {
    projectId: 'OFFICE-PROJECT-001', name: '默认办公项目', customerRequirements: '', requirementsRevision: 1,
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], referenceImages: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  const analysis = {
    analysisId: 'MEASURE-ANYTHING', analysisRevision: 1, sourceName: '测距测试.dxf', status: 'awaiting_confirm',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    rooms: [
      { roomId: 'ROOM-001', label: '第一房间', roomType: 'OPEN_OFFICE', polygon: [[0, 0], [10000, 0], [10000, -8000], [0, -8000]] },
      { roomId: 'ROOM-002', label: '第二房间', roomType: 'MEETING_ROOM', polygon: [[11000, 0], [15000, 0], [15000, -6000], [11000, -6000]] },
    ],
  }
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const { pathname } = new URL(route.request().url())
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, message: '成功', data }) })
    if (pathname === '/api/v1/office/projects' && route.request().method() === 'GET') return respond([defaultProject])
    if (pathname.endsWith('/floor-plan/' + analysis.analysisId)) return respond(analysis)
    return respond(pathname.endsWith('/OFFICE-PROJECT-001') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const stored = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('rsdp-office-v01'))
    return key ? JSON.parse(localStorage.getItem(key)) : null
  })
  const zoneState = () => stored().then(state => state.objects.find(item => item.id === 'ROOM-001'))
  const facilities = () => zoneState().then(zone => zone.facilities || [])
  async function zoneBox() {
    const box = await page.locator('polygon[data-id="ROOM-001"]').boundingBox()
    assert.ok(box, '空间轮廓应渲染')
    return box
  }
  async function dragOnZone(left, top, right, bottom) {
    const box = await zoneBox()
    await page.mouse.move(box.x + box.width * left, box.y + box.height * top)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * right, box.y + box.height * bottom, { steps: 8 })
    await page.mouse.up()
  }
  /** 家具未覆盖的相对坐标（避开自动排版占位的区域）。 */
  async function freeFraction(candidates) {
    const state = await stored()
    const zone = state.objects.find(item => item.id === 'ROOM-001')
    const xs = zone.polygon.map(point => point[0])
    const ys = zone.polygon.map(point => point[1])
    const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
    const items = state.objects.filter(item => item.kind === 'furniture')
    const free = (fx, fy) => {
      const x = bounds.minX + (bounds.maxX - bounds.minX) * fx
      const y = bounds.minY + (bounds.maxY - bounds.minY) * fy
      return !items.some(item => x > item.x - 100 && x < item.x + item.w + 100 && y > item.y - 100 && y < item.y + item.h + 100)
    }
    for (const [fx, fy] of candidates) if (free(fx, fy)) return [fx, fy]
    return candidates[0]
  }
  /** 两个相邻空闲点（踢脚线两端）。 */
  async function freePair() {
    for (const [fx, fy] of [[0.45, 0.92], [0.5, 0.06], [0.4, 0.52], [0.62, 0.3]]) {
      const pair = await freeFraction([[fx, fy]])
      const next = await freeFraction([[pair[0] + 0.12, pair[1]], [pair[0] - 0.12, pair[1]]])
      if (Math.abs(next[0] - pair[0]) > 0.05) return [pair, next]
    }
    return [[0.45, 0.92], [0.57, 0.92]]
  }

  await page.goto(baseUrl + '/canvas?analysisId=' + analysis.analysisId, { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 第一房间', exact: true }).click()
  await confirmAllReviews(page)
  await page.getByTestId('enter-room').click()
  await page.getByTestId('product-scheme').waitFor()

  // 准备 1：通过 pinia store 注入一件家具（坐标落在空间轮廓包围盒内），无需刷新
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.objects.find(item => item.id === 'ROOM-001')
    const xs = zone.polygon.map(point => point[0])
    const ys = zone.polygon.map(point => point[1])
    const minX = Math.min(...xs), maxX = Math.max(...xs)
    const minY = Math.min(...ys), maxY = Math.max(...ys)
    store.objects.push({
      id: 'MEASURE-DESK', kind: 'furniture', zoneId: 'ROOM-001', label: '测距用桌', productId: '',
      x: Math.round(minX + (maxX - minX) * 0.4), y: Math.round(minY + (maxY - minY) * 0.4),
      w: 1200, h: 600, rotation: 0,
    })
  })
  await page.locator('.board-element[data-id="MEASURE-DESK"]').waitFor()

  // 准备 2：画一条踢脚线（沿墙拖绘，端点自动贴墙）
  const [skirtA, skirtB] = await freePair()
  await page.getByTestId('toolbar-facilities').click()
  await page.getByTestId('facility-tool-SKIRTING').click()
  await dragOnZone(skirtA[0], skirtA[1], skirtB[0], skirtB[1])
  const skirting = (await facilities()).at(-1)
  assert.equal(skirting.kind, 'SKIRTING')
  assert.equal(skirting.shape, 'polyline')

  async function clickFurniture(id) {
    const box = await page.locator('.board-element[data-id="' + id + '"]').boundingBox()
    assert.ok(box, '家具元素应渲染')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  /** 点击踢脚线：沿透明命中线段探测未被遮挡的点。 */
  async function clickSkirting(id) {
    const box = await page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="' + id + '"]').first().boundingBox()
    assert.ok(box, '踢脚线应渲染')
    for (const fx of [0.5, 0.3, 0.7, 0.12, 0.88]) {
      const x = box.x + box.width * fx
      const y = box.y + box.height / 2
      const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('data-facility-id') || '', [x, y])
      if (hit !== id) continue
      await page.mouse.click(x, y)
      return
    }
    assert.fail('踢脚线命中点未找到')
  }
  /** 点击墙边：沿四条边内侧探测未被标注/家具遮挡、落在空间多边形上的点。 */
  async function clickWallEdge() {
    const box = await zoneBox()
    const candidates = []
    for (const f of [0.3, 0.5, 0.7, 0.2, 0.8, 0.4, 0.6]) candidates.push([f, 0.012], [f, 0.988], [0.012, f], [0.988, f])
    for (const [fx, fy] of candidates) {
      const x = box.x + box.width * fx
      const y = box.y + box.height * fy
      const hit = await page.evaluate(([px, py]) => {
        const el = document.elementFromPoint(px, py)
        return el?.classList?.contains('board-element') ? el.getAttribute('data-id') || '' : ''
      }, [x, y])
      if (hit !== 'ROOM-001') continue
      await page.mouse.click(x, y)
      return
    }
    assert.fail('可点击的墙边点未找到')
  }
  const measureLinks = page.getByTestId('canvas-measure-links')
  const currentMeasurement = measureLinks.locator('[data-link-id="current-measurement"]')
  const pendingPoint = page.getByTestId('measure-pending-point')
  const measurePreview = page.getByTestId('measure-preview')
  const axisGuides = page.getByTestId('measure-axis-guides')
  const horizontalGuide = page.getByTestId('measure-horizontal-guide')
  const verticalGuide = page.getByTestId('measure-vertical-guide')
  const measureButton = page.getByRole('button', { name: '测距', exact: true })
  const measureToolbarHint = page.getByTestId('measure-toolbar-hint')
  const measureText = async () => (await measureLinks.textContent()) || ''
  const measureMm = async () => Number(await measureLinks.locator('[data-link-mm]').first().getAttribute('data-link-mm'))

  // 1. 踢脚线 ↔ 家具：折线设施可作为端点并出读数（PR #84 评审问题）
  await measureButton.hover()
  assert.equal(await measureButton.getAttribute('title'), null, '测距不再使用原生悬停提示')
  assert.equal(await measureToolbarHint.count(), 0, '悬停测距按钮不显示提示')
  await measureButton.click()
  await measureToolbarHint.waitFor()
  await page.screenshot({ path: outDir + '/measure-toolbar-hint.png' })
  await page.waitForTimeout(3200)
  assert.equal(await measureToolbarHint.count(), 0, '点击提示应在 3 秒后自动消失')
  await clickSkirting(skirting.facilityId)
  await clickFurniture('MEASURE-DESK')
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('踢脚线–家具'), '踢脚线↔家具应出读数')
  assert.ok((await measureMm()) >= 0, '读数为有限毫米')
  await page.getByText('再次点击开始新一次测量，Esc 退出测距').waitFor()
  await page.screenshot({ path: outDir + '/skirting-furniture.png' })
  await page.keyboard.press('Escape')
  assert.equal(await measureLinks.count(), 0, 'Esc 退出后连线消失')

  // 2. 家具 ↔ 墙：点墙边吸附，墙边绿色描边
  await measureButton.click()
  await clickFurniture('MEASURE-DESK')
  await clickWallEdge()
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('家具–墙'), '家具↔墙应出读数')
  assert.ok((await measureMm()) > 0, '家具到墙应有净距')
  assert.equal(await page.locator('svg[data-testid="measure-wall-highlight"] line').count(), 1, '被测墙边应绿色描边')
  await page.screenshot({ path: outDir + '/furniture-wall.png' })
  await page.keyboard.press('Escape')
  assert.equal(await measureLinks.count(), 0)

  // 3. 踢脚线 ↔ 墙：先点踢脚线再点墙边，出读数
  await measureButton.click()
  await clickSkirting(skirting.facilityId)
  await clickWallEdge()
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('踢脚线–墙'), '踢脚线↔墙应出读数')
  assert.ok((await measureMm()) >= 0)
  await page.screenshot({ path: outDir + '/skirting-wall.png' })
  await page.keyboard.press('Escape')
  assert.equal(await measureLinks.count(), 0)

  // 准备 3：注入一条贴左墙的纵向通道（offsetMm = 0 即贴墙）
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.objects.find(item => item.id === 'ROOM-001')
    zone.layoutPreferences = { ...(zone.layoutPreferences || {}), channels: [{ id: 'MEASURE-CH', orientation: 'vertical', offsetMm: 0, widthMm: 900 }] }
  })
  const channelDiv = page.locator('[data-channel-id="MEASURE-CH"]')
  await channelDiv.waitFor()

  /** 点击通道条带：fx=0.5 中部，fx=0.005 贴墙边缘（距墙约 4.5mm，在吸附容差内）。 */
  async function clickChannel(id, fx) {
    const box = await page.locator('[data-channel-id="' + id + '"]').boundingBox()
    assert.ok(box, '通道条带应渲染')
    await page.mouse.click(box.x + box.width * fx, box.y + box.height / 2)
  }

  // 4. 家具 ↔ 通道：点条带中部测通道，通道应变绿
  await measureButton.click()
  await clickFurniture('MEASURE-DESK')
  await clickChannel('MEASURE-CH', 0.5)
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('家具–通道'), '家具↔通道应出读数')
  const channelBorder = await channelDiv.evaluate(el => getComputedStyle(el).borderColor + '|' + getComputedStyle(el).borderStyle)
  assert.equal(channelBorder, 'rgb(22, 163, 74)|solid', '被测通道应显示绿色实线边框')
  await page.screenshot({ path: outDir + '/furniture-channel.png' })
  await page.keyboard.press('Escape')
  assert.equal(await measureLinks.count(), 0)

  // 5. 家具 ↔ 被通道覆盖的墙：点贴墙边缘（吸附容差内）应测到墙而不是通道
  await measureButton.click()
  await clickFurniture('MEASURE-DESK')
  await clickChannel('MEASURE-CH', 0.005)
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('家具–墙'), '点击贴墙边缘应测到墙而非通道')
  assert.ok((await measureMm()) > 0, '家具到被覆盖墙应有净距读数')
  await page.screenshot({ path: outDir + '/channel-covered-wall.png' })

  // 6. 单入口测距（GEOM-020 合并量底图）：端点自动识别，空白=坐标点；再点开始新一次，Esc 退出
  const objectCountBefore = (await stored()).objects.length
  await page.keyboard.press('Escape')
  await measureButton.click()
  async function worldScreen(x, y, zoneId = 'ROOM-001') {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.locator('polygon[data-id="' + zoneId + '"]').evaluate((el, pt) => {
      const projected = new DOMPoint(pt[0], pt[1]).matrixTransform(el.getScreenCTM())
      return { x: projected.x, y: projected.y }
    }, [x, y])
  }
  async function moveWorld(x, y, zoneId = 'ROOM-001') {
    const screen = await worldScreen(x, y, zoneId)
    await page.mouse.move(screen.x, screen.y)
  }
  async function clickWorld(x, y, zoneId = 'ROOM-001') {
    const screen = await worldScreen(x, y, zoneId)
    await page.mouse.click(screen.x, screen.y)
  }
  // 6a 第一下点击立即显示圆点；移动后出现吸轴预览线与实时读数，第二点点击后定稿
  await clickWorld(1800, 2160)
  await pendingPoint.waitFor()
  assert.equal(await currentMeasurement.count(), 0, '只有第一端点时不应生成正式读数')
  assert.equal(await measurePreview.count(), 0, '第一下点击先显示点，不显示 0mm 假读数')
  await page.screenshot({ path: outDir + '/ruler-first-point.png' })
  await moveWorld(3000, 2170)
  await measurePreview.waitFor()
  await axisGuides.waitFor({ state: 'attached' })
  assert.equal(await axisGuides.getAttribute('data-snap-axis'), 'horizontal', '接近水平时辅助线标记水平吸附')
  assert.equal(await horizontalGuide.count(), 1, '水平吸附时显示水平辅助线')
  assert.equal(await verticalGuide.count(), 0, '水平吸附后不保留垂直分量')
  assert.ok(Math.abs(Number(await measurePreview.getAttribute('data-preview-mm')) - 1200) <= 2, '悬停预览应实时显示吸轴后的 1200mm')
  assert.ok(!((await measurePreview.textContent()) || '').includes('宽'), '水平预览与最终读数同样吸轴')
  await page.screenshot({ path: outDir + '/ruler-preview.png' })
  await clickWorld(3000, 2170)
  await currentMeasurement.waitFor()
  assert.equal(await measurePreview.count(), 0, '第二点后预览转为正式读数')
  assert.equal(await pendingPoint.count(), 0, '第二点后待定标记清除')
  assert.ok(!(await measureText()).includes('宽'), '两点水平吸轴只给单向长度')
  assert.ok(Math.abs((await measureMm()) - 1200) <= 2, '横向读数应为 1200mm')
  await page.screenshot({ path: outDir + '/ruler-horizontal.png' })
  // 6b 再点开始新一次（旧读数清除、工具不退出），斜向给宽深与斜距
  await clickWorld(1800, 2160)
  await pendingPoint.waitFor()
  assert.equal(await currentMeasurement.count(), 0, '再点开始新一次，旧读数清除')
  assert.equal(await measureButton.getAttribute('aria-pressed'), 'true', '空白点击不再退出测距')
  await moveWorld(3000, 3600)
  await measurePreview.waitFor()
  await axisGuides.waitFor({ state: 'attached' })
  assert.equal(await axisGuides.getAttribute('data-snap-axis'), '', '斜向轨迹不误标为轴向吸附')
  assert.equal(await horizontalGuide.count(), 1, '斜向显示水平投影辅助线')
  assert.equal(await verticalGuide.count(), 1, '斜向显示垂直投影辅助线')
  await page.screenshot({ path: outDir + '/ruler-axis-guides.png' })
  await clickWorld(3000, 3600)
  await currentMeasurement.waitFor()
  assert.equal(await axisGuides.count(), 0, '第二点后辅助预览随待定状态清除')
  const diagonalText = (await measureText()).trim()
  const parts = diagonalText.match(/宽 ([\d,]+) × 深 ([\d,]+) mm · 斜距 ([\d,]+) mm/)
  assert.ok(parts, '斜向读数格式：' + diagonalText)
  assert.ok(Math.abs(Number(parts[1].replace(/,/g, '')) - 1200) <= 2 && Math.abs(Number(parts[2].replace(/,/g, '')) - 1440) <= 2 && Math.abs(Number(parts[3].replace(/,/g, '')) - 1875) <= 2, '斜向读数数值：' + diagonalText)
  await page.screenshot({ path: outDir + '/ruler-diagonal.png' })
  // 6c 对象 ↔ 底图坐标点：家具边缘到该点的最短距离，悬停时也实时预览
  await clickFurniture('MEASURE-DESK')
  await moveWorld(1800, 2160)
  await measurePreview.waitFor()
  assert.ok(((await measurePreview.textContent()) || '').includes('家具–位置'), '对象端点也可预览到底图位置的距离')
  assert.ok(Number(await measurePreview.getAttribute('data-preview-mm')) > 0, '对象预览应有距离读数')
  await clickWorld(1800, 2160)
  await currentMeasurement.waitFor()
  assert.ok((await measureText()).includes('家具–位置'), '对象与坐标点可混测')
  assert.ok((await measureMm()) > 0, '对象到点应有距离读数')
  await page.screenshot({ path: outDir + '/furniture-point.png' })
  // 6d 待定端点与预览中按 Esc：点、预览线、读数全部退出，量底图不新增画布对象
  await clickWorld(1800, 2160)
  await pendingPoint.waitFor()
  await moveWorld(3000, 3600)
  await measurePreview.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await measureLinks.count(), 0)
  assert.equal(await pendingPoint.count(), 0, 'Esc 清除待定端点')
  assert.equal(await measurePreview.count(), 0, 'Esc 清除悬停预览')
  assert.equal(await measureButton.getAttribute('aria-pressed'), 'false', 'Esc 退出测距')
  assert.equal((await stored()).objects.length, objectCountBefore, '量底图不新增画布对象')

  // 7. 切换空间：待定起点、悬停预览、正式读数和高亮全部清理，新房间点击只能开始新测量。
  async function switchRoom(zoneId) {
    const entered = await page.evaluate(id => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      return store.enterDesign(id)
    }, zoneId)
    assert.equal(entered, true, '测试房间已完成复核且不重叠，可正常切换')
    await page.waitForURL(new RegExp('zoneId=' + zoneId))
    await page.locator('polygon[data-id="' + zoneId + '"]').waitFor()
  }
  await measureButton.click()
  await clickWorld(1800, 2160)
  await pendingPoint.waitFor()
  await moveWorld(3000, 3600)
  await measurePreview.waitFor()
  await switchRoom('ROOM-002')
  assert.equal(await pendingPoint.count(), 0, '切换空间后上一房间的起点消失')
  assert.equal(await measurePreview.count(), 0, '切换空间后上一房间的预览与辅助线消失')
  assert.equal(await measureLinks.count(), 0, '切换空间后没有旧读数')
  assert.equal(await measureButton.getAttribute('aria-pressed'), 'true', '切换空间只清理本次测量，不退出测距工具')
  const secondPoint = await page.locator('polygon[data-id="ROOM-002"]').evaluate(polygon => {
    const points = polygon.points
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (let index = 0; index < points.numberOfItems; index++) {
      const point = points.getItem(index)
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x)
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y)
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
  })
  await clickWorld(secondPoint.x, secondPoint.y, 'ROOM-002')
  await pendingPoint.waitFor()
  assert.equal(await currentMeasurement.count(), 0, '新房间第一次点击不得与旧起点生成跨房间读数')

  await switchRoom('ROOM-001')
  await clickFurniture('MEASURE-DESK')
  await clickWallEdge()
  await currentMeasurement.waitFor()
  assert.equal(await page.locator('svg[data-testid="measure-wall-highlight"] line').count(), 1, '切回后建立一条带墙高亮的正式测量')
  await switchRoom('ROOM-002')
  assert.equal(await currentMeasurement.count(), 0, '切换空间后上一房间的正式读数消失')
  assert.equal(await page.locator('svg[data-testid="measure-wall-highlight"] line').count(), 0, '切换空间后旧墙边高亮消失')

  // 8. 两件家具的外接矩形重叠，实际旋转轮廓相距约 27.8 mm。
  await switchRoom('ROOM-001')
  await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.objects.push(
      { id: 'OBLIQUE-DESK', kind: 'furniture', zoneId: 'ROOM-001', label: '斜转家具', x: 7000, y: 2200, w: 1000, h: 1000, rotation: 45 },
      { id: 'NEAR-DESK', kind: 'furniture', zoneId: 'ROOM-001', label: '相邻家具', x: 7000, y: 2200, w: 126.8, h: 126.8, rotation: 0 },
    )
  })
  await clickFurniture('OBLIQUE-DESK')
  await clickFurniture('NEAR-DESK')
  await currentMeasurement.waitFor()
  assert.equal(await measureMm(), 28, '读数四舍五入为 28 mm，不误报 0 mm')
  assert.match(await currentMeasurement.locator('text').textContent(), /28 mm$/)
  const lineLength = await currentMeasurement.locator('line').evaluate(line =>
    Math.hypot(line.x1.baseVal.value - line.x2.baseVal.value, line.y1.baseVal.value - line.y2.baseVal.value))
  assert.ok(Math.abs(lineLength - 27.8) < 0.06, '净距标注连接实际轮廓的最近点')
  await page.getByRole('button', { name: '旋转场景视图', exact: true }).click()
  assert.equal(await measureMm(), 28, '旋转视图不改变毫米净距')
  await page.keyboard.press('Escape')

  assert.deepEqual(errors, [], '页面不应有运行时错误')
  console.log('measure-anything e2e passed: click hint with 3s dismiss, skirting endpoint, wall edge snap, wall/channel highlight, underlay ruler, first-point preview, horizontal/vertical guides and axis snapping')
} finally {
  await browser?.close()
  app.kill()
}
