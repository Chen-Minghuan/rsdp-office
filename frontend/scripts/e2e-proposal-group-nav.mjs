import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})

const projectId = 'PROJECT-NAV'
const floor1 = 'FLOOR-NAV-1'
const floor2 = 'FLOOR-NAV-2'
const floor3 = 'FLOOR-NAV-3'
const floor4 = 'FLOOR-NAV-4'
const floorIds = [floor1, floor2, floor3, floor4]
const products = [
  { id: 'SKU-BOSS', rspuId: 'RSPU-BOSS', variantId: 'SKU-BOSS', name: '高管办公桌', variant: '1800×800', price: 1200,
    widthMm: 1800, depthMm: 800, heightMm: 750, widthCm: 180, depthCm: 80, kind: 'desk', desc: '', uses: [] },
  { id: 'SKU-OPEN', rspuId: 'RSPU-OPEN', variantId: 'SKU-OPEN', name: '职员办公桌', variant: '1400×700', price: 680,
    widthMm: 1400, depthMm: 700, heightMm: 750, widthCm: 140, depthCm: 70, kind: 'desk', desc: '', uses: [] },
]
const zones = [
  { id: 'LOBBY', kind: 'zone', x: -6000, y: 6000, w: 3000, h: 3000, name: '门厅', zoneType: 'RECEPTION',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[-6000, 6000], [-3000, 6000], [-3000, 9000], [-6000, 9000]], spaceTemplateId: 'STPL-NAV' },
  { id: 'BOSS', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: '总经理办一', zoneType: 'EXECUTIVE_OFFICE',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], spaceTemplateId: 'STPL-NAV' },
  { id: 'OPEN-EMPTY', kind: 'zone', x: 7000, y: -3000, w: 3000, h: 2500, name: '未排版工位区', zoneType: 'OPEN_OFFICE',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[7000, -3000], [10000, -3000], [10000, -500], [7000, -500]], spaceTemplateId: 'STPL-NAV' },
  { id: 'OPEN', kind: 'zone', x: 7000, y: 0, w: 8000, h: 5000, name: '开放办公区', zoneType: 'OPEN_OFFICE',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[7000, 0], [15000, 0], [15000, 5000], [7000, 5000]], spaceTemplateId: 'STPL-NAV' },
  { id: 'MEET', kind: 'zone', x: 0, y: 6000, w: 5000, h: 4000, name: '会议室', zoneType: 'MEETING_ROOM',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[0, 6000], [5000, 6000], [5000, 10000], [0, 10000]], spaceTemplateId: 'STPL-NAV' },
  { id: 'WASH', kind: 'zone', x: -6000, y: 0, w: 2500, h: 3000, name: '洗手间', zoneType: 'RECEPTION',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[-6000, 0], [-3500, 0], [-3500, 3000], [-6000, 3000]], spaceTemplateId: 'STPL-NAV' },
  { id: 'TEA', kind: 'zone', x: -6000, y: -4000, w: 2500, h: 3000, name: '茶水间', zoneType: 'RECEPTION',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[-6000, -4000], [-3500, -4000], [-3500, -1000], [-6000, -1000]], spaceTemplateId: 'STPL-NAV' },
  ...Array.from({ length: 10 }, (_, index) => ({
    id: `OPEN-EXTRA-${index + 1}`, kind: 'zone', x: 16000 + index * 3000, y: 0, w: 2400, h: 2400,
    name: `开放工位区${index + 2}`, zoneType: 'OPEN_OFFICE', reviewUnit: 'mm',
    reviewConfirmation: { status: 'CONFIRMED' },
    polygon: [[16000 + index * 3000, 0], [18400 + index * 3000, 0], [18400 + index * 3000, 2400], [16000 + index * 3000, 2400]],
    spaceTemplateId: 'STPL-NAV',
  })),
]
const furniture = [
  { id: 'F-BOSS', kind: 'furniture', zoneId: 'BOSS', x: 900, y: 700, w: 1800, h: 800, rotation: 0,
    furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '高管桌', productId: 'SKU-BOSS',
    productSelection: { cartLineId: 'L-BOSS', product: products[0] } },
  { id: 'F-OPEN', kind: 'furniture', zoneId: 'OPEN', x: 7800, y: 700, w: 1400, h: 700, rotation: 0,
    furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '职员桌', productId: 'SKU-OPEN',
    productSelection: { cartLineId: 'L-OPEN', product: products[1] } },
]
const cart = [
  { lineId: 'L-BOSS', projectId: floor1, zoneId: 'BOSS', zoneName: '总经理办一', productId: 'SKU-BOSS', qty: 1 },
  { lineId: 'L-OPEN', projectId: floor1, zoneId: 'OPEN', zoneName: '开放办公区', productId: 'SKU-OPEN', qty: 1 },
]
const canvases = new Map(floorIds.map((floorId, index) => [floorId, {
  projectId: floorId, revision: index + 1, mode: 'design', designZoneId: null,
  objects: [...zones.map(zone => ({ ...zone, note: zone.id === 'WASH' ? `${index + 1}F洗手间需求` : zone.note })), ...furniture], files: [], blank: false, schemeToken: 'TOKEN-' + (index + 1),
}]))
const structureZoneDefs = [
  { code: 'MANAGE', name: '管理区', color: '#FACC15', zoneIds: ['BOSS'] },
  { code: 'OFFICE', name: '办公区', color: '#22C55E', zoneIds: ['OPEN-EMPTY', 'OPEN', ...Array.from({ length: 10 }, (_, index) => `OPEN-EXTRA-${index + 1}`)] },
  { code: 'PUBLIC', name: '公共区', color: '#3B82F6', zoneIds: ['LOBBY', 'WASH', 'TEA'] },
  { code: 'MEETING', name: '会议区', color: '#F97316', zoneIds: ['MEET'] },
]
const proposalStructure = {
  projectId,
  revision: 1,
  floors: floorIds.map((floorId, floorIndex) => ({
    floorId,
    floorName: `${floorIndex + 1}F`,
    sortOrder: floorIndex + 1,
    zones: structureZoneDefs.map((def, zoneIndex) => ({
      zoneId: `${floorId}-ZONE-${def.code}`,
      name: def.name,
      color: def.color,
      sortOrder: zoneIndex,
      spaces: def.zoneIds.map((canvasZoneId, spaceIndex) => ({
        spaceId: `${floorId}-SPACE-${canvasZoneId}`,
        name: zones.find(zone => zone.id === canvasZoneId)?.name || canvasZoneId,
        sortOrder: spaceIndex,
        canvasZoneId,
      })),
    })),
    ungroupedSpaces: [],
  })),
}
const canvasReads = new Map(floorIds.map(floorId => [floorId, 0]))
let failSchemeRequests = false
let failRenderRequests = false
let failSlotRequests = false
let schemeAttemptsAfterFailure = 0
let renderAttemptsAfterFailure = 0
let slotAttemptsAfterFailure = 0

