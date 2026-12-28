import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const floorId = 'ROTATE-TEST'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })

try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const userId = 'ROTATE-USER'
  const respond = (route, data) => route.fulfill({ json: { code: 200, data } })
  await context.route('**/api/auth/me', route => respond(route, {
    userId, username: 'rotation', displayName: '测试用户', role: 'DEALER',
  }))

  const room = (id, name, x) => ({
    id, name, kind: 'zone', zoneType: 'OPEN_OFFICE', evidenceKind: 'MANUAL', reviewUnit: 'mm',
    x, y: 0, w: 4200, h: 2800, polygon: [[x, 0], [x + 4200, 0], [x + 4200, 2800], [x, 2800]],
  })
  let canvas = {
    projectId: floorId, schemeToken: 'ROTATE-SCHEME', mode: 'overview', files: [],
    revision: 1, blank: false, objects: [room('A', '房间 A', 0), room('B', '房间 B', 5800)],
  }
  const writes = []
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/v1/office/projects') {
      return respond(route, [{
        projectId: floorId, name: '旋转回归', leader: { userId, role: 'LEADER', permissions: ['READ', 'EDIT'] },
        floors: [{ projectId: floorId, floorId, name: '一层' }],
      }])
    }
    if (path.endsWith('/canvas/cart-transaction') && request.method() === 'PUT') {
      const body = request.postDataJSON()
      canvas = { ...canvas, ...body.canvas, schemeToken: 'ROTATE-SCHEME-' + body.canvas.revision }
      writes.push(canvas)
      return respond(route, { canvas, cart: body.cart })
    }
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') {
        canvas = { ...canvas, ...request.postDataJSON() }
        writes.push(canvas)
      }
      return respond(route, canvas)
    }
    return respond(route, path.endsWith('/space-structure') ? { projectId: floorId, revision: 0, floors: [] } : [])
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/canvas?floorId=' + floorId, { waitUntil: 'networkidle' })
  const roomButton = id => page.locator('.review-rooms').getByRole('button', { name: '选择空间 房间 ' + id, exact: true })
  const snapshot = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { polygons: Object.fromEntries(store.zones.map(zone => [zone.id, zone.polygon])), undo: store.undoStack.length, revision: store.canvasRevision }
  })
  const midpoint = async locator => {
    await locator.waitFor()
    const rect = await locator.boundingBox()
    assert.ok(rect)
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }
  const hint = page.getByTestId('rotate-drag-hint')
  const selectA = () => roomButton('A').click()
  const southeast = () => midpoint(page.getByTestId('rotate-handle-se'))

  await selectA()
  const saved = await snapshot()
  const originalWrites = writes.length
  let start = await southeast()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 1, start.y)
  assert.equal(await hint.count(), 0, '1 像素抖动不出现旋转预览')
  await page.mouse.up()
  assert.deepEqual(await snapshot(), saved, '1 像素抖动保留轮廓、修订和撤销记录')

  start = await southeast()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 32, start.y - 20, { steps: 4 })
  await hint.waitFor()
  for (let i = 0; i < 45 && !await roomButton('B').evaluate(button => button === document.activeElement); i++) {
    await page.keyboard.press('Tab')
  }
  assert.ok(await roomButton('B').evaluate(button => button === document.activeElement), 'Tab 能聚焦另一间房')
  await page.keyboard.press('Enter')
  await page.locator('.review-rooms [aria-label="选择空间 房间 B"][aria-pressed="true"]').waitFor()
  await hint.waitFor({ state: 'detached' })
  await page.mouse.up()
  assert.deepEqual(await snapshot(), saved, '切换选中后，两间房的轮廓和撤销记录均保留')
  assert.equal(writes.length, originalWrites, '取消旋转和 1 像素抖动不发送画布保存')

  await selectA()
  start = await southeast()
  const opposite = await midpoint(page.getByTestId('rotate-handle-nw'))
  const center = { x: (start.x + opposite.x) / 2, y: (start.y + opposite.y) / 2 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(center.x - (start.y - center.y), center.y + (start.x - center.x), { steps: 5 })
  await hint.waitFor()
  assert.deepEqual(await snapshot(), saved, '松手前只预览')
  await page.mouse.up()
  await page.waitForFunction(expected => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.undoStack.length === expected
  }, saved.undo + 1)
  const rotated = await snapshot()
  assert.deepEqual(rotated.polygons.B, saved.polygons.B)
  for (const [index, [x, y]] of [[3500, -700], [3500, 3500], [700, 3500], [700, -700]].entries()) {
    assert.ok(Math.hypot(rotated.polygons.A[index][0] - x, rotated.polygons.A[index][1] - y) < 1, '有效旋转绕 A 的中心提交')
  }

  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
  const beforeFreeScale = await snapshot()
  const corner = page.locator('[data-vertex-id="A-V-2"]')
  await corner.hover()
  const tooltip = page.getByTestId('contour-vertex-tooltip')
  await tooltip.waitFor()
  const tooltipText = (await tooltip.textContent()) ?? ''
  assert.match(tooltipText, /拖动：缩放空间/)
  assert.match(tooltipText, /Alt \+ 拖动：等比缩放/)
  assert.match(tooltipText, /单击：点击相邻边长修改尺寸/)

  // 悬停光标：边框双箭头、转折点 (+) 保持十字、角点斜向双箭头。
  const edge0Cursor = await page.locator('[data-boundary-edge="0"]').evaluate(el => getComputedStyle(el).cursor)
  assert.equal(edge0Cursor, 'ns-resize', '水平边框显示上下双箭头')
  const edge1Cursor = await page.locator('[data-boundary-edge="1"]').evaluate(el => getComputedStyle(el).cursor)
  assert.equal(edge1Cursor, 'ew-resize', '垂直边框显示左右双箭头')
  const plusCursor = await page.locator('[data-edge-index="0"]').evaluate(el => getComputedStyle(el).cursor)
  assert.equal(plusCursor, 'crosshair', '添加转折点保持十字光标')
  const cornerCursor = await corner.evaluate(el => getComputedStyle(el).cursor)
  assert.match(cornerCursor, /resize/, '角点默认显示双箭头缩放光标')

  // 默认拖角自由缩放：固定对角，宽深可独立变化；拖动中途按 Alt 不切换手势（pointerdown 锁定）。
  const edgeLength = (ring, first, second) => Math.hypot(ring[second][0] - ring[first][0], ring[second][1] - ring[first][1])
  let vertex = await midpoint(corner)
  await page.mouse.move(vertex.x, vertex.y)
  await page.mouse.down()
  await page.keyboard.down('Alt')
  await page.mouse.move(vertex.x + 60, vertex.y + 10, { steps: 5 })
  await page.getByTestId('contour-scale-hint').waitFor()
  assert.doesNotMatch(await page.getByTestId('contour-scale-hint').innerText(), /等比缩放/, '拖动途中按下 Alt 不切换为等比缩放')
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const freeScaled = await snapshot()
  const freeOrig = beforeFreeScale.polygons.A
  const freeRes = freeScaled.polygons.A
  assert.deepEqual(freeRes[0], freeOrig[0], '自由缩放固定对角')
  const wRatio = edgeLength(freeRes, 0, 1) / edgeLength(freeOrig, 0, 1)
  const hRatio = edgeLength(freeRes, 0, 3) / edgeLength(freeOrig, 0, 3)
  assert.ok(wRatio > 1.05 && Math.abs(wRatio - hRatio) > 0.02, '默认拖角允许独立缩放宽深')
  assert.equal(freeScaled.undo, beforeFreeScale.undo + 1, '自由缩放只记录一次撤销')

  // Alt + 拖角等比缩放。
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  const beforeScale = await snapshot()
  await page.keyboard.down('Alt')
  assert.equal(await corner.getAttribute('data-scale-corner'), 'true', 'Alt 高亮等比缩放角点')
  await corner.hover()
  vertex = await midpoint(corner)
  await page.mouse.down()
  await page.mouse.move(vertex.x + 48, vertex.y + 34, { steps: 5 })
  await page.getByTestId('contour-scale-hint').waitFor()
  await page.keyboard.up('Alt')
  await page.mouse.up()
  const scaled = await snapshot()
  const original = beforeScale.polygons.A
  const result = scaled.polygons.A
  assert.deepEqual(result[0], original[0], '矩形固定对角')
  const ratio = edgeLength(result, 0, 1) / edgeLength(original, 0, 1)
  assert.ok(ratio > 1, '斜向拖角放大整间房')
  assert.ok(Math.abs(ratio - edgeLength(result, 0, 3) / edgeLength(original, 0, 3)) < 1e-6, '宽深同比缩放')
  assert.equal(scaled.undo, beforeScale.undo + 1, '等比缩放只记录一次撤销')

  // 点击角点后点击相邻尺寸标签，输入数值调整边长并支持撤销。
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  const beforeDim = await snapshot()
  await corner.click()
  const dimLabel = page.getByTestId('dimension-label-1')
  await dimLabel.waitFor()
  await dimLabel.click()
  const dimInput = page.getByTestId('dimension-length-input')
  await dimInput.waitFor()
  const fractionalLength = edgeLength(beforeDim.polygons.A, 1, 2) + 0.4
  await dimInput.fill(String(fractionalLength))
  await dimInput.press('Enter')
  await page.waitForFunction(expected => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.undoStack.length === expected
  }, beforeDim.undo + 1)
  const afterDim = await snapshot()
  assert.ok(Math.abs(edgeLength(afterDim.polygons.A, 1, 2) - fractionalLength) < 0.001, '输入不足 0.5 mm 的变化也应精确保存')
  assert.deepEqual(afterDim.polygons.A[0], beforeDim.polygons.A[0], '对边保持固定')
  assert.deepEqual(afterDim.polygons.A[1], beforeDim.polygons.A[1], '边另一端保持固定')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual((await snapshot()).polygons.A, beforeDim.polygons.A, '数值改边长支持撤销')
  assert.deepEqual(errors, [])
  console.log('空间旋转手柄与飞书式轮廓编辑回归通过：1 像素不提交、Tab 取消、有效旋转、自由拖角缩放、Alt 等比缩放、边框双箭头/十字光标、点击角点输入边长。API 全部模拟。')
} finally {
  await browser.close()
}
