import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'
import { reviewFloorAnalysis } from './helpers/review-floor-mock.mjs'
import { mkdir } from 'node:fs/promises'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const outDir = process.env.OUT_DIR || './screenshots'
const mockApi = process.env.MOCK_API === '1'

await mkdir(outDir, { recursive: true })

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
if (mockApi) {
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  const defaultProject = {
    projectId: 'OFFICE-PROJECT-001', name: '默认办公项目', customerRequirements: '', requirementsRevision: 1,
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  let savedCanvas = null
  let cart = []
  const product = { id: 'SMOKE-DESK', rspuId: 'SMOKE-DESK-PRODUCT', name: '验证办公桌', variant: '标准规格', price: 300 }
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const request = route.request()
    const { pathname } = new URL(request.url())
    const respond = data => route.fulfill({ json: { code: 200, message: '成功', data } })
    if (pathname === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (pathname === '/api/v1/office/projects' && request.method() === 'GET') return respond([defaultProject])
    if (pathname === `/api/v1/floor-plan/${reviewFloorAnalysis.analysisId}`) return respond(reviewFloorAnalysis)
    if (pathname === '/api/v1/office/products') return respond([product])
    if (pathname.endsWith('/canvas')) {
      if (request.method() === 'PUT') savedCanvas = request.postDataJSON()
      return respond(savedCanvas)
    }
    if (pathname.endsWith('/cart')) return respond(cart)
    if (pathname.endsWith('/module-recommendations') || pathname.endsWith('/module-products')) {
      const { zoneId, moduleId, canvasRevision, applyToSameModules } = request.postDataJSON()
      const selected = savedCanvas.objects.find(item => item.id === moduleId && item.zoneId === zoneId)
      assert.ok(selected?.layoutConfirmed)
      assert.equal(canvasRevision, savedCanvas.revision)
      const sameModules = savedCanvas.objects.filter(item => item.kind === 'furniture' && item.zoneId === zoneId
        && item.furnitureTemplateId === selected.furnitureTemplateId && item.w === selected.w && item.h === selected.h)
      const match = { product: { ...product, widthMm: selected.w, depthMm: selected.h },
        rotationDeg: 0, fitRatio: 1, remainingWidthMm: 0, remainingDepthMm: 0, tier: 'CLOSE' }
      if (pathname.endsWith('/module-recommendations')) {
        return respond({ zoneId, moduleId, canvasRevision, widthMm: selected.w, depthMm: selected.h,
          targetCategory: '办公桌', sameModuleCount: sameModules.length, candidates: [match], eligibleVariantCount: 1 })
      }
      const cartItems = (applyToSameModules ? sameModules : [selected]).map(item => {
        const lineId = 'line-' + item.id
        item.productId = product.id
        item.productSelection = { ...match, cartLineId: lineId, sourceCanvasRevision: canvasRevision }
        return { lineId, projectId: 'OFFICE-PROJECT-001', zoneId, zoneName: '验证空间', productId: product.id, qty: 1 }
      })
      cart = [...cart.filter(line => !cartItems.some(item => item.lineId === line.lineId)), ...cartItems]
      savedCanvas.revision++
      return respond({ canvas: savedCanvas, cartItems, match })
    }
    return respond(pathname.endsWith('/OFFICE-PROJECT-001') ? null : [])
  })
}
const page = await context.newPage()

async function shot(name) {
  const file = `${outDir}/${name}.png`
  await page.screenshot({ path: file, fullPage: false })
  console.log(`  screenshot: ${file}`)
}

// 1. 项目列表（旧上传页已下线，根路径进入项目工作台）
console.log('Step 1: project list')
await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
await page.getByTestId('project-bench-page').waitFor({ timeout: 10000 })
if (mockApi) {
  await page.getByRole('region', { name: '项目列表', exact: true })
    .getByRole('button', { name: '进入项目 默认办公项目', exact: true }).waitFor({ timeout: 10000 })
}
await shot('01-project-list')

// 2. 空间总览
console.log('Step 2: overview')
const overviewUrl = `${baseUrl}/canvas${mockApi ? `?analysisId=${reviewFloorAnalysis.analysisId}` : ''}`
await page.goto(overviewUrl, { waitUntil: 'networkidle' })
await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor({ timeout: 10000 })
await page.locator('[data-review-space-id]').first().waitFor({ timeout: 10000 })
await shot('02-overview')

