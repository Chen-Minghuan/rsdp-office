import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'
import { reviewFloorAnalysis } from './helpers/review-floor-mock.mjs'

// GEOM-016 布置区 + GEOM-018 设施标注 UI 回归（模拟 API）：
// 泡泡图四种形状、独立填充/边框、名称展示、快捷键删除、旧数据兼容、移动/角点编辑、撤销、刷新持久化；
// 设施点位/踢脚线/占用型标注、净空人工标注、显隐、移动、删除；净面积与空间轮廓不受影响。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const outDir = process.env.OUT_DIR || '../output/layout-regions'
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
  const zoneState = () => stored().then(state => state.objects.find(item => item.id === 'ROOM-001'))
  const regions = () => zoneState().then(zone => zone.layoutRegions || [])
  const facilities = () => zoneState().then(zone => zone.facilities || [])
  const historyState = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { revision: store.canvasRevision, undo: [...store.undoStack], redo: [...store.redoStack] }
  })
  const regionRow = id => page.locator('[data-testid="layout-region-panel"] [data-region-id="' + id + '"]')
  const regionPolygon = id => page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + id + '"]')
  const panel = page.getByTestId('layout-region-panel')
  async function zoneBox() {
    const box = await page.locator('polygon[data-id="ROOM-001"]').boundingBox()
    assert.ok(box, '空间轮廓应渲染')
    return box
  }
  async function pointOnZone(fx, fy) {
    const box = await zoneBox()
    return { x: box.x + box.width * fx, y: box.y + box.height * fy }
  }
  async function clickOnZone(fx, fy) {
    const point = await pointOnZone(fx, fy)
    await page.mouse.click(point.x, point.y)
  }
  async function dragOnZone(left, top, right, bottom) {
    const box = await zoneBox()
    await page.mouse.move(box.x + box.width * left, box.y + box.height * top)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * right, box.y + box.height * bottom, { steps: 8 })
    await page.mouse.up()
  }
  async function dragElement(locator, dx, dy) {
    const box = await locator.boundingBox()
    assert.ok(box)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 })
    await page.mouse.up()
  }
  async function assertCanvasLowerLeft(locator, message) {
    const canvasBox = await page.getByTestId('office-design-canvas').boundingBox()
    const box = await locator.boundingBox()
    assert.ok(canvasBox && box, message + '：面板与画布均应渲染')
    assert.ok(box.x - canvasBox.x <= 24, message + '：面板应贴近画布左侧')
    assert.ok(canvasBox.y + canvasBox.height - (box.y + box.height) <= 24, message + '：面板应贴近画布底部')
  }
  /** 顶点可能被家具遮挡：探测实际命中手柄的角点并拖动，返回被拖索引。 */
  async function dragAvailableRegionVertex(vertexCount, dx, dy) {
    for (let index = 0; index < vertexCount; index++) {
      const handle = page.getByTestId('region-vertex-' + index)
      const box = await handle.boundingBox()
      if (!box) continue
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2
      const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('data-testid') || '', [cx, cy])
      if (hit !== 'region-vertex-' + index) continue
      await page.mouse.move(cx, cy)
      await page.mouse.down()
      await page.mouse.move(cx + dx, cy + dy, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(200)
      return index
    }
    return -1
  }
  /** 标准形状边线热区：验证双向 resize 光标并拖动，返回边索引。 */
  async function dragAvailableRegionEdge(dx, dy) {
    for (let index = 0; index < 4; index++) {
      const handle = page.getByTestId('region-edge-' + index)
      const box = await handle.boundingBox()
      if (!box) continue
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2
      const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('data-testid') || '', [cx, cy])
      if (hit !== 'region-edge-' + index) continue
      await page.mouse.move(cx, cy)
      assert.match(await handle.evaluate(element => getComputedStyle(element).cursor), /resize/, '边线悬停显示双向调整光标')
      await page.mouse.down()
      await page.mouse.move(cx + dx, cy + dy, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(200)
      return index
    }
    return -1
  }
  /** 布置区多边形可能被家具覆盖：沿实际边中点（向质心内收）探测未被遮挡的屏幕点用于拖动（必须命中目标区域自身）。 */
  async function polygonFreePoint(locator, regionId) {
    const box = await locator.boundingBox()
    assert.ok(box)
    // 顶点编辑后形状可能倾斜/带选中描边，按包围盒百分比探测不可靠；改用真实顶点做屏幕变换。
    const candidates = await locator.evaluate(el => {
      const ctm = el.getScreenCTM()
      if (!ctm) return []
      const pts = []
      for (let index = 0; index < el.points.length; index++) {
        const screen = new DOMPoint(el.points.getItem(index).x, el.points.getItem(index).y).matrixTransform(ctm)
        pts.push([screen.x, screen.y])
      }
      if (!pts.length) return []
      const cx = pts.reduce((sum, pt) => sum + pt[0], 0) / pts.length
      const cy = pts.reduce((sum, pt) => sum + pt[1], 0) / pts.length
      const out = []
      for (let index = 0; index < pts.length; index++) {
        const a = pts[index]
        const b = pts[(index + 1) % pts.length]
        const mx = (a[0] + b[0]) / 2
        const my = (a[1] + b[1]) / 2
        out.push([mx + (cx - mx) * 0.15, my + (cy - my) * 0.15])
        out.push([mx + (cx - mx) * 0.35, my + (cy - my) * 0.35])
      }
      out.push([cx, cy])
      return out
    })
    for (const [x, y] of candidates) {
      const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('data-region-id') || '', [x, y])
      if (hit === regionId) return { x, y }
    }
    return null
  }
  /** 未选中时管理面板隐藏；需要先在画布选中泡泡图，再切到目标区域行。 */
  async function selectRegion(id) {
    if (!await panel.count()) {
      const polygon = regionPolygon(id)
      await polygon.waitFor()
      const freePoint = await polygonFreePoint(polygon, id)
      assert.ok(freePoint, '应能找到未被遮挡的泡泡图用于选中')
      await page.mouse.click(freePoint.x, freePoint.y)
      await panel.waitFor()
    }
    await regionRow(id).click()
  }
  /** 家具未覆盖的相对坐标（避开自动排版占位的区域，防止标注落点被家具拦截）。 */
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

  await page.goto(baseUrl + '/canvas?analysisId=' + reviewFloorAnalysis.analysisId, { waitUntil: 'networkidle' })
  await page.locator('[data-review-space-id="ROOM-001"]').waitFor()
  await confirmAllReviews(page)
  await page.getByTestId('enter-room').click()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('functional-category-workstation').click()
  await page.getByTestId('apply-layout').waitFor()
  const originalPolygon = (await zoneState()).polygon
  assert.equal((await zoneState()).layoutRegions, undefined, '旧画布没有布置区字段，不得自动创建')
  assert.equal((await zoneState()).facilities, undefined, '旧画布没有设施字段，不得自动创建')

  // 工具栏弹层：点击画布关闭；点击弹层内部保持打开。通道弹层有自身交互，不随画布点击关闭。
  const regionCanvasBox = await page.getByTestId('office-design-canvas').boundingBox()
  assert.ok(regionCanvasBox, '设计画布应可见')
  const regionCanvasBlank = { x: regionCanvasBox.x + 8, y: regionCanvasBox.y + 8 }
  for (const [buttonId, popoverId] of [
    ['toolbar-constraints', 'constraint-popover'],
    ['toolbar-regions', 'region-popover'],
    ['toolbar-facilities', 'facility-popover'],
  ]) {
    const toolbarButton = page.getByTestId(buttonId)
    const popover = page.getByTestId(popoverId)
    await toolbarButton.click()
    await popover.waitFor()
    assert.equal(await toolbarButton.getAttribute('aria-expanded'), 'true', buttonId + ' 展开弹层')
    await popover.locator('strong').click()
    assert.equal(await popover.isVisible(), true, buttonId + ' 点击弹层内部不关闭')
    await page.mouse.click(regionCanvasBlank.x, regionCanvasBlank.y)
    await popover.waitFor({ state: 'detached' })
    assert.equal(await toolbarButton.getAttribute('aria-expanded'), 'false', buttonId + ' 点击画布后关闭')
  }
  await page.getByTestId('toolbar-channels').click()
  const regionChannelPopover = page.getByTestId('channel-popover')
  await regionChannelPopover.waitFor()
  await page.mouse.click(regionCanvasBlank.x, regionCanvasBlank.y)
  assert.equal(await regionChannelPopover.isVisible(), true, '通道弹层保留自身交互，不随画布点击关闭')
  await page.getByTestId('toolbar-channels').click()
  await regionChannelPopover.waitFor({ state: 'detached' })

  // 空状态且未选中泡泡图：不显示管理面板或旧折叠入口
  assert.equal(await panel.count(), 0, '未选中泡泡图时隐藏管理面板')
  assert.equal(await page.getByTestId('layout-region-panel-toggle').count(), 0, '不再显示独立的泡泡图折叠入口')

  // 1. 矩形布置区：拖绘 → 首个区域自动设主、默认启用
  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-rect').click()
  await dragOnZone(0.35, 0.15, 0.6, 0.5)
  await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id]').waitFor()
  assert.equal((await regions()).length, 1)
  await panel.waitFor() // 新建后自动选中并显示管理面板
  await assertCanvasLowerLeft(panel, '选中状态的泡泡图面板')
  let region = (await regions())[0]
  assert.equal(region.isPrimary, true, '首个布置区自动设主')
  assert.equal(region.enabled, true)
  assert.equal(region.visible, true)
  assert.equal(region.name, '泡泡图 1')
  assert.equal(region.polygonMm.length, 4)
  assert.equal(region.shape, 'rect', '矩形工具显式保存编辑语义')
  assert.equal(region.boundsMm?.length, 4, '标准形状保存四点控制框')
  assert.equal(region.borderStyle, 'dashed', '新泡泡图默认虚线')
  assert.equal(await regionPolygon(region.regionId).getAttribute('data-rendered-border-style'), 'solid', '选中临时实线')
  assert.equal(await page.getByTestId('region-label-' + region.regionId).textContent(), '泡泡图 1', '画布只显示泡泡图名称')
  assert.ok(region.wallOffsetsMm?.length === 4, '保存时刷新每条边距墙量测')
  await panel.getByTestId('region-primary-badge').waitFor()

  // 移除泡泡图加号后，仍从独立“手动布局”主入口打开家具目录并正常添加家具。
  const beforeModuleIds = (await stored()).objects.filter(item => item.kind === 'furniture').map(item => item.id)
  assert.equal(await page.getByTestId('region-add-furniture').count(), 0, '泡泡图快捷栏不再显示添加家具加号')
  await page.getByTestId('tab-product-selection').click()
  await page.getByTestId('unit-module-catalog').waitFor()
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true', '快捷栏应打开手动布局家具目录')
  const meetingCatalog = page.locator('[data-catalog-category="座椅"]')
  if (await meetingCatalog.evaluate(element => !element.open)) await meetingCatalog.locator('summary').click()
  await page.locator('[data-product-module-id="chair-meeting"]').click()
  await clickOnZone(0.475, 0.325)
  const afterModuleState = await stored()
  const addedModule = afterModuleState.objects.find(item => item.kind === 'furniture' && !beforeModuleIds.includes(item.id))
  assert.ok(addedModule, '点击泡泡图内部应新增家具，放置事件不能被泡泡图吞掉')
  assert.equal(addedModule.zoneId, 'ROOM-001')
  assert.equal(addedModule.furnitureTemplateId, 'chair-meeting')
  await page.getByRole('button', { name: '结束摆放', exact: true }).click()

  // 管理面板与快捷工具栏只跟随当前泡泡图选中状态：改选家具或 Esc 取消选中后立即隐藏。
  await selectRegion(region.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  const firstFurnitureSlot = page.locator('[data-testid^="furniture-strip-item-"]').first()
  await firstFurnitureSlot.waitFor()
  await firstFurnitureSlot.click()
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '改选家具后隐藏泡泡图快捷工具栏')
  assert.equal(await panel.count(), 0, '改选家具后隐藏泡泡图管理面板')
  await firstFurnitureSlot.click()
  await selectRegion(region.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, 'Esc 取消泡泡图选中后隐藏快捷工具栏')
  assert.equal(await panel.count(), 0, 'Esc 取消泡泡图选中后隐藏管理面板')
  await selectRegion(region.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  await page.getByTestId('layout-region-panel-close').click()
  assert.equal(await panel.count(), 0, '关闭按钮取消选中并隐藏管理面板')
  await selectRegion(region.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  await page.mouse.click(regionCanvasBlank.x, regionCanvasBlank.y)
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '点击图形外空白退出泡泡图编辑')
  assert.equal(await panel.count(), 0)
  await selectRegion(region.regionId)
  await page.getByTestId('region-toolbar').waitFor()

  const annotationLock = page.getByTestId('annotation-lock-toggle')
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '恢复', exact: true })
  const regionsBeforeHistory = await regions()
  await annotationLock.click()
  await undo.click()
  assert.equal((await stored()).objects.filter(item => item.kind === 'furniture').length, beforeModuleIds.length, '新增家具可撤销')
  await page.keyboard.press('Control+y')
  assert.ok((await stored()).objects.some(item => item.id === addedModule.id), '锁定标注后快捷键仍可恢复家具')
  await page.keyboard.press('Control+z')
  assert.ok(!(await stored()).objects.some(item => item.id === addedModule.id), '锁定标注后快捷键仍可撤销家具')
  assert.deepEqual(await regions(), regionsBeforeHistory, '家具撤销和恢复保留标注')

  async function assertAnnotationHistoryBlocked(direction, button, shortcut) {
    const before = await historyState()
    assert.ok(before[direction].length, '标注操作已进入对应历史栈')
    assert.equal(await button.isDisabled(), true, '锁定时禁用会修改标注的历史按钮')
    await button.dispatchEvent('click')
    await page.keyboard.press(shortcut)
    await page.evaluate(action => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      return store[action]()
    }, direction)
    assert.deepEqual(await historyState(), before, '拦截历史操作时保留画布修订和历史栈')
  }
  await assertAnnotationHistoryBlocked('undo', undo, 'Control+z')
  assert.deepEqual(await regions(), regionsBeforeHistory)
  await annotationLock.click()
  await undo.click()
  assert.equal((await regions()).length, 0, '开锁后可撤销泡泡图创建')
  await annotationLock.click()
  await assertAnnotationHistoryBlocked('redo', redo, 'Control+y')
  assert.equal((await regions()).length, 0)
  await annotationLock.click()
  await redo.click()
  assert.deepEqual(await regions(), regionsBeforeHistory, '开锁后可恢复泡泡图')

  // 2. 多边形布置区：闭合预览、最近边插点、顶点拖拽、精确撤点与非法轮廓保护
  await page.getByTestId('toolbar-regions').click()
  assert.equal(await page.getByTestId('region-tool-poly').locator('path').getAttribute('d'), 'M2 16H6V4H12V11H18', '多边形创建入口使用阶梯折线图标')
  await page.getByTestId('region-tool-poly').click()
  assert.equal(await page.getByTestId('office-design-canvas').evaluate(element => getComputedStyle(element).cursor), 'pointer', '顶部逐点绘制同样显示手指光标')
  const polyFirst = await pointOnZone(0.68, 0.55)
  const polyThird = await pointOnZone(0.88, 0.78)
  const polyInserted = await pointOnZone(0.78, 0.55)
  const polyDragged = await pointOnZone(0.78, 0.6)
  await clickOnZone(0.68, 0.55)
  await page.getByTestId('sketch-preview').waitFor()
  await clickOnZone(0.88, 0.55)
  await clickOnZone(0.88, 0.78)
  const sketchPreview = page.getByTestId('sketch-preview')
  assert.equal(await sketchPreview.locator('polygon').count(), 1, '达到三点后显示闭合多边形预览')
  assert.equal(await sketchPreview.locator('polyline').count(), 0, '达到三点后不再显示开放折线')
  assert.equal(await sketchPreview.locator('circle').count(), 3)
  await page.mouse.move(polyFirst.x, polyFirst.y)
  assert.equal(await page.getByTestId('office-design-canvas').evaluate(element => getComputedStyle(element).cursor), 'move', '悬停草稿顶点显示移动光标')
  await page.mouse.click(polyInserted.x, polyInserted.y)
  assert.equal(await sketchPreview.locator('circle').count(), 4, '三点后点击在最近边插入顶点')
  const beforeVertexDrag = await sketchPreview.locator('polygon').getAttribute('points')
  await page.mouse.move(polyInserted.x, polyInserted.y)
  await page.mouse.down()
  assert.equal(await page.getByTestId('office-design-canvas').evaluate(element => getComputedStyle(element).cursor), 'grabbing', '按住草稿顶点显示抓取光标')
  await page.mouse.move(polyDragged.x, polyDragged.y, { steps: 4 })
  await page.mouse.up()
  assert.notEqual(await sketchPreview.locator('polygon').getAttribute('points'), beforeVertexDrag, '拖动实时更新合法顶点')
  await page.getByTestId('annotation-poly-undo').click()
  assert.equal(await sketchPreview.locator('circle').count(), 3, '中间插点拖动后仍精确撤回实际加点')
  const beforeInvalidDrag = await sketchPreview.locator('polygon').getAttribute('points')
  await page.mouse.move(polyThird.x, polyThird.y)
  await page.mouse.down()
  await page.mouse.move(polyFirst.x, polyFirst.y)
  await page.mouse.up()
  assert.equal(await sketchPreview.locator('polygon').getAttribute('points'), beforeInvalidDrag, '拖到重复顶点的退化位置不覆盖有效草稿')
  await page.mouse.click(polyThird.x, polyThird.y)
  assert.equal(await sketchPreview.locator('circle').count(), 3, '单击已有顶点不额外加点')
  await clickOnZone(0.68, 0.78)
  await page.keyboard.press('Enter')
  assert.equal((await regions()).length, 2)
  const second = (await regions())[1]
  assert.equal(second.isPrimary, false, '后续区域不自动设主')
  assert.equal(second.polygonMm.length, 4)
  assert.equal(second.shape, 'polygon', '四点矩形轮廓仍保留多边形工具语义')
  assert.equal(second.name, '泡泡图 2')

  // 多边形原地切换圆角矩形：保留 regionId、不新增区域、不启动另一处逐点绘制；撤销恢复原多边形。
  await page.getByTestId('region-shape-trigger').waitFor()
  await page.getByTestId('region-shape-trigger').click()
  const shapeOptions = page.getByTestId('region-shape-panel').locator('button')
  assert.equal(await shapeOptions.count(), 4)
  assert.ok((await shapeOptions.allInnerTexts()).every(text => text.trim() === ''), '形状弹层只显示图标，不显示文字')
  assert.deepEqual(await shapeOptions.evaluateAll(elements => elements.map(element => element.getAttribute('aria-label'))), ['矩形', '圆角矩形', '圆形', '多边形'], '纯图标仍保留可访问名称')
  assert.equal(await page.getByTestId('region-shape-polygon').locator('path').getAttribute('d'), 'M2 16H6V4H12V11H18', '形状弹层多边形使用同一阶梯折线图标')
  assert.equal(await page.getByTestId('region-shape-polygon').getAttribute('aria-pressed'), 'true', '当前多边形在形状菜单中选中')
  await page.screenshot({ path: outDir + '/02-shape-switch-icons.png', fullPage: true })
  await page.getByTestId('region-shape-roundedRect').click()
  assert.equal((await regions()).length, 2, '多边形换形状不新增泡泡图')
  const polygonToRounded = (await regions()).find(item => item.regionId === second.regionId)
  assert.equal(polygonToRounded.shape, 'roundedRect')
  assert.equal(polygonToRounded.polygonMm.length, 36)
  assert.equal(await regionPolygon(second.regionId).getAttribute('data-shape'), 'roundedRect', '旧多边形已被当前形状替换')
  assert.equal(await page.getByTestId('sketch-preview').count(), 0, '换形状不启动另一处多边形绘制')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions()).find(item => item.regionId === second.regionId).shape, 'polygon', '撤销原地恢复多边形')
  assert.equal((await regions()).length, 2)

  // 标准形状重绘为多边形时复用相同草稿；取消恢复原图，完成后保留 regionId。
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-roundedRect').click()
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-polygon').click()
  await clickOnZone(0.68, 0.55)
  await clickOnZone(0.88, 0.55)
  await clickOnZone(0.88, 0.78)
  await clickOnZone(0.78, 0.55)
  assert.equal(await sketchPreview.locator('circle').count(), 4, '重绘同样在最近边插点')
  await page.keyboard.press('Backspace')
  assert.equal(await sketchPreview.locator('circle').count(), 3, '重绘支持 Backspace 精确撤回中间点')
  await page.keyboard.press('Escape')
  assert.equal(await regionPolygon(second.regionId).getAttribute('data-shape'), 'roundedRect', '取消重绘恢复原标准形状')
  assert.equal(await sketchPreview.count(), 0)
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-polygon').click()
  await clickOnZone(0.68, 0.55)
  await clickOnZone(0.88, 0.55)
  await clickOnZone(0.88, 0.78)
  await page.getByTestId('annotation-poly-save').click()
  assert.equal((await regions()).length, 2, '完成重绘不新增泡泡图')
  assert.equal((await regions()).find(item => item.regionId === second.regionId).shape, 'polygon', '完成重绘保留原 regionId')
  assert.equal((await regions()).find(item => item.regionId === second.regionId).polygonMm.length, 3)
  await undo.click()
  assert.equal((await regions()).find(item => item.regionId === second.regionId).shape, 'roundedRect', '撤销恢复重绘前形状')
  await undo.click()
  assert.equal((await regions()).find(item => item.regionId === second.regionId).shape, 'polygon', '再次撤销恢复标准形状转换前多边形')

  // 2b. 圆角矩形与正圆创建；Enter/Delete 删除，Esc 后恢复保存的虚线
  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-roundedRect').click()
  await dragOnZone(0.08, 0.08, 0.25, 0.4)
  assert.equal((await regions()).length, 3)
  const roundedCreated = (await regions())[2]
  assert.equal(roundedCreated.shape, 'roundedRect')
  assert.equal(roundedCreated.polygonMm.length, 36, '每段圆弧 8 段，含端点共 36 点')
  assert.equal(roundedCreated.boundsMm.length, 4)
  assert.equal(await page.getByTestId('region-toolbar-delete').count(), 0, '快捷工具栏不再提供 × 删除')
  await page.keyboard.press('Enter')
  assert.equal((await regions()).length, 2, '已保存且未拖拽的泡泡图可按 Enter 删除')

  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-circle').click()
  await dragOnZone(0.08, 0.08, 0.3, 0.22)
  assert.equal((await regions()).length, 3)
  const circleCreated = (await regions())[2]
  assert.equal(circleCreated.shape, 'circle')
  assert.equal(circleCreated.polygonMm.length, 64)
  const circleSide = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  assert.ok(Math.abs(circleSide(circleCreated.boundsMm[0], circleCreated.boundsMm[1]) - circleSide(circleCreated.boundsMm[1], circleCreated.boundsMm[2])) < 0.01, '非方形拖绘也生成正圆控制框')
  await page.keyboard.press('Escape')
  assert.equal(await regionPolygon(circleCreated.regionId).getAttribute('data-rendered-border-style'), 'dashed', '退出选中恢复保存的虚线')
  assert.equal(await regionPolygon(circleCreated.regionId).getAttribute('data-border-style'), 'dashed', '选中高亮不改写保存线型')
  await selectRegion(circleCreated.regionId)
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.keyboard.press('Delete')
  assert.equal((await regions()).length, 2, 'Delete 删除选中泡泡图')

  // 2c. 逐点绘制中 Enter 只完成，不误删既有泡泡图（上方已完成一次实际绘制）

  // 3. 第三个矩形布置区（左侧）：切换绘制工具会取消选中并隐藏面板，避免遮挡拖绘路径
  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-rect').click()
  assert.equal(await panel.count(), 0, '绘制工具激活时隐藏未选中的泡泡图面板')
  await dragOnZone(0.08, 0.55, 0.25, 0.85)
  assert.equal((await regions()).length, 3)
  await panel.waitFor()

  // 4. 设主：区域 2 升主，区域 1 降主（同空间最多一个主布置区）
  await regionRow(second.regionId).getByTestId('region-set-primary').click()
  assert.equal((await regions())[0].isPrimary, false)
  assert.equal((await regions())[1].isPrimary, true)
  assert.equal(await panel.getByTestId('region-primary-badge').count(), 1)

  // 5. 改名 / 停用 / 隐藏
  const third = (await regions())[2]
  const thirdName = regionRow(third.regionId).getByTestId('region-name-input')
  await thirdName.fill('西侧区')
  await thirdName.press('Enter')
  assert.equal((await regions()).length, 3, '名称输入框内 Enter 不删除泡泡图')
  await thirdName.blur()
  assert.equal((await regions())[2].name, '西侧区')
  await regionRow(third.regionId).getByTestId('region-toggle-enabled').uncheck()
  assert.equal((await regions())[2].enabled, false)
  await regionRow(third.regionId).getByTestId('region-toggle-visible').uncheck()
  assert.equal((await regions())[2].visible, false)
  assert.equal(await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + third.regionId + '"]').count(), 0, '隐藏只影响渲染')
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '隐藏区域不显示快捷工具栏')
  await page.getByTestId('layout-region-panel-close').click()
  assert.equal(await panel.count(), 0, '隐藏后仍可关闭管理面板')
  const beforeLockedPanel = await regions()
  const beforeLockedPanelHistory = await historyState()
  await annotationLock.click()
  await page.getByTestId('layout-region-hidden-toggle').click()
  await panel.waitFor()
  await panel.getByText('标注已锁定', { exact: true }).waitFor()
  assert.equal(await thirdName.inputValue(), '西侧区', '锁定标注后仍可查看隐藏泡泡图名称')
  for (const id of ['region-name-input', 'region-toggle-enabled', 'region-toggle-visible', 'region-set-primary', 'region-delete']) {
    assert.equal(await regionRow(third.regionId).getByTestId(id).isDisabled(), true, '锁定标注后禁用 ' + id)
  }
  await thirdName.evaluate(input => {
    input.value = '锁定时改名'
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await regionRow(third.regionId).getByTestId('region-delete').dispatchEvent('click')
  await regionRow(beforeLockedPanel[0].regionId).click()
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '锁定时从列表选中可见泡泡图不打开编辑工具栏')
  await page.keyboard.press('Delete')
  const blockedWrite = await page.evaluate(regionId => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === store.designZoneId)
    return store.updateZoneLayoutRegions(zone.id, zone.layoutRegions.map(item => item.regionId === regionId ? { ...item, name: '锁定时改名' } : item))
  }, third.regionId)
  assert.match(blockedWrite, /已锁定标注/)
  assert.deepEqual(await regions(), beforeLockedPanel)
  assert.deepEqual(await historyState(), beforeLockedPanelHistory)
  await annotationLock.click()
  await regionRow(third.regionId).getByTestId('region-toggle-visible').check()
  assert.equal((await regions())[2].visible, true)
  assert.deepEqual((await regions())[2].polygonMm, third.polygonMm, '显隐不改变几何')
  await regionRow(third.regionId).getByTestId('region-toggle-enabled').check()
  assert.equal((await regions())[2].enabled, true)

  // 6. 从画布选区域 3，再从列表切到区域 1。拖动只编辑区域 1，保持直角和对角锚点。
  const thirdBeforeListSwitch = (await regions())[2].polygonMm
  const thirdPolygon = page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + third.regionId + '"]')
  const thirdPoint = await polygonFreePoint(thirdPolygon, third.regionId)
  assert.ok(thirdPoint, '区域 3 应可从画布选中')
  await page.mouse.click(thirdPoint.x, thirdPoint.y)
  const firstRegionId = (await regions())[0].regionId
  await regionRow(firstRegionId).click()
  await page.locator(`polygon[data-region-id="${firstRegionId}"] ~ [data-testid="region-vertex-0"]`).waitFor()
  const beforeVertex = (await regions())[0].polygonMm
  const movedVertexIndex = await dragAvailableRegionVertex(beforeVertex.length, 14, 10)
  assert.ok(movedVertexIndex >= 0, '应能找到未被遮挡的矩形角点')
  const resizedRegion = (await regions())[0]
  const afterVertex = resizedRegion.polygonMm
  assert.notDeepEqual(afterVertex, beforeVertex, '角点拖动更新布置区几何')
  assert.equal(resizedRegion.shape, 'rect')
  assert.equal(afterVertex.length, 4)
  const anchorIndex = (movedVertexIndex + 2) % 4, nextIndex = (anchorIndex + 1) % 4, previousIndex = (anchorIndex + 3) % 4
  assert.deepEqual(afterVertex[anchorIndex], beforeVertex[anchorIndex], '固定对角不动')
  assert.notDeepEqual(afterVertex[nextIndex], beforeVertex[nextIndex], '相邻角随宽度联动')
  assert.notDeepEqual(afterVertex[previousIndex], beforeVertex[previousIndex], '另一相邻角随深度联动')
  for (let index = 0; index < 4; index++) {
    const a = afterVertex[index], b = afterVertex[(index + 1) % 4], c = afterVertex[(index + 2) % 4]
    const ab = [b[0] - a[0], b[1] - a[1]], bc = [c[0] - b[0], c[1] - b[1]]
    const dot = Math.abs(ab[0] * bc[0] + ab[1] * bc[1])
    assert.ok(dot <= Math.max(1, Math.hypot(...ab) * Math.hypot(...bc)) * 1e-6, '拖拽后相邻边仍垂直')
  }
  assert.deepEqual((await regions())[2].polygonMm, thirdBeforeListSwitch, '列表切换后不得继续编辑旧布置区 3')
  const edgeLength = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const beforeWidth = edgeLength(beforeVertex[0], beforeVertex[1]), beforeHeight = edgeLength(beforeVertex[1], beforeVertex[2])
  const afterWidth = edgeLength(afterVertex[0], afterVertex[1]), afterHeight = edgeLength(afterVertex[1], afterVertex[2])
  assert.ok(Math.abs(afterWidth / beforeWidth - afterHeight / beforeHeight) > 1e-6, '宽深独立缩放而非强制等比')
  assert.ok(resizedRegion.wallOffsetsMm?.length === 4, '缩放后重新计算四边量测')

  // 6b. 选中快捷工具栏：贴区域下方、选色不改几何/排版确认、撤销恢复颜色
  const regionToolbar = page.getByTestId('region-toolbar')
  await regionToolbar.waitFor()
  const toolbarBox = await regionToolbar.boundingBox()
  const regionBox = await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + resizedRegion.regionId + '"]').boundingBox()
  assert.ok(toolbarBox && regionBox && toolbarBox.y >= regionBox.y + regionBox.height, '工具栏紧贴选中区域下方')
  const confirmedBeforeColor = (await stored()).objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.layoutConfirmed])
  await page.getByTestId('region-color-trigger').click()
  await page.getByTestId('region-color-palette').waitFor()
  const expectedColors = ['#000000', '#FFFFFF', '#FF0000', '#FF7F00', '#FFFF00', '#008000', '#00FFFF', '#0000FF', '#800080']
  assert.deepEqual(await page.locator('[data-testid="region-color-option"]').evaluateAll(elements => elements.map(element => element.getAttribute('data-color'))), expectedColors, '填充色板只保留黑白与彩虹七色')
  assert.equal(await page.getByRole('button', { name: '自定义填充颜色', exact: true }).count(), 0, '填充不提供自定义颜色')
  assert.equal(await page.locator('input[aria-label="自定义填充颜色"]').count(), 0, '填充自定义取色器已移除')
  await page.locator('[data-testid="region-color-option"][data-color="#FF0000"]').click()
  assert.equal((await regions())[0].color, '#FF0000')
  assert.deepEqual((await regions())[0].polygonMm, resizedRegion.polygonMm, '颜色修改不改变几何')
  assert.deepEqual((await stored()).objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.layoutConfirmed]), confirmedBeforeColor, '颜色修改不清除排版确认')
  assert.equal(await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + resizedRegion.regionId + '"]').getAttribute('fill'), '#FF0000')
  assert.equal(await page.getByTestId('region-current-color').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 0, 0)', '大色块显示当前颜色')
  await page.getByLabel('填充不透明度', { exact: true }).waitFor()
  const fillOpacity = page.getByTestId('region-fill-opacity')
  assert.equal(await fillOpacity.inputValue(), '7', '当前非主区缺省填充透明度 7%')
  await fillOpacity.evaluate(element => { element.value = '32'; element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true })) })
  assert.equal((await regions())[0].fillOpacity, 0.32)
  assert.equal(await regionPolygon(resizedRegion.regionId).getAttribute('fill-opacity'), '0.32')
  assert.deepEqual((await regions())[0].polygonMm, resizedRegion.polygonMm, '透明度修改不改变几何')
  assert.deepEqual((await stored()).objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.layoutConfirmed]), confirmedBeforeColor, '透明度修改不清除排版确认')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByTestId('region-color-palette').count(), 0, 'Escape 只关闭色板')
  await regionToolbar.waitFor()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions())[0].fillOpacity, undefined, '第一次撤销只回退透明度')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions())[0].color, undefined, '再次撤销恢复默认颜色')
  await page.getByTestId('region-color-trigger').click()
  await page.locator('[data-testid="region-color-option"][data-color="#FF0000"]').click()
  await page.keyboard.press('Escape')

  // 6c2. 边框颜色/线型独立于填充，弹层互斥；选中实线只是临时高亮
  await page.getByTestId('region-color-trigger').click()
  await page.getByTestId('region-border-trigger').click()
  assert.equal(await page.getByTestId('region-color-palette').count(), 0, '打开边框面板时关闭填充色板')
  await page.getByTestId('region-border-panel').waitFor()
  assert.deepEqual(await page.locator('[data-testid="region-border-color-option"]').evaluateAll(elements => elements.map(element => element.getAttribute('data-color'))), expectedColors, '边框色板只保留黑白与彩虹七色')
  assert.equal(await page.locator('input[aria-label="自定义边框颜色"]').count(), 0, '边框自定义取色器已移除')
  await page.locator('[data-testid="region-border-color-option"][data-color="#0000FF"]').click()
  await page.getByLabel('线条不透明度', { exact: true }).waitFor()
  await page.getByTestId('region-border-style-solid').click()
  let bordered = (await regions())[0]
  assert.equal(bordered.color, '#FF0000')
  assert.equal(bordered.borderColor, '#0000FF')
  assert.equal(bordered.borderStyle, 'solid')
  const borderWidth = page.getByTestId('region-border-width')
  await borderWidth.evaluate(element => { element.value = '6'; element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true })) })
  const borderOpacity = page.getByTestId('region-border-opacity')
  await borderOpacity.evaluate(element => { element.value = '85'; element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true })) })
  bordered = (await regions())[0]
  assert.equal(bordered.borderWidth, 6)
  assert.equal(bordered.borderOpacity, 0.85)
  assert.equal(await regionPolygon(resizedRegion.regionId).getAttribute('data-border-width'), '6')
  assert.equal(await regionPolygon(resizedRegion.regionId).getAttribute('stroke-opacity'), '0.85')
  assert.equal(bordered.fillOpacity, undefined, '描边透明度与填充透明度独立')
  assert.deepEqual(bordered.polygonMm, resizedRegion.polygonMm, '边框修改不改变几何')
  assert.deepEqual((await stored()).objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.layoutConfirmed]), confirmedBeforeColor, '边框修改不清除排版确认')
  await page.keyboard.press('Escape')
  await regionToolbar.waitFor()
  await page.mouse.click(regionCanvasBlank.x, regionCanvasBlank.y)
  assert.equal(await regionPolygon(resizedRegion.regionId).getAttribute('stroke'), '#0000FF')
  assert.equal(await regionPolygon(resizedRegion.regionId).getAttribute('stroke-dasharray'), null, '普通状态按保存的实线显示')
  await selectRegion(resizedRegion.regionId)
  await page.getByTestId('region-border-trigger').click()
  await page.getByTestId('region-border-style-dashed').click()
  await page.keyboard.press('Escape')
  await page.mouse.click(regionCanvasBlank.x, regionCanvasBlank.y)
  assert.ok(await regionPolygon(resizedRegion.regionId).getAttribute('stroke-dasharray'), '普通状态按保存的虚线显示')
  await selectRegion(resizedRegion.regionId)
  assert.equal(await regionPolygon(resizedRegion.regionId).getAttribute('data-rendered-border-style'), 'solid')

  // 6c3. 标准形状切换：矩形 → 圆角矩形 → 正圆；四点控制框与真实点集分离
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-roundedRect').click()
  const roundedRegion = (await regions())[0]
  assert.equal(roundedRegion.shape, 'roundedRect')
  assert.equal(roundedRegion.polygonMm.length, 36)
  assert.deepEqual(roundedRegion.boundsMm, resizedRegion.polygonMm, '圆角矩形沿用矩形控制框')
  assert.equal(roundedRegion.color, '#FF0000')
  assert.equal(roundedRegion.borderColor, '#0000FF')
  assert.equal(roundedRegion.wallOffsetsMm, undefined, '圆角不保存采样弦量测')
  assert.equal(await page.getByTestId('region-vertex-3').count(), 1)
  assert.equal(await page.getByTestId('region-vertex-4').count(), 0, '圆角矩形只显示四个控制手柄')
  assert.equal(await page.getByTestId('region-edge-measurements').count(), 0, '画布不显示边长或距墙量测')
  assert.ok((await stored()).objects.filter(item => item.kind === 'furniture').every(item => !item.layoutConfirmed), '形状变化使本空间排版确认失效')
  const roundedVertexIndex = await dragAvailableRegionVertex(4, 12, 9)
  assert.ok(roundedVertexIndex >= 0, '应能找到圆角矩形控制角')
  const resizedRounded = (await regions())[0]
  const roundedAnchorIndex = (roundedVertexIndex + 2) % 4
  assert.deepEqual(resizedRounded.boundsMm[roundedAnchorIndex], roundedRegion.boundsMm[roundedAnchorIndex], '圆角缩放固定对角')
  assert.equal(resizedRounded.polygonMm.length, 36, '圆角缩放后重新采样')
  const roundedEdgeIndex = await dragAvailableRegionEdge(12, 9)
  assert.ok(roundedEdgeIndex >= 0, '圆角矩形边线可拖拽并显示 resize 光标')
  const edgeResizedRounded = (await regions())[0]
  assert.deepEqual(edgeResizedRounded.boundsMm[(roundedEdgeIndex + 2) % 4], resizedRounded.boundsMm[(roundedEdgeIndex + 2) % 4], '拖边固定对边角')
  assert.deepEqual(edgeResizedRounded.boundsMm[(roundedEdgeIndex + 3) % 4], resizedRounded.boundsMm[(roundedEdgeIndex + 3) % 4], '拖边固定另一对边角')
  assert.notDeepEqual(edgeResizedRounded.polygonMm, resizedRounded.polygonMm, '拖边重建实际圆角轮廓')

  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-circle').click()
  const circleRegion = (await regions())[0]
  assert.equal(circleRegion.shape, 'circle')
  assert.equal(circleRegion.polygonMm.length, 64)
  assert.equal(circleRegion.ellipseBoundsMm, undefined, '新正圆不写旧椭圆字段')
  assert.ok(Math.abs(circleSide(circleRegion.boundsMm[0], circleRegion.boundsMm[1]) - circleSide(circleRegion.boundsMm[1], circleRegion.boundsMm[2])) < 0.01, '切换后两局部轴等长')
  const circleCenter = region => region.boundsMm[0].map((value, index) => (value + region.boundsMm[2][index]) / 2)
  const assertSameCircleCenter = (before, after, message) => {
    assert.ok(circleSide(circleCenter(before), circleCenter(after)) < 1e-6, message)
    assert.ok(Math.abs(circleSide(before.boundsMm[0], before.boundsMm[1]) - circleSide(after.boundsMm[0], after.boundsMm[1])) > 1, '真实拖动改变直径')
  }
  const circleVertexIndex = await dragAvailableRegionVertex(4, 12, 9)
  assert.ok(circleVertexIndex >= 0, '应能找到正圆控制角')
  const resizedCircle = (await regions())[0]
  assertSameCircleCenter(circleRegion, resizedCircle, '正圆拖角时两个轴的圆心坐标均保持不变')
  assert.ok(Math.abs(circleSide(resizedCircle.boundsMm[0], resizedCircle.boundsMm[1]) - circleSide(resizedCircle.boundsMm[1], resizedCircle.boundsMm[2])) < 0.01, '拖角后仍为正圆')
  const circleEdgeIndex = await dragAvailableRegionEdge(8, 8)
  assert.ok(circleEdgeIndex >= 0, '正圆边线可拖拽')
  const edgeResizedCircle = (await regions())[0]
  assert.ok(Math.abs(circleSide(edgeResizedCircle.boundsMm[0], edgeResizedCircle.boundsMm[1]) - circleSide(edgeResizedCircle.boundsMm[1], edgeResizedCircle.boundsMm[2])) < 0.01, '拖边后仍为正圆')
  assertSameCircleCenter(resizedCircle, edgeResizedCircle, '正圆拖边圆心不动')

  // 7. 整体移动：探测未被家具遮挡的边界点后拖动
  const regionId0 = (await regions())[0].regionId
  const polygon0 = page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + regionId0 + '"]')
  const freePoint = await polygonFreePoint(polygon0, regionId0)
  assert.ok(freePoint, '应能找到未被遮挡的布置区边界点')
  const beforeMove = (await regions())[0].polygonMm
  const beforeMoveBounds = (await regions())[0].boundsMm
  await page.mouse.move(freePoint.x, freePoint.y)
  await page.mouse.down()
  await page.mouse.move(freePoint.x + 18, freePoint.y + 12, { steps: 6 })
  await page.mouse.up()
  assert.notDeepEqual((await regions())[0].polygonMm, beforeMove, '整体拖动更新布置区几何')
  const movedCircle = (await regions())[0]
  const moveDelta = [movedCircle.polygonMm[0][0] - beforeMove[0][0], movedCircle.polygonMm[0][1] - beforeMove[0][1]]
  movedCircle.boundsMm.forEach((point, index) => assert.deepEqual(point, [beforeMoveBounds[index][0] + moveDelta[0], beforeMoveBounds[index][1] + moveDelta[1]], '移动同步标准形状控制框'))
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-rect').click()
  const restoredRectangle = (await regions())[0]
  assert.equal(restoredRectangle.shape, 'rect')
  assert.deepEqual(restoredRectangle.polygonMm, movedCircle.boundsMm, '切回矩形精确恢复移动缩放后的控制框')
  assert.equal(restoredRectangle.ellipseBoundsMm, undefined)
  assert.equal(restoredRectangle.color, '#FF0000', '切换形状保留填充色')
  assert.equal(restoredRectangle.borderColor, '#0000FF', '切换形状保留边框色')

  // 标准形状选择多边形：立即隐藏旧图并进入当前 regionId 的逐点替换绘制；Esc 恢复，完成后才替换。
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-polygon').click()
  assert.equal((await regions()).find(item => item.regionId === restoredRectangle.regionId).shape, 'rect', '重绘期间不改已保存形状')
  assert.equal(await regionPolygon(restoredRectangle.regionId).count(), 0, '进入多边形重绘后旧图立即隐藏')
  assert.equal(await page.getByTestId('office-design-canvas').evaluate(element => getComputedStyle(element).cursor), 'pointer', '多边形重绘显示手指光标')
  await clickOnZone(0.75, 0.65)
  await page.getByTestId('sketch-preview').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await regionPolygon(restoredRectangle.regionId).getAttribute('data-shape'), 'rect', 'Esc 取消重绘并恢复旧图')
  assert.deepEqual((await regions()).find(item => item.regionId === restoredRectangle.regionId).polygonMm, restoredRectangle.polygonMm)
  assert.equal(await page.getByTestId('sketch-preview').count(), 0)
  await page.getByTestId('region-shape-trigger').waitFor()
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-polygon').click()
  for (const [x, y] of [[0.34, 0.24], [0.58, 0.24], [0.58, 0.47]]) await clickOnZone(x, y)
  const redrawPoints = page.getByTestId('sketch-preview').locator('circle')
  const sketchCoords = () => redrawPoints.evaluateAll(elements => elements.map(el => [el.getAttribute('cx'), el.getAttribute('cy')]))
  const correctPrefix = await sketchCoords()
  assert.equal(correctPrefix.length, 3)
  await clickOnZone(0.34, 0.14)
  await page.keyboard.press('Enter')
  await page.getByText(/重绘轮廓无效/).waitFor()
  assert.equal(await redrawPoints.count(), 4, '自交时保留草稿供修正')
  assert.deepEqual((await regions()).find(item => item.regionId === restoredRectangle.regionId), restoredRectangle)
  await page.keyboard.press('Backspace')
  assert.deepEqual(await sketchCoords(), correctPrefix, '只撤回误点，保留前三个顶点')
  await clickOnZone(0.34, 0.47)
  await page.keyboard.press('Enter')
  const standardToPolygon = (await regions()).find(item => item.regionId === restoredRectangle.regionId)
  assert.equal(standardToPolygon.shape, 'polygon')
  assert.equal(standardToPolygon.polygonMm.length, 4)
  assert.equal(standardToPolygon.boundsMm, undefined)
  assert.equal((await regions()).length, 3, '重绘替换不新增泡泡图')
  assert.equal(await regionPolygon(restoredRectangle.regionId).getAttribute('data-shape'), 'polygon')
  assert.equal(await page.getByTestId('sketch-preview').count(), 0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions()).find(item => item.regionId === restoredRectangle.regionId).shape, 'rect', '撤销恢复重绘前标准形状')
  assert.equal((await regions()).length, 3)

  // 7b. 多边形工具即使画出四点矩形，拖动时仍只修改被拖顶点
  await selectRegion(second.regionId)
  const beforePolygonEdit = (await regions()).find(item => item.regionId === second.regionId)
  const polygonVertexIndex = await dragAvailableRegionVertex(beforePolygonEdit.polygonMm.length, 12, 9)
  assert.ok(polygonVertexIndex >= 0, '应能找到未被遮挡的多边形顶点')
  const afterPolygonEdit = (await regions()).find(item => item.regionId === second.regionId)
  assert.equal(afterPolygonEdit.shape, 'polygon')
  assert.notDeepEqual(afterPolygonEdit.polygonMm[polygonVertexIndex], beforePolygonEdit.polygonMm[polygonVertexIndex])
  for (let index = 0; index < beforePolygonEdit.polygonMm.length; index++) {
    if (index !== polygonVertexIndex) assert.deepEqual(afterPolygonEdit.polygonMm[index], beforePolygonEdit.polygonMm[index], '多边形其他顶点保持不动')
  }

  // 8. 删除主布置区：首个剩余区域自动升主
  await regionRow(second.regionId).getByTestId('region-delete').click()
  assert.equal((await regions()).length, 2)
  assert.equal((await regions())[0].isPrimary, true, '删除主布置区后首个剩余区域升主')
  assert.equal((await regions())[1].isPrimary, false)

  // 9. 撤销恢复三个区域
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions()).length, 3)
  assert.equal((await regions())[1].isPrimary, true, '撤销恢复删除前的主布置区标记')

  // 9b. 快捷工具栏无 ×，Enter 删除并撤销；多边形也可使用填充/边框工具
  await selectRegion(third.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  assert.equal(await page.getByTestId('region-toolbar-delete').count(), 0)
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.keyboard.press('Enter')
  assert.equal((await regions()).length, 2, 'Enter 删除当前已保存泡泡图')
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '删除后清除选中工具栏')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions()).length, 3, '撤销恢复 Enter 删除')
  await selectRegion(second.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  await page.getByTestId('region-shape-trigger').waitFor()
  assert.equal(await page.getByTestId('region-shape-trigger').count(), 1, '多边形也可显式切换形状')
  await page.getByTestId('region-border-trigger').click()
  await page.locator('[data-testid="region-border-color-option"][data-color="#FF7F00"]').click()
  assert.equal((await regions()).find(item => item.regionId === second.regionId).borderColor, '#FF7F00', '多边形可独立修改边框色')
  await page.keyboard.press('Escape')

  // 10. GEOM-018 电源点位：复用电箱的占地矩形拖绘（选空闲位置避免落点被家具/布置区拦截），拖角点调大小，名称标注可见
  const outletSpot = await freeFraction([[0.85, 0.2], [0.5, 0.06], [0.94, 0.4], [0.06, 0.35], [0.5, 0.94]])
  await page.getByTestId('toolbar-facilities').click()
  await page.getByTestId('facility-tool-POWER_OUTLET').click()
  await dragOnZone(outletSpot[0], outletSpot[1], outletSpot[0] + 0.04, outletSpot[1] + 0.03)
  await page.locator('svg[data-testid="spatial-facilities"] [data-facility-id]').waitFor()
  assert.equal((await facilities()).length, 1)
  const outlet = (await facilities())[0]
  assert.equal(outlet.kind, 'POWER_OUTLET')
  assert.equal(outlet.shape, 'polygon', '电源点位与电箱一致为占地矩形')
  assert.equal(outlet.pointsMm.length, 4)
  await page.getByTestId('facility-editor').waitFor()
  assert.equal(await page.getByTestId('facility-label-' + outlet.facilityId).textContent(), '电源', '电源点位显示「电源」名称标注')
  const outletEditor = page.getByTestId('facility-editor')
  assert.equal(await outletEditor.getByTestId('facility-clearance').count(), 0, '设施编辑器不再提供操作净空输入栏')
  const outletPolygon = page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="' + outlet.facilityId + '"]')
  assert.ok(!(await outletPolygon.getAttribute('fill')).endsWith('22'), '电源点位保持实心色块（非电箱虚线半透明）')
  assert.equal(await outletPolygon.getAttribute('stroke-dasharray'), null, '电源点位色块不虚线描边')

  // PR #84：旧布置区选中后 Shift 点电源，Delete 只能删除电源，不得删除旧区域。
  const beforeFacilityDeleteRegions = await regions()
  await selectRegion(beforeFacilityDeleteRegions[0].regionId)
  await outletPolygon.click({ modifiers: ['Shift'] })
  await outletEditor.waitFor()
  await page.keyboard.press('Delete')
  assert.equal((await facilities()).length, 0, 'Shift 选中电源后 Delete 删除当前设施')
  assert.deepEqual(await regions(), beforeFacilityDeleteRegions, 'Delete 不得删除此前选中的布置区')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await facilities()).length, 1, '撤销恢复设施，供后续编辑回归')
  await outletPolygon.click()
  await outletEditor.waitFor()

  const beforeOutletResize = (await facilities())[0].pointsMm
  await dragElement(page.getByTestId('facility-vertex-2'), 12, 10)
  const afterOutletResize = (await facilities())[0].pointsMm
  assert.notDeepEqual(afterOutletResize, beforeOutletResize, '拖角点调整电源点位大小')
  const sizeOf = points => {
    const xs = points.map(p => p[0]), ys = points.map(p => p[1])
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
  }
  const [w0, h0] = sizeOf(beforeOutletResize), [w1, h1] = sizeOf(afterOutletResize)
  assert.ok(Math.abs(w1 / h1 - w0 / h0) < 0.01, '角点拖动为等比缩放，宽高比不变')
  assert.ok(w1 >= 50 && w1 <= 600 && h1 >= 50 && h1 <= 600, '缩放后仍在 50–600mm 范围')
  await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').waitForFloorSync())
  await outletEditor.getByTestId('facility-name').fill('地插A')
  await outletEditor.getByTestId('facility-name').evaluate(element => element.blur())
  await page.getByTestId('facility-label-' + outlet.facilityId).filter({ hasText: '地插A' }).waitFor()
  assert.equal(await page.getByTestId('facility-label-' + outlet.facilityId).textContent(), '地插A', '名称编辑后标注同步显示')

  // 11. 踢脚线：复用窗的沿墙拖绘（线型，不扣面积）
  const [skirtA, skirtB] = await freePair()
  await page.getByTestId('toolbar-facilities').click()
  await page.getByTestId('facility-tool-SKIRTING').click()
  await dragOnZone(skirtA[0], skirtA[1], skirtB[0], skirtB[1])
  assert.equal((await facilities()).length, 2)
  const skirting = (await facilities())[1]
  assert.equal(skirting.kind, 'SKIRTING')
  assert.equal(skirting.shape, 'polyline')
  assert.equal(skirting.pointsMm.length, 2)
  const skirtZonePolygon = (await zoneState()).polygon
  const skirtCanvasPoints = skirting.pointsMm.map(([x, y]) => [x, -y])
  const distanceToEdge = ([px, py], [ax, ay], [bx, by]) => {
    const dx = bx - ax, dy = by - ay
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
  }
  assert.ok(skirtCanvasPoints.every(point => skirtZonePolygon.some((a, index) => distanceToEdge(point, a, skirtZonePolygon[(index + 1) % skirtZonePolygon.length]) < 1)), '新踢脚线端点贴在空间墙边')

  // 12. 消防设施：拖绘占地矩形 + 名称/备注
  await page.getByTestId('toolbar-facilities').click()
  await page.getByTestId('facility-tool-FIRE_FACILITY').click()
  await dragOnZone(0.08, 0.08, 0.2, 0.22)
  assert.equal((await facilities()).length, 3)
  const fire = (await facilities())[2]
  assert.equal(fire.kind, 'FIRE_FACILITY')
  assert.equal(fire.shape, 'polygon')
  assert.equal(fire.pointsMm.length, 4)
  const editor = page.getByTestId('facility-editor')
  await editor.waitFor()
  assert.equal(await editor.getByTestId('facility-clearance').count(), 0, '消防设施同样不显示操作净空输入栏')
  await editor.getByTestId('facility-name').fill('灭火器')
  await editor.getByTestId('facility-name').evaluate(element => element.blur())
  await page.waitForTimeout(100)
  assert.equal((await facilities())[2].name, '灭火器')
  await editor.getByTestId('facility-note').fill('靠墙放置')
  await editor.getByTestId('facility-note').evaluate(element => element.blur())
  await page.waitForTimeout(100)
  assert.equal((await facilities())[2].note, '靠墙放置')

  // 13. 设施显隐（编辑卡在保存后已打开）与移动
  await editor.getByTestId('facility-toggle-visible').uncheck()
  assert.equal((await facilities())[2].visible, false)
  assert.equal(await page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="' + fire.facilityId + '"]').count(), 0, '隐藏只影响渲染')
  await editor.getByTestId('facility-toggle-visible').check()
  assert.equal((await facilities())[2].visible, true)
  const beforeOutletMove = (await facilities())[0].pointsMm
  await dragElement(page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="' + outlet.facilityId + '"]'), 20, 14)
  assert.notDeepEqual((await facilities())[0].pointsMm, beforeOutletMove, '点位设施可拖动')

  // 14. 删除踢脚线（折线穿过家具时探测未遮挡的线段点点击选中）
  const skirtingLine = page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="' + skirting.facilityId + '"]').first()
  const lineBox = await skirtingLine.boundingBox()
  assert.ok(lineBox)
  let skirtingSelected = false
  for (const fx of [0.5, 0.3, 0.7, 0.12, 0.88]) {
    const x = lineBox.x + lineBox.width * fx
    const y = lineBox.y + lineBox.height / 2
    const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName?.toLowerCase() || '', [x, y])
    if (hit !== 'polyline') continue
    await page.mouse.click(x, y)
    skirtingSelected = true
    break
  }
  assert.ok(skirtingSelected, '踢脚线可点击选中')
  await editor.waitFor()
  await editor.getByTestId('facility-delete').click()
  assert.equal((await facilities()).length, 2)

  // 15. 净面积与空间轮廓不受影响：障碍/轮廓保持原样，设施不进入 obstacles
  assert.deepEqual((await zoneState()).polygon, originalPolygon, '布置区与设施编辑不改变空间轮廓')
  assert.equal(((await zoneState()).obstacles || []).length, 0, '设施不进入建筑约束（不扣净面积）')

  // 16. 标准形状/独立颜色刷新持久化；截图保留选中工具栏与大当前色块
  await selectRegion(restoredRectangle.regionId)
  await page.getByTestId('region-shape-trigger').click()
  await page.getByTestId('region-shape-roundedRect').click()
  const persistedRounded = (await regions()).find(item => item.regionId === restoredRectangle.regionId)
  assert.equal(persistedRounded.shape, 'roundedRect')
  assert.equal(persistedRounded.color, '#FF0000')
  assert.equal(persistedRounded.borderColor, '#0000FF')
  await page.getByTestId('region-color-trigger').click()
  await page.getByTestId('region-color-palette').waitFor()
  await page.screenshot({ path: outDir + '/01-layout-regions-facilities.png', fullPage: true })
  const beforeReload = { regions: await regions(), facilities: await facilities() }
  await page.reload({ waitUntil: 'networkidle' })
  assert.deepEqual(await regions(), beforeReload.regions, '布置区刷新后保留')
  assert.deepEqual(await facilities(), beforeReload.facilities, '设施刷新后保留')
  await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id]').first().waitFor()
  await page.locator('svg[data-testid="spatial-facilities"] [data-facility-id]').first().waitFor()
  assert.equal(await panel.count(), 0, '刷新后未选中泡泡图，管理面板保持隐藏')
  await selectRegion(persistedRounded.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  assert.equal(await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + persistedRounded.regionId + '"]').getAttribute('data-shape'), 'roundedRect')
  await page.getByTestId('region-color-trigger').click()
  assert.equal(await page.getByTestId('region-current-color').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 0, 0)', '刷新后大色块仍显示持久化颜色')
  await page.keyboard.press('Escape')
  // 17. PR #41 评审：旧版单点点位经读取流程迁移——加载即可编辑、保存并刷新保留
  const revisionBeforeLegacyLoad = (await stored()).canvasRevision
  const legacySpot = await freeFraction([[0.5, 0.94], [0.06, 0.5], [0.94, 0.6]])
  const legacyCenter = [Math.round(legacySpot[0] * 6000), Math.round(legacySpot[1] * 7200)]
  const storageKey = await page.evaluate(() => Object.keys(localStorage).find(item => item.startsWith('rsdp-office-v01')))
  await page.evaluate(([key, center]) => {
    const state = JSON.parse(localStorage.getItem(key))
    const zone = state.objects.find(item => item.id === 'ROOM-001')
    zone.facilities = [...(zone.facilities || []), { facilityId: 'LEGACY-POINT', kind: 'DATA_OUTLET', spaceId: 'ROOM-001', shape: 'point', pointsMm: [[center[0], -center[1]]], sizeMm: { widthMm: 200, depthMm: 100 }, visible: true, source: 'MANUAL' }]
    localStorage.setItem(key, JSON.stringify(state))
  }, [storageKey, legacyCenter])
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="LEGACY-POINT"]').waitFor()
  const migratedLegacy = (await facilities()).find(item => item.facilityId === 'LEGACY-POINT')
  assert.equal(migratedLegacy.shape, 'polygon', '旧单点加载即迁移为占地矩形')
  assert.equal((await stored()).canvasRevision, revisionBeforeLegacyLoad, '本地旧点位转换不改变画布修订')
  assert.equal(migratedLegacy.pointsMm.length, 4)
  const legacyXs = migratedLegacy.pointsMm.map(point => point[0])
  const legacyYs = migratedLegacy.pointsMm.map(point => point[1])
  assert.equal(Math.max(...legacyXs) - Math.min(...legacyXs), 200, '迁移沿用旧标记宽度')
  assert.equal(Math.max(...legacyYs) - Math.min(...legacyYs), 100, '迁移沿用旧标记深度')
  await page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="LEGACY-POINT"]').click()
  await page.getByTestId('facility-vertex-2').waitFor()
  assert.ok(await page.getByTestId('facility-vertex-0').count(), '迁移后选中出现四角缩放手柄')
  await dragElement(page.getByTestId('facility-vertex-2'), 10, 8)
  const editedLegacy = (await facilities()).find(item => item.facilityId === 'LEGACY-POINT')
  assert.notDeepEqual(editedLegacy.pointsMm, migratedLegacy.pointsMm, '迁移后可拖角编辑并保存')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('svg[data-testid="spatial-facilities"] [data-facility-id="LEGACY-POINT"]').waitFor()
  const persistedLegacy = (await facilities()).find(item => item.facilityId === 'LEGACY-POINT')
  assert.equal(persistedLegacy.shape, 'polygon', '刷新后仍为迁移后的矩形')
  assert.deepEqual(persistedLegacy.pointsMm, editedLegacy.pointsMm, '刷新后保留编辑结果')

  // 18. 无 shape 旧布置区：加载不迁移、不增修订，仍按普通多边形编辑单顶点
  const legacyRegionSource = (await regions()).find(item => item.shape === 'rect')
  assert.ok(legacyRegionSource, '使用矩形区域构造无 shape 旧数据')
  const legacyRegionRevision = (await stored()).canvasRevision
  await page.evaluate(([key, source]) => {
    const state = JSON.parse(localStorage.getItem(key))
    const zone = state.objects.find(item => item.id === 'ROOM-001')
    const legacy = JSON.parse(JSON.stringify(source))
    delete legacy.shape
    legacy.regionId = 'LEGACY-REGION'
    legacy.name = '旧布置区'
    legacy.isPrimary = false
    zone.layoutRegions = [...(zone.layoutRegions || []), legacy]
    localStorage.setItem(key, JSON.stringify(state))
  }, [storageKey, legacyRegionSource])
  await page.reload({ waitUntil: 'networkidle' })
  const legacyRegionBefore = (await regions()).find(item => item.regionId === 'LEGACY-REGION')
  assert.equal(legacyRegionBefore.shape, undefined, '旧区域不自动推断矩形')
  assert.deepEqual(legacyRegionBefore.polygonMm, legacyRegionSource.polygonMm, '旧区域加载不改变几何')
  assert.equal((await stored()).canvasRevision, legacyRegionRevision, '旧区域加载不增加画布修订')
  await selectRegion('LEGACY-REGION')
  await page.getByTestId('region-toolbar').waitFor()
  await page.getByTestId('region-shape-trigger').waitFor()
  await page.getByTestId('region-shape-trigger').click()
  assert.equal((await regions()).find(item => item.regionId === 'LEGACY-REGION').shape, undefined, '旧区域仅打开形状菜单不迁移')
  assert.equal((await stored()).canvasRevision, legacyRegionRevision, '打开旧区域形状菜单不增加修订')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByTestId('region-border-trigger').count(), 1, '无 shape 旧区域仍可使用边框工具')
  const legacyVertexIndex = await dragAvailableRegionVertex(legacyRegionBefore.polygonMm.length, 11, 7)
  assert.ok(legacyVertexIndex >= 0, '应能找到旧区域可拖顶点')
  const legacyRegionAfter = (await regions()).find(item => item.regionId === 'LEGACY-REGION')
  assert.equal(legacyRegionAfter.shape, undefined)
  assert.notDeepEqual(legacyRegionAfter.polygonMm[legacyVertexIndex], legacyRegionBefore.polygonMm[legacyVertexIndex])
  for (let index = 0; index < legacyRegionBefore.polygonMm.length; index++) {
    if (index !== legacyVertexIndex) assert.deepEqual(legacyRegionAfter.polygonMm[index], legacyRegionBefore.polygonMm[index], '旧区域其他顶点保持不动')
  }

  // 19. 旧 ellipse：保留实际点集与旧控制框，不在加载时改写；只暴露四个控制角
  const legacyEllipseRevision = (await stored()).canvasRevision
  await page.evaluate(([key, source]) => {
    const state = JSON.parse(localStorage.getItem(key))
    const zone = state.objects.find(item => item.id === 'ROOM-001')
    const legacy = JSON.parse(JSON.stringify(source))
    legacy.regionId = 'LEGACY-ELLIPSE'
    legacy.name = '旧椭圆'
    legacy.shape = 'ellipse'
    legacy.ellipseBoundsMm = source.boundsMm
    legacy.isPrimary = false
    delete legacy.boundsMm
    zone.layoutRegions = [...(zone.layoutRegions || []), legacy]
    localStorage.setItem(key, JSON.stringify(state))
  }, [storageKey, resizedCircle])
  await page.reload({ waitUntil: 'networkidle' })
  const legacyEllipse = (await regions()).find(item => item.regionId === 'LEGACY-ELLIPSE')
  assert.equal(legacyEllipse.shape, 'ellipse')
  assert.deepEqual(legacyEllipse.polygonMm, resizedCircle.polygonMm, '旧椭圆加载保留实际点集')
  assert.deepEqual(legacyEllipse.ellipseBoundsMm, resizedCircle.boundsMm, '旧椭圆控制框保持不变')
  assert.equal((await stored()).canvasRevision, legacyEllipseRevision, '旧椭圆加载不自动保存或增加修订')
  await selectRegion('LEGACY-ELLIPSE')
  await page.getByTestId('region-shape-trigger').waitFor()
  assert.equal(await page.getByTestId('region-vertex-3').count(), 1)
  assert.equal(await page.getByTestId('region-vertex-4').count(), 0, '旧椭圆不暴露采样顶点')
  assert.deepEqual((await regions()).find(item => item.regionId === 'LEGACY-ELLIPSE').polygonMm, legacyEllipse.polygonMm, '选中旧椭圆不改几何')

  // 20. 768 / 1024 / 宽屏：形状和边框浮层按实际宽度钳制在画布内
  for (const width of [1024, 768, 1600]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(150)
    await selectRegion('LEGACY-ELLIPSE')
    const canvasBox = await page.getByTestId('office-design-canvas').boundingBox()
    assert.ok(canvasBox)
    for (const [trigger, panelId] of [['region-shape-trigger', 'region-shape-panel'], ['region-color-trigger', 'region-color-palette'], ['region-border-trigger', 'region-border-panel']]) {
      await page.getByTestId(trigger).click()
      const floating = page.getByTestId(panelId)
      await floating.waitFor()
      const box = await floating.boundingBox()
      assert.ok(box && box.x >= canvasBox.x - 1 && box.x + box.width <= canvasBox.x + canvasBox.width + 1, `${width}px 下 ${panelId} 水平不得被画布裁切：${JSON.stringify({ box, canvasBox })}`)
      assert.ok(box && box.y >= canvasBox.y - 1 && box.y + box.height <= canvasBox.y + canvasBox.height + 1, `${width}px 下 ${panelId} 垂直不得被画布裁切：${JSON.stringify({ box, canvasBox })}`)
      const lastControl = floating.locator('button, input').last()
      await lastControl.scrollIntoViewIfNeeded()
      const controlBox = await lastControl.boundingBox()
      assert.ok(controlBox && box && controlBox.y >= box.y - 1 && controlBox.y + controlBox.height <= box.y + box.height + 1, `${width}px 下 ${panelId} 最后一个控件应可见或可滚动到达`)
      await page.keyboard.press('Escape')
    }
  }
  assert.deepEqual(errors, [])
  console.log('泡泡图/设施标注 UI 通过：四种创建、标准形状切换、正圆与圆角控制框、独立填充/边框、默认虚线与选中实线、只显示名称、Enter/Delete 删除、Esc/点空白退出、多边形工具栏、旧多边形与旧椭圆兼容、移动、撤销和刷新持久化；锁定时只读查看隐藏泡泡图并拦截标注历史，家具撤销和恢复仍可用；设施既有流程回归。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
