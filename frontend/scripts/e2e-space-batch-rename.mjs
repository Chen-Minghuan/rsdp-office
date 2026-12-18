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
  const zone = (id, name, x, extra = {}) => ({
    id, kind: 'zone', name, zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', x, y: 0, w: 4000, h: 3000,
    actualWidthMm: 4000, actualDepthMm: 3000, reviewUnit: 'mm', polygon: [[x, 0], [x + 4000, 0], [x + 4000, 3000], [x, 3000]],
    sourcePolygon: [[x, 0], [x + 4000, 0], [x + 4000, 3000], [x, 3000]], sourceYAxis: 'down', geometrySource: 'manual_geometry', evidenceKind: 'MANUAL',
    confirmed: true, reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' }, ...extra,
  })
  const furniture = { id: 'FURN-A', kind: 'furniture', zoneId: 'RENAME-A', furnitureTemplateId: 'desk-straight', productId: '', label: '保留家具', x: 500, y: 500, w: 1200, h: 600, rotation: 0, layoutConfirmed: true }
  const longName = '长'.repeat(180)
  let savedCanvas = {
    projectId: 'OFFICE-PROJECT-001', revision: 12, schemeToken: 'revision-12', files: [], mode: 'overview', designZoneId: null, blank: false,
    objects: [
      zone('RENAME-A', '会议室 A', 0), zone('RENAME-B', '会议室 B', 6000),
      zone('RENAME-C', '锁定空间 C', 12000, { locked: true }), zone('RENAME-D', longName, 18000),
      furniture,
    ],
  }
  let puts = 0
  let saveGate, failNextSave
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/v1/office/projects' && request.method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [{
        projectId: 'OFFICE-PROJECT-001', name: '空间批量重命名测试',
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
        floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层', sortOrder: 1 }],
      }] } })
    }
    if (path.endsWith('/cart') && request.method() === 'GET') return route.fulfill({ json: { code: 200, data: [] } })
    if (path.endsWith('/canvas/cart-transaction')) {
      const { canvas, cart } = request.postDataJSON()
      puts++
      if (saveGate) await saveGate
      if (failNextSave) {
        failNextSave = false
        return route.fulfill({ json: { code: 409, message: '空间名称已存在，请修改后重试' } })
      }
      savedCanvas = { ...savedCanvas, ...canvas, schemeToken: 'revision-' + canvas.revision }
      return route.fulfill({ json: { code: 200, data: { canvas: savedCanvas, cart } } })
    }
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON()
        puts++
        savedCanvas = {
          ...savedCanvas,
          objects: body.objects ?? savedCanvas.objects, files: body.files ?? savedCanvas.files,
          blank: body.blank ?? savedCanvas.blank, mode: body.mode ?? savedCanvas.mode,
          designZoneId: body.designZoneId ?? savedCanvas.designZoneId, revision: body.revision ?? savedCanvas.revision,
        }
        return route.fulfill({ json: { code: 200, data: savedCanvas } })
      }
      return route.fulfill({ json: { code: 200, data: savedCanvas } })
    }
    const data = path.endsWith('/OFFICE-PROJECT-001') ? null : []
    return route.fulfill({ json: { code: 200, data } })
  })
  const state = () => page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({
      zones: store.objects.filter(item => item.kind === 'zone').map(item => ({ id: item.id, name: item.name, locked: !!item.locked })),
      objects: store.objects, cart: store.cart, undo: store.undoStack.length, redo: store.redoStack.length,
      revision: store.canvasRevision, templateDirty: store.spaceTemplateDirty, activeZoneId: store.activeZoneId,
    }))
  })
  const zoneNames = async () => Object.fromEntries((await state()).zones.map(item => [item.id, item.name]))
  const isBatchSave = request => new URL(request.url()).pathname.endsWith('/canvas/cart-transaction') && request.method() === 'PUT'
  const waitPersist = () => page.waitForResponse(result => isBatchSave(result.request()))
  const waitCommit = () => page.getByText('正在提交画布和选品…', { exact: true }).waitFor({ state: 'hidden' })
  const waitStatus = text => page.getByRole('status').filter({ hasText: text }).waitFor()
  const toggle = page.getByTestId('batch-space-toggle')
  const renameButton = page.getByTestId('batch-rename-spaces')
  const panel = page.getByTestId('batch-rename-panel')
  const commandbar = page.locator('.review-room-commandbar')
  const checkbox = id => page.getByTestId('batch-check-' + id)
  const prefixInput = page.getByTestId('batch-rename-prefix')
  const suffixInput = page.getByTestId('batch-rename-suffix')
  const prefixConfirm = page.getByTestId('batch-rename-prefix-confirm')
  const suffixConfirm = page.getByTestId('batch-rename-suffix-confirm')
  const undoButton = page.locator('.review-history button[aria-label="撤销"]')
  const redoButton = page.locator('.review-history button[aria-label="恢复"]')

  await page.goto(baseUrl + '/canvas?floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.locator('.review-room-item').nth(3).waitFor()
  assert.equal(await page.locator('.review-room-item').count(), 4)

  assert.equal(await commandbar.isVisible(), false, '普通模式不显示批量操作栏')
  assert.equal(await renameButton.isVisible(), false, '普通模式不显示批量重命名入口')
  await toggle.click()
  assert.equal(await commandbar.isVisible(), false, '批量模式零选择时隐藏批量操作栏')
  assert.equal(await renameButton.isVisible(), false, '零选择时隐藏批量重命名入口')

  const activeBefore = (await state()).activeZoneId
  await checkbox('RENAME-A').check()
  assert.match(await page.getByTestId('batch-selected-count').innerText(), /已选\s*1\s*项/)
  assert.equal(await commandbar.isVisible(), true)
  assert.equal(await renameButton.isVisible(), true)
  assert.equal((await state()).activeZoneId, activeBefore, '勾选不改变画布当前选中空间')
  await renameButton.click()
  await panel.waitFor()
  assert.equal(await prefixConfirm.isDisabled(), true, '空前缀不可提交')
  assert.equal(await suffixConfirm.isDisabled(), true, '空后缀不可提交')

  const beforePrefix = await state()
  await prefixInput.fill('  北区  ')
  assert.equal(await prefixConfirm.isEnabled(), true)
  let releaseSave
  saveGate = new Promise(resolve => { releaseSave = resolve })
  const firstRequest = page.waitForRequest(isBatchSave)
  const prefixSaved = waitPersist()
  await prefixConfirm.click()
  await firstRequest
  assert.deepEqual(await state(), beforePrefix, '收到保存回执前不改画布和历史')
  assert.equal(await page.getByRole('status').filter({ hasText: '已批量重命名' }).count(), 0)
  releaseSave()
  saveGate = null
  await prefixSaved
  await waitStatus('已批量重命名 1 个空间')
  let current = await state()
  assert.deepEqual(await zoneNames(), {
    'RENAME-A': '北区-会议室 A', 'RENAME-B': '会议室 B', 'RENAME-C': '锁定空间 C', 'RENAME-D': longName,
  })
  assert.deepEqual(current.objects.find(item => item.id === 'FURN-A'), beforePrefix.objects.find(item => item.id === 'FURN-A'), '批量改名不影响家具')
  assert.deepEqual(current.cart, beforePrefix.cart)
  assert.equal(current.undo, beforePrefix.undo + 1, '批量重命名只生成一条撤销记录')
  assert.equal(current.revision, beforePrefix.revision + 1)
  assert.equal(current.templateDirty, true, '改名标记空间模板需更新')
  assert.equal(current.activeZoneId, activeBefore, '批量改名不改变画布当前选中空间')
  assert.equal(await prefixInput.inputValue(), '', '提交后清空前缀输入')
  assert.equal(savedCanvas.objects.find(item => item.id === 'RENAME-A').name, '北区-会议室 A', '改名写入画布保存')

  await checkbox('RENAME-B').check()
  assert.match(await page.getByTestId('batch-selected-count').innerText(), /已选\s*2\s*项/)
  const beforeSuffix = await state()
  await suffixInput.fill('2026')
  const suffixSaved = waitPersist()
  await suffixConfirm.click()
  await suffixSaved
  await waitCommit()
  current = await state()
  assert.deepEqual(await zoneNames(), {
    'RENAME-A': '北区-会议室 A-2026', 'RENAME-B': '会议室 B-2026', 'RENAME-C': '锁定空间 C', 'RENAME-D': longName,
  })
  assert.equal(current.undo, beforeSuffix.undo + 1, '两个空间的整批改名共用一条撤销记录')
  assert.equal(current.revision, beforeSuffix.revision + 1)
  assert.equal(savedCanvas.objects.find(item => item.id === 'RENAME-B').name, '会议室 B-2026')

  const undoPersist = waitPersist()
  await undoButton.click()
  await undoPersist
  await waitCommit()
  assert.deepEqual(await zoneNames(), {
    'RENAME-A': '北区-会议室 A', 'RENAME-B': '会议室 B', 'RENAME-C': '锁定空间 C', 'RENAME-D': longName,
  })
  assert.equal((await state()).redo, 1)
  const redoPersist = waitPersist()
  await redoButton.click()
  await redoPersist
  await waitCommit()
  assert.deepEqual(await zoneNames(), {
    'RENAME-A': '北区-会议室 A-2026', 'RENAME-B': '会议室 B-2026', 'RENAME-C': '锁定空间 C', 'RENAME-D': longName,
  })

  await checkbox('RENAME-A').uncheck()
  await checkbox('RENAME-B').uncheck()
  assert.equal(await panel.isVisible(), false, '清空勾选后关闭批量重命名面板')
  assert.equal(await commandbar.isVisible(), false)
  const beforeLocked = await state()
  const putsBeforeLocked = puts
  await checkbox('RENAME-C').click()
  await waitStatus('已锁定，请先解锁')
  assert.equal(await checkbox('RENAME-C').isChecked(), false, '锁定空间无法加入批量选择')
  assert.equal(await renameButton.isVisible(), false)
  assert.deepEqual(await state(), beforeLocked, '点击锁定勾选框时不改动画布、历史与版本')
  assert.equal(puts, putsBeforeLocked, '锁定空间被跳过时不触发保存')

  await checkbox('RENAME-D').check()
  await renameButton.click()
  await panel.waitFor()
  const beforeMixed = await state()
  const beforeInvalid = puts
  await checkbox('RENAME-A').check()
  await prefixInput.fill('北'.repeat(40))
  await prefixConfirm.click()
  await page.getByText('完整空间名称不能超过 200 个字符', { exact: false }).waitFor()
  assert.equal(puts, beforeInvalid, '有任一完整名称过长时不发送保存请求')
  assert.deepEqual(await state(), beforeMixed, '长度校验失败保留同批较短房间原名')
  assert.equal(await prefixInput.inputValue(), '北'.repeat(40), '保留输入供用户修正')
  await checkbox('RENAME-A').uncheck()

  await prefixInput.fill('东区')
  failNextSave = true
  const rejected = waitPersist()
  await prefixConfirm.click()
  await rejected
  await page.getByRole('alert').filter({ hasText: '空间名称已存在' }).waitFor()
  assert.deepEqual(await state(), beforeMixed, '服务端拒绝时保留之前的画布与撤销记录')
  assert.equal(await prefixInput.inputValue(), '东区')
  assert.equal(await page.getByRole('status').filter({ hasText: '已批量重命名 1 个空间' }).count(), 0)

  const mixedSaved = waitPersist()
  await prefixConfirm.click()
  await mixedSaved
  await waitStatus('已批量重命名 1 个空间')
  current = await state()
  assert.deepEqual(await zoneNames(), {
    'RENAME-A': '北区-会议室 A-2026', 'RENAME-B': '会议室 B-2026', 'RENAME-C': '锁定空间 C', 'RENAME-D': '东区-' + longName,
  })
  assert.equal(current.undo, beforeMixed.undo + 1)
  assert.equal(current.revision, beforeMixed.revision + 1)
  assert.equal(savedCanvas.objects.find(item => item.id === 'RENAME-D').name, '东区-' + longName)

  await prefixInput.fill('草稿')
  await checkbox('RENAME-D').uncheck()
  assert.equal(await panel.isVisible(), false, '零选择时关闭面板并丢弃草稿')
  assert.equal(await renameButton.isVisible(), false)
  await checkbox('RENAME-A').check()
  await renameButton.click()
  await panel.waitFor()
  assert.equal(await prefixInput.inputValue(), '', '重新打开面板时草稿已重置')
  assert.equal(await suffixInput.inputValue(), '')

  await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    workspace.currentProject.leader.permissions = ['READ']
  })
  await page.waitForFunction(() => document.querySelector('[data-testid="batch-space-toggle"]')?.disabled === true)
  assert.equal(await toggle.isDisabled(), true, 'READ 成员禁用批量模式')
  assert.equal(await renameButton.isVisible(), false, 'READ 成员隐藏批量重命名入口')
  assert.equal(await panel.isVisible(), false, 'READ 上下文变化关闭重命名面板')
  assert.equal(await page.locator('.review-room-batch-check').count(), 0, '权限变化退出批量模式并清空勾选')
  await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    workspace.currentProject.leader.permissions = ['READ', 'EDIT']
  })
  await page.waitForFunction(() => document.querySelector('[data-testid="batch-space-toggle"]')?.disabled === false)

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.locator('.review-room-item').nth(3).waitFor()
  assert.deepEqual(await zoneNames(), {
    'RENAME-A': '北区-会议室 A-2026', 'RENAME-B': '会议室 B-2026', 'RENAME-C': '锁定空间 C', 'RENAME-D': '东区-' + longName,
  }, '刷新后保留批量重命名结果')
  assert.deepEqual(errors, [])
  console.log('空间批量重命名 UI 模拟通过，覆盖保存前无成功提示、完整名称超长、服务端拒绝与重试、撤销重做和权限。')
} finally {
  if (browser) await browser.close()
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit').catch(() => {})
  }
}
