import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const projectId = 'OPRJ-ZONEGROUPS'
const floorId = 'OFLR-ZONEGROUPS'
const project = {
  projectId,
  name: '功能分区项目',
  customerRequirements: '',
  requirementsRevision: 1,
  status: 'DESIGNING',
  canManageStatus: true,
  leader: { userId: 'DEALER-1', username: 'dealer', displayName: '主号', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] },
  collaborators: [],
  floors: [{ projectId, floorId, name: '1F', sortOrder: 0, referenceImages: [] }],
}
const structure = {
  projectId,
  revision: 1,
  floors: [{
    floorId,
    floorName: '1F',
    sortOrder: 0,
    zones: [
      {
        zoneId: 'Z-OFFICE', name: '办公区', color: '#FACC15', sortOrder: 0,
        spaces: [
          { spaceId: 'S1', name: '总经一办', sortOrder: 0, canvasZoneId: 'CZ-ZJYB' },
          { spaceId: 'S2', name: '总经二办', sortOrder: 1, canvasZoneId: 'CZ-ZJEB' },
        ],
      },
      {
        zoneId: 'Z-LEISURE', name: '休闲区', color: '#22C55E', sortOrder: 1,
        spaces: [
          { spaceId: 'S3', name: '茶馆', sortOrder: 2, canvasZoneId: 'CZ-CG' },
          { spaceId: 'S4', name: '洽谈室', sortOrder: 3, canvasZoneId: null },
          { spaceId: 'S5', name: '沙发座谈', sortOrder: 4, canvasZoneId: 'CZ-SFZT' },
        ],
      },
      {
        zoneId: 'Z-PUBLIC', name: '公共区', color: '#3B82F6', sortOrder: 2,
        spaces: [
          { spaceId: 'S6', name: '男卫', sortOrder: 5, canvasZoneId: 'CZ-NW' },
          { spaceId: 'S7', name: '女卫', sortOrder: 6, canvasZoneId: 'CZ-NV' },
          { spaceId: 'S8', name: '过道', sortOrder: 7, canvasZoneId: 'CZ-GD' },
          { spaceId: 'S9', name: '厨房', sortOrder: 8, canvasZoneId: 'CZ-CF' },
        ],
      },
      {
        zoneId: 'Z-EMPTY', name: '杂物间', color: '#F97316', sortOrder: 3,
        spaces: [{ spaceId: 'S10', name: '储物间', sortOrder: 9, canvasZoneId: null }],
      },
    ],
    ungroupedSpaces: [{ spaceId: 'S-U', name: '储物角', sortOrder: 10, canvasZoneId: 'CZ-U' }],
  }],
}
const zone = (id, name, zoneType, confirmed, extra = {}) => ({
  id, kind: 'zone', x: 0, y: 0, w: 4000, h: 3000, name, zoneType, reviewUnit: 'mm', confirmed,
  polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], seats: 0, note: '', tone: 'neutral', ...extra,
})
const canvas = {
  projectId: floorId,
  revision: 1,
  mode: 'design',
  designZoneId: null,
  schemeToken: 'TOKEN-ZONEGROUPS',
  blank: false,
  files: [],
  objects: [
    zone('CZ-ZJYB', '总经一办', 'EXECUTIVE_OFFICE', true, { displayCategory: 'FUNC:OFFICE' }),
    zone('CZ-ZJEB', '总经二办', 'EXECUTIVE_OFFICE', true, { displayCategory: 'FUNC:OFFICE' }),
    zone('CZ-CG', '茶馆', 'RECEPTION', true, { displayCategory: 'FUNC:RECEPTION' }),
    zone('CZ-QTS', '洽谈室', 'MEETING_ROOM', false, { structureSpaceId: 'S4', displayCategory: 'FUNC:RECEPTION' }),
    zone('CZ-SFZT', '沙发座谈', 'RECEPTION', false, { displayCategory: 'FUNC:RECEPTION' }),
    zone('CZ-NW', '男卫', 'RESTROOM', false, { displayCategory: 'FUNC:LOGISTICS' }),
    zone('CZ-NV', '女卫', 'RESTROOM', false, { displayCategory: 'FUNC:LOGISTICS' }),
    zone('CZ-GD', '过道', 'CIRCULATION', false, { displayCategory: 'FUNC:LOGISTICS' }),
    zone('CZ-CF', '厨房', 'PANTRY', false, { displayCategory: 'FUNC:LOGISTICS' }),
    zone('CZ-MANUAL', '手动空间 7', 'OPEN_OFFICE', false),
    zone('CZ-U', '储物角', 'OPEN_OFFICE', false, { structureSpaceId: 'S-U' }),
  ],
}

