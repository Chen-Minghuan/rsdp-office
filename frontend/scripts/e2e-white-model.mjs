import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 3D 白模交互 UI 回归（RENDER-004）：独立端口 + 模拟 API，测试结束关闭测试服务。
// 商品绑定走真实服务端链路形状（module-recommendations / module-products mock），不再直接改 productId。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
let browser
try {
  let up = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { up = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(up, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })

  const P1 = { id: 'P1', rspuId: 'R1', variantId: 'V1', widthMm: 1200, depthMm: 550, heightMm: 750, widthCm: 120, depthCm: 55, name: '行政桌 1200', desc: '', variant: '暖白 / 钢脚', price: 1999, kind: 'desk' }
  const candidate = { product: P1, tier: 'CLOSE', fitRatio: 0.96, relevanceScore: 94.4, matchReason: '同品类 · 商品名称或规格名', rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 50 }
  const local = { ...P1, id: 'OFFICE-LOCAL-LOCAL-V1', rspuId: 'OFFICE-LOCAL-L1', variantId: 'LOCAL-V1', name: '本地行政桌 1200', price: 0 }
  const localCandidate = { ...candidate, product: local }
  let hasConfirmedReplacement = false

  let page
  const renderSubmissions = []
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects') return respond([{
      projectId: 'OFFICE-PROJECT-001', name: '白模测试项目',
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
    }])
    if (path === '/api/v1/office/products') return respond([P1, local])
    if (path === '/api/v1/products/R1/local-replacements') {
      return respond(hasConfirmedReplacement ? [{ localProductId: 'L1', localVariantId: 'LOCAL-V1' }] : [])
    }
    if (path.endsWith('/render-previews/models')) return respond({ defaultModel: 'qwen-image-3.0', models: ['qwen-image-3.0'] })
    if (path.endsWith('/render-previews') && request.method() === 'POST') {
      const body = request.postDataJSON()
      renderSubmissions.push(body)
      return respond({ previewId: 'RPRE-WM-' + renderSubmissions.length, zoneId: body.zoneId, zoneName: '白模测试区', canvasRevision: body.canvasRevision,
        purpose: 'CONCEPT_PREVIEW', model: 'qwen-image-3.0', style: body.style, view: body.view, instructions: body.instructions,
        snapshot: body.expectedSnapshot, status: 'PENDING', stale: false, sourceType: 'spaceGuide',
        createdAt: new Date().toISOString() })
    }
    if (path.includes('/render-previews/RPRE-WM-')) {
      const id = path.split('/').pop()
      const index = Number(id.replace('RPRE-WM-', '')) - 1
      return respond(renderSubmissions[index] ? { previewId: id, zoneId: 'Z1', zoneName: '白模测试区', canvasRevision: 3, purpose: 'CONCEPT_PREVIEW', model: 'qwen-image-3.0',
        style: renderSubmissions[index].style, view: renderSubmissions[index].view, instructions: '', snapshot: renderSubmissions[index].expectedSnapshot,
        status: 'PENDING', stale: false, sourceType: 'spaceGuide', createdAt: new Date().toISOString() } : null)
    }
    if (path.endsWith('/module-recommendations') && request.method() === 'POST') {
      const body = request.postDataJSON()
      return respond({ moduleId: body.moduleId, zoneId: body.zoneId, canvasRevision: body.canvasRevision,
        widthMm: 1200, depthMm: 600, targetCategory: '办公桌', sameModuleCount: 1, missingDimensions: 0,
        eligibleVariantCount: hasConfirmedReplacement ? 2 : 1, candidates: hasConfirmedReplacement ? [candidate, localCandidate] : [candidate] })
    }
    if (path.endsWith('/module-products') && request.method() === 'POST') {
      const body = request.postDataJSON()
      const match = body.productId === local.id ? localCandidate : candidate
      // 模拟服务端：基于当前已保存画布写回 productId + productSelection，并同步清单
      const state = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001') || '{}'))
      const objects = (state.objects || []).map(o => o.id === body.moduleId
        ? { ...o, productId: body.productId, productSelection: { product: match.product, tier: 'CLOSE', fitRatio: 0.96, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 50, cartLineId: 'L1', sourceCanvasRevision: body.canvasRevision } }
        : o)
      return respond({ canvas: { objects, files: state.files || [], revision: (body.canvasRevision || 0) + 1 },
        cartItems: [{ lineId: 'L1', projectId: 'OFFICE-PROJECT-001', zoneId: body.zoneId, zoneName: '白模测试区', productId: body.productId, qty: 1 }],
        match })
    }
    if (path.endsWith('/canvas') && request.method() === 'PUT') return respond(request.postDataJSON())
    return respond(path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : [])
  })
  page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  await page.goto(baseUrl + '/canvas?floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  const initialCanvas = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001') || '{}')
    state.objects = [
      { id: 'Z1', kind: 'zone', name: '白模测试区', x: 0, y: 0, w: 6000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' },
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
        obstacles: [{ obstacleId: 'OB1', kind: 'COLUMN', spaceId: 'Z1', geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[4500, -100], [4900, -100], [4900, -500], [4500, -500]], holes: [] }, excludesFloorArea: true }],
        facilities: [{ facilityId: 'F1', kind: 'POWER_OUTLET', spaceId: 'Z1', shape: 'point', pointsMm: [[500, -3500]], visible: true }] },
      { id: 'A', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'desk-straight', label: '职员桌 A', x: 400, y: 400, w: 1200, h: 600, rotation: 0, productId: '', layoutConfirmed: true },
      { id: 'B', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'chair-office', label: '椅子 B', x: 2600, y: 400, w: 650, h: 650, rotation: 0, productId: '', layoutConfirmed: true },
      // L 型屏风卡位 90°：回归 3D 朝向与 2D 一致（rotation.y 符号错误曾使 90/270° 家具镜像反转）
      { id: 'L90', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'desk-screen-l', label: '卡位 L90', x: 4200, y: 2200, w: 1400, h: 1400, rotation: 90, productId: '', layoutConfirmed: true },
    ]
    state.canvasRevision = 3; state.canvasMode = 'design'; state.designZoneId = 'Z1'; state.cart = []; state.floorPlan = null; state.spaceTemplate = null
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(state))
    return state
  })
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=Z1&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })

  await page.getByRole('button', { name: '3D 白模', exact: true }).click()
  const dialog = page.getByTestId('white-model-preview')
  await dialog.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.ready === 'true', undefined, { timeout: 15000 })
  assert.equal(await dialog.getAttribute('data-furniture'), '3')
  assert.equal(await dialog.getAttribute('data-obstacles'), '1')
  assert.equal(await dialog.getAttribute('data-facilities'), '1')
  assert.equal(await dialog.getAttribute('data-walls'), '4')
  assert.equal(await dialog.getAttribute('data-default-seats'), '2', '工位默认带一把配套办公椅')


  const readObject = id => page.evaluate(oid => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects.find(o => o.id === oid), id)
  const project = target => page.evaluate(t => window.__whiteModelProject(t), target)

  // 朝向回归：90° L 卡位的 3D 配椅投影应与 2D 约定的座位世界坐标一致（仅差 450mm 抬升投影位移）
  const seatCenter = await project('seat:L90')
  assert.ok(seatCenter, 'L90 的配椅已渲染')
  // rotation=90：offset = R(90)·(357-700, 1025-700) = (-325, -343) → 座位世界 = 占地中心 + (-325, -343)
  const seatExpected2 = await project('point:' + (4200 + 700 - 325) + ',' + (2200 + 700 - 343))
  assert.ok(seatExpected2, '2D 约定座位点可投影')
  const seatDrift = Math.hypot(seatCenter.x - seatExpected2.x, seatCenter.y - seatExpected2.y)
  // 反假设：rotation.y 取反时座位应在中心 + (325, 343)；两种假设相距 ≈945mm，远大于抬升位移
  const seatNegated = await project('point:' + (4200 + 700 + 325) + ',' + (2200 + 700 + 343))
  const seatDriftNegated = Math.hypot(seatCenter.x - seatNegated.x, seatCenter.y - seatNegated.y)
  assert.ok(seatDrift < 40 && seatDrift * 2 < seatDriftNegated,
    `90° L 卡位配椅应与 2D 座位位置一致（对 2D 偏差 ${seatDrift.toFixed(1)}px / 对反向假设偏差 ${seatDriftNegated.toFixed(1)}px）`)

  // 3D 场景点选：命中家具实例；点空白取消选中
  const centerA = await project('A')
  assert.ok(centerA, '投影钩子应返回屏幕坐标')
  await page.mouse.click(centerA.x, centerA.y)
  assert.equal(await dialog.getAttribute('data-selected'), 'A', '点击家具应选中实例')
  const pairedChair = await project('seat:A')
  assert.ok(pairedChair, '默认配椅已在 3D 中渲染')
  await page.mouse.click(pairedChair.x, pairedChair.y)
  assert.equal(await dialog.getAttribute('data-selected'), 'A', '点击配椅仍选中同一工位')
  await page.getByTestId('white-model-paired-seat').waitFor()
  await page.getByTestId('white-model-unbound').waitFor()
  const emptySpot = await project('point:5900,2500')
  await page.mouse.click(emptySpot.x, emptySpot.y)
  assert.equal(await dialog.getAttribute('data-selected'), null, '点击空白应取消选中')
  const unselectedA = await readObject('A')
  await page.keyboard.press('ArrowRight')
  assert.deepEqual(await readObject('A'), unselectedA, '未选家具时方向键不修改数据')

  // 列表选择 + 替换商品（真实服务端链路 mock）：布局几何不变，写回 productId + productSelection
  await page.getByTestId('white-model-select-A').click()
  await page.getByTestId('white-model-product-change').click()
  const productDialog = page.getByTestId('white-model-product-dialog')
  await productDialog.waitFor()
  await productDialog.getByText('适配度 94.4 / 100 · 同品类 · 商品名称或规格名').waitFor().catch(async error => {
    throw new Error(`白模商品推荐未显示预期候选；弹窗内容：${await productDialog.innerText()}`, { cause: error })
  })
  await page.getByTestId('white-model-product-option-P1').click()
  await productDialog.getByRole('button', { name: '绑定该商品' }).click()
  await page.getByTestId('white-model-notice').waitFor()
  const boundA = await readObject('A')
  assert.equal(boundA.productId, 'P1', '应写回真实商品绑定')
  assert.equal(boundA.productSelection?.cartLineId, 'L1', '应写入服务端选品快照')
  assert.deepEqual([boundA.w, boundA.h], [1200, 600], '绑定商品不得改变布局占地')
  assert.equal(await page.getByTestId('white-model-product-name').textContent(), '行政桌 1200', '属性面板应展示真实商品名')

  hasConfirmedReplacement = true
  await page.getByTestId('white-model-product-change').click()
  await productDialog.getByRole('button', { name: '查看已确认的本地同款规格' }).click()
  await productDialog.getByText('本地行政桌 1200', { exact: true }).waitFor()
  await productDialog.getByRole('button', { name: '绑定该商品' }).click()
  await productDialog.waitFor({ state: 'detached' })
  const localA = await readObject('A')
  assert.equal(localA.productId, 'OFFICE-LOCAL-LOCAL-V1')
  assert.deepEqual([localA.w, localA.h], [1200, 600])
  hasConfirmedReplacement = false

  // 旋转写回同一份设计几何（带校验的 rotateFurnitureGroup），确认状态失效
  const chairBeforeRotate = await project('seat:A')
  await page.getByTestId('white-model-rotate').click()
  assert.equal((await readObject('A')).rotation, 90, '旋转应写回设计几何')
  assert.equal((await readObject('A')).layoutConfirmed, false, '旋转后确认状态应失效')
  assert.notDeepEqual(await project('seat:A'), chairBeforeRotate, '配椅随同一工位旋转')

  // 替换模块：复用 store.replaceFurnitureModule（保留 ID/中心/旋转，清除旧选品）
  const beforeReplace = await readObject('A')
  await page.getByTestId('white-model-template').selectOption('desk-manager-desk-only')
  const replacedA = await readObject('A')
  assert.equal(replacedA.id, beforeReplace.id, '替换模块应保留家具 ID')
  assert.deepEqual(
    [replacedA.x + replacedA.w / 2, replacedA.y + replacedA.h / 2],
    [beforeReplace.x + beforeReplace.w / 2, beforeReplace.y + beforeReplace.h / 2],
    '替换模块应保持家具中心位置',
  )
  assert.equal(replacedA.rotation, beforeReplace.rotation, '替换模块应保持家具朝向')
  assert.deepEqual([replacedA.w, replacedA.h], [1400, 600], '替换模块应同步宽深')
  assert.equal(replacedA.furnitureTemplateId, 'desk-manager-desk-only')
  assert.equal(replacedA.productId, '', '替换模块应清除旧商品绑定')
  assert.equal(await project('seat:A'), null, '替换为单桌模块后不再生成默认配椅')

  // 拖动到与其他家具重叠的位置：硬校验拒绝并回退
  const badDragStart = await project('A')
  const ontoB = await project('point:2925,725')
  await page.mouse.move(badDragStart.x, badDragStart.y)
  await page.mouse.down()
  await page.mouse.move(ontoB.x, ontoB.y, { steps: 12 })
  await page.mouse.up()
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-notice"]')?.textContent?.includes('未移动'))
  assert.deepEqual([(await readObject('A')).x, (await readObject('A')).y], [300, 400], '拒绝后应保持原位置')

  // 拖动到合法位置：写回并同步 2D
  const goodTarget = await project('point:2000,1500')
  const dragStart = await project('A')
  await page.mouse.move(dragStart.x, dragStart.y)
  await page.mouse.down()
  await page.mouse.move(goodTarget.x, goodTarget.y, { steps: 12 })
  await page.mouse.up()
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-notice"]')?.textContent?.includes('已移动'))
  const movedA = await readObject('A')
  // 拖动越过阈值前 OrbitControls 会响应首个位移事件，相机轻微旋转导致落点偏移；容差 300mm
  assert.ok(Math.abs(movedA.x - 1300) <= 300 && Math.abs(movedA.y - 1200) <= 300, `拖动落点应接近 (1300,1200)，实际 (${movedA.x},${movedA.y})`)
  assert.equal(await dialog.getAttribute('data-selected'), 'A', '拖动后应保持选中')

  // 键盘微调：视角方向、三档毫米步长、连续按键、撤销、碰撞与控件隔离。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.furnitureForZone('Z1').forEach(item => { item.layoutConfirmed = true })
    store.saveLocal()
  })
  await page.getByTestId('white-model-select-A').click()
  await page.getByTestId('white-model-keyboard-help').waitFor()
  const keyboardOrigin = await readObject('A')
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const beforeRight = await project('A')
  await page.keyboard.press('ArrowRight')
  const nudged = await readObject('A'), afterRight = await project('A')
  assert.ok(Math.abs(distance(nudged, keyboardOrigin) - 10) < 0.02, '普通方向键移动 10mm')
  assert.ok(afterRight.x > beforeRight.x, '向右键对应当前画面向右')
  assert.equal(await project('seat:A'), null, '单桌模块键盘移动不生成默认配椅')
  assert.equal(nudged.layoutConfirmed, false, '键盘移动使当前空间排版确认失效')
  assert.equal((await readObject('B')).layoutConfirmed, false)
  await page.keyboard.press('Control+z')
  assert.deepEqual(await readObject('A'), keyboardOrigin, 'Ctrl+Z 恢复几何及确认状态')
  for (const [key, step] of [['Shift+ArrowUp', 100], ['Alt+ArrowLeft', 1]]) {
    await page.keyboard.press(key)
    assert.ok(Math.abs(distance(await readObject('A'), keyboardOrigin) - step) < 0.02, `${key} 步长 ${step}mm`)
    await page.keyboard.press('Meta+z')
    assert.deepEqual(await readObject('A'), keyboardOrigin, '⌘+Z 撤销并同步保存')
  }
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('ArrowRight')
  await page.keyboard.up('ArrowRight')
  assert.ok(Math.abs(distance(await readObject('A'), keyboardOrigin) - 30) < 0.03, '长按重复按键连续移动')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z')
  assert.deepEqual(await readObject('A'), keyboardOrigin)
  await page.getByTestId('white-model-template').dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true })
  assert.deepEqual(await readObject('A'), keyboardOrigin, '输入控件内方向键不移动家具')
  await page.getByTestId('white-model-product-change').click()
  await productDialog.waitFor()
  await page.keyboard.press('ArrowRight')
  assert.deepEqual(await readObject('A'), keyboardOrigin, '商品弹窗打开时不移动家具')
  await page.getByRole('button', { name: '关闭替换商品', exact: true }).click()
  await page.getByTestId('white-model-select-A').click()
  let keyboardBlocked = false
  for (let i = 0; i < 40; i++) {
    const before = await readObject('A')
    await page.keyboard.press('Shift+ArrowLeft')
    const after = await readObject('A')
    if (after.x === before.x && after.y === before.y) {
      assert.match(await page.getByTestId('white-model-notice').textContent(), /未移动.*(超出|重叠|占用)/)
      keyboardBlocked = true
      break
    }
  }
  assert.ok(keyboardBlocked, '键盘无法越界或穿过已有家具/禁放区')
  assert.equal(await dialog.getAttribute('data-selected'), 'A', '连续移动保持实例选中')

  // 产品上锁：3D 方向键与拖动均不能移动已锁家具，解锁后恢复可移动。
  const lockedOrigin = await readObject('A')
  const setLocked = locked => page.evaluate(flag => {
    const canvasKey = Object.keys(localStorage).find(key => key.startsWith('rsdp-office-v01:'))
    const suffix = canvasKey ? canvasKey.slice('rsdp-office-v01'.length) : ''
    const lockKey = 'rsdp-office-furniture-product-locks' + suffix
    if (flag) localStorage.setItem(lockKey, JSON.stringify({ version: 1, zones: { Z1: ['A'] } }))
    else localStorage.removeItem(lockKey)
  }, locked)
  await setLocked(true)
  await page.keyboard.press('ArrowRight')
  assert.deepEqual(await readObject('A'), lockedOrigin, '锁定家具方向键不移动')
  assert.match(await page.getByTestId('white-model-notice').textContent(), /已上锁/)
  const lockedDragStart = await project('A')
  await page.mouse.move(lockedDragStart.x, lockedDragStart.y)
  await page.mouse.down()
  await page.mouse.move(lockedDragStart.x + 60, lockedDragStart.y + 40, { steps: 8 })
  await page.mouse.up()
  assert.deepEqual(await readObject('A'), lockedOrigin, '锁定家具 3D 拖动不移动')
  assert.match(await page.getByTestId('white-model-notice').textContent(), /已上锁/)
  await setLocked(false)
  await page.keyboard.press('ArrowRight')
  const unlockedMoved = await readObject('A')
  assert.ok(Math.abs(distance(unlockedMoved, lockedOrigin) - 10) < 0.02, '解锁后方向键恢复移动 10mm')
  await page.keyboard.press('Control+z')
  assert.deepEqual(await readObject('A'), lockedOrigin, '撤销恢复解锁后的移动')

  // 统一排版的 16 张同规格职员桌只显示一行，场景实例和逐件属性仍保留。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const door = (id, x, y, signX, signY) => ({ obstacleId: id, kind: 'DOOR_CLEARANCE', spaceId: 'GROUP',
      geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', holes: [], outer: [[x, y], ...Array.from({ length: 17 }, (_, i) => [x + signX * 1000 * Math.cos(i * Math.PI / 32), y + signY * 1000 * Math.sin(i * Math.PI / 32)])] }, excludesFloorArea: false, source: 'MANUAL' })
    store.objects.push({ id: 'GROUP', kind: 'zone', name: '统一工位测试区', x: 8000, y: 0, w: 12000, h: 8000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[8000, 0], [20000, 0], [20000, 8000], [8000, 8000]], obstacles: [
      { obstacleId: 'GW1', kind: 'WINDOW', spaceId: 'GROUP', geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[10000, 0.5], [12800, 0.5], [12800, -0.5], [10000, -0.5]], holes: [] }, excludesFloorArea: false },
      { obstacleId: 'GW2', kind: 'WINDOW', spaceId: 'GROUP', geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[7999.5, -1500], [7999.5, -4300], [8000.5, -4300], [8000.5, -1500]], holes: [] }, excludesFloorArea: false },
      door('GD1', 16800, 0, 1, -1), door('GD2', 20000, -5000, -1, -1),
    ], facilities: [] })
    for (let i = 0; i < 16; i++) store.objects.push({ id: `G${i}`, kind: 'furniture', zoneId: 'GROUP', furnitureTemplateId: 'desk-straight', label: '职员直线桌', x: 8500 + i % 4 * 2000, y: 700 + Math.floor(i / 4) * 1700, w: 1200, h: 600, rotation: i % 2 * 180, productId: '', layoutGroupId: 'auto:GROUP', layoutRole: 'primary' })
    store.enterDesign('GROUP')
  })
  await page.waitForURL(/zoneId=GROUP/)
  await page.getByRole('button', { name: '3D 白模', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.ready === 'true', undefined, { timeout: 15000 })
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.furniture === '16')
  assert.equal(await dialog.getAttribute('data-default-seats'), '16', '16 个工位默认都有办公椅')
  assert.equal(await dialog.getAttribute('data-windows'), '2', '横竖墙窗均生成立体窗')
  assert.equal(await dialog.getAttribute('data-doors'), '2', '横竖墙的门洞生成门框与开启门扇')
  assert.equal(await dialog.getAttribute('data-openings'), '4', '两个窗洞与两个落地门洞')
  const windowSnapshot = await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.find(z => z.id === 'GROUP').obstacles))
  const groupRow = page.getByTestId('white-model-furniture-row')
  assert.equal(await groupRow.count(), 1, '16 张职员桌只显示一行')
  assert.match(await groupRow.innerText(), /职员直线桌.*1200×600mm.*16 件/)
  const groupSnapshot = await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furnitureForZone('GROUP')))
  await page.getByTestId('white-model-select-G0').click()
  assert.equal(await dialog.getAttribute('data-selected'), 'G0')
  const lastDesk = await project('G15')
  await page.mouse.click(lastDesk.x, lastDesk.y)
  assert.equal(await dialog.getAttribute('data-selected'), 'G15', '场景中仍可选中组内其他实例')
  assert.equal(await groupRow.getByRole('button').getAttribute('aria-pressed'), 'true', '组内实例点选映射到同一列表行')
  await groupRow.getByRole('button').click()
  assert.equal(await dialog.getAttribute('data-selected'), 'G15', '点击已选行保持实际选中实例')
  assert.equal(await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furnitureForZone('GROUP'))), groupSnapshot, '分组合并展示与选择不修改家具数据')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const last = store.objects.find(item => item.id === 'G15')
    last.productId = 'P1'
    last.layoutGroupId = 'another-layout'
  })
  assert.equal(await groupRow.count(), 1, '商品绑定和排版来源不同不应拆分同规格职员桌')
  assert.match(await groupRow.innerText(), /16 件/)
  assert.equal(await dialog.getAttribute('data-selected'), 'G15')
  assert.equal(await page.getByTestId('white-model-product-name').textContent(), '行政桌 1200', '合并后属性继续对应实际选中实例的商品')
  await page.screenshot({ path: '/tmp/rsdp-grouped-staff-desks.png', animations: 'disabled' })
  await page.screenshot({ path: '/tmp/rsdp-real-window-model.png', animations: 'disabled' })
  await page.screenshot({ path: '/tmp/rsdp-real-door-model.png', animations: 'disabled' })
  await page.screenshot({ path: '/tmp/rsdp-workstation-table-chairs.png', animations: 'disabled' })
  assert.equal(await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.find(z => z.id === 'GROUP').obstacles)), windowSnapshot, '渲染窗洞不改 2D 标注数据')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(item => item.id === 'G1').w = 1400
    store.objects.find(item => item.id === 'G2').productId = 'P1'
    store.objects.push({ id: 'GC1', kind: 'furniture', zoneId: 'GROUP', furnitureTemplateId: 'chair-office', label: '独立椅子', x: 18000, y: 500, w: 650, h: 650, rotation: 0, productId: '' }, { id: 'GC2', kind: 'furniture', zoneId: 'GROUP', furnitureTemplateId: 'chair-office', label: '独立椅子', x: 18000, y: 2000, w: 650, h: 650, rotation: 0, productId: '' })
  })
  assert.equal(await groupRow.count(), 4, '只按不同模块规格拆分职员桌，普通家具逐件保留')
  assert.equal(await groupRow.filter({ hasText: '15 件' }).count(), 1)
  assert.equal(await dialog.getAttribute('data-furniture'), '18', '聚合不减少场景实例数')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.push({ id: 'PAIRED-EXISTING', kind: 'furniture', zoneId: 'GROUP', furnitureTemplateId: 'chair-office', label: '已有配套办公椅', x: 8643, y: 1325, w: 650, h: 650, rotation: 0 })
  })
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.defaultSeats === '15')
  assert.equal(await project('seat:G0'), null, '已有独立配椅时不叠加默认配椅')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.id !== 'PAIRED-EXISTING')
  })

  // 从低视角检查整圈墙顶与窗洞，避免俯视图掩盖高低墙接缝。
  await page.mouse.move(1100, 250)
  await page.mouse.down()
  await page.mouse.move(1100, 145, { steps: 12 })
  await page.mouse.up()
  await page.mouse.move(1200, 100)
  await page.waitForTimeout(800) // OrbitControls 阻尼结束后留图
  await page.screenshot({ path: '/tmp/rsdp-uniform-wall-height.png', animations: 'disabled' })
  await page.screenshot({ path: '/tmp/rsdp-door-low-angle.png', animations: 'disabled' })

  // AI 入口与工具栏一致，按保存的排版自动构图。
  await page.getByRole('button', { name: 'AI 概念效果图' }).click()
  const renderDialog = page.getByRole('dialog', { name: '单空间效果预览' })
  await renderDialog.waitFor()
  await renderDialog.getByRole('combobox', { name: '生成模型' }).locator('option[value="qwen-image-3.0"]').waitFor({ state: 'attached' })
  assert.equal(await page.getByTestId('render-view-image').count(), 0)
  assert.equal(await renderDialog.getByText(/观察视角/).count(), 0)
  await page.getByRole('button', { name: '生成效果预览', exact: true }).click()
  await page.getByRole('button', { name: '当前布局正在生成…', exact: true }).waitFor()

  assert.equal(renderSubmissions.length, 1)
  assert.equal(renderSubmissions[0].viewImage, undefined, '白模入口不应上传相机截图')
  assert.equal(renderSubmissions[0].view, 'AUTO')
  assert.equal(renderSubmissions[0].style, undefined)
  assert.equal(renderSubmissions[0].zoneId, 'GROUP')
  await page.keyboard.press('Escape')
  await renderDialog.waitFor({ state: 'hidden' })

  await page.getByRole('button', { name: '关闭 3D 预览', exact: true }).click()
  const closedObjects = await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects))
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects)), closedObjects, '关闭 3D 后快捷键不残留')

  // Same 20-desk layout in both themes. The sample uses the provided composition, with illustrative measurements.
  const decorEntered = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const offset = 20000
    store.objects.push({ id: 'DECOR', kind: 'zone', name: '20 桌装修样例', x: offset, y: offset, w: 8050, h: 8650,
      zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' },
      polygon: [[550 + offset, offset], [8050 + offset, offset], [8050 + offset, 8650 + offset], [offset, 8650 + offset], [offset, 4600 + offset], [550 + offset, 4600 + offset]] })
    for (let i = 0; i < 20; i++) {
      store.objects.push({ id: 'D' + i, kind: 'furniture', zoneId: 'DECOR', furnitureTemplateId: 'desk-straight',
        label: '职员桌', x: offset + 980 + (i % 4) * 1700, y: offset + 520 + Math.floor(i / 4) * 1550,
        w: 1350, h: 650, rotation: 0, productId: '', layoutConfirmed: true })
    }
    return store.enterDesign('DECOR')
  })
  assert.ok(decorEntered, '无重叠且已复核的装修样例空间应可进入排版')
  await page.getByRole('button', { name: '3D 白模', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.ready === 'true')
  const originalScene = await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects))
  const finish = page.getByRole('combobox', { name: '装修预览风格' })
  const viewport = page.getByTestId('white-model-viewport')
  const screenshotDir = process.env.ROOM_DECOR_SCREENSHOT_DIR
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  for (const theme of ['slate', 'oak']) {
    await finish.selectOption(theme)
    assert.equal(await dialog.getAttribute('data-finish'), theme)
    assert.equal(await dialog.getAttribute('data-readonly'), 'true')
    assert.equal(await dialog.getAttribute('data-furniture'), '20')
    assert.equal(await project('seat:D0'), null, '装修预览仅展示实际排版中存在的桌椅')
    if (screenshotDir) await viewport.screenshot({ path: join(screenshotDir, theme + '-overview.png'), animations: 'disabled' })
    await page.getByRole('button', { name: '人眼视角', exact: true }).click()
    assert.equal(await dialog.getAttribute('data-view'), 'eye')
    if (screenshotDir) await viewport.screenshot({ path: join(screenshotDir, theme + '-eye.png'), animations: 'disabled' })
    await page.getByTestId('white-model-select-D0').click()
    await viewport.locator('canvas').focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects)), originalScene,
      '装修切换、镜头切换和键盘操作不改排版、商品或空间数据')
    await page.mouse.move(1200, 100)
  }
  await finish.selectOption('model')
  assert.equal(await dialog.getAttribute('data-readonly'), null, '切回白模后恢复编辑')
  assert.ok(await project('seat:D0'), '原始白模继续展示默认示意椅')

  // 已确认排版回到自动布局时无需重新保存，白模拖动后则须重新校验通道。
  await dialog.getByRole('button', { name: '关闭 3D 预览' }).click()
  await page.evaluate(state => {
    const zone = state.objects.find(item => item.id === 'Z1')
    zone.layoutPreferences = { channels: [{ id: 'WHITE-MODEL-AISLE', orientation: 'horizontal', offsetMm: 1300, widthMm: 800 }] }
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(state))
  }, initialCanvas)
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=Z1&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  const autoTab = page.getByTestId('tab-auto-layout')
  const recommendTab = page.getByTestId('tab-style-recommendation')
  const recommend = page.getByTestId('auto-confirm-recommend')
  const readRevision = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).canvasRevision)
  await autoTab.click()
  assert.equal(await recommend.innerText(), '进入款式推荐')
  const confirmedRevision = await readRevision()
  await recommend.click()
  assert.equal(await recommendTab.getAttribute('aria-selected'), 'true')
  assert.equal(await readRevision(), confirmedRevision, '进入款式推荐不重复写入排版确认')
  await autoTab.click()

  await page.getByRole('button', { name: '3D 白模', exact: true }).click()
  await page.locator('[data-testid="white-model-preview"][data-ready="true"]').waitFor()
  const aisleDragStart = await project('A')
  const aisleTarget = await project('point:2000,1800')
  await page.mouse.move(aisleDragStart.x, aisleDragStart.y)
  await page.mouse.down()
  await page.mouse.move(aisleTarget.x, aisleTarget.y, { steps: 12 })
  await page.mouse.up()
  await dialog.getByTestId('white-model-notice').filter({ hasText: '已移动' }).waitFor()
  assert.equal((await readObject('A')).layoutConfirmed, false, '白模拖动使当前家具确认失效')
  assert.equal((await readObject('B')).layoutConfirmed, false, '白模拖动使同空间其他家具确认失效')
  await dialog.getByRole('button', { name: '关闭 3D 预览' }).click()
  assert.equal(await recommend.innerText(), '确认排版并进入款式推荐')
  await recommend.click()
  const channelConflict = page.getByTestId('auto-layout-next-actions').getByRole('status').filter({ hasText: '家具压占通道' })
  await channelConflict.waitFor()
  assert.equal(await autoTab.getAttribute('aria-selected'), 'true')

  // 模拟旧画布保留过期的确认标记，读取后仍须核验当前家具与通道。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.furnitureForZone('Z1').forEach(item => { item.layoutConfirmed = true })
    store.saveLocal()
  })
  await page.reload({ waitUntil: 'networkidle' })
  await autoTab.click()
  assert.equal(await recommend.innerText(), '进入款式推荐')
  await recommend.click()
  await channelConflict.waitFor()
  assert.equal(await autoTab.getAttribute('aria-selected'), 'true', '无效的旧确认不能进入款式推荐')

  // 独立产品画布：内联同一场景与交互，并接回 AI、2D 定位和关闭动作。
  await page.evaluate(state => {
    const next = {
      ...state,
      objects: [...state.objects, {
        id: 'Z2', kind: 'zone', name: '白模视角对照区', x: 10000, y: 0, w: 4000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'green', reviewUnit: 'mm',
        reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[10000, 0], [14000, 0], [14000, 4000], [10000, 4000]], obstacles: [], facilities: [],
      }],
    }
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(next))
  }, initialCanvas)
  await page.goto(baseUrl + '/product-canvas?mode=design&view=products&zoneId=Z1&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  const productPreview = page.getByTestId('white-model-preview')
  const waitProductPreview = async () => {
    await productPreview.waitFor()
    await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.ready === 'true', undefined, { timeout: 15000 })
  }
  await waitProductPreview()
  assert.equal(await productPreview.getAttribute('data-furniture'), '3', '独立产品画布读取同一空间家具')
  assert.equal(await productPreview.getAttribute('data-walls'), '4')
  assert.equal(await productPreview.getAttribute('data-finish'), 'slate', '产品画布默认使用浅灰商务装修')
  assert.equal(await productPreview.getAttribute('data-view'), 'eye', '产品画布默认使用人眼视角')
  assert.equal(await productPreview.getByRole('combobox', { name: '装修预览风格' }).inputValue(), 'slate')
  assert.equal(await productPreview.getByRole('button', { name: '人眼视角', exact: true }).getAttribute('aria-pressed'), 'true')

  // 产品画布视角：确认后按空间保存，刷新/离开再回来恢复，重置只清除当前空间并回到默认取景。
  const viewpointKey = 'rsdp-office-white-model-viewpoints:MOCK-USER:OFFICE-PROJECT-001'
  const cameraState = () => page.evaluate(() => window.__whiteModelCamera())
  const assertCameraNear = (actual, expected, message) => {
    assert.ok(actual && expected, message)
    for (const field of ['position', 'target']) {
      for (let index = 0; index < 3; index++) {
        assert.ok(Math.abs(actual[field][index] - expected[field][index]) < 1, `${message}：${field}[${index}] 实际 ${actual[field][index]} / 期望 ${expected[field][index]}`)
      }
    }
    assert.equal(actual.photoView, expected.photoView, `${message}：取景模式`)
  }
  const cameraDistance = (left, right, field) => Math.hypot(...left[field].map((value, index) => value - right[field][index]))
  const settleCamera = () => page.evaluate(async () => {
    const read = () => window.__whiteModelCamera()
    let previous = read()
    for (let frame = 0; frame < 480; frame++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      const next = read()
      const positionDelta = Math.hypot(...next.position.map((value, index) => value - previous.position[index]))
      const targetDelta = Math.hypot(...next.target.map((value, index) => value - previous.target[index]))
      if (positionDelta < 0.01 && targetDelta < 0.01) return next
      previous = next
    }
    return previous
  })
  const moveCamera = async () => {
    const box = await productPreview.getByTestId('white-model-viewport').boundingBox()
    assert.ok(box, '3D 视口应可见')
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, -500)
    await page.waitForTimeout(300)
    await page.mouse.down({ button: 'right' })
    await page.mouse.move(x + 80, y + 50, { steps: 6 })
    await page.mouse.up({ button: 'right' })
    await settleCamera()
  }
  await page.waitForTimeout(200)
  const defaultCameraZ1 = await cameraState()
  assert.equal(await productPreview.getByTestId('white-model-reset-viewpoint').count(), 0, '未确认视角时不显示重置')
  await moveCamera()
  const movedCameraZ1 = await cameraState()
  assert.ok(cameraDistance(movedCameraZ1, defaultCameraZ1, 'position') > 10, '拖动/缩放应改变相机位置')
  assert.ok(cameraDistance(movedCameraZ1, defaultCameraZ1, 'target') > 10, '右键拖动应改变观察目标')
  const confirmViewpoint = productPreview.getByTestId('white-model-confirm-viewpoint')
  await confirmViewpoint.click()
  const resetViewpoint = productPreview.getByTestId('white-model-reset-viewpoint')
  await resetViewpoint.waitFor()
  const confirmedCameraZ1 = await cameraState()
  const storedAfterConfirm = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), viewpointKey)
  assert.ok(storedAfterConfirm?.zones?.Z1, '确认后应在 localStorage 写入当前空间视角')
  assertCameraNear(storedAfterConfirm.zones.Z1, confirmedCameraZ1, '保存的视角应与当前相机一致')
  const confirmBox = await confirmViewpoint.boundingBox()
  const resetBox = await resetViewpoint.boundingBox()
  assert.ok(confirmBox && resetBox && resetBox.x > confirmBox.x + confirmBox.width - 1, '重置按钮应位于确认按钮右侧')

  await page.reload({ waitUntil: 'networkidle' })
  await waitProductPreview()
  assert.equal(await productPreview.getAttribute('data-viewpoint-active'), 'true', '刷新后恢复已确认视角')
  assertCameraNear(await cameraState(), confirmedCameraZ1, '刷新后相机位置与目标应恢复')
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=Z1&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.goto(baseUrl + '/product-canvas?zoneId=Z1&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await waitProductPreview()
  assertCameraNear(await cameraState(), confirmedCameraZ1, '离开产品画布再回来应恢复视角')

  await page.goto(baseUrl + '/product-canvas?zoneId=Z2&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await waitProductPreview()
  assert.equal(await productPreview.getByTestId('white-model-reset-viewpoint').count(), 0, '其他空间不沿用 Z1 的视角')
  assert.ok(cameraDistance(await cameraState(), confirmedCameraZ1, 'position') > 10, 'Z2 应使用自己的默认取景')
  await moveCamera()
  await productPreview.getByTestId('white-model-confirm-viewpoint').click()
  await productPreview.getByTestId('white-model-reset-viewpoint').waitFor()
  const confirmedCameraZ2 = await cameraState()

  await page.goto(baseUrl + '/product-canvas?zoneId=Z1&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await waitProductPreview()
  assertCameraNear(await cameraState(), confirmedCameraZ1, '切回 Z1 应恢复 Z1 的视角')
  await productPreview.getByTestId('white-model-reset-viewpoint').click()
  await productPreview.getByTestId('white-model-reset-viewpoint').waitFor({ state: 'detached' })
  const storedAfterReset = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), viewpointKey)
  assert.equal(storedAfterReset?.zones?.Z1, undefined, '重置应删除当前空间视角')
  assert.ok(storedAfterReset?.zones?.Z2, '重置不应删除其他空间视角')
  assertCameraNear(await cameraState(), defaultCameraZ1, '重置后应回到产品画布默认取景')
  assert.equal(await productPreview.getAttribute('data-viewpoint-active'), null)

  await productPreview.getByRole('combobox', { name: '装修预览风格' }).selectOption('model')
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.finish === 'model')
  await productPreview.getByTestId('white-model-select-A').click()
  const productBeforeRotate = await readObject('A')
  await productPreview.getByTestId('white-model-rotate').click()
  assert.equal((await readObject('A')).rotation, 90, '产品画布旋转写回同一设计几何')
  await productPreview.locator('canvas').focus()
  await page.keyboard.press('Control+z')
  assert.deepEqual(await readObject('A'), productBeforeRotate, '产品画布撤销恢复家具与排版确认')

  await productPreview.getByRole('button', { name: 'AI 概念效果图', exact: true }).click()
  const productRenderDialog = page.getByRole('dialog', { name: '单空间效果预览' })
  await productRenderDialog.waitFor()
  await productRenderDialog.getByRole('combobox', { name: '生成模型' }).locator('option[value="qwen-image-3.0"]').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await productRenderDialog.waitFor({ state: 'hidden' })

  await page.evaluate(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    pinia._s.get('workspace').projects[0].leader.permissions = ['READ']
  })
  await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.readonly === 'true')
  assert.equal(await productPreview.getByTestId('white-model-rotate').count(), 0, '无 EDIT 权限时隐藏编辑操作')
  const readonlyObjects = await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects))
  await productPreview.locator('canvas').focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').objects)), readonlyObjects,
    '只读模式快捷键不修改设计数据')
  await page.evaluate(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    pinia._s.get('workspace').projects[0].leader.permissions = ['READ', 'EDIT']
  })
  await page.waitForFunction(() => !document.querySelector('[data-testid="white-model-preview"]')?.dataset.readonly)

  await productPreview.getByTestId('white-model-locate').click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('zoneId') === 'Z1' && url.searchParams.get('view') === 'products')
  await page.locator('.board-element[data-id="A"] .manual-furniture-glyph.selected').waitFor()
  await page.waitForURL(url => url.pathname === '/canvas' && !url.searchParams.has('furnitureId'))

  await page.goto(baseUrl + '/product-canvas?zoneId=Z1&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.locator('[data-testid="white-model-preview"][data-ready="true"]').waitFor()
  await page.getByRole('button', { name: '关闭 3D 预览', exact: true }).click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('zoneId') === 'Z1' && url.searchParams.get('view') === 'products')
  assert.equal(new URL(page.url()).searchParams.get('furnitureId'), null, '关闭返回不携带家具定位参数')

  await page.goto(baseUrl + '/product-canvas?zoneId=MISSING&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.getByTestId('product-canvas-entry-error').waitFor()
  await page.getByText('所选空间不存在或已被删除', { exact: false }).waitFor()

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('3D 白模 UI 通过：点选、绑定商品、旋转、拖动、通道冲突与推荐门禁、AI 入口及 20 桌两套装修与双视角；独立产品画布内联、视角确认/恢复/重置与空间隔离、撤销、AI、只读、2D 定位与关闭返回通过。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
