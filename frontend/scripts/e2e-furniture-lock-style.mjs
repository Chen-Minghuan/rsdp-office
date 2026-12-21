import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
const outDir = process.env.OUT_DIR || './.tmp/rsdp-furniture-lock-style'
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
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') {
      const project = {
        projectId: 'OFFICE-PROJECT-001', name: '锁定样式测试项目', customerRequirements: '', requirementsRevision: 1,
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['EDIT'] }, collaborators: [],
        floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
      }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: [project] }) })
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : [] }) })
  })
  const storageKey = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
  const state = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify(store.$state))
  })
  const furniture = async id => (await state()).objects.find(item => item.id === id)
  const status = text => page.locator('[data-testid="notify-toast"]').filter({ hasText: text }).first().waitFor()
  const canvas = () => page.getByTestId('office-design-canvas')
  const choose = id => canvas().locator('[data-id="' + id + '"]').click()

  const seedState = async () => page.evaluate(key => {
    const draft = JSON.parse(localStorage.getItem(key)) || {}
    draft.objects = [
      { id: 'ROOM', kind: 'zone', x: -1000, y: -1000, w: 12000, h: 7000, name: '锁定样式空间', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', polygon: [[-1000, -1000], [11000, -1000], [11000, 6000], [-1000, 6000]] },
      { id: 'LOCK-A', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', productId: '', label: '源样式桌', x: 0, y: 0, w: 1400, h: 700, rotation: 0, heightMm: 750, wingWidthMm: 600, layoutConfirmed: true },
      { id: 'LOCK-B', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight', productId: 'P-KEEP', label: '目标桌', x: 2500, y: 0, w: 1200, h: 600, rotation: 90, heightMm: 750, wingWidthMm: 500, mirrorX: true, mirrorY: false, layoutConfirmed: true },
      { id: 'LOCK-C', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'chair-office', productId: '', label: '靠墙椅', x: 10000, y: 4000, w: 800, h: 800, rotation: 0, heightMm: 900, wingWidthMm: 550, layoutConfirmed: true },
      { id: 'LOCK-E', kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'chair-office', productId: '', label: '来源椅', x: 6000, y: 3000, w: 600, h: 600, rotation: 0, heightMm: 900, wingWidthMm: 550, layoutConfirmed: true },
    ]
    draft.objects.find(item => item.id === 'LOCK-B').productSelection = { product: { id: 'P-KEEP', name: '保留商品' }, cartLineId: 'CART-KEEP', sourceCanvasRevision: draft.canvasRevision || 1 }
    draft.cart = [{ id: 'CART-KEEP', projectId: 'OFFICE-PROJECT-001', productId: 'P-KEEP', zoneId: 'ROOM', zoneName: '锁定样式空间', qty: 1 }]
    draft.floorPlan = null
    draft.spaceTemplate = null
    draft.canvasMode = 'overview'
    draft.designZoneId = null
    localStorage.setItem(key, JSON.stringify(draft))
  }, storageKey)
  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await seedState()
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=ROOM', { waitUntil: 'networkidle' })
  await canvas().waitFor()
  await canvas().locator('[data-id="LOCK-A"]').waitFor()

  // 1. 快捷键锁定单件家具：可选中、显示锁标识，写入口保持可用以便解锁。
  await choose('LOCK-A')
  await page.getByTestId('toggle-furniture-lock').waitFor()
  assert.equal(await page.getByTestId('toggle-furniture-lock').innerText(), '锁定')
  await page.keyboard.press('Control+Alt+l')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.find(item => item.id === 'LOCK-A')?.locked === true
  })
  assert.equal(await canvas().locator('[data-id="LOCK-A"]').getAttribute('data-locked'), 'true')
  assert.equal(await page.locator('[data-testid="furniture-lock-badge"][data-furniture-id="LOCK-A"]').isVisible(), true, '锁定家具显示锁标识')
  assert.equal(await page.getByTestId('toggle-furniture-lock').innerText(), '解锁')
  await page.screenshot({ path: outDir + '/01-furniture-locked.png', animations: 'disabled' })

  // 2. 锁定家具可选中查看（右键尺寸弹窗），但拖动被拦截且位置不变。
  const beforeA = await furniture('LOCK-A')
  const box = await canvas().locator('[data-id="LOCK-A"]').boundingBox()
  assert.ok(box)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 180, box.y + box.height / 2 + 120, { steps: 4 })
  await page.mouse.up()
  await status('已锁定，请先解锁后再移动家具')
  assert.deepEqual([(await furniture('LOCK-A')).x, (await furniture('LOCK-A')).y], [beforeA.x, beforeA.y], '锁定家具拖动不改变位置')

  // 3. 锁定家具删除（快捷键与按钮）被拦截，右键弹窗可查看并拦截镜像等变换。
  await choose('LOCK-A')
  await page.keyboard.press('Delete')
  await status('已锁定，请先解锁后再删除家具')
  assert.ok(await furniture('LOCK-A'), '锁定家具快捷键删除被拦截')
  await page.getByRole('button', { name: '删除选中模块', exact: true }).click()
  assert.ok(await furniture('LOCK-A'), '锁定家具按钮删除被拦截')
  await canvas().locator('[data-id="LOCK-A"]').click({ button: 'right' })
  const dialog = page.getByTestId('furniture-size-dialog')
  await dialog.waitFor()
  assert.ok((await dialog.getByRole('dialog').innerText()).includes('（已锁定）'), '右键尺寸弹窗显示锁定状态')
  await dialog.getByTestId('size-dialog-mirror').click()
  await dialog.getByRole('alert').filter({ hasText: '已锁定，请先解锁后再镜像家具' }).waitFor()
  assert.equal((await furniture('LOCK-A')).mirrorX, beforeA.mirrorX, '锁定家具镜像被拦截')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })

  // 4. store 层对移动、旋转、缩放、替换的写入门槛。
  const guardMessages = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return {
      rotate: store.rotateFurnitureGroup(['LOCK-A'], 'ROOM'),
      move: store.moveFurnitureGroup(['LOCK-A'], 'ROOM', 120, 80),
      resize: store.resizeFurniture('LOCK-A', 2000, 900),
      resizeBatch: store.resizeFurnitureBatch(['LOCK-A'], 2000, 900),
      replace: store.replaceFurnitureModule('LOCK-A', 'chair-office'),
    }
  })
  for (const [name, message] of Object.entries(guardMessages)) assert.match(String(message), /已锁定，请先解锁后再/, `${name} 写入口拦截锁定家具`)
  assert.deepEqual(await furniture('LOCK-A'), beforeA, '拦截后锁定家具保持不变')

  // 5. 锁定/解锁可撤销、重做；刷新后锁定状态保留。
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.objects.find(item => item.id === 'LOCK-A')?.locked
  })
  assert.equal(await page.locator('[data-testid="furniture-lock-badge"][data-furniture-id="LOCK-A"]').count(), 0, '撤销后锁标识消失')
  await page.keyboard.press('Control+y')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.find(item => item.id === 'LOCK-A')?.locked === true
  })
  await page.waitForTimeout(450)
  await page.reload({ waitUntil: 'networkidle' })
  await canvas().waitFor()
  await canvas().locator('[data-id="LOCK-A"][data-locked="true"]').waitFor()
  assert.equal((await furniture('LOCK-A')).locked, true, '刷新后锁定状态保留')
  assert.equal((await state()).furnitureStyleClipboard, null, '样式剪贴板不随刷新持久化')

  // 6. 复制样式：工具栏复制 + 已锁定来源可复制；粘贴到锁定目标被拦截。
  await choose('LOCK-E')
  await page.getByTestId('copy-furniture-style').click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.furnitureStyleClipboard?.style?.label === '来源椅'
  })
  const copiedStyle = (await state()).furnitureStyleClipboard.style
  assert.deepEqual(copiedStyle, {
    furnitureTemplateId: 'chair-office', label: '来源椅',
    w: 600, h: 600, heightMm: 900, wingWidthMm: 550,
  }, '样式快照只包含约定样式字段')
  const beforeLockedA = await furniture('LOCK-A')
  await choose('LOCK-A')
  await page.keyboard.press('Control+Alt+v')
  await status('已锁定，请先解锁后再粘贴样式')
  assert.deepEqual(await furniture('LOCK-A'), beforeLockedA, '锁定家具不接受样式粘贴')

  // 7. 粘贴样式只改样式字段；位置/旋转/商品绑定/锁定状态保留；可撤销重做。
  const beforeB = await furniture('LOCK-B')
  await choose('LOCK-B')
  await page.getByTestId('paste-furniture-style').click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.find(item => item.id === 'LOCK-B')?.label === '来源椅'
  })
  const pastedB = await furniture('LOCK-B')
  assert.equal(pastedB.furnitureTemplateId, 'chair-office')
  assert.equal(pastedB.label, '来源椅')
  assert.equal(pastedB.w, 600)
  assert.equal(pastedB.h, 600)
  assert.equal(pastedB.heightMm, 900)
  assert.equal(pastedB.wingWidthMm, 550)
  assert.equal(pastedB.mirrorX, undefined)
  assert.equal(pastedB.mirrorY, undefined)
  for (const key of ['id', 'kind', 'zoneId', 'x', 'y', 'rotation', 'productId', 'productSelection']) {
    assert.deepEqual(pastedB[key], beforeB[key], `粘贴样式不改变 ${key}`)
  }
  assert.equal(pastedB.locked, undefined, '粘贴样式不改变锁定状态')
  assert.equal(pastedB.layoutConfirmed, false, '粘贴样式后排版待确认')
  await page.screenshot({ path: outDir + '/02-style-pasted.png', animations: 'disabled' })
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.find(item => item.id === 'LOCK-B')?.label === '目标桌'
  })
  assert.deepEqual(await furniture('LOCK-B'), beforeB, '撤销恢复原样式')
  await page.keyboard.press('Control+y')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.find(item => item.id === 'LOCK-B')?.label === '来源椅'
  })

  // 8. 锁定来源可复制样式；涉及尺寸/款式时校验占地，失败保留原对象。
  await choose('LOCK-A')
  await page.keyboard.press('Control+Alt+c')
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.furnitureStyleClipboard?.style?.label === '源样式桌'
  })
  const beforeC = await furniture('LOCK-C')
  await choose('LOCK-C')
  await page.keyboard.press('Control+Alt+v')
  await status('无法粘贴样式：')
  assert.deepEqual(await furniture('LOCK-C'), beforeC, '占地校验失败保留原对象')
  const copiedAfterFail = await state()
  assert.equal(copiedAfterFail.objects.find(item => item.id === 'LOCK-C').label, '靠墙椅')

  // 9. 工具栏锁定/解锁按钮；复制锁定家具得到未锁定副本。
  await choose('LOCK-E')
  await page.getByTestId('toggle-furniture-lock').evaluate(el => el.click())
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.find(item => item.id === 'LOCK-E')?.locked === true
  })
  await page.getByTestId('toggle-furniture-lock').evaluate(el => el.click())
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return !store.objects.find(item => item.id === 'LOCK-E')?.locked
  })
  await choose('LOCK-A')
  const beforeIds = new Set((await state()).objects.map(item => item.id))
  await page.getByTestId('duplicate-selection').evaluate(el => el.click())
  await page.waitForFunction(count => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.filter(item => item.kind === 'furniture').length === count + 1
  }, 4)
  const copied = (await state()).objects.find(item => item.kind === 'furniture' && !beforeIds.has(item.id))
  assert.equal(copied?.locked, undefined, '复制锁定家具得到未锁定副本')

  assert.deepEqual(errors, [])
  console.log('家具锁定与样式粘贴 UI 通过：单件锁定可选中查看、拖动/删除/批量变换拦截、撤销重做与刷新一致；样式复制粘贴只改约定字段、占地失败保留原对象、锁定目标拒绝粘贴、复制件不继承锁定。全部 API 模拟。')
} catch (failure) {
  await debugPage?.screenshot({ path: outDir + '/failure.png' }).catch(() => {})
  throw failure
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
