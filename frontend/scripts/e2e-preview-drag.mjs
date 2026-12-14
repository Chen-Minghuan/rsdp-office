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
  let referenceSourceUnavailable = false
  const recognizeReleases = []
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/v1/**', async route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/layout-reference/source')) {
      if (referenceSourceUnavailable) return route.fulfill({ status: 503, body: 'mock 底图不可用' })
      return route.fulfill({ contentType: 'image/svg+xml', body: decodeURIComponent(source.previewUrl.split(',')[1]) })
    }
    if (path.endsWith('/layout-reference/recognize')) {
      assert.equal(route.request().method(), 'POST')
      const body = route.request().postDataBuffer()
      assert.ok(body?.includes('name="image"'), '直调识别上传裁图')
      assert.ok(body?.includes('name="hints"'), '无需选择图例也发送完整动态图例')
      assert.ok(body?.includes('name="spaceContext"'), '识别请求应携带实际尺度上下文')
      const call = ++recognizeCalls
      // 挂起跨页面、过期结果、取消、写入门禁和方案隔离场景；第 2 次失败，第 3 次仅返回低可信项。
      if ([1, 4, 5, 6, 7].includes(call)) await new Promise(resolve => { recognizeReleases[call] = resolve })
      if (call === 2) return route.fulfill({ json: { code: 500, message: 'mock 识别失败' } })
      const marks = [
        { templateId: 'desk-straight', categoryId: 'workstation', group: 'office', x: 0.12, y: 0.22, width: 0.16, depth: 0.11, rotation: 0, confidence: 'high' },
        { templateId: 'chair-office', categoryId: 'workstation', group: 'office', x: 0.165, y: 0.35, width: 0.04, depth: 0.05, rotation: 0, confidence: 'low' },
        { templateId: 'desk-manager-l', categoryId: 'workstation', group: 'guest', x: 0.63, y: 0.52, width: 0.08, depth: 0.08, rotation: 270, confidence: 'high' },
        { templateId: 'cabinet-entry', categoryId: 'entry', group: 'storage', x: 0.85, y: 0.75, width: 0.06, depth: 0.12, rotation: 90, confidence: 'high' },
      ]
      // 首轮额外验证 S04 的 180° 最终渲染，并构造两个 high bbox 重叠，证明草稿可调整后应用。
      if (call === 1) {
        marks.push({ templateId: 'chair-meeting-mid-back', categoryId: 'meeting', group: 'meeting', x: 0.78, y: 0.18, width: 0.04, depth: 0.05, rotation: 180, confidence: 'high' })
        marks.push({ templateId: 'sofa-double', categoryId: 'sofa', group: 'social', x: 0.12, y: 0.22, width: 0.16, depth: 0.11, rotation: 0, confidence: 'high' })
      }
      return route.fulfill({ json: { code: 200, data: call === 3 ? marks.filter(mark => mark.confidence === 'low').map(mark => ({ ...mark, x: 0.98 })) : marks } })
    }
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') {
      const project = { projectId: 'OFFICE-PROJECT-001', name: '预览拖动测试项目', customerRequirements: '', requirementsRevision: 1, leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }] }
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
  await page.getByTestId('product-scheme').waitFor()
  // LAYOUT-052：产品选型页隐藏吸附按钮；进入排版画布后通过现有 v-model 更新状态。
  assert.equal(await page.getByRole('button', { name: '家具吸附', exact: true }).count(), 0, '产品选型页隐藏家具吸附按钮')
  // 统一入口默认进入选品工作区；本用例验证排版画布，通过客户端路由保留复核状态并去掉 view=products。
  await page.evaluate(async () => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    const query = { ...router.currentRoute.value.query }
    delete query.view
    await router.replace({ path: '/canvas', query })
  })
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
  // LAYOUT-052：排版画布上通过现有 v-model 更新吸附状态，不依赖工具栏按钮。
  async function setPreviewSnap(enabled) {
    await page.evaluate(value => {
      const app = document.querySelector('#__nuxt').__vue_app__
      const root = app._instance || app._container?._vnode?.component
      const pending = [root]
      let target = null
      const collect = vnode => {
        if (!vnode || typeof vnode !== 'object') return
        if (Array.isArray(vnode)) { vnode.forEach(collect); return }
        if (vnode.component) pending.push(vnode.component)
        if (vnode.suspense?.activeBranch) collect(vnode.suspense.activeBranch)
        if (Array.isArray(vnode.children)) vnode.children.forEach(collect)
        if (Array.isArray(vnode.dynamicChildren)) vnode.dynamicChildren.forEach(collect)
      }
      while (pending.length && !target) {
        const component = pending.shift()
        if (typeof component?.props?.snapEnabled === 'boolean' && component.vnode.props?.['onUpdate:snapEnabled']) target = component
        else collect(component?.subTree)
      }
      if (!target) throw new Error('未找到画布吸附 v-model，无法设置吸附状态')
      target.emit('update:snapEnabled', value)
      window.previewSnapComponent = target
    }, enabled)
    await page.waitForFunction(value => window.previewSnapComponent?.props?.snapEnabled === value, enabled)
  }
  // 关闭吸附，保证拖动位移可精确断言。
  await setPreviewSnap(false)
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
  await page.getByTestId('auto-confirm-recommend').waitFor()
  assert.equal(await page.getByTestId('apply-layout').count(), 0, '应用手动拖动后的预览后仅显示确认排版主按钮')

  // 已有 4 件再生成 5 件预览：覆盖用户反馈的“旧排版 + 手动预览 + 应用”场景。
  await page.getByRole('spinbutton', { name: '目标人数', exact: true }).fill('5')
  await page.getByRole('checkbox', { name: '显示排版预览' }).check()
  await page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length === 5)
  const replanned = await dragFirstPreview(0, -25)
  assert.equal(await page.getByTestId('auto-confirm-recommend').count(), 0, '有未应用预览时不显示确认排版主按钮')
  await page.getByTestId('apply-layout').click()
  await page.getByTestId('auto-confirm-recommend').waitFor()
  assert.equal(await page.getByTestId('apply-layout').count(), 0, '重新排版应用后隐藏应用按钮')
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
  // 组合布局区以方案一/方案二区分，不再提供综合评分排序。
  await page.getByText('方案一：根据固定模板布局', { exact: true }).waitFor()
  await page.getByText('方案二：根据参考图布局', { exact: true }).waitFor()
  const mixedPanel = page.getByTestId('mixed-auto-layout-panel')
  assert.equal(await mixedPanel.getByTestId('mixed-score-mode').count(), 0, '组合面板不再提供综合评分排序')
  for (const label of ['离墙距离', '组合净距', '距保留家具']) {
    assert.equal(await mixedPanel.locator(`label:has-text("${label}")`).count(), 0, `组合面板不再提供${label}输入`)
  }
  await page.getByTestId('mixed-layout-generate').click()
  await previewItems.first().waitFor()
  // 刷新会恢复默认吸附；组合拖动仍使用无吸附的精确位移。
  await setPreviewSnap(false)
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
  const mixedResult = page.getByTestId('notify-toast').filter({ hasText: /已生成 \d+ 件家具的组合布局/ })
  await mixedResult.waitFor()
  assert.equal(await page.getByText(/已生成 \d+ 件家具的组合布局/).count(), 1, '组合应用成功只显示一条结果')
  const mixedState = await state()
  const mixedFurniture = mixedState.objects.find(object => object.kind === 'furniture')
  const mixedZone = mixedState.objects.find(object => object.kind === 'zone' && object.id === mixedFurniture.zoneId)
  assert.equal(mixedZone?.layoutPreferences?.scoreMode, undefined, '组合应用偏好不再保存 scoreMode')
  // 紫色入口直调识别：无独立面板、布局类型或图例选择；已有家具时仍先阻断。
  const referenceButton = page.getByTestId('mixed-layout-reference')
  assert.ok((await referenceButton.getAttribute('class'))?.split(/\s+/).includes('bg-accent'), '参考原图摆位使用紫色 accent 按钮')
  await referenceButton.click()
  assert.equal(await page.getByTestId('layout-reference-panel').count(), 0)
  assert.equal(await page.getByTestId('reference-canvas-layer').count(), 0)
  assert.equal(await page.getByRole('combobox', { name: '标注功能' }).count(), 0)
  assert.equal(await page.getByTestId('reference-template').count(), 0)
  assert.equal(await page.getByTestId('reference-apply').count(), 0)
  assert.equal(await page.getByTestId('tab-auto-layout').count(), 1, '组合布局页签保持可见')
  assert.equal(await page.getByTestId('functional-categories').count(), 1, '方案一入口保持可见')
  await page.getByText('请清除当前画布上的家具', { exact: true }).waitFor()
  assert.equal(recognizeCalls, 0, '画布有家具时不发起识别请求')

  referenceSourceUnavailable = true
  const beforeSourceFailure = (await state()).objects.filter(object => object.kind === 'furniture')
  await page.getByTestId('reference-clear-and-recognize').click()
  await page.getByTestId('reference-clear-confirm-ok').click()
  await page.getByTestId('reference-recognition-problem').filter({ hasText: '无法读取空间底图' }).waitFor()
  assert.deepEqual((await state()).objects.filter(object => object.kind === 'furniture'), beforeSourceFailure, '底图不可用时保留原排版')
  assert.equal(recognizeCalls, 0, '底图不可用时不调用家具识别')
  referenceSourceUnavailable = false

  // 测试草稿恢复时，布置区的显隐与名称不影响正式排版约束。
  assert.equal(await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === store.designZoneId)
    return store.saveZoneLayoutRegion(zone.id, {
      regionId: 'REFERENCE-REGION', spaceId: zone.id, name: '参考布置区',
      enabled: true, visible: true, isPrimary: true, polygonMm: zone.polygon.map(([x, y]) => [x, -y]),
    })
  }), null)

  // 清空后跨标签页识别；回来只恢复草稿，不过滤 low、不写正式家具。
  await page.getByTestId('reference-clear-and-recognize').click()
  await page.getByTestId('reference-clear-confirm-ok').click()
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))
  await page.waitForFunction(() => document.querySelector('[data-testid="mixed-layout-reference"]')?.textContent === '正在识别…')
  assert.equal(await referenceButton.isDisabled(), true)
  assert.equal(recognizeCalls, 1)
  await page.getByTestId('tab-product-selection').click()
  recognizeReleases[1]()
  await page.waitForFunction(() => Object.values(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).some(task => task.status === 'done'))
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('reference-draft-panel').waitFor()
  assert.equal(await page.getByTestId('reference-recognition-status').textContent(), '识别到 6 件家具，请核对后应用', JSON.stringify(await page.evaluate(() => Object.values(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).map(task => ({ message: task.message, marks: task.marks, editing: task.editing })))))
  assert.equal(recognizeCalls, 1)
  assert.equal(await page.getByTestId('layout-reference-panel').count(), 0)
  assert.equal(await page.getByTestId('reference-canvas-layer').count(), 1)
  assert.equal(await page.locator('[data-reference-index]').count(), 6, '全部识别项（含 low）进入草稿')
  assert.equal(await previewItems.count(), 0)
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0, '识别成功不自动写正式画布')
  assert.equal(await referenceButton.isDisabled(), true)
  assert.equal(await referenceButton.textContent(), '参考草稿待应用')
  assert.equal(await page.evaluate(() => Object.values(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks)[0]?.consumed), true, '原始结果只消费一次')
  for (const index of [0, 5]) {
    const item = page.locator(`[data-reference-index="${index}"]`)
    assert.equal(await item.getAttribute('data-reference-overlap'), 'true', '重叠双方都标记冲突')
    assert.match(await item.evaluate(el => el.style.outline), /#b74032|rgb\(183,\s*64,\s*50\)/, '重叠草稿显示红色描边')
  }
  assert.equal(await page.locator('[data-reference-index="1"]').getAttribute('data-reference-overlap'), null, '未重叠草稿不误标')

  // 未确认 low 阻断；显式确认后，两个 high 的重叠仍阻断且保留任务和草稿。
  await page.getByTestId('reference-apply').click()
  await page.getByText('还有 1 件家具待确认，请确认或删除后再应用', { exact: true }).waitFor()
  await page.locator('[data-reference-index="1"]').click()
  await page.getByTestId('reference-confirm-selection').click()
  assert.equal(await page.locator('[data-reference-index="1"]').getAttribute('data-reference-confidence'), 'manual')
  assert.equal(await page.getByTestId('reference-pending-count').textContent(), '0')
  await page.getByTestId('reference-apply').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="reference-recognition-problem"]')?.textContent?.includes('重叠'))
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0, '重叠时正式家具保持为空')
  assert.equal(await page.locator('[data-reference-index]').count(), 6, '应用失败保留全部草稿')
  assert.equal(await page.evaluate(() => Object.keys(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).length), 1, '应用失败保留任务')

  // 拖动重叠沙发 4160mm 解除冲突；松手只更新草稿，并将该项标为 manual。
  const overlappingReference = page.locator('[data-reference-index="5"]')
  const referenceZoom = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom)
  const referenceBefore = await overlappingReference.evaluate(el => parseFloat(el.style.left))
  const referenceBox = await overlappingReference.boundingBox()
  await page.mouse.move(referenceBox.x + referenceBox.width / 2, referenceBox.y + referenceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(referenceBox.x + referenceBox.width / 2 + 4160 * referenceZoom, referenceBox.y + referenceBox.height / 2, { steps: 8 })
  assert.equal(await overlappingReference.getAttribute('data-reference-overlap'), null, '拖动过程中解除重叠即移除红边')
  assert.equal(await page.locator('[data-reference-index="0"]').getAttribute('data-reference-overlap'), null, '另一方的冲突描边同步移除')
  await page.mouse.up()
  const referenceAfter = await overlappingReference.evaluate(el => parseFloat(el.style.left))
  assert.ok(Math.abs(referenceAfter - referenceBefore - 4160) <= 2, `草稿拖动 4160mm，实际 ${referenceAfter - referenceBefore}`)
  assert.equal(await overlappingReference.getAttribute('data-reference-confidence'), 'manual')
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0, '拖动草稿不触碰正式家具')

  // 草稿右键复用单件尺寸弹窗；全部操作仅修改草稿，跨页后仍保留。
  const draftReference = page.locator('[data-reference-index="0"]')
  const draftSizeDialog = page.getByTestId('furniture-size-dialog')
  await draftReference.click({ button: 'right' })
  await draftSizeDialog.waitFor()
  await draftSizeDialog.getByText('修改尺寸 · 职员直线桌', { exact: true }).waitFor()
  assert.equal(await draftSizeDialog.getByTestId('size-dialog-edit-group').count(), 0, '草稿不进入正式组合重算')
  const otherDraftMark = page.getByTestId('reference-draft-mark').nth(1)
  await otherDraftMark.focus()
  await page.keyboard.press('Enter')
  assert.equal(await otherDraftMark.getAttribute('aria-pressed'), 'true')
  await draftSizeDialog.getByTestId('size-dialog-mirror').click()
  assert.match(await draftReference.evaluate(el => el.style.transform), /scaleX\(-1\)/, '画布选中项变化后，仍镜像弹窗标题所示家具')
  assert.doesNotMatch(await page.locator('[data-reference-index="1"]').evaluate(el => el.style.transform), /scaleX\(-1\)/)
  await draftSizeDialog.getByTestId('size-dialog-mirror').click()

  const draftAngle = draftSizeDialog.getByTestId('size-dialog-rotate-angle')
  await draftSizeDialog.getByLabel('宽度 mm').fill('1000')
  await draftSizeDialog.getByLabel('深度 mm').fill('700')
  await draftAngle.fill('30')
  await draftSizeDialog.getByRole('button', { name: '应用尺寸' }).click()
  await draftSizeDialog.waitFor({ state: 'detached' })
  assert.deepEqual(await draftReference.evaluate(el => ({ width: el.style.width, height: el.style.height })), { width: '1000px', height: '700px' }, '角度失焦提交后仍保留用户输入的宽深')
  assert.match(await draftReference.evaluate(el => el.style.transform), /rotate\(30deg\)/)
  assert.equal(await draftReference.getAttribute('data-reference-confidence'), 'manual')
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0, '草稿改尺寸不写正式家具')

  await draftReference.click({ button: 'right' })
  await draftAngle.fill('-30')
  await draftAngle.press('Enter')
  await draftSizeDialog.getByTestId('size-dialog-mirror').click()
  assert.match(await draftReference.evaluate(el => el.style.transform), /scaleX\(-1\)/, '镜像立即更新草稿图例')
  await draftSizeDialog.getByTestId('size-dialog-mirror').click()
  assert.doesNotMatch(await draftReference.evaluate(el => el.style.transform), /scaleX\(-1\)/)
  await draftSizeDialog.getByTestId('size-dialog-rotate-90').click()
  assert.match(await draftReference.evaluate(el => el.style.transform), /rotate\(90deg\)/)
  const draftSizeBeforeAngle = await draftReference.evaluate(el => ({ width: el.style.width, height: el.style.height }))
  await draftAngle.fill('30')
  assert.match(await draftReference.evaluate(el => el.style.transform), /rotate\(120deg\)/, '任意角度输入先预览')
  await draftAngle.press('Enter')
  assert.match(await draftReference.evaluate(el => el.style.transform), /rotate\(120deg\)/, 'Enter 提交草稿角度')
  assert.deepEqual(await draftReference.evaluate(el => ({ width: el.style.width, height: el.style.height })), draftSizeBeforeAngle, '任意角度提交前后保持本地宽深')
  await draftAngle.fill('-120')
  await draftAngle.press('Enter')
  assert.doesNotMatch(await draftReference.evaluate(el => el.style.transform), /rotate\(/, '恢复原始角度便于后续方向断言')

  await draftSizeDialog.getByTestId('size-dialog-replace').click()
  await draftSizeDialog.getByLabel('新家具图例').selectOption('sofa-double')
  await draftSizeDialog.getByRole('button', { name: '应用替换' }).click()
  await draftSizeDialog.waitFor({ state: 'detached' })
  await draftReference.click({ button: 'right' })
  await draftSizeDialog.getByText('修改尺寸 · 双人沙发', { exact: true }).waitFor()
  await draftSizeDialog.getByTestId('size-dialog-replace').click()
  await draftSizeDialog.getByLabel('新家具图例').selectOption('desk-straight')
  await draftSizeDialog.getByRole('button', { name: '应用替换' }).click()
  await draftSizeDialog.waitFor({ state: 'detached' })

  await draftReference.click({ button: 'right' })
  await draftSizeDialog.getByTestId('size-dialog-duplicate').click()
  assert.equal(await page.locator('[data-reference-index]').count(), 7, '复制新增一件草稿')
  await draftSizeDialog.getByRole('button', { name: '关闭', exact: true }).click()
  await page.locator('[data-reference-index="6"]').click({ button: 'right' })
  await draftSizeDialog.getByTestId('size-dialog-delete').click()
  await draftSizeDialog.waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-reference-index]').count(), 6, '可从弹窗删除复制出的草稿')
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0, '右键全部操作均未写正式家具')

  // 泡泡图仅改名与显隐后，跨页仍恢复此前编辑快照。面板改为选中泡泡图后才显示，这里经 store 更新。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.zones.find(item => item.id === store.designZoneId)
    const problem = store.updateZoneLayoutRegions(zone.id, zone.layoutRegions.map(region => region.regionId === 'REFERENCE-REGION'
      ? { ...region, name: '已改名的参考泡泡图', visible: false }
      : region))
    if (problem) throw new Error(problem)
  })
  await page.getByTestId('tab-product-selection').click()
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('reference-draft-panel').waitFor()
  assert.equal(await page.locator('[data-reference-index]').count(), 6)
  assert.equal(await page.locator('[data-reference-index="5"]').getAttribute('data-reference-confidence'), 'manual')
  assert.ok(Math.abs(await page.locator('[data-reference-index="5"]').evaluate(el => parseFloat(el.style.left)) - referenceAfter) <= 2)
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0)
  await page.getByTestId('reference-apply').click()
  const referenceResult = page.getByText('已应用当前方案，共 6 件参考家具', { exact: true })
  await referenceResult.waitFor()
  assert.equal(await referenceResult.count(), 1, '参考家具应用结果只显示一条')
  assert.equal(await referenceResult.locator('..').getAttribute('data-scope'), 'mixed-layout', '结果显示在顶部通知宿主')
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).filter(object => object.kind === 'furniture').length === 6)
  assert.equal(await page.getByTestId('reference-canvas-layer').count(), 0)
  assert.equal(await page.evaluate(() => Object.keys(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).length), 0, '成功任务已清除，不能恢复后重复应用')
  const referenceFurniture = (await state()).objects.filter(object => object.kind === 'furniture')
  assert.equal(referenceFurniture.length, 6)
  assert.equal(new Set(referenceFurniture.map(item => item.id)).size, 6, '应用家具 ID 唯一')
  assert.ok(referenceFurniture.some(item => item.furnitureTemplateId === 'sofa-double' && Math.abs(item.x - referenceAfter) <= 2), '正式家具采用草稿调整后的位置')
  await page.getByTestId('tab-product-selection').click()
  await page.getByTestId('tab-auto-layout').click()
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 6, '再次切页不重复应用')
  assert.equal(referenceFurniture.filter(item => item.layoutReference).length, 6)
  assert.deepEqual(referenceFurniture.filter(item => item.layoutReference?.evidence === 'MANUAL').map(item => item.furnitureTemplateId).sort(), ['chair-office', 'desk-straight', 'sofa-double'], '显式确认、拖动及右键编辑项记录人工证据')
  assert.equal(referenceFurniture.filter(item => item.layoutReference?.evidence === 'ESTIMATED').length, 3)
  assert.ok(referenceFurniture.some(item => item.furnitureTemplateId === 'cabinet-entry'), '未选中的 entry 功能也应用')
  assert.ok(referenceFurniture.some(item => item.furnitureTemplateId === 'chair-meeting-mid-back'), '未选中的 meeting 功能也应用')
  const turnedL = page.locator('[data-id="' + referenceFurniture.find(item => item.furnitureTemplateId === 'desk-manager-l').id + '"]')
  assert.equal(await turnedL.evaluate(el => el.style.transform), 'rotate(270deg)', '后端角度由画布外层执行一次')
  const turnedGlyph = turnedL.locator('svg[data-furniture-template="desk-manager-l"]')
  await turnedGlyph.waitFor()
  assert.match(await turnedGlyph.locator(':scope > g').first().getAttribute('transform'), /rotate\(0\)/, '内部始终使用未旋转标准 L 图例')
  const turnedMidBack = page.locator('[data-id="' + referenceFurniture.find(item => item.furnitureTemplateId === 'chair-meeting-mid-back').id + '"]')
  assert.equal(await turnedMidBack.evaluate(el => el.style.transform), 'rotate(180deg)', 'S04 中背转椅按基准差补偿 180°')
  const midBackGlyph = turnedMidBack.locator('svg[data-furniture-template="chair-meeting-mid-back"]')
  await midBackGlyph.locator('g[data-reference-furniture="S04"]').waitFor()
  assert.match(await midBackGlyph.locator(':scope > g').first().getAttribute('transform'), /rotate\(0\)/, 'S04 内部图例保持基准方向，外层只旋转一次')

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
  const styleSource = page.getByTestId('tab-style-recommendation')
  await styleSource.waitFor()
  assert.equal(await styleSource.getAttribute('aria-selected'), 'true', '确认排版后进入款式推荐页签')
  await page.locator('[data-id="' + cabinetId + '"]').click()
  assert.equal(await styleSource.getAttribute('aria-selected'), 'true', '款式推荐视图下点选家具不切换页签')
  assert.equal(await page.getByLabel('匹配单位模块').inputValue(), cabinetId)
  await page.getByTestId('tab-product-selection').click()
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true')
  await page.locator('[data-id="' + cabinetId + '"]').click({ button: 'right' })
  const sizeDialog = page.getByTestId('furniture-size-dialog')
  await sizeDialog.waitFor()
  await sizeDialog.getByText('修改尺寸 · 玄关柜', { exact: true }).waitFor()
  const sizeWidth = sizeDialog.locator('input').first()
  const cabinetBeforeResize = (await state()).objects.find(item => item.id === cabinetId)
  assert.equal(await sizeWidth.inputValue(), String(cabinetBeforeResize.w))
  await sizeWidth.fill('30000')
  await sizeDialog.getByRole('button', { name: '应用尺寸' }).click()
  await sizeDialog.getByText(/此位置超出空间边界/).waitFor()
  assert.equal((await state()).objects.find(item => item.id === cabinetId).w, cabinetBeforeResize.w)
  assert.equal((await state()).objects.find(item => item.id === cabinetId).layoutConfirmed, true)
  await sizeWidth.fill('1000')
  await sizeDialog.getByRole('button', { name: '应用尺寸' }).click()
  await sizeDialog.waitFor({ state: 'detached' })
  const resizedCabinet = (await state()).objects.find(item => item.id === cabinetId)
  const cabinetRoom = (await state()).objects.find(item => item.id === resizedCabinet.zoneId)
  assert.equal(resizedCabinet.w, 1000)
  assert.equal(resizedCabinet.h, cabinetBeforeResize.h, '修改本地宽度不改变识别柜深度')
  assert.equal(resizedCabinet.rotation, 90)
  assert.ok(Math.abs(resizedCabinet.x + (resizedCabinet.w - resizedCabinet.h) / 2 - Math.min(...cabinetRoom.polygon.map(([x]) => x))) < 0.01)
  assert.ok((await state()).objects.filter(item => item.kind === 'furniture' && item.zoneId === cabinetRoom.id).every(item => !item.layoutConfirmed))
  assert.equal(await page.getByTestId('tab-product-selection').getAttribute('aria-selected'), 'true')

  // 请求失败在原组合布局面板提示；全 low 结果也先进入草稿，可删除后取消，绝不自动跳过。
  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('auto-clear-layout').click()
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))
  await referenceButton.click()
  await page.getByTestId('reference-recognition-problem').getByText('mock 识别失败', { exact: true }).waitFor()
  assert.equal(await referenceButton.isDisabled(), false)
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0)
  await referenceButton.click()
  await page.getByTestId('reference-draft-panel').waitFor()
  await page.getByText('识别到 1 件家具，请核对后应用', { exact: true }).waitFor()
  assert.equal(await page.locator('[data-reference-index]').count(), 1)
  const outsideReference = page.locator('[data-reference-index="0"]')
  assert.equal(await outsideReference.getAttribute('data-reference-outside'), 'true', '超出当前空间轮廓的草稿被标记')
  assert.match(await outsideReference.evaluate(el => el.style.outline), /#b74032|rgb\(183,\s*64,\s*50\)/, '越界草稿显示红色描边')
  assert.equal(await outsideReference.getAttribute('data-reference-overlap'), null)
  assert.equal(await page.getByTestId('reference-pending-count').textContent(), '1')
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0)
  await page.getByTestId('reference-apply').click()
  await page.getByText('还有 1 件家具待确认，请确认或删除后再应用', { exact: true }).waitFor()
  await page.getByTestId('reference-draft-mark').click()
  await page.getByTestId('reference-delete-selection').click()
  assert.equal(await page.locator('[data-reference-index]').count(), 0)
  assert.equal(await page.getByTestId('reference-apply').isDisabled(), true)
  await page.getByTestId('reference-cancel-draft').click()
  await page.getByText('已取消参考草稿，未应用家具', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => Object.keys(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).length), 0)
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0)

  // 识别飞行期间画布摆上家具，结果到达时不得覆盖新排版。
  await referenceButton.click()
  await page.waitForFunction(() => document.querySelector('[data-testid="mixed-layout-reference"]')?.textContent === '正在识别…')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.addObject({ kind: 'furniture', id: 'E2E-STALE-FURNITURE', zoneId: store.designZoneId, x: 2000, y: 2000, w: 1200, h: 600, rotation: 0, furnitureTemplateId: 'desk-straight' })
  })
  recognizeReleases[4]()
  await page.getByText('识别期间画布排版已变化，结果已失效，请清除家具后重新识别', { exact: true }).waitFor()
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 1)
  assert.equal((await state()).objects.filter(object => object.layoutReference).length, 0)
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.deleteObject('E2E-STALE-FURNITURE')
  })
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects || []).some(object => object.kind === 'furniture'))

  // 取消后仍停留在组合布局，迟到结果按运行令牌丢弃。
  await referenceButton.click()
  await page.waitForFunction(() => document.querySelector('[data-testid="mixed-layout-reference"]')?.textContent === '正在识别…')
  await page.getByTestId('reference-cancel-recognize').click()
  await page.getByText('已取消识别', { exact: true }).waitFor()
  assert.equal(await referenceButton.isDisabled(), false)
  recognizeReleases[5]()
  await page.waitForFunction(() => Object.keys(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).length === 0)
  assert.equal((await state()).objects.filter(object => object.kind === 'furniture').length, 0)

  // 识别中的排版写入门禁保持有效；模型先返回、用户后取消时仍丢弃结果。
  await referenceButton.click()
  await page.waitForFunction(() => document.querySelector('[data-testid="mixed-layout-reference"]')?.textContent === '正在识别…')
  await page.getByTestId('tab-product-selection').click()
  const firstCatalogModule = page.locator('[data-catalog-category] [data-module-id]').first()
  await firstCatalogModule.evaluate(el => el.closest('details')?.setAttribute('open', ''))
  await firstCatalogModule.click()
  await page.getByTestId('recognition-gate-dialog').waitFor()
  await page.getByTestId('recognition-gate-keep').click()
  assert.equal(await page.getByTestId('recognition-gate-dialog').count(), 0)
  assert.equal(await page.evaluate(() => !!document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furniturePlacement), false)
  await firstCatalogModule.click()
  await page.getByTestId('recognition-gate-dialog').waitFor()
  recognizeReleases[6]()
  await page.waitForFunction(() => Object.values(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).some(task => task.status === 'done'))
  await page.getByTestId('recognition-gate-cancel').click()
  await page.waitForFunction(() => !!document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').furniturePlacement)
  assert.equal(await page.evaluate(() => Object.keys(document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('layoutReference').tasks).length), 0)
  await page.getByTestId('canvas-stop-placement').click()

  // 同一空间切换方案后，旧识别只留在原方案作用域，不应用进 Plan B。
  await page.getByTestId('tab-auto-layout').click()
  await referenceButton.click()
  await page.waitForFunction(() => document.querySelector('[data-testid="mixed-layout-reference"]')?.textContent === '正在识别…')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const desk = { id: 'PLAN-B-DESK', kind: 'furniture', zoneId: store.designZoneId, furnitureTemplateId: 'desk-straight', label: 'Plan B 桌', x: 2000, y: 2000, w: 1200, h: 600, rotation: 0 }
    store.applyRoomScheme({ canvas: { projectId: store.workspaceId, objects: [...store.zones, desk], revision: store.canvasRevision + 1, schemeToken: 'PLAN-B' }, cart: [] }, store.workspaceId)
  })
  recognizeReleases[7]()
  await page.waitForFunction(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const store = pinia._s.get('layoutReference')
    const zoneId = pinia._s.get('office').designZoneId
    return Object.values(store.tasks).some(task => task.status === 'done') && !store.taskFor(zoneId, 'PREVIEW-DRAG', 1)
  })
  assert.ok((await state()).objects.some(item => item.id === 'PLAN-B-DESK'))
  assert.equal((await state()).objects.filter(object => object.layoutReference).length, 0)
  assert.equal(recognizeCalls, 7)
  assert.deepEqual(errors, [], '页面无脚本错误')
  console.log('预览拖动 E2E 通过：单模块/组合快照应用；紫色参考按钮无选择直调、清空确认、跨页草稿恢复且不重复消费、low 逐项确认/删除、high 重叠阻断后拖动解除并显式应用、manual/estimated 证据、全功能识别、方向与来源写入、旋转家具尺寸回归、失败/全 low 不写正式画布、排版变化防覆盖、取消与写入门禁、方案作用域隔离。')
} finally {
  if (browser) await browser.close()
  app.kill()
}
