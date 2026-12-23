import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
const outDir = process.env.OUT_DIR || '/tmp/rsdp-custom-modules'
let browser, debugPage
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  await mkdir(outDir, { recursive: true })
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1750, height: 1150 } })
  const page = await context.newPage(), errors = []
  debugPage = page
  page.on('pageerror', error => errors.push(error.message))
  let remoteCanvas = null
  const source = {
    analysisId: 'CUSTOM-TEST', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '自定义单位模块测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    rooms: [{ roomId: 'CUSTOM-ROOM', label: '模块测试空间', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[10000,2000],[17000,2000],[17000,8000],[10000,8000]] }],
  }
  const reviewMock = createReviewConfirmMock()
  async function api(route) {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/projects') return respond([{
      projectId: 'OFFICE-PROJECT-001', name: '自定义模块测试',
      leader: { userId: 'MOCK-USER', username: 'test', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
    }])
    if (path.endsWith('/floor-plan/CUSTOM-TEST')) return respond(source)
    if (path.endsWith('/canvas')) {
      if (route.request().method() === 'PUT') { remoteCanvas = route.request().postDataJSON(); return respond(remoteCanvas) }
      return respond(remoteCanvas)
    }
    return respond(path.endsWith('/OFFICE-PROJECT-001') ? { projectName: '自定义模块测试', area: 42 } : [])
  }
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', api)
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  const placed = async () => (await state()).objects.filter(item => item.kind === 'furniture')
  const dialog = () => page.getByRole('dialog', { name: /单位模块$/ })
  const save = () => dialog().getByRole('button', { name: '保存模块', exact: true }).click()
  const glyphTrigger = () => dialog().getByRole('button', { name: '自定义模块图例' })
  const glyphMenu = () => dialog().getByRole('group', { name: '家具图例分类' })
  const glyphGroup = (menu, category) => menu.locator(`details[data-glyph-category="${category}"]`)
  async function selectGlyph(category, id) {
    if (await glyphTrigger().getAttribute('aria-expanded') !== 'true') await glyphTrigger().click()
    const menu = glyphMenu()
    await menu.waitFor()
    const group = glyphGroup(menu, category)
    if (!await group.evaluate(node => node.open)) await group.locator('summary').click()
    await group.locator(`[data-glyph-id="${id}"]`).click()
    await menu.waitFor({ state: 'hidden' })
  }
  async function openManualLayout() {
    await page.getByTestId('tab-product-selection').click()
    const layoutStep = page.getByTestId('scheme-step-layout')
    if (await layoutStep.count() && await layoutStep.getAttribute('aria-pressed') !== 'true') await layoutStep.click()
    await page.getByTestId('unit-module-catalog').waitFor()
  }
  async function selectAutomaticModule(id) {
    await page.getByTestId('tab-auto-layout').click()
    const workstation = page.getByTestId('functional-category-workstation')
    if (await workstation.getAttribute('aria-pressed') !== 'true') await workstation.click()
    await page.getByRole('tab', { name: '调整参数', exact: true }).click()
    await page.getByLabel('自动布局家具模块').selectOption(id)
  }
  async function worldScreen(x, y) {
    return page.locator('polygon[data-id="CUSTOM-ROOM"]').evaluate((polygon, point) => {
      const transformed = new DOMPoint(point.x, point.y).matrixTransform(polygon.getScreenCTM())
      return { x: transformed.x, y: transformed.y }
    }, { x, y })
  }
  async function clickWorld(x, y, moveOnly = false) {
    const point = await worldScreen(x, y)
    await page.mouse.move(point.x, point.y)
    if (!moveOnly) await page.mouse.click(point.x, point.y)
  }
  await page.goto(baseUrl + '/canvas?analysisId=CUSTOM-TEST', { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 模块测试空间', exact: true }).waitFor()
  await confirmAllReviews(page)
  await page.getByTestId('enter-room').click()
  await page.getByTestId('product-scheme').waitFor()
  await openManualLayout()
  const productCatalog = page.getByTestId('unit-module-catalog')
  assert.equal(await productCatalog.locator('[data-auto-module-id]').count(), 0)
  assert.equal(await productCatalog.getByRole('button', { name: /逐件/ }).count(), 0)
  async function expectCatalogCategory(category) {
    await page.waitForFunction(expected => document.querySelector(`[data-catalog-category="${expected}"]`)?.open === true, category)
    const expanded = await productCatalog.locator('[data-catalog-category]').evaluateAll(nodes => nodes.filter(node => node.open).map(node => node.dataset.catalogCategory))
    assert.deepEqual(expanded, [category])
  }
  async function expectZoneCategory(name, zoneType, category) {
    await page.evaluate(({ name, zoneType }) => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      const zone = store.objects.find(item => item.id === 'CUSTOM-ROOM')
      zone.name = name
      zone.zoneType = zoneType
    }, { name, zoneType })
    await expectCatalogCategory(category)
  }
  for (const [name, zoneType, category] of [
    ['主管室', 'EXECUTIVE_OFFICE', '主管桌'],
    ['总经办一', 'EXECUTIVE_OFFICE', '高管桌'],
    ['员工办公区', 'OPEN_OFFICE', '职员桌'],
    ['前台', 'RECEPTION', '前台'],
    ['茶水区', 'COLLABORATION', '接待休闲'],
    ['中会议室', 'MEETING_ROOM', '会议与洽谈'],
  ]) await expectZoneCategory(name, zoneType, category)
  await expectZoneCategory('模块测试空间', 'OPEN_OFFICE', '职员桌')
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furniturePlacement), null, '默认展开不得自动开始摆放')
  await page.getByRole('button', { name: /新增单位模块/ }).click()
  await save()
  await dialog().getByRole('alert').filter({ hasText: '模块名称' }).waitFor()
  assert.equal((await state()).customModules.length, 0)
  assert.equal(await glyphTrigger().getAttribute('aria-expanded'), 'false')
  assert.equal((await glyphTrigger().textContent()).trim(), '职员桌 · 职员直线桌', '图例入口显示当前分类与名称')
  await glyphTrigger().click()
  const menu = glyphMenu()
  await menu.waitFor()
  assert.equal(await glyphTrigger().getAttribute('aria-expanded'), 'true', '打开图例下拉后标记展开')
  const glyphCategories = await menu.locator('details > summary').evaluateAll(nodes => nodes.map(node => node.childNodes[0].textContent.trim()))
  assert.deepEqual(glyphCategories, ['职员桌', '主管桌', '高管桌', '前台', '座椅', '会议与洽谈', '收纳', '接待休闲', '设备辅助'], '图例按家具类别分组展示')
  const openGroups = await menu.locator('details').evaluateAll(nodes => nodes.filter(node => node.open).map(node => node.querySelector('summary').childNodes[0].textContent.trim()))
  assert.deepEqual(openGroups, ['职员桌'], '默认只展开第一个分类')
  const chairGroup = glyphGroup(menu, '座椅')
  await chairGroup.locator('summary').click()
  assert.equal(await chairGroup.evaluate(node => node.open), true, '分类标题可展开')
  await page.screenshot({ path: outDir + '/00-glyph-dropdown.png' })
  await chairGroup.locator('summary').click()
  assert.equal(await chairGroup.evaluate(node => node.open), false, '分类标题可折叠')
  await page.mouse.click(8, 8)
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await glyphTrigger().getAttribute('aria-expanded'), 'false', '点击下拉外部区域关闭')
  await glyphTrigger().click()
  await menu.waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await dialog().count(), 1, 'Esc 先关闭图例下拉而不关闭弹窗')
  assert.equal(await glyphTrigger().getAttribute('aria-expanded'), 'false')
  await selectGlyph('主管桌', 'desk-manager-desk-only')
  assert.equal((await glyphTrigger().textContent()).trim(), '主管桌 · 主管直线桌（单桌）', '选择图例后更新入口显示')
  await page.waitForFunction(() => document.querySelector('[aria-label="自定义模块宽度（毫米）"]')?.value === '1400')
  assert.equal(await dialog().getByLabel('自定义模块进深（毫米）').inputValue(), '600', '选择图例同步默认毫米尺寸')
  await dialog().getByLabel('自定义模块名称').fill('我的长 L 桌')
  await selectGlyph('职员桌', 'desk-l-desk-only')
  await dialog().getByLabel('自定义模块宽度（毫米）').fill('0')
  await save()
  await dialog().getByRole('alert').filter({ hasText: '10 毫米' }).waitFor()
  await dialog().getByLabel('自定义模块宽度（毫米）').fill('1800')
  await dialog().getByLabel('自定义模块进深（毫米）').fill('1400')
  await dialog().getByLabel('自定义模块高度（毫米）').fill('750')
  await page.screenshot({ path: outDir + '/01-custom-module-dialog.png' })
  await save()
  await dialog().waitFor({ state: 'hidden' })
  const module = (await state()).customModules[0]
  assert.match(module.id, /^UMOD-/)
  assert.equal(module.glyphTemplateId, 'desk-l-desk-only')
  await openManualLayout()
  assert.equal(await page.getByRole('button', { name: '我的长 L 桌', exact: true }).getAttribute('aria-pressed'), 'true')
  // 自定义目录保留选中，自动布局可独立选择同一模块及其尺寸。
  await selectAutomaticModule(module.id)
  assert.equal(await page.getByLabel('模块宽度（毫米）').inputValue(), '1800')
  assert.equal((await placed()).length, 0, '保存目录不能自动改动画布')
  await openManualLayout()
  await page.getByRole('button', { name: /新增单位模块/ }).click()
  await dialog().getByLabel('自定义模块名称').fill('我的长 L 桌')
  await save()
  await dialog().getByRole('alert').filter({ hasText: '同名' }).waitFor()
  assert.equal((await state()).customModules.length, 1)
  await dialog().getByRole('button', { name: '取消', exact: true }).click()
  await page.reload({ waitUntil: 'networkidle' })
  await openManualLayout()
  await page.getByRole('button', { name: '我的长 L 桌', exact: true }).click()
  await page.getByTestId('canvas-stop-placement').waitFor()
  assert.equal((await state()).customModules[0].id, module.id)
  const room = (await state()).objects.find(item => item.id === 'CUSTOM-ROOM')
  const geometry = structuredClone(room)
  await clickWorld(room.x + 1500, room.y + 1500, true)
  const placementPreview = page.getByTestId('furniture-placement-preview')
  assert.equal(await placementPreview.getAttribute('data-valid'), 'true')
  const placementTransform = await placementPreview.evaluate(el => el.style.transform)
  const placementBox = await placementPreview.boundingBox()
  const start = { x: placementBox.x + placementBox.width / 2, y: placementBox.y + placementBox.height / 2 }
  await page.getByTestId('office-design-canvas').focus()
  await page.mouse.move(start.x, start.y)
  await page.keyboard.down('Space')
  await page.mouse.down()
  await page.mouse.move(start.x + 35, start.y + 20, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  assert.equal((await placed()).length, 0, '放置模式下平移不会添加家具')
  assert.equal(await placementPreview.evaluate(el => el.style.transform), placementTransform, '平移不旋转待放置家具')
  await page.getByRole('button', { name: '适屏', exact: true }).click()
  await clickWorld(room.x + 1500, room.y + 1500)
  assert.equal((await placed()).length, 1)
  const first = (await placed())[0]
  assert.equal(first.furnitureTemplateId, module.id)
  assert.equal(first.moduleSnapshot.name, '我的长 L 桌')
  assert.equal(first.moduleSnapshot.heightMm, 750)
  assert.equal(first.w, 1800)
  assert.equal(first.h, 1400)
  assert.ok(first.spaceTemplateId && first.templateSpaceId === room.id)
  await clickWorld(room.x + 1500, room.y + 1500)
  assert.equal((await placed()).length, 1, '重叠不得新增或替换旧家具')
  await page.getByRole('status').filter({ hasText: '重叠' }).waitFor()
  // 占地出轮廓仍是硬拦截；座椅净空不足已降级为提示（确认排版时才拦截），此处用真正越界的点位
  await clickWorld(room.x + 100, room.y + 100)
  assert.equal((await placed()).length, 1, '占地超出空间边界不得放置')
  await page.getByRole('status').filter({ hasText: '超出空间边界' }).waitFor()
  await page.keyboard.press('Space')
  await clickWorld(room.x + 4500, room.y + 1500)
  const two = await placed()
  assert.equal(two.length, 2)
  assert.deepEqual(two[0], first)
  assert.equal(two[1].rotation, 90)
  assert.equal(two[1].w, 1800)
  assert.equal(two[1].h, 1400)
  await page.keyboard.press('Escape')
  assert.equal(await page.getByTestId('furniture-placement-preview').count(), 0)
  await page.getByTestId('canvas-stop-placement').waitFor({ state: 'detached' })
  await page.screenshot({ path: outDir + '/02-manual-custom-placement.png', animations: 'disabled' })
  await page.getByRole('button', { name: '确认当前排版', exact: true }).click()
  assert.ok((await placed()).every(item => item.layoutConfirmed))
  // Add a built-in chair without replacing either custom desk, then undo.
  await openManualLayout()
  const catalog = page.getByTestId('unit-module-catalog')
  const deskOnlyIds = await catalog.locator('[data-module-id$="-desk-only"]').evaluateAll(cards => cards.map(card => card.dataset.moduleId))
  assert.equal(deskOnlyIds.length, 11, '职员工位桌、对桌与主管/高管桌各保留独立单桌图例')
  for (const id of deskOnlyIds) {
    assert.equal(await catalog.locator(`[data-module-id="${id}"] .layout-seat`).count(), 0)
    assert.equal(await catalog.locator(`[data-module-id="${id.replace(/-desk-only$/, '')}"]`).count(), 0)
  }
  const executives = catalog.locator('details').filter({ hasText: /^高管桌/ })
  if (!await executives.evaluate(node => node.open)) await executives.locator('summary').click()
  const placeDeskOnly = catalog.locator('[data-module-id="desk-executive-desk-only"]')
  const deskBoard = page.getByTestId('office-design-canvas')
  const dropPoint = await worldScreen(room.x + 5500, room.y + 4500)
  const boardBounds = await deskBoard.boundingBox()
  await placeDeskOnly.dragTo(deskBoard, { targetPosition: { x: dropPoint.x - boardBounds.x, y: dropPoint.y - boardBounds.y } })
  const draggedDesk = (await placed()).find(item => item.furnitureTemplateId === 'desk-executive-desk-only')
  assert.ok(draggedDesk, '图例可直接拖拽到画布放置')
  assert.ok(Math.abs(draggedDesk.x + draggedDesk.w / 2 - (room.x + 5500)) <= 10 && Math.abs(draggedDesk.y + draggedDesk.h / 2 - (room.y + 4500)) <= 10, JSON.stringify({ actual: [draggedDesk.x + draggedDesk.w / 2, draggedDesk.y + draggedDesk.h / 2], expected: [room.x + 5500, room.y + 4500] }))
  await page.getByTestId('canvas-stop-placement').click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await placed()).length, 2)

  await placeDeskOnly.click()
  await clickWorld(room.x + 2000, room.y + 4400, true)
  await page.keyboard.press('Space')
  const deskGhost = page.getByTestId('furniture-placement-preview')
  assert.equal(await deskGhost.evaluate(el => el.style.transform), 'rotate(90deg)')
  assert.equal(await deskGhost.locator('.layout-seat').count(), 0)
  await clickWorld(room.x + 2000, room.y + 4400)
  const addedDesk = (await placed()).find(item => item.furnitureTemplateId === 'desk-executive-desk-only')
  assert.equal(addedDesk.rotation, 90)
  assert.equal(await page.locator('[data-id="' + addedDesk.id + '"] .layout-seat').count(), 0)
  await page.getByTestId('canvas-stop-placement').click()
  await deskGhost.waitFor({ state: 'detached' })
  assert.equal((await placed()).length, 3, '结束放置保留已添加家具')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await placeDeskOnly.click()
  await deskBoard.click({ button: 'right' })
  assert.equal(await page.getByTestId('canvas-stop-placement').count(), 0, '右键结束连续放置')
  assert.equal((await placed()).length, 2)
  const chairs = catalog.locator('details').filter({ hasText: /^座椅/ })
  await chairs.locator('summary').click()
  const chairDrawings = await catalog.locator('[data-chair-glyph]').evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute('data-chair-glyph'), glyph: node.innerHTML })))
  assert.equal(chairDrawings.length, 6)
  assert.equal(new Set(chairDrawings.map(item => item.glyph)).size, 6, '六种座椅有不同的实际线稿')
  await chairs.screenshot({ path: outDir + '/04-chair-presets.png', animations: 'disabled' })
  await catalog.locator('[data-module-id="chair-executive"]').click()
  await clickWorld(room.x + 4700, room.y + 4200)
  const executiveChair = (await placed()).find(item => item.furnitureTemplateId === 'chair-executive')
  assert.equal(executiveChair.heightMm, 1200)
  assert.equal(await deskBoard.locator('[data-id="' + executiveChair.id + '"] [data-chair-glyph="chair-executive"]').count(), 1)
  await page.getByTestId('canvas-stop-placement').click()
  await deskBoard.locator(`[data-id="${executiveChair.id}"]`).click()
  await expectCatalogCategory('座椅')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  if (!(await chairs.evaluate(node => node.open))) await chairs.locator('summary').click()
  await page.getByRole('button', { name: '办公转椅', exact: true }).click()
  await clickWorld(room.x + 4500, room.y + 4000)
  assert.equal((await placed()).length, 3)
  assert.ok((await placed()).every(item => !item.layoutConfirmed))
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await placed()).length, 2)
  assert.ok((await placed()).every(item => item.layoutConfirmed))
  const beforeEdit = await placed()
  await openManualLayout()
  await page.getByRole('button', { name: '编辑模块 我的长 L 桌', exact: true }).click()
  await dialog().getByLabel('自定义模块名称').fill('我的圆桌')
  assert.equal((await glyphTrigger().textContent()).trim(), '职员桌 · 职员L桌', '编辑弹窗回显当前图例')
  await glyphTrigger().click()
  const editMenu = glyphMenu()
  await editMenu.waitFor()
  assert.equal(await editMenu.locator('[data-glyph-id="desk-l-desk-only"]').getAttribute('aria-pressed'), 'true', '编辑弹窗标记当前图例')
  await page.keyboard.press('Escape')
  await editMenu.waitFor({ state: 'hidden' })
  await selectGlyph('会议与洽谈', 'table-meeting-round')
  await save()
  assert.deepEqual(await placed(), beforeEdit, '编辑目录不改写已摆实例的几何和图例快照')
  assert.equal((await state()).customModules[0].glyphTemplateId, 'table-meeting-round')
  assert.equal(await page.getByTestId('office-design-canvas').locator('[data-furniture-template="desk-l-desk-only"]').count(), 2)
  await selectAutomaticModule(module.id)
  await page.getByTestId('apply-layout').click()
  const afterAuto = await placed()
  const auto = afterAuto.filter(item => item.layoutGroupId === `auto:${room.id}`)
  assert.ok(auto.length > 0 && auto.filter(item => item.layoutRole !== 'seat').every(item => item.furnitureTemplateId === module.id && item.moduleSnapshot.glyphTemplateId === 'table-meeting-round' && item.productId === ''))
  assert.ok(beforeEdit.every(item => afterAuto.some(placedItem => placedItem.id === item.id)), '自动排版保留手动放置的家具')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual(await placed(), beforeEdit)
  await openManualLayout()
  await page.getByRole('button', { name: '删除目录模块 我的圆桌', exact: true }).click()
  assert.equal((await state()).customModules.length, 0)
  assert.deepEqual(await placed(), beforeEdit)
  // Wait for the existing 800ms debounced canvas save before leaving the page.
  const expectedRevision = (await state()).canvasRevision
  for (let attempt = 0; !remoteCanvas || remoteCanvas.revision < expectedRevision; attempt++) {
    if (attempt > 40) throw new Error('模拟画布保存未完成')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.deepEqual(remoteCanvas.objects.filter(item => item.kind === 'furniture'), beforeEdit)
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('office-design-canvas').waitFor()
  assert.deepEqual(await placed(), beforeEdit)
  assert.equal(await page.getByTestId('office-design-canvas').locator('[data-furniture-template="desk-l-desk-only"]').count(), 2)
  assert.deepEqual((await state()).objects.find(item => item.id === room.id), geometry)
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).furniturePlacement)
  const freshContext = await browser.newContext({ viewport: { width: 1750, height: 1150 } })
  await freshContext.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await freshContext.route('**/api/v1/**', api)
  const fresh = await freshContext.newPage()
  fresh.on('pageerror', error => errors.push(error.message))
  await fresh.goto(baseUrl + '/canvas?mode=design&zoneId=CUSTOM-ROOM', { waitUntil: 'networkidle' })
  await fresh.getByTestId('office-design-canvas').waitFor()
  assert.equal(await fresh.getByTestId('office-design-canvas').locator('[data-furniture-template="desk-l-desk-only"]').count(), 2)
  await freshContext.close()
  assert.deepEqual(errors, [])
  console.log('自定义/直接摆放 UI 通过：名称尺寸校验、图例分类下拉分组/展开折叠/外部点击与 Esc 关闭/选择后同步尺寸、本机目录/刷新、毫米快照、点击与拖拽放置、连续放置、旋转、越界/重叠拒绝、保留旧家具/确认失效/撤销、目录编辑移除不改实例、自动排版及无本机目录时从保存快照恢复线稿。全部 API 模拟。')
} catch (failure) {
  await debugPage?.screenshot({ path: outDir + '/failure.png' }).catch(() => {})
  if (debugPage) console.error(await debugPage.evaluate(() => ({ text: document.body.innerText.slice(-1600), draft: JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))?.customModules })).catch(() => null))
  throw failure
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
