import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 对已启动的前端运行。全部 API 使用内存数据，不操作真实账号或项目。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const teamPath = '/api/v1/office/workspace/teams'
const owner = { userId: 'OWNER', username: 'owner', displayName: '经销商', role: 'DEALER', workspaceType: 'DEALER', status: 'active' }
const staff = (userId, displayName, status = 'active') =>
  ({ userId, displayName, username: userId.toLowerCase(), role: 'USER', status, workspaceType: 'DEALER', source: 'DEALER_STAFF' })
const lin = staff('LIN', '林晓')
const chen = staff('CHEN', '陈远')
const hu = staff('HU', '胡妍')
const sales = { ...staff('SALES', '业务员'), factorySales: true, source: 'FACTORY_SALES' }
const disabled = staff('DISABLED', '李停用', 'disabled')
const users = [owner, lin, chen, hu, sales, disabled]
const teams = [
  { teamId: 'T1', name: '方案一组', leaderUserId: lin.userId, version: 2, members: [lin, chen] },
  { teamId: 'T2', name: '设计二组', leaderUserId: hu.userId, version: 1, members: [hu, lin] },
  { teamId: 'T3', name: '安装组', leaderUserId: chen.userId, version: 3, members: [chen, disabled] },
]
const writes = []
let account = owner
let staffReads = 0
let teamReads = 0
let conflict = false
const errors = []

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', err => errors.push(err.message))
  await context.route('**/api/**', route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const respond = (data, code = 200, message = '成功') => route.fulfill({ json: { code, data, message } })
    if (path === '/api/auth/me') return respond(account)
    if (path === '/api/v1/office/workspace/users') {
      staffReads++
      return respond(users)
    }
    if (path === teamPath && req.method() === 'GET') {
      teamReads++
      return respond(account.role === 'DEALER' ? teams : teams.filter(team => team.members.some(m => m.userId === account.userId)))
    }
    if (req.method() !== 'GET') {
      const body = req.postDataJSON()
      writes.push({ method: req.method(), path, search: url.search, body })
      if (path !== teamPath && !path.startsWith(teamPath + '/')) return respond(null, 403, '非小组写入')
      const id = path.slice(teamPath.length + 1)
      const index = teams.findIndex(team => team.teamId === id)
      if (conflict) {
        conflict = false
        teams[index].version++
        return respond(null, 409, '小组已变更，请刷新后重试')
      }
      if (req.method() === 'DELETE') {
        teams.splice(index, 1)
        return respond(null)
      }
      if (teams.some(team => team.name === body.name && team.teamId !== id)) return respond(null, 409, '本经销区已有同名小组')
      const result = {
        teamId: id || 'CREATED', name: body.name, leaderUserId: body.leaderUserId, version: (body.version ?? 0) + 1,
        members: body.memberUserIds.map(userId => users.find(user => user.userId === userId)),
      }
      if (index < 0) teams.push(result)
      else teams[index] = result
      return respond(result)
    }
    return respond([])
  })

  const dialog = page.getByRole('dialog')
  const team = name => page.getByRole('article', { name, exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const panel = page.getByTestId('workspace-center-panel')
  async function openMenu() {
    await page.getByTestId('workspace-center-trigger').hover()
    await panel.waitFor()
  }
  async function narrowCheck() {
    assert.equal(await page.locator('main').evaluate(element => element.scrollWidth > element.clientWidth + 1), false, '小组页不横向溢出')
    if (await dialog.isVisible()) {
      assert.equal(await dialog.evaluate(element => element.scrollWidth > element.clientWidth + 1), false, '编辑窗不横向溢出')
    }
  }

  await page.goto(baseUrl + '/workspace/teams')
  await team('方案一组').waitFor()
  await openMenu()
  assert.equal(await panel.getByRole('link', { name: '小组管理' }).getAttribute('href'), '/workspace/teams')
  await page.keyboard.press('Escape')
  await button('新建小组').click()
  await dialog.getByLabel('小组名称').fill('方案一组')
  for (const name of ['经销商', '业务员', '李停用']) {
    assert.equal(await dialog.getByLabel(`选择${name}为组员`).count(), 0, '主号、外部和停用账号不能成为组员')
  }
  await dialog.getByLabel('选择林晓为组员').check()
  await button('创建小组').click()
  await dialog.getByRole('alert').filter({ hasText: '请指定一名小组组长' }).waitFor()
  assert.equal(writes.length, 0)
  await dialog.getByLabel('指定陈远为组长').check()
  assert.ok(await dialog.getByLabel('选择陈远为组员').isChecked(), '指定组长同时选中组员')
  await button('创建小组').click()
  await dialog.getByRole('alert').filter({ hasText: '同名小组' }).waitFor()
  await dialog.getByLabel('小组名称').fill('  销售支持组  ')
  await button('创建小组').click()
  await team('销售支持组').waitFor()
  assert.deepEqual(writes.at(-1), {
    method: 'POST', path: teamPath, search: '',
    body: { name: '销售支持组', leaderUserId: 'CHEN', memberUserIds: ['LIN', 'CHEN'] },
  })

  await page.setViewportSize({ width: 375, height: 812 })
  await narrowCheck()
  await team('销售支持组').getByRole('button', { name: '编辑小组' }).click()
  await dialog.waitFor()
  await narrowCheck()
  await dialog.getByLabel('小组名称').fill('配合组')
  await dialog.getByLabel('指定林晓为组长').check()
  await dialog.getByLabel('选择陈远为组员').uncheck()
  await dialog.getByLabel('搜索经销商员工').fill('hu')
  await dialog.getByLabel('选择胡妍为组员').check()
  await button('保存修改').click()
  await team('配合组').waitFor()
  assert.deepEqual(writes.at(-1), {
    method: 'PUT', path: teamPath + '/CREATED', search: '',
    body: { name: '配合组', leaderUserId: 'LIN', memberUserIds: ['LIN', 'HU'], version: 1 },
  })
  assert.equal(await team('方案一组').getByRole('listitem').count(), 2, '员工跨组时原组不变')
  await team('安装组').getByRole('button', { name: '编辑小组' }).click()
  await button('保存修改').click()
  await dialog.getByRole('alert').filter({ hasText: '先移出' }).waitFor()
  await button('移出小组').click()
  conflict = true
  await button('保存修改').click()
  await dialog.getByRole('alert').filter({ hasText: '小组已变更' }).waitFor()
  await button('重新加载').click()
  await team('安装组').getByText('已停用').waitFor()

  await team('配合组').getByRole('button', { name: '解散' }).click()
  await button('取消').click()
  assert.equal(writes.filter(request => request.method === 'DELETE').length, 0)
  await team('配合组').getByRole('button', { name: '解散' }).click()
  await button('确认解散').click()
  await team('配合组').waitFor({ state: 'detached' })
  assert.equal(writes.at(-1).method, 'DELETE')
  assert.equal(writes.at(-1).search, '?version=2')
  assert.ok(writes.every(item => item.path.startsWith(teamPath)), '改变小组禁止联动写入项目')

  const ownerReads = staffReads
  account = lin
  await page.reload()
  await team('方案一组').waitFor()
  await narrowCheck()
  assert.equal(await page.getByRole('article').count(), 2)
  assert.equal(await button('新建小组').count(), 0)
  assert.equal(await button('编辑小组').count(), 0)
  assert.equal(await button('解散').count(), 0)
  await page.getByRole('button', { name: /^我带领的/ }).click()
  assert.equal(await page.getByRole('article').count(), 1)
  await team('方案一组').waitFor()
  await page.setViewportSize({ width: 1366, height: 840 })
  await openMenu()
  assert.equal(await panel.getByRole('link', { name: '我的小组' }).getAttribute('href'), '/workspace/teams')
  assert.equal(staffReads, ownerReads, '员工不得读取工作区账号池')
  const allowedReads = teamReads
  for (account of [sales, { ...owner, workspaceType: 'FACTORY' }, { ...owner, role: 'ADMIN' }]) {
    await page.reload()
    await page.getByText('请使用经销商主号或经销商员工账号查看小组。').waitFor()
    await openMenu()
    assert.equal(await panel.getByRole('link', { name: /小组管理|我的小组/ }).count(), 0)
    assert.equal(teamReads, allowedReads, '无权限的账号不请求小组目录')
  }
  assert.deepEqual(errors, [])
  console.log('小组管理 UI 回归通过。覆盖跨组、换组长、解散、版本冲突、停用账号、员工只读、外部入口隔离与窄屏布局，全部 API 使用模拟数据。')
} finally {
  await browser.close()
}
