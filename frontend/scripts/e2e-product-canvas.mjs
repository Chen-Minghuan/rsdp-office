import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 产品画布 3D 白模 UI 回归：独立端口 + 模拟 API，测试结束关闭测试服务。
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
  const projectId = 'OPRJ-PRODUCT-CANVAS'
  const floorId = 'OFLR-PRODUCT-CANVAS'
  const emptyFloorId = 'OFLR-PRODUCT-CANVAS-EMPTY'
  const storageKey = 'rsdp-office-v01:MOCK-USER:' + floorId
  const P1 = { id: 'P1', rspuId: 'R1', variantId: 'V1', widthMm: 1200, depthMm: 600, heightMm: 750, widthCm: 120, depthCm: 60, name: '行政桌 1200', desc: '', variant: '暖白 / 钢脚', price: 1999, kind: 'desk' }
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects') return respond([{
      projectId, name: '产品画布测试项目',
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [
        { projectId, floorId, name: '1F', sortOrder: 1 },
        { projectId, floorId: emptyFloorId, name: '2F', sortOrder: 2 },
      ],
    }])
    if (path === '/api/v1/office/products') return respond([P1])
    if (path === `/api/v1/office/projects/${floorId}/canvas` && request.method() === 'PUT') return respond(request.postDataJSON())
    if (path.endsWith('/render-previews/models')) return respond({ defaultModel: 'qwen-image-3.0', models: ['qwen-image-3.0'] })
    return respond(path.endsWith('/canvas') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  await page.goto(baseUrl + '/product-canvas?floorId=' + floorId, { waitUntil: 'networkidle' })
  await page.evaluate(key => {
    const state = JSON.parse(localStorage.getItem(key) || '{}')
    state.objects = [
      { id: 'Z1', kind: 'zone', name: '产品画布测试区', x: 0, y: 0, w: 6000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', confirmed: true,
        reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' }, polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], obstacles: [], facilities: [] },
      { id: 'Z2', kind: 'zone', name: '第二空间', x: 8000, y: 0, w: 6000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', confirmed: true,
        reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' }, polygon: [[8000, 0], [14000, 0], [14000, 4000], [8000, 4000]], obstacles: [], facilities: [] },
      { id: 'Z3', kind: 'zone', name: '待复核空间', x: 16000, y: 0, w: 6000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', confirmed: false,
        polygon: [[16000, 0], [22000, 0], [22000, 4000], [16000, 4000]], obstacles: [], facilities: [] },
      { id: 'A', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'desk-straight', label: '职员桌 A', x: 400, y: 400, w: 1200, h: 600, rotation: 0, productId: '', layoutConfirmed: true },
      { id: 'B', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'chair-office', label: '椅子 B', x: 2600, y: 400, w: 650, h: 650, rotation: 0, productId: '', layoutConfirmed: true },
      { id: 'B2', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'chair-visitor', label: '椅子 B', x: 3800, y: 400, w: 650, h: 650, rotation: 0, productId: '', layoutConfirmed: true },
      { id: 'C', kind: 'furniture', zoneId: 'Z2', furnitureTemplateId: 'desk-straight', label: '第二空间职员桌', x: 8400, y: 400, w: 1200, h: 600, rotation: 0, productId: '', layoutConfirmed: true },
    ]
    state.canvasRevision = 3
    state.canvasMode = 'overview'
    state.designZoneId = null
    state.activeZoneId = null
    state.cart = []
    state.floorPlan = null
    state.spaceTemplate = null
    localStorage.setItem(key, JSON.stringify(state))
  }, storageKey)

  const readObject = id => page.evaluate(({ key, objectId }) => JSON.parse(localStorage.getItem(key) || '{}').objects?.find(item => item.id === objectId), { key: storageKey, objectId: id })
  await page.goto(baseUrl + `/product-canvas?floorId=${floorId}&zoneId=Z1`, { waitUntil: 'networkidle' })
  await page.getByTestId('product-canvas-page').waitFor()
  const whiteModel = page.getByTestId('product-canvas-page').getByTestId('white-model-preview')
  await whiteModel.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="product-canvas-page"] [data-testid="white-model-preview"]')?.dataset.ready === 'true', undefined, { timeout: 15000 })
  assert.equal(await whiteModel.getAttribute('data-furniture'), '3', '产品画布应展示当前空间全部家具')
  const furnitureRows = whiteModel.getByTestId('white-model-furniture-row')
  assert.equal(await furnitureRows.count(), 2, '右侧家具列表应合并相同名称和尺寸的家具')
  const mergedChairRow = furnitureRows.filter({ hasText: '椅子 B' })
  assert.equal(await mergedChairRow.count(), 1, '同名称同尺寸的椅子只显示一行')
  assert.match(await mergedChairRow.innerText(), /椅子 B · 650×650mm · 2 件/)
  assert.equal(await whiteModel.getAttribute('data-walls'), '4', '产品画布应渲染墙体')
  assert.match(await whiteModel.locator('h2').textContent(), /3D 空间预览 · 产品画布测试区/, '标题应显示当前空间')
  assert.equal(await whiteModel.getAttribute('data-finish'), 'slate', '默认装修预览应为浅灰商务')
  assert.equal(await whiteModel.getAttribute('data-view'), 'eye', '默认取景应为人眼视角')
  assert.equal(new URL(page.url()).pathname, '/product-canvas')
  assert.equal(new URL(page.url()).searchParams.get('zoneId'), 'Z1')

  // 切回原始白模后可编辑（默认浅灰商务为装修预览只读展示）。
  await whiteModel.getByRole('combobox', { name: '装修预览风格' }).selectOption('model')
  await page.waitForFunction(() => document.querySelector('[data-testid="product-canvas-page"] [data-testid="white-model-preview"]')?.dataset.finish === 'model')
  assert.equal(await whiteModel.getAttribute('data-readonly'), null, '切回原始白模后白模可交互')

  // 点选、旋转写回与 AI 概念效果图入口与产品选型页的 3D 白模一致。
  await page.getByTestId('white-model-select-A').click()
  assert.equal(await whiteModel.getAttribute('data-selected'), 'A')
  // 拖动写回设计几何并使当前空间排版确认失效。
  const dragStart = await page.evaluate(() => window.__whiteModelProject('A'))
  const dragTarget = await page.evaluate(() => window.__whiteModelProject('point:2000,1000'))
  assert.ok(dragStart && dragTarget, '投影钩子应返回家具与落点屏幕坐标')
  await page.mouse.move(dragStart.x, dragStart.y)
  await page.mouse.down()
  await page.mouse.move(dragTarget.x, dragTarget.y, { steps: 12 })
  await page.mouse.up()
  await page.waitForFunction(({ key }) => {
    const moved = JSON.parse(localStorage.getItem(key) || '{}').objects?.find(item => item.id === 'A')
    return moved && (moved.x !== 400 || moved.y !== 400)
  }, { key: storageKey })
  const draggedA = await readObject('A')
  assert.ok(Math.abs(draggedA.x - 1400) <= 300 && Math.abs(draggedA.y - 700) <= 300, `拖动落点应接近 (1400,700)，实际 (${draggedA.x},${draggedA.y})`)
  assert.equal(draggedA.layoutConfirmed, false, '拖动应使当前空间排版确认失效')
  await page.getByTestId('white-model-rotate').click()
  await page.waitForFunction(({ key }) => JSON.parse(localStorage.getItem(key) || '{}').objects?.find(item => item.id === 'A')?.rotation === 90, { key: storageKey })
  const rotatedA = await readObject('A')
  assert.equal(rotatedA.layoutConfirmed, false, '旋转应使当前空间排版确认失效')
  const aiButton = whiteModel.getByRole('button', { name: 'AI 概念效果图', exact: true })
  await aiButton.waitFor()
  await aiButton.click()
  const renderDialog = page.getByTestId('render-preview-dialog')
  await renderDialog.waitFor()
  await page.keyboard.press('Escape')
  await renderDialog.waitFor({ state: 'hidden' })

  // 侧栏切换空间留在产品画布并更新 URL/场景。
  await page.locator('[data-testid="design-space-switcher"] [data-space-id="Z2"]').click()
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('zoneId') === 'Z2')
  await page.waitForFunction(() => {
    const root = document.querySelector('[data-testid="product-canvas-page"] [data-testid="white-model-preview"]')
    return root?.dataset.ready === 'true' && root.dataset.furniture === '1' && root.querySelector('h2')?.textContent?.includes('第二空间')
  }, undefined, { timeout: 15000 })
  assert.equal(await page.locator('[data-testid="product-canvas-page"]').count(), 1, '切换空间不应离开产品画布')

  // 定位到 2D 携带选中实例进入产品选型工作区。
  await page.getByTestId('white-model-select-C').click()
  await page.getByTestId('white-model-locate').click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('mode') === 'design'
    && url.searchParams.get('view') === 'products' && url.searchParams.get('zoneId') === 'Z2' && url.searchParams.get('select') === 'C')

  // 未复核空间显示阻断原因，不渲染可交互白模。
  await page.goto(baseUrl + `/product-canvas?floorId=${floorId}&zoneId=Z3`, { waitUntil: 'networkidle' })
  const blocked = page.getByTestId('product-canvas-blocked')
  await blocked.waitFor()
  assert.match(await blocked.innerText(), /待复核确认/, '未复核空间应显示进入阻断原因')
  assert.equal(await page.getByTestId('product-canvas-page').getByTestId('white-model-preview').count(), 0)

  // 关闭按钮返回对应空间的产品选型 2D 工作区。
  await page.goto(baseUrl + `/product-canvas?floorId=${floorId}&zoneId=Z1`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('[data-testid="product-canvas-page"] [data-testid="white-model-preview"]')?.dataset.ready === 'true', undefined, { timeout: 15000 })
  await page.getByRole('button', { name: '关闭 3D 预览' }).click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('mode') === 'design'
    && url.searchParams.get('view') === 'products' && url.searchParams.get('zoneId') === 'Z1' && url.searchParams.get('floorId') === floorId)

  // 产品画布：确认视角保存到 localStorage，刷新/离开返回恢复，按空间隔离，重置清除并回到默认取景。
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('rsdp-office-white-model-view:')) localStorage.removeItem(key)
  })
  const viewKey = 'rsdp-office-white-model-view:MOCK-USER:' + floorId + ':Z1'
  const readCamera = () => page.evaluate(() => window.__whiteModelCamera?.() ?? null)
  const cameraClose = (a, b, tolerance = 1) => !!a && !!b
    && ['position', 'target'].every(field => Array.isArray(a[field]) && Array.isArray(b[field])
      && a[field].every((value, index) => Math.abs(value - b[field][index]) <= tolerance))
  const waitCameraStable = async () => {
    let previous = await readCamera()
    let stableChecks = 0
    for (let attempt = 0; attempt < 100; attempt++) {
      await page.waitForTimeout(100)
      const current = await readCamera()
      stableChecks = current && cameraClose(current, previous, 0.02) ? stableChecks + 1 : 0
      previous = current
      if (stableChecks >= 5) return current
    }
    return previous
  }
  const waitCamera = (expected, tolerance = 1) => page.waitForFunction(({ expected, tolerance }) => {
    const current = window.__whiteModelCamera?.()
    if (!current || !expected) return false
    return ['position', 'target'].every(field => current[field].every((value, index) => Math.abs(value - expected[field][index]) <= tolerance))
  }, { expected, tolerance }, { timeout: 15000 })
  const waitProductModel = async () => {
    await whiteModel.waitFor()
    await page.waitForFunction(() => document.querySelector('[data-testid="product-canvas-page"] [data-testid="white-model-preview"]')?.dataset.ready === 'true', undefined, { timeout: 15000 })
  }
  await page.goto(baseUrl + `/product-canvas?floorId=${floorId}&zoneId=Z1`, { waitUntil: 'networkidle' })
  await waitProductModel()
  const saveViewButton = whiteModel.getByTestId('white-model-save-view')
  const resetViewButton = whiteModel.getByTestId('white-model-reset-view')
  const viewStatus = whiteModel.locator('[data-testid="white-model-view-actions"] [role="status"]')
  await saveViewButton.waitFor()
  assert.equal(await saveViewButton.innerText(), '确认视角')
  assert.equal(await whiteModel.locator('aside [data-testid="white-model-view-actions"]').count(), 1, '视角按钮应位于右侧边栏')
  assert.equal(await resetViewButton.count(), 0, '未保存视角时不显示重置按钮')
  const defaultCamera = await readCamera()
  assert.ok(defaultCamera, '默认视角应可读取')
  const viewportBox = await whiteModel.getByTestId('white-model-viewport').boundingBox()
  assert.ok(viewportBox, '3D 视口应有可交互区域')
  const orbitStartX = viewportBox.x + viewportBox.width * 0.45
  const orbitStartY = viewportBox.y + viewportBox.height * 0.45
  await page.mouse.move(orbitStartX, orbitStartY)
  await page.mouse.down()
  await page.mouse.move(orbitStartX + 140, orbitStartY + 60, { steps: 12 })
  await page.mouse.up()
  await page.mouse.wheel(0, -320)
  const changedCamera = await waitCameraStable()
  assert.ok(changedCamera && !cameraClose(changedCamera, defaultCamera, 1), '拖动/滚轮应改变当前视角')

  await saveViewButton.click()
  await page.waitForFunction(key => !!localStorage.getItem(key), viewKey)
  const storedView = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), viewKey)
  assert.equal(storedView?.version, 1, '视角记录带版本')
  assert.ok(cameraClose(storedView, changedCamera, 1), '确认视角应保存当前镜头位置与目标')
  await resetViewButton.waitFor()
  assert.equal(await resetViewButton.innerText(), '重置')
  const saveViewBox = await saveViewButton.boundingBox()
  const resetViewBox = await resetViewButton.boundingBox()
  assert.ok(saveViewBox && resetViewBox && resetViewBox.x >= saveViewBox.x + saveViewBox.width - 1, '重置按钮应位于确认视角右侧')
  assert.equal(await whiteModel.getAttribute('data-view-saved'), 'true')
  assert.match(await viewStatus.innerText(), /已保存当前空间视角/)

  // 刷新后恢复保存的视角，并保留重置入口。
  await page.reload({ waitUntil: 'networkidle' })
  await waitProductModel()
  await waitCamera(changedCamera)
  assert.ok(cameraClose(await readCamera(), changedCamera), '刷新后应恢复当前空间保存的视角')
  await resetViewButton.waitFor()
  assert.equal(await whiteModel.getAttribute('data-view-saved'), 'true')

  // 离开页面后回到同一空间仍恢复。
  await page.goto(baseUrl + `/product-canvas?floorId=${emptyFloorId}`, { waitUntil: 'networkidle' })
  await page.getByTestId('product-canvas-empty').waitFor()
  await page.goto(baseUrl + `/product-canvas?floorId=${floorId}&zoneId=Z1`, { waitUntil: 'networkidle' })
  await waitProductModel()
  await waitCamera(changedCamera)
  assert.ok(cameraClose(await readCamera(), changedCamera), '离开再返回应恢复当前空间保存的视角')

  // 其他空间不套用 Z1 视角；切回 Z1 再次恢复。
  await page.locator('[data-testid="design-space-switcher"] [data-space-id="Z2"]').click()
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('zoneId') === 'Z2')
  await page.waitForFunction(() => {
    const root = document.querySelector('[data-testid="product-canvas-page"] [data-testid="white-model-preview"]')
    return root?.dataset.ready === 'true' && root.dataset.furniture === '1' && root.querySelector('h2')?.textContent?.includes('第二空间')
  }, undefined, { timeout: 15000 })
  assert.equal(await resetViewButton.count(), 0, '未保存视角的其他空间不显示重置按钮')
  assert.ok(!cameraClose(await readCamera(), changedCamera, 1), '其他空间不应套用 Z1 保存的镜头')
  await page.locator('[data-testid="design-space-switcher"] [data-space-id="Z1"]').click()
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('zoneId') === 'Z1')
  await page.waitForFunction(() => {
    const root = document.querySelector('[data-testid="product-canvas-page"] [data-testid="white-model-preview"]')
    return root?.dataset.ready === 'true' && root.dataset.furniture === '3' && root.querySelector('h2')?.textContent?.includes('产品画布测试区')
  }, undefined, { timeout: 15000 })
  await waitCamera(changedCamera)
  await resetViewButton.waitFor()
  assert.ok(cameraClose(await readCamera(), changedCamera), '切回已保存空间应恢复其镜头')

  // 重置清除当前空间记录并立即恢复默认视角，刷新后不再恢复旧镜头。
  await resetViewButton.click()
  await page.waitForFunction(key => !localStorage.getItem(key), viewKey)
  await resetViewButton.waitFor({ state: 'detached' })
  assert.equal(await whiteModel.getAttribute('data-view-saved'), null)
  assert.match(await viewStatus.innerText(), /已清除当前空间视角/)
  await waitCamera(defaultCamera)
  assert.ok(cameraClose(await readCamera(), defaultCamera), '重置后应立即恢复默认视角')
  await page.reload({ waitUntil: 'networkidle' })
  await waitProductModel()
  assert.equal(await resetViewButton.count(), 0, '清除记录后刷新不再显示重置按钮')
  assert.ok(cameraClose(await readCamera(), defaultCamera), '清除记录后刷新应使用默认视角')

  // 无空间楼层给出空状态与前往空间编辑入口。
  await page.goto(baseUrl + `/product-canvas?floorId=${emptyFloorId}`, { waitUntil: 'networkidle' })
  const empty = page.getByTestId('product-canvas-empty')
  await empty.waitFor()
  assert.match(await empty.innerText(), /当前楼层暂无空间/)
  assert.deepEqual(errors, [])
  console.log('产品画布 3D 白模 UI 通过：直开白模、点选/拖动/旋转写回、AI 弹窗、侧栏切空间、定位到 2D、阻断/空状态与关闭返回、视角保存/刷新与返回恢复/空间隔离/重置。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