if (mockApi) {
  const canvas = page.getByRole('img', { name: '空间核对画布', exact: true })
  const outside = page.locator('.contour-edit-bar')
  const selectButton = page.getByRole('button', { name: '选择', exact: true })
  const panButton = page.getByRole('button', { name: '拖动', exact: true })
  const selectHint = page.locator('#review-select-shortcut')
  const panHint = page.locator('#review-pan-shortcut')
  const beforeHint = await canvas.boundingBox()
  assert.equal(await page.locator('.review-tool-shortcut:visible').count(), 0, '默认隐藏所有快捷键提示')
  await selectButton.hover()
  await selectHint.waitFor()
  assert.match(await selectHint.innerText(), /拖动房间可移动.*框选/, '选择工具提示与当前精简文案一致')
  assert.deepEqual(await canvas.boundingBox(), beforeHint, '显示提示不改变画布位置和尺寸')
  await panButton.hover()
  await panHint.waitFor()
  await selectHint.waitFor({ state: 'hidden' })
  assert.match(await panHint.innerText(), /空格.*中键/)
  await page.getByRole('button', { name: '设置', exact: true }).hover()
  await panHint.waitFor({ state: 'hidden' })
  await selectButton.focus()
  await selectHint.waitFor()
  await selectButton.press('Escape')
  await selectHint.waitFor({ state: 'hidden' })
  const label = canvas.locator('[data-layer="design"] > [data-space-id] > g').first()
  const paths = canvas.locator('[data-layer="design"] > [data-space-id] > path')
  const storedZones = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('rsdp-office-v01:') && key.endsWith(':OFFICE-PROJECT-001'))
      || 'rsdp-office-v01'
    return JSON.parse(localStorage.getItem(key)).objects.filter(item => item.kind === 'zone')
      .map(({ id, polygon }) => ({ id, polygon }))
  })
  const zones = await storedZones()
  const bounds = () => paths.evaluateAll(items => items.map(item => {
    const { x, y, width, height } = item.getBBox()
    return { x, y, width, height }
  }))
  const assertShift = async (before, dx, dy) => {
    const after = await bounds()
    assert.equal(after.length, before.length)
    for (const [index, a] of after.entries()) {
      const b = before[index]
      assert.ok(Math.abs(a.x - b.x - dx) < 0.1 && Math.abs(a.y - b.y - dy) < 0.1
        && Math.abs(a.width - b.width) < 0.1 && Math.abs(a.height - b.height) < 0.1,
      JSON.stringify({ a, b, dx, dy }))
    }
  }
  const rightEventsProceed = target => target.evaluate(el => ['mousedown', 'contextmenu', 'auxclick'].map(type =>
    el.dispatchEvent(new MouseEvent(type, { button: 2, bubbles: true, cancelable: true }))))
  assert.deepEqual(await rightEventsProceed(canvas), [true, true, true], '画布内保留右键事件')
  assert.deepEqual(await rightEventsProceed(outside), [true, true, true], '画布外保留右键事件')

  const labelBox = await label.boundingBox()
  const outsideBox = await outside.boundingBox()
  const start = { x: labelBox.x + labelBox.width / 2, y: labelBox.y + labelBox.height / 2 }
  const end = { x: start.x + 45, y: outsideBox.y + outsideBox.height / 2 }
  const beforeRight = await bounds()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(start.x + 32, start.y + 20, { steps: 5 })
  await page.mouse.up({ button: 'right' })
  await page.keyboard.press('Escape')
  await assertShift(beforeRight, 0, 0)

  const beforeMiddle = await bounds()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down({ button: 'middle' })
  assert.ok((await panButton.getAttribute('class'))?.includes('active'), '按住中键时显示拖动为当前操作')
  assert.ok(!(await selectButton.getAttribute('class'))?.includes('active'), '按住中键时取消选择工具高亮')
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up({ button: 'middle' })
  assert.ok(!(await panButton.getAttribute('class'))?.includes('active'), '松开中键后结束临时拖动状态')
  assert.ok((await selectButton.getAttribute('class'))?.includes('active'), '松开中键后恢复选择工具高亮')
  await assertShift(beforeMiddle, end.x - start.x, end.y - start.y)
  const history = page.locator('.review-history')
  const zoomSlider = page.locator('.canvas-zoom-slider')
  assert.equal(await history.count(), 1, '撤销恢复使用独立历史操作组')
  assert.equal(await history.getByRole('button', { name: '撤销', exact: true }).count(), 1)
  assert.equal(await history.getByRole('button', { name: '恢复', exact: true }).count(), 1)
  assert.ok(await history.evaluate((node, slider) => !!(node.compareDocumentPosition(slider) & Node.DOCUMENT_POSITION_FOLLOWING), await zoomSlider.elementHandle()), '历史操作组位于缩放滑动栏左侧')
  assert.ok((await canvas.getAttribute('class')).includes('cursor-default'), '在画布外松手也会结束临时平移')
  assert.ok(await canvas.evaluate(el => el === document.activeElement))
  const outsideKeyProceeds = await canvas.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: ' ', code: 'Space', bubbles: true, cancelable: true,
  })))
  assert.ok(outsideKeyProceeds, '鼠标移出画布后，画布仍有焦点也不会拦截空格')
  const editButton = page.getByRole('button', { name: '编辑轮廓', exact: true })
  await editButton.click()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down({ button: 'middle' })
  assert.ok((await panButton.getAttribute('class'))?.includes('active'), '非选择工具下按住中键仍显示拖动为当前操作')
  assert.ok(!(await editButton.getAttribute('class'))?.includes('active'), '临时中键平移时隐藏原工具高亮')
  await page.mouse.up({ button: 'middle' })
  assert.ok((await editButton.getAttribute('class'))?.includes('active'), '松开中键后恢复原工具高亮')
  await selectButton.click()
  const undoButton = history.getByRole('button', { name: '撤销', exact: true })
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const controlsFit = await page.locator('.review-zoom').evaluate(row => {
      const { left, right } = row.getBoundingClientRect()
      return [...row.querySelectorAll('button, input')].every(control => {
        const bounds = control.getBoundingClientRect()
        return bounds.left >= Math.max(0, left) && bounds.right <= Math.min(document.documentElement.clientWidth, right)
      })
    })
    assert.ok(controlsFit, `${width}px 下历史与缩放控件完整位于工具栏内`)
    await undoButton.click({ trial: true })
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  assert.ok(!(await undoButton.isDisabled()), '存在历史编辑时撤销可用')
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
  await page.getByTestId('sketch-shape-rect').click()
  assert.ok(await undoButton.isDisabled(), '绘制新空间期间撤销禁用')
  await page.keyboard.press('Escape')
  assert.ok(!(await undoButton.isDisabled()), '退出绘制后撤销恢复可用')

  const reviewZoomControl = page.getByTestId('canvas-zoom-control')
  const reviewZoomStatus = reviewZoomControl.getByRole('status')
  const zoomBeforeButton = (await reviewZoomStatus.textContent())?.trim()
  await reviewZoomControl.getByRole('button', { name: '放大画布' }).click()
  assert.notEqual((await reviewZoomStatus.textContent())?.trim(), zoomBeforeButton, '放大按钮更新当前缩放读数')
  await canvas.dispatchEvent('wheel', { deltaY: -4000 })
  assert.equal((await reviewZoomStatus.textContent())?.trim(), '500%', '滚轮可以到达缩放上限')
  await reviewZoomControl.getByRole('button', { name: '放大画布' }).click()
  assert.equal((await reviewZoomControl.getByRole('status').textContent())?.trim(), '500%', '按钮放大不越过缩放上限')
  await canvas.dispatchEvent('wheel', { deltaY: -120 })
  assert.equal((await reviewZoomControl.getByRole('status').textContent())?.trim(), '500%', '滚轮放大不越过缩放上限')
  await canvas.dispatchEvent('wheel', { deltaY: 4000 })
  assert.equal((await reviewZoomControl.getByRole('status').textContent())?.trim(), '10%', '滚轮缩小不越过缩放下限')
  await canvas.dispatchEvent('wheel', { deltaY: -120 })
  assert.equal((await reviewZoomControl.getByRole('status').textContent())?.trim(), '12%', '到达下限后滚轮可以反向放大')
  await reviewZoomControl.getByRole('button', { name: '适屏', exact: true }).click()

  const fit = page.getByRole('button', { name: '适屏', exact: true })
  await fit.click()
  const canvasBox = await canvas.boundingBox()
  await page.mouse.click(canvasBox.x + 20, canvasBox.y + canvasBox.height / 2)
  assert.ok(await canvas.evaluate(el => el === document.activeElement), '点击空白画布即可聚焦')
  const beforeSpace = await bounds()
  const focusedLabel = await label.boundingBox()
  await page.mouse.move(focusedLabel.x + focusedLabel.width / 2, focusedLabel.y + focusedLabel.height / 2)
  await page.keyboard.down('Space')
  await page.mouse.down()
  await page.mouse.move(focusedLabel.x + focusedLabel.width / 2 + 48,
    focusedLabel.y + focusedLabel.height / 2 + 26, { steps: 6 })
  await page.keyboard.up('Space')
  await page.mouse.up()
  await assertShift(beforeSpace, 48, 26)
  assert.equal(await page.getByTestId('label-inline').count(), 0, '从空间标签开始平移不会打开编辑')
  assert.deepEqual(await storedZones(), zones, '中键和空格平移均不写入空间几何')
  await fit.click()

  const moveFirstSpace = async (dx, dy) => {
    const room = await paths.first().boundingBox()
    const start = { x: room.x + room.width / 6, y: room.y + room.height / 5 }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + dx, start.y + dy, { steps: 5 })
    await page.mouse.up()
    return storedZones()
  }
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '恢复', exact: true })
  assert.ok(await redo.isDisabled(), '撤销前没有可恢复的操作')
  await editButton.click()
  const moved = await moveFirstSpace(-18, 12)
  assert.notDeepEqual(moved[0].polygon, zones[0].polygon, '松开空格后恢复左键移动空间')
  assert.deepEqual(moved.slice(1), zones.slice(1), '拖动只修改目标空间')
  const movedAgain = await moveFirstSpace(-12, -9)
  assert.notDeepEqual(movedAgain, moved)
  await undo.click()
  assert.deepEqual(await storedZones(), moved)
  await undo.click()
  assert.deepEqual(await storedZones(), zones)
  await redo.click()
  assert.deepEqual(await storedZones(), moved, '恢复最早撤销的编辑')
  await redo.click()
  assert.deepEqual(await storedZones(), movedAgain, '连续恢复按原顺序应用')
  assert.ok(await redo.isDisabled(), '恢复完成后按钮禁用')
  await undo.click()
  assert.ok(await redo.isEnabled())
  const newEdit = await moveFirstSpace(-8, 16)
  assert.notDeepEqual(newEdit, moved)
  assert.notDeepEqual(newEdit, movedAgain)
  assert.ok(await redo.isDisabled(), '撤销后的新编辑清空旧恢复记录')
  await undo.click()
  assert.deepEqual(await storedZones(), moved)
  await undo.click()
  assert.deepEqual(await storedZones(), zones)
  console.log('  canvas gestures and history: pan, right-click defaults, undo, redo and new edit')
}

