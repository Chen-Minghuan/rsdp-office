import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 对已构建的前端运行，所有账号、项目与小组接口均由本脚本拦截。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const users = Object.fromEntries(Object.entries({
    boss: '经销商', a: '甲组长', b: '乙组长', common: '两组成员', manual: '手动添加',
    other: '跨组负责人', sales: '外部业务员', off: '停用员工', extra: '跨组新成员',
  }).map(([id, name]) => [id, {
    userId: id, username: id, displayName: name, role: id === 'boss' ? 'DEALER' : 'USER',
    workspaceType: 'DEALER', status: id === 'off' ? 'disabled' : 'active', factorySales: id === 'sales',
  }]))
  const teams = [
    { teamId: 'AA', name: '设计一组', leaderUserId: 'a', version: 3, members: [users.a, users.common, users.manual, users.off] },
    { teamId: 'BB', name: '设计二组', leaderUserId: 'b', version: 8, members: [users.b, users.common] },
  ]
  let current = users.boss
  let teamReads = 0
  const creates = []
  const changes = []
  const projectId = 'TEAM-P1'
  const floorId = 'TEAM-F1'
  const project = {
    projectId, name: '项目指派测试', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { ...users.other, role: 'LEADER', permissions: ['READ'] },
    collaborators: [{ ...users.a, role: 'COLLABORATOR', permissions: ['READ'] },
      { ...users.common, role: 'COLLABORATOR', permissions: [] }],
    teams: [{ teamId: 'AA', name: '设计一组' }],
    referenceImages: [], floors: [{ floorId, projectId, name: '1F', sortOrder: 1, referenceImages: [] }],
  }
  const view = () => ({ ...project, canGrantPermissions: current === users.boss, canAddMembers: !current.factorySales,
    canRemoveMembers: current === users.boss || current === users.other })
  await page.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: current } }))
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/workspace/teams') {
      teamReads++
      return respond(teams)
    }
    if (path === '/api/v1/office/users/assignable') return respond(Object.values(users).filter(u => u.status === 'active'))
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond([view()])
    if (path === '/api/v1/office/projects' && request.method() === 'POST') {
      creates.push(request.postDataJSON())
      return respond({ ...view(), projectId: 'NEW', floors: [{ ...project.floors[0], projectId: 'NEW', floorId: 'NEW-F1' }] })
    }
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === `/api/v1/office/projects/${projectId}/members` && request.method() === 'PUT') {
      const body = request.postDataJSON()
      changes.push(body)
      project.leader = { ...users[body.leaderUserId], role: 'LEADER', permissions: ['READ'] }
      if (body.teamIds) project.teams = teams.filter(t => body.teamIds.includes(t.teamId)).map(({ teamId, name }) => ({ teamId, name }))
      const old = project.collaborators
      project.collaborators = body.collaboratorUserIds.map(id => ({ ...users[id], role: 'COLLABORATOR',
        permissions: body.permissions?.[id] ?? old.find(u => u.userId === id)?.permissions ?? ['READ'] }))
      return respond(view())
    }
    if (path.endsWith('/space-structure') && request.method() === 'GET') {
      const targetId = path.split('/')[5]
      return respond({
        projectId: targetId,
        floors: view().floors.map(floor => ({
          floorId: floor.floorId, floorName: floor.name, sortOrder: floor.sortOrder, zones: [], ungroupedSpaces: [],
        })),
      })
    }
    return respond(path.endsWith('/canvas') ? null : [])
  })
  const url = `${baseUrl}/workspace/project-bench?view=drawing&floorId=${floorId}`
  const sidebar = page.getByTestId('app-sidebar')
  const settings = sidebar.getByRole('button', { name: '编辑项目设置', exact: true })
  const dialog = page.getByTestId('space-structure-dialog')
  const editor = page.getByTestId('project-member-editor')
  const leader = editor.getByTestId('leader-select')
  const tag = name => editor.getByTestId('collaborator-tag').filter({ hasText: name })
  const add = name => editor.getByTestId('collaborator-option').filter({ hasText: name }).click()
  const toggle = editor.getByRole('button', { name: '按小组指派' })
  const first = editor.getByLabel('指派小组 设计一组')
  const second = editor.getByLabel('指派小组 设计二组')
  const openSettings = async () => {
    await settings.click()
    await dialog.waitFor()
    await editor.waitFor()
  }
  const save = async () => {
    const previous = changes.length
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(changes.length, previous + 1)
    return changes.at(-1)
  }

  await page.goto(`${baseUrl}/workspace/project-bench`, { waitUntil: 'networkidle' })
  const restore = page.getByTestId('project-create-restore')
  if (await restore.count()) await restore.click()
  const create = page.getByTestId('project-create-sidebar')
  await create.waitFor()
  await create.getByPlaceholder('例如：深圳 XX 集团总部办公').fill('按组创建')
  await add('手动添加')
  await toggle.click()
  await first.check()
  assert.equal(await leader.inputValue(), '', '选组后应独立指定负责人')
  const createButton = create.getByRole('button', { name: '创建项目', exact: true })
  await createButton.click()
  await create.getByRole('alert').filter({ hasText: '请选择项目负责人' }).waitFor()
  assert.equal(creates.length, 0)
  await second.check()
  assert.equal(await tag('两组成员').count(), 1)
  assert.equal(await tag('停用员工').count(), 0)
  await first.uncheck()
  assert.equal(await tag('甲组长').count(), 0)
  assert.equal(await tag('手动添加').count(), 1)
  assert.equal(await tag('两组成员').count(), 1)
  await first.check()
  await leader.selectOption('common')
  assert.equal(await tag('两组成员').count(), 0)
  await leader.selectOption('other')
  assert.equal(await tag('两组成员').count(), 1)
  await add('外部业务员')
  await page.setViewportSize({ width: 390, height: 840 })
  assert.ok(await editor.evaluate(element => element.scrollWidth <= element.clientWidth + 1), '小组指派在窄屏不横向溢出')
  await page.setViewportSize({ width: 1440, height: 940 })
  await createButton.click()
  await create.waitFor({ state: 'detached' })
  assert.equal(creates.length, 1)
  assert.equal(creates[0].leaderUserId, 'other')
  assert.deepEqual(creates[0].teamIds.sort(), ['AA', 'BB'])
  assert.deepEqual(creates[0].teamVersions, { AA: 3, BB: 8 })
  assert.deepEqual(creates[0].collaboratorUserIds.sort(), ['a', 'b', 'common', 'manual', 'sales'])

  await page.goto(url, { waitUntil: 'networkidle' })
  await openSettings()
  await toggle.click()
  assert.ok(await first.isChecked())
  assert.equal(await tag('手动添加').count(), 0, '已指派小组不自动同步新组员')
  await second.check()
  assert.equal(await leader.inputValue(), 'other')
  const linked = await save()
  assert.deepEqual(linked.expectedTeamIds, ['AA'])
  assert.deepEqual(linked.teamVersions, { BB: 8 })
  assert.deepEqual(linked.permissions.common, [], '随组加入不能自动恢复已撤销的查看权')
  assert.deepEqual(linked.collaboratorUserIds.sort(), ['a', 'b', 'common'])

  await openSettings()
  await toggle.click()
  assert.ok(await second.isChecked(), '保存后应立即回显小组关联')
  await second.uncheck()
  const unlinked = await save()
  assert.deepEqual(unlinked.expectedTeamIds, ['AA', 'BB'])
  assert.deepEqual(unlinked.teamIds, ['AA'])
  assert.deepEqual(unlinked.collaboratorUserIds.sort(), ['a', 'b', 'common'], '取消指派不应移出已有项目成员')

  await openSettings()
  await leader.selectOption('boss')
  const handoff = page.getByText(/主号接手后，项目将清除单独设置/)
  await handoff.waitFor()
  await leader.selectOption('other')
  assert.equal(await handoff.count(), 0)
  await leader.selectOption('boss')
  await page.evaluate(() => window.addEventListener('office:pricing-changed', () => {
    document.body.dataset.priceRefresh = 'yes'
  }, { once: true }))
  assert.equal((await save()).leaderUserId, 'boss')
  assert.equal(await page.locator('body').getAttribute('data-price-refresh'), 'yes', '主号接手后刷新价格')

  const previousReads = teamReads
  current = users.a
  await page.reload({ waitUntil: 'networkidle' })
  await openSettings()
  await editor.getByText('设计一组', { exact: true }).waitFor()
  assert.equal(await toggle.count(), 0)
  assert.ok(await leader.isDisabled(), '组长不能更换项目负责人')
  assert.equal(await editor.getByRole('button', { name: /移出成员/ }).count(), 0)
  await add('跨组新成员')
  const added = await save()
  assert.ok(added.collaboratorUserIds.includes('extra'))
  assert.ok(!('teamIds' in added) && !('permissions' in added))
  assert.equal(teamReads, previousReads, '跨组逐人添加无需获取其他小组名单')
  assert.deepEqual(errors, [])
  console.log('项目按组指派、负责人独立选择、多组去重、取消指派、存量权限与跨组邀请通过（模拟 API）。')
} finally {
  await browser.close()
}