let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 800 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'DEALER' },
  } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{
      projectId, name: '多楼层导航项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] },
      collaborators: [], referenceImages: [], floors: [
        { projectId, floorId: floor1, name: '1F', sortOrder: 1 },
        { projectId, floorId: floor2, name: '2F', sortOrder: 2 },
        { projectId, floorId: floor3, name: '3F', sortOrder: 3 },
        { projectId, floorId: floor4, name: '4F', sortOrder: 4 },
      ],
    }])
    if (path === '/api/v1/office/projects/budgets') return ok({ [projectId]: { budgetTotal: 0, budgetStatus: 'PENDING_PRICING' } })
    if (path === `/api/v1/office/projects/${projectId}/space-structure`) return ok(proposalStructure)
    if (path === '/api/v1/office/products') return ok(products)
    const canvasFloor = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/canvas$/)?.[1]
    if (canvasFloor) {
      if (method === 'PUT') canvases.set(canvasFloor, request.postDataJSON())
      else canvasReads.set(canvasFloor, (canvasReads.get(canvasFloor) || 0) + 1)
      return ok(canvases.get(canvasFloor) || null)
    }
    if (floorIds.some(floorId => path === `/api/v1/office/projects/${floorId}/cart`)) return ok(cart)
    if (path.endsWith('/room-scheme/slots')) {
      if (failSlotRequests) {
        slotAttemptsAfterFailure++
        return route.fulfill({ status: 503, json: { code: 503, message: '临时方案家具服务失败' } })
      }
      return ok({ activeSlot: 'A', active: [{ id: 'F-BOSS', label: '高管桌', productName: '高管办公桌', w: 1800, h: 800 }], inactive: [] })
    }
    if (path.endsWith('/room-scheme')) {
      const zoneId = new URL(request.url()).searchParams.get('zoneId')
      if (zoneId === 'BOSS' && failSchemeRequests) {
        schemeAttemptsAfterFailure++
        return route.fulfill({ status: 503, json: { code: 503, message: '临时方案服务失败' } })
      }
      return ok({ activeSlot: 'A', alternativeSaved: zoneId === 'BOSS' && schemeAttemptsAfterFailure > 0, confirmedSlot: null })
    }
    if (path.endsWith('/proposal-confirmation')) return ok(null)
    if (path.endsWith('/render-previews')) {
      const zoneId = new URL(request.url()).searchParams.get('zoneId')
      if (zoneId === 'BOSS' && failRenderRequests) {
        renderAttemptsAfterFailure++
        return route.fulfill({ status: 503, json: { code: 503, message: '临时效果图服务失败' } })
      }
      return ok([])
    }
    if (path.includes('/quotation/latest')) return ok(null)
    return ok([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/proposal?floorId=' + floor1, { waitUntil: 'networkidle' })

  const nav = page.getByTestId('proposal-group-nav')
  await nav.waitFor()
  const groupList = nav.getByTestId('proposal-group-list')
  await groupList.waitFor()
  const orderedGroupIds = await nav.getByTestId('proposal-group').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-group-id')))
  assert.deepEqual(orderedGroupIds, [
    `zone:${floor1}-ZONE-MANAGE`,
    `zone:${floor1}-ZONE-OFFICE`,
    `zone:${floor1}-ZONE-PUBLIC`,
    `zone:${floor1}-ZONE-MEETING`,
  ], '按空间结构树功能分区分组，有内容分组排前，组内有内容空间排前')
  const navBox = await nav.boundingBox()
  assert.ok(navBox && navBox.height >= 440, '左侧分组卡片高度应撑满可用区域')
  const firstGroupLineBox = await nav.getByTestId('proposal-group-item').first().boundingBox()
  assert.ok(firstGroupLineBox && firstGroupLineBox.height <= 64, '分组标题行必须恢复紧凑高度，不得为填高而撑大')
  assert.equal(await nav.getByTestId('proposal-group').first().evaluate(element => getComputedStyle(element).flexGrow), '0',
    '分组行不得再通过 flex-grow 拉伸标题')
  const floorSelect = page.getByTestId('proposal-floor-select')
  async function chooseFloor(floorId) {
    await floorSelect.click()
    await nav.locator(`[data-testid="proposal-floor-option"][data-floor-id="${floorId}"]`).click()
  }
  assert.equal(await floorSelect.getAttribute('data-floor-id'), floor1, '楼层下拉应显示当前楼层')
  const detail = page.getByTestId('proposal-space-detail')
  const detailPaneBox = await page.locator('.group-detail-pane').boundingBox()
  assert.ok(navBox && detailPaneBox && Math.abs(navBox.y + navBox.height - (detailPaneBox.y + detailPaneBox.height)) <= 1,
    `笔记本视口下左侧卡片应与右侧详情同高：nav=${JSON.stringify(navBox)}, detail=${JSON.stringify(detailPaneBox)}`)
  await detail.getByText('总经理办一', { exact: true }).first().waitFor()
  assert.equal(await page.getByText('FLOOR & SPACE GROUPS', { exact: true }).count(), 0, '空间分组英文标签应删除')
  assert.equal(await page.getByText('ACTIVE GROUP', { exact: true }).count(), 0, 'ACTIVE GROUP 标签应删除')
  assert.equal(await page.getByText('CURRENT SPACE', { exact: true }).count(), 0, 'CURRENT SPACE 标签应删除')
  assert.equal(await page.locator('.aside-note').count(), 0, '方案摘要底部说明应删除')
  assert.equal(await detail.locator('.layout-note-box').count(), 0, '排版下方备注信息卡应删除')
  assert.equal(await detail.locator('.requirement-panel .preset-panel-foot').count(), 0, '需求描述底部座位和查看入口应删除')
  assert.equal(await detail.locator('.products-panel').getByText('点击商品查看详情', { exact: true }).count(), 0, '商品清单底部详情提示应删除')
  assert.equal(await detail.locator('.comment-panel .preset-panel-foot').count(), 0, '客户批注底部说明和编辑提示应删除')
  if (process.env.PROPOSAL_PAGE_SCREENSHOT) {
    await page.screenshot({ path: process.env.PROPOSAL_PAGE_SCREENSHOT, fullPage: true })
  }
  const managerGroup = nav.getByTestId('proposal-group').filter({ hasText: '管理区' })
  const managerButton = managerGroup.getByTestId('proposal-group-item')
  assert.equal(await managerButton.getAttribute('aria-expanded'), 'true', '默认分组应展开')
  assert.equal(await managerGroup.getByTestId('proposal-group-spaces').count(), 1, '空间列表应位于所属分组内部')
  assert.equal(await managerGroup.getByTestId('proposal-space-item').count(), 1, '默认只展开当前分组的空间')
  const meetingGroup = nav.getByTestId('proposal-group').filter({ hasText: '会议区' })
  assert.equal(await meetingGroup.getByTestId('proposal-space-item').count(), 0, '其他分组不得在底部额外渲染空间')

  const officeGroup = nav.getByTestId('proposal-group').filter({ hasText: '办公区' })
  const officeButton = officeGroup.getByTestId('proposal-group-item')
  await officeButton.click()
  await officeGroup.getByTestId('proposal-group-spaces').waitFor()
  assert.equal(await officeButton.getAttribute('aria-expanded'), 'true')
  assert.equal(await managerButton.getAttribute('aria-expanded'), 'true', '展开第二个分组不得自动收起第一个')
  assert.equal(await officeGroup.getByTestId('proposal-space-item').count(), 12)
  assert.match(await officeGroup.getByTestId('proposal-space-item').first().innerText(), /开放办公区/,
    '组内已排版选品的空间应排在未完成空间之前')
  assert.equal(await managerGroup.getByTestId('proposal-space-item').count(), 1, '已展开分组必须保持展开')
  assert.equal(await groupList.evaluate(element => getComputedStyle(element).overflowY), 'auto', '分组列表应内部滚动')
  await page.setViewportSize({ width: 1600, height: 700 })
  await page.waitForFunction(() => {
    const list = document.querySelector('[data-testid="proposal-group-list"]')
    return list && list.scrollHeight > list.clientHeight
  }, undefined, { timeout: 2000 })
  const overflowState = await groupList.evaluate(element => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }))
  assert.equal(await groupList.evaluate(element => element.scrollHeight > element.clientHeight), true, `多个分组展开后内容应溢出：${JSON.stringify(overflowState)}`)
  assert.equal(await groupList.getByTestId('proposal-floor-select').count(), 0, '楼层下拉应固定在滚动区域外')
  await groupList.hover()
  await page.mouse.wheel(0, 600)
  await page.waitForFunction(() => document.querySelector('[data-testid="proposal-group-list"]').scrollTop > 0)
  const officeSpaceBox = await officeGroup.getByTestId('proposal-space-item').first().boundingBox()
  const officeGroupBox = await officeGroup.boundingBox()
  assert.ok(officeSpaceBox && officeGroupBox && Math.abs(officeSpaceBox.width - officeGroupBox.width) <= 1,
    '空间行应整宽铺满分组，不得留左侧空白')
  await officeButton.click()
  await officeGroup.getByTestId('proposal-group-spaces').waitFor({ state: 'detached' })
  assert.equal(await officeButton.getAttribute('aria-expanded'), 'false', '再次点击当前分组应收起')
  assert.equal(await officeGroup.getByTestId('proposal-space-item').count(), 0, '收起后不得保留空间行')
  assert.equal(await managerGroup.getByTestId('proposal-space-item').count(), 1, '收起当前分组不得影响其他已展开分组')
  await detail.getByText('开放办公区', { exact: true }).first().waitFor()
  await officeButton.click()
  await officeGroup.getByTestId('proposal-group-spaces').waitFor()
  assert.equal(await officeButton.getAttribute('aria-expanded'), 'true', '再次点击应收起后重新展开')
  assert.equal(await managerGroup.getByTestId('proposal-space-item').count(), 1)
  const openSpace = officeGroup.getByTestId('proposal-space-item').filter({ hasText: '开放办公区' })
  await openSpace.waitFor()
  await openSpace.click()
  await detail.getByText('开放办公区', { exact: true }).first().waitFor()

  const searchTrigger = nav.getByTestId('proposal-space-search-trigger')
  const titleBox = await nav.locator('.nav-head h2').boundingBox()
  const floorPickerBox = await nav.locator('.floor-picker').boundingBox()
  const floorLabelBox = await nav.locator('.floor-label').boundingBox()
  const collapsedFloorSelectBox = await nav.locator('.floor-current').boundingBox()
  const searchTriggerBox = await searchTrigger.boundingBox()
  assert.ok(titleBox && floorPickerBox && floorLabelBox && collapsedFloorSelectBox && searchTriggerBox)
  const titleControlCenters = [titleBox, floorPickerBox, searchTriggerBox].map(box => box.y + box.height / 2)
  assert.ok(titleControlCenters.every(center => Math.abs(center - titleControlCenters[0]) <= 1),
    `空间分组标题、楼层下拉和搜索按钮必须沿同一中心线：${JSON.stringify(titleControlCenters)}`)
  const controlCenters = [floorLabelBox, collapsedFloorSelectBox, searchTriggerBox].map(box => box.y + box.height / 2)
  assert.ok(controlCenters.every(center => Math.abs(center - controlCenters[0]) <= 1), '楼层文字、1F 和搜索按钮必须垂直居中')
  assert.ok(floorLabelBox.x >= floorPickerBox.x && floorLabelBox.x + floorLabelBox.width <= floorPickerBox.x + floorPickerBox.width,
    '“楼层”必须位于下拉框内部')
  assert.ok(collapsedFloorSelectBox.x >= floorPickerBox.x && collapsedFloorSelectBox.x + collapsedFloorSelectBox.width <= floorPickerBox.x + floorPickerBox.width,
    '1F 下拉区域必须位于楼层控件内部')
  assert.equal(Math.round(floorPickerBox.height), 36, '楼层下拉框高度应为 36px')
  assert.equal(Math.round(searchTriggerBox.width), 36, '搜索按钮应为小方形')
  assert.equal(Math.round(searchTriggerBox.height), 36, '搜索按钮应与楼层下拉框同高')
  assert.ok(navBox && navBox.width >= 290 && navBox.width <= 320, `卡片只能小幅加宽：${navBox?.width}`)
  assert.equal(await nav.locator('.nav-head .section-kicker').count(), 0, '空间分组上方英文标签应删除')
  const headerVisualStyles = await nav.evaluate(element => {
    const floorLabel = getComputedStyle(element.querySelector('.floor-label'))
    const floorPicker = getComputedStyle(element.querySelector('.floor-picker'))
    const floorSelect = getComputedStyle(element.querySelector('.floor-current'))
    const search = getComputedStyle(element.querySelector('.space-search-trigger'))
    return {
      floorLabelFontSize: floorLabel.fontSize,
      floorSelectFontSize: floorSelect.fontSize,
      floorSelectFontWeight: floorSelect.fontWeight,
      floorSelectColor: floorSelect.color,
      floorPickerBorderColor: floorPicker.borderTopColor,
      floorPickerRadius: floorPicker.borderTopLeftRadius,
      searchBorderColor: search.borderTopColor,
      searchBackground: search.backgroundColor,
      searchRadius: search.borderTopLeftRadius,
      searchColor: search.color,
    }
  })
  assert.deepEqual(headerVisualStyles, {
    floorLabelFontSize: '11px',
    floorSelectFontSize: '14px',
    floorSelectFontWeight: '600',
    floorSelectColor: 'rgb(41, 37, 45)',
    floorPickerBorderColor: 'rgb(203, 180, 223)',
    floorPickerRadius: '8px',
    searchBorderColor: 'rgb(203, 180, 223)',
    searchBackground: 'rgb(246, 240, 252)',
    searchRadius: '8px',
    searchColor: 'rgb(124, 58, 237)',
  }, '标题栏字体与控件样式应还原紧凑原型')
  const navHeadBox = await nav.locator('.nav-head').boundingBox()
  assert.ok(navHeadBox && navHeadBox.height <= 62, '删除英文标签后空间分组标题栏应收紧高度')
  assert.ok(searchTriggerBox.x + searchTriggerBox.width <= navHeadBox.x + navHeadBox.width + 1,
    '搜索按钮必须完整显示在标题栏右边界内')
  await floorSelect.click()
  const floorMenu = nav.getByTestId('proposal-floor-menu')
  await floorMenu.waitFor()
  assert.equal(await floorSelect.getAttribute('aria-expanded'), 'true')
  const floorOptions = floorMenu.getByTestId('proposal-floor-option')
  assert.equal(await floorOptions.count(), 4, '自定义浮层应展示全部楼层')
  assert.deepEqual(await floorOptions.allInnerTexts(), ['1F', '2F', '3F', '4F'], '楼层选项应保持升序')
  assert.equal(await floorOptions.nth(0).getAttribute('aria-selected'), 'true', '当前楼层应标记为选中')
  assert.equal(await floorOptions.nth(0).getByTestId('proposal-floor-current-check').count(), 1, '当前楼层应显示勾选标记')
  const floorMenuBox = await floorMenu.boundingBox()
  assert.ok(floorMenuBox && Math.abs(floorMenuBox.width - floorPickerBox.width) <= 1, '浮层应与楼层框同宽')
  assert.ok(floorMenuBox && floorMenuBox.y >= floorPickerBox.y + floorPickerBox.height + 4, '浮层应位于楼层框下方并保留间距')
  const menuBackground = await floorMenu.evaluate(element => getComputedStyle(element).backgroundColor)
  assert.equal(menuBackground, 'rgb(255, 255, 255)', '楼层浮层应使用白底')
  const secondFloorOption = floorOptions.nth(1)
  await secondFloorOption.hover()
  assert.equal(await secondFloorOption.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(243, 237, 248)',
    '悬停楼层应显示浅紫背景')
  if (process.env.PROPOSAL_FLOOR_MENU_SCREENSHOT) {
    await nav.screenshot({ path: process.env.PROPOSAL_FLOOR_MENU_SCREENSHOT })
  }
  await page.keyboard.press('Escape')
  await floorMenu.waitFor({ state: 'detached' })
  assert.equal(await floorSelect.getAttribute('aria-expanded'), 'false')
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'proposal-floor-select', 'Esc 关闭后焦点应返回楼层按钮')
  await floorSelect.click()
  await floorMenu.waitFor()
  await nav.locator('.nav-head h2').click()
  await floorMenu.waitFor({ state: 'detached' })
  if (process.env.PROPOSAL_NAV_HEADER_SCREENSHOT) {
    await nav.locator('.nav-head').screenshot({ path: process.env.PROPOSAL_NAV_HEADER_SCREENSHOT })
  }
  await searchTrigger.click()
  const searchInput = nav.getByTestId('proposal-space-search-input')
  const defaultSearchGroups = nav.getByTestId('proposal-space-search-group')
  await defaultSearchGroups.nth(15).waitFor()
  assert.equal(await defaultSearchGroups.count(), 16, '搜索默认应展示四楼层各自的全部空间分组')
  assert.equal(await nav.getByTestId('proposal-space-search-entry').count(), 0, '搜索默认应让所有空间组收起')
  const defaultSearchToggles = nav.getByTestId('proposal-space-search-group-toggle')
  assert.equal(await defaultSearchToggles.count(), 16, '每个空间分组都应提供展开按钮')
  assert.equal(await defaultSearchToggles.first().getAttribute('aria-expanded'), 'false', '默认展开按钮应为收起状态')
  await defaultSearchToggles.first().click()
  assert.equal(await defaultSearchToggles.first().getAttribute('aria-expanded'), 'true')
  assert.equal(await defaultSearchGroups.first().getByTestId('proposal-space-search-entry').count(), 3,
    '点击分组按钮应只展开该分组下的空间')
  await defaultSearchToggles.first().click()
  assert.equal(await defaultSearchGroups.first().getByTestId('proposal-space-search-entry').count(), 0,
    '再次点击分组按钮应只收起该分组下的空间')
  if (process.env.PROPOSAL_SEARCH_DEFAULT_SCREENSHOT) {
    await nav.screenshot({ path: process.env.PROPOSAL_SEARCH_DEFAULT_SCREENSHOT })
  }
  await searchInput.fill('洗')
  const searchResults = nav.getByTestId('proposal-space-search-result')
  await searchResults.nth(3).waitFor()
  assert.deepEqual(await searchResults.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floor-name'))),
    ['1F', '2F', '3F', '4F'], '搜索“洗”应返回全部楼层并按楼层升序')
  const indexedReadCount = [...canvasReads.values()].reduce((sum, count) => sum + count, 0)
  await searchInput.fill('茶')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="proposal-space-search-result"]').length === 4)
  assert.deepEqual(await searchResults.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floor-name'))), ['1F', '2F', '3F', '4F'])
  await searchInput.fill('茶水')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="proposal-space-search-result"]').length === 4)
  assert.equal([...canvasReads.values()].reduce((sum, count) => sum + count, 0), indexedReadCount,
    '输入过程应复用空间索引，不得重复读取各楼层画布')
  await searchInput.fill('不存在的空间')
  await nav.getByTestId('proposal-space-search-empty').waitFor()
  await nav.getByTestId('proposal-space-search-close').click()
  await searchInput.waitFor({ state: 'detached' })
  await groupList.waitFor()
  await searchTrigger.click()
  await defaultSearchGroups.nth(15).waitFor()
  assert.equal(await nav.getByTestId('proposal-space-search-entry').count(), 0, '重新打开搜索时所有空间组应再次默认收起')
  assert.equal(await nav.getByTestId('proposal-space-search-group-toggle').first().getAttribute('aria-expanded'), 'false')
  await searchInput.fill('洗')
  await searchResults.nth(3).waitFor()
  assert.equal([...canvasReads.values()].reduce((sum, count) => sum + count, 0), indexedReadCount,
    '重新打开搜索应继续使用已缓存索引')
  const activeFloorBeforeLeave = await page.evaluate(() =>
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentFloorId)
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({
    path: '/canvas', query: { floorId },
  }), activeFloorBeforeLeave)
  await page.waitForFunction(() => new URL(location.href).pathname === '/canvas')
  await page.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({
    path: '/proposal', query: { floorId },
  }), activeFloorBeforeLeave)
  await page.waitForFunction(() => new URL(location.href).pathname === '/proposal')
  await searchInput.waitFor()
  assert.equal(await searchInput.inputValue(), '洗', '返回全案清单后关键词应保留')
  await page.waitForTimeout(300)
  assert.equal(await searchResults.count(), 4, '返回全案清单后已打开搜索必须恢复空间索引和结果')
  await nav.getByTestId('proposal-space-search-close').click()
  canvases.set('FLOOR-NAV-5', { projectId: 'FLOOR-NAV-5', revision: 1, mode: 'design', designZoneId: null,
    objects: [{ id: 'NEW-FIVE', kind: 'zone', x: 0, y: 0, w: 3000, h: 3000, name: '五楼新空间', zoneType: 'OPEN_OFFICE', reviewUnit: 'mm', polygon: [[0,0],[3000,0],[3000,3000],[0,3000]] }], files: [], blank: false, schemeToken: 'TOKEN-5' })
  await page.evaluate(() => {
    const workspace = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace')
    workspace.currentProject.floors.push({ projectId: 'PROJECT-NAV', floorId: 'FLOOR-NAV-5', floorName: '5F', sortOrder: 5 })
  })
  await searchTrigger.click()
  await searchInput.fill('五楼新空间')
  await page.waitForTimeout(300)
  assert.equal(await searchResults.count(), 1, '项目内新增楼层后必须刷新空间搜索索引')
  assert.equal(await searchResults.first().getAttribute('data-floor-id'), 'FLOOR-NAV-5')
  await searchInput.fill('洗')
  await searchResults.nth(3).waitFor()
  const proposalPageNode = await page.evaluateHandle(() => document.querySelector('.proposal-page'))
  await searchResults.filter({ hasText: '3F' }).click()
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor3)
  await detail.getByText('3F洗手间需求', { exact: true }).first().waitFor()
  assert.equal(await page.evaluate(element => element === document.querySelector('.proposal-page'), proposalPageNode), true,
    '切换楼层不得重挂载整个全案清单页面')
  await searchInput.waitFor()
  assert.equal(await searchInput.inputValue(), '洗', '进入空间后必须保留关键词')
  assert.equal(await searchResults.count(), 4, '进入空间后必须保留筛选结果')
  assert.equal(await searchResults.filter({ hasText: '3F' }).getAttribute('aria-current'), 'true', '当前搜索结果应高亮')
  assert.equal(await groupList.count(), 0, '进入空间后不得自动关闭搜索恢复普通分组')
  if (process.env.PROPOSAL_SEARCH_SELECTED_SCREENSHOT) {
    await page.screenshot({ path: process.env.PROPOSAL_SEARCH_SELECTED_SCREENSHOT, fullPage: true })
  }
  const horizontalPanels = await detail.locator('.preset-space-board > .preset-panel').evaluateAll(nodes => nodes
    .map(node => ({
      name: ['requirement-panel', 'layout-panel', 'products-panel', 'comment-panel'].find(name => node.classList.contains(name)),
      x: node.getBoundingClientRect().x,
      y: node.getBoundingClientRect().y,
    }))
    .filter(panel => panel.name))
  assert.deepEqual(horizontalPanels.map(panel => panel.name),
    ['requirement-panel', 'layout-panel', 'products-panel', 'comment-panel'], '右侧应展示需求、排版、商品和批注')
  assert.ok(horizontalPanels.every(panel => Math.abs(panel.y - horizontalPanels[0].y) <= 1), '右侧四块详情必须保持横向排列')
  assert.ok(horizontalPanels.every((panel, index) => index === 0 || panel.x > horizontalPanels[index - 1].x), '详情列应从左到右排列')
  const detailBoardBox = await detail.locator('.preset-space-board').boundingBox()
  const commentPanelBox = await detail.locator('.comment-panel').boundingBox()
  assert.ok(detailBoardBox && commentPanelBox && Math.abs(commentPanelBox.x + commentPanelBox.width - (detailBoardBox.x + detailBoardBox.width)) <= 1,
    '没有效果图时，客户批注应延伸到详情区域最右侧，不得保留空列')
  await searchResults.filter({ hasText: '2F' }).click()
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor2)
  await detail.getByText('2F洗手间需求', { exact: true }).first().waitFor()
  assert.equal(await page.evaluate(element => element === document.querySelector('.proposal-page'), proposalPageNode), true,
    '连续跨楼层切换仍不得重挂载页面')
  assert.equal(await searchInput.inputValue(), '洗', '连续切换后搜索关键词仍保留')
  assert.equal(await searchResults.count(), 4, '连续切换后筛选结果仍保留')
  await nav.getByTestId('proposal-space-search-close').click()
  await groupList.waitFor()
  assert.equal(await floorSelect.getAttribute('data-floor-id'), floor2, '关闭搜索后楼层下拉应保留目标楼层')

  await chooseFloor(floor2)
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor2)
  await page.getByTestId('proposal-floor-select').waitFor()
  assert.equal(await page.getByTestId('proposal-floor-select').getAttribute('data-floor-id'), floor2)
  await page.getByTestId('proposal-space-detail').getByText('2F洗手间需求', { exact: true }).first().waitFor()

  await chooseFloor(floor1)
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor1)
  await page.getByTestId('proposal-space-detail').getByText('开放办公区', { exact: true }).first().waitFor()

  await groupList.evaluate(element => { element.scrollTop = 0 })
  await meetingGroup.getByTestId('proposal-group-item').evaluate(element => element.click())
  await meetingGroup.getByTestId('proposal-group-spaces').waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="proposal-group-list"]').scrollTop > 0)
  const listBox = await groupList.boundingBox()
  const meetingBox = await meetingGroup.boundingBox()
  assert.ok(listBox && meetingBox && meetingBox.y >= listBox.y - 1 && meetingBox.y < listBox.y + listBox.height,
    '展开底部组时应自动滚入视野')
  assert.equal(await groupList.evaluate(element => element.scrollTop > 0), true)

  await page.waitForTimeout(250)
  await groupList.evaluate(element => { element.scrollTop = element.scrollHeight })
  const finalGroupListBox = await groupList.boundingBox()
  const finalLastGroupBox = await nav.getByTestId('proposal-group').last().boundingBox()
  assert.ok(finalGroupListBox && finalLastGroupBox && Math.abs(finalLastGroupBox.y + finalLastGroupBox.height - (finalGroupListBox.y + finalGroupListBox.height)) <= 1,
    '长列表滚动到底部后，最后分组不得再留下尾部空白')

  await chooseFloor(floor2)
  await page.getByTestId('proposal-space-detail').getByText('2F洗手间需求', { exact: true }).first().waitFor()
  failSchemeRequests = true
  failRenderRequests = true
  failSlotRequests = true
  await chooseFloor(floor1)
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor1)
  if (await managerGroup.getByTestId('proposal-space-item').count() === 0) await managerButton.click()
  await managerGroup.getByTestId('proposal-space-item').filter({ hasText: '总经理办一' }).click()
  const schemeStateError = page.getByTestId('proposal-scheme-state-error')
  const renderStateError = page.getByTestId('proposal-render-state-error')
  await schemeStateError.waitFor()
  await renderStateError.waitFor()
  assert.match(await schemeStateError.innerText(), /方案状态读取失败/)
  assert.match(await renderStateError.innerText(), /效果图记录读取失败/)
  await page.getByRole('button', { name: '确认方案', exact: true }).click()
  await page.getByTestId('proposal-precheck-modal').waitFor()
  assert.match(await page.getByTestId('proposal-precheck-modal').innerText(), /方案状态读取失败/)
  await page.getByTestId('proposal-precheck-modal').getByRole('button', { name: '关闭' }).click()
  failSchemeRequests = false
  failRenderRequests = false
  const schemeRetried = page.waitForResponse(response => response.url().includes('/room-scheme?zoneId=BOSS'))
  await page.getByTestId('proposal-scheme-retry').click()
  assert.equal((await schemeRetried).status(), 200)
  await page.getByTestId('scheme-choice-confirm').waitFor()
  await schemeStateError.waitFor({ state: 'detached' })
  const slotStateError = page.getByTestId('proposal-scheme-slots-state-error')
  await slotStateError.waitFor()
  assert.match(await slotStateError.innerText(), /方案家具摘要读取失败/)
  failSlotRequests = false
  const slotsRetried = page.waitForResponse(response => response.url().includes('/room-scheme/slots?zoneId=BOSS'))
  await page.getByTestId('proposal-scheme-slots-retry').click()
  assert.equal((await slotsRetried).status(), 200)
  await page.getByTestId('proposal-scheme-slots-retry').waitFor({ state: 'detached' })
  const renderRetried = page.waitForResponse(response => response.url().includes('/render-previews?zoneId=BOSS'))
  await page.getByTestId('proposal-render-retry').click()
  assert.equal((await renderRetried).status(), 200)
  await renderStateError.waitFor({ state: 'detached' })
  assert.ok(schemeAttemptsAfterFailure >= 2, '方案状态失败期间应记录失败尝试')
  assert.ok(renderAttemptsAfterFailure >= 2, '效果图失败期间应记录失败尝试')
  assert.ok(slotAttemptsAfterFailure >= 1, '方案家具失败期间应记录失败尝试')

  let releaseOldScheme
  let notifyOldSchemeStarted
  const oldSchemeGate = new Promise(resolve => { releaseOldScheme = resolve })
  const oldSchemeStarted = new Promise(resolve => { notifyOldSchemeStarted = resolve })
  await context.route('**/room-scheme?zoneId=BOSS', async route => {
    notifyOldSchemeStarted()
    await oldSchemeGate
    return route.fulfill({ json: { code: 200, data: { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null } } })
  }, { times: 1 })
  await chooseFloor(floor2)
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor2)
  await chooseFloor(floor1)
  await oldSchemeStarted
  await chooseFloor(floor2)
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor2)
  await chooseFloor(floor1)
  await page.waitForFunction(id => new URL(location.href).searchParams.get('floorId') === id, floor1)
  if (await managerGroup.getByTestId('proposal-space-item').count() === 0) await managerButton.click()
  await managerGroup.getByTestId('proposal-space-item').filter({ hasText: '总经理办一' }).click()
  await page.getByTestId('scheme-choice-confirm').waitFor()
  releaseOldScheme()
  await page.waitForTimeout(200)
  assert.equal(await page.getByTestId('scheme-choice-confirm').isVisible(), true,
    'A→B→A 后迟到的旧楼层状态不得覆盖新的 Plan B')

  const schemeReadPath = `**/api/v1/office/floors/${floor1}/room-scheme?zoneId=`
  const slotReadPath = `**/api/v1/office/floors/${floor1}/room-scheme/slots?zoneId=`
  const renderReadPath = `**/api/v1/office/projects/${floor1}/render-previews?zoneId=`
  await chooseFloor(floor2)
  await page.waitForURL(url => url.searchParams.get('floorId') === floor2)
  for (const path of [schemeReadPath, slotReadPath, renderReadPath]) {
    for (const zoneId of ['BOSS', 'OPEN']) {
      await context.route(path + zoneId, route =>
        route.fulfill({ json: { code: 503, message: '房间读取暂不可用' } }), { times: 1 })
    }
  }
  await chooseFloor(floor1)
  await page.waitForURL(url => url.searchParams.get('floorId') === floor1)

  async function selectRoom(group, name) {
    const rooms = group.getByTestId('proposal-space-item')
    if (!await rooms.count()) await group.getByTestId('proposal-group-item').click()
    await rooms.filter({ hasText: name }).click()
  }

  async function retryBothRooms(path, retryId, resultFor, checkOpen, checkBoss) {
    let releaseBoss
    const bossGate = new Promise(resolve => { releaseBoss = resolve })
    await selectRoom(managerGroup, '总经理办一')
    const retry = detail.getByTestId(retryId)
    await retry.waitFor()
    await context.route(path + 'BOSS', async (route) => {
      await bossGate
      return route.fulfill({ json: { code: 200, data: resultFor('BOSS') } })
    }, { times: 1 })
    try {
      const bossStarted = page.waitForRequest(path + 'BOSS')
      await retry.click()
      await bossStarted
      await selectRoom(officeGroup, '开放办公区')
      await retry.waitFor()
      await context.route(path + 'OPEN', route => route.fulfill({
        json: { code: 200, data: resultFor('OPEN') },
      }), { times: 1 })
      const openFinished = page.waitForResponse(path + 'OPEN')
      await retry.click()
      assert.equal((await openFinished).status(), 200)
      await retry.waitFor({ state: 'detached' })
      await checkOpen()
      releaseBoss()
      await selectRoom(managerGroup, '总经理办一')
      await checkBoss()
    } finally {
      releaseBoss()
    }
  }

  await retryBothRooms(schemeReadPath, 'proposal-scheme-retry',
    zoneId => ({ activeSlot: zoneId === 'OPEN' ? 'B' : 'A', alternativeSaved: true, confirmedSlot: zoneId === 'OPEN' ? 'B' : null }),
    async () => {
      await detail.getByTestId('scheme-choice-cancel').waitFor()
      await page.getByText('正在读取方案状态…', { exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: '确认方案', exact: true }).isDisabled(), true,
        '其他空间状态已读取时，仍应等待读取中的空间才能确认楼层方案')
    },
    () => detail.getByTestId('scheme-choice-confirm').waitFor())

  const schemeIssues = page.getByTestId('proposal-scheme-choice-issues')
  await schemeIssues.locator('summary').click()
  await retryBothRooms(slotReadPath, 'proposal-scheme-slots-retry',
    zoneId => ({
      activeSlot: zoneId === 'OPEN' ? 'B' : 'A',
      active: [{ id: zoneId, label: '用于重试的家具', productName: null, w: 1800, h: 800 }],
      inactive: [],
    }),
    async () => {
      await schemeIssues.getByText('方案家具加载中…', { exact: true }).first().waitFor()
    },
    () => schemeIssues.getByText('用于重试的家具 × 1', { exact: true }).waitFor())
  await schemeIssues.locator('summary').click()

  await retryBothRooms(renderReadPath, 'proposal-render-retry',
    zoneId => [{ previewId: zoneId, status: 'FAILED' }],
    () => detail.getByText('1 条效果图记录', { exact: true }).waitFor(),
    () => detail.getByText('1 条效果图记录', { exact: true }).waitFor())

  assert.deepEqual(errors, [])
  console.log('Proposal A3 navigation passed: floor dropdown, group expansion, space detail and per-floor memory')
} finally {
  await browser?.close()
  app?.kill('SIGTERM')
}