// 3. 进入单空间设计（先完成全部空间复核确认）
console.log('Step 3: enter design')
await confirmAllReviews(page)
await page.getByRole('button', { name: '进入房间', exact: true }).click()
await page.getByTestId('product-scheme').waitFor()
await page.getByTestId('tab-auto-layout').click()
await page.getByTestId('functional-category-workstation').click()
await page.waitForURL(/mode=design/, { timeout: 10000 })
await page.getByTestId('apply-layout').waitFor({ timeout: 10000 })
await shot('03-design')

// 3.1 设计画布临时平移：空格＋左拖或按住中键时，工具栏高亮应切换到“拖动”，结束后恢复原工具
const designCanvas = page.getByTestId('office-design-canvas')
const panToolButton = page.getByRole('button', { name: '拖动', exact: true })
const selectToolButton = page.getByRole('button', { name: '选择', exact: true })
const designBox = await designCanvas.boundingBox()
const panOrigin = { x: designBox.x + designBox.width / 2, y: designBox.y + designBox.height / 2 }
await page.mouse.move(panOrigin.x, panOrigin.y)
await page.mouse.down({ button: 'middle' })
await page.mouse.move(panOrigin.x + 40, panOrigin.y + 24)
assert.ok((await panToolButton.getAttribute('class'))?.includes('active'), '按住中键平移时拖动工具高亮')
assert.ok(!((await selectToolButton.getAttribute('class'))?.includes('active')), '临时中键平移时选择工具不高亮')
await page.mouse.up({ button: 'middle' })
assert.ok((await selectToolButton.getAttribute('class'))?.includes('active'), '松开中键后恢复选择工具高亮')
await page.keyboard.down('Space')
await page.mouse.down()
await page.mouse.move(panOrigin.x + 64, panOrigin.y + 40)
assert.ok((await panToolButton.getAttribute('class'))?.includes('active'), '空格＋左拖时拖动工具高亮')
assert.ok(!((await selectToolButton.getAttribute('class'))?.includes('active')), '空格平移时选择工具不高亮')
await page.mouse.up()
await page.keyboard.up('Space')
assert.ok((await selectToolButton.getAttribute('class'))?.includes('active'), '结束空格平移后恢复选择工具高亮')

