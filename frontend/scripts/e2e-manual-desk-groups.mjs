import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
await mkdir(new URL('../test-results/', import.meta.url), { recursive: true })
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd,
  env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先运行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '职员桌成组测试',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['EDIT'] }, collaborators: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({ json: { code: 200, data: path === '/api/v1/office/projects' ? [project] : null } })
  })
  const storageKey = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
  const state = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey)
  const items = async () => (await state()).objects.filter(item => item.kind === 'furniture')
  const canvas = page.getByTestId('office-design-canvas')
  const item = id => canvas.locator(`[data-id="${id}"]`)
  const handle = key => page.locator(`[data-growth-key="${key}"]`)
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '恢复', exact: true })
  const zone = {
    id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 12000, h: 20000, name: '开放办公区', zoneType: 'OPEN_OFFICE',
    seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' },
    evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', polygon: [[0,0],[12000,0],[12000,20000],[0,20000]],
    layoutPreferences: { targetSeats: 0, exclusions: [] },
  }
  const otherZone = {
    ...zone, id: 'OTHER', name: '另一空间', x: 20000,
    polygon: [[20000,0],[32000,0],[32000,20000],[20000,20000]],
  }
  const furniture = (id, templateId, x, y, w, h) => ({
    id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: templateId, productId: '', label: id,
    x, y, w, h, rotation: 0, layoutConfirmed: true, ...(templateId === 'desk-l' ? { wingWidthMm: 550 } : {}),
  })
  async function reset(objects, productView = false) {
    await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
    await page.evaluate(({ key, objects }) => {
      const draft = JSON.parse(localStorage.getItem(key)) || {}
      draft.objects = objects
      draft.floorPlan = null
      draft.spaceTemplate = null
      draft.canvasMode = 'overview'
      draft.designZoneId = null
      localStorage.setItem(key, JSON.stringify(draft))
    }, { key: storageKey, objects })
    await page.goto(baseUrl + '/canvas?mode=design&zoneId=ROOM' + (productView ? '&view=products' : ''), { waitUntil: 'networkidle' })
    await canvas.waitFor()
  }

  async function injectRecognitionTask() {
    await page.evaluate(() => {
      const stores = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s
      const tasks = stores.get('layoutReference')
      const [userScope, projectId, schemeToken] = JSON.parse(tasks.scopeKey)
      const task = {
        zoneId: 'ROOM', analysisId: 'GROWTH-GATE', revision: 1, projectId, userScope, schemeToken,
        status: 'running', marks: [], message: '正在识别', editing: null, sourceSignature: 'source',
        layoutSignature: 'layout', dismissed: false, consumed: false, updatedAt: Date.now(),
      }
      tasks.tasks[tasks.keyFor('ROOM', 'GROWTH-GATE', 1)] = task
    })
  }

  await reset([zone, furniture('A', 'desk-straight-desk-only', 2200, 3200, 1200, 600)])
  await page.getByTestId('tab-product-selection').click()
  const staffCatalog = page.locator('[data-catalog-category="职员桌"]')
  await staffCatalog.locator('summary').click()
  const catalogNames = await staffCatalog.locator('button[data-module-id]').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))
  assert.deepEqual(catalogNames, ['职员直线桌', '职员L桌', '职员 Y 桌', '职员直线对桌', '职员L型对桌', '职员四人桌'], '目录顺序让直线对桌排在直线桌下一行、L型对桌排在L桌下一行')
  assert.equal(await staffCatalog.locator('[data-module-id="desk-four-hidden-desk-only"]').count(), 1, '目录只保留一个职员四人桌模块')
  assert.equal(await staffCatalog.locator('[data-module-id="desk-four-open-desk-only"]').count(), 0, '四人桌不再区分隐藏/不隐藏柜')
  assert.equal(await staffCatalog.locator('[data-module-id="desk-l-pair-desk-only"]').count(), 1, '职员L型对桌出现在手动目录')
  assert.equal(await staffCatalog.locator('[data-module-id="desk-screen-l-desk-only"]').count(), 0, '弧形职员L桌不再单独显示')
  assert.equal(await staffCatalog.locator('[data-module-id="desk-screen-straight-desk-only"]').count(), 0)

  await item('A').click()
  await handle('A:pair-back').click()
  let current = await items()
  assert.equal(current.length, 1, '直线桌上下加号直接合并成一个对桌模块')
  const mergedPair = current[0]
  assert.equal(mergedPair.id, 'A')
  assert.equal(mergedPair.furnitureTemplateId, 'desk-pair-desk-only')
  assert.equal(mergedPair.label, '职员直线对桌')
  assert.equal(mergedPair.w, 1200)
  assert.equal(mergedPair.h, 1200, '对桌进深为原直线桌两倍')
  assert.equal(mergedPair.y, 2600, '向上合并后贴合原桌上边')
  assert.equal(mergedPair.manualGroupId, undefined, '独立直线桌合并后不产生组角标')
  assert.equal(mergedPair.manualDeskRole, undefined)
  assert.equal(await handle('A:pair-back').count(), 0, '形成对桌后关闭原对桌方向')
  assert.equal(await handle('A:pair-front').count(), 0, '对桌单元不能反向形成三人叠组')
  assert.ok(await handle('A:row-right').isVisible(), '对桌仍可从右侧加续桌')
  assert.ok(await page.getByTestId('rotate-angle-form').isVisible(), '对桌选中仍开放旋转')

  await handle('A:row-right').click({ button: 'right' })
  const countInput = page.getByTestId('manual-growth-count')
  await countInput.fill('3')
  await countInput.press('Backspace')
  assert.equal((await items()).length, 1, '数量输入框内 Backspace 不删除家具')
  await countInput.press('Escape')
  assert.equal(await page.getByTestId('manual-growth-editor').count(), 0)
  assert.equal(await item('A').count(), 1, 'Esc 只关闭数量弹层，不取消数据')
  await handle('A:row-right').click({ button: 'right' })
  await countInput.fill('3')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 4, '对桌填 3 新增 3 张对桌续桌')
  assert.ok(current.every(entry => entry.furnitureTemplateId === 'desk-pair-desk-only' && entry.w === 1200 && entry.h === 1200))
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1, '对桌行只有一张主桌')
  assert.equal(current.filter(entry => entry.manualDeskRole === 'continuation').length, 3)
  const terminalUnitIndex = Math.max(...current.map(entry => entry.manualUnitIndex ?? 0))
  const terminalPrimary = current.find(entry => entry.manualUnitIndex === terminalUnitIndex && entry.manualPartIndex === 0)
  const matrixRowHandles = await page.locator('[data-growth-key]').evaluateAll(buttons => buttons.map(button => button.getAttribute('data-growth-key'))
    .filter(key => key.endsWith(':row-left') || key.endsWith(':row-right')))
  assert.deepEqual(matrixRowHandles.sort(), ['A:row-left', `${terminalPrimary.id}:row-right`].sort(), '对桌行中间不显示无效加号，只保留开放两端')
  const grouped = current
  await undo.click()
  assert.equal((await items()).length, 1, '整批扩展只有一次撤销')
  await redo.click()
  assert.deepEqual(await items(), grouped, '恢复完整对桌行')

  const newMain = grouped.find(entry => entry.manualDeskRole === 'continuation'
    && !grouped.some(child => child.manualParentId === entry.id && ['row-left', 'row-right'].includes(child.manualParentAnchorId)))
  await item(newMain.id).click()
  await page.getByTestId('set-manual-main').click()
  current = await items()
  assert.equal(current.find(entry => entry.id === newMain.id).manualDeskRole, 'main')
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1)
  await item(newMain.id).press('Delete')
  current = await items()
  assert.equal(current.length, 3)
  assert.equal(current.some(entry => entry.id === newMain.id), false)
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1, '删除主桌后该排自动顺延主桌')
  await undo.click()
  assert.equal((await items()).find(entry => entry.id === newMain.id).manualDeskRole, 'main')

  await canvas.click({ position: { x: 20, y: 20 } })
  await item('A').click()
  const originalGroupId = (await items()).find(entry => entry.id === 'A').manualGroupId
  await page.getByTestId('duplicate-selection').click()
  current = await items()
  assert.equal(current.length, 8, '整组复制保留所有家具')
  const copied = current.filter(entry => entry.manualGroupId && entry.manualGroupId !== originalGroupId)
  assert.equal(copied.length, 4)
  const copiedIds = new Set(copied.map(entry => entry.id))
  assert.ok(copied.every(entry => !entry.manualParentId || copiedIds.has(entry.manualParentId)), '副本父级全部重映射')
  assert.equal(new Set(copied.map(entry => entry.manualUnitId)).size, 4, '续桌单元 ID 独立重建')
  await page.keyboard.press('Delete')
  assert.equal((await items()).length, 4, '整组删除一次完成')

  await reset([zone, furniture('A', 'desk-straight-desk-only', 2200, 3200, 1200, 600)])
  await item('A').click()
  await handle('A:row-right').click({ button: 'right' })
  await countInput.fill('3')
  await page.getByTestId('manual-growth-submit').click()
  assert.equal((await items()).length, 4, '单桌状态填 3 只新增 3 张')
  assert.ok(await handle('A:row-left').isVisible(), '首件已有右连接时仍保留左端加号')
  assert.equal(await handle('A:row-right').count(), 0, '只关闭已经被子桌占用的方向')
  assert.ok(await handle('A:pair-back').isVisible(), '首件仍可向上添加对桌')
  assert.ok(await handle('A:pair-front').isVisible(), '首件仍可向下添加对桌')
  const middle = (await items()).find(entry => entry.manualParentId === 'A')
  assert.ok(await handle(`${middle.id}:pair-back`).isVisible(), '中间桌有同排连接时仍可向上对桌')
  assert.ok(await handle(`${middle.id}:pair-front`).isVisible(), '中间桌有同排连接时仍可向下对桌')
  assert.equal(await item('A').locator('.manual-furniture-glyph').evaluate(element => getComputedStyle(element).stroke), 'rgb(48, 111, 203)', '普通家具选中沿用蓝色')

  const beforeDrag = await items()
  const dragBox = await item('A').boundingBox()
  assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-id]')?.getAttribute('data-id'),
    { x: dragBox.x + dragBox.width / 2, y: dragBox.y + dragBox.height / 2 }), 'A', '低缩放时加号不得覆盖家具拖动区域')
  await page.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(dragBox.x + dragBox.width / 2 + 90, dragBox.y + dragBox.height / 2 + 60, { steps: 8 })
  await page.mouse.up()
  const afterDrag = await items()
  const dragX = afterDrag.find(entry => entry.id === 'A').x - beforeDrag.find(entry => entry.id === 'A').x
  const dragY = afterDrag.find(entry => entry.id === 'A').y - beforeDrag.find(entry => entry.id === 'A').y
  assert.ok(Math.abs(dragX) + Math.abs(dragY) > 0,
    `已选整组上的第二次拖动应实际移动：${JSON.stringify({ dragX, dragY, beforeDrag, afterDrag })}`)
  for (const before of beforeDrag) {
    const after = afterDrag.find(entry => entry.id === before.id)
    assert.equal(after.x - before.x, dragX, `整组拖动保持 ${before.id} 的横向相对位置`)
    assert.equal(after.y - before.y, dragY, `整组拖动保持 ${before.id} 的纵向相对位置`)
  }
  assert.equal(await page.getByTestId('canvas-furniture-overlaps').count(), 0, '整组拖动不制造重叠')
  assert.ok(await page.getByText('已选 4 件模块', { exact: true }).isVisible(), '拖动后仍保持整组选择')
  await item('A').click()
  assert.equal(await page.getByText('已选 4 件模块', { exact: true }).count(), 0, '无位移的第二次点击才进入单件编辑')

  await reset([zone, furniture('A', 'desk-straight-desk-only', 2200, 3200, 1200, 600)])
  await item('A').click()
  assert.equal(await page.getByTestId('manual-growth-handle').count(), 4, '单桌上下左右四个开放口都有加号')
  await handle('A:pair-front').click()
  current = await items()
  assert.equal(current.length, 1, '下方向添加同样合并为一张对桌')
  const mergedFrontPair = current[0]
  assert.equal(mergedFrontPair.id, 'A')
  assert.equal(mergedFrontPair.y, 3200, '向下合并后保持原桌上边')
  assert.equal(mergedFrontPair.h, 1200)
  assert.equal(mergedFrontPair.furnitureTemplateId, 'desk-pair-desk-only')
  assert.equal(mergedFrontPair.rotation, 0)
  assert.equal(mergedFrontPair.manualGroupId, undefined)
  assert.equal(await handle('A:pair-back').count(), 0)
  assert.equal(await handle('A:pair-front').count(), 0)
  assert.equal(await page.getByTestId('canvas-furniture-overlaps').count(), 0)

  const beforeGroupRotate = await items()
  await page.getByLabel('家具旋转角度（度，顺时针为正）').fill('90')
  await page.getByLabel('家具旋转角度（度，顺时针为正）').press('Enter')
  const afterGroupRotate = await items()
  assert.equal(afterGroupRotate.length, 1)
  assert.equal(afterGroupRotate[0].rotation, 90, '合并后的对桌可整件旋转')
  await item('A').click()
  const beforeGroupMirror = await items()
  await page.getByTestId('mirror-selection').click()
  const afterGroupMirror = await items()
  assert.equal(afterGroupMirror.length, 1)
  assert.equal(afterGroupMirror[0].mirrorX, true, '合并后的对桌可整件镜像')
  assert.equal(afterGroupMirror[0].manualGroupId, undefined)
  assert.equal(await page.getByTestId('canvas-furniture-overlaps').count(), 0)
  await undo.click()
  assert.deepEqual(await items(), beforeGroupMirror, '整件镜像一次撤销完整恢复')

  const customDesk = {
    ...furniture('CUSTOM-DESK', 'custom-staff-desk', 2400, 3600, 1320, 670), label: '自定义高桌', heightMm: 900,
    moduleSnapshot: { id: 'custom-staff-desk', custom: true, name: '自定义高桌', category: '职员桌', kind: 'desk',
      glyphTemplateId: 'desk-straight-desk-only', widthMm: 1320, depthMm: 670, heightMm: 900 },
  }
  await reset([zone, customDesk])
  await item(customDesk.id).click()
  await handle(`${customDesk.id}:pair-front`).click()
  current = await items()
  assert.equal(current.length, 2, '自定义直线桌扩展后保留两件原规格模块')
  assert.equal(new Set(current.map(entry => entry.manualUnitId)).size, 1)
  for (const entry of current) {
    assert.equal(entry.manualUnitKind, 'pair')
    assert.deepEqual([entry.furnitureTemplateId, entry.label, entry.w, entry.h, entry.heightMm],
      [customDesk.furnitureTemplateId, customDesk.label, customDesk.w, customDesk.h, customDesk.heightMm])
    assert.deepEqual(entry.moduleSnapshot, customDesk.moduleSnapshot)
  }
  await undo.click()
  assert.equal((await items()).length, 1)
  assert.deepEqual((await items())[0].moduleSnapshot, customDesk.moduleSnapshot)
  await redo.click()
  assert.deepEqual(await items(), current, '重做仍保持两件自定义桌和完整规格')

  await reset([zone, furniture('RESIZED-PAIR', 'desk-l-pair-desk-only', 2400, 3600, 1400, 2800)])
  await item('RESIZED-PAIR').click({ button: 'right' })
  const pairSize = page.getByTestId('furniture-size-dialog')
  await pairSize.getByLabel('深度 mm').fill('1600')
  await pairSize.getByRole('button', { name: '应用尺寸', exact: true }).click()
  await pairSize.waitFor({ state: 'hidden' })
  const resizedPair = (await items())[0]
  assert.deepEqual([resizedPair.w, resizedPair.h], [1400, 1600])
  const fill = await item('RESIZED-PAIR').locator('.manual-furniture-glyph path').evaluate(path =>
    [399, 401, 420].map(x => path.isPointInFill(new DOMPoint(x, 100))))
  assert.deepEqual(fill, [true, false, false], '图例的通长侧翼收窄到 400 mm')
  const placement = await page.evaluate(({ id, x, y }) => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const started = store.beginFurniturePlacement(id, 'cabinet-low', 250, 200, { wallMm: 0, gapMm: 0, aisleMm: 0 })
    const blocked = store.placeFurnitureAt(x + 399 + 125, y + 200)
    const accepted = store.placeFurnitureAt(x + 400 + 125, y + 200)
    return { started, blocked, accepted }
  }, { id: zone.id, x: resizedPair.x, y: resizedPair.y })
  assert.equal(placement.started, true)
  assert.match(placement.blocked, /占地重叠/, '柜体越过画出的侧翼边缘时拦截')
  assert.equal(placement.accepted, null, '柜体贴着图例边缘时可以放置')
  assert.equal((await items()).length, 2)
  assert.equal((await items()).find(entry => entry.id !== resizedPair.id).x, resizedPair.x + 400)

  await reset([zone, furniture('LP', 'desk-l-pair-desk-only', 2400, 3600, 1400, 2800)])
  const lPairGlyph = item('LP').locator('.manual-furniture-glyph')
  assert.equal(await lPairGlyph.locator('path').count(), 1, '职员L型对桌使用拼合轮廓')
  assert.equal(await lPairGlyph.locator('g[stroke-dasharray="70 55"] line').count(), 1, '职员L型对桌中间接缝为虚线')
  await item('LP').click()
  assert.ok(await handle('LP:pair-back').isVisible(), '职员L型对桌沿用职员L桌向上添加')
  assert.ok(await handle('LP:pair-front').isVisible(), '职员L型对桌沿用职员L桌向下添加')
  assert.ok(await handle('LP:row-left').isVisible(), '职员L型对桌可从左侧扩展')
  assert.ok(await handle('LP:row-right').isVisible(), '职员L型对桌可从右侧扩展')
  await handle('LP:row-right').click({ button: 'right' })
  await countInput.fill('2')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 3, '职员L型对桌右键填 2 新增 2 张续桌')
  assert.ok(current.every(entry => entry.furnitureTemplateId === 'desk-l-pair-desk-only' && entry.w === 1400 && entry.h === 2800))
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1, '职员L型对桌行只有一张主桌')
  assert.equal(current.filter(entry => entry.manualDeskRole === 'continuation').length, 2)

  await reset([zone, otherZone, furniture('A', 'desk-straight-desk-only', 2200, 3200, 1200, 600)])
  await item('A').click()
  await injectRecognitionTask()
  await handle('A:pair-back').click()
  const gate = page.getByTestId('recognition-gate-dialog')
  await gate.waitFor()
  assert.equal((await items()).length, 1, '识别门禁回答前不得扩展')
  assert.equal(await page.getByTestId('manual-growth-handle').count(), 0, '等待期间隐藏手柄，阻止快速连点')
  await page.getByTestId('recognition-gate-keep').click()
  assert.equal((await items()).length, 1, '保留识别时不写入')

  await handle('A:pair-back').click()
  await gate.waitFor()
  await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.designZoneId = 'OTHER'
  })
  await gate.waitFor({ state: 'hidden' })
  assert.equal((await items()).length, 1, '等待期间离开空间后，迟到放行不得写入')
  await reset([zone, furniture('A', 'desk-straight-desk-only', 2200, 3200, 1200, 600)])
  await item('A').click()
  await injectRecognitionTask()
  await handle('A:pair-back').click()
  await gate.waitFor()
  await page.getByTestId('recognition-gate-cancel').click()
  assert.equal((await items()).length, 1, '原空间确认取消识别后允许一次合并')
  assert.equal((await items())[0].furnitureTemplateId, 'desk-pair-desk-only', '门禁放行后直线桌合并为对桌模块')
  assert.equal(await gate.count(), 0)

  await reset([zone, furniture('L', 'desk-l', 2200, 2200, 1400, 1400)])
  await item('L').click()
  await handle('L:pair-back').click()
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 1, 'L 桌向上镜像添加直接合并为一张职员L型对桌')
  assert.equal(current[0].id, 'L')
  assert.equal(current[0].furnitureTemplateId, 'desk-l-pair')
  assert.equal(current[0].label, '职员L型对桌')
  assert.equal(current[0].w, 1400)
  assert.equal(current[0].h, 2800)
  assert.equal(current[0].y, 800)
  assert.equal(current[0].mirrorX, true)
  assert.equal(current[0].manualGroupId, undefined, 'L 桌合并出的独立对桌不带组角标')
  await item('L').click()
  for (const kind of ['pair-back', 'pair-front', 'row-left', 'row-right']) {
    assert.ok(await handle(`L:${kind}`).isVisible(), `合并后的职员L型对桌保留 ${kind} 扩展入口`)
  }
  const lTop = { ...furniture('L-TOP', 'desk-l', 2200, 800, 1400, 1400), rotation: 180, mirrorX: true }
  await reset([zone, furniture('L-BOTTOMP', 'desk-l', 2200, 2200, 1400, 1400), lTop])
  await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.moveFurnitureGroup(['L-TOP'], 'ROOM', 2200, 0)
    office.moveFurnitureGroup(['L-TOP'], 'ROOM', -2200, 0)
  })
  current = await items()
  assert.equal(current.length, 1, '移动 L 桌再贴回仍合并为职员L型对桌模块')
  assert.equal(current[0].id, 'L-BOTTOMP')
  assert.equal(current[0].furnitureTemplateId, 'desk-l-pair')
  assert.equal(current[0].w, 1400)
  assert.equal(current[0].h, 2800)

  await reset([zone, furniture('L-ROW', 'desk-l', 2200, 2200, 1400, 1400)])
  await item('L-ROW').click()
  await handle('L-ROW:row-right').click()
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 1, 'L 桌左右镜像添加直接合并为一张横向职员L型对桌')
  assert.equal(current[0].id, 'L-ROW')
  assert.equal(current[0].furnitureTemplateId, 'desk-l-pair')
  assert.equal(current[0].label, '职员L型对桌')
  assert.equal(current[0].w, 2800)
  assert.equal(current[0].h, 1400)
  const lRowGlyph = item('L-ROW').locator('.manual-furniture-glyph')
  assert.ok(await lRowGlyph.locator('path').count() >= 1, '横向职员L型对桌使用拼合轮廓')
  assert.equal(await lRowGlyph.locator('g[stroke-dasharray="70 55"] line').count(), 1, '横向职员L型对桌中间接缝为虚线')

  await reset([zone, furniture('L-BATCH-ROW', 'desk-l', 2200, 2200, 1400, 1400)])
  await item('L-BATCH-ROW').click()
  assert.equal(await handle('L-BATCH-ROW:row-right').getAttribute('title'), null, 'L 桌扩展加号不再显示提示浮层')
  await handle('L-BATCH-ROW:row-right').click()
  await countInput.fill('3')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 2, 'L 桌镜像批量填 3 后每两张合并为一张职员L型对桌')
  assert.ok(current.every(entry => entry.furnitureTemplateId === 'desk-l-pair' && entry.w === 2800 && entry.h === 1400))
  assert.deepEqual(current.map(entry => entry.x).sort((a, b) => a - b), [2200, 5000])
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1)
  assert.equal(current.filter(entry => entry.manualDeskRole === 'continuation').length, 1)
  assert.equal(await canvas.locator('[data-overlap="true"]').count(), 0)

  const pairRow = [
    { ...furniture('LP1', 'desk-l-pair-desk-only', 2200, 3000, 2800, 1400),
      manualGroupId: 'mg-pair-row', manualUnitId: 'mu-pair-1', manualUnitIndex: 0, manualUnitKind: 'single', manualPartIndex: 0, manualDeskRole: 'main' },
    { ...furniture('LP2', 'desk-l-pair-desk-only', 5000, 3000, 2800, 1400),
      manualGroupId: 'mg-pair-row', manualUnitId: 'mu-pair-2', manualUnitIndex: 1, manualUnitKind: 'single', manualPartIndex: 0,
      manualParentId: 'LP1', manualParentAnchorId: 'row-right', manualDeskRole: 'continuation' },
  ]
  await reset([zone, ...pairRow])
  await item('LP1').click()
  await page.getByText('已选 2 件模块').waitFor()
  await page.getByTestId('duplicate-selection').click()
  current = await items()
  assert.equal(current.length, 4, '两张横向职员L型对桌可整组批量复制')
  const pairCopies = current.filter(entry => !['LP1', 'LP2'].includes(entry.id))
  assert.equal(pairCopies.length, 2)
  assert.ok(pairCopies.every(entry => entry.furnitureTemplateId === 'desk-l-pair-desk-only' && entry.w === 2800 && entry.h === 1400))
  assert.equal(new Set(pairCopies.map(entry => entry.manualGroupId)).size, 1, '复制后的对桌组重建为独立组')
  assert.notEqual(pairCopies[0].manualGroupId, 'mg-pair-row')
  const pairCopyIds = new Set(pairCopies.map(entry => entry.id))
  assert.ok(pairCopies.every(entry => !entry.manualParentId || pairCopyIds.has(entry.manualParentId)), '复制后的父子关系重映射到新组')
  await undo.click()
  assert.equal((await items()).length, 2, '整组复制一次撤销')
  await item('LP1').click()
  await page.getByTestId('rotate-selection').click()
  current = await items()
  const rotatedPair1 = current.find(entry => entry.id === 'LP1'), rotatedPair2 = current.find(entry => entry.id === 'LP2')
  assert.equal(rotatedPair1.rotation, 90)
  assert.equal(rotatedPair2.rotation, 90)
  assert.deepEqual([rotatedPair1.x, rotatedPair1.y], [3600, 1600], '整组旋转绕共同中心刚体旋转')
  assert.deepEqual([rotatedPair2.x, rotatedPair2.y], [3600, 4400])
  assert.equal(rotatedPair2.manualParentId, 'LP1', '整组旋转保留续桌关系')
  assert.equal(rotatedPair2.manualDeskRole, 'continuation')
  await undo.click()
  await canvas.click({ position: { x: 20, y: 20 } })
  await item('LP1').click()
  await page.getByTestId('mirror-selection').click()
  current = await items()
  const mirroredPair1 = current.find(entry => entry.id === 'LP1'), mirroredPair2 = current.find(entry => entry.id === 'LP2')
  assert.deepEqual([mirroredPair1.x, mirroredPair2.x], [5000, 2200], '整组横向镜像同时翻转两张对桌的位置')
  assert.equal(mirroredPair1.mirrorX, true)
  assert.equal(mirroredPair2.mirrorX, true)
  assert.equal(mirroredPair1.manualDeskRole, 'main')
  assert.equal(mirroredPair2.manualDeskRole, 'continuation')
  assert.equal(mirroredPair2.manualParentId, 'LP1')

  await reset([zone, furniture('FOUR-TRANS', 'desk-four-hidden-desk-only', 2200, 4000, 2400, 1200)])
  await item('FOUR-TRANS').click()
  assert.equal(await handle('FOUR-TRANS:row-right').getAttribute('title'), null, '四人桌扩展加号不再显示提示浮层')
  await page.getByTestId('rotate-selection').click()
  assert.equal((await items())[0].rotation, 90, '职员四人桌可旋转')
  await undo.click()
  await item('FOUR-TRANS').click()
  await page.getByTestId('mirror-selection').click()
  assert.equal((await items())[0].mirrorX, true, '职员四人桌可镜像')
  await undo.click()
  await item('FOUR-TRANS').click()
  await page.getByTestId('duplicate-selection').click()
  current = await items()
  assert.equal(current.length, 2, '职员四人桌可复制')
  assert.ok(current.some(entry => entry.id !== 'FOUR-TRANS' && entry.furnitureTemplateId === 'desk-four-hidden-desk-only' && entry.w === 2400 && entry.h === 1200))
  const channelRotate = await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.objects = [
      { id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 5000, h: 4000, name: 'ROOM', zoneType: 'OPEN_OFFICE', reviewUnit: 'mm',
        reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry',
        polygon: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]],
        layoutPreferences: { channels: [{ id: 'NOTCH', orientation: 'horizontal', offsetMm: 1950, widthMm: 200, startMm: 1000, endMm: 1500 }] } },
      { id: 'CH-L', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-l', productId: '', label: 'CH-L',
        x: 1000, y: 1000, w: 1400, h: 1400, wingWidthMm: 550, rotation: 0, layoutConfirmed: true },
    ]
    const before = JSON.stringify(office.objects), revision = office.canvasRevision
    const result = office.rotateFurnitureGroup(['CH-L'], 'ROOM', 90)
    return { result, unchanged: JSON.stringify(office.objects) === before && office.canvasRevision === revision }
  })
  assert.match(channelRotate.result || '', /通道/, '旋转压占通道时明确拒绝')
  assert.equal(channelRotate.unchanged, true, '旋转压占通道不写入且不产生修订')

  const rotationPreviewDesks = [
    { item: furniture('ROTATE-STRAIGHT', 'desk-straight-desk-only', 2200, 3600, 1200, 600), key: 'ROTATE-STRAIGHT:row-right' },
    { item: furniture('ROTATE-L', 'desk-l', 2200, 3600, 1400, 1400), key: 'ROTATE-L:row-right' },
    { item: furniture('ROTATE-LPAIR', 'desk-l-pair-desk-only', 2200, 3600, 2800, 1400), key: 'ROTATE-LPAIR:row-right' },
    { item: furniture('ROTATE-Y', 'desk-y-desk-only', 4200, 3600, 2312, 2010), key: 'ROTATE-Y:y-arm:0' },
    { item: furniture('ROTATE-FOUR', 'desk-four-hidden-desk-only', 2200, 3600, 2400, 1200), key: 'ROTATE-FOUR:row-right' },
    { item: furniture('ROTATE-PAIR', 'desk-pair-desk-only', 2200, 3600, 1200, 1200), key: 'ROTATE-PAIR:row-right' },
  ]
  for (const entry of rotationPreviewDesks) {
    await reset([zone, entry.item])
    await item(entry.item.id).click()
    assert.ok(await handle(entry.key).isVisible(), `${entry.item.furnitureTemplateId} 选中后正常显示加号`)
    const rotateInput = page.getByLabel('家具旋转角度（度，顺时针为正）')
    await rotateInput.fill('30')
    assert.equal(await page.getByTestId('manual-growth-handle').count(), 0, `${entry.item.furnitureTemplateId} 旋转预览期间隐藏全部加号`)
    assert.equal((await items())[0].rotation, 0, `${entry.item.furnitureTemplateId} 预览期间不落库`)
    await rotateInput.evaluate(element => element.blur())
    await page.waitForFunction(id => {
      const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      return office.objects.find(object => object.id === id)?.rotation === 30
    }, entry.item.id)
    assert.ok(await page.getByTestId('manual-growth-handle').count() > 0, `${entry.item.furnitureTemplateId} 旋转确认后按新入口重新显示加号`)
  }

  await reset([zone, furniture('L-SAME', 'desk-l', 2200, 2200, 1400, 1400)])
  await item('L-SAME').click()
  await handle('L-SAME:row-right').click()
  assert.equal((await items()).length, 1, 'L 左键加号先选择组合方式，不立即新增')
  assert.equal(await page.getByTestId('manual-growth-mirror').isChecked(), true, '每次打开默认镜像组合')
  assert.equal(await page.getByText('L 桌组合扩展', { exact: true }).count(), 0, 'L 弹层不显示标题')
  assert.equal(await page.getByText('组合方式', { exact: true }).count(), 0, 'L 弹层不显示字段名')
  await page.setViewportSize({ width: 768, height: 900 })
  await page.getByTestId('manual-growth-editor').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => {
    const editor = document.querySelector('[data-testid="manual-growth-editor"]')?.getBoundingClientRect()
    return editor && editor.left >= 0 && editor.right <= 768 && editor.top >= 0 && editor.bottom <= 900
  }, null, { timeout: 5000 })
  const quantityBox = await countInput.boundingBox(), submitBox = await page.getByTestId('manual-growth-submit').boundingBox()
  const cancelBox = await page.getByRole('button', { name: '取消', exact: true }).boundingBox()
  assert.ok(quantityBox && submitBox && cancelBox
    && Math.abs(quantityBox.y + quantityBox.height / 2 - submitBox.y - submitBox.height / 2) < 2
    && Math.abs(quantityBox.y + quantityBox.height / 2 - cancelBox.y - cancelBox.height / 2) < 2,
  '数量、取消和新增按钮位于同一行')
  assert.equal(await page.getByText(/按完整对桌组新增|对桌方向一次只能形成一组/).count(), 0, '扩展弹层不再显示数量说明文字')
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/manual-desk-groups-l-combination.png', import.meta.url)), fullPage: true })
  await page.setViewportSize({ width: 1600, height: 1050 })
  await page.getByText('同向组合', { exact: true }).click()
  await countInput.fill('2')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 3, 'L 同向组合填 2 新增两张')
  assert.ok(current.every(entry => entry.rotation === 0 && !entry.mirrorX), '同向组合保持全部桌子的朝向')
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1)
  assert.equal(current.filter(entry => entry.manualDeskRole === 'continuation').length, 2, '同向侧接仍按共用桌腿分主续')
  const sameTerminal = current.find(entry => entry.x === Math.max(...current.map(item => item.x)))
  await handle(`${sameTerminal.id}:row-right`).click()
  assert.equal(await page.getByTestId('manual-growth-mirror').isChecked(), true, '同向操作后下次仍默认镜像')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 3, '同向行末尾切回镜像组合直接合并为对桌，不新增独立桌')
  const mirroredLPair = current.find(entry => entry.id === sameTerminal.id)
  assert.equal(mirroredLPair.furnitureTemplateId, 'desk-l-pair', '左右镜像 L 桌合并为横向职员L型对桌')
  assert.equal(mirroredLPair.label, '职员L型对桌')
  assert.equal(mirroredLPair.w, 2800)
  assert.equal(mirroredLPair.h, 1400)
  assert.equal(mirroredLPair.mirrorX, undefined)
  assert.equal(mirroredLPair.manualDeskRole, 'continuation', '合并后的对桌仍保持行内续桌角色')
  await handle(`${mirroredLPair.id}:row-right`).click()
  await page.getByText('同向组合', { exact: true }).click()
  await page.getByTestId('manual-growth-same').press('Escape')
  assert.equal(await page.getByTestId('manual-growth-editor').count(), 0, 'Esc 关闭组合弹层')
  assert.equal((await items()).length, 3, 'Esc 不新增家具')

  await reset([zone, furniture('L-PAIR-SAME', 'desk-l', 2200, 2200, 1400, 1400)])
  await item('L-PAIR-SAME').click()
  await handle('L-PAIR-SAME:pair-back').click()
  await page.getByText('同向组合', { exact: true }).click()
  await page.getByTestId('manual-growth-submit').click()
  const samePairChild = (await items()).find(entry => entry.id !== 'L-PAIR-SAME')
  assert.equal(samePairChild.rotation, 0, 'L 上下同向组合保持原角度')
  assert.equal(samePairChild.mirrorX, undefined, 'L 上下同向组合不强制翻转')

  await reset([zone, furniture('L-BATCH', 'desk-l', 2200, 2200, 1400, 1400)])
  await item('L-BATCH').click()
  await handle('L-BATCH:pair-front').click()
  await countInput.fill('2')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 3, 'L 对桌方向填 2 实际新增两张，不再限制为 1')
  assert.equal(current[1].manualUnitKind, 'pair')
  assert.equal(current[2].manualUnitKind, 'single')

  await reset([zone, furniture('L-SUBSET', 'desk-l', 2200, 2200, 1400, 1400)])
  await item('L-SUBSET').click()
  await handle('L-SUBSET:row-right').click()
  await page.getByText('同向组合', { exact: true }).click()
  await countInput.fill('2')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(await page.locator('[data-clearance-kind="group"]').count(), 0, '组合选中时不显示桌间距离')
  assert.ok(await page.locator('[data-clearance-kind="wall"]').count() > 0, '组合选中仍保留离墙尺寸')
  const stationary = current[1]
  await item(stationary.id).click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })
  const subsetBefore = await items()
  const subsetDragBox = await item('L-SUBSET').boundingBox()
  await page.mouse.move(subsetDragBox.x + subsetDragBox.width / 2, subsetDragBox.y + subsetDragBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(subsetDragBox.x + subsetDragBox.width / 2, subsetDragBox.y + subsetDragBox.height / 2 + 40, { steps: 8 })
  await page.mouse.up()
  const subsetAfter = await items()
  assert.equal(subsetAfter.find(entry => entry.id === stationary.id).x, stationary.x, '显式子集拖动不带动未选中的中间件 X')
  assert.equal(subsetAfter.find(entry => entry.id === stationary.id).y, stationary.y, '显式子集拖动不带动未选中的中间件 Y')
  for (const moved of subsetBefore.filter(entry => entry.id !== stationary.id)) {
    const after = subsetAfter.find(entry => entry.id === moved.id)
    assert.ok(Math.abs(after.x - moved.x) + Math.abs(after.y - moved.y) > 0, `选中的 ${moved.id} 应实际移动`)
  }
  await undo.click()
  await canvas.click({ position: { x: 20, y: 20 } })
  assert.equal(await page.locator('[data-clearance-kind="group"]').count(), 0, '未选中组合时也不自动显示桌间距离')

  await reset([zone, furniture('Y', 'desk-y-desk-only', 4200, 9000, 2312, 2010)])
  await item('Y').click()
  assert.equal(await page.getByTestId('manual-growth-handle').count(), 3, 'Y 桌三个臂各有加号')
  await handle('Y:y-arm:0').click()
  await page.getByTestId('manual-growth-submit').click()
  await handle('Y:y-arm:1').click()
  await page.getByTestId('manual-growth-submit').click()
  await handle('Y:y-arm:2').click()
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 4, '三个臂各独立添加一张对桌模块')
  assert.deepEqual(current.filter(entry => entry.id !== 'Y').map(entry => entry.manualParentAnchorId).sort(),
    ['y-arm-0', 'y-arm-1', 'y-arm-2'])
  assert.ok(current.filter(entry => entry.id !== 'Y').every(entry => entry.furnitureTemplateId === 'desk-pair-desk-only'))
  assert.ok(current.filter(entry => entry.id !== 'Y').every(entry => entry.w === 1200 && entry.h === 1200), 'Y 续桌使用 1200×1200 对桌比例')
  assert.ok(current.filter(entry => entry.id !== 'Y').every(entry => entry.manualUnitKind === 'single'))
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1)
  assert.equal(current.filter(entry => entry.manualDeskRole === 'continuation').length, 3, 'Y 连接链路全部按省下桌腿标为续桌')
  for (let index = 0; index < 6; index++) await page.getByRole('button', { name: '放大画布', exact: true }).click()
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/manual-desk-groups-wide.png', import.meta.url)), fullPage: true })
  await page.getByRole('button', { name: '适屏', exact: true }).click()
  const firstChain = current.find(entry => entry.id !== 'Y' && entry.manualParentAnchorId === 'y-arm-0')
  const chainTerminal = firstChain
  assert.equal(chainTerminal.label, '职员直线对桌', 'Y 臂续桌直接显示为职员直线对桌')
  await handle(`${chainTerminal.id}:y-chain`).click({ button: 'right' })
  for (const width of [1024, 768]) {
    await page.setViewportSize({ width, height: 900 })
    const editor = await page.getByTestId('manual-growth-editor').boundingBox()
    assert.ok(editor && editor.x >= 0 && editor.x + editor.width <= width, `数量弹层应在 ${width}px 视口内`)
    assert.ok(await countInput.isVisible())
    if (width === 768) await page.screenshot({ path: fileURLToPath(new URL('../test-results/manual-desk-groups-768.png', import.meta.url)), fullPage: true })
  }
  await page.setViewportSize({ width: 1600, height: 1050 })
  await countInput.fill('3')
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 7, 'Y 对桌末端填 3 新增三张对桌模块')
  const chain = current.filter(entry => entry.manualParentAnchorId === 'y-arm-0' || entry.manualParentAnchorId === 'y-chain' && entry.manualFlowAngle === firstChain.manualFlowAngle)
  assert.equal(Math.max(...chain.map(entry => entry.manualChainOrder || 0)), 4)
  assert.equal(chain.find(entry => entry.manualChainOrder === 4).manualUnitKind, 'single', '长串每张对桌独立成件')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal((await items()).length, 7, '刷新后保留 Y 组、链路和主续字段')
  assert.equal(new Set((await items()).map(entry => entry.manualGroupId)).size, 1)

  await reset([zone, furniture('Y-TYPE', 'desk-y-desk-only', 4200, 9000, 2312, 2010)])
  await item('Y-TYPE').click()
  await handle('Y-TYPE:y-arm:0').click()
  assert.ok(await page.getByTestId('manual-growth-straight').isVisible(), 'Y 弹层提供直线对桌')
  assert.ok(await page.getByTestId('manual-growth-y').isVisible(), 'Y 弹层提供 Y 型桌')
  assert.equal(await page.getByText('Y 接续扩展', { exact: true }).count(), 0, 'Y 弹层不显示标题')
  assert.equal(await page.getByText('添加桌型', { exact: true }).count(), 0, 'Y 弹层不显示字段名')
  assert.equal(await page.getByTestId('manual-growth-mirror').count(), 0, 'Y 不显示镜像/同向选择')
  await page.getByText('Y 型桌', { exact: true }).click()
  const selectedOptionStyle = await page.getByTestId('manual-growth-y').evaluate(element => {
    const style = getComputedStyle(element.parentElement)
    return { background: style.backgroundColor, color: style.color }
  })
  const submitBackground = await page.getByTestId('manual-growth-submit').evaluate(element => getComputedStyle(element).backgroundColor)
  assert.equal(selectedOptionStyle.background, submitBackground, '选中桌型使用主紫色背景')
  assert.equal(selectedOptionStyle.color, 'rgb(255, 255, 255)', '选中桌型使用白色文字')
  await countInput.fill('2')
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/manual-desk-groups-y-editor.png', import.meta.url)), fullPage: true })
  await page.getByTestId('manual-growth-submit').click()
  current = await items()
  assert.equal(current.length, 3, 'Y 臂填 2 新增两张 Y 桌')
  assert.ok(current.every(entry => entry.furnitureTemplateId === 'desk-y-desk-only'))
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1)
  const attachedY = current.find(entry => entry.id !== 'Y-TYPE' && entry.manualParentId === 'Y-TYPE')
  assert.equal(await handle(`${attachedY.id}:y-arm:0`).count(), 0, '新 Y 与父级相连的臂不再显示加号')
  assert.ok(await handle(`${attachedY.id}:y-arm:2`).isVisible(), '新 Y 剩余臂保持开放')
  for (let index = 0; index < 6; index++) await page.getByRole('button', { name: '放大画布', exact: true }).click()
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/manual-desk-groups-y-type.png', import.meta.url)), fullPage: true })
  await page.getByRole('button', { name: '适屏', exact: true }).click()

  await reset([zone, furniture('OLD', 'desk-screen-straight-desk-only', 2200, 2200, 1200, 600)])
  await item('OLD').click()
  assert.equal(await item('OLD').count(), 1, '隐藏目录后旧一字屏风实例仍可读')
  await reset([zone, furniture('OLD-L', 'desk-screen-l-desk-only', 2200, 2200, 1400, 1400)])
  await item('OLD-L').click()
  assert.ok(await handle('OLD-L:pair-back').isVisible(), '旧弧形屏风实例仍可使用新成组能力')

  await reset([zone])
  const placementResult = await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const started = office.beginFurniturePlacement('ROOM', 'desk-straight-desk-only', 1200, 600, { wallMm: 0, gapMm: 0, aisleMm: 0 })
    const first = office.placeFurnitureAt(3000, 3000)
    const second = office.placeFurnitureAt(4200, 3000)
    const third = office.placeFurnitureAt(5400, 3000)
    office.cancelFurniturePlacement()
    return { started, first, second, third }
  })
  assert.deepEqual(placementResult, { started: true, first: null, second: null, third: null }, JSON.stringify(await items()))
  current = await items()
  assert.equal(current.length, 3)
  assert.equal(new Set(current.map(entry => entry.manualGroupId)).size, 1, '目录连续贴边放置自动成组')
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1)
  assert.equal(current.filter(entry => entry.manualDeskRole === 'continuation').length, 2, '已有组继续贴边放置时，新桌也正确标为续桌')

  const lowerIds = current.map(entry => entry.id)
  await item(lowerIds[0]).click()
  for (const sourceId of lowerIds) await handle(`${sourceId}:pair-back`).click()
  current = await items()
  assert.equal(current.length, 3, '下排三张逐张点击上加号后各自合并为对桌模块')
  assert.ok(current.every(entry => entry.furnitureTemplateId === 'desk-pair-desk-only' && entry.w === 1200 && entry.h === 1200))
  assert.equal(current.filter(entry => entry.manualDeskRole === 'main').length, 1, '合并后的对桌侧接排只保留一个主桌')
  assert.equal(current.filter(entry => entry.manualDeskRole === 'continuation').length, 2, '另外两张自动标为续桌')
  for (let index = 0; index < 6; index++) await page.getByRole('button', { name: '放大画布', exact: true }).click()
  await page.mouse.move(900, 400)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(900, 850, { steps: 10 })
  await page.mouse.up({ button: 'middle' })
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/manual-desk-groups-matrix.png', import.meta.url)), fullPage: true })

  await reset([zone])
  const verticalPlacement = await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.beginFurniturePlacement('ROOM', 'desk-straight-desk-only', 1200, 600, { wallMm: 0, gapMm: 0, aisleMm: 0 })
    const first = office.placeFurnitureAt(3000, 3000)
    const second = office.placeFurnitureAt(3000, 3600)
    office.cancelFurniturePlacement()
    return { first, second }
  })
  assert.deepEqual(verticalPlacement, { first: null, second: null })
  current = await items()
  assert.equal(current.length, 1, '目录上下贴边放置合并为一张对桌模块')
  assert.equal(current[0].furnitureTemplateId, 'desk-pair-desk-only')
  assert.equal(current[0].label, '职员直线对桌')
  assert.equal(current[0].w, 1200)
  assert.equal(current[0].h, 1200)
  assert.equal(current[0].manualGroupId, undefined, '独立对桌上不带组角标')
  await item(current[0].id).click()
  assert.equal(await handle(`${current[0].id}:pair-front`).count(), 0, '对桌不提供上下对桌方向')
  assert.ok(await handle(`${current[0].id}:row-right`).isVisible(), '上下合并出的对桌可从左右扩展')

  const copyDesk = furniture('COPY', 'desk-straight-desk-only', 3000, 9000, 1200, 600)
  await reset([zone, copyDesk])
  await item(copyDesk.id).click()
  await handle('COPY:row-right').click()
  const sourceGroup = await items()
  const continuation = sourceGroup.find(entry => entry.manualDeskRole === 'continuation')
  await item(continuation.id).dblclick()
  await page.getByTestId('duplicate-selection').click()
  const toolbarCopy = (await items()).find(entry => !sourceGroup.some(source => source.id === entry.id))
  assert.ok(toolbarCopy)
  assert.deepEqual(Object.keys(toolbarCopy).filter(key => key.startsWith('manual')), [], '按钮只复制续桌时，新桌脱组')
  await undo.click()
  await item(continuation.id).dblclick()
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  const keyboardCopy = (await items()).find(entry => !sourceGroup.some(source => source.id === entry.id))
  assert.ok(keyboardCopy)
  assert.deepEqual(Object.keys(keyboardCopy).filter(key => key.startsWith('manual')), [], '快捷键只复制续桌时，新桌脱组')
  await undo.click()
  assert.deepEqual(await items(), sourceGroup, '两条复制入口均保留原组')

  async function dragSingleDesk(id, dx, dy) {
    await item(id).dblclick()
    const box = await item(id).boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 8 })
    await page.mouse.up()
  }
  await dragSingleDesk(continuation.id, 0, 70)
  const detachedStraight = (await items()).find(entry => entry.id === continuation.id)
  assert.notEqual(detachedStraight.y, continuation.y, '实际拖动续桌')
  assert.equal(detachedStraight.manualDeskRole, undefined)
  assert.equal(detachedStraight.manualParentId, undefined)
  await undo.click()
  assert.deepEqual(await items(), sourceGroup, '一次撤销还原位置、主续及父级')
  await redo.click()
  await page.reload({ waitUntil: 'networkidle' })
  assert.deepEqual((await items()).find(entry => entry.id === continuation.id), detachedStraight, '刷新保留续桌脱组结果')

  const mixedZone = {
    ...zone,
    layoutPreferences: { ...zone.layoutPreferences, objective: 'target-seats', targetSeats: 3, mixed: { spacing: { wallMm: 0, gapMm: 0, aisleMm: 0 } } },
  }
  const onlyY = { ...furniture('Y-MOVE', 'desk-y-desk-only', 4200, 9000, 2312, 2010), mixedBundleId: 'mixed:workstation:0', layoutConfirmed: false }
  await reset([mixedZone, onlyY])
  const confirmation = await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const preferences = office.zones.find(entry => entry.id === 'ROOM').layoutPreferences
    const threeSeats = office.confirmLayout('ROOM')
    preferences.targetSeats = 4
    const fourSeats = office.layoutConfirmProblem('ROOM')
    preferences.objective = 'fixed-quantity'
    preferences.fixedQuantity = 1
    const oneUnit = office.layoutConfirmProblem('ROOM')
    preferences.fixedQuantity = 2
    const twoUnits = office.layoutConfirmProblem('ROOM')
    return { threeSeats, fourSeats, oneUnit, twoUnits }
  })
  assert.deepEqual(confirmation, {
    threeSeats: true, fourSeats: '目标 4 人，当前仅 3 个办公工位',
    oneUnit: null, twoUnits: '目标 2 套，当前仅 1 套',
  })
  await item(onlyY.id).click()
  await handle('Y-MOVE:y-arm:0').click()
  await page.getByText('Y 型桌', { exact: true }).click()
  await page.getByTestId('manual-growth-submit').click()
  const attached = (await items()).find(entry => entry.id !== onlyY.id)
  assert.equal(attached.manualParentId, onlyY.id)
  assert.equal(await handle('Y-MOVE:y-arm:0').count(), 0)
  const attachedBox = await item(attached.id).boundingBox()
  await dragSingleDesk(attached.id, attachedBox.width * 1.4, 0)
  await page.reload({ waitUntil: 'networkidle' })
  const detachedY = (await items()).find(entry => entry.id === attached.id)
  assert.notEqual(detachedY.x, attached.x, '实际拖动子 Y 桌')
  assert.equal(detachedY.manualParentId, undefined)
  await item(onlyY.id).click()
  assert.ok(await handle('Y-MOVE:y-arm:0').isVisible(), '拖离子桌并刷新后，父桌空出的臂重新显示加号')

  const productViewDesks = [
    { item: furniture('PRODUCT-STRAIGHT', 'desk-straight-desk-only', 2200, 3200, 1200, 600), key: 'PRODUCT-STRAIGHT:row-right', additions: 1 },
    { item: furniture('PRODUCT-ARC', 'desk-screen-l-desk-only', 2200, 3200, 1400, 1400), key: 'PRODUCT-ARC:row-right', additions: 1 },
    { item: furniture('PRODUCT-L', 'desk-l-desk-only', 2200, 3200, 1400, 1400), key: 'PRODUCT-L:row-right', additions: 0 },
    { item: furniture('PRODUCT-Y', 'desk-y-desk-only', 4200, 6000, 2312, 2010), key: 'PRODUCT-Y:y-arm:0', additions: 1 },
  ]
  for (const entry of productViewDesks) {
    const chair = furniture('PRODUCT-CHAIR', 'chair-office', 700, 700, 500, 500)
    const selectedItem = {
      ...entry.item,
      productId: 'SELECTED-PRODUCT',
      productSelection: { product: { id: 'SELECTED-PRODUCT' }, cartLineId: 'SELECTED-LINE', sourceCanvasRevision: 1 },
    }
    await reset([zone, selectedItem, chair], true)
    await page.getByTestId('product-scheme').waitFor()
    await item(entry.item.id).click()
    assert.equal(await page.getByTestId('manual-growth-handle').count(), 0, `${entry.item.furnitureTemplateId} 已选品后不显示扩展手柄`)

    await reset([zone, entry.item, chair], true)
    await page.getByTestId('product-scheme').waitFor()
    await item(entry.item.id).click()
    assert.ok(await handle(entry.key).isVisible(), `${entry.item.furnitureTemplateId} 未选品时在选品页且房间有椅子也显示加号`)
    if (entry.item.id === 'PRODUCT-STRAIGHT') await page.screenshot({ path: fileURLToPath(new URL('../test-results/manual-desk-product-selection-growth.png', import.meta.url)), fullPage: true })
    await handle(entry.key).click()
    if (await page.getByTestId('manual-growth-editor').count()) await page.getByTestId('manual-growth-submit').click()
    const expected = 2 + entry.additions
    await page.waitForFunction(count => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      .objects.filter(object => object.kind === 'furniture').length === count, expected)
    current = await items()
    assert.equal(current.length, expected)
    assert.ok(current.some(object => object.id === 'PRODUCT-CHAIR'), '扩展不会删除独立椅子')
    assert.ok(current.filter(object => object.id !== 'PRODUCT-CHAIR').every(object => object.layoutConfirmed === false), '新增后桌椅排版回到待确认')
    assert.ok(await page.getByTestId('manual-growth-handle').count() > 0, `${entry.item.furnitureTemplateId} 新增后仍可继续扩展`)
    assert.equal(new URL(page.url()).searchParams.get('view'), 'products', '扩展期间停留在确认选品视图')
  }

  assert.deepEqual(errors, [], '画布运行无未捕获异常')
  console.log('PASS: manual desk catalog, symmetric pairs, group transforms, Y growth, detached seams after reload, partial and group copies, mixed layout confirmation, legacy instances, all four desk types hiding growth after selection and growing before selection in product view with unrelated chairs')
} finally {
  await browser?.close()
  app.kill()
}
