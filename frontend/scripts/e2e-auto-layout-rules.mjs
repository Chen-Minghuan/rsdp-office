import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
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
    analysisId: 'RULE-TEST', analysisRevision: 1, status: 'awaiting_confirm', sourceName: '规则排版测试.dxf',
    inputMode: 'cad', geometrySource: 'cad_geometry', evidenceKind: 'REAL_SERVICE',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    rooms: [{ roomId: 'RULE-ROOM', label: '开放办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[0,0],[16000,0],[16000,10000],[0,10000]] }],
  }
  let floorPlanRequests = 0
  const reviewMock = createReviewConfirmMock()
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', route => {
    if (fulfillReviewConfirm(reviewMock, route)) return
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') {
      const project = { projectId: 'OFFICE-PROJECT-001', name: '规则排版测试项目', customerRequirements: '', requirementsRevision: 1, leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }] }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: [project] }) })
    }
    const data = path.endsWith('/floor-plan/RULE-TEST') ? (floorPlanRequests++ === 0 ? source : null) : path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  await page.goto(`${baseUrl}/canvas?analysisId=RULE-TEST`, { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区', exact: true }).waitFor()
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    for (const zone of draft.objects.filter(object => object.kind === 'zone')) zone.reviewUnit = 'mm'
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(draft))
  })
  await page.goto(`${baseUrl}/canvas?analysisId=RULE-TEST`, { waitUntil: 'networkidle' })
  await confirmAllReviews(page)
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区', exact: true }).click()
  await page.getByTestId('enter-room').click()
  assert.equal(await page.getByTestId('tab-rule-layout').count(), 0, '顶部页签不再独立展示规则排版')
  assert.equal(await page.getByTestId('tab-auto-layout').getAttribute('aria-selected'), 'true', '进入房间默认展开自动布局')
  assert.equal(await page.getByTestId('tool-measure').count(), 1, '进入房间工具栏包含测距按钮')
  await page.getByTestId('tool-measure').click()
  assert.equal(await page.getByTestId('tool-measure').getAttribute('aria-pressed'), 'true', '测距按钮可切换开启')
  await page.getByTestId('tool-measure').click()
  assert.equal(await page.getByTestId('tool-measure').getAttribute('aria-pressed'), 'false', '测距按钮可再次点击退出')
  assert.equal(await page.getByTestId('functional-categories').count(), 0, '旧版方案一 9 宫格已移除')
  await page.getByTestId('open-rule-layout').click()

  assert.equal(await page.getByTestId('auto-layout-rule-drawer').count(), 0, '规则排版不在底部栏展示')
  assert.equal(await page.getByTestId('mixed-auto-layout-panel').count(), 0, '打开规则排版后右侧栏只显示规则排版')
  assert.equal(await page.getByTestId('rule-unit-arc-l').count(), 0, '职员空间已去掉弧形L桌')
  const panel = page.getByTestId('design-workflow-sidebar').getByTestId('auto-layout-rule-panel')
  await panel.waitFor()
  assert.equal(await page.getByTestId('rule-space-select').inputValue(), 'staff')
  assert.equal(await page.getByTestId('rule-unit-straight').getAttribute('aria-checked'), 'true')
  assert.equal(await page.getByTestId('rule-unit-y-desk').isDisabled(), false, 'Y 型桌现已可用')
  assert.equal(await page.getByTestId('rule-arrangement-select').inputValue(), '单排')
  assert.equal(await page.getByTestId('rule-layout-select').inputValue(), '桌岛')
  assert.equal(await page.getByTestId('rule-combo-select').inputValue(), '工位+椅')
  const staffCombos = await page.getByTestId('rule-combo-select').evaluate(select => [...select.options].map(option => option.textContent))
  assert.deepEqual(staffCombos, ['不配置（仅主体家具）', '工位+椅', '工位+柜体', '工位+椅+柜体'])
  assert.equal(await page.locator('[data-testid="auto-layout-rule-panel"] .rule-result-row.item').count(), 3, '三档结果均展示')
  const enabledOptions = testId => page.getByTestId(testId).evaluate(select => [...select.options].map(option => ({ text: option.textContent, disabled: option.disabled })))
  const waitPreview = () => page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length > 0 && document.querySelectorAll('[data-testid="auto-layout-rule-panel"] .rule-result-row.item.unavailable').length === 0)

  await page.getByTestId('rule-unit-y-desk').click()
  assert.equal(await page.getByTestId('rule-unit-y-desk').getAttribute('aria-checked'), 'true')
  await page.getByTestId('rule-arrangement-select').selectOption('Y字')
  assert.equal(await page.getByTestId('rule-arrangement-select').inputValue(), 'Y字')
  await waitPreview()
  await page.getByTestId('rule-unit-straight').click()
  assert.equal(await page.getByTestId('rule-arrangement-select').inputValue(), '单排')

  await waitPreview()
  const previewCount = await page.locator('[data-preview-id]').count()
  assert.ok(previewCount > 0, '默认标准档在画布生成预览')
  assert.equal(await page.getByTestId('rule-preview-standard').innerText(), '预览中')
  await page.getByTestId('rule-compare-toggle').click()
  await page.getByTestId('rule-compare-panel').waitFor()

  await page.getByTestId('rule-arrangement-select').selectOption('对坐')
  await page.getByTestId('rule-capacity-select').selectOption('CUSTOM')
  const capacityInput = page.getByTestId('rule-capacity-input')
  await capacityInput.fill('6')
  await waitPreview()
  await page.getByTestId('rule-layout-apply').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length === 0)
  let furniture = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'RULE-ROOM')
  assert.ok(furniture.length > 0, '应用后写入家具')
  assert.ok(furniture.every(item => item.layoutSettings?.arrangementPresetId === 'straight-desk-face-to-face'), '应用使用所选对坐预设')
  const staffDesks = furniture.filter(item => item.layoutRole !== 'seat')
  const staffChairs = furniture.filter(item => item.furnitureTemplateId === 'chair-office')
  assert.ok(staffDesks.length > 0 && staffDesks.every(item => item.furnitureTemplateId.endsWith('-desk-only')), '职员桌应用后使用无示意椅的单桌模板')
  assert.ok(staffChairs.length > 0, '默认工位+椅生成独立的办公转椅')
  assert.ok(staffDesks.some(item => item.rotation === 180), '对坐包含相对朝向')

  // 切换不同空间规则，确认全部单元体、排版、布局与组合均可点选并生成预览
  const spaces = [
    ['staff', 'rule-unit-y-desk', null, null, null],
    ['executive', 'rule-unit-mgr-side', '双席并排', '功能分区', '主管桌+储物柜+沙发'],
    ['meeting', 'rule-unit-meeting-module', '拼接', '围合', '会议桌+椅+旁听席'],
    ['training', 'rule-unit-train-single', '鱼骨式', '矩阵', '培训桌+培训椅+讲台'],
    ['reception', 'rule-unit-sofa-triple', 'U型', '靠墙', '沙发+茶几+休闲椅'],
    ['negotiation', 'rule-unit-high', '多组', '分散', '洽谈桌+椅+边柜'],
  ]
  for (const [key, unitId, arrangement, layout, combo] of spaces) {
    await page.getByTestId('rule-space-select').selectOption(key)
    await panel.getByTestId(unitId).waitFor()
    const unitButtons = panel.locator('.rule-unit-card')
    const unitCount = await unitButtons.count()
    for (let index = 0; index < unitCount; index++) {
      const button = unitButtons.nth(index)
      assert.equal(await button.isDisabled(), false, `${key} 单元体均可点击`)
      await button.click()
      for (const testId of ['rule-arrangement-select', 'rule-layout-select', 'rule-combo-select']) {
        const options = await enabledOptions(testId)
        assert.ok(options.length > 0, `${key} ${testId} 有选项`)
        assert.ok(options.every(option => !option.disabled || option.text.includes('不适用')), `${key} ${testId} 选项可用：${JSON.stringify(options)}`)
      }
      await waitPreview()
    }
    await panel.getByTestId(unitId).click()
    if (arrangement) await page.getByTestId('rule-arrangement-select').selectOption(arrangement)
    if (layout) await page.getByTestId('rule-layout-select').selectOption(layout)
    if (combo) await page.getByTestId('rule-combo-select').selectOption(combo)
    await waitPreview()
    if (key === 'executive') {
      const capacityText = await panel.locator('[data-testid="rule-result-standard"] .rule-capacity-cell').innerText()
      assert.ok(capacityText.includes('办公 2') && capacityText.includes('接待 2'), `经理办公室双项容量展示：${capacityText}`)
    }
  }
  // 应用带椅子的会议室方案，验证新规则引擎产出能通过现有确认约束
  await page.getByTestId('rule-space-select').selectOption('meeting')
  await panel.getByTestId('rule-unit-meeting-full').click()
  await page.getByTestId('rule-arrangement-select').selectOption('单桌')
  await waitPreview()
  const beforeApply = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'RULE-ROOM').map(item => item.id)
  await page.getByTestId('rule-layout-apply').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length === 0)
  const applied = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'RULE-ROOM')
  assert.ok(applied.some(item => item.furnitureTemplateId === 'chair-meeting'), '会议方案写入会议椅')
  assert.ok(applied.every(item => item.layoutSettings?.arrangementPresetId === 'meeting-center'), '会议方案写入居中预设')
  assert.ok(applied.length > 0 && !applied.every(item => beforeApply.includes(item.id)), '应用后更新房间家具')
  await page.getByTestId('close-rule-layout-drawer').click()
  assert.equal(await page.getByTestId('auto-layout-rule-panel').count(), 0, '点击返回可回到自动布局')
  await page.getByTestId('mixed-auto-layout-panel').waitFor()
  assert.equal((await page.getByTestId('open-rule-layout').innerText()).trim(), '打开规则排版')
  assert.deepEqual(errors, [])
  console.log('规则排版面板回归通过：全部空格规则的单元体、排版、布局、组合可点选并预览，含双席/双项容量、对坐应用与六类空间扩展开关。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
