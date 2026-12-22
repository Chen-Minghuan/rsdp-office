import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const projectId = 'FZ-PROJECT'
const floorId = projectId
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'FZ-USER', username: 'fz', displayName: '功能分区测试用户', role: 'DEALER' } } }))

  const previewUrl = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 10000 10000"><rect width="10000" height="10000" fill="white"/></svg>').toString('base64')
  const plan = {
    analysisId: 'FZ-ANALYSIS', status: 'awaiting_confirm', inputMode: 'image', geometrySource: 'ai_vision', sourceName: '功能分区.png', imageSha256: 'same-floor-plan',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewBounds: { minX: 0, minY: 0, maxX: 10000, maxY: 10000 }, previewUrl,
    rooms: [
      { roomId: 'FZ-R1', label: '总经办', roomType: 'EXECUTIVE_OFFICE', functionalZone: 'FUNC:OFFICE', geometrySource: 'ai_vision', polygon: [[1000, 1000], [11000, 1000], [11000, 6000], [1000, 6000]] },
      { roomId: 'FZ-R2', label: '未分类空间', roomType: 'OTHER', geometrySource: 'ai_vision', polygon: [[12000, 1000], [17000, 1000], [17000, 6000], [12000, 6000]] },
      { roomId: 'FZ-R3', label: '茶水间', roomType: 'PANTRY', functionalZone: 'FUNC:RECEPTION', geometrySource: 'ai_vision', polygon: [[1000, 7000], [6000, 7000], [6000, 11000], [1000, 11000]] },
    ],
  }
  const project = {
    projectId, name: '功能分区项目',
    leader: { userId: 'FZ-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    floors: [{ projectId, floorId, name: '1F' }],
  }
  let structure = {
    projectId, revision: 1,
    floors: [{
      floorId, floorName: '1F', sortOrder: 0,
      zones: [{ zoneId: 'OLD-ZONE', name: '旧分区', color: '#FACC15', sortOrder: 0, spaces: [] }],
      ungroupedSpaces: [
        { spaceId: 'S1', name: '总经办', sortOrder: 0, canvasZoneId: 'FZ-R1', functionalZone: 'FUNC:OFFICE' },
        { spaceId: 'S2', name: '临时空间', sortOrder: 1, canvasZoneId: null, functionalZone: 'CUSTOM:展陈区' },
      ],
    }],
  }
  const rules = new Map([['展陈区', { name: '展陈区', available: true, generation: null, color: '#3D6E86' }]])
  let generation = 0
  const categoryPosts = []
  let structurePut = null
  let savedCanvas = null

  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([project])
    if (path === '/api/v1/floor-plan/FZ-ANALYSIS') return ok(plan)
    if (path === `/api/v1/office/projects/${projectId}/space-categories` && method === 'GET') return ok([...rules.values()])
    if (path === `/api/v1/office/projects/${projectId}/space-categories/rename`) {
      const body = request.postDataJSON()
      categoryPosts.push({ path, body })
      if (['办公区', '会议区', '接待区', '后勤区', '其他区'].includes(body.newName)) {
        return route.fulfill({ json: { code: 400, message: '功能分区名称「' + body.newName + '」与内置分类重名，请换个名字' } })
      }
      if (body.newName !== body.name && rules.has(body.newName)) {
        return route.fulfill({ json: { code: 400, message: '功能分区名称「' + body.newName + '」已存在，请换个名字' } })
      }
      const old = rules.get(body.name)
      const rule = { name: body.newName, available: old?.available ?? true, generation: old?.generation ?? null, color: old?.color || '#3D6E86' }
      rules.set(body.name, { ...old, available: false, generation: 'gen-' + ++generation })
      rules.set(body.newName, rule)
      let changed = false
      for (const floor of structure.floors) {
        for (const space of [...floor.ungroupedSpaces, ...floor.zones.flatMap(zone => zone.spaces)]) {
          if (space.functionalZone !== 'CUSTOM:' + body.name) continue
          space.functionalZone = 'CUSTOM:' + body.newName
          changed = true
        }
      }
      if (changed) structure.revision++
      return ok(rule)
    }
    if (path === `/api/v1/office/projects/${projectId}/space-categories` || path === `/api/v1/office/projects/${projectId}/space-categories/remove`) {
      const body = request.postDataJSON()
      categoryPosts.push({ path, body })
      if (['办公区', '会议区', '接待区', '后勤区', '其他区'].includes(body.name)) {
        return route.fulfill({ json: { code: 400, message: '功能分区名称「' + body.name + '」与内置分类重名，请换个名字' } })
      }
      const available = !path.endsWith('/remove')
      const g = available ? rules.get(body.name)?.generation ?? null : 'gen-' + ++generation
      const rule = { name: body.name, available, generation: g, color: rules.get(body.name)?.color || '#3D6E86' }
      rules.set(body.name, rule)
      return ok(rule)
    }
    if (path === `/api/v1/office/projects/${projectId}/space-structure`) {
      if (method === 'GET') return ok(structure)
      const body = request.postDataJSON()
      structurePut = body
      const previousById = new Map(structure.floors.flatMap(floor =>
        [...floor.ungroupedSpaces, ...floor.zones.flatMap(zone => zone.spaces)].map(space => [space.spaceId, space])))
      const saved = {
        projectId, revision: (structure.revision ?? 0) + 1,
        floors: body.floors.map(floor => ({
          ...floor,
          ungroupedSpaces: floor.ungroupedSpaces.map((space, index) => ({
            ...previousById.get(space.spaceId),
            ...space,
            spaceId: space.spaceId || `S-NEW-${index}`,
          })),
        })),
      }
      structure = saved
      return ok(saved)
    }
    if (path === `/api/v1/office/projects/${projectId}/canvas`) {
      if (method === 'PUT') {
        const body = request.postDataJSON()
        savedCanvas = { ...body, projectId, schemeToken: 'FZ-TOKEN' }
        return ok(savedCanvas)
      }
      return ok(savedCanvas)
    }
    if (request.method() === 'GET') return ok([])
    return ok({})
  })

  const page = await context.newPage()
  if (process.env.FZ_SHOT_DIR) await mkdir(process.env.FZ_SHOT_DIR, { recursive: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/canvas?analysisId=FZ-ANALYSIS', { waitUntil: 'networkidle' })
  const rooms = page.locator('.review-rooms')
  await rooms.getByRole('button', { name: '选择空间 总经办', exact: true }).waitFor()

  // 图一/图二：识别结果里的功能分区直接展示；未设置默认其他区；顶部叫功能分区且无沿用原分类
  const storedZone = id => page.evaluate(id => JSON.parse(localStorage.getItem('rsdp-office-v01:FZ-USER:FZ-PROJECT')).objects.find(object => object.id === id), id)
  assert.equal((await storedZone('FZ-R1')).displayCategory, 'FUNC:OFFICE', '识别返回的功能分区写入空间')
  assert.equal((await storedZone('FZ-R2')).displayCategory, 'FUNC:OTHER', '没识别出功能分区默认其他区')
  const r1Row = rooms.locator('.review-room-item').filter({ hasText: '总经办' })
  const r2Row = rooms.locator('.review-room-item').filter({ hasText: '未分类空间' })
  const r3Row = rooms.locator('.review-room-item').filter({ hasText: '茶水间' })
  assert.match(await r1Row.locator('.review-room-use').innerText(), /办公区/)
  assert.match(await r2Row.locator('.review-room-use').innerText(), /其他区/)
  assert.match(await r3Row.locator('.review-room-use').innerText(), /接待区/)

  await rooms.getByRole('button', { name: '选择空间 总经办', exact: true }).click()
  assert.equal(await page.getByTestId('canvas-space-props').count(), 0, '空间编辑画布已移除左上角空间属性与功能分区块')
  assert.equal(await page.getByRole('button', { name: '管理分类', exact: true }).count(), 0, '空间编辑已移除管理分类入口')
  const labelForm = page.getByTestId('label-inline')
  const openPanel = async name => {
    await rooms.getByRole('button', { name: '选择空间 ' + name, exact: true }).click()
    if (await page.getByTestId('edit-bar').count() === 0) await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
    await page.locator('.space-label-editable').click()
    await labelForm.waitFor()
  }
  const saveLabelForm = async () => {
    await labelForm.getByRole('button', { name: '保存', exact: true }).click()
    await labelForm.waitFor({ state: 'detached' })
  }
  await openPanel('总经办')
  await labelForm.getByTestId('label-category-trigger').click()
  assert.equal(await labelForm.getByTestId('label-category-option-FUNC:OFFICE').count(), 1, '房间设置保留内置五类功能分区')
  assert.equal(await labelForm.getByTestId('label-category-delete-FUNC:OFFICE').count(), 0, '内置办公区没有删除按钮')
  await labelForm.getByTestId('label-category-option-FUNC:MEETING').click()
  await saveLabelForm()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('rsdp-office-v01:FZ-USER:FZ-PROJECT')).objects.find(o => o.id === 'FZ-R1').displayCategory === 'FUNC:MEETING')
  const manual = await storedZone('FZ-R1')
  assert.equal(manual.zoneType, 'EXECUTIVE_OFFICE', '功能分区不改变标准用途')
  assert.equal(manual.displayCategoryManual, true)

  // 后续自动识别同房名的新结果不能覆盖用户手动功能分区
  await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.importFloorPlanToZones({
      ...office.floorPlan,
      analysisId: 'FZ-ANALYSIS-2',
      rooms: office.floorPlan.rooms.map(room => ({ ...room, functionalZone: room.roomId === 'FZ-R1' ? 'FUNC:OTHER' : room.functionalZone })),
    })
  })
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('rsdp-office-v01:FZ-USER:FZ-PROJECT')).objects.find(o => o.name === '总经办')?.displayCategory === 'FUNC:MEETING')
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:FZ-USER:FZ-PROJECT')).objects.find(o => o.name === '总经办'))).displayCategory, 'FUNC:MEETING', '自动结果不覆盖手动功能分区')

  // 房间设置新增自定义功能分区，重名提示且不新建
  await openPanel('总经办')
  await labelForm.getByTestId('label-category-trigger').click()
  await labelForm.getByTestId('label-custom-category-add').click()
  await labelForm.getByTestId('label-custom-category-input').fill('办公区')
  await labelForm.getByTestId('label-custom-category-confirm').click()
  await page.getByText(/重名.*换个名字/).waitFor()
  await labelForm.getByTestId('label-custom-category-input').fill('运营区')
  await labelForm.getByTestId('label-custom-category-confirm').click()
  await saveLabelForm()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('rsdp-office-v01:FZ-USER:FZ-PROJECT')).objects.find(o => o.id === 'FZ-R1').displayCategory === 'CUSTOM:运营区')
  assert.equal((await storedZone('FZ-R1')).zoneType, 'EXECUTIVE_OFFICE', '新增自定义功能分区不改变标准用途')

  // 重名已有自定义功能分区提示并不新建
  await openPanel('总经办')
  await labelForm.getByTestId('label-category-trigger').click()
  await labelForm.getByTestId('label-custom-category-add').click()
  await labelForm.getByTestId('label-custom-category-input').fill('运营区')
  await labelForm.getByTestId('label-custom-category-confirm').click()
  await page.getByText(/已存在.*换个名字/).waitFor()
  await labelForm.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  await labelForm.waitFor({ state: 'detached' })

  // 自定义分类带删除按钮；删除后分类内空间自动回到内置功能区
  await openPanel('总经办')
  await labelForm.getByTestId('label-category-trigger').click()
  await labelForm.getByTestId('label-custom-category-add').click()
  await labelForm.getByTestId('label-custom-category-input').fill('临时删除区')
  await labelForm.getByTestId('label-custom-category-confirm').click()
  await saveLabelForm()
  assert.equal((await storedZone('FZ-R1')).displayCategory, 'CUSTOM:临时删除区')
  await openPanel('总经办')
  await labelForm.getByTestId('label-category-trigger').click()
  assert.equal(await labelForm.getByTestId('label-category-delete-FUNC:MEETING').count(), 0, '内置会议区没有删除按钮')
  assert.equal(await labelForm.getByTestId('label-category-delete-CUSTOM:运营区').count(), 1, '自定义分类带删除按钮')
  await labelForm.getByTestId('label-category-delete-CUSTOM:临时删除区').click()
  await labelForm.getByTestId('label-category-option-CUSTOM:临时删除区').waitFor({ state: 'detached' })
  assert.ok(categoryPosts.some(item => item.path.endsWith('/remove') && item.body.name === '临时删除区'), '点击删除按钮调用删除分类接口')
  assert.match(await labelForm.locator('.label-select-text').innerText(), /其他区/, '删除带空间的分类后自动归到其他区')
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('rsdp-office-v01:FZ-USER:FZ-PROJECT')).objects.find(o => o.id === 'FZ-R1').displayCategory)
  await labelForm.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  await labelForm.waitFor({ state: 'detached' })

  // 图三：无项目级功能分区管理面板，楼层下按功能分区只读分组
  await page.getByTestId('app-sidebar').getByRole('button', { name: '编辑项目设置', exact: true }).click()
  const dialog = page.getByTestId('space-structure-dialog')
  await dialog.waitFor()
  if (process.env.FZ_SHOT_DIR) await page.screenshot({ path: process.env.FZ_SHOT_DIR + '/structure-dialog.png', fullPage: true })
  assert.equal(await dialog.getByTestId('project-functional-zones').count(), 0, '不再显示项目级功能分区管理面板')
  assert.equal(await dialog.getByLabel('新增功能分区名称').count(), 0, '未点击时不显示新增功能分区输入框')
  assert.equal(await dialog.locator('[aria-label^="编辑功能分区名称 办公区"]').count(), 0, '内置功能分区名称只读不可改')
  assert.equal(await dialog.locator('[aria-label^="删除功能分区"]').count(), 0, '图三不提供删除功能分区')
  const floorActions = dialog.locator('.floor-actions').first()
  const addFunctionalZone = floorActions.getByTestId('add-functional-zone')
  await addFunctionalZone.waitFor()
  assert.equal(await floorActions.getByRole('button', { name: '＋ 新增空间', exact: true }).count(), 1, '新增功能分区按钮与新增空间并排')
  assert.equal(await dialog.locator('.tree-head').getByTestId('add-functional-zone').count(), 0, '新增功能分区不在楼层标题区')
  await addFunctionalZone.click()
  const postsBefore = categoryPosts.length
  await dialog.getByLabel('新增功能分区名称').fill('办公区')
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await dialog.getByText(/重名.*换个名字/).waitFor()
  assert.equal(categoryPosts.length, postsBefore, '内置分类重名在前端拦截不发请求')
  await dialog.getByLabel('新增功能分区名称').fill('展陈区')
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await dialog.getByText(/已存在.*换个名字/).waitFor()
  assert.equal(categoryPosts.length, postsBefore, '已有自定义功能分区重名在前端拦截不发请求')
  await dialog.getByLabel('新增功能分区名称').fill('贵宾接待')
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await dialog.getByText(/已新增功能分区「贵宾接待」/).waitFor()
  await dialog.getByLabel('新增功能分区名称').waitFor({ state: 'detached' })
  assert.equal(categoryPosts.length, postsBefore + 1, '只发出一次新增功能分区请求')
  assert.ok(categoryPosts.some(item => item.body.name === '贵宾接待' && !item.path.endsWith('/remove')))
  const postsAfterAdd = categoryPosts.length
  const zoneGroups = dialog.getByTestId('draft-zone')
  await zoneGroups.first().waitFor()
  await dialog.locator('[data-testid="draft-zone"][data-functional-zone="CUSTOM:贵宾接待"]').waitFor()
  assert.deepEqual(await zoneGroups.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-functional-zone'))),
    ['FUNC:OFFICE', 'CUSTOM:贵宾接待', 'CUSTOM:运营区', 'CUSTOM:展陈区'],
    '楼层下按功能分区树状分组，新增自定义功能分区即使还没有空间也展示')
  assert.equal(await dialog.locator('[data-testid="draft-zone"][data-functional-zone="FUNC:OFFICE"] [data-testid="draft-zone-name"]').innerText(), '办公区')
  assert.equal(await dialog.getByLabel('编辑功能分区名称 展陈区').inputValue(), '展陈区')
  assert.equal(await dialog.getByLabel('所属功能分区 总经办').inputValue(), 'FUNC:OFFICE')
  assert.equal(await dialog.getByLabel('所属功能分区 临时空间').inputValue(), 'CUSTOM:展陈区')
  const spaceSelect = dialog.getByLabel('所属功能分区 总经办')
  assert.deepEqual(await spaceSelect.locator('option').allInnerTexts(),
    ['办公区', '会议区', '接待区', '后勤区', '其他区', '展陈区', '运营区', '贵宾接待'], '空间下拉包含固定五类与项目可用自定义功能分区')

  // 新增的功能分区下直接新增空间，空间自动归属该分区
  const guestGroup = dialog.locator('[data-testid="draft-zone"][data-functional-zone="CUSTOM:贵宾接待"]')
  assert.equal(await guestGroup.getByTestId('draft-space').count(), 0, '新增的自定义功能分区初始没有空间')
  await guestGroup.getByRole('button', { name: '＋ 新增空间', exact: true }).click()
  const guestSpaceInput = dialog.getByLabel('编辑空间名称 贵宾接待 1')
  await guestSpaceInput.waitFor()
  await guestSpaceInput.fill('贵宾前台')
  assert.equal(await guestGroup.getByLabel('所属功能分区 贵宾前台').inputValue(), 'CUSTOM:贵宾接待', '在功能分区下新增的空间自动归属该分区')

  await spaceSelect.selectOption({ label: '贵宾接待' })
  await dialog.locator('[data-testid="draft-zone"][data-functional-zone="CUSTOM:贵宾接待"]').getByLabel('所属功能分区 总经办').waitFor()
  assert.equal(await dialog.locator('[data-testid="draft-zone"][data-functional-zone="FUNC:OFFICE"]').count(), 0, '空间移走后空内置分区隐藏')

  // 自定义功能分区可改名：与内置/已有自定义重名时提示并恢复原名，合法新名称调用改名接口
  const exhibitInput = dialog.getByLabel('编辑功能分区名称 展陈区')
  await exhibitInput.fill('办公区')
  await exhibitInput.press('Tab')
  await dialog.getByText(/重名.*换个名字/).waitFor()
  assert.equal(await dialog.getByLabel('编辑功能分区名称 展陈区').inputValue(), '展陈区', '重名后恢复原名')
  assert.equal(categoryPosts.length, postsAfterAdd, '重名不调用改名接口')
  await dialog.getByLabel('编辑功能分区名称 展陈区').fill('运营区')
  await dialog.getByLabel('编辑功能分区名称 展陈区').press('Tab')
  await dialog.getByText(/已存在.*换个名字/).waitFor()
  assert.equal(categoryPosts.length, postsAfterAdd, '已有自定义功能分区重名不调用改名接口')
  await dialog.getByLabel('编辑功能分区名称 展陈区').fill('展陈展示区')
  await dialog.getByLabel('编辑功能分区名称 展陈区').press('Enter')
  await dialog.getByText(/已修改功能分区名称为「展陈展示区」/).waitFor()
  await dialog.locator('[data-testid="draft-zone"][data-functional-zone="CUSTOM:展陈展示区"]').waitFor()
  assert.equal(categoryPosts.length, postsAfterAdd + 1, '合法改名调用一次改名接口')
  assert.deepEqual(categoryPosts.at(-1).body, { name: '展陈区', newName: '展陈展示区' })
  assert.equal(await dialog.getByLabel('所属功能分区 临时空间').inputValue(), 'CUSTOM:展陈展示区', '改名后空间跟随新功能分区')
  const postsAfterRename = categoryPosts.length

  await floorActions.getByRole('button', { name: '＋ 新增空间', exact: true }).click()
  const newSpaceSelect = dialog.getByLabel('所属功能分区 新空间')
  await newSpaceSelect.waitFor()
  assert.equal(await newSpaceSelect.inputValue(), 'FUNC:OTHER', '楼层底部新建空间默认归其他区')
  assert.equal(await dialog.locator('[data-testid="draft-zone"][data-functional-zone="FUNC:OTHER"] [data-testid="draft-zone-name"]').innerText(), '其他区')
  assert.equal(categoryPosts.length, postsAfterRename, '移动空间和新建空间不改动项目功能分区')

  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.ok(structurePut, '结构已保存')
  const spaces = structurePut.floors[0].ungroupedSpaces
  assert.equal(spaces.find(space => space.name === '总经办').functionalZone, 'CUSTOM:贵宾接待')
  assert.equal(spaces.find(space => space.name === '临时空间').functionalZone, undefined, '项目改名已更新存量分区，保存时无需重发')
  assert.equal(spaces.find(space => space.name === '贵宾前台').functionalZone, 'CUSTOM:贵宾接待')
  assert.equal(spaces.find(space => space.name === '新空间').functionalZone, 'FUNC:OTHER')
  assert.equal(spaces.length, 4, '保存不丢失空间')
  assert.deepEqual(structurePut.floors[0].zones.map(zone => zone.zoneId), ['OLD-ZONE'], '保存保留旧楼层分区')

  assert.deepEqual(errors, [], `页面无运行错误：${errors.join('; ')}`)
  console.log('功能分区端到端通过：识别自动写入/未识别默认其他区、图一五类与移除沿用原分类、图二显示功能分区、手动值不被自动识别覆盖、图一新增与重名提示、图三新增功能分区空分组展示/分区下新增空间/自定义功能分区改名与重名提示/下拉移动/新建空间默认其他区。使用模拟 API。')
} finally {
  await browser.close()
}