const firstStructureResponse = Promise.withResolvers()
let failStructure = true
const canvasWrites = []
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'DEALER-1', username: 'dealer', displayName: '主号', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === '/api/v1/office/projects/budgets') return respond({ [projectId]: { budgetTotal: 0, budgetStatus: 'PENDING_PRICING' } })
    if (path === '/api/v1/office/projects/activity' || path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (path === `/api/v1/office/projects/${projectId}/space-structure`) {
      if (!failStructure) return respond(structure)
      return firstStructureResponse.promise.then(() => route.fulfill({ status: 503, json: { code: 503, message: '空间结构暂不可用' } }))
    }
    if (path === `/api/v1/office/projects/${floorId}/canvas`) {
      if (request.method() !== 'PUT') return respond(canvas)
      const payload = request.postDataJSON()
      canvasWrites.push(payload)
      return respond({ ...canvas, ...payload })
    }
    if (path === `/api/v1/office/projects/${floorId}/cart`) return respond([])
    if (path === '/api/v1/office/products') return respond([])
    if (path.endsWith('/room-scheme/slots')) return respond({ activeSlot: 'A', active: [], inactive: [] })
    if (path.endsWith('/room-scheme')) return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/proposal-confirmation')) return respond(null)
    if (path.endsWith('/render-previews')) return respond([])
    if (path.includes('/quotation/latest')) return respond(null)
    return respond([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/proposal?floorId=' + floorId, { waitUntil: 'domcontentloaded' })
  const nav = page.getByTestId('proposal-group-nav')
  await nav.waitFor()
  const groupList = nav.getByTestId('proposal-group-list')
  await groupList.waitFor()
  const groupItems = nav.getByTestId('proposal-group')
  await groupItems.first().waitFor()

  await groupItems.nth(2).getByTestId('proposal-group-item').click()
  const groupSummary = page.getByTestId('proposal-active-group')
  const confirmArea = groupSummary.getByRole('button', { name: '确认区域', exact: true })
  assert.equal(await groupSummary.getByRole('heading').innerText(), '后勤区')
  assert.equal(await confirmArea.isDisabled(), true, '空间结构仍在读取时执行确认入口必须禁用')
  await confirmArea.dispatchEvent('click')
  assert.equal(await groupSummary.locator('.group-status').innerText(), '待确认', '事件入口也必须保护读取中的确认')
  firstStructureResponse.resolve()
  const retry = groupSummary.getByRole('button', { name: '重试加载空间结构', exact: true })
  await retry.waitFor()
  assert.equal(await confirmArea.isDisabled(), true, '读取失败时仍禁止确认区域')
  await confirmArea.dispatchEvent('click')
  assert.equal(await groupSummary.locator('.group-status').innerText(), '待确认', '失败状态不会修改空间')
  assert.equal(canvasWrites.length, 0, '加载与失败期间没有画布写请求')
  failStructure = false
  await retry.click()
  await groupItems.nth(3).waitFor()

  const groupNames = await groupItems.locator('.group-copy strong').allInnerTexts()
  assert.deepEqual(groupNames, ['办公区', '接待区', '后勤区', '其他区'],
    '左侧直接按各空间功能分区固定顺序分组；未设置默认其他区；空间仍按当前楼层展示')
  const firstGroupText = await groupItems.first().getByTestId('proposal-group-item').innerText()
  assert.match(firstGroupText, /1F/)
  assert.ok(!/1F办公区/.test(firstGroupText), '分组标题使用楼层小标 + 功能分区名称，不重复拼接楼层前缀')
  assert.equal(await nav.getByText('杂物间', { exact: true }).count(), 0, '画布没有空间的功能分区不显示')

  const groupState = (index) => groupItems.nth(index).locator('.group-state')
  const groupStateInfo = async (index) => ({
    className: await groupState(index).getAttribute('class'),
    text: (await groupState(index).innerText()).trim(),
    dot: await groupState(index).locator('i').evaluate(el => getComputedStyle(el).backgroundColor),
    color: await groupState(index).evaluate(el => getComputedStyle(el).color),
  })
  const expectedGreen = { dot: 'rgb(101, 179, 139)', color: 'rgb(67, 128, 100)' }
  const expectedOrange = { dot: 'rgb(221, 169, 74)', color: 'rgb(163, 120, 61)' }

  let officeState = await groupStateInfo(0)
  assert.match(officeState.className, /confirmed/)
  assert.equal(officeState.text, '已确认', '功能分区下所有空间都确认时显示已确认')
  assert.equal(officeState.dot, expectedGreen.dot, '已确认功能分区使用项目清单的绿色')
  assert.equal(officeState.color, expectedGreen.color)
  let leisureState = await groupStateInfo(1)
  assert.match(leisureState.className, /pending/)
  assert.equal(leisureState.text, '待确认', '功能分区内有未确认空间时保持待确认')
  assert.equal(leisureState.dot, expectedOrange.dot, '待确认功能分区使用项目清单的橙色')
  assert.equal(leisureState.color, expectedOrange.color)
  let publicState = await groupStateInfo(2)
  assert.match(publicState.className, /pending/)
  assert.equal(publicState.dot, expectedOrange.dot)
  let unzonedState = await groupStateInfo(3)
  assert.match(unzonedState.className, /pending/)
  assert.equal(unzonedState.text, '待确认')

  // 展开功能分区可看到对应空间，点击空间仍能进入右侧详情
  await groupItems.nth(0).getByTestId('proposal-group-item').click()
  await groupItems.nth(0).getByTestId('proposal-group-spaces').waitFor()
  assert.deepEqual(await groupItems.nth(0).getByTestId('proposal-space-item').locator('.space-copy strong').allInnerTexts(),
    ['总经一办', '总经二办'], '办公区只包含功能分区为办公区的空间')
  await groupItems.nth(1).getByTestId('proposal-group-item').click()
  await groupItems.nth(1).getByTestId('proposal-group-spaces').waitFor()
  assert.deepEqual(await groupItems.nth(1).getByTestId('proposal-space-item').locator('.space-copy strong').allInnerTexts(),
    ['茶馆', '洽谈室', '沙发座谈'], '接待区包含功能分区为接待区的空间')
  const leisureSpaces = groupItems.nth(1).getByTestId('proposal-space-item')
  assert.equal(await leisureSpaces.filter({ hasText: '茶馆' }).locator('.space-side i').evaluate(el => getComputedStyle(el).backgroundColor), expectedGreen.dot)
  assert.equal(await leisureSpaces.filter({ hasText: '洽谈室' }).locator('.space-side i').evaluate(el => getComputedStyle(el).backgroundColor), expectedOrange.dot,
    '空间状态点仍按单个空间确认状态显示橙色或绿色')
  await leisureSpaces.filter({ hasText: '茶馆' }).click()
  await page.getByTestId('proposal-space-detail').getByText('茶馆', { exact: true }).first().waitFor()

  await groupItems.nth(3).getByTestId('proposal-group-item').click()
  await groupItems.nth(3).getByTestId('proposal-group-spaces').waitFor()
  assert.deepEqual(await groupItems.nth(3).getByTestId('proposal-space-item').locator('.space-copy strong').allInnerTexts(),
    ['手动空间 7', '储物角'], '未设置功能分区的空间统一归入其他区')
  await mkdir('screenshots/proposal-zone-groups', { recursive: true })
  await nav.screenshot({ path: 'screenshots/proposal-zone-groups/nav.png' })

  // 接待区剩余空间全部确认后，该功能分区才变绿
  for (const object of canvas.objects) {
    if (object.name === '洽谈室' || object.name === '沙发座谈') object.confirmed = true
  }
  await page.reload({ waitUntil: 'networkidle' })
  await groupItems.first().waitFor()
  leisureState = await groupStateInfo(1)
  assert.match(leisureState.className, /confirmed/, '功能分区内所有空间确认后变为已确认方案')
  assert.equal(leisureState.text, '已确认')
  assert.equal(leisureState.dot, expectedGreen.dot)
  officeState = await groupStateInfo(0)
  publicState = await groupStateInfo(2)
  assert.match(officeState.className, /confirmed/)
  assert.match(publicState.className, /pending/, '其他未全部确认的功能分区保持待确认')

  // 搜索所有楼层时，分组名称也使用功能分区名称
  await nav.getByTestId('proposal-space-search-trigger').click()
  const searchGroups = nav.getByTestId('proposal-space-search-group')
  await searchGroups.first().waitFor()
  assert.equal(await searchGroups.count(), 4, '搜索默认分组为当前楼层的四类功能分区')
  const searchText = (await searchGroups.allInnerTexts()).join('|')
  for (const name of ['办公区', '接待区', '后勤区', '其他区']) assert.ok(searchText.includes(name), `搜索分组应使用功能分区名称：${name}`)
  for (const oldName of ['办公空间', '会议空间', '管理空间', '公共空间']) {
    assert.equal(searchText.includes(oldName), false, `搜索分组不再使用旧类别名称：${oldName}`)
  }
  await nav.getByTestId('proposal-space-search-input').fill('茶')
  await nav.getByTestId('proposal-space-search-result').filter({ hasText: '茶馆' }).waitFor()

  // 结构恢复后，其他区确认只修改其他区的空间。
  await page.keyboard.press('Escape')
  await groupItems.nth(3).getByTestId('proposal-group-item').click()
  const saved = page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname === `/api/v1/office/projects/${floorId}/canvas`)
  await confirmArea.click()
  await saved
  assert.equal(canvasWrites.length, 1)
  const confirmedIds = canvasWrites[0].objects.filter(item => item.kind === 'zone' && item.confirmed).map(item => item.id)
  assert.deepEqual(confirmedIds, ['CZ-ZJYB', 'CZ-ZJEB', 'CZ-CG', 'CZ-QTS', 'CZ-SFZT', 'CZ-MANUAL', 'CZ-U'])

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('全案清单功能分区分组通过：按各空间功能分区固定顺序分组、其他区兜底、空分区隐藏、橙/绿状态且全确认才绿、搜索分组同步、慢读与失败时禁止区域确认、重试后仅确认实际区域。API 全部模拟。')
} finally {
  firstStructureResponse.resolve()
  await browser.close()
}
