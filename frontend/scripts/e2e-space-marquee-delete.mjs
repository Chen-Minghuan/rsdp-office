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
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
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
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const zone = (id, name, x) => ({
    id, kind: 'zone', name, zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', x, y: 0, w: 4000, h: 3000,
    actualWidthMm: 4000, actualDepthMm: 3000, reviewUnit: 'mm', polygon: [[x, 0], [x + 4000, 0], [x + 4000, 3000], [x, 3000]],
    sourcePolygon: [[x, 0], [x + 4000, 0], [x + 4000, 3000], [x, 3000]], sourceYAxis: 'down', geometrySource: 'manual_geometry', evidenceKind: 'MANUAL',
    confirmed: true, reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' },
  })
  let savedCanvas = {
    projectId: 'OFFICE-PROJECT-001', revision: 12, schemeToken: 'revision-12', files: [], mode: 'overview', designZoneId: null, blank: false,
    objects: [zone('MARQUEE-A', '框选空间 A', 0), zone('MARQUEE-B', '框选空间 B', 6000), zone('MARQUEE-C', '框选空间 C', 12000)],
  }
  let failure
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/v1/office/projects' && request.method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [{
        projectId: 'OFFICE-PROJECT-001', name: '空间框选批量删除测试',
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
        floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层', sortOrder: 1 }],
      }] } })
    }
    if (path.endsWith('/cart') && request.method() === 'GET') return route.fulfill({ json: { code: 200, data: [] } })
    if (path.endsWith('/canvas/cart-transaction')) {
      const body = request.postDataJSON()
      if (failure) {
        const rejected = failure
        failure = undefined
        return route.fulfill({ json: rejected })
      }
      savedCanvas = { ...body.canvas, projectId: 'OFFICE-PROJECT-001', schemeToken: 'revision-' + body.canvas.revision }
      return route.fulfill({ json: { code: 200, data: { canvas: savedCanvas, cart: [] } } })
    }
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') savedCanvas = { ...savedCanvas, ...request.postDataJSON() }
      return route.fulfill({ json: { code: 200, data: savedCanvas } })
    }
    const data = path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ json: { code: 200, data } })
  })
  const state = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({
      zones: store.objects.filter(item => item.kind === 'zone').map(item => item.id),
      undo: store.undoStack.length, redo: store.redoStack.length, revision: store.canvasRevision,
    }))
  })
  const svg = page.getByRole('img', { name: '空间核对画布', exact: true })
  const toolbarDelete = page.getByTestId('toolbar-batch-delete-spaces')
  const selectedSpaces = page.locator('[data-layer="design"] [data-space-id][data-selected="true"]')
  const spaceBox = async id => {
    const box = await page.locator(`[data-layer="design"] [data-space-id="${id}"] path`).first().boundingBox()
    assert.ok(box, '空间 ' + id + ' 应可见')
    return box
  }
  const dragMarquee = async (ids, { assertBox = false } = {}) => {
    const boxes = await Promise.all(ids.map(spaceBox))
    const left = Math.min(...boxes.map(box => box.x))
    const top = Math.min(...boxes.map(box => box.y))
    const right = Math.max(...boxes.map(box => box.x + box.width))
    const bottom = Math.max(...boxes.map(box => box.y + box.height))
    const start = { x: left - 5, y: top - 5 }
    const end = { x: right + 5, y: bottom + 5 }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 2 })
    await page.mouse.move(end.x, end.y, { steps: 2 })
    if (assertBox) assert.equal(await page.getByTestId('space-marquee-box').isVisible(), true, '拖框期间显示选框')
    await page.mouse.up()
  }
  const clickSpace = async id => {
    const box = await spaceBox(id)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  const clickBlank = async () => {
    const box = await svg.boundingBox()
    await page.mouse.click(box.x + 10, box.y + 10)
  }
  const transact = async button => {
    const response = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/canvas/cart-transaction'))
    await button.click()
    await response
    await page.getByText('正在提交画布和选品…', { exact: true }).waitFor({ state: 'hidden' })
  }

  await page.goto(baseUrl + '/canvas?floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await svg.waitFor()
  await page.locator('.review-room-item').nth(2).waitFor()
  assert.equal(await page.locator('.review-room-item').count(), 3)
  assert.equal(await toolbarDelete.isVisible(), false, '未框选时不显示工具栏批量删除按钮')

  await dragMarquee(['MARQUEE-C'])
  assert.equal(await selectedSpaces.count(), 1, '框选单个空间高亮')
  assert.equal(await toolbarDelete.isVisible(), false, '只选中 1 个空间时不显示批量删除按钮')

  await dragMarquee(['MARQUEE-A', 'MARQUEE-B'], { assertBox: true })
  assert.deepEqual(await selectedSpaces.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-space-id')).sort()), ['MARQUEE-A', 'MARQUEE-B'])
  assert.equal(await toolbarDelete.isVisible(), true, '框选至少 2 个空间显示工具栏批量删除按钮')
  assert.match(await toolbarDelete.innerText(), /批量删除\s*\(2\)/)
  const toolbarPosition = await page.evaluate(() => {
    const remove = document.querySelector('[data-testid="toolbar-batch-delete-spaces"]')
    const undo = document.querySelector('.review-history button[aria-label="撤销"]')
    return {
      sameGroup: !!remove && remove.parentElement === undo?.parentElement,
      beforeUndo: !!remove && !!undo && !!(remove.compareDocumentPosition(undo) & Node.DOCUMENT_POSITION_FOLLOWING),
      color: remove ? getComputedStyle(remove).color : '',
      borderColor: remove ? getComputedStyle(remove).borderColor : '',
    }
  })
  assert.equal(toolbarPosition.sameGroup, true)
  assert.equal(toolbarPosition.beforeUndo, true, '批量删除按钮位于撤销按钮左侧')
  assert.equal(toolbarPosition.color, 'rgb(185, 28, 28)', '批量删除按钮为红色文字')
  assert.match(toolbarPosition.borderColor, /229, 188, 188/, '批量删除按钮为红色边框')

  await clickBlank()
  assert.equal(await selectedSpaces.count(), 0, '空白单击清空框选')
  assert.equal(await toolbarDelete.isVisible(), false)

  await clickSpace('MARQUEE-C')
  assert.deepEqual(await selectedSpaces.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-space-id'))), ['MARQUEE-C'], '普通单击只选一个空间')
  await dragMarquee(['MARQUEE-A', 'MARQUEE-B'])
  assert.equal(await toolbarDelete.isVisible(), true)
  await clickSpace('MARQUEE-C')
  assert.equal(await toolbarDelete.isVisible(), false, '普通单击空间清空多选并隐藏按钮')

  await dragMarquee(['MARQUEE-A', 'MARQUEE-B'])
  await page.keyboard.press('Escape')
  assert.equal(await toolbarDelete.isVisible(), false, 'Esc 清空框选并隐藏按钮')

  await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    workspace.currentProject.leader.permissions = ['READ']
  })
  await dragMarquee(['MARQUEE-A', 'MARQUEE-B'])
  assert.equal(await toolbarDelete.isVisible(), false, 'READ 成员不显示批量删除按钮')
  await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    workspace.currentProject.leader.permissions = ['READ', 'EDIT']
  })

  await dragMarquee(['MARQUEE-A', 'MARQUEE-B'])
  const beforeFailure = await state()
  failure = { code: 409, message: '画布已变化，请刷新后重试' }
  await transact(toolbarDelete)
  await page.getByRole('alert').filter({ hasText: '画布已变化' }).waitFor()
  assert.deepEqual(await state(), beforeFailure, '删除失败保留画布、历史和版本')
  assert.equal(await selectedSpaces.count(), 2, '删除失败保留框选高亮')
  assert.equal(await toolbarDelete.isVisible(), true, '删除失败保留批量删除按钮')

  await transact(toolbarDelete)
  const afterDelete = await state()
  assert.deepEqual(afterDelete.zones, ['MARQUEE-C'], '删除全部框选空间')
  assert.equal(afterDelete.undo, beforeFailure.undo + 1, '批量删除只生成一次撤销记录')
  assert.equal(afterDelete.revision, beforeFailure.revision + 1)
  assert.deepEqual(await selectedSpaces.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-space-id'))), ['MARQUEE-C'], '删除成功后清空多选，仅回退选中剩余空间')
  assert.equal(await toolbarDelete.isVisible(), false)

  const undo = page.locator('.review-history button[aria-label="撤销"]')
  await transact(undo)
  assert.deepEqual((await state()).zones, ['MARQUEE-A', 'MARQUEE-B', 'MARQUEE-C'], '撤销恢复全部框选删除的空间')
  assert.equal(await toolbarDelete.isVisible(), false)

  await dragMarquee(['MARQUEE-A'])
  const singleBox = await spaceBox('MARQUEE-A')
  const panStart = { x: singleBox.x + 20, y: singleBox.y + 20 }
  await page.mouse.move(panStart.x, panStart.y)
  await page.keyboard.down('Space')
  await page.mouse.down()
  await page.mouse.move(panStart.x + 40, panStart.y + 20, { steps: 2 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  assert.equal(await toolbarDelete.isVisible(), false, '空格临时平移不触发多选框或批量删除按钮')
  assert.deepEqual(errors, [])
  console.log('空间框选与工具栏批量删除 UI 模拟通过，覆盖框选高亮、按钮位置与红色样式、数量显示条件、失败保留选择、原子删除和撤销恢复。')
} finally {
  if (browser) await browser.close()
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit').catch(() => {})
  }
}
