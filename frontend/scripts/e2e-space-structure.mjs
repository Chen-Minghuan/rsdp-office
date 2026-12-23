import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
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
let browser
try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready)

  const projectId = 'OPRJ-SPACE'
  const project = {
    projectId, name: '空间树项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { userId: 'BOSS-1', username: 'boss', displayName: '主号', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    collaborators: [{ userId: 'READ-USER', username: 'reader', displayName: '只读成员', role: 'COLLABORATOR', permissions: ['READ'] }],
    floors: [
      { projectId, floorId: 'OFLR-1', name: '1F', sortOrder: 0, referenceImages: [] },
      { projectId, floorId: 'OFLR-2', name: '2F', sortOrder: 1, referenceImages: [] },
    ],
  }
  let authUser = { userId: 'BOSS-1', username: 'boss', displayName: '主号', role: 'DEALER' }
  let structure = {
    projectId, revision: 0,
    floors: [
      {
        floorId: 'OFLR-1', floorName: '1F', sortOrder: 0,
        zones: [{
          zoneId: 'OSZ-1', name: '会议区', color: '#FACC15', sortOrder: 0,
          spaces: [{ spaceId: 'OSP-1', name: '洽谈室', sortOrder: 0, canvasZoneId: null, functionalZone: 'FUNC:MEETING' }],
        }],
        ungroupedSpaces: [],
      },
      {
        floorId: 'OFLR-2', floorName: '2F', sortOrder: 1,
        zones: [],
        ungroupedSpaces: [{ spaceId: 'OSP-2', name: '办公室1', sortOrder: 0, canvasZoneId: 'CZ-2', functionalZone: 'FUNC:OFFICE' }],
      },
    ],
  }
  let floorSeq = 0
  let zoneSeq = 0
  let spaceSeq = 0
  const putBodies = []
  const canvasPutBodies = []
  const categoryPosts = []
  const savedCategories = []
  let currentCanvas = null
  let parsePages = null
  let inspectCount = 0
  let structureGetCount = 0

  function applyStructureSave(body) {
    const bindingOf = new Map(structure.floors.flatMap(floor =>
      [...floor.ungroupedSpaces, ...floor.zones.flatMap(zone => zone.spaces)].map(space => [space.spaceId, space.canvasZoneId])))
    for (const floor of body.floors) {
      for (const space of [...floor.ungroupedSpaces, ...floor.zones.flatMap(zone => zone.spaces)]) {
        space.canvasZoneId = bindingOf.get(space.spaceId) ?? null
      }
    }
    const activeFloor = body.floors.find(floor => floor.floorId === 'OFLR-1')
    const activeSpaces = [...(activeFloor?.ungroupedSpaces ?? []), ...(activeFloor?.zones.flatMap(zone => zone.spaces) ?? [])]
    const renamed = activeSpaces.find(space => space.canvasZoneId && currentCanvas?.objects.some(
      object => object.id === space.canvasZoneId && object.name !== space.name))
    if (renamed) {
      currentCanvas.objects.find(object => object.id === renamed.canvasZoneId).name = renamed.name
      currentCanvas.revision++
      currentCanvas.schemeToken = 'TREE-RENAME'
    }
    const previousById = new Map(structure.floors.flatMap(floor =>
      [...floor.ungroupedSpaces, ...floor.zones.flatMap(zone => zone.spaces)].map(space => [space.spaceId, space])))
    const restoreSpace = space => ({
      ...previousById.get(space.spaceId), ...space, spaceId: space.spaceId || `OSP-NEW-${++spaceSeq}`,
    })
    for (const floor of body.floors) {
      let target = floor.floorId ? project.floors.find(item => item.floorId === floor.floorId) : null
      if (!target) {
        target = { projectId, floorId: `OFLR-NEW-${++floorSeq}`, name: floor.floorName, sortOrder: project.floors.length, referenceImages: [] }
        project.floors.push(target)
      } else {
        target.name = floor.floorName
      }
      floor.floorId = target.floorId
      const hasStructure = floor.zones.some(zone => zone.spaces.length > 0) || floor.ungroupedSpaces.length > 0
      if (hasStructure) {
        floor.spaceMode = 'DOCUMENT_MANUAL'
        target.spaceMode = 'DOCUMENT_MANUAL'
      }
      for (const zone of floor.zones) {
        if (!zone.zoneId) zone.zoneId = `OSZ-NEW-${++zoneSeq}`
        zone.spaces = zone.spaces.map(restoreSpace)
      }
      floor.ungroupedSpaces = floor.ungroupedSpaces.map(restoreSpace)
    }
    project.floors = project.floors.filter(floor => body.floors.some(item => item.floorId === floor.floorId)
      || !(body.deletedFloorIds ?? []).includes(floor.floorId))
    const deletedFloors = new Set(body.deletedFloorIds ?? [])
    const preserved = structure.floors.filter(floor => !body.floors.some(item => item.floorId === floor.floorId)
      && !deletedFloors.has(floor.floorId))
    structure = { projectId, revision: (body.revision ?? 0) + 1, floors: [...body.floors, ...preserved] }
    return structure
  }

  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: authUser } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/projects' && method === 'GET') return respond([project])
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === `/api/v1/office/projects/${projectId}/space-structure` && method === 'GET') {
      structureGetCount++
      return respond(structure)
    }
    if (path === `/api/v1/office/projects/${projectId}/space-structure` && method === 'PUT') {
      const body = request.postDataJSON()
      if (body.revision !== structure.revision) {
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 409, message: '空间结构已更新，请刷新后重试', data: null }) })
      }
      putBodies.push(JSON.parse(JSON.stringify(body)))
      savedCategories.push(...(body.newFunctionalZoneNames ?? []))
      return respond(applyStructureSave(body))
    }
    if (path === `/api/v1/office/projects/${projectId}/space-structure/inspect` && method === 'POST') {
      inspectCount++
      return respond({ pageCount: 5 })
    }
    if (path === `/api/v1/office/projects/${projectId}/space-structure/parse` && method === 'POST') {
      parsePages = url.searchParams.get('pages')
      return respond({
        floors: [
          {
            floorName: '一楼',
            zones: [
              { name: '会议区', color: '#FACC15', spaces: ['洽谈室', '大会议室'] },
              { name: '接待区', color: '#22C55E', spaces: ['前台'] },
            ],
            ungroupedSpaces: ['储物间'],
          },
          { floorName: '3F', zones: [{ name: '研发办公区', color: '#3B82F6', spaces: ['开放办公区'] }], ungroupedSpaces: [] },
        ],
      })
    }
    if (path === `/api/v1/office/projects/${projectId}/space-categories` && method === 'GET') {
      return respond([
        { name: '研发办公区', generation: 'RECREATED-GENERATION', available: savedCategories.includes('研发办公区'), color: '#3D6E86' },
        ...categoryPosts.map(item => ({ name: item.name, generation: null, available: true, color: '#3D6E86' })),
      ])
    }
    if (path === `/api/v1/office/projects/${projectId}/space-categories` && method === 'POST') {
      const body = request.postDataJSON()
      categoryPosts.push(body)
      return respond({ name: body.name, generation: null, available: true, color: '#3D6E86' })
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements/attachments` && method === 'GET') {
      return respond({ attachments: [], customerRequirements: '', requirementsRevision: 1 })
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements/summary` && method === 'POST') {
      return respond({ keyPoints: ['需求要点'], sourceRevision: 1, cacheHit: false })
    }
    if (path.endsWith('/room-scheme')) return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path === '/api/v1/office/projects/OFLR-1/canvas' && method === 'PUT') {
      const body = request.postDataJSON()
      canvasPutBodies.push(JSON.parse(JSON.stringify(body)))
      const renamed = body.objects.find(object => object.kind === 'zone' && object.id === 'CZ-SYNC')
      if (renamed) {
        for (const floor of structure.floors) {
          for (const zone of floor.zones) {
            for (const space of zone.spaces) if (space.canvasZoneId === 'CZ-SYNC') space.name = renamed.name
          }
          for (const space of floor.ungroupedSpaces) if (space.canvasZoneId === 'CZ-SYNC') space.name = renamed.name
        }
      }
      const boundZone = body.objects.find(object => object.kind === 'zone' && object.structureSpaceId)
      if (boundZone) {
        for (const floor of structure.floors) {
          for (const zone of floor.zones) {
            for (const space of zone.spaces) if (space.spaceId === boundZone.structureSpaceId) space.canvasZoneId = boundZone.id
          }
          for (const space of floor.ungroupedSpaces) if (space.spaceId === boundZone.structureSpaceId) space.canvasZoneId = boundZone.id
        }
      }
      currentCanvas = {
        projectId: 'OFLR-1', revision: body.revision, schemeToken: body.schemeToken, mode: body.mode,
        designZoneId: body.designZoneId, objects: body.objects, files: body.files, blank: false,
      }
      return respond(currentCanvas)
    }
    if (path === '/api/v1/office/projects/OFLR-1/canvas' && method === 'GET') return respond(currentCanvas)
    if (path.endsWith('/canvas')) return respond(null)
    return respond([])
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const sidebar = page.getByTestId('app-sidebar')
  const tree = sidebar.getByTestId('spatial-structure-tree')
  const benchUrl = `${baseUrl}/workspace/project-bench?floorId=OFLR-1`

  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await tree.waitFor()
  await tree.locator('[data-space-id]').first().waitFor()
  assert.match(await tree.locator('.summary').innerText(), /全部空间\s*（2 个空间）/, '左侧树统计所有楼层空间')
  assert.deepEqual(await tree.locator('[data-space-id]').allTextContents(), ['洽谈室'], '当前楼层只展示本楼层空间')
  assert.equal(await tree.getByText('会议区', { exact: true }).count(), 0, '左侧树不展示功能分区层级')
  assert.equal(await tree.locator('[data-testid="sidebar-space-dot"]').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(188, 233, 201)', '空间圆点使用所属功能分区颜色')
  const firstSpaceNameBox = await tree.locator('[data-space-id]').first().locator('span.truncate').boundingBox()
  const firstSwatchBox = await tree.locator('[data-testid="sidebar-space-dot"]').first().boundingBox()
  assert.ok(firstSpaceNameBox && firstSwatchBox && firstSwatchBox.x > firstSpaceNameBox.x + firstSpaceNameBox.width, '分类色块位于空间名称最右侧')
  assert.equal(await tree.locator('.floors').evaluate(el => getComputedStyle(el, '::before').content), 'none', '移除最外层竖线')
  assert.equal(await tree.locator('.floor-node').first().evaluate(el => getComputedStyle(el, '::before').content), 'none', '移除楼层左侧连接横线')
  assert.equal(await tree.locator('.floor-chev').count(), 0, '楼层右侧收起展开箭头不显示')
  const spaceSearchToggle = tree.getByRole('button', { name: '搜索空间', exact: true })
  assert.equal(await tree.locator('input[aria-label="搜索空间"]').count(), 0, '空间结构树搜索框默认隐藏')
  await spaceSearchToggle.click()
  const spaceSearch = tree.locator('input[aria-label="搜索空间"]')
  await spaceSearch.waitFor()
  await spaceSearch.fill('办公')
  await tree.getByText('办公室1', { exact: true }).waitFor()
  await spaceSearch.fill('不存在')
  await tree.getByText('没有匹配的空间', { exact: true }).waitFor()
  await spaceSearch.fill('')
  await spaceSearchToggle.click()
  assert.equal(await tree.locator('input[aria-label="搜索空间"]').count(), 0, '再次点击搜索图标关闭搜索框')
  assert.equal(await tree.getByText('办公室1', { exact: true }).count(), 0, '关闭搜索后恢复原楼层折叠状态')
  const secondFloorButton = tree.locator('[data-floor-id="OFLR-2"]')
  assert.equal(await secondFloorButton.getAttribute('aria-expanded'), 'false', '多个楼层默认只展开第一个楼层')
  await secondFloorButton.click()
  assert.equal(await secondFloorButton.getAttribute('aria-expanded'), 'true', '点击楼层可展开该楼层空间')
  await tree.getByText('办公室1', { exact: true }).waitFor()
  assert.equal(await tree.getByText('洽谈室', { exact: true }).count(), 1, '展开第二个楼层时第一个楼层保持展开')
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentFloorId), 'OFLR-1', '折叠展开不切换当前工作楼层')
  await mkdir('screenshots/space-structure', { recursive: true })
  await page.screenshot({ path: 'screenshots/space-structure/sidebar.png' })
  await secondFloorButton.click()
  assert.equal(await secondFloorButton.getAttribute('aria-expanded'), 'false', '再次点击可收起该楼层空间')
  assert.equal(await tree.getByText('办公室1', { exact: true }).count(), 0, '收起后隐藏该楼层空间')
  assert.equal(await tree.getByText('洽谈室', { exact: true }).count(), 1, '收起第二个楼层不影响第一个楼层')

  // 铅笔入口：所有登录用户可点；弹窗打开后加载空间树并上传文档解析预览
  const pencil = tree.getByRole('button', { name: '编辑项目设置', exact: true })
  assert.equal(await pencil.isDisabled(), false, '铅笔按钮对当前登录用户可用')
  await pencil.click()
  const dialog = page.getByTestId('space-structure-dialog')
  await dialog.waitFor()
  await dialog.getByRole('heading', { name: '编辑项目与楼层', exact: true }).waitFor()
  assert.equal(await dialog.getByText('项目成员与权限', { exact: true }).count(), 0, '弹窗不再显示项目成员与权限区块')
  assert.equal(await dialog.locator('table[aria-label="项目成员权限"]').count(), 0, '弹窗不再渲染成员权限矩阵')
  assert.equal(await dialog.getByText('空间/房间', { exact: true }).count(), 0, '空间行标签已改为空间')
  const floorBlock = index => dialog.getByTestId('draft-floor').nth(index)
  await floorBlock(0).getByLabel('编辑空间名称 会议区 1').waitFor()
  assert.ok(await dialog.getByText('空间', { exact: true }).count() > 0, '空间行使用空间标签')
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 会议区 1').inputValue(), '洽谈室')
  assert.equal(await dialog.getByTestId('project-functional-zones').count(), 0, '不显示项目级功能分区管理面板')
  assert.equal(await floorBlock(0).getByTestId('add-functional-zone').count(), 1, '保留新增功能分区按钮并位于新增空间旁')
  assert.equal(await dialog.locator('.tree-head').getByTestId('add-functional-zone').count(), 0, '新增功能分区不在楼层标题区')
  assert.equal(await dialog.locator('[aria-label^="编辑功能分区名称"]').count(), 0, '功能分区名称只读不可改')
  assert.equal(await dialog.locator('[aria-label^="删除功能分区"]').count(), 0, '图三不提供删除功能分区')
  assert.equal(await floorBlock(0).getByTestId('draft-zone-name').innerText(), '会议区', '楼层下按功能分区只读分组')
  const expandedFloorChevron = dialog.getByRole('button', { name: '收起楼层 1F', exact: true }).locator('.chevron')
  assert.equal(await expandedFloorChevron.getAttribute('data-direction'), 'down', '展开的楼层箭头朝下')
  const collapsedFloorChevron = dialog.getByRole('button', { name: '展开楼层 2F', exact: true }).locator('.chevron')
  assert.equal(await collapsedFloorChevron.getAttribute('data-direction'), 'right', '收起的楼层箭头朝右')
  assert.notEqual(
    await expandedFloorChevron.locator('svg').innerHTML(),
    await collapsedFloorChevron.locator('svg').innerHTML(),
    '收起与展开使用不同方向的箭头图标',
  )
  assert.equal(await floorBlock(1).getByLabel('编辑空间名称 办公区 1').count(), 0, '非首层默认折叠')
  await dialog.screenshot({ path: 'screenshots/space-structure/dialog-default.png' })
  await dialog.getByRole('button', { name: '展开楼层 2F', exact: true }).click()
  assert.equal(await floorBlock(1).getByLabel('编辑空间名称 办公区 1').count(), 0, '展开非首层后其功能分区仍默认折叠')
  await floorBlock(1).getByRole('button', { name: '展开功能分区 办公区', exact: true }).click()
  await floorBlock(1).getByLabel('编辑空间名称 办公区 1').waitFor()
  assert.equal(await floorBlock(1).getByLabel('编辑空间名称 办公区 1').inputValue(), '办公室1')
  const dotsBefore = await dialog.locator('[data-testid="draft-space-dot"]').count()
  await floorBlock(0).getByRole('button', { name: '收起功能分区 会议区', exact: true }).click()
  const collapsedZoneChevron = floorBlock(0).getByRole('button', { name: '展开功能分区 会议区', exact: true }).locator('.chevron')
  assert.equal(await collapsedZoneChevron.getAttribute('data-direction'), 'right', '收起的功能分区箭头朝右')
  await dialog.screenshot({ path: 'screenshots/space-structure/dialog-zone-collapsed.png' })
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 会议区 1').count(), 0, '收起功能分区隐藏空间行')
  assert.equal(await floorBlock(0).getByLabel('所属功能分区 洽谈室').count(), 0, '收起功能分区隐藏空间标签下拉')
  assert.equal(await dialog.locator('[data-testid="draft-space-dot"]').count(), dotsBefore - 1, '收起功能分区隐藏空间色块')
  await floorBlock(0).getByRole('button', { name: '展开功能分区 会议区', exact: true }).click()
  await floorBlock(0).getByLabel('编辑空间名称 会议区 1').waitFor()
  const expandedZoneChevron = floorBlock(0).getByRole('button', { name: '收起功能分区 会议区', exact: true }).locator('.chevron')
  assert.equal(await expandedZoneChevron.getAttribute('data-direction'), 'down', '展开的功能分区箭头朝下')
  await dialog.getByRole('button', { name: '收起楼层 1F', exact: true }).click()
  assert.equal(await floorBlock(0).getByTestId('draft-zone').count(), 0, '收起楼层隐藏功能分区')
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 会议区 1').count(), 0, '收起楼层隐藏空间行')
  await dialog.getByRole('button', { name: '展开楼层 1F', exact: true }).click()
  await floorBlock(0).getByLabel('编辑空间名称 会议区 1').waitFor()

  const pdf = Buffer.from('%PDF-1.4 mock')
  await dialog.getByLabel('上传空间结构文档').setInputFiles({ name: '空间需求.pdf', mimeType: 'application/pdf', buffer: pdf })
  await dialog.getByLabel('起始页码').waitFor()
  assert.equal(inspectCount, 1, '选择 PDF 后读取页数')
  await dialog.getByLabel('起始页码').fill('2')
  await dialog.getByLabel('结束页码').fill('3')
  const parsedMessage = dialog.getByText('AI 解析完成，请检查并调整楼层、功能分区和空间后点击保存', { exact: true })
  await dialog.getByTestId('space-parse-button').click()
  await parsedMessage.waitFor()
  assert.equal(parsePages, '2-3', '超过 3 页的 PDF 按所选页码范围解析')
  assert.equal(await dialog.getByTestId('draft-floor').count(), 3, '取消前可看到解析草稿')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(categoryPosts, [], '关闭预览没有创建项目分区')
  assert.deepEqual(putBodies, [], '关闭预览没有提交空间结构')

  await pencil.click()
  await floorBlock(0).getByLabel('编辑空间名称 会议区 1').waitFor()
  assert.equal(await dialog.getByTestId('draft-floor').count(), 2, '重新打开时未保留解析草稿')
  await dialog.getByLabel('上传空间结构文档').setInputFiles({ name: '空间需求.pdf', mimeType: 'application/pdf', buffer: pdf })
  await dialog.getByLabel('起始页码').waitFor()
  await dialog.getByLabel('起始页码').fill('2')
  await dialog.getByLabel('结束页码').fill('3')
  await dialog.getByTestId('space-parse-button').click()
  await parsedMessage.waitFor()

  // 预览合并：同名保留原节点，新名新增，未解析到的旧楼层保持不动
  assert.equal(await dialog.locator('[data-testid="draft-floor"]').count(), 3, '解析出的新楼层追加到预览')
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 会议区 1').inputValue(), '洽谈室')
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 会议区 2').inputValue(), '大会议室')
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 接待区 1').inputValue(), '前台')
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 其他区 1').inputValue(), '储物间', '解析的一楼合并进原 1F 楼层并替换名称')
  await floorBlock(1).getByRole('button', { name: '展开楼层 2F', exact: true }).click()
  await floorBlock(1).getByRole('button', { name: '展开功能分区 办公区', exact: true }).click()
  assert.equal(await floorBlock(1).getByLabel('编辑空间名称 办公区 1').inputValue(), '办公室1')
  assert.equal(await floorBlock(2).getByTestId('draft-zone').count(), 0, '解析新增的非首层默认折叠')
  await dialog.getByRole('button', { name: '展开楼层 3F', exact: true }).click()
  assert.equal(await floorBlock(2).getByTestId('draft-zone').count(), 1, '展开新楼层显示功能分区')
  assert.equal(await floorBlock(2).getByLabel('编辑空间名称 研发办公区 1').count(), 0, '展开非首层后其功能分区仍默认折叠')
  await floorBlock(2).getByRole('button', { name: '展开功能分区 研发办公区', exact: true }).click()
  await floorBlock(2).getByLabel('编辑空间名称 研发办公区 1').waitFor()
  assert.equal(await floorBlock(2).getByLabel('编辑空间名称 研发办公区 1').inputValue(), '开放办公区')
  assert.equal(await floorBlock(2).getByLabel('所属功能分区 开放办公区').inputValue(), 'CUSTOM:研发办公区', 'AI 解析分区名称自动作为自定义功能分区')

  // 预览可编辑：改名、通过下拉把空间移到其他功能分区，空分区隐藏
  await floorBlock(0).getByLabel('编辑空间名称 会议区 1').fill('洽谈室A')
  await floorBlock(0).getByLabel('所属功能分区 储物间').selectOption({ label: '会议区' })
  await floorBlock(0).getByLabel('编辑空间名称 会议区 3').waitFor()
  assert.equal(await floorBlock(0).getByLabel('编辑空间名称 会议区 3').inputValue(), '储物间')
  assert.equal(await floorBlock(0).locator('[data-testid="draft-zone"][data-functional-zone="FUNC:OTHER"]').count(), 0, '空间移走后空分区隐藏')

  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(putBodies.length, 1, '只有点击保存才提交空间结构')
  const saved = putBodies[0]
  assert.equal(saved.revision, 0, '保存携带读取到的空间结构版本')
  assert.deepEqual(saved.deletedFloorIds, [], '无删除时不提交楼层删除列表')
  assert.deepEqual(saved.deletedZoneIds, [], '旧楼层分区数据暂不删除')
  assert.deepEqual(saved.deletedSpaceIds, [], '无删除时不提交空间删除列表')
  assert.equal(saved.floors.length, 3)
  assert.equal(saved.floors[0].floorId, 'OFLR-1')
  assert.deepEqual(saved.newFunctionalZoneNames, ['研发办公区'], '解析的新功能分区随结构同时提交')
  assert.deepEqual(categoryPosts, [], '预览和保存均未单独调用创建分区接口')
  assert.deepEqual(saved.floors[0].zones.map(zone => zone.zoneId), ['OSZ-1'], '保留旧楼层分区 ID')
  assert.equal(saved.floors[0].zones[0].spaces[0].spaceId, 'OSP-1', '保留原空间所属的旧分区')
  const savedFirstFloorSpaces = [...saved.floors[0].ungroupedSpaces, ...saved.floors[0].zones.flatMap(zone => zone.spaces)]
  assert.equal(savedFirstFloorSpaces.find(space => space.name === '洽谈室A').spaceId, 'OSP-1', '同名空间保留原 ID')
  assert.equal(savedFirstFloorSpaces.find(space => space.name === '储物间').functionalZone, 'FUNC:MEETING', '移入分区的空间保存新功能分区')
  assert.equal(savedFirstFloorSpaces.find(space => space.name === '前台').functionalZone, 'FUNC:RECEPTION')
  assert.equal(savedFirstFloorSpaces.find(space => space.name === '大会议室').functionalZone, 'FUNC:MEETING')
  assert.equal(saved.floors[2].floorId, null, '项目里没有的楼层以新楼层保存')
  assert.equal(saved.floors[0].floorName, '一楼', '保存时使用解析楼层名替换原 1F')
  assert.equal(saved.floors[2].floorName, '3F')
  assert.equal(saved.floors[2].ungroupedSpaces[0].functionalZone, 'CUSTOM:研发办公区', '解析出的自定义功能分区随结构保存')

  await tree.getByText('3F', { exact: true }).waitFor()
  assert.match(await tree.locator('.summary').innerText(), /全部空间\s*（6 个空间）/, '保存后左侧树显示全部楼层空间')
  const rows = tree.locator('[data-space-id]')
  await rows.filter({ hasText: '洽谈室A' }).waitFor()
  await rows.filter({ hasText: '大会议室' }).waitFor()
  await rows.filter({ hasText: '前台' }).waitFor()
  assert.equal(await rows.filter({ hasText: '前台' }).locator('[data-testid="sidebar-space-dot"]').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 225, 167)', '左侧树圆点同步功能分区颜色')
  assert.equal(await rows.filter({ hasText: '洽谈室A' }).locator('[data-testid="sidebar-space-dot"]').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(188, 233, 201)')
  assert.equal(await rows.filter({ hasText: '洽谈室A' }).locator('span.truncate').evaluate(el => getComputedStyle(el).color), 'rgb(179, 176, 179)', '文档空间未手画时名称为更淡的灰色')
  assert.equal(await rows.filter({ hasText: '洽谈室A' }).locator('[data-testid="sidebar-space-dot"]').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(188, 233, 201)', '未画名称变灰不影响功能分区色块')
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  await rows.filter({ hasText: '洽谈室A' }).waitFor()
  assert.equal(await page.getByLabel('上传一张办公图纸', { exact: true }).count(), 0, '文档手画楼层不显示图纸上传入口')
  assert.equal(await page.getByTestId('mode-tab-manual').count(), 0, '旧图纸与绘图页入口已下线')
  await rows.filter({ hasText: '洽谈室A' }).click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('drawSpaceId') === 'OSP-1')
  const activePendingRow = tree.locator('[data-space-id="planned:OSP-1"]')
  await activePendingRow.waitFor()
  assert.ok(await activePendingRow.evaluate(el => el.classList.contains('active')), '点击未编辑空间后左侧行明显高亮')
  assert.equal(await activePendingRow.locator('span.truncate').evaluate(el => getComputedStyle(el).color), 'rgb(91, 42, 128)', '未编辑行选中高亮文字清晰可见')
  await page.locator('[data-testid="tool-sketch"].active').waitFor()
  const sketchCanvas = page.getByRole('img', { name: '空间核对画布', exact: true })
  await sketchCanvas.waitFor()
  const sketchBox = await sketchCanvas.boundingBox()
  await page.mouse.move(sketchBox.x + sketchBox.width * 0.3, sketchBox.y + sketchBox.height * 0.25)
  await page.mouse.down()
  await page.mouse.move(sketchBox.x + sketchBox.width * 0.55, sketchBox.y + sketchBox.height * 0.5, { steps: 5 })
  const tracePath = page.locator('[data-layer="trace"] path')
  await tracePath.waitFor()
  assert.equal(await tracePath.getAttribute('stroke'), '#459661', '绘制预览轮廓使用空间树颜色')
  assert.equal(await tracePath.getAttribute('fill'), '#bce9c9', '绘制预览填充使用空间树颜色')
  const savedDrawResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/office/projects/OFLR-1/canvas') && response.request().method() === 'PUT')
  await page.mouse.up()
  await savedDrawResponse
  await page.waitForLoadState('networkidle')
  const drawnZone = canvasPutBodies.at(-1).objects.find(object => object.structureSpaceId === 'OSP-1')
  assert.ok(drawnZone, '手画空间应携带文档空间 structureSpaceId')
  assert.equal(drawnZone.name, '洽谈室A', '手画空间沿用文档空间名称')
  assert.equal(drawnZone.geometrySource, 'manual_geometry')
  await page.waitForFunction(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').syncState === 'saved', undefined, { timeout: 5000 })
  await page.waitForFunction(() => {
    const row = [...document.querySelectorAll('[data-space-id]')].find(el => el.textContent.includes('洽谈室A'))
    return row && !row.classList.contains('pending-manual')
  }, undefined, { timeout: 5000 })
  assert.equal(await rows.filter({ hasText: '洽谈室A' }).evaluate(el => el.classList.contains('pending-manual')), false, '已画空间不再标记未编辑')
  assert.equal(await rows.filter({ hasText: '洽谈室A' }).locator('[data-testid="sidebar-space-dot"]').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(188, 233, 201)', '手画完成后仍保留功能分区色块')
  const drawnCanvasPath = page.locator(`[data-layer="design"] > [data-space-id="${drawnZone.id}"] > path`)
  await drawnCanvasPath.waitFor()
  assert.equal(await drawnCanvasPath.getAttribute('fill'), '#bce9c9', '画布空间填充与空间树颜色一致')
  assert.equal(await drawnCanvasPath.getAttribute('stroke'), '#459661', '画布空间描边与空间树颜色一致')
  const roomSwatch = page.locator('.review-rooms .review-room-card').filter({ hasText: '洽谈室A' }).locator('.review-room-swatch')
  await roomSwatch.waitFor()
  assert.equal(await roomSwatch.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(188, 233, 201)', '右侧识别空间色块与空间树颜色一致')
  assert.equal(await roomSwatch.evaluate(el => getComputedStyle(el).borderColor), 'rgb(69, 150, 97)', '右侧识别空间色块边框与空间树颜色一致')
  await page.screenshot({ path: 'screenshots/space-structure/hand-drawn.png' })
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
  await page.getByTestId('sketch-shape-rect').click()
  await page.getByText('请从左侧空间树选择要手画的文档空间', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('sketch-bar').count(), 0, '文档手画楼层只能从工作树选择空间手画')
  assert.equal(await tree.getByText('接待区', { exact: true }).count(), 0, '左侧树不展示功能分区层级')

  // 画布改名：本地编辑未保存前不刷新空间树，画布保存成功后再读取同步结果
  structure.floors[0].ungroupedSpaces.push({
    spaceId: 'OSP-SYNC', name: '画布旧名称', sortOrder: 99, canvasZoneId: 'CZ-SYNC',
  })
  const structureReadsBeforeEdit = structureGetCount
  await page.evaluate(() => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const office = pinia._s.get('office')
    office.$patch({
      workspaceId: 'OFLR-1', initialized: true, apiReady: true, canvasRevision: 1, schemeToken: 'SYNC-TOKEN',
      syncState: 'saved', files: [], canvasMode: 'overview', designZoneId: null, blank: false,
      objects: [{ id: 'CZ-SYNC', kind: 'zone', name: '画布旧名称', zoneType: 'MEETING_ROOM', x: 0, y: 0, w: 4000, h: 3000 }],
    })
    office.objectUpdate(() => { office.objects[0].name = '画布新名称' })
  })
  await page.waitForTimeout(150)
  assert.equal(structureGetCount, structureReadsBeforeEdit, '本地画布编辑未保存前不得刷新空间结构')
  await tree.getByText('画布新名称', { exact: true }).waitFor()
  assert.ok(structureGetCount > structureReadsBeforeEdit, '画布保存完成后应重新读取空间结构')
  assert.equal(await rows.filter({ hasText: '画布新名称' }).locator('[data-testid="sidebar-space-dot"]').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(220, 210, 243)', '文档手画空间未设置功能分区时按其他区显示')

  // 画布已保存时，树内改名同步加载新画布和令牌。已绑定画布的空间也可直接在树内删除，并同步删除画布空间。
  await pencil.click()
  const boundRow = dialog.getByTestId('draft-space').filter({ has: page.getByRole('button', { name: '删除空间 画布新名称', exact: true }) })
  await boundRow.waitFor()
  assert.equal(await boundRow.getByRole('button', { name: '删除空间 画布新名称' }).isDisabled(), false, '已绑定画布的空间允许在结构树删除')
  assert.equal(await boundRow.getByRole('button', { name: '删除空间 画布新名称' }).getAttribute('title'), '删除空间（画布上的空间会一起删除）')
  await boundRow.getByRole('textbox').fill('树内新画布名称')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 树内新画布名称', exact: true }).waitFor()
  const activeToken = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').schemeToken)
  assert.equal(activeToken, 'TREE-RENAME')

  // 将原未绘制的空间改到同名重建的分区，手画后提交当前代次。
  await pencil.click()
  await dialog.getByLabel('所属功能分区 大会议室').selectOption({ label: '研发办公区' })
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  const customRoom = rows.filter({ hasText: '大会议室' })
  await customRoom.click()
  await page.locator('[data-testid="tool-sketch"].active').waitFor()
  const customSketch = await sketchCanvas.boundingBox()
  await page.mouse.move(customSketch.x + customSketch.width * 0.6, customSketch.y + customSketch.height * 0.58)
  await page.mouse.down()
  await page.mouse.move(customSketch.x + customSketch.width * 0.84, customSketch.y + customSketch.height * 0.77, { steps: 5 })
  const customDrawSaved = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/office/projects/OFLR-1/canvas') && response.request().method() === 'PUT')
  await page.mouse.up()
  await customDrawSaved
  const customRoomZone = canvasPutBodies.at(-1).objects.find(object => object.name === '大会议室')
  assert.equal(customRoomZone.displayCategory, 'CUSTOM:研发办公区')
  assert.equal(customRoomZone.displayCategoryGeneration, 'RECREATED-GENERATION')

  // 只读成员：仍可打开弹窗查看，但不可编辑/上传/保存
  Object.assign(project, { canAddMembers: false, canRemoveMembers: false, canGrantPermissions: false })
  authUser = { userId: 'READ-USER', username: 'reader', displayName: '只读成员', role: 'USER' }
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await tree.waitFor()
  await pencil.click()
  const readDialog = page.getByTestId('space-structure-dialog')
  await readDialog.getByRole('heading', { name: '查看项目与楼层', exact: true }).waitFor()
  await readDialog.getByLabel('编辑空间名称 会议区 1').waitFor()
  assert.equal(await readDialog.getByText('项目成员与权限', { exact: true }).count(), 0)
  assert.equal(await readDialog.getByLabel('编辑项目名称').isDisabled(), true, '无编辑权限不可改项目名')
  assert.equal(await readDialog.getByLabel('编辑空间名称 会议区 1').isDisabled(), true, '无编辑权限不可改空间名')
  assert.equal(await readDialog.getByLabel('上传空间结构文档').isDisabled(), true, '无编辑权限不可上传文档')
  assert.equal(await readDialog.getByRole('button', { name: '保存', exact: true }).isDisabled(), true, '无编辑权限不可保存')

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('空间结构树弹窗与颜色回归通过：铅笔入口、PDF 页码、AI 解析预览合并、只读功能分区分组、改名/移动分区、保存合并新建楼层、左侧树颜色、画布保存后刷新与只读权限。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
