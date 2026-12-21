import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const projectId = 'OPRJ-PANELS'
const floorId = 'OFLR-PANELS'
const project = {
  projectId,
  name: '侧栏面板项目',
  customerRequirements: '1、诊所面积180平方米，配置6张诊疗椅位\n2、配置前台接待台1组',
  requirementsRevision: 1,
  status: 'DESIGNING',
  canManageStatus: true,
  leader: { userId: 'DEALER-1', username: 'dealer', displayName: '主号', role: 'LEADER', permissions: ['READ', 'EDIT'] },
  collaborators: [],
  floors: [{ floorId, projectId, name: '1F', sortOrder: 0, referenceImages: [] }],
}
const structure = {
  projectId,
  revision: 0,
  floors: [{
    floorId,
    floorName: '1F',
    sortOrder: 0,
    zones: [{ zoneId: 'Z1', name: '办公区', color: '#FACC15', sortOrder: 0, spaces: [{ spaceId: 'S1', name: '总经一办', sortOrder: 0 }] }],
    ungroupedSpaces: [],
  }],
}
const upArrowPath = 'M5.6 12.4L10 8l4.4 4.4'
const downArrowPath = 'M5.6 7.6L10 12l4.4-4.4'

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('rsdp-office:sidebar-width', '274'))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'DEALER-1', username: 'dealer', displayName: '主号', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (path === `/api/v1/office/projects/${projectId}/space-structure`) return respond(structure)
    if (path === `/api/v1/office/projects/${projectId}/requirements/attachments`) return respond({ attachments: [], customerRequirements: project.customerRequirements, requirementsRevision: 1 })
    if (path.endsWith('/canvas')) return respond(null)
    return respond([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const sidebar = page.getByTestId('app-sidebar')
  const sections = () => ({
    tree: sidebar.getByTestId('spatial-structure-tree'),
    refs: sidebar.getByTestId('floor-references-section'),
    req: sidebar.getByTestId('project-requirements-section'),
  })
  const boxes = async (targets) => {
    const [tree, refs, req] = await Promise.all([targets.tree.boundingBox(), targets.refs.boundingBox(), targets.req.boundingBox()])
    assert.ok(tree && refs && req)
    return { tree, refs, req }
  }
  const arrowPath = button => button.locator('svg path').getAttribute('d')
  const waitHeight = (section, predicate) => page.waitForFunction(
    ([selector, maxHeight]) => {
      const height = document.querySelector(selector)?.getBoundingClientRect().height ?? 0
      return maxHeight === null ? height > 150 : height > 0 && height <= maxHeight
    },
    [section, predicate],
  )

  await page.goto(baseUrl + '/canvas?floorId=' + floorId + '&mode=design&zoneId=Z1', { waitUntil: 'networkidle' })
  let targets = sections()
  await targets.tree.waitFor()
  await targets.refs.waitFor()
  await targets.req.waitFor()
  const initial = await boxes(targets)
  assert.ok(initial.tree.height > 150 && initial.refs.height > 150 && initial.req.height > 150, '空间编辑三块面板初始展开')
  assert.ok(Math.abs(initial.tree.height - initial.refs.height) <= 4 && Math.abs(initial.refs.height - initial.req.height) <= 4, '空间编辑三块面板初始均分')
  await mkdir('screenshots/sidebar-panels', { recursive: true })
  await sidebar.screenshot({ path: 'screenshots/sidebar-panels/expanded.png' })

  const collapseTree = sidebar.getByRole('button', { name: '收起空间结构树', exact: true })
  const collapseRefs = sidebar.getByRole('button', { name: '收起参考图', exact: true })
  const collapseReq = sidebar.getByRole('button', { name: '收起项目需求', exact: true })
  for (const [button, title] of [[collapseTree, '空间结构树'], [collapseRefs, '参考图'], [collapseReq, '项目需求']]) {
    await button.waitFor()
    assert.equal(await button.getAttribute('aria-expanded'), 'true')
    assert.equal(await button.getAttribute('title'), '收起' + title)
    assert.equal(await arrowPath(button), upArrowPath, '展开状态显示向上箭头表示收起')
    const box = await button.boundingBox()
    assert.ok(box && Math.round(box.width) === 24 && Math.round(box.height) === 24, '箭头按钮为 24px 点击热区')
    assert.equal(await button.evaluate(el => getComputedStyle(el).backgroundImage), 'none')
    assert.equal(await button.evaluate(el => getComputedStyle(el).borderTopWidth), '0px', '按钮不带圆圈或外框')
  }

  // 收起参考图：只剩标题条，其他两块自动变高；箭头变为向下表示展开
  await collapseRefs.click()
  await waitHeight('[data-testid="floor-references-section"]', 40)
  await page.waitForTimeout(220)
  let after = await boxes(targets)
  assert.ok(after.refs.height >= 34 && after.refs.height <= 38, '收起后的参考图只保留标题条高度')
  assert.ok(after.tree.height > initial.tree.height + 20, '收起参考图后空间结构树自动变高')
  assert.ok(after.req.height > initial.req.height + 20, '收起参考图后项目需求自动变高')
  assert.equal(await targets.refs.getByTestId('floor-reference-preview').isVisible(), false, '收起后隐藏参考图内容')
  assert.equal(await targets.refs.getByRole('button', { name: '上传参考图', exact: true }).isVisible(), false, '收起后隐藏参考图操作图标')
  const expandRefs = sidebar.getByRole('button', { name: '展开参考图', exact: true })
  await expandRefs.waitFor()
  assert.equal(await expandRefs.getAttribute('aria-expanded'), 'false')
  assert.equal(await expandRefs.getAttribute('title'), '展开参考图')
  assert.equal(await arrowPath(expandRefs), downArrowPath, '收起状态显示向下箭头表示展开')
  assert.equal(await targets.refs.locator('.sidebar-collapse-sep').count(), 0, '收起后不显示分隔线')
  await sidebar.screenshot({ path: 'screenshots/sidebar-panels/ref-collapsed.png' })

  // 折叠状态持久化：刷新后仍保持收起，点击向下箭头可恢复展开
  await page.waitForFunction(() => localStorage.getItem('rsdp-office:sidebar-collapsed-panels')?.includes('"references":true'))
  await page.reload({ waitUntil: 'networkidle' })
  targets = sections()
  await targets.refs.waitFor()
  await sidebar.getByRole('button', { name: '展开参考图', exact: true }).waitFor()
  const reloaded = await boxes(targets)
  assert.ok(reloaded.refs.height <= 40, '刷新后保持参考图收起')
  await sidebar.getByRole('button', { name: '展开参考图', exact: true }).click()
  await waitHeight('[data-testid="floor-references-section"]', null)
  await page.waitForTimeout(250)
  after = await boxes(targets)
  assert.ok(after.refs.height > 150 && Math.abs(after.tree.height - after.refs.height) <= 4, '展开后恢复三块均分')

  // 空间结构树、项目需求各自独立收起；全部收起时主区域仍可正常显示
  await sidebar.getByRole('button', { name: '收起空间结构树', exact: true }).click()
  await waitHeight('[data-testid="spatial-structure-tree"]', 40)
  await page.waitForTimeout(220)
  assert.equal(await targets.tree.getByTestId('design-space-switcher').isVisible().catch(() => false), false, '收起后隐藏空间列表')
  await sidebar.getByRole('button', { name: '展开空间结构树', exact: true }).waitFor()
  assert.equal(await sidebar.getByRole('button', { name: '收起参考图', exact: true }).count(), 1, '收起空间结构树不影响参考图')
  await sidebar.getByRole('button', { name: '收起项目需求', exact: true }).click()
  await waitHeight('[data-testid="project-requirements-section"]', 40)
  await page.waitForTimeout(220)
  after = await boxes(targets)
  assert.ok(after.tree.height <= 40 && after.req.height <= 40 && after.refs.height > 300, '空间结构树与项目需求同时收起时参考图占满')
  assert.equal(await targets.req.getByTestId('requirement-checklist-list').isVisible(), false)
  await sidebar.getByRole('button', { name: '展开空间结构树', exact: true }).click()
  await sidebar.getByRole('button', { name: '展开项目需求', exact: true }).click()
  await waitHeight('[data-testid="spatial-structure-tree"]', null)
  await waitHeight('[data-testid="project-requirements-section"]', null)
  await page.waitForTimeout(250)

  // 项目工作台两栏：收起其中一个面板时隐藏拖拽分隔条，另一栏占满；刷新后保持
  await page.goto(baseUrl + '/workspace/project-bench?floorId=' + floorId, { waitUntil: 'networkidle' })
  targets = sections()
  await targets.tree.waitFor()
  await targets.req.waitFor()
  assert.equal(await sidebar.getByTestId('floor-references-section').count(), 0, '项目工作台只有空间结构树和项目需求')
  const benchBefore = await Promise.all([targets.tree.boundingBox(), targets.req.boundingBox()])
  assert.ok(benchBefore[0] && benchBefore[1] && benchBefore[0].height > 150 && benchBefore[1].height > 150)
  assert.equal(await sidebar.getByTestId('sidebar-split-handle').count(), 1, '两栏默认显示拖拽分隔条')
  await sidebar.getByRole('button', { name: '收起项目需求', exact: true }).click()
  await waitHeight('[data-testid="project-requirements-section"]', 40)
  await page.waitForTimeout(250)
  const treeAfterCollapse = await targets.tree.boundingBox()
  assert.ok(treeAfterCollapse && treeAfterCollapse.height > benchBefore[0].height + 50, '两栏收起项目需求后空间结构树占满')
  assert.equal(await sidebar.getByTestId('sidebar-split-handle').count(), 0, '只剩一个展开面板时不显示拖拽分隔条')
  await sidebar.screenshot({ path: 'screenshots/sidebar-panels/bench-req-collapsed.png' })
  await page.waitForFunction(() => localStorage.getItem('rsdp-office:sidebar-collapsed-panels')?.includes('"requirements":true'))
  await page.reload({ waitUntil: 'networkidle' })
  targets = sections()
  await sidebar.getByRole('button', { name: '展开项目需求', exact: true }).waitFor()
  assert.ok((await targets.req.boundingBox()).height <= 40, '刷新后保持项目需求收起')
  await sidebar.getByRole('button', { name: '展开项目需求', exact: true }).click()
  await waitHeight('[data-testid="project-requirements-section"]', null)
  await page.waitForTimeout(250)
  assert.equal(await sidebar.getByTestId('sidebar-split-handle').count(), 1, '恢复展开后拖拽分隔条回来')

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('侧栏面板折叠通过：三栏/两栏独立收起展开、向上箭头收起/向下箭头展开、内容与图标隐藏、剩余面板占满、拖拽条显隐与状态持久化。API 全部模拟。')
} finally {
  await browser.close()
}
