import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'
import { reviewFloorAnalysis } from './helpers/review-floor-mock.mjs'

// 两个画布共用多边形泡泡图草稿的聚焦模拟回归；不依赖其他旧 UI 基线场景。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd,
  env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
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
    projectId: 'OFFICE-PROJECT-001', name: '多边形草稿测试', customerRequirements: '', requirementsRevision: 1,
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const { pathname } = new URL(route.request().url())
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, message: '成功', data }) })
    if (pathname === '/api/v1/office/projects' && route.request().method() === 'GET') return respond([defaultProject])
    if (pathname === '/api/v1/floor-plan/' + reviewFloorAnalysis.analysisId) return respond(reviewFloorAnalysis)
    return respond(pathname.endsWith('/OFFICE-PROJECT-001') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const stored = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('rsdp-office-v01'))
    return key ? JSON.parse(localStorage.getItem(key)) : null
  })
  const regions = async () => (await stored()).objects.find(item => item.id === 'ROOM-001')?.layoutRegions || []
  const canvasRevision = () => page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').canvasRevision)

  await page.goto(baseUrl + '/canvas?analysisId=' + reviewFloorAnalysis.analysisId, { waitUntil: 'networkidle' })
  await page.locator('[data-review-space-id="ROOM-001"]').waitFor()
  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-poly').click()
  const reviewEmptyRevision = await canvasRevision()
  await page.keyboard.press('Control+z')
  assert.equal(await canvasRevision(), reviewEmptyRevision, '空间核对页空草稿 Ctrl+Z 不触发全局撤销')
  assert.equal(await page.locator('[data-layer="annotation-draft"]').count(), 0)
  const reviewCanvas = page.getByRole('img', { name: '空间核对画布', exact: true })
  const reviewPoint = async point => page.locator('[data-layer="underlay"]').evaluate((group, sourcePoint) => {
    const transformed = new DOMPoint(sourcePoint[0], sourcePoint[1]).matrixTransform(group.getScreenCTM())
    return { x: transformed.x, y: transformed.y }
  }, point)
  const reviewFirst = await reviewPoint([1500, 1500])
  const reviewThird = await reviewPoint([3500, 3500])
  const reviewInserted = await reviewPoint([2500, 1500])
  const reviewSecond = await reviewPoint([3500, 1500])
  for (const point of [reviewFirst, reviewSecond, reviewThird]) await page.mouse.click(point.x, point.y)
  const reviewDraft = page.locator('[data-layer="annotation-draft"]')
  assert.equal(await reviewDraft.locator('circle').count(), 3)
  assert.match(await reviewDraft.locator('path').getAttribute('d'), /Z$/i, '空间核对页三点后闭合预览')
  await page.mouse.move(reviewFirst.x, reviewFirst.y)
  assert.equal(await reviewCanvas.evaluate(element => getComputedStyle(element).cursor), 'move')
  await page.mouse.click(reviewInserted.x, reviewInserted.y)
  assert.equal(await reviewDraft.locator('circle').count(), 4, '空间核对页最近边插点')
  await page.mouse.move(reviewInserted.x, reviewInserted.y)
  await page.mouse.down()
  assert.equal(await reviewCanvas.evaluate(element => getComputedStyle(element).cursor), 'grabbing')
  const reviewDragged = await reviewPoint([2500, 2000])
  await page.mouse.move(reviewDragged.x, reviewDragged.y, { steps: 4 })
  await page.mouse.up()
  const reviewBeforeUndoRevision = await canvasRevision()
  await page.keyboard.press('Control+z')
  assert.equal(await canvasRevision(), reviewBeforeUndoRevision, '空间核对页草稿 Ctrl+Z 不撤销画布历史')
  assert.equal(await reviewDraft.locator('circle').count(), 3, '空间核对页拖动后 Ctrl+Z 精确撤回中间点')
  const reviewBeforeInvalid = await reviewDraft.locator('path').getAttribute('d')
  await page.mouse.move(reviewThird.x, reviewThird.y)
  await page.mouse.down()
  await page.mouse.move(reviewFirst.x, reviewFirst.y)
  await page.mouse.up()
  assert.equal(await reviewDraft.locator('path').getAttribute('d'), reviewBeforeInvalid, '空间核对页拒绝退化拖动')
  await page.getByText('轮廓存在重复顶点或退化边', { exact: true }).last().waitFor()
  const reviewOutside = await reviewPoint([-500, 2500])
  const adjoiningRoom = await reviewCanvas.locator('[data-space-id="ROOM-002"] > path').boundingBox()
  assert.ok(adjoiningRoom)
  const reviewOutsideClick = { x: adjoiningRoom.x + adjoiningRoom.width / 4, y: adjoiningRoom.y + adjoiningRoom.height / 3 }
  assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-space-id]')?.getAttribute('data-space-id'), reviewOutsideClick), 'ROOM-002')
  await page.mouse.click(reviewOutsideClick.x, reviewOutsideClick.y)
  assert.equal(await reviewDraft.locator('circle').count(), 3, '空间核对页立即拒绝插入房间外顶点')
  assert.equal(await reviewDraft.locator('path').getAttribute('d'), reviewBeforeInvalid)
  await page.getByText('布置区超出空间净轮廓，请调整边界', { exact: true }).last().waitFor()
  await page.mouse.click(reviewInserted.x, reviewInserted.y)
  assert.equal(await reviewDraft.locator('circle').count(), 4)
  await page.mouse.move(reviewSecond.x, reviewSecond.y)
  await page.mouse.down()
  await page.keyboard.press('Control+z')
  const reviewAfterUndo = await reviewDraft.locator('path').getAttribute('d')
  assert.equal(reviewAfterUndo, reviewBeforeInvalid, '按住插入点后方的顶点时仍精确撤回插入点')
  const reviewAfterUndoMove = await reviewPoint([3700, 1750])
  await page.mouse.move(reviewAfterUndoMove.x, reviewAfterUndoMove.y, { steps: 3 })
  await page.mouse.up()
  assert.equal(await reviewDraft.locator('path').getAttribute('d'), reviewAfterUndo, '空间核对页撤点后继续移动鼠标不会拖动其他顶点')
  await page.mouse.move(reviewThird.x, reviewThird.y)
  await page.mouse.down()
  await page.mouse.move(reviewOutside.x, reviewOutside.y)
  await page.mouse.up()
  assert.equal(await reviewDraft.locator('path').getAttribute('d'), reviewBeforeInvalid, '空间核对页越界拖动恢复按下时的点位')
  await page.getByText('布置区超出空间净轮廓，请调整边界', { exact: true }).last().waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await reviewDraft.count(), 0)

  await confirmAllReviews(page)
  await page.getByTestId('enter-room').click()
  await page.locator('polygon[data-id="ROOM-001"]').waitFor()
  const zonePoint = async (fx, fy) => {
    const box = await page.locator('polygon[data-id="ROOM-001"]').boundingBox()
    assert.ok(box)
    return { x: Math.round(box.x + box.width * fx), y: Math.round(box.y + box.height * fy) }
  }
  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-poly').click()
  const productEmptyRevision = await canvasRevision()
  await page.keyboard.press('Control+z')
  assert.equal(await canvasRevision(), productEmptyRevision, '产品页空草稿 Ctrl+Z 不触发全局撤销')
  assert.equal(await page.getByTestId('sketch-preview').count(), 0)
  const productFirst = await zonePoint(0.25, 0.25)
  const productThird = await zonePoint(0.55, 0.6)
  const productInserted = await zonePoint(0.4, 0.25)
  const productSecond = await zonePoint(0.55, 0.25)
  for (const point of [productFirst, productSecond, productThird]) await page.mouse.click(point.x, point.y)
  const productDraft = page.getByTestId('sketch-preview')
  assert.equal(await productDraft.locator('polygon').count(), 1, '产品页三点后显示闭合填充预览')
  assert.equal(await productDraft.locator('polyline').count(), 0)
  await page.mouse.move(productFirst.x, productFirst.y)
  assert.equal(await page.getByTestId('office-design-canvas').evaluate(element => getComputedStyle(element).cursor), 'move')
  await page.mouse.click(productInserted.x, productInserted.y)
  assert.equal(await productDraft.locator('circle').count(), 4, '产品页最近边插点')
  const beforeDrag = await productDraft.locator('polygon').getAttribute('points')
  await page.mouse.move(productInserted.x, productInserted.y)
  await page.mouse.down()
  assert.equal(await page.getByTestId('office-design-canvas').evaluate(element => getComputedStyle(element).cursor), 'grabbing')
  const productDragged = await zonePoint(0.4, 0.35)
  await page.mouse.move(productDragged.x, productDragged.y, { steps: 4 })
  await page.mouse.up()
  assert.notEqual(await productDraft.locator('polygon').getAttribute('points'), beforeDrag)
  const productBeforeUndoRevision = await canvasRevision()
  await page.keyboard.press('Control+z')
  assert.equal(await canvasRevision(), productBeforeUndoRevision, '产品页草稿 Ctrl+Z 不撤销画布历史')
  assert.equal(await productDraft.locator('circle').count(), 3, '产品页拖动后 Ctrl+Z 精确撤回中间点')
  const beforeInvalid = await productDraft.locator('polygon').getAttribute('points')
  // 拖过对边验证自交，避免依赖指针事件转换后精确命中同一毫米坐标。
  await page.mouse.click(productInserted.x, productInserted.y)
  const beforeSelfIntersection = await productDraft.locator('polygon').getAttribute('points')
  const crossedEdge = await zonePoint(0.29, 0.56)
  await page.mouse.move(productSecond.x, productSecond.y)
  await page.mouse.down()
  await page.mouse.move(crossedEdge.x, crossedEdge.y)
  await page.mouse.up()
  assert.equal(await productDraft.locator('polygon').getAttribute('points'), beforeSelfIntersection, '产品页拒绝自交拖动')
  await page.getByText('轮廓存在自交，请修正顶点', { exact: true }).last().waitFor()
  await page.keyboard.press('Control+z')
  assert.equal(await productDraft.locator('polygon').getAttribute('points'), beforeInvalid)
  const productOutside = await zonePoint(-0.05, 0.3)
  const productOutsideClick = await zonePoint(1.02, 0.4)
  await page.mouse.click(productOutsideClick.x, productOutsideClick.y)
  assert.equal(await productDraft.locator('circle').count(), 3, '产品页立即拒绝插入房间外顶点')
  assert.equal(await productDraft.locator('polygon').getAttribute('points'), beforeInvalid)
  await page.getByText('布置区超出空间净轮廓，请调整边界', { exact: true }).last().waitFor()
  await page.mouse.click(productInserted.x, productInserted.y)
  assert.equal(await productDraft.locator('circle').count(), 4)
  await page.mouse.move(productSecond.x, productSecond.y)
  await page.mouse.down()
  await page.keyboard.press('Control+z')
  const productAfterUndo = await productDraft.locator('polygon').getAttribute('points')
  assert.equal(productAfterUndo, beforeInvalid)
  const productAfterUndoMove = await zonePoint(0.58, 0.29)
  await page.mouse.move(productAfterUndoMove.x, productAfterUndoMove.y, { steps: 3 })
  await page.mouse.up()
  assert.equal(await productDraft.locator('polygon').getAttribute('points'), productAfterUndo, '产品页撤点后继续移动鼠标不会拖动其他顶点')
  await page.mouse.move(productThird.x, productThird.y)
  await page.mouse.down()
  await page.mouse.move(productOutside.x, productOutside.y)
  await page.mouse.up()
  assert.equal(await productDraft.locator('polygon').getAttribute('points'), beforeInvalid, '产品页越界拖动恢复按下时的点位')
  await page.getByText('布置区超出空间净轮廓，请调整边界', { exact: true }).last().waitFor()
  await page.mouse.click(productThird.x, productThird.y)
  assert.equal(await productDraft.locator('circle').count(), 3, '单击已有顶点不加点')
  for (const p of [productInserted, await zonePoint(0.62, 0.42)]) await page.mouse.click(p.x, p.y)
  assert.equal(await productDraft.locator('circle').count(), 5)
  const productBeforeDoubleUndoRevision = await canvasRevision()
  await page.getByTestId('annotation-poly-undo').dblclick()
  assert.equal(await productDraft.locator('circle').count(), 3, '双击退回一点只删除两个草稿顶点')
  assert.equal(await canvasRevision(), productBeforeDoubleUndoRevision, '双击操作条不提交画布')
  assert.deepEqual(await regions(), [], '双击操作条不保存泡泡图')
  await page.getByTestId('annotation-poly-save').click()
  assert.equal((await regions()).length, 1, '产品页完成草稿保存泡泡图')
  assert.equal((await regions())[0].polygonMm.length, 3)
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('polygon[data-id="ROOM-001"]').waitFor()
  assert.equal((await regions()).length, 1, '刷新后保留已保存泡泡图')

  const savedId = (await regions())[0].regionId
  const savedRegion = page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + savedId + '"]')
  const savedCandidates = await savedRegion.evaluate(element => {
    const ctm = element.getScreenCTM()
    if (!ctm) return []
    const points = []
    for (let index = 0; index < element.points.length; index++) {
      const point = new DOMPoint(element.points.getItem(index).x, element.points.getItem(index).y).matrixTransform(ctm)
      points.push([point.x, point.y])
    }
    const cx = points.reduce((sum, point) => sum + point[0], 0) / points.length
    const cy = points.reduce((sum, point) => sum + point[1], 0) / points.length
    return [...points.map(point => [(point[0] + cx) / 2, (point[1] + cy) / 2]), [cx, cy]]
  })
  let savedSelected = false
  for (const [x, y] of savedCandidates) {
    const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('data-region-id') || '', [x, y])
    if (hit !== savedId) continue
    await page.mouse.click(x, y)
    savedSelected = true
    break
  }
  assert.equal(savedSelected, true, '找到可选择已保存泡泡图的实际画布位置')
  await page.getByTestId('region-shape-trigger').waitFor()
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-roundedRect').click()
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-polygon').click()
  for (const point of [productFirst, await zonePoint(0.55, 0.25), productThird]) await page.mouse.click(point.x, point.y)
  await page.mouse.click(productInserted.x, productInserted.y)
  assert.equal(await productDraft.locator('circle').count(), 4, '重绘同样在最近边插点')
  const redrawBeforeUndoRevision = await canvasRevision()
  await page.keyboard.press('Control+z')
  assert.equal(await canvasRevision(), redrawBeforeUndoRevision, '重绘 Ctrl+Z 不撤销此前的形状转换')
  assert.equal(await productDraft.locator('circle').count(), 3, '重绘 Ctrl+Z 撤回上一个草稿点')
  assert.equal((await regions())[0].shape, 'roundedRect', '重绘撤点不修改已保存泡泡图')
  await page.keyboard.press('Escape')
  assert.equal(await savedRegion.getAttribute('data-shape'), 'roundedRect', '取消重绘恢复原标准形状')
  assert.equal(await productDraft.count(), 0)
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-polygon').click()
  for (const point of [productFirst, await zonePoint(0.55, 0.25), productThird]) await page.mouse.click(point.x, point.y)
  await page.mouse.dblclick(productThird.x, productThird.y)
  assert.equal((await regions()).length, 1, '直接双击画布完成重绘且不新增泡泡图')
  assert.equal((await regions())[0].regionId, savedId, '重绘保留 regionId')
  assert.equal((await regions())[0].shape, 'polygon')
  assert.equal((await regions())[0].polygonMm.length, 3)
  await page.keyboard.press('Control+z')
  assert.equal((await regions())[0].shape, 'roundedRect', '完成重绘后 Ctrl+Z 恢复为全局撤销')
  assert.deepEqual(errors, [], '两个画布交互期间无浏览器运行时错误')
  console.log('annotation-polygon-sketch: review and product browser assertions passed')
} finally {
  if (browser) await browser.close()
  app.kill('SIGTERM')
  if (process.platform === 'win32' && app.pid) spawn('taskkill', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' })
}
