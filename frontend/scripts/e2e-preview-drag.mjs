import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'

// 单模块与组合预览未应用即可拖动：应用直接提交当前预览，不重新求解。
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
    analysisId: 'PREVIEW-DRAG', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '预览拖动测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="white"/><rect x="96" y="110" width="128" height="55" fill="silver"/><rect x="504" y="260" width="64" height="40" fill="silver"/></svg>'),
    drawingBounds: { minX: 0, minY: 0, maxX: 16000, maxY: 10000 },
    rooms: [{ roomId: 'DRAG-ROOM', label: '开放办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[0, 0], [16000, 0], [16000, 10000], [0, 10000]] }],
  }
  let floorPlanRequests = 0
  let recognizeCalls = 0
  let recognizeRelease = null
  let recognizeRelease2 = null
  let recognizeRelease3 = null
  let recognizeRelease4 = null
  let recognizeRelease5 = null
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', async route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/layout-reference/source')) return route.fulfill({ contentType: 'image/svg+xml', body: decodeURIComponent(source.previewUrl.split(',')[1]) })
    if (path.endsWith('/layout-reference/recognize')) {
      assert.equal(route.request().method(), 'POST')
      const call = ++recognizeCalls
      // 第 1/4/6/7/8 次识别挂起，模拟用户离开期间仍在进行/完成的识别任务；第 2 次失败，验证重试失败保留上一轮标记。
      if (call === 1) await new Promise(resolve => { recognizeRelease = resolve })
      if (call === 2) return route.fulfill({ json: { code: 500, message: 'mock 识别失败' } })
      if (call === 4) await new Promise(resolve => { recognizeRelease2 = resolve })
      if (call === 6) await new Promise(resolve => { recognizeRelease3 = resolve })
      if (call === 7) await new Promise(resolve => { recognizeRelease4 = resolve })
      if (call === 8) await new Promise(resolve => { recognizeRelease5 = resolve })
      return route.fulfill({ json: { code: 200, data: [
        { templateId: 'desk-straight', categoryId: 'workstation', group: 'office', x: 0.12, y: 0.22, width: 0.16, depth: 0.11, rotation: 0, confidence: 'high' },
        { templateId: 'chair-office', categoryId: 'workstation', group: 'office', x: 0.165, y: 0.35, width: 0.04, depth: 0.05, rotation: 0, confidence: 'low' },
        { templateId: 'coffee-round', categoryId: 'sofa', group: 'guest', x: 0.63, y: 0.52, width: 0.08, depth: 0.08, rotation: 0, confidence: 'high' },
      ] } })
    }
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') {
      const project = { projectId: 'OFFICE-PROJECT-001', name: '预览拖动测试项目', customerRequirements: '', requirementsRevision: 1, leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], referenceImages: [], floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }] }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: [project] }) })
    }
    const data = path.endsWith('/floor-plan/PREVIEW-DRAG') ? (floorPlanRequests++ === 0 ? source : null) : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  await page.goto(`${baseUrl}/canvas?analysisId=PREVIEW-DRAG`, { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区', exact: true }).waitFor()
  // 与 e2e-auto-layout 相同：把识别副本转成已校准设计副本，直接进入排版阶段。
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    for (const zone of draft.objects.filter(object => object.kind === 'zone')) zone.reviewUnit = 'mm'
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(draft))
  })
  await page.goto(`${baseUrl}/canvas?analysisId=PREVIEW-DRAG`, { waitUntil: 'networkidle' })
  await confirmAllReviews(page)
  await page.getByRole('button', { name: '进入家具排版 →', exact: true }).click()
  await page.getByTestId('tab-auto-layout').click()

  const previewItems = page.locator('[data-preview-id]')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    window.previewApplyResults = []
    store.$onAction(({ name, args, after }) => {
      if (name !== 'applyLayoutProposal') return
      const [zoneId, proposal] = args
      const zone = store.zones.find(item => item.id === zoneId)
      const existing = store.furnitureForZone(zoneId)
      window.previewApplyDebug = { sourceMatches: proposal.sourceKey === JSON.stringify([zone, existing]), problem: proposal.problem, count: proposal.furniture.length, unique: new Set(proposal.furniture.map(item => item.id)).size === proposal.furniture.length }
      after(result => window.previewApplyResults.push(result))
    })
  })
  // 关闭吸附，保证拖动位移可精确断言。
  await page.getByRole('button', { name: '家具吸附', exact: true }).click()
  async function dragFirstPreview(dx, dy) {
    const item = previewItems.first()
    // The canvas refits when the furniture strip appears or disappears.
    const zoom = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom)
    const before = await item.evaluate(el => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) }))
    const box = await item.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx * zoom, box.y + box.height / 2 + dy * zoom, { steps: 6 })
    await page.mouse.up()
    const after = await item.evaluate(el => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) }))
    assert.ok(Math.abs(after.left - before.left - dx) <= 2, `预览横向拖动 ${dx}mm，实际 ${after.left - before.left}`)
    assert.ok(Math.abs(after.top - before.top - dy) <= 2, `预览纵向拖动 ${dy}mm，实际 ${after.top - before.top}`)
    return { after, count: await previewItems.count() }
  }
  async function assertAppliedAtPreview(after, count) {
    const placed = (await state()).objects.filter(object => object.kind === 'furniture')
    assert.equal(placed.length, count, '应用后家具件数与预览一致')
    assert.ok(placed.some(object => Math.abs(object.x - after.left) <= 2 && Math.abs(object.y - after.top) <= 2), `应用位置与拖动后的预览位置一致（期望 x≈${after.left} y≈${after.top}）`)
    assert.equal(await previewItems.count(), 0, '应用后预览清空')
  }

  // 单模块：空空间拖动预览，应用必须采用当前预览快照。
  await page.getByTestId('functional-category-workstation').click()
  await page.getByRole('spinbutton', { name: '目标人数', exact: true }).fill('4')
  await page.waitForFunction(() => document.querySelector('[data-testid="layout-seat-summary"]')?.textContent?.includes('工位 4 · 目标 4'))
  assert.equal(await previewItems.count(), 4, '目标 4 人生成 4 个单模块预览')
  const single = await dragFirstPreview(0, 30)
  await page.getByTestId('preview-manually-adjusted').waitFor()
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0, '单模块拖动预览不写入已排版家具')
  await page.getByTestId('apply-layout').click()
  await page.waitForFunction(() => window.previewApplyResults.length === 1)
  assert.equal(await page.evaluate(() => window.previewApplyResults[0]), true, JSON.stringify(await page.evaluate(() => window.previewApplyDebug)))
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).filter(object => object.kind === 'furniture').length === 4)
  await assertAppliedAtPreview(single.after, single.count)

  // 已有 4 件再生成 5 件预览：覆盖用户反馈的“旧排版 + 手动预览 + 应用”场景。
  await page.getByRole('spinbutton', { name: '目标人数', exact: true }).fill('5')
  await page.getByRole('checkbox', { name: '显示排版预览' }).check()
  await page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length === 5)
  const replanned = await dragFirstPreview(0, -25)
  await page.getByTestId('auto-confirm-recommend').click()
  await page.getByText('当前预览尚未应用，请先应用当前预览，再确认排版', { exact: true }).waitFor()
  await page.getByTestId('apply-layout').click()
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).filter(object => object.kind === 'furniture').length === 5)
  await assertAppliedAtPreview(replanned.after, replanned.count)
  const beforeReload = (await state()).objects.filter(object => object.kind === 'furniture').map(item => [item.x, item.y, item.w, item.h, item.rotation]).sort()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('design-workflow-sidebar').waitFor()
  const afterReload = (await state()).objects.filter(object => object.kind === 'furniture').map(item => [item.x, item.y, item.w, item.h, item.rotation]).sort()
  assert.deepEqual(afterReload, beforeReload, '刷新后保留手动调整后的排版几何')
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('auto-clear-layout').click()
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))

  // 组合布局沿用同一提交语义。
  await page.getByTestId('functional-category-workstation').click()
  await page.getByTestId('functional-category-sofa').click()
  // 组合布局区以方案一/方案二区分，参考原图入口位于参数设置区底部。
  await page.getByText('方案一：根据固定模板布局', { exact: true }).waitFor()
  await page.getByText('方案二：根据参考图布局', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('mixed-layout-reference').evaluate(el => el.parentElement?.previousElementSibling?.textContent?.includes('综合评分排序')), true, '参考原图入口位于参数设置区底部')
  await page.getByTestId('mixed-layout-generate').click()
  await previewItems.first().waitFor()
  // 刷新会恢复默认吸附；组合拖动仍使用无吸附的精确位移。
  await page.getByRole('button', { name: '家具吸附', exact: true }).click()
  await dragFirstPreview(60, 30)
  await page.getByTestId('mixed-preview-manually-adjusted').waitFor()
  assert.equal(await page.getByTestId('mixed-layout-apply').isDisabled(), true, '越界的组合预览不能提交')
  const cards = page.getByTestId('mixed-layout-candidate')
  await cards.nth(1).click()
  await cards.first().click()
  const mixed = await dragFirstPreview(60, -30)

  // 未应用前不写入已排版家具。
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0, '拖动预览不写入已排版家具')

  // 应用：已排版家具按拖动后的预览位置生成。
  await page.getByTestId('mixed-layout-apply').click()
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))
  await assertAppliedAtPreview(mixed.after, mixed.count)

  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('layout-reference-panel').waitFor()
  assert.equal(await page.getByRole('dialog', { name: '参考原图摆位' }).count(), 0)
  const referenceLayer = page.getByTestId('reference-canvas-layer')
  await referenceLayer.waitFor()

  // 参考面板接管侧栏：隐藏页签、方案一入口和分隔线。
  assert.equal(await page.getByTestId('tab-auto-layout').count(), 0, '参考面板打开时隐藏页签')
  assert.equal(await page.getByTestId('functional-categories').count(), 0, '参考面板打开时隐藏方案一入口')
  assert.equal(await page.getByTestId('auto-layout-divider').count(), 0, '参考面板打开时隐藏分隔线')

  // 画布已有家具时面板打开即亮出一键清空入口。
  await page.getByText('请清除当前画布上的家具', { exact: true }).waitFor()
  await page.getByTestId('reference-clear-and-recognize').waitFor()

  // 布局类型与图例默认未选择：未选择时识别被拦截、不发起请求，并收起一键清空入口。
  const categorySelect = page.getByRole('combobox', { name: '标注功能' })
  assert.equal(await categorySelect.inputValue(), '')
  assert.equal(await page.getByTestId('reference-template').count(), 0, '未选择布局类型不显示图例卡片')
  await page.getByText('选择布局类型后显示可用图例', { exact: true }).waitFor()
  await page.getByTestId('reference-recognize').click()
  await page.getByText('请先选择布局类型后再识别原图家具', { exact: true }).waitFor()
  assert.equal(recognizeCalls, 0, '未选择布局类型不发起识别请求')
  assert.equal(await page.getByTestId('reference-clear-and-recognize').count(), 0, '未选择布局类型时收起清空入口')

  // 选择布局类型后展示线稿卡片网格；未选图例仍拦截识别。
  await categorySelect.selectOption('workstation')
  const templateCards = page.getByTestId('reference-template')
  assert.ok(await templateCards.count() >= 2, '布局类型包含多个图例')
  assert.equal(await templateCards.locator('[aria-pressed="true"]').count(), 0, '图例默认未选择')
  const firstCard = templateCards.first()
  await firstCard.locator('svg[data-furniture-template="desk-straight"]').waitFor()
  await firstCard.getByText('职员直线桌', { exact: true }).waitFor()
  await firstCard.getByText('1200 × 600 mm', { exact: true }).waitFor()
  await page.getByTestId('reference-recognize').click()
  await page.getByText('请先选择产品类型后再识别原图家具', { exact: true }).waitFor()
  assert.equal(recognizeCalls, 0, '未选择图例不发起识别请求')

  // 选中图例后高亮；切换布局类型清空图例选择，避免沿用上一功能的默认产品。
  await firstCard.click()
  assert.equal(await firstCard.getAttribute('aria-pressed'), 'true')
  await categorySelect.selectOption('sofa')
  assert.equal(await page.getByTestId('reference-template').locator('[aria-pressed="true"]').count(), 0, '切换布局类型清空图例选择')
  await categorySelect.selectOption('workstation')
  await page.getByTestId('reference-template').first().click()

  // 画布仍有家具：选择齐全后识别被清空入口拦截，不发起请求。
  await page.getByTestId('reference-recognize').click()
  await page.getByText('请清除当前画布上的家具', { exact: true }).waitFor()
  await page.getByTestId('reference-clear-and-recognize').waitFor()
  assert.equal(recognizeCalls, 0, '画布有家具时不发起识别请求')

  // 参考面板打开期间，已有排版家具仍可选中、拖动，画布仍可缩放和平移。
  const snapButton = page.getByRole('button', { name: '家具吸附', exact: true })
  if (await snapButton.getAttribute('aria-pressed') === 'true') await snapButton.click()
  const existingFurniture = (await state()).objects.find(object => object.kind === 'furniture')
  assert.ok(existingFurniture, '参考面板场景存在已排版家具')
  const designCanvas = page.getByTestId('office-design-canvas')
  const existingEl = designCanvas.locator('[data-id="' + existingFurniture.id + '"]')
  await existingEl.click()
  assert.ok(await existingEl.evaluate(el => el.className.includes('ring-accent/30')), '参考面板打开时已有家具仍可选中')
  assert.equal(await page.getByTestId('layout-reference-panel').count(), 1, '选中已有家具不会退出参考面板')
  const beforeDrag = (await state()).objects.find(object => object.id === existingFurniture.id)
  const referenceCanvasZoom = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom)
  const furnitureBox = await existingEl.boundingBox()
  let dragged = false
  for (const [dx, dy] of [[400, 0], [-400, 0], [0, 400], [0, -400], [800, 0], [-800, 0], [0, 800], [0, -800]]) {
    await page.mouse.move(furnitureBox.x + furnitureBox.width / 2, furnitureBox.y + furnitureBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(furnitureBox.x + furnitureBox.width / 2 + dx * referenceCanvasZoom, furnitureBox.y + furnitureBox.height / 2 + dy * referenceCanvasZoom, { steps: 5 })
    await page.mouse.up()
    const afterDrag = (await state()).objects.find(object => object.id === existingFurniture.id)
    if (afterDrag.x !== beforeDrag.x || afterDrag.y !== beforeDrag.y) { dragged = true; break }
  }
  assert.ok(dragged, '参考面板打开时已有家具可拖动')
  assert.equal((await state()).objects.filter(object => object.layoutReference).length, 0, '拖动已有家具不产生参考草稿')
  assert.equal(await page.getByTestId('layout-reference-panel').count(), 1, '拖动已有家具不会退出参考面板')
  // 参考面板打开时删除按当前选中的已有家具处理，不误删参考标记，也不退出面板；撤销恢复。
  await existingEl.click()
  const beforeDelete = (await state()).objects.find(object => object.id === existingFurniture.id)
  await page.keyboard.press('Delete')
  await page.waitForFunction(id => !JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects.some(object => object.id === id), existingFurniture.id)
  assert.equal(await page.getByTestId('layout-reference-panel').count(), 1, '删除已有家具不会退出参考面板')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.waitForFunction(id => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects.some(object => object.id === id), existingFurniture.id)
  const restored = (await state()).objects.find(object => object.id === existingFurniture.id)
  assert.deepEqual({ x: restored.x, y: restored.y, rotation: restored.rotation }, { x: beforeDelete.x, y: beforeDelete.y, rotation: beforeDelete.rotation }, '撤销恢复删除的已有家具')
  assert.equal(await page.getByTestId('layout-reference-panel').count(), 1, '撤销后参考面板保持打开')
  const zoomBefore = referenceCanvasZoom
  const canvasBox = await designCanvas.boundingBox()
  await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2)
  await page.mouse.wheel(0, -120)
  await page.waitForFunction(value => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom > value, zoomBefore)
  const panBefore = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return { x: store.panX, y: store.panY }
  })
  await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(canvasBox.x + canvasBox.width / 2 + 60, canvasBox.y + canvasBox.height / 2 + 40, { steps: 5 })
  await page.mouse.up({ button: 'middle' })
  await page.waitForFunction(before => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.panX !== before.x || store.panY !== before.y
  }, panBefore)

  // 一键清空画布家具并继续识别：面板内两步确认后清空并自动发起识别，不离开参考面板。
  await page.getByTestId('reference-clear-and-recognize').click()
  await page.getByTestId('reference-clear-confirm-ok').click()
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognize"]')?.textContent === '正在识别…')
  assert.equal(await page.getByTestId('reference-recognize').isDisabled(), true, '识别进行中按钮禁用')
  // 参考面板隐藏侧栏页签：Escape 收起面板（不放弃任务）后切页，再回到自动布局时面板自动重开且识别继续。
  await page.keyboard.press('Escape')
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })
  await page.getByTestId('tab-product-selection').click()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('layout-reference-panel').waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognize"]')?.textContent === '正在识别…', null, { timeout: 10000 })
  assert.equal(await page.getByTestId('reference-recognize').isDisabled(), true, '切换标签页后识别继续进行')

  // 离开期间识别完成：结果保留，面板在自动布局页自动重开并展示标记。
  await page.keyboard.press('Escape')
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })
  recognizeRelease()
  await page.getByTestId('layout-reference-panel').waitFor()
  await page.getByText('识别到 3 个家具标记，请核对图例、方向和分组', { exact: true }).waitFor()
  assert.equal(await referenceLayer.locator('[data-reference-index]').count(), 3, '离开期间完成的识别结果恢复到画布')

  // 场景 1：结果已展示但未应用就离开页面，回来后仍自动重开并恢复标记与结果文案。
  await page.keyboard.press('Escape')
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })
  await page.getByTestId('tab-product-selection').click()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('layout-reference-panel').waitFor()
  await referenceLayer.waitFor()
  await page.getByText('识别到 3 个家具标记，请核对图例、方向和分组', { exact: true }).waitFor()
  assert.equal(await referenceLayer.locator('[data-reference-index]').count(), 3, '已展示未应用的识别结果离开页面后仍恢复')

  // 场景 2：重试识别失败，保留上一轮标记并展示错误文案。
  await categorySelect.selectOption('workstation')
  await page.getByTestId('reference-template').first().click()
  await page.getByTestId('reference-recognize').click()
  await page.getByText('mock 识别失败', { exact: true }).waitFor()
  assert.equal(await referenceLayer.locator('[data-reference-index]').count(), 3, '重试失败保留上一轮识别标记')
  assert.equal(await page.getByTestId('reference-recognize').isDisabled(), false, '识别失败后按钮恢复可用')

  // 结果已展示并显式关闭后不再自动重开；关闭面板后页签、方案一入口和分隔线恢复。
  await page.getByRole('button', { name: '返回组合布局', exact: true }).click()
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })
  await page.getByTestId('tab-auto-layout').waitFor()
  await page.getByTestId('functional-categories').waitFor()
  await page.getByTestId('auto-layout-divider').waitFor()
  await page.getByTestId('tab-product-selection').click()
  await page.getByTestId('tab-auto-layout').click()
  await page.waitForTimeout(300)
  assert.equal(await page.getByTestId('layout-reference-panel').count(), 0, '已展示并关闭的识别结果不再自动重开')

  // 重新打开面板继续既有识别流程（第二次识别请求立即返回）。
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('layout-reference-panel').waitFor()
  await referenceLayer.waitFor()
  await categorySelect.selectOption('workstation')
  await page.getByTestId('reference-template').first().click()
  await page.getByTestId('reference-recognize').click()
  const suggestedDesk = referenceLayer.locator('[data-reference-index="0"]')
  await suggestedDesk.locator('svg[data-furniture-template="desk-straight"]').waitFor()
  const deskBox = await suggestedDesk.boundingBox()
  const beforeDeskX = await suggestedDesk.evaluate(el => parseFloat(el.style.left))
  const referenceZoom = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom)
  await page.mouse.move(deskBox.x + deskBox.width / 2, deskBox.y + deskBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(deskBox.x + deskBox.width / 2 + 100 * referenceZoom, deskBox.y + deskBox.height / 2, { steps: 5 })
  await page.mouse.up()
  assert.ok(Math.abs(await suggestedDesk.evaluate(el => parseFloat(el.style.left)) - beforeDeskX - 100) <= 2, '参考图例使用画布的毫米坐标拖动')
  assert.equal(await suggestedDesk.getAttribute('data-reference-confidence'), 'manual')
  assert.equal((await state()).objects.filter(item => item.layoutReference).length, 0, '参考草稿独立于已应用排版')
  await page.getByRole('button', { name: '家具吸附', exact: true }).click()
  const movingDesk = await suggestedDesk.boundingBox()
  const movingDeskX = await suggestedDesk.evaluate(el => parseFloat(el.style.left))
  await page.mouse.move(movingDesk.x + movingDesk.width / 2, movingDesk.y + movingDesk.height / 2)
  await page.mouse.down()
  await page.mouse.move(movingDesk.x + movingDesk.width / 2 + (30 - movingDeskX) * referenceZoom, movingDesk.y + movingDesk.height / 2, { steps: 5 })
  assert.equal(await page.getByTestId('snap-guide-x').evaluate(el => parseFloat(el.style.left)), 0, '参考拖动吸附左墙并显示引导线')
  await page.mouse.up()
  assert.ok(Math.abs(await suggestedDesk.evaluate(el => parseFloat(el.style.left))) < 0.01, '落点与吸附预览一致')
  await page.keyboard.press('Space')
  assert.equal(await suggestedDesk.evaluate(el => el.style.transform), 'rotate(90deg)')
  await page.getByTestId('rotate-selection').click()
  assert.equal(await suggestedDesk.evaluate(el => el.style.transform), 'rotate(180deg)', '参考家具复用画布旋转按钮')
  for (let i = 0; i < 2; i++) await page.keyboard.press('Space')
  assert.equal(await suggestedDesk.evaluate(el => el.style.transform), '')
  await page.getByRole('button', { name: '应用当前方案', exact: true }).click()
  await page.getByText('还有 1 件家具待确认，请确认或删除后再应用', { exact: true }).waitFor()
  assert.equal(await referenceLayer.locator('[data-reference-index]').count(), 3, '校验失败保留全部编辑家具')
  await referenceLayer.locator('[data-reference-confidence="low"]').click()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await categorySelect.selectOption('entry')
  await page.locator('[data-testid="reference-template"][data-template-id="cabinet-entry"]').click()
  await page.getByLabel('纳入原图中其他功能的家具').check()
  const coffeeBox = await referenceLayer.locator('[data-reference-index="2"]').boundingBox()
  await page.getByTestId('reference-add').click()
  await page.mouse.click(coffeeBox.x + coffeeBox.width / 2, coffeeBox.y + coffeeBox.height / 2)
  await page.getByTestId('reference-apply').click()
  await page.getByText(/「.*」与「.*」的占地重叠/).waitFor()
  assert.equal(await referenceLayer.locator('[data-reference-index]').count(), 4, '重叠校验不会挪动或删掉家具')
  assert.equal((await state()).objects.filter(item => item.layoutReference).length, 0)
  await page.keyboard.press('Delete')
  await page.getByTestId('reference-add').click()
  await page.keyboard.press('Space')
  const cabinetClick = { x: coffeeBox.x + coffeeBox.width / 2 + 5080 * referenceZoom, y: coffeeBox.y + coffeeBox.height / 2 + 1600 * referenceZoom }
  await page.mouse.move(cabinetClick.x, cabinetClick.y)
  assert.equal(await page.getByTestId('reference-placement-preview').evaluate(el => el.style.transform), 'rotate(90deg)')
  assert.equal(await page.getByTestId('snap-guide-x').evaluate(el => parseFloat(el.style.left)), 16000, '参考点放吸附右墙')
  await page.mouse.click(cabinetClick.x, cabinetClick.y)
  const addedCabinet = referenceLayer.getByRole('button', { name: '玄关柜' })
  await addedCabinet.waitFor()
  await page.keyboard.press('Delete')
  await addedCabinet.waitFor({ state: 'detached' })
  await page.getByTestId('reference-add').click()
  await page.keyboard.press('Space')
  await page.mouse.click(cabinetClick.x, cabinetClick.y)
  await addedCabinet.waitFor()
  await page.getByRole('button', { name: /玄关柜.*人工确认/ }).waitFor()
  const readGeometry = el => [parseFloat(el.style.left), parseFloat(el.style.top), parseFloat(el.style.width), parseFloat(el.style.height), Number(el.style.transform.match(/rotate\((\d+)deg\)/)?.[1] || 0)]
  const deskEdited = await suggestedDesk.evaluate(readGeometry)
  const cabinetEdited = await addedCabinet.evaluate(readGeometry)
  await page.getByTestId('reference-apply').click()
  await page.getByText('已应用当前方案，共 4 件参考家具', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('mixed-layout-candidates').count(), 0, '原图编辑直接应用，不跳到组合候选')
  assert.equal(await previewItems.count(), 0)
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || [])
    .some(object => object.layoutReference?.evidence === 'MANUAL'))
  const referenceFurniture = (await state()).objects.filter(object => object.kind === 'furniture')
  assert.ok(referenceFurniture.some(item => item.layoutReference?.evidence === 'ESTIMATED'))
  assert.equal(referenceFurniture.filter(item => item.layoutReference).length, 4)
  for (const [templateId, expected] of [['desk-straight', deskEdited], ['cabinet-entry', cabinetEdited]]) {
    const applied = referenceFurniture.find(item => item.furnitureTemplateId === templateId)
    assert.ok([applied.x, applied.y, applied.w, applied.h, applied.rotation].every((value, i) => Math.abs(value - expected[i]) < 0.01), '位置、规格和朝向原样写入')
  }

  // A 90° cabinet starts flush against the left wall. Shrinking along its local width must not move the footprint outside.
  const cabinetId = referenceFurniture.find(item => item.furnitureTemplateId === 'cabinet-entry').id
  await page.evaluate(id => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const cabinet = store.objects.find(item => item.id === id)
    const room = store.zones.find(item => item.id === cabinet.zoneId)
    const minX = Math.min(...room.polygon.map(([x]) => x))
    const maxY = Math.max(...room.polygon.map(([, y]) => y))
    store.moveFurnitureGroup([id], room.id, minX + (cabinet.h - cabinet.w) / 2 - cabinet.x, maxY - 3000 + (cabinet.w - cabinet.h) / 2 - cabinet.y)
  }, cabinetId)
  await page.getByTestId('auto-confirm-recommend').click()
  const styleSource = page.getByRole('button', { name: '款式推荐', exact: true })
  await styleSource.waitFor()
  assert.equal(await styleSource.getAttribute('aria-pressed'), 'true', '确认排版后进入款式推荐来源')
  await page.locator('[data-id="' + cabinetId + '"]').click()
  assert.equal(await styleSource.getAttribute('aria-pressed'), 'true', '款式推荐视图下点选家具不切换来源')
  assert.equal(await page.getByLabel('匹配单位模块').inputValue(), cabinetId)
  await page.getByTestId('tab-product-selection').click()
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true')
  await page.locator('[data-id="' + cabinetId + '"]').click({ button: 'right' })
  const sizeDialog = page.getByTestId('furniture-size-dialog')
  await sizeDialog.waitFor()
  await sizeDialog.getByText('修改尺寸 · 玄关柜', { exact: true }).waitFor()
  const sizeWidth = sizeDialog.locator('input').first()
  assert.equal(await sizeWidth.inputValue(), '1200')
  await sizeWidth.fill('30000')
  await sizeDialog.getByRole('button', { name: '应用尺寸' }).click()
  await sizeDialog.getByText(/此位置超出空间边界/).waitFor()
  assert.equal((await state()).objects.find(item => item.id === cabinetId).w, 1200)
  assert.equal((await state()).objects.find(item => item.id === cabinetId).layoutConfirmed, true)
  await sizeWidth.fill('1000')
  await sizeDialog.getByRole('button', { name: '应用尺寸' }).click()
  await sizeDialog.waitFor({ state: 'detached' })
  const resizedCabinet = (await state()).objects.find(item => item.id === cabinetId)
  const cabinetRoom = (await state()).objects.find(item => item.id === resizedCabinet.zoneId)
  assert.equal(resizedCabinet.w, 1000)
  assert.equal(resizedCabinet.h, 350)
  assert.equal(resizedCabinet.rotation, 90)
  assert.ok(Math.abs(resizedCabinet.x + (resizedCabinet.w - resizedCabinet.h) / 2 - Math.min(...cabinetRoom.polygon.map(([x]) => x))) < 0.01)
  assert.ok((await state()).objects.filter(item => item.kind === 'furniture' && item.zoneId === cabinetRoom.id).every(item => !item.layoutConfirmed))
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true')

  // 场景 3a：识别飞行期间画布摆上家具，结果到达时不得并入旧标记、不得覆盖新排版。
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('auto-clear-layout').click()
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('layout-reference-panel').waitFor()
  await referenceLayer.waitFor()
  await categorySelect.selectOption('workstation')
  await page.getByTestId('reference-template').first().click()
  await page.getByTestId('reference-recognize').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognize"]')?.textContent === '正在识别…')
  // 飞行期间直接通过 store 摆上家具（与上方 moveFurnitureGroup 同一先例）。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.addObject({ kind: 'furniture', id: 'E2E-STALE-FURNITURE', zoneId: store.designZoneId, x: 2000, y: 2000, w: 1200, h: 600, rotation: 0, furnitureTemplateId: 'desk-straight' })
  })
  recognizeRelease2()
  await page.getByText('识别期间画布排版已变化，结果已失效，请清除家具后重新识别', { exact: true }).waitFor()
  assert.equal(await referenceLayer.locator('[data-reference-index]').count(), 0, '排版变化后旧识别结果不并入标记')
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).filter(object => object.kind === 'furniture').length === 1)
  assert.equal((await state()).objects.filter(object => object.layoutReference).length, 0, '旧识别结果未覆盖飞行期间摆上的家具')

  // 场景 3b：结果展示后画布才摆上家具，应用时被兜底拦截，旧结果不得覆盖。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.deleteObject('E2E-STALE-FURNITURE')
  })
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))
  await page.getByTestId('reference-recognize').click()
  await page.getByText('识别到 3 个家具标记，请核对图例、方向和分组', { exact: true }).waitFor()
  assert.equal(await referenceLayer.locator('[data-reference-index]').count(), 3)
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.addObject({ kind: 'furniture', id: 'E2E-STALE-FURNITURE', zoneId: store.designZoneId, x: 2000, y: 2000, w: 1200, h: 600, rotation: 0, furnitureTemplateId: 'desk-straight' })
  })
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).filter(object => object.kind === 'furniture').length === 1)
  await page.getByTestId('reference-apply').click()
  await page.getByText('请清除当前画布上的家具', { exact: true }).waitFor()
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 1, '应用拦截后画布家具未被覆盖')
  assert.equal((await state()).objects.filter(object => object.layoutReference).length, 0, '兜底拦截后无参考家具写入')

  // 场景 4a：面板内取消识别，直接回到组合布局，无需切换页面即可继续组合预览；迟到的旧结果按运行令牌丢弃。
  await page.getByTestId('reference-recognize').click()
  await page.getByTestId('reference-clear-and-recognize').click()
  await page.getByTestId('reference-clear-confirm-ok').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognize"]')?.textContent === '正在识别…')
  await page.getByTestId('reference-cancel-recognize').click()
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })
  await page.getByTestId('mixed-layout-reference').waitFor()

  // 场景 4b：重新打开参考面板并识别，进行中尝试写入家具，画布中央弹门禁；「保持识别」拦截不写入，「取消识别并继续」放弃任务后放行。
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('layout-reference-panel').waitFor()
  await referenceLayer.waitFor()
  await categorySelect.selectOption('workstation')
  await page.getByTestId('reference-template').first().click()
  await page.getByTestId('reference-recognize').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognize"]')?.textContent === '正在识别…')
  await page.keyboard.press('Escape')
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })
  await page.getByTestId('tab-product-selection').click()
  const firstCatalogModule = page.locator('[data-catalog-category] [data-module-id]').first()
  await firstCatalogModule.evaluate(el => el.closest('details')?.setAttribute('open', ''))
  await firstCatalogModule.click()
  await page.getByTestId('recognition-gate-dialog').waitFor()
  recognizeRelease3()
  await page.waitForFunction(() => {
    const tasks = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks
    return Object.values(tasks).some(task => task.status === 'running' && !task.dismissed)
  })
  await page.getByTestId('recognition-gate-keep').click()
  assert.equal(await page.getByTestId('recognition-gate-dialog').count(), 0, '保持识别后门禁关闭')
  assert.equal(await page.evaluate(() => !!document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furniturePlacement), false, '保持识别时不开始摆放')
  await page.locator('[data-catalog-category] [data-module-id]').first().click()
  await page.getByTestId('recognition-gate-dialog').waitFor()
  // 模型先返回、用户后确认取消，仍丢弃原任务与结果。
  recognizeRelease4()
  await page.waitForFunction(() => {
    const tasks = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks
    return Object.values(tasks).some(task => task.status === 'done')
  })
  await page.getByTestId('recognition-gate-cancel').click()
  await page.waitForFunction(() => !!document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furniturePlacement)
  assert.equal(await page.evaluate(() => Object.keys(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).length), 0)
  await page.getByTestId('canvas-stop-placement').click()

  // 同一空间切换方案时，旧清空确认关闭，旧识别留在自己的方案。
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('mixed-layout-reference').click()
  await referenceLayer.waitFor()
  await categorySelect.selectOption('workstation')
  await page.getByTestId('reference-template').first().click()
  await page.getByTestId('reference-recognize').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognize"]')?.textContent === '正在识别…')
  await page.keyboard.press('Escape')
  await page.getByTestId('layout-reference-panel').waitFor({ state: 'detached' })
  await page.getByTestId('tab-product-selection').click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('button', { name: '清空排版', exact: true }).click()
  await page.getByTestId('recognition-gate-dialog').waitFor()
  await page.evaluate(() => {
    // 正常的方案切换响应由此 action 安装画布及方案版本。
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = { id: 'PLAN-B-DESK', kind: 'furniture', zoneId: store.designZoneId, furnitureTemplateId: 'desk-straight', label: 'Plan B 桌', x: 2000, y: 2000, w: 1200, h: 600, rotation: 0 }
    store.applyRoomScheme({ canvas: { projectId: store.workspaceId, objects: [...store.zones, desk], revision: store.canvasRevision + 1, schemeToken: 'PLAN-B' }, cart: [] }, store.workspaceId)
  })
  await page.getByTestId('recognition-gate-dialog').waitFor({ state: 'detached' })
  assert.ok((await state()).objects.some(item => item.id === 'PLAN-B-DESK'), '旧方案的清空操作未影响 Plan B')
  recognizeRelease5()
  await page.waitForFunction(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const store = pinia._s.get('layoutReference')
    const zoneId = pinia._s.get('office').designZoneId
    return Object.values(store.tasks).some(task => task.status === 'done') && !store.taskFor(zoneId, 'PREVIEW-DRAG', 1)
  })
  assert.deepEqual(errors, [], '页面无脚本错误')
  console.log('预览拖动 E2E 通过：单模块和组合快照应用、参考家具吸附、旋转和删除快捷键、点放补录及来源写入；参考面板接管侧栏并在关闭后恢复、布局类型/图例默认未选与识别前校验、线稿卡片图例尺寸与切换重置、画布占用拦截识别与一键清空后继续识别、识别任务跨页面保留与结果恢复、已展示未应用结果跨页面恢复、重试失败保留标记、排版变化阻止旧结果覆盖、识别进行中排版写入门禁、面板内取消识别后回到组合布局且旧结果丢弃。')
} finally {
  if (browser) await browser.close()
  app.kill()
}