// 3.2 按住中键时浏览器后退回空间总览，临时平移状态应被清除
await page.mouse.move(panOrigin.x, panOrigin.y)
await page.mouse.down({ button: 'middle' })
await page.goBack()
await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
await page.mouse.up({ button: 'middle' })
await page.goForward()
await page.getByTestId('office-design-canvas').waitFor()
await page.waitForTimeout(300)
assert.ok(!((await panToolButton.getAttribute('class'))?.includes('active')), '离开设计画布后拖动工具不高亮')
assert.ok((await selectToolButton.getAttribute('class'))?.includes('active'), '返回设计画布后选择工具恢复高亮')

// 恢复 Step 4 所需的自动布局面板状态
await page.getByTestId('tab-auto-layout').click()
await page.getByTestId('functional-category-workstation').click()
await page.getByTestId('apply-layout').waitFor({ timeout: 10000 })

// 4. 选择单位模块、一键排版、确认排版并加入方案
console.log('Step 4: select module, layout and add to cart')
await page.getByLabel('自动布局家具模块').selectOption('desk-straight')
await page.waitForTimeout(200)
await page.getByTestId('apply-layout').click()
const furnitureGroup = page.getByTestId('canvas-furniture-strip').locator('[data-testid^="furniture-strip-item-"]').first()
await furnitureGroup.click({ button: 'right' })
const resize = page.getByRole('dialog', { name: '修改尺寸', exact: true })
await resize.getByRole('button', { name: '关闭', exact: true }).click()
await furnitureGroup.dblclick()
const bulkReplace = page.getByRole('dialog', { name: '批量替换商品', exact: true })
await bulkReplace.getByTestId('white-model-product-blocked').waitFor()
await bulkReplace.getByRole('button', { name: '关闭替换商品', exact: true }).click()
await page.getByTestId('auto-confirm-recommend').click()
await page.waitForTimeout(300)
await shot('04-design-layout-confirmed')
await page.getByRole('combobox', { name: '匹配单位模块' }).selectOption({ index: 1 })
const applyProduct = page.getByRole('button', { name: '应用到当前家具', exact: true })
await applyProduct.waitFor()
const syncProducts = page.getByRole('checkbox', { name: /同步 \d+ 个同规格模块/ })
if (await syncProducts.count()) await syncProducts.check()
const selectedProduct = page.waitForResponse(response => response.url().endsWith('/module-products'))
await page.getByRole('button', { name: /应用到(?:当前家具| \d+ 个模块)/ }).click()
assert.equal((await (await selectedProduct).json()).code, 200)
await shot('04-design-with-cart')

