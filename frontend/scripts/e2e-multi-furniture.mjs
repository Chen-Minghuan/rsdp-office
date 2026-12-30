import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先运行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1750, height: 1150 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '家具多选测试',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['EDIT'] }, collaborators: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/canvas/cart-transaction')) {
      const { canvas, cart } = route.request().postDataJSON()
      return route.fulfill({ json: { code: 200, data: {
        canvas: { ...canvas, projectId: project.projectId, canvasVersion: String(canvas.revision), schemeToken: 'T' + canvas.revision },
        cart,
      } } })
    }
    return route.fulfill({ json: { code: 200, data: path === '/api/v1/office/projects' ? [project] : null } })
  })
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  const items = async () => (await state()).objects.filter(item => item.kind === 'furniture')
  const waitForFurnitureCount = count => page.waitForFunction(expected => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.canvasCartBusy && store.objects.filter(item => item.kind === 'furniture').length === expected
  }, count)
  const canvas = page.getByTestId('office-design-canvas')
  const item = id => canvas.locator(`[data-id="${id}"]`)
  const dragBy = async (locator, dx, dy, button = 'left') => {
    const box = await locator.boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.move(x + dx, y + dy, { steps: 5 })
    await page.mouse.up({ button })
  }
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')) || {}
    const zone = (id, x) => ({ id, kind: 'zone', x, y: 0, w: 6000, h: 4000, name: id, zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', polygon: [[x,0],[x+6000,0],[x+6000,4000],[x,4000]] })
    const furniture = (id, zoneId, x, y) => ({ id, kind: 'furniture', zoneId, furnitureTemplateId: 'desk-straight', productId: '', label: id, x, y, w: 800, h: 500, rotation: 0, layoutConfirmed: true })
    draft.objects = [zone('ROOM', 0), zone('OTHER', 10000), furniture('A', 'ROOM', 500, 1000), furniture('B', 'ROOM', 2000, 1000), furniture('C', 'ROOM', 4000, 1000), furniture('D', 'OTHER', 11000, 1000), furniture('E', 'ROOM', 5200, 1000)]
    draft.floorPlan = null
    draft.spaceTemplate = null
    draft.canvasMode = 'overview'
    draft.designZoneId = null
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(draft))
  })
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=ROOM', { waitUntil: 'networkidle' })
  const panTool = page.getByRole('button', { name: '拖动', exact: true })
  const panHint = page.locator('#layout-pan-shortcut')
  assert.equal(await panTool.innerText(), '拖动')
  assert.equal(await panTool.getAttribute('title'), null, '使用应用内提示')
  assert.equal(await panHint.isVisible(), false)
  await panTool.hover()
  assert.equal(await panHint.isVisible(), true, '鼠标移到拖动按钮时立即显示提示')
  assert.equal(await panHint.innerText(), '先点击画布，再按住空格用左键拖动，也可用中键拖动')
  await page.getByRole('button', { name: '选择', exact: true }).hover()
  assert.equal(await panHint.isVisible(), false, '鼠标移出时收起提示')

  await item('A').click()
  await item('B').click({ modifiers: ['Shift'] })
  await page.getByText('已选 2 件模块').waitFor()
  const initial = await items()
  const startRevision = (await state()).canvasRevision
  const redo = page.getByRole('button', { name: '恢复', exact: true })
  assert.ok(await redo.isDisabled())

  const assertViewShift = async (before, dx, dy) => {
    const after = await item('A').boundingBox()
    assert.ok(Math.abs(after.x - before.x - dx) < 1 && Math.abs(after.y - before.y - dy) < 1)
    assert.deepEqual(await items(), initial, '平移不改变家具的位置或角度')
    assert.equal((await state()).canvasRevision, startRevision)
    assert.ok(await page.getByText('已选 2 件模块').isVisible(), '平移保留原来的选择')
  }
  const beforeSpacePan = await item('A').boundingBox()
  await page.keyboard.down('Space')
  await dragBy(item('A'), 38, 25)
  await page.keyboard.up('Space')
  await assertViewShift(beforeSpacePan, 38, 25)
  const beforeMiddle = await item('A').boundingBox()
  await dragBy(item('A'), -18, -11, 'middle')
  await assertViewShift(beforeMiddle, -18, -11)

  const fit = page.getByRole('button', { name: '适屏', exact: true })
  await fit.hover()
  const outsideSpaceProceeds = await canvas.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: ' ', code: 'Space', bubbles: true, cancelable: true,
  })))
  assert.ok(outsideSpaceProceeds, '指针在画布外时不拦截空格')
  await fit.click()
  await dragBy(item('A'), 20, 0)
  const moved = await items()
  const deltaA = moved.find(f => f.id === 'A').x - initial.find(f => f.id === 'A').x
  const deltaB = moved.find(f => f.id === 'B').x - initial.find(f => f.id === 'B').x
  assert.ok(deltaA > 0 && deltaA === deltaB, '两件家具保持相同位移')
  assert.equal(moved.find(f => f.id === 'C').x, initial.find(f => f.id === 'C').x)
  assert.equal(moved.find(f => f.id === 'D').x, initial.find(f => f.id === 'D').x)
  assert.equal(moved.filter(f => f.zoneId === 'ROOM').every(f => f.layoutConfirmed === false), true)
  assert.equal(moved.find(f => f.id === 'D').layoutConfirmed, true)
  await dragBy(item('A'), 400, 0)
  assert.deepEqual(await items(), moved, '碰撞时整组不写入')
  await dragBy(item('A'), -900, 0)
  assert.deepEqual(await items(), moved, '越界时整组不写入')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual(await items(), initial, '整组移动只产生一次撤销记录')
  await redo.click()
  assert.deepEqual(await items(), moved, '恢复整组移动及其排版状态')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual(await items(), initial, '恢复后可以再次撤销')
  await page.reload({ waitUntil: 'networkidle' })
  assert.deepEqual(await items(), initial, '刷新保持撤销结果')
  const aBox = await item('A').boundingBox(), bBox = await item('B').boundingBox()
  await page.mouse.move(aBox.x - 12, aBox.y - 12)
  await page.mouse.down()
  await page.mouse.move(bBox.x + bBox.width + 12, bBox.y + bBox.height + 12, { steps: 5 })
  await page.mouse.up()
  await page.getByText('已选 2 件模块').waitFor()
  await page.keyboard.press('Escape')
  await item('A').click()
  await item('B').click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })
  await page.keyboard.press('Delete')
  assert.deepEqual((await items()).filter(f => f.zoneId === 'ROOM').map(f => f.id).sort(), ['C', 'E'])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual(await items(), initial, '批量删除也只产生一次撤销记录')
  await item('A').click()
  await item('B').click({ modifiers: ['Shift'] })
  await dragBy(item('A'), 15, 0)
  const persistedMove = await items()
  assert.notEqual(persistedMove.find(f => f.id === 'A').x, initial.find(f => f.id === 'A').x)
  await page.reload({ waitUntil: 'networkidle' })
  assert.deepEqual(await items(), persistedMove, '整组移动刷新后保持')
  // Rotate and mirror operate on the selection: applied, undoable, rejected when invalid, reload-persistent.
  await item('C').click()
  await page.getByTestId('rotate-selection').click()
  assert.equal((await items()).find(f => f.id === 'C').rotation, 90)
  assert.equal((await items()).find(f => f.id === 'C').layoutConfirmed, false)
  await page.getByTestId('mirror-selection').click()
  assert.equal((await items()).find(f => f.id === 'C').mirrorX, true)
  assert.equal((await items()).find(f => f.id === 'C').rotation, 270, '旋转 90° 后水平镜像应反向旋转，以保持画布左右翻转语义')
  assert.match(await item('C').evaluate(element => element.style.transform), /rotate\(270deg\).*scaleX\(-1\)/, '画布使用反向旋转加局部镜像实现世界水平镜像')
  await page.getByTestId('office-design-canvas').focus()
  await page.keyboard.press('Space')
  assert.equal((await items()).find(f => f.id === 'C').rotation, 0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await items()).find(f => f.id === 'C').rotation, 270)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await items()).find(f => f.id === 'C').rotation, 90, '撤销镜像同时恢复原旋转角')
  assert.equal((await items()).find(f => f.id === 'C').mirrorX, undefined)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await items()).find(f => f.id === 'C').rotation, 0)
  await item('E').click()
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  assert.equal((await items()).find(f => f.id === 'E').rotation, 270, '座椅侧净空不足已降级为提示，不再拦截旋转（2026-10-26 定稿）')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal((await items()).find(f => f.id === 'E').rotation, 270)
  // Arbitrary-angle rotation: typing only previews; Enter, switching selection or clicking canvas applies; zero angle is rejected.
  await item('C').click()
  const rotateInput = page.getByLabel('家具旋转角度（度，顺时针为正）')
  await rotateInput.fill('45')
  assert.equal((await items()).find(f => f.id === 'C').rotation, 0, '输入角度只触发预览，不落库')
  await rotateInput.press('Enter')
  assert.equal((await items()).find(f => f.id === 'C').rotation, 45, 'Enter 应用输入角度')
  assert.equal((await items()).find(f => f.id === 'C').layoutConfirmed, false)
  assert.equal(await page.getByTestId('rotate-angle-form').count(), 0, 'Enter 应用后取消选中，操作条收起')
  await item('C').click()
  await rotateInput.fill('30')
  await item('E').click()
  assert.equal((await items()).find(f => f.id === 'C').rotation, 75, '切换选中时自动应用待提交的旋转')
  await item('C').click()
  await rotateInput.fill('-75')
  await page.getByTestId('office-design-canvas').click({ position: { x: 30, y: 30 } })
  assert.equal((await items()).find(f => f.id === 'C').rotation, 0, '点击画布自动应用，累计回到 0°')
  await item('C').click()
  await rotateInput.fill('0')
  await rotateInput.press('Enter')
  assert.equal((await items()).find(f => f.id === 'C').rotation, 0, '零角度不生效')
  assert.equal(await page.getByTestId('rotate-commit-problem').innerText(), '请输入非零旋转角度', '零角度提示原因且保留选中')
  // Out-of-bounds rotation is rejected: rotation unchanged, selection kept, reason shown inline.
  await item('E').click()
  await rotateInput.fill('45')
  await rotateInput.press('Enter')
  assert.equal((await items()).find(f => f.id === 'E').rotation, 270, '越界旋转被拒绝，角度保持不变')
  assert.equal(await page.getByTestId('rotate-angle-form').count(), 1, '校验失败保留选中与操作条')
  assert.equal(await rotateInput.inputValue(), '', '拒绝旋转后清除未应用的角度')
  assert.equal(await page.getByTestId('canvas-operation-status').getByRole('alert').innerText(), '此位置超出空间边界', '工具栏下方显示旋转失败原因')
  await rotateInput.press('Escape')
  assert.equal(await page.getByTestId('rotate-commit-problem').count(), 0, 'Esc 清除错误提示')
  await item('E').click()
  await rotateInput.fill('45')
  await canvas.click({ position: { x: 30, y: 30 } })
  assert.equal((await items()).find(f => f.id === 'E').rotation, 270, '点击空白处提交越界旋转也不保存')
  assert.equal(await page.getByTestId('rotate-angle-form').count(), 0, '点击空白处取消选中')
  assert.equal(await page.getByTestId('rotate-commit-problem').innerText(), '此位置超出空间边界', '取消选中后仍可看到旋转失败原因')
  await item('E').click()
  assert.equal(await rotateInput.inputValue(), '', '重新选中时不显示失败的旋转角度')
  await rotateInput.press('Escape')
  // Manual arranging snaps to walls and other modules within 50mm; the toolbar toggle disables it.
  const zoom = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom)
  const beforeSnap = await items()
  const bRight = beforeSnap.find(f => f.id === 'B').x + beforeSnap.find(f => f.id === 'B').w
  await dragBy(item('C'), (bRight + 30 - 4000) * zoom, 0)
  assert.ok(Math.abs((await items()).find(f => f.id === 'C').x - bRight) < 0.01, '靠近其他模块 30mm 吸附为贴合')
  await dragBy(item('C'), 0, (30 - 1000) * zoom)
  assert.ok(Math.abs((await items()).find(f => f.id === 'C').y) < 0.01, '靠近墙面 30mm 吸附为贴墙')
  await page.getByRole('button', { name: '家具吸附', exact: true }).click()
  await dragBy(item('C'), 30 * zoom, 40 * zoom)
  const freeC = (await items()).find(f => f.id === 'C')
  assert.ok(Math.abs(freeC.x - (bRight + 30)) < 1 && Math.abs(freeC.y - 40) < 1, '关闭吸附后按原始位移移动')
  await page.getByRole('button', { name: '家具吸附', exact: true }).click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual(await items(), beforeSnap, '吸附移动每次各产生一次撤销记录')
  const oblique = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = store.objects.find(item => item.id === 'C')
    const neighbor = store.objects.find(item => item.id === 'B')
    Object.assign(desk, { x: 3300, y: 1800, w: 1000, h: 100, rotation: 0 })
    const offset = 500 / Math.sqrt(2)
    Object.assign(neighbor, { x: desk.x - offset, y: desk.y + offset, w: 1000, h: 100, rotation: 45 })
    store.objects = store.objects.filter(item => item.kind === 'zone' || item === desk || item === neighbor)
    const message = store.rotateFurnitureGroup([desk.id], desk.zoneId, 45)
    return { message, rotation: desk.rotation, confirmation: store.layoutConfirmProblem(desk.zoneId) }
  })
  assert.equal(oblique.rotation, 45, oblique.message || '相距 400 mm 的斜向家具可以旋转')
  assert.equal(oblique.confirmation, null, '旋转后可以确认排版')
  // Size-dialog actions target only the current item and do not change the existing panel height.
  {
    await page.evaluate(() => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      const furniture = (id, productSelection) => ({
        id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', productId: productSelection ? 'DIALOG-PRODUCT' : '',
        label: '弹窗操作', x: id === 'DIALOG-A' ? 4200 : 5200, y: 3300, w: 400, h: 400, rotation: 0, layoutConfirmed: true, productSelection,
      })
      store.addObject(furniture('DIALOG-A', { product: { id: 'DIALOG-PRODUCT', name: '弹窗测试商品', price: 0 }, sourceCanvasRevision: 1 }))
      store.addObject(furniture('DIALOG-B'))
    })
    await item('DIALOG-A').waitFor()
    const sizeDialog = page.getByTestId('furniture-size-dialog')
    const sizePanel = sizeDialog.getByRole('dialog', { name: '修改尺寸' })
    const closeSizeDialog = async () => {
      await sizePanel.getByRole('button', { name: '关闭', exact: true }).click()
      await sizeDialog.waitFor({ state: 'detached' })
    }
    await page.getByTestId('furniture-strip-item-DIALOG-A').click({ button: 'right' })
    await sizeDialog.waitFor()
    assert.equal(await sizeDialog.getByTestId('size-dialog-actions').count(), 0, '批量改尺寸不显示单件操作列')
    const batchPanelBox = await sizePanel.boundingBox()
    assert.ok(batchPanelBox)
    const beforeBatchResize = (await items()).filter(item => ['DIALOG-A', 'DIALOG-B'].includes(item.id)).map(item => ({ id: item.id, w: item.w, h: item.h }))
    const batchWidth = sizeDialog.getByLabel('宽度 mm')
    await batchWidth.fill('450')
    await batchWidth.press('Enter')
    await sizeDialog.waitFor({ state: 'detached' })
    await page.locator('p[role="status"]').filter({ hasText: /已更新 2 个家具尺寸|已调整尺寸；请复核/ }).waitFor()
    for (const id of ['DIALOG-A', 'DIALOG-B']) {
      const resized = (await items()).find(item => item.id === id)
      assert.equal(resized.w, 450, '批量尺寸弹窗支持 Enter 应用宽度')
      assert.equal(resized.h, 400, '批量 Enter 保留未修改的深度')
    }
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    assert.deepEqual((await items()).filter(item => ['DIALOG-A', 'DIALOG-B'].includes(item.id)).map(item => ({ id: item.id, w: item.w, h: item.h })), beforeBatchResize, '批量 Enter 应用沿用一次撤销')
    await page.getByTestId('furniture-strip-item-DIALOG-A').click({ button: 'right' })
    await sizeDialog.waitFor()
    const batchDepth = sizeDialog.getByLabel('深度 mm')
    const closeBatchDialog = sizePanel.getByRole('button', { name: '关闭', exact: true })
    for (const [shortcut, savedWidth, draftWidth, draftDepth] of [
      ['Control+y', 450, '725', '645'],
      ['Control+z', 400, '720', '640'],
    ]) {
      await batchWidth.fill(draftWidth)
      await batchDepth.fill(draftDepth)
      await closeBatchDialog.focus()
      await page.keyboard.press(shortcut)
      await sizeDialog.getByText(`当前占地 ${savedWidth}×400mm`, { exact: true }).waitFor()
      const savedItems = await items()
      for (const id of ['DIALOG-A', 'DIALOG-B']) {
        const resized = savedItems.find(item => item.id === id)
        assert.equal(resized.w, savedWidth, `${shortcut} 更新 ${id} 的画布宽度`)
        assert.equal(resized.h, 400, `${shortcut} 保持 ${id} 的画布深度`)
      }
      assert.equal(await batchWidth.inputValue(), draftWidth, `${shortcut} 保留批量弹窗未提交的宽度`)
      assert.equal(await batchDepth.inputValue(), draftDepth, `${shortcut} 保留批量弹窗未提交的深度`)
    }
    const setAuditView = auditView => page.evaluate(value => {
      const stores = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s
      stores.get('workspace').currentProject.auditView = value
      return [stores.get('office').undoStack.length, stores.get('office').redoStack.length]
    }, auditView)
    const historyBeforeAudit = await setAuditView(true)
    await page.getByTestId('canvas-audit-badge').waitFor()
    await closeBatchDialog.focus()
    await page.keyboard.press('Control+y')
    await page.keyboard.press('Delete')
    assert.equal(await sizeDialog.isVisible(), true, '切为巡查只读后快捷键不删除家具或关闭弹窗')
    assert.deepEqual(await setAuditView(false), historyBeforeAudit, '切为巡查只读后弹窗快捷键不消费排版历史')
    assert.equal(await batchWidth.inputValue(), '720')
    assert.equal(await batchDepth.inputValue(), '640')
    await closeSizeDialog()

    await item('DIALOG-A').click({ button: 'right' })
    await sizeDialog.waitFor()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const singlePanelBox = await sizePanel.boundingBox()
    const productBox = await sizeDialog.getByTestId('size-dialog-product').boundingBox()
    const actions = sizeDialog.getByTestId('size-dialog-actions')
    const actionsBox = await actions.boundingBox()
    const controls = actions.getByRole('group', { name: '当前模块操作' })
    const controlsBox = await controls.boundingBox()
    assert.ok(singlePanelBox && productBox && actionsBox && controlsBox)
    assert.ok(Math.abs(singlePanelBox.height - batchPanelBox.height) < 1, '新增操作列不得撑高尺寸弹窗')
    assert.equal(await controls.evaluate(element => getComputedStyle(element).position), 'absolute', '普通模式操作列保持绝对定位，不撑高弹窗')
    assert.ok(actionsBox.x >= productBox.x + productBox.width - 1, '操作列位于商品预览右侧')
    assert.ok(controlsBox.y >= singlePanelBox.y && controlsBox.y + controlsBox.height <= singlePanelBox.y + singlePanelBox.height, `操作控件保持在原弹窗范围内：${JSON.stringify({ panel: singlePanelBox, controls: controlsBox })}`)
    for (const testId of ['size-dialog-replace', 'size-dialog-mirror', 'size-dialog-mirror-y', 'size-dialog-duplicate', 'size-dialog-rotate-90', 'size-dialog-rotate-angle', 'size-dialog-delete']) {
      assert.equal(await sizeDialog.getByTestId(testId).isVisible(), true, `${testId} 应可见`)
    }
    assert.equal(await sizeDialog.getByTestId('size-dialog-duplicate').innerText(), '单个复制', '尺寸弹窗复制入口应明确为单个复制')
    assert.equal(await sizeDialog.getByTestId('size-dialog-edit-group').count(), 0, '普通家具不显示组合尺寸入口')

    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await page.waitForFunction(width => {
        const panel = document.querySelector('[data-testid="furniture-size-dialog"] [role="dialog"]')
        return panel && panel.getBoundingClientRect().right <= width
      }, width)
      const narrowPanelBox = await sizePanel.boundingBox()
      const narrowControlsBox = await actions.getByRole('group', { name: '当前模块操作' }).boundingBox()
      for (const [name, box] of Object.entries({ 弹窗: narrowPanelBox, 操作区: narrowControlsBox })) {
        assert.ok(box && box.x >= 0 && box.x + box.width <= width, `${width}px 下${name}完整位于视口内`)
        assert.ok(box.y >= 0 && box.y + box.height <= 844, `${width}px 下${name}纵向可达`)
      }
      for (const name of ['宽度 mm', '深度 mm']) {
        const inputBox = await sizePanel.getByLabel(name).boundingBox()
        assert.ok(inputBox && inputBox.width >= 80, `${width}px 下${name}可完整显示多位毫米数`)
      }
    }

    const angleInput = sizeDialog.getByTestId('size-dialog-rotate-angle')
    await angleInput.focus()
    await sizeDialog.getByTestId('size-dialog-mirror').click()
    let current = (await items()).find(f => f.id === 'DIALOG-A')
    assert.equal(current.mirrorX, true)
    assert.equal(current.rotation, 0, '角度框未编辑时失焦不得默认旋转 45°')
    await sizeDialog.getByTestId('size-dialog-mirror-y').click()
    current = (await items()).find(f => f.id === 'DIALOG-A')
    assert.equal(current.mirrorY, true, '尺寸弹窗支持垂直镜像')
    assert.equal(current.mirrorX, true, '垂直镜像不清除水平镜像')
    await sizeDialog.getByTestId('size-dialog-rotate-90').click()
    current = (await items()).find(f => f.id === 'DIALOG-A')
    assert.equal(current.rotation, 90)
    await angleInput.fill('45')
    assert.equal((await items()).find(f => f.id === 'DIALOG-A').rotation, 90, '弹窗输入角度只预览，不立即写入')
    assert.match(await item('DIALOG-A').evaluate(element => element.style.transform), /rotate\(135deg\)/, '输入变化时画布立即旋转当前模块')
    await angleInput.press('Escape')
    assert.equal((await items()).find(f => f.id === 'DIALOG-A').rotation, 90, 'Esc 放弃未提交角度')
    assert.match(await item('DIALOG-A').evaluate(element => element.style.transform), /rotate\(90deg\)/, 'Esc 后画布恢复原角度')
    await angleInput.fill('30')
    assert.equal((await items()).find(f => f.id === 'DIALOG-A').rotation, 90, '再次输入仍只更新画布预览')
    assert.match(await item('DIALOG-A').evaluate(element => element.style.transform), /rotate\(120deg\)/, '画布预览跟随新的输入角度')
    await angleInput.press('Enter')
    assert.equal(await sizeDialog.isVisible(), true, '旋转 Enter 不得触发尺寸应用并关闭弹窗')
    await angleInput.evaluate(element => element.blur())
    current = (await items()).find(f => f.id === 'DIALOG-A')
    assert.equal(current.rotation, 120, 'Enter 后 blur 不得重复提交角度')
    assert.equal(current.w, 400, '旋转 Enter 不得修改家具宽度')
    assert.equal(current.h, 400, '旋转 Enter 不得修改家具深度')
    await angleInput.fill('0')
    await angleInput.press('Enter')
    assert.equal((await items()).find(f => f.id === 'DIALOG-A').rotation, 120, '零角度不写入')
    assert.equal(await sizeDialog.getByRole('alert').innerText(), '请输入非零旋转角度')

    const beforeCopy = await items()
    const originalBeforeCopy = beforeCopy.find(f => f.id === 'DIALOG-A')
    await sizeDialog.getByTestId('size-dialog-duplicate').click()
    await page.locator('p[role="status"]').filter({ hasText: '已复制当前模块' }).waitFor()
    assert.equal(await sizeDialog.getByRole('alert').count(), 0, '副本本身无净空问题时不得沿用原件的旧提示，也不显示弹窗错误')
    const afterCopy = await items()
    const originalIds = new Set(beforeCopy.map(f => f.id))
    const copy = afterCopy.find(f => !originalIds.has(f.id))
    assert.equal(afterCopy.length, beforeCopy.length + 1)
    assert.ok(copy && copy.id !== 'DIALOG-A')
    assert.equal(copy.label, originalBeforeCopy.label, '复制家具保留原名称')
    const footprintSize = originalBeforeCopy.w * (Math.abs(Math.cos(originalBeforeCopy.rotation * Math.PI / 180)) + Math.abs(Math.sin(originalBeforeCopy.rotation * Math.PI / 180)))
    const duplicateStep = footprintSize + 200
    assert.ok(Math.abs(copy.x - (originalBeforeCopy.x + duplicateStep)) < 0.001, '默认位与原模块重叠时改落右上方')
    assert.ok(Math.abs(copy.y - (originalBeforeCopy.y - duplicateStep)) < 0.001)
    assert.equal(copy.productId, '', '副本保留为待选品')
    assert.equal(copy.productSelection, undefined, '模块副本不继承商品选品')
    const originalAfterCopy = afterCopy.find(f => f.id === 'DIALOG-A')
    assert.deepEqual(
      { x: originalAfterCopy.x, y: originalAfterCopy.y, rotation: originalAfterCopy.rotation, productSelection: originalAfterCopy.productSelection },
      { x: originalBeforeCopy.x, y: originalBeforeCopy.y, rotation: originalBeforeCopy.rotation, productSelection: originalBeforeCopy.productSelection },
      '复制不改变原模块几何和选品',
    )

    await sizeDialog.getByTestId('size-dialog-delete').click()
    await sizeDialog.waitFor({ state: 'detached' })
    const afterDelete = await items()
    assert.equal(afterDelete.some(f => f.id === 'DIALOG-A'), false)
    assert.equal(afterDelete.some(f => f.id === 'DIALOG-B'), true)
    assert.equal(afterDelete.some(f => f.id === copy.id), true)
    assert.equal(await page.getByTestId('rotate-selection').count(), 0, '删除后清除画布选中操作条')
    await page.locator('p[role="status"]').filter({ hasText: '已删除模块，可点击工具栏撤销恢复' }).waitFor()
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    assert.equal((await items()).some(f => f.id === 'DIALOG-A'), true, '删除可由现有撤销入口恢复')
    await page.setViewportSize({ width: 1750, height: 1150 })

    await item('DIALOG-B').click({ button: 'right' })
    await sizeDialog.waitFor()
    assert.equal(await sizeDialog.getByTestId('size-dialog-product').count(), 0)
    assert.equal(await actions.isVisible(), true, '无商品单件仍显示操作列')
    const noProductPanelBox = await sizePanel.boundingBox()
    assert.ok(noProductPanelBox && Math.abs(noProductPanelBox.height - batchPanelBox.height) < 1, '无商品操作列同样不撑高弹窗')
    await page.setViewportSize({ width: 390, height: 844 })
    const narrowControlsPosition = await controls.evaluate(element => getComputedStyle(element).position)
    for (const name of ['宽度 mm', '深度 mm']) {
      const input = sizePanel.getByLabel(name)
      await input.click()
      assert.equal(await input.evaluate(element => element === document.activeElement), true, `390px 下${name}点击后获得焦点`)
      await input.fill('450')
      assert.equal(await input.inputValue(), '450', `390px 下${name}可输入尺寸`)
    }
    await sizePanel.getByRole('button', { name: '应用尺寸', exact: true }).click()
    await sizeDialog.waitFor({ state: 'detached' })
    assert.equal(narrowControlsPosition, 'static', '390px 下普通模式操作列进入文档流')
    const resizedNoProduct = (await items()).find(f => f.id === 'DIALOG-B')
    assert.equal(resizedNoProduct.w, 450, '390px 下实际点击应用宽度')
    assert.equal(resizedNoProduct.h, 450, '390px 下实际点击应用深度')

    await page.setViewportSize({ width: 1750, height: 1150 })
    await page.getByRole('button', { name: '适屏', exact: true }).click()
    await item('DIALOG-B').click()
    const readView = () => canvas.evaluate(element => {
      const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      return { zoom: office.zoom, panX: office.panX, panY: office.panY, height: element.clientHeight }
    })
    const fitView = await readView()
    await page.getByRole('button', { name: '放大画布', exact: true }).click()
    await dragBy(item('DIALOG-B'), 20, 12, 'middle')
    const customView = await readView()
    assert.notEqual(customView.zoom, fitView.zoom, '回归场景先手动放大画布')
    assert.notEqual(customView.panX, fitView.panX, '回归场景先手动平移画布')

    const deleteMessage = page.getByTestId('canvas-operation-status').getByText('已删除模块，可点击工具栏撤销恢复', { exact: true })
    const deleteButton = page.getByRole('button', { name: '删除选中模块', exact: true })
    await deleteButton.click()
    await deleteMessage.waitFor()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(await readView(), customView, '提示出现时保留当前缩放、平移和视区高度')
    await page.mouse.move(0, 0)
    await deleteMessage.waitFor({ state: 'hidden', timeout: 7000 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(await readView(), customView, '提示消失时保留当前缩放、平移和视区高度')

    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await item('DIALOG-B').click()
    await deleteButton.click()
    await deleteMessage.waitFor()
    assert.equal(await deleteMessage.count(), 1, '撤销后删除同一家具会重新发出一条提示')
  }
  const duplicateFallbacks = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const reset = (furniture, w = 6000, h = 4000) => {
      store.objects = [
        { id: 'ROOM', kind: 'zone', x: 0, y: 0, w, h, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [w, 0], [w, h], [0, h]] },
        ...furniture,
      ]
    }
    const furniture = (id, x, y, w = 800, h = 500) => ({ id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', productId: '', label: id, x, y, w, h, rotation: 0, layoutConfirmed: true })
    const run = async (items, sourceId, room) => {
      reset(items, room?.w, room?.h)
      const result = await store.duplicateFurniture(sourceId)
      const copy = store.objects.find(item => item.kind === 'furniture' && !items.some(original => original.id === item.id))
      return {
        result: result === null || result.startsWith('已复制') ? '已复制' : result,
        warning: result?.includes('座椅一侧离墙净空不足 560mm') || false,
        count: store.objects.filter(item => item.kind === 'furniture').length,
        copy: copy ? { x: copy.x, y: copy.y } : null,
      }
    }
    return {
      small: await run([furniture('SMALL', 1000, 1000, 100, 100)], 'SMALL'),
      edge: await run([furniture('EDGE', 3900, 1000, 2000, 800)], 'EDGE'),
      overlap: await run([furniture('SOURCE', 1000, 1000), furniture('BLOCKER', 1200, 1200)], 'SOURCE', { w: 6000, h: 2500 }),
      blocked: await run([furniture('ONLY', 100, 100)], 'ONLY', { w: 1000, h: 700 }),
    }
  })
  assert.deepEqual(duplicateFallbacks, {
    small: { result: '已复制', warning: false, count: 2, copy: { x: 1200, y: 1200 } },
    edge: { result: '已复制', warning: false, count: 2, copy: { x: 3900, y: 2000 } },
    overlap: { result: '已复制', warning: true, count: 3, copy: { x: 2000, y: 1700 } },
    blocked: { result: '附近没有可放置副本的空位，请先挪动原模块或腾出空间', warning: false, count: 1, copy: null },
  }, '复制应依次尝试其他方向，同时校验重叠；副本自身净空不足要提示；全部不可用时明确报错且不写入')
  const copyAndMirrorReview = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const room = (w, h, layoutPreferences) => ({
      id: 'ROOM', kind: 'zone', x: 0, y: 0, w, h, name: 'ROOM', zoneType: 'OPEN_OFFICE', reviewUnit: 'mm',
      geometrySource: 'manual_geometry', evidenceKind: 'MANUAL', reviewConfirmation: { status: 'CONFIRMED' },
      polygon: [[0, 0], [w, 0], [w, h], [0, h]], layoutPreferences,
    })
    const furniture = (id, furnitureTemplateId, x, y, w, h) => ({
      id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId, productId: '', x, y, w, h, rotation: 0,
    })
    const source = furniture('SOURCE', 'desk-straight', 1000, 1000, 100, 100)
    const channelRoom = room(5000, 4000, { channels: [{ id: 'CH', orientation: 'vertical', offsetMm: 1150, widthMm: 400 }] })
    const copyNextToChannel = async (fromClipboard) => {
      store.objects = [channelRoom, source]
      if (fromClipboard) store.copyFurnitureSelection([source.id], 'ROOM')
      const error = fromClipboard ? await store.pasteFurnitureClipboard('ROOM') : await store.duplicateFurniture(source.id)
      const copy = store.furnitureForZone('ROOM').find(item => item.id !== source.id)
      return { error, position: copy ? [copy.x, copy.y] : null, confirmBlocker: store.layoutConfirmProblem('ROOM') }
    }
    const direct = await copyNextToChannel(false)
    const paste = await copyNextToChannel(true)
    store.objects = [room(6000, 1800), source]
    store.copyFurnitureSelection([source.id], 'ROOM')
    const warning = await store.pasteFurnitureClipboard('ROOM')
    const confirmed = store.confirmLayout('ROOM')

    const tryMirror = (id) => {
      const before = JSON.stringify(store.objects)
      const revision = store.canvasRevision
      const error = store.mirrorFurnitureGroup([id], 'ROOM', 'y')
      return { error, unchanged: JSON.stringify(store.objects) === before && revision === store.canvasRevision }
    }
    store.objects = [
      room(5000, 4000, { channels: [{ id: 'NOTCH', orientation: 'horizontal', offsetMm: 1950,
        widthMm: 200, startMm: 1000, endMm: 1500 }] }),
      { ...furniture('L', 'desk-l', 1000, 1000, 1400, 1400), wingWidthMm: 550 },
    ]
    const channelMirror = tryMirror('L')
    store.objects = [
      room(6000, 4000), furniture('V', 'table-meeting-video-v', 1000, 1000, 4000, 2000),
      furniture('C', 'chair-office', 2750, 1060, 500, 500),
    ]
    const tableMirror = tryMirror('V')
    store.objects = [
      room(4000, 3000, { seatClearanceMm: 400 }),
      { ...furniture('SEAT', 'chair-meeting', 1250, 100, 550, 580), layoutRole: 'seat' },
    ]
    const chairBefore = store.layoutReviewWarning('ROOM')
    const chairMirror = store.mirrorFurnitureGroup(['SEAT'], 'ROOM', 'y')
    const chairAfter = store.layoutReviewWarning('ROOM')
    return { direct, paste, warning, confirmed, channelMirror, tableMirror, chairBefore, chairMirror, chairAfter }
  })
  const validCopy = { error: null, position: [1000, 1300], confirmBlocker: null }
  assert.deepEqual(copyAndMirrorReview.direct, validCopy, '直接复制跳过压占通道的右下候选')
  assert.deepEqual(copyAndMirrorReview.paste, validCopy, '粘贴沿用直接复制的通道约束')
  assert.match(copyAndMirrorReview.warning || '', /^已粘贴；提示：.*净空不足 560mm.*请现场复核/)
  assert.equal(copyAndMirrorReview.confirmed, true, '仅净空提示时可以确认排版')
  assert.match(copyAndMirrorReview.channelMirror.error || '', /通道/)
  assert.equal(copyAndMirrorReview.channelMirror.unchanged, true, 'L 型桌镜像压通道时不产生修订')
  assert.match(copyAndMirrorReview.tableMirror.error || '', /占地重叠/)
  assert.equal(copyAndMirrorReview.tableMirror.unchanged, true, 'V 型桌镜像压椅子时不产生修订')
  assert.match(copyAndMirrorReview.chairBefore || '', /椅子活动区可能被占用/)
  assert.equal(copyAndMirrorReview.chairMirror, null)
  assert.equal(copyAndMirrorReview.chairAfter, null, '垂直镜像后会议椅活动区应离开墙面')

  const mirrorCollision = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = [
      { id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]] },
      { id: 'L', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-l', label: 'L', x: 1000, y: 1000, w: 1400, h: 1400, wingWidthMm: 550, rotation: 0, layoutConfirmed: true },
      { id: 'C', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'chair-office', label: 'C', x: 1150, y: 1900, w: 550, h: 580, rotation: 0, layoutRole: 'seat', layoutConfirmed: true },
    ]
    const before = JSON.stringify(store.objects)
    const revision = store.canvasRevision
    const result = store.mirrorFurnitureGroup(['L'], 'ROOM', 'y')
    return { result, unchanged: JSON.stringify(store.objects) === before, revisionUnchanged: store.canvasRevision === revision }
  })
  assert.match(mirrorCollision.result || '', /占地重叠/, '镜像后的 L 桌主台面与椅子重叠时必须拒绝')
  assert.equal(mirrorCollision.unchanged, true, '镜像硬校验失败不得写入草稿')
  assert.equal(mirrorCollision.revisionUnchanged, true, '镜像硬校验失败不得产生新修订')

  const canvasMirrors = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const matrix = item => {
      const radians = item.rotation * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians)
      const sx = item.mirrorX ? -1 : 1, sy = item.mirrorY ? -1 : 1
      return [cos * sx, sin * sx, -sin * sy, cos * sy]
    }
    const multiply = (a, b) => [
      a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    ]
    const geometry = item => ({ x: item.x, y: item.y, w: item.w, h: item.h, rotation: item.rotation, mirrorX: !!item.mirrorX, mirrorY: !!item.mirrorY })
    const results = []
    for (const rotation of [0, 90, 180, 270, 45]) for (const axis of ['x', 'y']) {
      store.objects = [
        { id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 12000, h: 8000, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]] },
        { id: 'CANVAS-MIRROR', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'sofa-double', label: '画布镜像', x: 4000, y: 3000, w: 1440, h: 800, rotation, mirrorX: rotation === 180 || undefined, mirrorY: rotation === 45 || undefined, layoutConfirmed: true },
      ]
      const before = geometry(store.objects[1])
      const firstResult = store.mirrorFurnitureGroup(['CANVAS-MIRROR'], 'ROOM', axis)
      const mirrored = store.objects[1]
      const actual = matrix(mirrored)
      const expected = multiply(axis === 'x' ? [-1, 0, 0, 1] : [1, 0, 0, -1], matrix(before))
      const firstGeometry = geometry(mirrored)
      const secondResult = store.mirrorFurnitureGroup(['CANVAS-MIRROR'], 'ROOM', axis)
      results.push({ rotation, axis, firstResult, secondResult, actual, expected, firstGeometry, before, restored: geometry(store.objects[1]) })
    }
    return results
  })
  for (const scenario of canvasMirrors) {
    const label = `${scenario.rotation}° ${scenario.axis} 轴画布镜像`
    assert.equal(scenario.firstResult, null, `${label} 应成功`)
    assert.equal(scenario.secondResult, null, `${label} 第二次操作应成功`)
    assert.equal(scenario.firstGeometry.rotation, (360 - scenario.rotation) % 360, `${label} 应使用反向旋转`)
    scenario.actual.forEach((value, index) => assert.ok(Math.abs(value - scenario.expected[index]) < 1e-8, `${label} 必须等于对原画面做世界镜像：${JSON.stringify(scenario)}`))
    assert.deepEqual(scenario.restored, scenario.before, `${label} 连续两次应恢复原几何`)
  }

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = [
      { id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 12000, h: 8000, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]] },
      { id: 'VIEW-MIRROR', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'sofa-double', label: '视图镜像', x: 4000, y: 3000, w: 1440, h: 800, rotation: 90, layoutConfirmed: true },
    ]
  })
  await item('VIEW-MIRROR').waitFor()
  await fit.click()
  const sceneBoard = page.getByTestId('office-scene-board')
  for (const viewAngle of [90, 180, 270]) {
    if (await sceneBoard.getAttribute('data-view-rotation') !== '0') {
      await page.getByRole('button', { name: '复位场景视图', exact: true }).click()
      await page.waitForFunction(() => document.querySelector('[data-testid="office-scene-board"]')?.getAttribute('data-view-rotation') === '0')
    }
    for (let angle = 90; angle <= viewAngle; angle += 90) {
      await page.getByRole('button', { name: '旋转场景视图', exact: true }).click()
      await page.waitForFunction(expected => document.querySelector('[data-testid="office-scene-board"]')?.getAttribute('data-view-rotation') === String(expected), angle)
    }
    await page.evaluate(() => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      Object.assign(store.objects.find(item => item.id === 'VIEW-MIRROR'), { rotation: 90, mirrorX: undefined, mirrorY: undefined })
    })
    await item('VIEW-MIRROR').click()
    await page.getByTestId('mirror-selection').click()
    const mirrored = (await items()).find(item => item.id === 'VIEW-MIRROR')
    assert.equal(mirrored.rotation, 270, `视图 ${viewAngle}° 下仍使用画布镜像公式`)
    const expectedFlag = viewAngle === 180 ? 'mirrorX' : 'mirrorY'
    const unexpectedFlag = viewAngle === 180 ? 'mirrorY' : 'mirrorX'
    assert.equal(mirrored[expectedFlag], true, `视图 ${viewAngle}° 下屏幕水平镜像应换算为画布 ${expectedFlag === 'mirrorX' ? 'x' : 'y'} 轴`)
    assert.equal(!!mirrored[unexpectedFlag], false, `视图 ${viewAngle}° 下屏幕水平镜像不得直接写错画布轴`)
  }
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    Object.assign(store.objects.find(item => item.id === 'VIEW-MIRROR'), { rotation: 90, mirrorX: undefined, mirrorY: undefined })
  })
  await item('VIEW-MIRROR').click({ button: 'right' })
  const viewSizeDialog = page.getByTestId('furniture-size-dialog')
  await viewSizeDialog.waitFor()
  await viewSizeDialog.getByTestId('size-dialog-mirror-y').click()
  const dialogViewMirror = (await items()).find(item => item.id === 'VIEW-MIRROR')
  assert.equal(dialogViewMirror.rotation, 270, '尺寸弹窗沿用画布镜像公式')
  assert.equal(dialogViewMirror.mirrorX, true, '视图 270° 下屏幕垂直镜像应换算为画布 x 轴')
  assert.equal(!!dialogViewMirror.mirrorY, false, '尺寸弹窗不得忽略场景视图角度')
  await viewSizeDialog.getByRole('dialog', { name: '修改尺寸' }).getByRole('button', { name: '关闭', exact: true }).click()
  await viewSizeDialog.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '复位场景视图', exact: true }).click()

  const moduleReplacement = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = [
      { id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]] },
      { id: 'REPLACE', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', label: 'REPLACE', x: 1000, y: 1000, w: 1200, h: 600, rotation: 0, layoutConfirmed: true },
    ]
    const result = store.replaceFurnitureModule('REPLACE', 'desk-l')
    return { result, templateId: store.objects.find(item => item.id === 'REPLACE').furnitureTemplateId }
  })
  assert.equal(moduleReplacement.result, null)
  assert.equal(moduleReplacement.templateId, 'desk-l', '模块替换仍使用当前布局计算提示，不受复制提示修复影响')

  const compactCopies = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const reset = () => {
      store.objects = [
        { id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 2500, h: 650, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [2500, 0], [2500, 650], [0, 650]] },
        { id: 'NARROW', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', label: 'NARROW', x: 50, y: 20, w: 1200, h: 600, rotation: 0, layoutConfirmed: true },
      ]
    }
    const copyPosition = () => {
      const copy = store.objects.find(item => item.kind === 'furniture' && item.id !== 'NARROW')
      return copy ? { x: copy.x, y: copy.y } : null
    }
    reset()
    const directResult = await store.duplicateFurniture('NARROW')
    const direct = copyPosition()
    reset()
    store.copyFurnitureSelection(['NARROW'], 'ROOM')
    const pasteResult = await store.pasteFurnitureClipboard('ROOM')
    return { directResult, pasteResult, direct, pasted: copyPosition() }
  })
  assert.equal(compactCopies.directResult?.startsWith('已复制'), true, compactCopies.directResult || '窄空间直接复制应成功')
  assert.equal(compactCopies.pasteResult?.startsWith('已粘贴'), true, compactCopies.pasteResult || '窄空间粘贴应成功')
  assert.deepEqual(compactCopies.direct, { x: 1270, y: 20 }, '直接复制应尝试 20mm 紧凑横向间距')
  assert.deepEqual(compactCopies.pasted, { x: 1270, y: 20 }, '粘贴与直接复制共享紧凑落位')

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = [
      { id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 2500, h: 650, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [2500, 0], [2500, 650], [0, 650]] },
      { id: 'NARROW-UI', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', label: 'NARROW-UI', x: 50, y: 20, w: 1200, h: 600, rotation: 0, layoutConfirmed: true },
    ]
  })
  await item('NARROW-UI').waitFor()
  await fit.click()
  await item('NARROW-UI').click()
  await page.keyboard.press('Control+C')
  await page.keyboard.press('Control+V')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.furnitureForZone('ROOM').length === 2
  })
  const narrowPaste = (await items()).find(item => item.id !== 'NARROW-UI')
  assert.deepEqual({ x: narrowPaste.x, y: narrowPaste.y }, { x: 1270, y: 20 }, 'Ctrl+C/V 在窄空间也能粘贴到合法位置')

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = (id, x) => ({ id, kind: 'zone', x, y: 0, w: 6000, h: 4000, name: id, reviewUnit: 'mm', polygon: [[x, 0], [x + 6000, 0], [x + 6000, 4000], [x, 4000]] })
    const furniture = (id, x, y) => ({ id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', productId: '', label: id, x, y, w: 400, h: 400, rotation: 0, layoutConfirmed: true })
    store.objects = [zone('ROOM', 0), zone('OTHER', 10000), furniture('BATCH-A', 500, 500), furniture('BATCH-B', 1500, 500)]
  })
  await item('BATCH-A').waitFor()
  await fit.click()
  await item('BATCH-A').click()
  await item('BATCH-B').click({ modifiers: ['Shift'] })
  await page.getByTestId('mirror-y-selection').click()
  assert.equal((await items()).filter(f => f.id.startsWith('BATCH-')).every(f => f.mirrorY === true), true, '工具条支持批量垂直镜像')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await items()).filter(f => f.id.startsWith('BATCH-')).every(f => f.mirrorY === undefined), true, '批量垂直镜像可一次撤销')

  const batchSources = (await items()).filter(f => ['BATCH-A', 'BATCH-B'].includes(f.id))
  await page.getByTestId('duplicate-selection').click()
  await waitForFurnitureCount(4)
  const duplicated = (await items()).filter(f => !batchSources.some(source => source.id === f.id))
  assert.equal(duplicated.length, 2, '工具条一次复制整组家具')
  assert.deepEqual(duplicated.map(f => ({ x: f.x, y: f.y })), [{ x: 2100, y: 1100 }, { x: 3100, y: 1100 }], '批量副本保持相对位置并整体避让')
  await page.getByText('已选 2 件模块').waitFor()
  assert.equal(duplicated.every(f => f.productId === '' && f.layoutConfirmed === false), true)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await waitForFurnitureCount(2)
  assert.equal((await items()).length, 2, '批量复制可一次撤销')

  await item('BATCH-A').click()
  await item('BATCH-B').click({ modifiers: ['Shift'] })
  await page.getByText('已选 2 件模块').waitFor()
  await page.keyboard.press('Control+C')
  const clipboard = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furnitureClipboard)
  assert.equal(clipboard.zoneId, 'ROOM')
  assert.equal(clipboard.items.length, 2, 'Ctrl+C 保存批量家具快照')
  await page.keyboard.press('Control+V')
  await waitForFurnitureCount(4)
  const pasted = (await items()).filter(f => !batchSources.some(source => source.id === f.id))
  assert.equal(pasted.length, 2, 'Ctrl+V 一次粘贴整组家具')
  assert.deepEqual(pasted.map(f => ({ x: f.x, y: f.y })), [{ x: 2100, y: 1100 }, { x: 3100, y: 1100 }], '快捷键粘贴与按钮复制落位一致')
  const crossZone = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const count = store.objects.length
    const result = await store.pasteFurnitureClipboard('OTHER')
    return { result, unchanged: store.objects.length === count }
  })
  assert.deepEqual(crossZone, { result: '请切换到复制来源空间后再粘贴', unchanged: true }, '跨空间粘贴明确拒绝且不写入')
  assert.equal('furnitureClipboard' in (await state()), false, '家具剪贴板不写入本地持久化')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal((await items()).length, 4, '刷新保留已粘贴家具')
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furnitureClipboard), null, '刷新后剪贴板清空')

  const blockedGroup = await page.evaluate(async () => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const furniture = (id, x) => ({ id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', productId: '', label: id, x, y: 100, w: 700, h: 500, rotation: 0, layoutConfirmed: true })
    store.objects = [{ id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 1600, h: 700, name: 'ROOM', reviewUnit: 'mm', polygon: [[0, 0], [1600, 0], [1600, 700], [0, 700]] }, furniture('FULL-A', 50), furniture('FULL-B', 800)]
    const result = await store.duplicateFurnitureGroup(['FULL-A', 'FULL-B'], 'ROOM')
    return { result, count: store.objects.filter(item => item.kind === 'furniture').length }
  })
  assert.deepEqual(blockedGroup, { result: '附近没有可放置副本的空位，请先挪动原模块或腾出空间', count: 2 }, '批量复制全部不可用时不得部分写入')
  assert.deepEqual(errors, [])
  console.log('家具多选 UI 通过：Shift/Ctrl 多选、框选、整组移动、旋转 90°、水平/垂直批量镜像（含拒绝与一次撤销）、任意角度旋转（预览、Enter/切换选中/点画布自动应用、零角度拒绝）、尺寸弹窗单件操作与垂直镜像、单件/批量复制多方向落位与重叠避让、Ctrl+C/Ctrl+V 批量粘贴、跨空间拒绝、无空位不部分写入、剪贴板刷新清空、输入即画布预览与固定高度、碰撞/越界拒绝、刷新、批量删除与其他空间隔离；API 模拟。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
