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
  const optionTexts = testId => page.getByTestId(testId).evaluate(select => [...select.options].map(option => option.textContent))
  const waitPreview = () => page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length > 0 && document.querySelectorAll('[data-testid="auto-layout-rule-panel"] .rule-result-row.item.unavailable').length === 0)
  const isDeskItem = item => item.furnitureTemplateId !== 'chair-office'
  const previewFurniture = () => page.evaluate(() => [...document.querySelectorAll('[data-preview-id]')].map((el) => {
    const match = /rotate\(([-\d.]+)deg\)/.exec(el.style.transform || '')
    const rotation = match ? Number(match[1]) : 0
    return {
      id: el.dataset.previewId,
      x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: parseFloat(el.style.width), h: parseFloat(el.style.height),
      rotation: ((rotation % 360) + 360) % 360,
      furnitureTemplateId: el.querySelector('[data-furniture-template]')?.getAttribute('data-furniture-template') || '',
      manualDeskRole: '',
    }
  }))
  const previewDomStatus = () => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="auto-layout-rule-panel"]')
    return {
      domCount: document.querySelectorAll('[data-preview-id]').length,
      unavailable: panel ? panel.querySelectorAll('.rule-result-row.item.unavailable').length : -1,
      statusError: document.querySelectorAll('[data-testid="rule-plan-status"]').length,
    }
  })
  async function waitUntil(check, label, timeoutMs = 12000) {
    const start = Date.now()
    let lastError = null
    while (Date.now() - start < timeoutMs) {
      try {
        const result = await check()
        if (result) return result
      } catch (error) { lastError = error }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw new Error(`等待超时：${label}${lastError ? '（' + lastError.message + '）' : ''}`)
  }
  async function waitHealthyPreview(label) {
    return waitUntil(async () => {
      const status = await previewDomStatus()
      if (!status.domCount || status.unavailable !== 0 || status.statusError !== 0) return null
      const items = await previewFurniture()
      return items.length === status.domCount && items.length > 0 ? items : null
    }, label)
  }
  const worldAabb = (item) => {
    const rotation = ((item.rotation % 360) + 360) % 360
    const quarterTurn = rotation % 180 !== 0
    const width = quarterTurn ? item.h : item.w, height = quarterTurn ? item.w : item.h
    const cx = item.x + item.w / 2, cy = item.y + item.h / 2
    return { minX: cx - width / 2, minY: cy - height / 2, maxX: cx + width / 2, maxY: cy + height / 2 }
  }
  const roomBoundsFromState = async () => {
    const zone = (await state()).objects.find(object => object.kind === 'zone' && object.id === 'RULE-ROOM')
    const xs = zone.polygon.map(point => point[0]), ys = zone.polygon.map(point => point[1])
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
  }
  let ROOM_BOUNDS = await roomBoundsFromState()
  const WALL_TOLERANCE_MM = 5
  const touchesLeft = aabb => Math.abs(aabb.minX - ROOM_BOUNDS.minX) <= WALL_TOLERANCE_MM
  const touchesRight = aabb => Math.abs(aabb.maxX - ROOM_BOUNDS.maxX) <= WALL_TOLERANCE_MM
  const touchesTop = aabb => Math.abs(aabb.minY - ROOM_BOUNDS.minY) <= WALL_TOLERANCE_MM
  const touchesBottom = aabb => Math.abs(aabb.maxY - ROOM_BOUNDS.maxY) <= WALL_TOLERANCE_MM
  const WALL_PREDICATES = {
    left: {
      label: '左靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        return desks.every(d => touchesLeft(worldAabb(d))) && items.every(i => !touchesRight(worldAabb(i)))
      },
    },
    right: {
      label: '右靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        return desks.every(d => touchesRight(worldAabb(d))) && items.every(i => !touchesLeft(worldAabb(i)))
      },
    },
    leftRight: {
      label: '左右都靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.every(a => touchesLeft(a) || touchesRight(a))
          && boxes.some(a => touchesLeft(a)) && boxes.some(a => touchesRight(a))
          && desks.every(d => d.rotation % 180 === 90)
      },
    },
    top: {
      label: '上靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        return desks.every(d => touchesTop(worldAabb(d))) && items.every(i => !touchesBottom(worldAabb(i)))
      },
    },
    bottom: {
      label: '下靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        return desks.every(d => touchesBottom(worldAabb(d))) && items.every(i => !touchesTop(worldAabb(i)))
      },
    },
    staffTop: {
      label: '职员上靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.some(a => touchesTop(a)) && boxes.every(a => !touchesBottom(a))
          && desks.every(d => d.rotation % 180 === 90)
      },
    },
    staffBottom: {
      label: '职员下靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.some(a => touchesBottom(a)) && boxes.every(a => !touchesTop(a))
          && desks.every(d => d.rotation % 180 === 90)
      },
    },
    staffTopBoth: {
      label: '职员上下都靠墙（无通道贴上墙）',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.some(a => touchesTop(a))
      },
    },
    staffLeft: {
      label: '职员左靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.some(a => touchesLeft(a)) && boxes.every(a => !touchesRight(a))
          && desks.every(d => d.rotation % 180 === 0)
      },
    },
    staffRight: {
      label: '职员右靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.some(a => touchesRight(a)) && boxes.every(a => !touchesLeft(a))
          && desks.every(d => d.rotation % 180 === 0)
      },
    },
    staffLeftBoth: {
      label: '职员左右都靠墙（无通道贴左墙）',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.some(a => touchesLeft(a)) && desks.every(d => d.rotation % 180 === 0)
      },
    },
    topBottom: {
      label: '上下都靠墙',
      match: (items) => {
        const desks = items.filter(isDeskItem)
        if (desks.length < 2) return false
        const boxes = desks.map(worldAabb)
        return boxes.every(a => touchesTop(a) || touchesBottom(a))
          && boxes.some(a => touchesTop(a)) && boxes.some(a => touchesBottom(a))
          && desks.every(d => d.rotation % 180 === 0)
      },
    },
  }
  async function selectWallModeAndAssert(mode, predicateKey) {
    await page.getByTestId('rule-wall-mode-select').selectOption(mode)
    await waitUntil(async () => {
      const items = await waitHealthyPreview(`靠墙 ${mode} 有效预览`)
      return WALL_PREDICATES[predicateKey].match(items) ? items : null
    }, `靠墙位置 ${mode} 紧贴${WALL_PREDICATES[predicateKey].label}墙面`)
  }
  const previewRoleBadges = () => page.evaluate(() => [...document.querySelectorAll('[data-testid^="preview-desk-role-badge-"]')].map(el => ({
    furnitureId: el.getAttribute('data-furniture-id') || '',
    text: (el.textContent || '').trim(),
  })))
  async function assertPreviewRoleBadges(label) {
    const snapshot = await waitUntil(async () => {
      const list = await waitHealthyPreview(`${label} 预览`)
      const badges = await previewRoleBadges()
      return badges.some(b => b.text.includes('主桌')) && badges.some(b => b.text.includes('续桌')) ? { list, badges } : null
    }, `${label} 画布直接渲染主桌与续桌预览角标`)
    const roleById = new Map(snapshot.badges.map(b => [b.furnitureId, b.text]))
    const badgedItems = snapshot.list.filter(item => roleById.has(item.id)).map(item => ({ ...item, aabb: worldAabb(item), badge: roleById.get(item.id) }))
    assert.ok(badgedItems.length >= 2, `${label} 角标与预览家具一一对应`)
    // 按侧边贴边关系连通分组，验证每排最左（横排）/最上（纵排）为主桌
    const visited = new Set()
    const components = []
    for (const seed of badgedItems) {
      if (visited.has(seed.id)) continue
      visited.add(seed.id)
      const group = [seed], queue = [seed]
      while (queue.length) {
        const current = queue.pop()
        for (const other of badgedItems) {
          if (visited.has(other.id)) continue
          const overlapX = Math.min(current.aabb.maxX, other.aabb.maxX) - Math.max(current.aabb.minX, other.aabb.minX)
          const overlapY = Math.min(current.aabb.maxY, other.aabb.maxY) - Math.max(current.aabb.minY, other.aabb.minY)
          const gapX = Math.max(current.aabb.minX - other.aabb.maxX, other.aabb.minX - current.aabb.maxX, 0)
          const gapY = Math.max(current.aabb.minY - other.aabb.maxY, other.aabb.minY - current.aabb.maxY, 0)
          const touchingSide = (gapX <= WALL_TOLERANCE_MM && overlapY >= Math.min(current.aabb.maxY - current.aabb.minY, other.aabb.maxY - other.aabb.minY) * 0.5)
            || (gapY <= WALL_TOLERANCE_MM && overlapX >= Math.min(current.aabb.maxX - current.aabb.minX, other.aabb.maxX - other.aabb.minX) * 0.5)
          if (!touchingSide) continue
          visited.add(other.id)
          group.push(other)
          queue.push(other)
        }
      }
      components.push(group)
    }
    let multiGroups = 0
    for (const group of components) {
      if (group.length < 2) continue
      multiGroups++
      const centersX = group.map(item => item.aabb.minX + (item.aabb.maxX - item.aabb.minX) / 2)
      const centersY = group.map(item => item.aabb.minY + (item.aabb.maxY - item.aabb.minY) / 2)
      const horizontal = Math.max(...centersX) - Math.min(...centersX) >= Math.max(...centersY) - Math.min(...centersY)
      const sorted = [...group].sort((a, b) => {
        const ax = (a.aabb.minX + a.aabb.maxX) / 2, bx = (b.aabb.minX + b.aabb.maxX) / 2
        const ay = (a.aabb.minY + a.aabb.maxY) / 2, by = (b.aabb.minY + b.aabb.maxY) / 2
        return horizontal ? ax - bx || ay - by : ay - by || ax - bx
      })
      assert.ok(sorted[0].badge.includes('主桌'), `${label} 同排${horizontal ? '最左（横排）' : '最上（纵排）'}为主桌`)
      assert.ok(sorted.slice(1).every(item => item.badge.includes('续桌')), `${label} 同排后续成员续桌角标齐全`)
    }
    assert.ok(multiGroups > 0, `${label} 至少一组同排主续对桌预览`)
  }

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

  // 1. 方向下拉：默认值与选项，横排/纵排切换后预览朝向一致
  await page.getByTestId('rule-unit-straight').click()
  await page.getByTestId('rule-arrangement-select').selectOption('单排')
  await page.getByTestId('rule-layout-select').selectOption('桌岛')
  assert.equal(await page.getByTestId('rule-orientation-select').inputValue(), 'auto', '方向下拉默认为 auto')
  assert.deepEqual(await enabledOptions('rule-orientation-select'), [
    { text: '自动', disabled: false },
    { text: '横排', disabled: false },
    { text: '纵排', disabled: false },
  ], '方向下拉包含 自动 / 横排 / 纵排')
  assert.equal(await page.getByTestId('rule-wall-mode-select').count(), 0, '布局为桌岛时不渲染靠墙位置下拉')
  for (const [value, angleMod180] of [['horizontal', 0], ['vertical', 90]]) {
    await page.getByTestId('rule-orientation-select').selectOption(value)
    await waitUntil(async () => {
      const items = await waitHealthyPreview(`方向 ${value} 预览`)
      const desks = items.filter(isDeskItem)
      return desks.length > 0 && desks.every(d => ((d.rotation % 180) + 180) % 180 === angleMod180) ? items : null
    }, `方向切换为 ${value} 后预览家具朝向同步更新`)
  }
  await page.getByTestId('rule-orientation-select').selectOption('auto')
  await waitHealthyPreview('恢复自动方向预览')

  // 2 & 3. 靠墙二级子下拉联动 + 预览态主续角标
  await assertPreviewRoleBadges('职员单排自动方向')
  await page.getByTestId('rule-orientation-select').selectOption('horizontal')
  await assertPreviewRoleBadges('职员单排指定横排')
  await page.getByTestId('rule-orientation-select').selectOption('vertical')
  await assertPreviewRoleBadges('职员单排指定纵排')
  await page.getByTestId('rule-arrangement-select').selectOption('对坐')
  if (await page.getByTestId('rule-layout-select').inputValue() !== '桌岛') await page.getByTestId('rule-layout-select').selectOption('桌岛')
  await page.getByTestId('rule-orientation-select').selectOption('auto')
  await assertPreviewRoleBadges('职员对坐自动方向')

  await page.getByTestId('rule-arrangement-select').selectOption('单排')
  await page.getByTestId('rule-layout-select').selectOption('靠墙')
  await page.getByTestId('rule-orientation-select').selectOption('auto')
  const wallSelect = page.getByTestId('rule-wall-mode-select')
  await wallSelect.waitFor()
  assert.deepEqual(await optionTexts('rule-wall-mode-select'), ['都靠墙', '上靠墙', '下靠墙'], 'auto 方向职员靠墙位置为 都靠墙/上靠墙/下靠墙')
  await selectWallModeAndAssert('first', 'staffTop')
  await selectWallModeAndAssert('second', 'staffBottom')
  await selectWallModeAndAssert('both', 'staffTopBoth')
  await assertPreviewRoleBadges('职员靠墙自动方向')

  await page.getByTestId('rule-orientation-select').selectOption('vertical')
  assert.deepEqual(await optionTexts('rule-wall-mode-select'), ['都靠墙', '上靠墙', '下靠墙'], 'vertical 方向职员靠墙位置仍为 都靠墙/上靠墙/下靠墙')
  await selectWallModeAndAssert('first', 'staffTop')
  await selectWallModeAndAssert('second', 'staffBottom')
  await selectWallModeAndAssert('both', 'staffTopBoth')

  await page.getByTestId('rule-orientation-select').selectOption('horizontal')
  assert.deepEqual(await optionTexts('rule-wall-mode-select'), ['都靠墙', '左靠墙', '右靠墙'], 'horizontal 方向职员靠墙位置变为 都靠墙/左靠墙/右靠墙')
  await selectWallModeAndAssert('first', 'staffLeft')
  await selectWallModeAndAssert('second', 'staffRight')
  await selectWallModeAndAssert('both', 'staffLeftBoth')

  // 6. 360px 侧栏同时显示方向与靠墙位置下拉时无横向溢出
  for (const orientation of ['horizontal', 'auto']) {
    await page.getByTestId('rule-orientation-select').selectOption(orientation)
    await waitHealthyPreview(`靠墙双下拉溢出检查 ${orientation}`)
    const overflow = await page.getByTestId('design-workflow-sidebar').evaluate((sidebar) => {
      const root = sidebar.querySelector('[data-testid="auto-layout-rule-panel"]')
      const scroller = root.querySelector('.rule-scroll')
      const orientationSelect = root.querySelector('[data-testid="rule-orientation-select"]')
      const wallSelect = root.querySelector('[data-testid="rule-wall-mode-select"]')
      const rootRect = root.getBoundingClientRect()
      const boxes = [orientationSelect, wallSelect].map(el => el.getBoundingClientRect())
      return {
        sidebarWidth: sidebar.getBoundingClientRect().width,
        panelScroll: root.scrollWidth - root.clientWidth,
        scrollOverflow: scroller.scrollWidth - scroller.clientWidth,
        selectOutside: boxes.some(box => box.right > rootRect.right + 1 || box.left < rootRect.left - 1),
        wallSelectVisible: !!wallSelect,
      }
    })
    assert.ok(overflow.wallSelectVisible, `${orientation} 下靠墙位置下拉可见`)
    assert.ok(Math.abs(overflow.sidebarWidth - 360) <= 2, `右侧栏保持 360px 宽（实际 ${overflow.sidebarWidth}）`)
    assert.ok(overflow.scrollOverflow <= 1 && overflow.panelScroll <= 1, `靠墙双下拉无横向溢出：${JSON.stringify(overflow)}`)
    assert.equal(overflow.selectOutside, false, `方向与靠墙位置下拉未超出面板边界：${JSON.stringify(overflow)}`)
  }
  await page.getByTestId('rule-layout-select').selectOption('桌岛')
  assert.equal(await page.getByTestId('rule-wall-mode-select').count(), 0, '切回桌岛后靠墙位置下拉隐藏')
  await page.getByTestId('rule-orientation-select').selectOption('auto')
  await waitHealthyPreview('切回桌岛后预览恢复')

  // 4. 职员对坐合并为职员直线对桌：应用落库、主续角标、重映射父级与切换主桌
  await page.getByTestId('rule-arrangement-select').selectOption('对坐')
  await page.getByTestId('rule-layout-select').selectOption('桌岛')
  await page.getByTestId('rule-orientation-select').selectOption('horizontal')
  await page.getByTestId('rule-capacity-select').selectOption('CUSTOM')
  const capacityInput = page.getByTestId('rule-capacity-input')
  await capacityInput.fill('6')
  await waitUntil(async () => {
    const items = await waitHealthyPreview('职员对坐 6 人预览')
    const desks = items.filter(isDeskItem), chairs = items.filter(item => item.furnitureTemplateId === 'chair-office')
    const quads = desks.filter(d => d.furnitureTemplateId === 'desk-four-hidden-desk-only')
    const pairs = desks.filter(d => d.furnitureTemplateId === 'desk-pair-desk-only')
    return desks.length === 2 && quads.length === 1 && pairs.length === 1 && chairs.length === 6 ? items : null
  }, 'CUSTOM 6 人对坐预览为 1 张四人桌 + 1 张直线对桌 + 6 把办公转椅')
  await page.getByTestId('rule-layout-apply').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length === 0)
  let furniture = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'RULE-ROOM')
  assert.ok(furniture.length > 0, '应用后写入家具')
  assert.ok(furniture.every(item => !item.id.startsWith('plan-rule-')), '落库家具 ID 均已重映射，无 plan-rule 预览 ID')
  assert.ok(furniture.every(item => item.layoutSettings?.arrangementPresetId === 'straight-desk-face-to-face'), '应用使用所选对坐预设')
  const staffDesks = furniture.filter(isDeskItem)
  const staffChairs = furniture.filter(item => item.furnitureTemplateId === 'chair-office')
  assert.equal(staffDesks.length, 2, '应用后共 2 张桌（1 张四人桌 + 1 张对桌）')
  assert.equal(staffChairs.length, 6, '应用后共 6 把办公转椅')
  assert.equal(staffDesks.filter(item => item.furnitureTemplateId === 'desk-four-hidden-desk-only').length, 1, '优先使用 desk-four-hidden-desk-only（职员四人桌）模板')
  assert.equal(staffDesks.filter(item => item.furnitureTemplateId === 'desk-pair-desk-only').length, 1, '落单 2 位使用 desk-pair-desk-only（职员直线对桌）模板')
  const chairRotations = new Set(staffChairs.map(item => ((item.rotation % 360) + 360) % 360))
  assert.ok(staffDesks.every(item => item.rotation % 180 === 0), '横排主桌旋转为 0°')
  assert.deepEqual([...chairRotations].sort((a, b) => a - b), [0, 180], '对坐两侧椅子具有相对朝向 0°/180°')
  assert.equal(new Set(staffDesks.map(d => d.manualGroupId)).size, 1, '2 张桌共享同一个 manualGroupId')
  assert.ok(staffDesks[0].manualGroupId, 'manualGroupId 非空')
  const sortedDesks = [...staffDesks].sort((a, b) => (a.x + a.w / 2) - (b.x + b.w / 2))
  assert.equal(sortedDesks[0].manualDeskRole, 'main', '最左侧桌为主桌')
  assert.ok(sortedDesks.slice(1).every(item => item.manualDeskRole === 'continuation'), '右侧桌为续桌')
  const deskIds = new Set(staffDesks.map(item => item.id))
  for (const item of staffDesks) {
    if (!item.manualParentId) continue
    assert.ok(!item.manualParentId.startsWith('plan-rule-'), 'manualParentId 无 plan-rule 旧预览 ID 残留')
    assert.ok(deskIds.has(item.manualParentId), `manualParentId（${item.manualParentId}）指向重映射后的有效对桌 ID`)
  }
  assert.ok(sortedDesks.slice(1).every(item => item.manualParentId), '续桌 manualParentId 均已写入')
  for (const desk of sortedDesks) {
    const badge = page.getByTestId('furniture-group-badge-' + desk.id)
    await badge.waitFor()
    const text = await badge.innerText()
    assert.ok(text.includes(desk.manualDeskRole === 'main' ? '主桌' : '续桌'), `正式画布角标显示对应主续身份：${text}`)
  }

  const rightmostDesk = sortedDesks[sortedDesks.length - 1]
  const originalMainId = sortedDesks[0].id
  assert.equal(rightmostDesk.manualDeskRole, 'continuation')
  const rightmostLocator = page.getByTestId('office-design-canvas').locator(`[data-id="${rightmostDesk.id}"]`)
  await rightmostLocator.click()
  await rightmostLocator.click()
  await page.getByTestId('set-manual-main').waitFor()
  await page.getByTestId('set-manual-main').click()
  await waitUntil(async () => {
    const latest = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'RULE-ROOM' && object.manualGroupId === rightmostDesk.manualGroupId)
    const nextMain = latest.find(item => item.manualDeskRole === 'main')
    const oldMain = latest.find(item => item.id === originalMainId)
    return nextMain?.id === rightmostDesk.id && oldMain?.manualDeskRole === 'continuation' ? latest : null
  }, '点击设为主桌后最右续桌变主桌、原主桌变续桌')
  if (await page.getByTestId('auto-layout-rule-panel').count() === 0) {
    await page.getByTestId('tab-auto-layout').click()
    await page.getByTestId('auto-layout-rule-panel').waitFor({ timeout: 3000 }).catch(() => {})
  }
  if (await page.getByTestId('auto-layout-rule-panel').count() === 0) {
    await page.getByTestId('open-rule-layout').click()
    await panel.waitFor()
  }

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
  // 5. 其他空间方向下拉与靠墙二级子下拉
  async function waitSpacePreviewValid(label) {
    return waitUntil(async () => {
      const status = await previewDomStatus()
      const applyDisabled = await page.getByTestId('rule-layout-apply').isDisabled()
      if (!status.domCount || status.statusError !== 0 || applyDisabled) return null
      const items = await previewFurniture()
      return items.length > 0 && items.length === status.domCount ? items : null
    }, label)
  }
  for (const key of ['executive', 'meeting', 'training', 'reception', 'negotiation']) {
    await page.getByTestId('rule-space-select').selectOption(key)
    await waitSpacePreviewValid(`${key} 默认预览`)
    await page.getByTestId('rule-orientation-select').waitFor()
    for (const orientation of ['horizontal', 'vertical']) {
      await page.getByTestId('rule-orientation-select').selectOption(orientation)
      assert.equal(await page.getByTestId('rule-orientation-select').inputValue(), orientation)
      await waitSpacePreviewValid(`${key} 方向 ${orientation} 有效预览`)
    }
    await page.getByTestId('rule-orientation-select').selectOption('auto')
    const wallOptions = (await enabledOptions('rule-layout-select')).filter(option => option.text === '靠墙' && !option.disabled)
    if (wallOptions.length) {
      await page.getByTestId('rule-layout-select').selectOption('靠墙')
      await page.getByTestId('rule-wall-mode-select').waitFor()
      assert.deepEqual(await optionTexts('rule-wall-mode-select'), ['都靠墙', '左靠墙', '右靠墙'], `${key} 靠墙二级下拉选项`)
      for (const wallMode of ['first', 'second', 'both']) {
        await page.getByTestId('rule-wall-mode-select').selectOption(wallMode)
        await waitSpacePreviewValid(`${key} 靠墙 ${wallMode} 切换出图`)
      }
      await page.getByTestId('rule-orientation-select').selectOption('horizontal')
      assert.deepEqual(await optionTexts('rule-wall-mode-select'), ['都靠墙', '上靠墙', '下靠墙'], `${key} horizontal 靠墙二级下拉联动`)
      await page.getByTestId('rule-wall-mode-select').selectOption('first')
      await waitSpacePreviewValid(`${key} 上靠墙切换出图`)
      await page.getByTestId('rule-orientation-select').selectOption('auto')
      await page.getByTestId('rule-wall-mode-select').selectOption('both')
      await waitSpacePreviewValid(`${key} 恢复靠墙预览`)
    } else {
      assert.equal(await page.getByTestId('rule-wall-mode-select').count(), 0, `${key} 非靠墙布局不显示靠墙二级下拉`)
    }
  }

  // 规则排版预览态支持鼠标框选与整组拖动
  await page.getByTestId('rule-space-select').selectOption('staff')
  await page.getByTestId('rule-unit-straight').click()
  await page.getByTestId('rule-arrangement-select').selectOption('单排')
  await page.getByTestId('rule-layout-select').selectOption('靠墙')
  await page.getByTestId('rule-orientation-select').selectOption('vertical')
  await page.getByTestId('rule-wall-mode-select').selectOption('first')
  await waitHealthyPreview('预览框选准备')
  const previewBoxes = await page.locator('[data-preview-id]').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect()
    return { id: el.dataset.previewId, x: r.x, y: r.y, w: r.width, h: r.height }
  }))
  assert.ok(previewBoxes.length >= 2, '预览家具数量应 >= 2')
  const targetA = previewBoxes[0]
  const startX = Math.min(...previewBoxes.map(b => b.x)) - 20
  const startY = Math.min(...previewBoxes.map(b => b.y)) - 20
  const endX = Math.max(...previewBoxes.slice(0, 4).map(b => b.x + b.w)) + 20
  const endY = Math.max(...previewBoxes.slice(0, 4).map(b => b.y + b.h)) + 20
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(endX, endY, { steps: 6 })
  await page.mouse.up()
  const selectedIds = await page.locator('[data-preview-selected="true"]').evaluateAll(els => els.map(el => el.dataset.previewId))
  assert.ok(selectedIds.length >= 2, `框选后应选中 >= 2 件预览家具，实际 ${selectedIds.length}`)
  // Shift 点击取消选中再重新加选
  const shiftTargetBox = await page.locator(`[data-preview-id="${selectedIds[0]}"]`).boundingBox()
  assert.ok(shiftTargetBox, 'Shift 点击目标可定位')
  await page.keyboard.down('Shift')
  await page.mouse.click(shiftTargetBox.x + shiftTargetBox.width / 2, shiftTargetBox.y + shiftTargetBox.height / 2)
  await page.keyboard.up('Shift')
  await waitUntil(async () => (await page.locator(`[data-preview-id="${selectedIds[0]}"][data-preview-selected="true"]`).count()) === 0, 'Shift 点击取消选中')
  await page.keyboard.down('Shift')
  await page.mouse.click(shiftTargetBox.x + shiftTargetBox.width / 2, shiftTargetBox.y + shiftTargetBox.height / 2)
  await page.keyboard.up('Shift')
  await waitUntil(async () => (await page.locator(`[data-preview-id="${selectedIds[0]}"][data-preview-selected="true"]`).count()) === 1, 'Shift 点击重新加选')
  const beforeDrag = await previewFurniture()
  const beforeById = new Map(beforeDrag.map(item => [item.id, item]))
  const dragEl = await page.locator(`[data-preview-id="${selectedIds[0]}"]`).boundingBox()
  assert.ok(dragEl, '被选中的预览家具可定位')
  await page.mouse.move(dragEl.x + dragEl.width / 2, dragEl.y + dragEl.height / 2)
  await page.mouse.down()
  await page.mouse.move(dragEl.x + dragEl.width / 2, dragEl.y + dragEl.height / 2 + 12, { steps: 4 })
  await page.mouse.up()
  await waitUntil(async () => (await page.getByTestId('rule-layout-apply').innerText()).includes('含调整'), '拖动后应用按钮更新为含调整')
  const afterDrag = await previewFurniture()
  const movedDelta = selectedIds.map(id => Math.round((afterDrag.find(i => i.id === id)?.y ?? 0) - (beforeById.get(id)?.y ?? 0)))
  assert.ok(movedDelta.every(dy => dy > 0 && dy === movedDelta[0]), `框选预览家具应整体同步平移: ${JSON.stringify(movedDelta)}`)
  assert.ok(targetA, 'targetA exists')

  // 拆组拖动：单拖同排中的一张续桌远离原排后应解除主续角标，且落库后不再共享 manualGroupId
  await page.getByTestId('rule-arrangement-select').selectOption('对坐')
  await page.getByTestId('rule-layout-select').selectOption('桌岛')
  await page.getByTestId('rule-orientation-select').selectOption('horizontal')
  await page.getByTestId('rule-capacity-select').selectOption('CUSTOM')
  await page.getByTestId('rule-capacity-input').fill('6')
  await waitUntil(async () => {
    const items = await waitHealthyPreview('拆组拖动准备')
    const badges = await previewRoleBadges()
    return items.filter(isDeskItem).length === 2 && badges.some(b => b.text.includes('续桌')) ? items : null
  }, '对坐 6 人预览含 1 张主桌 + 1 张续桌')
  const splitBadges = await previewRoleBadges()
  const contBadge = splitBadges.find(b => b.text.includes('续桌'))
  assert.ok(contBadge, '拆组拖动前应存在续桌角标')
  const contId = contBadge.furnitureId
  const contBox = await page.locator(`[data-preview-id="${contId}"]`).boundingBox()
  assert.ok(contBox, '续桌可定位')
  await page.mouse.move(contBox.x + contBox.width / 2, contBox.y + contBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(contBox.x + contBox.width / 2 + 120, contBox.y + contBox.height / 2 + 120, { steps: 6 })
  await page.mouse.up()
  await waitUntil(async () => (await page.locator(`[data-testid="preview-desk-role-badge-${contId}"]`).count()) === 0, '拖离原排后续桌预览角标消失')
  await page.getByTestId('rule-layout-apply').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-preview-id]').length === 0)
  const splitApplied = (await state()).objects.filter(object => object.kind === 'furniture' && object.zoneId === 'RULE-ROOM' && isDeskItem(object))
  assert.equal(splitApplied.length, 2, '拆组应用后共 2 张桌')
  assert.ok(splitApplied.every(desk => !desk.manualGroupId), '物理脱离后两桌均不再持有 manualGroupId')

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
  await page.getByTestId('mixed-category-options').locator('summary').click()
  await page.getByTestId('functional-category-workstation').check()
  await page.getByTestId('functional-category-sofa').check()
  await page.getByTestId('mixed-layout-generate').click()
  await page.getByTestId('mixed-layout-candidates').waitFor()
  assert.deepEqual(errors, [])
  console.log('规则排版面板回归通过：六类空间单元体/排版/布局/组合预览、方向下拉（自动/横排/纵排）、靠墙二级位置联动与墙面贴合、360px 无横向溢出、预览态主续角标（最左/最上主桌）、预览态框选与整组拖动、一字桌对坐 6 人合并 1 张职员四人桌 + 1 张职员直线对桌落库与设为主桌、会议室带椅应用均通过。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
