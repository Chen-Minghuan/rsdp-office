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
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const { pathname } = new URL(route.request().url())
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, message: '成功', data }) })
    if (pathname === '/api/v1/office/projects' && route.request().method() === 'GET') return respond([defaultProject])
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

  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '加载工装示例（可撤销）', exact: true }).click()
  await confirmAllReviews(page)
  await page.getByRole('button', { name: '进入家具排版 →', exact: true }).click()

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
  const measureButton = page.getByRole('button', { name: '测距', exact: true })
  const measureText = async () => (await measureLinks.textContent()) || ''
  const measureMm = async () => Number(await measureLinks.locator('[data-link-mm]').first().getAttribute('data-link-mm'))

  // 1. 踢脚线 ↔ 家具：折线设施可作为端点并出读数（PR #84 评审问题）
  await measureButton.click()
  await clickSkirting(skirting.facilityId)
  await clickFurniture('MEASURE-DESK')
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('踢脚线–家具'), '踢脚线↔家具应出读数')
  assert.ok((await measureMm()) >= 0, '读数为有限毫米')
  await page.getByText('点击任意位置清除距离并退出测距').waitFor()
  await page.screenshot({ path: outDir + '/skirting-furniture.png' })
  await clickFurniture('MEASURE-DESK') // 任意点击清除并退出
  assert.equal(await measureLinks.count(), 0, '清除后连线消失')

  // 2. 家具 ↔ 墙：点墙边吸附，墙边绿色描边
  await measureButton.click()
  await clickFurniture('MEASURE-DESK')
  await clickWallEdge()
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('家具–墙'), '家具↔墙应出读数')
  assert.ok((await measureMm()) > 0, '家具到墙应有净距')
  assert.equal(await page.locator('svg[data-testid="measure-wall-highlight"] line').count(), 1, '被测墙边应绿色描边')
  await page.screenshot({ path: outDir + '/furniture-wall.png' })
  await clickFurniture('MEASURE-DESK')
  assert.equal(await measureLinks.count(), 0)

  // 3. 踢脚线 ↔ 墙：先点踢脚线再点墙边，出读数
  await measureButton.click()
  await clickSkirting(skirting.facilityId)
  await clickWallEdge()
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('踢脚线–墙'), '踢脚线↔墙应出读数')
  assert.ok((await measureMm()) >= 0)
  await page.screenshot({ path: outDir + '/skirting-wall.png' })
  await clickFurniture('MEASURE-DESK') // 任意点击清除并退出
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
  await clickFurniture('MEASURE-DESK')
  assert.equal(await measureLinks.count(), 0)

  // 5. 家具 ↔ 被通道覆盖的墙：点贴墙边缘（吸附容差内）应测到墙而不是通道
  await measureButton.click()
  await clickFurniture('MEASURE-DESK')
  await clickChannel('MEASURE-CH', 0.005)
  await measureLinks.waitFor()
  assert.ok((await measureText()).includes('家具–墙'), '点击贴墙边缘应测到墙而非通道')
  assert.ok((await measureMm()) > 0, '家具到被覆盖墙应有净距读数')
  await page.screenshot({ path: outDir + '/channel-covered-wall.png' })

  assert.deepEqual(errors, [], '页面不应有运行时错误')
  console.log('measure-anything e2e passed: skirting endpoint, wall edge snap, wall highlight, channel highlight, channel-covered wall')
} finally {
  await browser?.close()
  app.kill()
}
