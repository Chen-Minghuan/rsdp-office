import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'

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
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1700, height: 1100 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const source = {
    analysisId: 'CHANNEL-TEST', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '通道排版测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    rooms: [{ roomId: 'CHANNEL-ROOM', label: '培训室', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[0, 0], [16000, 0], [16000, 10000], [0, 10000]] }],
  }
  let floorPlanRequests = 0
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: [{
        projectId: 'OFFICE-PROJECT-001', name: '通道排版测试项目', customerRequirements: '', requirementsRevision: 1,
        leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], referenceImages: [],
        floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
      }] }) })
    }
    const data = path.endsWith('/floor-plan/CHANNEL-TEST') ? (floorPlanRequests++ === 0 ? source : null) : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  const zoneState = async () => (await state()).objects.find(object => object.kind === 'zone' && object.id === 'CHANNEL-ROOM')
  const furnitureState = async () => (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'CHANNEL-ROOM')
  const channelsState = async () => (await zoneState()).layoutPreferences?.channels || []
  const capacity = async () => Number((await page.getByTestId('module-capacity').innerText()).replace(/[^0-9]/g, ''))
  // 与 officeFurnitureFootprint 一致：旋转 90/270° 时物理占地围绕中心交换宽高。
  const footprint = (item) => {
    const radians = (item.rotation || 0) * Math.PI / 180
    const w = Math.abs(item.w * Math.cos(radians)) + Math.abs(item.h * Math.sin(radians))
    const h = Math.abs(item.w * Math.sin(radians)) + Math.abs(item.h * Math.cos(radians))
    return { x: item.x + (item.w - w) / 2, y: item.y + (item.h - h) / 2, w, h }
  }
  const intersectsBand = (item, channel) => {
    const rect = footprint(item)
    const clearance = channel.clearanceMm || 0
    return channel.orientation === 'vertical'
      ? rect.x < channel.offsetMm + channel.widthMm + clearance && rect.x + rect.w > channel.offsetMm - clearance
      : rect.y < channel.offsetMm + channel.widthMm + clearance && rect.y + rect.h > channel.offsetMm - clearance
  }

  await page.goto(`${baseUrl}/canvas?analysisId=CHANNEL-TEST`, { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 培训室', exact: true }).waitFor()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    for (const zone of store.objects.filter(object => object.kind === 'zone')) zone.reviewUnit = 'mm'
    store.saveLocal()
  })
  await confirmAllReviews(page)
  await page.getByRole('button', { name: '进入家具排版 →', exact: true }).click()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('functional-category-workstation').click()

  // 一字单排走课桌式网格排版（原生通道切段）。
  await page.getByRole('tab', { name: '选择排布', exact: true }).click()
  await page.getByRole('button', { name: '一字单排', exact: true }).click()
  const baseline = await capacity()
  assert.ok(baseline > 10, `基线容量异常: ${baseline}`)

  // 1. 添加纵向通道：预览容量下降，画布出现通道条带，参数落到 layoutPreferences。
  await page.getByTestId('toolbar-channels').click()
  await page.getByTestId('add-channel-vertical').click()
  await page.waitForFunction(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return (draft.objects.find(object => object.id === 'CHANNEL-ROOM')?.layoutPreferences?.channels || []).length === 1
  })
  assert.equal((await page.getByTestId('layout-channels').locator('[data-channel-id]').count()), 1)
  const withChannel = await capacity()
  assert.ok(withChannel < baseline, `加通道后容量应下降: ${withChannel} !< ${baseline}`)

  // 1.8 复制与连续放置：属性继承、独立 ID、Esc / 右键 / 结束按钮及快捷键。
  const copySource = (await channelsState())[0]
  await page.getByTestId('copy-channel-' + copySource.id).click()
  await page.getByTestId('channel-placement-controls').waitFor()
  await page.getByTestId('channel-popover').waitFor({ state: 'hidden' })
  const copyStrip = await page.getByTestId('layout-channels').locator('[data-channel-id="' + copySource.id + '"]').boundingBox()
  assert.ok(copyStrip, '复制源通道条带不可见')
  const copyY = copyStrip.y + Math.min(copyStrip.height / 2, 180)
  const copyX = copyStrip.x + copyStrip.width / 2
  const copyPoints = [{ x: copyX + 120, y: copyY }, { x: copyX - 120, y: copyY }, { x: copyX + 260, y: copyY }]
  await page.mouse.move(copyPoints[0].x, copyPoints[0].y)
  await page.getByTestId('channel-placement-preview').waitFor()
  await page.mouse.click(copyPoints[0].x, copyPoints[0].y)
  await page.waitForFunction(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return (draft.objects.find(object => object.id === 'CHANNEL-ROOM')?.layoutPreferences?.channels || []).length === 2
  })
  await page.mouse.click(copyPoints[1].x, copyPoints[1].y)
  await page.waitForFunction(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return (draft.objects.find(object => object.id === 'CHANNEL-ROOM')?.layoutPreferences?.channels || []).length === 3
  })
  await page.keyboard.press('Escape')
  await page.getByTestId('channel-placement-controls').waitFor({ state: 'hidden' })
  assert.equal((await channelsState()).length, 3, 'Esc 只退出放置，保留已添加通道')
  await page.getByTestId('channel-editor').waitFor()
  const lastPlaced = (await channelsState()).at(-1)
  const placedZone = await zoneState()
  const xs = placedZone.polygon.map(point => point[0])
  const ys = placedZone.polygon.map(point => point[1])
  const expectedPosition = lastPlaced.offsetMm - (lastPlaced.orientation === 'vertical' ? Math.min(...xs) : Math.min(...ys))
  assert.equal(Number(await page.getByLabel('通道属性位置（毫米）').inputValue()), Math.round(expectedPosition), 'Esc 后详情卡必须回选最后放置的通道')

  await page.keyboard.press('Control+v')
  await page.getByTestId('channel-placement-controls').waitFor()
  await page.mouse.click(copyPoints[2].x, copyPoints[2].y)
  await page.waitForFunction(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return (draft.objects.find(object => object.id === 'CHANNEL-ROOM')?.layoutPreferences?.channels || []).length === 4
  })
  await page.mouse.click(copyPoints[2].x, copyPoints[2].y, { button: 'right' })
  await page.getByTestId('channel-placement-controls').waitFor({ state: 'hidden' })
  assert.equal((await channelsState()).length, 4, '右键只退出放置，保留已添加通道')
  const copiedChannels = await channelsState()
  assert.equal(new Set(copiedChannels.map(item => item.id)).size, 4, '每次放置必须生成独立通道 ID')
  for (const item of copiedChannels.slice(1)) {
    assert.equal(item.orientation, copySource.orientation)
    assert.equal(item.widthMm, copySource.widthMm)
    assert.equal(item.clearanceMm, copySource.clearanceMm)
    assert.equal(item.startMm, copySource.startMm)
    assert.equal(item.endMm, copySource.endMm)
    assert.equal(item.fromSecondRow, copySource.fromSecondRow)
  }
  const persistedAfterCopy = await state()
  assert.equal('channelClipboard' in persistedAfterCopy, false, '复制快照不得持久化')
  assert.equal('channelPlacement' in persistedAfterCopy, false, '连续放置状态不得持久化')

  // 恢复原单通道基线；随后验证画布 Ctrl+C / Ctrl+V 和顶部结束按钮。
  await page.evaluate(sourceId => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === 'CHANNEL-ROOM')
    store.updateZoneChannels('CHANNEL-ROOM', zone.layoutPreferences.channels.filter(item => item.id === sourceId))
  }, copySource.id)
  await page.waitForFunction(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return (draft.objects.find(object => object.id === 'CHANNEL-ROOM')?.layoutPreferences?.channels || []).length === 1
  })
  const sourceStrip = page.getByTestId('layout-channels').locator('[data-channel-id="' + copySource.id + '"]')
  await sourceStrip.click()
  await page.getByTestId('channel-editor').waitFor()
  await page.keyboard.press('Control+v')
  await page.getByTestId('channel-placement-controls').waitFor()
  await page.getByTestId('channel-stop-placement').click()
  await page.getByTestId('channel-placement-controls').waitFor({ state: 'hidden' })
  assert.equal((await channelsState()).length, 1, '结束放置按钮不得额外生成通道')

  // 列表默认收起且单条展开；每个复制入口都必须使用本行通道并立即进入放置。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === 'CHANNEL-ROOM')
    store.updateZoneChannels('CHANNEL-ROOM', [
      zone.layoutPreferences.channels[0],
      { ...zone.layoutPreferences.channels[0], id: 'CHANNEL-COPY-SECOND', offsetMm: 5000, widthMm: 500 },
      { ...zone.layoutPreferences.channels[0], id: 'CHANNEL-COPY-THIRD', offsetMm: 9000, widthMm: 700 },
    ])
  })
  await page.waitForFunction(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return (draft.objects.find(object => object.id === 'CHANNEL-ROOM')?.layoutPreferences?.channels || []).length === 3
  })
  await page.getByTestId('toolbar-channels').click()
  assert.equal(await page.locator('[data-testid^="channel-details-"]:visible').count(), 0, '通道详情默认全部收起')
  const copyRows = await channelsState()
  await page.getByTestId('channel-toggle-' + copyRows[0].id).click()
  await page.getByTestId('channel-details-' + copyRows[0].id).waitFor()
  await page.getByTestId('channel-toggle-' + copyRows[1].id).click()
  await page.getByTestId('channel-details-' + copyRows[1].id).waitFor()
  assert.equal(await page.locator('[data-testid^="channel-details-"]:visible').count(), 1, '同时只能展开一条通道')
  assert.equal(await page.getByTestId('channel-details-' + copyRows[0].id).count(), 0)

  for (const source of copyRows.slice(0, 3)) {
    await page.getByTestId('copy-channel-' + source.id).click()
    await page.getByTestId('channel-placement-controls').waitFor()
    const placementSource = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').channelPlacement?.sourceId)
    assert.equal(placementSource, source.id, '复制并放置必须使用当前行通道')
    assert.equal(await page.getByTestId('channel-popover').count(), 0, '复制后必须关闭面板露出画布')
    await page.keyboard.press('Escape')
    await page.getByTestId('channel-placement-controls').waitFor({ state: 'hidden' })
    await page.getByTestId('toolbar-channels').click()
  }

  // 输入框保留原生复制粘贴，不启动通道放置。
  await page.getByTestId('channel-toggle-' + copyRows[1].id).click()
  const widthInput = page.getByTestId('channel-details-' + copyRows[1].id).getByLabel('通道宽度（毫米）')
  await widthInput.focus()
  await page.keyboard.press('Control+v')
  assert.equal(await page.getByTestId('channel-placement-controls').count(), 0, '输入框内 Ctrl+V 不得启动通道放置')

  // 面板打开且处于其他工具时，Ctrl+V 仍能粘贴，并自动关闭面板、切回选择工具。
  await widthInput.blur()
  await page.getByTestId('toolbar-channels').click()
  await page.locator('button[aria-label="拖动"]').click()
  await page.getByTestId('toolbar-channels').click()
  await page.keyboard.press('Control+v')
  await page.getByTestId('channel-placement-controls').waitFor()
  assert.equal(await page.getByTestId('channel-popover').count(), 0)
  await page.getByTestId('channel-stop-placement').click()

  // 属性卡同样一键复制并放置。
  const propertyStrip = page.getByTestId('layout-channels').locator('[data-channel-id="' + copySource.id + '"]')
  await propertyStrip.click()
  await page.getByTestId('channel-editor').waitFor()
  await page.getByTestId('copy-selected-channel').click()
  await page.getByTestId('channel-placement-controls').waitFor()
  const propertyPlacementSource = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').channelPlacement?.sourceId)
  assert.equal(propertyPlacementSource, copySource.id)
  await page.keyboard.press('Escape')

  // Ctrl+左键点击画布条带直接复制并放置（浮动编辑卡被遮挡时的可靠入口）。
  const ctrlStrip = page.getByTestId('layout-channels').locator('[data-channel-id="' + copySource.id + '"]')
  await ctrlStrip.click({ modifiers: ['Control'] })
  // 非 macOS 的 Chromium 不会为 Ctrl+左键发送原生菜单事件，显式构造 MouseEvent 覆盖同一取消分支。
  if (process.platform !== 'darwin') {
    await ctrlStrip.evaluate(element => element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, ctrlKey: true })))
  }
  await page.getByTestId('channel-placement-controls').waitFor({ timeout: 5000 })
  const ctrlPlacementSource = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').channelPlacement?.sourceId)
  assert.equal(ctrlPlacementSource, copySource.id, 'Ctrl+左键的原生菜单事件不能取消复制放置')
  await ctrlStrip.click({ button: 'right' })
  await page.getByTestId('channel-placement-controls').waitFor({ state: 'hidden' })
  assert.equal((await channelsState()).length, copyRows.length, '右键只退出，不保存或移除通道')

  await ctrlStrip.click({ modifiers: ['Meta'] })
  await page.getByTestId('channel-placement-controls').waitFor()
  await page.keyboard.press('Escape')
  await page.getByTestId('channel-placement-controls').waitFor({ state: 'hidden' })

  // 底部入口保留已有快照的再次粘贴能力。
  await page.getByTestId('toolbar-channels').click()
  assert.equal(await page.getByTestId('paste-channel').isEnabled(), true)
  await page.getByTestId('paste-channel').click()
  await page.getByTestId('channel-placement-controls').waitFor()
  await page.keyboard.press('Escape')

  assert.deepEqual(errors, [], '页面运行时不应有未捕获异常')
  console.log('e2e-channel-copy: 全部断言通过')
} finally {
  await browser?.close()
  app.kill()
}
