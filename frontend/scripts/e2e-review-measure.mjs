import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 空间核对页底图测距（模拟 API + 独立预览服务）：
// 未校准只给引导不采点 → 一键尺寸校准后自动回到测距 → 水平吸轴读数、斜向宽深+斜距、
// 两点过近时提示条就地变错误并自动恢复、Esc 退出。读数来自校准比例，不写空间数据。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const outDir = process.env.OUT_DIR || '../output/review-measure'
await mkdir(outDir, { recursive: true })
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
let browser, debugPage
const errors = []
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const sourceSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="600"><rect width="1100" height="600" fill="white"/><path d="M100 100H700V500H100Z" fill="none" stroke="black" stroke-width="4"/><rect x="200" y="200" width="300" height="300" fill="none" stroke="#888" stroke-width="3"/></svg>'
  const source = {
    analysisId: 'REVIEW-TEST', status: 'awaiting_confirm', sourceName: '平面图测试.png', inputMode: 'image',
    previewUrl: 'data:image/svg+xml;base64,' + Buffer.from(sourceSvg).toString('base64'),
    previewBounds: { minX: 0, minY: 0, maxX: 1100, maxY: 600 },
    unitResolution: { canonicalUnit: 'px', confirmed: false },
    rooms: [{ roomId: 'TEST-ROOM', label: '测试会议室', roomType: 'MEETING_ROOM', polygon: [[100, 100], [700, 100], [700, 500], [100, 500]], geometrySource: 'ai_vision' }],
  }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects') return route.fulfill({ json: { code: 200, data: [{
      projectId: 'OFFICE-PROJECT-001', name: '空间核对测距',
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层' }],
    }] } })
    const data = path === '/api/v1/floor-plan/REVIEW-TEST' ? source : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const page = await context.newPage()
  debugPage = page
  errors.length = 0
  page.on('pageerror', error => errors.push(error.message))
  const hint = page.getByTestId('measure-hint')
  const readout = page.getByTestId('measure-readout')
  const overlay = page.getByTestId('review-measure')
  const pendingPoint = page.getByTestId('review-measure-pending-point')
  const preview = page.getByTestId('review-measure-preview')
  const guides = page.getByTestId('review-measure-axis-guides')
  const horizontalGuide = page.getByTestId('review-measure-horizontal-guide')
  const verticalGuide = page.getByTestId('review-measure-vertical-guide')
  async function sourceScreen(point) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.locator('[data-layer="underlay"]').evaluate((group, pt) => {
      const transformed = new DOMPoint(pt[0], pt[1]).matrixTransform(group.getScreenCTM())
      return { x: transformed.x, y: transformed.y }
    }, point)
  }
  async function moveSource(point) {
    const screen = await sourceScreen(point)
    await page.mouse.move(screen.x, screen.y)
  }
  async function clickSource(point) {
    const screen = await sourceScreen(point)
    await page.mouse.click(screen.x, screen.y)
  }

  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.goto(baseUrl + '/canvas?analysisId=REVIEW-TEST', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  const toolbar = page.locator('.review-tools')
  const toolLabels = (await toolbar.locator('.review-tool > button').allTextContents()).map(label => label.trim())
  assert.deepEqual(toolLabels, ['选择 / 缩放', '拖动画布', '尺寸校准', '测距', '编辑轮廓', '画新空间', '合并空间', '剔除区域'], '校准与测距位于编辑轮廓之前，后续工具依次右移')
  assert.equal(await toolbar.locator(':scope > i').count(), 2, '画布工具、校准测距、轮廓工具三组各由既有分隔线隔开')
  await page.screenshot({ path: outDir + '/toolbar-order.png' })
  const beforeMeasure = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects)

  // 1. 未校准：测距可用但只给引导，不采点、不出读数
  await page.getByTestId('tool-measure').click()
  await hint.waitFor()
  assert.ok(await hint.evaluate(element => element.classList.contains('contour-edit-bar')), '测距提示复用编辑轮廓的操作条')
  assert.equal(await hint.evaluate(element => !!element.closest('.review-canvas')), false, '测距提示不再浮在画布内')
  assert.equal(await page.locator('.contour-edit-bar').count(), 1, '测距时只显示当前工具的一条操作栏')
  assert.equal(await hint.getAttribute('data-state'), 'needs-calibration', '未校准提示条为校准引导')
  await clickSource([200, 200])
  await clickSource([400, 200])
  assert.equal(await readout.count(), 0, '未校准不产生读数')
  await page.screenshot({ path: outDir + '/needs-calibration.png' })

  // 2. 一键尺寸校准，应用后自动回到测距
  await page.getByTestId('measure-start-calibration').click()
  await page.getByTestId('cancel-calibration').waitFor()
  const calibrationBar = page.getByTestId('calibration-bar')
  assert.ok(await calibrationBar.evaluate(element => element.classList.contains('contour-edit-bar')), '尺寸校准提示复用编辑轮廓的操作条')
  assert.equal(await calibrationBar.evaluate(element => !!element.closest('.review-canvas')), false, '尺寸校准提示不再浮在画布内')
  await page.screenshot({ path: outDir + '/calibration-operation-bar.png' })
  assert.equal(await page.getByTestId('cancel-measure').count(), 0, '进入校准时测距采点暂停')
  for (const point of [[100, 100], [700, 100]]) await clickSource(point)
  await page.getByLabel('校准参考长度（毫米）').fill('6000')
  await page.getByRole('button', { name: '应用校准', exact: true }).click()
  await page.getByTestId('cancel-measure').waitFor()
  assert.equal(await hint.getAttribute('data-state'), 'hint', '校准完成后自动回到测距操作提示')

  // PR #84：测距是只读工具，Delete / Backspace 不得删除此前选中的整个房间。
  const beforeDelete = await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones))
  await clickSource([200, 200])
  await pendingPoint.waitFor()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  assert.equal(await page.evaluate(() => JSON.stringify(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones)), beforeDelete, '测距中的删除键不改变房间')
  assert.equal(await hint.getAttribute('data-state'), 'error', '删除键在测距操作条中给出明确提示')
  assert.ok((await hint.innerText()).includes('测距中不能删除空间'), '提示说明不能删除的原因和退出方式')
  await pendingPoint.waitFor()
  await page.keyboard.press('Escape')
  await page.getByTestId('tool-measure').click()

  // 3. 与产品选型一致：首点立即显示，悬停出现实时虚线/读数与横纵辅助线，水平近轴吸附
  await clickSource([200, 200])
  await pendingPoint.waitFor()
  assert.equal(await preview.count(), 0, '首点未移动时不显示 0mm 假读数')
  await moveSource([400, 206])
  await preview.waitFor({ state: 'attached' })
  await guides.waitFor({ state: 'attached' })
  assert.equal(Number(await preview.getAttribute('data-preview-mm')), 2000, '悬停预览实时显示吸轴后的 2000mm')
  assert.equal((await page.getByTestId('review-measure-preview-text').textContent()).trim(), '2,000 mm', '预览与正式读数格式一致')
  assert.equal(await guides.getAttribute('data-snap-axis'), 'horizontal', '水平辅助线标记吸附')
  assert.equal(await horizontalGuide.count(), 1, '水平吸附显示水平辅助线')
  assert.equal(await verticalGuide.count(), 0, '水平吸附后不保留垂直分量')
  await page.screenshot({ path: outDir + '/horizontal-preview.png' })
  await clickSource([400, 206])
  await readout.waitFor()
  assert.equal(await preview.count(), 0, '第二点后预览转为正式读数')
  assert.equal(await pendingPoint.count(), 0, '第二点后待定起点标记清除')
  assert.equal((await readout.innerText()).trim(), '2,000 mm', '水平吸轴后只给单向长度')
  assert.equal(await overlay.locator('circle').count(), 2, '两个测距端点')
  await page.screenshot({ path: outDir + '/horizontal.png' })

  // 4. 再次点击开始新一次测量：斜向预览同时显示水平/垂直投影，定稿给宽深与斜距
  await clickSource([200, 200])
  await moveSource([500, 500])
  await preview.waitFor({ state: 'attached' })
  await guides.waitFor({ state: 'attached' })
  assert.equal(await guides.getAttribute('data-snap-axis'), '', '斜向轨迹不误标为轴向吸附')
  assert.equal(await horizontalGuide.count(), 1, '斜向显示水平投影辅助线')
  assert.equal(await verticalGuide.count(), 1, '斜向显示垂直投影辅助线')
  assert.equal((await page.getByTestId('review-measure-preview-text').textContent()).trim(), '宽 3,000 × 深 3,000 mm · 斜距 4,243 mm', '斜向预览给宽深与斜距')
  await page.screenshot({ path: outDir + '/diagonal-preview.png' })
  await clickSource([500, 500])
  assert.equal((await readout.innerText()).trim(), '宽 3,000 × 深 3,000 mm · 斜距 4,243 mm', '斜向正式读数含宽深与斜距')
  await page.screenshot({ path: outDir + '/diagonal.png' })

  // 5. 两点过近：提示条就地变错误，随后自动恢复操作提示
  await clickSource([200, 200])
  await clickSource([201, 201])
  assert.equal(await hint.getAttribute('data-state'), 'error', '过近点击给出错误提示')
  assert.ok((await hint.innerText()).includes('两点过近'), '错误文案说明原因')
  await page.waitForFunction(() => document.querySelector('[data-testid="measure-hint"]')?.getAttribute('data-state') === 'hint')
  assert.equal(await readout.count(), 0, '过近不产生读数')

  // 6. 待定预览中按 Esc：覆盖层、辅助线与提示条全部消失，空间数据未被测距改写
  await moveSource([400, 300])
  await preview.waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  assert.equal(await hint.count(), 0)
  assert.equal(await overlay.count(), 0, '退出后测距覆盖层消失')
  assert.equal(await preview.count(), 0, '退出后实时轨迹与辅助线消失')
  const afterMeasure = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects)
  assert.equal(afterMeasure.length, beforeMeasure.length, '测距不新增空间对象')

  // 7. 从测距进入校准后取消：恢复标记必须消费，下一次独立校准不得自动进入测距。
  await page.evaluate(() => localStorage.clear())
  await page.goto(baseUrl + '/canvas?analysisId=REVIEW-TEST', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.getByTestId('tool-measure').click()
  await page.getByTestId('measure-start-calibration').click()
  await page.getByTestId('cancel-calibration').click()
  await page.getByRole('button', { name: '尺寸校准', exact: true }).click()
  for (const point of [[100, 100], [700, 100]]) await clickSource(point)
  await page.getByLabel('校准参考长度（毫米）').fill('6000')
  await page.getByRole('button', { name: '应用校准', exact: true }).click()
  await page.getByTestId('calibration-bar').waitFor({ state: 'detached' })
  assert.equal(await page.getByTestId('cancel-measure').count(), 0, '独立校准完成后不得恢复已取消的测距')
  assert.equal(await page.getByTestId('measure-hint').count(), 0)
  assert.deepEqual(errors, [], '页面不应有运行时错误')
  console.log('review-measure e2e passed: calibration gate, auto resume, axis snap, diagonal readout, inline error, Esc')
} catch (failure) {
  await debugPage?.screenshot({ path: outDir + '/failure.png' }).catch(() => {})
  throw failure
} finally {
  await browser?.close()
  app.kill()
}
