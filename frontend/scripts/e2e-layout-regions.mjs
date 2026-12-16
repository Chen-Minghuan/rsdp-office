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
// 布置区矩形/多边形绘制、矩形/椭圆切换、选色快捷工具栏、设主、改名、启用/显隐、量测读数、移动/角点编辑、删除、撤销、刷新持久化；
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
  const regionRow = id => page.locator('[data-testid="layout-region-panel"] [data-region-id="' + id + '"]')
  const regionPolygon = id => page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + id + '"]')
  const panel = page.getByTestId('layout-region-panel')
  async function zoneBox() {
    const box = await page.locator('polygon[data-id="ROOM-001"]').boundingBox()
    assert.ok(box, '空间轮廓应渲染')
    return box
  }
  async function clickOnZone(fx, fy) {
    const box = await zoneBox()
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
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
  assert.ok(region.wallOffsetsMm?.length === 4, '保存时刷新每条边距墙量测')
  await panel.getByTestId('region-primary-badge').waitFor()

  // 泡泡图快捷栏打开现有家具目录，点击泡泡图空白处新增家具，随后撤销以保持后续夹具。
  const beforeModuleIds = (await stored()).objects.filter(item => item.kind === 'furniture').map(item => item.id)
  await page.getByTestId('region-add-furniture').click()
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

  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await stored()).objects.filter(item => item.kind === 'furniture').length, beforeModuleIds.length, '新增家具可撤销')

  // 2. 多边形布置区：逐点绘制 + Enter 结束
  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-poly').click()
  await clickOnZone(0.68, 0.55)
  await page.getByTestId('sketch-preview').waitFor()
  await clickOnZone(0.88, 0.55)
  await clickOnZone(0.88, 0.78)
  await clickOnZone(0.68, 0.78)
  await page.keyboard.press('Enter')
  assert.equal((await regions()).length, 2)
  const second = (await regions())[1]
  assert.equal(second.isPrimary, false, '后续区域不自动设主')
  assert.equal(second.polygonMm.length, 4)
  assert.equal(second.shape, 'polygon', '四点矩形轮廓仍保留多边形工具语义')
  assert.equal(second.name, '泡泡图 2')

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
  await regionRow(third.regionId).getByTestId('region-name-input').fill('西侧区')
  await page.keyboard.press('Tab')
  assert.equal((await regions())[2].name, '西侧区')
  await regionRow(third.regionId).getByTestId('region-toggle-enabled').uncheck()
  assert.equal((await regions())[2].enabled, false)
  await regionRow(third.regionId).getByTestId('region-toggle-visible').uncheck()
  assert.equal((await regions())[2].visible, false)
  assert.equal(await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + third.regionId + '"]').count(), 0, '隐藏只影响渲染')
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '隐藏区域不显示快捷工具栏')
  await page.getByTestId('layout-region-panel-close').click()
  assert.equal(await panel.count(), 0, '隐藏后仍可关闭管理面板')
  await page.getByTestId('layout-region-hidden-toggle').click()
  await panel.waitFor()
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
  await page.locator('[data-testid="region-color-option"][data-color="#DC2626"]').click()
  assert.equal((await regions())[0].color, '#DC2626')
  assert.deepEqual((await regions())[0].polygonMm, resizedRegion.polygonMm, '颜色修改不改变几何')
  assert.deepEqual((await stored()).objects.filter(item => item.kind === 'furniture').map(item => [item.id, item.layoutConfirmed]), confirmedBeforeColor, '颜色修改不清除排版确认')
  assert.equal(await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + resizedRegion.regionId + '"]').getAttribute('fill'), '#DC2626')
  assert.equal(await page.getByTestId('region-current-color').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(220, 38, 38)', '大色块显示当前颜色')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByTestId('region-color-palette').count(), 0, 'Escape 只关闭色板')
  await regionToolbar.waitFor()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions())[0].color, undefined, '撤销恢复默认颜色')
  await page.getByTestId('region-color-trigger').click()
  await page.locator('[data-testid="region-color-option"][data-color="#DC2626"]').click()
  await page.keyboard.press('Escape')

  // 6c. 矩形→椭圆：真实 64 点轮廓、四点控制手柄、排版失效、椭圆角点缩放
  await page.getByTestId('region-toggle-shape').click()
  let ellipseRegion = (await regions())[0]
  assert.equal(ellipseRegion.shape, 'ellipse')
  assert.equal(ellipseRegion.polygonMm.length, 64)
  assert.deepEqual(ellipseRegion.ellipseBoundsMm, resizedRegion.polygonMm, '椭圆保留矩形控制框')
  assert.equal(ellipseRegion.color, '#DC2626')
  assert.equal(ellipseRegion.wallOffsetsMm, undefined, '椭圆不保存采样弦量测')
  assert.equal(await page.getByTestId('region-vertex-3').count(), 1)
  assert.equal(await page.getByTestId('region-vertex-4').count(), 0, '椭圆只显示四个控制手柄')
  assert.equal(await page.getByTestId('region-edge-measurements').count(), 0, '椭圆不显示采样边量测')
  assert.ok((await stored()).objects.filter(item => item.kind === 'furniture').every(item => !item.layoutConfirmed), '形状变化使本空间排版确认失效')
  const ellipseVertexIndex = await dragAvailableRegionVertex(4, 12, 9)
  assert.ok(ellipseVertexIndex >= 0, '应能找到椭圆控制角')
  ellipseRegion = (await regions())[0]
  const ellipseAnchorIndex = (ellipseVertexIndex + 2) % 4
  assert.deepEqual(ellipseRegion.ellipseBoundsMm[ellipseAnchorIndex], resizedRegion.polygonMm[ellipseAnchorIndex], '椭圆缩放固定对角')
  assert.notDeepEqual(ellipseRegion.ellipseBoundsMm, resizedRegion.polygonMm, '椭圆控制框随角点缩放')
  assert.equal(ellipseRegion.polygonMm.length, 64, '缩放后重新采样实际椭圆')

  // 7. 整体移动：探测未被家具遮挡的边界点后拖动
  const regionId0 = (await regions())[0].regionId
  const polygon0 = page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + regionId0 + '"]')
  const freePoint = await polygonFreePoint(polygon0, regionId0)
  assert.ok(freePoint, '应能找到未被遮挡的布置区边界点')
  const beforeMove = (await regions())[0].polygonMm
  const beforeMoveBounds = (await regions())[0].ellipseBoundsMm
  await page.mouse.move(freePoint.x, freePoint.y)
  await page.mouse.down()
  await page.mouse.move(freePoint.x + 18, freePoint.y + 12, { steps: 6 })
  await page.mouse.up()
  assert.notDeepEqual((await regions())[0].polygonMm, beforeMove, '整体拖动更新布置区几何')
  const movedEllipse = (await regions())[0]
  const moveDelta = [movedEllipse.polygonMm[0][0] - beforeMove[0][0], movedEllipse.polygonMm[0][1] - beforeMove[0][1]]
  movedEllipse.ellipseBoundsMm.forEach((point, index) => assert.deepEqual(point, [beforeMoveBounds[index][0] + moveDelta[0], beforeMoveBounds[index][1] + moveDelta[1]], '移动同步椭圆控制框'))
  await page.getByTestId('region-toggle-shape').click()
  const restoredRectangle = (await regions())[0]
  assert.equal(restoredRectangle.shape, 'rect')
  assert.deepEqual(restoredRectangle.polygonMm, movedEllipse.ellipseBoundsMm, '切回矩形精确恢复移动缩放后的控制框')
  assert.equal(restoredRectangle.ellipseBoundsMm, undefined)
  assert.equal(restoredRectangle.color, '#DC2626', '切换形状保留颜色')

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

  // 9b. 工具栏叉号删除并撤销；普通多边形不出现快捷工具栏
  await selectRegion(third.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  await page.getByTestId('region-toolbar-delete').click()
  assert.equal((await regions()).length, 2, '工具栏叉号删除当前布置区')
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '删除后清除选中工具栏')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await regions()).length, 3, '撤销恢复工具栏删除')
  await selectRegion(second.regionId)
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '普通多边形不显示形状/颜色工具栏')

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
  await outletEditor.getByTestId('facility-name').fill('地插A')
  await outletEditor.getByTestId('facility-name').press('Tab')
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
  await page.keyboard.press('Tab')
  assert.equal((await facilities())[2].name, '灭火器')
  await editor.getByTestId('facility-note').fill('靠墙放置')
  await page.keyboard.press('Tab')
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

  // 16. 椭圆/颜色刷新持久化；截图保留选中工具栏与大当前色块
  await selectRegion(restoredRectangle.regionId)
  await page.getByTestId('region-toggle-shape').click()
  const persistedEllipse = (await regions()).find(item => item.regionId === restoredRectangle.regionId)
  assert.equal(persistedEllipse.shape, 'ellipse')
  assert.equal(persistedEllipse.color, '#DC2626')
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
  await selectRegion(persistedEllipse.regionId)
  await page.getByTestId('region-toolbar').waitFor()
  assert.equal(await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id="' + persistedEllipse.regionId + '"]').getAttribute('data-shape'), 'ellipse')
  await page.getByTestId('region-color-trigger').click()
  assert.equal(await page.getByTestId('region-current-color').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(220, 38, 38)', '刷新后大色块仍显示持久化颜色')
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
  assert.equal(await page.getByTestId('region-toolbar').count(), 0, '无 shape 旧区域不显示快捷工具栏')
  const legacyVertexIndex = await dragAvailableRegionVertex(legacyRegionBefore.polygonMm.length, 11, 7)
  assert.ok(legacyVertexIndex >= 0, '应能找到旧区域可拖顶点')
  const legacyRegionAfter = (await regions()).find(item => item.regionId === 'LEGACY-REGION')
  assert.equal(legacyRegionAfter.shape, undefined)
  assert.notDeepEqual(legacyRegionAfter.polygonMm[legacyVertexIndex], legacyRegionBefore.polygonMm[legacyVertexIndex])
  for (let index = 0; index < legacyRegionBefore.polygonMm.length; index++) {
    if (index !== legacyVertexIndex) assert.deepEqual(legacyRegionAfter.polygonMm[index], legacyRegionBefore.polygonMm[index], '旧区域其他顶点保持不动')
  }
  assert.deepEqual(errors, [])
  console.log('布置区/设施标注 UI 通过：快捷栏打开家具目录、区内点击新增及撤销；改选家具、Esc 或关闭后隐藏管理面板与快捷工具栏；矩形固定对角缩放；矩形/椭圆切换、选色工具栏与叉号删除；椭圆四角缩放及精确切回；普通多边形与旧数据仅编辑单顶点；设主、启停、隐藏后恢复、移动、撤销和刷新持久化回归。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
