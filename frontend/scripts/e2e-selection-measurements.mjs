import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir } from 'node:fs/promises'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'

// 选中对象间距标注 UI 回归（模拟 API）：
// 未选中不显示；单选家具显示与其他类型的最近净距；多选家具增加组内净距；
// 通道按左右两侧取最近家具；建筑标注/设施/布置区参与跨类型量测；「间距」开关独立控制。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const outDir = process.env.OUT_DIR || '../output/selection-measurements'
await mkdir(outDir, { recursive: true })
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1700, height: 1100 } })
  const defaultProject = {
    projectId: 'OFFICE-PROJECT-001', name: '间距量测项目', customerRequirements: '', requirementsRevision: 1,
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], referenceImages: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const { pathname } = new URL(route.request().url())
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, message: '成功', data }) })
    if (pathname === '/api/v1/office/projects' && route.request().method() === 'GET') return respond([defaultProject])
    return respond(pathname.endsWith('/OFFICE-PROJECT-001') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const state = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('rsdp-office-v01'))
    return key ? JSON.parse(localStorage.getItem(key)) : null
  })
  const zoneState = () => state().then(value => value.objects.find(item => item.id === 'ROOM-001'))
  const furnitureOf = () => state().then(value => value.objects.filter(object => object.kind === 'furniture' && object.zoneId === 'ROOM-001'))

  const measurementLayer = page.locator('svg[data-testid="canvas-measurements"]')
  const measureItems = () => measurementLayer.locator('[data-measure-kind]')
  const kindCount = kind => measurementLayer.locator('[data-measure-kind="' + kind + '"]').count()

  async function zoneBox() {
    const box = await page.locator('polygon[data-id="ROOM-001"]').boundingBox()
    assert.ok(box, '空间轮廓应渲染')
    return box
  }
  async function dragOnZone(left, top, right, bottom) {
    const box = await zoneBox()
    await page.mouse.move(box.x + box.width * left, box.y + box.height * top)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * right, box.y + box.height * bottom, { steps: 8 })
    await page.mouse.up()
  }
  async function selectFurniture(id, modifiers = []) {
    await page.locator('[data-testid="office-scene-board"] [data-id="' + id + '"]').click({ modifiers })
    await measureItems().first().waitFor()
  }
  /** 建筑标注可能被家具完全覆盖：直接向标注元素派发 Shift+pointerdown，验证加选逻辑。 */
  async function shiftPointerDown(locator) {
    const box = await locator.boundingBox()
    assert.ok(box, '标注元素应渲染')
    await locator.evaluate((element, point) => {
      element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1, shiftKey: true, clientX: point.x, clientY: point.y }))
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
  }
  /** 连线标注模式下，向被覆盖的对象派发普通 pointerdown，命中其自身的处理函数。 */
  async function pointerDownOn(locator) {
    const box = await locator.boundingBox()
    assert.ok(box, '元素应渲染')
    await locator.evaluate((element, point) => {
      element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 2, clientX: point.x, clientY: point.y }))
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
  }
  async function clickChannel(id, modifiers = []) {
    const band = page.locator('[data-testid="office-scene-board"] [data-channel-id="' + id + '"]').first()
    const box = await band.boundingBox()
    assert.ok(box, '通道条带应渲染')
    for (let fy = 0.08; fy < 0.95; fy += 0.08) {
      for (const fx of [0.5, 0.25, 0.75]) {
        const x = box.x + box.width * fx
        const y = box.y + box.height * fy
        const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-channel-id]')?.getAttribute('data-channel-id') || '', [x, y])
        if (hit !== id) continue
        for (const modifier of modifiers) await page.keyboard.down(modifier)
        try { await page.mouse.click(x, y) } finally {
          for (const modifier of [...modifiers].reverse()) await page.keyboard.up(modifier)
        }
        return true
      }
    }
    return false
  }

  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '加载工装示例（可撤销）', exact: true }).click()
  await confirmAllReviews(page)
  await page.getByRole('button', { name: '进入家具排版 →', exact: true }).click()
  await page.getByTestId('tab-auto-layout').click()
  // 预览前先放一个设施（设施不影响排版），用于选中后量测预览家具。
  await page.getByTestId('toolbar-facilities').click()
  await page.getByTestId('facility-tool-POWER_OUTLET').click()
  await dragOnZone(0.03, 0.94, 0.07, 0.98)
  await page.getByTestId('facility-editor').waitFor()
  await page.keyboard.press('Escape')
  await page.getByTestId('functional-category-workstation').click()
  // 0. 布局预览（尚未应用）的家具也必须参与测距：选中设施应能测到预览家具。
  await page.getByTestId('layout-plan-preview').waitFor()
  assert.ok(await page.locator('[data-preview-id]').count() > 0, '自动排版应生成方案预览')
  await shiftPointerDown(page.locator('[data-testid="office-scene-board"] [data-facility-id]').first())
  const previewFurnitureLabel = measurementLayer.locator('[data-measure-kind="furniture"]').first()
  await previewFurnitureLabel.waitFor()
  const previewFurnitureId = (await previewFurnitureLabel.getAttribute('data-measure-id')).split(':')[1]
  assert.ok(await page.locator('[data-preview-id="' + previewFurnitureId + '"]').count() >= 1, '测到的是布局预览家具')
  await page.keyboard.press('Escape')
  assert.equal(await measureItems().count(), 0, '清除选中后预览间距消失')
  // 直接点击预览家具：它也能被选中来查看最近距离。
  await page.locator('[data-preview-id]').first().click()
  await measurementLayer.locator('[data-measure-kind="furniture"]').first().waitFor()
  assert.ok(await measureItems().count() >= 1, '点击预览家具后显示其最近距离')
  await page.keyboard.press('Escape')
  await page.getByTestId('apply-layout').click()
  await measurementLayer.waitFor()

  // 1. 未选中对象：不显示任何间距。
  assert.equal(await measureItems().count(), 0, '未选中对象时不显示间距标注')

  // 2. 单选家具：至少给出与最近另一件家具的净距；选中对象自身不参与。
  let furniture = await furnitureOf()
  assert.ok(furniture.length >= 3, '自动排版应生成多件家具')
  await selectFurniture(furniture[0].id)
  assert.equal(await kindCount('furniture'), 1, '单选家具只标一件最近家具')
  const single = measureItems().first()
  assert.ok(Number(await single.getAttribute('data-measure-mm')) >= 0, '家具净距应为非负毫米数')
  assert.ok((await single.textContent()).includes('mm'), '间距文字包含毫米值')
  assert.ok((await single.getAttribute('data-measure-id')).includes(furniture[0].id) === false, '不测量选中家具自身')

  // 3. 多选家具：两两净距（3 件家具 = 3 对）。
  await selectFurniture(furniture[1].id, ['Shift'])
  assert.equal(await measurementLayer.locator('[data-measure-label="组内"]').count(), 1, '两件家具只有一对')
  await selectFurniture(furniture[2].id, ['Shift'])
  assert.equal(await measurementLayer.locator('[data-measure-label="组内"]').count(), 3, '三件家具三对两两净距')

  // 4. 添加纵向通道：选中家具时出现通道净距。
  await page.keyboard.press('Escape')
  await page.getByTestId('toolbar-channels').click()
  await page.getByTestId('add-channel-vertical').click()
  await page.getByTestId('toolbar-channels').click()
  await selectFurniture(furniture[0].id)
  assert.ok(await kindCount('channel') >= 1, '选中家具后显示与通道的净距')
  const channelId = (await zoneState()).layoutPreferences.channels[0].id
  assert.ok(await clickChannel(channelId), '通道条带可点击选中')
  await measureItems().first().waitFor()
  assert.ok(await kindCount('furniture') >= 1, '选中通道后仍标出左侧或右侧最近家具')
  assert.equal(await kindCount('channel'), 0, '选中通道时同类不测量自身')

  // 5. 添加设施：选中家具时出现设施净距。
  await page.getByTestId('toolbar-facilities').click()
  await page.getByTestId('facility-tool-POWER_OUTLET').click()
  await dragOnZone(0.03, 0.94, 0.07, 0.98)
  await page.getByTestId('facility-editor').waitFor()
  await selectFurniture(furniture[0].id)
  assert.ok(await kindCount('facility') >= 1, '选中家具后显示与设施的净距')

  // 6. 添加柱：选中家具时出现建筑标注净距。
  await page.getByTestId('toolbar-constraints').click()
  await page.getByTestId('constraint-tool-COLUMN').click()
  await dragOnZone(0.9, 0.04, 0.96, 0.1)
  await page.getByTestId('design-constraint-editor').waitFor()
  await selectFurniture(furniture[0].id)
  assert.ok(await kindCount('obstacle') >= 1, '选中家具后显示与建筑标注的净距')

  // 7. 添加布置区：五类距离同时可见。
  await page.getByTestId('toolbar-regions').click()
  await page.getByTestId('region-tool-rect').click()
  await dragOnZone(0.72, 0.72, 0.94, 0.94)
  await page.locator('svg[data-testid="layout-regions"] polygon[data-region-id]').waitFor()
  await selectFurniture(furniture[0].id)
  for (const kind of ['furniture', 'facility', 'obstacle', 'region', 'channel']) {
    assert.equal(await kindCount(kind), 1, '五类最近距离各一条：' + kind)
  }
  assert.ok((await measureItems().count()) >= 5, '至少显示五类间距')
  for (const item of await measureItems().all()) {
    assert.ok(Number(await item.getAttribute('data-measure-mm')) >= 0, '每条间距为非负毫米数')
    assert.ok((await item.textContent()).includes('mm'), '每条间距文字包含毫米值')
  }
  await page.screenshot({ path: outDir + '/01-selection-measurements.png', fullPage: true })

  // 8. 「间距」开关独立于「尺寸」。
  await page.getByRole('button', { name: '间距标注' }).click()
  assert.equal(await measurementLayer.count(), 0, '关闭间距后标注层不渲染')
  assert.ok(await page.locator('[data-clearance-kind]').count() > 0 || await page.locator('svg[aria-label="排版尺寸标注"]').count() > 0, '尺寸标注不受间距开关影响')
  await page.getByRole('button', { name: '间距标注' }).click()
  await measurementLayer.waitFor()
  assert.ok((await measureItems().count()) >= 5, '重新打开间距后恢复标注')

  // 9. 再加一条横向通道：选中家具时通道间距仍随最近通道更新。
  await page.getByTestId('toolbar-channels').click()
  await page.getByTestId('add-channel-horizontal').click()
  await page.getByTestId('toolbar-channels').click()
  await selectFurniture(furniture[0].id)
  assert.ok(await kindCount('channel') >= 1, '新增横向通道后仍可量测')

  // 10. Shift 跨类型多选：家具 + 柱 + 通道 → 所有两两间距，编辑卡避让。
  await selectFurniture(furniture[0].id)
  const obstacleId = (await zoneState()).obstacles[0].obstacleId
  await shiftPointerDown(page.locator('[data-testid="office-scene-board"] [data-obstacle-id="' + obstacleId + '"]').first())
  assert.ok(await kindCount('obstacle') >= 1, '加选柱后出现柱相关净距')
  assert.equal(await page.getByTestId('design-constraint-editor').count(), 0, '跨类型多选时建筑标注编辑卡避让')
  assert.ok(await clickChannel(channelId, ['Shift']), 'Shift 加选通道')
  const pairLabels = measurementLayer.locator('[data-measure-id^="pair:"]')
  assert.equal(await pairLabels.count(), 3, '家具/柱/通道两两各一条')
  const pairIds = await pairLabels.evaluateAll(items => items.map(item => item.getAttribute('data-measure-id')))
  assert.ok(pairIds.some(id => id.includes('furniture:' + furniture[0].id) && id.includes('obstacle:' + obstacleId)), '包含家具–柱')
  assert.ok(pairIds.some(id => id.includes('furniture:' + furniture[0].id) && id.includes('channel:' + channelId)), '包含家具–通道')
  assert.ok(pairIds.some(id => id.includes('obstacle:' + obstacleId) && id.includes('channel:' + channelId)), '包含柱–通道')
  assert.equal(await page.getByTestId('channel-editor').count(), 0, '跨类型多选时通道编辑卡避让')
  await page.screenshot({ path: outDir + '/02-cross-type-pairwise.png', fullPage: true })

  // 11. 上限 3：当前已选家具+柱+通道共 3 个，再加第 4 个对象被拦截。
  await page.locator('[data-testid="office-scene-board"] [data-id="' + furniture[1].id + '"]').click({ modifiers: ['Shift'] })
  assert.equal(await pairLabels.count(), 3, '第 4 个对象被拦截，仍只显示 3 对')

  // 12. 连线标注：依次点两个对象生成常驻净距，可移除；Esc 退出。
  await page.keyboard.press('Escape')
  const linksLayer = page.locator('svg[data-testid="canvas-measure-links"]')
  await page.getByRole('button', { name: '连线标注' }).click()
  await page.locator('[data-testid="office-scene-board"] [data-id="' + furniture[0].id + '"]').click()
  await pointerDownOn(page.locator('[data-testid="office-scene-board"] [data-obstacle-id="' + obstacleId + '"]').first())
  await linksLayer.locator('[data-link-id]').first().waitFor()
  assert.equal(await linksLayer.locator('[data-link-id]').count(), 1, '生成一条连线标注')
  const linkMm = Number(await linksLayer.locator('[data-link-id]').first().getAttribute('data-link-mm'))
  assert.ok(Number.isFinite(linkMm) && linkMm >= 0, '连线标注带非负毫米值')
  await linksLayer.locator('[data-link-remove]').first().click({ force: true })
  assert.equal(await linksLayer.locator('[data-link-id]').count(), 0, '点击叉号移除连线标注')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('button', { name: '连线标注' }).getAttribute('aria-pressed'), 'false', 'Esc 退出连线标注')
  await page.screenshot({ path: outDir + '/03-measure-links.png', fullPage: true })

  assert.deepEqual(errors, [])
  console.log('选中间距 UI 通过：未选中不显示、布局预览家具参与测距、单选/多选两两、上限 3、通道两侧、跨类型量测、连线标注生成与移除、间距开关独立。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