// 5. 整体方案
console.log('Step 5: proposal')
await page.getByRole('link', { name: '去全案清单确认', exact: true }).click()
if (mockApi) {
  await page.waitForURL(url => url.pathname === '/proposal')
  await page.getByRole('heading', { name: '整体方案与清单' }).waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0, '全案清单入口直接打开独立页面')
  // 用演示清单核对有稳定名称的房间和行内详情。
  const previewUrl = new URL('/proposal', baseUrl)
  previewUrl.searchParams.set('preview', '1')
  const floorId = new URL(page.url()).searchParams.get('floorId')
  if (floorId) previewUrl.searchParams.set('floorId', floorId)
  await page.goto(previewUrl.toString(), { waitUntil: 'networkidle' })
  await page.getByText('界面预览数据', { exact: false }).waitFor()
  const previewNav = page.getByTestId('proposal-group-nav')
  const previewDetail = page.getByTestId('proposal-space-detail')
  await previewDetail.getByText('总裁办公室', { exact: true }).first().waitFor()
  const previewOfficeGroup = previewNav.getByTestId('proposal-group').filter({ hasText: '办公空间' })
  if (await previewOfficeGroup.getByTestId('proposal-space-item').count() === 0) {
    await previewOfficeGroup.getByTestId('proposal-group-item').click()
  }
  await previewOfficeGroup.getByTestId('proposal-space-item').filter({ hasText: '开放办公区' }).click()
  await previewDetail.getByText('开放办公区', { exact: true }).first().waitFor()
  console.log('  proposal preview opens directly; grouped room detail switches in place')
}
await page.waitForURL(url => url.pathname === '/proposal', { timeout: 10000 })
await page.waitForSelector('h1:has-text("整体方案与清单")', { timeout: 10000 })
await shot('05-proposal')

// 6. 调整数量
console.log('Step 6: change qty')
const plus = page.locator('table tbody tr').first().locator('button').nth(1)
if (await plus.count()) {
  await plus.click()
  await page.waitForTimeout(200)
  await shot('06-proposal-qty')
}

await browser.close()
console.log('E2E smoke passed')
